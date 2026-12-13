import { beforeAll, describe, expect, it } from 'vitest';
import { BTN, type InputFrame, NEUTRAL } from '../input.ts';
import { initPhysics } from '../physics/rapier.ts';
import { shopPool } from '../post/shop.ts';
import { BANDS_MASS, FITTINGS, PIECES } from '../rules/pieces.ts';
import { BOONS } from '../rules/post.ts';
import { ANCHOR } from '../rules/rig.ts';
import type { WeatherName } from '../rules/weather.ts';
import { type Scenario, SCENARIOS } from '../scenarios/index.ts';
import { Sim } from '../sim.ts';

beforeAll(async () => {
  await initPhysics();
});

const USE: InputFrame = { ...NEUTRAL, buttons: BTN.USE };

/** The sail scenario's raft in `weather` with its mast set, struck, or no mast at all. */
function sailing(mast: 'set' | 'struck' | 'none', weather: WeatherName = 'tailwind'): Scenario {
  const s = SCENARIOS.sail;
  const fittings = mast === 'none' ? [] : [{ piece: 'mast' as const, at: [1, 0] as const, struck: mast === 'struck' }];
  return { ...s, name: `sail-${mast}`, weather, start: { ...s.start, fittings } };
}

/** m down the river a scenario's raft goes in `seconds` with nobody touching anything. */
async function drift(scenario: Scenario | string, seconds: number): Promise<number> {
  const sim = await Sim.create({ seed: 1, scenario });
  const s0 = sim.observe().raft.s;
  for (let t = 0; t < seconds * 50; t++) sim.step(NEUTRAL);
  const gone = sim.observe().raft.s - s0;
  sim.dispose();
  return gone;
}

describe('the mast and sail', () => {
  it('carries the raft further in a tailwind set, and about as far as none struck', async () => {
    const [set, struck, none] = [await drift(sailing('set'), 60), await drift(sailing('struck'), 60), await drift(sailing('none'), 60)];
    // A 3 m² sail on a raft of 1.6 t: a few metres a minute in a 7 m/s tailwind, on top of the hull's own windage.
    expect(set).toBeGreaterThan(none + 2);
    expect(Math.abs(struck - none)).toBeLessThan(1.5);
  });

  it('holds the raft back in a headwind if it is left set', async () => {
    const set = await drift(sailing('set', 'headwind'), 30), none = await drift(sailing('none', 'headwind'), 30);
    expect(set).toBeLessThan(none - 5);
  });

  it('is struck and set again with Use: the bear works it and steps off, the mast lowers and rises', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'sail' });
    const mast = () => sim.snapshot().raft.fittings.find((f) => f.kind === 'mast')!;
    let worked = false;
    for (let t = 0; t < 6 * 50; t++) {
      sim.step(t === 20 ? USE : NEUTRAL);
      worked ||= sim.observe().bear.station === 'mast';
    }
    expect(worked).toBe(true);
    expect(sim.observe().bear.state).toBe('ground');
    expect(mast().up).toBe(0);
    expect(sim.observe().rig.set).toBe(0);
    for (let t = 0; t < 6 * 50; t++) sim.step(t === 10 ? USE : NEUTRAL);
    expect(mast().up).toBe(1);
    expect(sim.events.all.filter((e) => e.type === 'sail').map((e) => (e as { set: boolean }).set)).toEqual([false, true]);
    sim.dispose();
  });

  it('meets a bridge\'s deck set and breaks there; struck, it passes under with the raft', async () => {
    for (const name of ['mast-bridge', 'mast-struck']) {
      const sim = await Sim.create({ seed: 1, scenario: name });
      const bridge = sim.river.bridges[0];
      for (let t = 0; t < 40 * 50 && sim.observe().raft.s < bridge.s + 15; t++) sim.step(NEUTRAL);
      expect(sim.observe().raft.s).toBeGreaterThan(bridge.s + 15);
      const lost = sim.events.all.filter((e) => e.type === 'lost' && (e as { piece: string }).piece === 'mast');
      const masts = sim.snapshot().raft.fittings.filter((f) => f.kind === 'mast').length;
      if (name === 'mast-bridge') {
        expect(lost.map((e) => (e as { why: string }).why)).toEqual(['bridge']);
        expect(masts).toBe(0);
      } else {
        expect(lost).toEqual([]);
        expect(masts).toBe(1);
      }
      sim.dispose();
    }
  });
});

describe('the anchor', () => {
  it('holds the raft within a few metres of where it lies over 20 s in a 2 m/s glide', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'anchor' });
    const start = sim.observe().raft;
    expect(start.flowSpeed).toBeGreaterThan(1.5);
    let far = 0;
    for (let t = 0; t < 20 * 50; t++) {
      sim.step(NEUTRAL);
      const r = sim.observe().raft;
      far = Math.max(far, Math.hypot(r.x - start.x, r.z - start.z));
    }
    expect(far).toBeLessThan(4);
    expect(sim.observe().raft.speed).toBeLessThan(0.2);
    expect(sim.observe().rig.anchored).toBe(true);
    // Lying at anchor is not being stuck: the run goes on.
    expect(sim.outcome).toBeNull();
    sim.dispose();
  });

  it('is dropped with Use and stops a raft moving with the glide; hauled up, the river takes the raft again', async () => {
    const a = SCENARIOS.anchor;
    const moving: Scenario = { ...a, name: 'anchor-moving', start: { ...a.start, carried: 1, fittings: [{ piece: 'anchor', at: [0, 3] }] } };
    const sim = await Sim.create({ seed: 1, scenario: moving });
    expect(sim.observe().raft.speed).toBeGreaterThan(1.5);
    for (let t = 0; t < 12 * 50; t++) sim.step(t === 50 ? USE : NEUTRAL);
    expect(sim.observe().raft.speed).toBeLessThan(0.3);
    expect(sim.observe().bear.state).toBe('ground');
    for (let t = 0; t < 20 * 50; t++) sim.step(t === 10 ? USE : NEUTRAL);
    expect(sim.observe().rig.anchored).toBe(false);
    expect(sim.observe().raft.speed).toBeGreaterThan(1.5);
    sim.dispose();
  });

  it(`drags in water faster than ${ANCHOR.fast} m/s: it slows the raft but cannot hold it`, async () => {
    const r = SCENARIOS['anchor-rapids'];
    const free: Scenario = { ...r, name: 'rapids-free', start: { ...r.start, fittings: [] } };
    const sim = await Sim.create({ seed: 1, scenario: 'anchor-rapids' });
    const s0 = sim.observe().raft.s;
    let dragged = false;
    for (let t = 0; t < 10 * 50; t++) {
      sim.step(NEUTRAL);
      dragged ||= sim.observe().rig.dragging;
    }
    const anchored = sim.observe().raft.s - s0;
    sim.dispose();
    const loose = await drift(free, 10);
    expect(dragged).toBe(true);
    expect(anchored).toBeGreaterThan(5);
    expect(anchored).toBeLessThan(0.8 * loose);
  });
});

describe('the iron-banded log', () => {
  it('displaces what a log bundle does, carries its bands\' weight and takes 150 HP', async () => {
    const mass = (name: 'log' | 'iron') => PIECES[name].parts.reduce((sum, p) => sum + p.mass, 0);
    expect(mass('iron') - mass('log')).toBeCloseTo(BANDS_MASS, 6);
    expect(BANDS_MASS).toBeGreaterThan(30);
    expect(BANDS_MASS).toBeLessThan(45);
    expect(PIECES.iron.hp).toBe(150);
    const logs = await Sim.create({ seed: 1, scenario: { ...SCENARIOS.iron, name: 'logs', start: { ...SCENARIOS.iron.start, layout: ['LLL', 'LLL', 'LLL', 'LLL'] } } });
    const iron = await Sim.create({ seed: 1, scenario: 'iron' });
    for (let t = 0; t < 3 * 50; t++) {
      logs.step(NEUTRAL);
      iron.step(NEUTRAL);
    }
    const a = logs.observe().raft, b = iron.observe().raft;
    expect(b.displacement).toBeCloseTo(a.displacement, 0);
    expect(b.mass - a.mass).toBeCloseTo(12 * BANDS_MASS, 0);
    expect(b.freeboard).toBeLessThan(a.freeboard - 0.02);
    logs.dispose();
    iron.dispose();
  });
});

describe('the new pieces in the run\'s loop', () => {
  it('come into the landing shops only behind their unlocks', () => {
    const pieces = (unlocks: string[]) => new Set(shopPool(new Set(unlocks)).map(([p]) => p));
    for (const p of ['mast', 'anchor', 'iron'] as const) expect(pieces([]).has(p)).toBe(false);
    expect(pieces(['sailmaker']).has('mast')).toBe(true);
    expect(pieces(['chandler']).has('anchor')).toBe(true);
    expect(pieces(['ironworks']).has('iron')).toBe(true);
    expect(FITTINGS.mast.hp).toBe(50);
    expect(FITTINGS.anchor.hp).toBe(60);
  });

  it('offer Tailwind only to a raft with a sail', () => {
    expect(BOONS.find((b) => b.id === 'tailwind')?.needs).toBe('sail');
  });

  it('keep the run deterministic: the same Use on the rig gives the same hash', async () => {
    const run = async (useAt: number) => {
      const sim = await Sim.create({ seed: 3, scenario: 'sail' });
      for (let t = 0; t < 400; t++) sim.step(t === useAt ? USE : NEUTRAL);
      const hash = sim.hash();
      sim.dispose();
      return hash;
    };
    const a = await run(20);
    expect(await run(20)).toBe(a);
    expect(await run(200)).not.toBe(a);
  });
});
