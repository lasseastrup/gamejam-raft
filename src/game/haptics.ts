// The rumble (docs/LOOK.md §6): a gamepad's motors, or a phone's buzz, on the beats the page feels (src/game/juice.ts):
// a big knock, a cell breaking off, a basket catch, the raft lost, and the tap of a postcard's postmark striking the
// end card. Short and few, and only on the device the player is using: a gamepad rumbles while it is the one in hand,
// a phone buzzes while its screen is. Browsers that have neither (a phone's Safari has no vibrate) simply stay still.
import { firstPad, type InputDevice } from './input.ts';
import type { Beat } from './juice.ts';

/** A rumble: ms long, with the strong (low, heavy) and weak (high, light) motors at 0 to 1. A phone only buzzes its length. */
export interface Rumble {
  ms: number;
  strong: number;
  weak: number;
}

/**
 * Each beat's rumble. A knock rumbles from `hit.from` of the camera's sense of its size (render/camera.ts), from
 * `hit.least` to `hit.most` for the biggest. A rumble is not started within `gap` ms of the last unless it is the
 * stronger, so a pinned raft grinding on a rock buzzes once, not on every scrape.
 */
export const RUMBLES = {
  hit: { from: 0.3, least: { ms: 70, strong: 0.35, weak: 0.25 }, most: { ms: 160, strong: 1, weak: 0.7 } },
  break: { ms: 180, strong: 1, weak: 0.8 },
  basket: { ms: 45, strong: 0, weak: 0.45 },
  sunk: { ms: 500, strong: 0.7, weak: 0.3 },
  postmark: { ms: 35, strong: 0.15, weak: 0.4 },
  gap: 90,
} as const;

/** The rumble for a beat, or null for one too small to feel. */
export function rumbleFor(beat: Beat): Rumble | null {
  switch (beat.kind) {
    case 'hit': {
      const H = RUMBLES.hit;
      if (beat.size < H.from) return null;
      const k = (beat.size - H.from) / (1 - H.from);
      const mix = (a: number, b: number) => a + (b - a) * k;
      return { ms: Math.round(mix(H.least.ms, H.most.ms)), strong: mix(H.least.strong, H.most.strong), weak: mix(H.least.weak, H.most.weak) };
    }
    case 'break': return { ...RUMBLES.break };
    case 'basket': return { ...RUMBLES.basket };
    case 'sunk': return { ...RUMBLES.sunk };
    case 'postmark': return { ...RUMBLES.postmark };
  }
}

export class Haptics {
  /** Settings' Vibration. */
  enabled = true;
  private lastAt = -Infinity;
  private lastUntil = -Infinity;
  private lastStrength = 0;

  /** Rumbles `beat` on `device` if it has motors; `now` is in ms (performance.now). */
  play(beat: Beat, device: InputDevice, now: number): void {
    if (!this.enabled) return;
    const r = rumbleFor(beat);
    if (!r) return;
    const strength = Math.max(r.strong, r.weak);
    if (now - this.lastAt < RUMBLES.gap && strength <= this.lastStrength) return;
    // A weaker rumble does not cut a stronger one short.
    if (now < this.lastUntil && strength < this.lastStrength) return;
    this.lastAt = now;
    this.lastUntil = now + r.ms;
    this.lastStrength = strength;
    if (device === 'gamepad') {
      const actuator = firstPad()?.vibrationActuator as GamepadHapticActuator | null | undefined;
      // Some browsers name the motors but cannot drive them: the promise is refused, which is no matter here.
      actuator?.playEffect?.('dual-rumble', { startDelay: 0, duration: r.ms, strongMagnitude: r.strong, weakMagnitude: r.weak })
        .catch(() => {});
    } else if (device === 'touch' && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(r.ms);
      } catch {
        // Some browsers refuse vibrate() before the page has been touched, or in a frame: nothing to do.
      }
    }
  }
}
