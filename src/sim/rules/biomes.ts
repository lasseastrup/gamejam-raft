// The country the river runs through (docs/GAME-DESIGN.md §7). Each stretch is in one of six biomes, chosen by the
// run's seed: a gentle one first and a wilder one further down (`tier`), so a run passes through three of them. A
// biome leans its stretches' make-up its own way (a marsh winds and braids, a canyon narrows and falls, a glacier's
// valley is strewn with boulders) and keeps out the dangers that cannot live there: few trees fall where few trees
// grow, and beavers stay below the tree line. Everything else about a biome is how it looks (src/render/biomes.ts).
import type { SegmentKind } from './river.ts';

export type BiomeId = 'pine' | 'meadow' | 'marsh' | 'mist' | 'glacier' | 'redrock';

export interface BiomeRule {
  /** Its name in the game. */
  name: string;
  /** How wild it is: the run's stretches draw their biomes by tier (BIOME_TIERS). */
  tier: number;
  /** Multiplies each kind's chance of coming next in its stretches, on top of the stretch's own ramp. */
  kinds: Partial<Record<SegmentKind, number>>;
  /** Multiply the chance of a fallen tree, a whirlpool and a beaver dam in its stretches. */
  strainers: number;
  whirlpools: number;
  dams: number;
}

export const BIOMES: Record<BiomeId, BiomeRule> = {
  // The country round the post office, as the river has been so far.
  pine: { name: 'Pine Gorge', tier: 0, kinds: {}, strainers: 1, whirlpools: 1, dams: 1 },
  // Open, rolling country: the river glides and meanders, and seldom narrows.
  meadow: {
    name: 'Birch Meadow', tier: 0, kinds: { glide: 1.3, bend: 1.3, rocks: 0.7, rapids: 0.8, narrows: 0.5 },
    strainers: 1, whirlpools: 0.8, dams: 1.2,
  },
  // Flat, wet ground: the river winds and braids round islands, slow and brown, and the beavers are busy.
  marsh: {
    name: 'Marsh', tier: 1, kinds: { bend: 2.5, glide: 1, fork: 2, rocks: 0.4, rapids: 0.4, narrows: 0.3, falls: 0.2 },
    strainers: 1, whirlpools: 0.6, dams: 1.6,
  },
  // Steep, wooded walls in the cloud: the river squeezes through narrows and over falls.
  mist: {
    name: 'Misty Canyon', tier: 1, kinds: { narrows: 2, falls: 2, rapids: 1.4, rocks: 1.3, glide: 0.7, bend: 1.1 },
    strainers: 0.8, whirlpools: 1.3, dams: 0.5,
  },
  // Above the trees, below the ice: cold, milky water through fields of boulders the glacier left.
  glacier: {
    name: 'Glacier Valley', tier: 2, kinds: { rocks: 2.2, rapids: 1.3, bend: 0.8 },
    strainers: 0.4, whirlpools: 1, dams: 0,
  },
  // Dry red walls: fast water through narrows and over ledges, a juniper here and there.
  redrock: {
    name: 'Red Rock Canyon', tier: 2, kinds: { narrows: 2, falls: 1.6, rapids: 1.4, rocks: 0.8, glide: 0.8, bend: 0.8 },
    strainers: 0.2, whirlpools: 1.5, dams: 0,
  },
};

/**
 * The tier of biome each stretch is in (the last entry for any stretch past them). A run draws one biome of each
 * tier, so stretches of the same tier share theirs.
 */
export const BIOME_TIERS: readonly number[] = [0, 1, 1, 2, 2];

/** m over which one biome gives way to the next, centred on the middle of the landing between their stretches. */
export const BIOME_BLEND = 50;
