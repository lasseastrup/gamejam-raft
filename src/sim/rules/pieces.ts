// Raft pieces as physical things (docs/GAME-DESIGN.md §4). Every part has a real size and a real mass, and the water
// lifts it by the weight of the water it pushes aside: only the part of it that is under water counts. So a piece
// floats because it is light for its size and sits in the water, like a log or a sealed barrel; a plank deck sits
// above the waterline and only weighs. How high a raft rides, how far it lists, and how much it can carry all follow
// from these numbers; none of them is set by hand.
import { NET } from './cargo.ts';
import { TILLER } from './raft.ts';
import { WATER_DENSITY } from './world.ts';

/** kg/m³. */
export const DENSITY = {
  /** Dry pine or spruce. */
  wood: 480,
} as const;

/** A solid. Cylinders lie along the raft's x (across) or z (along) axis. */
export type Shape =
  | { kind: 'box'; hx: number; hy: number; hz: number }
  | { kind: 'cylinder'; axis: 'x' | 'z'; radius: number; halfLength: number };

export interface Part {
  name: string;
  shape: Shape;
  /** The part's centre in its cell's frame: x across the raft, y up from the deck's top, z along it (bow is -z). */
  x: number;
  y: number;
  z: number;
  /** kg. A solid part weighs its volume times its density; a sealed barrel weighs only its staves and hoops. */
  mass: number;
}

export type PieceName = 'log' | 'barrel' | 'deck';

export interface PieceSpec {
  name: PieceName;
  /** Its letter in a raft's layout (src/sim/scenarios). */
  letter: string;
  description: string;
  parts: Part[];
  hp: number;
}

/** m³. */
export function volumeOf(shape: Shape): number {
  if (shape.kind === 'box') return 8 * shape.hx * shape.hy * shape.hz;
  return Math.PI * shape.radius * shape.radius * 2 * shape.halfLength;
}

const LOG_RADIUS = 0.165;
function log(x: number): Part {
  const shape: Shape = { kind: 'cylinder', axis: 'z', radius: LOG_RADIUS, halfLength: 0.5 };
  return { name: 'log', shape, x, y: -LOG_RADIUS, z: 0, mass: DENSITY.wood * volumeOf(shape) };
}

/** Planks on a light frame, 6 cm deep in all: the walking surface of every piece but the log. */
const BOARDS_SHAPE: Shape = { kind: 'box', hx: 0.5, hy: 0.03, hz: 0.5 };
const BOARDS: Part = { name: 'boards', shape: BOARDS_SHAPE, x: 0, y: -0.03, z: 0, mass: DENSITY.wood * volumeOf(BOARDS_SHAPE) };

/** A sealed 200-litre barrel lying across the cell under the boards. */
const BARREL_SHAPE: Shape = { kind: 'cylinder', axis: 'x', radius: 0.28, halfLength: 0.42 };
const BARREL: Part = { name: 'barrel', shape: BARREL_SHAPE, x: 0, y: -0.06 - 0.28, z: 0, mass: 14 };

export const PIECES: Record<PieceName, PieceSpec> = {
  log: {
    name: 'log',
    letter: 'L',
    description: 'Three lashed logs, deck and float in one: heavy, steady, low in the water.',
    parts: [log(-2 * LOG_RADIUS), log(0), log(2 * LOG_RADIUS)],
    hp: 60,
  },
  barrel: {
    name: 'barrel',
    letter: 'B',
    description: 'Planks on a sealed barrel: light, the most lift, rides high and rolls more.',
    parts: [BOARDS, BARREL],
    hp: 35,
  },
  deck: {
    name: 'deck',
    letter: 'D',
    description: 'Planks on a frame: flat and grippy, but nothing under it floats, so it only adds weight.',
    parts: [BOARDS],
    hp: 40,
  },
};

export function pieceByLetter(letter: string): PieceSpec | undefined {
  return Object.values(PIECES).find((p) => p.letter === letter);
}

/**
 * Fittings: the pieces that are not floats. A top piece sits on a float cell's deck, the tiller on the stern edge of
 * one, and an edge piece hangs on an outer side. None of them floats: the raft carries them as dead weight.
 */
export type FittingName = 'tiller' | 'net' | 'bumper' | 'lantern';
export type Mount = 'top' | 'stern' | 'edge';

export interface FittingSpec {
  name: FittingName;
  mount: Mount;
  description: string;
  /**
   * Its parts in its own frame. A top piece's is its cell's (x right, y up from the deck's top, z toward the stern);
   * the tiller's and an edge piece's is the middle of its edge at the deck's top, with -z pointing out of the raft
   * (the way it faces, as a yaw of 0 faces -z).
   */
  parts: Part[];
  hp: number;
}

/** The tiller's post, 12 cm square and 70 cm tall, 6 cm in from the stern edge; it and the oar weigh TILLER.mass. */
const POST_SHAPE: Shape = { kind: 'box', hx: 0.06, hy: 0.35, hz: 0.06 };
/**
 * A car tyre hung flat against the side, its middle 20 cm under the deck so it rides at the waterline: 60 cm across
 * and 20 cm thick. It meets rock as the box around it, face on, as a cell's side does (a disc's rim makes the knocks
 * it takes read slower than they are).
 */
const TYRE_SHAPE: Shape = { kind: 'box', hx: 0.3, hy: 0.3, hz: 0.1 };
/** A 5 cm pine pole 1.2 m tall with a storm lantern of brass and glass on top. */
const POLE_SHAPE: Shape = { kind: 'box', hx: 0.025, hy: 0.6, hz: 0.025 };
const LAMP_SHAPE: Shape = { kind: 'box', hx: 0.09, hy: 0.13, hz: 0.09 };
const LANTERN_MASS = 5;
const POLE_MASS = DENSITY.wood * volumeOf(POLE_SHAPE);

export const FITTINGS: Record<FittingName, FittingSpec> = {
  tiller: {
    name: 'tiller',
    mount: 'stern',
    description: 'A sweep oar on a post at the stern edge: the steering station. One per raft.',
    parts: [{ name: 'post', shape: POST_SHAPE, x: 0, y: 0.35, z: 0.06, mass: TILLER.mass }],
    hp: 80,
  },
  net: {
    name: 'net',
    mount: 'top',
    description: 'A cargo net on a cell: holds up to two packages fast.',
    parts: [{ name: 'mat', shape: { kind: 'box', hx: 0.45, hy: NET.thickness / 2, hz: 0.45 }, x: 0, y: NET.thickness / 2, z: 0, mass: NET.mass }],
    hp: NET.hp,
  },
  bumper: {
    name: 'bumper',
    mount: 'edge',
    description: 'A tyre on an outer side: halves what rock does to its cell.',
    parts: [{ name: 'tyre', shape: TYRE_SHAPE, x: 0, y: -0.2, z: -0.1, mass: 10 }],
    hp: 60,
  },
  lantern: {
    name: 'lantern',
    mount: 'top',
    description: 'A storm lantern on a pole in the middle of a cell. For now it only weighs.',
    parts: [
      { name: 'pole', shape: POLE_SHAPE, x: 0, y: 0.6, z: 0, mass: POLE_MASS },
      { name: 'lamp', shape: LAMP_SHAPE, x: 0, y: 1.2 + 0.13, z: 0, mass: LANTERN_MASS - POLE_MASS },
    ],
    hp: 20,
  },
};

/** Anything the bear can build in: a float piece or a fitting. */
export type BuildPiece = PieceName | FittingName;

export function isFloatPiece(name: string): name is PieceName {
  return Object.hasOwn(PIECES, name);
}

export function isFitting(name: string): name is FittingName {
  return Object.hasOwn(FITTINGS, name);
}

export function isBuildPiece(name: string): name is BuildPiece {
  return isFloatPiece(name) || isFitting(name);
}

/** A piece's HP when unhurt. */
export function fullHp(name: BuildPiece): number {
  return isFloatPiece(name) ? PIECES[name].hp : FITTINGS[name].hp;
}

/** kg: what a piece weighs. */
export function massOf(name: BuildPiece): number {
  const parts = isFloatPiece(name) ? PIECES[name].parts : FITTINGS[name].parts;
  return parts.reduce((sum, p) => sum + p.mass, 0);
}

/** kg: what the piece weighs. */
export function pieceMass(piece: PieceSpec): number {
  return piece.parts.reduce((sum, p) => sum + p.mass, 0);
}

/** kg: the most the water can hold up with every part under: the mass of the water the piece displaces. */
export function pieceDisplacement(piece: PieceSpec): number {
  return piece.parts.reduce((sum, p) => sum + WATER_DENSITY * volumeOf(p.shape), 0);
}

/** m: half the shape's height. */
export function halfHeight(shape: Shape): number {
  return shape.kind === 'box' ? shape.hy : shape.radius;
}
