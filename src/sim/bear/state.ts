// What a state module is (bear/states/), and what each tick hands it. Every transition between states is in
// bear/transitions.ts; a state's own tick only moves the bear and notes what happened (bear.facts), and the table
// decides what follows.
import type { InputFrame } from '../input.ts';
import type { Bear } from './bear.ts';
import type { BearState } from './types.ts';

export interface Ctx {
  /** The tick's input, quantised. */
  input: InputFrame;
  /** Buttons that went down this tick, and that came up. */
  pressed: number;
  released: number;
  /** The stick as a world direction (at most 1 long), from the view's yaw. */
  stickX: number;
  stickZ: number;
  stick: number;
}

export interface StateModule {
  /** Called on entering the state, after the previous one's exit; `from` is where it came from. */
  enter?(b: Bear, c: Ctx, from: BearState): void;
  /** One tick in the state: work out the velocity, move, and note what happened in `b.facts`. */
  tick(b: Bear, c: Ctx): void;
  exit?(b: Bear, c: Ctx, to: BearState): void;
}
