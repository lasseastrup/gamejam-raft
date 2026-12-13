// The courier: plays the run as a player would (docs/GAME-DESIGN.md §2, §6). It takes the best-paying contracts on
// each board, steers like the helmsman (bots/helm.ts), and on the way in to a recipient's dock draws its line toward
// the dock's tip, leaves the tiller, fetches the package (round whatever is in the way, bots/deck.ts), walks to the
// deck's edge nearest the basket and throws it in: the throw's aim snaps onto a basket in reach (sim/post/aim.ts). A
// fragile package, which a missed throw would break, and a crate of chickens, which one would burst, it delivers
// moored, as it does the harbour's; a stove or an anvil, which will not throw, it carries to the deck's edge by the
// dock and heaves up onto it. Tied up, it catches any chickens loose from their crate first. At each landing it moors
// at the trading post, picks a boon, buys nets for its packages and pieces for its raft, takes more contracts, nets
// what lies loose (chickens' crates first) and casts off; owing fish, honey or an express package, it does not stop
// to tidy. At a post office with a slipway it builds as every bot does (bots/office.ts), then by the lever takes its
// contracts on the board and pulls it. On the way (sim/encounters) it takes a crate adrift near its line, passes
// close by a stranded otter so it hops aboard, goes to scare off a thieving otter when it is free, and ties up at a
// trader's raft to swap its most battered cell when it has the coins. Everything it does is an InputFrame.
import { atan2, cos, PI, sin, wrapAngle } from '../core/dmath.ts';
import { worldToStick } from '../core/frames.ts';
import { BTN, CHOICE, type InputFrame, NEUTRAL } from '../input.ts';
import type { ChickenObservation } from '../cargo/live.ts';
import type { CargoObservation, Observation } from '../observe.ts';
import type { DockView } from '../post/post.ts';
import { boulderWindow } from '../river/lines.ts';
import { CARRY, THROW } from '../rules/bear.ts';
import { LIVE, PACKAGES, type PackageKind } from '../rules/cargo.ts';
import { RIDER, TRADER } from '../rules/encounters.ts';
import { AIM, BOON, type BoonId, MOORING } from '../rules/post.ts';
import { RUN } from '../rules/run.ts';
import { DeckMap, type Spot } from './deck.ts';
import { makeHelm, type Prefer, toTiller, walkTo } from './helm.ts';
import type { Bot } from './index.ts';
import { postOffice } from './office.ts';

/**
 * The courier's numbers. It comes in to a dock with `gap` m of water between its raft's edge and the line of the
 * dock's tip (`mooringGap` where it will tie up), drawn there from `approach` m above the dock with a pull of `pull`
 * per m off; to tie up it steers straight in for the last `finalIn` m above the post. It leaves the tiller `leave` m above a dock to throw, and gives up `pass` m past it; to moor it steers
 * on till the raft's middle is within `leavePost` m of the post, and gives up with the post `passMoor` m behind it. It throws at a basket up to `far` m away (flat; `farMoored` from a raft held still) and as near as the aim
 * still bends the shortest throw into it (`snapIn` of that, for a margin), or once the basket is out of reach at the
 * dock's deck `deckIn` m in from its edges and at least `near` m off, once the bear faces where it throws within
 * `facing` degrees (turning it with a `nudge` of the stick), after holding Throw for `wind` ticks (moored, it casts
 * off no sooner than `settle` ticks after its last throw, which may still land), and
 * stands still for `follow` ticks while the throw goes. It fetches a package from where it is in reach by `grabMargin`
 * m and the others out of reach by as much, or further off by as much or `coneMargin` degrees out of the cone Grab
 * looks in; after taking the wrong one `wrongGrabs` times at a mooring it gives up on what is owed there, as it does
 * `mooredTicks` ticks after the board closed. To reach a post it stands where it may squeeze in (`squeeze` m from
 * any package's middle) nearest it, then edges toward it with `edgeStick` of the stick (slow enough that the bear
 * stops at the deck's edge), and lets a post go that it has not reached in `postTicks` ticks. It puts
 * one down facing the spot within `aimDown` degrees; at a mooring
 * it tries `tidyTries` times, for `tidyTicks` ticks at most, to net what lies loose. The
 * boons it likes best come first in `boons`; it keeps `spare` coins before buying what it can do without. The bear
 * turns only as it moves, so one pushing against a package cannot turn toward it: after `stall` ticks of that the
 * courier steps back for `back` ticks and turns with room. Holding something `stowTicks` ticks without finding where
 * to put it, it puts it down wherever it faces on the deck. Tied up, it spends at most `catchTicks` ticks catching
 * loose chickens, Grabbing once one is within `catchIn` of LIVE.catch; it heaves a heavy package onto a dock whose
 * deck is within `heaveIn` of CARRY.putUpReach. On the boards it weighs a perishable's pay by `spoilWeight` (it loses
 * some on the way). On its way back to the tiller it goes round the packages till it is within `tillerIn` m of the
 * grip; walled in by them on the way there or to a post, so that it has not moved for `walled` ticks, it hops over
 * them, every `hopEvery` ticks, and on its way to throw it throws from where it stands. Come to a stop in water
 * slower than `slack` m/s for `aground` ticks while drawn in toward a dock, it lets the dock go.
 */
const COURIER = {
  gap: 1, mooringGap: 0.2, approach: 45, pull: 0.4, finalIn: 15, leave: 18, leavePost: 5, pass: 7, passMoor: 3,
  near: 2.2, far: 7.5, farMoored: 9, deckIn: 0.8, facing: 10, nudge: 0.12, wind: 4, follow: 20, settle: 100,
  grabMargin: 0.1, coneMargin: 15, wrongGrabs: 8, mooredTicks: 1500, postTicks: 100, edgeStick: 0.3, squeeze: 0.42, aimDown: 15, tidyTries: 6, tidyTicks: 750, spare: 20, stall: 6, back: 12, stowTicks: 400,
  catchTicks: 750, catchIn: 0.7, heaveIn: 0.85, spoilWeight: 0.6, tillerIn: 0.8, walled: 100, hopEvery: 30, snapIn: 1.05,
  aground: 250, slack: 1,
  boons: [
    'tar', 'beaver', 'oar', 'strong', 'basket', 'eagle', 'sticky', 'honey', 'double', 'hens', 'feather', 'back',
    'pockets', 'lucky', 'icebox', 'tip', 'lane', 'postmark', 'thrifty', 'knots', 'wax',
  ] as readonly BoonId[],
} as const;

/**
 * What it does about encounters. It steers for a crate `crateAhead` m or less ahead and no more than `crateOff` m
 * across from it, to pass it `crateGap` m off its raft's side, and leaves the tiller to take it once it is within
 * `crateNear` m of the raft's middle, giving up after `crateTicks` ticks; it does none of that with a dock to work
 * within `busy` m. It passes a waiting otter `riderIn` m inside its hop, steering for it from `riderAhead` m above
 * if it is no more than `riderOff` m across. It goes to scare a thief once it is `thiefNear` m from the raft's middle.
 * It ties up at a trader's raft with `traderSpare` coins over the swap's price and a cell battered enough to swap,
 * unless it owes fish, honey or an express package.
 * It goes for a crate, an otter or a thief only in calm water: from the raft to `calmAfter` m past it, no rock or
 * strainer, the river turning less than `calmTurn` rad, and the water at the raft slower than `calmFlow` m/s (off
 * the tiller for a crate in a bend, the raft drifted onto the bank and broke up).
 */
const MEETS = {
  crateAhead: 40, crateOff: 7, crateGap: 0.5, crateNear: 4, crateTicks: 300, busy: 70,
  riderIn: 1.5, riderAhead: 45, riderOff: 12, thiefNear: 12, traderSpare: 2,
  calmAfter: 25, calmTurn: 0.3, calmFlow: 2.2,
} as const;

/** The trader's raft stands in for a dock while the courier comes in to it and lies there: an id no dock has. */
const TRADER_ID = -10;

/** Packages it delivers moored: what a missed throw would break or burst, and what will not throw at all. */
const MOORED_KINDS: ReadonlySet<string> = new Set(['fragile', 'live', 'heavy']);

interface Target {
  dock: DockView;
  moor: boolean;
}

export function courier(): Bot {
  const helm = makeHelm();
  // At a slipway it builds first and pulls the lever once the board takes no more contracts.
  const office = postOffice({ ready: (obs) => !obs.post.offers || obs.post.offers.take === 0 });
  let prefer: Prefer | null = null;
  let preferFor = '';
  /** Docks it has passed, delivered at or cast off from, by id. */
  const done = new Set<number>();
  /** Docks it meant to tie up at and drifted past: what is owed there it throws ashore instead. */
  const unmoored = new Set<number>();
  /** Picks made on each board, so one refused is not tried for ever. */
  const tried = new Set<string>();
  let held = 0;
  let thrown = -1;
  /** What the throw being wound is aimed at (world). */
  let aimAt: Spot | null = null;
  let tidied = 0;
  let tidyAt = -1;
  let tidyUntil = -1;
  let mapTick = -1;
  let mapCache: DeckMap | null = null;
  /** Turning: the yaw last tick, ticks pushed without turning, and where it steps back to (till `backUntil`). */
  let lastYaw = 0;
  let faceTick = -1;
  let stall = 0;
  let backTo: Spot | null = null;
  let backUntil = -1;
  /** Wrong packages taken (to get at the one wanted) at the mooring it is at, and moorings it gave up delivering at. */
  let wrongGrabs = 0;
  const givenUp = new Set<number>();
  /** The tick the mooring's board closed (or it tied up without one), and ticks stood by a post out of its reach. */
  let freeSince = -1;
  let byPost = 0;
  /** The dock whose post it has come to the spot nearest and edges toward, or -1. */
  let edging = -1;
  /** The tick the raft came to a stop in slack water on its way in to a dock (or -1), and the tick that was last seen. */
  let stopped = -1;
  let stoppedSeen = -1;
  /** Docks too far off the moored raft to heave a heavy package onto. */
  const noHeave = new Set<number>();
  /** Walking the deck (to the tiller, a post, where it throws): where and when it last made headway, and walked. */
  let headway = { x: 0, z: 0 };
  let headwayTick = -1;
  let backTick = -1;
  /** What it is trying to put down (package id or -2), and since when. */
  let stowFor = -1;
  let stowTick = -1;
  let stowSince = -1;
  /** The crate it is after and since when, and crates it has given up on. */
  let crateFor = -1;
  let crateSince = -1;
  const crates = new Set<number>();
  /** The deck as it lies this tick (made once a tick: the courier asks for it several times). */
  const deckOf = (obs: Observation): DeckMap => {
    if (mapTick !== obs.tick || !mapCache) {
      mapCache = new DeckMap(obs);
      mapTick = obs.tick;
    }
    return mapCache;
  };

  return {
    name: 'courier',
    next(obs) {
      // In the slipway the post office's routine builds and launches. It takes its contracts once the pile is built in
      // and it stands by the lever, so their packages land on the finished raft clear of it and not across its way
      // there (a crate and a stove across the deck held it from the lever for minutes), and leaves the board open
      // for the lever to close.
      const atOffice = office.next(obs);
      const frame = atOffice ?? act(obs);
      let choice = atOffice && (office.building || obs.bear.nearUsable !== 'lever') ? 0 : pick(obs, tried);
      if (choice === CHOICE.DONE && atOffice) choice = 0;
      return choice ? { ...frame, choice } : frame;
    },
  };

  function act(obs: Observation): InputFrame {
    const bear = obs.bear, post = obs.post;
    // In the water, hanging on or knocked down: back aboard first.
    if (bear.state === 'swim' || bear.state === 'hang' || bear.state === 'climb' || bear.state === 'stunned' || (!bear.onRaft && bear.state !== 'air')) {
      held = 0;
      return toTiller(obs);
    }
    if (post.moored >= 0) return moored(obs, post.docks[post.moored]);
    const trader = traderDock(obs);
    if (post.trader && trader) return moored(obs, trader);
    // A thief coming aboard: off to see it off, unless it holds a package or has one to throw.
    const thief = obs.encounters.thief;
    if (thief && (thief.state === 'coming' || thief.state === 'climbing') && !bear.carrying && calm(obs, obs.raft.s) &&
      Math.sqrt((thief.x - obs.raft.x) * (thief.x - obs.raft.x) + (thief.z - obs.raft.z) * (thief.z - obs.raft.z)) < MEETS.thiefNear) {
      return scare(obs, thief.x, thief.z);
    }
    const t = target(obs);
    // A crate alongside, with no dock to work just now: take it.
    const crate = crateAlongside(obs, t);
    if (crate) return takeCrate(obs, crate);
    if (!t) return carryOn(obs, null);
    const d = t.dock;
    if (!t.moor) {
      const along = d.s - obs.raft.s;
      if (along > COURIER.leave) return carryOn(obs, t);
      if (along < -COURIER.pass) {
        done.add(d.id);
        return carryOn(obs, null);
      }
      return deliver(obs, d, false);
    }
    // Coming in to tie up: steer alongside till the dock's post (at its tip's downstream end) is close, then off the
    // tiller to the deck's edge nearest the post, and Use. A post in reach of the tiller takes one Use: it leaves the
    // tiller and ties up.
    const postAlong = d.s + d.length / 2 - 0.3 - obs.raft.s;
    const near = Math.sqrt((obs.raft.x - d.postX) * (obs.raft.x - d.postX) + (obs.raft.z - d.postZ) * (obs.raft.z - d.postZ));
    if (postAlong < -COURIER.passMoor) {
      // Missed it: a trading post is let go; a package owed here may still be thrown ashore in passing.
      if (d.kind === 'post') done.add(d.id);
      else unmoored.add(d.id);
      return carryOn(obs, null);
    }
    const knots = obs.post.boons.some((b) => b.id === 'knots') ? BOON.knots : 1;
    const fromTiller = Math.sqrt((bear.wx - d.postX) * (bear.wx - d.postX) + (bear.wz - d.postZ) * (bear.wz - d.postZ)) <= MOORING.reach * knots - 0.2;
    if (near > COURIER.leavePost && !fromTiller) return carryOn(obs, t);
    if (bear.steering) return tap(obs, BTN.USE);
    if (bear.carrying) return stow(obs);
    if (bear.nearUsable === 'mooring') {
      byPost = 0;
      return tap(obs, BTN.USE);
    }
    // By the post and still out of its reach (the raft lay off too far): let it go.
    if (++byPost > COURIER.postTicks) {
      byPost = 0;
      if (d.kind === 'post') done.add(d.id);
      else unmoored.add(d.id);
      return carryOn(obs, null);
    }
    return towardPost(obs, d);
  }

  /**
   * To within reach of a dock's post: to the deck nearest it (within `by` m), then edging toward it, on for as long as
   * it is no further from the post than it may stand from that spot. Packages crowding the deck's corner by a post can
   * hold the bear a step short of the spot, out of reach, where edging slides it on round them; a walk back to the
   * spot from each step on had it rock there for good.
   */
  function towardPost(obs: Observation, d: DockView): InputFrame {
    const by = 0.25;
    const spot = postSpot(obs, d, deckOf(obs));
    const [px, pz] = toRaft(obs, d.postX, d.postZ);
    const post = { x: px, z: pz };
    const go = edging === d.id && dist(obs.bear, post) <= dist(spot, post) + by ? null : goTo(obs, spot, by);
    edging = go ? -1 : d.id;
    if (go) return hopping(obs, go);
    const dx = d.postX - obs.bear.wx, dz = d.postZ - obs.bear.wz;
    const len = Math.sqrt(dx * dx + dz * dz) || 1;
    const stick = worldToStick((dx / len) * COURIER.edgeStick, (dz / len) * COURIER.edgeStick, obs.viewYaw);
    return { mx: stick.mx, my: stick.my, buttons: 0, aim: 0 };
  }

  /** Tied up: the board first (pick), then what is owed here, then nets for what lies loose, then cast off. */
  function moored(obs: Observation, dock: DockView): InputFrame {
    if (tidyAt !== dock.id) {
      tidyAt = dock.id;
      tidied = 0;
      tidyUntil = -1;
      wrongGrabs = 0;
      freeSince = -1;
    }
    if (obs.post.board !== null) return { ...NEUTRAL };
    // At the grip, the stick works the oar and the bear walks nowhere: off the tiller first (Use there leaves it).
    if (obs.bear.steering) return tap(obs, BTN.USE);
    if (freeSince < 0) freeSince = obs.tick;
    // Long enough here, whatever is still to do: on down the river.
    const late = obs.tick - freeSince > COURIER.mooredTicks;
    if (wrongGrabs > COURIER.wrongGrabs || late) givenUp.add(dock.id);
    // Chickens loose from a crate still owed: back in it first, while the raft is held still.
    const loose = obs.tick - freeSince < COURIER.catchTicks ? chickensOwed(obs) : [];
    if (loose.length) {
      if (obs.bear.carrying) return stow(obs);
      return catchChicken(obs, loose);
    }
    // A heavy package for a dock lying too far off to heave it onto is not delivered here, so not waited on.
    const owedHere = packagesFor(obs, dock.id).filter((p) => p.kind !== 'heavy' || !noHeave.has(dock.id));
    if (!givenUp.has(dock.id) && (owedHere.length || isCarryingFor(obs, dock.id))) return deliver(obs, dock, true);
    // Owing what spoils or is due soon, it does not stop to tidy but for crates of chickens.
    const hurry = obs.post.contracts.some((c) => c.state === 'taken' && (c.kind === 'perishable' || c.express));
    const tidy = late ? null : tidyUp(obs, hurry);
    if (tidy) return tidy;
    // A throw still in the air may land yet: give it a moment before casting off.
    if (thrown >= 0 && obs.tick - thrown < COURIER.settle) return { ...NEUTRAL };
    done.add(dock.id);
    if (obs.bear.carrying) return stow(obs);
    if (obs.bear.nearUsable === 'mooring') return tap(obs, BTN.USE);
    return towardPost(obs, dock);
  }

  /** Steering on (after putting down anything it holds), drawn toward `t`'s dock if given. */
  function carryOn(obs: Observation, t: Target | null): InputFrame {
    held = 0;
    if (obs.bear.carrying) return stow(obs);
    if (!obs.bear.steering) return backToTiller(obs);
    // No dock to come in to for a while: by a crate or a waiting otter, if either is near the way.
    if (!t || t.dock.s - obs.raft.s > COURIER.approach + MEETS.busy / 2) {
      const by = wayBy(obs, t);
      if (by) return helm.steer(obs, by);
    }
    if (!t) return helm.steer(obs, null);
    // Come to a stop in slack water while drawn in toward a dock (aground on a bay's shelving bank, its line to a pier
    // run across the bay's corner), it lets that dock go and steers off: no current there pulls the raft free, and in
    // 20 s the run is stuck. The count starts afresh each time it takes the tiller again.
    const r = obs.raft;
    const still = r.speed < RUN.stuckSpeed && r.flowSpeed < COURIER.slack && r.s >= t.dock.s - COURIER.approach;
    if (!still || obs.tick - stoppedSeen > 1) stopped = -1;
    stoppedSeen = obs.tick;
    if (still && stopped < 0) stopped = obs.tick;
    if (still && obs.tick - stopped > COURIER.aground) {
      done.add(t.dock.id);
      stopped = -1;
      return helm.steer(obs, null);
    }
    // The last stretch in to tie up: straight for the jetty's tip.
    const d = t.dock;
    const postAlong = d.s + d.length / 2 - 0.3 - obs.raft.s;
    if (t.moor && postAlong < COURIER.finalIn) {
      return helm.steer(obs, null, d.side * (d.edge - d.reach - obs.raft.beam / 2 - COURIER.mooringGap));
    }
    const key = `${t.dock.id}:${t.moor}`;
    if (preferFor !== key || !prefer) {
      const gap = t.moor ? COURIER.mooringGap : COURIER.gap;
      prefer = { s0: d.s - COURIER.approach, s1: d.s + d.length / 2 + 4, d: d.side * (d.edge - d.reach - obs.raft.beam / 2 - gap), weight: COURIER.pull };
      preferFor = key;
    }
    return helm.steer(obs, prefer);
  }

  /**
   * Where to draw the line while no dock is near (LineQuery.prefer): past a crate ahead, `crateGap` m off the raft's
   * side, or past a waiting otter within its hop.
   */
  function wayBy(obs: Observation, t: Target | null): Prefer | null {
    const r = obs.raft;
    const before = t ? t.dock.s - MEETS.busy : Infinity;
    const crate = obs.encounters.crates.filter((c) => !crates.has(c.id) && c.s > r.s && c.s - r.s < MEETS.crateAhead &&
      c.s < before && Math.abs(c.d - r.d) < MEETS.crateOff && calm(obs, c.s)).sort((a, b) => a.s - b.s)[0];
    if (crate) {
      const side = crate.d >= r.d ? 1 : -1;
      return { s0: crate.s - MEETS.crateAhead, s1: crate.s + 2, d: crate.d - side * (r.beam / 2 + MEETS.crateGap + 0.35), weight: COURIER.pull };
    }
    const rider = obs.encounters.rider;
    if (rider && rider.state === 'waiting' && rider.s > r.s && rider.s - r.s < MEETS.riderAhead && rider.s < before &&
      Math.abs(rider.d - r.d) < MEETS.riderOff && calm(obs, rider.s)) {
      const side = rider.d >= 0 ? 1 : -1;
      return { s0: rider.s - MEETS.riderAhead, s1: rider.s + 2, d: rider.d - side * (r.beam / 2 + RIDER.hop - MEETS.riderIn), weight: COURIER.pull };
    }
    return null;
  }

  /** A crate near enough the raft to take now (and none given up on), with no dock to work within `busy` m. */
  function crateAlongside(obs: Observation, t: Target | null): { id: number; x: number; z: number } | null {
    const r = obs.raft;
    if (t && t.dock.s - r.s < MEETS.busy) return null;
    if (crateFor >= 0 && obs.tick - crateSince > MEETS.crateTicks) {
      crates.add(crateFor);
      crateFor = -1;
    }
    const c = calm(obs, r.s) ? obs.encounters.crates.find((x) => !crates.has(x.id) &&
      Math.sqrt((x.x - r.x) * (x.x - r.x) + (x.z - r.z) * (x.z - r.z)) < r.beam / 2 + MEETS.crateNear) : undefined;
    if (!c) {
      crateFor = -1;
      return null;
    }
    if (c.id !== crateFor) {
      crateFor = c.id;
      crateSince = obs.tick;
    }
    return c;
  }

  /** Off the tiller to the deck's edge nearest the crate, facing it, and Grab once it is what Grab would take. */
  function takeCrate(obs: Observation, c: { id: number; x: number; z: number }): InputFrame {
    const bear = obs.bear;
    if (bear.carrying) return stow(obs);
    const g = bear.grabbables;
    const would = g.find((x) => x.inReach && x.ahead) ?? g.find((x) => x.inReach);
    if (would?.kind === 'crate') return tap(obs, BTN.GRAB);
    if (bear.steering) return tap(obs, BTN.USE);
    const [cx, cz] = toRaft(obs, c.x, c.z);
    const spot = deckOf(obs).freeNearest(cx, cz);
    // Over the packages with a hop when they wall it in (a stove and a crate of chickens can).
    const go = spot ? goTo(obs, spot, 0.2) : null;
    return go ? hopping(obs, go) : face(obs, c.x, c.z, 0);
  }

  /** To the deck nearest a thief, where the bear being near scares it off. */
  function scare(obs: Observation, x: number, z: number): InputFrame {
    if (obs.bear.steering) return tap(obs, BTN.USE);
    const [tx, tz] = toRaft(obs, x, z);
    const spot = deckOf(obs).freeNearest(tx, tz);
    const go = spot ? goTo(obs, spot, 0.2) : null;
    return go ? hopping(obs, go) : face(obs, x, z, 0);
  }

  /** The trader's raft as a dock to come in to and lie at, if the run has one. */
  function traderDock(obs: Observation): DockView | null {
    const t = obs.encounters.trader;
    if (!t) return null;
    return {
      id: TRADER_ID, kind: 'post', s: t.s, side: t.side, recipient: null, x: t.x, z: t.z, tx: t.tx, tz: t.tz, deckY: t.deckY,
      postX: t.postX, postZ: t.postZ, basketX: t.postX, basketZ: t.postZ, reach: t.reach, length: t.length, edge: t.edge,
    };
  }

  /**
   * The next thing to do down the river: a dock with a package for it (moored if one is fragile, live or heavy), a
   * trading post not yet visited, the harbour if anything is owed there, or a trader's raft if a swap is worth its
   * coins. A dock it meant to tie up at and drifted past is still worth a throw for what will throw.
   */
  function target(obs: Observation): Target | null {
    const s = obs.raft.s;
    let best: Target | null = null;
    const trader = traderDock(obs);
    // Owing what spoils or is due soon, it lets a trader's raft go by, as it does not stop to tidy.
    const hurry = obs.post.contracts.some((c) => c.state === 'taken' && (c.kind === 'perishable' || c.express));
    if (trader && !hurry && !done.has(trader.id) && trader.s > s - COURIER.pass && obs.raft.weakest <= TRADER.battered &&
      obs.post.coins >= TRADER.swap + MEETS.traderSpare) best = { dock: trader, moor: true };
    for (const d of obs.post.docks) {
      if (done.has(d.id) || d.s < s - COURIER.pass) continue;
      let moor = d.kind !== 'dock';
      if (d.kind !== 'post') {
        const mine = packagesFor(obs, d.id);
        const carried = isCarryingFor(obs, d.id);
        if (!mine.length && !carried) continue;
        moor ||= mine.some((p) => MOORED_KINDS.has(p.kind)) || (carried && obs.bear.carrying?.kind === 'package' &&
          obs.cargo.some((p) => p.id === obs.bear.carrying!.id && MOORED_KINDS.has(p.kind)));
        if (unmoored.has(d.id)) {
          moor = false;
          if (!mine.some((p) => p.kind !== 'heavy') && !carried) continue;
        }
      }
      if (!best || d.s < best.dock.s) best = { dock: d, moor };
    }
    return best;
  }

  /**
   * Off the tiller: fetch a package for `dock`, take it to the deck's edge nearest the basket, face the basket and
   * throw. Moored, the raft is still and the throw may be longer.
   */
  function deliver(obs: Observation, dock: DockView, still: boolean): InputFrame {
    const bear = obs.bear;
    if (bear.steering) return tap(obs, BTN.USE);
    // Let go of Throw: the package leaves THROW.release s later; stand still and face the basket till it has.
    if (thrown >= 0 && obs.tick - thrown < COURIER.follow) return face(obs, dock.basketX, dock.basketZ, 0);
    const carrying = bear.carrying ? (bear.carrying.kind === 'package' ? bear.carrying.id : -2) : -1;
    // A heavy package goes only from a raft tied up alongside the dock, near enough to heave it up.
    const heaves = still && !noHeave.has(dock.id);
    const mine = packagesFor(obs, dock.id).filter((p) => p.kind !== 'heavy' || heaves);
    const inPaws = obs.cargo.find((p) => p.id === carrying);
    // Holding the wrong thing (off the top of a pile, say): put it by, away from the one wanted.
    if (carrying !== -1 && (!isCarryingFor(obs, dock.id) || (inPaws?.kind === 'heavy' && !heaves))) {
      return stow(obs, mine.length ? nearestOf(obs, mine).deck : null);
    }
    if (inPaws?.kind === 'heavy') return heave(obs, dock);
    if (carrying < 0) {
      held = 0;
      if (!mine.length) {
        if (!still) done.add(dock.id);
        return still ? { ...NEUTRAL } : carryOn(obs, null);
      }
      return collect(obs, nearestOf(obs, mine));
    }
    // To the free spot nearest the basket, then face it, hold Throw at the charge its distance needs, and let go.
    const map = deckOf(obs);
    const [bx, bz] = toRaft(obs, dock.basketX, dock.basketZ);
    const spot = map.freeNearest(bx, bz);
    if (spot && held === 0 && dist(spot, bear) > 0.2) {
      const go = goTo(obs, spot, 0.3, map);
      // Walled in on the way (the packages about it, or a way between them too tight to pass): it throws from here.
      if (go && stalled(obs) <= COURIER.walled) return go;
    }
    // At the basket if it is in range; once it will not be (the dock is going by, or the raft is held too far off),
    // onto the dock's deck. Not winding yet, it waits for one or the other and faces it. (Letting go of Throw
    // throws, so once it is winding it goes on to the end, at what it aimed at.)
    const far = still ? COURIER.farMoored : COURIER.far;
    const range = obs.post.boons.some((b) => b.id === 'strong') ? BOON.throwRange : 1;
    const inRange = (x: number, z: number, near: number = COURIER.near) => {
      const r = Math.sqrt((x - bear.wx) * (x - bear.wx) + (z - bear.wz) * (z - bear.wz));
      return r >= near && r <= far;
    };
    // The aim bends a throw into a basket it would come down within AIM.slack of (post/aim.ts), so the shortest throw
    // still takes a basket nearer than it lands: a raft pinned against the dock waited for ever with one 1.5 m off.
    const eye = obs.post.boons.some((b) => b.id === 'eagle') ? BOON.snap : 1;
    const nearBasket = Math.max(AIM.nearest, ((THROW.near * range) / (1 + AIM.slack * eye)) * COURIER.snapIn);
    if (held === 0) {
      aimAt = null;
      if (inRange(dock.basketX, dock.basketZ, nearBasket)) aimAt = { x: dock.basketX, z: dock.basketZ };
      else if (still || dock.s < obs.raft.s) {
        const onDeck = deckPoint(dock, bear.wx, bear.wz, COURIER.deckIn);
        if (inRange(onDeck.x, onDeck.z)) aimAt = onDeck;
        else {
          // A big pier close alongside: its near side is nearer than a throw can be, so further in, toward its middle.
          const dx = dock.x - bear.wx, dz = dock.z - bear.wz, len = Math.sqrt(dx * dx + dz * dz) || 1;
          const r = COURIER.near + 0.2;
          const inner = { x: bear.wx + (dx / len) * r, z: bear.wz + (dz / len) * r };
          if (dist(deckPoint(dock, inner.x, inner.z, COURIER.deckIn), inner) < 1e-6) aimAt = inner;
        }
      }
      if (!aimAt) return face(obs, dock.basketX, dock.basketZ, 0);
      if (facingOff(obs, aimAt.x, aimAt.z) > COURIER.facing) return face(obs, aimAt.x, aimAt.z, 0);
    }
    const goal = aimAt ?? { x: dock.basketX, z: dock.basketZ };
    const reach = Math.sqrt((goal.x - bear.wx) * (goal.x - bear.wx) + (goal.z - bear.wz) * (goal.z - bear.wz));
    const aim = Math.max(0, Math.min(1, (reach / range - THROW.near) / (THROW.far - THROW.near)));
    if (held < COURIER.wind) {
      held++;
      return { ...face(obs, goal.x, goal.z, BTN.THROW), aim };
    }
    held = 0;
    thrown = obs.tick;
    return face(obs, goal.x, goal.z, 0);
  }

  /**
   * Walks round to package `p` and picks it up. Grab takes the nearest thing in reach (what the bear faces first), so
   * it goes where `p` is the only package in reach, or failing that the nearest by a margin; in a pile it takes what
   * comes off the top, and deliver puts that by (collect).
   */
  function collect(obs: Observation, p: CargoObservation): InputFrame {
    const bear = obs.bear, at = p.deck!;
    const g = bear.grabbables;
    const would = g.find((x) => x.inReach && x.ahead) ?? g.find((x) => x.inReach);
    if (would?.kind === 'package' && would.id === p.id) return tap(obs, BTN.GRAB);
    const map = deckOf(obs);
    const reach = CARRY.reach * (obs.post.boons.some((b) => b.id === 'sticky') ? BOON.reach : 1);
    const margin = COURIER.grabMargin;
    const others = obs.cargo.filter((q) => q.id !== p.id && q.where === 'aboard' && q.deck);
    const own = (q: Spot) => dist(q, at) - halfOf(p.kind);
    const side = (q: Spot, o: CargoObservation) => dist(q, o.deck!) - halfOf(o.kind);
    const alone = (q: Spot) => own(q) <= reach - margin && others.every((o) => side(q, o) > reach + margin);
    // Facing it from q, Grab takes it if every other package in reach there and ahead is further off.
    const cone = cos(((CARRY.ahead + COURIER.coneMargin) * PI) / 180);
    const first = (q: Spot) => {
      const mine = own(q);
      if (mine > reach - margin) return false;
      const fx = at.x - q.x, fz = at.z - q.z, fl = Math.sqrt(fx * fx + fz * fz) || 1;
      return others.every((o) => {
        const sd = side(q, o);
        if (sd > reach + margin || sd > mine + margin) return true;
        const ox = o.deck!.x - q.x, oz = o.deck!.z - q.z, ol = Math.sqrt(ox * ox + oz * oz) || 1;
        return (ox * fx + oz * fz) / (ol * fl) < cone;
      });
    };
    const route = map.route(bear.x, bear.z, alone) ?? map.route(bear.x, bear.z, first);
    if (route && dist(route.end, bear) >= 0.15) return stepTo(obs, route, at);
    if (route) {
      const w = toWorld(obs, at.x, at.z);
      if (facingOff(obs, w[0], w[1]) > COURIER.facing) return face(obs, w[0], w[1], 0);
    }
    // In a pile or a crowd, with no spot to take it from: take what comes, to put it by. With nothing in reach,
    // straight at it.
    if (would) {
      if (obs.tick % 2 === 0) wrongGrabs++;
      return tap(obs, BTN.GRAB);
    }
    return walkTo(obs, at.x, at.z, 0.4);
  }

  /**
   * Puts down what it holds: in a net with room if there is one, else on a free spot, facing it; never by `avoid`
   * (the package it wants next, so as not to bury it again).
   */
  function stow(obs: Observation, avoid: Spot | null = null): InputFrame {
    const bear = obs.bear;
    // What it carries is not on the deck, so not in the way.
    const map = deckOf(obs);
    const holding = bear.carrying?.kind === 'package' ? bear.carrying.id : -2;
    if (holding !== stowFor || obs.tick > stowTick + 1) {
      stowFor = holding;
      stowSince = obs.tick;
    }
    stowTick = obs.tick;
    // Long at it: down wherever it faces, as long as that is on the deck.
    if (obs.tick - stowSince > COURIER.stowTicks) {
      const ax = bear.x - sin(bear.yaw - obs.raft.yaw) * CARRY.putDown, az = bear.z - cos(bear.yaw - obs.raft.yaw) * CARRY.putDown;
      if (map.deck[map.nearest(ax, az)] && map.on(ax, az)) return tap(obs, BTN.GRAB);
    }
    const away = (q: Spot) => !avoid || dist(q, avoid) > 1;
    const nets = obs.post.deck.nets.filter((n) => n.room > 0 && away(n)).sort((a, b) => dist(a, bear) - dist(b, bear));
    const [mx, mz] = deckMiddle(obs);
    const spot = nets[0] ?? freeAway(map, mx, mz, away);
    if (!spot) return tap(obs, BTN.GRAB);
    const r = dist(spot, bear);
    const down = CARRY.putDown;
    if (Math.abs(r - down) <= 0.2) {
      const w = toWorld(obs, spot.x, spot.z);
      if (facingOff(obs, w[0], w[1]) > COURIER.aimDown) return face(obs, w[0], w[1], 0);
      return tap(obs, BTN.GRAB);
    }
    const route = map.route(bear.x, bear.z, (q) => Math.abs(dist(q, spot) - down) <= 0.12);
    if (route) return stepTo(obs, route, spot);
    return walkTo(obs, spot.x, spot.z, 0.4);
  }

  /**
   * Moored with time to spare: what lies loose goes under a net with room (a crate of chickens first, as a net keeps
   * it shut), a few tries and seconds at most. In a hurry, only the chickens.
   */
  function tidyUp(obs: Observation, hurry: boolean): InputFrame | null {
    const bear = obs.bear;
    const room = obs.post.deck.nets.some((n) => n.room > 0);
    if (tidyUntil < 0) tidyUntil = obs.tick + COURIER.tidyTicks;
    if (bear.carrying) return room ? stow(obs) : null;
    if (!room || tidied >= COURIER.tidyTries || obs.tick > tidyUntil) return null;
    const loose = obs.cargo.filter((p) => p.where === 'aboard' && !p.netted && p.deck && owedAnywhere(obs, p.id) &&
      p.kind !== 'heavy' && (!hurry || p.kind === 'live'));
    if (!loose.length) return null;
    const first = (p: CargoObservation) => (p.kind === 'live' ? 0 : 1);
    const p = loose.sort((a, b) => first(a) - first(b) || dist(a.deck!, bear) - dist(b.deck!, bear))[0];
    const g = bear.grabbables;
    const would = g.find((x) => x.inReach && x.ahead) ?? g.find((x) => x.inReach);
    if (would?.kind === 'package' && would.id === p.id) tidied++;
    return collect(obs, p);
  }

  /**
   * Moored with a heavy package for `dock` in its paws: to the free spot on the deck nearest the dock's deck, facing
   * straight across to it, and Grab, which heaves it up onto the dock. A dock lying too far off for that is given up
   * on for heavy packages (noHeave) and the package put by.
   */
  function heave(obs: Observation, dock: DockView): InputFrame {
    const bear = obs.bear;
    const map = deckOf(obs);
    const near = deckPoint(dock, obs.raft.x, obs.raft.z, 0.3);
    const [tx, tz] = toRaft(obs, near.x, near.z);
    const spot = map.freeNearest(tx, tz);
    if (spot && dist(spot, bear) > 0.2) {
      const go = goTo(obs, spot, 0.2, map);
      if (go) return go;
    }
    const across = deckPoint(dock, bear.wx, bear.wz, 0);
    const gap = Math.sqrt((across.x - bear.wx) * (across.x - bear.wx) + (across.z - bear.wz) * (across.z - bear.wz));
    if (gap > CARRY.putUpReach * COURIER.heaveIn) {
      noHeave.add(dock.id);
      return stow(obs);
    }
    const aim = deckPoint(dock, bear.wx, bear.wz, 0.3);
    if (facingOff(obs, aim.x, aim.z) > COURIER.facing) return face(obs, aim.x, aim.z, 0);
    return tap(obs, BTN.GRAB);
  }

  /** Tied up with chickens loose: to the nearest, and Grab once it is in reach. */
  function catchChicken(obs: Observation, loose: ChickenObservation[]): InputFrame {
    const bear = obs.bear;
    const c = loose.slice().sort((a, b) => dist(a.deck!, bear) - dist(b.deck!, bear))[0];
    const reach = Math.sqrt((c.x - bear.wx) * (c.x - bear.wx) + (c.z - bear.wz) * (c.z - bear.wz));
    if (reach < LIVE.catch * COURIER.catchIn) return tap(obs, BTN.GRAB);
    return goTo(obs, c.deck!, LIVE.catch * COURIER.catchIn * 0.7) ?? walkTo(obs, c.deck!.x, c.deck!.z, 0.4);
  }

  /**
   * Back to the tiller from about the deck: round the packages in the way (a straight walk pushes against the first for
   * ever), and over them with a hop when they wall it in, as a crate of chickens and a stove across the bow can.
   */
  function backToTiller(obs: Observation): InputFrame {
    const bear = obs.bear;
    // Use works what the bear faces first, and a dock's post is in reach from 3 m: by one, a bear in reach of the grip
    // but facing the post would tie up, the next Use cast off again, and so on for ever. It turns to the grip first.
    if (bear.onRaft && bear.state === 'ground' && bear.nearTiller && bear.nearUsable !== 'tiller') {
      headwayTick = -1;
      const [gx, gz] = toWorld(obs, obs.tiller.x, obs.tiller.z);
      if (facingOff(obs, gx, gz) > COURIER.facing) return face(obs, gx, gz, 0);
      return walkTo(obs, obs.tiller.x, obs.tiller.z, 0.4);
    }
    if (!bear.onRaft || bear.state !== 'ground' || bear.nearTiller) {
      headwayTick = -1;
      return toTiller(obs);
    }
    return hopping(obs, goTo(obs, obs.tiller, COURIER.tillerIn) ?? toTiller(obs));
  }

  /**
   * Walking `go` about the deck: once it has made no headway for `walled` ticks (packages wall it in, or the way it
   * finds between them is too tight to pass), a hop over them every `hopEvery` ticks.
   */
  function hopping(obs: Observation, go: InputFrame): InputFrame {
    const still = stalled(obs);
    if (still > COURIER.walled && still % COURIER.hopEvery === 0) return { ...go, buttons: go.buttons | BTN.JUMP };
    return go;
  }

  /** Ticks the bear has been walking without headway: a walk resumed after a break starts its count afresh. */
  function stalled(obs: Observation): number {
    const bear = obs.bear;
    if (headwayTick < 0 || obs.tick - backTick > 1 || dist(headway, bear) > 0.15) {
      headway = { x: bear.x, z: bear.z };
      headwayTick = obs.tick;
    }
    backTick = obs.tick;
    return obs.tick - headwayTick;
  }

  /** Walks the deck toward `spot` round what is in the way; null once within `within` m of it. */
  function goTo(obs: Observation, spot: Spot, within: number, map: DeckMap = deckOf(obs)): InputFrame | null {
    const bear = obs.bear;
    if (dist(spot, bear) <= within) return null;
    const route = map.route(bear.x, bear.z, (q) => dist(q, spot) <= Math.max(within, 0.13));
    if (route) return stepTo(obs, route, spot);
    return walkTo(obs, spot.x, spot.z, 0.4);
  }

  /**
   * Turns the bear to face (wx, wz) with a nudge of the stick toward it, only while it faces away by more than
   * COURIER.facing (pushing on at the deck's edge would step it over), and `buttons`.
   */
  function face(obs: Observation, wx: number, wz: number, buttons: number): InputFrame {
    const bear = obs.bear;
    const turned = Math.abs(wrapAngle(bear.yaw - lastYaw)) > 0.005;
    lastYaw = bear.yaw;
    stall = obs.tick === faceTick + 1 && !turned ? stall + 1 : 0;
    faceTick = obs.tick;
    if (facingOff(obs, wx, wz) <= COURIER.facing) {
      backTo = null;
      return { mx: 0, my: 0, buttons, aim: 0 };
    }
    // Stepping back from what it pushed against.
    if (backTo && obs.tick < backUntil) return { ...walkTo(obs, backTo.x, backTo.z, 0.4), buttons };
    backTo = null;
    if (stall > COURIER.stall) {
      // The free point a short step away that is furthest from where it wants to face.
      const map = deckOf(obs);
      const [tx, tz] = toRaft(obs, wx, wz);
      let best: Spot | null = null, bestD = -1;
      for (let n = 0; n < map.free.length; n++) {
        if (!map.free[n]) continue;
        const q = map.spot(n);
        const step = dist(q, bear);
        const d = (q.x - tx) * (q.x - tx) + (q.z - tz) * (q.z - tz);
        if (step >= 0.25 && step <= 0.6 && d > bestD) {
          bestD = d;
          best = q;
        }
      }
      stall = 0;
      if (best) {
        backTo = best;
        backUntil = obs.tick + COURIER.back;
        return { ...walkTo(obs, best.x, best.z, 0.4), buttons };
      }
    }
    const dx = wx - bear.wx, dz = wz - bear.wz;
    const len = Math.sqrt(dx * dx + dz * dz) || 1;
    // The bear turns only once it moves fast enough: under a heavy load the same nudge moves it slower.
    const nudge = COURIER.nudge / (bear.carry === 'heavy' ? (obs.post.boons.some((b) => b.id === 'back') ? BOON.heavySpeed : CARRY.heavySpeed) : 1);
    const stick = worldToStick((dx / len) * nudge, (dz / len) * nudge, obs.viewYaw);
    return { mx: stick.mx, my: stick.my, buttons, aim: 0 };
  }
}

/**
 * A step along a route: toward its next point, or (that one underfoot, as when the grid point nearest the bear
 * already meets the goal) its end, or failing that `goal` itself, so it never stands still on the way.
 */
function stepTo(obs: Observation, route: { next: Spot; end: Spot }, goal: Spot): InputFrame {
  const bear = obs.bear;
  const to = dist(route.next, bear) > 0.06 ? route.next : dist(route.end, bear) > 0.06 ? route.end : goal;
  return walkTo(obs, to.x, to.z, 0.4);
}

/** The packages aboard (or in the bear's paws) of contracts taken for dock `id`. */
function packagesFor(obs: Observation, id: number): CargoObservation[] {
  const out: CargoObservation[] = [];
  for (const c of obs.post.contracts) {
    if (c.state !== 'taken' || c.dock !== id) continue;
    const p = obs.cargo.find((q) => q.id === c.pkg);
    if (p && p.where === 'aboard' && p.deck) out.push(p);
  }
  return out;
}

/** Whether the bear holds a package of a contract taken for dock `id`. */
function isCarryingFor(obs: Observation, id: number): boolean {
  const c = obs.bear.carrying;
  return c?.kind === 'package' && obs.post.contracts.some((k) => k.state === 'taken' && k.dock === id && k.pkg === c.id);
}

/** Chickens loose on the deck whose crate is still owed somewhere. */
function chickensOwed(obs: Observation): ChickenObservation[] {
  return obs.chickens.filter((c) => c.deck && owedAnywhere(obs, c.crate));
}

/** Whether package `id` still has a recipient waiting down the river. */
function owedAnywhere(obs: Observation, id: number): boolean {
  return obs.post.contracts.some((k) => k.state === 'taken' && k.pkg === id);
}

/** m from a package's middle to its furthest side across the deck. */
function halfOf(kind: string): number {
  const spec = PACKAGES[kind as PackageKind];
  return spec ? Math.max(spec.size[0], spec.size[2]) / 2 : 0.25;
}

function nearestOf(obs: Observation, list: CargoObservation[]): CargoObservation {
  return list.slice().sort((a, b) => dist(a.deck!, obs.bear) - dist(b.deck!, obs.bear) || a.id - b.id)[0];
}

function dist(a: Spot, b: Spot): number {
  return Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.z - b.z) * (a.z - b.z));
}

/** How far (degrees) the bear's facing is from the way to (wx, wz). */
function facingOff(obs: Observation, wx: number, wz: number): number {
  return Math.abs(wrapAngle(atan2(-(wx - obs.bear.wx), -(wz - obs.bear.wz)) - obs.bear.yaw)) * (180 / PI);
}

/** A button pressed on every other tick (the sim acts on a press), the stick let go. */
function tap(obs: Observation, button: number): InputFrame {
  return { ...NEUTRAL, buttons: obs.tick % 2 === 0 ? button : 0 };
}

/** The raft's frame from the world: its origin found from the bear's place in both, and its yaw. */
function toRaft(obs: Observation, wx: number, wz: number): [number, number] {
  const b = obs.bear, c = cos(obs.raft.yaw), s = sin(obs.raft.yaw);
  const ox = b.wx - (b.x * c + b.z * s), oz = b.wz - (-b.x * s + b.z * c);
  const dx = wx - ox, dz = wz - oz;
  return [dx * c - dz * s, dx * s + dz * c];
}

/** And back: a spot on the deck in the world. */
function toWorld(obs: Observation, x: number, z: number): [number, number] {
  const b = obs.bear, c = cos(obs.raft.yaw), s = sin(obs.raft.yaw);
  const dx = x - b.x, dz = z - b.z;
  return [b.wx + dx * c + dz * s, b.wz - dx * s + dz * c];
}

/** The free spot nearest (x, z) that `ok` allows, else the free spot nearest it. */
function freeAway(map: DeckMap, x: number, z: number, ok: (q: Spot) => boolean): Spot | null {
  let best: Spot | null = null, bestD = Infinity;
  for (let n = 0; n < map.free.length; n++) {
    if (!map.free[n]) continue;
    const q = map.spot(n);
    const d = (q.x - x) * (q.x - x) + (q.z - z) * (q.z - z);
    if (ok(q) && d < bestD) {
      bestD = d;
      best = q;
    }
  }
  return best ?? map.freeNearest(x, z);
}

/** The middle of the deck in the raft's frame. */
function deckMiddle(obs: Observation): [number, number] {
  return toRaft(obs, obs.raft.x, obs.raft.z);
}

/** The point of a dock's deck nearest (wx, wz), `inset` m in from the deck's edges (world). */
function deckPoint(dock: DockView, wx: number, wz: number, inset: number): Spot {
  // The deck's middle and its axes: across the river ((-tz, tx), toward the right bank) and along it.
  const rx = wx - dock.x, rz = wz - dock.z;
  const ha = Math.max(0, (dock.reach + 1) / 2 - inset), hl = Math.max(0, dock.length / 2 - inset);
  const a = Math.max(-ha, Math.min(ha, -rx * dock.tz + rz * dock.tx));
  const l = Math.max(-hl, Math.min(hl, rx * dock.tx + rz * dock.tz));
  return { x: dock.x - dock.tz * a + dock.tx * l, z: dock.z + dock.tx * a + dock.tz * l };
}

/**
 * Where to stand to reach a dock's mooring post: the spot on the deck nearest it with room to squeeze in between the
 * packages (closer to them than a walk round keeps).
 */
function postSpot(obs: Observation, dock: DockView, map: DeckMap): Spot {
  const [px, pz] = toRaft(obs, dock.postX, dock.postZ);
  const blocks = obs.cargo.filter((p) => p.where === 'aboard' && p.deck).map((p) => p.deck!);
  const room = COURIER.squeeze * COURIER.squeeze;
  let best: Spot | null = null, bestD = Infinity;
  for (let n = 0; n < map.deck.length; n++) {
    if (!map.deck[n]) continue;
    const q = map.spot(n);
    if (blocks.some((b) => (b.x - q.x) * (b.x - q.x) + (b.z - q.z) * (b.z - q.z) < room)) continue;
    const d = (q.x - px) * (q.x - px) + (q.z - pz) * (q.z - pz);
    if (d < bestD) {
      bestD = d;
      best = q;
    }
  }
  return best ?? map.freeNearest(px, pz) ?? { x: px, z: pz };
}

/**
 * Calm enough to leave the line or the tiller for an encounter from the raft to `to` m along (and `calmAfter` m on):
 * slow water at the raft, and no rock, strainer or real turn of the river in the way.
 */
function calm(obs: Observation, to: number): boolean {
  const r = obs.raft, river = obs.river;
  if (r.flowSpeed > MEETS.calmFlow) return false;
  const s0 = r.s - r.length, s1 = Math.max(to, r.s) + MEETS.calmAfter;
  if (boulderWindow(river.boulders, s0, s1).length > 0 || river.strainers.some((st) => st.s1 > s0 && st.s0 < s1)) return false;
  return Math.abs(wrapAngle(river.heading(s1) - river.heading(r.s))) < MEETS.calmTurn;
}

/**
 * The tick's pick on the open board, or 0: at the post office the best-paying contracts while more may be taken;
 * at a landing the boon it likes best, then nets for the packages it will carry and pieces for a worn raft, then
 * contracts; then done.
 */
function pick(obs: Observation, tried: Set<string>): number {
  const post = obs.post, offers = post.offers;
  if (!offers) return 0;
  // One pick every other tick, so each lands before the next is chosen.
  if (obs.tick % 2 !== 1) return 0;
  const key = (kind: string, i: number) => `${offers.board}:${post.leg}:${post.moored}:${kind}:${i}`;
  const fresh = (kind: string, i: number) => {
    if (tried.has(key(kind, i))) return false;
    tried.add(key(kind, i));
    return true;
  };
  if (offers.boons && offers.boonPicked === null) {
    const ids = offers.boons.map((b) => b.id);
    for (const id of COURIER.boons) {
      const i = ids.indexOf(id);
      if (i >= 0 && fresh('boon', i)) return CHOICE.BOON + i;
    }
  }
  if (offers.shop) {
    const aboard = obs.cargo.filter((p) => p.where === 'aboard' && owedAnywhere(obs, p.id)).length;
    const coming = Math.min(offers.take, offers.contracts.filter((c) => c.state === 'offered').length);
    const room = post.deck.nets.reduce((n, x) => n + x.room, 0);
    const worn = obs.raft.cellsLost > 0 || obs.raft.weakest < 0.4;
    let coins = post.coins;
    for (let i = 0; i < offers.shop.length; i++) {
      const item = offers.shop[i];
      if (item.sold || item.price > coins) continue;
      // A mast or an anchor it leaves on the shelf: it works no station but the tiller, and a sail left set would
      // break at the first low bridge. An iron-banded log is a float like any other. The trader's swap is what it
      // tied up there for.
      const want = item.swap !== undefined || (item.piece === 'net' && aboard + coming > room) ||
        ((item.piece === 'log' || item.piece === 'barrel' || item.piece === 'iron') && worn) ||
        ((item.piece === 'bumper' || item.piece === 'lantern') && coins - item.price >= COURIER.spare);
      if (want && fresh('shop', i)) {
        coins -= item.price;
        return CHOICE.SHOP + i;
      }
    }
  }
  if (offers.take > 0) {
    // By what each will pay on arrival, a perishable's less what it loses on the way.
    const value = (c: { kind: string; worth: number }) => c.worth * (c.kind === 'perishable' ? COURIER.spoilWeight : 1);
    const order = offers.contracts.map((c, i) => ({ c, i })).filter((x) => x.c.state === 'offered')
      .sort((a, b) => value(b.c) - value(a.c) || a.c.dock - b.c.dock);
    for (const { i } of order) if (fresh('contract', i)) return CHOICE.CONTRACT + i;
  }
  return CHOICE.DONE;
}
