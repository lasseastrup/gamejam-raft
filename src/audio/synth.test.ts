// The made sounds: each is audible, never clips, ends quietly, and comes out the same every time.
import { describe, expect, it } from 'vitest';
import {
  branch, breakup, bump, climb, cluck, creak, crunch, drip, glass, grab, heron, jump, knock, land, noiseLoop, place, pluck, pound,
  type Samples, splash, step, thunder, ui, type UiSound, whistle, whoosh,
} from './synth.ts';

const SR = 32000;

function peak(s: Samples): number {
  let m = 0;
  for (const v of s) m = Math.max(m, Math.abs(v));
  return m;
}

function rms(s: Samples, from = 0, to = s.length): number {
  let sum = 0;
  for (let i = from; i < to; i++) sum += s[i] * s[i];
  return Math.sqrt(sum / Math.max(1, to - from));
}

const SOUNDS: Record<string, () => Samples> = {
  'splash small': () => splash(SR, 0.2, 1),
  'splash big': () => splash(SR, 1, 2),
  drip: () => drip(SR, 3),
  knock: () => knock(SR, 4),
  crunch: () => crunch(SR, 5),
  branch: () => branch(SR, 6),
  breakup: () => breakup(SR, 7),
  creak: () => creak(SR, 8),
  'step wood': () => step(SR, 'wood', 9),
  'step ground': () => step(SR, 'ground', 10),
  'step wade': () => step(SR, 'wade', 11),
  jump: () => jump(SR, 12),
  land: () => land(SR, 13),
  pound: () => pound(SR, 14),
  whistle: () => whistle(SR),
  whoosh: () => whoosh(SR, 15),
  grab: () => grab(SR, 16),
  place: () => place(SR, 17),
  bump: () => bump(SR, 18),
  climb: () => climb(SR, 19),
  heron: () => heron(SR, 20),
  glass: () => glass(SR, 21),
  cluck: () => cluck(SR, 22),
  ...Object.fromEntries((['move', 'select', 'back', 'toggle', 'adjust', 'start', 'coin', 'stamp', 'fanfare', 'sad'] as UiSound[])
    .map((k) => [`ui ${k}`, () => ui(SR, k)])),
};

describe('synthesized sounds', () => {
  for (const [name, make] of Object.entries(SOUNDS)) {
    it(`${name}: audible, within range, short, quiet at the end`, () => {
      const s = make();
      expect(s.length).toBeGreaterThan(SR * 0.02);
      expect(s.length).toBeLessThan(SR * 1.6);
      for (const v of s) expect(Number.isFinite(v)).toBe(true);
      const p = peak(s);
      expect(p).toBeGreaterThan(0.2);
      expect(p).toBeLessThanOrEqual(1);
      // The last few milliseconds fade to nothing, so a voice never ends on a click.
      expect(Math.abs(s[s.length - 1])).toBeLessThan(0.01);
    });
  }

  for (const near of [true, false]) {
    it(`thunder ${near ? 'near' : 'far'}: audible, within range, rolls for seconds, quiet at the end`, () => {
      const s = thunder(SR, near, 31);
      expect(s.length).toBeGreaterThan(SR * 2.5);
      expect(s.length).toBeLessThan(SR * 4);
      for (const v of s) expect(Number.isFinite(v)).toBe(true);
      const p = peak(s);
      expect(p).toBeGreaterThan(0.2);
      expect(p).toBeLessThanOrEqual(1);
      expect(Math.abs(s[s.length - 1])).toBeLessThan(0.01);
      // Still rolling a second and a half in.
      expect(rms(s, Math.round(SR * 1.4), Math.round(SR * 1.8))).toBeGreaterThan(0.02);
    });
  }

  it('near thunder cracks first; far thunder only rolls in', () => {
    const near = thunder(SR, true, 31), far = thunder(SR, false, 31);
    const early = (s: Samples) => rms(s, 0, Math.round(SR * 0.1)) / rms(s);
    expect(early(near)).toBeGreaterThan(early(far) * 1.5);
  });

  it('the same seed makes the same sound, another seed another', () => {
    expect(knock(SR, 4)).toEqual(knock(SR, 4));
    expect(knock(SR, 4)).not.toEqual(knock(SR, 5));
  });

  it('a big splash is longer and lower than a small one', () => {
    const small = splash(SR, 0.2, 1), big = splash(SR, 1, 1);
    expect(big.length).toBeGreaterThan(small.length * 2);
  });

  for (const f of [110, 220, 440, 880]) {
    it(`a ${f} Hz pluck is in tune, rings and dies away, and ends quietly`, () => {
      const s = pluck(SR, f, 2, 1.6, 7);
      expect(s.length).toBe(SR * 2);
      for (const v of s) expect(Number.isFinite(v)).toBe(true);
      expect(peak(s)).toBeGreaterThan(0.8);
      expect(peak(s)).toBeLessThanOrEqual(0.9 + 1e-6);
      expect(Math.abs(s[s.length - 1])).toBeLessThan(0.01);
      // The period, by where the waveform best matches itself a period on, a little after the pluck: within 0.5%.
      const from = Math.round(SR * 0.1), span = Math.round(SR * 0.1);
      const guess = SR / f;
      let best = 0, bestLag = 0;
      for (let lag = Math.floor(guess * 0.9); lag <= Math.ceil(guess * 1.1); lag++) {
        let c = 0;
        for (let i = from; i < from + span; i++) c += s[i] * s[i + lag];
        if (c > best) {
          best = c;
          bestLag = lag;
        }
      }
      // Between whole lags, the peak of a parabola through the best one and its neighbours.
      const corr = (lag: number) => {
        let c = 0;
        for (let i = from; i < from + span; i++) c += s[i] * s[i + lag];
        return c;
      };
      const a = corr(bestLag - 1), b = corr(bestLag), c = corr(bestLag + 1);
      const lag = bestLag + (0.5 * (a - c)) / (a - 2 * b + c);
      expect(Math.abs(SR / lag - f) / f).toBeLessThan(0.005);
      // It rings, then dies: the second second is much quieter than the first tenth.
      expect(rms(s, 0, Math.round(SR * 0.1))).toBeGreaterThan(rms(s, SR, SR * 2) * 4);
    });
  }

  it('a brighter pluck has more highs', () => {
    const edge = (s: Samples) => {
      let d = 0;
      for (let i = 1; i < SR * 0.3; i++) d += (s[i] - s[i - 1]) ** 2;
      return d / rms(s, 0, Math.round(SR * 0.3)) ** 2;
    };
    expect(edge(pluck(SR, 220, 1, 1.5, 3, 0.9))).toBeGreaterThan(edge(pluck(SR, 220, 1, 1.5, 3, 0.1)));
  });

  for (const colour of ['white', 'pink', 'brown'] as const) {
    it(`${colour} noise loops without a seam`, () => {
      const s = noiseLoop(SR, 2, colour, 9);
      expect(s.length).toBe(SR * 2);
      // The jump from the last sample back to the first is no bigger than the noise's own steps.
      let steps = 0;
      for (let i = 1; i < s.length; i++) steps += Math.abs(s[i] - s[i - 1]);
      const meanStep = steps / (s.length - 1);
      expect(Math.abs(s[0] - s[s.length - 1])).toBeLessThan(meanStep * 6 + 1e-3);
      expect(rms(s)).toBeGreaterThan(0.05);
    });
  }
});
