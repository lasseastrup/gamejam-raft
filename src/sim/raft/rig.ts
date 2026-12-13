// The raft's rig (docs/GAME-DESIGN.md §3, §4, §5): masts with their square sails, and anchors, the stations the bear
// works with Use (bear/usables.ts). Each mast or anchor built on the raft gets its state here and a usable the bear
// steps to; the job is done the moment it gets there (bear/states/station.ts) and the rig then moves by itself.
//
// A mast is set or struck: setting it raises it on its tabernacle and sheets the canvas home over MAST.time s,
// striking it lowers it along the deck toward the longer run of deck in its column. Set, the canvas is a load in the
// wind (weather/wind.ts) on the share of it square to the wind past it; struck, the spar shows the wind next to
// nothing. A mast that is up at all meets a bridge's deck when its head comes under it (structures/bridges.ts), and
// breaks: it takes its HP, falls and is lost.
//
// An anchor is up or down. Dropped, it sinks where it went over and bites over ANCHOR.bite s; its line then pulls
// the raft back toward it and damps its speed, a critically damped spring on the raft's mass pulling no harder than
// the anchor holds (ANCHOR.grip), at the point it is made fast. Water faster than ANCHOR.fast at the anchor keeps it
// from biting: it drags along the bed with ANCHOR.drag and only slows the raft. Hauled up, its hold goes over
// ANCHOR.raise s. These are forces, like the water's, and deterministic.
import type { Usable } from '../bear/usables.ts';
import { cos, PI, sin } from '../core/dmath.ts';
import type { EventLog } from '../core/events.ts';
import type { Hasher } from '../core/hash.ts';
import { DT } from '../core/time.ts';
import type { RigidBody } from '../physics/rapier.ts';
import { matrix } from '../physics/water.ts';
import { emptySample, type RiverField } from '../river/field.ts';
import { TILLER } from '../rules/raft.ts';
import { ANCHOR, MAST, SAIL } from '../rules/rig.ts';
import { deckOverhead } from '../structures/bridges.ts';
import type { AirLoad, Wind } from '../weather/wind.ts';
import { poseOf } from './build.ts';
import type { Fitting, Raft } from './raft.ts';

interface MastState {
  kind: 'mast';
  f: Fitting;
  /** The sail wanted set (true) or struck. */
  set: boolean;
  /** 0 struck, lying along the deck, to 1 set. */
  up: number;
  /** The way it lies or lowers along the deck: -1 toward the bow, 1 toward the stern. */
  toward: number;
  /** The wind past the canvas, m/s in the raft's frame (x right, z toward the stern), as of the last tick. */
  air: { x: number; z: number };
  usable: Usable;
}

interface AnchorState {
  kind: 'anchor';
  f: Fitting;
  /** Dropped (true) or hauled up. */
  down: boolean;
  /** 0 aboard to 1 biting with all it has. */
  hold: number;
  /** Where it lies on the bed (the world), while it is over the side; null aboard. */
  bed: { x: number; y: number; z: number } | null;
  /** Its line pulled harder than it holds this tick: it is dragging along the bed. */
  dragging: boolean;
  usable: Usable;
}

type RigState = MastState | AnchorState;

/** What a mast or an anchor adds to its fitting in the snapshot. */
export interface RigSnapshot {
  /** A mast: 0 struck to 1 set, the way it lies or lowers along the deck, the wind past its canvas (raft frame). */
  up?: number;
  lie?: number;
  air?: [number, number];
  /** An anchor: 0 aboard to 1 biting, where it lies on the bed (world), and whether it is dragging. */
  hold?: number;
  bed?: [number, number, number] | null;
  dragging?: boolean;
}

/** The rig for bots and the HUD. */
export interface RigObservation {
  /** Masts, and how many of them are set (or being set). */
  masts: number;
  set: number;
  anchors: number;
  /** An anchor is over the side, holding or dragging. */
  anchored: boolean;
  dragging: boolean;
}

/** How a scenario starts a mast or an anchor: the sail struck, the anchor down. */
export interface RigStart {
  struck?: boolean;
  dropped?: boolean;
}

export interface RigHost {
  raft: Raft;
  river: RiverField;
  events: EventLog;
  tick(): number;
}

const sample = emptySample();
const force = { x: 0, y: 0, z: 0 };
const point = { x: 0, y: 0, z: 0 };

export class Rig {
  /** The rig's states, in the order their fittings were built. */
  private states: RigState[] = [];
  private readonly host: RigHost;

  constructor(host: RigHost) {
    this.host = host;
  }

  /**
   * Catches up with the raft's fittings: a state for each mast or anchor new on the raft (set and up as built, unless
   * `start` says), and none for those gone (broken off with their cell). Returns whether the list changed, so the
   * caller can hand the bear the new usables.
   */
  sync(start?: ReadonlyMap<Fitting, RigStart>): boolean {
    const raft = this.host.raft;
    const kept = this.states.filter((s) => raft.fittings.includes(s.f));
    let changed = kept.length !== this.states.length;
    for (const f of raft.fittings) {
      if ((f.kind !== 'mast' && f.kind !== 'anchor') || kept.some((s) => s.f === f)) continue;
      kept.push(f.kind === 'mast' ? this.mast(f, start?.get(f)) : this.anchor(f, start?.get(f)));
      changed = true;
    }
    // In the raft's own order, so usables and hashes come the same way whatever came and went.
    this.states = raft.fittings.map((f) => kept.find((s) => s.f === f)).filter((s): s is RigState => s !== undefined);
    return changed;
  }

  /** What Use reaches: each mast and anchor, in the order they were built. */
  usables(): Usable[] {
    return this.states.map((s) => s.usable);
  }

  /** An anchor is over the side: the stuck rule spares a raft lying at anchor. */
  get anchored(): boolean {
    return this.states.some((s) => s.kind === 'anchor' && s.bed !== null);
  }

  /**
   * The sails' push, into `out` (added to what is there): each canvas on the share of it that is set, `boon` times as
   * hard with Tailwind (post.ts), and the struck spar's little. Notes the wind past each canvas for the snapshot.
   */
  loads(out: AirLoad[], wind: Readonly<Wind>, boon: number): void {
    const body = this.host.raft.body;
    const r = matrix(body.rotation());
    const v = body.linvel();
    const ax = wind.x - v.x, az = wind.z - v.z;
    for (const s of this.states) {
      if (s.kind !== 'mast') continue;
      // The wind past it, turned into the raft's frame.
      s.air.x = r[0] * ax + r[6] * az;
      s.air.z = r[2] * ax + r[8] * az;
      const p = poseOf(this.host.raft, s.f);
      const a = (s.up * PI) / 2;
      // The canvas's middle swings up with the spar from where it lies along the deck.
      const mid = (SAIL.foot + SAIL.head) / 2;
      if (s.up > 0) {
        out.push({
          x: p.x,
          y: MAST.rest + (mid - MAST.rest) * sin(a),
          z: p.z + MAST.foot + s.toward * mid * cos(a),
          area: SAIL.area * s.up * boon,
          drag: SAIL.drag,
          face: { x: 0, z: 1 },
        });
      }
      if (s.up < 1) out.push({ x: p.x, y: MAST.rest, z: p.z + MAST.foot + (s.toward * MAST.height) / 2, area: SAIL.struck * (1 - s.up) });
    }
  }

  /** Before the physics step: each anchor's line pulls the raft toward it, no harder than it holds. */
  beforeStep(): void {
    const raft = this.host.raft;
    const body = raft.body;
    for (const s of this.states) {
      if (s.kind !== 'anchor' || !s.bed || s.hold <= 0) continue;
      this.pull(s, body);
    }
  }

  /**
   * After the step: sails go up or down and anchors bite or come up as their jobs say, a mast's colliders follow it
   * down or up, and a mast that is up meets any bridge's deck it came under. Returns whether a mast broke (the bear's
   * usables change).
   */
  afterStep(): boolean {
    const raft = this.host.raft;
    let broke = false;
    for (const s of this.states) {
      if (s.kind === 'mast') {
        const to = s.set ? 1 : 0;
        if (s.up !== to) s.up = s.set ? Math.min(1, s.up + DT / MAST.time) : Math.max(0, s.up - DT / MAST.time);
        const lie = s.up < MAST.lowered ? s.toward : 0;
        if (s.f.lie !== lie) raft.setLie(s.f, lie);
        if (s.up > 0 && this.underDeck(s)) {
          raft.remove(s.f);
          this.host.events.push({ tick: this.host.tick(), type: 'lost', piece: 'mast', i: s.f.i, j: s.f.j, side: null, why: 'bridge' });
          broke = true;
        }
      } else {
        if (s.down) s.hold = Math.min(1, s.hold + DT / ANCHOR.bite);
        else if (s.hold > 0) s.hold = Math.max(0, s.hold - DT / ANCHOR.raise);
        if (!s.down && s.hold <= 0) {
          s.bed = null;
          s.dragging = false;
        }
      }
    }
    if (broke) this.sync();
    return broke;
  }

  /** What a mast or an anchor adds to its fitting in the snapshot; nothing for any other fitting. */
  snapshotOf(f: Fitting): RigSnapshot {
    const s = this.states.find((x) => x.f === f);
    if (!s) return {};
    if (s.kind === 'mast') return { up: s.up, lie: s.toward, air: [s.air.x, s.air.z] };
    return { hold: s.hold, bed: s.bed ? [s.bed.x, s.bed.y, s.bed.z] : null, dragging: s.dragging };
  }

  observe(): RigObservation {
    let masts = 0, set = 0, anchors = 0, anchored = false, dragging = false;
    for (const s of this.states) {
      if (s.kind === 'mast') {
        masts++;
        if (s.set) set++;
      } else {
        anchors++;
        anchored ||= s.bed !== null;
        dragging ||= s.dragging;
      }
    }
    return { masts, set, anchors, anchored, dragging };
  }

  hash(h: Hasher): void {
    for (const s of this.states) {
      if (s.kind === 'mast') h.str('mast').nums([s.f.i, s.f.j, s.set ? 1 : 0, s.up, s.toward, s.f.lie]);
      else h.str('anchor').nums([s.f.i, s.f.j, s.down ? 1 : 0, s.hold, s.dragging ? 1 : 0, s.bed ? s.bed.x : 0, s.bed ? s.bed.z : 0]);
    }
  }

  // ---- Inside ----

  private mast(f: Fitting, start: RigStart | undefined): MastState {
    const raft = this.host.raft;
    const struck = start?.struck === true;
    const s: MastState = {
      kind: 'mast', f, set: !struck, up: struck ? 0 : 1, toward: this.lieOf(f), air: { x: 0, z: 0 }, usable: null as unknown as Usable,
    };
    s.usable = {
      name: 'mast',
      body: () => raft.body,
      // Astern of the step and to the side of it toward the raft's middle, facing it: clear of the canvas forward of
      // the spar, and of the spar as it comes down along the deck either way.
      point: (out) => {
        const p = poseOf(raft, f);
        out.x = p.x + this.mastSide(p.x) * MAST.stand;
        out.y = 0;
        out.z = p.z + MAST.foot + MAST.stand;
        return out;
      },
      reach: TILLER.reachToUse,
      station: true,
      facing: (this.mastSide(poseOf(raft, f).x) * PI) / 4,
      work: MAST.work,
      act: () => {
        s.set = !s.set;
        // It lowers toward the longer run of deck in its column as it is now.
        if (!s.set) s.toward = this.lieOf(f);
        this.host.events.push({ tick: this.host.tick(), type: 'sail', set: s.set, i: f.i, j: f.j });
      },
      ready: () => raft.fittings.includes(f),
      status: () => (s.set ? (s.up >= 1 ? 'set' : 'setting') : s.up <= 0 ? 'struck' : 'striking'),
    };
    if (struck) raft.setLie(f, s.toward);
    return s;
  }

  private anchor(f: Fitting, start: RigStart | undefined): AnchorState {
    const raft = this.host.raft;
    const s: AnchorState = { kind: 'anchor', f, down: false, hold: 0, bed: null, dragging: false, usable: null as unknown as Usable };
    const drop = () => {
      s.down = true;
      // It goes over where its line is made fast, and sinks to the bed there.
      if (!s.bed) {
        this.fastPoint(f, point);
        this.host.river.sample(point.x, point.z, sample, raft.water.segment);
        s.bed = { x: point.x, y: sample.groundY, z: point.z };
      }
    };
    s.usable = {
      name: 'anchor',
      body: () => raft.body,
      point: (out) => {
        const p = poseOf(raft, f);
        out.x = p.x;
        out.y = 0;
        out.z = p.z - ANCHOR.stand;
        return out;
      },
      reach: TILLER.reachToUse,
      station: true,
      facing: PI,
      work: ANCHOR.work,
      act: () => {
        if (s.down) s.down = false;
        else drop();
        this.host.events.push({ tick: this.host.tick(), type: 'anchor', down: s.down, i: f.i, j: f.j });
      },
      ready: () => raft.fittings.includes(f),
      status: () => (s.down ? (s.hold < 1 ? 'dropping' : s.dragging ? 'dragging' : 'down') : s.hold > 0 ? 'raising' : 'up'),
    };
    if (start?.dropped) {
      drop();
      s.hold = 1;
    }
    return s;
  }

  /**
   * The line's pull on the raft at the point it is made fast: toward the anchor and against that point's speed, as a
   * critically damped spring on the raft's mass, no harder than the anchor holds. Pulled harder than that, the anchor
   * drags along the bed after the raft until its line pulls no harder than it holds.
   */
  private pull(s: AnchorState, body: RigidBody): void {
    const bed = s.bed!;
    const a = this.fastPoint(s.f, point);
    const com = body.worldCom(), v = body.linvel(), w = body.angvel();
    const rx = a.x - com.x, ry = a.y - com.y, rz = a.z - com.z;
    const vx = v.x + w.y * rz - w.z * ry, vz = v.z + w.x * ry - w.y * rx;
    this.host.river.sample(bed.x, bed.z, sample, this.host.raft.water.segment);
    const fast = Math.sqrt(sample.flowX * sample.flowX + sample.flowZ * sample.flowZ) > ANCHOR.fast;
    const cap = s.hold * (fast ? ANCHOR.drag : ANCHOR.grip);
    const m = body.mass(), k = ANCHOR.stiffness;
    let dx = bed.x - a.x, dz = bed.z - a.z;
    const spring = m * k * k * Math.sqrt(dx * dx + dz * dz);
    s.dragging = spring > cap;
    if (s.dragging) {
      const keep = cap / spring;
      dx *= keep;
      dz *= keep;
      bed.x = a.x + dx;
      bed.z = a.z + dz;
      this.host.river.sample(bed.x, bed.z, sample, this.host.raft.water.segment);
      bed.y = sample.groundY;
    }
    let fx = m * (k * k * dx - 2 * k * vx), fz = m * (k * k * dz - 2 * k * vz);
    const f = Math.sqrt(fx * fx + fz * fz);
    if (f > cap) {
      fx *= cap / f;
      fz *= cap / f;
    }
    force.x = fx;
    force.y = 0;
    force.z = fz;
    // Level, at the height of the raft's centre of mass: the line turns the raft to lie downstream of it, not over.
    point.y = com.y;
    body.addForceAtPoint(force, point, true);
  }

  /** Where an anchor's line is made fast, in the world: its coil's middle on the deck. */
  private fastPoint(f: Fitting, out: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
    const raft = this.host.raft;
    const p = poseOf(raft, f);
    const t = raft.body.translation();
    const r = matrix(raft.body.rotation());
    out.x = t.x + r[0] * p.x + r[2] * p.z;
    out.y = t.y + r[3] * p.x + r[5] * p.z;
    out.z = t.z + r[6] * p.x + r[8] * p.z;
    return out;
  }

  /** The side of a mast at `x` (the raft's frame) the bear works it from: toward the raft's middle, starboard on it. */
  private mastSide(x: number): number {
    return x > 0 ? -1 : 1;
  }

  /** The way a mast lowers: toward the longer run of deck in its column, the bow's way when they are even. */
  private lieOf(f: Fitting): number {
    const cells = this.host.raft.hull.cells;
    const has = (j: number) => cells.some((c) => c.i === f.i && c.j === j);
    let ahead = 0, astern = 0;
    while (has(f.j - ahead - 1)) ahead++;
    while (has(f.j + astern + 1)) astern++;
    return astern > ahead ? 1 : -1;
  }

  /**
   * A mast that is up at all, its head under a bridge's deck: the capsule from its foot up to its head, at its head's
   * place, reaches into the deck from below.
   */
  private underDeck(s: MastState): boolean {
    const raft = this.host.raft;
    const p = poseOf(raft, s.f);
    const a = (s.up * PI) / 2;
    const rise = MAST.height * sin(a);
    const lx = p.x, lz = p.z + MAST.foot + s.toward * MAST.height * cos(a);
    const t = raft.body.translation();
    const r = matrix(raft.body.rotation());
    const hx = t.x + r[0] * lx + r[2] * lz, hz = t.z + r[6] * lx + r[8] * lz;
    const footY = t.y + r[3] * p.x + r[5] * (p.z + MAST.foot);
    return deckOverhead(this.host.river, hx, footY, hz, rise, MAST.half) !== null;
  }
}
