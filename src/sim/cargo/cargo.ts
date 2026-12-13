// Packages aboard and in the water (docs/GAME-DESIGN.md §6, docs/ARCHITECTURE.md §4; the numbers are in
// rules/cargo.ts). A package resting on the deck is held there by its grip, and a package under a net by the net:
// either way it is part of the raft's body (Raft.stow), so it moves exactly as the raft does. The engine's friction
// lets resting boxes creep a little in every turn, and over a run they walked off the deck, so the rule is worked out
// here instead: each step the sim takes what that point of the deck asks of the package (gravity less the deck's
// acceleration there, plus the water's lift and pull on a deck awash) and, when the part along the deck is more than
// the grip holds (a knock, a drop, a steep tilt, a wash), the package breaks free and slides as a body of its own, with
// the motion it had. A loose body slides, tumbles and goes over the side as the engine says; one that comes to rest on
// the deck is held again. Netted packages never break free, but they feel every jolt the raft does. In the water a
// package floats or sinks by its density and drifts with the current, and the wind pushes on what of it stands out.
// Water ruins letters after 2 s wet, rain spoils letters and sags parcels that no net covers (rules/weather.ts), and
// a jolt over 4 m/s breaks fragile goods. A crate of chickens held by its grip wobbles about the deck, and a hard jolt
// bursts it open: its chickens run loose (cargo/live.ts) until the bear catches them.
import { atan2, cos, PI, sin } from '../core/dmath.ts';
import type { EventLog } from '../core/events.ts';
import { quatOfYaw } from '../core/frames.ts';
import type { Hasher } from '../core/hash.ts';
import { Rng } from '../core/rng.ts';
import { DT, ticksFor } from '../core/time.ts';
import type { CargoObservation } from '../observe.ts';
import { type Collider, RAPIER, type RigidBody, type World } from '../physics/rapier.ts';
import { matrix } from '../physics/water.ts';
import type { Motion } from '../raft/damage.ts';
import { cellAt } from '../raft/hull.ts';
import { GROUPS, type Raft } from '../raft/raft.ts';
import { CARGO, LIVE, NET, PACKAGES, type PackageKind, type PackageSpec } from '../rules/cargo.ts';
import { BODY, LOOSE } from '../rules/raft.ts';
import { RAIN_SOAK } from '../rules/weather.ts';
import { GRAVITY, WATER_DENSITY } from '../rules/world.ts';
import { emptySample, type RiverField } from '../river/field.ts';
import { packageWind, type Wind } from '../weather/wind.ts';
import { Chickens } from './live.ts';

/**
 * Where a package is: on the raft, in the river beside it, in the bear's paws (bear/carry.ts), gone (sunk, drifted
 * out of reach, or taken by the heron), or delivered to its recipient (sim/post).
 */
export type CargoWhere = 'aboard' | 'overboard' | 'carried' | 'lost' | 'delivered';

/** What the renderer draws of a package. */
export interface CargoSnapshot {
  id: number;
  kind: PackageKind;
  p: [number, number, number];
  q: [number, number, number, number];
  size: [number, number, number];
  netted: boolean;
  condition: number;
  wet: boolean;
  /** What it is, of its kind's ITEMS (rules/cargo.ts); express (a ribbon round it); chickens in it, and loose. */
  item: number;
  express: boolean;
  inside: number;
  loose: number;
}

/** A package a scenario loads: where it sits on the deck (raft frame), turned how, netted or loose, dropped from how high. */
export interface Load {
  kind: PackageKind;
  x: number;
  z: number;
  yaw?: number;
  netted?: boolean;
  /** m above the deck it starts, to drop it. */
  above?: number;
  /** What it is, of its kind's ITEMS (the first if not given), and whether it goes express. */
  item?: number;
  express?: boolean;
}

type Quat = { x: number; y: number; z: number; w: number };
type Vec = { x: number; y: number; z: number };

/** The friction between a package and the deck: Rapier averages the two. */
const GRIP = (CARGO.friction + BODY.friction) / 2;
const REST_TICKS = ticksFor(CARGO.restTime);
/** A resting package lies on one of its faces: one of its axes within CARGO.restTilt degrees of the deck's up. */
const REST_FLAT = cos((CARGO.restTilt * PI) / 180);
const WOBBLE_TICKS = ticksFor(LIVE.wobble);

export class Package {
  readonly id: number;
  readonly kind: PackageKind;
  readonly spec: PackageSpec;
  readonly half: Vec;
  /** m³. */
  readonly volume: number;
  /**
   * Its own body while it slides or floats; null while it is held on the deck, as a collider on the raft's body, or
   * carried, as a collider of its own that meets nothing.
   */
  body: RigidBody | null = null;
  collider: Collider | null = null;
  where: CargoWhere = 'aboard';
  /** Who took it, if something did (the heron's fee, thieving otters): why it is lost. */
  lostTo: string | null = null;
  /** Where it is held on the deck and how it is turned (raft frame), and whether by a net or only by its grip; null while loose. */
  held: { x: number; y: number; z: number; turn: Quat; net: boolean } | null = null;
  /** s wet, all told. */
  wet = 0;
  /** 1 whole, 0 broken or ruined. */
  condition = 1;
  /** Its velocity before the step, for the jolt it took; ticks it has lain still on the deck; a river search hint. */
  readonly before: Vec = { x: 0, y: 0, z: 0 };
  still = 0;
  /** m/s: while held by its grip, how fast it would be sliding by now from what friction could not hold. */
  slip = 0;
  /** Let go by the bear (thrown or dropped) and not yet at rest: if it comes down on the deck, it is aboard again. */
  byBear = false;
  segment = 0;
  /** What it is, of its kind's ITEMS (a stove or an anvil, fish or honey), and whether it goes express (sim/post). */
  item = 0;
  express = false;
  /** A crate of chickens: how many are in it (the rest are loose or lost); 0 for anything else. */
  inside: number;
  /** Ticks to a crate's next wobble. */
  wobbleIn = 0;

  constructor(id: number, kind: PackageKind) {
    this.id = id;
    this.kind = kind;
    this.spec = PACKAGES[kind];
    this.half = { x: this.spec.size[0] / 2, y: this.spec.size[1] / 2, z: this.spec.size[2] / 2 };
    this.volume = this.spec.size[0] * this.spec.size[1] * this.spec.size[2];
    this.inside = kind === 'live' ? LIVE.chickens : 0;
  }

  get netted(): boolean {
    return this.held?.net === true;
  }
}

const sample = emptySample();
const force = { x: 0, y: 0, z: 0 };
const air = { x: 0, z: 0 };
const CALM: Wind = { x: 0, z: 0 };
const WHERE: readonly CargoWhere[] = ['aboard', 'overboard', 'lost', 'carried', 'delivered'];
/**
 * Marks a package's own body (its `userData`), so the bear's character controller can tell it apart from inside its
 * filter, where asking Rapier anything about a collider is not allowed (bear/body.ts).
 */
export const PACKAGE_BODY = 'package';

export class Cargo {
  readonly packages: Package[] = [];
  /** Packages a net holds: NET.holds, or more with the Double Lash boon (sim/post). */
  netHolds: number = NET.holds;
  /**
   * The boons' say over packages (sim/post): how much harder a knock must be to break fragile goods (Feather Touch),
   * how much longer letters stay dry (Wax Seal), and crates of chickens kept still and shut (Hen Whisperer).
   */
  readonly mods = { jolt: 1, dry: 1, calm: false };
  /** Chickens out of their crates. */
  readonly chickens: Chickens;
  private readonly world: World;
  private readonly raft: Raft;
  /** The wobbling of crates, from the run's own stream. */
  private readonly rng: Rng;
  private nextId = 0;

  constructor(world: World, raft: Raft, seed = 0) {
    this.world = world;
    this.raft = raft;
    this.rng = new Rng(seed, 'cargo:wobble');
    this.chickens = new Chickens(world, raft, new Rng(seed, 'cargo:chickens'));
  }

  /**
   * Loads packages onto the raft, moving as it does (`motion`). A netted one goes under the net of the cell below it,
   * if that has room; one set on the deck is held there by its grip; one set above it falls.
   */
  load(list: readonly Load[], motion: Motion): void {
    for (const l of list) {
      const p = new Package(this.nextId++, l.kind);
      p.item = l.item ?? 0;
      p.express = l.express === true;
      this.packages.push(p);
      const slot = this.raft.slotAt(l.x, l.z);
      const turn = quatOfYaw(l.yaw ?? 0);
      const net = l.netted === true && slot >= 0 && this.raft.nets.includes(slot) && this.raft.nettedOn(slot).length < this.netHolds;
      const above = l.above ?? 0;
      if (above > 0) this.loosen(p, l.x, p.half.y + above, l.z, turn, motion);
      else this.hold(p, l.x, (net ? NET.thickness : 0) + p.half.y, l.z, turn, net);
    }
  }

  /**
   * The water's lift and drag on every loose package, the wind on the share of one afloat that stands out of the
   * water, and what crates and chickens get up to; call before the physics step. (A package flying through the air is
   * left to its throw, whose aim, sim/post, is worked out without air; on the deck the wind pushes the raft through
   * it: weather/wind.ts.)
   */
  float(river: RiverField, wind: Readonly<Wind> = CALM): void {
    this.wobble();
    this.chickens.hop();
    for (const p of this.packages) {
      const b = p.body;
      if (!b) continue;
      const t = b.translation(), v = b.linvel();
      p.before.x = v.x;
      p.before.y = v.y;
      p.before.z = v.z;
      b.resetForces(false);
      river.sample(t.x, t.z, sample, p.segment);
      p.segment = sample.segment;
      const reach = reachUp(p, b.rotation());
      const depth = sample.surfaceY - (t.y - reach);
      const share = depth <= 0 ? 0 : depth >= 2 * reach ? 1 : depth / (2 * reach);
      b.setAngularDamping(CARGO.spinDamping + CARGO.spinDrag * share);
      if (share === 0) continue;
      const m = p.spec.mass, k = CARGO.drag * share;
      packageWind(p, v, wind, 1 - share, air);
      force.x = m * k * (sample.flowX - v.x) + air.x;
      force.y = WATER_DENSITY * GRAVITY * p.volume * share - m * k * v.y;
      force.z = m * k * (sample.flowZ - v.z) + air.z;
      b.addForce(force, true);
    }
  }

  /**
   * After the step: what holds and what breaks free, the jolt each package took, how wet it got, and what went over
   * the side, sank or drifted off. `before` is the raft's motion before the step.
   */
  settle(river: RiverField, before: Motion, tick: number, events: EventLog): void {
    const raft = this.raft.body;
    const t = raft.translation(), v = raft.linvel(), w = raft.angvel(), com = raft.worldCom();
    const r = matrix(raft.rotation()).slice();
    // The deck's up, in the world.
    const nx = r[1], ny = r[4], nz = r[7];
    for (const p of this.packages) {
      if (p.where === 'lost' || p.where === 'carried' || p.where === 'delivered') continue;
      const c = p.collider!;
      const ct = c.translation();
      const x = ct.x, y = ct.y, z = ct.z;
      river.sample(x, z, sample, p.segment);
      p.segment = sample.segment;
      // How deep its bottom is under the surface, and the share of its height that is.
      const reach = reachUp(p, c.rotation());
      const depth = sample.surfaceY - (y - reach);
      const share = depth <= 0 ? 0 : depth >= 2 * reach ? 1 : depth / (2 * reach);
      let jx: number, jy: number, jz: number, freed = false;
      if (p.held) {
        // Held, it moved as that point of the raft did: its velocity before the step and after.
        const ax = x - com.x, ay = y - com.y, az = z - com.z;
        // The same point a step earlier, from the centre of mass then: turned back by the spin. (Measured from where the
        // centre of mass was, the raft's whole drift times its spin would read as a shove no package feels.)
        const bx = ax - (before.wy * az - before.wz * ay) * DT;
        const by = ay - (before.wz * ax - before.wx * az) * DT;
        const bz = az - (before.wx * ay - before.wy * ax) * DT;
        const ux = before.vx + before.wy * bz - before.wz * by;
        const uy = before.vy + before.wz * bx - before.wx * bz;
        const uz = before.vz + before.wx * by - before.wy * bx;
        const px = v.x + w.y * az - w.z * ay, py = v.y + w.z * ax - w.x * az, pz = v.z + w.x * ay - w.y * ax;
        jx = px - ux;
        jy = py - uy;
        jz = pz - uz;
        if (!p.held.net) {
          // What the grip must hold, per kg: gravity less the deck's own acceleration there, the water's lift and the
          // current's pull, split into the part pressing it onto the deck and the part along it.
          const k = CARGO.drag * share;
          const gx = -jx / DT + k * (sample.flowX - px);
          const gy = -GRAVITY - jy / DT + (WATER_DENSITY * GRAVITY * p.volume * share) / p.spec.mass;
          const gz = -jz / DT + k * (sample.flowZ - pz);
          const press = -(gx * nx + gy * ny + gz * nz);
          const sx = gx + press * nx, sy = gy + press * ny, sz = gz + press * nz;
          const along = Math.sqrt(sx * sx + sy * sy + sz * sz);
          // What friction cannot hold, per kg: the shove along the deck beyond the grip, and any lift off it. It
          // adds up to a slide, which spare grip brakes again, so the solver's one-step shudders on a raft pinned on
          // rock do not shake cargo loose: a knock, a drop, a tilt past the grip or a wash does.
          const excess = press > 0 ? along - GRIP * press : along - press;
          p.slip = Math.max(0, p.slip + excess * DT);
          if (p.slip > CARGO.slipSpeed) {
            // It breaks free, carrying on as it was moving: the jolt went into the slide, not into it.
            const h = p.held;
            this.raft.unstow(p.id);
            p.held = null;
            this.loosen(p, h.x, h.y, h.z, h.turn, null);
            p.body!.setLinvel({ x: ux, y: uy, z: uz }, true);
            p.body!.setAngvel({ x: before.wx, y: before.wy, z: before.wz }, true);
            p.before.x = ux;
            p.before.y = uy;
            p.before.z = uz;
            jx = jy = jz = 0;
            freed = true;
          }
        }
      } else {
        const pv = p.body!.linvel();
        jx = pv.x - p.before.x;
        jy = pv.y - p.before.y;
        jz = pv.z - p.before.z;
        // Gravity alone takes g × DT off the fall each step: that is no jolt.
        jy += GRAVITY * DT;
      }
      const jolt = Math.sqrt(jx * jx + jy * jy + jz * jz);
      if (p.spec.breakSpeed !== undefined && jolt > p.spec.breakSpeed * this.mods.jolt && p.condition > 0) {
        p.condition = 0;
        events.push({ tick, type: 'cargo', what: 'broken', id: p.id, kind: p.kind, jolt: Math.round(jolt * 10) / 10 });
      }
      if (p.inside > 0 && jolt > LIVE.open && p.where === 'aboard' && !p.netted && !this.mods.calm) this.burst(p, jolt, tick, events);
      if (depth > CARGO.wetDepth) {
        p.wet += DT;
        if (p.spec.wetLimit !== undefined && p.wet >= p.spec.wetLimit * this.mods.dry && p.condition > 0) {
          p.condition = 0;
          events.push({ tick, type: 'cargo', what: 'ruined', id: p.id, kind: p.kind });
        }
      }
      if (!p.body || freed) continue;
      if (p.where === 'aboard') {
        // On the deck, in the raft's frame.
        const dx = x - t.x, dy = y - t.y, dz = z - t.z;
        const lx = r[0] * dx + r[3] * dy + r[6] * dz;
        const ly = r[1] * dx + r[4] * dy + r[7] * dz;
        const lz = r[2] * dx + r[5] * dy + r[8] * dz;
        if (cellAt(this.raft.hull, lx, lz) < 0 || ly < p.half.y - CARGO.overboardDrop) {
          p.where = 'overboard';
          p.still = 0;
          events.push({ tick, type: 'cargo', what: 'overboard', id: p.id, kind: p.kind });
        } else {
          this.rest(p, lx, ly, lz, x - com.x, y - com.y, z - com.z, v, w);
        }
      } else {
        // Thrown by the bear from the water onto the deck: aboard again, and held once it rests. (Anything else that
        // went over the side stays overboard.)
        const dx = x - t.x, dy = y - t.y, dz = z - t.z;
        const lx = r[0] * dx + r[3] * dy + r[6] * dz;
        const ly = r[1] * dx + r[4] * dy + r[7] * dz;
        const lz = r[2] * dx + r[5] * dy + r[8] * dz;
        if (p.byBear && cellAt(this.raft.hull, lx, lz) >= 0 && ly > reachUp(p, c.rotation()) - CARGO.restGap && ly < CARGO.aboardHeight) {
          p.byBear = false;
          p.where = 'aboard';
          p.still = 0;
          events.push({ tick, type: 'cargo', what: 'aboard', id: p.id, kind: p.kind });
          continue;
        }
        const far = (x - t.x) * (x - t.x) + (z - t.z) * (z - t.z);
        const sank = y + p.half.y < sample.surfaceY - CARGO.sunkDepth;
        if (sank || far > LOOSE.range * LOOSE.range) {
          p.where = 'lost';
          this.world.removeRigidBody(p.body);
          p.body = p.collider = null;
          this.chickens.dropCrate(p.id);
          events.push({ tick, type: 'cargo', what: 'lost', id: p.id, kind: p.kind, why: sank ? 'sank' : 'drifted' });
        }
      }
    }
    this.chickens.settle(river, tick, events);
  }

  /**
   * Grab near a loose chicken, at (x, y, z) in the world: the nearest within LIVE.catch goes back in its crate.
   * Returns whether one did.
   */
  catchChicken(x: number, y: number, z: number, tick: number, events: EventLog): boolean {
    const crate = this.chickens.catchNear(x, y, z, LIVE.catch);
    if (crate < 0) return false;
    const p = this.find(crate);
    if (p) p.inside++;
    events.push({ tick, type: 'cargo', what: 'caught', id: crate, inside: p?.inside ?? 0 });
    return true;
  }

  /** Whether a crate of chickens has none left to deliver: none inside and none loose to catch. */
  empty(p: Package): boolean {
    return p.kind === 'live' && p.inside <= 0 && this.chickens.count(p.id) === 0;
  }

  /** A crate of chickens jolted `jolt` m/s bursts open: those inside run loose. */
  private burst(p: Package, jolt: number, tick: number, events: EventLog): void {
    const c = p.collider!;
    const at = c.translation(), q = c.rotation();
    // It moved as that point of the raft did while held, else as its own body does.
    let v: Vec;
    if (p.body) v = p.body.linvel();
    else {
      const raft = this.raft.body;
      const rv = raft.linvel(), w = raft.angvel(), com = raft.worldCom();
      const ax = at.x - com.x, ay = at.y - com.y, az = at.z - com.z;
      v = { x: rv.x + w.y * az - w.z * ay, y: rv.y + w.z * ax - w.x * az, z: rv.z + w.x * ay - w.y * ax };
    }
    const n = p.inside;
    p.inside = 0;
    this.chickens.release(p.id, n, at, reachUp(p, q), v);
    events.push({ tick, type: 'cargo', what: 'opened', id: p.id, kind: p.kind, chickens: n, jolt: Math.round(jolt * 10) / 10 });
  }

  /**
   * Crates of chickens held by their grip shuffle about the deck now and then (LIVE): a little one way or another and
   * a turn, never off the deck nor into another package. A net or Hen Whisperer keeps them still.
   */
  private wobble(): void {
    for (const p of this.packages) {
      const h = p.held;
      if (p.kind !== 'live' || !h || h.net || p.inside <= 0 || this.mods.calm) continue;
      if (p.wobbleIn <= 0) p.wobbleIn = this.nextWobble();
      if (--p.wobbleIn > 0) continue;
      p.wobbleIn = this.nextWobble();
      const x = h.x + this.rng.range(-LIVE.shuffle, LIVE.shuffle);
      const z = h.z + this.rng.range(-LIVE.shuffle, LIVE.shuffle);
      const turn = mul(quatOfYaw((this.rng.range(-LIVE.turn, LIVE.turn) * PI) / 180), h.turn);
      if (!this.roomFor(p, x, z, turn)) continue;
      this.raft.unstow(p.id);
      const slip = p.slip;
      this.hold(p, x, h.y, z, turn, false);
      p.slip = slip;
    }
  }

  private nextWobble(): number {
    return Math.max(1, Math.round(WOBBLE_TICKS * this.rng.range(0.5, 1.5)));
  }

  /** Whether package `p`, held at (x, z) on the deck turned `turn`, lies wholly on the deck and clear of every other one held. */
  private roomFor(p: Package, x: number, z: number, turn: Quat): boolean {
    // Its footprint's corners: its half extents turned by its yaw on the deck.
    const yaw = yawOfTurn(turn);
    const c = cos(yaw), s = sin(yaw);
    for (const [sx, sz] of CORNERS) {
      const ox = sx * p.half.x, oz = sz * p.half.z;
      if (cellAt(this.raft.hull, x + ox * c + oz * s, z - ox * s + oz * c) < 0) return false;
    }
    const mine = Math.sqrt(p.half.x * p.half.x + p.half.z * p.half.z);
    for (const q of this.packages) {
      if (q === p || !q.held) continue;
      const theirs = Math.sqrt(q.half.x * q.half.x + q.half.z * q.half.z);
      const d2 = (q.held.x - x) * (q.held.x - x) + (q.held.z - z) * (q.held.z - z);
      const was = (q.held.x - p.held!.x) * (q.held.x - p.held!.x) + (q.held.z - p.held!.z) * (q.held.z - p.held!.z);
      // Within each other's reach, it may only move away.
      if (d2 < (mine + theirs) * (mine + theirs) && d2 < was) return false;
    }
    return true;
  }

  /** Sets loose the packages whose cell broke off: each where it was, moving as the raft was (`motion`). */
  release(ids: readonly number[], motion: Motion): void {
    for (const id of ids) {
      const p = this.packages.find((q) => q.id === id);
      if (!p || !p.held) continue;
      const h = p.held;
      p.held = null;
      p.collider = null;
      this.loosen(p, h.x, h.y, h.z, h.turn, motion);
    }
  }

  /**
   * Rain (0..1) on the packages aboard or in the bear's paws that no net covers: letters and paper goods lose
   * condition while it falls on them (RAIN_SOAK in rules/weather.ts). Letters it spoils altogether are ruined.
   */
  rainOn(rain: number, tick: number, events: EventLog): void {
    if (rain <= 0) return;
    for (const p of this.packages) {
      const soak = RAIN_SOAK[p.kind];
      if (!soak || p.netted || p.condition <= soak.floor) continue;
      if (p.where !== 'aboard' && p.where !== 'carried') continue;
      p.condition = Math.max(soak.floor, p.condition - soak.rate * rain * DT);
      if (p.condition <= 0) events.push({ tick, type: 'cargo', what: 'ruined', id: p.id, kind: p.kind, why: 'rain' });
    }
  }

  /** The package with this id, if there is one. */
  find(id: number): Package | null {
    for (const p of this.packages) if (p.id === id) return p;
    return null;
  }

  /**
   * The bear picks package `id` up, off the deck (out of a net too) or out of the water: from now on it rides in the
   * bear's paws as a collider that meets nothing, placed by carryTo, until letGo. Null if it cannot be picked up.
   */
  pickUp(id: number): Package | null {
    const p = this.find(id);
    if (!p || p.where === 'lost' || p.where === 'carried' || p.where === 'delivered') return null;
    // Where it is, read before its collider goes (a held package's is the raft's; a loose one's, its own body's).
    const at = p.collider ? p.collider.translation() : { x: 0, y: 0, z: 0 };
    if (p.held) {
      this.raft.unstow(p.id);
      p.held = null;
    } else if (p.body) {
      this.world.removeRigidBody(p.body);
      p.body = null;
    }
    p.collider = this.world.createCollider(RAPIER.ColliderDesc.cuboid(p.half.x, p.half.y, p.half.z)
      .setTranslation(at.x, at.y, at.z)
      .setCollisionGroups(0));
    p.where = 'carried';
    p.still = 0;
    p.slip = 0;
    return p;
  }

  /** Puts a carried package at (x, y, z) in the world, turned `yaw`. */
  carryTo(p: Package, x: number, y: number, z: number, yaw: number): void {
    const c = p.collider!;
    c.setTranslation({ x, y, z });
    c.setRotation(quatOfYaw(yaw));
  }

  /**
   * The bear lets go of a carried package where it is, moving at `v` (world): a body of its own again, aboard if it is
   * over the deck and overboard if not. Set down on a cell with a net that has room (`net`), the net takes it. Given
   * `events`, a package that goes overboard so (dropped over the side) is logged.
   */
  letGo(p: Package, v: Vec, net: boolean, tick = 0, events: EventLog | null = null): void {
    const c = p.collider!;
    const at = c.translation(), q = c.rotation();
    this.world.removeCollider(c, false);
    p.collider = null;
    const raft = this.raft.body;
    const t = raft.translation(), r = matrix(raft.rotation());
    const dx = at.x - t.x, dy = at.y - t.y, dz = at.z - t.z;
    const lx = r[0] * dx + r[3] * dy + r[6] * dz;
    const ly = r[1] * dx + r[4] * dy + r[7] * dz;
    const lz = r[2] * dx + r[5] * dy + r[8] * dz;
    const slot = this.raft.slotAt(lx, lz);
    p.where = slot >= 0 && ly > -CARGO.overboardDrop ? 'aboard' : 'overboard';
    p.byBear = true;
    if (p.where === 'overboard' && events) events.push({ tick, type: 'cargo', what: 'overboard', id: p.id, kind: p.kind, why: 'dropped' });
    if (net && p.where === 'aboard' && this.raft.nets.includes(slot) && this.raft.nettedOn(slot).length < this.netHolds) {
      this.hold(p, lx, NET.thickness + p.half.y, lz, relative(raft.rotation(), q), true);
      return;
    }
    this.bodyAt(p, at, q, v);
  }

  /** Package `id` is taken (the heron's fee; thieving otters, sim/encounters): gone, wherever it was. */
  take(id: number, tick: number, events: EventLog, why = 'heron'): void {
    const p = this.find(id);
    if (!p || p.where === 'lost' || p.where === 'delivered') return;
    this.vanish(p);
    p.where = 'lost';
    p.lostTo = why;
    this.chickens.dropCrate(p.id);
    events.push({ tick, type: 'cargo', what: 'lost', id: p.id, kind: p.kind, why });
  }

  /** Package `id` reached its recipient (sim/post): it leaves the river. */
  deliver(id: number): void {
    const p = this.find(id);
    if (!p || p.where === 'lost' || p.where === 'delivered' || p.where === 'carried') return;
    this.vanish(p);
    p.where = 'delivered';
    this.chickens.dropCrate(p.id);
  }

  /**
   * Takes package `id` off the deck and out of the run altogether, as if it had never been loaded (a contract put back
   * at the post office). Only a package held on the deck can go; returns whether it went.
   */
  remove(id: number): boolean {
    const k = this.packages.findIndex((q) => q.id === id);
    if (k < 0 || !this.packages[k].held) return false;
    this.vanish(this.packages[k]);
    this.chickens.dropCrate(id);
    this.packages.splice(k, 1);
    return true;
  }

  /** Takes a package's collider (and body) out of the world, wherever it is. */
  private vanish(p: Package): void {
    if (p.held) {
      this.raft.unstow(p.id);
      p.held = null;
    } else if (p.body) {
      this.world.removeRigidBody(p.body);
    } else if (p.collider) {
      this.world.removeCollider(p.collider, false);
    }
    p.body = p.collider = null;
  }

  /**
   * A ground pound at (x, z) on the deck (raft frame): packages held by their grip within `radius` m jump up off it
   * at `speed` m/s. Netted ones stay put.
   */
  pop(x: number, z: number, radius: number, speed: number): number[] {
    const out: number[] = [];
    const motion = motionAt(this.raft.body);
    for (const p of this.packages) {
      const h = p.held;
      if (!h || h.net) continue;
      if ((h.x - x) * (h.x - x) + (h.z - z) * (h.z - z) > radius * radius) continue;
      this.raft.unstow(p.id);
      p.held = null;
      this.loosen(p, h.x, h.y + 0.02, h.z, h.turn, motion);
      const b = p.body!;
      const v = b.linvel();
      b.setLinvel({ x: v.x, y: v.y + speed, z: v.z }, true);
      p.before.y += speed;
      out.push(p.id);
    }
    return out;
  }

  /** The bear runs into package `id`, held by its grip on the deck: it breaks free and slides on at `v` (world). */
  shove(id: number, v: Vec): void {
    const p = this.find(id);
    const h = p?.held;
    if (!p || !h || h.net) return;
    this.raft.unstow(p.id);
    p.held = null;
    this.loosen(p, h.x, h.y + 0.01, h.z, h.turn, motionAt(this.raft.body));
    p.body!.setLinvel(v, true);
    p.before.x = v.x;
    p.before.y = v.y;
    p.before.z = v.z;
  }

  /** The package whose collider this is, if any. */
  owner(collider: Collider): Package | null {
    const handle = collider.handle;
    for (const p of this.packages) if (p.collider && p.collider.handle === handle) return p;
    return null;
  }

  /** How many packages are `where`. */
  count(where: CargoWhere): number {
    let n = 0;
    for (const p of this.packages) if (p.where === where) n++;
    return n;
  }

  hash(h: Hasher): void {
    for (const p of this.packages) {
      h.nums([p.id, WHERE.indexOf(p.where), p.held ? (p.held.net ? 2 : 1) : 0]);
      h.nums([p.wet, p.condition, p.still, p.byBear ? 1 : 0]);
      if (p.lostTo) h.str(p.lostTo);
      if (p.kind === 'live') h.nums([p.inside, p.wobbleIn]);
      if (p.held) h.nums([p.held.x, p.held.y, p.held.z, p.held.turn.x, p.held.turn.y, p.held.turn.z, p.held.turn.w, p.slip]);
      if (p.body) {
        const t = p.body.translation(), q = p.body.rotation(), v = p.body.linvel(), w = p.body.angvel();
        h.nums([t.x, t.y, t.z, q.x, q.y, q.z, q.w, v.x, v.y, v.z, w.x, w.y, w.z]);
      }
    }
    // Only once there has been a chicken loose, so runs without one hash as they always did.
    if (this.chickens.list.length > 0) this.chickens.hash(h);
  }

  /** For the renderer: every package not lost, where it is in the world. */
  draw(): CargoSnapshot[] {
    const out: CargoSnapshot[] = [];
    for (const p of this.packages) {
      if (p.where === 'lost' || p.where === 'delivered') continue;
      const c = p.collider!;
      const t = c.translation(), q = c.rotation();
      out.push({
        id: p.id,
        kind: p.kind,
        p: [t.x, t.y, t.z],
        q: [q.x, q.y, q.z, q.w],
        size: [p.spec.size[0], p.spec.size[1], p.spec.size[2]],
        netted: p.netted,
        condition: p.condition,
        wet: p.wet > 0,
        item: p.item,
        express: p.express,
        inside: p.inside,
        loose: p.kind === 'live' ? this.chickens.count(p.id) : 0,
      });
    }
    return out;
  }

  /** For bots and agents: every package, where it is and how it fares. */
  observe(): CargoObservation[] {
    const raft = this.raft.body;
    const t = raft.translation();
    const r = matrix(raft.rotation());
    return this.packages.map((p) => {
      let x = 0, z = 0, deck: { x: number; z: number } | null = null;
      if (p.collider) {
        const c = p.collider.translation();
        x = c.x;
        z = c.z;
        if (p.where === 'aboard') {
          const dx = c.x - t.x, dy = c.y - t.y, dz = c.z - t.z;
          deck = { x: r[0] * dx + r[3] * dy + r[6] * dz, z: r[2] * dx + r[5] * dy + r[8] * dz };
        }
      }
      return {
        id: p.id, kind: p.kind, where: p.where, netted: p.netted, x, z, deck, condition: p.condition, wet: p.wet,
        express: p.express, item: p.item, inside: p.inside,
      };
    });
  }

  /**
   * A loose package aboard at (lx, ly, lz) on the deck, (rx, ry, rz) from the raft's centre of mass: once it has lain
   * on one of its faces on the deck, moving with it, for CARGO.restTime, its grip holds it again, set square on that face.
   */
  private rest(p: Package, lx: number, ly: number, lz: number, rx: number, ry: number, rz: number, v: Vec, w: Vec): void {
    const b = p.body!;
    const pv = b.linvel(), pw = b.angvel();
    const dvx = pv.x - (v.x + w.y * rz - w.z * ry);
    const dvy = pv.y - (v.y + w.z * rx - w.x * rz);
    const dvz = pv.z - (v.z + w.x * ry - w.y * rx);
    const dwx = pw.x - w.x, dwy = pw.y - w.y, dwz = pw.z - w.z;
    const q = relative(this.raft.body.rotation(), b.rotation());
    // The deck's up in the package's own frame: the face it lies on, and how high that face holds its middle.
    const ux = 2 * (q.x * q.y + q.w * q.z), uy = 1 - 2 * (q.x * q.x + q.z * q.z), uz = 2 * (q.y * q.z - q.w * q.x);
    const flat = Math.max(Math.abs(ux), Math.abs(uy), Math.abs(uz)) > REST_FLAT;
    const reach = Math.abs(ux) * p.half.x + Math.abs(uy) * p.half.y + Math.abs(uz) * p.half.z;
    const onDeck = ly - reach < CARGO.restGap;
    const slow = dvx * dvx + dvy * dvy + dvz * dvz < CARGO.restSpeed * CARGO.restSpeed &&
      dwx * dwx + dwy * dwy + dwz * dwz < CARGO.restSpin * CARGO.restSpin;
    p.still = flat && onDeck && slow ? p.still + 1 : 0;
    if (p.still < REST_TICKS) return;
    p.still = 0;
    this.world.removeRigidBody(b);
    p.body = null;
    // Square on the face it lies on, its lowest point where it was (on the deck, or on a net's mat).
    const ax = Math.abs(ux), ay = Math.abs(uy), az = Math.abs(uz);
    const k = ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2;
    const half = k === 0 ? p.half.x : k === 1 ? p.half.y : p.half.z;
    const s = (k === 0 ? ux : k === 1 ? uy : uz) < 0 ? -1 : 1;
    // That axis in the raft's frame, turned onto the deck's up by the shortest way.
    const ex = k === 0 ? 1 : 0, ey = k === 1 ? 1 : 0, ez = k === 2 ? 1 : 0;
    const a = turnVec(q, s * ex, s * ey, s * ez);
    const fix = { x: -a.z, y: 0, z: a.x, w: 1 + a.y };
    const n = Math.sqrt(fix.x * fix.x + fix.z * fix.z + fix.w * fix.w);
    fix.x /= n;
    fix.z /= n;
    fix.w /= n;
    // Only the bear puts a package under a net (M3b): one that comes to rest on a net's cell is held by its grip.
    this.hold(p, lx, ly - reach + half, lz, mul(fix, q), false);
  }

  /** Holds `p` on the deck at (x, y, z) in the raft's frame, turned `turn`: by a net, or only by its grip. */
  private hold(p: Package, x: number, y: number, z: number, turn: Quat, net: boolean): void {
    p.held = { x, y, z, turn, net };
    p.byBear = false;
    p.slip = 0;
    p.collider = this.raft.stow(p.id, p.half, p.spec.mass, x, y, z, turn, net);
  }

  /**
   * Makes `p` a body of its own at (x, y, z), turned `turn`, in the raft's frame, moving as that point of the raft was
   * (`motion`; null leaves it to the caller).
   */
  private loosen(p: Package, x: number, y: number, z: number, turn: Quat, motion: Motion | null): void {
    const raft = this.raft.body;
    const t = raft.translation(), q = raft.rotation();
    const r = matrix(q);
    const wx = t.x + r[0] * x + r[1] * y + r[2] * z;
    const wy = t.y + r[3] * x + r[4] * y + r[5] * z;
    const wz = t.z + r[6] * x + r[7] * y + r[8] * z;
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(wx, wy, wz)
      .setRotation(mul(q, turn))
      .setAngularDamping(CARGO.spinDamping)
      .setCcdEnabled(true));
    body.userData = PACKAGE_BODY;
    p.collider = this.world.createCollider(RAPIER.ColliderDesc.cuboid(p.half.x, p.half.y, p.half.z)
      .setMass(p.spec.mass)
      .setFriction(CARGO.friction)
      .setRestitution(CARGO.restitution)
      .setCollisionGroups(GROUPS.cargo), body);
    p.body = body;
    p.still = 0;
    if (!motion) return;
    const dx = wx - motion.cx, dy = wy - motion.cy, dz = wz - motion.cz;
    p.before.x = motion.vx + motion.wy * dz - motion.wz * dy;
    p.before.y = motion.vy + motion.wz * dx - motion.wx * dz;
    p.before.z = motion.vz + motion.wx * dy - motion.wy * dx;
    body.setLinvel(p.before, true);
    body.setAngvel({ x: motion.wx, y: motion.wy, z: motion.wz }, true);
  }

  /** Makes `p` a body of its own at `at` in the world, turned `q`, moving at `v`. */
  private bodyAt(p: Package, at: Vec, q: Quat, v: Vec): void {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(at.x, at.y, at.z)
      .setRotation(q)
      .setAngularDamping(CARGO.spinDamping)
      .setCcdEnabled(true));
    body.userData = PACKAGE_BODY;
    p.collider = this.world.createCollider(RAPIER.ColliderDesc.cuboid(p.half.x, p.half.y, p.half.z)
      .setMass(p.spec.mass)
      .setFriction(CARGO.friction)
      .setRestitution(CARGO.restitution)
      .setCollisionGroups(GROUPS.cargo), body);
    p.body = body;
    p.still = 0;
    body.setLinvel(v, true);
    p.before.x = v.x;
    p.before.y = v.y;
    p.before.z = v.z;
  }
}

/** A body's motion now, as damage.ts's Motion. */
function motionAt(b: RigidBody): Motion {
  const v = b.linvel(), w = b.angvel(), c = b.worldCom();
  return { vx: v.x, vy: v.y, vz: v.z, wx: w.x, wy: w.y, wz: w.z, cx: c.x, cy: c.y, cz: c.z };
}

/** The rotation `b` then `a`. */
function mul(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

/** How far package `p`, turned `q` in the world, reaches up and down from its middle: its half extents along the world's up. */
export function reachUp(p: Package, q: Quat): number {
  const ux = 2 * (q.x * q.y + q.w * q.z), uy = 1 - 2 * (q.x * q.x + q.z * q.z), uz = 2 * (q.y * q.z - q.w * q.x);
  return Math.abs(ux) * p.half.x + Math.abs(uy) * p.half.y + Math.abs(uz) * p.half.z;
}

/** Its footprint's four corners, as signs of its half extents. */
const CORNERS: readonly (readonly [number, number])[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

/** The yaw of a turn on the deck, for a package lying flat (its own up along the deck's). */
function yawOfTurn(q: Quat): number {
  // The turned +x axis, flattened: (1 - 2(y² + z²), 2(xz - wy)) gives cos and -sin of the yaw.
  const ax = 1 - 2 * (q.y * q.y + q.z * q.z), az = 2 * (q.x * q.z - q.w * q.y);
  return atan2(-az, ax);
}

/** The vector (x, y, z) turned by `q`. */
function turnVec(q: Quat, x: number, y: number, z: number): Vec {
  // v + 2w(u × v) + 2u × (u × v), with u the quaternion's vector part.
  const cx = q.y * z - q.z * y, cy = q.z * x - q.x * z, cz = q.x * y - q.y * x;
  return {
    x: x + 2 * (q.w * cx + q.y * cz - q.z * cy),
    y: y + 2 * (q.w * cy + q.z * cx - q.x * cz),
    z: z + 2 * (q.w * cz + q.x * cy - q.y * cx),
  };
}

/** `b` seen from `a`'s frame: a⁻¹ then b. */
function relative(a: Quat, b: Quat): Quat {
  return mul({ x: -a.x, y: -a.y, z: -a.z, w: a.w }, b);
}
