// The post office's slipway: it holds the raft still while the bear builds, lets it go at the lever, keeps the pile,
// and fits the head pool of every run's river. Bounds are loose where the water decides.
import { beforeAll, describe, expect, it } from 'vitest';
import { rotate } from '../core/frames.ts';
import { DT, ticksFor } from '../core/time.ts';
import { NEUTRAL } from '../input.ts';
import { initPhysics, RAPIER } from '../physics/rapier.ts';
import { Player } from '../replay.ts';
import { emptySample } from '../river/field.ts';
import { generateRiver } from '../river/generate.ts';
import { BUILD, SLIPWAY } from '../rules/build.ts';
import { halfHeight, PIECES } from '../rules/pieces.ts';
import { runHeadless } from '../run.ts';
import { Sim } from '../sim.ts';
import { Slipway } from './slipway.ts';

beforeAll(async () => {
  await initPhysics();
});

function run(sim: Sim, seconds: number): void {
  for (let t = 0; t < ticksFor(seconds); t++) sim.step(NEUTRAL);
}

/** The world point of (x, z) on the raft's deck. */
function onDeck(sim: Sim, x: number, z: number): { x: number; z: number } {
  const r = sim.snapshot().raft;
  const at = rotate({ x: r.q[0], y: r.q[1], z: r.q[2], w: r.q[3] }, x, 0, z, { x: 0, y: 0, z: 0 });
  return { x: r.p[0] + at.x, z: r.p[2] + at.z };
}

/** m from the jetty's side (out from the bank) to the raft's nearest edge, at its stern row. */
function clearOfJetty(sim: Sim): number {
  const slip = sim.snapshot().slipway!;
  const cells = sim.snapshot().raft.cells;
  const minX = Math.min(...cells.map((c) => c.x)) - 0.5;
  const maxZ = Math.max(...cells.map((c) => c.z));
  const p = onDeck(sim, minX, maxZ);
  const side = { x: slip.jetty.x + slip.out.x * slip.jetty.width / 2, z: slip.jetty.z + slip.out.z * slip.jetty.width / 2 };
  return (p.x - side.x) * slip.out.x + (p.z - side.z) * slip.out.z;
}

describe('the slipway', () => {
  it('holds the raft level and still through 30 s of current, and the lever lets it go downstream', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'slipway' });
    sim.step(NEUTRAL);
    const start = sim.snapshot().raft;
    const flow = sim.river.sample(start.p[0], start.p[2], emptySample());
    expect(Math.hypot(flow.flowX, flow.flowZ)).toBeGreaterThan(0.3);
    run(sim, 30);
    const held = sim.snapshot().raft;
    for (let k = 0; k < 3; k++) expect(held.p[k]).toBeCloseTo(start.p[k], 6);
    for (let k = 0; k < 4; k++) expect(held.q[k]).toBeCloseTo(start.q[k], 6);
    const obs = sim.observe();
    expect(Math.abs(obs.raft.heel)).toBeLessThan(0.01);
    expect(Math.abs(obs.raft.trim)).toBeLessThan(0.01);
    expect(obs.raft.freeboard).toBeGreaterThan(0.08);
    expect(sim.outcome).toBeNull();
    expect(sim.launch()).toBe(true);
    expect(sim.launch()).toBe(false);
    run(sim, 20);
    const free = sim.observe();
    expect(free.raft.s - obs.raft.s).toBeGreaterThan(8);
    expect(free.raft.d - obs.raft.d).toBeGreaterThan(0.5);
    expect(sim.snapshot().slipway!.held).toBe(false);
    expect(sim.snapshot().slipway!.lever.pulled).toBe(true);
    expect(sim.outcome).toBeNull();
    sim.dispose();
  });

  it('keeps a raft that grows in the slip with its stern on the head and its side by the jetty, where nothing is built', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'slipway' });
    run(sim, 1);
    expect(clearOfJetty(sim)).toBeCloseTo(SLIPWAY.gap, 2);
    // Nothing goes on the jetty's side, where the bear steps aboard over the gap.
    const barrel = sim.takeFromPile(sim.pile().findIndex((p) => p.piece === 'barrel'))!;
    expect(sim.findSlot('barrel', { x: -0.9, z: 0.5 }, Math.PI / 2)?.reason).toBe('jetty');
    expect(sim.place(barrel.piece, barrel.hp, { i: -1, j: 0, side: null })).toBeNull();
    // A barrel on the channel's side and a log astern: the raft keeps its side by the jetty and eases forward.
    expect(sim.place(barrel.piece, barrel.hp, { i: 2, j: 0, side: null })).not.toBeNull();
    const log = sim.takeFromPile(0)!;
    expect(sim.place(log.piece, log.hp, { i: 0, j: 2, side: null })).not.toBeNull();
    run(sim, 3);
    expect(clearOfJetty(sim)).toBeCloseTo(SLIPWAY.gap, 2);
    const snap = sim.snapshot();
    const head = snap.slipway!.head;
    const stern = onDeck(sim, 0, Math.max(...snap.raft.cells.map((c) => c.z)) + 0.5);
    expect((stern.x - head.x) * snap.slipway!.along.x + (stern.z - head.z) * snap.slipway!.along.z).toBeCloseTo(0, 2);
    // The oar went back to the new stern, and the lever is in reach of the raft's stern corner by the jetty.
    expect(snap.tiller.z).toBe(2);
    const lever = sim.lever()!;
    const corner = onDeck(sim, Math.min(...snap.raft.cells.map((c) => c.x)) - 0.5, 2);
    expect(Math.hypot(lever.x - corner.x, lever.z - corner.z)).toBeLessThan(SLIPWAY.lever.reach);
    sim.dispose();
  });

  it('hands pieces off its pile and takes them back, worn pieces keeping their HP once built in', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'slipway' });
    const pile = sim.pile();
    expect(pile.length).toBe(9);
    expect(sim.snapshot().slipway!.pile.length).toBe(9);
    const worn = pile.findIndex((p) => p.piece === 'log' && p.hp < PIECES.log.hp);
    const got = sim.takeFromPile(worn)!;
    expect(got).toEqual({ piece: 'log', hp: 36 });
    expect(sim.pile().length).toBe(8);
    expect(sim.takeFromPile(99)).toBeNull();
    const slot = sim.findSlot('log', { x: 0.8, z: -0.5 }, -Math.PI / 2)!;
    expect([slot.i, slot.j, slot.valid]).toEqual([2, 0, true]);
    expect(sim.place(got.piece, got.hp, slot)).not.toBeNull();
    const cell = sim.snapshot().raft.cells.find((c) => c.i === 2 && c.j === 0)!;
    expect(cell.hp).toBeCloseTo(36 / PIECES.log.hp, 9);
    // Back on the pile goes a piece, and the pile has room for only so many.
    const net = sim.takeFromPile(sim.pile().findIndex((p) => p.piece === 'net'))!;
    expect(sim.putOnPile(net.piece, net.hp)).toBe(true);
    expect(sim.pile().at(-1)).toEqual({ piece: 'net', hp: 30 });
    while (sim.pile().length < SLIPWAY.pile.count) expect(sim.putOnPile('deck', 40)).toBe(true);
    expect(sim.putOnPile('deck', 40)).toBe(false);
    sim.dispose();
  });

  it('builds the same raft and runs the same way every time, and differently when built differently', async () => {
    const build = async (where: [number, number]) => {
      const sim = await Sim.create({ seed: 4, scenario: 'slipway' });
      run(sim, 0.5);
      for (const piece of ['log', 'barrel', 'net'] as const) {
        const got = sim.takeFromPile(sim.pile().findIndex((p) => p.piece === piece))!;
        const at = piece === 'net' ? [0, 0] : piece === 'log' ? where : [where[0], where[1] + 1];
        sim.place(got.piece, got.hp, { i: at[0], j: at[1], side: null });
        run(sim, 0.5);
      }
      sim.launch();
      run(sim, 8);
      const hash = sim.hash();
      sim.dispose();
      return hash;
    };
    const a = await build([2, 0]);
    expect(await build([2, 0])).toBe(a);
    expect(await build([0, 2])).not.toBe(a);
  });

  it('plays the scripted build back from its replay to the same hash', async () => {
    // The script is the scenario's, not input: a replay holds only the bear's sticks, and plays the builds back.
    const first = await runHeadless({ seed: 2, bot: 'idle', scenario: 'slipway-build', maxTicks: ticksFor(30) });
    const again = await runHeadless({ seed: 2, bot: 'idle', scenario: 'slipway-build', maxTicks: ticksFor(30) });
    expect(again.hashes).toEqual(first.hashes);
    const sim = await Sim.create({ seed: first.replay.seed, scenario: first.replay.scenario });
    const player = new Player(first.replay);
    while (sim.tick < first.ticks) sim.step(player.next());
    expect(sim.hash()).toBe(first.hash);
    expect(sim.events.all.filter((e) => e.type === 'build').length).toBe(9);
    expect(sim.events.all.some((e) => e.type === 'launch')).toBe(true);
    sim.dispose();
  });

  it('fits the post office\'s pool at the head of every run\'s river, on either bank', () => {
    const at = emptySample();
    // A barrel hangs deepest under the deck, and a loaded raft's deck stands at least 10 cm above the water.
    const keel = -Math.min(...PIECES.barrel.parts.map((p) => p.y - halfHeight(p.shape))) - 0.1;
    for (let seed = 1; seed <= 24; seed++) {
      const generated = generateRiver(seed);
      const river = generated.river;
      const pool = generated.segments[0];
      expect(pool.kind).toBe('office');
      for (const side of [-1, 1] as const) {
        const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
        world.timestep = DT;
        const slip = new Slipway(world, river, { s: 12, side }, [{ piece: 'log' }]);
        // The jetty and the biggest raft in its slip lie in the pool, the raft in water deep enough for its barrels.
        expect(12 + SLIPWAY.jetty.from).toBeGreaterThan(pool.s);
        expect(12 + Math.max(SLIPWAY.jetty.to, BUILD.maxRows)).toBeLessThan(pool.s + pool.length);
        for (const along of [0, BUILD.maxRows]) {
          for (const out of [SLIPWAY.jetty.reach + SLIPWAY.gap, SLIPWAY.jetty.reach + SLIPWAY.gap + BUILD.maxCols]) {
            const p = slip.at(along, out);
            river.sample(p.x, p.z, at);
            expect(at.inChannel).toBe(true);
            expect(at.depth).toBeGreaterThan(keel);
          }
        }
        expect(river.docks.every((k) => k.s > 12 + SLIPWAY.jetty.to + 10)).toBe(true);
        world.free();
      }
    }
  });
});
