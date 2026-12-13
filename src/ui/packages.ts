// What the run's screens are to say of a package (docs/GAME-DESIGN.md §6): what it is as its contract names it (a
// stove, fish, chickens), what to mind about it, and for those that run against time what they are worth now and how
// far they have left. Kept in one place so that the boards (board.ts), the ledger (screens.ts) and the summary
// (summary.ts) say it the same way.
import type { Contract } from '../sim/post/contracts.ts';
import { ITEMS, LIVE, type PackageKind } from '../sim/rules/cargo.ts';

const NOTES: Record<PackageKind, string> = {
  letters: 'ruined if wet',
  parcel: 'floats if dropped',
  fragile: 'breaks on a hard knock',
  heavy: 'sinks, and will not throw: tie up and heave it onto the dock',
  perishable: 'pays a fifth less every minute',
  live: 'a knock lets the chickens out',
};

/** What it is, for the head of a row: "Letters", "A stove", "Fish", "Chickens". */
export function packageName(kind: string, item = 0): string {
  const name = ITEMS[kind as PackageKind]?.[item] ?? kind;
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** What to mind about it; an express one says when it is due first. */
export function packageNote(c: Pick<Contract, 'kind' | 'express'>): string {
  const note = NOTES[c.kind] ?? '';
  return c.express ? `express: before the next landing · ${note}` : note;
}

/** What it pays now, for the right of a row: once a perishable is worth less than its pay, the pay struck through. */
export function payHtml(c: Pick<Contract, 'pay' | 'worth'>): string {
  return c.worth < c.pay ? `<s>${c.pay}¢</s> ${c.worth}¢` : `${c.worth}¢`;
}

/**
 * For the ledger, beside the metres to a contract's dock: what a perishable is worth now, and how far an express one
 * has left before it is late (from the raft at `raftS` m along the river). Empty for the rest.
 */
export function underWay(c: Pick<Contract, 'kind' | 'worth' | 'express' | 'due'>, raftS: number): string {
  const parts: string[] = [];
  if (c.kind === 'perishable') parts.push(`${c.worth}¢`);
  if (c.express && c.due >= 0) {
    const left = Math.round(c.due - raftS);
    // Short, as the ledger's corner is narrow: the recipient's name gives way to it.
    parts.push(left > 0 ? `due in ${left}\u00a0m` : 'late');
  }
  return parts.join(' · ');
}

/**
 * How a delivery arrived, for the summary: nothing when whole, "80 % whole" when not, and for a crate of chickens how
 * many of them were in it (its condition is that share).
 */
export function arrivedNote(kind: string, condition: number): string {
  if (condition >= 1) return '';
  return kind === 'live' ? `${Math.round(condition * LIVE.chickens)} of ${LIVE.chickens} chickens` : `${Math.round(condition * 100)} % whole`;
}
