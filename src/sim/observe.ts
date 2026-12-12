// What a bot (or an agent) sees: plain numbers about the bear, the raft and the river ahead. Bots decide from this
// alone and answer with an InputFrame, exactly as a person would.
import type { RiverField } from './river/field.ts';

export interface RaftObservation {
  x: number;
  y: number;
  z: number;
  yaw: number;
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
  /** Holding the helm: the stick steers instead of walking. Use toggles it. */
  steering: boolean;
}

export interface Observation {
  tick: number;
  time: number;
  seed: number;
  raft: RaftObservation;
  rider: RiderObservation;
  /** The view's yaw: the stick's "up" points this way. */
  viewYaw: number;
  /** The river, for looking ahead (read-only). */
  river: RiverField;
  outcome: string | null;
}
