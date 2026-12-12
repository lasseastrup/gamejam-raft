import { describe, expect, it } from 'vitest';
import * as d from './dmath.ts';
import { Rng } from './rng.ts';

// dmath must agree with the engine's Math to within an ulp or two (it is the same algorithm family V8 uses), and
// handle the special values the same way. Bit-exact agreement across engines is what it is for; that part is checked
// by running replays in Node and the browser (npm run smoke).

const rng = new Rng(1234, 'dmath-test');

function close(actual: number, expected: number, ulps = 2): void {
  if (Number.isNaN(expected)) {
    expect(actual).toBeNaN();
    return;
  }
  const tolerance = ulps * Number.EPSILON * Math.max(Math.abs(expected), Number.MIN_VALUE / Number.EPSILON);
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(`expected ${expected}, got ${actual} (off by ${Math.abs(actual - expected)}, allowed ${tolerance})`);
  }
}

function sweep(n: number, lo: number, hi: number): number[] {
  return Array.from({ length: n }, () => rng.range(lo, hi));
}

describe('dmath', () => {
  it('sin and cos match Math across the range the game uses', () => {
    for (const x of [...sweep(4000, -40, 40), ...sweep(500, -1e5, 1e5), ...sweep(200, -1e-6, 1e-6)]) {
      close(d.sin(x), Math.sin(x), 2);
      close(d.cos(x), Math.cos(x), 2);
    }
  });

  it('sin and cos stay accurate near their zeros (the reduction keeps its tail)', () => {
    for (let k = -2000; k <= 2000; k++) {
      const x = (k * Math.PI) / 2;
      // Absolute accuracy near zeros: the true value is tiny, so compare against an absolute bound.
      expect(Math.abs(d.sin(x) - Math.sin(x))).toBeLessThan(1e-15 * Math.max(1, Math.abs(x)));
      expect(Math.abs(d.cos(x) - Math.cos(x))).toBeLessThan(1e-15 * Math.max(1, Math.abs(x)));
    }
  });

  it('atan and atan2 match Math, in every quadrant', () => {
    for (const x of [...sweep(3000, -10, 10), ...sweep(300, -1e8, 1e8), ...sweep(100, -1e-9, 1e-9)]) {
      close(d.atan(x), Math.atan(x), 2);
    }
    for (let i = 0; i < 3000; i++) {
      const y = rng.range(-50, 50);
      const x = rng.range(-50, 50);
      close(d.atan2(y, x), Math.atan2(y, x), 2);
    }
  });

  it('atan2 handles zeros, signs and infinities the way Math.atan2 does', () => {
    const values = [0, -0, 1, -1, 3.5, -3.5, Infinity, -Infinity];
    for (const y of values) {
      for (const x of values) {
        expect(Object.is(d.atan2(y, x), Math.atan2(y, x)) || Math.abs(d.atan2(y, x) - Math.atan2(y, x)) < 1e-15).toBe(true);
      }
    }
    expect(d.atan2(NaN, 1)).toBeNaN();
    expect(d.atan2(1, NaN)).toBeNaN();
  });

  it('asin and acos match Math', () => {
    for (const x of sweep(2000, -1, 1)) {
      expect(Math.abs(d.asin(x) - Math.asin(x))).toBeLessThan(4e-16 * 4);
      expect(Math.abs(d.acos(x) - Math.acos(x))).toBeLessThan(4e-16 * 8);
    }
    expect(d.asin(1.5)).toBeNaN();
    expect(d.acos(-1.5)).toBeNaN();
  });

  it('exp and log match Math, including tiny, huge and subnormal values', () => {
    for (const x of [...sweep(3000, -30, 30), ...sweep(300, -740, 709), ...sweep(100, -1e-10, 1e-10)]) {
      close(d.exp(x), Math.exp(x), 2);
    }
    for (const x of [...sweep(3000, 1e-6, 50), ...sweep(300, 1, 1e300), ...sweep(100, 0.999999, 1.000001), 5e-324, 1e-310]) {
      close(d.log(x), Math.log(x), 2);
    }
    expect(d.exp(710)).toBe(Infinity);
    expect(d.exp(-746)).toBe(0);
    expect(d.exp(0)).toBe(1);
    expect(d.log(1)).toBe(0);
    expect(d.log(0)).toBe(-Infinity);
    expect(d.log(-1)).toBeNaN();
    expect(d.log(Infinity)).toBe(Infinity);
    expect(d.exp(NaN)).toBeNaN();
  });

  it('pow is exact for small integer powers and close otherwise', () => {
    expect(d.pow(3, 4)).toBe(81);
    expect(d.pow(2, -3)).toBe(0.125);
    expect(d.pow(-2, 3)).toBe(-8);
    expect(d.pow(5, 0)).toBe(1);
    for (let i = 0; i < 2000; i++) {
      const x = rng.range(0.01, 20);
      const y = rng.range(-6, 6);
      close(d.pow(x, y), Math.pow(x, y), 64);
    }
  });

  it('wrapAngle lands in (-pi, pi]', () => {
    for (const a of sweep(2000, -100, 100)) {
      const w = d.wrapAngle(a);
      expect(w).toBeGreaterThan(-Math.PI);
      expect(w).toBeLessThanOrEqual(Math.PI);
      expect(Math.abs(Math.sin(w) - Math.sin(a))).toBeLessThan(1e-12);
    }
    expect(d.wrapAngle(-Math.PI)).toBe(Math.PI);
  });

  it('gives the same bits every time (no hidden state)', () => {
    const xs = sweep(200, -10, 10);
    const first = xs.map((x) => [d.sin(x), d.cos(x), d.atan2(x, 1.3), d.exp(x), d.log(Math.abs(x) + 1)]);
    const second = xs.map((x) => [d.sin(x), d.cos(x), d.atan2(x, 1.3), d.exp(x), d.log(Math.abs(x) + 1)]);
    expect(second).toEqual(first);
  });
});
