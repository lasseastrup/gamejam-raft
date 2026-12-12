// The filmstrips' scripts (npm run filmstrip, docs/PLAYTESTING.md §7): one per move and state, each a few seconds of
// input to the real controller from a spot in the bear's yard (or a scenario of its own) and the moments to film. A
// focus is an event ('landed', 'tookOff:climbOut', 'caught#2' for the second), the first tick of a state
// ('state:teeter'), or seconds from the start.
import type { Load } from '../../src/sim/cargo/cargo.ts';
import { DT } from '../../src/sim/core/time.ts';
import { BTN } from '../../src/sim/input.ts';
import type { Playground } from './playground.ts';

export interface FilmStep {
  ticks?: number;
  mx?: number;
  my?: number;
  buttons?: number;
  aim?: number;
  /** Runs before the step's ticks: an emote, which is the animation's alone. */
  do?: (pg: Playground) => void;
}

export interface Film {
  name: string;
  about: string;
  /** Where the bear starts: a spot in the yard (src/sim/scenarios YARD_SPOTS) or on its raft (playground.ts). */
  spot?: string;
  /** Or a scenario of its own, by name, the bear where it puts it: for what only a run does (a knock, a jolt). */
  scenario?: string;
  /** Packages aboard the yard's raft, in its frame (x right, z toward the stern). */
  cargo?: Load[];
  steps: FilmStep[];
  focus: (string | number)[];
  /** Degrees round from the bear's start facing (90: its right side, 180: its face; 125 by default), down, and metres
   * away. */
  camera?: { yaw?: number; pitch?: number; distance?: number };
}

const { JUMP, CROUCH, GRAB, THROW, USE } = BTN;

/** `s` seconds of the same input; the stick's up is the way the bear starts facing. */
function hold(s: number, my = 0, mx = 0, buttons = 0): FilmStep {
  return { ticks: Math.round(s / DT), my, mx, buttons };
}

/** On the yard's raft, 2 m aft of its middle, a package of a kind 0.75 m ahead of the bear. */
function aboard(kind: Load['kind']): Pick<Film, 'spot' | 'cargo'> {
  return { spot: 'aft', cargo: [{ kind, x: 0, z: 1.25 }] };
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
    focus: ['dove', 'landed', 'state:ground'], camera: { yaw: 90, distance: 4.5 },
  },
  {
    name: 'slide-hop', about: 'Jump out of the belly slide', spot: 'runway',
    steps: [hold(1, 1), hold(0.2, 1, 0, JUMP), hold(0.12, 1), hold(0.06, 1, 0, GRAB), hold(0.7), hold(0.1, 0, 0, JUMP), hold(1)],
    focus: ['tookOff:hop'],
  },
  { name: 'hang', about: 'Jumping at a 2.2 m wall: the edge grab', spot: 'hang', steps: [...HANG], focus: ['grabbedEdge'], camera: { yaw: 80 } },
  {
    name: 'shimmy', about: 'Hanging, the stick along the edge', spot: 'hang', steps: [...HANG, hold(1.6, 0, 1)],
    focus: [2.3], camera: { yaw: 30 },
  },
  {
    name: 'climb-high', about: 'Jump while hanging: Climb_High', spot: 'hang', steps: [...HANG, hold(0.1, 0, 0, JUMP), hold(1.8)],
    focus: ['state:climb', 'climbed'], camera: { yaw: 80 },
  },
  {
    name: 'let-go', about: 'Crouch while hanging lets go', spot: 'hang', steps: [...HANG, hold(0.1, 0, 0, CROUCH), hold(1)],
    focus: [1.85], camera: { yaw: 80 },
  },
  {
    name: 'climb-low', about: 'Swimming by the quay, Jump: Climb_Low out of the water', spot: 'afloat',
    steps: [hold(0.6), hold(0.1, 0, 0, JUMP), hold(1.8)], focus: ['tookOff:climbOut', 'climbed'], camera: { yaw: 60, pitch: 16 },
  },
  {
    name: 'teeter', about: 'Walking slowly to a 1.2 m drop: the teeter, then pushing on over it', spot: 'ledge',
    steps: [hold(1.6, 0.3), hold(1.5, 0.3)], focus: ['state:teeter', 'landed'], camera: { yaw: 155, pitch: 14 },
  },
  { name: 'steps', about: 'Walking up 0.15 m steps: the paws on each', spot: 'steps', steps: [hold(4, 0.3)], focus: [1.6, 3.2], camera: { yaw: 85 } },
  { name: 'ramp', about: 'Walking up a 15° ramp', spot: 'ramp', steps: [hold(3, 0.3)], focus: [2.2], camera: { yaw: 85 } },
  {
    name: 'swim', about: 'Off the quay into the water, swimming, and climbing out', spot: 'pool',
    steps: [hold(1.5, 0.5), hold(1.6, 1), hold(3.8, -1), hold(0.1, -1, 0, JUMP), hold(1.8)],
    focus: ['splashed', 2.4, 'tookOff:climbOut', 'climbed'], camera: { yaw: 140, pitch: 24, distance: 4.5 },
  },
  { name: 'wade', about: 'Wading in 0.6 m of water', spot: 'shallows', steps: [hold(3, 0.5)], focus: [2] },
  {
    name: 'carry-high', about: 'A parcel: picked up and carried in both paws held high', ...aboard('parcel'),
    steps: [hold(0.1, 0, 0, GRAB), hold(0.6), hold(2, 0.8)], focus: ['pickedUp', 2],
  },
  {
    name: 'carry-low', about: 'Letters: carried low in one paw', ...aboard('letters'),
    steps: [hold(0.1, 0, 0, GRAB), hold(0.6), hold(2, 0.8)], focus: ['pickedUp', 2],
  },
  {
    name: 'carry-heavy', about: 'A stove: both paws, burdened legs (Sneak_01), 60 % speed', ...aboard('heavy'),
    steps: [hold(0.1, 0, 0, GRAB), hold(0.6), hold(2.4, 1)], focus: ['pickedUp', 2.4],
  },
  {
    name: 'throw', about: 'Throwing a parcel: wind-up, release at 0.2 s, follow-through', ...aboard('parcel'),
    steps: [hold(0.1, 0, 0, GRAB), hold(0.6), hold(0.1, 0, 0, THROW), hold(1.2)], focus: ['threw'],
  },
  {
    name: 'run-throw', about: 'Throwing on the move: the legs keep going', ...aboard('parcel'),
    steps: [hold(0.1, 0, 0, GRAB), hold(0.4), hold(0.6, 0.7), hold(0.1, 0.7, 0, THROW), hold(0.8, 0.5)], focus: ['threw'],
  },
  {
    name: 'put-down', about: 'Grab again puts it down', ...aboard('parcel'),
    steps: [hold(0.1, 0, 0, GRAB), hold(0.8), hold(0.1, 0, 0, GRAB), hold(0.8)], focus: ['putDown'],
  },
  {
    name: 'platform', about: 'Walking about the raft as it rocks under the bear: riding it', spot: 'deck',
    steps: [hold(1.2, 0.4), hold(1.2, 0, 0.4), hold(1.5)], focus: [1, 3.2],
  },
  {
    name: 'platform-jump', about: 'Jumping on the raft', spot: 'deck', steps: [hold(0.4, 0, 0, JUMP), hold(1.4)],
    focus: ['tookOff', 'landed'],
  },
  {
    name: 'tiller', about: 'Use at the tiller: stepping to the grip, sweeping the oar', spot: 'tiller',
    steps: [hold(0.1, 0, 0, USE), hold(0.8), hold(1, 0, 1), hold(1, 0, -1), hold(0.4), hold(0.1, 0, 0, USE), hold(0.6)],
    focus: ['steppedOnStation', 1.8, 2.8], camera: { yaw: 235, pitch: 16 },
  },
  {
    name: 'knocked', about: 'Knocked over as the raft rams a rock (the ram scenario): the fall and the get-up', scenario: 'ram',
    steps: [hold(11)], focus: ['knocked', 'gotUp'], camera: { yaw: 90, distance: 4.5 },
  },
  {
    name: 'stumble', about: 'A jolt as the raft meets the strainer (the strainer scenario): the stumble', scenario: 'strainer',
    steps: [hold(29)], focus: ['stumbled'], camera: { yaw: 90, distance: 4.5 },
  },
  {
    name: 'drop', about: 'Walking off a 2 m box: Landing_Medium', spot: 'box2m', steps: [hold(1.2, 0.4), hold(1)],
    focus: ['landed'], camera: { yaw: 90 },
  },
  { name: 'celebrate', about: 'Celebrate_01 (deliveries)', spot: 'runway', steps: [{ do: (pg) => pg.emote('Celebrate_01') }, hold(1.4)], focus: [0.5] },
  { name: 'wave', about: 'Wave, upper body only', spot: 'runway', steps: [{ do: (pg) => pg.emote('Wave') }, hold(2)], focus: [0.8] },
  { name: 'dance', about: 'Dance_01 (the harbour)', spot: 'runway', steps: [{ do: (pg) => pg.emote('Dance_01') }, hold(2)], focus: [0.8] },
];
