// The page's beats bend the loop's time and never the sim's: a run stepped by the page's clock, holding on its hits
// and slowing for its basket throws, comes out tick for tick the same as the headless run.
import { describe, expect, it } from 'vitest';
import type { View } from '../render/view.ts';
import { ticksFor } from '../sim/core/time.ts';
import { NEUTRAL } from '../sim/input.ts';
import { runHeadless } from '../sim/run.ts';
import type { Hud } from '../ui/hud.ts';
import { Game } from './game.ts';
import type { Input } from './input.ts';
import { Loop } from './loop.ts';

/** A clock counting its ticks and the rates its frames ran at. */
function counted(): { loop: Loop; ticks: () => number; rates: number[] } {
  let ticks = 0;
  const rates: number[] = [];
  const loop = new Loop({ tick: () => ticks++, frame: (_a, _dt, rate) => rates.push(rate) });
  return { loop, ticks: () => ticks, rates };
}

describe('the clock', () => {
  it('holds its ticks and the picture through a hold, then makes the time up', () => {
    const plain = counted(), held = counted();
    for (let f = 0; f < 36; f++) {
      if (f === 30) held.loop.hold(0.1);
      plain.loop.advance(1 / 60);
      held.loop.advance(1 / 60);
      // Six frames (0.1 s) without a tick, drawn still.
      if (f >= 30) expect(held.rates[f]).toBe(0);
    }
    expect(plain.ticks() - held.ticks()).toBeGreaterThanOrEqual(4);
    // A second on, the time held has been made up and the run is where it would have been.
    for (let f = 0; f < 60; f++) {
      plain.loop.advance(1 / 60);
      held.loop.advance(1 / 60);
    }
    expect(Math.abs(held.ticks() - plain.ticks())).toBeLessThanOrEqual(1);
    expect(held.loop.behind).toBe(0);
  });

  it('steps fewer ticks a second in a slow beat, and owes nothing for it', () => {
    const plain = counted(), slow = counted();
    slow.loop.scale = 0.4;
    for (let f = 0; f < 60; f++) {
      plain.loop.advance(1 / 60);
      slow.loop.advance(1 / 60);
    }
    expect(slow.ticks()).toBeLessThan(plain.ticks() * 0.5);
    expect(slow.ticks()).toBeGreaterThan(plain.ticks() * 0.3);
    expect(slow.loop.behind).toBe(0);
  });

  it('owes nothing across a pause', () => {
    const c = counted();
    c.loop.advance(1 / 60);
    c.loop.hold(0.2);
    c.loop.advance(1 / 60);
    c.loop.paused = true;
    c.loop.advance(1 / 60);
    expect(c.loop.behind).toBe(0);
    expect(c.loop.holding).toBe(false);
  });
});

/** The page's Game on stand-ins for the view, the HUD and the keys: the view notes the rate of each frame it draws. */
function page(): { game: Game; rates: number[] } {
  const rates: number[] = [];
  const view = {
    rig: { setEvents() {}, snap() {} },
    setRiver() {},
    ticked() {},
    resize() {},
    setTime() {},
    moveSun() {},
    render(_p: unknown, _n: unknown, _a: number, _dt: number, _t: number, rate = 1) {
      rates.push(rate);
    },
  };
  const hud = { setTuned() {}, setReplay() {}, update() {}, setPaused() {} };
  const input = { sample: () => ({ ...NEUTRAL }), touch: null };
  return { game: new Game(view as unknown as View, input as unknown as Input, hud as unknown as Hud), rates };
}

/** A run stepped by the page's clock at 60 frames a second (one in seven late, as on a busy page). */
async function clocked(seed: number, scenario: string, bot: string, ticks: number) {
  const { game, rates } = page();
  await game.reset({ seed, scenario, bot });
  const hashes: string[] = [];
  game.onTick = (sim) => {
    if (sim.tick % 50 === 0) hashes.push(sim.hash());
  };
  const sim = game.sim!;
  for (let f = 0; sim.tick < ticks && !sim.outcome; f++) game.loop.advance(f % 7 === 3 ? 0.035 : 1 / 60);
  const result = { hashes, rates, holds: game.juice.holds, slows: game.juice.slows, events: [...sim.events.all] };
  sim.dispose();
  return result;
}

describe('the beats', () => {
  it('a hit holds the picture, and the run is the headless run tick for tick', async () => {
    const ticks = ticksFor(12);
    const run = await clocked(1, 'ram', 'idle', ticks);
    const headless = await runHeadless({ seed: 1, scenario: 'ram', bot: 'idle', maxTicks: ticks });
    expect(run.holds).toBeGreaterThan(0);
    expect(run.rates.some((r) => r === 0)).toBe(true);
    expect(run.hashes.slice(0, headless.hashes.length)).toEqual(headless.hashes);
  });

  it('a throw dropping into its basket slows the clock, and the run is the headless run tick for tick', async () => {
    const ticks = ticksFor(40);
    const run = await clocked(1, 'dock-throw', 'courier', ticks);
    const headless = await runHeadless({ seed: 1, scenario: 'dock-throw', bot: 'courier', maxTicks: ticks });
    expect(run.events.some((e) => e.type === 'delivered' && e.how === 'basket')).toBe(true);
    expect(run.slows).toBeGreaterThan(0);
    expect(run.rates.some((r) => r > 0 && r < 0.6)).toBe(true);
    expect(run.hashes.slice(0, headless.hashes.length)).toEqual(headless.hashes);
  });
});
