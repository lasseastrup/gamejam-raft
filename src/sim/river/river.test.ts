import { describe, expect, it } from 'vitest';
import { emptySample } from './field.ts';
import { PolylineRiver, type RiverSpec } from './polyline.ts';
import { WAVES } from '../rules/river.ts';
import { findLine } from './lines.ts';
import { forkRiver, SAMPLE_RIVER, sampleRiver, strainerRiver } from './sample.ts';
import { standingWave } from './waves.ts';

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

describe('a boulder in the river', () => {
  // A straight 20 m wide channel running toward -z at 1.5 m/s on average, with and without one boulder in its middle.
  const straight: RiverSpec = {
    name: 'straight', points: [[0, 0], [0, -200]], width: [[0, 20]], depth: [[0, 2]], discharge: 40, slope: 0.004,
    surfaceY: 0,
  };
  const r = 1;
  const rocky = new PolylineRiver({ ...straight, boulders: [{ x: 0, z: -100, r, s: 100, d: 0 }] });
  const open = new PolylineRiver(straight);
  const s = emptySample();
  // The water's speed `along` m downstream of the boulder's centre and `across` m to the right of it (+x here).
  const speed = (river: PolylineRiver, along: number, across: number) => {
    river.sample(across, -100 - along, s);
    return Math.hypot(s.flowX, s.flowZ);
  };

  it('parts the water: it squeezes past faster beside the boulder, stops at it, and idles in its wake', () => {
    const free = speed(open, 0, 0);
    expect(speed(rocky, -20, 0)).toBeCloseTo(free, 1);
    expect(speed(rocky, 0, r * 1.1)).toBeGreaterThan(free * 1.5);
    expect(speed(rocky, 0, 0)).toBe(0);
    expect(speed(rocky, -r * 1.05, 0)).toBeLessThan(free * 0.2);
    expect(speed(rocky, r * 2, 0)).toBeLessThan(free * 0.6);
    expect(speed(rocky, r * 12, 0)).toBeGreaterThan(free * 0.9);
  });

  it('churns the water white beside it', () => {
    rocky.sample(r * 1.2, -100, s);
    const beside = s.turbulence;
    open.sample(r * 1.2, -100, s);
    expect(beside).toBeGreaterThan(s.turbulence + 0.2);
  });
});

describe('a bend', () => {
  // The strainer river turns 1.4 rad to the left over 70 m from s 50: its outside is the right bank (+d). At s 95,
  // well round it and short of the tree, compare the water 5 m either side of the middle.
  const bend = strainerRiver();
  const s = emptySample();
  const at = (d: number) => {
    const c = bend.centre(95);
    bend.sample(c.x - c.tz * d, c.z + c.tx * d, s);
    return { speed: Math.hypot(s.flowX, s.flowZ), y: s.surfaceY, out: s.flowX * -c.tz + s.flowZ * c.tx };
  };

  it('runs faster round its outside than its inside, and banks its surface up against the outside', () => {
    const outside = at(5), inside = at(-5);
    expect(outside.speed).toBeGreaterThan(inside.speed * 1.2);
    expect(outside.y).toBeGreaterThan(inside.y + 0.02);
  });

  it('sets what floats on it toward the outside bank', () => {
    const middle = at(0);
    expect(middle.out).toBeGreaterThan(0.05 * middle.speed);
  });
});

describe('standing waves', () => {
  // A straight 14 m chute running about 5 m/s on average, and the same river wide and slow.
  const chute = new PolylineRiver({
    name: 'chute', points: [[0, 0], [0, -200]], width: [[0, 14]], depth: [[0, 1.6]], discharge: 75, slope: 0.004, surfaceY: 0,
  });
  const slow = new PolylineRiver({
    name: 'slow', points: [[0, 0], [0, -200]], width: [[0, 30]], depth: [[0, 2.5]], discharge: 75, slope: 0.004, surfaceY: 0,
  });
  const s = emptySample();
  const mean = (river: PolylineRiver, at: number) => river.centre(at).y;

  it('stand in fast water, a wavelength of 2πv²/g apart, and not in slow water', () => {
    const v = 75 / ((2 / 3) * 14 * 1.6);
    let crossings = 0, highest = 0, last = 0;
    const first: number[] = [];
    for (let at = 50; at <= 150; at += 0.1) {
      chute.sample(0, -at, s);
      const rise = s.surfaceY - mean(chute, at);
      highest = Math.max(highest, Math.abs(rise));
      if (at > 50 && Math.sign(rise) !== Math.sign(last)) {
        crossings++;
        first.push(at);
      }
      last = rise;
    }
    expect(highest).toBeGreaterThan(0.3);
    expect(highest).toBeLessThanOrEqual(WAVES.height + 1e-9);
    // Two zero crossings a wavelength.
    const wavelength = (2 * (first[first.length - 1] - first[0])) / (first.length - 1);
    expect(wavelength).toBeCloseTo((2 * Math.PI * v * v) / 9.81, 0);
    expect(crossings).toBeGreaterThan(6);
    slow.sample(0, -100, s);
    expect(s.surfaceY).toBeCloseTo(mean(slow, 100), 9);
    expect(s.waveAmp).toBe(0);
  });

  it('report the slope they have, along and across, and flatten toward the banks', () => {
    const h = (x: number, z: number) => chute.sample(x, z, s).surfaceY;
    for (const [x, z] of [[0, -80], [3, -91.3], [-4.5, -104.7], [5.5, -120.2]]) {
      chute.sample(x, z, s);
      const sx = s.slopeX, sz = s.slopeZ;
      expect((h(x + 0.01, z) - h(x - 0.01, z)) / 0.02).toBeCloseTo(sx, 3);
      expect((h(x, z + 0.01) - h(x, z - 0.01)) / 0.02).toBeCloseTo(sz, 3);
    }
    chute.sample(6.9, -100, s);
    expect(Math.abs(s.surfaceY - mean(chute, 100))).toBeLessThan(0.01);
  });

  it('are one formula of amplitude, phase and place across: the one the renderer draws', () => {
    for (const [x, z] of [[0, -80], [3, -91.3], [-4.5, -104.7]]) {
      chute.sample(x, z, s);
      expect(s.surfaceY - mean(chute, s.s)).toBeCloseTo(standingWave(s.waveAmp, s.wavePhase, s.d / s.halfWidth), 9);
    }
  });
});

describe('a fork', () => {
  const river = forkRiver();
  const s = emptySample();
  const isle = { d: 0, half: 0 };
  // The point (s, d) of the fork river, which runs straight down -z from (0, 20).
  const at = (along: number, d: number) => river.sample(d, 20 - along, s);

  it('stands an island between its channels, as wide as the fork says', () => {
    expect(river.forks).toHaveLength(1);
    const f = river.forks[0];
    expect(f.head).toBe(85);
    expect(f.tail).toBe(235);
    river.island(160, isle);
    expect(isle.half).toBeCloseTo(6, 6);
    expect(isle.d).toBeCloseTo(-3, 6);
    expect(river.halfWidth(160)).toBeCloseTo(15 + 6, 1);
    at(160, -3);
    expect(s.inChannel).toBe(false);
    expect(s.groundY).toBeGreaterThan(s.surfaceY + 1);
    river.island(60, isle);
    expect(isle.half).toBe(0);
  });

  it('parts the discharge: each channel carries its share, the narrow one fast', () => {
    const carried = (from: number, to: number) => {
      let q = 0;
      const n = 200, dw = (to - from) / n;
      for (let k = 0; k < n; k++) {
        at(160, from + (k + 0.5) * dw);
        q += Math.hypot(s.flowX, s.flowZ) * s.depth * dw;
      }
      return q;
    };
    // At 160 m the island spans -9 to 3: the left channel -21 to -9, the right 3 to 21.
    expect(carried(-21, -9) / (0.45 * 80)).toBeCloseTo(1, 1);
    expect(carried(3, 21) / (0.55 * 80)).toBeCloseTo(1, 1);
    at(160, -15);
    const fast = Math.hypot(s.flowX, s.flowZ), white = s.turbulence;
    at(160, 12);
    expect(fast).toBeGreaterThan(1.7 * Math.hypot(s.flowX, s.flowZ));
    expect(white).toBeGreaterThan(s.turbulence);
  });

  it('turns its water outward round the island\'s head and back in round its tail', () => {
    // Right of downstream here is +x.
    at(100, -15);
    expect(s.flowX).toBeLessThan(0);
    at(100, 12);
    expect(s.flowX).toBeGreaterThan(0);
    at(220, -15);
    expect(s.flowX).toBeGreaterThan(0);
  });

  it('gives a raft\'s line a channel to take, never the island', () => {
    const line = findLine(river, { from: 40, d: -3, to: 240, clearance: 1.9, maxSlope: 0.3 });
    expect(line.clear).toBe(true);
    for (let k = 0; k < line.s.length; k++) {
      river.island(line.s[k], isle);
      if (isle.half > 0) expect(Math.abs(line.d[k] - isle.d)).toBeGreaterThan(isle.half + 1.9 - 0.3);
    }
  });
});
