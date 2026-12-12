// A beaver dam across a fork's slow channel: the pond behind it barely moves and the river goes down the fast channel,
// so a raft drifting down the middle follows the river past the island's open side, the helmsman steers that way too,
// and a raft that drifts into the pond comes to rest against the dam.
import { describe, expect, it } from 'vitest';
import { createBot } from './bots/index.ts';
import { NEUTRAL } from './input.ts';
import { emptySample } from './river/field.ts';
import { generateRiver } from './river/generate.ts';
import { damRiver } from './river/sample.ts';
import { DAMS } from './rules/river.ts';
import { Sim } from './sim.ts';

describe('a beaver dam', () => {
  it('holds its channel back to a still pond and sends the river down the other', () => {
    const river = damRiver(), m = river.dams[0];
    const out = emptySample();
    const c = river.centre(m.s - 15);
    river.sample(c.x - c.tz * m.d, c.z + c.tx * m.d, out);
    expect(Math.hypot(out.flowX, out.flowZ)).toBeLessThan(0.5);
    const open = river.forks[0].d - m.side * 12;
    river.sample(c.x - c.tz * open, c.z + c.tx * open, out);
    expect(Math.hypot(out.flowX, out.flowZ)).toBeGreaterThan(3);
  });

  it('lets a raft drifting down the middle follow the river past the island on its open side', async () => {
    const river = damRiver(), m = river.dams[0];
    const sim = await Sim.create({ seed: 1, scenario: 'dam' });
    let side = 0;
    while (sim.observe().raft.s < river.forks[0].s1 + 10 && !sim.outcome && sim.tick < 50 * 150) {
      sim.step(NEUTRAL);
      const r = sim.observe().raft;
      if (Math.abs(r.s - m.s) < 2) side = Math.sign(r.d - river.forks[0].d);
    }
    expect(sim.outcome).toBeNull();
    expect(side).toBe(-m.side);
    expect(sim.observe().raft.s).toBeGreaterThan(river.forks[0].s1 + 10);
    sim.dispose();
  });

  it('is steered round by the helmsman, down the open channel', async () => {
    const river = damRiver(), m = river.dams[0];
    const sim = await Sim.create({ seed: 1, scenario: 'dam' });
    const bot = createBot('helmsman', 1);
    let side = 0;
    while (sim.observe().raft.s < river.forks[0].s1 + 10 && !sim.outcome && sim.tick < 50 * 150) {
      sim.step(bot.next(sim.observe()));
      const r = sim.observe().raft;
      if (Math.abs(r.s - m.s) < 2) side = Math.sign(r.d - river.forks[0].d);
    }
    expect(side).toBe(-m.side);
    expect(sim.observe().raft.s).toBeGreaterThan(river.forks[0].s1 + 10);
    sim.dispose();
  });

  it('stops a raft in its pond against it', async () => {
    const m = damRiver().dams[0];
    const sim = await Sim.create({ seed: 1, scenario: 'dam-pond' });
    let furthest = -Infinity;
    for (let t = 0; t < 50 * 60 && !sim.outcome; t++) {
      sim.step(NEUTRAL);
      furthest = Math.max(furthest, sim.observe().raft.s);
    }
    // Its middle stays above the dam's upstream face, and it comes to rest close against it.
    expect(furthest).toBeLessThan(m.s - m.thick / 2);
    expect(furthest).toBeGreaterThan(m.s - m.thick / 2 - 4);
    sim.dispose();
  });
});

describe('the generator', () => {
  it('dams only a fork\'s slow channel, leaving the pond DAMS.seep of the river and the fast channel the rest', () => {
    for (let seed = 1; seed <= 150; seed++) {
      const g = generateRiver(seed);
      for (const seg of g.segments) {
        const f = seg.fork;
        if (!f || f.dam === undefined) continue;
        expect(seg.stretch).toBeGreaterThan(0);
        const slow = f.fast < 0 ? f.right : f.left, quick = f.fast < 0 ? f.left : f.right;
        expect(slow.share).toBeCloseTo(DAMS.seep, 9);
        expect(quick.share).toBeCloseTo(1 - DAMS.seep, 9);
        expect(g.river.dams.some((m) => m.s > seg.s && m.s < seg.s + seg.length && m.side === -f.fast)).toBe(true);
      }
    }
  });
});
