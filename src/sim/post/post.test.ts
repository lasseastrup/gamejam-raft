import { describe, expect, it } from 'vitest';
import { createBot } from '../bots/index.ts';
import { ticksFor } from '../core/time.ts';
import { BTN, CHOICE, decode, encode, type InputFrame, NEUTRAL, quantize, sameInput } from '../input.ts';
import { Player, Recorder } from '../replay.ts';
import { CLOCK, COINS, CONTRACTS, POSTCARDS, PURSE, STAMPS, UNLOCKS } from '../rules/post.ts';
import { RUN } from '../rules/run.ts';
import { generatedRiver } from '../river/generate.ts';
import { Sim } from '../sim.ts';
import { aimAtBasket } from './aim.ts';
import { offerContracts, recipients } from './contracts.ts';
import { postcardsFor, stampsFor, unlockSet } from './stamps.ts';
import { Rng } from '../core/rng.ts';

/** Steps `sim` `n` ticks with `input`. */
function run(sim: Sim, n: number, input: InputFrame = NEUTRAL): void {
  for (let i = 0; i < n && !sim.outcome; i++) sim.step(input);
}

/** A pick on the open board, for one tick, then a neutral tick so the next pick is a fresh one. */
function choose(sim: Sim, choice: number): void {
  sim.step({ ...NEUTRAL, choice });
  sim.step(NEUTRAL);
}

describe('choices in the InputFrame', () => {
  it('quantise, encode and decode with the choice, and leave a frame without one as it was', () => {
    const q = quantize({ mx: 0.5, my: 0, buttons: BTN.USE, aim: 0, choice: CHOICE.CONTRACT + 2 });
    expect(q.choice).toBe(CHOICE.CONTRACT + 2);
    expect(decode(encode(q))).toEqual(q);
    expect(encode(q)).toHaveLength(5);
    const plain = quantize({ mx: 0.5, my: 0, buttons: 0, aim: 0, choice: 0 });
    expect('choice' in plain).toBe(false);
    expect(encode(plain)).toHaveLength(4);
    expect(decode([0, 0, 0, 0])).toEqual({ mx: 0, my: 0, buttons: 0, aim: 0 });
    expect(sameInput(plain, { ...plain, choice: 1 })).toBe(false);
    expect(quantize({ ...NEUTRAL, choice: 999 }).choice).toBe(255);
  });

  it('are recorded and played back, and the run replays to the same hash', async () => {
    const sim = await Sim.create({ seed: 4 });
    const rec = new Recorder(sim.seed, sim.scenario, sim.unlocks);
    const picks = [CHOICE.CONTRACT + 1, CHOICE.CONTRACT + 3, CHOICE.CONTRACT + 1, CHOICE.CONTRACT, CHOICE.DONE];
    for (let i = 0; i < 300; i++) {
      const input = { ...NEUTRAL, choice: i % 10 === 5 ? picks[(i - 5) / 10] ?? 0 : 0 };
      rec.push(input);
      sim.step(input);
    }
    const replay = rec.replay();
    const again = await Sim.create({ seed: replay.seed, scenario: replay.scenario, unlocks: replay.unlocks });
    const player = new Player(JSON.parse(JSON.stringify(replay)));
    for (let i = 0; i < replay.ticks; i++) again.step(player.next());
    expect(again.hash()).toBe(sim.hash());
    expect(again.snapshot().post.contracts.length).toBe(2);
    sim.dispose();
    again.dispose();
  });
});

describe('stamps', () => {
  it('pay 1 a delivery, 1 more a basket throw, 2 a stretch passed and 5 for the harbour, even for a failed run', () => {
    const line = { contract: 0, kind: 'parcel', recipient: 'x', how: 'basket' as const, condition: 1, paid: 20, s: 10 };
    const won = stampsFor({ deliveries: [line, { ...line, how: 'dock' }], basketThrows: 1, stretchesPassed: 3, reachedHarbour: true });
    expect(won.total).toBe(2 * STAMPS.delivery + STAMPS.basket + 3 * STAMPS.stretch + STAMPS.harbour);
    const lost = stampsFor({ deliveries: [], basketThrows: 0, stretchesPassed: 1, reachedHarbour: false });
    expect(lost.total).toBe(STAMPS.stretch);
    expect(won.lines.map((l) => l.what)).toEqual(lost.lines.map((l) => l.what));
  });

  it('buy unlocks a run takes as options, and unknown ones are dropped', () => {
    expect(unlockSet(['purse', 'nonsense', 'otter'])).toEqual(new Set(['purse', 'otter']));
    for (const u of UNLOCKS) expect(u.cost).toBeGreaterThanOrEqual(10);
    for (const u of UNLOCKS) expect(u.cost).toBeLessThanOrEqual(60);
  });
});

describe('postcards', () => {
  const line = (recipient: string, condition = 1) =>
    ({ contract: 0, kind: 'parcel', recipient, how: 'dock' as const, condition, paid: 10, s: 10 });

  it('come one a recipient a run, from every recipient a package reached whole, in the order of the deliveries', () => {
    expect(POSTCARDS.perRecipient).toBe(1);
    const cards = postcardsFor({ deliveries: [line('Old Burdock'), line('Granny Bramble'), line('Old Burdock'), line('Doctor Willow')] });
    expect(cards).toEqual(['Old Burdock', 'Granny Bramble', 'Doctor Willow']);
    expect(postcardsFor({ deliveries: [] })).toEqual([]);
  });

  it('need the package whole enough: a damaged one pays less and earns no card', () => {
    const cards = postcardsFor({ deliveries: [line('Mr Fennel', POSTCARDS.condition - 0.2), line('Mrs Heather', POSTCARDS.condition)] });
    expect(cards).toEqual(['Mrs Heather']);
    // A recipient who got a damaged package and then a whole one still writes.
    expect(postcardsFor({ deliveries: [line('Mr Fennel', 0.5), line('Mr Fennel')] })).toEqual(['Mr Fennel']);
  });
});

describe('contracts', () => {
  it('are offered for docks downstream, the further the better paid, the same from the same seed', () => {
    const g = generatedRiver(6);
    const docks = g.river.docks;
    const names = recipients(new Rng(6, 'post:recipients'), docks);
    const offer = () => offerContracts(new Rng(6, 'post:board:office'), docks, names, 0, 0, g.stretches.length, CONTRACTS.office, 0, 0,
      g.stretches[0].s1);
    const a = offer();
    expect(a).toEqual(offer());
    expect(a).toHaveLength(CONTRACTS.office);
    for (const c of a) {
      expect(['dock', 'harbour']).toContain(docks[c.dock].kind);
      expect(c.recipient.length).toBeGreaterThan(0);
      expect(c.pay).toBeGreaterThan(0);
      expect(c.worth).toBe(c.pay);
    }
    const byKind = new Map<string, { s: number; pay: number }[]>();
    for (const c of a) byKind.set(`${c.kind}:${c.express}`, [...(byKind.get(`${c.kind}:${c.express}`) ?? []), { s: docks[c.dock].s, pay: c.pay }]);
    for (const list of byKind.values()) {
      list.sort((p, q) => p.s - q.s);
      for (let k = 1; k < list.length; k++) expect(list[k].pay).toBeGreaterThanOrEqual(list[k - 1].pay);
    }
  });
});

describe('the throw\'s aim', () => {
  const dock = { id: 0, kind: 'dock' as const, basketX: 0, basketZ: -5, deckY: 0.55, reach: 3, length: 2.4 };
  const docks = [dock] as unknown as Parameters<typeof aimAtBasket>[3];

  it('bends a throw roughly at a basket into it, and leaves one well off alone', () => {
    // A throw from 5 m off, a little to the side, charged about right.
    const v = { x: 0.6, y: 4.3, z: -6.2 };
    const fly = aimAtBasket({ x: 0, y: 0.3, z: 0 }, v, { x: 0, y: 0, z: 0 }, docks, 1);
    expect(fly).not.toBeNull();
    // Flown out on that velocity, it comes down by the basket.
    const g = 9.81, f = fly!;
    const t = (f.y + Math.sqrt(f.y * f.y + 2 * g * (0.3 - (dock.deckY + 0.42)))) / g;
    expect(Math.hypot(f.x * t - dock.basketX, f.z * t - dock.basketZ)).toBeLessThan(0.3);
    // Thrown the other way, or far too short, it is left alone.
    expect(aimAtBasket({ x: 0, y: 0.3, z: 0 }, { x: 0, y: 4.3, z: 6.2 }, { x: 0, y: 0, z: 0 }, docks, 1)).toBeNull();
    expect(aimAtBasket({ x: 0, y: 0.3, z: 0 }, { x: 0, y: 1, z: -1.5 }, { x: 0, y: 0, z: 0 }, docks, 1)).toBeNull();
  });
});

describe('the run\'s loop in the sim', () => {
  it('opens the post office\'s board at the start: take 3 of 5, put one back, done; the clock waits for the launch', async () => {
    const sim = await Sim.create({ seed: 2 });
    let post = sim.snapshot().post;
    expect(post.phase).toBe('office');
    expect(post.board).toBe('contracts');
    expect(post.offers?.contracts).toHaveLength(CONTRACTS.office);
    expect(post.coins).toBe(COINS.start);
    const aboard = () => sim.observe().cargo.filter((c) => c.where === 'aboard').length;
    const before = aboard();
    choose(sim, CHOICE.CONTRACT + 0);
    expect(sim.snapshot().post.contracts).toHaveLength(1);
    expect(aboard()).toBe(before + 1);
    choose(sim, CHOICE.CONTRACT + 0);
    expect(sim.snapshot().post.contracts).toHaveLength(0);
    expect(aboard()).toBe(before);
    for (const k of [0, 1, 2, 3]) choose(sim, CHOICE.CONTRACT + k);
    post = sim.snapshot().post;
    expect(post.contracts).toHaveLength(CONTRACTS.take);
    expect(aboard()).toBe(before + CONTRACTS.take);
    choose(sim, CHOICE.DONE);
    expect(sim.snapshot().post.board).toBeNull();
    run(sim, ticksFor(5));
    expect(sim.snapshot().post.hour).toBe(CLOCK.start);
    sim.dispose();
  });

  it('starts the clock at the launch and runs it at CLOCK.hour s a game hour', async () => {
    // From the office pool with no slipway, drifting out of it is the launch.
    const sim = await Sim.create({ seed: 2, scenario: 'drift' });
    let ticks = 0;
    while (!sim.snapshot().post.launched && ticks++ < ticksFor(120)) sim.step(NEUTRAL);
    expect(sim.snapshot().post.launched).toBe(true);
    expect(sim.snapshot().post.phase).toBe('stretch');
    run(sim, ticksFor(CLOCK.hour));
    if (!sim.outcome) expect(sim.snapshot().post.hour).toBeCloseTo(CLOCK.start + 1, 1);
    sim.dispose();
  });

  it('in the slipway the board stays open and the clock still until Use on the lever launches the raft', async () => {
    const sim = await Sim.create({ seed: 2 });
    expect(sim.scenario).toBe('run');
    run(sim, ticksFor(10));
    let post = sim.snapshot().post;
    expect(post.launched).toBe(false);
    expect(post.board).toBe('contracts');
    expect(post.hour).toBe(CLOCK.start);
    // The bear starts on the jetty within reach of the lever.
    expect(sim.observe().bear.nearUsable).toBe('lever');
    sim.step({ ...NEUTRAL, buttons: BTN.USE });
    sim.step(NEUTRAL);
    post = sim.snapshot().post;
    expect(post.launched).toBe(true);
    expect(post.board).toBeNull();
    expect(sim.events.all.some((e) => e.type === 'launch')).toBe(true);
    run(sim, ticksFor(CLOCK.hour / 2));
    if (!sim.outcome) expect(sim.snapshot().post.hour).toBeCloseTo(CLOCK.start + 0.5, 1);
    sim.dispose();
  });

  it('a Piggy Bank starts the run with more coins, and a Busy Board offers one more contract', async () => {
    const sim = await Sim.create({ seed: 2, unlocks: ['purse', 'board', 'made-up'] });
    expect(sim.unlocks).toEqual(['purse', 'board']);
    const post = sim.snapshot().post;
    expect(post.coins).toBe(COINS.start + PURSE);
    expect(post.offers?.contracts).toHaveLength(CONTRACTS.office + 1);
    sim.dispose();
  });

  it('moors: Use at the post ties up, the raft holds past the stuck rule\'s time, and Use again casts off', async () => {
    const sim = await Sim.create({ seed: 3, scenario: 'mooring' });
    sim.step({ ...NEUTRAL, buttons: BTN.USE });
    sim.step(NEUTRAL);
    expect(sim.snapshot().post.moored).toBeGreaterThanOrEqual(0);
    const at = sim.observe().raft;
    run(sim, ticksFor(RUN.stuckSeconds + 5));
    expect(sim.outcome).toBeNull();
    const held = sim.observe().raft;
    expect(Math.hypot(held.x - at.x, held.z - at.z)).toBeLessThan(1.5);
    expect(held.speed).toBeLessThan(0.3);
    sim.step({ ...NEUTRAL, buttons: BTN.USE });
    sim.step(NEUTRAL);
    expect(sim.snapshot().post.moored).toBe(-1);
    expect(sim.events.all.some((e) => e.type === 'castOff')).toBe(true);
    run(sim, ticksFor(15));
    expect(sim.observe().raft.s).toBeGreaterThan(held.s + 1);
    sim.dispose();
  });

  it('the courier throws a package into the basket of the dock it passes', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'dock-throw' });
    const bot = createBot('courier', 1);
    for (let i = 0; i < ticksFor(40) && !sim.outcome; i++) sim.step(bot.next(sim.observe()));
    const delivered = sim.events.all.filter((e) => e.type === 'delivered');
    expect(delivered.length).toBeGreaterThanOrEqual(1);
    expect(delivered.some((e) => e.how === 'basket')).toBe(true);
    expect(sim.snapshot().post.coins).toBeGreaterThan(COINS.start);
    sim.dispose();
  });

  it('the courier moors at a landing\'s trading post, picks a boon, takes contracts and casts off', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'landing' });
    const bot = createBot('courier', 1);
    for (let i = 0; i < ticksFor(150) && !sim.outcome; i++) {
      sim.step(bot.next(sim.observe()));
      if (sim.events.all.some((e) => e.type === 'castOff')) break;
    }
    const types = sim.events.all.map((e) => e.type);
    expect(types).toContain('moored');
    expect(types).toContain('boon');
    expect(sim.snapshot().post.boons.length).toBe(1);
    expect(sim.snapshot().post.contracts.length).toBeGreaterThan(1);
    expect(types).toContain('castOff');
    sim.dispose();
  });

  it('sums the run up: deliveries, pay, stamps, postcards and where it ended', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'dock-throw' });
    const bot = createBot('courier', 1);
    for (let i = 0; i < ticksFor(40) && !sim.outcome; i++) sim.step(bot.next(sim.observe()));
    const s = sim.summary();
    expect(s.deliveries.length).toBeGreaterThanOrEqual(1);
    expect(s.pay).toBe(s.deliveries.reduce((sum, d) => sum + d.paid, 0));
    expect(s.stamps.total).toBe(stampsFor(s).total);
    // Both packages go to the first dock's recipient: one card from them, however many arrived.
    expect(s.postcards).toEqual([...new Set(s.deliveries.map((d) => d.recipient))]);
    expect(s.postcards).toHaveLength(1);
    expect(s.strip.docks.length).toBe(sim.river.docks.length);
    expect(s.distance).toBeGreaterThan(0);
    sim.dispose();
  });
});
