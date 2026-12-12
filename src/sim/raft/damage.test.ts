import { describe, expect, it } from 'vitest';
import { NEUTRAL } from '../input.ts';
import { Sim } from '../sim.ts';
import { breakUp } from './breakup.ts';
import { impactDamage } from './damage.ts';

describe('damage', () => {
  it('costs a cell 4 × (v − 1)² HP for a knock at v m/s, and nothing for a nudge', () => {
    expect(impactDamage(0.8)).toBe(0);
    expect(impactDamage(1)).toBe(0);
    expect(impactDamage(3)).toBeCloseTo(16);
    expect(impactDamage(5)).toBeCloseTo(64);
  });
});

describe('breaking up', () => {
  // The starter raft's slots, bow row first: 0 1 2 / 3 4 5 / 6 7 8 / 9 10 11. The tiller stands on 10.
  const all = Array<boolean>(12).fill(true);

  it('floats a broken cell off on its own while the rest holds together', () => {
    expect(breakUp(3, 4, all, [4], 10)).toEqual({ kept: [0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 11], loose: [[4]] });
  });

  it("carries off whatever no longer holds to the tiller's cell, as one chunk", () => {
    const r = breakUp(3, 4, all, [6, 7, 8], 10);
    expect(r.kept).toEqual([9, 10, 11]);
    expect(r.loose).toEqual([[6], [7], [8], [0, 1, 2, 3, 4, 5]]);
  });

  it("keeps the biggest part when the tiller's own cell breaks", () => {
    const r = breakUp(3, 4, all, [1, 4, 7, 10], 10);
    // The left and right columns are as big: the first in slot order stays.
    expect(r.kept).toEqual([0, 3, 6, 9]);
    expect(r.loose).toEqual([[1], [4], [7], [10], [2, 5, 8, 11]]);
  });

  it('keeps nothing when no cell is left', () => {
    expect(breakUp(1, 2, [true, true], [0, 1], 1).kept).toEqual([]);
  });
});

describe('a raft rammed into a boulder', () => {
  // The ram scenario: moving with 3.5 m/s water straight at a 1.5 m boulder, and nobody at the oar.
  const run = async (ticks: number) => {
    const sim = await Sim.create({ seed: 1, scenario: 'ram' });
    const hashes: string[] = [];
    let loose = 0;
    let firstBreak = -1;
    try {
      while (!sim.outcome && sim.tick < ticks) {
        sim.step(NEUTRAL);
        if (sim.tick % 50 === 0) hashes.push(sim.hash());
        if (firstBreak < 0 && sim.events.all.some((e) => e.type === 'break')) {
          firstBreak = sim.tick;
          loose = sim.snapshot().loose.length;
        }
      }
      return { events: sim.events.all.slice(), hashes, loose, firstBreak, outcome: sim.outcome, cells: sim.observe().raft.cells };
    } finally {
      sim.dispose();
    }
  };

  it('knocks the bow cell by how fast it closed, and the pin then wears cells off as loose pieces', async () => {
    const r = await run(50 * 120);
    const hit = r.events.find((e) => e.type === 'hit')!;
    const speed = hit.speed as number;
    expect(speed).toBeGreaterThan(3);
    expect(speed).toBeLessThan(4.5);
    // The event rounds the speed to 0.1 m/s.
    expect(Math.abs((hit.damage as number) - impactDamage(speed))).toBeLessThan(1.5);
    // The knock alone leaves the cell standing; held there by the current, it gives way within seconds.
    const breaks = r.events.filter((e) => e.type === 'break');
    expect(breaks.length).toBeGreaterThan(0);
    expect(r.firstBreak - hit.tick).toBeGreaterThan(25);
    expect(r.firstBreak - hit.tick).toBeLessThan(50 * 10);
    expect(r.loose).toBeGreaterThan(0);
    // It breaks up around the boulder until it washes free, or is wrecked.
    expect(r.outcome === 'finished' || r.outcome === 'wrecked').toBe(true);
    expect(r.cells).toBeLessThan(12);
  });

  it('breaks up the same way every time', async () => {
    const a = await run(50 * 30);
    const b = await run(50 * 30);
    expect(a.firstBreak).toBeGreaterThan(0);
    expect(b.hashes).toEqual(a.hashes);
  });
});
