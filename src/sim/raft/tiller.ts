// The tiller: a sweep oar on a post at the stern edge, worked by the bear from the deck (docs/GAME-DESIGN.md §3).
// A raft drifting at the river's speed has no water flowing past a rudder, but a blade pushed through the water has:
// the water pushes back on the blade, and that push, at the blade behind the stern, is the only outside force the
// bear adds (its paws and feet only pass forces around inside the raft). Sideways it swings the stern and turns the
// raft about its centre of mass; fore and aft, sculled, it rows. How hard depends on the blade's speed through the
// water: the bear moves it at up to a sweep speed relative to the raft and pushes with at most its strength, so once
// the stern itself slides that fast the oar has nothing left to give, and a bigger raft (heavier, longer, with more
// hull to drag) turns slower for the same stroke. Held still in line, the blade is a keel at the stern: it resists
// the stern sliding sideways through the water. Every number is in rules/raft.ts (TILLER).
import { DT } from '../core/time.ts';
import { matrix } from '../physics/water.ts';
import type { RigidBody } from '../physics/rapier.ts';
import { CELL, TILLER } from '../rules/raft.ts';
import { WATER_DENSITY } from '../rules/world.ts';
import { emptySample, type RiverField } from '../river/field.ts';
import type { Hull } from './hull.ts';

const sample = emptySample();
const point = { x: 0, y: 0, z: 0 };
const force = { x: 0, y: 0, z: 0 };

/** A stroke's speed, as a share of the most, from a stick in [-1, 1]. */
function stroke(s: number): number {
  return s < 0 ? -Math.sqrt(-s) : Math.sqrt(s);
}

/** Where a raft's tiller stands: on the stern edge of the last row's cell nearest the middle, in the raft's frame. */
export function tillerPost(hull: Hull): { x: number; z: number } {
  let best = hull.cells[0];
  for (const c of hull.cells) {
    if (c.j > best.j || (c.j === best.j && Math.abs(c.x) < Math.abs(best.x))) best = c;
  }
  return { x: best.x, z: best.z + CELL.size / 2 };
}

export class Tiller {
  /**
   * The post on the stern edge, and the grip: where the bear stands to work the oar, forward of the post and to its
   * right, so its paws meet the oar's handle. Both in the raft's frame.
   */
  readonly post: { x: number; z: number };
  readonly grip: { x: number; z: number };
  /** Drawn only: the blade's swing toward the raft's right (rad), and how hard it is sculled aft (-1 to 1). */
  swing = 0;
  scull = 0;
  /** N: the water's push on the blade last tick, in the raft's frame (x to the right, z to the stern). */
  fx = 0;
  fz = 0;
  /** The river segment near the blade: a search hint. */
  private segment = -1;

  /** On the stern edge `post` (raft frame), by default where tillerPost puts it. */
  constructor(hull: Hull, post: { x: number; z: number } = tillerPost(hull)) {
    this.post = { x: post.x, z: post.z };
    this.grip = { x: this.post.x + TILLER.gripSide, z: this.post.z - TILLER.grip };
  }

  /** The blade's middle, in the raft's frame. */
  get blade(): { x: number; y: number; z: number } {
    return { x: this.post.x, y: -TILLER.depth, z: this.post.z + TILLER.reach };
  }

  /**
   * Adds the blade's push to the body for the next step. `held` says whether the bear is working the oar; (sx, sz)
   * is the push it wants at the stern, in the raft's frame (x to the right, z to the stern), at most 1 long.
   * Not held, the oar trails and pushes nothing. `power` is a boon's factor on the push (Steady Oar).
   */
  work(body: RigidBody, river: RiverField, held: boolean, sx: number, sz: number, power = 1): void {
    // To push the stern one way the bear swings the blade the other.
    const swing = held ? -sx * TILLER.swing : 0;
    this.swing += (swing - this.swing) * Math.min(1, TILLER.swingRate * DT);
    this.scull = held ? sz : 0;
    this.fx = this.fz = 0;
    if (!held) return;
    const t = body.translation(), com = body.worldCom(), v = body.linvel(), w = body.angvel();
    const r = matrix(body.rotation());
    const lx = this.post.x, ly = -TILLER.depth, lz = this.post.z + TILLER.reach;
    const px = t.x + r[0] * lx + r[1] * ly + r[2] * lz;
    const py = t.y + r[3] * lx + r[4] * ly + r[5] * lz;
    const pz = t.z + r[6] * lx + r[7] * ly + r[8] * lz;
    river.sample(px, pz, sample, this.segment);
    this.segment = sample.segment;
    // Only the share of the blade under water pushes: a stern lifted high loses its grip on the river.
    const wet = Math.max(0, Math.min(1, (sample.surfaceY - py) / TILLER.bladeHeight + 0.5));
    if (wet <= 0) return;
    // How the raft carries the blade through the water, in the raft's frame.
    const dx = px - com.x, dy = py - com.y, dz = pz - com.z;
    const ux = v.x + w.y * dz - w.z * dy - sample.flowX;
    const uy = v.y + w.z * dx - w.x * dz;
    const uz = v.z + w.x * dy - w.y * dx - sample.flowZ;
    const wx = r[0] * ux + r[3] * uy + r[6] * uz;
    const wz = r[2] * ux + r[5] * uy + r[8] * uz;
    // The bear moves the blade against the push it wants, and the water pushes back by the blade's drag at whatever
    // speed the blade then moves through it. The stick sets the stroke's speed as its square root, so on still water
    // the push grows in step with the stick. Sideways the blade meets the water face-on, and held still (no stroke)
    // it holds the stern from sliding. Fore and aft it is sculled, its face turned to the water once the bear sculls
    // at all; held still it is edge-on and nearly free.
    const c = 0.5 * WATER_DENSITY * TILLER.bladeDrag * TILLER.bladeArea * wet;
    const slipX = stroke(sx) * TILLER.sweepSpeed - wx;
    let fx = c * slipX * Math.abs(slipX);
    const face = TILLER.edgeDrag + (1 - TILLER.edgeDrag) * Math.min(1, 3 * Math.abs(sz));
    const slipZ = stroke(sz) * TILLER.scullSpeed - wz;
    let fz = c * face * slipZ * Math.abs(slipZ);
    // No bear pushes harder than its strength, whichever way.
    const f = Math.sqrt(fx * fx + fz * fz);
    if (f > TILLER.strength) {
      fx *= TILLER.strength / f;
      fz *= TILLER.strength / f;
    }
    fx *= power;
    fz *= power;
    this.fx = fx;
    this.fz = fz;
    force.x = r[0] * fx + r[2] * fz;
    force.y = r[3] * fx + r[5] * fz;
    force.z = r[6] * fx + r[8] * fz;
    point.x = px;
    point.y = py;
    point.z = pz;
    body.addForceAtPoint(force, point, true);
  }
}
