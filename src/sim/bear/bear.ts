// The bear (docs/BEAR.md §4): a kinematic capsule (bear/body.ts) driven by a small state machine. Each state is a
// module in bear/states/ and every transition is in bear/transitions.ts; this file holds what they share: the
// bear's motion over what it stands on, its ground, its weight on the raft, what it carries, and its snapshot.
//
// One tick, right after Rapier's step (so its scene queries see this step's world):
//   1. back onto what it rides (the frame body's motion over the step), and the ground's jolt at its feet;
//   2. the transitions the input and the jolt call for;
//   3. Grab, Throw and Use;
//   4. the state's own tick: the velocity it wants, the move through the character controller, the new ground;
//   5. the transitions what happened calls for (landed, walked off, fell in, caught an edge);
//   6. what it carries follows its paws, its weight rides on the raft, and the heron keeps watch.
// Velocities: `rel` is relative to `base`, which is the ground's motion at its feet, the water's flow while swimming,
// or the ground's motion when it left it while in the air. Every change in its velocity over a dynamic ground is an
// impulse on that ground at its feet, the other way, so the bear and the raft keep their shared centre of mass.
import { cos, PI, sin, wrapAngle } from '../core/dmath.ts';
import type { EventLog } from '../core/events.ts';
import { forwardOf, rightOf, rotate, stickToWorld, yawOf } from '../core/frames.ts';
import type { Hasher } from '../core/hash.ts';
import { Rng } from '../core/rng.ts';
import { DT, ticksFor } from '../core/time.ts';
import { type Cargo, PACKAGE_BODY, type Package } from '../cargo/cargo.ts';
import { BTN, type InputFrame } from '../input.ts';
import type { RigidBody, World } from '../physics/rapier.ts';
import type { Carried } from '../raft/build.ts';
import { canStand } from '../raft/hull.ts';
import type { Loose } from '../raft/loose.ts';
import type { Raft } from '../raft/raft.ts';
import { BEAR, CARRY, DIVE, EDGE, JOLT, RESCUE, SWIM, THROW } from '../rules/bear.ts';
import { type BuildPiece, fullHp, massOf } from '../rules/pieces.ts';
import { TILLER } from '../rules/raft.ts';
import type { RiverField } from '../river/field.ts';
import { BearBody } from './body.ts';
import { type ClimbName, HANG } from './climbs.ts';
import { climbEdge, type ClimbOut, type Ledge, ledgeAhead, ledgeWorld } from './ledges.ts';
import { throwVelocity, turnToward } from './moves.ts';
import type { Ctx } from './state.ts';
import { STATES } from './states/index.ts';
import { TRANSITIONS } from './transitions.ts';
import type {
  BearEvent, BearObservation, BearSnapshot, BearState, CarryStyle, GrabbableObservation, ItemRef, TakeOffKind, Vec3,
} from './types.ts';
import { BEAR_STATES } from './types.ts';
import type { Usable } from './usables.ts';
import { isDeep, type WaterAt, WaterProbe } from './water.ts';

/**
 * What boons change about the bear (sim/post): its reach, its throw's range and its pace, as factors (1 for none), and
 * its pace with a heavy package in its paws, as a share of its pace (CARRY.heavySpeed, or Strong Back's).
 */
export interface BearMods {
  reach: number;
  throwRange: number;
  speed: number;
  heavy?: number;
}

/** What the bear lives among: the sim hands this over once, and the lists in it stay current. */
export interface BearWorld {
  readonly world: World;
  readonly raft: Raft;
  readonly river: RiverField;
  readonly cargo: Cargo;
  /** Pieces afloat: the sim's own list, which changes as pieces come and go. */
  readonly loose: readonly Loose[];
  readonly usables: readonly Usable[];
  readonly events: EventLog;
  readonly seed: number;
  /** The sim's tick, for the event log. */
  tick(): number;
  /** Building (src/sim/raft/build.ts), wired in by the sim: the pile, taking pieces up and building them in. */
  build: Builder | null;
  /**
   * A throw bent to land in a basket (sim/post/aim.ts): from where the package leaves, the throw relative to the bear
   * and the bear's own velocity, the world velocity to give it, or null to leave it as thrown.
   */
  throwTarget: ((from: Vec3, v: Vec3, own: Vec3) => Vec3 | null) | null;
  /** The boons' factors on the bear; none if absent. The sim's object, which changes as boons are picked. */
  readonly mods?: BearMods;
  /**
   * What is overhead where it stands: the low bridge whose deck the capsule from feet (x, y, z) up `height` m and
   * `radius` m thick reaches into from below, with the river's heading (tx, tz) there, or null.
   */
  overhead?: ((x: number, y: number, z: number, height: number, radius: number) => { tx: number; tz: number } | null) | null;
  /** Treasure crates afloat (sim/encounters): where each floats, and taking one up, which opens it into the purse. */
  crates?: {
    list(): readonly { id: number; x: number; y: number; z: number; half: number; handle: number }[];
    open(id: number): boolean;
  } | null;
}

/**
 * What the sim does with pieces for the bear (src/sim/sim.ts): a piece in its paws has no body of its own, so taking
 * one up, building it in, laying it back on the pile, and setting it down (or letting go of it) all go through here,
 * and the sim logs each.
 */
export interface Builder {
  /** The pieces on the slipway's pile, where they lie in the world (none without a slipway). */
  pile(): readonly { spot: number; piece: BuildPiece; x: number; y: number; z: number; half: number }[];
  /** Takes the piece on pile spot `spot` into the paws; null if there is none. */
  takeFromPile(spot: number): Carried | null;
  /** Takes the single-cell loose piece `id` out of the river (or off the deck) into the paws; null if it cannot. */
  takeAfloat(id: number): Carried | null;
  /** Grab with a piece in paw, standing: builds it into the raft where its ghost shows, if it may go there. */
  build(piece: Carried, bear: Bear): boolean;
  /** Lays it back on the pile, if the bear stands by it with room there. */
  putBack(piece: Carried, bear: Bear): boolean;
  /**
   * A float piece set down or let go of: a loose piece again, its deck's top at `at`, turned `yaw`, moving at `v`.
   * False for a fitting, which has no body of its own.
   */
  drop(piece: Carried, at: Vec3, yaw: number, v: Vec3): boolean;
}

/** The ground under the feet: a collider's top, or the river's bed in the shallows. */
export interface Ground {
  y: number;
  /** The dynamic body it belongs to; null for anything fixed and for the bed. */
  body: RigidBody | null;
  normal: Vec3;
  bed: boolean;
}

/** What the bear holds: a package, or a piece to build in (which has no body while it is in its paws). */
export interface Held {
  ref: ItemRef;
  /** kg, which ride on the deck with the bear. */
  kg: number;
  pkg: Package | null;
  piece: Carried | null;
}

/** What a state's tick noticed, for the transitions after it. */
export interface Facts {
  landed: Ground | null;
  lostGround: boolean;
  /** Stopped at a drop: the point at the edge and the yaw facing the drop. */
  edge: { x: number; y: number; z: number; yaw: number } | null;
  caught: Ledge | null;
  deep: boolean;
  shallow: boolean;
  over: boolean;
  leave: boolean;
  done: boolean;
  lostEdge: boolean;
}

/** The ground's slope beyond which the bear does not stand but slides. */
const FLAT = cos((BEAR.maxSlope * PI) / 180);
const JOLT_TICKS = Math.max(1, ticksFor(JOLT.period));
const moved = { x: 0, y: 0, z: 0 };
const tmp = { x: 0, y: 0, z: 0 };
const tmp2 = { x: 0, y: 0, z: 0 };
const peekWater: WaterAt = { surface: 0, bed: 0, depth: 0, flowX: 0, flowZ: 0 };

export class Bear {
  readonly w: BearWorld;
  readonly body: BearBody;
  readonly water: WaterProbe;
  state: BearState = 'ground';
  /** s in the state. */
  stateTime = 0;
  phase: string | null = null;
  readonly rel: Vec3 = { x: 0, y: 0, z: 0 };
  readonly base: Vec3 = { x: 0, y: 0, z: 0 };
  /** The motion of the ground at its feet this tick (world), zero for fixed ground or none. */
  readonly gv: Vec3 = { x: 0, y: 0, z: 0 };
  grounded = true;
  readonly groundNormal: Vec3 = { x: 0, y: 1, z: 0 };
  /** Standing on the river's bed, and in water over SWIM.wade deep there. */
  onBed = false;
  wading = false;
  wantX = 0;
  wantZ = 0;
  /** s left to jump after walking off an edge; s left of a jump pressed in the air; s of full stick running. */
  coyote = 0;
  buffer = 0;
  build = 0;
  /** s before it can catch an edge again; s it has pushed on at an edge; s it cannot move after a pound. */
  regrab = 0;
  pushing = 0;
  lock = 0;
  /** A jump's Jump is still held, so it rises at the full jump's gravity. */
  jumpHeld = false;
  /** Walking on by itself after a climb: the velocity (world axes, over the ground) and the s left. */
  forced: { x: number; z: number; time: number } | null = null;
  item: Held | null = null;
  /** The throw: aiming while Throw is held; s since it let go of Throw (-1: no throw under way). */
  aim = 0;
  winding = false;
  throwT = -1;
  /** The edge it hangs from or climbs onto, and the climb out under way. */
  edge: Ledge | null = null;
  climb: { clip: 'Climb_Low' | 'Climb_High'; rise: number; sx: number; sy: number; sz: number } | null = null;
  /** The usable it is stepping to or working, and where it stepped from (in the usable's body's frame). */
  station: { usable: Usable; fx: number; fy: number; fz: number; acted: boolean } | null = null;
  /** The usable Use reaches now (worked out when Use is pressed). */
  target: Usable | null = null;
  /** In water (swimming or wading): the water at its feet. */
  wet: WaterAt | null = null;
  /** Swimming: the edge Jump would climb out onto, looked for each tick. */
  climbable: ClimbOut | null = null;
  /** The ground's acceleration at its feet over JOLT.period, and the last one above JOLT.push. */
  readonly joltNow = { x: 0, y: 0, z: 0, magnitude: 0 };
  readonly jolt = { x: 0, z: 0, magnitude: 0 };
  /** Stumbling or knocked over: still down, still in the air, s in the phase, and whether it was knocked over. */
  stunned: { down: boolean; airborne: boolean; t: number; knocked: boolean } | null = null;
  /** s farther than RESCUE.distance from the raft. */
  away = 0;
  facts: Facts = noFacts();
  events: BearEvent[] = [];
  private readonly ring = new Float64Array(3 * JOLT_TICKS);
  private ringAt = 0;
  private ringCount = 0;
  private readonly joltPrev = { x: 0, y: 0, z: 0 };
  private joltBody = -1;
  /** A body other than the raft carrying the bear's weight as extra mass. */
  private weighted: RigidBody | null = null;
  private readonly heron: Rng;
  private readonly ctxNow: Ctx = { input: { mx: 0, my: 0, buttons: 0, aim: 0 }, pressed: 0, released: 0, stickX: 0, stickZ: 0, stick: 0 };

  /**
   * A bear standing on the raft's deck at (x, z) in its frame, or in the water there (`swimming`); or, given `ashore`,
   * standing there on fixed ground (the slipway's jetty), its feet at (x, y, z) in the world, facing `yaw`.
   */
  constructor(w: BearWorld, x: number, z: number, swimming = false, ashore: { x: number; y: number; z: number; yaw: number } | null = null) {
    this.w = w;
    this.water = new WaterProbe(w.river);
    this.heron = new Rng(w.seed, 'heron');
    const raft = w.raft.body;
    if (ashore) {
      this.body = new BearBody(w.world, ashore, wrapAngle(ashore.yaw));
      this.body.keep();
      return;
    }
    const t = raft.translation();
    rotate(raft.rotation(), x, 0, z, tmp);
    const yaw = wrapAngle(yawOfBody(raft));
    this.body = new BearBody(w.world, { x: t.x + tmp.x, y: t.y + tmp.y, z: t.z + tmp.z }, yaw);
    if (swimming) {
      const at = this.water.read(t.x + tmp.x, t.z + tmp.z);
      this.body.place(t.x + tmp.x, at.surface - SWIM.float, t.z + tmp.z);
      this.state = 'swim';
      this.grounded = false;
      this.wet = at;
      this.base.x = at.flowX;
      this.base.z = at.flowZ;
    } else {
      this.body.ride(raft);
    }
    this.body.keep();
  }

  // ---- The tick ----

  /** One tick, right after the physics step. `pressed` and `released` are the buttons that changed this tick. */
  tick(input: Readonly<InputFrame>, pressed: number, released: number, viewYaw: number): void {
    this.events = [];
    this.facts = noFacts();
    const c = this.ctxNow;
    c.input.mx = input.mx;
    c.input.my = input.my;
    c.input.buttons = input.buttons;
    c.input.aim = input.aim;
    c.pressed = pressed;
    c.released = released;
    const stick = stickToWorld(input.mx, input.my, viewYaw);
    const len = Math.sqrt(stick.x * stick.x + stick.z * stick.z);
    c.stickX = len > 1 ? stick.x / len : stick.x;
    c.stickZ = len > 1 ? stick.z / len : stick.z;
    c.stick = Math.min(1, len);
    // 1. Back onto what it rides; its velocity over that turns with it.
    const turn = this.body.follow();
    if (turn !== 0) turnY(this.rel, turn);
    this.readGround();
    this.bonk();
    this.stateTime += DT;
    this.coyote = Math.max(0, this.coyote - DT);
    this.buffer = Math.max(0, this.buffer - DT);
    this.regrab = Math.max(0, this.regrab - DT);
    this.lock = Math.max(0, this.lock - DT);
    // 2. What the input and the jolt call for.
    this.transit(c, 'input');
    // 3. Grab, Throw and Use.
    this.act(c);
    // 4. The state's own tick.
    STATES[this.state].tick(this, c);
    this.body.keep();
    // 5. What happened.
    this.transit(c, 'after');
    this.body.keep();
    // 6. What it carries, its weight, and the heron.
    this.holdItem();
    this.weigh();
    this.sampleGround();
    this.watch();
  }

  /** Takes the first transition out of the state for this pass whose test passes. */
  private transit(c: Ctx, pass: 'input' | 'after'): void {
    for (const t of TRANSITIONS) {
      if (t.pass !== pass) continue;
      if (t.from !== '*' && !(Array.isArray(t.from) ? t.from.includes(this.state) : t.from === this.state)) continue;
      if (!t.test(this, c)) continue;
      this.go(t.to, c, t.take);
      return;
    }
  }

  /** Leaves the state for `to`, doing `take` in between (a launch, a landing). */
  go(to: BearState, c: Ctx, take?: (b: Bear, c: Ctx) => void): void {
    const from = this.state;
    STATES[from].exit?.(this, c, to);
    take?.(this, c);
    this.state = to;
    this.stateTime = 0;
    this.phase = null;
    STATES[to].enter?.(this, c, from);
  }

  // ---- The ground and the jolt ----

  /** Whether its weight is on what it rides: standing, hanging, climbing or working a station. */
  get supported(): boolean {
    const s = this.state;
    if (s === 'stunned') return this.grounded;
    return s === 'ground' || s === 'teeter' || s === 'slide' || s === 'station' || s === 'hang' || s === 'climb';
  }

  /** The ground's motion at the feet, and its jolt: its change in velocity there over the last JOLT.period. */
  private readGround(): void {
    const f = this.body.frame;
    this.joltNow.x = this.joltNow.y = this.joltNow.z = this.joltNow.magnitude = 0;
    if (!f || !this.supported) {
      this.gv.x = this.gv.y = this.gv.z = 0;
      this.ringCount = 0;
      this.joltBody = -1;
      return;
    }
    BearBody.pointVelocity(f, this.body.feet, this.gv);
    if (this.joltBody !== f.handle) {
      this.ringCount = 0;
      return;
    }
    const r = this.ring, k = 3 * this.ringAt;
    r[k] = this.gv.x - this.joltPrev.x;
    r[k + 1] = this.gv.y - this.joltPrev.y;
    r[k + 2] = this.gv.z - this.joltPrev.z;
    this.ringAt = (this.ringAt + 1) % JOLT_TICKS;
    this.ringCount = Math.min(JOLT_TICKS, this.ringCount + 1);
    let x = 0, y = 0, z = 0;
    for (let i = 0; i < this.ringCount; i++) {
      x += r[3 * i];
      y += r[3 * i + 1];
      z += r[3 * i + 2];
    }
    const span = JOLT_TICKS * DT;
    const j = this.joltNow;
    j.x = x / span;
    j.y = y / span;
    j.z = z / span;
    // Ground dropping away is not a jolt (it can never fall faster than the bear); ground rising hard is.
    const up = Math.max(0, j.y);
    j.magnitude = Math.sqrt(j.x * j.x + up * up + j.z * j.z);
    if (j.magnitude > JOLT.push) {
      this.jolt.x = j.x;
      this.jolt.z = j.z;
      this.jolt.magnitude = j.magnitude;
    }
  }

  /**
   * Its head in a low bridge's deck as what it stands on carries it on (BearWorld.overhead): the bridge holds it back,
   * a jolt of JOLT.bonk the way it is going, which knocks it off a station and over on the deck, thrown back the way
   * it came. In the air the deck stops it as any ceiling does.
   */
  private bonk(): void {
    if (!this.w.overhead || !this.grounded) return;
    const feet = this.body.feet;
    const hit = this.w.overhead(feet.x, feet.y, feet.z, BEAR.height + BEAR.skin, BEAR.radius);
    if (!hit) return;
    const v = this.velocity(tmp2);
    const speed = Math.sqrt(v.x * v.x + v.z * v.z);
    const ux = speed > 0.3 ? v.x / speed : hit.tx, uz = speed > 0.3 ? v.z / speed : hit.tz;
    const j = this.joltNow;
    j.x = ux * JOLT.bonk;
    j.y = 0;
    j.z = uz * JOLT.bonk;
    j.magnitude = JOLT.bonk;
  }

  /** Keeps the ground's motion at the feet after this tick's own impulses, to read its jolt from next tick. */
  private sampleGround(): void {
    const f = this.body.frame;
    if (!f || !this.supported) {
      this.joltBody = -1;
      return;
    }
    BearBody.pointVelocity(f, this.body.feet, this.joltPrev);
    if (this.joltBody !== f.handle) {
      this.joltBody = f.handle;
      this.ringCount = 0;
    }
  }

  /** The part of a jolt beyond what its paws hold (JOLT.push) shoves it the other way over the ground. */
  joltPush(): void {
    const j = this.joltNow;
    const h = Math.sqrt(j.x * j.x + j.z * j.z);
    if (h <= JOLT.push) return;
    const k = ((h - JOLT.push) * DT) / h;
    this.rel.x -= j.x * k;
    this.rel.z -= j.z * k;
  }

  /**
   * The ground under (x, z) between the heights `top` and `bottom`: the highest of the colliders' tops (flat enough to
   * stand on) and the river's bed. Null if there is none, or only something too steep.
   */
  groundAt(x: number, z: number, top: number, bottom: number): Ground | null {
    const hit = this.body.down(x, z, top, bottom);
    const w = this.water.peek(x, z, peekWater);
    const bed = w.bed <= top && w.bed >= bottom ? w.bed : -Infinity;
    if (hit && hit.y >= bed) {
      if (hit.normal.y < FLAT) return null;
      // A body that moves, dynamic or kinematic (a raft held in the slip), is ground the bear rides with.
      const b = hit.body && !hit.body.isFixed() ? hit.body : null;
      return { y: hit.y, body: b, normal: hit.normal, bed: false };
    }
    if (bed > -Infinity) return { y: bed, body: null, normal: { x: 0, y: 1, z: 0 }, bed: true };
    return null;
  }

  /**
   * Whether walking on from its feet at (fx, fz) along (ux, uz) drops off: BEAR.edgeMargin ahead, and again past a
   * crack's width beyond that, so a narrow gap with ground beyond it is no drop.
   */
  dropAhead(fx: number, fz: number, ux: number, uz: number, fromY: number): boolean {
    const m = BEAR.edgeMargin;
    return this.dropAt(fx + ux * m, fz + uz * m, fromY) && this.dropAt(fx + ux * (m + EDGE.crack), fz + uz * (m + EDGE.crack), fromY);
  }

  /** Whether the way to (x, z) drops off: no ground within EDGE.drop below `fromY`, or water where it stands dry. */
  dropAt(x: number, z: number, fromY: number): boolean {
    const g = this.groundAt(x, z, fromY + BEAR.stepHeight, fromY - EDGE.drop);
    if (!g) return true;
    if (this.wading) return false;
    const w = this.water.peek(x, z, peekWater);
    return w.depth > SWIM.wade && g.y < w.surface - 0.05;
  }

  /** Stands on `g` from now on: a new ground keeps the bear's world velocity, so its velocity over that changes. */
  setGround(g: Ground): void {
    const body = g.body;
    if (body !== this.body.frame) {
      const nv = tmp2;
      if (body) BearBody.pointVelocity(body, this.body.feet, nv);
      else nv.x = nv.y = nv.z = 0;
      this.rel.x += this.gv.x - nv.x;
      this.rel.z += this.gv.z - nv.z;
      this.gv.x = nv.x;
      this.gv.y = nv.y;
      this.gv.z = nv.z;
      this.body.ride(body);
      this.joltBody = -1;
    }
    this.onBed = g.bed;
    this.groundNormal.x = g.normal.x;
    this.groundNormal.y = g.normal.y;
    this.groundNormal.z = g.normal.z;
  }

  // ---- Moving ----

  /** m/s at full stick: run speed, building to top speed with full stick held; slower under a heavy load or wading. */
  pace(): number {
    let v = (BEAR.runSpeed + ((BEAR.topSpeed - BEAR.runSpeed) * this.build) / BEAR.buildTime) * (this.w.mods?.speed ?? 1);
    if (this.item && this.carry === 'heavy') v *= this.w.mods?.heavy ?? CARRY.heavySpeed;
    if (this.wading) v *= SWIM.wadeSpeed;
    return v;
  }

  /**
   * Walks one tick at its velocity over the ground (`rel`, already steered): through the character controller,
   * stopping at a drop when slower than EDGE.teeterSpeed (unless `slide`), then onto the ground under its new place.
   * What it managed to move is its velocity from then on; every change pushes the ground back.
   */
  walk(slide: boolean): void {
    const body = this.body, feet = body.feet;
    const fx = feet.x, fy = feet.y, fz = feet.z;
    let dx = this.rel.x * DT, dz = this.rel.z * DT;
    let driftX = 0, driftZ = 0;
    if (this.wading && this.wet) {
      // The current pulls at its legs.
      const share = Math.min(1, this.wet.depth / SWIM.deep);
      driftX = this.wet.flowX * SWIM.wadeDrift * share * DT;
      driftZ = this.wet.flowZ * SWIM.wadeDrift * share * DT;
    }
    const speed = Math.sqrt(this.rel.x * this.rel.x + this.rel.z * this.rel.z);
    const want2 = dx * dx + dz * dz;
    if (want2 > 1e-12 || driftX !== 0 || driftZ !== 0) {
      body.move(dx + driftX, 0, dz + driftZ, true, moved);
      if (!slide) this.stepUp(dx + driftX, dz + driftZ, fx, fy, fz);
      const len = Math.sqrt(moved.x * moved.x + moved.z * moved.z);
      if (!slide && speed < EDGE.teeterSpeed && len > 1e-9) {
        const ux = moved.x / len, uz = moved.z / len;
        if (this.dropAhead(feet.x, feet.z, ux, uz, fy)) {
          // At the edge: it stops there, but may still go along it.
          body.place(fx, fy, fz);
          moved.x = moved.y = moved.z = 0;
          const fy0 = body.frameYawNow();
          const along = [rightOf(fy0), forwardOf(fy0)];
          for (const a of along) {
            const k = dx * a.x + dz * a.z;
            if (Math.abs(k) < 1e-6) continue;
            body.move(a.x * k, 0, a.z * k, true, tmp);
            const l2 = Math.sqrt(tmp.x * tmp.x + tmp.z * tmp.z);
            if (l2 > 1e-9 && !this.dropAhead(feet.x, feet.z, tmp.x / l2, tmp.z / l2, fy)) {
              moved.x = tmp.x;
              moved.z = tmp.z;
              break;
            }
            body.place(fx, fy, fz);
          }
          this.facts.edge = { x: fx + ux * BEAR.edgeMargin, y: fy, z: fz + uz * BEAR.edgeMargin, yaw: yawOf(ux, uz) };
        }
      }
      // Walls and edges stop it: its velocity over the ground is what it managed.
      const ax = moved.x - driftX, az = moved.z - driftZ;
      if (Math.abs(ax - dx) > 1e-4 || Math.abs(az - dz) > 1e-4) {
        this.rel.x = ax / DT;
        this.rel.z = az / DT;
      }
    }
    let g = this.groundAt(feet.x, feet.z, fy + BEAR.stepHeight, fy - BEAR.snap);
    if (!g && !slide) {
      // Over a crack (the water between the jetty and the raft in its slip) it stands on the ground either side.
      const len = Math.sqrt(moved.x * moved.x + moved.z * moved.z);
      const ux = len > 1e-9 ? moved.x / len : 0, uz = len > 1e-9 ? moved.z / len : 0;
      const k = EDGE.crack / 2;
      g = this.groundAt(feet.x + ux * k, feet.z + uz * k, fy + BEAR.stepHeight, fy - BEAR.snap) ??
        this.groundAt(feet.x - ux * k, feet.z - uz * k, fy + BEAR.stepHeight, fy - BEAR.snap);
    }
    if (!g) {
      this.facts.lostGround = true;
      return;
    }
    body.place(feet.x, g.y, feet.z);
    this.setGround(g);
  }

  /**
   * Climbs a riser the move from (fx, fy, fz) by (dx, dz) was stopped at. Rapier's autostep never lifts the capsule
   * here (its round foot meets the riser's edge as a slope too steep to climb), so when there is ground just past the
   * capsule's front no more than BEAR.stepHeight up (fixed ground, the raft or a loose piece; never a package, which
   * the controller walks through), the capsule is lifted onto it and the move tried again from there. Leaves what it
   * managed in `moved`.
   */
  private stepUp(dx: number, dz: number, fx: number, fy: number, fz: number): void {
    const want = Math.sqrt(dx * dx + dz * dz);
    const got = Math.sqrt(moved.x * moved.x + moved.z * moved.z);
    if (want < 1e-6 || got > want - 1e-4) return;
    const ux = dx / want, uz = dz / want;
    const k = BEAR.radius + 0.1;
    const g = this.groundAt(fx + ux * k, fz + uz * k, fy + BEAR.stepHeight, fy + 0.02);
    if (!g || g.bed || g.y <= fy + 0.02 || (g.body !== null && g.body.userData === PACKAGE_BODY)) return;
    const body = this.body, feet = body.feet;
    const bx = feet.x, by = feet.y, bz = feet.z;
    body.place(fx, g.y, fz);
    body.move(dx, 0, dz, false, tmp2);
    if (tmp2.x * tmp2.x + tmp2.z * tmp2.z > got * got + 1e-8) {
      moved.x = tmp2.x;
      moved.y = g.y - fy;
      moved.z = tmp2.z;
      return;
    }
    body.place(bx, by, bz);
  }

  /**
   * Flies one tick: gravity `g` on its vertical velocity (exactly, so jumps top out where they should), then the move
   * through the character controller at its world velocity. Notes a landing, water deep enough to swim in, and (with
   * `grab`, falling, paws empty) an edge its paws passed.
   */
  fly(g: number, maxFall: number, grab: boolean): void {
    const body = this.body, feet = body.feet;
    const y0 = feet.y;
    let vy = this.rel.y - g * DT;
    let dy = this.rel.y * DT - 0.5 * g * DT * DT;
    if (vy < -maxFall) {
      const t = g > 0 ? Math.max(0, Math.min(DT, (this.rel.y + maxFall) / g)) : 0;
      dy = this.rel.y * t - 0.5 * g * t * t - maxFall * (DT - t);
      vy = -maxFall;
    }
    this.rel.y = vy;
    const dx = (this.base.x + this.rel.x) * DT, dz = (this.base.z + this.rel.z) * DT, ddy = this.base.y * DT + dy;
    body.depenetrate();
    body.move(dx, ddy, dz, false, moved);
    if (Math.abs(moved.x - dx) > 1e-4 || Math.abs(moved.z - dz) > 1e-4) {
      this.rel.x = moved.x / DT - this.base.x;
      this.rel.z = moved.z / DT - this.base.z;
    }
    if (ddy > 0 && moved.y < ddy - 1e-4) this.rel.y = Math.min(this.rel.y, moved.y / DT - this.base.y);
    // Down onto something: falling relative to it, with it right under the feet.
    const ground = this.groundAt(feet.x, feet.z, feet.y + 0.1, feet.y - 0.05);
    if (ground) {
      const gvy = ground.body ? BearBody.pointVelocity(ground.body, feet, tmp).y : 0;
      if (this.base.y + this.rel.y - gvy <= 0.5) this.facts.landed = ground;
    }
    const w = this.water.read(feet.x, feet.z);
    if (feet.y < w.surface && isDeep(w.depth, false) && !this.facts.landed) this.facts.deep = true;
    if (grab && !this.item && this.regrab <= 0 && this.rel.y < 0 && !this.facts.landed) {
      this.facts.caught = ledgeAhead(body, body.yaw, y0 + HANG.up, feet.y + HANG.up);
    }
  }

  /** Turns to face (world) yaw at up to `rate` degrees a second. */
  face(yaw: number, rate: number = BEAR.turnRate): void {
    this.body.yaw = turnToward(this.body.yaw, yaw, rate);
  }

  /** Faces the way it moves over the ground. */
  faceMotion(rate: number = BEAR.turnRate): void {
    const vx = this.rel.x, vz = this.rel.z;
    if (vx * vx + vz * vz > 0.09) this.face(yawOf(vx, vz), rate);
  }

  /** Pushes what it rides with an impulse -m·dv at its feet: the reaction to its own change of velocity `dv`. */
  press(dvx: number, dvy: number, dvz: number, at: Vec3 = this.body.feet): void {
    const f = this.body.frame;
    if (!f || !f.isDynamic()) return;
    const m = BEAR.mass + (this.item ? this.item.kg : 0);
    if (dvx === 0 && dvy === 0 && dvz === 0) return;
    f.applyImpulseAtPoint({ x: -m * dvx, y: -m * dvy, z: -m * dvz }, at, true);
  }

  /** Leaves the ground with its motion, adding `launch` (m/s, over the ground) and pushing the ground back. */
  takeOff(kind: TakeOffKind, lx: number, ly: number, lz: number): void {
    this.press(lx, ly, lz);
    this.base.x = this.gv.x;
    this.base.y = this.gv.y;
    this.base.z = this.gv.z;
    this.rel.x += lx;
    this.rel.y += ly;
    this.rel.z += lz;
    this.body.ride(null);
    this.grounded = false;
    this.onBed = this.wading = false;
    this.forced = null;
    this.events.push({ type: 'tookOff', kind });
  }

  /**
   * Comes down on `g`: from now on it moves over that ground, keeping its world velocity along it, and the ground
   * takes what it brought down (its vertical speed against it) as an impulse.
   */
  land(g: Ground, pounded = false): number {
    const body = this.body;
    const nv = tmp2;
    if (g.body) BearBody.pointVelocity(g.body, body.feet, nv);
    else nv.x = nv.y = nv.z = 0;
    this.rel.x += this.base.x - nv.x;
    this.rel.y += this.base.y - nv.y;
    this.rel.z += this.base.z - nv.z;
    const impact = this.rel.y;
    body.place(body.feet.x, g.y, body.feet.z);
    body.ride(g.body);
    this.gv.x = this.base.x = nv.x;
    this.gv.y = this.base.y = nv.y;
    this.gv.z = this.base.z = nv.z;
    this.rel.y = 0;
    this.press(0, -impact, 0);
    this.grounded = true;
    this.onBed = g.bed;
    this.groundNormal.x = g.normal.x;
    this.groundNormal.y = g.normal.y;
    this.groundNormal.z = g.normal.z;
    this.joltBody = -1;
    this.events.push(pounded ? { type: 'pounded', impactVy: impact } : { type: 'landed', impactVy: impact });
    return impact;
  }

  /** Into water deep enough to swim: from now on it moves over the water, which carries it. */
  enterWater(): void {
    const feet = this.body.feet;
    const w = this.water.read(feet.x, feet.z);
    const vx = this.base.x + this.rel.x, vy = this.base.y + this.rel.y, vz = this.base.z + this.rel.z;
    this.events.push({ type: 'splashed', speed: Math.sqrt(vx * vx + vy * vy + vz * vz) });
    this.base.x = w.flowX;
    this.base.y = 0;
    this.base.z = w.flowZ;
    this.rel.x = vx - w.flowX;
    this.rel.y = vy;
    this.rel.z = vz - w.flowZ;
    this.body.ride(null);
    this.grounded = false;
    this.onBed = this.wading = false;
    this.wet = w;
    // Heavy things sink: a bear cannot swim with one.
    if (this.item && this.carry === 'heavy') this.letGo(vx, vy, vz);
    this.w.events.push({ tick: this.w.tick(), type: 'bear', what: 'in the water' });
  }

  /** Back onto the bed in the shallows, from swimming. */
  standUp(): void {
    const feet = this.body.feet;
    const w = this.water.read(feet.x, feet.z);
    const vx = this.base.x + this.rel.x, vz = this.base.z + this.rel.z;
    this.body.place(feet.x, Math.max(feet.y, w.bed), feet.z);
    this.body.ride(null);
    this.gv.x = this.gv.y = this.gv.z = 0;
    this.base.x = this.base.y = this.base.z = 0;
    this.rel.x = vx;
    this.rel.y = 0;
    this.rel.z = vz;
    this.grounded = true;
    this.onBed = true;
  }

  /**
   * Standing: the water at its feet. Over SWIM.wade deep it wades; on the bed in water deep enough to swim, or with
   * its feet more than SWIM.float under (a deck gone under), it swims.
   */
  checkWater(): void {
    const feet = this.body.feet;
    const w = this.water.read(feet.x, feet.z);
    const under = w.surface - feet.y;
    this.wading = under > SWIM.wade && w.depth > 0;
    this.wet = this.wading ? w : null;
    if (isDeep(w.depth, false) && (this.onBed || under > SWIM.float)) this.facts.deep = true;
  }

  /** Puts the bear where it hangs from its edge: its root HANG below and behind the edge, facing it. */
  hangAt(): void {
    const e = this.edge;
    if (!e) return;
    const { yaw } = ledgeWorld(e, tmp);
    const f = forwardOf(yaw);
    this.body.yaw = yaw;
    this.body.place(tmp.x - f.x * HANG.forward, tmp.y - HANG.up, tmp.z - f.z * HANG.forward);
    this.body.keep();
  }

  /**
   * Starts climbing onto its edge, `rise` m above its feet, with the clip `clip`: from now on it is in the frame of
   * what the edge belongs to, which takes what the bear brought (its velocity against it) as an impulse.
   */
  startClimb(clip: ClimbName, rise: number): void {
    const e = this.edge!;
    const own = this.velocity(tmp2);
    const ox = own.x, oy = own.y, oz = own.z;
    this.body.ride(e.body);
    const at = { x: 0, y: 0, z: 0 };
    ledgeWorld(e, at);
    const v = this.body.frame ? BearBody.pointVelocity(this.body.frame, at, tmp) : { x: 0, y: 0, z: 0 };
    this.press(v.x - ox, v.y - oy, v.z - oz, at);
    this.base.x = v.x;
    this.base.y = v.y;
    this.base.z = v.z;
    this.rel.x = this.rel.y = this.rel.z = 0;
    this.climb = { clip, rise, sx: this.body.local.x, sy: this.body.local.y, sz: this.body.local.z };
    this.wet = null;
    this.grounded = false;
    this.onBed = this.wading = false;
  }

  /** Swimming: the edge Jump would climb out onto now. */
  lookForEdge(): void {
    this.climbable = this.wet ? climbEdge(this.body, this.body.yaw, this.wet.surface) : null;
  }

  // ---- Grab, Throw, Use ----

  get carry(): CarryStyle {
    if (!this.item) return 'none';
    if (this.item.piece) return 'high';
    return this.item.pkg && this.item.pkg.kind === 'heavy' ? 'heavy' : 'low';
  }

  /**
   * The usable Use works now: of those within reach of its feet, the nearest it faces (within CARRY.ahead degrees, or
   * standing on its point), else the nearest. At the raft's stern corner by the slipway's lever, the tiller's spot may
   * be nearer, so the one the bear turns to wins.
   */
  nearestUsable(): Usable | null {
    let best: Usable | null = null, bestD = Infinity, bestAhead = false;
    const f = forwardOf(this.body.yaw);
    const ahead = cos((CARRY.ahead * PI) / 180);
    for (const u of this.w.usables) {
      if (u.ready && !u.ready()) continue;
      const p = usablePoint(u, tmp);
      const dx = p.x - this.body.feet.x, dy = p.y - this.body.feet.y, dz = p.z - this.body.feet.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d > u.reach || Math.abs(dy) > 1) continue;
      const faced = d < 0.3 || (dx * f.x + dz * f.z) / d >= ahead;
      if (bestAhead && !faced) continue;
      if (faced === bestAhead && d >= bestD) continue;
      best = u;
      bestD = d;
      bestAhead = faced;
    }
    return best;
  }

  /** Grab, Throw and a Use that is not a station: what the paws do this tick. */
  private act(c: Ctx): void {
    const s = this.state;
    if (c.pressed & BTN.USE && s !== 'station') {
      const u = this.nearestUsable();
      if (u && !u.station) u.act?.();
    }
    if (c.pressed & BTN.GRAB) {
      const air = s === 'air' || s === 'longJump' || s === 'pound';
      if (this.item) {
        if (air || s === 'swim') {
          const v = this.velocity(tmp);
          this.letGo(v.x, v.y, v.z);
        } else if (s === 'ground' || s === 'teeter' || s === 'slide' || s === 'station') {
          this.putDown();
        }
      } else if (s === 'ground' || s === 'teeter' || s === 'swim') {
        // A chicken loose by its feet goes back in its crate before anything is picked up (cargo/live.ts).
        const feet = this.body.feet;
        if (this.w.cargo.catchChicken(feet.x, feet.y + 0.3, feet.z, this.w.tick(), this.w.events)) {
          this.events.push({ type: 'caughtChicken' });
        } else {
          const list = this.grabbables(false);
          const near = list.find((g) => g.inReach && g.ahead) ?? list.find((g) => g.inReach);
          if (near) this.pickUp(near, 'pickedUp');
        }
      }
    }
    // Throw: hold to aim, let go to throw; the package leaves THROW.release s later.
    // A heavy package cannot be thrown: it has to be moored and set on the dock (GAME-DESIGN §6), so Throw sets it
    // down as Grab does. The aim is what it was while Throw was still held.
    if (c.pressed & BTN.THROW && this.item && this.carry === 'heavy' && (s === 'ground' || s === 'teeter' || s === 'slide' || s === 'station')) {
      this.putDown();
    }
    const throwable = this.item?.pkg != null && this.carry !== 'heavy';
    if (c.pressed & BTN.THROW && throwable && this.throwT < 0) this.winding = true;
    if (this.winding) {
      if (c.input.buttons & BTN.THROW && throwable) this.aim = c.input.aim;
      else {
        this.winding = false;
        if (throwable) this.throwT = 0;
      }
    }
    if (this.throwT >= 0) {
      const before = this.throwT;
      this.throwT += DT;
      if (before < THROW.release && this.throwT >= THROW.release - 1e-9 && this.item?.pkg) this.throwNow();
      if (this.throwT >= THROW.release + THROW.follow - 1e-9) {
        this.throwT = -1;
        this.aim = 0;
      }
    }
  }

  /** Its velocity in the world now. */
  velocity(out: Vec3): Vec3 {
    out.x = this.base.x + this.rel.x;
    out.y = this.base.y + this.rel.y;
    out.z = this.base.z + this.rel.z;
    return out;
  }

  /** Picks `g` up: a package off the deck or out of the water, a piece afloat, or a piece off the slipway's pile. */
  pickUp(g: GrabbableObservation, why: 'pickedUp' | 'caught'): void {
    const ref: ItemRef = { kind: g.kind, id: g.id };
    if (g.kind === 'crate') {
      // A crate opens in its paws: nothing is left to hold.
      if (this.w.crates?.open(g.id)) this.events.push({ type: why, item: ref });
      return;
    }
    if (g.kind === 'package') {
      const p = this.w.cargo.pickUp(g.id);
      if (!p) return;
      this.item = { ref, kg: p.spec.mass, pkg: p, piece: null };
    } else {
      const b = this.w.build;
      const piece = !b ? null : g.kind === 'pile' ? b.takeFromPile(g.id) : b.takeAfloat(g.id);
      if (!piece) return;
      this.item = { ref, kg: massOf(piece.piece), pkg: null, piece };
    }
    // grabbables() never offers what it stands on; should what it rode go all the same, it rides nothing now.
    this.body.dropGone();
    this.events.push({ type: why, item: ref });
    this.holdItem();
  }

  /**
   * Grab with something in paw, standing. A piece goes into the raft where its ghost shows if it may go there (the sim's
   * building, BearWorld.build), else back on the pile if the bear stands by it, else down in front of it as a loose
   * piece; a fitting with nowhere to go stays in its paws. A package is set down in front, in a net if the cell there
   * has one with room. A heavy package set down facing a ledge it can be heaved onto goes up onto it (ledgeFor).
   */
  private putDown(): void {
    const item = this.item;
    if (!item) return;
    const f = forwardOf(this.body.yaw), feet = this.body.feet;
    const ahead = item.piece ? CARRY.putDownPiece : CARRY.putDown;
    const half = item.pkg ? item.pkg.half.y : 0;
    const x = feet.x + f.x * ahead, z = feet.z + f.z * ahead;
    const y = feet.y + half + (item.piece ? 0.4 : 0.02);
    const v = this.velocity(tmp);
    const up = item.pkg && this.carry === 'heavy' ? this.ledgeFor(item.pkg) : null;
    if (item.pkg && up) {
      // Onto fixed ground (a dock's deck), at rest there.
      this.w.cargo.carryTo(item.pkg, up.x, up.y, up.z, this.body.yaw);
      this.w.cargo.letGo(item.pkg, { x: 0, y: 0, z: 0 }, false);
    } else if (item.pkg) {
      this.w.cargo.carryTo(item.pkg, x, y, z, this.body.yaw);
      this.w.cargo.letGo(item.pkg, { x: v.x, y: 0, z: v.z }, true, this.w.tick(), this.w.events);
    } else if (item.piece) {
      const b = this.w.build;
      if (!b) return;
      const done = b.build(item.piece, this) || b.putBack(item.piece, this) || b.drop(item.piece, { x, y, z }, this.body.yaw, { x: v.x, y: 0, z: v.z });
      if (!done) return;
    }
    this.item = null;
    this.events.push({ type: 'putDown', item: item.ref });
  }

  /**
   * Where package `p` goes if heaved up onto the ledge the bear faces (CARRY.putUp, CARRY.putUpReach): the first thing
   * a probe down ahead of its feet meets above them must be fixed level ground (a dock's deck, a bank) higher than its
   * feet by no more than CARRY.putUp, with room for the package on it. Its middle there, or null.
   */
  private ledgeFor(p: Package): Vec3 | null {
    const f = forwardOf(this.body.yaw), feet = this.body.feet;
    const top = feet.y + CARRY.putUp + 0.05, bottom = feet.y + 0.1;
    for (let d = BEAR.radius; d <= CARRY.putUpReach + 1e-9; d += 0.05) {
      const hit = this.body.down(feet.x + f.x * d, feet.z + f.z * d, top, bottom);
      if (!hit) continue;
      // Anything else first (a package, a post on the raft, a wall too high), and there is no ledge to heave it onto.
      if (hit.body !== null || hit.normal.y < 0.8 || hit.distance < 1e-3) return null;
      const mid = d + p.half.z + 0.05;
      const far = this.body.down(feet.x + f.x * (mid + p.half.z), feet.z + f.z * (mid + p.half.z), hit.y + 0.1, hit.y - 0.1);
      if (!far || far.body !== null) return null;
      return { x: feet.x + f.x * mid, y: hit.y + p.half.y + 0.02, z: feet.z + f.z * mid };
    }
    return null;
  }

  /** Lets go of what it holds where its paws are, moving at (vx, vy, vz). A fitting let go of is lost in the river. */
  letGo(vx: number, vy: number, vz: number): void {
    const item = this.item;
    if (!item) return;
    if (item.pkg) this.w.cargo.letGo(item.pkg, { x: vx, y: vy, z: vz }, false, this.w.tick(), this.wet ? null : this.w.events);
    else if (item.piece) {
      const at = this.pawsAt(tmp2);
      const v = { x: vx, y: vy, z: vz };
      if (!this.w.build?.drop(item.piece, at, this.body.yaw, v)) {
        this.w.events.push({ tick: this.w.tick(), type: 'lost', piece: item.piece.piece, from: 'paws' });
      }
    }
    this.item = null;
    this.winding = false;
    this.throwT = -1;
    this.events.push({ type: 'putDown', item: item.ref });
  }

  /** The throw lets go: the package flies along its facing on the arc the aim set. */
  private throwNow(): void {
    const item = this.item;
    if (!item?.pkg) return;
    this.holdItem();
    const v = throwVelocity(this.aim, this.body.yaw);
    // Strong Arm: the same arc reaches further, its range going as the speed squared.
    const k = Math.sqrt(this.w.mods?.throwRange ?? 1);
    v.x *= k;
    v.y *= k;
    v.z *= k;
    const own = this.velocity(tmp);
    let fly = { x: own.x + v.x, y: own.y + v.y, z: own.z + v.z };
    if (this.w.throwTarget) {
      const at = item.pkg.collider!.translation();
      fly = this.w.throwTarget({ x: at.x, y: at.y, z: at.z }, v, { x: own.x, y: own.y, z: own.z }) ?? fly;
    }
    this.w.cargo.letGo(item.pkg, fly, false);
    this.item = null;
    this.events.push({ type: 'threw', item: item.ref, aim: this.aim });
  }

  /** Puts a package it carries in its paws (a piece has no body while carried). */
  private holdItem(): void {
    const item = this.item;
    if (!item?.pkg) return;
    const p = this.pawsAt(tmp2);
    this.w.cargo.carryTo(item.pkg, p.x, p.y, p.z, this.body.yaw);
  }

  /** Where it holds what it carries, in the world (CARRY.low or CARRY.high in its own frame). */
  pawsAt(out: Vec3): Vec3 {
    const yaw = this.body.yaw, feet = this.body.feet;
    const f = forwardOf(yaw), r = rightOf(yaw);
    const at = this.carry === 'low' ? CARRY.low : CARRY.high;
    out.x = feet.x + r.x * at[0] + f.x * at[2];
    out.y = feet.y + at[1];
    out.z = feet.z + r.z * at[0] + f.z * at[2];
    return out;
  }

  /**
   * Packages and pieces it could pick up, nearest first: within 10 m, and whether Grab (or a dive, `diving`) reaches
   * each now.
   */
  grabbables(diving: boolean): GrabbableObservation[] {
    const feet = this.body.feet;
    const out: GrabbableObservation[] = [];
    const f = forwardOf(this.body.yaw);
    const ahead = cos((CARRY.ahead * PI) / 180);
    const swim = this.state === 'swim';
    const midY = feet.y + BEAR.height / 2;
    // What it stands on (a crate, a log afloat) it cannot lift.
    const under = this.body.frame ? this.body.frame.handle : -1;
    // Sticky Paws reaches further.
    const far = this.w.mods?.reach ?? 1;
    for (const p of this.w.cargo.packages) {
      if (p.where === 'lost' || p.where === 'carried' || !p.collider) continue;
      if (p.body && p.body.handle === under) continue;
      const t = p.collider.translation();
      const dx = t.x - feet.x, dz = t.z - feet.z;
      const flat = Math.sqrt(dx * dx + dz * dz);
      if (flat > 10) continue;
      const side = Math.max(0, flat - Math.max(p.half.x, p.half.z));
      let reach: boolean;
      if (diving) {
        const dy = t.y - midY;
        reach = Math.sqrt(side * side + dy * dy) - p.half.y <= DIVE.catchReach;
      } else if (swim) {
        reach = side <= CARRY.swimReach * far && Math.abs(t.y - (this.wet?.surface ?? feet.y)) < 1.2;
      } else {
        reach = side <= CARRY.reach * far && t.y > feet.y - 0.6 && t.y < feet.y + 1.6;
      }
      const front = flat < 1e-6 || (dx * f.x + dz * f.z) / flat >= ahead;
      out.push({ kind: 'package', id: p.id, x: t.x, z: t.z, distance: side, inReach: reach, ahead: front, piece: null });
    }
    for (const l of this.w.loose) {
      if (l.hull.cells.length > CARRY.pieceCells || l.body.handle === under) continue;
      const m = l.middle(tmp);
      const y = l.body.translation().y;
      const dx = m.x - feet.x, dz = m.z - feet.z;
      const flat = Math.sqrt(dx * dx + dz * dz);
      if (flat > 10) continue;
      const side = Math.max(0, flat - 0.5);
      let reach: boolean;
      if (diving) reach = side <= DIVE.catchReach && Math.abs(y - midY) < 1.2;
      else if (swim) reach = side <= CARRY.swimReach * far;
      else reach = side <= CARRY.pieceReach * far && y > feet.y - 1.5 && y < feet.y + 1;
      const front = flat < 1e-6 || (dx * f.x + dz * f.z) / flat >= ahead;
      out.push({ kind: 'piece', id: l.id, x: m.x, z: m.z, distance: side, inReach: reach, ahead: front, piece: l.hull.cells[0].kind });
    }
    // Treasure crates, reached as a loose piece is.
    for (const c of this.w.crates?.list() ?? []) {
      if (c.handle === under) continue;
      const dx = c.x - feet.x, dz = c.z - feet.z;
      const flat = Math.sqrt(dx * dx + dz * dz);
      if (flat > 10) continue;
      const side = Math.max(0, flat - c.half);
      let reach: boolean;
      if (diving) reach = side <= DIVE.catchReach && Math.abs(c.y - midY) < 1.2;
      else if (swim) reach = side <= CARRY.swimReach * far;
      else reach = side <= CARRY.pieceReach * far && c.y > feet.y - 1.5 && c.y < feet.y + 1;
      const front = flat < 1e-6 || (dx * f.x + dz * f.z) / flat >= ahead;
      out.push({ kind: 'crate', id: c.id, x: c.x, z: c.z, distance: side, inReach: reach, ahead: front, piece: null });
    }
    // The slipway's pile: what lies on the jetty, reached standing beside it.
    for (const p of this.w.build?.pile() ?? []) {
      const dx = p.x - feet.x, dz = p.z - feet.z;
      const flat = Math.sqrt(dx * dx + dz * dz);
      if (flat > 10) continue;
      const side = Math.max(0, flat - p.half);
      const reach = !diving && !swim && side <= CARRY.pileReach && p.y > feet.y - 0.6 && p.y < feet.y + 1.6;
      const front = flat < 1e-6 || (dx * f.x + dz * f.z) / flat >= ahead;
      out.push({ kind: 'pile', id: p.spot, x: p.x, z: p.z, distance: side, inReach: reach, ahead: front, piece: p.piece });
    }
    return out.sort((a, b) => a.distance - b.distance || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0) || a.id - b.id);
  }

  // ---- Weight and the heron ----

  /** Its weight (and what it carries) rides on what holds it up: the raft carries it as extra mass at its feet. */
  private weigh(): void {
    const f = this.body.frame;
    const raft = this.w.raft;
    const kg = BEAR.mass + (this.item ? this.item.kg : 0);
    let on: RigidBody | null = null;
    let x = 0, y = 0, z = 0;
    if (f && this.supported) {
      on = f;
      if ((this.state === 'hang' || this.state === 'climb') && this.edge) {
        x = this.edge.x;
        y = this.edge.y;
        z = this.edge.z;
      } else {
        x = this.body.local.x;
        y = this.body.local.y;
        z = this.body.local.z;
      }
    }
    if (on === raft.body) raft.carry(kg, x, z, BEAR.inertiaAlong);
    else raft.carry(0, 0, 0, 0);
    if (this.weighted && this.weighted !== on) {
      if (this.w.world.getRigidBody(this.weighted.handle)) {
        this.weighted.setAdditionalMassProperties(0, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0, w: 1 }, true);
        this.weighted.recomputeMassPropertiesFromColliders();
      }
      this.weighted = null;
    }
    if (on && on !== raft.body) {
      on.setAdditionalMassProperties(kg, { x, y, z }, { x: 0, y: BEAR.inertiaAlong, z: 0 }, { x: 0, y: 0, z: 0, w: 1 }, true);
      on.recomputeMassPropertiesFromColliders();
      this.weighted = on;
    }
  }

  /** m (horizontal) from the bear to the middle of the raft's deck. */
  fromRaft(): number {
    const raft = this.w.raft;
    const p = deckMiddle(raft, tmp);
    const dx = p.x - this.body.feet.x, dz = p.z - this.body.feet.z;
    return Math.sqrt(dx * dx + dz * dz);
  }

  /**
   * The heron: a bear long far from the raft is lifted back aboard, and the heron keeps one package as its fee.
   * Falling in never ends a run.
   */
  private watch(): void {
    this.away = this.fromRaft() > RESCUE.distance ? this.away + DT : 0;
    if (this.away < RESCUE.seconds - 1e-9) return;
    this.away = 0;
    const v = this.velocity(tmp2);
    if (this.item) this.letGo(v.x, v.y, v.z);
    const left = this.w.cargo.packages.filter((p) => p.where !== 'lost' && p.where !== 'delivered');
    const fee = left.length > 0 ? left[this.heron.int(0, left.length)] : null;
    const tick = this.w.tick();
    if (fee) this.w.cargo.take(fee.id, tick, this.w.events);
    // The fee may be the crate it stood on.
    this.body.dropGone();
    const raft = this.w.raft;
    const p = deckMiddle(raft, tmp);
    this.go('air', this.ctxNow, (b) => {
      b.edge = b.climb = b.station = null;
      b.body.ride(null);
      b.body.place(p.x, p.y + RESCUE.drop, p.z);
      BearBody.pointVelocity(raft.body, b.body.feet, b.base);
      b.rel.x = b.rel.y = b.rel.z = 0;
      b.grounded = false;
      b.onBed = b.wading = false;
      b.wet = null;
    });
    const took: ItemRef | null = fee ? { kind: 'package', id: fee.id } : null;
    this.events.push({ type: 'rescued', took });
    this.w.events.push({ tick, type: 'heron', took: fee ? fee.id : null });
  }

  // ---- What it shows ----

  /** At the tiller with hold of the oar: stepped to its grip. */
  get atTiller(): boolean {
    return this.state === 'station' && this.station?.usable.name === 'tiller' && this.stateTime >= TILLER.stepTime - 1e-9;
  }

  snapshot(tick: number): BearSnapshot {
    const b = this.body;
    const f = b.frame;
    const item = this.item;
    let edge: BearSnapshot['edge'] = null;
    if ((this.state === 'hang' || this.state === 'climb') && this.edge) {
      const at = { x: 0, y: 0, z: 0 };
      const { yaw } = ledgeWorld(this.edge, at);
      edge = { x: at.x, y: at.y, z: at.z, yaw };
    } else if (this.state === 'teeter') {
      const fw = forwardOf(b.yaw);
      edge = { x: b.feet.x + fw.x * BEAR.edgeMargin, y: b.feet.y, z: b.feet.z + fw.z * BEAR.edgeMargin, yaw: b.yaw };
    }
    let station: BearSnapshot['station'] = null;
    if (this.state === 'station' && this.station) {
      const u = this.station.usable;
      const p = usablePoint(u, { x: 0, y: 0, z: 0 });
      const sweep = u.name === 'tiller' ? Math.max(-1, Math.min(1, this.w.raft.tiller.swing / TILLER.swing)) : 0;
      station = { name: u.name, x: p.x, y: p.y, z: p.z, sweep, status: u.status?.() ?? null };
    }
    let phase = this.phase;
    if (phase === null) {
      if (this.winding) phase = 'windup';
      else if (this.throwT >= 0) phase = this.throwT < THROW.release ? 'release' : 'follow';
    }
    return {
      tick,
      state: this.state,
      stateTime: this.stateTime,
      phase,
      x: b.feet.x,
      y: b.feet.y,
      z: b.feet.z,
      yaw: b.yaw,
      groundBody: f ? f.handle : -1,
      lx: b.local.x,
      ly: b.local.y,
      lz: b.local.z,
      lyaw: b.localYaw,
      grounded: this.grounded,
      groundNormal: { x: this.groundNormal.x, y: this.groundNormal.y, z: this.groundNormal.z },
      vx: this.rel.x,
      vy: this.rel.y,
      vz: this.rel.z,
      wantX: this.wantX,
      wantZ: this.wantZ,
      carry: this.carry,
      carried: item ? item.ref.id : -1,
      carriedKind: item ? item.ref.kind : null,
      carriedPiece: item?.piece ? { piece: item.piece.piece, hp: Math.max(0, Math.min(1, item.piece.hp / fullHp(item.piece.piece))) } : null,
      aim: this.winding || this.throwT >= 0 ? this.aim : 0,
      edge,
      station,
      water: this.wet ? { surface: this.wet.surface, depth: this.wet.depth } : null,
      jolt: { x: this.jolt.x, z: this.jolt.z, magnitude: this.jolt.magnitude },
      events: this.events.slice(),
    };
  }

  observe(): BearObservation {
    const b = this.body;
    const raft = this.w.raft;
    const t = raft.body.translation(), q = raft.body.rotation();
    rotate({ x: -q.x, y: -q.y, z: -q.z, w: q.w }, b.feet.x - t.x, b.feet.y - t.y, b.feet.z - t.z, tmp);
    const lx = tmp.x, lz = tmp.z;
    const grip = raft.tiller.grip;
    const steering = this.state === 'station' && this.station?.usable.name === 'tiller';
    const near = this.nearestUsable();
    const onRaft = b.frame === raft.body && this.supported;
    const gx = grip.x - lx, gz = grip.z - lz;
    return {
      state: this.state,
      wx: b.feet.x,
      wy: b.feet.y,
      wz: b.feet.z,
      x: lx,
      z: lz,
      yaw: b.yaw,
      speed: Math.sqrt(this.rel.x * this.rel.x + this.rel.z * this.rel.z),
      onRaft,
      inWater: this.wet !== null,
      swimming: this.state === 'swim',
      steering,
      atTiller: this.atTiller,
      nearTiller: onRaft && Math.sqrt(gx * gx + gz * gz) <= TILLER.reachToUse,
      nearUsable: near ? near.name : null,
      nearStatus: near?.status?.() ?? null,
      station: this.state === 'station' && this.station ? this.station.usable.name : null,
      stationStatus: this.state === 'station' && this.station ? this.station.usable.status?.() ?? null : null,
      carry: this.carry,
      carrying: this.item ? { kind: this.item.ref.kind, id: this.item.ref.id } : null,
      canClimb: this.state === 'swim' && this.climbable !== null,
      away: this.away,
      grabbables: this.grabbables(false),
    };
  }

  hash(h: Hasher): void {
    const b = this.body;
    h.nums([BEAR_STATES.indexOf(this.state), this.stateTime, b.feet.x, b.feet.y, b.feet.z, b.yaw, b.local.x, b.local.y, b.local.z, b.localYaw])
      .nums([this.rel.x, this.rel.y, this.rel.z, this.base.x, this.base.y, this.base.z, this.grounded ? 1 : 0])
      .nums([this.coyote, this.buffer, this.build, this.regrab, this.pushing, this.lock, this.jumpHeld ? 1 : 0, this.away])
      .nums([this.aim, this.winding ? 1 : 0, this.throwT, this.item ? this.item.ref.id : -1, this.item?.piece ? this.item.piece.hp : -1])
      .nums(this.ring)
      .nums([this.ringAt, this.ringCount, this.joltPrev.x, this.joltPrev.y, this.joltPrev.z])
      .nums(this.heron.state());
    if (this.item) h.str(this.item.ref.kind).str(this.item.piece ? this.item.piece.piece : '');
    if (this.edge) h.nums([this.edge.x, this.edge.y, this.edge.z, this.edge.yaw]);
    if (this.forced) h.nums([this.forced.x, this.forced.z, this.forced.time]);
    if (this.stunned) h.nums([this.stunned.down ? 1 : 0, this.stunned.airborne ? 1 : 0, this.stunned.t]);
    if (this.station) h.str(this.station.usable.name).num(this.station.acted ? 1 : 0);
  }

  dispose(): void {
    this.body.dispose();
  }
}

/** Where a bear starts by default: at the tiller's grip, or the nearest place to it that it can stand. */
export function bearStart(raft: Raft): { x: number; z: number } {
  const hull = raft.hull;
  const grip = raft.tiller.grip;
  if (canStand(hull, grip.x, grip.z, BEAR.edgeMargin)) return { x: grip.x, z: grip.z };
  let best = hull.cells[0], bestD = Infinity;
  for (const c of hull.cells) {
    const d = (c.x - grip.x) * (c.x - grip.x) + (c.z - grip.z) * (c.z - grip.z);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return { x: best.x, z: best.z };
}

/** Nothing noticed yet this tick. */
function noFacts(): Facts {
  return { landed: null, lostGround: false, edge: null, caught: null, deep: false, shallow: false, over: false, leave: false, done: false, lostEdge: false };
}

/** Turns a world vector about the vertical by `a` (rad), as a yaw turn does. */
export function turnY(v: Vec3, a: number): void {
  const c = cos(a), s = sin(a);
  const x = v.x * c + v.z * s;
  const z = -v.x * s + v.z * c;
  v.x = x;
  v.z = z;
}

/** A usable's point in the world. */
export function usablePoint(u: Usable, out: Vec3): Vec3 {
  const p = u.point(out);
  const b = u.body();
  if (!b) return p;
  const t = b.translation();
  rotate(b.rotation(), p.x, p.y, p.z, out);
  out.x += t.x;
  out.y += t.y;
  out.z += t.z;
  return out;
}

/** The middle of the raft's deck in the world. */
export function deckMiddle(raft: Raft, out: Vec3): Vec3 {
  const b = raft.body;
  const t = b.translation();
  rotate(b.rotation(), raft.centre.x, 0, raft.centre.z, out);
  out.x += t.x;
  out.y += t.y;
  out.z += t.z;
  return out;
}

function yawOfBody(b: RigidBody): number {
  const q = b.rotation();
  const fx = -2 * (q.x * q.z + q.w * q.y);
  const fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
  return yawOf(fx, fz);
}

