import { describe, expect, it } from 'vitest';
import { createBot } from './bots/index.ts';
import { ticksFor } from './core/time.ts';
import { BTN, NEUTRAL } from './input.ts';
import { Player } from './replay.ts';
import { runHeadless } from './run.ts';
import { SCENARIOS } from './scenarios/index.ts';
import { Sim } from './sim.ts';

/**
 * ms a whole run's test may take: five stretches with the weather's wind are well over a minute of simulation while
 * the other test files share a busy machine (vitest.config.ts gives every other test 60 s).
 */
const WHOLE_RUN_MS = 240000;

describe('Sim', () => {
  it('is deterministic: the same seed and inputs give the same hash, every 50 ticks', async () => {
    const a = await runHeadless({ seed: 3, bot: 'helmsman', maxTicks: 1500 });
    const b = await runHeadless({ seed: 3, bot: 'helmsman', maxTicks: 1500 });
    expect(b.hashes).toEqual(a.hashes);
    expect(b.hash).toBe(a.hash);
  });

  it('replays a recorded run to the same hash', async () => {
    const run = await runHeadless({ seed: 9, bot: 'chaos', maxTicks: 1200 });
    const sim = await Sim.create({ seed: run.replay.seed, scenario: run.replay.scenario });
    const player = new Player(run.replay);
    for (let i = 0; i < run.replay.ticks && !sim.outcome; i++) sim.step(player.next());
    expect(sim.hash()).toBe(run.hash);
    sim.dispose();
  });

  it('floats: the raft settles at the surface and stays there', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'drift' });
    for (let i = 0; i < ticksFor(10); i++) sim.step(NEUTRAL);
    const obs = sim.observe();
    const surface = sim.river.centre(obs.raft.s).y;
    expect(Math.abs(obs.raft.y - surface)).toBeLessThan(0.3);
    sim.dispose();
  });

  it('a run on a generated river ends on reaching the harbour\'s bay, not the river\'s end', async () => {
    const run = await runHeadless({ seed: 1, bot: 'helmsman' });
    const { generatedRiver } = await import('./river/generate.ts');
    const g = generatedRiver(1);
    expect(run.outcome).toBe('finished');
    expect(run.distance).toBeGreaterThan(g.harbour);
    expect(run.distance).toBeLessThan(g.river.length - 30);
  }, WHOLE_RUN_MS);

  it('is carried by the current: an idle raft drifts downstream', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'drift' });
    const start = sim.observe().raft.s;
    for (let i = 0; i < ticksFor(20); i++) sim.step(NEUTRAL);
    const obs = sim.observe();
    expect(obs.raft.s - start).toBeGreaterThan(15);
    expect(obs.raft.speed).toBeGreaterThan(0.5 * obs.raft.flowSpeed);
    sim.dispose();
  });

  it('at the tiller, right on the stick turns the raft right and left turns it left', async () => {
    const yawAfter = async (mx: number) => {
      const sim = await Sim.create({ seed: 1, scenario: 'drift' });
      sim.step({ ...NEUTRAL, buttons: BTN.USE });
      for (let i = 0; i < ticksFor(3); i++) sim.step({ mx, my: 0, buttons: 0, aim: 0 });
      const yaw = sim.observe().raft.yaw;
      sim.dispose();
      return yaw;
    };
    const still = await yawAfter(0);
    // A positive yaw turns left (core/frames.ts).
    expect(await yawAfter(1) - still).toBeLessThan(-0.3);
    expect(await yawAfter(-1) - still).toBeGreaterThan(0.3);
  });

  it('the same oar turns a big raft far more slowly than the starter', async () => {
    const turned = async (scenario: string) => {
      const sim = await Sim.create({ seed: 1, scenario });
      sim.step({ ...NEUTRAL, buttons: BTN.USE });
      const start = sim.observe().raft.yaw;
      for (let i = 0; i < ticksFor(2); i++) sim.step({ mx: 1, my: 0, buttons: 0, aim: 0 });
      const angle = Math.abs(sim.observe().raft.yaw - start);
      sim.dispose();
      return angle;
    };
    expect(await turned('big')).toBeLessThan(0.5 * (await turned('drift')));
  });

  it('rowing ahead makes the raft outrun the water, and back-rowing holds it back', async () => {
    const travelled = async (my: number) => {
      const sim = await Sim.create({ seed: 1, scenario: 'drift' });
      sim.step({ ...NEUTRAL, buttons: BTN.USE });
      for (let i = 0; i < ticksFor(15); i++) sim.step({ mx: 0, my, buttons: 0, aim: 0 });
      const s = sim.observe().raft.s;
      sim.dispose();
      return s;
    };
    const drifted = await travelled(0);
    expect(await travelled(1)).toBeGreaterThan(drifted + 4);
    expect(await travelled(-1)).toBeLessThan(drifted - 4);
  });

  it('held still, the oar keeps the stern from sliding: a spun raft slows faster while the bear holds it', async () => {
    const spinAfter = async (letGo: boolean) => {
      const sim = await Sim.create({ seed: 1, scenario: 'drift' });
      sim.step({ ...NEUTRAL, buttons: BTN.USE });
      for (let i = 0; i < ticksFor(1.5); i++) sim.step({ mx: 1, my: 0, buttons: 0, aim: 0 });
      if (letGo) sim.step({ ...NEUTRAL, buttons: BTN.USE });
      for (let i = 0; i < ticksFor(1.5); i++) sim.step(NEUTRAL);
      const rate = Math.abs(sim.observe().raft.yawRate);
      sim.dispose();
      return rate;
    };
    expect(await spinAfter(false)).toBeLessThan(0.6 * (await spinAfter(true)));
  });

  it('Use takes the tiller only within reach of its grip, and the bear steps to the grip', async () => {
    // The lopsided raft starts the bear mid-deck, 1.4 m from the grip.
    const sim = await Sim.create({ seed: 1, scenario: 'lopsided' });
    sim.step({ ...NEUTRAL, buttons: BTN.USE });
    expect(sim.observe().bear.steering).toBe(false);
    // Down the screen is upstream, toward the stern of a raft that points downstream.
    for (let i = 0; i < ticksFor(0.3); i++) sim.step({ mx: 0, my: -1, buttons: 0, aim: 0 });
    sim.step(NEUTRAL);
    expect(sim.observe().bear.nearTiller).toBe(true);
    sim.step({ ...NEUTRAL, buttons: BTN.USE });
    expect(sim.observe().bear.steering).toBe(true);
    for (let i = 0; i < ticksFor(0.6); i++) sim.step(NEUTRAL);
    expect(sim.observe().bear.atTiller).toBe(true);
    sim.dispose();
  });

  it('Use takes the tiller and lets it go, once per press however long it is held', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'drift' });
    for (let i = 0; i < 10; i++) sim.step({ ...NEUTRAL, buttons: BTN.USE });
    expect(sim.observe().bear.steering).toBe(true);
    sim.step(NEUTRAL);
    sim.step({ ...NEUTRAL, buttons: BTN.USE });
    expect(sim.observe().bear.steering).toBe(false);
    sim.dispose();
  });

  it('away from the tiller, the stick walks the bear over the deck and leaves the raft to the river', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'drift' });
    const start = sim.observe().bear;
    for (let i = 0; i < ticksFor(0.5); i++) sim.step({ mx: 1, my: 0, buttons: 0, aim: 0 });
    const walked = sim.observe().bear;
    expect(walked.steering).toBe(false);
    expect(walked.x - start.x).toBeGreaterThan(0.8);
    // Running on, it runs off the deck's edge into the river (slower, it would stop there: bear.test.ts).
    for (let i = 0; i < ticksFor(1.5); i++) sim.step({ mx: 1, my: 0, buttons: 0, aim: 0 });
    expect(sim.observe().bear.inWater).toBe(true);
    sim.dispose();
  });

  it('ends the run when the raft sinks under more than its floats can hold', async () => {
    const run = await runHeadless({ seed: 1, scenario: 'sinking', bot: 'idle', maxTicks: ticksFor(10) });
    expect(run.outcome).toBe('sunk');
  });

  it('starts every scenario afloat and inside the river', async () => {
    for (const name of Object.keys(SCENARIOS)) {
      if (name === 'sinking') continue;
      const sim = await Sim.create({ seed: 2, scenario: name });
      for (let i = 0; i < 50; i++) sim.step(NEUTRAL);
      const obs = sim.observe();
      expect(Math.abs(obs.raft.d)).toBeLessThan(obs.raft.halfWidth);
      expect(sim.outcome).toBeNull();
      sim.dispose();
    }
  });

  it('the helmsman gets the raft down the whole river', async () => {
    const run = await runHeadless({ seed: 5, bot: 'helmsman' });
    expect(run.outcome).toBe('finished');
  }, WHOLE_RUN_MS);

  it('survives restarts: 30 sims created and disposed in a row', async () => {
    for (let i = 0; i < 30; i++) {
      const sim = await Sim.create({ seed: i });
      const bot = createBot('chaos', i);
      for (let t = 0; t < 20; t++) sim.step(bot.next(sim.observe()));
      sim.dispose();
    }
    // A disposed sim refuses to step rather than touching freed memory.
    const sim = await Sim.create({ seed: 1 });
    sim.dispose();
    expect(() => sim.step(NEUTRAL)).toThrow(/disposed/);
  });

  it('refuses unknown scenarios with a helpful message', async () => {
    await expect(Sim.create({ seed: 1, scenario: 'nope' })).rejects.toThrow(/known: .*drift/);
  });
});
