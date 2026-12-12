// Raft pieces as physical things (docs/GAME-DESIGN.md §4). Every part has a real size and a real mass, and the water
// lifts it by the weight of the water it pushes aside: only the part of it that is under water counts. So a piece
// floats because it is light for its size and sits in the water, like a log or a sealed barrel; a plank deck sits
// above the waterline and only weighs. How high a raft rides, how far it lists, and how much it can carry all follow
// from these numbers; none of them is set by hand.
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
