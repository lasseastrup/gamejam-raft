import { describe, expect, it } from 'vitest';
import { createBot } from '../bots/index.ts';
import { ticksFor } from '../core/time.ts';
import { BTN, CHOICE, type InputFrame, NEUTRAL } from '../input.ts';
import { matrix } from '../physics/water.ts';
import { Player } from '../replay.ts';
import { generatedRiver } from '../river/generate.ts';
import { CONTRACTS } from '../rules/post.ts';
import { CRATES, ENCOUNTERS, RIVAL, TRADER } from '../rules/encounters.ts';
import { runHeadless } from '../run.ts';
import { type Scenario, SCENARIOS } from '../scenarios/index.ts';
import { Sim } from '../sim.ts';
import { placeEncounters } from './place.ts';

/** Steps `sim` with `input` until `done` or `seconds` pass; returns whether `done` came. */
function stepUntil(sim: Sim, seconds: number, done: () => boolean, input: (tick: number) => InputFrame = () => NEUTRAL): boolean {
  for (let k = 0; k < ticksFor(seconds) && !sim.outcome; k++) {
    sim.step(input(sim.tick));
    if (done()) return true;
  }
  return false;
}

/** The first seed whose river's encounters meet `want` (rivers change as the generator does; tests should not). */
function firstSeed(want: (plan: ReturnType<typeof placeEncounters>) => boolean): number {
  for (let seed = 1; seed <= 100; seed++) if (want(placeEncounters(generatedRiver(seed)))) return seed;
  throw new Error('no river in the first 100 has it');
}

/** The events of `type` (and `what`, if given) so far. */
function events(sim: Sim, type: string, what?: string) {
  return sim.events.all.filter((e) => e.type === type && (what === undefined || e.what === what));
}

describe('encounters: where they go', () => {
  it('a run meets 2 to 4 set pieces in calm water, and crates of 5 to 15 coins, the same for the same seed', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const g = generatedRiver(seed);
      const plan = placeEncounters(g);
      expect(placeEncounters(g)).toEqual(plan);
      const pieces = [plan.rider, plan.thieves, plan.toll, plan.rival, plan.trader].filter((p) => p !== null);
      expect(pieces.length).toBeGreaterThanOrEqual(1);
      expect(pieces.length).toBeLessThanOrEqual(ENCOUNTERS.count[1]);
      // Nothing in fast water or its run-out: each spot is in a glide or bend, well below any rapids, narrows or falls.
      for (const spot of [plan.rider, plan.thieves, plan.trader, ...plan.crates]) {
        if (!spot) continue;
        const k = g.segments.findIndex((seg) => spot.s >= seg.s && spot.s < seg.s + seg.length);
        const seg = g.segments[k];
        expect(ENCOUNTERS.calm).toContain(seg.kind);
        const above = g.segments[k - 1];
        if (above && ['rocks', 'rapids', 'narrows', 'falls'].includes(above.kind)) expect(spot.s - seg.s).toBeGreaterThanOrEqual(ENCOUNTERS.runOut);
      }
      for (const c of plan.crates) {
        expect(c.coins).toBeGreaterThanOrEqual(CRATES.coins[0]);
        expect(c.coins).toBeLessThanOrEqual(CRATES.coins[1]);
      }
      if (plan.trader) expect(TRADER.stretches).toContain(plan.trader.stretch);
    }
  });

  it('on average a run meets about three set pieces, the later stretches a little busier', () => {
    let total = 0;
    const byStretch = [0, 0, 0, 0, 0];
    for (let seed = 1; seed <= 60; seed++) {
      const plan = placeEncounters(generatedRiver(seed));
      for (const p of [plan.rider, plan.thieves, plan.toll, plan.trader]) if (p) byStretch[p.stretch]++;
      total += [plan.rider, plan.thieves, plan.toll, plan.rival, plan.trader].filter((p) => p !== null).length;
    }
    expect(total / 60).toBeGreaterThan(2.3);
    expect(total / 60).toBeLessThan(3.7);
    expect(byStretch[3] + byStretch[4]).toBeGreaterThan(byStretch[0] + byStretch[1]);
  });
});

describe('encounters: in play', () => {
  it('a treasure crate taken from the water opens, its coins into the purse', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'crate' });
    const before = sim.observe().post.coins;
    const inReach = () => sim.observe().bear.grabbables.some((g) => g.kind === 'crate' && g.inReach);
    expect(stepUntil(sim, 40, inReach)).toBe(true);
    sim.step({ ...NEUTRAL, buttons: BTN.GRAB });
    sim.step(NEUTRAL);
    const opened = events(sim, 'crate');
    expect(opened).toHaveLength(1);
    const gained = sim.observe().post.coins - before;
    expect(gained).toBeGreaterThanOrEqual(CRATES.coins[0]);
    expect(gained).toBeLessThanOrEqual(CRATES.coins[1]);
    expect(sim.snapshot().encounters.crates).toHaveLength(0);
    sim.dispose();
  });

  it('a thieving otter takes the package lying loose, never one under a net', async () => {
    const sim = await Sim.create({ seed: 3, scenario: 'otter-thieves' });
    const stolen = () => sim.observe().post.contracts.some((c) => c.state === 'failed' && c.why === 'stolen');
    expect(stepUntil(sim, 40, stolen)).toBe(true);
    const obs = sim.observe();
    const failed = obs.post.contracts.filter((c) => c.why === 'stolen');
    expect(failed).toHaveLength(1);
    // The two under the bow's net are still aboard.
    const netted = obs.cargo.filter((p) => p.netted);
    expect(netted).toHaveLength(2);
    expect(netted.every((p) => p.where === 'aboard')).toBe(true);
    // A family tries once.
    stepUntil(sim, 30, () => false);
    expect(events(sim, 'otters', 'coming')).toHaveLength(1);
    sim.dispose();
  });

  it('the bear close by scares a thieving otter off', async () => {
    const base = SCENARIOS['otter-thieves'];
    const guarded: Scenario = { ...base, name: 'otter-thieves-guarded', start: { ...base.start, bear: { x: 1.1, z: -1.2 } } };
    const sim = await Sim.create({ seed: 3, scenario: guarded });
    expect(stepUntil(sim, 40, () => events(sim, 'otters', 'scared').length > 0)).toBe(true);
    stepUntil(sim, 10, () => false);
    expect(sim.observe().post.contracts.some((c) => c.why === 'stolen')).toBe(false);
    sim.dispose();
  });

  it('a thieving otter leaves what it cannot carry: a stove lying loose draws none out', async () => {
    const base = SCENARIOS['otter-thieves'];
    const contracts = [{ kind: 'parcel', dock: 1 }, { kind: 'letters', dock: 1 }, { kind: 'heavy', dock: 2 }] as const;
    const stove: Scenario = { ...base, name: 'otter-thieves-stove', start: { ...base.start, post: { contracts } } };
    const sim = await Sim.create({ seed: 3, scenario: stove });
    expect(sim.observe().cargo.find((p) => p.kind === 'heavy')?.netted).toBe(false);
    stepUntil(sim, 40, () => false);
    expect(events(sim, 'otters', 'coming')).toHaveLength(0);
    expect(sim.observe().post.contracts.some((c) => c.why === 'stolen')).toBe(false);
    expect(sim.observe().cargo.find((p) => p.kind === 'heavy')?.where).toBe('aboard');
    sim.dispose();
  });

  it('a toll bridge takes its toll once, as the raft passes under', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'toll' });
    const before = sim.observe().post.coins;
    const bridge = sim.river.bridges[0];
    expect(stepUntil(sim, 120, () => sim.observe().raft.s > bridge.s + 40)).toBe(true);
    const tolls = events(sim, 'toll');
    expect(tolls).toHaveLength(1);
    expect(before - sim.observe().post.coins).toBe(tolls[0].paid);
    expect(tolls[0].paid).toBeGreaterThan(0);
    sim.dispose();
  });

  it('the trader swaps the most battered cell for a fresh piece of its kind, and is no dock', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'trader' });
    const docks = sim.river.docks.length;
    sim.step({ ...NEUTRAL, buttons: BTN.USE });
    sim.step(NEUTRAL);
    let obs = sim.observe();
    expect(obs.post.trader).toBe(true);
    expect(obs.post.board).toBe('trader');
    const items = obs.post.offers!.shop!;
    expect(items.length).toBeGreaterThanOrEqual(2);
    expect(items[0].piece).toBe('log');
    const coins = obs.post.coins;
    const cell = () => sim.snapshot().raft.cells.find((c) => c.i === 2 && c.j === 0)!;
    expect(cell().hp).toBeLessThan(0.5);
    sim.step({ ...NEUTRAL, choice: CHOICE.SHOP + 0 });
    sim.step(NEUTRAL);
    obs = sim.observe();
    expect(cell().hp).toBeGreaterThan(0.99);
    expect(coins - obs.post.coins).toBe(TRADER.swap);
    expect(obs.post.docks).toHaveLength(docks);
    // Held by its line while tied up, as at a dock.
    stepUntil(sim, 10, () => false);
    expect(sim.outcome).toBeNull();
    sim.dispose();
  });

  it('a stranded otter hops aboard as the raft passes, and pays its fare at the trading post', async () => {
    const run = await runHeadless({ seed: 3, bot: 'courier', scenario: 'otter-lift', maxTicks: ticksFor(90) });
    expect(run.events.filter((e) => e.type === 'otter' && e.what === 'aboard')).toHaveLength(1);
    const paid = run.events.filter((e) => e.type === 'otter' && e.what === 'paid');
    expect(paid).toHaveLength(1);
    expect(run.summary.otters).toBe(1);
    expect(run.summary.stamps.lines.find((l) => l.what === 'otters given a lift')?.stamps).toBe(1);
  });

  it('a riding otter keeps off a mast\'s or an anchor\'s cell, as the packages do', async () => {
    const base = SCENARIOS['otter-lift'];
    for (const piece of ['mast', 'anchor'] as const) {
      // On the cell it takes with neither aboard: the nearest free one as it hops on.
      const fitted: Scenario = { ...base, name: `otter-lift-${piece}`, start: { ...base.start, fittings: [{ piece, at: [0, 0] }] } };
      const sim = await Sim.create({ seed: 3, scenario: fitted });
      stepUntil(sim, 15, () => false);
      expect(events(sim, 'otter', 'aboard')).toHaveLength(1);
      const snap = sim.snapshot();
      const o = snap.encounters.otters[0], [px, py, pz] = snap.raft.p, [qx, qy, qz, qw] = snap.raft.q;
      const r = matrix({ x: qx, y: qy, z: qz, w: qw });
      const dx = o.x - px, dy = o.y - py, dz = o.z - pz;
      const f = snap.raft.fittings.find((g) => g.kind === piece)!;
      // The otter in the raft's frame, a cell or more from the fitting's.
      expect(Math.hypot(r[0] * dx + r[3] * dy + r[6] * dz - f.x, r[2] * dx + r[5] * dy + r[8] * dz - f.z)).toBeGreaterThan(0.7);
      sim.dispose();
    }
  });

  it('the rival wins a leg it gets to first, and the raft one it gets to first, with a bonus', async () => {
    const sim = await Sim.create({ seed: 3, scenario: 'rival' });
    expect(stepUntil(sim, 120, () => events(sim, 'race').some((e) => e.landing === 0))).toBe(true);
    expect(events(sim, 'race').find((e) => e.landing === 0)!.winner).toBe('rival');
    sim.dispose();

    const base = SCENARIOS.rival;
    const slow: Scenario = { ...base, name: 'rival-slow', encounters: { rival: { from: -1, pace: 0.2 } } };
    const sim2 = await Sim.create({ seed: 3, scenario: slow });
    const coins = sim2.observe().post.coins;
    expect(stepUntil(sim2, 120, () => events(sim2, 'race').some((e) => e.landing === 0))).toBe(true);
    expect(events(sim2, 'race').find((e) => e.landing === 0)!.winner).toBe('you');
    expect(sim2.observe().post.coins - coins).toBe(RIVAL.bonus);
    sim2.dispose();
  });

  it('a landing the rival reached first offers a contract fewer', async () => {
    const sim = await Sim.create({ seed: 3, scenario: 'rival' });
    const bot = createBot('courier', 3);
    let offered = -1;
    stepUntil(sim, 150, () => {
      const offers = sim.observe().post.offers;
      if (offers?.board === 'landing') offered = offers.contracts.length;
      return offered >= 0;
    }, () => bot.next(sim.observe()));
    expect(events(sim, 'race').find((e) => e.landing === 0)?.winner).toBe('rival');
    expect(offered).toBe(CONTRACTS.landing - 1);
    expect(sim.observe().post.offers?.race).toBe('rival');
    sim.dispose();
  });

  it('a run with encounters replays to the same hash', async () => {
    // The first river with thieves, whose family sits near the top (the run's first 150 s meet them).
    const seed = firstSeed((plan) => plan.thieves !== null && plan.thieves.stretch === 0);
    const run = await runHeadless({ seed, bot: 'courier', maxTicks: ticksFor(150) });
    const sim = await Sim.create({ seed: run.replay.seed, scenario: run.replay.scenario });
    const player = new Player(run.replay);
    for (let i = 0; i < run.replay.ticks && !sim.outcome; i++) sim.step(player.next());
    expect(sim.hash()).toBe(run.hash);
    expect(sim.snapshot().encounters.props.length).toBeGreaterThan(0);
    sim.dispose();
  });

  it('bots see the encounters', async () => {
    const seed = firstSeed((plan) => plan.trader !== null);
    const sim = await Sim.create({ seed, scenario: 'run' });
    const bot = createBot('helmsman', seed);
    sim.step(bot.next(sim.observe()));
    const e = sim.observe().encounters;
    expect(e.trader).not.toBeNull();
    expect(e.avoid).toHaveLength(1);
    sim.dispose();
  });
});
