// Contracts (docs/GAME-DESIGN.md §6): a package for a named bear at a dock downstream, offered on the post office's
// board and each landing's. Who lives at which dock, what each board offers and where a taken contract's package
// goes on the deck are all drawn from the run's seed (each board from its own stream, so what the bear picks on one
// never changes what the next offers).
import type { Rng } from '../core/rng.ts';
import type { Cargo } from '../cargo/cargo.ts';
import type { Raft } from '../raft/raft.ts';
import { PACKAGES, type PackageKind } from '../rules/cargo.ts';
import { CONTRACT_KINDS, CONTRACTS, RECIPIENTS } from '../rules/post.ts';
import { CELL } from '../rules/raft.ts';
import type { Dock } from '../river/field.ts';

export type ContractState = 'offered' | 'taken' | 'delivered' | 'failed';

export interface Contract {
  id: number;
  kind: PackageKind;
  /** The recipient's dock: its id in the river's docks. */
  dock: number;
  recipient: string;
  /** Coins at full condition, landed on the dock (a basket pays DELIVERY.basket times this). */
  pay: number;
  /** The board it was offered on: 0 for the post office's, 1 + k for landing k's. */
  board: number;
  state: ContractState;
  /** The package's id in the cargo once taken; -1 before. */
  pkg: number;
  /** Once delivered: into the basket or onto the dock, the package's condition then and the coins paid. */
  how: 'basket' | 'dock' | null;
  condition: number;
  paid: number;
  /** Once failed: why (lost, broken, ruined). */
  why: string | null;
  /** The tick it was delivered or failed. */
  tick: number;
}

/** Whether packages can be addressed to this dock: a stretch's docks and the harbour's pier (the trading posts sell). */
export function takesPost(dock: Dock): boolean {
  return dock.kind === 'dock' || dock.kind === 'harbour';
}

/** A name for each dock that takes post, by dock id (null for the others): a shuffle of RECIPIENTS. */
export function recipients(rng: Rng, docks: readonly Dock[]): (string | null)[] {
  const names = rng.shuffle(RECIPIENTS.slice());
  let k = 0;
  return docks.map((d) => (takesPost(d) ? names[k++ % names.length] : null));
}

/**
 * `count` contracts for docks that take post beyond `fromS` (m along the river), from the board `board` (0 the post
 * office's, 1 + k landing k's), which stands before stretch `fromStretch`. Ids count on from `nextId`.
 */
export function offerContracts(
  rng: Rng, docks: readonly Dock[], names: readonly (string | null)[], fromS: number, fromStretch: number,
  stretches: number, count: number, board: number, nextId: number,
): Contract[] {
  const open = docks.filter((d) => takesPost(d) && d.s > fromS);
  const out: Contract[] = [];
  if (open.length === 0) return out;
  const total = CONTRACT_KINDS.reduce((sum, [, w]) => sum + w, 0);
  for (let i = 0; i < count; i++) {
    const dock = open[rng.int(0, open.length)];
    let pick = rng.range(0, total);
    let kind: PackageKind = CONTRACT_KINDS[0][0];
    for (const [k, w] of CONTRACT_KINDS) {
      if (pick < w) {
        kind = k;
        break;
      }
      pick -= w;
    }
    const stretch = dock.kind === 'harbour' ? stretches : dock.stretch;
    const ahead = Math.max(0, stretch - fromStretch);
    out.push({
      id: nextId + i, kind, dock: dock.id, recipient: names[dock.id] ?? 'the harbour master',
      pay: Math.round(PACKAGES[kind].pay * (1 + CONTRACTS.farther * ahead)), board, state: 'offered', pkg: -1,
      how: null, condition: 1, paid: 0, why: null, tick: -1,
    });
  }
  return out;
}

/**
 * Where a taken contract's package goes on the deck (raft frame): the middle of a free cell, bow first and middle
 * first, under a net where one has room, never the tiller's cell, a mast's or an anchor's, nor within 0.9 m of the
 * bear (`bear`, raft frame). Null if the deck is full.
 */
export function deckSpot(raft: Raft, cargo: Cargo, bear: { x: number; z: number } | null, holds: number): { x: number; z: number; net: boolean } | null {
  const plan = raft.plan();
  const tiller = plan.tiller;
  const cells = raft.hull.cells.slice().sort((a, b) => a.j - b.j || Math.abs(a.x) - Math.abs(b.x) || a.x - b.x);
  let best: { x: number; z: number; net: boolean } | null = null;
  // A mast's or an anchor's cell is a station the bear works: kept clear, as the tiller's is.
  const stations = raft.fittings.filter((f) => f.kind === 'mast' || f.kind === 'anchor');
  for (const c of cells) {
    if (tiller && c.i === tiller.i && c.j === tiller.j) continue;
    if (stations.some((f) => f.i === c.i && f.j === c.j)) continue;
    if (bear && (c.x - bear.x) * (c.x - bear.x) + (c.z - bear.z) * (c.z - bear.z) < 0.81) continue;
    const slot = raft.slot(c.i, c.j);
    const net = raft.nets.includes(slot) && raft.nettedOn(slot).length < holds;
    // A cell with a package already on its deck (held anywhere within it) is taken, unless its net has room.
    const busy = cargo.packages.some((p) => p.held && !p.held.net && Math.abs(p.held.x - c.x) < CELL.size / 2 && Math.abs(p.held.z - c.z) < CELL.size / 2);
    if (busy || (raft.nets.includes(slot) && !net)) continue;
    if (net) return { x: c.x, z: c.z, net: true };
    if (!best) best = { x: c.x, z: c.z, net: false };
  }
  return best;
}
