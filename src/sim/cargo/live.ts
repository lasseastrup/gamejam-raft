// Chickens loose on the deck (docs/GAME-DESIGN.md §6). A crate of chickens that bursts open (cargo/cargo.ts) lets its
// birds out: each is a small body of its own that rides whatever it stands on as anything does, and hops about by
// itself at times drawn from the run's own stream, so the same run always hops the same way. A chicken shies from the
// water: a hop that would land it off the deck turns back toward the deck's middle, but some go any way at all, and a
// knock or a lurch throws them about, so in time they go over the side and are lost. Grab near one puts it back in its
// crate (Cargo.catchChicken). Numbers in LIVE (rules/cargo.ts).
import { atan2, cos, sin, TAU } from '../core/dmath.ts';
import type { EventLog } from '../core/events.ts';
import { yawOf } from '../core/frames.ts';
import type { Hasher } from '../core/hash.ts';
import type { Rng } from '../core/rng.ts';
import { ticksFor } from '../core/time.ts';
import { RAPIER, type RigidBody, type World } from '../physics/rapier.ts';
import { matrix } from '../physics/water.ts';
import { cellAt } from '../raft/hull.ts';
import { GROUPS, type Raft } from '../raft/raft.ts';
import { LIVE } from '../rules/cargo.ts';
import { GRAVITY } from '../rules/world.ts';
import { emptySample, type RiverField } from '../river/field.ts';

/** Marks a chicken's body (its `userData`), so the bear's controller walks through it, as through a loose package. */
export const CHICKEN_BODY = 'chicken';

/** What the renderer draws of a chicken: where it is, which way it faces, and whether it is off its feet (it flaps). */
export interface ChickenSnapshot {
  id: number;
  /** Its crate's package id. */
  crate: number;
  p: [number, number, number];
  yaw: number;
  air: boolean;
}

/** A loose chicken as a bot sees it: where it is in the world and, while it is on the raft, on the deck (raft frame). */
export interface ChickenObservation {
  id: number;
  crate: number;
  x: number;
  y: number;
  z: number;
  deck: { x: number; z: number } | null;
}

interface Chicken {
  id: number;
  crate: number;
  body: RigidBody;
  /** Ticks to its next hop; the way it faces; a river search hint. */
  wait: number;
  yaw: number;
  segment: number;
}

const HOP_TICKS = ticksFor(LIVE.hop);
/** m a hop carries on level ground: for judging where one would land, with a little to spare. */
const HOP_REACH = (LIVE.hopAlong * 2 * LIVE.hopUp) / GRAVITY + 0.2;
/** m/s: moving up or down no faster than this against what it stands on, it is on its feet and may hop. */
const SETTLED = 0.35;
/** m: the ring round the crate's top the birds burst out of, wide enough that they do not start inside each other. */
const RING = 0.2;
const sample = emptySample();

export class Chickens {
  readonly list: Chicken[] = [];
  private readonly world: World;
  private readonly raft: Raft;
  private readonly rng: Rng;
  private nextId = 0;

  constructor(world: World, raft: Raft, rng: Rng) {
    this.world = world;
    this.raft = raft;
    this.rng = rng;
  }

  /** Chickens of crate `crate` loose now. */
  count(crate: number): number {
    let n = 0;
    for (const c of this.list) if (c.crate === crate) n++;
    return n;
  }

  /**
   * `n` chickens burst out of crate `crate`, whose middle is at `at` (world) and whose top is `top` m above that,
   * moving at `v`: up out of its top and away every way.
   */
  release(crate: number, n: number, at: { x: number; y: number; z: number }, top: number, v: { x: number; y: number; z: number }): void {
    const start = this.rng.range(0, TAU);
    for (let k = 0; k < n; k++) {
      const a = start + (k * TAU) / n;
      const dx = sin(a), dz = cos(a);
      const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(at.x + dx * RING, at.y + top + LIVE.radius + 0.04, at.z + dz * RING)
        .lockRotations()
        .setCcdEnabled(true));
      body.userData = CHICKEN_BODY;
      this.world.createCollider(RAPIER.ColliderDesc.ball(LIVE.radius)
        .setMass(LIVE.mass)
        .setFriction(0.9)
        .setRestitution(0)
        .setCollisionGroups(GROUPS.cargo), body);
      body.setLinvel({ x: v.x + dx * LIVE.hopAlong, y: v.y + LIVE.hopUp * 0.7, z: v.z + dz * LIVE.hopAlong }, true);
      this.list.push({ id: this.nextId++, crate, body, wait: this.nextWait(), yaw: yawOf(dx, dz), segment: 0 });
    }
  }

  /** Before the physics step: each chicken on its feet whose time has come hops. */
  hop(): void {
    if (this.list.length === 0) return;
    const raft = this.raft.body;
    const t = raft.translation(), rv = raft.linvel(), w = raft.angvel(), com = raft.worldCom();
    const r = matrix(raft.rotation()).slice();
    for (const c of this.list) {
      if (--c.wait > 0) continue;
      const p = c.body.translation(), v = c.body.linvel();
      // Where it is on the deck (raft frame), and how that point of the deck moves.
      const dx = p.x - t.x, dy = p.y - t.y, dz = p.z - t.z;
      const lx = r[0] * dx + r[3] * dy + r[6] * dz;
      const ly = r[1] * dx + r[4] * dy + r[7] * dz;
      const lz = r[2] * dx + r[5] * dy + r[8] * dz;
      const onDeck = cellAt(this.raft.hull, lx, lz) >= 0 && ly > -0.3 && ly < LIVE.radius + 0.6;
      const ax = p.x - com.x, ay = p.y - com.y, az = p.z - com.z;
      const ux = onDeck ? rv.x + w.y * az - w.z * ay : 0;
      const uy = onDeck ? rv.y + w.z * ax - w.x * az : 0;
      const uz = onDeck ? rv.z + w.x * ay - w.y * ax : 0;
      // Only from its feet: in the air it waits till it lands.
      if (Math.abs(v.y - uy) > SETTLED) {
        c.wait = 1;
        continue;
      }
      c.wait = this.nextWait();
      // The way it hops, (sin a, cos a): on the deck in the raft's frame, anywhere else in the world's.
      let a = this.rng.range(0, TAU);
      const blind = this.rng.next() < LIVE.blind;
      if (onDeck && !blind && cellAt(this.raft.hull, lx + sin(a) * HOP_REACH, lz + cos(a) * HOP_REACH) < 0) {
        const mid = this.raft.centre;
        a = atan2(mid.x - lx, mid.z - lz) + this.rng.range(-0.5, 0.5);
      }
      const hx = sin(a), hz = cos(a);
      let wx = hx, wz = hz;
      if (onDeck) {
        wx = r[0] * hx + r[2] * hz;
        wz = r[6] * hx + r[8] * hz;
        const len = Math.sqrt(wx * wx + wz * wz) || 1;
        wx /= len;
        wz /= len;
      }
      c.body.setLinvel({ x: ux + wx * LIVE.hopAlong, y: uy + LIVE.hopUp, z: uz + wz * LIVE.hopAlong }, true);
      c.yaw = yawOf(wx, wz);
    }
  }

  /** After the step: chickens in the water or strayed far from the raft are lost. */
  settle(river: RiverField, tick: number, events: EventLog): void {
    if (this.list.length === 0) return;
    const t = this.raft.body.translation();
    for (let k = this.list.length - 1; k >= 0; k--) {
      const c = this.list[k];
      const p = c.body.translation();
      river.sample(p.x, p.z, sample, c.segment);
      c.segment = sample.segment;
      const wet = p.y + LIVE.radius < sample.surfaceY;
      const far = (p.x - t.x) * (p.x - t.x) + (p.z - t.z) * (p.z - t.z) > LIVE.stray * LIVE.stray;
      if (!wet && !far) continue;
      this.remove(k);
      events.push({ tick, type: 'cargo', what: 'chicken', crate: c.crate, chicken: c.id, why: wet ? 'water' : 'strayed' });
    }
  }

  /**
   * The chicken nearest (x, z) within `reach` m of it (flat, and within 1.2 m up or down of `y`), as Grab takes it:
   * its index in the list, or -1.
   */
  nearest(x: number, y: number, z: number, reach: number): number {
    let best = -1, bestD = reach * reach;
    for (let k = 0; k < this.list.length; k++) {
      const p = this.list[k].body.translation();
      const d = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
      if (d <= bestD && Math.abs(p.y - y) < 1.2) {
        best = k;
        bestD = d;
      }
    }
    return best;
  }

  /** Takes the chicken nearest (x, y, z) in reach (nearest) out of the world and returns its crate's id; -1 if none. */
  catchNear(x: number, y: number, z: number, reach: number): number {
    const k = this.nearest(x, y, z, reach);
    if (k < 0) return -1;
    const crate = this.list[k].crate;
    this.remove(k);
    return crate;
  }

  /** The crate left the run (delivered, lost, taken): its chickens still loose go with it. */
  dropCrate(crate: number): void {
    for (let k = this.list.length - 1; k >= 0; k--) if (this.list[k].crate === crate) this.remove(k);
  }

  hash(h: Hasher): void {
    h.nums([this.nextId, this.list.length]);
    for (const c of this.list) {
      const p = c.body.translation(), v = c.body.linvel();
      h.nums([c.id, c.crate, c.wait, c.yaw, p.x, p.y, p.z, v.x, v.y, v.z]);
    }
  }

  draw(): ChickenSnapshot[] {
    const vy = this.raft.body.linvel().y;
    return this.list.map((c) => {
      const p = c.body.translation(), v = c.body.linvel();
      return { id: c.id, crate: c.crate, p: [p.x, p.y, p.z], yaw: c.yaw, air: Math.abs(v.y - vy) > SETTLED };
    });
  }

  observe(): ChickenObservation[] {
    const raft = this.raft.body;
    const t = raft.translation(), r = matrix(raft.rotation()).slice();
    return this.list.map((c) => {
      const p = c.body.translation();
      const dx = p.x - t.x, dy = p.y - t.y, dz = p.z - t.z;
      const lx = r[0] * dx + r[3] * dy + r[6] * dz;
      const ly = r[1] * dx + r[4] * dy + r[7] * dz;
      const lz = r[2] * dx + r[5] * dy + r[8] * dz;
      const aboard = cellAt(this.raft.hull, lx, lz) >= 0 && ly > -0.3 && ly < 1.5;
      return { id: c.id, crate: c.crate, x: p.x, y: p.y, z: p.z, deck: aboard ? { x: lx, z: lz } : null };
    });
  }

  private nextWait(): number {
    return Math.max(1, Math.round(HOP_TICKS * this.rng.range(0.5, 1.5)));
  }

  private remove(k: number): void {
    this.world.removeRigidBody(this.list[k].body);
    this.list.splice(k, 1);
  }
}
