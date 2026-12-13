// The weather (docs/GAME-DESIGN.md §7): each stretch's sky and wind, rain squalls and fog banks, more of them further
// down the river, and the storm that comes at dusk. src/sim/weather/ plans a run's weather from its seed and works
// it: the wind pushes on whatever stands above the water, the rain soaks packages no net covers.
import type { PackageKind } from './cargo.ts';

/**
 * Air, for the wind's push (weather/wind.ts): kg/m³, and the drag coefficients of a face the wind meets and of the
 * one it leaves (together about 1, a blunt box's), and of a blunt thing standing in it on the area it shows.
 */
export const AIR = { density: 1.2, front: 0.7, back: 0.35, drag: 1 } as const;

/** The bear standing on the deck: m² of it facing the wind, and m from the deck to its middle. */
export const BEAR_WINDAGE = { area: 0.8, height: 0.75 } as const;

/**
 * A stretch's weather, drawn when the run starts. Each list is by stretch, the first stretch first; stretches past
 * the end take the last entry. The odds rise down the river, and the first stretch is mostly fair.
 */
export const PLAN = {
  /** The chance the stretch's sky is overcast rather than fair, and how cloudy each is (0 clear, 1 grey). */
  overcast: [0.15, 0.35, 0.5, 0.6, 0.7],
  fairSky: [0, 0.3],
  overcastSky: [0.65, 1],
  /** The chance of a rain squall in it, and of a fog bank. */
  squall: [0.05, 0.3, 0.45, 0.55, 0.65],
  fog: [0.08, 0.3, 0.4, 0.5, 0.55],
  /** m/s: the wind's steady speed along the river, from `windMin` up to the stretch's most. */
  windMin: 2,
  windMax: [4.5, 5.5, 6.5, 7, 7],
  /** The chance it blows up the river (a headwind) rather than down it. */
  head: 0.5,
  /** How gusty: the gusts reach about this share above the steady wind. */
  gust: [0.25, 0.6],
  /** m: the weather of one stretch gives way to the next's across the landing between, and over at least this. */
  blend: 80,
} as const;

/**
 * Gusts: three swells of the wind laid over each other, each with its own period (s, drawn from its range), so the
 * wind never repeats within a run. A lull drops the wind by `lull` of what a gust adds.
 */
export const GUSTS = { periods: [[5, 8], [11, 17], [23, 37]], weights: [1, 0.6, 0.35], lull: 0.3 } as const;

/**
 * A rain squall: over a span of river (at `span` odds), or passing over for a while wherever the raft is, from a
 * while after the raft enters its stretch. How long (m or s), how hard it rains (0..1), how far (m) or how long (s)
 * it takes to come on full, and how much gustier the wind is in it.
 */
export const SQUALL = {
  span: 0.5,
  length: [140, 340],
  time: [45, 110],
  delay: [15, 120],
  rain: [0.55, 1],
  edge: 40,
  ramp: 12,
  gust: 0.35,
} as const;

/** A fog bank over a span of river: m long, how thick (0..1), and m clear of the stretch's ends. */
export const FOG = { length: [80, 200], density: [0.65, 1], margin: 40 } as const;

/** m: fog banks within this of the raft are in the snapshot, for the look. */
export const FOG_NEAR = 600;

/**
 * The dusk storm. It starts between `early` h before and `late` h after dusk (CLOCK.dusk in rules/post.ts), builds
 * over `build` h, and blows `wind` m/s along the river (up it at `head` odds) with gusts `gust` above that: toward
 * 10 m/s. Rain and a dark sky come with it. Once it is past `from`, lightning strikes every `gap` s (the longer gap
 * as it starts, the shorter at its height), `near` to `far` m off, nearer as it deepens.
 */
export const STORM = {
  early: 0.15,
  late: 0.35,
  build: 0.6,
  wind: 6.5,
  gust: 0.55,
  head: 0.6,
  rain: 1,
  from: 0.45,
  gap: [4, 15],
  near: 250,
  far: 3200,
} as const;

/** The trading post's forecast warns of the dusk storm from this many game hours before it starts. */
export const FORECAST = { storm: 2 } as const;

/** The ground's wetness (0..1), for the look: s of full rain to soak it, s of no rain to dry it. */
export const WET = { soak: 20, dry: 150 } as const;

/**
 * Rain on packages aboard or carried that no net covers: the condition they lose per second of full rain, down to
 * `floor`. Letters go to pulp; a parcel's cardboard sags, but what is in it is dry.
 */
export const RAIN_SOAK: Partial<Record<PackageKind, { rate: number; floor: number }>> = {
  letters: { rate: 1 / 120, floor: 0 },
  parcel: { rate: 1 / 360, floor: 0.5 },
};

/** Fixed weather for a whole run (SimOptions.weather, ?weather=, __game.setWeather), instead of the seed's plan. */
export interface WeatherPreset {
  /** 0 clear .. 1 grey. */
  sky: number;
  /** 0..1. */
  rain: number;
  /** m/s along the river: + down it (a tailwind), - up it (a headwind). */
  wind: number;
  gust: number;
  /** Fog banks along the river from just ahead of the start, this thick (0 for none). */
  fog: number;
  /** The storm at its height from the start. */
  storm: boolean;
}

export const WEATHER_PRESETS = {
  clear: { sky: 0, rain: 0, wind: 0, gust: 0, fog: 0, storm: false },
  overcast: { sky: 0.85, rain: 0, wind: 2.5, gust: 0.3, fog: 0, storm: false },
  rain: { sky: 1, rain: 0.8, wind: 3.5, gust: 0.45, fog: 0, storm: false },
  fog: { sky: 0.6, rain: 0, wind: 1, gust: 0.2, fog: 1, storm: false },
  wind: { sky: 0.35, rain: 0, wind: -7, gust: 0.5, fog: 0, storm: false },
  headwind: { sky: 0.35, rain: 0, wind: -7, gust: 0.5, fog: 0, storm: false },
  tailwind: { sky: 0.2, rain: 0, wind: 7, gust: 0.5, fog: 0, storm: false },
  storm: { sky: 1, rain: 1, wind: -STORM.wind, gust: STORM.gust, fog: 0, storm: true },
} as const satisfies Record<string, WeatherPreset>;

export type WeatherName = keyof typeof WEATHER_PRESETS;

export const WEATHER_NAMES = Object.keys(WEATHER_PRESETS) as WeatherName[];

export function isWeatherName(name: unknown): name is WeatherName {
  return typeof name === 'string' && Object.hasOwn(WEATHER_PRESETS, name);
}

/** With the fog preset: banks every `every` m from `first` m ahead of the start, each `length` m long. */
export const PRESET_FOG = { first: 30, every: 380, length: 170 } as const;
