// Where the river's country changes (rules/biomes.ts): one biome gives way to the next over BIOME_BLEND m centred on
// the boundary between their spans, the middle of a landing. The renderer blends the ground, the trees, the water's
// colour and the air by this; anything in the sim that differs by biome asks it too.
import { BIOME_BLEND, type BiomeId } from '../rules/biomes.ts';
import type { BiomeSpan } from './field.ts';

/** The biomes at a point: `a` and `b`, with `t` the share of `b` (0 where only `a` is). */
export interface BiomeMix {
  a: BiomeId;
  b: BiomeId;
  t: number;
}

export function emptyMix(): BiomeMix {
  return { a: 'pine', b: 'pine', t: 0 };
}

const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** The biomes at s along a river with these spans. */
export function biomeAt(spans: readonly BiomeSpan[], s: number, out: BiomeMix = emptyMix()): BiomeMix {
  let k = 0;
  while (k < spans.length - 1 && s >= spans[k].s1) k++;
  const span = spans[k], half = BIOME_BLEND / 2;
  out.a = span.id;
  out.b = span.id;
  out.t = 0;
  if (k + 1 < spans.length && s > span.s1 - half) {
    out.b = spans[k + 1].id;
    out.t = smooth((s - span.s1 + half) / BIOME_BLEND);
  } else if (k > 0 && s < span.s0 + half) {
    out.a = spans[k - 1].id;
    out.t = smooth((s - span.s0 + half) / BIOME_BLEND);
  }
  return out;
}

/** How much of biome `id` there is at a point, from its mix. */
export function share(mix: BiomeMix, id: BiomeId): number {
  return (mix.a === id ? 1 - mix.t : 0) + (mix.b === id ? mix.t : 0);
}
