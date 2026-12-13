// M5's packages (docs/GAME-DESIGN.md §6) and the boons that work on them and on the run (§7), each through the sim
// as a player would meet it: scenarios, stepped tick by tick, with loose bounds.
import { beforeAll, describe, expect, it } from 'vitest';
import { yawOf, worldToStick } from '../core/frames.ts';
import { wrapAngle } from '../core/dmath.ts';
import { BTN, type InputFrame, NEUTRAL } from '../input.ts';
import type { Observation } from '../observe.ts';
import { initPhysics } from '../physics/rapier.ts';
import { CARRY } from '../rules/bear.ts';
import { LIVE, PACKAGES } from '../rules/cargo.ts';
import { createBot } from '../bots/index.ts';
import { AIM, BOON, BOONS, type BoonId, CONTRACTS, DELIVERY, EXPRESS, SHOP, UNLOCKS } from '../rules/post.ts';
import { SCENARIOS, type Scenario } from '../scenarios/index.ts';
import { Sim } from '../sim.ts';
import { aimAtBasket } from './aim.ts';
import { inBasket } from './post.ts';
import type { ShopItem } from './shop.ts';
import { postcardsFor } from './stamps.ts';

beforeAll(async () => {
  await initPhysics();
});

/** Scenario `name` with these boons held from the start (and anything else its post start says). */
function withBoons(name: string, boons: readonly BoonId[]): Scenario {
  const s = SCENARIOS[name];
  return { ...s, start: { ...s.start, post: { ...s.start.post, boons } } };
}

function steps(sim: Sim, n: number, input: InputFrame = NEUTRAL): void {
  for (let i = 0; i < n && !sim.outcome; i++) sim.step(input);
}

/** A press of `button` for one tick, then a neutral one, so the next press is a fresh one. */
function tap(sim: Sim, button: number): void {
  sim.step({ ...NEUTRAL, buttons: button });
  sim.step(NEUTRAL);
}

/** The stick toward (wx, wz) in the world at `strength`. */
function toward(o: Observation, wx: number, wz: number, strength: number): InputFrame {
  const dx = wx - o.bear.wx, dz = wz - o.bear.wz;
  const len = Math.hypot(dx, dz) || 1;
  const s = worldToStick((dx / len) * strength, (dz / len) * strength, o.viewYaw);
  return { ...NEUTRAL, mx: s.mx, my: s.my };
}

/** Turns the bear to face (wx, wz) with a gentle stick (it turns only as it moves); the ticks it took, or -1. */
function face(sim: Sim, wx: number, wz: number): number {
  for (let k = 0; k < 200; k++) {
    const o = sim.observe();
    if (Math.abs(wrapAngle(yawOf(wx - o.bear.wx, wz - o.bear.wz) - o.bear.yaw)) < 0.1) return k;
    sim.step(toward(o, wx, wz, 0.3));
  }
  return -1;
}

/** Ties up in the heavy-moor scenario, picks the stove up and turns to the dock. */
async function stoveInPaws(scenario: string | Scenario): Promise<Sim> {
  const sim = await Sim.create({ seed: 1, scenario });
  tap(sim, BTN.USE);
  expect(sim.observe().post.moored).toBeGreaterThanOrEqual(0);
  tap(sim, BTN.GRAB);
  expect(sim.observe().bear.carrying?.kind).toBe('package');
  return sim;
}

const kindsOf = (sim: Sim, type: string, what: string) =>
  sim.events.all.filter((e) => e.type === type && (e as unknown as { what: string }).what === what);

describe('heavy packages', () => {
  it('will not throw: Throw sets the stove down at the bear\'s feet', async () => {
    const sim = await stoveInPaws('heavy-moor');
    const before = sim.observe();
    sim.step({ ...NEUTRAL, buttons: BTN.THROW });
    steps(sim, 30);
    const o = sim.observe();
    expect(o.bear.carrying).toBeNull();
    const stove = o.cargo[0];
    expect(stove.where).toBe('aboard');
    expect(Math.hypot(stove.x - before.bear.wx, stove.z - before.bear.wz)).toBeLessThan(CARRY.putDown + 0.4);
    expect(o.post.contracts[0].state).toBe('taken');
    sim.dispose();
  });

  it('goes up onto the dock from a raft tied up alongside: set down facing it, the bear heaves it onto the deck', async () => {
    const sim = await stoveInPaws('heavy-moor');
    const dock = sim.observe().post.docks[sim.observe().post.contracts[0].dock];
    expect(face(sim, dock.x, dock.z)).toBeGreaterThanOrEqual(0);
    tap(sim, BTN.GRAB);
    steps(sim, 5);
    const c = sim.observe().post.contracts[0];
    expect(c.state).toBe('delivered');
    expect(c.how).toBe('dock');
    expect(c.paid).toBe(PACKAGES.heavy.pay);
    sim.dispose();
  });

  it('slows the bear, and Strong Back lets it carry one at a normal walk', async () => {
    const walked = async (boons: readonly BoonId[]) => {
      const sim = await stoveInPaws(withBoons('heavy-moor', boons));
      const o = sim.observe();
      // Toward the stern along the deck, half a second at full stick.
      const back = { x: o.bear.wx + Math.sin(o.raft.yaw) * 2, z: o.bear.wz + Math.cos(o.raft.yaw) * 2 };
      const from = { x: o.bear.wx, z: o.bear.wz };
      for (let k = 0; k < 25; k++) sim.step(toward(sim.observe(), back.x, back.z, 1));
      const end = sim.observe();
      sim.dispose();
      return Math.hypot(end.bear.wx - from.x, end.bear.wz - from.z);
    };
    const slow = await walked([]);
    const strong = await walked(['back']);
    expect(slow).toBeGreaterThan(0.2);
    expect(strong / slow).toBeGreaterThan(1.3);
  });
});

describe('perishables', () => {
  it('lose a fifth of their pay a minute from the start, and half that with the Ice Box', async () => {
    const worth = async (scenario: string | Scenario) => {
      const sim = await Sim.create({ seed: 1, scenario });
      expect(sim.observe().post.contracts.every((c) => c.kind === 'perishable' && c.worth === c.pay)).toBe(true);
      steps(sim, 60 * 50);
      const c = sim.observe().post.contracts[0];
      sim.dispose();
      expect(c.state).toBe('taken');
      return c.worth / c.pay;
    };
    const plain = await worth('perishable');
    expect(plain).toBeGreaterThan(0.75);
    expect(plain).toBeLessThan(0.85);
    const iced = await worth(withBoons('perishable', ['icebox']));
    expect(iced).toBeGreaterThan(0.87);
    expect(iced).toBeLessThan(0.93);
  });
});

describe('express contracts', () => {
  it('pay half as much again, and fail late once the raft passes the end of their stretch', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'express-late' });
    const c0 = sim.observe().post.contracts[0];
    expect(c0.express).toBe(true);
    expect(c0.pay).toBe(Math.round(PACKAGES.parcel.pay * EXPRESS.pay));
    expect(c0.due).toBeGreaterThan(sim.observe().raft.s);
    let failedAt = -1;
    for (let t = 0; t < 60 * 50 && failedAt < 0; t++) {
      sim.step(NEUTRAL);
      const o = sim.observe();
      if (o.post.contracts[0].state === 'failed') {
        failedAt = o.raft.s;
        expect(o.post.contracts[0].why).toBe('late');
      }
    }
    expect(failedAt).toBeGreaterThan(c0.due);
    expect(failedAt).toBeLessThan(c0.due + 5);
    sim.dispose();
  });

  it('pay double with Express Lane', async () => {
    const sim = await Sim.create({ seed: 1, scenario: withBoons('express-late', ['lane']) });
    // Its pay was rounded once already: double the parcel's, give or take a coin.
    expect(Math.abs(sim.observe().post.contracts[0].worth - PACKAGES.parcel.pay * BOON.express)).toBeLessThanOrEqual(1);
    sim.dispose();
  });
});

describe('a crate of chickens', () => {
  it('wobbles about the deck where it was set, and with Hen Whisperer sits still', async () => {
    const drift = async (scenario: string | Scenario) => {
      const sim = await Sim.create({ seed: 1, scenario });
      const k = sim.observe().cargo.findIndex((c) => c.kind === 'live');
      const start = sim.observe().cargo[k].deck!;
      steps(sim, 30 * 50);
      const end = sim.observe().cargo[k];
      sim.dispose();
      expect(end.where).toBe('aboard');
      expect(end.inside).toBe(LIVE.chickens);
      return Math.hypot(end.deck!.x - start.x, end.deck!.z - start.z);
    };
    const wobbled = await drift('laden');
    expect(wobbled).toBeGreaterThan(0.02);
    expect(wobbled).toBeLessThan(0.5);
    expect(await drift(withBoons('laden', ['hens']))).toBeLessThan(0.005);
  });

  it('dropped a metre bursts open: its chickens run loose and hop about the deck', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'chickens' });
    steps(sim, 50);
    const opened = kindsOf(sim, 'cargo', 'opened');
    expect(opened).toHaveLength(1);
    expect(sim.observe().cargo[0].inside).toBe(0);
    const first = sim.observe().chickens;
    expect(first.length).toBeGreaterThanOrEqual(LIVE.chickens - 1);
    const at = new Map(first.map((c) => [c.id, { x: c.x, z: c.z }]));
    steps(sim, 8 * 50);
    // Each still aboard has hopped somewhere else on its own.
    const now = sim.observe().chickens.filter((c) => c.deck);
    expect(now.length).toBeGreaterThan(0);
    for (const c of now) {
      const was = at.get(c.id)!;
      expect(Math.hypot(c.x - was.x, c.z - was.z)).toBeGreaterThan(0.1);
    }
    expect(sim.observe().post.contracts[0].state).toBe('taken');
    sim.dispose();
  });

  it('stays shut with Hen Whisperer', async () => {
    const sim = await Sim.create({ seed: 1, scenario: withBoons('chickens', ['hens']) });
    steps(sim, 100);
    expect(kindsOf(sim, 'cargo', 'opened')).toHaveLength(0);
    expect(sim.observe().cargo[0].inside).toBe(LIVE.chickens);
    sim.dispose();
  });

  it('takes back a chicken the bear grabs by', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'chickens' });
    steps(sim, 60);
    let caught = 0;
    for (let t = 0; t < 20 * 50 && caught === 0; t++) {
      const o = sim.observe();
      const aboard = o.chickens.filter((c) => c.deck);
      if (!aboard.length) break;
      const near = aboard.sort((a, b) => Math.hypot(a.x - o.bear.wx, a.z - o.bear.wz) - Math.hypot(b.x - o.bear.wx, b.z - o.bear.wz))[0];
      if (Math.hypot(near.x - o.bear.wx, near.z - o.bear.wz) < LIVE.catch * 0.7 && t % 2 === 0) sim.step({ ...NEUTRAL, buttons: BTN.GRAB });
      else sim.step(toward(o, near.x, near.z, 0.5));
      caught = sim.observe().cargo[0].inside;
    }
    expect(caught).toBe(1);
    expect(kindsOf(sim, 'cargo', 'caught')).toHaveLength(1);
    expect(sim.observe().bear.carrying).toBeNull();
    sim.dispose();
  });
});

describe('the new packages in the weather', () => {
  it('rain soaks letters and sags a parcel, and leaves a stove, an anvil, fish, honey and crates of chickens be', async () => {
    // Hen Whisperer keeps the menagerie's dropped crate shut, so every package lies still on the deck under the rain.
    const sim = await Sim.create({ seed: 1, scenario: withBoons('menagerie', ['hens']), weather: 'rain' });
    steps(sim, 30 * 50);
    const cargo = sim.observe().cargo;
    const of = (kind: string) => cargo.filter((c) => c.kind === kind);
    expect(of('letters')[0].condition).toBeLessThan(0.9);
    expect(of('parcel')[0].condition).toBeLessThan(1);
    for (const kind of ['heavy', 'perishable', 'live']) {
      expect(of(kind).length).toBe(2);
      for (const c of of(kind)) {
        expect(c.where).toBe('aboard');
        expect(c.condition).toBe(1);
      }
    }
    sim.dispose();
  });
});

describe('postcards for the new packages', () => {
  it('come for a crate with any of its chickens in it and for fish a bit off, as for a stove, but not a sagged parcel', () => {
    const line = (recipient: string, kind: string, condition: number) =>
      ({ contract: 0, kind, recipient, how: 'dock' as const, condition, paid: 10, s: 10 });
    const cards = postcardsFor({
      deliveries: [
        // One chicken of four still in its crate: the crate's condition is the share in it.
        line('Mr Fennel', 'live', 1 / LIVE.chickens),
        // Fish worth less by now arrives whole: what it lost is pay.
        line('Mrs Heather', 'perishable', 1),
        line('Old Burdock', 'heavy', 1),
        // Sagged in the rain.
        line('Granny Bramble', 'parcel', 0.8),
      ],
    });
    expect(cards).toEqual(['Mr Fennel', 'Mrs Heather', 'Old Burdock']);
  });

  it('come for a stove heaved up onto its dock', async () => {
    const sim = await stoveInPaws('heavy-moor');
    const dock = sim.observe().post.docks[sim.observe().post.contracts[0].dock];
    face(sim, dock.x, dock.z);
    tap(sim, BTN.GRAB);
    steps(sim, 5);
    const run = sim.summary();
    expect(run.deliveries.length).toBe(1);
    expect(run.postcards).toEqual([run.deliveries[0].recipient]);
    sim.dispose();
  });
});

describe('boons', () => {
  it('number twenty and more, each with a line, and the ones behind an unlock name a real one', () => {
    expect(BOONS.length).toBeGreaterThanOrEqual(20);
    expect(new Set(BOONS.map((b) => b.id)).size).toBe(BOONS.length);
    const unlocks = new Set(UNLOCKS.map((u) => u.id));
    for (const b of BOONS) {
      expect(b.line.length).toBeGreaterThan(10);
      if (b.unlock) expect(unlocks.has(b.unlock)).toBe(true);
    }
  });

  it('Big Basket catches a package further from the basket\'s middle', () => {
    const dock = { basketX: 0, basketZ: 0, deckY: 0.5 } as Parameters<typeof inBasket>[0];
    const off = { x: DELIVERY.radius * 1.3, y: 0.6, z: 0 };
    expect(inBasket(dock, off)).toBe(false);
    expect(inBasket(dock, off, DELIVERY.radius * BOON.basket)).toBe(true);
  });

  it('Eagle Eye bends a throw further off the basket\'s line into it', () => {
    const docks = [{ id: 0, kind: 'dock', basketX: 0, basketZ: -5, deckY: 0.55 }] as unknown as Parameters<typeof aimAtBasket>[3];
    // A throw from 5 m off, aimed 30 degrees wide of the basket, charged about right.
    const a = ((AIM.snap + 10) * Math.PI) / 180;
    const v = { x: Math.sin(a) * 7.5, y: 4.3, z: -Math.cos(a) * 7.5 };
    expect(aimAtBasket({ x: 0, y: 0.3, z: 0 }, v, { x: 0, y: 0, z: 0 }, docks, 1)).toBeNull();
    expect(aimAtBasket({ x: 0, y: 0.3, z: 0 }, v, { x: 0, y: 0, z: 0 }, docks, 1, BOON.snap)).not.toBeNull();
  });

  it('Feather Touch keeps jam jars dropped from 1.5 m whole', async () => {
    const sim = await Sim.create({ seed: 1, scenario: withBoons('drop', ['feather']) });
    steps(sim, 4 * 50);
    expect(sim.observe().cargo.map((c) => c.condition)).toEqual([1, 1, 1]);
    sim.dispose();
  });

  it('Wax Seal keeps letters on a deck awash dry for longer', async () => {
    const sim = await Sim.create({ seed: 1, scenario: withBoons('soaked', ['wax']) });
    steps(sim, 6 * 50);
    const letters = sim.observe().cargo[0];
    expect(letters.wet).toBeGreaterThanOrEqual(2);
    expect(letters.condition).toBe(1);
    sim.dispose();
  });

  it('Quick Knots ties up from further off', async () => {
    // The bear at the deck's far corner from the dock's post: out of a line's reach, but not with Quick Knots.
    const far = (boons: readonly BoonId[]): Scenario => {
      const s = withBoons('mooring', boons);
      return { ...s, start: { ...s.start, bear: { x: -1.2, z: -1.2 } } };
    };
    const plain = await Sim.create({ seed: 1, scenario: far([]) });
    const o = plain.observe();
    const dock = o.post.docks.find((d) => d.kind === 'dock')!;
    const d = Math.hypot(dock.postX - o.bear.wx, dock.postZ - o.bear.wz);
    expect(d).toBeGreaterThan(3);
    expect(d).toBeLessThan(3 * BOON.knots);
    tap(plain, BTN.USE);
    expect(plain.observe().post.moored).toBe(-1);
    plain.dispose();
    const knots = await Sim.create({ seed: 1, scenario: far(['knots']) });
    tap(knots, BTN.USE);
    expect(knots.observe().post.moored).toBe(dock.id);
    knots.dispose();
  });

  it('Steady Oar pushes harder on the tiller', async () => {
    const push = async (boons: readonly BoonId[]) => {
      const s = withBoons('laden', boons);
      const sim = await Sim.create({ seed: 1, scenario: { ...s, start: { ...s.start, cargo: [] } } });
      tap(sim, BTN.USE);
      expect(sim.observe().bear.steering).toBe(true);
      // Stepped to the grip, it has hold of the oar: the first stroke, from the same state either way.
      for (let k = 0; k < 100 && !sim.snapshot().tiller.held; k++) sim.step(NEUTRAL);
      sim.step({ ...NEUTRAL, mx: 1 });
      const t = sim.observe().tiller;
      sim.dispose();
      return Math.hypot(t.fx, t.fz);
    };
    const plain = await push([]);
    expect(plain).toBeGreaterThan(0);
    expect((await push(['oar'])) / plain).toBeCloseTo(BOON.oar, 1);
  });

  it('Deep Pockets carries one contract more', async () => {
    const many = (boons: readonly BoonId[]): Scenario => {
      const s = SCENARIOS.laden;
      const contracts = Array.from({ length: CONTRACTS.most + 1 }, () => ({ kind: 'letters' as const, dock: 1 }));
      return { ...s, start: { ...s.start, cargo: [], nets: [], post: { contracts, boons } } };
    };
    const taken = async (boons: readonly BoonId[]) => {
      const sim = await Sim.create({ seed: 1, scenario: many(boons) });
      const n = sim.observe().post.contracts.filter((c) => c.state === 'taken').length;
      sim.dispose();
      return n;
    };
    expect(await taken([])).toBe(CONTRACTS.most);
    expect(await taken(['pockets'])).toBe(CONTRACTS.most + BOON.pockets);
  });

  it('Thrifty takes a quarter off a landing shop\'s prices', async () => {
    const sim = await Sim.create({ seed: 1, scenario: withBoons('landing', ['thrifty']) });
    const bot = createBot('courier', 1);
    let shop: ShopItem[] | null = null;
    for (let i = 0; i < 60 * 50 && !sim.outcome && !shop; i++) {
      sim.step(bot.next(sim.observe()));
      shop = sim.observe().post.offers?.shop ?? null;
    }
    expect(shop).not.toBeNull();
    for (const item of shop!) expect(item.price).toBe(Math.round((SHOP.prices[item.piece] ?? 10) * BOON.prices));
    sim.dispose();
  });

  it('Tip Jar adds coins to a delivery, and Postmark a stamp', async () => {
    const sim = await stoveInPaws(withBoons('heavy-moor', ['tip', 'postmark']));
    const dock = sim.observe().post.docks[sim.observe().post.contracts[0].dock];
    face(sim, dock.x, dock.z);
    tap(sim, BTN.GRAB);
    steps(sim, 5);
    expect(sim.observe().post.contracts[0].paid).toBe(PACKAGES.heavy.pay + BOON.tip);
    const stamps = sim.summary().stamps;
    expect(stamps.lines.find((l) => l.what === 'postmarks')?.stamps).toBe(BOON.postmark);
    sim.dispose();
  });
});
