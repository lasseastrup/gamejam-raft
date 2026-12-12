// A fallen tree on the outside of a bend: the bend carries an idle raft out onto it and the current pins it there
// until it breaks up or sticks; the helmsman holds the inside of the bend and passes the tree without a knock.
import { describe, expect, it } from 'vitest';
import { runHeadless } from './run.ts';
import { strainerRiver } from './river/sample.ts';

describe('a strainer', () => {
  const tree = strainerRiver().strainers[0];

  it('pins an idle raft that the bend carries onto it, and the run ends there', async () => {
    const run = await runHeadless({ seed: 1, scenario: 'strainer', bot: 'idle', maxTicks: 50 * 200 });
    expect(['wrecked', 'stuck']).toContain(run.outcome);
    expect(run.distance).toBeGreaterThan(tree.s0 - 8);
    expect(run.distance).toBeLessThan(tree.s1 + 8);
    expect(run.hits).toBeGreaterThan(0);
  });

  it('lets the helmsman, holding the inside of the bend, pass it without a knock', async () => {
    const run = await runHeadless({ seed: 1, scenario: 'strainer', bot: 'helmsman', maxTicks: 50 * 200 });
    expect(run.outcome).toBe('finished');
    expect(run.hits).toBe(0);
    expect(run.cellsLost).toBe(0);
  });
});
