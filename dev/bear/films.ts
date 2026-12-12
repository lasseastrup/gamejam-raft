// The filmstrips' scripts (npm run filmstrip, docs/PLAYTESTING.md §7): one per move and state, each a few seconds of
// input from a spot in the playground and the moments to film. A focus is an event ('landed', 'tookOff:longJump',
// 'caught#2' for the second), the first tick of a state ('state:teeter'), or seconds from the start.
import { DT } from '../../src/sim/core/time.ts';
import { BTN } from '../../src/sim/input.ts';
import type { Playground } from './playground.ts';
import type { PackSpec } from './world.ts';

export interface FilmStep {
  ticks?: number;
  mx?: number;
  my?: number;
  buttons?: number;
  aim?: number;
  /** Runs before the step's ticks: place a package, toss one, knock the bear over. */
  do?: (pg: Playground) => void;
}

export interface Film {
  name: string;
  about: string;
  spot: string;
  steps: FilmStep[];
  focus: (string | number)[];
  /** Degrees round from the bear's start facing (90: its right side, 180: its face; 125 by default), down, and metres
   * away. */
  camera?: { yaw?: number; pitch?: number; distance?: number };
}

const { JUMP, CROUCH, GRAB, THROW, USE } = BTN;

/** `s` seconds of the same input. */
function hold(s: number, my = 0, mx = 0, buttons = 0): FilmStep {
  return { ticks: Math.round(s / DT), my, mx, buttons };
}

/** A package of a kind put just in front of the bear. */
function packAhead(kind: PackSpec['kind']): FilmStep {
  return { do: (pg) => pg.packAhead(kind) };
}

const HANG: FilmStep[] = [hold(0.3, 1, 0, JUMP), hold(0.9, 1), hold(0.6)];

export const FILMS: Film[] = [
  { name: 'idle', about: 'Standing: Idle', spot: 'runway', steps: [hold(2)], focus: [1] },
  { name: 'idle-variant', about: 'After 8 s of standing, a stretch', spot: 'runway', steps: [hold(12)], focus: [9.5] },
  { name: 'walk', about: 'Walk at 1 m/s', spot: 'runway', steps: [hold(3, 0.25)], focus: [2] },
  { name: 'jog', about: 'Run_Moderate_02 at 2.5 m/s', spot: 'runway', steps: [hold(3, 0.62)], focus: [2] },
  { name: 'run', about: 'Run_Moderate_02 at 4 m/s, leaning in', spot: 'runway', steps: [hold(2.2, 0.94)], focus: [1.6] },
  { name: 'sprint', about: 'Run_Fast_03 after 2 s of full stick (5.25 m/s)', spot: 'runway', steps: [hold(3.6, 1)], focus: [3] },
  { name: 'stop', about: 'Letting go of the stick at a run', spot: 'runway', steps: [hold(1.5, 1), hold(1.2)], focus: [1.5] },
  { name: 'skid', about: 'Reversing at a run: the skid', spot: 'runway', steps: [hold(1.5, 1), hold(1.2, -1)], focus: [1.56] },
  { name: 'turn', about: 'A hard turn at a run: banking', spot: 'runway', steps: [hold(1.4, 1), hold(1, 0, 1)], focus: [1.6] },
  { name: 'jump', about: 'A full jump from standing', spot: 'runway', steps: [hold(0.45, 0, 0, JUMP), hold(1.4)], focus: ['tookOff', 'landed'] },
  { name: 'hop', about: 'A tapped jump', spot: 'runway', steps: [hold(0.06, 0, 0, JUMP), hold(1)], focus: ['tookOff', 'landed'] },
  {
    name: 'running-jump', about: 'A jump out of a run', spot: 'runway',
    steps: [hold(1.1, 1), hold(0.35, 1, 0, JUMP), hold(1.2, 1)], focus: ['tookOff', 'landed'],
  },
  {
    name: 'long-jump', about: 'Crouch, then Jump, out of a run: long and low', spot: 'runway',
    steps: [hold(1.2, 1), hold(0.1, 1, 0, CROUCH), hold(0.1, 1, 0, CROUCH | JUMP), hold(1.4, 1)],
    focus: ['tookOff:longJump', 'landed'], camera: { yaw: 90, distance: 5 },
  },
  {
    name: 'pound', about: 'Crouch in the air: the tuck and spin, then the slam', spot: 'runway',
    steps: [hold(0.45, 0, 0, JUMP), hold(0.1), hold(0.06, 0, 0, CROUCH), hold(1.2)], focus: [0.75, 'pounded'],
  },
  {
    name: 'dive', about: 'Grab in the air: the dive, the belly slide and getting up', spot: 'runway',
    steps: [hold(1, 1), hold(0.2, 1, 0, JUMP), hold(0.12, 1), hold(0.06, 1, 0, GRAB), hold(2)],
    focus: ['dove', 'landed', 'gotUp'], camera: { yaw: 90, distance: 4.5 },
  },
  {
    name: 'slide-hop', about: 'Jump out of the belly slide', spot: 'runway',
    steps: [hold(1, 1), hold(0.2, 1, 0, JUMP), hold(0.12, 1), hold(0.06, 1, 0, GRAB), hold(0.7), hold(0.1, 0, 0, JUMP), hold(1)],
    focus: ['tookOff:hop'],
  },
  { name: 'hang', about: 'Jumping at a 1.5 m wall: the edge grab', spot: 'hang', steps: [...HANG], focus: ['grabbedEdge'], camera: { yaw: 80 } },
  {
    name: 'shimmy', about: 'Hanging, the stick along the edge', spot: 'hang', steps: [...HANG, hold(1.6, 0, 1)],
    focus: [2.3], camera: { yaw: 30 },
  },
  {
    name: 'climb-high', about: 'Jump while hanging: Climb_High', spot: 'hang', steps: [...HANG, hold(0.1, 0, 0, JUMP), hold(1.8)],
    focus: ['tookOff:climb', 'climbed'], camera: { yaw: 80 },
  },
  {
    name: 'let-go', about: 'Crouch while hanging lets go', spot: 'hang', steps: [...HANG, hold(0.1, 0, 0, CROUCH), hold(1)],
    focus: [1.85], camera: { yaw: 80 },
  },
  {
    name: 'climb-low', about: 'Jump at a 1.15 m ledge: Climb_Low', spot: 'boxes', steps: [hold(0.8, 0.5), hold(0.1, 0.5, 0, JUMP), hold(1.8)],
    focus: ['tookOff:climb', 'climbed'], camera: { yaw: 80 },
  },
  {
    name: 'teeter', about: 'Walking slowly to a 1.2 m drop: the teeter, then pushing on over it', spot: 'ledge',
    steps: [hold(1.6, 0.3), hold(1.5, 0.3)], focus: ['state:teeter', 'landed'], camera: { yaw: 155, pitch: 14 },
  },
  { name: 'steps', about: 'Walking up steps: the paws on each', spot: 'steps', steps: [hold(4, 0.3)], focus: [1.6, 3.2], camera: { yaw: 85 } },
  { name: 'ramp', about: 'Walking up a 15° ramp', spot: 'ramp', steps: [hold(3, 0.3)], focus: [2.2], camera: { yaw: 85 } },
  {
    name: 'swim', about: 'Into the pool, swimming, and climbing out', spot: 'pool',
    steps: [hold(1.5, 0.5), hold(1.6, 1), hold(3.8, -1), hold(0.1, -1, 0, JUMP), hold(1.8)],
    focus: ['splashed', 2.4, 'tookOff:climbOut', 'climbed'], camera: { yaw: 140, pitch: 24, distance: 4.5 },
  },
  { name: 'wade', about: 'Wading in the shallows', spot: 'shallows', steps: [hold(3, 0.5)], focus: [2] },
  {
    name: 'carry-high', about: 'A parcel: picked up and carried in both paws held high', spot: 'runway',
    steps: [packAhead('parcel'), hold(0.1, 0, 0, GRAB), hold(0.6), hold(2, 0.8)], focus: ['caught', 2],
  },
  {
    name: 'carry-low', about: 'Letters: carried low in one paw', spot: 'runway',
    steps: [packAhead('letters'), hold(0.1, 0, 0, GRAB), hold(0.6), hold(2, 0.8)], focus: ['caught', 2],
  },
  {
    name: 'carry-heavy', about: 'A crate: both paws, burdened legs (Sneak_01), 60 % speed', spot: 'runway',
    steps: [packAhead('crate'), hold(0.1, 0, 0, GRAB), hold(0.6), hold(2.4, 1)], focus: ['caught', 2.4],
  },
  {
    name: 'throw', about: 'Throwing a parcel: wind-up, release at 0.2 s, follow-through', spot: 'runway',
    steps: [packAhead('parcel'), hold(0.1, 0, 0, GRAB), hold(0.6), hold(0.1, 0, 0, THROW), hold(1.2)], focus: ['threw'],
  },
  {
    name: 'run-throw', about: 'Throwing on the run: the legs keep running', spot: 'runway',
    steps: [packAhead('parcel'), hold(0.1, 0, 0, GRAB), hold(0.4), hold(1, 1), hold(0.1, 1, 0, THROW), hold(1, 1)], focus: ['threw'],
  },
  {
    name: 'put-down', about: 'Grab again puts it down', spot: 'runway',
    steps: [packAhead('parcel'), hold(0.1, 0, 0, GRAB), hold(0.8), hold(0.1, 0, 0, GRAB), hold(0.8)], focus: ['putDown'],
  },
  { name: 'catch', about: 'A package thrown at the bear: caught', spot: 'runway', steps: [{ do: (pg) => pg.toss() }, hold(1.6)], focus: ['caught'] },
  {
    name: 'platform', about: 'Walking about the rocking platform: riding it', spot: 'platform',
    steps: [hold(1.2, 0.4), hold(1.2, 0, 0.4), hold(1.5)], focus: [1, 3.2],
  },
  {
    name: 'platform-jump', about: 'Jumping on the rocking platform', spot: 'platform', steps: [hold(0.4, 0, 0, JUMP), hold(1.4)],
    focus: ['tookOff', 'landed'],
  },
  {
    name: 'tiller', about: 'Use at the tiller: stepping to the grip, sweeping the oar', spot: 'tiller',
    steps: [hold(0.1, 0, 0, USE), hold(0.8), hold(1, 0, 1), hold(1, 0, -1), hold(0.4), hold(0.1, 0, 0, USE), hold(0.6)],
    focus: ['steppedOnStation', 1.8, 2.8], camera: { yaw: 235, pitch: 16 },
  },
  {
    name: 'knocked', about: 'Knocked over: the fall and the get-up', spot: 'runway', steps: [{ do: (pg) => pg.mover.knock() }, hold(2)],
    focus: ['knocked', 'state:ground'],
  },
  {
    name: 'stumble', about: 'A jolt from the ground: the stumble', spot: 'runway',
    steps: [{ do: (pg) => pg.mover.joltNow(0, -1, 30) }, hold(1.2)], focus: ['stumbled'],
  },
  {
    name: 'drop', about: 'Walking off a 2 m box: Landing_Medium', spot: 'box2m', steps: [hold(1.2, 0.4), hold(1)],
    focus: ['landed'], camera: { yaw: 90 },
  },
  { name: 'celebrate', about: 'Celebrate_01 (deliveries)', spot: 'runway', steps: [{ do: (pg) => pg.bear.animator.emote('Celebrate_01') }, hold(1.4)], focus: [0.5] },
  { name: 'wave', about: 'Wave, upper body only', spot: 'runway', steps: [{ do: (pg) => pg.bear.animator.emote('Wave') }, hold(2)], focus: [0.8] },
  { name: 'dance', about: 'Dance_01 (the harbour)', spot: 'runway', steps: [{ do: (pg) => pg.bear.animator.emote('Dance_01') }, hold(2)], focus: [0.8] },
];
