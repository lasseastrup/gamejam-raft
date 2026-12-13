// What a bot (or an agent) sees: plain numbers about the bear, the raft and the river ahead. Bots decide from this
// alone and answer with an InputFrame, exactly as a person would.
import type { BearObservation } from './bear/types.ts';
import type { ChickenObservation } from './cargo/live.ts';
import type { EncountersObservation } from './encounters/encounters.ts';
import type { PostObservation } from './post/post.ts';
import type { Slot } from './raft/build.ts';
import type { RigObservation } from './raft/rig.ts';
import type { RiverField } from './river/field.ts';
import type { WeatherSnapshot } from './weather/weather.ts';

export interface RaftObservation {
  /** The middle of its deck (of the cells it still has), in the world. */
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** rad/s about the vertical: positive turns left (counter-clockwise seen from above), as yaw does. */
  yawRate: number;
  vx: number;
  vz: number;
  speed: number;
  /** Position along (s) and across (d) the river, and the channel's half width there. */
  s: number;
  d: number;
  halfWidth: number;
  /** The water's speed at the raft. */
  flowSpeed: number;
  cells: number;
  /** Cells broken off or carried off with them so far this run. */
  cellsLost: number;
  /** 0 to 1: the most worn cell's HP as a share of its piece's. */
  weakest: number;
  /** m: the hull's width and length, across the cells it still has. */
  beam: number;
  length: number;
  /** Degrees: the right side down (+) or up (-), and the bow down (+) or up (-). */
  heel: number;
  trim: number;
  /** m: the lowest cell's deck above the water; below zero it is awash. */
  freeboard: number;
  /** kg: the raft and everything aboard. */
  mass: number;
  /** kg: what its hull could hold up with every part under water. */
  displacement: number;
  /** 0 to 1: the share of that the water holds up now (mass / displacement at rest). */
  load: number;
}

export type { BearObservation, GrabbableObservation } from './bear/types.ts';

/** Building: the slipway's slip and lever, where the piece in the bear's paws would go, and the raft's cells. */
export interface BuildObservation {
  /** The slipway's slip holds the raft (the lever not pulled yet). */
  held: boolean;
  /** The scenario builds the raft and pulls the lever itself (slipway-build): bots leave the post office to it. */
  scripted: boolean;
  /** The lever's foot, in the world and in the raft's frame, while the raft is held; else null. */
  lever: { x: number; z: number; rx: number; rz: number } | null;
  /** Where Grab would build the piece in the bear's paws, from where it stands and faces, and whether it may; else null. */
  ghost: Slot | null;
  /** The raft's cells, each's middle in its own frame (x right, z toward the stern). */
  cells: { i: number; j: number; x: number; z: number; kind: string }[];
  /** The raft's side against the jetty while held (-1 left, 1 right), where it may not grow; else null. */
  jetty: -1 | 1 | null;
  /** What lies on the slipway's pile, each where it lies in the world (spot: its id among the grabbables); else empty. */
  pile: { spot: number; piece: string; x: number; z: number }[];
}

/** A piece afloat besides the raft: driftwood, cells broken off it, or a piece the bear set down. */
export interface AfloatObservation {
  id: number;
  /** The middle of its cells, in the world, and how far that is from the raft's middle (m). */
  x: number;
  z: number;
  distance: number;
  cells: number;
  /** Its first cell's piece: log, barrel or deck. */
  kind: string;
  /** Broken off the raft, driftwood, or set down by the bear. */
  from: 'raft' | 'river' | 'bear';
  /** Driftwood still waiting in the slack water for the raft to draw near. */
  snagged: boolean;
}

/** A package (docs/GAME-DESIGN.md §6). */
export interface CargoObservation {
  id: number;
  /** letters, parcel, fragile, heavy, perishable or live. */
  kind: string;
  /** On the raft, in the river beside it, in the bear's paws, gone (sunk, or drifted out of reach) or delivered. */
  where: 'aboard' | 'overboard' | 'carried' | 'lost' | 'delivered';
  /** Held fast under a net. */
  netted: boolean;
  /** Where it is in the world (0, 0 once lost), and on the deck in the raft's frame while aboard. */
  x: number;
  z: number;
  deck: { x: number; z: number } | null;
  /** 1 whole, 0 broken (fragile, jolted over 4 m/s) or ruined (letters, 2 s wet or rained on unnetted too long). */
  condition: number;
  /** s it has been wet. */
  wet: number;
  /** Due before the next landing (sim/post); what it is, of its kind's ITEMS; chickens in it, for a crate of them. */
  express: boolean;
  item: number;
  inside: number;
}

/**
 * The tiller: where the bear stands to work it (raft frame: forward of the post and to its right, TILLER.grip), and the
 * water's push on its blade last tick (N, raft frame).
 */
export interface TillerObservation {
  x: number;
  z: number;
  fx: number;
  fz: number;
}

export interface Observation {
  tick: number;
  time: number;
  seed: number;
  raft: RaftObservation;
  /** The bear: its state, where it is, in the water or not, what it carries and what it could grab (bear/types.ts). */
  bear: BearObservation;
  tiller: TillerObservation;
  build: BuildObservation;
  /** Everything afloat the sim keeps besides the raft (within LOOSE.range of it), nearest first. */
  afloat: AfloatObservation[];
  /** Every package the run started with. */
  cargo: CargoObservation[];
  /** Chickens out of their crates (cargo/live.ts). */
  chickens: ChickenObservation[];
  /** The view's yaw: the stick's "up" points this way. */
  viewYaw: number;
  /** The river, for looking ahead (read-only). */
  river: RiverField;
  /** The run's loop: phase, clock, coins, contracts, the open board and its offers, every dock (sim/post). */
  post: PostObservation;
  /** What the run meets on the way: crates adrift, the otters, the toll, the rival and the trader (sim/encounters). */
  encounters: EncountersObservation;
  /** The weather at the raft: sky, rain, the wind, fog banks near, the storm, the last lightning (sim/weather). */
  weather: WeatherSnapshot;
  /** The raft's masts and anchors: how many, sails set, an anchor over the side (raft/rig.ts). */
  rig: RigObservation;
  outcome: string | null;
}
