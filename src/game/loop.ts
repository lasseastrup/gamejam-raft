// The clock (docs/ARCHITECTURE.md §8): real time by default, turned into whole sim ticks with a fixed-step
// accumulator; paused, stepped and sped up through window.__game and URL parameters. Two beats bend the page's time
// and never the sim's (src/game/juice.ts): a hold, the hit-stop, steps no ticks for a moment and keeps the picture
// still, then makes the time it held up a little faster than real time; a slow beat steps fewer ticks a second for a
// moment. The sim steps the same fixed ticks with the same inputs either way, so a run and its replay are unchanged.
import { DT } from '../sim/core/time.ts';

/** A stalled tab catches up at most this many ticks (at normal speed), so the game slows instead of leaping. */
const MAX_CATCH_UP = 5;
/** s: the longest one hold lasts, whatever asks: a hit-stop is a beat, not a stall. */
const MAX_HOLD = 0.25;
/** After a hold, the time it held is made up at this much over real time (a quarter faster), until it is paid. */
const PAYBACK = 0.25;
/** s: how quickly the clock's rate eases to the scale asked for (into a slow beat and out of it). */
const EASE = 0.07;

export interface LoopHooks {
  /** Advance the sim one tick. */
  tick(): void;
  /**
   * Draw; `alpha` is how far into the next tick the clock is, `dt` the real seconds since the last frame, and `rate`
   * how fast game time ran in that frame against real time, the tools' speed aside (0 in a hold, under 1 in a slow
   * beat, a little over 1 while a hold is made up).
   */
  frame(alpha: number, dt: number, rate: number): void;
}

export class Loop {
  paused = false;
  speed = 1;
  /** The rate asked of the clock: the slow beat sets it under 1. The clock eases there over EASE s. */
  scale = 1;
  private shownScale = 1;
  /** s of real time the hold still has to run. */
  private holdLeft = 0;
  /** s of game time held and not made up yet. */
  private owed = 0;
  /** Inside the clock's own ticks (not a tool's run()). */
  private live = false;
  private acc = 0;
  private last = -1;
  private handle = 0;
  private readonly hooks: LoopHooks;

  constructor(hooks: LoopHooks) {
    this.hooks = hooks;
  }

  start(): void {
    if (this.handle) return;
    this.last = -1;
    this.handle = requestAnimationFrame(this.onFrame);
  }

  stop(): void {
    cancelAnimationFrame(this.handle);
    this.handle = 0;
  }

  /** How far into the next tick the clock is, 0–1. */
  get alpha(): number {
    return this.acc / DT;
  }

  /** The tick being stepped is the running clock's (not a tool's step or advance): the beats may bend its time. */
  get running(): boolean {
    return this.live;
  }

  /** s of game time a hold kept back that the clock has still to make up. */
  get behind(): number {
    return this.owed;
  }

  /** In a hold now. */
  get holding(): boolean {
    return this.holdLeft > 0;
  }

  /**
   * Holds the clock for `seconds` of real time (the hit-stop): no ticks, and the picture stays where it is. Asked from
   * inside a tick, the frame's other ticks wait with it. The longer of two holds wins.
   */
  hold(seconds: number): void {
    this.holdLeft = Math.min(MAX_HOLD, Math.max(this.holdLeft, seconds));
  }

  /** Runs `n` ticks right now, outside the clock (window.__game.step and advance). */
  run(n: number): void {
    for (let i = 0; i < n; i++) this.hooks.tick();
    this.acc = 0;
  }

  private readonly onFrame = (now: number): void => {
    this.handle = requestAnimationFrame(this.onFrame);
    const dt = this.last < 0 ? 0 : Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    this.advance(dt);
  };

  /** One display frame `dt` real seconds after the last: the ticks it is owed, then the drawing. */
  advance(dt: number): void {
    if (this.paused || this.speed <= 0) {
      // A pause owes nothing: the player stopped the clock on purpose, and a hold is over by the time they are back.
      this.owed = 0;
      this.holdLeft = 0;
      this.shownScale = this.scale;
      this.hooks.frame(this.paused ? 1 : this.alpha, dt, 1);
      return;
    }
    this.shownScale += (this.scale - this.shownScale) * (1 - Math.exp(-dt / EASE));
    let real = dt;
    if (this.holdLeft > 0) {
      const held = Math.min(real, this.holdLeft);
      this.holdLeft -= held;
      this.owed += held * this.shownScale;
      real -= held;
    }
    let game = real * this.shownScale;
    // What a hold kept back comes in a little faster than real time, so the run catches up without a leap.
    if (this.owed > 0 && real > 0) {
      const pay = Math.min(this.owed, real * PAYBACK);
      this.owed -= pay;
      game += pay;
    }
    let rate = dt > 0 ? game / dt : this.holdLeft > 0 ? 0 : this.shownScale;
    this.acc += game * this.speed;
    let n = Math.floor(this.acc / DT);
    const cap = MAX_CATCH_UP * Math.max(1, Math.ceil(this.speed));
    if (n > cap) {
      n = cap;
      this.acc = 0;
    } else {
      this.acc -= n * DT;
    }
    this.live = true;
    try {
      for (let i = 0; i < n; i++) {
        this.hooks.tick();
        if (this.holdLeft > 0) {
          // A tick asked for a hold: the frame's other ticks wait with it, and are made up after.
          this.owed += ((n - 1 - i) * DT) / this.speed;
          rate = 0;
          break;
        }
      }
    } finally {
      this.live = false;
    }
    this.hooks.frame(this.alpha, dt, rate);
  }
}
