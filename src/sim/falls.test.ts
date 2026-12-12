// A raft over a waterfall: nothing scripts the fall. Past the lip the water under its cells is metres down, so they
// stop floating, it tips over the edge and falls, and the pool catches it.
import { describe, expect, it } from 'vitest';
import { createBot } from './bots/index.ts';
import { FALLS } from './rules/river.ts';
import { emptySample } from './river/field.ts';
import { fallsRiver } from './river/sample.ts';
import { Sim } from './sim.ts';

describe('a waterfall', () => {
  it('draws down into its lip, drops to the pool, and boils white and slack at its foot', () => {
    const river = fallsRiver();
    const s = emptySample();
    expect(river.falls).toHaveLength(1);
    const f = river.falls[0];
    expect(f.s).toBe(100);
    expect(f.drop).toBeCloseTo(3 - FALLS.drawdown, 6);
    expect(river.centre(f.s - 0.01).y - river.centre(f.s + 0.01).y).toBeCloseTo(f.drop, 1);
    expect(f.speed).toBeGreaterThan(4);
    // Over the brink the surface falls faster, and the slope it reports is the one it has.
    const c = river.centre(97);
    river.sample(c.x, c.z, s);
    const slope = s.slopeX * c.tx + s.slopeZ * c.tz;
    expect(slope).toBeLessThan(-0.03);
    expect((river.centre(97.1).y - river.centre(96.9).y) / 0.2).toBeCloseTo(slope, 3);
    expect(s.turbulence).toBeLessThanOrEqual(0.15);
    // At the foot the water churns and barely moves on; down the pool it runs calm.
    const foot = river.centre(f.s + 0.5);
    river.sample(foot.x, foot.z, s);
    expect(s.turbulence).toBeGreaterThan(0.9);
    expect(Math.hypot(s.flowX, s.flowZ)).toBeLessThan(f.speed / 2);
    const on = river.centre(130);
    river.sample(on.x, on.z, s);
    expect(s.turbulence).toBe(0);
  });

  it('a raft tips over the lip nose first, falls and floats on in the pool', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'falls' });
    const bot = createBot('idle', 1);
    let steepest = 0, fastestDown = 0;
    while (!sim.outcome && sim.observe().raft.s < 125 && sim.time < 60) {
      sim.step(bot.next(sim.observe()));
      const r = sim.observe().raft;
      steepest = Math.max(steepest, r.trim);
      fastestDown = Math.max(fastestDown, -((sim as unknown as { raft: { body: { linvel(): { y: number } } } }).raft.body.linvel().y));
    }
    const r = sim.observe().raft;
    expect(sim.outcome).toBeNull();
    expect(r.s).toBeGreaterThan(120);
    expect(steepest).toBeGreaterThan(25);
    expect(fastestDown).toBeGreaterThan(3);
    // Afloat again, level and whole.
    expect(r.freeboard).toBeGreaterThan(0.05);
    expect(Math.abs(r.trim)).toBeLessThan(5);
    expect(r.cellsLost).toBe(0);
    sim.dispose();
  });

  it('throws loose cargo off over the edge, while the net holds what is under it', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'plunge' });
    const bot = createBot('idle', 1);
    while (!sim.outcome && sim.observe().raft.s < 125 && sim.time < 60) sim.step(bot.next(sim.observe()));
    const cargo = sim.observe().cargo;
    expect(cargo.filter((c) => c.netted).every((c) => c.where === 'aboard')).toBe(true);
    expect(cargo.filter((c) => !c.netted && c.where !== 'aboard').length).toBeGreaterThan(0);
    sim.dispose();
  });
});
