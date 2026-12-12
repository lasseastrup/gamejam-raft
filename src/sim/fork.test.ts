// A raft at a fork: the island parts the water, and a raft drifting at its head slides off into a channel; the
// helmsman picks the open, slow channel over the fast, rocky one.
import { describe, expect, it } from 'vitest';
import { runHeadless } from './run.ts';
import { Sim } from './sim.ts';
import { createBot } from './bots/index.ts';

describe('a fork', () => {
  it('an idle raft drifting square at the island\'s head slides off into a channel and on round the island', async () => {
    const run = await runHeadless({ seed: 1, scenario: 'fork', bot: 'idle', maxTicks: 50 * 150 });
    expect(run.outcome).toBe('finished');
  });

  it('the helmsman takes the slow, open channel and passes the island without a knock', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'fork' });
    const bot = createBot('helmsman', 1);
    let side = 0;
    while (!sim.outcome && sim.time < 150) {
      sim.step(bot.next(sim.observe()));
      const r = sim.observe().raft;
      if (Math.abs(r.s - 160) < 1) side = Math.sign(r.d + 3);
    }
    expect(sim.outcome).toBe('finished');
    expect(side).toBe(1);
    expect(sim.observe().raft.cellsLost).toBe(0);
    const hits = sim.events.all.filter((e) => e.type === 'hit');
    expect(hits).toHaveLength(0);
    sim.dispose();
  });
});
