// Touch controls (docs/GAME-DESIGN.md §8): a floating stick anywhere on the left half, buttons in a thumb arc on the
// right. They produce the same stick and buttons as a keyboard or gamepad. Pausing is the HUD's button, on every
// device.
import { BTN } from '../sim/input.ts';

const STICK_RADIUS = 56;

const BUTTONS: { name: string; bit: number; label: string }[] = [
  { name: 'jump', bit: BTN.JUMP, label: 'Jump' },
  { name: 'grab', bit: BTN.GRAB, label: 'Grab' },
  { name: 'throw', bit: BTN.THROW, label: 'Throw' },
  { name: 'crouch', bit: BTN.CROUCH, label: 'Crouch' },
  { name: 'use', bit: BTN.USE, label: 'Use' },
];

export class TouchControls {
  readonly root: HTMLDivElement;
  mx = 0;
  my = 0;
  buttons = 0;
  private stickId = -1;
  private ox = 0;
  private oy = 0;
  private readonly base: HTMLDivElement;
  private readonly knob: HTMLDivElement;
  private readonly useButton: HTMLButtonElement;
  private readonly held: HTMLButtonElement[] = [];

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'touch';
    const zone = document.createElement('div');
    zone.className = 'touch-zone';
    this.base = document.createElement('div');
    this.base.className = 'touch-stick';
    this.knob = document.createElement('div');
    this.knob.className = 'touch-knob';
    this.base.appendChild(this.knob);
    this.root.append(zone, this.base);

    zone.addEventListener('pointerdown', (e) => {
      if (this.stickId >= 0) return;
      this.stickId = e.pointerId;
      zone.setPointerCapture(e.pointerId);
      this.ox = e.clientX;
      this.oy = e.clientY;
      this.base.style.left = `${e.clientX}px`;
      this.base.style.top = `${e.clientY}px`;
      this.base.classList.add('active');
      this.moveStick(e.clientX, e.clientY);
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.stickId) this.moveStick(e.clientX, e.clientY);
    });
    const release = (e: PointerEvent) => {
      if (e.pointerId !== this.stickId) return;
      this.stickId = -1;
      this.mx = this.my = 0;
      this.knob.style.transform = '';
      this.base.classList.remove('active');
    };
    zone.addEventListener('pointerup', release);
    zone.addEventListener('pointercancel', release);

    const arc = document.createElement('div');
    arc.className = 'touch-buttons';
    let use: HTMLButtonElement | null = null;
    for (const b of BUTTONS) {
      const el = document.createElement('button');
      el.className = `touch-btn touch-${b.name}`;
      el.textContent = b.label;
      el.tabIndex = -1;
      this.held.push(el);
      const down = (e: PointerEvent) => {
        e.preventDefault();
        el.setPointerCapture(e.pointerId);
        this.buttons |= b.bit;
        el.classList.add('held');
      };
      const up = () => {
        this.buttons &= ~b.bit;
        el.classList.remove('held');
      };
      el.addEventListener('pointerdown', down);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('lostpointercapture', up);
      arc.appendChild(el);
      if (b.name === 'use') use = el;
    }
    this.useButton = use!;
    // Use appears only where it does something: near the tiller, or at it (the game calls showUse every frame).
    this.useButton.hidden = true;
    this.root.append(arc);
    parent.appendChild(this.root);
  }

  private moveStick(x: number, y: number): void {
    let dx = (x - this.ox) / STICK_RADIUS;
    let dy = (y - this.oy) / STICK_RADIUS;
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      dx /= len;
      dy /= len;
    }
    this.mx = dx;
    this.my = -dy;
    this.knob.style.transform = `translate(${dx * STICK_RADIUS}px, ${dy * STICK_RADIUS}px)`;
  }

  showUse(show: boolean): void {
    this.useButton.hidden = !show;
  }

  /** Lets go of the stick and every button (a menu opened over them, or closed). */
  reset(): void {
    this.stickId = -1;
    this.mx = this.my = 0;
    this.buttons = 0;
    this.knob.style.transform = '';
    this.base.classList.remove('active');
    for (const el of this.held) el.classList.remove('held');
  }
}
