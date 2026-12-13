import { beforeAll, describe, expect, it } from 'vitest';
import type { SimEvent } from '../core/events.ts';
import { NEUTRAL } from '../input.ts';
import type { CargoObservation } from '../observe.ts';
import { initPhysics } from '../physics/rapier.ts';
import { LIVE } from '../rules/cargo.ts';
import { Sim } from '../sim.ts';

beforeAll(async () => {
  await initPhysics();
});

/** Runs `scenario` on seed 1 with no input for `seconds`, calling `each` after every step. */
async function run(scenario: string, seconds: number, each?: (sim: Sim) => void): Promise<Sim> {
  const sim = await Sim.create({ seed: 1, scenario });
  for (let t = 0; t < seconds * 50 && !sim.outcome; t++) {
    sim.step(NEUTRAL);
    each?.(sim);
  }
  return sim;
}

// The events' own shapes (sim.ts, cargo/cargo.ts), as these tests read them.
type CargoEvent = SimEvent & { what: string; id: number };
type BreakEvent = SimEvent & { cells: { i: number; j: number }[] };

const cargoEvents = (sim: Sim) => sim.events.all.filter((e) => e.type === 'cargo') as CargoEvent[];
const breaks = (sim: Sim) => sim.events.all.filter((e) => e.type === 'break') as BreakEvent[];
const moved = (a: CargoObservation, b: CargoObservation) => Math.hypot(a.deck!.x - b.deck!.x, a.deck!.z - b.deck!.z);

describe('cargo', () => {
  it('keeps resting cargo where it was set for a minute of calm water, netted or not; the chickens only shuffle', async () => {
    let start: CargoObservation[] = [];
    const sim = await run('laden', 60, (s) => {
      if (s.tick === 1) start = s.observe().cargo;
    });
    const end = sim.observe().cargo;
    expect(end.length).toBe(6);
    for (const [k, c] of end.entries()) {
      expect(c.where).toBe('aboard');
      expect(c.condition).toBe(1);
      // The crate of chickens wobbles about where it was set (cargo/live.ts), shut.
      if (c.kind === 'live') {
        expect(moved(c, start[k])).toBeLessThan(0.5);
        expect(c.inside).toBe(LIVE.chickens);
      } else expect(moved(c, start[k])).toBeLessThan(0.01);
    }
    expect(cargoEvents(sim)).toEqual([]);
    sim.dispose();
  });

  it('breaks jam jars dropped onto the deck from 1.5 m, but not from 0.4 m, and not a parcel', async () => {
    const sim = await run('drop', 4);
    const end = sim.observe().cargo;
    expect(end.map((c) => c.where)).toEqual(['aboard', 'aboard', 'aboard']);
    expect(end.map((c) => c.condition)).toEqual([0, 1, 1]);
    expect(cargoEvents(sim).map((e) => [e.what, e.id])).toEqual([['broken', 0]]);
    sim.dispose();
  });

  it('ruins letters on a corner of the deck that goes awash', async () => {
    const sim = await run('soaked', 6);
    const letters = sim.observe().cargo[0];
    expect(letters.condition).toBe(0);
    expect(letters.wet).toBeGreaterThanOrEqual(2);
    expect(cargoEvents(sim).some((e) => e.what === 'ruined' && e.id === 0)).toBe(true);
    sim.dispose();
  });

  it('holds netted cargo through a knock while loose cargo slides on, and holds that again once it stops', async () => {
    let start: CargoObservation[] = [];
    let settled: CargoObservation[] = [];
    const sim = await run('knock', 15, (s) => {
      if (s.tick === 1) start = s.observe().cargo;
      if (s.tick === 600) settled = s.observe().cargo;
    });
    expect(sim.events.all.some((e) => e.type === 'hit')).toBe(true);
    const end = sim.observe().cargo;
    // Under the net amidships: the parcel and the jam jars stay put, but the jars take the jolt and break.
    for (const id of [0, 1]) {
      expect(end[id].where).toBe('aboard');
      expect(end[id].netted).toBe(true);
      expect(moved(end[id], start[id])).toBeLessThan(0.01);
    }
    expect(end[0].condition).toBe(1);
    expect(end[1].condition).toBe(0);
    // Loose, the rest carry on toward the bow when the raft stops: what stays aboard slides there, the chickens at
    // the bow corner go over the side. (The crash also throws the bear forward, which changes how the raft pitches:
    // the light letters slide about 0.25 m.)
    let slid = 0;
    for (const id of [2, 3, 4, 5]) {
      if (end[id].where !== 'aboard') continue;
      slid++;
      expect(start[id].deck!.z - end[id].deck!.z).toBeGreaterThan(0.2);
      // Come to rest, it stays there.
      expect(moved(end[id], settled[id])).toBeLessThan(0.02);
    }
    expect(slid).toBeGreaterThanOrEqual(2);
    expect(end[5].where).toBe('overboard');
    sim.dispose();
  });

  it('lets go of the netted packages when their cell breaks off', async () => {
    const sim = await run('knock', 40);
    // Pinned on the boulder, the raft's cells give way one by one; the netted one goes in the run's first 40 s.
    const lost = breaks(sim).find((e) => e.cells.some((c) => c.i === 1 && c.j === 1));
    expect(lost).toBeDefined();
    const end = sim.observe().cargo;
    for (const id of [0, 1]) {
      expect(end[id].netted).toBe(false);
      expect(end[id].where).not.toBe('aboard');
      expect(cargoEvents(sim).some((e) => e.what === 'overboard' && e.id === id && e.tick === lost!.tick)).toBe(true);
    }
    sim.dispose();
  });

  it('settles the same way every time', async () => {
    const a = await run('knock', 25);
    const b = await run('knock', 25);
    expect(a.hash()).toBe(b.hash());
    a.dispose();
    b.dispose();
  });
});
