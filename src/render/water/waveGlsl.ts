// The GLSL twin of src/sim/river/waves.ts: the standing waves' rise and slope from the height, phase and place across
// the channel that the mesh carries per vertex. The parity check (parity.ts) holds the two together.
import { WAVES } from '../../sim/rules/river.ts';

export const STANDING_WAVE_GLSL = /* glsl */ `
#define WAVE_BOW ${WAVES.bow.toFixed(6)}
// m above the mean surface: amp × (1 − u²)² × sin(phase + bow × u²).
float standingWave(float amp, float phase, float u) {
  float u2 = u * u;
  float e = 1.0 - u2;
  return amp * e * e * sin(phase + WAVE_BOW * u2);
}
// The wave's slope in the world's x and z: along the river by the phase's rate, across it by the half width.
vec2 standingWaveSlope(vec4 wave, vec3 frame) {
  float amp = wave.x, phase = wave.y, u = clamp(wave.z, -1.0, 1.0), rate = wave.w;
  float u2 = u * u;
  float e = 1.0 - u2;
  float arg = phase + WAVE_BOW * u2;
  float sn = sin(arg), cs = cos(arg);
  float along = amp * e * e * cs * rate;
  float across = amp * (-4.0 * u * e * sn + e * e * cs * 2.0 * WAVE_BOW * u) / frame.z;
  // Downstream is (tx, tz); right of it (-tz, tx).
  return along * frame.xy + across * vec2(-frame.y, frame.x);
}
`;
