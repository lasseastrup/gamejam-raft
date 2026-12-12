import { describe, expect, it } from 'vitest';
import { createBot } from './bots/index.ts';
import { ticksFor } from './core/time.ts';
import { BTN, NEUTRAL } from './input.ts';
import { Player } from './replay.ts';
import { runHeadless } from './run.ts';
import { SCENARIOS } from './scenarios/index.ts';
import { Sim } from './sim.ts';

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
    const sim = await Sim.create({ seed: 1 });
    for (let i = 0; i < ticksFor(10); i++) sim.step(NEUTRAL);
    const obs = sim.observe();
    const surface = sim.river.centre(obs.raft.s).y;
    expect(Math.abs(obs.raft.y - surface)).toBeLessThan(0.3);
    sim.dispose();
  });

  it('is carried by the current: an idle raft drifts downstream', async () => {
    const sim = await Sim.create({ seed: 1 });
    const start = sim.observe().raft.s;
    for (let i = 0; i < ticksFor(20); i++) sim.step(NEUTRAL);
    const obs = sim.observe();
    expect(obs.raft.s - start).toBeGreaterThan(15);
    expect(obs.raft.speed).toBeGreaterThan(0.5 * obs.raft.flowSpeed);
    sim.dispose();
  });

  it('at the helm, turns the stick into a push "up the screen", relative to the view', async () => {
    const pushed = await Sim.create({ seed: 1 });
    const drifting = await Sim.create({ seed: 1 });
    pushed.step({ ...NEUTRAL, buttons: BTN.USE });
    drifting.step(NEUTRAL);
    expect(pushed.observe().rider.steering).toBe(true);
    for (let i = 0; i < ticksFor(5); i++) {
      pushed.step({ mx: 1, my: 0, buttons: 0, aim: 0 });
      drifting.step(NEUTRAL);
    }
    // Stick right: the raft moves to the right of the river (d grows).
    expect(pushed.observe().raft.d - drifting.observe().raft.d).toBeGreaterThan(1);
    pushed.dispose();
    drifting.dispose();
  });

  it('Use takes the helm and lets it go, once per press however long it is held', async () => {
    const sim = await Sim.create({ seed: 1 });
    for (let i = 0; i < 10; i++) sim.step({ ...NEUTRAL, buttons: BTN.USE });
    expect(sim.observe().rider.steering).toBe(true);
    sim.step(NEUTRAL);
    sim.step({ ...NEUTRAL, buttons: BTN.USE });
    expect(sim.observe().rider.steering).toBe(false);
    sim.dispose();
  });

  it('away from the helm, the stick walks the bear over the deck and leaves the raft to the river', async () => {
    const sim = await Sim.create({ seed: 1 });
    const start = sim.observe().rider;
    for (let i = 0; i < ticksFor(0.5); i++) sim.step({ mx: 1, my: 0, buttons: 0, aim: 0 });
    const walked = sim.observe().rider;
    expect(walked.steering).toBe(false);
    expect(walked.x - start.x).toBeGreaterThan(0.8);
    // It stops at the deck's edge rather than walking off.
    for (let i = 0; i < ticksFor(3); i++) sim.step({ mx: 1, my: 0, buttons: 0, aim: 0 });
    expect(sim.observe().rider.x).toBeLessThan(1.5);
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
  });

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
    await expect(Sim.create({ seed: 1, scenario: 'nope' })).rejects.toThrow(/known: drift/);
  });
});
