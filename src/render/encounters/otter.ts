// The otters (sim/encounters/otters.ts) built from primitives: sleek and brown with a pale face and throat, dark
// eyes with a glint, a round nose, small ears, whiskers and a long thick tail. One merged geometry per pose, in the
// otter's own frame (facing -z, y up, the origin where it sits or the water's surface where it swims):
//   sit   sat up on its haunches, forepaws together at its chest, tail along the ground;
//   swim  low in the water, head up, tail trailing;
//   hop   stretched out in a leap, forepaws reaching;
//   dive  swimming off with a stolen parcel in its jaws (the view rolls it through the water).
import type { BufferGeometry } from 'three';
import type { OtterPose } from '../../sim/encounters/otters.ts';
import { frameAt, Parts, type Rgb } from './shapes.ts';

const FUR: Rgb = [0.47, 0.31, 0.19];
const BACK: Rgb = [0.37, 0.23, 0.13];
const PALE: Rgb = [0.88, 0.78, 0.62];
const NOSE: Rgb = [0.13, 0.09, 0.08];
const EYE: Rgb = [0.05, 0.04, 0.04];
const GLINT: Rgb = [1, 1, 1];
const PAW: Rgb = [0.27, 0.17, 0.1];
const WHISKER: Rgb = [0.96, 0.93, 0.86];
const KRAFT: Rgb = [0.62, 0.45, 0.27];
const TAPE: Rgb = [0.82, 0.7, 0.48];

/** The head about its middle at (x, y, z), its nose tipped up by `up` radians. */
function head(p: Parts, x: number, y: number, z: number, up: number): void {
  const outer = p.frame;
  p.frame = outer.clone().multiply(frameAt(x, y, z, up));
  p.ball(FUR, 0.1, 0.085, 0.11);
  p.ball(BACK, 0.085, 0.05, 0.08, { y: 0.035, z: 0.01 });
  // The pale muzzle and chin, a round dark nose.
  p.ball(PALE, 0.074, 0.054, 0.072, { y: -0.024, z: -0.084 });
  p.ball(PALE, 0.07, 0.05, 0.08, { y: -0.05, z: -0.025 });
  p.ball(NOSE, 0.032, 0.021, 0.022, { y: -0.004, z: -0.153 }, 0.8);
  for (const s of [-1, 1]) {
    p.ball(EYE, 0.017, 0.019, 0.012, { x: s * 0.05, y: 0.03, z: -0.086 }, 0.7, 0);
    p.ball(GLINT, 0.0055, 0.0055, 0.004, { x: s * 0.045, y: 0.038, z: -0.097 }, 0.5, 0);
    p.ball(BACK, 0.022, 0.018, 0.012, { x: s * 0.085, y: 0.05, z: 0.012, ry: s * 0.4 }, 0.7);
    for (let k = 0; k < 3; k++) {
      p.box(WHISKER, 0.11, 0.0035, 0.0035, { x: s * 0.085, y: -0.03 + k * 0.009, z: -0.118, ry: s * (0.28 - k * 0.12), rz: s * (k - 1) * 0.12 }, 0);
    }
  }
  p.frame = outer;
}

/** A tapering tail from (x, y, z) back along +z, `length` long, tipped up by `up` radians. */
function tail(p: Parts, x: number, y: number, z: number, length: number, up: number, bend = 0): void {
  const outer = p.frame;
  p.frame = outer.clone().multiply(frameAt(x, y, z, -up, bend));
  // A rod along y turned onto +z: its top (the narrow tip) goes back.
  p.rod(BACK, 0.04, 0.062, length * 0.5, { z: length * 0.25, rx: Math.PI / 2 }, 9);
  p.rod(BACK, 0.012, 0.04, length * 0.5, { z: length * 0.75, rx: Math.PI / 2 }, 9);
  p.ball(BACK, 0.012, 0.012, 0.02, { z: length });
  p.frame = outer;
}

function parcel(p: Parts, x: number, y: number, z: number): void {
  p.box(KRAFT, 0.2, 0.09, 0.12, { x, y, z, ry: 0.15 });
  p.box(TAPE, 0.045, 0.094, 0.124, { x, y, z, ry: 0.15 });
}

function sit(p: Parts): void {
  p.ball(FUR, 0.15, 0.12, 0.17, { y: 0.12, z: 0.03 });
  p.ball(FUR, 0.125, 0.2, 0.115, { y: 0.31, z: -0.01, rx: 0.1 });
  p.ball(PALE, 0.098, 0.15, 0.06, { y: 0.35, z: -0.075, rx: 0.1 });
  p.ball(FUR, 0.095, 0.08, 0.09, { y: 0.49, z: -0.03 });
  head(p, 0, 0.59, -0.05, 0.15);
  for (const s of [-1, 1]) {
    p.ball(FUR, 0.036, 0.07, 0.036, { x: s * 0.06, y: 0.42, z: -0.1, rx: 0.7 });
    p.ball(PAW, 0.034, 0.045, 0.032, { x: s * 0.035, y: 0.37, z: -0.145 });
    p.ball(PAW, 0.05, 0.026, 0.085, { x: s * 0.095, y: 0.022, z: -0.07 });
  }
  tail(p, 0.02, 0.05, 0.16, 0.42, 0.05, 0.5);
}

function swim(p: Parts, withParcel: boolean): void {
  p.ball(FUR, 0.13, 0.1, 0.32, { y: -0.04, z: 0.04 });
  p.ball(BACK, 0.1, 0.06, 0.26, { y: 0.02, z: 0.05 });
  p.ball(FUR, 0.095, 0.09, 0.12, { y: 0.04, z: -0.23, rx: 0.5 });
  p.ball(PALE, 0.07, 0.07, 0.08, { y: 0.02, z: -0.27, rx: 0.5 });
  head(p, 0, 0.115, -0.33, withParcel ? 0.05 : 0.18);
  tail(p, 0, -0.03, 0.34, 0.44, 0.08);
  for (const s of [-1, 1]) p.ball(PAW, 0.03, 0.02, 0.06, { x: s * 0.11, y: -0.08, z: -0.12, rz: s * 0.4 });
  if (withParcel) parcel(p, 0, 0.065, -0.5);
}

function hop(p: Parts): void {
  p.ball(FUR, 0.12, 0.11, 0.3, { y: 0.2, z: 0.02, rx: 0.25 });
  p.ball(PALE, 0.08, 0.06, 0.2, { y: 0.15, z: -0.06, rx: 0.25 });
  p.ball(FUR, 0.09, 0.085, 0.1, { y: 0.28, z: -0.24, rx: 0.6 });
  head(p, 0, 0.34, -0.33, 0.3);
  for (const s of [-1, 1]) {
    p.ball(PAW, 0.034, 0.09, 0.034, { x: s * 0.07, y: 0.13, z: -0.27, rx: 0.9 });
    p.ball(PAW, 0.04, 0.1, 0.04, { x: s * 0.08, y: 0.13, z: 0.27, rx: -1.0 });
  }
  tail(p, 0, 0.14, 0.3, 0.42, 0.2);
}

/** Each pose's geometry, built once and shared by every otter. */
export function otterGeometries(): Record<OtterPose, BufferGeometry> {
  const make = (build: (p: Parts) => void) => {
    const p = new Parts();
    build(p);
    return p.merge()!;
  };
  return {
    sit: make(sit),
    swim: make((p) => swim(p, false)),
    hop: make(hop),
    dive: make((p) => swim(p, true)),
  };
}
