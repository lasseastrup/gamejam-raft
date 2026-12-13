// The rumble: how big each beat's is, that a gamepad gets it while in hand and a phone while touched, that a weaker
// one never cuts a stronger short, and that Settings' Vibration turns it all off.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Haptics, RUMBLES, rumbleFor } from './haptics.ts';

interface Effect {
  duration: number;
  strongMagnitude: number;
  weakMagnitude: number;
}

/** A navigator with one standard pad that records its rumbles, and a vibrate that records its buzzes. */
function fakeDevices(): { effects: Effect[]; buzzes: number[] } {
  const effects: Effect[] = [], buzzes: number[] = [];
  const pad = {
    connected: true, buttons: [], axes: [],
    vibrationActuator: { playEffect: (_type: string, p: Effect) => (effects.push(p), Promise.resolve('complete')) },
  };
  vi.stubGlobal('navigator', { getGamepads: () => [pad], vibrate: (ms: number) => (buzzes.push(ms), true) });
  return { effects, buzzes };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the rumble', () => {
  it('grows with the knock, and a small one is not felt', () => {
    expect(rumbleFor({ kind: 'hit', size: RUMBLES.hit.from - 0.01 })).toBeNull();
    const least = rumbleFor({ kind: 'hit', size: RUMBLES.hit.from })!, most = rumbleFor({ kind: 'hit', size: 1 })!;
    const mid = rumbleFor({ kind: 'hit', size: (1 + RUMBLES.hit.from) / 2 })!;
    expect(least.ms).toBe(RUMBLES.hit.least.ms);
    expect(most.ms).toBe(RUMBLES.hit.most.ms);
    expect(mid.ms).toBeGreaterThan(least.ms);
    expect(mid.ms).toBeLessThan(most.ms);
    expect(mid.strong).toBeGreaterThan(least.strong);
    // A break outweighs the biggest knock but a sinking outlasts everything; a catch and a postmark only tap.
    expect(rumbleFor({ kind: 'sunk' })!.ms).toBeGreaterThan(rumbleFor({ kind: 'break' })!.ms);
    expect(rumbleFor({ kind: 'basket' })!.strong).toBe(0);
    expect(rumbleFor({ kind: 'postmark' })!.ms).toBeLessThan(least.ms);
  });

  it('rumbles the gamepad in hand and buzzes the phone being touched, nothing else', () => {
    const { effects, buzzes } = fakeDevices();
    const h = new Haptics();
    h.play({ kind: 'break' }, 'gamepad', 1000);
    expect(effects).toHaveLength(1);
    expect(effects[0].duration).toBe(RUMBLES.break.ms);
    h.play({ kind: 'break' }, 'touch', 2000);
    expect(buzzes).toEqual([RUMBLES.break.ms]);
    h.play({ kind: 'break' }, 'keyboard', 3000);
    h.play({ kind: 'break' }, 'mouse', 4000);
    expect(effects).toHaveLength(1);
    expect(buzzes).toHaveLength(1);
  });

  it('never lets a weaker rumble cut a stronger one short, but a stronger one comes through', () => {
    const { effects } = fakeDevices();
    const h = new Haptics();
    h.play({ kind: 'hit', size: 1 }, 'gamepad', 1000);
    h.play({ kind: 'basket' }, 'gamepad', 1040);
    h.play({ kind: 'hit', size: 0.5 }, 'gamepad', 1120);
    expect(effects).toHaveLength(1);
    h.play({ kind: 'break' }, 'gamepad', 1130);
    expect(effects).toHaveLength(2);
    // Once the strong one is over, a small one plays again.
    h.play({ kind: 'basket' }, 'gamepad', 1600);
    expect(effects).toHaveLength(3);
  });

  it('keeps still when Vibration is off, or where the browser has no motors', () => {
    const { effects, buzzes } = fakeDevices();
    const h = new Haptics();
    h.enabled = false;
    h.play({ kind: 'sunk' }, 'gamepad', 1000);
    h.play({ kind: 'sunk' }, 'touch', 2000);
    expect(effects).toHaveLength(0);
    expect(buzzes).toHaveLength(0);
    vi.stubGlobal('navigator', {});
    h.enabled = true;
    expect(() => h.play({ kind: 'sunk' }, 'touch', 3000)).not.toThrow();
    expect(() => h.play({ kind: 'sunk' }, 'gamepad', 4000)).not.toThrow();
  });
});
