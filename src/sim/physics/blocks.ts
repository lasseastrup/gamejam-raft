// Fixed blocks a scenario stands in the river: the bear's yard (scenarios/index.ts), a quay and a course of walls,
// boxes, steps and a ramp, where the bear's controller is played and filmed (dev/bear.html). Each is one static box;
// the bear finds edges and ground on them by probing, as it does on any collider.
import { cos, sin } from '../core/dmath.ts';
import { rotate } from '../core/frames.ts';
import type { RiverField } from '../river/field.ts';
import { RAPIER, type World } from './rapier.ts';

/**
 * A block: along (s) and across (d) the river, its top's middle `top` m above the surface there, `w` m across, `l` m
 * along and `h` m deep (by default down to BLOCK_DEPTH under the surface), turned `yaw` rad from the river's heading,
 * and tipped `pitch` rad about its across axis, its downstream end up (a ramp).
 */
export interface Block {
  s: number;
  d: number;
  top: number;
  w: number;
  l: number;
  h?: number;
  yaw?: number;
  pitch?: number;
}

/** A block as it stands in the world: its middle, its turn and its half extents, for the physics and the renderer. */
export interface PlacedBlock {
  p: [number, number, number];
  q: [number, number, number, number];
  half: [number, number, number];
}

/** m a block reaches under the surface unless it says: below any bed in the yard. */
const BLOCK_DEPTH = 4;

export function placeBlocks(river: RiverField, blocks: readonly Block[]): PlacedBlock[] {
  const up = { x: 0, y: 0, z: 0 };
  return blocks.map((b) => {
    const c = river.centre(b.s);
    const yaw = river.heading(b.s) + (b.yaw ?? 0);
    const pitch = b.pitch ?? 0;
    const sy = sin(yaw / 2), cy = cos(yaw / 2), sp = sin(pitch / 2), cp = cos(pitch / 2);
    // The turn to the heading, after the tip about the block's own across (x) axis.
    const q = { x: cy * sp, y: cp * sy, z: -sy * sp, w: cy * cp };
    const h = b.h ?? b.top + BLOCK_DEPTH;
    rotate(q, 0, 1, 0, up);
    // Right of downstream is (-tz, tx).
    const x = c.x - c.tz * b.d, y = c.y + b.top, z = c.z + c.tx * b.d;
    return {
      p: [x - (up.x * h) / 2, y - (up.y * h) / 2, z - (up.z * h) / 2],
      q: [q.x, q.y, q.z, q.w],
      half: [b.w / 2, h / 2, b.l / 2],
    };
  });
}

export function buildBlocks(world: World, blocks: readonly PlacedBlock[]): void {
  for (const b of blocks) {
    world.createCollider(RAPIER.ColliderDesc.cuboid(b.half[0], b.half[1], b.half[2])
      .setTranslation(b.p[0], b.p[1], b.p[2])
      .setRotation({ x: b.q[0], y: b.q[1], z: b.q[2], w: b.q[3] })
      .setFriction(0.6)
      .setRestitution(0.1));
  }
}
