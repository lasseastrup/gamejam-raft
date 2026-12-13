import { describe, expect, it } from 'vitest';
import { dailySeed, dayOf, localDate, MAX_SEED, today } from './daily.ts';

/** `days` consecutive local dates from `y-m-d`, at midday (clear of any daylight-saving hour). */
function dates(y: number, m: number, d: number, days: number): string[] {
  return Array.from({ length: days }, (_, i) => localDate(new Date(y, m - 1, d + i, 12)));
}

describe('the day\'s river', () => {
  it('is the same river all day, from a stable hash of the date', () => {
    // Pinned: changing the hash would change every day's river for everyone.
    expect(dailySeed('2026-12-13')).toBe(571629496);
    expect(dailySeed('2027-01-01')).toBe(773858153);
    expect(dailySeed('2026-12-13')).toBe(dailySeed('2026-12-13'));
    // Any hour of the same local day gives the same date, so the same seed.
    const morning = today(new Date(2026, 11, 13, 0, 1)), night = today(new Date(2026, 11, 13, 23, 59));
    expect(morning).toEqual(night);
    expect(morning).toEqual({ date: '2026-12-13', seed: 571629496 });
  });

  it('changes from one day to the next, with no two days alike over ten years', () => {
    const days = dates(2026, 1, 1, 3653);
    const seeds = days.map(dailySeed);
    for (let i = 1; i < seeds.length; i++) expect(seeds[i]).not.toBe(seeds[i - 1]);
    expect(new Set(seeds).size).toBe(seeds.length);
    // Neighbouring days are far apart, not one river number up.
    expect(Math.abs(dailySeed('2026-12-14') - dailySeed('2026-12-13'))).toBeGreaterThan(1000);
  });

  it('is a river number the title takes', () => {
    for (const day of dates(2026, 1, 1, 400)) {
      const seed = dailySeed(day);
      expect(Number.isInteger(seed)).toBe(true);
      expect(seed).toBeGreaterThanOrEqual(1);
      expect(seed).toBeLessThanOrEqual(MAX_SEED);
    }
  });

  it('knows a day\'s river by its number, today\'s or yesterday\'s', () => {
    const now = new Date(2026, 11, 13, 0, 20);
    expect(dayOf(dailySeed('2026-12-13'), now)).toEqual({ date: '2026-12-13', name: 'Today\'s river' });
    // A run begun on the evening's river and ended after midnight still counts for the day it began.
    expect(dayOf(dailySeed('2026-12-12'), now)).toEqual({ date: '2026-12-12', name: 'Yesterday\'s river' });
    expect(dayOf(dailySeed('2026-12-11'), now)).toBeNull();
    expect(dayOf(dailySeed('2026-12-13') + 1, now)).toBeNull();
    // Across a new year, by the calendar.
    expect(dayOf(dailySeed('2026-12-31'), new Date(2027, 0, 1, 0, 5))?.date).toBe('2026-12-31');
  });

  it('reads the local date with its zeros', () => {
    expect(localDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(localDate(new Date(2027, 11, 31, 0, 0))).toBe('2027-12-31');
    // Month ends and leap days roll over by the calendar.
    expect(dates(2028, 2, 28, 3)).toEqual(['2028-02-28', '2028-02-29', '2028-03-01']);
  });
});
