// Stamps between runs (docs/GAME-DESIGN.md §7), on the save (game/save.ts): a run's summary pays its stamps in, the
// summary's unlock list spends them, and the next run starts with what they bought (SimOptions.unlocks, through
// Game.reset). The sim never sees the save; it is told the unlocks and reports the stamps (sim/post/stamps.ts).
import type { SaveData, SaveStore } from '../game/save.ts';
import type { RunSummary } from '../sim/post/stamps.ts';
import { UNLOCKS } from '../sim/rules/post.ts';

export interface UnlockOffer {
  id: string;
  name: string;
  line: string;
  cost: number;
  owned: boolean;
  affordable: boolean;
}

/** The unlocks the save holds that the game knows (an old or edited save may name others). */
export function ownedUnlocks(data: SaveData): string[] {
  return data.unlocks.filter((id) => UNLOCKS.some((u) => u.id === id));
}

/** Banks a run that ended: its stamps, and the records (distance, the coins its deliveries paid, the harbour). */
export function bankRun(save: SaveStore, run: RunSummary): boolean {
  const best = save.recordRun({ distance: run.distance, haul: run.pay, finished: run.outcome === 'finished' });
  if (run.stamps.total > 0) {
    save.update((d) => {
      d.stamps += run.stamps.total;
    });
  }
  return best;
}

/** Every unlock, cheapest first: whether it is owned, and whether the stamps would buy it now. */
export function unlockOffers(data: SaveData): UnlockOffer[] {
  const owned = new Set(ownedUnlocks(data));
  return UNLOCKS.map((u) => ({
    id: u.id, name: u.name, line: u.line, cost: u.cost, owned: owned.has(u.id), affordable: !owned.has(u.id) && u.cost <= data.stamps,
  })).sort((a, b) => a.cost - b.cost);
}

/** Buys unlock `id` if it is known, not owned and affordable; false (and nothing spent) otherwise. */
export function buyUnlock(save: SaveStore, id: string): boolean {
  const u = UNLOCKS.find((x) => x.id === id);
  if (!u || save.data.unlocks.includes(id) || save.data.stamps < u.cost) return false;
  save.update((d) => {
    d.stamps -= u.cost;
    d.unlocks.push(id);
  });
  return true;
}
