// Getting about the deck, for bots: a fine grid over the raft's cells, kept in from the edges so the bear does not
// teeter off, with the packages aboard as obstacles, searched breadth first. A person walks round a crate in the way;
// a bot walking straight at a package behind another pushes against it for ever.
import type { Observation } from '../observe.ts';
import { CELL } from '../rules/raft.ts';

/**
 * The grid's spacing (m); how far its points stay in from the deck's edge, and from a package's middle; and how far a
 * waypoint may be along the route while the way there stays clear.
 */
const DECK = { step: 0.25, inset: 0.3, clear: 0.55, ahead: 8 } as const;

export interface Spot {
  x: number;
  z: number;
}

/** The deck as walkable points, for one tick's observation. */
export class DeckMap {
  readonly x0: number;
  readonly z0: number;
  readonly cols: number;
  readonly rows: number;
  /** 1 where the bear may stand: on the deck, in from its edge, clear of packages. */
  readonly free: Uint8Array;
  /** 1 where the point is on the deck and in from its edge, packages or not. */
  readonly deck: Uint8Array;
  private readonly cells: readonly Spot[];

  /** Packages aboard with an id in `through` are not in the way (the one being fetched, say). */
  constructor(obs: Observation, through: readonly number[] = []) {
    this.cells = obs.post.deck.cells;
    const half = CELL.size / 2;
    let xMin = Infinity, xMax = -Infinity, zMin = Infinity, zMax = -Infinity;
    for (const c of this.cells) {
      xMin = Math.min(xMin, c.x - half);
      xMax = Math.max(xMax, c.x + half);
      zMin = Math.min(zMin, c.z - half);
      zMax = Math.max(zMax, c.z + half);
    }
    if (!this.cells.length) xMin = xMax = zMin = zMax = 0;
    this.x0 = xMin;
    this.z0 = zMin;
    this.cols = Math.max(1, Math.round((xMax - xMin) / DECK.step) + 1);
    this.rows = Math.max(1, Math.round((zMax - zMin) / DECK.step) + 1);
    this.free = new Uint8Array(this.cols * this.rows);
    this.deck = new Uint8Array(this.cols * this.rows);
    const blocks = obs.cargo.filter((p) => p.where === 'aboard' && p.deck && !through.includes(p.id)).map((p) => p.deck!);
    const r = DECK.inset, k = Math.SQRT1_2 * DECK.inset;
    for (let j = 0; j < this.rows; j++) {
      for (let i = 0; i < this.cols; i++) {
        const x = this.x0 + i * DECK.step, z = this.z0 + j * DECK.step;
        const inside = this.on(x, z) && this.on(x + r, z) && this.on(x - r, z) && this.on(x, z + r) && this.on(x, z - r) &&
          this.on(x + k, z + k) && this.on(x - k, z + k) && this.on(x + k, z - k) && this.on(x - k, z - k);
        if (!inside) continue;
        this.deck[j * this.cols + i] = 1;
        if (!blocks.some((b) => (b.x - x) * (b.x - x) + (b.z - z) * (b.z - z) < DECK.clear * DECK.clear)) this.free[j * this.cols + i] = 1;
      }
    }
  }

  /** Whether (x, z) is on one of the deck's cells. */
  on(x: number, z: number): boolean {
    const half = CELL.size / 2 + 1e-6;
    return this.cells.some((c) => Math.abs(c.x - x) <= half && Math.abs(c.z - z) <= half);
  }

  /** The grid point nearest (x, z), and its place. */
  nearest(x: number, z: number): number {
    const i = Math.max(0, Math.min(this.cols - 1, Math.round((x - this.x0) / DECK.step)));
    const j = Math.max(0, Math.min(this.rows - 1, Math.round((z - this.z0) / DECK.step)));
    return j * this.cols + i;
  }

  spot(n: number): Spot {
    return { x: this.x0 + (n % this.cols) * DECK.step, z: this.z0 + Math.floor(n / this.cols) * DECK.step };
  }

  /** The free point nearest (x, z) (straight-line), or null if the deck has none. */
  freeNearest(x: number, z: number): Spot | null {
    let best = -1, bestD = Infinity;
    for (let n = 0; n < this.free.length; n++) {
      if (!this.free[n]) continue;
      const p = this.spot(n);
      const d = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
      if (d < bestD) {
        bestD = d;
        best = n;
      }
    }
    return best < 0 ? null : this.spot(best);
  }

  /**
   * The way from (x, z) to the nearest free point where `goal` holds, breadth first over the free points (eight ways):
   * the point to walk toward now (the furthest along it that is in clear sight), and the goal point. Null if no free
   * point that meets the goal can be reached. A start inside an obstacle (the bear brushing a package) may leave it.
   */
  route(x: number, z: number, goal: (p: Spot) => boolean): { next: Spot; end: Spot } | null {
    const start = this.nearest(x, z);
    const prev = new Int32Array(this.free.length).fill(-1);
    const queue = [start];
    prev[start] = start;
    let end = -1;
    for (let q = 0; q < queue.length && end < 0; q++) {
      const n = queue[q];
      if (this.free[n] && goal(this.spot(n))) {
        end = n;
        break;
      }
      const i = n % this.cols, j = Math.floor(n / this.cols);
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const a = i + di, b = j + dj;
          if (a < 0 || b < 0 || a >= this.cols || b >= this.rows) continue;
          const m = b * this.cols + a;
          if (prev[m] >= 0 || !this.free[m]) continue;
          // No cutting a corner past an obstacle.
          if (di && dj && (!this.free[j * this.cols + a] || !this.free[b * this.cols + i])) continue;
          prev[m] = n;
          queue.push(m);
        }
      }
    }
    if (end < 0) return null;
    const path: number[] = [];
    for (let n = end; ; n = prev[n]) {
      path.push(n);
      if (n === start) break;
    }
    path.reverse();
    // The furthest point along the way, a few steps at most, with a clear straight walk to it; else the next one.
    let pick = path.length > 1 ? path[1] : path[0];
    for (let k = Math.min(path.length - 1, DECK.ahead); k >= 2; k--) {
      if (this.clearLine(x, z, this.spot(path[k]))) {
        pick = path[k];
        break;
      }
    }
    return { next: this.spot(pick), end: this.spot(end) };
  }

  /** Whether the straight walk from (x, z) to `to` crosses only free points. */
  clearLine(x: number, z: number, to: Spot): boolean {
    const d = Math.sqrt((to.x - x) * (to.x - x) + (to.z - z) * (to.z - z));
    const n = Math.ceil(d / (DECK.step / 2));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      if (!this.free[this.nearest(x + (to.x - x) * t, z + (to.z - z) * t)]) return false;
    }
    return true;
  }
}
