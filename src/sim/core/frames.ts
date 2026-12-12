// Directions and yaw. The world is three.js's: y up, and a yaw of 0 faces -z, with positive yaw turning toward -x
// (counter-clockwise seen from above), as a rotation about +y does. "Right" of a heading is its forward turned a
// quarter clockwise.
import { atan2, cos, sin } from './dmath.ts';

export interface Dir2 {
  x: number;
  z: number;
}

/** The unit forward vector of a yaw. */
export function forwardOf(yaw: number): Dir2 {
  return { x: -sin(yaw), z: -cos(yaw) };
}

/** The unit right vector of a yaw. */
export function rightOf(yaw: number): Dir2 {
  return { x: cos(yaw), z: -sin(yaw) };
}

/** The yaw that faces along (x, z). */
export function yawOf(x: number, z: number): number {
  return atan2(-x, -z);
}

/** The yaw of a quaternion's forward, for a body that only tilts a little. */
export function yawOfQuat(q: { x: number; y: number; z: number; w: number }): number {
  // Forward is the rotated -z axis: -(2(xz + wy), 2(yz - wx), 1 - 2(x² + y²)).
  const fx = -2 * (q.x * q.z + q.w * q.y);
  const fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
  return yawOf(fx, fz);
}

/** A quaternion turning by `yaw` about +y. */
export function quatOfYaw(yaw: number): { x: number; y: number; z: number; w: number } {
  return { x: 0, y: sin(yaw / 2), z: 0, w: cos(yaw / 2) };
}

/** Rotates the vector v by the unit quaternion q (into out). */
export function rotate(
  q: { x: number; y: number; z: number; w: number },
  vx: number, vy: number, vz: number,
  out: { x: number; y: number; z: number },
): { x: number; y: number; z: number } {
  // t = 2 q.xyz × v ; v' = v + w t + q.xyz × t
  const tx = 2 * (q.y * vz - q.z * vy);
  const ty = 2 * (q.z * vx - q.x * vz);
  const tz = 2 * (q.x * vy - q.y * vx);
  out.x = vx + q.w * tx + (q.y * tz - q.z * ty);
  out.y = vy + q.w * ty + (q.z * tx - q.x * tz);
  out.z = vz + q.w * tz + (q.x * ty - q.y * tx);
  return out;
}

/** The stick (x right, y up the screen) under a view yaw, as a world direction. */
export function stickToWorld(mx: number, my: number, viewYaw: number): Dir2 {
  const f = forwardOf(viewYaw);
  const r = rightOf(viewYaw);
  return { x: mx * r.x + my * f.x, z: mx * r.z + my * f.z };
}

/** A world direction as the stick that would point there under a view yaw. */
export function worldToStick(x: number, z: number, viewYaw: number): { mx: number; my: number } {
  const f = forwardOf(viewYaw);
  const r = rightOf(viewYaw);
  return { mx: x * r.x + z * r.z, my: x * f.x + z * f.z };
}
