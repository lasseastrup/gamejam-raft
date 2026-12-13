// Named starting situations. Tests, bots, playtests, `rp reset --scenario`, `?scenario=` and the dev pages all start
// from these, so "the raft just before the narrows" means the same thing everywhere. The layouts show what the
// pieces do on the water: logs float low and steady, barrels lift a light raft high, and a plank deck only weighs.
// Most start at the top of the run's own river, generated from its seed; the few set at a place of a hand-made river
// (the sample river's first bend and narrows, the rock river's boulder, the falls river's waterfall, the lab river,
// the slipway river's post office) run on that river whatever the seed. The run itself (`run`, the default) and the
// slipway scenarios start in the post office's slipway (structures/slipway.ts) with the raft held in its slip and a
// pile on its jetty; `drift` starts the finished starter raft adrift at the top of the river instead.
import type { Load } from '../cargo/cargo.ts';
import { PI } from '../core/dmath.ts';
import type { Block } from '../physics/blocks.ts';
import type { EncounterSetup } from '../encounters/place.ts';
import type { PostStart } from '../post/post.ts';
import type { Fixture, Side } from '../raft/build.ts';
import type { Ballast } from '../raft/raft.ts';
import type { HandMadeRiver } from '../river/sample.ts';
import { POST_OFFICE } from '../rules/build.ts';
import type { BuildPiece, PieceName } from '../rules/pieces.ts';
import { STARTER } from '../rules/raft.ts';
import type { WeatherName } from '../rules/weather.ts';

export interface ScenarioStart {
  /** Where the raft starts: along (s) and across (d) the river, and how far it is turned from the river's heading. */
  raft: { s: number; d: number; yawOffset: number };
  /** Rows of pieces, bow first: L log, B barrel, D plank deck, I iron-banded log, . nothing (src/sim/rules/pieces.ts). */
  layout: readonly string[];
  /** Dead weight on the deck. */
  ballast?: readonly Ballast[];
  /**
   * Where the bear starts, in the raft's frame (x right, z toward the stern): on the deck there, or swimming in the
   * water there. By default at the tiller's grip, or, with a slipway, on its jetty by the pile.
   */
  bear?: { x: number; z: number; swimming?: boolean };
  /**
   * Or the bear starts ashore, on fixed ground: along (s) and across (d) the river, on a top `top` m above the surface
   * there, facing `yaw` rad from the river's heading (0: downstream). It wins over `bear` and the slipway's jetty.
   */
  ashore?: YardSpot;
  /** The raft's speed as a fraction of the water's at the start. */
  carried: number;
  /** rad/s the raft turns at the start (positive turns the bow left). */
  spin?: number;
  /** Cells (i, j) with a cargo net, and the packages aboard (a netted one goes under the net of the cell below it). */
  nets?: readonly (readonly [number, number])[];
  /** Cells (i, j) worn down to a share of their piece's HP. */
  battered?: readonly (readonly [number, number, number])[];
  /**
   * Fittings built on at the start: a lantern, a bumper (on `side`), a mast (set unless `struck`), an anchor (aboard
   * unless `dropped`, then lying where it starts, biting).
   */
  fittings?: readonly { piece: Fixture; at: readonly [number, number]; side?: Side; struck?: boolean; dropped?: boolean }[];
  cargo?: readonly Load[];
  /**
   * Where the raft starts beside one of the river's docks (the `index`-th of its `kind`, in order down the river), in
   * place of `raft`'s s and d: its middle `before` m upstream of the dock's middle (downstream if negative) and `out` m
   * from the line of the dock's tip toward mid-river. The bear's x is given for a dock on the right bank and mirrored
   * for one on the left, and so is where the post's contracts put their packages (PostStart `at`).
   */
  near?: { kind: 'dock' | 'post' | 'harbour'; index: number; before: number; out: number };
  /** The run's loop at the start (sim/post): coins, contracts already taken with their packages aboard, boons held. */
  post?: PostStart;
}

/** A piece of driftwood a scenario lays in the river: along (s) and across (d) it, which way it lies, its HP share. */
export interface ScenarioDriftwood {
  s: number;
  d: number;
  yaw: number;
  piece: PieceName;
  hp?: number;
}

/**
 * A step the sim takes by itself at `t` s, so a playtest shows building without a bear to do it: take the first
 * piece of a kind off the pile and build it into cell (i, j) (on `side`, for the tiller and an edge piece), or pull
 * the lever.
 */
export type ScriptStep =
  | { t: number; build: BuildPiece; at: readonly [number, number]; side?: Side }
  | { t: number; launch: true };

export interface Scenario {
  name: string;
  description: string;
  /** A hand-made river (river/sample.ts) to run on; by default the run's river is generated from its seed. */
  river?: HandMadeRiver;
  start: ScenarioStart;
  /** Driftwood in place of the river's own. */
  driftwood?: readonly ScenarioDriftwood[];
  /**
   * The post office's slipway: where its slip's head is along the river (m) and its bank (-1 left, 1 right), and the
   * pile on its jetty (each piece unhurt unless `hp` says). The raft starts held in its slip, wherever `start.raft`
   * would put it.
   */
  slipway?: { s: number; side: -1 | 1; pile: readonly { piece: BuildPiece; hp?: number }[] };
  script?: readonly ScriptStep[];
  /** Fixed blocks stood in the river (physics/blocks.ts): the bear's yard. */
  blocks?: readonly Block[];
  /** A place to play rather than a run: it never ends by itself (no stuck, no timeout). */
  endless?: boolean;
  /**
   * Encounters in place of the river's own (sim/encounters): set from where the raft starts. A generated river's own
   * are drawn from its seed; a hand-made river has none.
   */
  encounters?: EncounterSetup;
  /**
   * Fixed weather for the run (WEATHER_PRESETS in rules/weather.ts) in place of its seed's (SimOptions.weather wins
   * over it). A generated river has its seed's weather; a hand-made one is calm.
   */
  weather?: WeatherName;
}

/** Where the bear stands ashore: along (s) and across (d) the river, on a top `top` m above the surface, facing `yaw`. */
export interface YardSpot {
  s: number;
  d: number;
  top: number;
  yaw: number;
}

/** The yard's quay: m above the water. */
const QUAY = 0.2;

/**
 * The bear's yard on the still yard river: a quay 0.2 m above the water, 50 m along and 26 m out from the left bank,
 * with a runway down its left side; a 2.2 m wall to jump at and hang from (the paws reach 1.5 m over the feet, so a
 * lower one is caught only as the bear lands); a 1.15 m box; four 0.15 m steps; a
 * 15° ramp up onto a 1.2 m platform; a 2 m box to walk off; and off the quay's right edge, a shelf under 0.6 m of water
 * to wade on, then open water. The course's blocks stand in a lane 4 m left of mid-river.
 */
const YARD_BLOCKS: readonly Block[] = [
  { s: 45, d: -9, top: QUAY, w: 26, l: 50 },
  { s: 30, d: -4, top: QUAY + 2.2, w: 6, l: 2 },
  { s: 40, d: -4, top: QUAY + 1.15, w: 3, l: 2 },
  // The ramp: 4.64 m of slab rising 1.2 m, its foot flush with the quay and its head 0.1 m into the platform.
  { s: 46.86, d: -4, top: QUAY + 0.6, w: 2.5, l: 4.64, h: 0.3, pitch: PI / 12 },
  { s: 52, d: -4, top: QUAY + 1.2, w: 6, l: 6 },
  { s: 62, d: -4, top: QUAY + 2, w: 4, l: 4 },
  { s: 32, d: -10, top: QUAY + 0.15, w: 2.5, l: 4 },
  { s: 32.2, d: -10, top: QUAY + 0.3, w: 2.5, l: 3.6 },
  { s: 32.4, d: -10, top: QUAY + 0.45, w: 2.5, l: 3.2 },
  { s: 32.6, d: -10, top: QUAY + 0.6, w: 2.5, l: 2.8 },
  { s: 30, d: 8, top: -0.6, w: 8, l: 10 },
];

/**
 * Where the bear starts in the yard, by name (the bear playground's spots and its films): each a little way short of
 * what it is for, facing it.
 */
export const YARD_SPOTS: Record<string, YardSpot> = {
  start: { s: 24, d: -8, top: QUAY, yaw: 0 },
  /** The runway: 45 m of open quay ahead, downstream. */
  runway: { s: 23, d: -16, top: QUAY, yaw: 0 },
  hang: { s: 28.3, d: -4, top: QUAY, yaw: 0 },
  boxes: { s: 37.7, d: -4, top: QUAY, yaw: 0 },
  steps: { s: 28.8, d: -10, top: QUAY, yaw: 0 },
  ramp: { s: 43, d: -4, top: QUAY, yaw: 0 },
  /** On the platform, 1.4 m short of its 1.2 m drop. */
  ledge: { s: 53.6, d: -4, top: QUAY + 1.2, yaw: 0 },
  /** On the 2 m box, 1.6 m short of its edge. */
  box2m: { s: 62.4, d: -4, top: QUAY + 2, yaw: 0 },
  /** At the quay's right edge, facing the open water. */
  pool: { s: 45, d: 2.4, top: QUAY, yaw: -PI / 2 },
  /** On the shelf, in 0.6 m of water. */
  shallows: { s: 26, d: 6.5, top: -0.6, yaw: 0 },
};

const at = (s: number, d = 0, yawOffset = 0) => ({ s, d, yawOffset });

/**
 * A working load on the starter raft (cells 1 m apart, x right, z toward the stern, the bow row at z = -1.5): a parcel
 * and a crate of jam jars fast under a net amidships, and letters, a stove, fish and a crate of chickens loose.
 */
const LOAD = [
  { kind: 'parcel', x: -0.25, z: -0.5, netted: true },
  { kind: 'fragile', x: 0.25, z: -0.5, netted: true },
  { kind: 'letters', x: -1, z: 0.5, yaw: 0.3 },
  { kind: 'heavy', x: 0, z: 0.5 },
  { kind: 'perishable', x: 1, z: -0.5, yaw: -0.2 },
  { kind: 'live', x: -1, z: -1.5 },
] as const;

/** The starter pile: three log bundles (one battered), two barrels, a plank deck, a net, a bumper and a lantern. */
const PILE = [
  { piece: 'log' }, { piece: 'log' }, { piece: 'log', hp: 36 }, { piece: 'barrel' }, { piece: 'barrel' },
  { piece: 'deck' }, { piece: 'net' }, { piece: 'bumper' }, { piece: 'lantern' },
] as const;
const SLIPWAY_AT = { s: 12, side: -1, pile: PILE } as const;

export const SCENARIOS: Record<string, Scenario> = {
  run: {
    name: 'run',
    description: 'The whole run: the post office\'s slipway in the head pool of the run\'s river, a 3 × 2 log raft held in its slip and six log bundles on its jetty. The bear builds the starter raft, pulls the lever, and the river takes it.',
    slipway: { s: POST_OFFICE.s, side: POST_OFFICE.side, pile: POST_OFFICE.pile.map((piece) => ({ piece })) },
    start: { raft: at(14), layout: POST_OFFICE.raft, carried: 0 },
  },
  drift: {
    name: 'drift',
    description: 'The starter log raft at the top of the run\'s river, at rest, the bear at its tiller: the run without the building.',
    start: { raft: at(14), layout: STARTER, carried: 0 },
  },
  bend: {
    name: 'bend',
    description: 'Moving with the water into the sample river\'s first bend, near the left bank.',
    river: 'sample',
    start: { raft: at(95, -6, 0.3), layout: STARTER, carried: 0.9 },
  },
  narrows: {
    name: 'narrows',
    description: 'Moving with the water just above the sample river\'s narrows, where it runs fastest.',
    river: 'sample',
    start: { raft: at(270, 4), layout: STARTER, carried: 1 },
  },
  barrels: {
    name: 'barrels',
    description: 'A light plank raft on four corner barrels: it rides high and rolls when the bear walks to a side.',
    start: { raft: at(14), layout: ['BDB', 'DDD', 'DDD', 'BDB'], carried: 0 },
  },
  lopsided: {
    name: 'lopsided',
    description: 'Logs on the left, planks on the right: nothing holds the right side up, so the raft lists to it.',
    start: { raft: at(14), layout: ['LLD', 'LLD', 'LLD', 'LLD'], bear: { x: 0, z: 0 }, carried: 0 },
  },
  planks: {
    name: 'planks',
    description: 'Planks and no floats: the wood alone barely holds the bear, so the deck rides awash.',
    start: { raft: at(14), layout: ['DDD', 'DDD', 'DDD', 'DDD'], carried: 0 },
  },
  big: {
    name: 'big',
    description: 'A 5 × 6 log raft, 30 cells and nearly four tonnes: the same oar turns it far more slowly.',
    start: { raft: at(14), layout: ['LLLLL', 'LLLLL', 'LLLLL', 'LLLLL', 'LLLLL', 'LLLLL'], carried: 0 },
  },
  flotsam: {
    name: 'flotsam',
    description: 'Driftwood in the first glide: a log bundle beside the raft drifts with it, and a barrel 50 m on waits by the bank until the raft draws near.',
    start: { raft: at(14), layout: STARTER, carried: 0 },
    driftwood: [{ s: 14, d: 4.5, yaw: 0.4, piece: 'log', hp: 0.8 }, { s: 64, d: -6, yaw: 1.2, piece: 'barrel' }],
  },
  ram: {
    name: 'ram',
    description: 'Moving with 3.5 m/s water straight at a big boulder: it hits square on, and the current pins it there.',
    river: 'rock',
    start: { raft: at(40), layout: STARTER, carried: 1 },
  },
  laden: {
    name: 'laden',
    description: 'The starter raft with a working load at the top of the run\'s river: a parcel and jam jars netted amidships, letters, a stove, fish and chickens loose.',
    start: { raft: at(14), layout: STARTER, carried: 0, nets: [[1, 1]], cargo: LOAD },
  },
  knock: {
    name: 'knock',
    description: 'The laden raft moving with 3.5 m/s water straight at the rock river\'s boulder: the loose cargo slides on and the chickens go over the bow, while the netted jam jars take the jolt and break.',
    river: 'rock',
    // The bear stands where it stood when this was tuned (on the stern's middle): pinned on the rock, which cells give
    // way, and when, turns on where its weight is.
    start: { raft: at(40), layout: STARTER, carried: 1, nets: [[1, 1]], cargo: LOAD, bear: { x: 0, z: 1.35 } },
  },
  falls: {
    name: 'falls',
    description: 'Moving with the water down the falls river: it tips over the lip of a 3 m waterfall, falls and lands in the plunge pool.',
    river: 'falls',
    start: { raft: at(60), layout: STARTER, carried: 1 },
  },
  plunge: {
    name: 'plunge',
    description: 'The laden raft over the falls river\'s 3 m waterfall: what is loose flies, what is netted holds.',
    river: 'falls',
    start: { raft: at(60), layout: STARTER, carried: 1, nets: [[1, 1]], cargo: LOAD },
  },
  fork: {
    name: 'fork',
    description: 'Moving with the water toward the fork river\'s island, square on its head: the water parts round it, fast and rocky on the left, slow on the right.',
    river: 'fork',
    start: { raft: at(40, -3), layout: STARTER, carried: 1 },
  },
  strainer: {
    name: 'strainer',
    description: 'Moving with the water into the strainer river\'s sharp bend, a little right of mid-river: the bend sets the raft toward its outside bank, where a fallen pine reaches 9 m out.',
    river: 'strainer',
    start: { raft: at(20, 2), layout: STARTER, carried: 1 },
  },
  bridge: {
    name: 'bridge',
    description: 'Moving with the water down the bridge river\'s glide toward a low footbridge on two piers, square on its middle span: the raft and the bear standing on it pass under; a bear jumping there meets the deck.',
    river: 'bridge',
    start: { raft: at(70), layout: STARTER, carried: 1 },
  },
  'low-bridge': {
    name: 'low-bridge',
    description: 'The same, under a bridge only 1.5 m over the water, lower than the bear standing on the raft: the deck knocks it off backward as the raft passes under.',
    river: 'lowbridge',
    start: { raft: at(70), layout: STARTER, carried: 1 },
  },
  dam: {
    name: 'dam',
    description: 'Moving with the water toward the dam river\'s island, a little right of its head: a beaver dam closes the slow channel on the right, so the river and the raft go left, down the fast channel.',
    river: 'dam',
    start: { raft: at(40, 3), layout: STARTER, carried: 1 },
  },
  'dam-pond': {
    name: 'dam-pond',
    description: 'The starter raft in the still pond behind the dam river\'s beaver dam, drifting toward it: it comes to rest against the dam.',
    river: 'dam',
    start: { raft: at(105, 13), layout: STARTER, carried: 0.5 },
  },
  whirlpool: {
    name: 'whirlpool',
    description: 'The starter raft moving with the water down the whirlpool river\'s glide, straight for the eye of a whirlpool turning at 2.3 m/s.',
    river: 'whirlpool',
    start: { raft: at(70, 5), layout: STARTER, carried: 1 },
  },
  lab: {
    name: 'lab',
    description: 'The water lab\'s river from the top: a glide, a bend, a rock garden, rapids, a 3 m waterfall and a wide pool.',
    river: 'lab',
    start: { raft: at(14), layout: STARTER, carried: 0 },
  },
  soaked: {
    name: 'soaked',
    description: 'Letters on a plank raft beside the bear at its stern corner: the corner goes awash, and the letters soak, float off and are ruined.',
    start: { raft: at(14), layout: ['DDD', 'DDD', 'DDD', 'DDD'], bear: { x: 1.2, z: 1.6 }, carried: 0, cargo: [{ kind: 'letters', x: 0.65, z: 1.6 }] },
  },
  rained: {
    name: 'rained',
    description: 'Letters under the net amidships and letters loose by the stern on the starter raft at rest, in a steady downpour: the loose ones go to pulp, the netted ones stay dry.',
    weather: 'rain',
    start: {
      raft: at(14),
      layout: STARTER,
      carried: 0,
      nets: [[1, 1]],
      cargo: [{ kind: 'letters', x: 0, z: -0.5, netted: true }, { kind: 'letters', x: -0.6, z: 1.2 }],
    },
  },
  drop: {
    name: 'drop',
    description: 'Jam jars dropped onto the deck from 1.5 m break; jam jars from 0.4 m and a parcel from 1.5 m do not.',
    start: {
      raft: at(14),
      layout: STARTER,
      carried: 0,
      cargo: [
        { kind: 'fragile', x: -1, z: -0.5, above: 1.5 },
        { kind: 'fragile', x: 1, z: -0.5, above: 0.4 },
        { kind: 'parcel', x: 0, z: -1.5, above: 1.5 },
      ],
    },
  },
  slipway: {
    name: 'slipway',
    description: 'The post office\'s slipway at the head of the slipway river: a 2 × 2 log raft with its tiller held in the slip, and the starter pile on the jetty. It stays there until the lever is pulled.',
    river: 'slipway',
    slipway: SLIPWAY_AT,
    start: { raft: at(14), layout: ['LL', 'LL'], carried: 0, bear: { x: 0, z: -0.4 } },
  },
  'slipway-build': {
    name: 'slipway-build',
    description: 'The slipway building itself: every two seconds a piece comes off the pile and goes in, the battered log too, then the lever is pulled and the raft floats off down the river.',
    river: 'slipway',
    slipway: SLIPWAY_AT,
    start: { raft: at(14), layout: ['LL', 'LL'], carried: 0, bear: { x: 0, z: -0.4 } },
    // The jetty is on the raft's left: it grows to the right, toward the channel, and forward.
    script: [
      { t: 2, build: 'log', at: [2, 0] },
      { t: 4, build: 'log', at: [2, 1] },
      { t: 6, build: 'barrel', at: [3, 0] },
      { t: 8, build: 'barrel', at: [3, 1] },
      { t: 10, build: 'deck', at: [0, -1] },
      { t: 12, build: 'log', at: [1, -1] },
      { t: 14, build: 'net', at: [1, 0] },
      { t: 16, build: 'bumper', at: [3, 0], side: 'right' },
      { t: 18, build: 'lantern', at: [3, 1] },
      { t: 21, launch: true },
    ],
  },
  overboard: {
    name: 'overboard',
    description: 'The bear in the water beside the starter raft, 0.7 m off its right side: Jump climbs back aboard.',
    start: { raft: at(14), layout: STARTER, carried: 0, bear: { x: 2.2, z: 0, swimming: true } },
  },
  'swim-back': {
    name: 'swim-back',
    description: 'The bear swimming 10 m behind the raft in the lab river\'s glide, both moving with the water, a parcel and letters aboard: it swims back and climbs aboard (or, swimming off upstream, the heron fetches it).',
    river: 'lab',
    start: {
      raft: at(14),
      layout: STARTER,
      carried: 1,
      bear: { x: 0, z: 12, swimming: true },
      cargo: [{ kind: 'parcel', x: -0.5, z: -0.5 }, { kind: 'letters', x: 0.5, z: -0.5 }],
    },
  },
  jumps: {
    name: 'jumps',
    description: 'The bear in the middle of a 5 × 6 log raft at rest at the top of the run\'s river: room to run, jump, long-jump and pound.',
    start: { raft: at(14), layout: ['LLLLL', 'LLLLL', 'LLLLL', 'LLLLL', 'LLLLL', 'LLLLL'], carried: 0, bear: { x: 0, z: 0 } },
  },
  spin: {
    name: 'spin',
    description: 'The bear standing off-centre on the starter raft as the raft spins at 1.5 rad/s at the top of the run\'s river: it rides the turn without creeping.',
    start: { raft: at(14), layout: STARTER, carried: 0, spin: 1.5, bear: { x: 0.8, z: -0.6 } },
  },
  carry: {
    name: 'carry',
    description: 'Letters, a parcel and a stove beside the bear on the starter raft, and a log afloat off its right side, all moving with the water: grab, carry, drop and throw.',
    start: {
      raft: at(14),
      layout: STARTER,
      carried: 1,
      cargo: [
        { kind: 'letters', x: -0.6, z: 1.2 },
        { kind: 'parcel', x: 0.75, z: 0.6 },
        { kind: 'heavy', x: 0, z: 0.1 },
      ],
    },
    driftwood: [{ s: 12.55, d: 2.35, yaw: 0, piece: 'log' }],
  },
  'dock-throw': {
    name: 'dock-throw',
    description: 'Moving with the water 30 m above the first dock, a little out from its tip, with a parcel and letters for its recipient on the deck: throw them into the basket (or onto the dock) on the way past.',
    start: {
      raft: at(14), layout: STARTER, carried: 1, near: { kind: 'dock', index: 0, before: 30, out: 3.5 },
      post: { contracts: [{ kind: 'parcel', dock: 'near' }, { kind: 'letters', dock: 'near' }] },
    },
  },
  mooring: {
    name: 'mooring',
    description: 'At rest alongside the first dock\'s tip, the bear on the deck\'s edge by its mooring post, a parcel for its recipient aboard: Use ties up and the raft holds, Use again casts off.',
    start: {
      raft: at(14), layout: STARTER, carried: 0, bear: { x: 1.1, z: -1 }, near: { kind: 'dock', index: 0, before: 0.6, out: 1.8 },
      post: { contracts: [{ kind: 'parcel', dock: 'near' }] },
    },
  },
  landing: {
    name: 'landing',
    description: 'Moving with the water 20 m above the first landing\'s trading post, with 40 coins and letters for a dock further down: moor at the post to shop, pick a boon and take contracts.',
    start: {
      raft: at(14), layout: STARTER, carried: 1, near: { kind: 'post', index: 0, before: 20, out: 4 },
      post: { coins: 40, contracts: [{ kind: 'letters', dock: 2 }] },
    },
  },
  crate: {
    name: 'crate',
    description: 'Moving with the water down the bridge river\'s glide, the bear at the raft\'s right bow: a treasure crate bobs 18 m ahead, just off the raft\'s right side. Grab takes it from the water as it comes by; it opens, and its 12 coins go to the purse.',
    river: 'bridge',
    encounters: { crates: [{ ahead: 18, d: 2.3, coins: 12 }] },
    start: { raft: at(40), layout: STARTER, carried: 1, bear: { x: 1.1, z: -1 } },
  },
  'otter-lift': {
    name: 'otter-lift',
    description: 'Moving with the water 50 m above the first landing\'s trading post, near its bank: a stranded otter waits on a rock 12 m ahead and hops aboard as the raft drifts by. Tie up at the trading post and it hops ashore and pays its fare: 10 coins, and a stamp.',
    encounters: { rider: { ahead: 12, side: 0, out: 4, fare: 10 } },
    start: { raft: at(14), layout: STARTER, carried: 1, near: { kind: 'post', index: 0, before: 50, out: 2 }, post: { coins: 20 } },
  },
  'otter-thieves': {
    name: 'otter-thieves',
    description: 'Moving with the water near the top of the run\'s river with three packages aboard, a parcel and letters under a net at the bow and a parcel loose: a family of otters watches from the near bank 30 m ahead, and one swims out to raid the raft. With the bear at the tiller it gets away with the loose parcel; the bear coming within 2.5 m of it scares it off.',
    encounters: { thieves: { ahead: 30, side: 0 } },
    start: {
      raft: at(60, 4), layout: STARTER, carried: 1, nets: [[1, 0]],
      post: { contracts: [{ kind: 'parcel', dock: 1 }, { kind: 'letters', dock: 1 }, { kind: 'parcel', dock: 2 }] },
    },
  },
  toll: {
    name: 'toll',
    description: 'Moving with the water down the bridge river\'s glide toward its footbridge, kept as a toll bridge: a keeper in a booth on the right bank takes 6 coins as the raft passes under.',
    river: 'bridge',
    encounters: { toll: { bridge: 0, side: 1, price: 6 } },
    start: { raft: at(70), layout: STARTER, carried: 1, post: { coins: 20 } },
  },
  rival: {
    name: 'rival',
    description: 'Moving with the water 80 m above the first landing\'s trading post, a rival courier bear on its small raft beside: it races the raft to the landing. Get there first for a bonus at the trading post; let it win and the post has a contract fewer.',
    encounters: { rival: { from: -1, pace: 1.05 } },
    start: { raft: at(14), layout: STARTER, carried: 1, near: { kind: 'post', index: 0, before: 80, out: 6 }, post: { coins: 20 } },
  },
  trader: {
    name: 'trader',
    description: 'At rest alongside a trader bear\'s raft anchored in the bridge river\'s glide, the bear by its mooring post and the raft\'s right bow log battered to 40 %: Use ties up and the trader\'s board opens, with a fresh log for the battered one for 4 coins, and a log and a net cheaper than a shop\'s.',
    river: 'bridge',
    encounters: { trader: { ahead: 1, side: 1 } },
    start: { raft: at(40, 5.7), layout: STARTER, carried: 0, bear: { x: 1.1, z: -1 }, battered: [[2, 0, 0.4]], post: { coins: 30 } },
  },
  iron: {
    name: 'iron',
    description: 'The starter raft built of iron-banded logs at the top of the run\'s river: the log bundle\'s float with 470 kg more iron on it, so it rides lower, and every cell takes 150 HP of knocks.',
    start: { raft: at(14), layout: ['III', 'III', 'III', 'III'], carried: 0 },
  },
  sail: {
    name: 'sail',
    description: 'The starter raft with a mast on its bow row, the sail set, at rest at the top of the lab river in a 7 m/s tailwind: the sail carries it down the glide faster than the water. The bear by the mast strikes it with Use.',
    river: 'lab',
    weather: 'tailwind',
    start: { raft: at(14), layout: STARTER, carried: 0, fittings: [{ piece: 'mast', at: [1, 0] }], bear: { x: 0, z: -1.2 } },
  },
  'mast-bridge': {
    name: 'mast-bridge',
    description: 'A mast with its sail set on the starter raft, moving with the water down the bridge river toward its footbridge 2.1 m over the water: the bear passes under, the mast meets the deck and breaks.',
    river: 'bridge',
    start: { raft: at(70), layout: STARTER, carried: 1, fittings: [{ piece: 'mast', at: [1, 0] }] },
  },
  'mast-struck': {
    name: 'mast-struck',
    description: 'The same with the mast struck, lowered along the deck: it passes under the footbridge with the raft.',
    river: 'bridge',
    start: { raft: at(70), layout: STARTER, carried: 1, fittings: [{ piece: 'mast', at: [1, 0], struck: true }] },
  },
  anchor: {
    name: 'anchor',
    description: 'The starter raft lying at anchor in the lab river\'s 2.1 m/s glide, the anchor down off its stern row beside the tiller and the bear by it: the line holds the raft where it lies. Use hauls the anchor up and the river takes the raft; Use again drops it.',
    river: 'lab',
    start: { raft: at(30), layout: STARTER, carried: 0, fittings: [{ piece: 'anchor', at: [0, 3], dropped: true }], bear: { x: -1, z: 1.1 } },
  },
  'anchor-rapids': {
    name: 'anchor-rapids',
    description: 'The starter raft moving with the sample river\'s narrows, where the water runs 5 m/s, its anchor just dropped: too fast to bite, it drags along the bed and only slows the raft.',
    river: 'sample',
    start: { raft: at(300), layout: STARTER, carried: 1, fittings: [{ piece: 'anchor', at: [0, 3], dropped: true }] },
  },
  lantern: {
    name: 'lantern',
    description: 'Two lanterns on the starter raft, moving with the lab river\'s glide: at night (?time=22) each lights the river round the raft, the deck, the bear and the packages.',
    river: 'lab',
    start: {
      raft: at(14),
      layout: STARTER,
      carried: 1,
      fittings: [{ piece: 'lantern', at: [0, 0] }, { piece: 'lantern', at: [2, 2] }],
      cargo: [{ kind: 'parcel', x: 0.3, z: -0.4 }, { kind: 'letters', x: -0.6, z: 0.6, yaw: 0.3 }],
    },
  },
  'heavy-moor': {
    name: 'heavy-moor',
    description: 'At rest alongside the first dock\'s tip, the bear on the deck\'s edge by its mooring post and a stove for the dock\'s recipient at its feet. A stove will not throw: tie up, pick it up, turn to the dock and set it down, and the bear heaves it up onto the dock.',
    start: {
      raft: at(14), layout: STARTER, carried: 0, bear: { x: 1.1, z: -1 }, near: { kind: 'dock', index: 0, before: 0.6, out: 1.8 },
      post: { contracts: [{ kind: 'heavy', dock: 'near', at: { x: 1.1, z: -1.6 } }] },
    },
  },
  perishable: {
    name: 'perishable',
    description: 'The starter raft at the top of the run\'s river with fish for the second dock and honey for the third: what each pays falls by a fifth every minute from the start, and at nothing it has spoiled.',
    start: {
      raft: at(14), layout: STARTER, carried: 0,
      post: { contracts: [{ kind: 'perishable', dock: 1 }, { kind: 'perishable', dock: 2, item: 1 }] },
    },
  },
  chickens: {
    name: 'chickens',
    description: 'A crate of chickens for the second dock dropped onto the starter raft\'s bow from a metre up: it bursts open and its four chickens run loose about the deck, hopping and flapping. Grab by one puts it back in the crate; any that go over the side are lost.',
    start: {
      raft: at(14), layout: STARTER, carried: 0, bear: { x: 0, z: 1.2 },
      post: { contracts: [{ kind: 'live', dock: 1, at: { x: 0, z: -1.2, above: 1 } }] },
    },
  },
  'express-late': {
    name: 'express-late',
    description: 'Moving with the water 60 m above the first landing\'s trading post, near the end of the first stretch, with an express parcel for the first dock of the next: it was due before this landing, so it fails late as the raft drifts in.',
    start: {
      raft: at(14), layout: STARTER, carried: 1, near: { kind: 'post', index: 0, before: 60, out: 4 },
      post: { contracts: [{ kind: 'parcel', dock: 2, express: true }] },
    },
  },
  menagerie: {
    name: 'menagerie',
    description: 'For the gallery: every new package on a wider raft at rest at the top of the run\'s river (a stove and an anvil, a fish crate and a honey pot, an express parcel with its ribbon and a crate of chickens), and a second crate dropped from a metre that bursts and lets its chickens loose.',
    start: {
      raft: at(14), layout: ['LLLL', 'LLLL', 'LLLL', 'LLLL'], carried: 0, bear: { x: 1.4, z: 1.4 },
      cargo: [
        { kind: 'heavy', x: -1.4, z: -1.4 },
        { kind: 'heavy', x: -0.5, z: -1.5, item: 1, yaw: 0.4 },
        { kind: 'perishable', x: 0.5, z: -1.4, yaw: -0.2 },
        { kind: 'perishable', x: 1.4, z: -1.4, item: 1 },
        { kind: 'parcel', x: -1.4, z: -0.3, express: true, yaw: 0.3 },
        { kind: 'live', x: 1.3, z: 0.3, yaw: -0.3 },
        { kind: 'letters', x: -1.4, z: 0.7, express: true },
        { kind: 'live', x: -0.2, z: 0.1, above: 1 },
      ],
    },
  },
  sinking: {
    name: 'sinking',
    description: 'The barrel raft with more stones than its floats can hold: it goes under within seconds.',
    start: { raft: at(14), layout: ['BDB', 'DDD', 'DDD', 'BDB'], ballast: [{ x: 0, z: -0.5, kg: 1300 }], carried: 0 },
  },
  yard: {
    name: 'yard',
    description: 'The bear\'s yard on a still pond, for playing and filming the bear: a quay with a runway, a 2.2 m wall to hang from, boxes, steps, a ramp up onto a platform, a 2 m box, a shelf to wade on and open water, where a 4 × 6 log raft lies still. It never ends.',
    river: 'yard',
    blocks: YARD_BLOCKS,
    endless: true,
    start: { raft: at(60, 12), layout: ['LLLL', 'LLLL', 'LLLL', 'LLLL', 'LLLL', 'LLLL'], carried: 0, ashore: YARD_SPOTS.start },
  },
};

export const DEFAULT_SCENARIO = 'run';

export function scenario(name: string): Scenario {
  const s = SCENARIOS[name];
  if (!s) throw new Error(`unknown scenario "${name}" (known: ${Object.keys(SCENARIOS).join(', ')})`);
  return s;
}
