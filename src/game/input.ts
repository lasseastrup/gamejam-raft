// Keyboard, gamepad and touch, sampled once per tick into one InputFrame (docs/GAME-DESIGN.md §8). The sim cannot
// tell them apart.
import { DT } from '../sim/core/time.ts';
import { BTN, type InputFrame } from '../sim/input.ts';
import { THROW } from '../sim/rules/bear.ts';
import type { TouchControls } from './touch.ts';

/** Keyboard directions blend over this many seconds, so turning with keys is smooth. */
const KEY_BLEND = 0.13;
const PAD_DEADZONE = 0.15;

const KEY_BUTTONS: Record<string, number> = {
  Space: BTN.JUMP,
  ShiftLeft: BTN.CROUCH,
  ShiftRight: BTN.CROUCH,
  KeyE: BTN.GRAB,
  KeyF: BTN.THROW,
  KeyQ: BTN.USE,
};

const PAD_BUTTONS: [number, number][] = [
  [0, BTN.JUMP], // A
  [1, BTN.USE], // B
  [2, BTN.GRAB], // X
];

export class Input {
  touch: TouchControls | null = null;
  onPause: () => void = () => {};
  onRestart: () => void = () => {};
  private readonly keys = new Set<string>();
  private kx = 0;
  private ky = 0;
  private padStartWasDown = false;
  /** The throw's charge, 0–1: it fills while Throw is held (docs/GAME-DESIGN.md §3). */
  private charge = 0;

  constructor() {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (e.code === 'Escape') this.onPause();
      if (e.code === 'KeyR') this.onRestart();
      this.keys.add(e.code);
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    // A key let go while the window was not looking would otherwise stay held.
    window.addEventListener('blur', () => this.keys.clear());
  }

  private key(...codes: string[]): number {
    return codes.some((c) => this.keys.has(c)) ? 1 : 0;
  }

  /** One tick's input. */
  sample(): InputFrame {
    // Keyboard: blend toward the held direction.
    const tx = this.key('KeyD', 'ArrowRight') - this.key('KeyA', 'ArrowLeft');
    const ty = this.key('KeyW', 'ArrowUp') - this.key('KeyS', 'ArrowDown');
    const rate = DT / KEY_BLEND;
    this.kx += Math.max(-rate, Math.min(rate, tx - this.kx));
    this.ky += Math.max(-rate, Math.min(rate, ty - this.ky));
    let mx = this.kx, my = this.ky;
    let buttons = 0;
    for (const [code, bit] of Object.entries(KEY_BUTTONS)) if (this.keys.has(code)) buttons |= bit;

    // Gamepad: the first one connected.
    const pad = navigator.getGamepads?.().find((p) => p && p.connected) ?? null;
    if (pad) {
      let px = pad.axes[0] ?? 0, py = -(pad.axes[1] ?? 0);
      const len = Math.hypot(px, py);
      if (len < PAD_DEADZONE) px = py = 0;
      else {
        const k = Math.min(1, (len - PAD_DEADZONE) / (1 - PAD_DEADZONE)) / len;
        px *= k;
        py *= k;
      }
      if (Math.hypot(px, py) > Math.hypot(mx, my)) {
        mx = px;
        my = py;
      }
      for (const [index, bit] of PAD_BUTTONS) if (pad.buttons[index]?.pressed) buttons |= bit;
      if ((pad.buttons[6]?.value ?? 0) > 0.3) buttons |= BTN.CROUCH; // LT
      if ((pad.buttons[7]?.value ?? 0) > 0.3) buttons |= BTN.THROW; // RT
      const start = pad.buttons[9]?.pressed ?? false;
      if (start && !this.padStartWasDown) this.onPause();
      this.padStartWasDown = start;
    }

    // Touch.
    if (this.touch) {
      if (Math.hypot(this.touch.mx, this.touch.my) > Math.hypot(mx, my)) {
        mx = this.touch.mx;
        my = this.touch.my;
      }
      buttons |= this.touch.buttons;
    }
    this.charge = buttons & BTN.THROW ? Math.min(1, this.charge + DT / THROW.charge) : 0;
    return { mx, my, buttons, aim: this.charge };
  }
}
