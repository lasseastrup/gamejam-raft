// The two climbs' root motion (docs/BEAR.md §3): the one place a clip shapes movement. The bear build bakes each climb's
// root path into rules/climbs.json (forward and up from where the climb starts, facing the edge, over its duration),
// with where the edge stands from the start; the sim plays that path back exactly, so the animation and the body
// agree. The hang pose's offset from the edge comes from the same file.
import CLIMBS from '../rules/climbs.json' with { type: 'json' };

export type ClimbName = 'Climb_Low' | 'Climb_High';

export interface ClimbClip {
  name: ClimbName;
  /** s. */
  duration: number;
  /** Where the edge stands from the root at the start: m ahead of it and above it. */
  edge: { forward: number; up: number };
  /** [s, m forward, m up] from the root's start, in order of time. */
  path: readonly (readonly number[])[];
}

export const CLIMB: Record<ClimbName, ClimbClip> = {
  Climb_Low: { name: 'Climb_Low', ...CLIMBS.Climb_Low },
  Climb_High: { name: 'Climb_High', ...CLIMBS.Climb_High },
};

/** Hanging, the edge is this far ahead of the bear's root and above it (m). */
export const HANG: { forward: number; up: number } = CLIMBS.hang;

/** The climb that fits an edge `rise` m above the bear's feet: the one whose edge stands nearest that height. */
export function climbFor(rise: number): ClimbClip {
  const low = CLIMB.Climb_Low, high = CLIMB.Climb_High;
  return Math.abs(rise - low.edge.up) <= Math.abs(rise - high.edge.up) ? low : high;
}

/** The root's offset (m forward, m up) `t` s into the climb, between the path's samples. */
export function rootAt(clip: ClimbClip, t: number, out: { forward: number; up: number }): { forward: number; up: number } {
  const path = clip.path;
  const last = path.length - 1;
  if (t <= path[0][0]) {
    out.forward = path[0][1];
    out.up = path[0][2];
    return out;
  }
  if (t >= path[last][0]) {
    out.forward = path[last][1];
    out.up = path[last][2];
    return out;
  }
  // The samples are evenly spaced, so the one before t is found directly; the search covers uneven ones too.
  let i = Math.min(last - 1, Math.max(0, Math.floor((t / clip.duration) * last)));
  while (i > 0 && path[i][0] > t) i--;
  while (i < last - 1 && path[i + 1][0] <= t) i++;
  const a = path[i], b = path[i + 1];
  const k = b[0] > a[0] ? (t - a[0]) / (b[0] - a[0]) : 0;
  out.forward = a[1] + (b[1] - a[1]) * k;
  out.up = a[2] + (b[2] - a[2]) * k;
  return out;
}
