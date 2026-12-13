// Rain-soaked land (docs/LOOK.md §3): one uniform the ground's and the rocks' materials share, set each frame from
// how wet the weather has left the world (Snapshot.weather.wet), so the land darkens and shines as the rain soaks it
// and dries again after. Ground the river already wets stays as it is.
import { Vector3 } from 'three';
import { LOOK } from '../look.ts';

/** x: the albedo's factor, y: how wet (0..1), z: the roughness a soaked surface goes toward. */
export const RAIN_WET = { value: new Vector3(1, 0, 1) };

/** The GLSL that declares it, for a material's fragment shader. */
export const RAIN_WET_GLSL = 'uniform vec3 uRainWet;';

/** How wet the land is now (0 dry .. 1 soaked). */
export function setRainWet(wet: number): void {
  const w = Math.min(1, Math.max(0, wet));
  RAIN_WET.value.set(1 - (1 - LOOK.wetDark) * w, w, LOOK.wetGloss);
}
