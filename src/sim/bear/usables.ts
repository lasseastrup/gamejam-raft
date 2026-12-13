// Things the bear uses with Use: each has a point in some body's frame (or the world), a reach, and what using it
// does. A station takes the bear: it steps to the point and works it. At the tiller it stays until Use or Jump lets
// go; at a station with a job (the mast, the anchor: raft/rig.ts) it does the job once it gets there, works at it a
// moment and steps off by itself. The slipway's lever and the mooring posts act once.
import type { RigidBody } from '../physics/rapier.ts';
import type { Raft } from '../raft/raft.ts';
import { SLIPWAY } from '../rules/build.ts';
import { TILLER } from '../rules/raft.ts';
import type { Slipway } from '../structures/slipway.ts';
import type { Vec3 } from './types.ts';

export interface Usable {
  name: string;
  /** The body its point is on; null for one fixed in the world. */
  body(): RigidBody | null;
  /** Where the bear stands to use it, in that body's frame (the world's if fixed). */
  point(out: Vec3): Vec3;
  /** m from the bear's feet to the point within which Use reaches it. */
  reach: number;
  /** A station holds the bear (bear/states/station.ts); anything else acts once. */
  station: boolean;
  /** The yaw the bear faces at a station, in the body's frame. */
  facing?: number;
  /**
   * A station with a job: s the bear works at it once it gets to its point, before it steps off by itself. Without
   * it the station holds the bear until it lets go (the tiller).
   */
  work?: number;
  /** What Use does: at once for a usable that is not a station; for a station with a job, when the bear gets there. */
  act?(): void;
  /** Whether it can be used now: a station that stops being ready (it broke, or went with its cell) lets go of the bear. */
  ready?(): boolean;
  /** Its state in a word, for the HUD and bots: a sail 'set' or 'struck', an anchor 'up', 'down' or 'dragging'. */
  status?(): string;
}

/** The tiller: the bear steps to its grip and the stick works the oar (raft/tiller.ts), facing the bow. */
export function tillerUsable(raft: Raft): Usable {
  return {
    name: 'tiller',
    body: () => raft.body,
    point: (out) => {
      out.x = raft.tiller.grip.x;
      out.y = 0;
      out.z = raft.tiller.grip.z;
      return out;
    },
    reach: TILLER.reachToUse,
    station: true,
    facing: 0,
  };
}

/**
 * The slipway's lever: pulled (Use within SLIPWAY.lever.reach of its foot, from the jetty or from the raft's corner by
 * it), it launches the held raft. Its point is its foot on the deck, so the reach is measured at the bear's feet.
 */
export function leverUsable(slipway: Slipway, pull: () => void): Usable {
  return {
    name: 'lever',
    body: () => null,
    point: (out) => slipway.leverFoot(out),
    reach: SLIPWAY.lever.reach,
    station: false,
    act: pull,
    ready: () => slipway.held,
  };
}
