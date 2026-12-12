// The river's standing waves as one function of where a point is, for the sim and the renderer alike: the field
// (polyline.ts) gives each place along the river its waves' height and phase, and this turns those and the point's
// place across the channel into the surface's rise. The water shader evaluates the same formula (docs/LOOK.md §2).
import { cos, sin } from '../core/dmath.ts';
import { WAVES } from '../rules/river.ts';

/**
 * m the surface stands above its mean at a point `u` across the channel (-1 at the left bank, 1 at the right) where
 * the waves are `amp` high at `phase` rad: amp × (1 − u²)² × sin(phase + bow × u²).
 */
export function standingWave(amp: number, phase: number, u: number): number {
  const u2 = u * u, e = 1 - u2;
  return amp * e * e * sin(phase + WAVES.bow * u2);
}

/**
 * The wave's rise and how it changes, into `out`: per unit of phase along the river (`along`, multiply by the
 * phase's rate in rad/m for a slope) and per unit of u across it (`across`, divide by the half width).
 */
export function standingWaveSlope(amp: number, phase: number, u: number, out: { rise: number; along: number; across: number }): void {
  const u2 = u * u, e = 1 - u2;
  const arg = phase + WAVES.bow * u2;
  const sn = sin(arg), cs = cos(arg);
  out.rise = amp * e * e * sn;
  out.along = amp * e * e * cs;
  out.across = amp * (-4 * u * e * sn + e * e * cs * 2 * WAVES.bow * u);
}
