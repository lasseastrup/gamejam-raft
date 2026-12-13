// Lines through the boulders: the clear way down a stretch of river for a raft of a given width, found on a grid of
// places along (s) and across (d) the river. A line may cross the channel only so fast, because a raft crosses the
// current only by rowing at an angle. The generator's invariant test checks every river has one, and the helmsman
// plans its course with it, from the boulders a player sees.
import { WHIRLPOOLS } from '../rules/river.ts';
import type { Boulder, Island, RiverField, Strainer } from './field.ts';

/** The starter raft's half width (m), with a margin: every river keeps a line this clear past its boulders and trees. */
export const STARTER_CLEARANCE = 1.5 + 0.4;

export interface LineQuery {
  /** m along the river: from here (the raft's s and d) to `to`. */
  from: number;
  d: number;
  to: number;
  /** m kept between the line and a boulder's edge or a bank: the raft's half width and a margin. */
  clearance: number;
  /** m across per m along, at most. */
  maxSlope: number;
  /**
   * Where the line would rather be, if it is clear there: between s0 and s1 it pays `weight` per m it stays away from
   * d (the courier bot comes in to a dock's tip so). A blocked place still costs more than any detour.
   */
  prefer?: { s0: number; s1: number; d: number; weight: number };
  /** Round things in the water to keep off as off a boulder, besides the river's own (the trader's raft, sim/encounters). */
  avoid?: readonly { s: number; d: number; r: number }[];
}

export interface Line {
  /** m along the river of each row, and the line's d there. */
  s: Float64Array;
  d: Float64Array;
  /** Whether the line keeps its clearance everywhere (false: the least bad line, through the tightest gap). */
  clear: boolean;
}

/** m between rows along the river, and between places across it. */
const ROW = 2;
const COL = 0.25;
/** Cost of a blocked place: high enough that any clear line beats it, finite so a line always comes back. */
const BLOCKED = 1e6;

const isle: Island = { d: 0, half: 0 };

export function findLine(river: RiverField, q: LineQuery): Line {
  const rows = Math.max(2, Math.ceil((q.to - q.from) / ROW) + 1);
  let maxHalf = 0;
  for (let k = 0; k < rows; k++) maxHalf = Math.max(maxHalf, river.halfWidth(q.from + k * ROW));
  const cols = Math.ceil((2 * maxHalf) / COL) + 1;
  const reach = Math.max(1, Math.round((q.maxSlope * ROW) / COL));
  const near = boulderWindow(river.boulders, q.from - 4, q.to + 4);
  // A whirlpool's core spins a raft round, so a line keeps off it as off a rock. A beaver dam closes its channel all
  // the way up to where it parts from the other: there is no way on down it.
  const whirls = river.whirlpools.filter((w) => w.s > q.from - w.reach && w.s < q.to + w.reach);
  const dams = river.dams.filter((m) => m.s + m.thick > q.from && m.head - q.clearance < q.to);
  const avoid = (q.avoid ?? []).filter((a) => a.s > q.from - a.r - q.clearance && a.s < q.to + a.r + q.clearance);
  // Cost of standing at each place: blocked near a boulder or a bank, cheaper the more room there is.
  const place = new Float64Array(rows * cols);
  for (let k = 0; k < rows; k++) {
    const s = q.from + k * ROW;
    const hw = river.halfWidth(s);
    // A fork's island stands in the way like a long bank, so the line picks a channel; a jetty or a fallen tree moves
    // its bank out.
    river.island(s, isle);
    const docks = river.docks.filter((k) => Math.abs(k.s - s) < k.length / 2 + q.clearance);
    const trees = river.strainers.filter((st) => s > st.s0 - q.clearance && s < st.s1 + q.clearance);
    for (let j = 0; j < cols; j++) {
      const d = -maxHalf + j * COL;
      const bank = hw - Math.abs(d) - q.clearance;
      let room = isle.half > 0 ? Math.min(bank, Math.abs(d - isle.d) - isle.half - q.clearance) : bank;
      for (const k of docks) room = Math.min(room, k.edge - k.reach - k.side * d - q.clearance);
      for (const st of trees) room = Math.min(room, st.edge - st.out - st.side * d - q.clearance);
      for (const b of near) {
        const ds = b.s - s, dd = b.d - d;
        room = Math.min(room, Math.sqrt(ds * ds + dd * dd) - b.r - q.clearance);
      }
      for (const w of whirls) {
        const ds = w.s - s, dd = w.d - d;
        room = Math.min(room, Math.sqrt(ds * ds + dd * dd) - w.core - WHIRLPOOLS.avoid - q.clearance);
      }
      for (const a of avoid) {
        const ds = a.s - s, dd = a.d - d;
        room = Math.min(room, Math.sqrt(ds * ds + dd * dd) - a.r - q.clearance);
      }
      for (const m of dams) {
        // From the island's dam-side edge (or the centreline, above the head) toward the dam's bank, the channel is shut.
        if (s > m.head - q.clearance && s < m.s + m.thick / 2 + q.clearance) room = Math.min(room, m.side * (isle.d - d) + isle.half - q.clearance);
      }
      place[k * cols + j] = room < 0 ? BLOCKED * (1 - room) : 1 / (0.5 + room);
      if (q.prefer && s >= q.prefer.s0 && s <= q.prefer.s1) place[k * cols + j] += q.prefer.weight * Math.abs(d - q.prefer.d);
    }
  }
  // Cheapest way to every place, row by row (each step may move at most `reach` places across).
  const cost = new Float64Array(rows * cols).fill(Infinity);
  const from = new Int32Array(rows * cols).fill(-1);
  const start = Math.max(0, Math.min(cols - 1, Math.round((q.d + maxHalf) / COL)));
  cost[start] = place[start];
  for (let k = 1; k < rows; k++) {
    for (let j = 0; j < cols; j++) {
      let best = Infinity, bestJ = -1;
      for (let m = -reach; m <= reach; m++) {
        const p = j + m;
        if (p < 0 || p >= cols) continue;
        const c = cost[(k - 1) * cols + p] + m * m * 0.02;
        if (c < best) {
          best = c;
          bestJ = p;
        }
      }
      cost[k * cols + j] = best + place[k * cols + j];
      from[k * cols + j] = bestJ;
    }
  }
  let end = 0;
  for (let j = 1; j < cols; j++) if (cost[(rows - 1) * cols + j] < cost[(rows - 1) * cols + end]) end = j;
  const line: Line = { s: new Float64Array(rows), d: new Float64Array(rows), clear: true };
  for (let k = rows - 1, j = end; k >= 0; k--) {
    line.s[k] = q.from + k * ROW;
    line.d[k] = -maxHalf + j * COL;
    // The raft's own place may already be tight; the line counts as clear if it is clear from the next row on.
    if (k > 0 && place[k * cols + j] >= BLOCKED) line.clear = false;
    j = k > 0 ? from[k * cols + j] : j;
  }
  return line;
}

/** Whether some line from `from` to `to`, starting anywhere across the river, keeps `clearance` all the way. */
export function hasClearLine(river: RiverField, from: number, to: number, clearance: number, maxSlope: number): boolean {
  const hw = river.halfWidth(Math.max(0, from));
  for (let d = -hw + clearance; d <= hw - clearance; d += 0.5) {
    if (findLine(river, { from, d, to, clearance, maxSlope }).clear) return true;
  }
  return false;
}

/**
 * Whether a starter raft gets past a fallen tree: from mid-river 25 m above it, or, among a rapids' boulders, from
 * somewhere 15 m above it (the boulder fields' own lines show a raft can get there).
 */
export function passesStrainer(river: RiverField, st: Strainer): boolean {
  const to = Math.min(river.length, st.s1 + 15);
  if (findLine(river, { from: Math.max(0, st.s0 - 25), d: 0, to, clearance: STARTER_CLEARANCE, maxSlope: 0.3 }).clear) return true;
  return hasClearLine(river, Math.max(0, st.s0 - 15), to, STARTER_CLEARANCE, 0.3);
}

/** The line's d at s, between its rows. */
export function lineAt(line: Line, s: number): number {
  const n = line.s.length;
  if (s <= line.s[0]) return line.d[0];
  if (s >= line.s[n - 1]) return line.d[n - 1];
  const k = Math.min(n - 2, Math.floor((s - line.s[0]) / ROW));
  const t = (s - line.s[k]) / ROW;
  return line.d[k] + (line.d[k + 1] - line.d[k]) * t;
}

/** The boulders between s0 and s1 (boulders are sorted by s). */
export function boulderWindow(boulders: readonly Boulder[], s0: number, s1: number): Boulder[] {
  let lo = 0, hi = boulders.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (boulders[mid].s < s0 - 2) lo = mid + 1;
    else hi = mid;
  }
  const out: Boulder[] = [];
  for (let k = lo; k < boulders.length && boulders[k].s <= s1 + 2; k++) out.push(boulders[k]);
  return out;
}
