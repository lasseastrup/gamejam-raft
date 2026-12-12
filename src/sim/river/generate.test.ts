import { describe, expect, it } from 'vitest';
import { Hasher } from '../core/hash.ts';
import { SEGMENTS } from '../rules/river.ts';
import { generateRiver } from './generate.ts';
import { riverProblems } from './invariants.ts';
import { findLine, lineAt } from './lines.ts';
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
