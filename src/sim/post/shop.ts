// The landing's shop (docs/GAME-DESIGN.md §2, §10): a few pieces and fittings for coins, drawn from the shop's pool
// by the landing's own stream. A piece bought goes straight into the raft where it does most good (for now: building
// by hand at a landing comes with the build code, docs/DECISIONS.md).
import type { Rng } from '../core/rng.ts';
import type { Cargo } from '../cargo/cargo.ts';
import { mountOf, SIDES, type SlotRef, slotAt } from '../raft/build.ts';
import type { Raft } from '../raft/raft.ts';
import type { BuildPiece } from '../rules/pieces.ts';
import { SHOP, SHOP_UNLOCKS } from '../rules/post.ts';
import { CELL } from '../rules/raft.ts';

export interface ShopItem {
  piece: BuildPiece;
  price: number;
  sold: boolean;
  /** The trader's swap (sim/encounters): the raft's cell (i, j), battered to `hp` of its piece's, made a fresh piece. */
  swap?: { i: number; j: number; hp: number };
}

/**
 * The pool the shop draws from with these unlocks: the base pool, and what the cooper, the smithy, the chandler, the
 * sailmaker and the ironworks add.
 */
export function shopPool(unlocks: ReadonlySet<string>): (readonly [BuildPiece, number])[] {
  const pool = [...SHOP.pool];
  for (const [id, more] of Object.entries(SHOP_UNLOCKS)) if (unlocks.has(id)) pool.push(...more);
  return pool;
}

/** A landing's stock: SHOP.slots things drawn by weight (the same thing may come up twice). */
export function stockShop(rng: Rng, unlocks: ReadonlySet<string>): ShopItem[] {
  const pool = shopPool(unlocks);
  const total = pool.reduce((sum, [, w]) => sum + w, 0);
  const out: ShopItem[] = [];
  for (let k = 0; k < SHOP.slots; k++) {
    let pick = rng.range(0, total);
    let piece = pool[0][0];
    for (const [name, w] of pool) {
      if (pick < w) {
        piece = name;
        break;
      }
      pick -= w;
    }
    out.push({ piece, price: SHOP.prices[piece] ?? 10, sold: false });
  }
  return out;
}

/**
 * Where a bought piece does most good, or null if it fits nowhere. A float piece fills a gap first (the cell with
 * the most neighbours), then widens or lengthens the raft, keeping it square and its middle under the tiller; a net
 * goes on the cell with the most loose packages on it, then the middlemost; a lantern amidships; a mast on the bow
 * row's middle, where it lowers along the deck clear of the tiller; an anchor on the stern row beside the tiller,
 * where its line holds the raft bow downstream; a bumper on the bow's edge first, then the sides.
 */
export function bestSlot(raft: Raft, cargo: Cargo, piece: BuildPiece): SlotRef | null {
  const plan = raft.plan();
  const mount = mountOf(piece);
  let iMin = Infinity, iMax = -Infinity, jMin = Infinity, jMax = -Infinity;
  for (const c of plan.cells) {
    iMin = Math.min(iMin, c.i);
    iMax = Math.max(iMax, c.i);
    jMin = Math.min(jMin, c.j);
    jMax = Math.max(jMax, c.j);
  }
  const midI = (iMin + iMax) / 2, midJ = (jMin + jMax) / 2;
  const filled = new Set(plan.cells.map((c) => `${c.i},${c.j}`));
  let best: SlotRef | null = null, bestScore = Infinity;
  const consider = (ref: SlotRef, score: number) => {
    if (score >= bestScore || !slotAt(plan, piece, ref).valid) return;
    best = ref;
    bestScore = score;
  };
  if (mount === 'float') {
    const cols = iMax - iMin + 1, rows = jMax - jMin + 1;
    for (let j = jMin - 1; j <= jMax + 1; j++) {
      for (let i = iMin - 1; i <= iMax + 1; i++) {
        if (filled.has(`${i},${j}`)) continue;
        let n = 0;
        for (const s of SIDES) if (filled.has(`${i + (s === 'right' ? 1 : s === 'left' ? -1 : 0)},${j + (s === 'stern' ? 1 : s === 'bow' ? -1 : 0)}`)) n++;
        const wider = i < iMin || i > iMax, longer = j < jMin || j > jMax;
        // Grow the short side; across, keep the raft even about its middle column.
        const grow = (wider ? (cols <= rows ? 1 : 3) : 0) + (longer ? (rows < cols ? 1 : 3) : 0);
        consider({ i, j, side: null }, -4 * n + grow + 0.3 * Math.abs(i - midI) + 0.05 * Math.abs(j - midJ));
      }
    }
  } else if (mount === 'top') {
    for (const c of plan.cells) {
      const x = (c.i - plan.ci) * CELL.size, z = (c.j - plan.cj) * CELL.size;
      const loose = piece === 'net'
        ? cargo.packages.filter((p) => p.held && !p.held.net && Math.abs(p.held.x - x) < CELL.size / 2 && Math.abs(p.held.z - z) < CELL.size / 2).length
        : 0;
      const along = piece === 'mast' ? 0.5 * (c.j - jMin) : piece === 'anchor' ? 0.5 * (jMax - c.j) : 0.2 * Math.abs(c.j - midJ);
      consider({ i: c.i, j: c.j, side: null }, -3 * loose + 0.3 * Math.abs(c.i - midI) + along);
    }
  } else if (mount === 'edge') {
    for (const c of plan.cells) {
      for (const side of SIDES) {
        const rank = side === 'bow' ? 0 : side === 'stern' ? 3 : 1;
        consider({ i: c.i, j: c.j, side }, rank + 0.2 * Math.abs(c.i - midI) + 0.1 * (c.j - jMin));
      }
    }
  }
  return best;
}
