import { describe, expect, it } from 'vitest';
import { noteFor } from './toasts.ts';

describe('the HUD notes for the encounters', () => {
  it('says what each encounter did, good news and bad', () => {
    expect(noteFor({ tick: 1, type: 'crate', id: 0, coins: 12, purse: 32 })).toEqual({ text: 'Treasure crate: +12 coins', tone: 'good' });
    expect(noteFor({ tick: 1, type: 'toll', price: 6, paid: 6, coins: 14 })?.text).toBe('Toll bridge: 6 coins');
    expect(noteFor({ tick: 1, type: 'toll', price: 6, paid: 2, coins: 0 })?.text).toContain('2 of 6');
    expect(noteFor({ tick: 1, type: 'otter', what: 'aboard', fare: 9 })?.text).toContain('9 coins at the next landing');
    expect(noteFor({ tick: 1, type: 'otter', what: 'paid', coins: 9 })?.tone).toBe('good');
    expect(noteFor({ tick: 1, type: 'otter', what: 'left', why: 'broken' })?.tone).toBe('bad');
    expect(noteFor({ tick: 1, type: 'otters', what: 'stole', pkg: 3, kind: 'letters' })?.text).toBe('Otters stole a bundle of letters');
    expect(noteFor({ tick: 1, type: 'otters', what: 'stole', pkg: 4, kind: 'perishable', item: 1 })?.text).toBe('Otters stole the honey');
    expect(noteFor({ tick: 1, type: 'otters', what: 'stole', pkg: 5, kind: 'fragile' })?.text).toBe('Otters stole the jam jars');
    expect(noteFor({ tick: 1, type: 'race', landing: 0, winner: 'rival' })?.text).toBe('The rival got to the landing first');
    expect(noteFor({ tick: 1, type: 'raceBonus', landing: -1, coins: 5 })?.text).toBe('Beat the rival to the harbour: +5 coins');
  });

  it('keeps quiet about the rest', () => {
    expect(noteFor({ tick: 1, type: 'race', landing: 0, winner: 'you' })).toBeNull();
    expect(noteFor({ tick: 1, type: 'otters', what: 'gaveUp' })).toBeNull();
    expect(noteFor({ tick: 1, type: 'cargo', what: 'broken' })).toBeNull();
  });
});
