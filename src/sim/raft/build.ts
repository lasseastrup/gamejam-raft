// Where a piece may be built into the raft, and where the ghost shows it will snap (docs/GAME-DESIGN.md §4). These are
// pure functions over plain data (RaftPlan: the raft's cells, its fittings and its tiller), so the raft, the sim, the
// tests and the renderer all ask the same question and get the same answer.
//
// A float piece fills an empty cell beside the raft (one of the four neighbours), and the raft stays within
// BUILD.maxCols × maxRows. A top piece (a cargo net, a lantern) sits on a float cell, one to a cell, and none on the
// tiller's cell, where the bear stands to steer. The tiller sits on a stern edge, one per raft. A bumper hangs on an
// outer side. Every slot comes turned the right way, so building needs no rotate button: a bumper faces out, the
// tiller astern. Building next to a fitting makes room for the new piece where it can: a cell built astern of the
// tiller's takes the oar back to the stern edge of its column, and a bumper hanging into the cell being built moves
// out to that cell's far side. Where it cannot, the slot is refused.
//
// At the post office a piece may also come off again, back onto the pile (checkTakeOff), but only where the raft
// stays whole: a cell comes off bare, leaves enough cells, and leaves every other cell holding to the tiller's.
import { cos, PI, sin } from '../core/dmath.ts';
import { BUILD } from '../rules/build.ts';
import { type BuildPiece, FITTINGS, type FittingName, isFloatPiece, type PieceName } from '../rules/pieces.ts';
import { CELL, DAMAGE } from '../rules/raft.ts';

export type Side = 'right' | 'left' | 'stern' | 'bow';

/** Each side's way out of its cell in the raft's frame, and the yaw that faces that way (a yaw of 0 faces the bow). */
export const SIDE: Readonly<Record<Side, { nx: number; nz: number; yaw: number }>> = {
  right: { nx: 1, nz: 0, yaw: -PI / 2 },
  left: { nx: -1, nz: 0, yaw: PI / 2 },
  stern: { nx: 0, nz: 1, yaw: PI },
  bow: { nx: 0, nz: -1, yaw: 0 },
};
/** The sides in the order slots are tried, so equally good slots always resolve the same way. */
export const SIDES: readonly Side[] = ['bow', 'right', 'stern', 'left'];

/** A fitting on the raft, as the rules see it: the tiller is the plan's own. */
export type Fixture = Exclude<FittingName, 'tiller'>;

/** What the rules need to know about a raft: its cells and fittings on its lattice (raft/hull.ts), and its tiller. */
export interface RaftPlan {
  cells: readonly { i: number; j: number; kind: PieceName }[];
  /** The lattice place of the raft frame's origin. */
  ci: number;
  cj: number;
  fittings: readonly { kind: Fixture; i: number; j: number; side: Side | null }[];
  /** The cell whose stern edge the tiller stands on, or null for a raft without one. */
  tiller: { i: number; j: number } | null;
  /**
   * The raft's side (-1 its left, 1 its right) that lies against the slipway's jetty while the slip holds it: it may
   * not grow that way, into the jetty. Absent or null on the river.
   */
  jetty?: -1 | 1 | null;
}

/** A piece the bear has in its paws, to build in: what it is and the HP it has left. */
export interface Carried {
  piece: BuildPiece;
  hp: number;
}

/** A place to build: a lattice cell, and for the tiller and edge pieces which of its sides. */
export interface SlotRef {
  i: number;
  j: number;
  side: Side | null;
}

/** Why a piece may not go in a slot. */
export type Problem =
  | 'occupied' // a float piece's cell already has one
  | 'apart' // not beside the raft
  | 'too big' // the raft would outgrow BUILD.maxCols × maxRows
  | 'no float' // a fitting needs a float cell to sit on or hang from
  | 'inner edge' // that side has a cell beyond it
  | 'taken' // a fitting is there already
  | 'tiller' // the tiller's place: its cell's deck and stern side, or the oar cannot go back for the new cell
  | 'one tiller' // the raft has its tiller
  | 'bumper' // a bumper hangs into the cell and cannot move out
  | 'jetty' // beyond the side that lies against the slipway's jetty
  | 'wrong slot' // a cell for an edge piece, or a side for a float or top piece
  // Taking a piece off (checkTakeOff):
  | 'not there' // no such piece in that slot
  | 'fitted' // a fitting sits on the cell or hangs from it, and comes off first
  | 'split' // the cells left would not all hold to the tiller's cell
  | 'too few'; // fewer cells would be left than a raft needs (DAMAGE.minCells)

export interface Slot extends SlotRef {
  piece: BuildPiece;
  /** What it takes: a cell (a float piece), a cell's deck (top), a stern edge (the tiller), or an outer side (edge). */
  mount: 'float' | 'top' | 'stern' | 'edge';
  /** The piece's pose in the raft's frame, turned the way it goes: its origin (y 0 is the deck's top), and its yaw. */
  x: number;
  y: number;
  z: number;
  yaw: number;
  valid: boolean;
  reason: Problem | null;
}

/** What moves to make room when a float piece is built. */
export interface Moves {
  /** The tiller's new cell, when a cell built astern of its own takes the oar back. */
  tiller: { i: number; j: number } | null;
  /** Bumpers that move out of the way: their index in the plan's fittings, and the cell and side they go to. */
  bumpers: { index: number; i: number; j: number; side: Side }[];
}

export function mountOf(piece: BuildPiece): Slot['mount'] {
  return isFloatPiece(piece) ? 'float' : FITTINGS[piece].mount;
}

/** The pose a piece built into `ref` has in the raft's frame. */
export function poseOf(plan: { ci: number; cj: number }, ref: SlotRef): { x: number; y: number; z: number; yaw: number } {
  const x = (ref.i - plan.ci) * CELL.size, z = (ref.j - plan.cj) * CELL.size;
  if (ref.side === null) return { x, y: 0, z, yaw: 0 };
  const d = SIDE[ref.side];
  return { x: x + (d.nx * CELL.size) / 2, y: 0, z: z + (d.nz * CELL.size) / 2, yaw: d.yaw };
}

/** Whether `piece` may go in `ref`, why not, and what moves to make room for it. */
export function check(plan: RaftPlan, piece: BuildPiece, ref: SlotRef): { reason: Problem | null; moves: Moves } {
  const moves: Moves = { tiller: null, bumpers: [] };
  const no = (reason: Problem) => ({ reason, moves });
  const filled = new Set(plan.cells.map((c) => key(c.i, c.j)));
  const at = (i: number, j: number) => filled.has(key(i, j));
  const { i, j, side } = ref;
  const t = plan.tiller;
  const mount = mountOf(piece);
  const fitted = (fi: number, fj: number, fside: Side | null) => plan.fittings.some((f) => f.i === fi && f.j === fj && f.side === fside);
  if (mount === 'float') {
    if (side !== null) return no('wrong slot');
    if (at(i, j)) return no('occupied');
    if (!SIDES.some((s) => at(i + SIDE[s].nx, j + SIDE[s].nz))) return no('apart');
    let iMin = i, iMax = i, jMin = j, jMax = j;
    for (const c of plan.cells) {
      iMin = Math.min(iMin, c.i);
      iMax = Math.max(iMax, c.i);
      jMin = Math.min(jMin, c.j);
      jMax = Math.max(jMax, c.j);
    }
    if (iMax - iMin + 1 > BUILD.maxCols || jMax - jMin + 1 > BUILD.maxRows) return no('too big');
    // In the slip the raft lies against the jetty: a new column on that side would be inside it.
    if (plan.jetty && plan.cells.every((c) => (i - c.i) * plan.jetty! > 0)) return no('jetty');
    // A bumper hanging into the new cell from a neighbour moves out to the new cell's side facing the same way.
    let blocked = false;
    plan.fittings.forEach((f, index) => {
      if (f.kind !== 'bumper' || f.side === null) return;
      const d = SIDE[f.side];
      if (f.i + d.nx !== i || f.j + d.nz !== j) return;
      if (at(i + d.nx, j + d.nz)) blocked = true;
      else moves.bumpers.push({ index, i, j, side: f.side });
    });
    if (blocked) return no('bumper');
    // A cell built astern of the tiller's takes the oar back to the stern edge of its column.
    if (t && i === t.i && j === t.j + 1) {
      let end = j;
      while (at(i, end + 1)) end++;
      if (end !== j ? fitted(i, end, null) || fitted(i, end, 'stern') : moves.bumpers.some((b) => b.side === 'stern')) return no('tiller');
      moves.tiller = { i, j: end };
    }
    return { reason: null, moves };
  }
  if (mount === 'top') {
    if (side !== null) return no('wrong slot');
    if (!at(i, j)) return no('no float');
    if (t && t.i === i && t.j === j) return no('tiller');
    if (fitted(i, j, null)) return no('taken');
    return { reason: null, moves };
  }
  if (mount === 'stern') {
    if (side !== 'stern') return no('wrong slot');
    if (t) return no('one tiller');
    if (!at(i, j)) return no('no float');
    if (at(i, j + 1)) return no('inner edge');
    if (fitted(i, j, null) || fitted(i, j, 'stern')) return no('taken');
    return { reason: null, moves };
  }
  if (side === null) return no('wrong slot');
  if (!at(i, j)) return no('no float');
  if (at(i + SIDE[side].nx, j + SIDE[side].nz)) return no('inner edge');
  if (side === 'stern' && t && t.i === i && t.j === j) return no('tiller');
  if (fitted(i, j, side)) return no('taken');
  return { reason: null, moves };
}

/** The slot `ref` for `piece`: where the piece would go, turned the right way, and whether it may. */
export function slotAt(plan: RaftPlan, piece: BuildPiece, ref: SlotRef): Slot {
  const { reason } = check(plan, piece, ref);
  return { i: ref.i, j: ref.j, side: ref.side, piece, mount: mountOf(piece), ...poseOf(plan, ref), valid: reason === null, reason };
}

/**
 * Whether `piece` may come off the raft from `ref`, why not, and where the oar goes if it stood on that cell. Only
 * where the raft stays whole: a cell comes off bare (its fittings come off first) and leaves at least
 * DAMAGE.minCells, every one still holding to the tiller's cell through its neighbours. The tiller's own cell takes
 * the oar forward to the stern edge of the cell ahead, as building astern of it took the oar back; with no cell
 * there, or one with something on its deck (where the bear would stand to steer), it stays. The tiller itself never
 * comes off: every raft has one.
 */
export function checkTakeOff(plan: RaftPlan, piece: BuildPiece, ref: SlotRef): { reason: Problem | null; tiller: { i: number; j: number } | null } {
  const no = (reason: Problem) => ({ reason, tiller: null });
  const { i, j, side } = ref;
  const t = plan.tiller;
  if (piece === 'tiller') return no(t && t.i === i && t.j === j && side === 'stern' ? 'tiller' : 'not there');
  if (!isFloatPiece(piece)) {
    const there = plan.fittings.some((f) => f.kind === piece && f.i === i && f.j === j && f.side === side);
    return there ? { reason: null, tiller: null } : no('not there');
  }
  if (side !== null || !plan.cells.some((c) => c.i === i && c.j === j && c.kind === piece)) return no('not there');
  if (plan.cells.length - 1 < DAMAGE.minCells) return no('too few');
  if (plan.fittings.some((f) => f.i === i && f.j === j)) return no('fitted');
  let tiller: { i: number; j: number } | null = null;
  if (t && t.i === i && t.j === j) {
    const ahead = plan.cells.some((c) => c.i === i && c.j === j - 1);
    if (!ahead || plan.fittings.some((f) => f.i === i && f.j === j - 1 && f.side === null)) return no('tiller');
    tiller = { i, j: j - 1 };
  }
  // Every cell left must still hold to the tiller's (where it will stand) through its neighbours.
  const left = new Set(plan.cells.filter((c) => c.i !== i || c.j !== j).map((c) => key(c.i, c.j)));
  const from = tiller ?? t ?? plan.cells.find((c) => c.i !== i || c.j !== j)!;
  const reached = new Set([key(from.i, from.j)]);
  const todo = [from];
  while (todo.length) {
    const c = todo.pop()!;
    for (const s of SIDES) {
      const n = { i: c.i + SIDE[s].nx, j: c.j + SIDE[s].nz };
      const k = key(n.i, n.j);
      if (left.has(k) && !reached.has(k)) {
        reached.add(k);
        todo.push(n);
      }
    }
  }
  return reached.size === left.size ? { reason: null, tiller } : no('split');
}

/** The piece `piece` at `ref` as a slot to take it off from: its pose, and whether it may come off (checkTakeOff). */
export function takeSlot(plan: RaftPlan, piece: BuildPiece, ref: SlotRef): Slot {
  const { reason } = checkTakeOff(plan, piece, ref);
  return { i: ref.i, j: ref.j, side: ref.side, piece, mount: mountOf(piece), ...poseOf(plan, ref), valid: reason === null, reason };
}

/**
 * The slot for `piece` whose middle is nearest the point `at` on the deck (raft frame), within `within` m: for a
 * float or top piece the cell under the point, for an edge piece the nearest side. Valid or not, as a pointer drags
 * it there; null with none so near.
 */
export function slotNear(plan: RaftPlan, piece: BuildPiece, at: { x: number; z: number }, within: number): SlotRef | null {
  let best: SlotRef | null = null, bestD = within * within;
  for (const ref of candidates(plan, piece)) {
    const p = poseOf(plan, ref);
    const d = (p.x - at.x) * (p.x - at.x) + (p.z - at.z) * (p.z - at.z);
    if (d < bestD) {
      best = ref;
      bestD = d;
    }
  }
  return best;
}

/**
 * What is built in cell (i, j), as slots to take off: the fittings on its deck and its sides (the tiller among them),
 * in the order they came, then the cell itself. Empty where there is no cell.
 */
export function builtAt(plan: RaftPlan, i: number, j: number): { piece: BuildPiece; ref: SlotRef }[] {
  const cell = plan.cells.find((c) => c.i === i && c.j === j);
  if (!cell) return [];
  const out: { piece: BuildPiece; ref: SlotRef }[] = [];
  for (const f of plan.fittings) if (f.i === i && f.j === j) out.push({ piece: f.kind, ref: { i, j, side: f.side } });
  if (plan.tiller && plan.tiller.i === i && plan.tiller.j === j) out.push({ piece: 'tiller', ref: { i, j, side: 'stern' } });
  out.push({ piece: cell.kind, ref: { i, j, side: null } });
  return out;
}

/**
 * The slot the bear would build `piece` into, standing at `at` and facing `facing` (both in the raft's frame: x right,
 * z toward the stern, a yaw of 0 facing the bow). Of the slots whose middle is within its reach and not behind it, the
 * one nearest the point it looks at wins, a valid one before any other. With none valid it returns the best refused
 * one (valid false, with the reason), so the ghost can show why; with no slot in reach, null.
 */
export function findSlot(plan: RaftPlan, piece: BuildPiece, at: { x: number; z: number }, facing: number): Slot | null {
  const fx = -sin(facing), fz = -cos(facing);
  const ax = at.x + fx * BUILD.aim, az = at.z + fz * BUILD.aim;
  const reach = BUILD.reach * BUILD.reach;
  let best: Slot | null = null, bestScore = Infinity;
  for (const ref of candidates(plan, piece)) {
    const p = poseOf(plan, ref);
    const dx = p.x - at.x, dz = p.z - at.z;
    if (dx * dx + dz * dz > reach || dx * fx + dz * fz < -BUILD.behind) continue;
    const score = (p.x - ax) * (p.x - ax) + (p.z - az) * (p.z - az);
    // Only a better slot is worth checking: a valid one beats any refused one, then the nearer wins.
    if (best && (best.valid ? score >= bestScore : false)) continue;
    const slot = slotAt(plan, piece, ref);
    if (!best || (slot.valid && !best.valid) || (slot.valid === best.valid && score < bestScore)) {
      best = slot;
      bestScore = score;
    }
  }
  return best;
}

/** Every slot a piece could take on this raft, valid or not, in a fixed order (a cursor moving between them). */
export function slotsFor(plan: RaftPlan, piece: BuildPiece): SlotRef[] {
  return [...candidates(plan, piece)];
}

/** Every slot a piece could take on this raft, in a fixed order: cells and the sides that suit the piece. */
function* candidates(plan: RaftPlan, piece: BuildPiece): Generator<SlotRef> {
  const mount = mountOf(piece);
  if (mount === 'float' || mount === 'top') {
    let iMin = Infinity, iMax = -Infinity, jMin = Infinity, jMax = -Infinity;
    for (const c of plan.cells) {
      iMin = Math.min(iMin, c.i);
      iMax = Math.max(iMax, c.i);
      jMin = Math.min(jMin, c.j);
      jMax = Math.max(jMax, c.j);
    }
    for (let j = jMin - 1; j <= jMax + 1; j++) for (let i = iMin - 1; i <= iMax + 1; i++) yield { i, j, side: null };
    return;
  }
  const cells = [...plan.cells].sort((a, b) => a.j - b.j || a.i - b.i);
  for (const c of cells) {
    for (const side of mount === 'stern' ? ['stern' as const] : SIDES) yield { i: c.i, j: c.j, side };
  }
}

function key(i: number, j: number): string {
  return `${i},${j}`;
}
