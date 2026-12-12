// The one way anything drives the simulation: a person's keyboard, gamepad or touch, a bot, a replay and an agent's
// `rp act` all become one InputFrame per tick, per bear.

/** Button bits. */
export const BTN = {
  JUMP: 1,
  CROUCH: 2,
  GRAB: 4,
  THROW: 8,
  USE: 16,
} as const;

export interface InputFrame {
  /** The stick, relative to the view: x right, y up the screen (downstream). Each in [-1, 1]. */
  mx: number;
  my: number;
  /** Held buttons, as BTN bits. */
  buttons: number;
  /** Throw charge or aim in [0, 1], while Throw is held. */
  aim: number;
  /**
   * A pick on the board that is open (sim/post/post.ts), for this tick only: CHOICE.DONE, or CHOICE.CONTRACT, SHOP or
   * BOON plus the offer's index. Absent (or 0) on every other tick; a quantised frame leaves it out when it is 0.
   */
  choice?: number;
}

/**
 * Picks on a board (sim/post/post.ts): DONE closes it, CONTRACT + i takes (or at the post office puts back) the
 * board's contract i, SHOP + i buys the shop's thing i, BOON + i picks boon i. A page or a bot sends one for a tick.
 */
export const CHOICE = {
  NONE: 0,
  DONE: 1,
  CONTRACT: 16,
  SHOP: 32,
  BOON: 48,
  /** The most offers of one kind a code can name. */
  SPAN: 16,
} as const;

export const NEUTRAL: Readonly<InputFrame> = Object.freeze({ mx: 0, my: 0, buttons: 0, aim: 0 });

const STEPS = 127;

/**
 * Snaps an input to the values a replay can store (sticks in 1/127 steps, the stick at most 1 long). The sim
 * quantises everything it receives, so live play and its replay see exactly the same numbers.
 */
export function quantize(input: Readonly<InputFrame>): InputFrame {
  let mx = clamp1(input.mx);
  let my = clamp1(input.my);
  const len2 = mx * mx + my * my;
  if (len2 > 1) {
    const len = Math.sqrt(len2);
    mx /= len;
    my /= len;
  }
  // Rounding each axis can carry a stick on the circle a hair past it, and quantizing that again would pull it back
  // in by a step: a replay, which quantizes the frames it decodes, would then play a different input than the live
  // run did. So the rounded stick steps back inside the circle, where quantizing leaves it alone.
  let qx = Math.round(mx * STEPS), qy = Math.round(my * STEPS);
  while (qx * qx + qy * qy > STEPS * STEPS) {
    if (Math.abs(qx) >= Math.abs(qy)) qx -= Math.sign(qx);
    else qy -= Math.sign(qy);
  }
  const out: InputFrame = {
    mx: qx / STEPS,
    my: qy / STEPS,
    buttons: input.buttons & 31,
    aim: Math.round(clamp01(input.aim) * STEPS) / STEPS,
  };
  const choice = choiceOf(input);
  if (choice !== 0) out.choice = choice;
  return out;
}

/** A frame's choice as the sim reads it: a whole number in 0..255 (0 for none). */
export function choiceOf(input: Readonly<InputFrame>): number {
  const c = input.choice;
  return c === undefined || !(c === c) ? 0 : Math.max(0, Math.min(255, Math.round(c)));
}

export function sameInput(a: Readonly<InputFrame>, b: Readonly<InputFrame>): boolean {
  return a.mx === b.mx && a.my === b.my && a.buttons === b.buttons && a.aim === b.aim && choiceOf(a) === choiceOf(b);
}

export const held = (input: Readonly<InputFrame>, button: number): boolean => (input.buttons & button) !== 0;

function clamp1(v: number): number {
  return v > 1 ? 1 : v < -1 ? -1 : v === v ? v : 0;
}

function clamp01(v: number): number {
  return v > 1 ? 1 : v < 0 ? 0 : v === v ? v : 0;
}

/**
 * Compact integer form for replays: [mx, my, buttons, aim] with sticks in -127..127, and a fifth number, the choice,
 * only on a frame that has one (so replays from before choices read the same).
 */
export function encode(input: Readonly<InputFrame>): number[] {
  const q = quantize(input);
  const code = [Math.round(q.mx * STEPS), Math.round(q.my * STEPS), q.buttons, Math.round(q.aim * STEPS)];
  if (q.choice) code.push(q.choice);
  return code;
}

export function decode(code: readonly number[]): InputFrame {
  const frame: InputFrame = { mx: code[0] / STEPS, my: code[1] / STEPS, buttons: code[2], aim: code[3] / STEPS };
  if (code.length > 4 && code[4]) frame.choice = code[4];
  return frame;
}
