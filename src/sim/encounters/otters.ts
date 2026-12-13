// Otters (docs/GAME-DESIGN.md §5, §7): a stranded one wanting a lift, and a family of thieves. Neither has a body: an
// otter is a point the sim moves by its own small rules, aboard the raft (in its frame, so it rides along) or in the
// water (carried by the current as it swims). An otter aboard never blocks the bear or the cargo. Numbers in
// rules/encounters.ts (RIDER, THIEVES).
import type { Cargo } from '../cargo/cargo.ts';
import { hypot, PI } from '../core/dmath.ts';
import type { EventLog } from '../core/events.ts';
import { yawOf, yawOfQuat } from '../core/frames.ts';
import type { Hasher } from '../core/hash.ts';
import { DT } from '../core/time.ts';
import { matrix } from '../physics/water.ts';
import type { Raft } from '../raft/raft.ts';
import { PACKAGES, type PackageKind } from '../rules/cargo.ts';
import { RIDER, THIEVES } from '../rules/encounters.ts';
import { emptySample, type RiverField } from '../river/field.ts';
import type { BankSpot, RiderPlan } from './place.ts';

export type OtterPose = 'sit' | 'swim' | 'hop' | 'dive';

/** An otter as the renderer draws it: where, facing, how, and the package it makes off with (its kind), if any. */
export interface OtterSnapshot {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pose: OtterPose;
  parcel: string | null;
  /** It never moves (the thief's family, watching from their log): the page may draw it with what it sits on. */
  still: boolean;
}

/** What the otters see of the world each tick (sim/encounters/encounters.ts). */
export interface OtterWorld {
  readonly river: RiverField;
  readonly raft: Raft;
  readonly cargo: Cargo;
  readonly events: EventLog;
  tick(): number;
  /** The run is under way (the raft has left the post office). */
  launched(): boolean;
  /** m along the river of the raft's middle. */
  raftS(): number;
  /** The bear's feet in the world, and in the raft's frame while it stands aboard (else null). */
  bearFeet(): { x: number; y: number; z: number };
  bearOnDeck(): { x: number; z: number } | null;
}

const sample = emptySample();
const out = { x: 0, y: 0, z: 0 };

/** A point in the raft's frame (x right, y up from the deck's top, z toward the stern) in the world. */
export function deckToWorld(raft: Raft, x: number, y: number, z: number, o: { x: number; y: number; z: number } = out): { x: number; y: number; z: number } {
  const t = raft.body.translation(), r = matrix(raft.body.rotation());
  o.x = t.x + r[0] * x + r[1] * y + r[2] * z;
  o.y = t.y + r[3] * x + r[4] * y + r[5] * z;
  o.z = t.z + r[6] * x + r[7] * y + r[8] * z;
  return o;
}

/** A world point in the raft's frame (on the deck's plane: x and z). */
export function worldToDeck(raft: Raft, wx: number, wy: number, wz: number): { x: number; z: number } {
  const t = raft.body.translation(), r = matrix(raft.body.rotation());
  const dx = wx - t.x, dy = wy - t.y, dz = wz - t.z;
  // The transpose turns the world back into the raft's frame.
  return { x: r[0] * dx + r[3] * dy + r[6] * dz, z: r[2] * dx + r[5] * dy + r[8] * dz };
}

/** Where packages lie aboard, in the raft's frame. */
function packagesOnDeck(w: OtterWorld): { id: number; x: number; z: number; netted: boolean; kind: PackageKind }[] {
  const list: { id: number; x: number; z: number; netted: boolean; kind: PackageKind }[] = [];
  for (const p of w.cargo.packages) {
    if (p.where !== 'aboard') continue;
    if (p.held) list.push({ id: p.id, x: p.held.x, z: p.held.z, netted: p.held.net, kind: p.kind });
    else if (p.collider) {
      const t = p.collider.translation();
      list.push({ id: p.id, ...worldToDeck(w.raft, t.x, t.y, t.z), netted: false, kind: p.kind });
    }
  }
  return list;
}

/** What a thief may take: lying loose (no net over it), and light enough for an otter to swim off with. */
function takeable(p: { netted: boolean; kind: PackageKind }): boolean {
  return !p.netted && PACKAGES[p.kind].mass <= THIEVES.carry;
}

/** Whether the raft still has cell (i, j). */
function hasCell(raft: Raft, i: number, j: number): boolean {
  return raft.hull.cells.some((c) => c.i === i && c.j === j);
}

export type RiderState = 'waiting' | 'hopping' | 'riding' | 'ashore' | 'swimming' | 'gone';
const RIDER_STATES: readonly RiderState[] = ['waiting', 'hopping', 'riding', 'ashore', 'swimming', 'gone'];

/**
 * The stranded otter: it waits on a rock at the water's edge; when the raft passes within RIDER.hop of it, it hops
 * aboard onto a free cell and rides there (moving to another when a package or the bear comes onto its cell). Tied
 * up at a trading post or the harbour, it hops ashore and pays its fare. If its cell breaks off, it swims away.
 */
export class Rider {
  readonly plan: RiderPlan;
  state: RiderState = 'waiting';
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** The cell it sits on (or hops to), and where on it (raft frame). */
  private cell: { i: number; j: number; x: number; z: number } | null = null;
  /** A hop: where from (world), where to (world, for one ashore), and s into it. */
  private from = { x: 0, y: 0, z: 0 };
  private to: { x: number; y: number; z: number } | null = null;
  private t = 0;
  private look = 0;
  private swum = 0;
  paid = false;

  constructor(plan: RiderPlan, river: RiverField) {
    this.plan = plan;
    river.sample(plan.x, plan.z, sample);
    this.x = plan.x;
    this.z = plan.z;
    this.y = sample.surfaceY + Rider.rock;
    const c = river.centre(plan.s);
    // Facing out over the water.
    this.yaw = yawOf(c.tz * plan.side, -c.tx * plan.side);
  }

  /** m its rock stands above the water. */
  static readonly rock = 0.35;

  step(w: OtterWorld): void {
    const raft = w.raft;
    if (this.state === 'waiting') {
      if (!w.launched()) return;
      let near = Infinity;
      for (const c of raft.hull.cells) {
        const p = deckToWorld(raft, c.x, 0, c.z);
        near = Math.min(near, hypot(p.x - this.x, p.z - this.z));
      }
      if (near > RIDER.hop) return;
      const cell = this.freeCell(w);
      if (!cell) return;
      this.hopTo(cell);
      w.events.push({ tick: w.tick(), type: 'otter', what: 'aboard', fare: this.plan.fare });
      return;
    }
    if (this.state === 'hopping' || this.state === 'riding') {
      const cell = this.cell!;
      if (!hasCell(raft, cell.i, cell.j)) return this.fallIn(w, 'its cell broke off');
      const at = deckToWorld(raft, cell.x, 0, cell.z);
      if (this.state === 'hopping') {
        this.t += DT;
        const k = Math.min(1, this.t / RIDER.hopTime);
        this.x = this.from.x + (at.x - this.from.x) * k;
        this.z = this.from.z + (at.z - this.from.z) * k;
        this.y = this.from.y + (at.y - this.from.y) * k + 4 * RIDER.hopHeight * k * (1 - k);
        if (k >= 1) this.state = 'riding';
        return;
      }
      this.x = at.x;
      this.y = at.y;
      this.z = at.z;
      // Sitting facing the bow, a little turned to look about.
      this.yaw = yawOfQuat(raft.body.rotation()) + 0.5;
      this.look -= DT;
      if (this.look <= 0) {
        this.look = RIDER.look;
        if (this.crowded(w, cell)) {
          const other = this.freeCell(w);
          if (other) this.hopTo(other);
        }
      }
      return;
    }
    if (this.state === 'ashore' && this.to) {
      this.t += DT;
      const k = Math.min(1, this.t / RIDER.hopTime);
      this.x = this.from.x + (this.to.x - this.from.x) * k;
      this.z = this.from.z + (this.to.z - this.from.z) * k;
      this.y = this.from.y + (this.to.y - this.from.y) * k + 4 * RIDER.hopHeight * k * (1 - k);
      if (k >= 1) this.to = null;
      return;
    }
    if (this.state === 'swimming') this.swimAway(w);
  }

  /** Tied up at a trading post's or the harbour's jetty: it hops onto the jetty (at `x`, `y`, `z`) and pays. */
  pay(x: number, y: number, z: number): number {
    if (this.state !== 'riding' && this.state !== 'hopping') return 0;
    this.state = 'ashore';
    this.from = { x: this.x, y: this.y, z: this.z };
    this.to = { x, y, z };
    this.t = 0;
    this.paid = true;
    return this.plan.fare;
  }

  /** The run ended: at the harbour it pays as it hops off; any other way, it swims off unpaid. */
  aboard(): boolean {
    return this.state === 'riding' || this.state === 'hopping';
  }

  /** Into the water and away, unpaid. */
  fallIn(w: OtterWorld, why: string): void {
    if (this.state !== 'riding' && this.state !== 'hopping') return;
    this.state = 'swimming';
    this.cell = null;
    this.swum = 0;
    w.river.sample(this.x, this.z, sample);
    this.y = sample.surfaceY;
    w.events.push({ tick: w.tick(), type: 'otter', what: 'left', why });
  }

  snapshot(id: number): OtterSnapshot | null {
    if (this.state === 'gone') return null;
    const pose: OtterPose = this.state === 'swimming' ? 'swim' : (this.state === 'hopping' || (this.state === 'ashore' && this.to)) ? 'hop' : 'sit';
    return { id, x: this.x, y: this.y, z: this.z, yaw: this.yaw, pose, parcel: null, still: false };
  }

  hash(h: Hasher): void {
    const c = this.cell;
    h.nums([RIDER_STATES.indexOf(this.state), this.x, this.y, this.z, this.yaw, this.t, this.look, this.swum, this.paid ? 1 : 0]);
    h.nums(c ? [c.i, c.j, c.x, c.z] : [-999]);
  }

  private hopTo(cell: { i: number; j: number; x: number; z: number }): void {
    this.from = { x: this.x, y: this.y, z: this.z };
    this.cell = cell;
    this.t = 0;
    this.state = 'hopping';
  }

  /** The free cell nearest it: no package or bear on it, and not the tiller's, a mast's or an anchor's. */
  private freeCell(w: OtterWorld): { i: number; j: number; x: number; z: number } | null {
    const raft = w.raft;
    const here = worldToDeck(raft, this.x, this.y, this.z);
    let best: { i: number; j: number; x: number; z: number } | null = null, bestD = Infinity;
    for (const c of raft.hull.cells) {
      if (this.cell && c.i === this.cell.i && c.j === this.cell.j) continue;
      if (this.crowded(w, c)) continue;
      const d = (c.x - here.x) * (c.x - here.x) + (c.z - here.z) * (c.z - here.z);
      if (d < bestD) {
        bestD = d;
        best = { i: c.i, j: c.j, x: c.x, z: c.z };
      }
    }
    return best;
  }

  /**
   * Whether a package or the bear is on the cell, the tiller's oar is worked there, or a mast or an anchor stands on
   * it: the bear's stations, kept clear as the packages are kept off them (post/contracts.ts deckSpot).
   */
  private crowded(w: OtterWorld, cell: { i: number; j: number; x: number; z: number }): boolean {
    if (w.raft.fittings.some((f) => (f.kind === 'mast' || f.kind === 'anchor') && f.i === cell.i && f.j === cell.j)) return true;
    const { x, z } = cell;
    const r = RIDER.crowd;
    const bear = w.bearOnDeck();
    if (bear && (bear.x - x) * (bear.x - x) + (bear.z - z) * (bear.z - z) < 4 * r * r) return true;
    const tiller = w.raft.tiller.grip;
    if (Math.abs(tiller.x - x) < 0.5 + r && Math.abs(tiller.z - z) < 0.5 + r) return true;
    return packagesOnDeck(w).some((p) => Math.abs(p.x - x) < 0.5 + r * 0.5 && Math.abs(p.z - z) < 0.5 + r * 0.5);
  }

  /** Swimming off toward its bank, then gone. */
  private swimAway(w: OtterWorld): void {
    w.river.sample(this.x, this.z, sample);
    const c = w.river.centre(sample.s);
    const side = sample.d >= 0 ? 1 : -1;
    // Toward its bank: right of downstream is (-tz, tx).
    const ux = -c.tz * side, uz = c.tx * side;
    this.x += (sample.flowX + ux * RIDER.swim) * DT;
    this.z += (sample.flowZ + uz * RIDER.swim) * DT;
    this.y = sample.surfaceY;
    this.yaw = yawOf(ux, uz);
    this.swum += RIDER.swim * DT;
    if (this.swum >= RIDER.away || Math.abs(sample.d) > sample.halfWidth - 0.3) this.state = 'gone';
  }
}

export type ThiefState = 'watching' | 'coming' | 'climbing' | 'fleeing' | 'home';
const THIEF_STATES: readonly ThiefState[] = ['watching', 'coming', 'climbing', 'fleeing', 'home'];

/**
 * A family of thieving otters on a bank of calm water. When a raft with a package lying loose aboard passes within
 * THIEVES.notice, one swims out to it; if it climbs aboard with the bear more than THIEVES.scare away, it takes the
 * nearest package not under a net and makes off with it (its contract fails: stolen). The bear coming that near scares
 * it off. A family tries once, and never in fast water.
 */
export class Thieves {
  readonly plan: BankSpot;
  state: ThiefState = 'watching';
  /** The family on the bank (world), the first of them the one that swims out. */
  readonly family: { x: number; y: number; z: number; yaw: number }[] = [];
  x: number;
  y: number;
  z: number;
  yaw: number;
  parcel: string | null = null;
  private t = 0;
  /** Where on the raft it climbed aboard (raft frame). */
  private on = { x: 0, z: 0 };

  constructor(plan: BankSpot, river: RiverField) {
    this.plan = plan;
    for (let k = 0; k < THIEVES.family; k++) {
      const s = plan.s + (k - (THIEVES.family - 1) / 2) * 0.9;
      const c = river.centre(s);
      const d = plan.side * (river.halfWidth(s) - THIEVES.fromBank - (k % 2) * 0.35);
      const x = c.x - c.tz * d, z = c.z + c.tx * d;
      river.sample(x, z, sample);
      this.family.push({ x, y: sample.surfaceY + Thieves.bank, z, yaw: yawOf(c.tz * plan.side, -c.tx * plan.side) + (k - 1) * 0.6 });
    }
    const first = this.family[0];
    this.x = first.x;
    this.y = first.y;
    this.z = first.z;
    this.yaw = first.yaw;
  }

  /** m the family's log lies above the water. */
  static readonly bank = 0.2;

  step(w: OtterWorld): void {
    const raft = w.raft;
    const tick = w.tick();
    if (this.state === 'watching') {
      if (!w.launched()) return;
      const mid = deckToWorld(raft, raft.centre.x, 0, raft.centre.z);
      if (hypot(mid.x - this.plan.x, mid.z - this.plan.z) > THIEVES.notice) return;
      if (flowAt(w.river, this.plan.x, this.plan.z) > THIEVES.maxFlow || flowAt(w.river, mid.x, mid.z) > THIEVES.maxFlow) return;
      if (!packagesOnDeck(w).some(takeable)) return;
      this.state = 'coming';
      this.t = 0;
      w.events.push({ tick, type: 'otters', what: 'coming' });
      return;
    }
    if (this.state === 'coming' || this.state === 'climbing') {
      if (this.scared(w)) {
        this.flee();
        w.events.push({ tick, type: 'otters', what: 'scared' });
        return;
      }
    }
    if (this.state === 'coming') {
      this.t += DT;
      w.river.sample(this.x, this.z, sample);
      const here = worldToDeck(raft, this.x, this.y, this.z);
      // The nearest cell, and how far from its edge.
      let best = raft.hull.cells[0], bestD = Infinity;
      for (const c of raft.hull.cells) {
        const ex = Math.max(0, Math.abs(here.x - c.x) - 0.5), ez = Math.max(0, Math.abs(here.z - c.z) - 0.5);
        const d = hypot(ex, ez);
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      if (bestD <= THIEVES.reach) {
        this.state = 'climbing';
        this.t = 0;
        this.on = { x: Math.max(best.x - 0.45, Math.min(best.x + 0.45, here.x)), z: Math.max(best.z - 0.45, Math.min(best.z + 0.45, here.z)) };
        return;
      }
      const behind = w.raftS() - sample.s;
      if (this.t > THIEVES.chase || behind > THIEVES.behind || flowAt(w.river, this.x, this.z) > THIEVES.maxFlow) {
        this.flee();
        w.events.push({ tick, type: 'otters', what: 'gaveUp' });
        return;
      }
      const target = deckToWorld(raft, best.x, 0, best.z);
      const dx = target.x - this.x, dz = target.z - this.z;
      const len = hypot(dx, dz) || 1;
      this.x += (sample.flowX + (dx / len) * THIEVES.swim) * DT;
      this.z += (sample.flowZ + (dz / len) * THIEVES.swim) * DT;
      this.y = sample.surfaceY;
      this.yaw = yawOf(dx, dz);
      return;
    }
    if (this.state === 'climbing') {
      this.t += DT;
      const at = deckToWorld(raft, this.on.x, 0, this.on.z);
      this.x = at.x;
      this.y = at.y;
      this.z = at.z;
      if (this.t < THIEVES.climb) return;
      const far = (p: { x: number; z: number }) => (p.x - this.on.x) * (p.x - this.on.x) + (p.z - this.on.z) * (p.z - this.on.z);
      const loose = packagesOnDeck(w).filter(takeable).sort((a, b) => far(a) - far(b) || a.id - b.id);
      const p = loose.length ? w.cargo.find(loose[0].id) : null;
      if (p) {
        this.parcel = p.kind;
        w.cargo.take(p.id, tick, w.events, 'otter');
        w.events.push({ tick, type: 'otters', what: 'stole', pkg: p.id, kind: p.kind, item: p.item });
      } else w.events.push({ tick, type: 'otters', what: 'emptyPawed' });
      this.flee();
      return;
    }
    if (this.state === 'fleeing') {
      w.river.sample(this.x, this.z, sample);
      const home = this.family[0];
      const dx = home.x - this.x, dz = home.z - this.z;
      const len = hypot(dx, dz);
      const mid = deckToWorld(raft, raft.centre.x, 0, raft.centre.z);
      // Home, or far enough from the raft that nobody sees it get there.
      if (len < 1 || hypot(mid.x - this.x, mid.z - this.z) > 2 * THIEVES.away) {
        this.state = 'home';
        this.x = home.x;
        this.y = home.y;
        this.z = home.z;
        this.yaw = home.yaw + PI;
        return;
      }
      this.x += (sample.flowX * 0.5 + (dx / len) * THIEVES.flee) * DT;
      this.z += (sample.flowZ * 0.5 + (dz / len) * THIEVES.flee) * DT;
      this.y = sample.surfaceY;
      this.yaw = yawOf(dx, dz);
    }
  }

  /** The bear within THIEVES.scare of the otter (and not far above or below it). */
  private scared(w: OtterWorld): boolean {
    const f = w.bearFeet();
    return hypot(f.x - this.x, f.z - this.z) <= THIEVES.scare && Math.abs(f.y - this.y) < 2.5;
  }

  private flee(): void {
    this.state = 'fleeing';
    this.t = 0;
  }

  /** The family, the one that swims out first. */
  snapshot(first: number): OtterSnapshot[] {
    const list: OtterSnapshot[] = [];
    const pose: OtterPose = this.state === 'coming' ? 'swim' : this.state === 'fleeing' ? (this.parcel ? 'dive' : 'swim') : this.state === 'climbing' ? 'hop' : 'sit';
    list.push({ id: first, x: this.x, y: this.y, z: this.z, yaw: this.yaw, pose, parcel: this.parcel, still: false });
    for (let k = 1; k < this.family.length; k++) {
      const f = this.family[k];
      list.push({ id: first + k, x: f.x, y: f.y, z: f.z, yaw: f.yaw, pose: 'sit', parcel: null, still: true });
    }
    return list;
  }

  hash(h: Hasher): void {
    h.nums([THIEF_STATES.indexOf(this.state), this.x, this.y, this.z, this.yaw, this.t, this.on.x, this.on.z]).str(this.parcel ?? '');
  }
}

function flowAt(river: RiverField, x: number, z: number): number {
  river.sample(x, z, sample);
  return hypot(sample.flowX, sample.flowZ);
}
