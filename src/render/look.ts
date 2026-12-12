// The look's numbers: light, sky, haze and water. They change only how things are drawn, never what happens, so
// agents and the owner can tune them live (window.__game.tune('exposure', 0.14)) and write the result back here.
//
// The units are the sky's: Sky.js draws the horizon at a radiance of about 6, so the sun's light is about 30 and the
// exposure about 0.1 (docs/LOOK.md §3).

export const LOOK = {
  /** Tone-mapping exposure (AgX) at the reference light level. */
  exposure: 0.12,
  /** The light level (sun on level ground plus sky, as luminance) where `exposure` applies: mid-morning. */
  exposureRef: 30,
  /** How far the exposure follows the light as it fades: 0 not at all, 1 fully (dawn as bright as noon). */
  exposureAdapt: 0.6,
  /** The sun's light at full height. */
  sun: 32,
  /** How much of the sky's own light reaches surfaces (1 is physically matched). */
  env: 1,
  /** Light bounced up from the ground onto undersides. */
  bounce: 3,
  /** m: where haze starts and where it has swallowed everything. */
  fogNear: 70,
  fogFar: 950,
  /** Sky.js's atmosphere. */
  turbidity: 4.5,
  rayleigh: 1.4,
  mie: 0.004,
  mieG: 0.82,
  cloudCoverage: 0.38,
  /** The water's own colour: how much of each channel it scatters back. */
  waterR: 0.012,
  waterG: 0.048,
  waterB: 0.044,
  /** Per metre of water, how quickly its own colour hides the bed. */
  waterBody: 0.75,
  /** How strongly the ripples tilt the surface. */
  ripples: 1,
  /** How white the foam is. */
  foam: 0.75,
};

export type LookKey = keyof typeof LOOK;

export function isLookKey(key: string): key is LookKey {
  return Object.hasOwn(LOOK, key);
}
