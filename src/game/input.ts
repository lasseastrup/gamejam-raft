// Keyboard, gamepad and touch, sampled once per tick into one InputFrame (docs/GAME-DESIGN.md §8). The sim cannot
// tell them apart. Which key or button does what comes from the player's bindings (bindings.ts, kept by the save).
import { DT } from '../sim/core/time.ts';
import { BTN, type InputFrame } from '../sim/input.ts';
import { THROW } from '../sim/rules/bear.ts';
import {
  type Action, copyKeys, DEFAULT_KEYS, DEFAULT_PAD, type KeyBindings, PAD, PAD_ACTIONS, type PadAction, type PadBindings,
  TRIGGER_PRESS,
} from './bindings.ts';
import type { TouchControls } from './touch.ts';

/** Keyboard directions blend over this many seconds, so turning with keys is smooth. */
const KEY_BLEND = 0.13;
const PAD_DEADZONE = 0.15;

export type InputDevice = 'keyboard' | 'gamepad' | 'touch' | 'mouse';

const ACTION_BITS: Record<PadAction, number> = {
  jump: BTN.JUMP, crouch: BTN.CROUCH, grab: BTN.GRAB, throw: BTN.THROW, use: BTN.USE,
};

/** Keys the browser would scroll or click with, which the game takes for itself. */
const KEEP_FROM_PAGE = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

/** The first gamepad connected, if any. */
export function firstPad(): Gamepad | null {
  const pads = navigator.getGamepads?.() ?? [];
  for (const p of pads) if (p && p.connected) return p;
  return null;
}

/** A button held, a trigger counting from TRIGGER_PRESS of its travel. */
export function padPressed(pad: Gamepad, index: number): boolean {
  const b = pad.buttons[index];
  return !!b && (b.pressed || b.value > TRIGGER_PRESS);
}

/** Every button held, as bits by index. */
export function padMask(pad: Gamepad): number {
  let mask = 0;
  for (let i = 0; i < pad.buttons.length && i < 31; i++) if (padPressed(pad, i)) mask |= 1 << i;
  return mask;
}

/** The left stick past its dead zone, rescaled so it starts from 0 there; y up. */
export function padStick(pad: Gamepad): { x: number; y: number } {
  let x = pad.axes[0] ?? 0, y = -(pad.axes[1] ?? 0);
  const len = Math.hypot(x, y);
  if (len < PAD_DEADZONE) return { x: 0, y: 0 };
  const k = Math.min(1, (len - PAD_DEADZONE) / (1 - PAD_DEADZONE)) / len;
  x *= k;
  y *= k;
  return { x, y };
}

export class Input {
  touch: TouchControls | null = null;
  onPause: () => void = () => {};
  onRestart: () => void = () => {};
  /** Every key pressed that is not being captured for rebinding, for shortcuts that are not actions. */
  onKey: (code: string) => void = () => {};
  /** The device the player used last: the hints show its keys or buttons. */
  device: InputDevice = 'keyboard';
  onDevice: (device: InputDevice) => void = () => {};
  keys: KeyBindings = copyKeys(DEFAULT_KEYS);
  pad: PadBindings = { ...DEFAULT_PAD };
  /** While set, the next key pressed goes here instead of the game (Settings rebinding a key; Escape cancels). */
  capture: ((code: string) => void) | null = null;
  private readonly held = new Set<string>();
  /** Keys held when a menu closed, ignored until they are let go, so the press that closed it does not jump. */
  private readonly swallowedKeys = new Set<string>();
  private swallowedPad = 0;
  private kx = 0;
  private ky = 0;
  private padStartWasDown = false;
  /** The throw's charge, 0–1: it fills while Throw is held (docs/GAME-DESIGN.md §3). */
  private charge = 0;

  constructor() {
    window.addEventListener('keydown', (e) => {
      this.setDevice('keyboard');
      if (this.capture) {
        e.preventDefault();
        const done = this.capture;
        this.capture = null;
        done(e.code);
        return;
      }
      if (e.repeat) return;
      if (e.code === 'Escape') this.onPause();
      if (e.code === 'KeyR') this.onRestart();
      this.onKey(e.code);
      this.held.add(e.code);
      if (KEEP_FROM_PAGE.has(e.code) && !isTyping(e.target)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => {
      this.held.delete(e.code);
      this.swallowedKeys.delete(e.code);
    });
    // A key let go while the window was not looking would otherwise stay held.
    window.addEventListener('blur', () => {
      this.held.clear();
      this.swallowedKeys.clear();
    });
    window.addEventListener('pointerdown', (e) => this.setDevice(e.pointerType === 'mouse' ? 'mouse' : 'touch'), true);
  }

  setDevice(device: InputDevice): void {
    if (device === this.device) return;
    this.device = device;
    this.onDevice(device);
  }

  /** Ignores everything held right now until it is let go (call when a menu closes). */
  swallow(): void {
    for (const k of this.held) this.swallowedKeys.add(k);
    const pad = firstPad();
    this.swallowedPad = pad ? padMask(pad) : 0;
    this.touch?.reset();
    this.charge = 0;
  }

  private key(action: Action): number {
    const [a, b] = this.keys[action];
    const on = (code: string) => code !== '' && this.held.has(code) && !this.swallowedKeys.has(code);
    return on(a) || on(b) ? 1 : 0;
  }

  /** One tick's input. */
  sample(): InputFrame {
    // Keyboard: blend toward the held direction.
    const tx = this.key('right') - this.key('left');
    const ty = this.key('up') - this.key('down');
    const rate = DT / KEY_BLEND;
    this.kx += Math.max(-rate, Math.min(rate, tx - this.kx));
    this.ky += Math.max(-rate, Math.min(rate, ty - this.ky));
    let mx = this.kx, my = this.ky;
    let buttons = 0;
    for (const a of PAD_ACTIONS) if (this.key(a)) buttons |= ACTION_BITS[a];

    // Gamepad: the first one connected; the stick or the d-pad moves.
    const pad = firstPad();
    if (pad) {
      const mask = padMask(pad);
      // A swallowed button counts again once it has been let go.
      this.swallowedPad &= mask;
      const live = mask & ~this.swallowedPad;
      const stick = padStick(pad);
      let px = stick.x, py = stick.y;
      const dx = ((live >> PAD.right) & 1) - ((live >> PAD.left) & 1);
      const dy = ((live >> PAD.up) & 1) - ((live >> PAD.down) & 1);
      if (dx || dy) {
        const len = Math.hypot(dx, dy);
        px = dx / len;
        py = dy / len;
      }
      if (live || px || py) this.setDevice('gamepad');
      if (Math.hypot(px, py) > Math.hypot(mx, my)) {
        mx = px;
        my = py;
      }
      for (const a of PAD_ACTIONS) if ((live >> this.pad[a]) & 1) buttons |= ACTION_BITS[a];
      // From `live`: a Start held when a menu closed (it may have closed it) does not pause again until let go.
      const start = ((live >> PAD.start) & 1) === 1;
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

/** A text field has the keys: the game leaves them alone. */
export function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement) return true;
  return target instanceof HTMLInputElement && !['range', 'checkbox', 'radio', 'button'].includes(target.type);
}
