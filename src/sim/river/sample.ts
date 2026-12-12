// Hand-made rivers. The sample river: about 480 m with a glide, a bend, a wide pool, narrows that run fast, and a calm
// end; M1's water lab is built on it, and the bend and narrows scenarios start on it. The rock river: a straight chute
// with one big boulder in it, for watching (and testing) what rock does to a raft.
import { PolylineRiver, type RiverSpec } from './polyline.ts';

export const SAMPLE_RIVER: RiverSpec = {
  name: 'sample',
  points: [
    [0, 20], [0, -40], [6, -95], [24, -145], [44, -185], [46, -230], [30, -280], [12, -330], [8, -385], [14, -440],
    [12, -490],
  ],
  // Full width (m): a glide, a pool around 200 m, narrows near 320 m, a wide calm end.
  width: [[0, 22], [120, 24], [190, 38], [240, 30], [300, 13], [345, 12], [390, 22], [460, 30]],
  depth: [[0, 2.4], [120, 2.6], [190, 3.4], [240, 2.6], [300, 2.0], [345, 2.1], [390, 2.6], [460, 2.8]],
  // About 2.3 m/s through the glide's 22 m × 2.4 m section, 1 m/s in the pool, 5 m/s in the narrows.
  discharge: 80,
  slope: 0.004,
  surfaceY: 0,
  boulders: [],
};

/** 300 m straight and 20 m wide, running about 3.5 m/s down the middle, with a 1.5 m boulder in the middle at 80 m. */
export const ROCK_RIVER: RiverSpec = {
  name: 'rock',
  points: [[0, 20], [0, -280]],
  width: [[0, 20]],
  depth: [[0, 2]],
  discharge: 93,
  slope: 0.004,
  surfaceY: 0,
  boulders: [{ x: 0, z: -60, r: 1.5, s: 80, d: 0 }],
};

let rock: PolylineRiver | null = null;

export function rockRiver(): PolylineRiver {
  rock ??= new PolylineRiver(ROCK_RIVER);
  return rock;
}

let shared: PolylineRiver | null = null;

/** One instance for everything: a river never changes after it is built, so sims and views can share it. */
export function sampleRiver(): PolylineRiver {
  shared ??= new PolylineRiver(SAMPLE_RIVER);
  return shared;
}
