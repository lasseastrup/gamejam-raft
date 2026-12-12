import { beforeAll, describe, expect, it } from 'vitest';
import { DT } from '../core/time.ts';
import { NEUTRAL } from '../input.ts';
import { initPhysics, RAPIER, type World } from '../physics/rapier.ts';
import { STARTER } from '../rules/raft.ts';
import { DRIFTWOOD } from '../rules/river.ts';
import { emptySample } from '../river/field.ts';
import { Sim } from '../sim.ts';
import { emptyMotion, type Knock, motionOf, Wear } from './damage.ts';
import { Loose } from './loose.ts';
import { Raft } from './raft.ts';

beforeAll(async () => {
  await initPhysics();
});

/** A world without gravity or water: only the bodies and what they do to each other. */
function space(): World {
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  world.timestep = DT;
  return world;
}

/** A log of driftwood at (x, z), free, its deck level with a raft's at y = 0, so they meet face to face. */
function log(world: World, x: number, z: number): Loose {
  const l = Loose.driftwood(world, 0, { s: 0, d: 0, x, z, yaw: 0, piece: 'log', hp: 1 }, emptySample(), false);
  l.body.setTranslation({ x, y: 0, z }, true);
  l.body.recomputeMassPropertiesFromColliders();
  return l;
}

/** Steps `world` `ticks` times, reading the raft's wear after each step; returns every knock. */
function run(world: World, raft: Raft, ticks: number): Knock[] {
  const wear = new Wear(raft.pieces.length);
  const before = emptyMotion();
  const knocks: Knock[] = [];
  for (let t = 0; t < ticks; t++) {
    motionOf(raft.body, before);
    world.step();
    wear.read(world, raft.contacts, before, raft.hp, knocks);
  }
  return knocks;
}

describe('things afloat and the raft', () => {
  it('lets driftwood bump the raft without costing it HP', () => {
    const world = space();
    // The starter raft's bow edge is 2 m ahead (−z) of its middle; the log comes at it from 5 m at 4 m/s.
    const raft = new Raft(world, STARTER, { x: 0, y: 0, z: 0, yaw: 0 });
    const drift = log(world, 0, -5);
    drift.body.setLinvel({ x: 0, y: 0, z: 4 }, true);
    const hp = raft.hp.slice();
    const knocks = run(world, raft, 100);
    expect(raft.body.linvel().z).toBeGreaterThan(0.3); // it was hit, and pushed astern
    expect(knocks).toEqual([]);
    expect(Array.from(raft.hp)).toEqual(Array.from(hp));
    world.free();
  });

  it('strains a raft held against driftwood that is itself held, as it would on rock', () => {
    const world = space();
    const raft = new Raft(world, STARTER, { x: 0, y: 0, z: 0, yaw: 0 });
    // The log lies against the bow's middle cell, and a wall of rock holds it from beyond.
    log(world, 0, -2.5);
    world.createCollider(RAPIER.ColliderDesc.cuboid(3, 1, 0.5).setTranslation(0, -0.3, -3.5));
    // 4 kN driving the raft ahead: 2.5 kN beyond what the lashings take.
    raft.body.addForce({ x: 0, y: 0, z: -4000 }, true);
    const hp = raft.hp.slice();
    const knocks = run(world, raft, 150);
    const lost = Array.from(raft.hp, (v, s) => hp[s] - v);
    expect(knocks).toEqual([]);
    // The bow row takes it all (the log's corners press on the cells beside the middle one too): 5 HP a second for
    // every kN they are pressed with beyond 1.5 kN, for most of the 3 s.
    const bow = lost[0] + lost[1] + lost[2];
    expect(bow).toBeGreaterThan(25);
    expect(bow).toBeLessThan(80);
    expect(lost.slice(3).every((v) => v === 0)).toBe(true);
    world.free();
  });
});

describe('driftwood in the river', () => {
  async function flotsam(seconds: number, each?: (sim: Sim) => void): Promise<Sim> {
    const sim = await Sim.create({ seed: 1, scenario: 'flotsam' });
    for (let t = 0; t < seconds * 50; t++) {
      sim.step(NEUTRAL);
      each?.(sim);
    }
    return sim;
  }

  it('floats a log beside the raft on with the water, and a barrel waits by the bank until the raft draws near', async () => {
    const at = emptySample();
    let logStart = -1, logEnd = -1, waited = true, freed = -1;
    const sim = await flotsam(30, (s) => {
      const o = s.observe();
      const snap = s.snapshot();
      const logNow = o.afloat.find((a) => a.kind === 'log')!;
      const barrel = o.afloat.find((a) => a.kind === 'barrel')!;
      s.river.sample(logNow.x, logNow.z, at);
      if (logStart < 0) logStart = at.s;
      logEnd = at.s;
      if (s.tick === 250) {
        // Settled: the log's deck rides a little above the water.
        const p = snap.loose.find((l) => l.id === logNow.id)!.p;
        expect(p[1] - at.surfaceY).toBeGreaterThan(0.05);
        expect(p[1] - at.surfaceY).toBeLessThan(0.3);
      }
      if (barrel.distance > DRIFTWOOD.release + 1) {
        s.river.sample(barrel.x, barrel.z, at);
        if (!barrel.snagged || Math.abs(at.s - 64) > 2 || Math.abs(at.d + 6) > 2) waited = false;
      } else if (freed < 0 && !barrel.snagged) {
        freed = s.tick;
      }
    });
    expect(waited).toBe(true);
    expect(freed).toBeGreaterThan(0);
    expect(logEnd - logStart).toBeGreaterThan(20);
    sim.dispose();
  });

  it('drifts the same way every time', async () => {
    const a = await flotsam(30);
    const b = await flotsam(30);
    expect(a.hash()).toBe(b.hash());
    a.dispose();
    b.dispose();
  });
});
