import { describe, expect, it } from 'vitest';
import { BTN, type InputFrame, NEUTRAL } from './input.ts';
import { scenario, YARD_SPOTS } from './scenarios/index.ts';
import { Sim } from './sim.ts';

/** The yard with the bear at one of its spots (every spot there faces downstream, which is up the stick at the start). */
async function yardAt(spot: string): Promise<Sim> {
  const base = scenario('yard');
  return Sim.create({ seed: 1, scenario: { ...base, start: { ...base.start, ashore: YARD_SPOTS[spot] } } });
}

function run(sim: Sim, ticks: number, input: Partial<InputFrame> = {}): string[] {
  const events: string[] = [];
  for (let i = 0; i < ticks; i++) {
    sim.step({ ...NEUTRAL, ...input });
    for (const e of sim.snapshot().bear.events) events.push(e.type);
  }
  return events;
}

describe('the bear\'s yard', () => {
  it('stands the bear on its quay and never ends by itself', async () => {
    const sim = await yardAt('start');
    run(sim, 1500);
    const b = sim.snapshot().bear;
    expect(sim.outcome).toBeNull();
    expect(b.state).toBe('ground');
    expect(Math.abs(b.y - YARD_SPOTS.start.top)).toBeLessThan(0.05);
    expect(sim.snapshot().blocks.length).toBeGreaterThan(5);
  });

  it('lets the bear walk up its steps', async () => {
    const sim = await yardAt('steps');
    run(sim, 200, { my: 0.3 });
    expect(sim.snapshot().bear.y - YARD_SPOTS.steps.top).toBeGreaterThan(0.5);
  });

  it('has a wall whose edge a jump at it catches', async () => {
    const sim = await yardAt('hang');
    const events = [...run(sim, 15, { my: 1, buttons: BTN.JUMP }), ...run(sim, 45, { my: 1 })];
    expect(events).toContain('grabbedEdge');
    expect(sim.snapshot().bear.state).toBe('hang');
  });
});
