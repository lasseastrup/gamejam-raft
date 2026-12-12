// How each biome looks (docs/LOOK.md §4; rules/biomes.ts says what each one is). The land and what grows on it follow
// the sim's spans along the river and blend across a landing as river/biomes.ts says (`landAt`). The water's colour,
// the air and the grade are one look for the whole view, set by where the camera is along the river (BiomeLooks).
// The pine gorge is the look the river has always had: every number here is 1, or nothing, for it.
import type { Vector3 } from 'three';
import { type BiomeMix, biomeAt, emptyMix } from '../sim/river/biomes.ts';
import { emptySample, type RiverField } from '../sim/river/field.ts';
import type { BiomeId } from '../sim/rules/biomes.ts';
import { LOOK, type LookKey } from './look.ts';

/** The land and what grows on it: numbers that blend linearly from one biome to the next. */
export interface BiomeLand {
  /** × the hills' height beyond the banks, and × the far ridges'. */
  hills: number;
  ridges: number;
  /** 0–1: how near the water the hills rise; 1 stands them up as walls a few tens of metres back. */
  steep: number;
  /** 0–1: how far the hills step into ledges, as a canyon's walls do. */
  ledges: number;
  /** Tints over the ground's textures: grass, bare soil (earth, gravel and sand) and rock. */
  grass: number[];
  soil: number[];
  rock: number[];
  /** × how far high, open ground dries toward straw. */
  dry: number;
  /** Bare earth, and bare rock, besides what the shore and the slope show (0–1). */
  earth: number;
  bare: number;
  /** m above the river where snow lies on open ground (10000: none). */
  snow: number;
  /**
   * × the trees; the share of those near the water that are birches, and of those further off (groves); the share
   * that are dead snags; × the pines' height (junipers are squat).
   */
  trees: number;
  birches: number;
  groves: number;
  snags: number;
  pineHeight: number;
  /** Tints for leaves and needles, and for the grass tufts and reeds along the water. */
  leaves: number[];
  tufts: number[];
  /** × the bushes; the share of the water's-edge plants that are reeds, and of the tufts in flower. */
  bushes: number;
  reeds: number;
  flowers: number;
  /** × the rocks on the shore. */
  rocks: number;
}

export interface BiomeLook {
  land: BiomeLand;
  /** The look numbers (look.ts) it sets for the water, the sky, the air and the grade; the rest stay as they are. */
  look: Partial<Record<LookKey, number>>;
}

const NONE = 10000;
const PLAIN = [1, 1, 1];

const PINE: BiomeLand = {
  hills: 1, ridges: 1, steep: 0, ledges: 0, grass: PLAIN, soil: PLAIN, rock: PLAIN, dry: 1, earth: 0, bare: 0, snow: NONE,
  trees: 1, birches: 0.4, groves: 0, snags: 0, pineHeight: 1, leaves: PLAIN, tufts: PLAIN, bushes: 1, reeds: 0.2, flowers: 0, rocks: 1,
};

export const BIOME_LOOKS: Record<BiomeId, BiomeLook> = {
  pine: { land: PINE, look: {} },
  // Low, rolling, sunny: yellow-green grass with flowers in it, birches in open stands, the odd pine.
  meadow: {
    land: {
      ...PINE, hills: 0.45, ridges: 0.6, grass: [1.12, 1.08, 0.74], dry: 1.4, trees: 0.35, birches: 0.9, groves: 0.7,
      leaves: [1.12, 1.1, 0.8], tufts: [1.12, 1.07, 0.74], bushes: 1.2, reeds: 0.22, flowers: 0.3,
    },
    look: { cloudCoverage: 0.28, saturation: 1.26, warmth: 0.05 },
  },
  // Flat and wet: dark olive grass and mud, reeds thick in the shallows, bushes and dead trees, brown tannin water.
  marsh: {
    land: {
      ...PINE, hills: 0.12, ridges: 0.4, grass: [0.8, 0.9, 0.6], soil: [0.7, 0.62, 0.5], dry: 0.25, earth: 0.55,
      trees: 0.3, birches: 0.6, groves: 0.45, snags: 0.4, leaves: [0.86, 0.95, 0.72], tufts: [0.9, 1, 0.72], bushes: 1.8, reeds: 0.85,
      rocks: 0.4,
    },
    look: {
      absorbR: 0.6, absorbG: 0.85, absorbB: 1.5, waterR: 0.026, waterG: 0.018, waterB: 0.008,
      mist: 0.0012, mistHeight: 6, cloudCoverage: 0.55, saturation: 1.08, warmth: 0.02,
    },
  },
  // Steep wooded walls in the cloud: deep moss-green, dark spruce, mossy rock on the slopes, thick mist.
  mist: {
    land: {
      ...PINE, hills: 2.2, ridges: 1.3, steep: 0.9, grass: [0.8, 1, 0.84], rock: [0.86, 0.95, 0.86], dry: 0.2, bare: 0.2,
      trees: 1.3, birches: 0.12, snags: 0.04, pineHeight: 1.15, leaves: [0.78, 0.94, 0.9], tufts: [0.8, 1, 0.85],
      bushes: 1.3, reeds: 0.1,
    },
    look: {
      mist: 0.0035, mistHeight: 24, mistDawn: 3, cloudCoverage: 0.75, turbidity: 8, fogFar: 1800, saturation: 1.05,
      warmth: -0.03,
    },
  },
  // Above the trees: grey-green turf, scree and granite, snow on the tops, a few dark pines, milky teal water.
  glacier: {
    land: {
      ...PINE, hills: 1.4, ridges: 2.6, steep: 0.4, grass: [0.86, 0.9, 0.84], soil: [0.92, 0.93, 0.95],
      rock: [0.9, 0.94, 1.02], dry: 0.9, earth: 0.25, bare: 0.6, snow: 12, trees: 0.12, birches: 0, snags: 0.05,
      pineHeight: 0.8, leaves: [0.72, 0.84, 0.84], tufts: [0.9, 0.95, 0.84], bushes: 0.5, reeds: 0, rocks: 1.8,
    },
    look: {
      absorbR: 1.2, absorbG: 0.5, absorbB: 0.45, waterR: 0.05, waterG: 0.12, waterB: 0.13,
      cloudCoverage: 0.45, saturation: 1.1, warmth: -0.06, shadowTint: 0.07,
    },
  },
  // Dry red walls in ledges, red sand and sandstone, straw-coloured grass, squat junipers, silty green water.
  redrock: {
    land: {
      ...PINE, hills: 1.5, ridges: 1.4, steep: 0.7, ledges: 0.85, grass: [1.2, 0.95, 0.6], soil: [1.32, 0.86, 0.64],
      rock: [1.38, 0.8, 0.56], dry: 2.2, earth: 0.8, bare: 0.5, trees: 0.2, birches: 0, snags: 0.1, pineHeight: 0.4,
      leaves: [0.8, 0.9, 0.74], tufts: [1.15, 1, 0.68], bushes: 0.8, reeds: 0.1, rocks: 1.3,
    },
    look: {
      absorbR: 0.6, absorbG: 0.55, absorbB: 0.8, waterR: 0.06, waterG: 0.05, waterB: 0.03,
      cloudCoverage: 0.12, turbidity: 3, saturation: 1.15, contrast: 0.25, warmth: 0.09,
    },
  },
};

const NUMBERS = (Object.keys(PINE) as (keyof BiomeLand)[]).filter((k) => typeof PINE[k] === 'number') as (keyof BiomeLand)[];
const COLOURS = (Object.keys(PINE) as (keyof BiomeLand)[]).filter((k) => Array.isArray(PINE[k])) as (keyof BiomeLand)[];

/** A land to blend into (landAt), its own arrays so blending never touches the table. */
export function emptyLand(): BiomeLand {
  return { ...PINE, grass: [1, 1, 1], soil: [1, 1, 1], rock: [1, 1, 1], leaves: [1, 1, 1], tufts: [1, 1, 1] };
}

/** The land at s along the river, blended across the landings; `mix` is scratch. */
export function landAt(river: RiverField, s: number, out: BiomeLand, mix: BiomeMix = emptyMix()): BiomeLand {
  biomeAt(river.biomes, s, mix);
  const a = BIOME_LOOKS[mix.a].land, b = BIOME_LOOKS[mix.b].land, t = mix.t;
  const o = out as unknown as Record<string, number | number[]>;
  const la = a as unknown as Record<string, number | number[]>, lb = b as unknown as Record<string, number | number[]>;
  for (const k of NUMBERS) o[k] = (la[k] as number) + ((lb[k] as number) - (la[k] as number)) * t;
  for (const k of COLOURS) {
    const ca = la[k] as number[], cb = lb[k] as number[], co = o[k] as number[];
    for (let i = 0; i < 3; i++) co[i] = ca[i] + (cb[i] - ca[i]) * t;
  }
  return out;
}

/** Whether a river runs through anything but the pine gorge (and so needs the blending at all). */
export function hasBiomes(river: RiverField): boolean {
  return river.biomes.some((b) => b.id !== 'pine');
}

/**
 * Keeps the look numbers for the water, the sky, the air and the grade to the biome the camera is in, blending them
 * across a landing. It writes only the numbers some biome on this river sets, and only when the blend has moved a
 * step (a 32nd of the way), so the grade's table and the sky's bake are rebuilt a few dozen times a crossing, and a
 * number tuned live stays tuned until the camera next crosses.
 */
export class BiomeLooks {
  private readonly river: RiverField;
  private readonly keys: LookKey[];
  private readonly base: Partial<Record<LookKey, number>> = {};
  private readonly mix = emptyMix();
  private readonly probe = emptySample();
  private last = '';

  constructor(river: RiverField) {
    this.river = river;
    const keys = new Set<LookKey>();
    for (const span of river.biomes) for (const k of Object.keys(BIOME_LOOKS[span.id].look) as LookKey[]) keys.add(k);
    this.keys = [...keys];
    for (const k of this.keys) this.base[k] = LOOK[k];
  }

  /** Sets the look for a camera looking at `focus`; true when it changed anything (the sky must then re-read it). */
  update(focus: Vector3): boolean {
    if (this.keys.length === 0) return false;
    this.river.sample(focus.x, focus.z, this.probe, this.probe.segment);
    biomeAt(this.river.biomes, this.probe.s, this.mix);
    const t = Math.round(this.mix.t * 32) / 32;
    const key = `${this.mix.a} ${this.mix.b} ${t}`;
    if (key === this.last) return false;
    this.last = key;
    const a = BIOME_LOOKS[this.mix.a].look, b = BIOME_LOOKS[this.mix.b].look;
    for (const k of this.keys) {
      const va = a[k] ?? this.base[k]!, vb = b[k] ?? this.base[k]!;
      LOOK[k] = va + (vb - va) * t;
    }
    return true;
  }

  /** Puts back the numbers it set, as they were when it started. */
  dispose(): void {
    for (const k of this.keys) LOOK[k] = this.base[k]!;
  }
}
