// Which section the run calls for: the rapids' busy round comes in on rough water and a fall ahead, holds for a while
// once there, and stays out of calm water; the night's comes after dusk. (The music itself is checked by its samples
// on dev/music.html, which the smoke test opens.)
import { describe, expect, it } from 'vitest';
import { DT } from '../sim/core/time.ts';
import { createBot } from '../sim/bots/index.ts';
import { CLOCK } from '../sim/rules/post.ts';
import { Sim } from '../sim/sim.ts';
import { BUSY, RoughWater, sectionFor } from './music.ts';

/** Busy spells (s) over a run's first `ticks`, as the page would see them each tick. */
async function spells(seed: number, scenario: string, bot: string, ticks: number): Promise<{ busy: number[]; share: number }> {
  const sim = await Sim.create({ seed, scenario });
  const driver = createBot(bot, seed);
  const water = new RoughWater();
  const busy: number[] = [];
  let run = 0, total = 0;
  try {
    while (!sim.outcome && sim.tick < ticks) {
      sim.step(driver.next(sim.observe()));
      const p = sim.snapshot().raft.p;
      if (water.update(sim.river, p[0], p[2], DT)) {
        run++;
        total++;
      } else if (run) {
        busy.push(run * DT);
        run = 0;
      }
    }
    if (run) busy.push(run * DT);
    return { busy, share: total / sim.tick };
  } finally {
    sim.dispose();
  }
}

describe('the music\'s sections', () => {
  it('the narrows call for the busy round, which holds once it comes in', async () => {
    const r = await spells(1, 'narrows', 'helmsman', 3000);
    expect(r.busy.length).toBeGreaterThan(0);
    expect(r.share).toBeGreaterThan(0.1);
    // A spell that ended lasted at least the hold; it never flickers bar to bar.
    for (const s of r.busy.slice(0, -1)) expect(s).toBeGreaterThanOrEqual(BUSY.after);
  });

  it('a fall ahead calls for it before the lip', async () => {
    const r = await spells(1, 'falls', 'idle', 400);
    expect(r.busy.length).toBeGreaterThan(0);
  });

  it('calm water keeps the calm round', async () => {
    // The drift down the top of the run's river for seed 7: glides and bends, nothing rougher.
    const r = await spells(7, 'drift', 'helmsman', 3000);
    expect(r.share).toBe(0);
  });

  it('busy only on a stretch; the night\'s round after dusk', () => {
    expect(sectionFor(true, 'stretch', 10)).toBe('busy');
    expect(sectionFor(true, 'office', 10)).toBe('calm');
    expect(sectionFor(false, 'stretch', 10)).toBe('calm');
    expect(sectionFor(false, 'landing', CLOCK.dusk + 0.1)).toBe('night');
    expect(sectionFor(false, 'stretch', CLOCK.dusk - 0.1)).toBe('calm');
  });
});
