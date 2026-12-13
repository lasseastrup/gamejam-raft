// Every way the bear goes from one state to another, in one table (docs/BEAR.md §4). Each tick the bear takes at most
// one transition in each of two passes: 'input' runs before its state's tick (what the buttons and the jolt call
// for, so a jump starts this tick), and 'after' runs after it (what the move found: a landing, a drop, water, an
// edge). Within a pass the first row that matches wins, so order matters. `take` runs between the old state's exit
// and the new one's enter: launches, landings and the like.
import { forwardOf, yawOf } from '../core/frames.ts';
import { BTN } from '../input.ts';
import { EDGE, JOLT, JUMP, LONG_JUMP, POUND } from '../rules/bear.ts';
import { TILLER } from '../rules/raft.ts';
import type { Bear } from './bear.ts';
import { CLIMB, climbFor, HANG } from './climbs.ts';
import { jumpSpeed, longJumpRise } from './moves.ts';
import type { Ctx } from './state.ts';
import type { BearState } from './types.ts';

export interface Transition {
  from: BearState | readonly BearState[] | '*';
  to: BearState;
  pass: 'input' | 'after';
  /** Why, in a few words: the table reads as the moveset. */
  why: string;
  test(b: Bear, c: Ctx): boolean;
  take?(b: Bear, c: Ctx): void;
}

const pressed = (c: Ctx, button: number): boolean => (c.pressed & button) !== 0;
const held = (c: Ctx, button: number): boolean => (c.input.buttons & button) !== 0;
const speedOver = (b: Bear): number => Math.sqrt(b.rel.x * b.rel.x + b.rel.z * b.rel.z);
/** Jump pressed now, or a moment before landing. */
const wantsJump = (b: Bear, c: Ctx): boolean => pressed(c, BTN.JUMP) || b.buffer > 0;

function jump(b: Bear): void {
  b.buffer = 0;
  b.coyote = 0;
  b.jumpHeld = true;
  b.takeOff('jump', 0, jumpSpeed(b.carry) - b.rel.y, 0);
}

function coyoteJump(b: Bear): void {
  b.coyote = 0;
  b.buffer = 0;
  b.jumpHeld = true;
  b.rel.y = jumpSpeed(b.carry);
  b.events.push({ type: 'tookOff', kind: 'jump' });
}

function longJump(b: Bear): void {
  const s = speedOver(b);
  const dx = b.rel.x / s, dz = b.rel.z / s;
  b.buffer = 0;
  b.jumpHeld = false;
  b.body.yaw = yawOf(dx, dz);
  b.takeOff('longJump', dx * LONG_JUMP.speed - b.rel.x, longJumpRise(), dz * LONG_JUMP.speed - b.rel.z);
}

function walkOff(b: Bear): void {
  b.takeOff('walkOff', 0, 0, 0);
  b.coyote = JUMP.coyote;
  b.jumpHeld = false;
}

/** Pushed on at an edge: it steps out over it, faster than it would teeter, and walks off. */
function goOver(b: Bear): void {
  const f = forwardOf(b.body.yaw);
  const v = EDGE.overStep / EDGE.overTime;
  b.forced = { x: f.x * v, z: f.z * v, time: EDGE.overTime };
}

function letGoEdge(b: Bear): void {
  b.base.x = b.gv.x;
  b.base.y = b.gv.y;
  b.base.z = b.gv.z;
  b.rel.x = b.rel.y = b.rel.z = 0;
  b.body.ride(null);
  b.grounded = false;
  b.regrab = EDGE.regrab;
  b.edge = null;
}

function knock(b: Bear): void {
  const j = b.joltNow;
  const h = Math.sqrt(j.x * j.x + j.z * j.z) || 1;
  const shove = (j.magnitude - JOLT.push) * JOLT.period;
  if (b.item) {
    const v = b.velocity({ x: 0, y: 0, z: 0 });
    b.letGo(v.x, v.y, v.z);
  }
  b.stunned = { down: true, airborne: true, t: 0, knocked: true };
  b.takeOff('knocked', (-j.x / h) * shove, JOLT.knockPop, (-j.z / h) * shove);
  b.events.push({ type: 'knocked', jolt: j.magnitude });
}

function stumble(b: Bear): void {
  b.stunned = { down: false, airborne: false, t: 0, knocked: false };
  b.events.push({ type: 'stumbled', jolt: b.joltNow.magnitude });
}

function climbOut(b: Bear): void {
  const e = b.climbable!;
  b.climbable = null;
  b.edge = e.ledge;
  b.startClimb(climbFor(e.rise).name, e.rise);
  b.events.push({ type: 'tookOff', kind: 'climbOut' });
  b.w.events.push({ tick: b.w.tick(), type: 'bear', what: 'climbing out' });
}

function climbUp(b: Bear): void {
  b.startClimb(climbFor(HANG.up).name, HANG.up);
}

/** A climb done: it walks on EDGE.stepIn, clear of the edge. */
function stepIn(b: Bear): void {
  const f = forwardOf(b.body.yaw);
  const time = 0.2;
  b.forced = { x: (f.x * EDGE.stepIn) / time, z: (f.z * EDGE.stepIn) / time, time };
  b.grounded = true;
  b.edge = null;
}

function poundLand(b: Bear): void {
  const g = b.facts.landed!;
  b.land(g, true);
  b.lock = POUND.land;
  if (g.body === b.w.raft.body) b.w.cargo.pop(b.body.local.x, b.body.local.z, POUND.popRadius, POUND.popSpeed);
}

/** Slow at a drop with the stick toward it. */
function pushingAtEdge(b: Bear, c: Ctx): boolean {
  const e = b.facts.edge;
  if (!e || c.stick <= 0.2) return false;
  const f = forwardOf(e.yaw);
  return c.stickX * f.x + c.stickZ * f.z > 0.5 * c.stick;
}

export const TRANSITIONS: readonly Transition[] = [
  // The ground lurching under it.
  {
    from: 'station', to: 'stunned', pass: 'input', why: 'a jolt past what it holds on with knocks it off the station',
    test: (b) => b.joltNow.magnitude > JOLT.hold, take: knock,
  },
  {
    from: ['ground', 'teeter', 'slide'], to: 'stunned', pass: 'input', why: 'the hardest jolts throw it',
    test: (b) => b.joltNow.magnitude > JOLT.knock, take: knock,
  },
  {
    from: ['ground', 'teeter', 'slide'], to: 'stunned', pass: 'input', why: 'a hard jolt makes it stumble',
    test: (b) => b.joltNow.magnitude > JOLT.stumble, take: stumble,
  },
  {
    from: 'hang', to: 'air', pass: 'input', why: 'the hardest jolts shake it off an edge',
    test: (b) => b.joltNow.magnitude > JOLT.knock, take: letGoEdge,
  },
  // Stations.
  {
    from: ['ground', 'teeter'], to: 'station', pass: 'input', why: 'Use near a station steps to it',
    test: (b, c) => {
      if (!pressed(c, BTN.USE) || b.item) return false;
      b.target = b.nearestUsable();
      return b.target !== null && b.target.station;
    },
  },
  {
    from: 'station', to: 'ground', pass: 'input', why: 'the station is gone (a mast broken at a bridge, or lost with its cell)',
    test: (b) => b.station !== null && b.station.usable.ready !== undefined && !b.station.usable.ready(),
  },
  { from: 'station', to: 'ground', pass: 'input', why: 'Use lets go of the station', test: (_b, c) => pressed(c, BTN.USE) },
  { from: 'station', to: 'air', pass: 'input', why: 'Jump lets go and jumps', test: (_b, c) => pressed(c, BTN.JUMP), take: jump },
  // Jumps.
  {
    from: ['ground', 'teeter'], to: 'longJump', pass: 'input', why: 'Crouch, then Jump, while running: a long jump',
    test: (b, c) => wantsJump(b, c) && held(c, BTN.CROUCH) && !b.item && b.lock <= 0 && speedOver(b) >= LONG_JUMP.minSpeed,
    take: longJump,
  },
  {
    from: ['ground', 'teeter'], to: 'air', pass: 'input', why: 'Jump (or Jump pressed just before landing)',
    test: (b, c) => wantsJump(b, c) && b.carry !== 'heavy' && b.lock <= 0, take: jump,
  },
  {
    from: 'air', to: 'air', pass: 'input', why: 'Jump just after walking off an edge still jumps',
    test: (b, c) => pressed(c, BTN.JUMP) && b.coyote > 0 && b.carry !== 'heavy', take: coyoteJump,
  },
  {
    from: 'slide', to: 'air', pass: 'input', why: 'Jump hops up out of a belly slide',
    test: (_b, c) => pressed(c, BTN.JUMP), take: (b) => {
      b.jumpHeld = true;
      b.takeOff('hop', 0, JUMP.hop, 0);
    },
  },
  { from: ['air', 'longJump'], to: 'pound', pass: 'input', why: 'Crouch in the air: a ground pound', test: (_b, c) => pressed(c, BTN.CROUCH) },
  {
    from: ['air', 'longJump'], to: 'dive', pass: 'input', why: 'Grab in the air with empty paws: a dive',
    test: (b, c) => pressed(c, BTN.GRAB) && !b.item,
  },
  // Edges and water.
  { from: 'hang', to: 'climb', pass: 'input', why: 'Jump climbs up from a hang', test: (_b, c) => pressed(c, BTN.JUMP), take: climbUp },
  { from: 'hang', to: 'air', pass: 'input', why: 'Crouch lets go of the edge', test: (_b, c) => pressed(c, BTN.CROUCH), take: letGoEdge },
  {
    from: 'swim', to: 'climb', pass: 'input', why: 'Jump with an edge within reach climbs out of the water',
    test: (b, c) => pressed(c, BTN.JUMP) && b.climbable !== null && b.carry !== 'heavy', take: climbOut,
  },
  {
    from: 'swim', to: 'swim', pass: 'input', why: 'Jump in open water: a hop',
    test: (_b, c) => pressed(c, BTN.JUMP), take: (b) => {
      b.rel.y = JUMP.hop;
      b.events.push({ type: 'tookOff', kind: 'hop' });
    },
  },
  {
    from: 'climb', to: 'ground', pass: 'input', why: 'a climb lasts exactly its clip',
    test: (b) => b.climb !== null && b.stateTime >= CLIMB[b.climb.clip].duration - 1e-9, take: stepIn,
  },
  // What the move found.
  {
    from: 'station', to: 'ground', pass: 'after', why: 'its job at a station done (a sail set, an anchor dropped), it steps off',
    test: (b) => b.station !== null && b.station.usable.work !== undefined && b.stateTime >= TILLER.stepTime + b.station.usable.work - 1e-9,
  },
  { from: 'stunned', to: 'ground', pass: 'after', why: 'it gets up', test: (b) => b.facts.done },
  { from: 'teeter', to: 'ground', pass: 'after', why: 'pushing on at an edge steps over it', test: (b) => b.facts.over, take: goOver },
  { from: 'teeter', to: 'ground', pass: 'after', why: 'easing off the edge', test: (b) => b.facts.leave },
  {
    from: ['ground', 'teeter', 'slide', 'stunned'], to: 'swim', pass: 'after', why: 'water deep enough to swim in',
    test: (b) => b.facts.deep, take: (b) => b.enterWater(),
  },
  { from: 'ground', to: 'air', pass: 'after', why: 'walking off an edge (Jump still works for JUMP.coyote)', test: (b) => b.facts.lostGround, take: walkOff },
  { from: 'slide', to: 'air', pass: 'after', why: 'sliding off an edge', test: (b) => b.facts.lostGround, take: (b) => b.takeOff('walkOff', 0, 0, 0) },
  { from: 'ground', to: 'teeter', pass: 'after', why: 'slower than EDGE.teeterSpeed at a drop, pushing toward it', test: pushingAtEdge },
  { from: 'slide', to: 'ground', pass: 'after', why: 'a belly slide runs out', test: (b) => b.facts.done },
  {
    from: 'dive', to: 'slide', pass: 'after', why: 'a dive onto something becomes a belly slide',
    test: (b) => b.facts.landed !== null, take: (b) => void b.land(b.facts.landed!),
  },
  { from: 'pound', to: 'ground', pass: 'after', why: 'a pound slams down', test: (b) => b.facts.landed !== null, take: poundLand },
  {
    from: ['air', 'longJump'], to: 'ground', pass: 'after', why: 'landing',
    test: (b) => b.facts.landed !== null, take: (b) => void b.land(b.facts.landed!),
  },
  {
    from: ['air', 'longJump', 'pound', 'dive'], to: 'swim', pass: 'after', why: 'into water deep enough to swim in',
    test: (b) => b.facts.deep, take: (b) => b.enterWater(),
  },
  {
    from: ['air', 'longJump'], to: 'hang', pass: 'after', why: 'its paws pass an edge as it falls',
    test: (b) => b.facts.caught !== null, take: (b) => {
      b.edge = b.facts.caught;
    },
  },
  { from: 'hang', to: 'air', pass: 'after', why: 'the edge is gone', test: (b) => b.facts.lostEdge, take: letGoEdge },
  { from: 'swim', to: 'ground', pass: 'after', why: 'the bed under its feet: it wades', test: (b) => b.facts.shallow, take: (b) => b.standUp() },
];
