// The simulation: everything that decides what happens, stepped at 50 Hz from InputFrames. The page, the renderer,
// the bots and the tools only read it (snapshot, observe, events) and feed it input.
import { Bear, bearStart, type Builder } from './bear/bear.ts';
import type { BearSnapshot } from './bear/types.ts';
import { leverUsable, tillerUsable, type Usable } from './bear/usables.ts';
import { Cargo, type CargoSnapshot } from './cargo/cargo.ts';
import type { ChickenSnapshot } from './cargo/live.ts';
import { asin, cos, PI, wrapAngle } from './core/dmath.ts';
import { Encounters, type EncountersSnapshot } from './encounters/encounters.ts';
import { emptyPlan, placeEncounters, setupPlan } from './encounters/place.ts';
import { EventLog, type SimEvent } from './core/events.ts';
import { forwardOf, rotate, yawOf, yawOfQuat } from './core/frames.ts';
import { Hasher } from './core/hash.ts';
import { Rng } from './core/rng.ts';
import { DT, secondsFor, ticksFor } from './core/time.ts';
import { type BuildAction, choiceOf, type InputFrame, quantize } from './input.ts';
import type { Observation } from './observe.ts';
import { buildBanks, buildBoulders, buildBridges, buildDams, buildDocks, buildIslands, buildStrainers } from './physics/banks.ts';
import { buildBlocks, type PlacedBlock, placeBlocks } from './physics/blocks.ts';
import { finishLine } from './post/map.ts';
import { Post, type PostSnapshot } from './post/post.ts';
import { type RunSummary, unlockSet } from './post/stamps.ts';
import { initPhysics, RAPIER, type World } from './physics/rapier.ts';
import { matrix, restDeckY } from './physics/water.ts';
import {
  type Carried, check, checkTakeOff, findSlot, poseOf, type Problem, type RaftPlan, type Slot, slotAt, type SlotRef, takeSlot,
} from './raft/build.ts';
import { emptyMotion, type Knock, motionOf, Wear } from './raft/damage.ts';
import { Loose } from './raft/loose.ts';
import { type Fitting, Raft } from './raft/raft.ts';
import { Rig, type RigSnapshot, type RigStart } from './raft/rig.ts';
import { BEAR } from './rules/bear.ts';
import { BUILD, GHOST_PROBE, SLIPWAY } from './rules/build.ts';
import { PACKAGES } from './rules/cargo.ts';
import { type BuildPiece, fullHp, isBuildPiece, isFloatPiece, PIECES } from './rules/pieces.ts';
import { PILE } from './rules/post.ts';
import { BALLAST, CELL, DAMAGE, LOOSE } from './rules/raft.ts';
import { DRIFTWOOD } from './rules/river.ts';
import { RUN } from './rules/run.ts';
import { VIEW } from './rules/view.ts';
import { isWeatherName } from './rules/weather.ts';
import { GRAVITY, WATER_DENSITY } from './rules/world.ts';
import { type CentrePoint, emptySample, type RiverField } from './river/field.ts';
import { type Driftwood, generatedRiver, luckyDriftwood } from './river/generate.ts';
import { HAND_MADE } from './river/sample.ts';
import {
  DEFAULT_SCENARIO, scenario as findScenario, type Scenario, type ScenarioDriftwood, type ScriptStep,
} from './scenarios/index.ts';
import { deckOverhead } from './structures/bridges.ts';
import { Slipway, type SlipwaySnapshot } from './structures/slipway.ts';
import { Weather, type WeatherSnapshot } from './weather/weather.ts';
import { type AirLoad, deckLoads, Windage } from './weather/wind.ts';

export type Outcome = 'finished' | 'timeout' | 'stuck' | 'sunk' | 'capsized' | 'wrecked' | 'outside' | 'broken';

export interface SimOptions {
  seed: number;
  /**
   * A scenario by name, or (dev pages only: the bear playground's films) a Scenario of its own, which a replay cannot
   * name and so cannot replay.
   */
  scenario?: string | Scenario;
  /**
   * Dev only (?ghost=log): show where this piece would snap if the bear held it at the right edge of the raft's bow
   * row, facing out (GHOST_PROBE in rules/build.ts). It changes nothing that happens.
   */
  ghost?: string | null;
  /** The post office's unlocks this run has (rules/post.ts UNLOCKS, bought with stamps between runs). */
  unlocks?: readonly string[];
  /**
   * Fixed weather for the whole run, by name (WEATHER_PRESETS in rules/weather.ts: clear, overcast, rain, fog, wind,
   * storm, ...), instead of the seed's own; null or an unknown name keeps the seed's (or the scenario's).
   */
  weather?: string | null;
}

export type { Carried } from './raft/build.ts';

/** Why a build from the build screen does not go through (Sim.buildCheck): the building rules' reason, or the run's. */
export type BuildRefusal = Problem
  | 'closed' // the slip does not hold the raft: launched, no slipway, or the run is over
  | 'none left' // no piece of that kind on the pile
  | 'bear' // the bear is in the way: in the water where the cell would go, or on the cell
  | 'cargo' // a package or ballast on the cell (or on the deck the oar would come forward to), or under the net
  | 'pile full'; // no room on the pile to lay the piece

/** What would come of a build (Sim.buildCheck). */
export interface BuildVerdict {
  /** Where the piece would go, or comes off from, posed in the raft's frame, with the building rules' own word. */
  slot: Slot;
  /** Why it would not go through, all told, or null if it would. */
  reason: BuildRefusal | null;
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
    /**
     * Lanterns, bumpers, masts and anchors, posed in the raft's frame (raft/build.ts poseOf), with their HP as a share,
     * and a mast's or an anchor's state (raft/rig.ts RigSnapshot).
     */
    fittings: ({ kind: string; x: number; y: number; z: number; yaw: number; hp: number } & RigSnapshot)[];
  };
  /** Where the piece the bear holds would snap, turned the way it would go, and whether it may (raft/build.ts). */
  ghost: Slot | null;
  /** The post office's slipway, on a run that starts there. */
  slipway: SlipwaySnapshot | null;
  /** The scenario's fixed blocks (the bear's yard), as they stand: the same list every tick. */
  blocks: readonly PlacedBlock[];
  /** Every package not lost, where it is in the world. */
  cargo: CargoSnapshot[];
  /** Chickens out of their crates (cargo/live.ts). */
  chickens: ChickenSnapshot[];
  /** Loose pieces adrift: each its own body, its cells placed in its own frame (the raft's when it broke off). */
  loose: {
    id: number;
    /** Its body's Rapier handle (the bear may stand on it). */
    handle: number;
    p: [number, number, number];
    q: [number, number, number, number];
    cells: { i: number; j: number; x: number; z: number; kind: string; hp: number }[];
  }[];
  /** The bear: its state, pose, motion, what it carries and the tick's events (bear/types.ts). */
  bear: BearSnapshot;
  /** The tiller's post (raft frame), the blade's swing to the right (rad), how hard it sculls aft, and if it is held. */
  tiller: { x: number; z: number; swing: number; scull: number; held: boolean };
  viewYaw: number;
  /** The run's loop: its phase, the clock, coins, contracts, the open board and its offers (sim/post). */
  post: PostSnapshot;
  /** What the run meets on the way: crates, otters, the toll, the rival, the trader (sim/encounters). */
  encounters: EncountersSnapshot;
  /** The weather at the raft (sim/weather). */
  weather: WeatherSnapshot;
  outcome: Outcome | null;
}

const sample = emptySample();
const under = emptySample();
const at = { x: 0, y: 0, z: 0 };
const where = { x: 0, z: 0 };
const tmp = { x: 0, y: 0, z: 0 };
const loads: AirLoad[] = [];
const NO_LOADS: readonly AirLoad[] = [];
/** The two ends of the view's chord down the river (turnView). */
const chordFrom: CentrePoint = { x: 0, y: 0, z: 0, tx: 0, tz: -1 };
const chordTo: CentrePoint = { x: 0, y: 0, z: 0, tx: 0, tz: -1 };
/** The deck's up axis tipped past the capsize limit has a smaller upward part than this. */
const CAPSIZE_UP = cos((RUN.capsizeDegrees * PI) / 180);
const DEGREES = 180 / PI;

export class Sim {
  readonly seed: number;
  readonly scenario: string;
  /** The unlocks the run has, known ones only, in the order given. */
  readonly unlocks: readonly string[];
  /** The weather preset the run has (SimOptions.weather), or null for its seed's own. */
  readonly weatherName: string | null;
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
  /** The post office's slipway the run starts in, or null. */
  private readonly slipway: Slipway | null;
  /** What the scenario builds by itself, and the next step of it. */
  private readonly script: readonly ScriptStep[];
  private nextScript = 0;
  /** Pieces built in this run. */
  private built = 0;
  /** Dev: the piece whose ghost the snapshot shows (SimOptions.ghost). */
  private readonly ghostPiece: BuildPiece | null;
  /** The run's loop: phases, the clock, contracts and deliveries, mooring, the boards (sim/post). */
  private readonly post: Post;
  /** The run's weather (sim/weather), and the wind's push it gives everything above the water. */
  private readonly weather: Weather;
  private readonly windage = new Windage();
  /** Lucky Current's driftwood, once the boon is picked, and the next piece of it not yet afloat. */
  private lucky: readonly Driftwood[] | null = null;
  private nextLucky = 0;
  private readonly generated: ReturnType<typeof generatedRiver> | null;
  /** Crates, otters, the toll, the rival and the trader (sim/encounters). */
  private readonly encounters: Encounters;
  private readonly bear: Bear;
  /** What Use reaches: the tiller, the slipway's lever, the mooring posts, and the rig's masts and anchors. */
  private readonly usables: Usable[];
  /** All of them but the rig's, which come and go with their fittings. */
  private readonly fixedUsables: Usable[];
  /** The masts and anchors built on the raft (raft/rig.ts). */
  private readonly rig: Rig;
  private readonly rng: Rng;
  private viewYaw: number;
  /** The scenario's fixed blocks, placed in the world (physics/blocks.ts). */
  private readonly blocks: readonly PlacedBlock[];
  /** The run never ends by itself (Scenario.endless). */
  private readonly endless: boolean;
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
    const named = options.scenario ?? DEFAULT_SCENARIO;
    const def = typeof named === 'string' ? findScenario(named) : named;
    this.scenario = def.name;
    const unlocks = unlockSet(options.unlocks);
    this.unlocks = (options.unlocks ?? []).filter((id, k, all) => unlocks.has(id) && all.indexOf(id) === k);
    const start = def.start;
    const weather = isWeatherName(options.weather) ? options.weather : def.weather ?? null;
    this.weatherName = weather;
    this.rng = new Rng(this.seed, 'sim');
    const generated = def.river ? null : generatedRiver(this.seed);
    this.generated = generated;
    this.river = def.river ? HAND_MADE[def.river]() : generated!.river;
    this.driftwood = def.driftwood ? placeDriftwood(this.river, def.driftwood) : generated?.driftwood ?? [];
    this.finishS = finishLine(this.river, generated);
    this.world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.timestep = DT;
    buildBanks(this.world, this.river);
    buildBoulders(this.world, this.river);
    buildIslands(this.world, this.river);
    buildDocks(this.world, this.river);
    buildStrainers(this.world, this.river);
    buildBridges(this.world, this.river);
    buildDams(this.world, this.river);
    this.blocks = def.blocks ? placeBlocks(this.river, def.blocks) : [];
    buildBlocks(this.world, this.blocks);
    this.endless = def.endless === true;
    // Big Pile: more on the slipway's starter pile.
    const pile = def.slipway ? [...def.slipway.pile, ...(unlocks.has('pile') ? PILE.map((piece) => ({ piece })) : [])] : [];
    this.slipway = def.slipway ? new Slipway(this.world, this.river, def.slipway, pile) : null;
    this.script = def.script ?? [];
    this.ghostPiece = options.ghost && isBuildPiece(options.ghost) ? options.ghost : null;
    // Beside a dock, if the scenario says: its s and d from the dock's.
    const nearDock = start.near ? this.river.docks.filter((k) => k.kind === start.near!.kind)[start.near.index] ?? null : null;
    const s0 = nearDock && start.near ? nearDock.s - start.near.before : start.raft.s;
    // (kept off the banks there, should the dock's bank be further out than the river at the start).
    const room = Math.max(0, this.river.halfWidth(s0) - 4);
    const d0 = nearDock && start.near ? Math.max(-room, Math.min(room, nearDock.side * (nearDock.edge - nearDock.reach - start.near.out))) : start.raft.d;
    const c = this.river.centre(s0);
    const heading = this.river.heading(s0);
    const yaw = heading + start.raft.yawOffset;
    const x = c.x - c.tz * d0;
    const z = c.z + c.tx * d0;
    this.raft = new Raft(this.world, start.layout, { x, y: c.y, z, yaw }, start.ballast);
    this.wear = new Wear(this.raft.pieces.length);
    const mirror = nearDock !== null && nearDock.side < 0 ? -1 : 1;
    const spot = start.bear ? { ...start.bear, x: start.bear.x * mirror } : bearStart(this.raft);
    const swimming = start.bear?.swimming === true;
    // A run that starts in the slipway starts with the bear on the jetty, by the pile.
    const ashore = start.ashore ? this.ashoreAt(start.ashore) : this.slipway && !start.bear ? this.slipway.bearStart() : null;
    if (!swimming && !ashore) this.raft.carry(BEAR.mass, spot.x, spot.z, BEAR.inertiaAlong);
    for (const [i, j] of start.nets ?? []) this.raft.addNet(this.raft.slot(i, j));
    for (const [i, j, share] of start.battered ?? []) {
      const cell = this.raft.hull.cells.find((c) => c.i === i && c.j === j);
      if (cell) this.raft.hp[this.raft.slot(i, j)] = share * PIECES[cell.kind].hp;
    }
    // The scenario's fittings, a mast struck or an anchor down if it says so.
    const rigStart = new Map<Fitting, RigStart>();
    for (const f of start.fittings ?? []) {
      if (!this.raft.place(f.piece, fullHp(f.piece), { i: f.at[0], j: f.at[1], side: f.side ?? null })) continue;
      rigStart.set(this.raft.fittings[this.raft.fittings.length - 1], { struck: f.struck, dropped: f.dropped });
    }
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
    // In the slipway, the slip holds it until the lever is pulled.
    this.slipway?.hold(this.raft);
    // The cargo moves with the raft from the start.
    this.cargo = new Cargo(this.world, this.raft, this.seed);
    this.cargo.load(loads, motionOf(this.raft.body, emptyMotion()));
    this.post = new Post({
      river: this.river,
      raft: this.raft,
      cargo: this.cargo,
      events: this.events,
      tick: () => this.tick,
      build: (piece, hp, slot) => this.place(piece, hp, slot) !== null,
      bearOnDeck: () => this.bearOnDeck(),
    }, {
      seed: this.seed,
      generated,
      // A run starts at the post office in its slipway, or afloat in its pool; anywhere else it is under way, and so
      // is a scenario that hands it its contracts.
      atOffice: this.slipway !== null || (generated !== null && s0 < generated.stretches[0].s0 && !start.post),
      slipway: this.slipway !== null,
      unlocks,
      // A package a scenario places by a dock on the left bank is mirrored, as the bear is.
      start: start.post && mirror < 0
        ? { ...start.post, contracts: start.post.contracts?.map((k) => (k.at ? { ...k, at: { ...k.at, x: -k.at.x } } : k)) }
        : start.post,
      near: nearDock?.id,
      startS: s0,
      bear: spot,
    });
    // The river's encounters, or the scenario's own. Built before the usables: the trader's raft has a mooring post.
    const plan = def.encounters ? setupPlan(this.river, { s: s0, d: d0 }, def.encounters) : generated ? placeEncounters(generated) : emptyPlan();
    this.encounters = new Encounters({
      world: this.world,
      river: this.river,
      raft: this.raft,
      cargo: this.cargo,
      events: this.events,
      post: this.post,
      tick: () => this.tick,
      raftS: () => this.raftS,
      bearFeet: () => this.bear.body.feet,
      bearOnDeck: () => this.bearOnDeck(),
    }, plan, generated, { s: s0, d: d0 });
    this.weather = new Weather(this.seed, this.river, generated, weather, s0);
    this.rig = new Rig({ raft: this.raft, river: this.river, events: this.events, tick: () => this.tick });
    this.rig.sync(rigStart);
    // The slipway's lever launches through Sim.launch, as the scenario's script does: the post office's board closes
    // and the clock starts there (sim/post).
    this.fixedUsables = [tillerUsable(this.raft)];
    if (this.slipway) this.fixedUsables.push(leverUsable(this.slipway, () => this.launch()));
    this.fixedUsables.push(...this.post.usables());
    this.usables = [...this.fixedUsables, ...this.rig.usables()];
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
      build: this.builder(),
      throwTarget: (from, v, own) => this.post.aim(from, v, own),
      mods: this.post.bearMods,
      overhead: (x, y, z, height, radius) => deckOverhead(this.river, x, y, z, height, radius),
      crates: { list: () => this.encounters.crateList(), open: (id) => this.encounters.open(id) },
    }, spot.x, spot.z, swimming, ashore);
    this.viewYaw = this.viewTarget();
    this.raftS = s0;
    this.tendAfloat();
    this.encounters.tend();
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
    this.post.choose(choiceOf(input));
    if (input.build) this.act(input.build);
    this.runScript();
    const weather = this.weather;
    weather.step(this.tick, this.raftS, this.post.hour);
    this.raft.water.apply(body, this.river);
    // The wind after the water, whose forces reset the body's: on the hull above the water, the packages, the bear and
    // the sails (Tailwind's boon makes them pull harder).
    deckLoads(this.cargo.packages, this.bearOnDeck(), loads);
    this.rig.loads(loads, weather.wind, this.post.sail);
    this.windage.apply(body, this.raft.water, weather.wind, loads);
    for (const l of this.loose) {
      l.water.apply(l.body, this.river);
      this.windage.apply(l.body, l.water, weather.wind, NO_LOADS);
      l.hold();
    }
    // At the oar the stick works it in the raft's own frame: right turns the raft right (the stern pushed left), up
    // rows ahead, down back-rows.
    this.raft.tiller.work(body, this.river, this.bear.atTiller, -input.mx, -input.my, this.post.oar);
    this.cargo.float(this.river, weather.wind);
    this.encounters.beforeStep();
    this.slipway?.step(this.raft, DT);
    this.post.beforeStep();
    this.rig.beforeStep();
    motionOf(body, this.before);
    this.world.step();
    this.tick++;
    // The bear right after the step, so its scene queries see the world the step left (bear/body.ts).
    this.bear.tick(input, pressed, released, this.viewYaw);
    this.takeDamage();
    // Masts and anchors gone with a cell that broke off, then the rig's own moves: a sail going up, a mast at a bridge.
    const gone = this.rig.sync();
    if (this.rig.afterStep() || gone) this.syncUsables();
    this.cargo.settle(this.river, this.before, this.tick, this.events);
    this.cargo.rainOn(weather.rain, this.tick, this.events);
    this.post.afterStep(this.raftS);
    this.encounters.afterStep();
    this.cullLoose();
    this.turnView();
    this.checkOutcome();
    if (!this.outcome) this.tendAfloat();
  }

  /** What rock did to the raft in the step just taken (raft/damage.ts), and the cells it broke. */
  private takeDamage(): void {
    this.knocks.length = 0;
    const contacts = this.raft.contacts;
    // Tar Pot: every cell keeps a share of what this step's knocks and strain would take.
    const scale = this.post.damage;
    const was = scale < 1 ? this.raft.hp.slice() : null;
    this.wear.read(this.world, contacts, this.before, this.raft.hp, this.knocks);
    if (was) {
      const hp = this.raft.hp;
      for (let s = 0; s < hp.length; s++) if (hp[s] < was[s]) hp[s] = was[s] - (was[s] - hp[s]) * scale;
      for (const k of this.knocks) k.damage *= scale;
    }
    let damage = 0, speed = 0;
    for (const k of this.knocks) {
      damage += k.damage;
      if (k.speed > speed) speed = k.speed;
    }
    // What a bumper took instead of its cell wears its tyre, which goes at 0 HP.
    for (const k of this.knocks) {
      if (k.contact < 0 || !(k.absorbed > 0)) continue;
      const gone = this.raft.absorb(contacts[k.contact].collider, k.absorbed);
      if (gone) this.events.push({ tick: this.tick, type: 'lost', piece: gone.kind, i: gone.i, j: gone.j, side: gone.side });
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
    const cells = broken.map((s) => ({ ...raft.cellOf(s), kind: raft.pieces[s] }));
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
    // Lucky Current: its own driftwood from where the raft was when the boon was picked on.
    if (!this.lucky && this.post.lucky && this.generated) {
      this.lucky = luckyDriftwood(this.generated);
      while (this.nextLucky < this.lucky.length && this.lucky[this.nextLucky].s <= this.raftS + DRIFTWOOD.ahead) this.nextLucky++;
    }
    while (this.lucky && this.nextLucky < this.lucky.length && this.lucky[this.nextLucky].s <= this.raftS + DRIFTWOOD.ahead) {
      const d = this.lucky[this.nextLucky++];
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
      const p = this.loose[k].body.translation();
      const dx = p.x - t.x, dz = p.z - t.z;
      if (!(dx * dx + dz * dz <= range)) this.dropLoose(k);
    }
    while (this.loose.length > LOOSE.most) this.dropLoose(0);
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

  /**
   * Where the view wants to face (rules/view.ts): along the chord from the centreline at the raft to the centreline
   * further down the river, further the faster the raft goes, so it leans into a bend before the raft is in it.
   */
  private viewTarget(): number {
    const t = this.deck();
    this.river.sample(t.x, t.z, sample, this.raft.water.segment);
    const v = this.raft.body.linvel();
    const reach = VIEW.reach + VIEW.reachPerSpeed * Math.sqrt(v.x * v.x + v.z * v.z);
    const a = this.river.centre(sample.s, chordFrom);
    const b = this.river.centre(sample.s + reach, chordTo);
    const dx = b.x - a.x, dz = b.z - a.z;
    // At the river's very end the chord is too short to point anywhere: the river's own heading there.
    return dx * dx + dz * dz > 1 ? yawOf(dx, dz) : this.river.heading(sample.s);
  }

  /** Turns the view toward its target through a critically damped spring, never faster than VIEW.maxTurn. */
  private turnView(): void {
    const err = wrapAngle(this.viewTarget() - this.viewYaw);
    const w = VIEW.turnRate;
    const cap = (VIEW.maxTurn * PI) / 180;
    this.viewYawVel += (w * w * err - 2 * w * this.viewYawVel) * DT;
    this.viewYawVel = Math.max(-cap, Math.min(cap, this.viewYawVel));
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
    if (sample.s >= this.finishS || this.post.arrived) return this.end('finished');
    const speed = Math.sqrt(v.x * v.x + v.z * v.z);
    // Held in the slipway, tied up at a dock or lying at anchor, it lies still on purpose; held in a whirlpool it goes
    // round until the river carries it on (or the bear rows it out), so none of them is stuck.
    const held = (this.slipway !== null && this.slipway.held) || this.post.held || this.rig.anchored ||
      this.river.whirlpools.some((wp) => {
        const dx = middle.x - wp.x, dz = middle.z - wp.z;
        return dx * dx + dz * dz < wp.reach * wp.reach;
      });
    this.slowTicks = speed < RUN.stuckSpeed && !held ? this.slowTicks + 1 : 0;
    // A place to play (the bear's yard) goes on for as long as it is played.
    if (this.endless) return;
    if (this.slowTicks >= ticksFor(RUN.stuckSeconds)) return this.end('stuck');
    if (this.tick >= ticksFor(RUN.maxSeconds)) return this.end('timeout');
  }

  private end(outcome: Outcome): void {
    this.outcome = outcome;
    this.events.push({ tick: this.tick, type: 'end', outcome });
    this.encounters.end(outcome);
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
          i: c.i, j: c.j, x: c.x, z: c.z, kind: c.kind, hp: share(this.raft.hp[this.raft.slot(c.i, c.j)], c.kind),
        })),
        ballast: this.raft.ballast.map((b) => ({ x: b.x, z: b.z, kg: b.kg })),
        nets: this.raft.nets.map((s) => this.raft.cellCentre(s)),
        fittings: this.raft.fittings.filter((f) => f.kind !== 'net').map((f) => ({
          kind: f.kind, ...poseOf(this.raft, f), hp: Math.max(0, Math.min(1, f.hp / fullHp(f.kind))), ...this.rig.snapshotOf(f),
        })),
      },
      ghost: this.ghost(),
      slipway: this.slipway ? this.slipway.snapshot() : null,
      blocks: this.blocks,
      cargo: this.cargo.draw(),
      chickens: this.cargo.chickens.draw(),
      loose: this.loose.map((l) => {
        const lt = l.body.translation(), lq = l.body.rotation();
        return {
          id: l.id,
          handle: l.body.handle,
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
      post: this.post.snapshot(),
      encounters: this.encounters.snapshot(),
      weather: this.weather.snapshot(),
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
        weakest: Math.min(...raft.hull.cells.map((c) => share(raft.hp[raft.slot(c.i, c.j)], c.kind))),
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
      build: this.observeBuild(),
      afloat: this.afloatNear(mx, mz),
      cargo: this.cargo.observe(),
      chickens: this.cargo.chickens.observe(),
      viewYaw: this.viewYaw,
      river: this.river,
      post: this.post.observe(),
      encounters: this.encounters.observe(),
      weather: this.weather.snapshot(),
      rig: this.rig.observe(),
      outcome: this.outcome,
    };
  }

  /** What the run came to (so far): deliveries, coins, stamps, and where on the river it ended (sim/post). */
  summary(): RunSummary {
    return this.post.summary({
      seed: this.seed, scenario: this.scenario, outcome: this.outcome, seconds: this.time, distance: this.raftS, finish: this.finishS,
      otters: this.encounters.carried,
    });
  }

  /** The bear's feet in the raft's frame while it rides the raft; null otherwise. */
  private bearOnDeck(): { x: number; z: number } | null {
    const b = this.bear?.body;
    if (!b || b.frame !== this.raft.body) return null;
    return { x: b.local.x, z: b.local.z };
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
    // What building and the slipway add, only where there is some, so runs without them hash as they always did.
    if (this.built > 0 || this.slipway) {
      const raft = this.raft;
      h.nums([this.built, this.nextScript, raft.i0, raft.j0, raft.cols, raft.rows, raft.fittings.length]);
      for (const f of raft.fittings) h.str(f.kind).str(f.side ?? '').nums([f.i, f.j, f.hp]);
      const t = raft.tiller.post;
      h.nums([t.x, t.z]);
      this.slipway?.hash(h);
    }
    this.rig.hash(h);
    this.cargo.hash(h);
    this.bear.hash(h);
    this.post.hash(h);
    if (this.encounters.any) this.encounters.hash(h);
    this.weather.hash(h);
    if (this.lucky) h.num(this.nextLucky);
    return h.nums(this.rng.state()).str(this.outcome ?? '').digest();
  }

  /**
   * Building (raft/build.ts, docs/ARCHITECTURE.md §4). The slot the bear would build `piece` into, standing at `at` and
   * facing `facing` on the deck (the raft's frame: x right, z toward the stern, a yaw of 0 facing the bow): the valid
   * slot in reach nearest where it looks, else the best refused one (valid false, with the reason), else null.
   */
  findSlot(piece: BuildPiece, at: { x: number; z: number }, facing: number): Slot | null {
    return findSlot(this.plan(), piece, at, facing);
  }

  /** What the building rules need to know: the raft's plan, and the jetty beside it while the slip holds it. */
  private plan(): RaftPlan {
    const plan = this.raft.plan();
    plan.jetty = this.slipway ? this.slipway.jettySide : null;
    return plan;
  }

  /** The raft as the building rules see it (raft/build.ts RaftPlan), for the build screen to find its pieces. */
  buildPlan(): RaftPlan {
    return this.plan();
  }

  /**
   * Whether a build from the build screen (InputFrame.build) would go through now, and the slot it names. First the
   * building rules (raft/build.ts: check to build a piece in, checkTakeOff to take one off), then the run's own: only
   * while the slip holds the raft, with a piece of that kind on the pile to build, room on the pile for one taken off,
   * and neither the bear nor anything aboard where a cell comes or goes. The page draws its ghost from this, and the
   * sim asks the same before it acts, so the two agree.
   */
  buildCheck(action: BuildAction): BuildVerdict {
    const { op, piece } = action;
    const ref = { i: action.i, j: action.j, side: action.side };
    const plan = this.plan();
    const slot = op === 'place' ? slotAt(plan, piece, ref) : takeSlot(plan, piece, ref);
    const no = (reason: BuildRefusal) => ({ slot, reason });
    if (!this.slipway?.held || this.outcome || this.disposed) return no('closed');
    if (slot.reason) return no(slot.reason);
    if (op === 'place') {
      // The tiller is the raft's own (Raft.place never takes a second).
      if (piece === 'tiller') return no('one tiller');
      if (this.pileIndex(piece) < 0) return no('none left');
      if (isFloatPiece(piece) && this.bearIn(ref.i, ref.j, true)) return no('bear');
      return { slot, reason: null };
    }
    if (isFloatPiece(piece)) {
      const { tiller } = checkTakeOff(plan, piece, ref);
      if (this.aboardOn(ref.i, ref.j) || (tiller && this.aboardOn(tiller.i, tiller.j))) return no('cargo');
      if (this.bearIn(ref.i, ref.j, false)) return no('bear');
    }
    if (piece === 'net' && this.raft.nettedOn(this.raft.slot(ref.i, ref.j)).length > 0) return no('cargo');
    if (this.slipway.pile.length >= SLIPWAY.pile.count) return no('pile full');
    return { slot, reason: null };
  }

  /**
   * A build from the build screen (InputFrame.build), if it may go through: a piece from the pile built in through
   * the same place() as the bear's paws (the pile's healthiest of its kind: 'take' then 'build', as by paw), or a
   * piece taken off and laid on the pile ('unbuild' then 'put'). A refusal changes nothing and says why ('refused').
   */
  private act(action: BuildAction): void {
    const { op, piece, i, j, side } = action;
    const { reason } = this.buildCheck(action);
    if (reason) {
      this.events.push({ tick: this.tick, type: 'refused', op, piece, i, j, side, why: reason });
      return;
    }
    if (op === 'place') {
      const got = this.takeFromPile(this.pileIndex(piece));
      if (got && !this.place(got.piece, got.hp, action)) this.putOnPile(got.piece, got.hp);
      return;
    }
    const hp = this.raft.takeOff(piece, { i, j, side });
    if (hp === null) return;
    // A mast or an anchor taken off leaves the rig.
    if (this.rig.sync()) this.syncUsables();
    this.events.push({ tick: this.tick, type: 'unbuild', piece, i, j, side, hp: round1(hp), cells: this.raft.hull.cells.length });
    this.putOnPile(piece, hp);
  }

  /** The pile's healthiest piece of this kind (the first laid there of the healthiest), or -1 with none. */
  private pileIndex(piece: BuildPiece): number {
    const pile = this.slipway?.pile ?? [];
    let best = -1;
    pile.forEach((p, k) => {
      if (p.piece === piece && (best < 0 || p.hp > pile[best].hp)) best = k;
    });
    return best;
  }

  /**
   * Whether the bear is where cell (i, j) comes or goes. A cell to be built (`building`): its feet below the deck (in
   * the water, or hanging from its edge) within its radius of the cell, where the cell would close round it. A cell to
   * be taken off: its feet on it.
   */
  private bearIn(i: number, j: number, building: boolean): boolean {
    const q = this.raft.body.rotation(), t = this.raft.body.translation();
    const feet = this.bear.body.feet;
    rotate({ x: -q.x, y: -q.y, z: -q.z, w: q.w }, feet.x - t.x, feet.y - t.y, feet.z - t.z, tmp);
    const below = tmp.y < -BUILD.belowDeck;
    if (below !== building) return false;
    const reach = CELL.size / 2 + (building ? BEAR.radius : 0);
    return Math.abs(tmp.x - (i - this.raft.ci) * CELL.size) < reach && Math.abs(tmp.z - (j - this.raft.cj) * CELL.size) < reach;
  }

  /** Whether a package aboard (held or loose) or a crate of ballast lies on cell (i, j), even partly. */
  private aboardOn(i: number, j: number): boolean {
    const raft = this.raft;
    const cx = (i - raft.ci) * CELL.size, cz = (j - raft.cj) * CELL.size;
    const over = (x: number, z: number, r: number) => Math.abs(x - cx) < CELL.size / 2 + r && Math.abs(z - cz) < CELL.size / 2 + r;
    const s = raft.slot(i, j);
    if (s >= 0 && raft.heldOn(s).length > 0) return true;
    if (raft.ballast.some((b) => over(b.x, b.z, BALLAST.size / 2))) return true;
    const q = raft.body.rotation(), t = raft.body.translation();
    for (const p of this.cargo.packages) {
      if (p.where !== 'aboard' || !p.collider) continue;
      const c = p.collider.translation();
      rotate({ x: -q.x, y: -q.y, z: -q.z, w: q.w }, c.x - t.x, c.y - t.y, c.z - t.z, tmp);
      if (over(tmp.x, tmp.z, Math.max(p.half.x, p.half.z))) return true;
    }
    return false;
  }

  /** A spot ashore (ScenarioStart.ashore) in the world: its point on the top there and the yaw it faces. */
  private ashoreAt(spot: { s: number; d: number; top: number; yaw: number }): { x: number; y: number; z: number; yaw: number } {
    const c = this.river.centre(spot.s);
    return { x: c.x - c.tz * spot.d, y: c.y + spot.top, z: c.z + c.tx * spot.d, yaw: this.river.heading(spot.s) + spot.yaw };
  }

  /**
   * The slot the bear would build `piece` into from where it stands and the way it faces now (findSlot from its feet,
   * in the raft's frame wherever it stands, the jetty too): where the ghost shows it.
   */
  private bearSlot(piece: BuildPiece): Slot | null {
    const q = this.raft.body.rotation(), t = this.raft.body.translation();
    const feet = this.bear.body.feet;
    rotate({ x: -q.x, y: -q.y, z: -q.z, w: q.w }, feet.x - t.x, feet.y - t.y, feet.z - t.z, tmp);
    return findSlot(this.plan(), piece, { x: tmp.x, z: tmp.z }, wrapAngle(this.bear.body.yaw - yawOfQuat(q)));
  }

  /**
   * What the bear's paws do with pieces (bear/bear.ts Builder). A piece in its paws has no body: taken up, it leaves
   * the pile or the river; built in, laid back or set down, it comes back as a cell, a pile piece or a loose piece.
   */
  private builder(): Builder {
    return {
      pile: () => (this.slipway ? this.slipway.lying() : []),
      takeFromPile: (spot) => {
        const k = this.slipway ? this.slipway.onSpot(spot) : -1;
        return k >= 0 ? this.takeFromPile(k) : null;
      },
      takeAfloat: (id) => this.takeAfloat(id),
      build: (piece) => {
        const slot = this.bearSlot(piece.piece);
        return slot !== null && slot.valid && this.place(piece.piece, piece.hp, slot) !== null;
      },
      putBack: (piece, bear) => this.slipway !== null && this.slipway.byPile(bear.body.feet.x, bear.body.feet.z) &&
        this.putOnPile(piece.piece, piece.hp),
      drop: (piece, at, yaw, v) => {
        if (!isFloatPiece(piece.piece) || this.outcome || this.disposed) return false;
        this.river.sample(at.x, at.z, sample);
        this.loose.push(Loose.setDown(this.world, this.looseIds++, piece.piece, piece.hp, at, yaw, v, sample.segment));
        this.events.push({ tick: this.tick, type: 'drop', piece: piece.piece, hp: round1(piece.hp) });
        return true;
      },
    };
  }

  /** For bots: the slip, the lever, the ghost and the raft's cells (observe.ts BuildObservation). */
  private observeBuild(): Observation['build'] {
    const held = this.slipway !== null && this.slipway.held;
    let lever: Observation['build']['lever'] = null;
    if (this.slipway && held) {
      const foot = this.slipway.leverFoot({ x: 0, y: 0, z: 0 });
      const q = this.raft.body.rotation(), t = this.raft.body.translation();
      rotate({ x: -q.x, y: -q.y, z: -q.z, w: q.w }, foot.x - t.x, foot.y - t.y, foot.z - t.z, tmp);
      lever = { x: foot.x, z: foot.z, rx: tmp.x, rz: tmp.z };
    }
    return {
      held,
      scripted: this.script.length > 0,
      lever,
      ghost: this.bear.item?.piece ? this.bearSlot(this.bear.item.piece.piece) : null,
      cells: this.raft.hull.cells.map((c) => ({ i: c.i, j: c.j, x: c.x, z: c.z, kind: c.kind })),
      jetty: this.slipway ? this.slipway.jettySide : null,
      pile: this.slipway ? this.slipway.lying().map((p) => ({ spot: p.spot, piece: p.piece, x: p.x, z: p.z })) : [],
    };
  }

  /**
   * Builds `piece`, with `hp` left, into the raft at `slot` (a Slot from findSlot will do), if it may go there. The
   * raft grows, keeps its pose and motion, and every cell keeps what rock has done to it. Returns the slot it went
   * into, or null, changing nothing, if it may not go there or the run is over.
   */
  place(piece: BuildPiece, hp: number, slot: SlotRef): Slot | null {
    if (this.outcome || this.disposed) return null;
    const ref = { i: slot.i, j: slot.j, side: slot.side };
    // The raft's own rules, and in the slip the jetty beside it.
    if (check(this.plan(), piece, ref).reason) return null;
    const placed = this.raft.place(piece, hp, ref);
    if (!placed) return null;
    if (placed.regrid) this.wear.regrid(placed.regrid, this.raft.pieces.length);
    this.built++;
    if (this.rig.sync()) this.syncUsables();
    this.events.push({
      tick: this.tick, type: 'build', piece, i: slot.i, j: slot.j, side: slot.side, hp: round1(hp), cells: this.raft.hull.cells.length,
    });
    return placed.slot;
  }

  /** The usables the bear reaches, after the rig's masts or anchors came or went. */
  private syncUsables(): void {
    this.usables.length = 0;
    this.usables.push(...this.fixedUsables, ...this.rig.usables());
  }

  /** Pulls the slipway's lever: the raft floats free. Returns false if it was not held in a slip. */
  launch(): boolean {
    if (!this.slipway || this.outcome || !this.slipway.launch(this.raft)) return false;
    this.events.push({ tick: this.tick, type: 'launch', cells: this.raft.hull.cells.length, mass: Math.round(this.raft.totalMass) });
    // The post office is behind it: the clock starts.
    this.post.launch();
    return true;
  }

  /** The slipway's lever, in the world, for whoever would pull it (within SLIPWAY.lever.reach); null without one. */
  lever(): { x: number; y: number; z: number } | null {
    return this.slipway ? this.slipway.lever : null;
  }

  /** The pieces on the slipway's pile, in order (empty without a slipway). */
  pile(): readonly Carried[] {
    return this.slipway ? this.slipway.pile.map((p) => ({ piece: p.piece, hp: p.hp })) : [];
  }

  /** Takes pile item `index` off the slipway's pile, into the bear's paws. Returns it, or null if there is none. */
  takeFromPile(index: number): Carried | null {
    const got = this.slipway?.take(index) ?? null;
    if (got) this.events.push({ tick: this.tick, type: 'take', from: 'pile', piece: got.piece, hp: round1(got.hp) });
    return got;
  }

  /** Lays a piece back on the slipway's pile. Returns false if there is no slipway or no room on its pile. */
  putOnPile(piece: BuildPiece, hp: number): boolean {
    const ok = this.slipway?.put(piece, hp) ?? false;
    if (ok) this.events.push({ tick: this.tick, type: 'put', piece, hp: round1(hp) });
    return ok;
  }

  /**
   * Takes loose piece `id` (driftwood, or a cell broken off) out of the river, into the bear's paws, worn as it is.
   * Only a single cell can be carried: returns null for a chunk, or for no such piece.
   */
  takeAfloat(id: number): Carried | null {
    const k = this.loose.findIndex((l) => l.id === id);
    if (k < 0 || this.loose[k].hull.cells.length !== 1) return null;
    const l = this.loose[k];
    const got = { piece: l.hull.cells[0].kind, hp: l.hp[0] };
    this.dropLoose(k);
    this.events.push({ tick: this.tick, type: 'take', from: l.from, piece: got.piece, hp: round1(got.hp) });
    return got;
  }

  /** The scenario's own building, at its times: a piece off the pile and into the raft, or the lever. */
  private runScript(): void {
    while (this.nextScript < this.script.length && ticksFor(this.script[this.nextScript].t) <= this.tick) {
      const step = this.script[this.nextScript++];
      if ('launch' in step) {
        this.launch();
        continue;
      }
      const k = this.slipway ? this.slipway.find(step.build) : -1;
      const got = k >= 0 ? this.takeFromPile(k) : null;
      if (!got) continue;
      const slot = { i: step.at[0], j: step.at[1], side: step.side ?? null };
      if (!this.place(got.piece, got.hp, slot)) this.putOnPile(got.piece, got.hp);
    }
  }

  /**
   * Where the piece in the bear's paws would go from its pose (green or red), else, for the dev ghost
   * (SimOptions.ghost), where that piece would snap held at the right edge of the bow row, facing out to the right.
   */
  private ghost(): Slot | null {
    const carried = this.bear.item?.piece;
    if (carried) return this.bearSlot(carried.piece);
    if (!this.ghostPiece) return null;
    let bow = this.raft.hull.cells[0];
    for (const c of this.raft.hull.cells) if (c.j < bow.j || (c.j === bow.j && c.i > bow.i)) bow = c;
    const at = { x: bow.x + CELL.size / 2 - GHOST_PROBE.inset, z: bow.z };
    return findSlot(this.plan(), this.ghostPiece, at, -PI / 2);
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
