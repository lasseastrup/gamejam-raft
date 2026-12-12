// Hand-made rivers. The sample river: about 480 m with a glide, a bend, a wide pool, narrows that run fast, and a calm
// end; the bend and narrows scenarios start on it. The rock river: a straight chute with one big boulder in it, for
// watching (and testing) what rock does to a raft. The falls river: a straight run over one 3 m waterfall. The fork
// river: a straight run round a long island, fast and rocky on its left, slow on its right. The lab river: every kind
// of water on one short river, for M1's water lab. The strainer river: a sharp bend to the left with a fallen tree
// reaching out from its outside bank. The slipway river: a run's head as the generator makes it, the post office's
// calm pool and then a glide and a bend, for the slipway scenarios. The bridge river: a straight glide under a low
// bridge on two piers; the low-bridge river has the same bridge too low for a bear to stand under. The yard river: a
// still pond for the bear's yard.
import { cos, sin } from '../core/dmath.ts';
import { DAMS, WHIRLPOOLS } from '../rules/river.ts';
import { GRAVITY } from '../rules/world.ts';
import type { Boulder } from './field.ts';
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

/** 300 m straight: an 18 m approach running 2.4 m/s, a 3 m waterfall at 100 m, and a wide, slow plunge pool below. */
export const FALLS_RIVER: RiverSpec = {
  name: 'falls',
  points: [[0, 20], [0, -280]],
  width: [[0, 18], [100, 18], [112, 26]],
  depth: [[0, 2.4], [92, 2.4], [100, 1.32], [101, 4]],
  discharge: 70,
  slope: 0.004,
  surfaceY: 0,
  falls: [{ s: 100, drop: 3 }],
};

/**
 * 320 m straight and 30 m of water wide, running 2.5 m/s, parting round a 12 m island from 85 m to 235 m: on its left
 * a 12 m channel runs 4 m/s through boulders, on its right an 18 m channel runs 2 m/s.
 */
export const FORK_RIVER: RiverSpec = {
  name: 'fork',
  points: [[0, 20], [0, -300]],
  width: [[0, 30]],
  depth: [[0, 1.6]],
  discharge: 80,
  slope: 0.004,
  surfaceY: 0,
  forks: [{
    s0: 60, s1: 260, ramp: 25, island: 6, fast: -1,
    left: { width: 12, depth: 1.125, share: 0.45 },
    right: { width: 18, depth: 0.55 * 80 / ((2 / 3) * 18 * 2), share: 0.55 },
  }],
};

/**
 * The fork river with a beaver dam across its slow channel at 135 m: the pond behind it lets through DAMS.seep of the
 * river, and the fast channel carries the rest at its 4 m/s, deeper.
 */
export const DAM_RIVER: RiverSpec = {
  ...FORK_RIVER,
  name: 'dam',
  forks: [{
    ...FORK_RIVER.forks![0],
    left: { width: 12, depth: ((1 - DAMS.seep) * 80) / ((2 / 3) * 12 * 4), share: 1 - DAMS.seep },
    right: { ...FORK_RIVER.forks![0].right, share: DAMS.seep },
    dam: 135,
  }],
};

/** The fork river's boulders down its fast channel, whose middle runs at d = -15 + 6 (1 - t²) round the island. */
const FORK_ROCKS: readonly (readonly [number, number, number])[] = [[120, -9.2, 0.9], [150, -4.6, 1], [185, -9.5, 1.1], [210, -12.2, 0.8]];

/**
 * Control points every 10 m along legs of [length (m), turn (rad, positive to the left, as yaw turns)], from (0, 20)
 * heading down -z, as the generator lays out its arcs.
 */
function path(legs: readonly (readonly [number, number])[]): [number, number][] {
  let x = 0, z = 20, heading = 0;
  const points: [number, number][] = [[x, z]];
  for (const [length, turn] of legs) {
    const n = Math.max(1, Math.round(length / 10));
    for (let k = 0; k < n; k++) {
      const h = heading + (turn * (k + 0.5)) / n;
      x -= sin(h) * (length / n);
      z -= cos(h) * (length / n);
      points.push([x, z]);
    }
    heading += turn;
  }
  return points;
}

/**
 * The water lab's river (M1), about 530 m: a glide (2.1 m/s), a bend to the right (2.4 m/s), a rock garden (2.7 m/s),
 * rapids (4.7 m/s), a slow glide, the approach to a 3 m waterfall at 400 m, and a wide, deep pool below it (0.9 m/s).
 */
export const LAB_RIVER: RiverSpec = {
  name: 'lab',
  points: path([[70, 0], [90, -1], [70, 0.15], [70, 0.1], [60, 0.3], [40, 0], [130, 0.1]]),
  width: [[60, 24], [80, 20], [150, 20], [170, 22], [220, 22], [240, 15], [290, 15], [310, 26], [350, 26], [365, 18], [400, 18], [412, 32], [530, 34]],
  depth: [[60, 2.4], [80, 2.5], [150, 2.5], [170, 2], [220, 2], [240, 1.7], [290, 1.7], [310, 2.6], [350, 2.6], [365, 2.7], [392, 2.7], [400, 1.45], [401, 4]],
  discharge: 80,
  slope: 0.004,
  surfaceY: 0,
  falls: [{ s: 400, drop: 3 }],
};

/**
 * The lab river's boulders: [s, d, r] through the rock garden and the rapids, each at least 3.5 m clear of a line a
 * starter raft can steer: weaving gently through the rock garden (1.2 sin(2π (s - 160) / 80)), straight down the
 * rapids, where a raft barely crosses the current.
 */
const LAB_ROCKS: readonly (readonly [number, number, number])[] = [
  [166, -4.66, 1.1], [173, 6.02, 0.9], [177, -8.5, 0.7], [180, -4.2, 1.3], [187, 6.12, 1], [194, -4.76, 1.2], [197, 9, 0.7],
  [201, 5.41, 1.4], [208, -5.81, 1], [211, 8.6, 0.8], [215, 4.09, 1.1],
  [245, 5.1, 1], [258, -5.2, 1.1], [272, 5, 0.9],
];

/**
 * The strainer river, 240 m at 2.5 m/s: 50 m straight, a sharp bend to the left (1.4 rad over 70 m), then 120 m
 * straight. Three quarters of the way round, a pine has fallen from the outside bank (the right) and reaches 9 m out,
 * leaning a little downstream: where the bend sets drift.
 */
export const STRAINER_RIVER: RiverSpec = {
  name: 'strainer',
  points: path([[50, 0], [70, 1.4], [120, 0]]),
  width: [[0, 24]],
  depth: [[0, 1.8]],
  discharge: 72,
  slope: 0.004,
  surfaceY: 0,
  strainers: [{
    s: 102, side: 1, reach: 9, lean: 0.25, radius: 0.28,
    boughs: [
      { t: 0.45, way: -1, length: 1.6, spread: 0.9, rise: 0.5, radius: 0.08 },
      { t: 0.55, way: 1, length: 1.8, spread: 0.8, rise: -0.3, radius: 0.08 },
      { t: 0.7, way: -1, length: 2, spread: 0.7, rise: -0.25, radius: 0.07 },
      { t: 0.8, way: 1, length: 2.2, spread: 0.9, rise: 0.6, radius: 0.07 },
      { t: 0.92, way: -1, length: 1.9, spread: 0.6, rise: 0.35, radius: 0.06 },
      { t: 1, way: 1, length: 2, spread: 0.4, rise: 0.2, radius: 0.06 },
    ],
  }],
};

/** Boulders at (s, d, r) on a river's centreline, placed in the world as the generator places its own. */
function placed(spec: RiverSpec, rocks: readonly (readonly [number, number, number])[]): Boulder[] {
  const bare = new PolylineRiver(spec);
  return rocks.map(([s, d, r]) => {
    const c = bare.centre(s);
    return { x: c.x - c.tz * d, z: c.z + c.tx * d, r, s, d };
  });
}

/**
 * About 340 m: the post office's pool (34 m wide, 1 m/s, as a run's river starts: rules/river.ts SEGMENTS.office), a
 * glide (1.6 m/s), a bend to the left (2.4 m/s), another glide and a wide, calm end.
 */
export const SLIPWAY_RIVER: RiverSpec = {
  name: 'slipway',
  points: path([[40, 0], [80, 0.15], [70, 0.9], [80, -0.2], [70, 0]]),
  width: [[0, 34], [36, 34], [52, 26], [120, 26], [135, 22], [190, 22], [205, 24], [270, 24], [290, 40]],
  depth: [[0, 3.5], [36, 3.5], [52, 2.9], [120, 2.9], [135, 2.3], [190, 2.3], [205, 2.8], [270, 2.8], [290, 3.7]],
  discharge: 80,
  slope: 0.003,
  surfaceY: 0,
};

/**
 * 140 m straight, 44 m wide and 2.6 m deep, and still: a millpond for the bear's yard (scenarios/index.ts), where
 * nothing drifts off while the bear is played and filmed. A trickle of discharge (about 0.015 m/s) and no fall.
 */
export const YARD_RIVER: RiverSpec = {
  name: 'yard',
  points: [[0, 20], [0, -120]],
  width: [[0, 44]],
  depth: [[0, 2.6]],
  discharge: 1,
  slope: 0,
  surfaceY: 0,
};

let yard: PolylineRiver | null = null;

export function yardRiver(): PolylineRiver {
  yard ??= new PolylineRiver(YARD_RIVER);
  return yard;
}

let slipway: PolylineRiver | null = null;

export function slipwayRiver(): PolylineRiver {
  slipway ??= new PolylineRiver(SLIPWAY_RIVER);
  return slipway;
}

let fork: PolylineRiver | null = null;

export function forkRiver(): PolylineRiver {
  fork ??= new PolylineRiver({ ...FORK_RIVER, boulders: placed(FORK_RIVER, FORK_ROCKS) });
  return fork;
}

/**
 * The bridge river, 220 m of straight glide 28 m wide at 1.6 m/s, with a low bridge across it 110 m down: its deck
 * `clearance` m over the water on two piers, 9.3 m apart and from each bank.
 */
function bridgeSpec(name: string, clearance: number): RiverSpec {
  const base: RiverSpec = { name, points: path([[220, 0]]), width: [[0, 28]], depth: [[0, 2]], discharge: 60, slope: 0.003, surfaceY: 0 };
  const piers: [number, number, number][] = [[110, -28 / 6, 0.35], [110, 28 / 6, 0.35]];
  return {
    ...base,
    boulders: placed(base, piers).map((b) => ({ ...b, bridge: 0 })),
    bridges: [{ stretch: 0, s: 110, piers: piers.map(([, d]) => d), pierRadius: 0.35, clearance }],
  };
}

export const BRIDGE_RIVER = bridgeSpec('bridge', 2.1);
/** The same bridge 1.5 m over the water: lower than a bear standing on a raft. */
export const LOW_BRIDGE_RIVER = bridgeSpec('lowbridge', 1.5);

/**
 * 220 m of straight glide, 24 m wide and running 1.6 m/s, with a whirlpool halfway down: its eye 5 m right of the
 * centreline, its core 2.7 m round turning at 2.3 m/s, the rest as WHIRLPOOLS has it.
 */
export const WHIRLPOOL_RIVER: RiverSpec = {
  name: 'whirlpool', points: path([[220, 0]]), width: [[0, 24]], depth: [[0, 2.2]], discharge: 56, slope: 0.003, surfaceY: 0,
  whirlpools: [{
    stretch: 0, s: 110, d: 5, core: 2.7, reach: 2.7 * WHIRLPOOLS.reach, speed: 2.3, sense: 1, pull: WHIRLPOOLS.pull,
    hold: WHIRLPOOLS.hold, dip: (WHIRLPOOLS.dip * 2.3 * 2.3) / GRAVITY,
  }],
};

let dam: PolylineRiver | null = null;

export function damRiver(): PolylineRiver {
  dam ??= new PolylineRiver({ ...DAM_RIVER, boulders: placed(DAM_RIVER, FORK_ROCKS) });
  return dam;
}

let whirlpool: PolylineRiver | null = null;

export function whirlpoolRiver(): PolylineRiver {
  whirlpool ??= new PolylineRiver(WHIRLPOOL_RIVER);
  return whirlpool;
}

let bridge: PolylineRiver | null = null;

export function bridgeRiver(): PolylineRiver {
  bridge ??= new PolylineRiver(BRIDGE_RIVER);
  return bridge;
}

let lowBridge: PolylineRiver | null = null;

export function lowBridgeRiver(): PolylineRiver {
  lowBridge ??= new PolylineRiver(LOW_BRIDGE_RIVER);
  return lowBridge;
}

let strainer: PolylineRiver | null = null;

export function strainerRiver(): PolylineRiver {
  strainer ??= new PolylineRiver(STRAINER_RIVER);
  return strainer;
}

let falls: PolylineRiver | null = null;

export function fallsRiver(): PolylineRiver {
  falls ??= new PolylineRiver(FALLS_RIVER);
  return falls;
}

let lab: PolylineRiver | null = null;

export function labRiver(): PolylineRiver {
  lab ??= new PolylineRiver({ ...LAB_RIVER, boulders: placed(LAB_RIVER, LAB_ROCKS) });
  return lab;
}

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

/** The hand-made rivers a scenario can run on, by name. */
export const HAND_MADE = {
  sample: sampleRiver, rock: rockRiver, falls: fallsRiver, fork: forkRiver, lab: labRiver, strainer: strainerRiver, slipway: slipwayRiver,
  bridge: bridgeRiver, lowbridge: lowBridgeRiver, whirlpool: whirlpoolRiver, dam: damRiver, yard: yardRiver,
} as const;

export type HandMadeRiver = keyof typeof HAND_MADE;
