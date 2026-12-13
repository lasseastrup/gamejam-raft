// The music's score: every bar of every section is in key, in its bar and the same every time; the busy section is
// the busiest and the night's the sparest and lowest; the stings rise and fall as they should.
import { describe, expect, it } from 'vitest';
import { BEATS, barOf, hz, SECTIONS, type Section, stingOf, STINGS } from './score.ts';

/** D major's notes, as pitch classes (C is 0). */
const D_MAJOR = new Set([2, 4, 6, 7, 9, 11, 1]);
const ROUNDS = 16;

describe('the score', () => {
  for (const section of SECTIONS) {
    it(`${section}: in key, inside its bar, in range, the same every time`, () => {
      for (let bar = 0; bar < ROUNDS; bar++) {
        const b = barOf(section, bar);
        expect(b).toEqual(barOf(section, bar));
        expect(b.beats).toBe(BEATS);
        expect(b.notes.length).toBeGreaterThan(2);
        let last = -1;
        for (const n of b.notes) {
          expect(n.beat).toBeGreaterThanOrEqual(last);
          last = n.beat;
          expect(n.beat).toBeGreaterThanOrEqual(0);
          expect(n.beat).toBeLessThan(BEATS);
          expect(n.vel).toBeGreaterThan(0);
          expect(n.vel).toBeLessThanOrEqual(1);
          expect(n.len).toBeGreaterThan(0);
          if (n.voice === 'shaker') continue;
          expect(D_MAJOR.has(n.midi % 12)).toBe(true);
          expect(n.midi).toBeGreaterThanOrEqual(33);
          expect(n.midi).toBeLessThanOrEqual(88);
        }
        for (const m of b.pad) expect(D_MAJOR.has(m % 12)).toBe(true);
        // Every bar has its bass on the downbeat.
        expect(b.notes.some((n) => n.voice === 'bass' && n.beat === 0)).toBe(true);
      }
      // A four-bar round: bar k and bar k + 4 are on the same chord.
      for (let bar = 0; bar < 4; bar++) {
        const root = (k: number) => barOf(section, k).notes.find((n) => n.voice === 'bass')!.midi;
        expect(root(bar + 4)).toBe(root(bar));
      }
    });
  }

  const perBar = (section: Section) => {
    let notes = 0;
    for (let bar = 0; bar < ROUNDS; bar++) notes += barOf(section, bar).notes.length;
    return notes / ROUNDS;
  };
  const tune = (section: Section) => {
    const all: number[] = [];
    for (let bar = 0; bar < ROUNDS; bar++) for (const n of barOf(section, bar).notes) if (n.voice === 'melody') all.push(n.midi);
    return all;
  };

  it('the rapids\' section is the busiest, the night\'s the sparest', () => {
    expect(perBar('busy')).toBeGreaterThan(perBar('calm') * 1.5);
    expect(perBar('calm')).toBeGreaterThan(perBar('night'));
  });

  it('the night\'s tune sits an octave under the day\'s, and its pad is darker', () => {
    expect(Math.max(...tune('night'))).toBeLessThan(Math.min(...tune('calm')));
    expect(barOf('night', 0).padCutoff).toBeLessThan(barOf('calm', 0).padCutoff);
  });

  it('only the rapids have the shaker', () => {
    for (const section of SECTIONS) {
      const has = barOf(section, 1).notes.some((n) => n.voice === 'shaker');
      expect(has).toBe(section === 'busy');
    }
  });

  it('the harbour\'s sting rises to a high, long note; the sinking\'s falls', () => {
    for (const kind of STINGS) {
      const b = stingOf(kind);
      expect(b.beats).toBeGreaterThanOrEqual(4);
      for (const n of b.notes) {
        expect(n.beat).toBeLessThan(b.beats);
        expect(n.beat + n.len).toBeLessThanOrEqual(b.beats + 1e-9);
      }
    }
    const line = (kind: 'harbour' | 'sunk') => stingOf(kind).notes.filter((n) => n.voice === 'melody').map((n) => n.midi);
    const up = line('harbour'), down = line('sunk');
    for (let i = 1; i < up.length; i++) expect(up[i]).toBeGreaterThan(up[i - 1]);
    for (let i = 1; i < down.length; i++) expect(down[i]).toBeLessThan(down[i - 1]);
  });

  it('A4 is 440 Hz, and an octave doubles', () => {
    expect(hz(69)).toBeCloseTo(440, 6);
    expect(hz(81) / hz(69)).toBeCloseTo(2, 9);
  });
});
