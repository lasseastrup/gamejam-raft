// The bear's stand-in until M2: it walks the deck from the stick, or takes the helm with Use, and then the stick
// pushes the raft (the tiller's placeholder). Its weight rides on the raft where it stands, and every change in its
// pace pushes the deck back the other way at its feet: walking to an edge lists the raft, setting off shoves it
// back, and stopping shoves it on (docs/BEAR.md §5).
import { yawOf, rotate, stickToWorld } from './core/frames.ts';
import { DT } from './core/time.ts';
import { BTN, type InputFrame } from './input.ts';
import { canStand } from './raft/hull.ts';
import type { Raft } from './raft/raft.ts';
import { BEAR } from './rules/bear.ts';

const local = { x: 0, y: 0, z: 0 };
const push = { x: 0, y: 0, z: 0 };
const feet = { x: 0, y: 0, z: 0 };

export class Rider {
  /** Its feet on the deck, in the raft's frame. */
  x: number;
  z: number;
  /** m/s over the deck, in the raft's frame. */
  vx = 0;
  vz = 0;
  /** Which way it faces, as a yaw in the raft's frame. */
  yaw = 0;
  /** Holding the helm: the stick steers the raft instead of walking. */
  steering = false;

  constructor(x: number, z: number) {
    this.x = x;
    this.z = z;
  }

  /** One tick: `pressed` holds the buttons that went down this tick. */
  step(input: Readonly<InputFrame>, pressed: number, viewYaw: number, raft: Raft): void {
    if (pressed & BTN.USE) this.steering = !this.steering;
    const body = raft.body;
    const q = body.rotation();
    // The pace the stick asks for, turned into the deck's plane.
    let wantX = 0, wantZ = 0;
    if (!this.steering && (input.mx !== 0 || input.my !== 0)) {
      const dir = stickToWorld(input.mx, input.my, viewYaw);
      rotate({ x: -q.x, y: -q.y, z: -q.z, w: q.w }, dir.x, 0, dir.z, local);
      const flat = Math.sqrt(local.x * local.x + local.z * local.z);
      if (flat > 1e-9) {
        const pace = (Math.sqrt(dir.x * dir.x + dir.z * dir.z) * BEAR.runSpeed) / flat;
        wantX = local.x * pace;
        wantZ = local.z * pace;
      }
    }
    let dvx = wantX - this.vx, dvz = wantZ - this.vz;
    const dv = Math.sqrt(dvx * dvx + dvz * dvz);
    const most = BEAR.acceleration * DT;
    if (dv > most) {
      dvx *= most / dv;
      dvz *= most / dv;
    }
    let vx = this.vx + dvx, vz = this.vz + dvz;
    // Walk, staying on the deck: a way that is blocked stops.
    let x = this.x + vx * DT, z = this.z + vz * DT;
    const hull = raft.hull, margin = BEAR.edgeMargin;
    if (!canStand(hull, x, z, margin)) {
      if (canStand(hull, x, this.z, margin)) {
        z = this.z;
        vz = 0;
      } else if (canStand(hull, this.x, z, margin)) {
        x = this.x;
        vx = 0;
      } else {
        x = this.x;
        z = this.z;
        vx = vz = 0;
      }
    }
    // What its feet did to change its pace, the deck feels the other way.
    const ix = -BEAR.mass * (vx - this.vx), iz = -BEAR.mass * (vz - this.vz);
    if (ix !== 0 || iz !== 0) {
      rotate(q, ix, 0, iz, push);
      const t = body.translation();
      rotate(q, this.x, 0, this.z, feet);
      body.applyImpulseAtPoint(push, { x: t.x + feet.x, y: t.y + feet.y, z: t.z + feet.z }, true);
    }
    this.x = x;
    this.z = z;
    this.vx = vx;
    this.vz = vz;
    if (vx * vx + vz * vz > 0.04) this.yaw = yawOf(vx, vz);
    raft.carry(BEAR.mass, x, z, BEAR.inertiaAlong);
  }

  /** m/s over the deck. */
  get speed(): number {
    return Math.sqrt(this.vx * this.vx + this.vz * this.vz);
  }
}

/** Where a rider starts: the middle of the stern, where the tiller will be, or the nearest place it can stand. */
export function riderStart(raft: Raft): { x: number; z: number } {
  const hull = raft.hull;
  const stern = ((hull.rows - 1) / 2);
  if (canStand(hull, 0, stern, BEAR.edgeMargin)) return { x: 0, z: stern };
  let best = hull.cells[0], bestD = Infinity;
  for (const c of hull.cells) {
    const d = c.x * c.x + (c.z - stern) * (c.z - stern);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return { x: best.x, z: best.z };
}
