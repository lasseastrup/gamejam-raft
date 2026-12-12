// The raft floats by its pieces' real volumes and weights, and the bear's weight and steps move it as they would a
// real raft. Bounds are loose: these check the physics, not its last decimal.
import { describe, expect, it } from 'vitest';
import { ticksFor } from '../core/time.ts';
import { NEUTRAL, type InputFrame } from '../input.ts';
import { buildHull, cellMass } from '../raft/hull.ts';
import { PIECES, pieceDisplacement, pieceMass, volumeOf } from '../rules/pieces.ts';
import { BEAR } from '../rules/bear.ts';
import { Sim } from '../sim.ts';
import { levelLift, restDeckY } from './water.ts';

const RIGHT: InputFrame = { mx: 0.3, my: 0, buttons: 0, aim: 0 };
const LEFT: InputFrame = { mx: -0.3, my: 0, buttons: 0, aim: 0 };

function run(sim: Sim, input: InputFrame, seconds: number): void {
  for (let i = 0; i < ticksFor(seconds); i++) sim.step(input);
}

describe('hull', () => {
  it('weighs and displaces what its pieces do, and its columns hold each part exactly', () => {
    const hull = buildHull(['LLL', 'BDB']);
    const pieces = [PIECES.log, PIECES.log, PIECES.log, PIECES.barrel, PIECES.deck, PIECES.barrel];
    expect(hull.mass).toBeCloseTo(pieces.reduce((s, p) => s + pieceMass(p), 0), 6);
    expect(hull.displacement).toBeCloseTo(pieces.reduce((s, p) => s + pieceDisplacement(p), 0), 6);
    hull.parts.forEach((part, k) => {
      const held = hull.columns.filter((c) => c.part === k).reduce((s, c) => s + c.area * (c.top - c.bottom), 0);
      expect(held).toBeCloseTo(volumeOf(part.shape), 9);
    });
  });

  it('puts a log cell\'s weight in its logs, under the deck', () => {
    const hull = buildHull(['L']);
    const m = cellMass(hull, 0);
    expect(m.mass).toBeCloseTo(pieceMass(PIECES.log), 9);
    expect(m.com.y).toBeCloseTo(-0.165, 6);
    // Flat and wide: hardest to spin about the vertical.
    expect(m.inertia.y).toBeGreaterThan(m.inertia.x);
    expect(m.inertia.y).toBeGreaterThan(m.inertia.z);
  });

  it('refuses layouts it cannot build', () => {
    expect(() => buildHull(['LXL'])).toThrow(/unknown piece "X"/);
    expect(() => buildHull(['L.L'])).toThrow(/falls apart/);
  });
});

describe('floating', () => {
  it('rests where the water it displaces weighs as much as the raft: a plank deck by the textbook draft', () => {
    // A flat wooden deck is a box: it sinks until the displaced water weighs as much as it does.
    const hull = buildHull(['DDD', 'DDD']);
    const deckY = restDeckY(hull, hull.mass, 0);
    const draft = hull.mass / (1000 * 6);
    expect(deckY).toBeCloseTo(0.06 - draft, 6);
    expect(levelLift(hull, deckY, 0)).toBeCloseTo(hull.mass, 3);
  });

  it('holds the raft up by exactly its weight once settled', async () => {
    for (const scenario of ['drift', 'barrels', 'planks']) {
      const sim = await Sim.create({ seed: 1, scenario });
      run(sim, NEUTRAL, 10);
      const raft = sim.observe().raft;
      expect(Math.abs(raft.load * raft.displacement - raft.mass) / raft.mass).toBeLessThan(0.02);
      sim.dispose();
    }
  });

  it('floats a light barrel raft higher than the heavy log raft, and planks alone barely at all', async () => {
    const height = async (scenario: string) => {
      const sim = await Sim.create({ seed: 1, scenario });
      run(sim, NEUTRAL, 6);
      const raft = sim.observe().raft;
      const above = raft.y - sim.river.centre(raft.s).y;
      sim.dispose();
      return above;
    };
    const logs = await height('drift');
    const barrels = await height('barrels');
    const planks = await height('planks');
    expect(barrels).toBeGreaterThan(logs + 0.05);
    expect(logs).toBeGreaterThan(planks + 0.05);
    expect(planks).toBeGreaterThan(0);
    expect(planks).toBeLessThan(0.05);
  });

  it('lists toward pieces with nothing under them to float on', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'lopsided' });
    run(sim, NEUTRAL, 8);
    // The planks are on the right; the bear stands in the middle.
    expect(sim.observe().raft.heel).toBeGreaterThan(1.5);
    sim.dispose();
  });
});

describe('the bear aboard', () => {
  // Walking slowly toward a side, the bear stops at the edge (it would run off it: docs/BEAR.md §4, teeter).
  const toEdge = (sim: Sim, input: InputFrame) => {
    for (let i = 0; i < ticksFor(5) && sim.observe().bear.state !== 'teeter'; i++) sim.step(input);
  };
  const heelAtEdges = async (scenario: string) => {
    const sim = await Sim.create({ seed: 1, scenario });
    run(sim, NEUTRAL, 3);
    toEdge(sim, RIGHT);
    run(sim, NEUTRAL, 5);
    const right = sim.observe().raft.heel;
    toEdge(sim, LEFT);
    run(sim, NEUTRAL, 5);
    const left = sim.observe().raft.heel;
    expect(sim.observe().bear.onRaft).toBe(true);
    sim.dispose();
    return { right, left };
  };

  it('lists the raft toward the side it stands on, more on a light barrel raft than on logs', async () => {
    const logs = await heelAtEdges('drift');
    expect(logs.right).toBeGreaterThan(0.4);
    expect(logs.right).toBeLessThan(4);
    expect(logs.left).toBeLessThan(-0.4);
    const barrels = await heelAtEdges('barrels');
    expect(barrels.right).toBeGreaterThan(2.5 * logs.right);
    expect(barrels.left).toBeLessThan(2.5 * logs.left);
  });

  it('pushes the raft back as it sets off: the raft and the bear keep their shared centre of mass', async () => {
    const walker = await Sim.create({ seed: 1, scenario: 'drift' });
    const stander = await Sim.create({ seed: 1, scenario: 'drift' });
    // Once the raft moves with the water (a raft pushed back against a current it has not caught is dragged on harder,
    // which is real but not what this checks), one bear walks toward the bow and stops; the other stands still.
    run(walker, NEUTRAL, 25);
    run(stander, NEUTRAL, 25);
    const before = walker.observe().bear.z;
    run(walker, { mx: 0, my: 1, buttons: 0, aim: 0 }, 0.4);
    run(stander, NEUTRAL, 0.4);
    run(walker, NEUTRAL, 0.3);
    run(stander, NEUTRAL, 0.3);
    const a = walker.observe(), b = stander.observe();
    const walked = a.bear.z - before;
    expect(walked).toBeLessThan(-0.8);
    // Along the raft (its forward is -z in its own frame), the raft moved back by the bear's share of the walk.
    const fx = -Math.sin(a.raft.yaw), fz = -Math.cos(a.raft.yaw);
    const moved = (a.raft.x - b.raft.x) * fx + (a.raft.z - b.raft.z) * fz;
    const expected = (BEAR.mass / a.raft.mass) * walked;
    expect(moved).toBeLessThan(0);
    expect(Math.abs(moved - expected)).toBeLessThan(0.3 * Math.abs(expected));
    walker.dispose();
    stander.dispose();
  });
});
