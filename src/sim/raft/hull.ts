// The raft's hull as the water sees it, built from its layout (rows of piece letters, bow row first): the cells, every
// part's place and mass, the columns the water lifts and the faces it drags (physics/water.ts). Everything is in the
// raft's frame: x to the right, y up from the deck's top, z toward the stern (forward is -z), and the origin at the
// middle of the deck's top.
import { halfHeight, type PieceName, pieceByLetter, PIECES, type Shape, volumeOf } from '../rules/pieces.ts';
import { CELL } from '../rules/raft.ts';
import { WATER_DENSITY } from '../rules/world.ts';

export interface Cell {
  /** Column, 0 at the raft's left. */
  i: number;
  /** Row, 0 at the bow. */
  j: number;
  kind: PieceName;
  /** The cell's centre. */
  x: number;
  z: number;
}

/** One solid part of a piece, placed on the raft. */
export interface HullPart {
  cell: number;
  name: string;
  shape: Shape;
  x: number;
  y: number;
  z: number;
  /** kg. */
  mass: number;
  /** m³. */
  volume: number;
  /** m: how far it reaches along x and along z. Its submerged volume over these is the area it shows the water. */
  extentX: number;
  extentZ: number;
}

/** An upright prism through one part: the water lifts it by the share of it below the surface. */
export interface Column {
  part: number;
  cell: number;
  x: number;
  z: number;
  bottom: number;
  top: number;
  /** m², scaled so that a part's columns hold exactly its volume. */
  area: number;
}

/** The directions of a cell's four sides: +x, -x, +z, -z. */
export const SIDES = [
  { nx: 1, nz: 0, axis: 0 },
  { nx: -1, nz: 0, axis: 0 },
  { nx: 0, nz: 1, axis: 1 },
  { nx: 0, nz: -1, axis: 1 },
] as const;

export interface Hull {
  layout: readonly string[];
  cols: number;
  rows: number;
  cells: Cell[];
  parts: HullPart[];
  columns: Column[];
  /** For each cell, the cell beside it on each of SIDES, or -1 at the raft's edge. */
  neighbours: number[][];
  /**
   * For each cell and axis (0: water coming along x, 1: along z), its parts in groups that stand in each other's
   * shadow: within a group only the largest meets the water; separate groups each meet it.
   */
  shadows: number[][][][];
  /** kg: what the pieces weigh. */
  mass: number;
  /** kg: what the water could hold up with every part under. */
  displacement: number;
}

/** Columns across a cylinder, and the length of hull (m) each column covers along a cylinder or a box. */
const STRIPS = 4;
const SEGMENT = 0.5;

export function buildHull(layout: readonly string[]): Hull {
  const rows = layout.length;
  const cols = Math.max(0, ...layout.map((r) => r.length));
  if (rows === 0 || cols === 0) throw new Error('a raft needs at least one row of pieces');
  const cells: Cell[] = [];
  const grid: number[][] = [];
  for (let j = 0; j < rows; j++) {
    grid.push([]);
    for (let i = 0; i < cols; i++) {
      const letter = layout[j][i] ?? '.';
      if (letter === '.' || letter === ' ') {
        grid[j].push(-1);
        continue;
      }
      const piece = pieceByLetter(letter);
      if (!piece) {
        const known = Object.values(PIECES).map((p) => `${p.letter} (${p.name})`).join(', ');
        throw new Error(`unknown piece "${letter}" in raft layout ${JSON.stringify(layout)} (known: ${known}, . for none)`);
      }
      grid[j].push(cells.length);
      cells.push({ i, j, kind: piece.name, x: (i - (cols - 1) / 2) * CELL.size, z: (j - (rows - 1) / 2) * CELL.size });
    }
  }
  if (cells.length === 0) throw new Error('a raft needs at least one piece');
  checkConnected(cells, grid, layout);

  const parts: HullPart[] = [];
  const columns: Column[] = [];
  cells.forEach((cell, c) => {
    for (const p of PIECES[cell.kind].parts) {
      const index = parts.length;
      const part: HullPart = {
        cell: c, name: p.name, shape: p.shape, x: cell.x + p.x, y: p.y, z: cell.z + p.z, mass: p.mass,
        volume: volumeOf(p.shape), ...extents(p.shape),
      };
      parts.push(part);
      columns.push(...columnsOf(part, index));
    }
  });

  const neighbours = cells.map((cell) =>
    SIDES.map((s) => grid[cell.j + s.nz]?.[cell.i + s.nx] ?? -1),
  );
  const shadows = cells.map((_, c) => {
    const own = parts.map((p, k) => ({ p, k })).filter(({ p }) => p.cell === c);
    return [0, 1].map((axis) => shadowGroups(own, axis));
  });
  const mass = parts.reduce((sum, p) => sum + p.mass, 0);
  const displacement = parts.reduce((sum, p) => sum + p.volume * WATER_DENSITY, 0);
  return { layout, cols, rows, cells, parts, columns, neighbours, shadows, mass, displacement };
}

/** The cell under the point (x, z) on the deck, or -1. */
export function cellAt(hull: Hull, x: number, z: number): number {
  const i = Math.floor(x / CELL.size + hull.cols / 2);
  const j = Math.floor(z / CELL.size + hull.rows / 2);
  if (i < 0 || j < 0 || i >= hull.cols || j >= hull.rows) return -1;
  const cell = hull.cells.findIndex((c) => c.i === i && c.j === j);
  return cell;
}

/** Whether a foot planted at (x, z), `margin` m around, stands wholly on the deck. */
export function canStand(hull: Hull, x: number, z: number, margin: number): boolean {
  return cellAt(hull, x - margin, z - margin) >= 0 && cellAt(hull, x + margin, z - margin) >= 0 &&
    cellAt(hull, x - margin, z + margin) >= 0 && cellAt(hull, x + margin, z + margin) >= 0;
}

export interface MassProperties {
  mass: number;
  /** The centre of mass. */
  com: { x: number; y: number; z: number };
  /** kg·m² about the centre of mass, along the raft's axes. */
  inertia: { x: number; y: number; z: number };
}

/** A cell's mass, its centre and its inertia, from its parts. */
export function cellMass(hull: Hull, cell: number): MassProperties {
  const own = hull.parts.filter((p) => p.cell === cell);
  const mass = own.reduce((s, p) => s + p.mass, 0);
  const com = {
    x: own.reduce((s, p) => s + p.mass * p.x, 0) / mass,
    y: own.reduce((s, p) => s + p.mass * p.y, 0) / mass,
    z: own.reduce((s, p) => s + p.mass * p.z, 0) / mass,
  };
  const inertia = { x: 0, y: 0, z: 0 };
  let xy = 0, xz = 0, yz = 0;
  for (const p of own) {
    const own3 = partInertia(p);
    const dx = p.x - com.x, dy = p.y - com.y, dz = p.z - com.z;
    inertia.x += own3.x + p.mass * (dy * dy + dz * dz);
    inertia.y += own3.y + p.mass * (dx * dx + dz * dz);
    inertia.z += own3.z + p.mass * (dx * dx + dy * dy);
    xy += p.mass * dx * dy;
    xz += p.mass * dx * dz;
    yz += p.mass * dy * dz;
  }
  // Every piece is symmetric about its cell's middle lines, so the axes above are its principal axes. A piece that
  // breaks this needs the full tensor diagonalised: fail loudly rather than spin wrongly.
  const scale = 1e-9 * (inertia.x + inertia.y + inertia.z);
  if (Math.abs(xy) > scale || Math.abs(xz) > scale || Math.abs(yz) > scale) {
    throw new Error(`the ${hull.cells[cell].kind} piece is not symmetric about its cell's middle; see cellMass`);
  }
  return { mass, com, inertia };
}

/** The box around a cell's parts, from its lowest part to the deck's top: the cell's collider. */
export function cellBox(hull: Hull, cell: number): { hx: number; hy: number; hz: number; x: number; y: number; z: number } {
  const own = hull.parts.filter((p) => p.cell === cell);
  const bottom = Math.min(...own.map((p) => p.y - halfHeight(p.shape)));
  const c = hull.cells[cell];
  return { hx: CELL.size / 2, hy: -bottom / 2, hz: CELL.size / 2, x: c.x, y: bottom / 2, z: c.z };
}

function extents(shape: Shape): { extentX: number; extentZ: number } {
  if (shape.kind === 'box') return { extentX: 2 * shape.hx, extentZ: 2 * shape.hz };
  const across = 2 * shape.radius, along = 2 * shape.halfLength;
  return shape.axis === 'x' ? { extentX: along, extentZ: across } : { extentX: across, extentZ: along };
}

/** A part's inertia about its own centre, along the raft's axes. */
function partInertia(p: HullPart): { x: number; y: number; z: number } {
  const m = p.mass;
  const s = p.shape;
  if (s.kind === 'box') {
    return { x: (m * (s.hy * s.hy + s.hz * s.hz)) / 3, y: (m * (s.hx * s.hx + s.hz * s.hz)) / 3, z: (m * (s.hx * s.hx + s.hy * s.hy)) / 3 };
  }
  const about = (m * s.radius * s.radius) / 2;
  const across = m * ((s.radius * s.radius) / 4 + (s.halfLength * s.halfLength) / 3);
  return s.axis === 'x' ? { x: about, y: across, z: across } : { x: across, y: across, z: about };
}

/** Upright columns through a part, about SEGMENT apart, with areas scaled to hold exactly the part's volume. */
function columnsOf(p: HullPart, index: number): Column[] {
  const out: Column[] = [];
  const s = p.shape;
  if (s.kind === 'box') {
    const nx = Math.max(1, Math.round((2 * s.hx) / SEGMENT));
    const nz = Math.max(1, Math.round((2 * s.hz) / SEGMENT));
    const area = ((2 * s.hx) / nx) * ((2 * s.hz) / nz);
    for (let a = 0; a < nx; a++) {
      for (let b = 0; b < nz; b++) {
        out.push({
          part: index, cell: p.cell, area, bottom: p.y - s.hy, top: p.y + s.hy,
          x: p.x - s.hx + ((a + 0.5) * 2 * s.hx) / nx, z: p.z - s.hz + ((b + 0.5) * 2 * s.hz) / nz,
        });
      }
    }
  } else {
    // Strips across the cylinder, each as tall as the circle's chord there, cut into lengths along its axis.
    const segments = Math.max(1, Math.round((2 * s.halfLength) / SEGMENT));
    const width = (2 * s.radius) / STRIPS;
    const length = (2 * s.halfLength) / segments;
    for (let k = 0; k < STRIPS; k++) {
      const across = -s.radius + (k + 0.5) * width;
      const chord = Math.sqrt(s.radius * s.radius - across * across);
      for (let m = 0; m < segments; m++) {
        const along = -s.halfLength + (m + 0.5) * length;
        out.push({
          part: index, cell: p.cell, area: width * length, bottom: p.y - chord, top: p.y + chord,
          x: p.x + (s.axis === 'x' ? along : across), z: p.z + (s.axis === 'x' ? across : along),
        });
      }
    }
  }
  const held = out.reduce((sum, c) => sum + c.area * (c.top - c.bottom), 0);
  for (const c of out) c.area *= p.volume / held;
  return out;
}

/**
 * Groups a cell's parts by whether they hide each other from water coming along `axis`: two parts whose outlines,
 * seen along that axis, overlap stand in one shadow.
 */
function shadowGroups(own: { p: HullPart; k: number }[], axis: number): number[][] {
  const box = own.map(({ p }) => {
    const across = axis === 0 ? p.z : p.x;
    const half = (axis === 0 ? p.extentZ : p.extentX) / 2;
    const h = halfHeight(p.shape);
    return { t0: across - half, t1: across + half, y0: p.y - h, y1: p.y + h };
  });
  const group = own.map((_, n) => n);
  const root = (n: number): number => (group[n] === n ? n : (group[n] = root(group[n])));
  const eps = 1e-6;
  for (let a = 0; a < own.length; a++) {
    for (let b = a + 1; b < own.length; b++) {
      const A = box[a], B = box[b];
      if (A.t0 < B.t1 - eps && B.t0 < A.t1 - eps && A.y0 < B.y1 - eps && B.y0 < A.y1 - eps) group[root(a)] = root(b);
    }
  }
  const groups = new Map<number, number[]>();
  own.forEach(({ k }, n) => {
    const r = root(n);
    groups.set(r, [...(groups.get(r) ?? []), k]);
  });
  return [...groups.values()];
}

function checkConnected(cells: Cell[], grid: number[][], layout: readonly string[]): void {
  const seen = new Set<number>([0]);
  const todo = [0];
  while (todo.length) {
    const c = cells[todo.pop()!];
    for (const s of SIDES) {
      const n = grid[c.j + s.nz]?.[c.i + s.nx] ?? -1;
      if (n >= 0 && !seen.has(n)) {
        seen.add(n);
        todo.push(n);
      }
    }
  }
  if (seen.size !== cells.length) throw new Error(`raft layout ${JSON.stringify(layout)} falls apart: every piece must touch another`);
}
