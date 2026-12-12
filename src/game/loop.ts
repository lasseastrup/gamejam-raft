// The clock (docs/ARCHITECTURE.md §8): real time by default, turned into whole sim ticks with a fixed-step
// accumulator; paused, stepped and sped up through window.__game and URL parameters.
import { DT } from '../sim/core/time.ts';

/** A stalled tab catches up at most this many ticks (at normal speed), so the game slows instead of leaping. */
const MAX_CATCH_UP = 5;

export interface LoopHooks {
  /** Advance the sim one tick. */
  tick(): void;
  /** Draw; `alpha` is how far into the next tick the clock is, `dt` the real seconds since the last frame. */
  frame(alpha: number, dt: number): void;
}

export class Loop {
  paused = false;
  speed = 1;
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

  /** Runs `n` ticks right now, outside the clock (window.__game.step and advance). */
  run(n: number): void {
    for (let i = 0; i < n; i++) this.hooks.tick();
    this.acc = 0;
  }

  private readonly onFrame = (now: number): void => {
    this.handle = requestAnimationFrame(this.onFrame);
    const dt = this.last < 0 ? 0 : Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    if (!this.paused && this.speed > 0) {
      this.acc += dt * this.speed;
      let n = Math.floor(this.acc / DT);
      const cap = MAX_CATCH_UP * Math.max(1, Math.ceil(this.speed));
      if (n > cap) {
        n = cap;
        this.acc = 0;
      } else {
        this.acc -= n * DT;
      }
      for (let i = 0; i < n; i++) this.hooks.tick();
    }
    this.hooks.frame(this.paused ? 1 : this.alpha, dt);
  };
}
