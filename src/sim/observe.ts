// What a bot (or an agent) sees: plain numbers about the bear, the raft and the river ahead. Bots decide from this
// alone and answer with an InputFrame, exactly as a person would.
import type { RiverField } from './river/field.ts';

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

/** The bear's stand-in on the deck (M2 brings the bear). */
export interface RiderObservation {
  /** Its feet, in the raft's frame: x to the right, z toward the stern. */
  x: number;
  z: number;
  /** m/s over the deck. */
  speed: number;
  /** At the tiller or stepping to its grip: the stick works the oar instead of walking. Use takes and leaves it. */
  steering: boolean;
  /** At the grip with hold of the oar. */
  atTiller: boolean;
  /** Near enough to the grip for Use to take the tiller. */
  nearTiller: boolean;
}

/** A piece afloat besides the raft: driftwood, or cells broken off it. */
export interface AfloatObservation {
  id: number;
  /** The middle of its cells, in the world, and how far that is from the raft's middle (m). */
  x: number;
  z: number;
  distance: number;
  cells: number;
  /** Its first cell's piece: log, barrel or deck. */
  kind: string;
  /** Broken off the raft, or driftwood. */
  from: 'raft' | 'river';
  /** Driftwood still waiting in the slack water for the raft to draw near. */
  snagged: boolean;
}

/** A package (docs/GAME-DESIGN.md §6). */
export interface CargoObservation {
  id: number;
  /** letters, parcel, fragile, heavy, perishable or live. */
  kind: string;
  /** On the raft, in the river beside it, or gone (sunk, or drifted out of reach). */
  where: 'aboard' | 'overboard' | 'lost';
  /** Held fast under a net. */
  netted: boolean;
  /** Where it is in the world (0, 0 once lost), and on the deck in the raft's frame while aboard. */
  x: number;
  z: number;
  deck: { x: number; z: number } | null;
  /** 1 whole, 0 broken (fragile, jolted over 4 m/s) or ruined (letters, 2 s wet). */
  condition: number;
  /** s it has been wet. */
  wet: number;
}

/** The tiller: where its grip is (raft frame), and the water's push on its blade last tick (N, raft frame). */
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
  rider: RiderObservation;
  tiller: TillerObservation;
  /** Everything afloat the sim keeps besides the raft (within LOOSE.range of it), nearest first. */
  afloat: AfloatObservation[];
  /** Every package the run started with. */
  cargo: CargoObservation[];
  /** The view's yaw: the stick's "up" points this way. */
  viewYaw: number;
  /** The river, for looking ahead (read-only). */
  river: RiverField;
  outcome: string | null;
}
