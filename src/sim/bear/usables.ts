// Things the bear uses with Use: each has a point in some body's frame (or the world), a reach, and what using it
// does. A station (the tiller) takes the bear: it steps to the point and works it until Use or Jump lets go. The
// slipway's lever acts once: it launches the raft. The mooring posts plug in here as they come.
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
  /** For a usable that is not a station: what Use does. */
  act?(): void;
  /** Whether it can be used now. */
  ready?(): boolean;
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
