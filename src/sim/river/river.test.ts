import { describe, expect, it } from 'vitest';
import { emptySample } from './field.ts';
import { SAMPLE_RIVER, sampleRiver } from './sample.ts';

const river = sampleRiver();
const s = emptySample();

describe('the sample river', () => {
  it('is a few hundred metres long with an evenly spaced, continuous centreline', () => {
    expect(river.length).toBeGreaterThan(400);
    expect(river.length).toBeLessThan(700);
    const { x, z } = river.points();
    for (let i = 1; i < x.length - 1; i++) {
      const step = Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]);
      expect(step).toBeGreaterThan(0.95);
      expect(step).toBeLessThan(1.05);
    }
  });

  it('flows downstream along the centreline', () => {
    for (let at = 5; at < river.length - 5; at += 10) {
      const c = river.centre(at);
      river.sample(c.x, c.z, s);
      expect(s.inChannel).toBe(true);
      expect(Math.abs(s.s - at)).toBeLessThan(0.6);
      expect(Math.abs(s.d)).toBeLessThan(0.6);
      // The flow points along the tangent.
      const along = (s.flowX * c.tx + s.flowZ * c.tz) / Math.hypot(s.flowX, s.flowZ);
      expect(along).toBeGreaterThan(0.99);
    }
  });

  it('conserves discharge: every cross-section carries the same water', () => {
    for (let at = 10; at < river.length - 10; at += 15) {
      const c = river.centre(at);
      const hw = river.halfWidth(at);
      let q = 0;
      const n = 200;
      const dw = (2 * hw) / n;
      for (let k = 0; k < n; k++) {
        const d = -hw + (k + 0.5) * dw;
        river.sample(c.x - c.tz * d, c.z + c.tx * d, s, s.segment);
        q += Math.hypot(s.flowX, s.flowZ) * s.depth * dw;
      }
      expect(q / SAMPLE_RIVER.discharge).toBeGreaterThan(0.93);
      expect(q / SAMPLE_RIVER.discharge).toBeLessThan(1.07);
    }
  });

  it('runs fastest in the narrows and slowest in the pool', () => {
    const speedAt = (at: number) => {
      const c = river.centre(at);
      river.sample(c.x, c.z, s);
      return Math.hypot(s.flowX, s.flowZ);
    };
    expect(speedAt(320)).toBeGreaterThan(speedAt(190) * 2);
    expect(speedAt(320)).toBeGreaterThan(3);
    expect(speedAt(190)).toBeLessThan(2);
  });

  it('measures sides correctly: right of downstream is positive d, and the banks are dry', () => {
    const at = 60;
    const c = river.centre(at);
    const hw = river.halfWidth(at);
    // Right of the downstream tangent (tx, tz) is (-tz, tx).
    river.sample(c.x - c.tz * (hw * 0.5), c.z + c.tx * (hw * 0.5), s);
    expect(s.d).toBeGreaterThan(0);
    river.sample(c.x - c.tz * (hw + 3), c.z + c.tx * (hw + 3), s);
    expect(s.inChannel).toBe(false);
    expect(s.depth).toBe(0);
    expect(s.groundY).toBeGreaterThan(s.surfaceY);
  });

  it('gives the same answer with and without a segment hint', () => {
    const a = emptySample();
    const b = emptySample();
    for (let at = 5; at < river.length - 5; at += 7) {
      const c = river.centre(at);
      const x = c.x + 3, z = c.z - 2;
      river.sample(x, z, a);
      river.sample(x, z, b, Math.max(0, a.segment - 5));
      expect(b.s).toBe(a.s);
      expect(b.d).toBe(a.d);
    }
  });

  it('finds the point even from a hint that is far off', () => {
    const c = river.centre(400);
    river.sample(c.x, c.z, s, 10);
    expect(Math.abs(s.s - 400)).toBeLessThan(0.6);
  });
});
