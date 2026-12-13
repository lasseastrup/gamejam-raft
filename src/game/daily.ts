// The day's river (docs/GAME-DESIGN.md §7): one seed for everyone on the same local date, made from that date by a
// fixed hash, so a river can be shared by the day it fell on ("today's"). The page reads the clock here; the sim
// never does: it is handed the seed like any other. The save keeps the best on each of the last few days' rivers
// (game/save.ts recordDaily).

/** The largest river number (seeds are 32-bit, and the title's field takes nine digits: ten would overflow). */
export const MAX_SEED = 999999999;

/** The local date as YYYY-MM-DD: the player's own day, not UTC's. */
export function localDate(now: Date = new Date()): string {
  const y = now.getFullYear(), m = now.getMonth() + 1, d = now.getDate();
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * The river number for `date` (YYYY-MM-DD): FNV-1a over its characters, then a murmur finaliser so neighbouring days
 * land far apart, into the numbers the title takes (1 to MAX_SEED). Only Math.imul and shifts, which every engine
 * computes alike, so every browser gives the same river; changing it changes every day's river, so tests pin it.
 */
export function dailySeed(date: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < date.length; i++) {
    h ^= date.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return 1 + ((h >>> 0) % MAX_SEED);
}

/** Today's river: its date and seed. */
export function today(now: Date = new Date()): { date: string; seed: number } {
  const date = localDate(now);
  return { date, seed: dailySeed(date) };
}

/**
 * Whose river `seed` is: today's, or yesterday's (a run begun before midnight that ends after it), as that day's date
 * and the name the end card gives it; null for any other river. A typed number counts as much as the title's button.
 */
export function dayOf(seed: number, now: Date = new Date()): { date: string; name: string } | null {
  const date = localDate(now);
  if (dailySeed(date) === seed) return { date, name: 'Today\'s river' };
  // Noon the day before is still the day before whatever the clocks did overnight (a summer-time change).
  const before = localDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12));
  if (dailySeed(before) === seed) return { date: before, name: 'Yesterday\'s river' };
  return null;
}
