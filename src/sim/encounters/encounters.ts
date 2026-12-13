// What the run meets on the way (docs/GAME-DESIGN.md §5, §7): treasure crates adrift, a stranded otter wanting a lift,
// a family of thieving otters, a toll bridge, a rival courier and a trader's raft. The sim owns one Encounters and
// steps it each tick after the post (sim/post); where everything is comes from the plan (place.ts), drawn from the
// seed or given by a scenario. The page and the renderer read it through the snapshot, bots through the observation.
// Numbers in rules/encounters.ts.
import type { Cargo } from '../cargo/cargo.ts';
import { hypot } from '../core/dmath.ts';
import type { EventLog } from '../core/events.ts';
import { quatOfYaw, yawOf } from '../core/frames.ts';
import type { Hasher } from '../core/hash.ts';
import type { Post, TraderStall } from '../post/post.ts';
import { RAPIER, type World } from '../physics/rapier.ts';
import type { Raft } from '../raft/raft.ts';
import { CRATES, RIVAL, TRADER } from '../rules/encounters.ts';
import { emptySample, type RiverField } from '../river/field.ts';
import type { GeneratedRiver } from '../river/generate.ts';
import { Crate } from './crates.ts';
import { deckToWorld, type OtterSnapshot, type OtterWorld, Rider, type RiderState, Thieves, type ThiefState } from './otters.ts';
import { type CrateSpot, type EncounterPlan, luckyCrates } from './place.ts';
import { type Leg, Rival, type RivalState } from './rival.ts';

/** What the sim lends the encounters each tick. */
export interface EncounterHost {
  readonly world: World;
  readonly river: RiverField;
  readonly raft: Raft;
  readonly cargo: Cargo;
  readonly events: EventLog;
  readonly post: Post;
  tick(): number;
  /** m along the river of the raft's middle. */
  raftS(): number;
  /** The bear's feet in the world, and in the raft's frame while it stands aboard (else null). */
  bearFeet(): { x: number; y: number; z: number };
  bearOnDeck(): { x: number; z: number } | null;
}

/** Something fixed in place that the renderer builds once: the otter's rock, the thieves' log, the booth, the trader's raft. */
export interface EncounterProp {
  kind: 'rock' | 'log' | 'booth' | 'trader';
  x: number;
  y: number;
  z: number;
  /** Which way it faces (the booth and the trader's raft: down the river; the rest across it). */
  yaw: number;
}

/** A bear who is not the player's: the rival on its raft, the trader on its own, the toll keeper by the booth. */
export interface NpcBear {
  kind: 'rival' | 'trader' | 'keeper';
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** What it is doing: standing, rowing (the rival under way), or waving (the raft has just come by). */
  act: 'stand' | 'row' | 'wave';
}

/** The encounters for the renderer and the page (Snapshot.encounters): plain data, safe to keep. */
export interface EncountersSnapshot {
  /** Fixed things: the same array every tick of a run. */
  props: readonly EncounterProp[];
  crates: { id: number; p: [number, number, number]; q: [number, number, number, number] }[];
  otters: OtterSnapshot[];
  bears: NpcBear[];
  /** The rival's raft, posed in the world, while there is one. */
  rival: { x: number; y: number; z: number; yaw: number } | null;
  /** The toll: its price, and whether it is paid. */
  toll: { price: number; paid: boolean } | null;
  /** The race's legs and who won each so far (landing -1: the harbour). */
  race: Leg[] | null;
}

/** The trader's raft as a bot sees it: placed like a dock (sim/post DockView), its post where a jetty's would be. */
export interface TraderView {
  s: number;
  side: -1 | 1;
  x: number;
  z: number;
  tx: number;
  tz: number;
  deckY: number;
  postX: number;
  postZ: number;
  /** m: the bank's distance from the centreline there, how far out from it the raft's outer edge is, and its length. */
  edge: number;
  reach: number;
  length: number;
}

/** For bots (Observation.encounters). */
export interface EncountersObservation {
  crates: { id: number; x: number; z: number; s: number; d: number; snagged: boolean }[];
  rider: { state: RiderState; x: number; z: number; s: number; d: number } | null;
  thief: { state: ThiefState; x: number; z: number; s: number } | null;
  toll: { s: number; price: number; paid: boolean } | null;
  rival: { state: RivalState; s: number; d: number; legs: Leg[] } | null;
  trader: TraderView | null;
  /** Round things in the water a line keeps off besides the river's own (river/lines.ts LineQuery.avoid). */
  avoid: { s: number; d: number; r: number }[];
}

const sample = emptySample();
const RIDER_ID = 0;
const THIEF_ID = 1;

export class Encounters {
  readonly plan: EncounterPlan;
  private readonly host: EncounterHost;
  private readonly crates: Crate[] = [];
  private crateIds = 0;
  private nextCrate = 0;
  /** Lucky Current's crates, once the boon is picked, and the next not yet afloat. */
  private lucky: CrateSpot[] | null = null;
  private nextLucky = 0;
  private readonly generated: GeneratedRiver | null;
  readonly rider: Rider | null;
  readonly thieves: Thieves | null;
  readonly rival: Rival | null;
  private tollPaid = false;
  private tollTick = -1;
  private readonly props: readonly EncounterProp[];
  private readonly trader: TraderView | null;
  private readonly otterWorld: OtterWorld;
  private readonly avoid: { s: number; d: number; r: number }[];
  /** Otters given a lift and paid. */
  carried = 0;

  constructor(host: EncounterHost, plan: EncounterPlan, generated: GeneratedRiver | null, start: { s: number; d: number }) {
    this.host = host;
    this.plan = plan;
    this.generated = generated;
    const river = host.river;
    this.otterWorld = {
      river, raft: host.raft, cargo: host.cargo, events: host.events, tick: () => host.tick(), launched: () => host.post.launched,
      raftS: () => host.raftS(), bearFeet: () => host.bearFeet(), bearOnDeck: () => host.bearOnDeck(),
    };
    this.rider = plan.rider ? new Rider(plan.rider, river) : null;
    this.thieves = plan.thieves ? new Thieves(plan.thieves, river) : null;
    // The trader's raft is anchored in the water: lines keep off it as off a rock.
    this.avoid = plan.trader ? [{ s: plan.trader.s, d: plan.trader.d, r: hypot(TRADER.half[0], TRADER.half[1]) }] : [];
    this.rival = plan.rival ? new Rival(plan.rival, river, host.post.sections, start, this.avoid) : null;
    if (this.rival) {
      const rival = this.rival;
      host.post.raceAt = (landing) => rival.winner(landing);
    }
    const props: EncounterProp[] = [];
    if (this.rider) {
      const r = this.rider;
      props.push({ kind: 'rock', x: r.plan.x, y: r.y - Rider.rock, z: r.plan.z, yaw: r.yaw });
    }
    if (this.thieves) {
      const t = this.thieves, f = t.family[1] ?? t.family[0];
      props.push({ kind: 'log', x: f.x, y: f.y - Thieves.bank, z: f.z, yaw: f.yaw });
    }
    if (plan.toll) {
      const s = plan.toll.s;
      river.sample(plan.toll.x, plan.toll.z, sample);
      props.push({ kind: 'booth', x: plan.toll.x, y: river.centre(s).y, z: plan.toll.z, yaw: river.heading(s) });
    }
    this.trader = null;
    if (plan.trader) {
      const t = plan.trader;
      const c = river.centre(t.s);
      river.sample(t.x, t.z, sample);
      const yaw = river.heading(t.s);
      const [hx, hz] = TRADER.half;
      // Anchored: a fixed block in the water, from under the surface to its deck, as a jetty is (physics/banks.ts).
      const top = sample.surfaceY + TRADER.above, bottom = sample.surfaceY - TRADER.below;
      host.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, (top - bottom) / 2, hz)
        .setTranslation(t.x, (top + bottom) / 2, t.z)
        .setRotation(quatOfYaw(yaw))
        .setFriction(0.5)
        .setRestitution(0.1));
      // Its post at the downstream corner on the river's side, where a jetty's would be.
      const along = hz - 0.3, out = -t.side * (hx - 0.1);
      const postX = t.x + c.tx * along - c.tz * out, postZ = t.z + c.tz * along + c.tx * out;
      this.trader = {
        s: t.s, side: t.side, x: t.x, z: t.z, tx: c.tx, tz: c.tz, deckY: top, postX, postZ,
        edge: river.halfWidth(t.s), reach: TRADER.fromBank + hx, length: 2 * hz,
      };
      props.push({ kind: 'trader', x: t.x, y: sample.surfaceY, z: t.z, yaw });
      const stall: TraderStall = { postX, postZ, deckY: top, goods: t.goods };
      host.post.setTrader(stall);
    }
    this.props = Object.freeze(props);
  }

  /** Whether the run has anything to meet at all. */
  get any(): boolean {
    const p = this.plan;
    return p.crates.length > 0 || p.rider !== null || p.thieves !== null || p.toll !== null || p.rival !== null || p.trader !== null;
  }

  /** Before the physics step: the water on every crate. */
  beforeStep(): void {
    for (const c of this.crates) c.float(this.host.river);
  }

  /** After the step and the post's: crates set afloat and let go, the otters, the toll and the race. */
  afterStep(): void {
    const host = this.host, post = host.post, tick = host.tick();
    this.tend();
    const rider = this.rider;
    if (rider) {
      rider.step(this.otterWorld);
      // Tied up at a trading post or the harbour: it hops ashore and pays.
      if (rider.aboard() && post.moored >= 0) {
        const dock = host.river.docks[post.moored];
        if (dock.kind !== 'dock') this.payRider(dock.x, dock.deckY, dock.z);
      }
    }
    this.thieves?.step(this.otterWorld);
    const toll = this.plan.toll;
    if (toll && !this.tollPaid && post.launched && host.raftS() >= toll.s) {
      this.tollPaid = true;
      this.tollTick = tick;
      const paid = post.charge(toll.price);
      host.events.push({ tick, type: 'toll', price: toll.price, paid, coins: post.coins });
    }
    if (this.rival) {
      for (const leg of this.rival.step(host.river, host.raftS(), post.launched, tick, host.events)) {
        post.gain(RIVAL.bonus);
        host.events.push({ tick, type: 'raceBonus', landing: leg.landing, coins: RIVAL.bonus });
      }
    }
  }

  /** The run has ended: an otter riding to the harbour pays as it gets there; any other way, it swims off unpaid. */
  end(outcome: string): void {
    const rider = this.rider;
    if (!rider || !rider.aboard()) return;
    if (outcome === 'finished') this.payRider(rider.x, rider.y, rider.z);
    else rider.fallIn(this.otterWorld, 'the run ended');
  }

  private payRider(x: number, y: number, z: number): void {
    const fare = this.rider!.pay(x, y, z);
    if (fare <= 0) return;
    this.carried++;
    this.host.post.gain(fare);
    this.host.events.push({ tick: this.host.tick(), type: 'otter', what: 'paid', coins: fare });
  }

  /** The crates the bear might take (BearWorld.crates): where each floats, and its half width. */
  crateList(): { id: number; x: number; y: number; z: number; half: number; handle: number }[] {
    return this.crates.map((c) => {
      const t = c.body.translation();
      return { id: c.id, x: t.x, y: t.y, z: t.z, half: Crate.half, handle: c.body.handle };
    });
  }

  /** The bear takes crate `id` from the water: it opens, and its coins go to the purse. */
  open(id: number): boolean {
    const k = this.crates.findIndex((c) => c.id === id);
    if (k < 0) return false;
    const c = this.crates[k];
    this.host.world.removeRigidBody(c.body);
    this.crates.splice(k, 1);
    this.host.post.gain(c.coins);
    this.host.events.push({ tick: this.host.tick(), type: 'crate', id, coins: c.coins, purse: this.host.post.coins });
    return true;
  }

  /**
   * Sets crates afloat as the raft draws near (CRATES.ahead), frees one the raft comes within CRATES.release of, and
   * lets one go that drifted out of range. The sim calls it once as the run is built; afterStep, each tick.
   */
  tend(): void {
    const host = this.host, raft = host.raft;
    const raftS = host.raftS();
    const mid = deckToWorld(raft, raft.centre.x, 0, raft.centre.z);
    const mx = mid.x, mz = mid.z;
    const afloat = (list: readonly CrateSpot[], next: number): number => {
      while (next < list.length && list[next].s <= raftS + CRATES.ahead) {
        const spot = list[next++];
        if (spot.s < raftS - CRATES.release) continue;
        const near = hypot(spot.x - mx, spot.z - mz) < CRATES.release;
        this.crates.push(new Crate(host.world, this.crateIds++, spot, host.river, !near));
      }
      return next;
    };
    this.nextCrate = afloat(this.plan.crates, this.nextCrate);
    // Lucky Current: its own crates from where the raft is when the boon is picked on.
    if (!this.lucky && host.post.lucky && this.generated) {
      this.lucky = luckyCrates(this.generated, this.plan);
      while (this.nextLucky < this.lucky.length && this.lucky[this.nextLucky].s <= raftS + CRATES.ahead) this.nextLucky++;
    }
    if (this.lucky) this.nextLucky = afloat(this.lucky, this.nextLucky);
    for (let k = this.crates.length - 1; k >= 0; k--) {
      const c = this.crates[k];
      const t = c.body.translation();
      const far = hypot(t.x - mx, t.z - mz);
      if (c.snag && far < CRATES.release) c.snag = null;
      if (!(far <= CRATES.range)) {
        host.world.removeRigidBody(c.body);
        this.crates.splice(k, 1);
      }
    }
  }

  snapshot(): EncountersSnapshot {
    const otters: OtterSnapshot[] = [];
    const r = this.rider?.snapshot(RIDER_ID);
    if (r) otters.push(r);
    if (this.thieves) otters.push(...this.thieves.snapshot(THIEF_ID));
    const bears: NpcBear[] = [];
    const tick = this.host.tick();
    const toll = this.plan.toll;
    if (toll) {
      const waving = this.tollPaid && tick - this.tollTick < 150;
      bears.push({ kind: 'keeper', x: toll.x, y: this.props.find((p) => p.kind === 'booth')!.y, z: toll.z, yaw: this.facing(toll.x, toll.z), act: waving ? 'wave' : 'stand' });
    }
    if (this.trader) {
      const t = this.trader;
      const mid = deckToWorld(this.host.raft, this.host.raft.centre.x, 0, this.host.raft.centre.z);
      const near = hypot(mid.x - t.x, mid.z - t.z) < 14 && !this.host.post.atTrader;
      // Standing on the river half of the deck, by its post, watching the player's raft.
      const bx = t.x + t.tz * t.side * 0.5, bz = t.z - t.tx * t.side * 0.5;
      bears.push({ kind: 'trader', x: bx, y: t.deckY, z: bz, yaw: this.facing(bx, bz), act: near ? 'wave' : 'stand' });
    }
    let rival: EncountersSnapshot['rival'] = null;
    if (this.rival) {
      const rv = this.rival;
      rival = { x: rv.x, y: rv.y, z: rv.z, yaw: rv.yaw };
      bears.push({ kind: 'rival', x: rv.x, y: rv.y + RIVAL_DECK, z: rv.z, yaw: rv.yaw, act: rv.state === 'racing' ? 'row' : 'stand' });
    }
    return {
      props: this.props,
      crates: this.crates.map((c) => {
        const t = c.body.translation(), q = c.body.rotation();
        return { id: c.id, p: [t.x, t.y, t.z], q: [q.x, q.y, q.z, q.w] };
      }),
      otters,
      bears,
      rival,
      toll: toll ? { price: toll.price, paid: this.tollPaid } : null,
      race: this.rival ? this.rival.legs.map((l) => ({ ...l })) : null,
    };
  }

  observe(): EncountersObservation {
    const river = this.host.river;
    const where = (x: number, z: number) => river.sample(x, z, sample);
    const rider = this.rider;
    const thieves = this.thieves;
    return {
      crates: this.crates.map((c) => {
        const t = c.body.translation();
        const at = where(t.x, t.z);
        return { id: c.id, x: t.x, z: t.z, s: at.s, d: at.d, snagged: c.snag !== null };
      }),
      rider: rider ? { state: rider.state, x: rider.x, z: rider.z, ...sd(where(rider.x, rider.z)) } : null,
      thief: thieves ? { state: thieves.state, x: thieves.x, z: thieves.z, s: where(thieves.x, thieves.z).s } : null,
      toll: this.plan.toll ? { s: this.plan.toll.s, price: this.plan.toll.price, paid: this.tollPaid } : null,
      rival: this.rival ? { state: this.rival.state, s: this.rival.s, d: this.rival.d, legs: this.rival.legs.map((l) => ({ ...l })) } : null,
      trader: this.trader ? { ...this.trader } : null,
      avoid: this.avoid.map((a) => ({ ...a })),
    };
  }

  hash(h: Hasher): void {
    h.nums([this.crateIds, this.nextCrate, this.crates.length, this.nextLucky, this.lucky ? 1 : 0, this.tollPaid ? 1 : 0, this.tollTick, this.carried]);
    for (const c of this.crates) c.hash(h);
    this.rider?.hash(h);
    this.thieves?.hash(h);
    this.rival?.hash(h);
  }

  /** The yaw from (x, z) facing the raft's middle. */
  private facing(x: number, z: number): number {
    const raft = this.host.raft;
    const mid = deckToWorld(raft, raft.centre.x, 0, raft.centre.z);
    const dx = mid.x - x, dz = mid.z - z;
    return dx * dx + dz * dz > 1e-6 ? yawOf(dx, dz) : 0;
  }
}

/** m the rival's deck stands above the water. */
const RIVAL_DECK = 0.25;

function sd(at: { s: number; d: number }): { s: number; d: number } {
  return { s: at.s, d: at.d };
}
