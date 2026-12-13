import { beforeAll, describe, expect, it } from 'vitest';
import type { SimEvent } from '../core/events.ts';
import { NEUTRAL } from '../input.ts';
import { initPhysics } from '../physics/rapier.ts';
import { generatedRiver } from '../river/generate.ts';
import { CLOCK } from '../rules/post.ts';
import { PLAN, STORM } from '../rules/weather.ts';
import { Sim } from '../sim.ts';
import { planWeather } from './weather.ts';

beforeAll(async () => {
  await initPhysics();
});

/** Runs `scenario` on seed 1 in `weather` with no input for `seconds`. */
async function run(scenario: string, weather: string | null, seconds: number): Promise<Sim> {
  const sim = await Sim.create({ seed: 1, scenario, weather });
  for (let t = 0; t < seconds * 50 && !sim.outcome; t++) sim.step(NEUTRAL);
  return sim;
}

describe('weather', () => {
  it('plans the same weather for the same seed, spread down the river as designed', () => {
    const g = generatedRiver(7);
    const plan7 = () => JSON.stringify(planWeather(7, g.river.length, g.stretches, null, 14));
    expect(plan7()).toBe(plan7());
    expect(JSON.stringify(planWeather(8, g.river.length, g.stretches, null, 14))).not.toBe(plan7());
    // Five stretches of 300 m with 80 m landings between, as a generated river lays them out.
    const stretches = [0, 1, 2, 3, 4].map((index) => ({ index, s0: 40 + index * 380, s1: 340 + index * 380 }));
    const seeds = 1000;
    const by = [0, 1, 2, 3, 4].map(() => ({ n: 0, overcast: 0, squall: 0, fog: 0 }));
    let head = 0, winds = 0;
    for (let seed = 1; seed <= seeds; seed++) {
      const plan = planWeather(seed, 2000, stretches, null, 14);
      // The dusk storm comes round half past six, give or take.
      expect(plan.storm!.start).toBeGreaterThanOrEqual(CLOCK.dusk - STORM.early);
      expect(plan.storm!.start).toBeLessThanOrEqual(CLOCK.dusk + STORM.late);
      for (const s of plan.stretches) {
        expect(Math.abs(s.wind)).toBeGreaterThanOrEqual(PLAN.windMin);
        expect(Math.abs(s.wind)).toBeLessThanOrEqual(7);
        if (s.wind < 0) head++;
        winds++;
        if (s.fog) {
          expect(s.fog.s1 - s.fog.s0).toBeGreaterThanOrEqual(20);
          expect(s.fog.s1 - s.fog.s0).toBeLessThanOrEqual(200);
          expect(s.fog.s0).toBeGreaterThanOrEqual(s.s0);
          expect(s.fog.s1).toBeLessThanOrEqual(s.s1);
        }
        const b = by[s.index];
        b.n++;
        if (s.sky > 0.5) b.overcast++;
        if (s.squall) b.squall++;
        if (s.fog) b.fog++;
      }
    }
    const share = (k: number, what: 'overcast' | 'squall' | 'fog') => by[k][what] / by[k].n;
    // The first stretch is mostly fair; further down there is more of everything.
    expect(share(0, 'overcast')).toBeLessThan(0.25);
    expect(share(0, 'squall')).toBeLessThan(0.12);
    for (const what of ['overcast', 'squall', 'fog'] as const) {
      expect(share(2, what)).toBeGreaterThan(share(0, what) + 0.15);
      expect(share(4, what)).toBeGreaterThan(share(1, what) + 0.1);
    }
    expect(head / winds).toBeGreaterThan(0.4);
    expect(head / winds).toBeLessThan(0.6);
  });

  it('carries a drifting raft further in a tailwind than in calm air, and less far in a headwind', async () => {
    const drift = async (weather: string) => {
      const sim = await run('lab', weather, 20);
      const s = sim.observe().raft.s;
      sim.dispose();
      return s;
    };
    const calm = await drift('clear');
    const tail = await drift('tailwind');
    const head = await drift('headwind');
    // 20 s down the lab river's glide at about 1.4 m/s: the wind's push is worth a fraction of a metre a second.
    expect(calm).toBeGreaterThan(30);
    expect(tail - calm).toBeGreaterThan(1.5);
    expect(calm - head).toBeGreaterThan(1.5);
  });

  it('soaks letters the rain falls on, but not letters under a net', async () => {
    const wet = await run('rained', null, 30);
    const [netted, loose] = wet.observe().cargo;
    expect(netted.netted).toBe(true);
    expect(netted.condition).toBe(1);
    expect(loose.netted).toBe(false);
    expect(loose.condition).toBeLessThan(0.9);
    expect(loose.condition).toBeGreaterThan(0);
    wet.dispose();
    const dry = await run('rained', 'clear', 30);
    expect(dry.observe().cargo.map((c) => c.condition)).toEqual([1, 1]);
    dry.dispose();
  });

  it('ruins loose letters left out in a long downpour', async () => {
    const sim = await run('rained', null, 160);
    const events = sim.events.all.filter((e) => e.type === 'cargo') as (SimEvent & { what: string; id: number })[];
    expect(sim.observe().cargo[1].condition).toBe(0);
    expect(events.some((e) => e.what === 'ruined' && e.id === 1)).toBe(true);
    expect(sim.observe().cargo[0].condition).toBe(1);
    sim.dispose();
  });

  it('plays a storm out the same way every time, lightning and all', async () => {
    const a = await run('drift', 'storm', 40);
    const b = await run('drift', 'storm', 40);
    expect(a.hash()).toBe(b.hash());
    const w = a.observe().weather;
    expect(w.storm).toBe(1);
    expect(w.rain).toBe(1);
    expect(w.lightning).not.toBeNull();
    expect(w.lightning!.tick).toBeGreaterThan(0);
    expect(w.wind.base).toBeGreaterThan(6);
    a.dispose();
    b.dispose();
  });

  it('gives a generated river its seed\'s weather, and a hand-made one calm', async () => {
    const lab = await run('lab', null, 1);
    const calm = lab.observe().weather;
    expect(calm.wind.speed).toBe(0);
    expect(calm.rain).toBe(0);
    expect(calm.fog).toEqual([]);
    lab.dispose();
    const drift = await run('drift', null, 1);
    const w = drift.observe().weather;
    expect(w.wind.base).toBeGreaterThanOrEqual(PLAN.windMin);
    expect(w.ahead).not.toBeNull();
    drift.dispose();
  });
});
