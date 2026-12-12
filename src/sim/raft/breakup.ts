// What breaking cells does to the raft's shape (docs/GAME-DESIGN.md §4). The broken cells float off as loose pieces,
// and whatever no longer holds to the tiller's cell through its neighbours breaks free with them, as chunks that keep
// their lashings and float off whole. Pure logic over the raft's grid of slots: j * cols + i over the window its
// cells span (raft/raft.ts), row 0 the bow row, so it holds however the raft has grown.

export interface Breakup {
  /** The slots the raft keeps, in order. */
  kept: number[];
  /** What floats off: each broken cell on its own, then each chunk that lost its hold, every list in slot order. */
  loose: number[][];
}

/**
 * Splits a raft whose `occupied` slots lose the `broken` ones. It keeps the part holding the tiller's slot (`anchor`);
 * if the anchor itself broke, it keeps its biggest remaining part, where the bear sets the oar up again (the first
 * such part in slot order when two are as big). Keeps nothing when no cell is left.
 */
export function breakUp(cols: number, rows: number, occupied: readonly boolean[], broken: readonly number[], anchor: number): Breakup {
  const gone = new Set(broken);
  const left = (s: number) => occupied[s] && !gone.has(s);
  const part = new Int32Array(cols * rows).fill(-1);
  const parts: number[][] = [];
  for (let start = 0; start < cols * rows; start++) {
    if (!left(start) || part[start] >= 0) continue;
    const id = parts.length;
    const members: number[] = [];
    const todo = [start];
    part[start] = id;
    while (todo.length) {
      const s = todo.pop()!;
      members.push(s);
      const i = s % cols, j = (s - i) / cols;
      for (const [di, dj] of STEPS) {
        const ni = i + di, nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= cols || nj >= rows) continue;
        const n = nj * cols + ni;
        if (left(n) && part[n] < 0) {
          part[n] = id;
          todo.push(n);
        }
      }
    }
    parts.push(members.sort((a, b) => a - b));
  }
  let keep = -1;
  if (left(anchor)) keep = part[anchor];
  else for (let p = 0; p < parts.length; p++) if (keep < 0 || parts[p].length > parts[keep].length) keep = p;
  const loose = [...gone].filter((s) => occupied[s]).sort((a, b) => a - b).map((s) => [s]);
  parts.forEach((members, p) => {
    if (p !== keep) loose.push(members);
  });
  return { kept: keep >= 0 ? parts[keep] : [], loose };
}

const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
