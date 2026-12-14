// The one way anything drives the simulation: a person's keyboard, gamepad or touch, a bot, a replay and an agent's
// `rp act` all become one InputFrame per tick, per bear.
import type { Side } from './raft/build.ts';
import type { BuildPiece } from './rules/pieces.ts';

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
  /**
   * A build from the post office's build screen, for this tick only (sim.ts Sim.buildCheck): a piece of the pile's
   * built into a slot, or one taken off the raft back onto the pile. Absent on every other tick.
   */
  build?: BuildAction;
}

/**
 * A build on the build screen (docs/GAME-DESIGN.md §2): `place` builds a piece of kind `piece` from the pile into
 * slot (i, j, side) on the raft's lattice, by the same rules and moves as the bear's paws (raft/build.ts); `take`
 * takes the `piece` in that slot off the raft and lays it on the pile. The sim acts on it only while the slip holds
 * the raft, before the launch; anything else it refuses, changing nothing.
 */
export interface BuildAction {
  op: 'place' | 'take';
  piece: BuildPiece;
  i: number;
  j: number;
  side: Side | null;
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
 * A replay's codes for a build (encode): its op, its piece and its side by their place in these lists, which only
 * ever grow at the end, and its lattice cell, held within ±LATTICE (far past any raft's 6 × 8).
 */
const BUILD_OPS: readonly BuildAction['op'][] = ['place', 'take'];
const BUILD_PIECES: readonly BuildPiece[] = ['log', 'barrel', 'deck', 'iron', 'tiller', 'net', 'bumper', 'lantern', 'mast', 'anchor'];
const BUILD_SIDES: readonly (Side | null)[] = [null, 'bow', 'right', 'stern', 'left'];
const LATTICE = 64;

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
  const build = buildOf(input);
  if (build) out.build = build;
  return out;
}

/** A frame's choice as the sim reads it: a whole number in 0..255 (0 for none). */
export function choiceOf(input: Readonly<InputFrame>): number {
  const c = input.choice;
  return c === undefined || !(c === c) ? 0 : Math.max(0, Math.min(255, Math.round(c)));
}

/**
 * A frame's build as the sim reads it: a whole lattice cell within ±LATTICE, and an op, a piece and a side it knows,
 * or null (none, or one it cannot read, which it drops).
 */
export function buildOf(input: Readonly<Pick<InputFrame, 'build'>>): BuildAction | null {
  const b = input.build;
  // A cell's piece may leave its side out.
  const side = b?.side ?? null;
  if (!b || !BUILD_OPS.includes(b.op) || !BUILD_PIECES.includes(b.piece) || !BUILD_SIDES.includes(side)) return null;
  return { op: b.op, piece: b.piece, i: whole(b.i), j: whole(b.j), side };
}

export function sameInput(a: Readonly<InputFrame>, b: Readonly<InputFrame>): boolean {
  return a.mx === b.mx && a.my === b.my && a.buttons === b.buttons && a.aim === b.aim && choiceOf(a) === choiceOf(b) &&
    sameBuild(buildOf(a), buildOf(b));
}

function sameBuild(a: BuildAction | null, b: BuildAction | null): boolean {
  if (!a || !b) return a === b;
  return a.op === b.op && a.piece === b.piece && a.i === b.i && a.j === b.j && a.side === b.side;
}

export const held = (input: Readonly<InputFrame>, button: number): boolean => (input.buttons & button) !== 0;

function clamp1(v: number): number {
  return v > 1 ? 1 : v < -1 ? -1 : v === v ? v : 0;
}

function clamp01(v: number): number {
  return v > 1 ? 1 : v < 0 ? 0 : v === v ? v : 0;
}

/** A lattice coordinate as a build names it: whole, within ±LATTICE, 0 for NaN. */
function whole(v: number): number {
  return v === v ? Math.max(-LATTICE, Math.min(LATTICE, Math.round(v))) : 0;
}

/**
 * Compact integer form for replays: [mx, my, buttons, aim] with sticks in -127..127, then a fifth number, the choice,
 * only on a frame that has one or a build, and on a frame with a build five more: its op (1 place, 2 take), its
 * piece and its side (by their place in BUILD_PIECES and BUILD_SIDES) and its lattice cell, as [op, piece, i, j,
 * side]. A frame without them stays four numbers, so replays from before choices and builds read the same.
 */
export function encode(input: Readonly<InputFrame>): number[] {
  const q = quantize(input);
  const code = [Math.round(q.mx * STEPS), Math.round(q.my * STEPS), q.buttons, Math.round(q.aim * STEPS)];
  if (q.choice || q.build) code.push(q.choice ?? 0);
  const b = q.build;
  if (b) code.push(BUILD_OPS.indexOf(b.op) + 1, BUILD_PIECES.indexOf(b.piece), b.i, b.j, BUILD_SIDES.indexOf(b.side));
  return code;
}

export function decode(code: readonly number[]): InputFrame {
  const frame: InputFrame = { mx: code[0] / STEPS, my: code[1] / STEPS, buttons: code[2], aim: code[3] / STEPS };
  if (code.length > 4 && code[4]) frame.choice = code[4];
  if (code.length > 9 && code[5]) {
    const op = BUILD_OPS[code[5] - 1], piece = BUILD_PIECES[code[6]], side = BUILD_SIDES[code[9]];
    if (op && piece && side !== undefined) frame.build = { op, piece, i: code[7], j: code[8], side };
  }
  return frame;
}
