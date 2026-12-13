// What a run comes to (docs/GAME-DESIGN.md §7): its summary, the stamps it pays (a pure function of the summary, so
// the page and the tools count the same) and the unlocks stamps buy, which a run takes as SimOptions.unlocks.
import { STAMPS, UNLOCKS } from '../rules/post.ts';
import type { Section } from './map.ts';

export interface DeliveryLine {
  contract: number;
  kind: string;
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
  failed: { contract: number; kind: string; recipient: string; why: string }[];
  undelivered: number;
  /** Coins paid by deliveries, found on the way (crates, otters' fares, races won), left at the end, and spent (shops, the trader, tolls). */
  pay: number;
  found: number;
  coins: number;
  spent: number;
  basketThrows: number;
  /** Stranded otters given a lift and paid (sim/encounters). */
  otters: number;
  boons: string[];
  /** The river as a strip: its sections, its docks (and what was delivered to each), and where the raft ended. */
  strip: { sections: Section[]; docks: { s: number; kind: string; side: number; recipient: string | null; delivered: number }[]; end: number };
  stamps: StampTally;
}

export interface StampTally {
  total: number;
  lines: { what: string; count: number; stamps: number }[];
}

/**
 * The stamps a run pays: 1 per delivery, +1 per basket throw, +1 per otter given a lift, +2 per stretch passed, +5 for
 * reaching the harbour.
 */
export function stampsFor(run: Pick<RunSummary, 'deliveries' | 'basketThrows' | 'stretchesPassed' | 'reachedHarbour'> & { otters?: number }): StampTally {
  const otters = run.otters ?? 0;
  const lines = [
    { what: 'deliveries', count: run.deliveries.length, stamps: run.deliveries.length * STAMPS.delivery },
    { what: 'basket throws', count: run.basketThrows, stamps: run.basketThrows * STAMPS.basket },
    { what: 'otters given a lift', count: otters, stamps: otters * STAMPS.otter },
    { what: 'stretches passed', count: run.stretchesPassed, stamps: run.stretchesPassed * STAMPS.stretch },
    { what: 'reached the harbour', count: run.reachedHarbour ? 1 : 0, stamps: run.reachedHarbour ? STAMPS.harbour : 0 },
  ];
  return { total: lines.reduce((sum, l) => sum + l.stamps, 0), lines };
}

/** The known unlocks among `ids`, as a set (unknown ones are dropped, so an old save cannot break a run). */
export function unlockSet(ids: readonly string[] | undefined): Set<string> {
  const known = new Set(UNLOCKS.map((u) => u.id));
  return new Set((ids ?? []).filter((id) => known.has(id)));
}
