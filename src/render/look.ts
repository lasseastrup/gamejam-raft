// The look's numbers: light, sky, haze, water and grading. They change only how things are drawn, never what happens,
// so agents and the owner can tune them live (window.__game.tune('exposure', 0.14), or the sliders in
// dev/water.html) and write the result back here.
//
// The units are the sky's: Sky.js draws the horizon at a radiance of about 6, so the sun's light is about 30 and the
// exposure about 0.1 (docs/LOOK.md §3).

export interface LookSpec {
  /** The value the game starts with. */
  v: number;
  min: number;
  max: number;
  /** The lab's panel groups sliders by this. */
  group: 'Light' | 'Sky' | 'Air' | 'Water' | 'Surface' | 'Foam' | 'Post' | 'Weather';
  /** What it does, for the lab's tooltips. */
  note: string;
}

export const LOOK_SPEC = {
  exposure: { v: 0.12, min: 0.02, max: 0.5, group: 'Light', note: 'Tone-mapping exposure at the reference light level' },
  exposureRef: { v: 30, min: 5, max: 80, group: 'Light', note: 'The light level (sun on level ground plus sky, as luminance) where exposure applies: mid-morning' },
  exposureAdapt: { v: 0.6, min: 0, max: 1, group: 'Light', note: 'How far the exposure follows the light as it fades: 0 not at all, 1 fully' },
  exposureFloor: { v: 0.03, min: 0.01, max: 2, group: 'Light', note: 'The least light (as exposureRef) the eye opens up for: in less, the picture darkens with the light' },
  sun: { v: 32, min: 0, max: 80, group: 'Light', note: "The sun's light at full height" },
  moon: { v: 3, min: 0, max: 16, group: 'Light', note: "The moon's light, once the sun is down (night.ts)" },
  env: { v: 1, min: 0, max: 3, group: 'Light', note: "How much of the sky's own light reaches surfaces (1 is physically matched)" },
  bounce: { v: 3, min: 0, max: 8, group: 'Light', note: 'Light bounced up from the ground onto undersides' },
  shadowSoft: { v: 1.6, min: 0.5, max: 6, group: 'Light', note: 'Shadow filter radius in texels' },
  lantern: { v: 6, min: 0, max: 40, group: 'Light', note: "A lantern's light once the sun is down, in candela (lanterns.ts)" },
  lanternReach: { v: 15, min: 3, max: 30, group: 'Light', note: "m: how far a lantern's light reaches" },
  lanternGlow: { v: 4, min: 0, max: 12, group: 'Light', note: "How brightly a lit lantern's glass glows" },

  turbidity: { v: 4.5, min: 1, max: 20, group: 'Sky', note: "Sky.js's haziness" },
  rayleigh: { v: 1.4, min: 0, max: 4, group: 'Sky', note: 'Blue scattering' },
  mie: { v: 0.004, min: 0, max: 0.05, group: 'Sky', note: 'Haze around the sun' },
  mieG: { v: 0.82, min: 0, max: 0.999, group: 'Sky', note: 'How tight the glow round the sun is' },
  cloudCoverage: { v: 0.38, min: 0, max: 1, group: 'Sky', note: 'Clouds' },
  night: { v: 1, min: 0, max: 4, group: 'Sky', note: "The night sky's brightness: its blue, the haze and the light it casts" },
  stars: { v: 1, min: 0, max: 4, group: 'Sky', note: 'How bright the stars are' },
  nightExposure: { v: 0.7, min: 0.2, max: 1.5, group: 'Sky', note: "The exposure's share at full night: below 1 keeps the night darker than the eye's adapting would" },
  nightSaturation: { v: 0.55, min: 0, max: 1.5, group: 'Sky', note: "The grade's saturation at full night, as a share of the day's" },
  nightWarmth: { v: -0.14, min: -0.5, max: 0.5, group: 'Sky', note: 'Added to the white balance at full night: below 0 cools it' },

  fogNear: { v: 70, min: 0, max: 400, group: 'Air', note: 'm: where the distance haze starts' },
  fogFar: { v: 3200, min: 200, max: 8000, group: 'Air', note: 'm: where the haze has swallowed 70 % of the view' },
  mist: { v: 0.0003, min: 0, max: 0.02, group: 'Air', note: 'Valley mist: density per metre at the river' },
  mistHeight: { v: 9, min: 1, max: 60, group: 'Air', note: 'm: how high the mist reaches above the river (its scale height)' },
  mistDawn: { v: 9, min: 0, max: 30, group: 'Air', note: 'How much thicker the mist is at dawn' },
  sunGlow: { v: 0.6, min: 0, max: 2, group: 'Air', note: 'Haze lit by the sun when looking toward it' },

  absorbR: { v: 0.5, min: 0, max: 3, group: 'Water', note: '1/m: how fast the water takes red out of the light' },
  absorbG: { v: 0.13, min: 0, max: 3, group: 'Water', note: '1/m: green' },
  absorbB: { v: 0.26, min: 0, max: 3, group: 'Water', note: '1/m: blue' },
  waterR: { v: 0.008, min: 0, max: 0.2, group: 'Water', note: "The water body's own colour, scattered back: red" },
  waterG: { v: 0.032, min: 0, max: 0.2, group: 'Water', note: 'green' },
  waterB: { v: 0.026, min: 0, max: 0.2, group: 'Water', note: 'blue' },
  waterDown: { v: 0.6, min: 0, max: 2, group: 'Water', note: 'How much the light going down to the bed is absorbed too' },
  refract: { v: 0.9, min: 0, max: 4, group: 'Water', note: 'How far the ripples bend what is seen under the water' },
  shoreFade: { v: 0.18, min: 0.01, max: 1, group: 'Water', note: 'm of water over which the shore fades in' },
  caustics: { v: 0.9, min: 0, max: 3, group: 'Water', note: 'Caustics on the riverbed' },

  ripples: { v: 1, min: 0, max: 3, group: 'Surface', note: 'How strongly the ripples tilt the surface' },
  roughness: { v: 0.2, min: 0.05, max: 0.6, group: 'Surface', note: "The glitter's roughness" },
  glint: { v: 1, min: 0, max: 4, group: 'Surface', note: 'Sun glitter' },
  reflect: { v: 1, min: 0, max: 2, group: 'Surface', note: 'Reflections' },
  ssr: { v: 1, min: 0, max: 1, group: 'Surface', note: 'Screen-space reflections of banks, trees and raft' },
  wake: { v: 1, min: 0, max: 4, group: 'Surface', note: 'How strongly wakes and splashes tilt the surface' },

  foam: { v: 0.75, min: 0, max: 1.5, group: 'Foam', note: 'How white the foam is' },
  foamAmount: { v: 1, min: 0, max: 2, group: 'Foam', note: 'How much white water the field makes' },
  foamScale: { v: 1, min: 0.3, max: 3, group: 'Foam', note: "The size of the foam's lace" },

  bloom: { v: 0.05, min: 0, max: 0.4, group: 'Post', note: 'Bloom strength' },
  bloomThreshold: { v: 1.2, min: 0, max: 6, group: 'Post', note: 'Exposed brightness where bloom starts' },
  ao: { v: 1, min: 0, max: 2, group: 'Post', note: 'Ambient occlusion strength' },
  toneMap: { v: 0, min: 0, max: 1, group: 'Post', note: 'Tone mapping: 0 AgX, 1 Neutral' },
  saturation: { v: 1.2, min: 0, max: 2, group: 'Post', note: 'Grading: colour saturation' },
  contrast: { v: 0.2, min: -0.5, max: 0.8, group: 'Post', note: 'Grading: S-curve contrast' },
  warmth: { v: 0.03, min: -0.3, max: 0.3, group: 'Post', note: 'Grading: warm (+) or cool (−) white balance' },
  shadowTint: { v: 0.04, min: -0.2, max: 0.3, group: 'Post', note: 'Grading: cool shadows (+), warm highlights' },
  vignette: { v: 0.18, min: 0, max: 1, group: 'Post', note: 'Darker corners' },

  // The weather's look (src/render/weather/): read where the weather is drawn, over whatever the biome set.
  overcastSun: { v: 0.05, min: 0, max: 1, group: 'Weather', note: "The sun's light under a closed grey sky, as a share of a clear one's" },
  overcastLight: { v: 0.34, min: 0.05, max: 1, group: 'Weather', note: "The grey sky's light on level ground, as a share of a clear day's sun and sky" },
  stormLight: { v: 0.16, min: 0.02, max: 0.6, group: 'Weather', note: "The storm's light on level ground, as a share of a clear day's" },
  stormNight: { v: 0.6, min: 0, max: 1, group: 'Weather', note: "How far the storm's light comes back toward the grey sky's at night, so a stormy night still reads" },
  rainHaze: { v: 0.2, min: 0.02, max: 1, group: 'Weather', note: 'How far the haze reaches in a downpour, as a share of a dry day' },
  rainStreaks: { v: 1, min: 0, max: 3, group: 'Weather', note: "How strongly the rain's streaks show" },
  rainRings: { v: 1, min: 0, max: 3, group: 'Weather', note: 'How deep raindrops dent the water (the rings they leave)' },
  wetDark: { v: 0.62, min: 0.2, max: 1, group: 'Weather', note: 'Rain-soaked ground and rock: albedo × this' },
  wetGloss: { v: 0.6, min: 0.05, max: 1, group: 'Weather', note: 'Rain-soaked ground and rock: their roughness' },
  fogBank: { v: 0.022, min: 0, max: 0.08, group: 'Weather', note: "1/m: how thick a fog bank is at its heart (the sim's density 1)" },
  flash: { v: 1, min: 0, max: 4, group: 'Weather', note: "Lightning's flash" },
} satisfies Record<string, LookSpec>;

export type LookKey = keyof typeof LOOK_SPEC;

/** The live values, read by the renderer every frame. */
export const LOOK = Object.fromEntries(Object.entries(LOOK_SPEC).map(([k, s]) => [k, s.v])) as Record<LookKey, number>;

export function isLookKey(key: string): key is LookKey {
  return Object.hasOwn(LOOK_SPEC, key);
}

/** The values that differ from the defaults, for "copy changes" in the lab. */
export function lookChanges(): Partial<Record<LookKey, number>> {
  const out: Partial<Record<LookKey, number>> = {};
  for (const key of Object.keys(LOOK_SPEC) as LookKey[]) if (LOOK[key] !== LOOK_SPEC[key].v) out[key] = LOOK[key];
  return out;
}
