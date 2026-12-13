// What a run comes to (docs/GAME-DESIGN.md §7): its summary, the stamps it pays and the recipients who write back
// (pure functions of the summary, so the page and the tools count the same) and the unlocks stamps buy, which a run
// takes as SimOptions.unlocks.
import { LIVE } from '../rules/cargo.ts';
import { BOON, POSTCARDS, STAMPS, UNLOCKS } from '../rules/post.ts';
import type { Section } from './map.ts';

export interface DeliveryLine {
  contract: number;
  kind: string;
  /** What it was, of its kind's ITEMS (rules/cargo.ts; the first if not given), and whether it went express. */
  item?: number;
  express?: boolean;
  recipient: string;
  how: 'basket' | 'dock';
  /** The package's condition when it arrived, and the coins it paid. */
  condition: number;
  paid: number;
  /** m along the river of the dock. */
  s: number;
}

export interface RunSummary {
  seed: number;
  scenario: string;
  outcome: string | null;
  /** s of game time, and the clock's hour at the end. */
  seconds: number;
  hour: number;
  /** m along the river where the raft ended, the river's length, and where arriving counts. */
  distance: number;
  length: number;
  finish: number;
  stretches: number;
  /** Stretches whose end the raft passed. */
  stretchesPassed: number;
  reachedHarbour: boolean;
  deliveries: DeliveryLine[];
  /** Contracts that failed (the package lost, broken or ruined), and taken ones never delivered. */
  failed: { contract: number; kind: string; item?: number; express?: boolean; recipient: string; why: string }[];
  undelivered: number;
  /** Coins paid by deliveries, found on the way (crates, otters' fares, races won), left at the end, and spent (shops, the trader, tolls). */
  pay: number;
  found: number;
  coins: number;
  spent: number;
  basketThrows: number;
  /** Stranded otters given a lift and paid (sim/encounters). */
  otters: number;
  /** Deliveries made with Postmark held: a stamp more each. */
  postmarks?: number;
  boons: string[];
  /** The river as a strip: its sections, its docks (and what was delivered to each), and where the raft ended. */
  strip: { sections: Section[]; docks: { s: number; kind: string; side: number; recipient: string | null; delivered: number }[]; end: number };
  stamps: StampTally;
  /**
   * The recipients whose story this run moves on, a name for each card earned (postcardsFor), in the order of the
   * deliveries. Which card that is, and its words, are the page's (the save keeps how far each story has got).
   */
  postcards: string[];
}

export interface StampTally {
  total: number;
  lines: { what: string; count: number; stamps: number }[];
}

/**
 * The stamps a run pays: 1 per delivery, +1 per basket throw, +1 per otter given a lift, +2 per stretch passed, +5 for
 * reaching the harbour, and with Postmark +1 per delivery made while it was held (a line only when there were some).
 */
export function stampsFor(
  run: Pick<RunSummary, 'deliveries' | 'basketThrows' | 'stretchesPassed' | 'reachedHarbour' | 'postmarks'> & { otters?: number },
): StampTally {
  const otters = run.otters ?? 0;
  const lines = [
    { what: 'deliveries', count: run.deliveries.length, stamps: run.deliveries.length * STAMPS.delivery },
    { what: 'basket throws', count: run.basketThrows, stamps: run.basketThrows * STAMPS.basket },
    { what: 'otters given a lift', count: otters, stamps: otters * STAMPS.otter },
    { what: 'stretches passed', count: run.stretchesPassed, stamps: run.stretchesPassed * STAMPS.stretch },
    { what: 'reached the harbour', count: run.reachedHarbour ? 1 : 0, stamps: run.reachedHarbour ? STAMPS.harbour : 0 },
  ];
  const marks = run.postmarks ?? 0;
  if (marks > 0) lines.push({ what: 'postmarks', count: marks, stamps: marks * BOON.postmark });
  return { total: lines.reduce((sum, l) => sum + l.stamps, 0), lines };
}

/**
 * The postcards a run earns (POSTCARDS): one for each recipient it delivered a package to whole (at least
 * POSTCARDS.condition, or a crate with POSTCARDS.chickens of its chickens in it), up to POSTCARDS.perRecipient a
 * recipient, in the order the summary lists the deliveries.
 */
export function postcardsFor(run: Pick<RunSummary, 'deliveries'>): string[] {
  const out: string[] = [];
  const count = new Map<string, number>();
  for (const d of run.deliveries) {
    // A crate's condition is the share of its chickens still in it (post.ts shareOf).
    const whole = d.kind === 'live' ? POSTCARDS.chickens / LIVE.chickens : POSTCARDS.condition;
    if (d.condition < whole) continue;
    const n = count.get(d.recipient) ?? 0;
    if (n >= POSTCARDS.perRecipient) continue;
    count.set(d.recipient, n + 1);
    out.push(d.recipient);
  }
  return out;
}

/** The known unlocks among `ids`, as a set (unknown ones are dropped, so an old save cannot break a run). */
export function unlockSet(ids: readonly string[] | undefined): Set<string> {
  const known = new Set(UNLOCKS.map((u) => u.id));
  return new Set((ids ?? []).filter((id) => known.has(id)));
}
