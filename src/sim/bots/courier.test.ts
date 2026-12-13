import { describe, expect, it } from 'vitest';
import { ticksFor } from '../core/time.ts';
import { BTN, NEUTRAL } from '../input.ts';
import { SCENARIOS, type Scenario } from '../scenarios/index.ts';
import { STARTER } from '../rules/raft.ts';
import { Sim } from '../sim.ts';
import { toTiller } from './helm.ts';
import { createBot } from './index.ts';

/** Runs the courier on `sim` for up to `seconds`, counting each time the raft ties up or casts off. */
function courierFor(sim: Sim, seconds: number): number {
  const bot = createBot('courier', 1);
  let changes = 0, moored = sim.observe().post.moored;
  for (let i = 0; i < ticksFor(seconds) && !sim.outcome; i++) {
    const obs = sim.observe();
    if (obs.post.moored !== moored) {
      changes++;
      moored = obs.post.moored;
    }
    sim.step(bot.next(obs));
  }
  return changes;
}

describe('the courier', () => {
  it('by a dock\'s post with nothing owed there, turns to the tiller and steers on, not tying up and casting off by turns', async () => {
    // The bear stands in reach of the tiller's grip and of the post, facing the post: Use works what it faces, so
    // pressed there it ties up, and pressed again it casts off (a 200-river balance saw this 140 times running).
    const base = SCENARIOS.mooring;
    const scenario: Scenario = {
      ...base, name: 'mooring-loop',
      start: { ...base.start, bear: { x: 1, z: 1.3 }, near: { ...base.start.near!, before: -0.5 }, post: { contracts: [{ kind: 'parcel', dock: 2 }] } },
    };
    const sim = await Sim.create({ seed: 1, scenario });
    expect(sim.observe().bear.nearUsable).toBe('mooring');
    expect(courierFor(sim, 12)).toBeLessThanOrEqual(2);
    expect(sim.observe().post.moored).toBe(-1);
    expect(sim.observe().bear.steering).toBe(true);
    sim.dispose();
  });

  it('tied up with the bear at the tiller, leaves the tiller, casts off and steers on', async () => {
    // At the grip the stick works the oar and the bear walks nowhere, so it never reached the post to cast off.
    const base = SCENARIOS.mooring;
    const scenario: Scenario = { ...base, name: 'moored-steering', start: { ...base.start, post: { contracts: [{ kind: 'parcel', dock: 2 }] } } };
    const sim = await Sim.create({ seed: 1, scenario });
    sim.step({ ...NEUTRAL, buttons: BTN.USE });
    sim.step(NEUTRAL);
    for (let i = 0; i < ticksFor(10) && !sim.observe().bear.steering; i++) sim.step(toTiller(sim.observe()));
    expect(sim.observe().post.moored).toBeGreaterThanOrEqual(0);
    expect(sim.observe().bear.steering).toBe(true);
    const s = sim.observe().raft.s;
    courierFor(sim, 15);
    expect(sim.events.all.some((e) => e.type === 'castOff')).toBe(true);
    expect(sim.observe().post.moored).toBe(-1);
    expect(sim.observe().bear.steering).toBe(true);
    expect(sim.observe().raft.s).toBeGreaterThan(s + 5);
    sim.dispose();
  });

  it('tied up at the harbour with letters for it and walled in from the deck\'s edge, throws them from where it stands, and the run ends', async () => {
    // Netted parcels across the raft keep the bear from the deck's edge nearest the basket: pushing at them for ever
    // it never threw, and stayed tied up while the letters were still owed there.
    const parcel = (x: number) => ({ kind: 'parcel' as const, x, z: 0.5, netted: true });
    const scenario: Scenario = {
      name: 'harbour-walled',
      description: 'Tied up at the harbour, letters for it on the deck and a row of netted parcels between them and the basket.',
      start: {
        raft: { s: 14, d: 0, yawOffset: 0 }, layout: STARTER, carried: 0, bear: { x: 1.1, z: -1 },
        near: { kind: 'harbour', index: 0, before: -5.4, out: 1.8 },
        nets: [[0, 2], [1, 2], [2, 2]],
        cargo: [parcel(-1), parcel(0), parcel(1)],
        post: { contracts: [{ kind: 'letters', dock: 'near', at: { x: 1.1, z: -0.4 } }] },
      },
    };
    const sim = await Sim.create({ seed: 1, scenario });
    courierFor(sim, 20);
    expect(sim.events.all.some((e) => e.type === 'moored')).toBe(true);
    expect(sim.observe().post.contracts[0].state).toBe('delivered');
    expect(sim.outcome).toBe('finished');
    sim.dispose();
  });
});
