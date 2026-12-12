// The simulation: everything that decides what happens, stepped at 50 Hz from InputFrames. The page, the renderer,
// the bots and the tools only read it (snapshot, observe, events) and feed it input.
import { Bear, bearStart } from './bear/bear.ts';
import type { BearSnapshot } from './bear/types.ts';
import { tillerUsable, type Usable } from './bear/usables.ts';
import { Cargo, type CargoSnapshot } from './cargo/cargo.ts';
import { asin, cos, PI, wrapAngle } from './core/dmath.ts';
import { EventLog, type SimEvent } from './core/events.ts';
import { forwardOf, rotate, yawOfQuat } from './core/frames.ts';
import { Hasher } from './core/hash.ts';
import { Rng } from './core/rng.ts';
import { DT, secondsFor, ticksFor } from './core/time.ts';
import { type InputFrame, quantize } from './input.ts';
import type { Observation } from './observe.ts';
import { buildBanks, buildBoulders, buildDocks, buildIslands } from './physics/banks.ts';
import { initPhysics, RAPIER, type World } from './physics/rapier.ts';
import { matrix, restDeckY } from './physics/water.ts';
import { emptyMotion, type Knock, motionOf, Wear } from './raft/damage.ts';
import { Loose } from './raft/loose.ts';
import { Raft } from './raft/raft.ts';
import { BEAR } from './rules/bear.ts';
import { PACKAGES } from './rules/cargo.ts';
import { PIECES } from './rules/pieces.ts';
import { CELL, DAMAGE, LOOSE } from './rules/raft.ts';
import { DRIFTWOOD } from './rules/river.ts';
import { RUN } from './rules/run.ts';
import { VIEW } from './rules/view.ts';
import { GRAVITY, WATER_DENSITY } from './rules/world.ts';
import { emptySample, type RiverField } from './river/field.ts';
import { type Driftwood, generatedRiver } from './river/generate.ts';
import { HAND_MADE } from './river/sample.ts';
import { DEFAULT_SCENARIO, scenario as findScenario, type ScenarioDriftwood } from './scenarios/index.ts';

export type Outcome = 'finished' | 'timeout' | 'stuck' | 'sunk' | 'capsized' | 'wrecked' | 'outside' | 'broken';

export interface SimOptions {
  seed: number;
  scenario?: string;
}

/** What the renderer draws: plain data, safe to keep and interpolate between. */
export interface Snapshot {
  tick: number;
  raft: {
    /** Its body's Rapier handle: the bear's groundBody when it stands on the raft. */
    handle: number;
    p: [number, number, number];
    q: [number, number, number, number];
    /** Every cell on the raft, with its HP as a share of its piece's (1 is unhurt). */
    cells: { i: number; j: number; x: number; z: number; kind: string; hp: number }[];
    ballast: { x: number; z: number; kg: number }[];
    /** The middles of the cells with a cargo net, in the raft's frame. */
    nets: { x: number; z: number }[];
  };
  /** Every package not lost, where it is in the world. */
  cargo: CargoSnapshot[];
  /** Loose pieces adrift: each its own body, its cells placed in its own frame (the raft's when it broke off). */
  loose: {
    id: number;
    /** Its body's Rapier handle (the bear may stand on it), and whether the bear holds it. */
    handle: number;
    held: boolean;
    p: [number, number, number];
    q: [number, number, number, number];
    cells: { i: number; j: number; x: number; z: number; kind: string; hp: number }[];
  }[];
  /** The bear: its state, pose, motion, what it carries and the tick's events (bear/types.ts). */
  bear: BearSnapshot;
  /** The tiller's post (raft frame), the blade's swing to the right (rad), how hard it sculls aft, and if it is held. */
  tiller: { x: number; z: number; swing: number; scull: number; held: boolean };
  viewYaw: number;
  outcome: Outcome | null;
}

const sample = emptySample();
const under = emptySample();
const at = { x: 0, y: 0, z: 0 };
const where = { x: 0, z: 0 };
const tmp = { x: 0, y: 0, z: 0 };
/** The deck's up axis tipped past the capsize limit has a smaller upward part than this. */
const CAPSIZE_UP = cos((RUN.capsizeDegrees * PI) / 180);
const DEGREES = 180 / PI;

export class Sim {
  readonly seed: number;
  readonly scenario: string;
  readonly river: RiverField;
  readonly events = new EventLog();
  tick = 0;
  outcome: Outcome | null = null;
  private readonly world: World;
  private readonly raft: Raft;
  private readonly wear: Wear;
  /** The raft's motion before this tick's step, for what its knocks closed at. */
  private readonly before = emptyMotion();
  private readonly knocks: Knock[] = [];
  private readonly loose: Loose[] = [];
  private looseIds = 0;
  private readonly cargo: Cargo;
  /** The river's driftwood in order along it, and the next piece not yet set afloat. */
  private readonly driftwood: readonly Driftwood[];
  private nextDrift = 0;
  /** m along the river of the raft's middle, as of the last outcome check. */
  private raftS = 0;
  /** m along the river that counts as arriving: into the harbour's bay, or near a hand-made river's end. */
  private readonly finishS: number;
  private cellsLost = 0;
  /** The last hit, which knocks within DAMAGE.hitMerge of it join. */
  private hitEvent: SimEvent | null = null;
  /** Set when every cell left broke at once, which leaves nothing to carry on with. */
  private wrecked = false;
  private readonly bear: Bear;
  /** What Use reaches: the tiller, and later the slipway's lever and the mooring posts. */
  private readonly usables: Usable[];
  private readonly rng: Rng;
  private viewYaw: number;
  private viewYawVel = 0;
  /** The buttons held last tick, so a press counts once. */
  private buttons = 0;
  private slowTicks = 0;
  private tippedTicks = 0;
  private sunkTicks = 0;
  private disposed = false;

  /** Starts Rapier if it has not started, then builds the run. */
  static async create(options: SimOptions): Promise<Sim> {
    await initPhysics();
    return new Sim(options);
  }

  private constructor(options: SimOptions) {
    this.seed = options.seed >>> 0;
    this.scenario = options.scenario ?? DEFAULT_SCENARIO;
    const def = findScenario(this.scenario);
    const start = def.start;
    this.rng = new Rng(this.seed, 'sim');
    const generated = def.river ? null : generatedRiver(this.seed);
    this.river = def.river ? HAND_MADE[def.river]() : generated!.river;
    this.driftwood = def.driftwood ? placeDriftwood(this.river, def.driftwood) : generated?.driftwood ?? [];
    this.finishS = generated ? generated.harbour + RUN.harbourIn : this.river.length - RUN.finishMargin;
    this.world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.timestep = DT;
    buildBanks(this.world, this.river);
    buildBoulders(this.world, this.river);
    buildIslands(this.world, this.river);
    buildDocks(this.world, this.river);
    const c = this.river.centre(start.raft.s);
    const heading = this.river.heading(start.raft.s);
    const yaw = heading + start.raft.yawOffset;
    const x = c.x - c.tz * start.raft.d;
    const z = c.z + c.tx * start.raft.d;
    this.raft = new Raft(this.world, start.layout, { x, y: c.y, z, yaw }, start.ballast);
    this.wear = new Wear(this.raft.pieces.length);
    const spot = start.bear ?? bearStart(this.raft);
    const swimming = start.bear?.swimming === true;
    if (!swimming) this.raft.carry(BEAR.mass, spot.x, spot.z, BEAR.inertiaAlong);
    for (const [i, j] of start.nets ?? []) this.raft.addNet(j * this.raft.cols + i);
    const loads = start.cargo ?? [];
    const cargoKg = loads.reduce((kg, l) => kg + PACKAGES[l.kind].mass, 0);
    // Level and at rest, with its deck as high as its hull can hold everything aboard, the cargo too.
    this.river.sample(x, z, sample);
    this.raft.body.setTranslation({ x, y: restDeckY(this.raft.hull, this.raft.totalMass + cargoKg, sample.surfaceY), z }, true);
    this.raft.water.segment = sample.segment;
    if (start.carried > 0) {
      this.raft.body.setLinvel({ x: sample.flowX * start.carried, y: 0, z: sample.flowZ * start.carried }, true);
    }
    if (start.spin) this.raft.body.setAngvel({ x: 0, y: start.spin, z: 0 }, true);
    // The cargo moves with the raft from the start.
    this.cargo = new Cargo(this.world, this.raft);
    this.cargo.load(loads, motionOf(this.raft.body, emptyMotion()));
    this.usables = [tillerUsable(this.raft)];
    this.bear = new Bear({
      world: this.world,
      raft: this.raft,
      river: this.river,
      cargo: this.cargo,
      loose: this.loose,
      usables: this.usables,
      events: this.events,
      seed: this.seed,
      tick: () => this.tick,
      placePiece: null,
      throwTarget: null,
    }, spot.x, spot.z, swimming);
    this.viewYaw = heading;
    this.raftS = start.raft.s;
    this.tendAfloat();
    this.events.push({ tick: 0, type: 'start', scenario: this.scenario, seed: this.seed });
  }

  get time(): number {
    return secondsFor(this.tick);
  }

  /** Advances one tick with this input. After the run ends it keeps the world still and ignores input. */
  step(rawInput: Readonly<InputFrame>): void {
    if (this.disposed) throw new Error('step on a disposed Sim');
    if (this.outcome) return;
    const input = quantize(rawInput);
    const pressed = input.buttons & ~this.buttons;
    const released = this.buttons & ~input.buttons;
    this.buttons = input.buttons;
    const body = this.raft.body;
    this.raft.water.apply(body, this.river);
    for (const l of this.loose) {
      if (l.held) continue;
      l.water.apply(l.body, this.river);
      l.hold();
    }
    // At the oar the stick works it in the raft's own frame: right turns the raft right (the stern pushed left), up
    // rows ahead, down back-rows.
    this.raft.tiller.work(body, this.river, this.bear.atTiller, -input.mx, -input.my);
    this.cargo.float(this.river);
    motionOf(body, this.before);
    this.world.step();
    this.tick++;
    // The bear right after the step, so its scene queries see the world the step left (bear/body.ts).
    this.bear.tick(input, pressed, released, this.viewYaw);
    this.takeDamage();
    this.cargo.settle(this.river, this.before, this.tick, this.events);
    this.cullLoose();
    this.turnView();
    this.checkOutcome();
    if (!this.outcome) this.tendAfloat();
  }

  /** What rock did to the raft in the step just taken (raft/damage.ts), and the cells it broke. */
  private takeDamage(): void {
    this.knocks.length = 0;
    this.wear.read(this.world, this.raft.contacts, this.before, this.raft.hp, this.knocks);
    let damage = 0, speed = 0;
    for (const k of this.knocks) {
      damage += k.damage;
      if (k.speed > speed) speed = k.speed;
    }
    if (damage >= DAMAGE.hitDamage) {
      const last = this.hitEvent;
      if (last && this.tick - last.tick <= ticksFor(DAMAGE.hitMerge)) {
        last.damage = round1((last.damage as number) + damage);
        last.speed = round1(Math.max(last.speed as number, speed));
        last.cells = (last.cells as number) + this.knocks.length;
      } else {
        this.hitEvent = { tick: this.tick, type: 'hit', speed: round1(speed), damage: round1(damage), cells: this.knocks.length };
        this.events.push(this.hitEvent);
      }
    }
    const broken = this.raft.broken();
    if (broken.length) this.breakOff(broken);
  }

  /**
   * Breaks the cells at 0 HP off the raft, with whatever no longer holds to its tiller, and floats them off as loose
   * pieces. A bear standing on a cell that left rides it off, or falls in, from its next tick.
   */
  private breakOff(broken: number[]): void {
    const raft = this.raft;
    const cells = broken.map((s) => ({ i: s % raft.cols, j: Math.floor(s / raft.cols), kind: raft.pieces[s] }));
    const motion = motionOf(raft.body, emptyMotion());
    const result = raft.breakOff(broken);
    if (!result) {
      this.wrecked = true;
      return;
    }
    this.cargo.release(result.dropped, motion);
    let lost = 0;
    for (const f of result.fragments) {
      this.loose.push(Loose.brokenOff(this.world, this.looseIds++, f, raft.body, motion, raft.water.segment));
      lost += f.hp.length;
    }
    this.cellsLost += lost;
    this.events.push({ tick: this.tick, type: 'break', cells, lost, left: raft.hull.cells.length });
  }

  /**
   * Sets driftwood afloat as the raft draws near (DRIFTWOOD.ahead along the river), frees what it comes close to, and
   * lets a piece broken off it meet it once the two are clear of each other.
   */
  private tendAfloat(): void {
    const raft = this.raft;
    const middle = this.deck();
    const mx = middle.x, mz = middle.z;
    const release = DRIFTWOOD.release * DRIFTWOOD.release;
    while (this.nextDrift < this.driftwood.length && this.driftwood[this.nextDrift].s <= this.raftS + DRIFTWOOD.ahead) {
      const d = this.driftwood[this.nextDrift++];
      // Already behind the raft (a scenario may start it past some): nothing to wait for.
      if (d.s < this.raftS - DRIFTWOOD.release) continue;
      this.river.sample(d.x, d.z, sample);
      const near = (d.x - mx) * (d.x - mx) + (d.z - mz) * (d.z - mz) < release;
      this.loose.push(Loose.driftwood(this.world, this.looseIds++, d, sample, !near));
    }
    for (const l of this.loose) {
      if (l.solid && !l.snag) continue;
      const p = l.middle(where);
      const far = (p.x - mx) * (p.x - mx) + (p.z - mz) * (p.z - mz);
      if (l.snag && far < release) l.snag = null;
      const clear = raft.centre.reach + l.centre.reach + LOOSE.clear;
      if (!l.solid && far > clear * clear) l.harden();
    }
  }

  /** Lets go of loose pieces that drifted out of range, and the oldest beyond the most kept. */
  private cullLoose(): void {
    if (this.loose.length === 0) return;
    const t = this.raft.body.translation();
    const range = LOOSE.range * LOOSE.range;
    for (let k = this.loose.length - 1; k >= 0; k--) {
      if (this.loose[k].held) continue;
      const p = this.loose[k].body.translation();
      const dx = p.x - t.x, dz = p.z - t.z;
      if (!(dx * dx + dz * dz <= range)) this.dropLoose(k);
    }
    for (let k = 0; this.loose.length > LOOSE.most && k < this.loose.length; ) {
      if (this.loose[k].held) k++;
      else this.dropLoose(k);
    }
  }

  private dropLoose(k: number): void {
    this.world.removeRigidBody(this.loose[k].body);
    this.loose.splice(k, 1);
  }

  /** Where the middle of the raft's deck is, in the world: the body's origin stays where the whole grid's was. */
  private deck(): { x: number; y: number; z: number } {
    const b = this.raft.body, c = this.raft.centre;
    const t = b.translation();
    const r = matrix(b.rotation());
    at.x = t.x + r[0] * c.x + r[2] * c.z;
    at.y = t.y + r[3] * c.x + r[5] * c.z;
    at.z = t.z + r[6] * c.x + r[8] * c.z;
    return at;
  }

  private turnView(): void {
    const t = this.deck();
    this.river.sample(t.x, t.z, sample, this.raft.water.segment);
    const target = this.river.heading(sample.s + VIEW.lookAhead);
    const err = wrapAngle(target - this.viewYaw);
    const w = VIEW.turnRate;
    this.viewYawVel += (w * w * err - 2 * w * this.viewYawVel) * DT;
    this.viewYaw = wrapAngle(this.viewYaw + this.viewYawVel * DT);
  }

  private checkOutcome(): void {
    const t = this.raft.body.translation();
    const v = this.raft.body.linvel();
    if (!(Number.isFinite(t.x) && Number.isFinite(t.y) && Number.isFinite(t.z) && Number.isFinite(v.x))) {
      return this.end('broken');
    }
    const middle = this.deck();
    this.river.sample(middle.x, middle.z, sample, this.raft.water.segment);
    this.raftS = sample.s;
    if (Math.abs(sample.d) > sample.halfWidth + RUN.outsideMargin) return this.end('outside');
    if (this.wrecked || this.raft.hull.cells.length < DAMAGE.minCells) return this.end('wrecked');
    // The deck's middle staying well under the surface: the hull cannot hold up what is aboard.
    this.sunkTicks = middle.y < sample.surfaceY - RUN.sinkDepth ? this.sunkTicks + 1 : 0;
    if (this.sunkTicks >= ticksFor(RUN.sinkSeconds)) return this.end('sunk');
    const q = this.raft.body.rotation();
    const up = 1 - 2 * (q.x * q.x + q.z * q.z);
    this.tippedTicks = up < CAPSIZE_UP ? this.tippedTicks + 1 : 0;
    if (this.tippedTicks >= ticksFor(RUN.capsizeSeconds)) return this.end('capsized');
    if (sample.s >= this.finishS) return this.end('finished');
    const speed = Math.sqrt(v.x * v.x + v.z * v.z);
    this.slowTicks = speed < RUN.stuckSpeed ? this.slowTicks + 1 : 0;
    if (this.slowTicks >= ticksFor(RUN.stuckSeconds)) return this.end('stuck');
    if (this.tick >= ticksFor(RUN.maxSeconds)) return this.end('timeout');
  }

  private end(outcome: Outcome): void {
    this.outcome = outcome;
    this.events.push({ tick: this.tick, type: 'end', outcome });
  }

  snapshot(): Snapshot {
    const t = this.raft.body.translation();
    const q = this.raft.body.rotation();
    return {
      tick: this.tick,
      raft: {
        handle: this.raft.body.handle,
        p: [t.x, t.y, t.z],
        q: [q.x, q.y, q.z, q.w],
        cells: this.raft.hull.cells.map((c) => ({
          i: c.i, j: c.j, x: c.x, z: c.z, kind: c.kind, hp: share(this.raft.hp[c.j * this.raft.cols + c.i], c.kind),
        })),
        ballast: this.raft.ballast.map((b) => ({ x: b.x, z: b.z, kg: b.kg })),
        nets: this.raft.nets.map((s) => this.raft.cellCentre(s)),
      },
      cargo: this.cargo.draw(),
      loose: this.loose.map((l) => {
        const lt = l.body.translation(), lq = l.body.rotation();
        return {
          id: l.id,
          handle: l.body.handle,
          held: l.held,
          p: [lt.x, lt.y, lt.z],
          q: [lq.x, lq.y, lq.z, lq.w],
          cells: l.hull.cells.map((c, k) => ({ i: c.i, j: c.j, x: c.x, z: c.z, kind: c.kind, hp: share(l.hp[k], c.kind) })),
        };
      }),
      bear: this.bear.snapshot(this.tick),
      tiller: {
        x: this.raft.tiller.post.x,
        z: this.raft.tiller.post.z,
        swing: this.raft.tiller.swing,
        scull: this.raft.tiller.scull,
        held: this.bear.atTiller,
      },
      viewYaw: this.viewYaw,
      outcome: this.outcome,
    };
  }

  observe(): Observation {
    const body = this.raft.body;
    const t = body.translation();
    const v = body.linvel();
    const raft = this.raft;
    const middle = this.deck();
    const mx = middle.x, my = middle.y, mz = middle.z;
    this.river.sample(mx, mz, sample, raft.water.segment);
    const r = matrix(body.rotation());
    // The lowest deck above the water, cell by cell. Observing never moves the sim's search hints.
    let freeboard = Infinity;
    for (const c of raft.hull.cells) {
      this.river.sample(t.x + r[0] * c.x + r[2] * c.z, t.z + r[6] * c.x + r[8] * c.z, under, raft.water.segment);
      freeboard = Math.min(freeboard, t.y + r[3] * c.x + r[5] * c.z - under.surfaceY);
    }
    const bear = this.bear.observe();
    return {
      tick: this.tick,
      time: this.time,
      seed: this.seed,
      raft: {
        x: mx,
        y: my,
        z: mz,
        yaw: yawOfQuat(body.rotation()),
        yawRate: body.angvel().y,
        vx: v.x,
        vz: v.z,
        speed: Math.sqrt(v.x * v.x + v.z * v.z),
        s: sample.s,
        d: sample.d,
        halfWidth: sample.halfWidth,
        flowSpeed: Math.sqrt(sample.flowX * sample.flowX + sample.flowZ * sample.flowZ),
        cells: raft.hull.cells.length,
        cellsLost: this.cellsLost,
        weakest: Math.min(...raft.hull.cells.map((c) => share(raft.hp[c.j * raft.cols + c.i], c.kind))),
        beam: (Math.max(...raft.hull.cells.map((c) => c.i)) - Math.min(...raft.hull.cells.map((c) => c.i)) + 1) * CELL.size,
        length: (Math.max(...raft.hull.cells.map((c) => c.j)) - Math.min(...raft.hull.cells.map((c) => c.j)) + 1) * CELL.size,
        heel: asin(Math.max(-1, Math.min(1, -r[3]))) * DEGREES,
        trim: asin(Math.max(-1, Math.min(1, r[5]))) * DEGREES,
        freeboard,
        mass: raft.totalMass,
        displacement: raft.hull.displacement,
        load: (raft.water.submerged * WATER_DENSITY) / raft.hull.displacement,
      },
      bear,
      tiller: { x: raft.tiller.grip.x, z: raft.tiller.grip.z, fx: raft.tiller.fx, fz: raft.tiller.fz },
      afloat: this.afloatNear(mx, mz),
      cargo: this.cargo.observe(),
      viewYaw: this.viewYaw,
      river: this.river,
      outcome: this.outcome,
    };
  }

  /** Everything afloat besides the raft, nearest its middle (mx, mz) first. */
  private afloatNear(mx: number, mz: number): Observation['afloat'] {
    const out: Observation['afloat'] = [];
    for (const l of this.loose) {
      const p = l.middle(where);
      const dx = p.x - mx, dz = p.z - mz;
      out.push({
        id: l.id,
        x: p.x,
        z: p.z,
        distance: Math.sqrt(dx * dx + dz * dz),
        cells: l.hull.cells.length,
        kind: l.hull.cells[0].kind,
        from: l.from,
        snagged: l.snag !== null,
      });
    }
    return out.sort((a, b) => a.distance - b.distance);
  }

  /** Every number the future depends on, hashed. */
  hash(): string {
    const h = new Hasher().num(this.tick);
    const body = (b: Raft['body']) => {
      const t = b.translation(), q = b.rotation(), v = b.linvel(), w = b.angvel();
      h.nums([t.x, t.y, t.z, q.x, q.y, q.z, q.w, v.x, v.y, v.z, w.x, w.y, w.z]);
    };
    body(this.raft.body);
    h.nums([this.viewYaw, this.viewYawVel, this.slowTicks, this.tippedTicks, this.sunkTicks, this.buttons])
      .nums(this.raft.hp)
      .nums(this.wear.charged)
      .nums(this.wear.apart)
      .nums(this.wear.touching)
      .nums([this.cellsLost, this.looseIds, this.loose.length, this.nextDrift]);
    for (const l of this.loose) {
      body(l.body);
      h.nums([l.solid ? 1 : 0, l.snag ? 1 : 0]);
    }
    this.cargo.hash(h);
    this.bear.hash(h);
    for (const l of this.loose) h.num(l.held ? 1 : 0);
    return h.nums(this.rng.state()).str(this.outcome ?? '').digest();
  }

  /** The raft's forward direction, for bots and the camera. */
  raftForward(): { x: number; z: number } {
    rotate(this.raft.body.rotation(), 0, 0, -1, tmp);
    const len = Math.sqrt(tmp.x * tmp.x + tmp.z * tmp.z) || 1;
    return { x: tmp.x / len, z: tmp.z / len };
  }

  /** Frees Rapier's memory. A roguelike restarts all the time, so every Sim must be disposed. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.bear.dispose();
    this.world.free();
  }
}

/** A scenario's own driftwood, placed on its river and in order along it. */
function placeDriftwood(river: RiverField, list: readonly ScenarioDriftwood[]): Driftwood[] {
  return list.map((d) => {
    const c = river.centre(d.s);
    return { s: d.s, d: d.d, x: c.x - c.tz * d.d, z: c.z + c.tx * d.d, yaw: d.yaw, piece: d.piece, hp: d.hp ?? 1 };
  }).sort((a, b) => a.s - b.s);
}

/** HP as a share of its piece's, from 0 (broken) to 1 (unhurt). */
function share(hp: number, kind: string): number {
  return Math.max(0, Math.min(1, hp / PIECES[kind as keyof typeof PIECES].hp));
}

function round1(x: number): number {
  return Math.round(x * 10) / 10;
}

/** The view's forward, for code that wants "up the screen" as a world direction. */
export const viewForward = forwardOf;
