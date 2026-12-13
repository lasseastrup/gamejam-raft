// What the bear hands over each tick (docs/BEAR.md §5): its state, its pose in the world and on what it stands, its
// motion and what it carries, and the tick's events. The animation runtime (src/render/bear) and the stand-in read
// this; nothing flows back.

/** The controller's states (bear/states/, with every transition in bear/transitions.ts). */
export type BearState =
  | 'ground'
  | 'air'
  | 'longJump'
  | 'pound'
  | 'dive'
  | 'slide'
  | 'hang'
  | 'climb'
  | 'swim'
  | 'station'
  | 'stunned'
  | 'teeter';

/** Ground or water: a tick of the controller works on one of these. */
export const BEAR_STATES: readonly BearState[] = [
  'ground', 'air', 'longJump', 'pound', 'dive', 'slide', 'hang', 'climb', 'swim', 'station', 'stunned', 'teeter',
];

/**
 * How it carries what it holds (docs/BEAR.md §5): a light package low in one paw, a piece held high in both, a heavy
 * package held high in both on slow legs.
 */
export type CarryStyle = 'none' | 'low' | 'high' | 'heavy';

/**
 * Something the bear can hold: a package (cargo/cargo.ts) by its id, a piece afloat (raft/loose.ts) by its id, or a
 * piece on the slipway's pile (structures/slipway.ts) by its spot.
 */
export interface ItemRef {
  /** A crate is never held: taking one up opens it (sim/encounters). */
  kind: 'package' | 'piece' | 'pile' | 'crate';
  id: number;
}

export type TakeOffKind = 'jump' | 'longJump' | 'hop' | 'climbOut' | 'walkOff' | 'knocked';

/** Something that happened to the bear this tick, for animation and sound. */
export type BearEvent =
  | { type: 'tookOff'; kind: TakeOffKind }
  | { type: 'landed'; impactVy: number }
  | { type: 'pounded'; impactVy: number }
  | { type: 'dove' }
  | { type: 'caught'; item: ItemRef }
  | { type: 'pickedUp'; item: ItemRef }
  | { type: 'caughtChicken' }
  | { type: 'putDown'; item: ItemRef }
  | { type: 'threw'; item: ItemRef; aim: number }
  | { type: 'grabbedEdge' }
  | { type: 'climbed' }
  | { type: 'splashed'; speed: number }
  | { type: 'stumbled'; jolt: number }
  | { type: 'knocked'; jolt: number }
  | { type: 'gotUp' }
  | { type: 'steppedOnStation'; station: string }
  | { type: 'steppedOffStation'; station: string }
  | { type: 'rescued'; took: ItemRef | null };

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** The bear for the renderer: plain data, safe to keep and interpolate between. */
export interface BearSnapshot {
  tick: number;
  state: BearState;
  /** s since it entered the state. */
  stateTime: number;
  /** The step within the state: pound tuck|slam, climb low|high, stunned down|up; else the throw's windup|release|follow. */
  phase: string | null;
  /** Its feet (the bottom of the capsule) in the world, and its facing (0 faces -z, core/frames.ts). */
  x: number;
  y: number;
  z: number;
  yaw: number;
  /**
   * The same pose in the frame of the body it rides (stands on, hangs from or works): that body's Rapier handle, or -1
   * for none or a fixed one. On a fast raft the renderer places the bear on the interpolated raft from these.
   */
  groundBody: number;
  lx: number;
  ly: number;
  lz: number;
  lyaw: number;
  grounded: boolean;
  groundNormal: Vec3;
  /** m/s relative to what it stands on (the water while swimming, the ground it left while in the air), world axes. */
  vx: number;
  vy: number;
  vz: number;
  /** m/s: the planar velocity the stick asks for, world axes. */
  wantX: number;
  wantZ: number;
  carry: CarryStyle;
  /** The item held, or -1, and what it was when picked up: a package, a piece afloat, or a piece off the pile. */
  carried: number;
  carriedKind: ItemRef['kind'] | null;
  /** A piece in its paws to build in (the renderer draws it there): what it is, and its HP as a share (1 unhurt). */
  carriedPiece: { piece: string; hp: number } | null;
  /** The throw's aim, 0 to 1, while Throw is held or a throw is under way. */
  aim: number;
  /** The edge while hanging, climbing or teetering: a point on its top at its face, and the yaw facing it. */
  edge: { x: number; y: number; z: number; yaw: number } | null;
  /**
   * At a station: which (tiller, mast, anchor), where it stands to work it (world), the oar's sweep (-1 to 1), and the
   * station's state in a word (bear/usables.ts Usable.status), or null.
   */
  station: { name: string; x: number; y: number; z: number; sweep: number; status: string | null } | null;
  /** In the water (swimming or wading): the surface's height and the water's depth at the bear. */
  water: { surface: number; depth: number } | null;
  /** The last jolt above JOLT.push: the ground's acceleration at its feet (m/s², x and z) and its size. */
  jolt: { x: number; z: number; magnitude: number };
  events: BearEvent[];
}

/** A grabbable thing near the bear, for bots and agents. */
export interface GrabbableObservation extends ItemRef {
  /** Where it is in the world, and how far from the bear's middle to its side (m). */
  x: number;
  z: number;
  distance: number;
  /** A piece's kind (log, barrel, deck, net, ...); null for a package. */
  piece: string | null;
  /** Grab could pick it up now. */
  inReach: boolean;
  /**
   * Within CARRY.ahead degrees of its facing. Grab takes the nearest in reach that is ahead of it, or failing that the
   * nearest in reach.
   */
  ahead: boolean;
}

/** The bear for bots and agents (src/sim/observe.ts). */
export interface BearObservation {
  state: BearState;
  /** Its feet in the world. */
  wx: number;
  wy: number;
  wz: number;
  /** Its feet in the raft's frame (x right, z toward the stern), wherever it is. */
  x: number;
  z: number;
  /** The way it faces, in the world (a yaw of 0 faces -z): a throw flies this way. */
  yaw: number;
  /** m/s relative to what it stands on (the water while swimming). */
  speed: number;
  /** Standing on, hanging from or working something on the raft. */
  onRaft: boolean;
  /** Swimming or wading. */
  inWater: boolean;
  swimming: boolean;
  /** At the tiller or stepping to its grip: the stick works the oar instead of walking. Use takes and leaves it. */
  steering: boolean;
  /** At the grip with hold of the oar. */
  atTiller: boolean;
  /** Near enough to the grip for Use to take the tiller. */
  nearTiller: boolean;
  /** The usable Use would act on now, by name, or null, and its state in a word (a sail 'set'), or null. */
  nearUsable: string | null;
  nearStatus: string | null;
  /** The station it is at (tiller, mast, anchor), or null, and that station's state in a word, or null. */
  station: string | null;
  stationStatus: string | null;
  carry: CarryStyle;
  carrying: ItemRef | null;
  /** Jump now would climb out of the water onto an edge (the raft's). */
  canClimb: boolean;
  /** Seconds it has been farther than RESCUE.distance from the raft (the heron comes at RESCUE.seconds). */
  away: number;
  /** Packages and pieces it could pick up, nearest first (within 10 m). */
  grabbables: GrabbableObservation[];
}
