// The run's loop (docs/GAME-DESIGN.md §2, §6, §7): where the run is (its phase), the clock, coins, contracts and
// their packages, delivering into baskets and onto docks, mooring, and the boards the bear picks from: contracts at
// the post office; the shop, a boon and more contracts at each landing's trading post. The sim owns one and calls it
// each tick; picks arrive as InputFrame.choice (input.ts CHOICE), so a replay makes them again. Numbers in rules/post.ts.
import type { BearMods } from '../bear/bear.ts';
import type { Usable } from '../bear/usables.ts';
import { type Cargo, type Package, reachUp } from '../cargo/cargo.ts';
import { wrapAngle } from '../core/dmath.ts';
import type { EventLog } from '../core/events.ts';
import { yawOfQuat } from '../core/frames.ts';
import type { Hasher } from '../core/hash.ts';
import { Rng } from '../core/rng.ts';
import { DT } from '../core/time.ts';
import { CHOICE } from '../input.ts';
import type { SlotRef } from '../raft/build.ts';
import type { Raft } from '../raft/raft.ts';
import { CARRY } from '../rules/bear.ts';
import { LIVE, PACKAGES, type PackageKind } from '../rules/cargo.ts';
import { TRADER } from '../rules/encounters.ts';
import { type BuildPiece, fullHp, PIECES } from '../rules/pieces.ts';
import {
  BOON, BOON_CHOICES, BOONS, type BoonId, CLOCK, COINS, CONTRACTS, DELIVERY, EXPRESS, MOORING, PERISHABLE, PURSE,
} from '../rules/post.ts';
import type { Dock, RiverField } from '../river/field.ts';
import type { GeneratedRiver } from '../river/generate.ts';
import { aimAtBasket } from './aim.ts';
import { type Contract, contract, deckSpot, offerContracts, recipients, takesPost } from './contracts.ts';
import { officeEnd, runSections, type Section, sectionAt } from './map.ts';
import { bestSlot, type ShopItem, stockShop } from './shop.ts';
import { postcardsFor, type RunSummary, stampsFor } from './stamps.ts';

export type Phase = 'office' | 'stretch' | 'landing' | 'harbour';
/**
 * The board open for picks: the post office's contracts, a landing's counter (shop, boons, contracts), or the
 * trader's raft (sim/encounters): a swap for the most battered cell, and a piece or two cheaper than a shop's.
 */
export type Board = 'contracts' | 'landing' | 'trader';

/** What the sim does for the post: build a piece into the raft (Sim.place), and where the bear stands on the deck. */
export interface PostHost {
  readonly river: RiverField;
  readonly raft: Raft;
  readonly cargo: Cargo;
  readonly events: EventLog;
  tick(): number;
  build(piece: BuildPiece, hp: number, slot: SlotRef): boolean;
  /** The bear's feet in the raft's frame while it is aboard; null otherwise. */
  bearOnDeck(): { x: number; z: number } | null;
}

/** A scenario's start for the run's loop: coins, contracts already taken (their packages on the deck), boons held. */
export interface PostStart {
  coins?: number;
  /**
   * Each for the dock the scenario starts beside ('near'), or the n-th dock that takes post; its package on the deck,
   * where the post puts a taken one or `at` (raft frame, dropped from `above` m). Express ones are due by the end of
   * the stretch the raft starts in (or the next, from a landing); `item` picks what the package is.
   */
  contracts?: readonly {
    kind: PackageKind;
    dock: 'near' | number;
    express?: boolean;
    item?: number;
    at?: { x: number; z: number; above?: number };
  }[];
  boons?: readonly BoonId[];
}

export interface PostOptions {
  seed: number;
  generated: GeneratedRiver | null;
  /** The run starts at the post office, the raft in its slipway or afloat in its pool: the clock waits for the launch. */
  atOffice: boolean;
  /** A slipway holds the raft: its lever is the launch. Without one, leaving the pool is. */
  slipway: boolean;
  unlocks: ReadonlySet<string>;
  start?: PostStart;
  /** The dock a scenario starts beside, for its contracts' 'near'. */
  near?: number;
  /** m along the river where the raft starts. */
  startS: number;
  /** Where the bear starts on the deck (raft frame), kept clear of the scenario's packages. */
  bear?: { x: number; z: number; swimming?: boolean };
}

/** A boon as the page shows it. */
export interface BoonView {
  id: BoonId;
  name: string;
  line: string;
}

/** What the open board offers. */
export interface Offers {
  board: Board;
  /** Contracts on offer here, taken or not; how many more may be taken. */
  contracts: Contract[];
  take: number;
  /** A landing's: the shop's stock, the boons to pick from and the one picked (null until then). */
  shop: ShopItem[] | null;
  boons: BoonView[] | null;
  boonPicked: BoonId | null;
  /** At a landing raced to by a rival courier (sim/encounters): who got there first; else null. */
  race: 'you' | 'rival' | null;
}

/** The run's loop for the renderer and the page (Snapshot.post). */
export interface PostSnapshot {
  phase: Phase;
  /** The stretch or landing it is in (0 for the first). */
  leg: number;
  /** The clock (h): CLOCK.start until the launch. */
  hour: number;
  launched: boolean;
  coins: number;
  board: Board | null;
  offers: Offers | null;
  /** The contracts taken: on their way, delivered or failed. */
  contracts: Contract[];
  boons: BoonView[];
  /** The dock the raft is tied up at (its id), or -1. */
  moored: number;
  /** Tied up at the trader's raft (sim/encounters), which is no dock. */
  trader: boolean;
}

/** The trader's raft as the post deals with it (sim/encounters): its mooring post, and what it sells besides the swap. */
export interface TraderStall {
  postX: number;
  postZ: number;
  deckY: number;
  goods: readonly { piece: BuildPiece; price: number }[];
}

/** A dock as a bot or the HUD sees it: where its post, basket and deck are, and who lives there. */
export interface DockView {
  id: number;
  kind: Dock['kind'];
  s: number;
  side: -1 | 1;
  recipient: string | null;
  x: number;
  z: number;
  tx: number;
  tz: number;
  deckY: number;
  postX: number;
  postZ: number;
  basketX: number;
  basketZ: number;
  reach: number;
  length: number;
  edge: number;
}

/** For bots and agents (Observation.post): the snapshot, every dock, and the run's sections. */
export interface PostObservation extends PostSnapshot {
  docks: DockView[];
  sections: Section[];
  /** The raft's deck, for getting about it and stowing: its cells' middles and its cargo nets (raft frame). */
  deck: DeckView;
}

/** The deck as a bot sees it: where its cells are, and its nets with the room left under each. */
export interface DeckView {
  cells: { x: number; z: number }[];
  nets: { x: number; z: number; room: number }[];
}

/** A landing's trading post: what it offers, what is sold, the boon picked. */
interface Desk {
  landing: number;
  contracts: number[];
  shop: ShopItem[];
  boons: BoonId[];
  boonPicked: BoonId | null;
}

const PHASES: readonly Phase[] = ['office', 'stretch', 'landing', 'harbour'];
const BOARDS: readonly (Board | null)[] = [null, 'contracts', 'landing', 'trader'];
const STATES = ['offered', 'taken', 'delivered', 'failed'] as const;

export class Post {
  readonly sections: Section[];
  readonly bearMods: BearMods = { reach: 1, throwRange: 1, speed: 1, heavy: CARRY.heavySpeed };
  phase: Phase;
  leg = 0;
  launched: boolean;
  launchTick = -1;
  coins: number;
  /** Coins paid by deliveries; found on the way (crates, fares, race bonuses: sim/encounters); spent at shops and tolls. */
  earned = 0;
  found = 0;
  spent = 0;
  /** Every contract offered so far, taken or not, by id. */
  readonly contracts: Contract[] = [];
  board: Board | null = null;
  readonly boons: BoonId[] = [];
  /** The dock tied up at, or -1, and where the line holds the raft: its centre of mass and yaw then. */
  moored = -1;
  private hold = { x: 0, z: 0, yaw: 0 };
  /** Moored at the harbour with nothing left for it: the run has arrived. */
  arrived = false;
  /** Tied up at the trader's raft (sim/encounters) rather than a dock. */
  atTrader = false;
  /** Whether a rival courier (sim/encounters) reached landing `landing` first, and who did; null without one. */
  raceAt: ((landing: number) => 'you' | 'rival' | null) | null = null;
  /** The most stretches whose end the raft has passed, and baskets hit; deliveries made with Postmark held. */
  passed = 0;
  basketThrows = 0;
  postmarks = 0;
  private readonly host: PostHost;
  private readonly seed: number;
  private readonly slipway: boolean;
  private readonly unlocks: ReadonlySet<string>;
  private readonly docks: readonly Dock[];
  private readonly names: (string | null)[];
  private readonly stretches: number;
  private readonly officeOffers: number[] = [];
  private readonly desks: Desk[] = [];
  private desk: Desk | null = null;
  /** The stretch whose start was last seen, so Beaver Pal mends once per stretch. */
  private lastStretch = 0;
  /** The trader's raft, if the run has one: its stall, its goods, and its swap (one a run) while its board is open. */
  private stall: TraderStall | null = null;
  private traderGoods: ShopItem[] = [];
  private swap: ShopItem | null = null;
  private swapped = false;
  /** m along the river of the raft's middle, as of the last step. */
  private raftAt = 0;
  /** While the run is set up, where the bear will stand on the deck. */
  private bearAt: { x: number; z: number } | null = null;

  constructor(host: PostHost, o: PostOptions) {
    this.host = host;
    this.seed = o.seed;
    this.slipway = o.slipway;
    this.unlocks = o.unlocks;
    this.docks = host.river.docks;
    this.sections = runSections(o.generated, host.river.length);
    this.stretches = o.generated ? o.generated.stretches.length : 1;
    this.names = recipients(new Rng(o.seed, 'post:recipients'), this.docks);
    this.launched = !o.atOffice;
    this.launchTick = this.launched ? 0 : -1;
    this.phase = this.launched ? 'stretch' : 'office';
    this.coins = o.start?.coins ?? COINS.start + (this.unlocks.has('purse') ? PURSE : 0);
    for (const id of o.start?.boons ?? []) this.grant(id);
    if (o.atOffice) {
      const count = CONTRACTS.office + (this.unlocks.has('board') ? 1 : 0);
      const offers = offerContracts(new Rng(o.seed, 'post:board:office'), this.docks, this.names, 0, 0, this.stretches, count, 0, 0,
        this.stretchEnd(0));
      for (const c of offers) {
        c.worth = Math.round(this.worthOf(c));
        this.contracts.push(c);
        this.officeOffers.push(c.id);
      }
      if (offers.length) this.board = 'contracts';
    }
    // A scenario's contracts, taken already, their packages on the deck (the bear is not aboard yet: keep its spot clear).
    this.bearAt = o.bear && !o.bear.swimming ? { x: o.bear.x, z: o.bear.z } : null;
    const open = this.docks.filter(takesPost);
    for (const sc of o.start?.contracts ?? []) {
      const dock = sc.dock === 'near' ? this.docks[o.near ?? -1] : open[sc.dock];
      if (!dock) continue;
      const express = sc.express === true;
      const pay = Math.round(PACKAGES[sc.kind].pay * (express ? EXPRESS.pay : 1));
      const due = express ? this.sections.find((x) => x.kind === 'stretch' && x.s1 > o.startS)?.s1 ?? host.river.length : -1;
      const c = contract(this.contracts.length, sc.kind, dock, this.names, pay, 0, sc.item ?? 0, express, due);
      c.worth = Math.round(this.worthOf(c));
      this.contracts.push(c);
      this.take(c, sc.at ?? null);
    }
    this.bearAt = null;
    this.raftAt = o.startS;
    this.updatePhase(o.startS);
  }

  /** The clock (h): CLOCK.start at the launch, standing still before it. */
  get hour(): number {
    return this.launched ? CLOCK.start + ((this.host.tick() - this.launchTick) * DT) / CLOCK.hour : CLOCK.start;
  }

  /** Held by its line at a dock or the trader's raft: the stuck rule spares it. */
  get held(): boolean {
    return this.moored >= 0 || this.atTrader;
  }

  /** The trader's raft on this run (sim/encounters): its post takes a line as a dock's does, and opens its board. */
  setTrader(stall: TraderStall): void {
    this.stall = stall;
    this.traderGoods = stall.goods.map((g) => ({ piece: g.piece, price: g.price, sold: false }));
  }

  /** Coins found on the way (a crate, an otter's fare, a race won): into the purse. */
  gain(coins: number): void {
    this.coins += coins;
    this.found += coins;
  }

  /** A charge (a toll): what the purse holds of `price` goes. Returns what was paid. */
  charge(price: number): number {
    const paid = Math.max(0, Math.min(price, this.coins));
    this.coins -= paid;
    this.spent += paid;
    return paid;
  }

  /** Tar Pot: the share of a knock's damage a piece takes. */
  get damage(): number {
    return this.boons.includes('tar') ? BOON.damage : 1;
  }

  /** Tailwind: how much harder the sails pull. */
  get sail(): number {
    return this.boons.includes('tailwind') ? BOON.sail : 1;
  }

  /** Lucky Current: more driftwood ahead (the sim sets it afloat). */
  get lucky(): boolean {
    return this.boons.includes('lucky');
  }

  /** Steady Oar: the oar's push, as a factor (raft/tiller.ts). */
  get oar(): number {
    return this.boons.includes('oar') ? BOON.oar : 1;
  }

  /** Contracts the bear may carry at once: CONTRACTS.most, more with Deep Pockets. */
  get most(): number {
    return CONTRACTS.most + (this.boons.includes('pockets') ? BOON.pockets : 0);
  }

  /** Quick Knots: how much further a line reaches. */
  private get knots(): number {
    return this.boons.includes('knots') ? BOON.knots : 1;
  }

  /** The raft has left the post office: the slipway's lever was pulled (Sim.launch), or it drifted out of the pool. */
  launch(): void {
    if (this.launched) return;
    this.launched = true;
    this.launchTick = this.host.tick();
    if (this.board === 'contracts') this.setBoard(null);
    this.updatePhase(this.raftAt);
  }

  /** The tick's pick on the open board (InputFrame.choice); anything else is ignored. */
  choose(code: number): void {
    if (code === CHOICE.NONE || this.board === null) return;
    if (code === CHOICE.DONE) return this.setBoard(null);
    const span = CHOICE.SPAN;
    const kind = code - (code % span), index = code % span;
    if (this.board === 'contracts') {
      if (kind !== CHOICE.CONTRACT || index >= this.officeOffers.length) return;
      const c = this.contracts[this.officeOffers[index]];
      if (c.state === 'offered') this.take(c);
      else if (c.state === 'taken') this.putBack(c);
      return;
    }
    if (this.board === 'trader') {
      const items = this.traderItems();
      if (kind !== CHOICE.SHOP || index >= items.length) return;
      const item = items[index];
      if (item.swap) this.doSwap(item);
      else this.buy(item, 'trader');
      return;
    }
    const desk = this.desk;
    if (!desk) return;
    if (kind === CHOICE.CONTRACT && index < desk.contracts.length) {
      const c = this.contracts[desk.contracts[index]];
      if (c.state === 'offered') this.take(c);
    } else if (kind === CHOICE.SHOP && index < desk.shop.length) {
      this.buy(desk.shop[index]);
    } else if (kind === CHOICE.BOON && index < desk.boons.length && desk.boonPicked === null) {
      desk.boonPicked = desk.boons[index];
      this.grant(desk.boonPicked);
      this.event({ type: 'boon', boon: desk.boonPicked, landing: desk.landing });
    }
  }

  /** Before the physics step: a moored raft's line pulls it back to where it was tied up. */
  beforeStep(): void {
    if (this.moored < 0 && !this.atTrader) return;
    const b = this.host.raft.body;
    const m = b.mass(), c = b.worldCom(), v = b.linvel(), w = b.angvel();
    const k = MOORING.stiffness, kt = MOORING.turn;
    b.addForce({ x: m * (-k * k * (c.x - this.hold.x) - 2 * k * v.x), y: 0, z: m * (-k * k * (c.z - this.hold.z) - 2 * k * v.z) }, true);
    // A flat raft turns about its deck's normal with its largest principal inertia.
    const p = b.principalInertia();
    const inertia = Math.max(p.x, p.y, p.z);
    const err = wrapAngle(yawOfQuat(b.rotation()) - this.hold.yaw);
    b.addTorque({ x: 0, y: inertia * (-kt * kt * err - 2 * kt * w.y), z: 0 }, true);
  }

  /** After the step and the cargo's settling: the launch from the pool, the phase, and what was delivered or lost. */
  afterStep(raftS: number): void {
    this.raftAt = raftS;
    if (!this.launched && !this.slipway && raftS >= officeEnd(this.sections)) this.launch();
    this.updatePhase(raftS);
    this.spoil();
    this.deliver();
    if (this.moored >= 0 && this.docks[this.moored].kind === 'harbour' && !this.owed(this.moored)) this.arrived = true;
  }

  /** The mooring post of every dock, and of the trader's raft, for Use. */
  usables(): Usable[] {
    const knots = () => this.knots;
    const list: Usable[] = this.docks.map((d) => ({
      name: 'mooring',
      body: () => null,
      point: (out) => {
        out.x = d.postX;
        out.y = d.deckY;
        out.z = d.postZ;
        return out;
      },
      // Quick Knots throws the line further: read each time, as the boon may come at any landing.
      get reach() {
        return MOORING.reach * knots();
      },
      station: false,
      act: () => this.toggleMooring(d.id),
      ready: () => this.moored === d.id || (this.moored < 0 && !this.atTrader && this.raftNear(d.postX, d.postZ)),
    }));
    const t = this.stall;
    if (t) {
      list.push({
        name: 'mooring',
        body: () => null,
        point: (out) => {
          out.x = t.postX;
          out.y = t.deckY;
          out.z = t.postZ;
          return out;
        },
        get reach() {
          return MOORING.reach * knots();
        },
        station: false,
        act: () => this.toggleTrader(),
        ready: () => this.atTrader || (this.moored < 0 && this.raftNear(t.postX, t.postZ)),
      });
    }
    return list;
  }

  /** BearWorld.throwTarget: a throw bent into a basket in reach, or null. */
  aim(from: { x: number; y: number; z: number }, v: { x: number; y: number; z: number }, own: { x: number; y: number; z: number }) {
    return aimAtBasket(from, v, own, this.docks, this.bearMods.throwRange, this.boons.includes('eagle') ? BOON.snap : 1);
  }

  snapshot(): PostSnapshot {
    return {
      phase: this.phase,
      leg: this.leg,
      hour: this.hour,
      launched: this.launched,
      coins: this.coins,
      board: this.board,
      offers: this.offers(),
      contracts: this.contracts.filter((c) => c.state !== 'offered').map((c) => ({ ...c })),
      boons: this.boons.map(boonView),
      moored: this.moored,
      trader: this.atTrader,
    };
  }

  observe(): PostObservation {
    return {
      ...this.snapshot(),
      docks: this.docks.map((d) => ({
        id: d.id, kind: d.kind, s: d.s, side: d.side, recipient: this.names[d.id], x: d.x, z: d.z, tx: d.tx, tz: d.tz,
        deckY: d.deckY, postX: d.postX, postZ: d.postZ, basketX: d.basketX, basketZ: d.basketZ, reach: d.reach,
        length: d.length, edge: d.edge,
      })),
      sections: this.sections.map((s) => ({ ...s })),
      deck: this.deckView(),
    };
  }

  private deckView(): DeckView {
    const raft = this.host.raft, holds = this.host.cargo.netHolds;
    return {
      cells: raft.hull.cells.map((c) => ({ x: c.x, z: c.z })),
      nets: raft.nets.map((s) => ({ ...raft.cellCentre(s), room: Math.max(0, holds - raft.nettedOn(s).length) })),
    };
  }

  /** What the run came to so far (the page shows it at the end): deliveries, coins, stamps, where it ended. */
  summary(meta: { seed: number; scenario: string; outcome: string | null; seconds: number; distance: number; finish: number; otters: number }): RunSummary {
    const taken = this.contracts.filter((c) => c.state !== 'offered');
    const deliveries = taken.filter((c) => c.state === 'delivered').map((c) => ({
      contract: c.id, kind: c.kind, item: c.item, express: c.express, recipient: c.recipient, how: c.how ?? 'dock',
      condition: c.condition, paid: c.paid, s: this.docks[c.dock].s,
    }));
    const failed = taken.filter((c) => c.state === 'failed').map((c) => ({
      contract: c.id, kind: c.kind, item: c.item, express: c.express, recipient: c.recipient, why: c.why ?? 'lost',
    }));
    const run = {
      seed: meta.seed, scenario: meta.scenario, outcome: meta.outcome, seconds: meta.seconds, hour: this.hour,
      distance: meta.distance, length: this.host.river.length, finish: meta.finish, stretches: this.stretches,
      stretchesPassed: this.passed, reachedHarbour: meta.outcome === 'finished', deliveries, failed,
      undelivered: taken.filter((c) => c.state === 'taken').length, pay: this.earned, found: this.found, coins: this.coins, spent: this.spent,
      basketThrows: this.basketThrows, otters: meta.otters, postmarks: this.postmarks, boons: this.boons.map((b) => boonView(b).name),
      strip: {
        sections: this.sections.map((s) => ({ ...s })),
        docks: this.docks.map((d) => ({
          s: d.s, kind: d.kind, side: d.side, recipient: this.names[d.id],
          delivered: deliveries.filter((x) => this.contracts[x.contract].dock === d.id).length,
        })),
        end: meta.distance,
      },
    };
    return { ...run, stamps: stampsFor(run), postcards: postcardsFor(run) };
  }

  hash(h: Hasher): void {
    h.nums([PHASES.indexOf(this.phase), this.leg, this.launched ? 1 : 0, this.launchTick, this.coins, this.earned, this.spent]);
    h.nums([BOARDS.indexOf(this.board), this.moored, this.hold.x, this.hold.z, this.hold.yaw, this.arrived ? 1 : 0]);
    h.nums([this.passed, this.basketThrows, this.lastStretch, this.contracts.length, this.boons.length, this.desks.length]);
    h.num(this.postmarks);
    for (const c of this.contracts) {
      h.nums([c.id, STATES.indexOf(c.state), c.pkg, c.paid, c.dock, c.pay, c.taken, c.item, c.express ? 1 : 0, c.due, c.fresh]);
    }
    for (const b of this.boons) h.str(b);
    for (const d of this.desks) {
      h.nums(d.shop.map((s) => (s.sold ? 1 : 0)));
      h.str(d.boonPicked ?? '');
    }
    // The trader's raft, only on a run that has one, so runs without one hash as they did.
    if (this.stall) {
      h.nums([this.atTrader ? 1 : 0, this.found, this.swapped ? 1 : 0, this.swap?.swap ? this.swap.swap.i * 1000 + this.swap.swap.j : -1]);
      h.nums(this.traderGoods.map((s) => (s.sold ? 1 : 0)));
    } else if (this.found) h.num(this.found);
  }

  // ---- Inside ----

  private event(e: Record<string, unknown>): void {
    this.host.events.push({ tick: this.host.tick(), type: e.type as string, ...e });
  }

  private setBoard(board: Board | null): void {
    if (board === this.board) return;
    this.board = board;
    if (board !== 'landing') this.desk = null;
    this.event({ type: 'board', board });
  }

  private offers(): Offers | null {
    if (this.board === 'contracts') {
      const taken = this.officeOffers.filter((id) => this.contracts[id].state === 'taken').length;
      return {
        board: 'contracts', contracts: this.officeOffers.map((id) => ({ ...this.contracts[id] })),
        take: Math.max(0, Math.min(CONTRACTS.take - taken, this.most - this.carrying())), shop: null, boons: null, boonPicked: null,
        race: null,
      };
    }
    if (this.board === 'landing' && this.desk) {
      const d = this.desk;
      return {
        board: 'landing', contracts: d.contracts.map((id) => ({ ...this.contracts[id] })), take: Math.max(0, this.most - this.carrying()),
        shop: d.shop.map((s) => ({ ...s })), boons: d.boons.map(boonView), boonPicked: d.boonPicked,
        race: this.raceAt ? this.raceAt(d.landing) : null,
      };
    }
    if (this.board === 'trader') {
      return { board: 'trader', contracts: [], take: 0, shop: this.traderItems().map((s) => ({ ...s })), boons: null, boonPicked: null, race: null };
    }
    return null;
  }

  /** The trader's board: the swap first (while there is one), then its goods. */
  private traderItems(): ShopItem[] {
    return this.swap ? [this.swap, ...this.traderGoods] : this.traderGoods;
  }

  /** Contracts taken and on their way. */
  private carrying(): number {
    let n = 0;
    for (const c of this.contracts) if (c.state === 'taken') n++;
    return n;
  }

  /** Takes contract `c`: its package goes on the deck, where deckSpot says or (a scenario's) `at`. */
  private take(c: Contract, at: { x: number; z: number; above?: number } | null = null): void {
    if (this.carrying() >= this.most) return this.refuse(c, 'carrying all it can');
    if (c.board === 0 && !this.launched && this.officeOffers.includes(c.id)) {
      const taken = this.officeOffers.filter((id) => this.contracts[id].state === 'taken').length;
      if (taken >= CONTRACTS.take) return this.refuse(c, `only ${CONTRACTS.take} from the post office`);
    }
    const cargo = this.host.cargo;
    const spot = at ? { ...at, net: false } : deckSpot(this.host.raft, cargo, this.bearAt ?? this.host.bearOnDeck(), cargo.netHolds);
    if (!spot) return this.refuse(c, 'no room on the deck');
    const raft = this.host.raft.body;
    const v = raft.linvel(), w = raft.angvel(), com = raft.worldCom();
    cargo.load([{ kind: c.kind, x: spot.x, z: spot.z, netted: spot.net, above: at?.above, item: c.item, express: c.express }], {
      cx: com.x, cy: com.y, cz: com.z, vx: v.x, vy: v.y, vz: v.z, wx: w.x, wy: w.y, wz: w.z,
    });
    c.pkg = cargo.packages[cargo.packages.length - 1].id;
    c.state = 'taken';
    c.taken = this.host.tick();
    c.fresh = 1;
    this.event({ type: 'contract', what: 'taken', id: c.id, kind: c.kind, dock: c.dock, recipient: c.recipient, pay: c.pay, pkg: c.pkg });
  }

  /** At the post office before the launch, a taken contract goes back on the board, its package off the deck. */
  private putBack(c: Contract): void {
    if (this.launched || c.board !== 0 || !this.host.cargo.remove(c.pkg)) return;
    this.event({ type: 'contract', what: 'returned', id: c.id, pkg: c.pkg });
    c.state = 'offered';
    c.pkg = -1;
    c.taken = -1;
  }

  private refuse(c: Contract, why: string): void {
    this.event({ type: 'contract', what: 'refused', id: c.id, why });
  }

  /** Buys `item` and builds it into the raft where it does most good; refused without the coins or a place. */
  private buy(item: ShopItem, from: 'shop' | 'trader' = 'shop'): void {
    if (item.sold) return;
    if (this.coins < item.price) return this.event({ type: 'bought', piece: item.piece, from, refused: 'not enough coins' });
    const slot = bestSlot(this.host.raft, this.host.cargo, item.piece);
    if (!slot || !this.host.build(item.piece, fullHp(item.piece), slot)) return this.event({ type: 'bought', piece: item.piece, from, refused: 'no room' });
    item.sold = true;
    this.coins -= item.price;
    this.spent += item.price;
    this.event({ type: 'bought', piece: item.piece, from, price: item.price, coins: this.coins });
  }

  /** The trader's swap: the battered cell made a fresh piece of its kind, for its price. Once a run. */
  private doSwap(item: ShopItem): void {
    const at = item.swap;
    if (!at || item.sold || this.swapped) return;
    if (this.coins < item.price) return this.event({ type: 'traded', piece: item.piece, refused: 'not enough coins' });
    const raft = this.host.raft;
    const cell = raft.hull.cells.find((c) => c.i === at.i && c.j === at.j && c.kind === item.piece);
    if (!cell) return this.event({ type: 'traded', piece: item.piece, refused: 'gone' });
    raft.hp[raft.slot(cell.i, cell.j)] = PIECES[cell.kind].hp;
    item.sold = true;
    this.swapped = true;
    this.coins -= item.price;
    this.spent += item.price;
    this.event({ type: 'traded', piece: item.piece, i: at.i, j: at.j, price: item.price, coins: this.coins });
  }

  /** A boon's effect from now on. */
  private grant(id: BoonId): void {
    if (this.boons.includes(id)) return;
    this.boons.push(id);
    if (id === 'sticky') this.bearMods.reach = BOON.reach;
    if (id === 'strong') this.bearMods.throwRange = BOON.throwRange;
    if (id === 'honey') this.bearMods.speed = BOON.speed;
    if (id === 'double') this.host.cargo.netHolds = BOON.netHolds;
    if (id === 'back') this.bearMods.heavy = BOON.heavySpeed;
    const mods = this.host.cargo.mods;
    if (id === 'feather') mods.jolt = BOON.jolt;
    if (id === 'wax') mods.dry = BOON.dry;
    if (id === 'hens') mods.calm = true;
    // Thrifty: what the shops have not sold yet is cheaper, at this landing and every one after.
    if (id === 'thrifty') {
      for (const d of this.desks) for (const item of d.shop) if (!item.sold) item.price = Math.round(item.price * BOON.prices);
      // The trader's raft sells as a shop does (sim/encounters), so its goods too; its swap is a set price.
      for (const item of this.traderGoods) if (!item.sold) item.price = Math.max(1, Math.round(item.price * BOON.prices));
    }
    if (id === 'lane') for (const c of this.contracts) c.worth = Math.round(this.worthOf(c));
  }

  private toggleMooring(id: number): void {
    const dock = this.docks[id];
    if (this.moored === id) {
      this.moored = -1;
      this.event({ type: 'castOff', dock: id, kind: dock.kind });
      if (this.board === 'landing') this.setBoard(null);
      return;
    }
    if (this.moored >= 0 || this.atTrader || !this.raftNear(dock.postX, dock.postZ)) return;
    const b = this.host.raft.body;
    const c = b.worldCom();
    this.moored = id;
    this.hold = { x: c.x, z: c.z, yaw: yawOfQuat(b.rotation()) };
    this.event({ type: 'moored', dock: id, kind: dock.kind });
    if (dock.kind === 'post') this.openDesk(dock);
  }

  /** Ties up at the trader's raft, or casts off from it: tied up, its board opens. */
  private toggleTrader(): void {
    const t = this.stall;
    if (!t) return;
    if (this.atTrader) {
      this.atTrader = false;
      this.event({ type: 'castOff', trader: true });
      if (this.board === 'trader') this.setBoard(null);
      return;
    }
    if (this.moored >= 0 || !this.raftNear(t.postX, t.postZ)) return;
    const b = this.host.raft.body;
    const c = b.worldCom();
    this.atTrader = true;
    this.hold = { x: c.x, z: c.z, yaw: yawOfQuat(b.rotation()) };
    this.event({ type: 'moored', trader: true });
    // The swap is for the cell most battered now, if one is battered enough and none has been swapped yet.
    this.swap = null;
    if (!this.swapped) {
      const raft = this.host.raft;
      let worst: { i: number; j: number; kind: BuildPiece; share: number } | null = null;
      for (const c of raft.hull.cells) {
        const share = raft.hp[raft.slot(c.i, c.j)] / PIECES[c.kind].hp;
        if (share <= TRADER.battered && (!worst || share < worst.share)) worst = { i: c.i, j: c.j, kind: c.kind, share };
      }
      if (worst) this.swap = { piece: worst.kind, price: TRADER.swap, sold: false, swap: { i: worst.i, j: worst.j, hp: worst.share } };
    }
    this.setBoard('trader');
  }

  /** The landing's trading post: its desk (made on the first visit, from the landing's own streams), open. */
  private openDesk(dock: Dock): void {
    const sec = sectionAt(this.sections, dock.s);
    const landing = sec.kind === 'landing' ? sec.index : 0;
    let desk = this.desks.find((d) => d.landing === landing) ?? null;
    if (!desk) {
      // A rival courier who got here first took one of its contracts.
      const count = CONTRACTS.landing + (this.unlocks.has('board') ? 1 : 0) - (this.raceAt?.(landing) === 'rival' ? 1 : 0);
      const offers = offerContracts(new Rng(this.seed, `post:board:${landing}`), this.docks, this.names, sec.s1, landing + 1,
        this.stretches, count, landing + 1, this.contracts.length, this.stretchEnd(landing + 1));
      for (const c of offers) c.worth = Math.round(this.worthOf(c));
      this.contracts.push(...offers);
      // Tailwind only once the raft has a sail for it to fill.
      const sail = this.host.raft.fittings.some((f) => f.kind === 'mast');
      const pool = BOONS.filter((b) => (!b.needs || (b.needs === 'sail' && sail)) && (!b.unlock || this.unlocks.has(b.unlock)) && !this.boons.includes(b.id))
        .map((b) => b.id);
      const boons = new Rng(this.seed, `post:boons:${landing}`).shuffle(pool).slice(0, BOON_CHOICES);
      const shop = stockShop(new Rng(this.seed, `post:shop:${landing}`), this.unlocks);
      if (this.boons.includes('thrifty')) for (const item of shop) item.price = Math.round(item.price * BOON.prices);
      desk = { landing, contracts: offers.map((c) => c.id), shop, boons, boonPicked: null };
      this.desks.push(desk);
    }
    this.desk = desk;
    this.setBoard('landing');
  }

  /** Whether a cell of the raft is within MOORING.raft of the mooring post at (px, pz). */
  private raftNear(px: number, pz: number): boolean {
    const raft = this.host.raft;
    const t = raft.body.translation();
    const near = MOORING.raft * this.knots;
    const reach = near + raft.centre.reach + 2;
    if ((t.x - px) * (t.x - px) + (t.z - pz) * (t.z - pz) > reach * reach) return false;
    const q = raft.body.rotation();
    // The raft's frame turned into the world (yaw only matters at this scale).
    const r00 = 1 - 2 * (q.y * q.y + q.z * q.z), r02 = 2 * (q.x * q.z + q.w * q.y);
    const r20 = 2 * (q.x * q.z - q.w * q.y), r22 = 1 - 2 * (q.x * q.x + q.y * q.y);
    for (const c of raft.hull.cells) {
      const x = t.x + r00 * c.x + r02 * c.z, z = t.z + r20 * c.x + r22 * c.z;
      if ((x - px) * (x - px) + (z - pz) * (z - pz) <= near * near) return true;
    }
    return false;
  }

  /** Whether a taken contract for dock `id` is still on its way. */
  private owed(id: number): boolean {
    return this.contracts.some((c) => c.state === 'taken' && c.dock === id);
  }

  private updatePhase(raftS: number): void {
    const sec = sectionAt(this.sections, raftS);
    for (const st of this.sections) if (st.kind === 'stretch' && raftS >= st.s1) this.passed = Math.max(this.passed, st.index + 1);
    let phase: Phase = 'office', leg = 0;
    if (this.launched) {
      phase = sec.kind === 'office' ? 'stretch' : sec.kind;
      leg = sec.kind === 'office' ? 0 : sec.index;
    }
    if (phase === this.phase && leg === this.leg) return;
    this.phase = phase;
    this.leg = leg;
    this.event({ type: 'phase', phase, leg });
    if (phase === 'stretch' && leg > this.lastStretch) {
      this.lastStretch = leg;
      if (this.boons.includes('beaver')) this.mend();
    }
  }

  /** Beaver Pal: every cell regains BOON.heal HP, up to its piece's. */
  private mend(): void {
    const raft = this.host.raft;
    for (const c of raft.hull.cells) {
      const s = raft.slot(c.i, c.j);
      raft.hp[s] = Math.min(PIECES[c.kind].hp, raft.hp[s] + BOON.heal);
    }
    this.event({ type: 'mended', hp: BOON.heal });
  }

  /**
   * Packages in their recipient's basket or on its dock are delivered; lost, broken, ruined, spoiled or emptied ones
   * fail, and so do those whose dock went by and express ones still aboard past the end of their stretch.
   */
  private deliver(): void {
    const cargo = this.host.cargo;
    for (const c of this.contracts) {
      if (c.state !== 'taken') continue;
      const p = cargo.find(c.pkg);
      if (!p || p.where === 'lost') {
        // Taken by thieving otters (sim/encounters), or gone in the river.
        this.fail(c, p?.lostTo === 'otter' ? 'stolen' : 'lost');
        continue;
      }
      if (p.condition <= 0) {
        this.fail(c, p.spec.wetLimit !== undefined ? 'ruined' : 'broken');
        continue;
      }
      if (c.fresh <= 0) {
        this.fail(c, 'spoiled');
        continue;
      }
      if (cargo.empty(p)) {
        this.fail(c, 'escaped');
        continue;
      }
      if (c.express && c.due >= 0 && this.raftAt > c.due) {
        this.fail(c, 'late');
        continue;
      }
      const dock = this.docks[c.dock];
      // The raft cannot go back up the river: a dock well behind it is missed.
      if (this.raftAt > dock.s + dock.length / 2 + DELIVERY.missed) {
        this.fail(c, 'missed');
        continue;
      }
      if (!p.body || !p.collider) continue;
      const t = p.collider.translation();
      if (inBasket(dock, t, this.basketRadius)) {
        this.delivered(c, 'basket');
        continue;
      }
      const rx = t.x - dock.x, rz = t.z - dock.z;
      const along = rx * dock.tx + rz * dock.tz, across = -rx * dock.tz + rz * dock.tx;
      if (Math.abs(across) <= (dock.reach + 1) / 2 && Math.abs(along) <= dock.length / 2 &&
        t.y - reachUp(p, p.collider.rotation()) <= dock.deckY + DELIVERY.touch && t.y >= dock.deckY - 0.3) {
        this.delivered(c, 'dock');
      }
    }
  }

  private delivered(c: Contract, how: 'basket' | 'dock'): void {
    const cargo = this.host.cargo;
    const p = cargo.find(c.pkg)!;
    // A crate of chickens pays by the share of them in it; one that arrives empty has failed.
    if (p.kind === 'live' && p.inside <= 0) {
      cargo.deliver(c.pkg);
      return this.fail(c, 'escaped');
    }
    c.condition = shareOf(p);
    c.paid = Math.round(this.worthOf(c) * (how === 'basket' ? DELIVERY.basket : DELIVERY.dock) * c.condition) +
      (this.boons.includes('tip') ? BOON.tip : 0);
    c.worth = Math.round(this.worthOf(c));
    c.how = how;
    c.state = 'delivered';
    c.tick = this.host.tick();
    this.coins += c.paid;
    this.earned += c.paid;
    if (how === 'basket') this.basketThrows++;
    if (this.boons.includes('postmark')) this.postmarks++;
    cargo.deliver(c.pkg);
    this.event({ type: 'delivered', id: c.id, kind: c.kind, dock: c.dock, recipient: c.recipient, how, paid: c.paid, coins: this.coins });
  }

  /** Big Basket: m round a basket's middle that catches a package. */
  private get basketRadius(): number {
    return DELIVERY.radius * (this.boons.includes('basket') ? BOON.basket : 1);
  }

  /**
   * What contract `c` pays now, landed whole on its dock: its pay, Express Lane's share more if it is express, and a
   * perishable's freshness.
   */
  private worthOf(c: Contract): number {
    let w = c.pay;
    if (c.express && this.boons.includes('lane')) w *= BOON.express / EXPRESS.pay;
    if (c.kind === 'perishable') w *= Math.max(0, c.fresh);
    return w;
  }

  /** Perishables aboard lose PERISHABLE.perMinute of their freshness a minute from the launch (Ice Box: less). */
  private spoil(): void {
    if (!this.launched) return;
    const rate = (PERISHABLE.perMinute * (this.boons.includes('icebox') ? BOON.spoil : 1) * DT) / 60;
    for (const c of this.contracts) {
      if (c.state !== 'taken' || c.kind !== 'perishable') continue;
      c.fresh = Math.max(0, c.fresh - rate);
      c.worth = Math.round(this.worthOf(c));
    }
  }

  /** m along the river where stretch `index` ends (the river's end on a hand-made river). */
  private stretchEnd(index: number): number {
    return this.sections.find((x) => x.kind === 'stretch' && x.index === index)?.s1 ?? this.host.river.length;
  }

  private fail(c: Contract, why: string): void {
    c.state = 'failed';
    c.why = why;
    c.tick = this.host.tick();
    this.event({ type: 'contract', what: 'failed', id: c.id, kind: c.kind, why });
  }
}

/** Whether a package with its middle at `t` is in dock `dock`'s basket, a cylinder `radius` m round (DELIVERY). */
export function inBasket(dock: Dock, t: { x: number; y: number; z: number }, radius: number = DELIVERY.radius): boolean {
  const bx = t.x - dock.basketX, bz = t.z - dock.basketZ;
  return bx * bx + bz * bz <= radius * radius && t.y <= dock.deckY + DELIVERY.height && t.y >= dock.deckY - 0.3;
}

/** A package's condition as it pays: whole or broken, or for a crate of chickens the share of them in it. */
function shareOf(p: Package): number {
  return p.kind === 'live' ? (p.condition * p.inside) / LIVE.chickens : p.condition;
}

function boonView(id: BoonId): BoonView {
  const b = BOONS.find((x) => x.id === id)!;
  return { id, name: b.name, line: b.line };
}
