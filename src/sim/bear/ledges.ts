// Edges the bear can catch, hang from and climb onto, found by probing the physics world, so anything with a flat top
// and a face counts: the raft's deck from the water, a loose log, a dock, a crate stack. An edge is kept in the frame
// of the body it belongs to, so it moves with a raft.
import { cos, PI, wrapAngle } from '../core/dmath.ts';
import { forwardOf, rotate, yawOf, yawOfQuat } from '../core/frames.ts';
import type { RigidBody } from '../physics/rapier.ts';
import { BEAR, EDGE } from '../rules/bear.ts';
import type { BearBody, RayHit } from './body.ts';
import type { Vec3 } from './types.ts';

/** An edge: a point on its top at its face, and the yaw that faces it, in its body's frame (the world's if fixed). */
export interface Ledge {
  body: RigidBody | null;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

const FLAT = cos((BEAR.maxSlope * PI) / 180);
const tmp = { x: 0, y: 0, z: 0 };

/** The edge at world point (x, y, z), facing `yaw` in the world, kept in `body`'s frame. */
export function ledgeAt(body: RigidBody | null, x: number, y: number, z: number, yaw: number): Ledge {
  const b = body && body.isDynamic() ? body : null;
  if (!b) return { body: null, x, y, z, yaw };
  const t = b.translation(), q = b.rotation();
  rotate({ x: -q.x, y: -q.y, z: -q.z, w: q.w }, x - t.x, y - t.y, z - t.z, tmp);
  return { body: b, x: tmp.x, y: tmp.y, z: tmp.z, yaw: wrapAngle(yaw - yawOfQuat(q)) };
}

/** Where an edge is in the world now, and the yaw facing it. */
export function ledgeWorld(l: Ledge, out: Vec3): { yaw: number } {
  const b = l.body;
  if (!b) {
    out.x = l.x;
    out.y = l.y;
    out.z = l.z;
    return { yaw: l.yaw };
  }
  const t = b.translation(), q = b.rotation();
  rotate(q, l.x, l.y, l.z, out);
  out.x += t.x;
  out.y += t.y;
  out.z += t.z;
  return { yaw: wrapAngle(l.yaw + yawOfQuat(q)) };
}

/** A face (a wall-like hit) at a top's height: its point at the top, and the yaw facing into it. */
function faceEdge(body: BearBody, from: Vec3, dx: number, dz: number, top: RayHit, length: number): { hit: RayHit; yaw: number } | null {
  const face = body.cast(from.x, top.y - 0.06, from.z, dx, 0, dz, length);
  if (!face || Math.abs(face.normal.y) > 0.6) return null;
  return { hit: face, yaw: yawOf(-face.normal.x, -face.normal.z) };
}

/**
 * Falling with empty paws: an edge whose top the bear's paws passed this tick (from `handsBefore` down to
 * `handsAfter` m), in front of it within EDGE.grabReach of its middle. Null if none.
 */
export function ledgeAhead(body: BearBody, yaw: number, handsBefore: number, handsAfter: number): Ledge | null {
  const f = forwardOf(yaw);
  const feet = body.feet;
  for (const d of [BEAR.radius + 0.08, (BEAR.radius + EDGE.grabReach) / 2, EDGE.grabReach]) {
    const top = body.down(feet.x + f.x * d, feet.z + f.z * d, handsBefore + 0.05, handsAfter - 0.05);
    if (!top || top.normal.y < FLAT) continue;
    const face = faceEdge(body, feet, f.x, f.z, top, d + 0.05);
    if (!face || face.hit.distance > EDGE.grabReach) continue;
    return ledgeAt(face.hit.body ?? top.body, face.hit.x, top.y, face.hit.z, face.yaw);
  }
  return null;
}

/** An edge to climb out of the water onto, the climb's rise (m above the feet) and how far its face is (m). */
export interface ClimbOut {
  ledge: Ledge;
  rise: number;
  distance: number;
}

/**
 * Swimming: the nearest edge whose face is within EDGE.climbReach of the bear's middle and whose top is
 * EDGE.climbRise above its feet (the raft's deck, a log, a dock), looking around it from its facing. `waterline` is
 * the surface's height.
 */
export function climbEdge(body: BearBody, yaw: number, waterline: number): ClimbOut | null {
  const feet = body.feet;
  let best: ClimbOut | null = null;
  for (let k = 0; k < 8; k++) {
    const f = forwardOf(yaw + (k * PI) / 4);
    const face = body.cast(feet.x, waterline + 0.05, feet.z, f.x, 0, f.z, EDGE.climbReach);
    if (!face || Math.abs(face.normal.y) > 0.6) continue;
    if (best && face.distance >= best.distance) continue;
    // The top, a hand's width in from the face.
    const ix = face.x - face.normal.x * 0.12, iz = face.z - face.normal.z * 0.12;
    const top = body.down(ix, iz, feet.y + EDGE.climbRise[1] + 0.3, feet.y + EDGE.climbRise[0] - 0.05);
    if (!top || top.normal.y < FLAT) continue;
    const rise = top.y - feet.y;
    if (rise < EDGE.climbRise[0] || rise > EDGE.climbRise[1]) continue;
    const at = faceEdge(body, feet, f.x, f.z, top, EDGE.climbReach + 0.2);
    const hit = at?.hit ?? face;
    best = {
      ledge: ledgeAt(hit.body ?? top.body, hit.x, top.y, hit.z, at?.yaw ?? yawOf(-face.normal.x, -face.normal.z)),
      rise,
      distance: face.distance,
    };
  }
  return best;
}

/**
 * Hanging, shimmying: the same edge `along` m to the side (positive to the bear's right), if it goes on there.
 * Returns the edge there (world point and facing), or null where it ends.
 */
export function edgeBeside(body: BearBody, edge: Vec3, yaw: number, along: number): { x: number; y: number; z: number; yaw: number } | null {
  const f = forwardOf(yaw);
  // Right of the facing is its forward turned a quarter clockwise.
  const rx = -f.z, rz = f.x;
  const px = edge.x + rx * along, pz = edge.z + rz * along;
  const top = body.down(px + f.x * 0.1, pz + f.z * 0.1, edge.y + 0.2, edge.y - 0.2);
  if (!top || top.normal.y < FLAT) return null;
  const from = { x: px - f.x * 0.5, y: top.y, z: pz - f.z * 0.5 };
  const face = faceEdge(body, from, f.x, f.z, top, 0.8);
  if (!face) return null;
  return { x: face.hit.x, y: top.y, z: face.hit.z, yaw: face.yaw };
}
