import { describe, expect, it } from 'vitest';
import { Hasher } from '../core/hash.ts';
import { BIOMES } from '../rules/biomes.ts';
import { DOCKS, SEGMENTS, STRETCHES } from '../rules/river.ts';
import { emptySample } from './field.ts';
import { generateRiver } from './generate.ts';
import { riverProblems } from './invariants.ts';
import { findLine, lineAt } from './lines.ts';
import { PolylineRiver } from './polyline.ts';
import { rockRiver } from './sample.ts';

const fingerprint = (seed: number) => {
  const g = generateRiver(seed);
  const { x, z } = g.river.points();
  return new Hasher()
    .nums(Array.from(x))
    .nums(Array.from(z))
    .nums(g.river.boulders.flatMap((b) => [b.x, b.z, b.r]))
    .str(g.segments.map((s) => s.kind).join(','))
    .digest();
};

describe('the river generator', () => {
  it('keeps every invariant over a hundred seeds', () => {
    const problems: string[] = [];
    for (let seed = 1; seed <= 100; seed++) problems.push(...riverProblems(generateRiver(seed)));
    expect(problems).toEqual([]);
  });

  it('builds the same river from the same seed, and a different one from another', () => {
    expect(fingerprint(7)).toBe(fingerprint(7));
    expect(fingerprint(7)).not.toBe(fingerprint(8));
  });

  it('varies: over many seeds every segment kind shows up, rivers differ in length and boulders', () => {
    const kinds = new Set<string>();
    const lengths = new Set<number>();
    let fewest = Infinity, most = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const g = generateRiver(seed);
      for (const s of g.segments) kinds.add(s.kind);
      lengths.add(Math.round(g.river.length / 10));
      fewest = Math.min(fewest, g.river.boulders.length);
      most = Math.max(most, g.river.boulders.length);
    }
    expect([...kinds].sort()).toEqual(Object.keys(SEGMENTS).sort());
    expect(lengths.size).toBeGreaterThan(5);
    expect(most - fewest).toBeGreaterThan(10);
  });

  it('runs fast in narrows and rapids, slow in glides and the landing, as the discharge decides', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const g = generateRiver(seed);
      const speed = (kind: string) => g.segments.filter((s) => s.kind === kind).map((s) => s.speed);
      for (const fast of [...speed('narrows'), ...speed('rapids')]) {
        for (const slow of [...speed('glide'), ...speed('landing')]) expect(fast).toBeGreaterThan(slow);
      }
    }
  });

  it('lays out a run: the post office, stretches with docks, a trading post at each landing, the harbour', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const g = generateRiver(seed);
      expect(g.segments[0].kind).toBe('office');
      expect(g.segments[g.segments.length - 1].kind).toBe('harbour');
      expect(g.stretches).toHaveLength(STRETCHES.count);
      expect(g.segments.filter((s) => s.kind === 'landing')).toHaveLength(STRETCHES.count - 1);
      for (const st of g.stretches) {
        expect(g.river.docks.filter((k) => k.kind === 'dock' && k.stretch === st.index)).toHaveLength(DOCKS.perStretch);
        expect(st.s1 - st.s0).toBeGreaterThan(STRETCHES.length[0] * 0.95);
      }
      expect(g.river.docks.filter((k) => k.kind === 'post')).toHaveLength(STRETCHES.count - 1);
      expect(g.river.docks.filter((k) => k.kind === 'harbour')).toHaveLength(1);
      // The first stretch is the gentlest: never a waterfall.
      expect(g.segments.some((s) => s.stretch === 0 && s.kind === 'falls')).toBe(false);
    }
  });

  it('bends in every stretch, twice in the first two, and lays a fallen tree on the outside of nearly every bend where trees grow', () => {
    let bends = 0, treed = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const g = generateRiver(seed);
      for (let k = 0; k < STRETCHES.count; k++) {
        const need = STRETCHES.bends[Math.min(k, STRETCHES.bends.length - 1)];
        expect(g.segments.filter((seg) => seg.stretch === k && seg.kind === 'bend').length).toBeGreaterThanOrEqual(need);
      }
      for (const seg of g.segments.filter((x) => x.kind === 'bend')) {
        const trees = g.river.strainers.filter((st) => st.s >= seg.s && st.s < seg.s + seg.length);
        for (const st of trees) expect(st.side).toBe(seg.turn > 0 ? 1 : -1);
        // Where few trees grow (rules/biomes.ts), few fall.
        if (BIOMES[seg.biome].strainers < 1) continue;
        bends++;
        if (trees.length > 0) treed++;
      }
    }
    expect(treed / bends).toBeGreaterThan(0.85);
  });

  it('throws a low bridge across a glide or narrows in most stretches, more often further down, its piers among the boulders', () => {
    const byStretch = [0, 0, 0];
    let piers = 0, bridges = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const g = generateRiver(seed);
      for (const b of g.river.bridges) {
        bridges++;
        byStretch[b.stretch]++;
        const seg = g.segments.find((x) => b.s >= x.s && b.s < x.s + x.length)!;
        expect(['glide', 'narrows']).toContain(seg.kind);
        expect(b.under - g.river.centre(b.s).y).toBeGreaterThan(1.9);
        piers += b.piers.length;
        expect(g.river.boulders.filter((r) => r.bridge === b.id)).toHaveLength(b.piers.length);
      }
    }
    expect(bridges).toBeGreaterThan(60);
    expect(byStretch[0]).toBeLessThan(byStretch[2]);
    expect(piers).toBeGreaterThan(bridges);
  });

  it('slows the water behind a jetty into an eddy, turns it out round the jetty ahead of it, and leaves the river above alone', () => {
    const g = generateRiver(1);
    const river = g.river;
    const bare = new PolylineRiver({ ...river.spec, docks: [] });
    const probe = emptySample();
    const flow = (s: number, out: number, k: (typeof river.docks)[number]) => {
      // `out` m from the water's edge on the dock's bank.
      const c = river.centre(s), d = k.side * (k.edge - out);
      river.sample(c.x - c.tz * d, c.z + c.tx * d, probe);
      return Math.hypot(probe.flowX, probe.flowZ);
    };
    for (const k of river.docks.filter((x) => x.kind === 'dock')) {
      const behind = k.s + k.length / 2 + k.reach;
      const free = flow(behind, k.reach + DOCKS.beside + 2, k);
      expect(flow(behind, k.reach / 2, k)).toBeLessThan(0.3 * free);
      // Just ahead of its face the water flows out toward the channel, at least 30 degrees off the bank, to carry drift
      // round the tip.
      const face = river.centre(k.s - k.length / 2 - k.reach / 2), dFace = k.side * (k.edge - k.reach / 2);
      river.sample(face.x - face.tz * dFace, face.z + face.tx * dFace, probe);
      const outward = -k.side * (probe.flowX * -face.tz + probe.flowZ * face.tx);
      expect(outward).toBeGreaterThan(0.5 * Math.hypot(probe.flowX, probe.flowZ));
      // Upstream, the water by its bank runs as it would with no jetty there at all.
      if (river.docks.some((o) => o !== k && Math.abs(o.s - k.s) < 40)) continue;
      const above = k.s - k.length / 2 - (DOCKS.approach + 1) * k.reach - 2;
      const c = river.centre(above), d = k.side * (k.edge - k.reach / 2);
      river.sample(c.x - c.tz * d, c.z + c.tx * d, probe);
      const near = Math.hypot(probe.flowX, probe.flowZ);
      bare.sample(c.x - c.tz * d, c.z + c.tx * d, probe);
      expect(near / Math.hypot(probe.flowX, probe.flowZ)).toBeCloseTo(1, 1);
    }
  });

  it('finds a line that steers round a boulder in its way, crossing no faster than allowed', () => {
    // The rock river's lone boulder, square in the way of a raft coming down the middle.
    const river = rockRiver();
    const b = river.boulders[0];
    const line = findLine(river, { from: b.s - 30, d: b.d, to: b.s + 20, clearance: 1.9, maxSlope: 0.25 });
    expect(line.clear).toBe(true);
    expect(Math.abs(lineAt(line, b.s) - b.d)).toBeGreaterThanOrEqual(b.r + 1.9 - 0.3);
    for (let k = 1; k < line.d.length; k++) expect(Math.abs(line.d[k] - line.d[k - 1]) / 2).toBeLessThanOrEqual(0.25 + 1e-9);
  });

});
