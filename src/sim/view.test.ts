// The view's yaw (rules/view.ts): it keeps the river ahead up the screen and turns slowly enough that a held stick
// keeps the bear going the same way on screen.
import { describe, expect, it } from 'vitest';
import { createBot } from './bots/index.ts';
import { PI, wrapAngle } from './core/dmath.ts';
import { yawOf } from './core/frames.ts';
import { DT } from './core/time.ts';
import type { RiverField } from './river/field.ts';
import { VIEW } from './rules/view.ts';
import { Sim } from './sim.ts';

/** The direction from the centreline at s to the centreline `ahead` m further down. */
function chord(river: RiverField, s: number, ahead: number): number {
  const a = river.centre(s), b = river.centre(s + ahead);
  return yawOf(b.x - a.x, b.z - a.z);
}

const DEG = 180 / PI;

describe('the view yaw', () => {
  it('keeps the river ahead up the screen, turning no faster than its cap', async () => {
    let worst25 = 0, worst50 = 0, fastest = 0, ticks = 0;
    for (const seed of [2, 5, 11]) {
      const sim = await Sim.create({ seed });
      const bot = createBot('helmsman', seed);
      let last = sim.observe().viewYaw;
      for (let k = 0; k < 4000 && !sim.outcome; k++) {
        sim.step(bot.next(sim.observe()));
        const o = sim.observe();
        fastest = Math.max(fastest, Math.abs(wrapAngle(o.viewYaw - last)) / DT);
        last = o.viewYaw;
        if (o.raft.s < 40 || o.raft.s > sim.river.length - 60) continue;
        worst25 = Math.max(worst25, Math.abs(wrapAngle(chord(sim.river, o.raft.s, 25) - o.viewYaw)));
        worst50 = Math.max(worst50, Math.abs(wrapAngle(chord(sim.river, o.raft.s, 50) - o.viewYaw)));
        ticks++;
      }
      sim.dispose();
    }
    expect(ticks).toBeGreaterThan(6000);
    // Loose bounds: today's rivers measure about 6° and 10° at worst (rules/view.ts).
    expect(worst25 * DEG).toBeLessThan(12);
    expect(worst50 * DEG).toBeLessThan(16);
    expect(fastest * DEG).toBeLessThanOrEqual(VIEW.maxTurn + 1e-6);
  });

  it('starts facing where it means to, so a run does not open with the view swinging round', async () => {
    const sim = await Sim.create({ seed: 4 });
    const first = sim.observe().viewYaw;
    const bot = createBot('idle', 4);
    for (let k = 0; k < 50; k++) sim.step(bot.next(sim.observe()));
    expect(Math.abs(wrapAngle(sim.observe().viewYaw - first)) * DEG).toBeLessThan(2);
    sim.dispose();
  });
});
