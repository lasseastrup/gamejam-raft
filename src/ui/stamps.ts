// What the player keeps between runs (docs/GAME-DESIGN.md §7): stamps, the unlocks bought with them, runs played and
// the best ones, in localStorage. The sim never sees this: a run takes the unlocks as SimOptions.unlocks, and its
// summary says what stamps it paid (sim/post/stamps.ts). A small module on purpose, for the menus to build on.
import { UNLOCKS } from '../sim/rules/post.ts';
import type { RunSummary } from '../sim/post/stamps.ts';

export interface Progress {
  /** Format of what is stored, for reading old saves. */
  version: 1;
  /** Stamps to spend, and every stamp ever earned. */
  stamps: number;
  earned: number;
  /** Unlock ids bought (rules/post.ts UNLOCKS), in the order bought. */
  unlocks: string[];
  runs: number;
  /** The furthest down a river (m) and the most coins one run's deliveries paid. */
  bestDistance: number;
  bestHaul: number;
}

/** Where progress is kept: localStorage on the page, anything with the same two methods in tests. */
export interface ProgressStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const KEY = 'rapid-post.progress';

export function freshProgress(): Progress {
  return { version: 1, stamps: 0, earned: 0, unlocks: [], runs: 0, bestDistance: 0, bestHaul: 0 };
}

/** The page's store, or none where storage is off (a private window may refuse it): progress then lasts a visit. */
export function pageStore(): ProgressStore | null {
  try {
    const s = globalThis.localStorage;
    s.setItem(`${KEY}.probe`, '1');
    return s;
  } catch {
    return null;
  }
}

/** Reads progress; a missing, broken or unknown save starts afresh rather than failing the page. */
export function loadProgress(store: ProgressStore | null = pageStore()): Progress {
  const fresh = freshProgress();
  let raw: string | null = null;
  try {
    raw = store?.getItem(KEY) ?? null;
  } catch {
    return fresh;
  }
  if (!raw) return fresh;
  try {
    const data = JSON.parse(raw) as Partial<Progress>;
    const known = new Set(UNLOCKS.map((u) => u.id));
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
    return {
      version: 1,
      stamps: num(data.stamps),
      earned: num(data.earned),
      unlocks: Array.isArray(data.unlocks) ? data.unlocks.filter((id): id is string => typeof id === 'string' && known.has(id)) : [],
      runs: num(data.runs),
      bestDistance: num(data.bestDistance),
      bestHaul: num(data.bestHaul),
    };
  } catch {
    return fresh;
  }
}

export function saveProgress(progress: Progress, store: ProgressStore | null = pageStore()): void {
  try {
    store?.setItem(KEY, JSON.stringify(progress));
  } catch {
    // Full or refused: the run still counted for this visit.
  }
}

/** Banks a finished run: its stamps, and the bests. Returns the new progress (the old one is left as it was). */
export function recordRun(progress: Progress, run: Pick<RunSummary, 'stamps' | 'distance' | 'pay'>): Progress {
  return {
    ...progress,
    stamps: progress.stamps + run.stamps.total,
    earned: progress.earned + run.stamps.total,
    runs: progress.runs + 1,
    bestDistance: Math.max(progress.bestDistance, Math.floor(run.distance)),
    bestHaul: Math.max(progress.bestHaul, run.pay),
  };
}

/** The unlocks not bought yet, cheapest first, and whether each can be bought now. */
export function unlockOffers(progress: Progress): { id: string; name: string; line: string; cost: number; affordable: boolean }[] {
  return UNLOCKS.filter((u) => !progress.unlocks.includes(u.id))
    .map((u) => ({ id: u.id, name: u.name, line: u.line, cost: u.cost, affordable: u.cost <= progress.stamps }))
    .sort((a, b) => a.cost - b.cost);
}

/** Buys unlock `id` if it is known, not owned and affordable; returns the new progress, or null if it cannot. */
export function buyUnlock(progress: Progress, id: string): Progress | null {
  const u = UNLOCKS.find((x) => x.id === id);
  if (!u || progress.unlocks.includes(id) || progress.stamps < u.cost) return null;
  return { ...progress, stamps: progress.stamps - u.cost, unlocks: [...progress.unlocks, id] };
}
