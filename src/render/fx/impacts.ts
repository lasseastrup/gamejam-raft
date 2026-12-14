// What the raft, the bear and the packages run into, read from the snapshots tick by tick (docs/LOOK.md §6):
// splinters off a cell that took a knock (more when one breaks off), spray thrown up where something meets the water
// as hard as it met it (the bear going in, a package going over, the raft ramming a rock or landing at a fall's foot),
// and drips off a package lifted out of the water. Each is kept with its tick and set going at the next frame as old
// as it is by then, so a tool stepping many ticks before it draws gets the picture a run drawn every tick gets.
import { Quaternion, Vector3 } from 'three';
import { DT } from '../../sim/core/time.ts';
import { emptySample, type RiverField } from '../../sim/river/field.ts';
import type { Snapshot } from '../../sim/sim.ts';
import type { Splinters } from './splinters.ts';
import type { SprayView } from './spray.ts';

/**
 * How much each impact throws. A cell losing at least `knock` of its HP in a tick took a knock: `perShare` splinters
 * for each whole HP it lost, from `least` to `most`; HP worn away bit by bit (grinding on a rock) throws one for every
 * `wear` lost. A cell breaking off throws `broken`. Spray: `drops` droplets for each m/s the thing met the water at,
 * up to `dropsMost`; packages drip for `drip` s after they leave the water, `dripRate` drops a second at first. Only
 * `perFrame` splinters start in one frame, and bursts older than `stale` s are let go.
 */
export const IMPACTS = {
  knock: 0.06, perShare: 30, least: 2, most: 10, wear: 0.12, broken: 12,
  splinterSpeed: 1.8, splinterUp: 3.2,
  drops: 4, dropsMost: 26, splashFrom: 1.2,
  landFrom: 2.5, rammed: 0.8,
  drip: 2.2, dripRate: 9,
  perFrame: 24, stale: 1.5, queue: 48,
} as const;

const SPLINTERS = 0;
const SPLASH = 1;
const DRIP = 2;

interface Burst {
  tick: number;
  kind: typeof SPLINTERS | typeof SPLASH | typeof DRIP;
  x: number;
  y: number;
  z: number;
  n: number;
  /** Splinters: the way out (unit, or 0 0); a drip: how far round the middle it may fall from. */
  dx: number;
  dz: number;
  /** Splinters: their speed; spray: its power; a drip: the surface it falls to. */
  speed: number;
  /** What it is carried at (the raft's velocity, or the water's). */
  vx: number;
  vz: number;
  /** Spray: the mist's share. */
  mist: number;
}

const cellKey = (i: number, j: number) => i * 1024 + j;
const where = new Vector3();
const turn = new Quaternion();

export class Impacts {
  private readonly river: RiverField;
  private readonly spray: SprayView | null;
  private readonly splinters: Splinters | null;
  private readonly sample = emptySample();
  private readonly queue: Burst[] = [];
  /** HP worn off each cell bit by bit since it last threw a splinter. */
  private readonly worn = new Map<number, number>();
  /** The tick each package was last in the water. */
  private readonly soaked = new Map<number, number>();
  private readonly dripOwed = new Map<number, number>();
  private lastTick = -1;
  private lastVx = 0;
  private lastVy = 0;
  private lastVz = 0;
  /** The raft came down into the water and has not climbed out of the fall since. */
  private landed = false;

  constructor(river: RiverField, spray: SprayView | null, splinters: Splinters | null) {
    this.river = river;
    this.spray = spray;
    this.splinters = splinters;
  }

  /** After each tick: what hit what in it. */
  ticked(prev: Snapshot, next: Snapshot): void {
    if (next.tick !== prev.tick + 1 || next.tick <= this.lastTick || next.raft.handle !== prev.raft.handle) {
      // A new run, or a jump: nothing to compare against yet.
      this.lastTick = next.tick;
      this.worn.clear();
      this.soaked.clear();
      this.lastVx = this.lastVy = this.lastVz = 0;
      this.landed = false;
      return;
    }
    this.lastTick = next.tick;
    const a = prev.raft, b = next.raft;
    const vx = (b.p[0] - a.p[0]) / DT, vy = (b.p[1] - a.p[1]) / DT, vz = (b.p[2] - a.p[2]) / DT;
    // The raft's jolt: it points away from what it hit.
    let jx = vx - this.lastVx, jz = vz - this.lastVz;
    const jolt = Math.hypot(jx, jz);
    if (jolt > 0.3) {
      jx /= jolt;
      jz /= jolt;
    } else {
      jx = jz = 0;
    }
    this.cells(prev, next, vx, vz, jx, jz, jolt);
    this.landing(next, vx, vy, vz);
    this.lastVx = vx;
    this.lastVy = vy;
    this.lastVz = vz;
    this.bear(next);
    this.cargo(prev, next);
  }

  /** Sets the bursts kept since the last frame going, as old as they are now (`tick` and `alpha`: what is drawn). */
  spawn(tick: number, alpha: number): void {
    let splinters = 0;
    for (const e of this.queue) {
      const age = Math.max(0, (tick - 1 + alpha - e.tick) * DT);
      if (age > IMPACTS.stale) continue;
      if (e.kind === SPLINTERS) {
        const n = Math.min(e.n, IMPACTS.perFrame - splinters);
        if (n <= 0 || !this.splinters) continue;
        splinters += n;
        this.splinters.burst(e.x, e.y, e.z, n, e.dx, e.dz, e.speed, IMPACTS.splinterUp, e.vx, e.vz, age);
      } else if (e.kind === SPLASH) {
        this.spray?.splash(e.x, e.y, e.z, e.n, e.speed, e.vx, e.vz, e.mist, age);
      } else {
        this.spray?.drip(e.x, e.y, e.z, e.dx, e.dz, e.speed, age);
      }
    }
    this.queue.length = 0;
  }

  private push(e: Burst): void {
    if (this.queue.length >= IMPACTS.queue) this.queue.shift();
    this.queue.push(e);
  }

  /** The water's surface and current at (x, z), or null off the water. */
  private water(x: number, z: number): { y: number; fx: number; fz: number } | null {
    const s = this.river.sample(x, z, this.sample, this.sample.segment);
    if (!s.inChannel || s.depth <= 0 || s.surfaceY < s.groundY) return null;
    return { y: s.surfaceY, fx: s.flowX, fz: s.flowZ };
  }

  /** Splinters from cells that lost HP or broke off, and spray where the raft rammed a rock. */
  private cells(prev: Snapshot, next: Snapshot, vx: number, vz: number, jx: number, jz: number, jolt: number): void {
    const I = IMPACTS;
    const now = new Map<number, number>();
    for (const c of next.raft.cells) now.set(cellKey(c.i, c.j), c.hp);
    turn.fromArray(prev.raft.q);
    let rammed = false;
    for (const c of prev.raft.cells) {
      const key = cellKey(c.i, c.j);
      const hp = now.get(key);
      const lost = hp === undefined ? 1 : c.hp - hp;
      if (!(lost > 0)) continue;
      // A cell gone while the slip holds the raft was taken off on the build screen (ui/builder.ts), not broken.
      if (hp === undefined && next.slipway?.held) continue;
      let n = 0;
      if (hp === undefined) {
        n = I.broken;
        this.worn.delete(key);
      } else if (lost >= I.knock) {
        n = Math.max(I.least, Math.min(I.most, Math.round(lost * I.perShare)));
      } else {
        const worn = (this.worn.get(key) ?? 0) + lost;
        if (worn >= I.wear) n = 1;
        this.worn.set(key, worn >= I.wear ? 0 : worn);
      }
      if (n === 0) continue;
      // The cell's middle on the deck, in the world.
      where.set(c.x, 0, c.z).applyQuaternion(turn);
      const x = prev.raft.p[0] + where.x, y = prev.raft.p[1] + where.y, z = prev.raft.p[2] + where.z;
      // Out from the raft's middle, and away from what it hit.
      let ox = where.x + jx * 1.5, oz = where.z + jz * 1.5;
      const len = Math.hypot(ox, oz);
      if (len > 1e-3) {
        ox /= len;
        oz /= len;
      }
      this.push({ tick: next.tick, kind: SPLINTERS, x, y, z, n, dx: ox, dz: oz, speed: I.splinterSpeed, vx, vz, mist: 0 });
      if (!rammed && lost >= I.knock && jolt > I.rammed) {
        // The water piles up and is thrown off where the hull struck: on the side facing what it hit.
        rammed = true;
        const wx = x - jx * 0.7, wz = z - jz * 0.7;
        const w = this.water(wx, wz);
        if (w) {
          const n = Math.min(I.dropsMost, Math.round(jolt * I.drops * 1.5));
          this.push({ tick: next.tick, kind: SPLASH, x: wx, y: w.y, z: wz, n, dx: 0, dz: 0, speed: 1.5 + jolt * 0.7, vx, vz, mist: 0.15 });
        }
      }
    }
  }

  /**
   * The raft coming down hard into the water (at a fall's foot): water thrown out all round it. Falling, it gains
   * speed tick on tick; the tick it stops gaining, the water has it.
   */
  private landing(next: Snapshot, vx: number, vy: number, vz: number): void {
    const I = IMPACTS;
    if (vy > -1) this.landed = false;
    if (this.landed || !(this.lastVy < -I.landFrom && vy - this.lastVy > -0.05)) return;
    this.landed = true;
    const hit = -this.lastVy;
    turn.fromArray(next.raft.q);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const c of next.raft.cells) {
      minX = Math.min(minX, c.x - 0.5);
      maxX = Math.max(maxX, c.x + 0.5);
      minZ = Math.min(minZ, c.z - 0.5);
      maxZ = Math.max(maxZ, c.z + 0.5);
    }
    if (minX > maxX) return;
    const corners: [number, number][] = [[minX, minZ], [maxX, minZ], [minX, maxZ], [maxX, maxZ], [(minX + maxX) / 2, minZ - 0.2],
      [(minX + maxX) / 2, maxZ + 0.2], [minX - 0.2, (minZ + maxZ) / 2], [maxX + 0.2, (minZ + maxZ) / 2]];
    for (const [cx, cz] of corners) {
      where.set(cx, 0, cz).applyQuaternion(turn);
      const x = next.raft.p[0] + where.x, z = next.raft.p[2] + where.z;
      const w = this.water(x, z);
      if (!w) continue;
      const n = Math.min(I.dropsMost, Math.round(hit * I.drops * 0.8));
      this.push({ tick: next.tick, kind: SPLASH, x, y: w.y, z, n, dx: 0, dz: 0, speed: 1.2 + hit * 0.45, vx: vx * 0.5, vz: vz * 0.5, mist: 0.3 });
    }
  }

  /** The bear meeting the water: its own splash event says how hard. */
  private bear(next: Snapshot): void {
    const I = IMPACTS, b = next.bear;
    for (const e of b.events) {
      if (e.type !== 'splashed' || e.speed < I.splashFrom) continue;
      const w = this.water(b.x, b.z);
      if (!w) continue;
      const n = Math.min(I.dropsMost, Math.round(e.speed * I.drops));
      this.push({ tick: next.tick, kind: SPLASH, x: b.x, y: w.y, z: b.z, n, dx: 0, dz: 0, speed: 1 + e.speed * 0.6, vx: w.fx, vz: w.fz, mist: 0.12 });
    }
  }

  /** Packages going into the water (spray by how fast and how big), and drips off those just lifted out. */
  private cargo(prev: Snapshot, next: Snapshot): void {
    const I = IMPACTS;
    for (const c of next.cargo) {
      const w = this.water(c.p[0], c.p[2]);
      const half = c.size[1] / 2;
      const bottom = c.p[1] - half;
      if (w && bottom < w.y) {
        this.soaked.set(c.id, next.tick);
        const was = prev.cargo.find((p) => p.id === c.id);
        if (was && was.p[1] - half >= w.y) {
          const vy = (c.p[1] - was.p[1]) / DT;
          const bulk = Math.max(0.3, Math.min(1.5, (c.size[0] + c.size[2]) / 0.8));
          if (vy < -I.splashFrom) {
            const n = Math.min(I.dropsMost, Math.round(-vy * I.drops * bulk));
            this.push({ tick: next.tick, kind: SPLASH, x: c.p[0], y: w.y, z: c.p[2], n, dx: 0, dz: 0, speed: 0.8 - vy * 0.5, vx: w.fx, vz: w.fz, mist: 0.1 });
          }
        }
        continue;
      }
      const out = this.soaked.get(c.id);
      if (out === undefined) continue;
      const since = (next.tick - out) * DT;
      if (since > I.drip) {
        this.soaked.delete(c.id);
        this.dripOwed.delete(c.id);
        continue;
      }
      // Fewer as it drains.
      const owed = (this.dripOwed.get(c.id) ?? 0) + I.dripRate * (1 - since / I.drip) * DT;
      if (owed >= 1) {
        const floor = w ? w.y : bottom - 3;
        this.push({ tick: next.tick, kind: DRIP, x: c.p[0], y: bottom, z: c.p[2], n: 1, dx: c.size[0] * 0.4, dz: c.size[2] * 0.4, speed: floor, vx: 0, vz: 0, mist: 0 });
        this.dripOwed.set(c.id, owed - 1);
      } else {
        this.dripOwed.set(c.id, owed);
      }
    }
  }
}
