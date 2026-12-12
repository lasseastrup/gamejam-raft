import { describe, expect, it } from 'vitest';
import { hashString, Rng } from './rng.ts';

describe('Rng', () => {
  it('gives the same numbers for the same seed and stream', () => {
    const a = new Rng(7, 'river');
    const b = new Rng(7, 'river');
    for (let i = 0; i < 100; i++) expect(a.u32()).toBe(b.u32());
  });

  it('gives different numbers for different seeds or streams', () => {
    const seq = (r: Rng) => Array.from({ length: 8 }, () => r.u32());
    expect(seq(new Rng(7, 'river'))).not.toEqual(seq(new Rng(8, 'river')));
    expect(seq(new Rng(7, 'river'))).not.toEqual(seq(new Rng(7, 'cargo')));
  });

  it('keeps streams independent: drawing from one never shifts another', () => {
    const cargoAlone = new Rng(3, 'cargo');
    const expected = Array.from({ length: 10 }, () => cargoAlone.next());
    const river = new Rng(3, 'river');
    for (let i = 0; i < 57; i++) river.next();
    const cargo = new Rng(3, 'cargo');
    expect(Array.from({ length: 10 }, () => cargo.next())).toEqual(expected);
  });

  it('stays in range and spreads evenly', () => {
    const r = new Rng(99);
    const buckets = new Array(10).fill(0);
    for (let i = 0; i < 20000; i++) {
      const x = r.next();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
      buckets[Math.floor(x * 10)]++;
    }
    for (const n of buckets) expect(Math.abs(n - 2000)).toBeLessThan(200);
    for (let i = 0; i < 1000; i++) {
      const k = r.int(3, 9);
      expect(k).toBeGreaterThanOrEqual(3);
      expect(k).toBeLessThan(9);
    }
  });

  it('normal() has about the right mean and spread', () => {
    const r = new Rng(5);
    const xs = Array.from({ length: 20000 }, () => r.normal(10, 2));
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length);
    expect(Math.abs(mean - 10)).toBeLessThan(0.1);
    expect(Math.abs(sd - 2)).toBeLessThan(0.1);
  });

  it('saves and restores its state', () => {
    const r = new Rng(11, 'x');
    r.next();
    const saved = r.state();
    const after = [r.next(), r.next()];
    r.restore(saved);
    expect([r.next(), r.next()]).toEqual(after);
  });

  it('hashString is stable (stream names map to the same seeds forever)', () => {
    expect(hashString('')).toBe(0x811c9dc5);
    expect(hashString('river')).toBe(hashString('river'));
    expect(hashString('river')).not.toBe(hashString('cargo'));
  });
});
