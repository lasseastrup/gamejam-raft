import { describe, expect, it } from 'vitest';
import { BTN, decode, encode, held, quantize, sameInput } from './input.ts';
import { Player, Recorder } from './replay.ts';

describe('InputFrame', () => {
  it('quantises to what a replay can store, and is stable under a second quantise', () => {
    const q = quantize({ mx: 0.123456, my: -0.987654, buttons: BTN.JUMP | 64, aim: 0.5 });
    expect(q.buttons).toBe(BTN.JUMP);
    expect(quantize(q)).toEqual(q);
    expect(decode(encode(q))).toEqual(q);
  });

  it('quantises any stick, past the circle or not, to a frame that quantises to itself', () => {
    // (-0.385, -1) once rounded to (-46, -119)/127, a hair past the circle, which quantised again to (-46, -118).
    const sticks: [number, number][] = [[-0.385, -1], [1, 1], [0.7071, 0.7071], [-1, 0.2]];
    for (let k = 0; k < 400; k++) sticks.push([Math.cos(k * 0.157) * (0.9 + (k % 7) * 0.05), Math.sin(k * 0.157) * (0.9 + (k % 5) * 0.06)]);
    for (const [mx, my] of sticks) {
      const q = quantize({ mx, my, buttons: 0, aim: 0 });
      expect(quantize(q)).toEqual(q);
      expect(decode(encode(q))).toEqual(q);
      expect(q.mx * q.mx + q.my * q.my).toBeLessThanOrEqual(1);
    }
  });

  it('keeps the stick inside the unit circle and cleans NaN', () => {
    const q = quantize({ mx: 1, my: 1, buttons: 0, aim: 2 });
    expect(Math.hypot(q.mx, q.my)).toBeLessThanOrEqual(1.01);
    expect(q.aim).toBe(1);
    expect(quantize({ mx: NaN, my: 0, buttons: 0, aim: NaN })).toEqual({ mx: 0, my: 0, buttons: 0, aim: 0 });
  });

  it('reads buttons', () => {
    const input = { mx: 0, my: 0, buttons: BTN.GRAB | BTN.THROW, aim: 0 };
    expect(held(input, BTN.GRAB)).toBe(true);
    expect(held(input, BTN.JUMP)).toBe(false);
    expect(sameInput(input, { ...input })).toBe(true);
  });
});

describe('replay', () => {
  it('plays back exactly the quantised inputs it recorded, compressed into runs', () => {
    const rec = new Recorder(42, 'drift');
    const inputs = [
      ...Array.from({ length: 30 }, () => ({ mx: 0, my: 1, buttons: 0, aim: 0 })),
      ...Array.from({ length: 5 }, (_, i) => ({ mx: i / 5, my: 0.3, buttons: BTN.JUMP, aim: 0 })),
      ...Array.from({ length: 20 }, () => ({ mx: -0.5, my: -0.5, buttons: 0, aim: 0.25 })),
    ];
    for (const input of inputs) rec.push(input);
    const replay = rec.replay();
    expect(replay.ticks).toBe(inputs.length);
    expect(replay.inputs.length).toBe(7);
    const player = new Player(JSON.parse(JSON.stringify(replay)));
    for (const input of inputs) expect(player.next()).toEqual(quantize(input));
    expect(player.next()).toEqual({ mx: 0, my: 0, buttons: 0, aim: 0 });
  });

  it('marks a run tuned once its rules differ from the code, and keeps the mark if they are put back', () => {
    const plain = new Recorder(1, 'run');
    plain.tune({});
    expect(plain.isTuned).toBe(false);
    expect(plain.replay().tuned).toBeUndefined();
    const tuned = new Recorder(1, 'run');
    tuned.tune({ 'BEAR.runSpeed': 5 });
    tuned.tune({});
    expect(tuned.isTuned).toBe(true);
    expect(JSON.parse(JSON.stringify(tuned.replay())).tuned).toEqual({ 'BEAR.runSpeed': 5 });
  });
});
