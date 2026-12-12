// The run's country: each stretch in a biome of its tier, every biome turning up across seeds, each leaning its
// river its own way, and the blend from one to the next across a landing.
import { describe, expect, it } from 'vitest';
import { biomeAt, share } from './river/biomes.ts';
import { generateRiver } from './river/generate.ts';
import { riverProblems } from './river/invariants.ts';
import { sampleRiver } from './river/sample.ts';
import { BIOME_BLEND, BIOME_TIERS, type BiomeId, BIOMES } from './rules/biomes.ts';

describe('biomes', () => {
  it('put each stretch in a biome of its tier, and every biome turns up', () => {
    const seen = new Set<BiomeId>();
    for (let seed = 1; seed <= 60; seed++) {
      const g = generateRiver(seed);
      for (const st of g.stretches) {
        expect(BIOMES[st.biome].tier).toBe(BIOME_TIERS[Math.min(st.index, BIOME_TIERS.length - 1)]);
        seen.add(st.biome);
      }
      expect(riverProblems(g)).toEqual([]);
    }
    expect(seen.size).toBe(Object.keys(BIOMES).length);
  });

  it('lean the river their own way', () => {
    // Each biome's segments over many rivers: a marsh bends more than a canyon, a canyon narrows and falls more, and
    // the glacier's valley has the most rock gardens.
    const kinds = new Map<BiomeId, Map<string, number>>();
    const trees = new Map<BiomeId, { trees: number; bends: number }>();
    for (let seed = 1; seed <= 150; seed++) {
      const g = generateRiver(seed);
      for (const seg of g.segments) {
        if (seg.stretch < 0) continue;
        const m = kinds.get(seg.biome) ?? new Map<string, number>();
        m.set(seg.kind, (m.get(seg.kind) ?? 0) + 1);
        m.set('all', (m.get('all') ?? 0) + 1);
        kinds.set(seg.biome, m);
        if (seg.kind === 'bend') {
          const t = trees.get(seg.biome) ?? { trees: 0, bends: 0 };
          t.bends++;
          t.trees += g.river.strainers.filter((st) => st.s0 < seg.s + seg.length && st.s1 > seg.s).length;
          trees.set(seg.biome, t);
        }
      }
    }
    const shareOf = (id: BiomeId, ...ks: string[]) => {
      const m = kinds.get(id)!;
      return ks.reduce((sum, k) => sum + (m.get(k) ?? 0), 0) / m.get('all')!;
    };
    expect(shareOf('marsh', 'bend')).toBeGreaterThan(shareOf('mist', 'bend'));
    expect(shareOf('mist', 'narrows', 'falls')).toBeGreaterThan(shareOf('marsh', 'narrows', 'falls'));
    expect(shareOf('glacier', 'rocks')).toBeGreaterThan(shareOf('redrock', 'rocks'));
    const perBend = (id: BiomeId) => trees.get(id)!.trees / trees.get(id)!.bends;
    expect(perBend('redrock')).toBeLessThan(perBend('pine') / 2);
  });

  it('give way to the next across the middle of a landing', () => {
    const g = generateRiver(4);
    const spans = g.river.biomes;
    expect(spans.length).toBeGreaterThan(1);
    const edge = spans[1].s0;
    const at = (s: number) => biomeAt(spans, s);
    expect(at(edge - BIOME_BLEND)).toMatchObject({ a: spans[0].id, t: 0 });
    expect(at(edge).t).toBeCloseTo(0.5, 6);
    expect(share(at(edge), spans[0].id) + share(at(edge), spans[1].id)).toBeCloseTo(1, 9);
    expect(share(at(edge + BIOME_BLEND), spans[1].id)).toBe(1);
    // Blending in either span's half gives the same mix.
    const before = at(edge - 1e-6), after = at(edge + 1e-6);
    expect(share(before, spans[1].id)).toBeCloseTo(share(after, spans[1].id), 5);
  });

  it('leave a hand-made river all pine gorge', () => {
    const river = sampleRiver();
    expect(river.biomes).toEqual([{ id: 'pine', s0: 0, s1: river.length }]);
  });
});
