// A low bridge across a glide: a raft drifting down its middle span passes under it with the bear standing on it; a
// bear jumping under the deck meets it as a ceiling, and one jumping at its upstream edge catches the edge and climbs
// onto the bridge; under a bridge lower than the bear stands, the deck knocks it off backward as the raft carries it
// on.
import { describe, expect, it } from 'vitest';
import { BTN, type InputFrame, NEUTRAL } from './input.ts';
import { bridgeRiver, lowBridgeRiver } from './river/sample.ts';
import { BEAR } from './rules/bear.ts';
import { Sim } from './sim.ts';
import { deckOverhead } from './structures/bridges.ts';

const JUMP: InputFrame = { mx: 0, my: 0, buttons: BTN.JUMP, aim: 0 };

describe('a low bridge', () => {
  it('lets a raft drifting down its middle span pass under, the bear standing on it untouched', async () => {
    const bridge = bridgeRiver().bridges[0];
    const sim = await Sim.create({ seed: 1, scenario: 'bridge' });
    let knocked = false, offRaft = false;
    while (sim.observe().raft.s < bridge.s + 15 && sim.tick < 50 * 60) {
      sim.step(NEUTRAL);
      const bear = sim.observe().bear;
      knocked ||= bear.state === 'stunned';
      offRaft ||= !bear.onRaft;
    }
    const raft = sim.observe().raft;
    expect(raft.s).toBeGreaterThan(bridge.s + 15);
    expect(raft.cellsLost).toBe(0);
    expect(knocked).toBe(false);
    expect(offRaft).toBe(false);
    sim.dispose();
  });

  it('stops a bear jumping under it at the deck, and lets it land back aboard', async () => {
    const river = bridgeRiver(), bridge = river.bridges[0];
    const sim = await Sim.create({ seed: 1, scenario: 'bridge' });
    // Wholly under the deck: its middle within the deck's width less its own radius.
    const wholly = (b: { x: number; z: number }) => deckOverhead(river, b.x, -10, b.z, 100, -BEAR.radius) !== null;
    let jumped = false, hold = 0, deepest = -Infinity, airborne = 0;
    while (sim.observe().raft.s < bridge.s + 15 && sim.tick < 50 * 60) {
      const before = sim.snapshot().bear;
      if (!jumped && before.grounded && wholly(before)) {
        jumped = true;
        hold = 20;
      }
      sim.step(hold-- > 0 ? JUMP : NEUTRAL);
      const b = sim.snapshot().bear;
      if (!b.grounded && b.y < bridge.under && wholly(b)) {
        airborne++;
        deepest = Math.max(deepest, b.y + BEAR.height + BEAR.skin - bridge.under);
      }
    }
    expect(jumped).toBe(true);
    expect(airborne).toBeGreaterThan(5);
    expect(deepest).toBeLessThan(0.05);
    for (let t = 0; t < 100; t++) sim.step(NEUTRAL);
    expect(sim.observe().bear.onRaft).toBe(true);
    sim.dispose();
  });

  it('lets a bear jumping at its upstream edge catch the edge and climb onto the bridge', async () => {
    const bridge = bridgeRiver().bridges[0];
    const sim = await Sim.create({ seed: 1, scenario: 'bridge' });
    let caught = false, onDeck = false;
    while (sim.observe().raft.s < bridge.s + 15 && sim.tick < 50 * 60) {
      // A full-height jump every second as the raft nears the bridge.
      const near = Math.abs(sim.observe().raft.s - bridge.s) < 8;
      sim.step(near && sim.tick % 50 < 20 ? JUMP : NEUTRAL);
      const b = sim.snapshot().bear;
      caught ||= b.state === 'hang';
      onDeck ||= b.grounded && Math.abs(b.y - (bridge.under + bridge.thick)) < 0.05;
    }
    expect(caught).toBe(true);
    expect(onDeck).toBe(true);
    sim.dispose();
  });

  it('knocks a bear standing taller than it is off backward as the raft passes under', async () => {
    const bridge = lowBridgeRiver().bridges[0];
    const sim = await Sim.create({ seed: 1, scenario: 'low-bridge' });
    let knockedAt: number | null = null;
    while (sim.observe().raft.s < bridge.s + 25 && sim.tick < 50 * 60) {
      sim.step(NEUTRAL);
      const o = sim.observe();
      if (knockedAt === null && o.bear.state === 'stunned') knockedAt = o.raft.s;
    }
    expect(knockedAt).not.toBeNull();
    expect(Math.abs(knockedAt! - bridge.s)).toBeLessThan(5);
    // Thrown back the way it came: into the water upstream of the raft, or down on its deck behind where it stood.
    const o = sim.observe();
    expect(o.bear.inWater || o.bear.onRaft).toBe(true);
    sim.dispose();
  });

  it('finds what is overhead only below the deck and within its footprint', () => {
    const river = bridgeRiver();
    const b = river.bridges[0];
    const h = BEAR.height;
    // A bear on a raft's deck under the middle span: its head is below a 2.1 m bridge.
    expect(deckOverhead(river, b.x, b.under - 2.1 + 0.2, b.z, h, BEAR.radius)).toBeNull();
    // Standing on something 0.5 m tall there, its head reaches into the deck.
    expect(deckOverhead(river, b.x, b.under - 2.1 + 0.7, b.z, h, BEAR.radius)).toBe(b);
    // Standing on the deck itself, it is on the bridge, not under it.
    expect(deckOverhead(river, b.x, b.under + b.thick, b.z, h, BEAR.radius)).toBeNull();
    // Upstream of the deck, nothing is overhead.
    expect(deckOverhead(river, b.x - b.tx * 3, b.under - 1, b.z - b.tz * 3, h, BEAR.radius)).toBeNull();
  });
});
