// The simulation: everything that decides what happens, stepped at 50 Hz from InputFrames. The page, the renderer,
// the bots and the tools only read it (snapshot, observe, events) and feed it input.
import { asin, cos, PI, wrapAngle } from './core/dmath.ts';
import { EventLog } from './core/events.ts';
import { forwardOf, rotate, yawOfQuat } from './core/frames.ts';
import { Hasher } from './core/hash.ts';
import { Rng } from './core/rng.ts';
import { DT, secondsFor, ticksFor } from './core/time.ts';
import { type InputFrame, quantize } from './input.ts';
import type { Observation } from './observe.ts';
import { buildBanks, buildBoulders } from './physics/banks.ts';
import { initPhysics, RAPIER, type World } from './physics/rapier.ts';
import { matrix, restDeckY } from './physics/water.ts';
import { Raft } from './raft/raft.ts';
import { Rider, riderStart } from './rider.ts';
import { BEAR } from './rules/bear.ts';
import { BODY, CELL, TILLER } from './rules/raft.ts';
import { RUN } from './rules/run.ts';
import { VIEW } from './rules/view.ts';
import { GRAVITY, WATER_DENSITY } from './rules/world.ts';
import { emptySample, type RiverField } from './river/field.ts';
import { generatedRiver } from './river/generate.ts';
import { sampleRiver } from './river/sample.ts';
import { DEFAULT_SCENARIO, scenario as findScenario } from './scenarios/index.ts';

export type Outcome = 'finished' | 'timeout' | 'stuck' | 'sunk' | 'capsized' | 'outside' | 'broken';

export interface SimOptions {
  seed: number;
  scenario?: string;
}

/** What the renderer draws: plain data, safe to keep and interpolate between. */
export interface Snapshot {
  tick: number;
  raft: {
    p: [number, number, number];
    q: [number, number, number, number];
    cells: { i: number; j: number; x: number; z: number; kind: string }[];
    ballast: { x: number; z: number; kg: number }[];
  };
  /** The bear's stand-in, in the raft's frame. */
  rider: { x: number; z: number; yaw: number; speed: number; steering: boolean };
  /** The tiller's post (raft frame), the blade's swing to the right (rad), how hard it sculls aft, and if it is held. */
  tiller: { x: number; z: number; swing: number; scull: number; held: boolean };
  viewYaw: number;
  outcome: Outcome | null;
}

const sample = emptySample();
const under = emptySample();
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
  private readonly queue: InstanceType<typeof RAPIER.EventQueue>;
  private readonly raft: Raft;
  private readonly rider: Rider;
  private readonly rng: Rng;
  private viewYaw: number;
  private viewYawVel = 0;
  /** The buttons held last tick, so a press counts once. */
  private buttons = 0;
  private slowTicks = 0;
  private tippedTicks = 0;
  private lastHitTick = -1000;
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
    this.river = def.river === 'sample' ? sampleRiver() : generatedRiver(this.seed).river;
    this.world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.timestep = DT;
    this.queue = new RAPIER.EventQueue(true);
    buildBanks(this.world, this.river);
    buildBoulders(this.world, this.river);
    const c = this.river.centre(start.raft.s);
    const heading = this.river.heading(start.raft.s);
    const yaw = heading + start.raft.yawOffset;
    const x = c.x - c.tz * start.raft.d;
    const z = c.z + c.tx * start.raft.d;
    this.raft = new Raft(this.world, start.layout, { x, y: c.y, z, yaw }, start.ballast);
    const spot = start.rider ?? riderStart(this.raft);
    this.rider = new Rider(spot.x, spot.z);
    this.raft.carry(BEAR.mass, spot.x, spot.z, BEAR.inertiaAlong);
    // Level and at rest, with its deck as high as its hull can hold everything aboard.
    this.river.sample(x, z, sample);
    this.raft.body.setTranslation({ x, y: restDeckY(this.raft.hull, this.raft.totalMass, sample.surfaceY), z }, true);
    this.raft.water.segment = sample.segment;
    if (start.carried > 0) {
      this.raft.body.setLinvel({ x: sample.flowX * start.carried, y: 0, z: sample.flowZ * start.carried }, true);
    }
    this.viewYaw = heading;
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
    this.buttons = input.buttons;
    const body = this.raft.body;
    this.rider.step(input, pressed, this.viewYaw, this.raft);
    this.raft.water.apply(body, this.river);
    // At the oar the stick works it in the raft's own frame: right turns the raft right (the stern pushed left), up
    // rows ahead, down back-rows.
    this.raft.tiller.work(body, this.river, this.rider.atTiller(this.raft), -input.mx, -input.my);
    this.world.step(this.queue);
    this.tick++;
    this.readHits();
    this.turnView();
    this.checkOutcome();
  }

  private readHits(): void {
    let strongest = 0;
    this.queue.drainContactForceEvents((e) => {
      strongest = Math.max(strongest, e.totalForceMagnitude());
    });
    if (strongest > 0 && this.tick - this.lastHitTick >= ticksFor(BODY.hitCooldown)) {
      this.lastHitTick = this.tick;
      this.events.push({ tick: this.tick, type: 'hit', force: Math.round(strongest) });
    }
  }

  private turnView(): void {
    const t = this.raft.body.translation();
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
    this.river.sample(t.x, t.z, sample, this.raft.water.segment);
    if (Math.abs(sample.d) > sample.halfWidth + RUN.outsideMargin) return this.end('outside');
    // The deck's middle well under the surface: the hull cannot hold up what is aboard.
    if (t.y < sample.surfaceY - RUN.sinkDepth) return this.end('sunk');
    const q = this.raft.body.rotation();
    const up = 1 - 2 * (q.x * q.x + q.z * q.z);
    this.tippedTicks = up < CAPSIZE_UP ? this.tippedTicks + 1 : 0;
    if (this.tippedTicks >= ticksFor(RUN.capsizeSeconds)) return this.end('capsized');
    if (sample.s >= this.river.length - RUN.finishMargin) return this.end('finished');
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
        p: [t.x, t.y, t.z],
        q: [q.x, q.y, q.z, q.w],
        cells: this.raft.hull.cells.map((c) => ({ i: c.i, j: c.j, x: c.x, z: c.z, kind: c.kind })),
        ballast: this.raft.ballast.map((b) => ({ x: b.x, z: b.z, kg: b.kg })),
      },
      rider: { x: this.rider.x, z: this.rider.z, yaw: this.rider.yaw, speed: this.rider.speed, steering: this.rider.steering },
      tiller: {
        x: this.raft.tiller.post.x,
        z: this.raft.tiller.post.z,
        swing: this.raft.tiller.swing,
        scull: this.raft.tiller.scull,
        held: this.rider.atTiller(this.raft),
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
    this.river.sample(t.x, t.z, sample, raft.water.segment);
    const r = matrix(body.rotation());
    // The lowest deck above the water, cell by cell. Observing never moves the sim's search hints.
    let freeboard = Infinity;
    for (const c of raft.hull.cells) {
      this.river.sample(t.x + r[0] * c.x + r[2] * c.z, t.z + r[6] * c.x + r[8] * c.z, under, raft.water.segment);
      freeboard = Math.min(freeboard, t.y + r[3] * c.x + r[5] * c.z - under.surfaceY);
    }
    return {
      tick: this.tick,
      time: this.time,
      seed: this.seed,
      raft: {
        x: t.x,
        y: t.y,
        z: t.z,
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
        beam: raft.hull.cols * CELL.size,
        length: raft.hull.rows * CELL.size,
        heel: asin(Math.max(-1, Math.min(1, -r[3]))) * DEGREES,
        trim: asin(Math.max(-1, Math.min(1, r[5]))) * DEGREES,
        freeboard,
        mass: raft.totalMass,
        displacement: raft.hull.displacement,
        load: (raft.water.submerged * WATER_DENSITY) / raft.hull.displacement,
      },
      rider: {
        x: this.rider.x,
        z: this.rider.z,
        speed: this.rider.speed,
        steering: this.rider.steering,
        atTiller: this.rider.atTiller(raft),
        nearTiller: this.rider.toGrip(raft.tiller.grip) <= TILLER.reachToUse,
      },
      tiller: { x: raft.tiller.grip.x, z: raft.tiller.grip.z, fx: raft.tiller.fx, fz: raft.tiller.fz },
      viewYaw: this.viewYaw,
      river: this.river,
      outcome: this.outcome,
    };
  }

  /** Every number the future depends on, hashed. */
  hash(): string {
    const b = this.raft.body;
    const t = b.translation(), q = b.rotation(), v = b.linvel(), w = b.angvel();
    return new Hasher()
      .num(this.tick)
      .nums([t.x, t.y, t.z, q.x, q.y, q.z, q.w, v.x, v.y, v.z, w.x, w.y, w.z])
      .nums([this.viewYaw, this.viewYawVel, this.slowTicks, this.tippedTicks, this.lastHitTick, this.buttons])
      .nums([this.rider.x, this.rider.z, this.rider.vx, this.rider.vz, this.rider.yaw, this.rider.steering ? 1 : 0])
      .nums(this.rng.state())
      .str(this.outcome ?? '')
      .digest();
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
    this.queue.free();
    this.world.free();
  }
}

/** The view's forward, for code that wants "up the screen" as a world direction. */
export const viewForward = forwardOf;
