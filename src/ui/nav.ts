// Moving through menus without a mouse (docs/GAME-DESIGN.md §8): the arrows, WASD, the d-pad or the left stick move a
// visible focus to the nearest control that way, Enter, Space or A press it, Esc or B go back, LB and RB switch tabs.
// Touch and the mouse press controls directly. Any DOM screen can use it: open(screen) puts it on top of the stack,
// and whatever focusable it holds (buttons, inputs, links, [data-nav]) can be reached. While a screen is open the
// sim is paused or over, so the game's own input does not compete; when the last one closes, what is still held is
// swallowed, so the press that closed a menu does not also jump.
import { actionOfKey, PAD } from '../game/bindings.ts';
import { firstPad, type Input, isTyping, padMask, padStick } from '../game/input.ts';

export interface Screen {
  root: HTMLElement;
  /** Esc, B and Start: what going back does here, or null where there is nowhere to go back to (the title). */
  back: (() => void) | null;
  /** The control focused when the screen opens. */
  initial?: () => HTMLElement | null;
  /** LB and RB: the previous or next tab. */
  tab?: (dir: -1 | 1) => void;
}

export type NavSound = 'move' | 'select' | 'back' | 'adjust' | 'start' | 'toggle';
type Dir = 'up' | 'down' | 'left' | 'right';

const FOCUSABLE = 'button, input, select, a[href], [data-nav]';
/** Holding a direction moves once, then again after this long, then every REPEAT_MS. */
const REPEAT_DELAY_MS = 380;
const REPEAT_MS = 110;
/** The stick counts as a direction past this much of its travel. */
const STICK_NAV = 0.55;

export class MenuNav {
  onSound: (sound: NavSound) => void = () => {};
  /** Set while a key or button is being captured for rebinding: the nav leaves input alone. */
  capturing = false;
  /** While set, the next gamepad button pressed goes here (Settings rebinding a button); Start cancels with -1. */
  capturePad: ((button: number) => void) | null = null;
  private readonly input: Input;
  private readonly stack: Screen[] = [];
  private readonly adjusters = new WeakMap<HTMLElement, (dir: -1 | 1) => void>();
  private focused: HTMLElement | null = null;
  private padPrev = 0;
  private held: Dir | null = null;
  private heldSince = 0;
  private lastRepeat = 0;
  private polling = 0;

  constructor(input: Input) {
    this.input = input;
    window.addEventListener('keydown', (e) => this.onKey(e), true);
    document.addEventListener('focusin', (e) => {
      const el = e.target;
      if (el instanceof HTMLElement && this.top?.root.contains(el) && el.matches(FOCUSABLE)) this.setFocus(el, false);
    });
    // The pointer moving over a control moves the focus there, so the ring never sits somewhere else.
    document.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || !this.top) return;
      const el = (e.target as Element | null)?.closest?.(FOCUSABLE);
      if (el instanceof HTMLElement && this.top.root.contains(el) && el !== this.focused && this.usable(el)) this.setFocus(el, false);
    });
  }

  get top(): Screen | null {
    return this.stack[this.stack.length - 1] ?? null;
  }

  get active(): boolean {
    return this.stack.length > 0;
  }

  isOpen(screen: Screen): boolean {
    return this.stack.includes(screen);
  }

  /** Puts a screen on top and focuses its first control (or `initial`). */
  open(screen: Screen): void {
    const at = this.stack.indexOf(screen);
    if (at >= 0) this.stack.splice(at, 1);
    this.stack.push(screen);
    if (!screen.root.dataset.navClicks) {
      screen.root.dataset.navClicks = '1';
      // One place for the click sound, whatever pressed the control: a finger, the mouse, Enter or A.
      screen.root.addEventListener('click', (e) => {
        const el = (e.target as Element | null)?.closest?.(FOCUSABLE);
        if (el instanceof HTMLElement && !(el instanceof HTMLInputElement && el.type === 'range')) {
          this.onSound((el.dataset.sound as NavSound | undefined) ?? 'select');
        }
      });
    }
    document.body.classList.add('menu-open');
    this.input.touch?.reset();
    this.focusFirst(screen);
    this.startPolling();
  }

  /** Takes a screen off the stack, wherever it is; the one below gets the focus back. */
  close(screen: Screen): void {
    const at = this.stack.indexOf(screen);
    if (at < 0) return;
    this.stack.splice(at, 1);
    if (this.focused && screen.root.contains(this.focused)) this.clearFocus();
    const top = this.top;
    if (top) {
      if (at === this.stack.length) this.focusFirst(top);
    } else {
      document.body.classList.remove('menu-open');
      this.input.swallow();
    }
  }

  /** Lets a control take left and right itself (a slider, a choice) instead of moving the focus. */
  adjustable(el: HTMLElement, adjust: (dir: -1 | 1) => void): void {
    this.adjusters.set(el, adjust);
  }

  /** Focuses a control (with the ring), if it is in the top screen. */
  focus(el: HTMLElement | null): void {
    if (el && this.usable(el)) this.setFocus(el, true);
  }

  /** After a screen's controls changed: keeps the focus if it is still there, else the first control. */
  refresh(): void {
    const top = this.top;
    if (!top) return;
    if (!this.focused || !top.root.contains(this.focused) || !this.usable(this.focused)) this.focusFirst(top);
  }

  private focusFirst(screen: Screen): void {
    const first = screen.initial?.() ?? this.controls(screen.root)[0] ?? null;
    if (first) this.setFocus(first, true);
    else this.clearFocus();
  }

  private controls(root: HTMLElement): HTMLElement[] {
    return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => this.usable(el));
  }

  private usable(el: HTMLElement): boolean {
    if ((el as HTMLButtonElement).disabled || el.tabIndex < 0 || el.closest('[hidden], [inert]')) return false;
    return el.getClientRects().length > 0;
  }

  private setFocus(el: HTMLElement, scroll: boolean): void {
    if (this.focused !== el) {
      this.focused?.classList.remove('nav-focus');
      this.focused = el;
      el.classList.add('nav-focus');
    }
    if (document.activeElement !== el) el.focus({ preventScroll: true });
    if (scroll) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  private clearFocus(): void {
    this.focused?.classList.remove('nav-focus');
    this.focused = null;
  }

  /** Moves the focus to the nearest control in that direction, or adjusts the focused one sideways. */
  move(dir: Dir): void {
    const top = this.top;
    if (!top) return;
    const cur = this.focused && top.root.contains(this.focused) && this.usable(this.focused) ? this.focused : null;
    if (!cur) {
      this.focusFirst(top);
      return;
    }
    if (dir === 'left' || dir === 'right') {
      const adjust = this.adjusters.get(cur);
      if (adjust) {
        adjust(dir === 'left' ? -1 : 1);
        this.onSound('adjust');
        return;
      }
    }
    const a = cur.getBoundingClientRect();
    let best: HTMLElement | null = null, bestScore = Infinity;
    for (const el of this.controls(top.root)) {
      if (el === cur) continue;
      const b = el.getBoundingClientRect();
      // How far it lies that way (edge to edge, so a wide row below still counts as below), and how far off to the side.
      let along: number, across: number;
      if (dir === 'down' || dir === 'up') {
        along = dir === 'down' ? b.top - a.bottom : a.top - b.bottom;
        const centre = dir === 'down' ? b.top + b.height / 2 > a.top + a.height / 2 + 1 : b.top + b.height / 2 < a.top + a.height / 2 - 1;
        if (!centre) continue;
        across = Math.max(0, Math.max(a.left, b.left) - Math.min(a.right, b.right));
      } else {
        along = dir === 'right' ? b.left - a.right : a.left - b.right;
        const centre = dir === 'right' ? b.left + b.width / 2 > a.left + a.width / 2 + 1 : b.left + b.width / 2 < a.left + a.width / 2 - 1;
        if (!centre) continue;
        across = Math.max(0, Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom));
      }
      const score = Math.max(-20, along) + across * 3;
      if (score < bestScore) {
        bestScore = score;
        best = el;
      }
    }
    if (best) {
      this.setFocus(best, true);
      this.onSound('move');
    }
  }

  /** Presses the focused control. */
  activate(): void {
    const el = this.focused;
    if (!el || !this.top?.root.contains(el)) return;
    // A text field is already being typed in; Enter there commits it (the browser's own change event).
    if (isTyping(el)) return;
    el.click();
  }

  back(): void {
    const top = this.top;
    if (!top) return;
    if (this.focused && isTyping(this.focused)) {
      this.focused.blur();
      return;
    }
    if (top.back) {
      this.onSound('back');
      top.back();
    }
  }

  private onKey(e: KeyboardEvent): void {
    if (!this.top || this.capturing || this.input.capture) return;
    const typing = isTyping(e.target);
    let handled = true;
    switch (e.code) {
      case 'ArrowUp':
        this.move('up');
        break;
      case 'ArrowDown':
        this.move('down');
        break;
      case 'ArrowLeft':
        if (typing) handled = false;
        else this.move('left');
        break;
      case 'ArrowRight':
        if (typing) handled = false;
        else this.move('right');
        break;
      case 'Enter': case 'NumpadEnter':
        if (typing) handled = false;
        else this.activate();
        break;
      case 'Space':
        if (typing) handled = false;
        else if (!e.repeat) this.activate();
        break;
      case 'Escape':
        this.back();
        break;
      default: {
        // The keys the player walks with move the focus too (WASD unless rebound).
        const action = typing ? null : actionOfKey(this.input.keys, e.code);
        if (action === 'up' || action === 'down' || action === 'left' || action === 'right') this.move(action);
        else handled = false;
      }
    }
    if (handled) {
      this.input.setDevice('keyboard');
      e.preventDefault();
      e.stopPropagation();
    }
  }

  private startPolling(): void {
    if (this.polling) return;
    this.padPrev = firstPad() ? padMask(firstPad()!) : 0;
    const poll = (now: number) => {
      if (!this.active) {
        this.polling = 0;
        return;
      }
      this.polling = requestAnimationFrame(poll);
      this.pollPad(now);
    };
    this.polling = requestAnimationFrame(poll);
  }

  private pollPad(now: number): void {
    const pad = firstPad();
    if (!pad) {
      this.padPrev = 0;
      this.held = null;
      return;
    }
    const mask = padMask(pad);
    const pressed = mask & ~this.padPrev;
    this.padPrev = mask;
    const stick = padStick(pad);
    if (pressed || Math.hypot(stick.x, stick.y) > STICK_NAV) this.input.setDevice('gamepad');
    if (this.capturePad) {
      if (pressed) {
        const done = this.capturePad;
        this.capturePad = null;
        const button = Math.log2(pressed & -pressed);
        done(button === PAD.start ? -1 : button);
      }
      return;
    }
    if (this.capturing) return;
    const bit = (i: number) => ((mask >> i) & 1) === 1;
    let dir: Dir | null = null;
    if (bit(PAD.up) || stick.y > STICK_NAV) dir = 'up';
    else if (bit(PAD.down) || stick.y < -STICK_NAV) dir = 'down';
    else if (bit(PAD.left) || stick.x < -STICK_NAV) dir = 'left';
    else if (bit(PAD.right) || stick.x > STICK_NAV) dir = 'right';
    if (dir !== this.held) {
      this.held = dir;
      this.heldSince = this.lastRepeat = now;
      if (dir) this.move(dir);
    } else if (dir && now - this.heldSince > REPEAT_DELAY_MS && now - this.lastRepeat > REPEAT_MS) {
      this.lastRepeat = now;
      this.move(dir);
    }
    const tap = (i: number) => ((pressed >> i) & 1) === 1;
    if (tap(PAD.a)) this.activate();
    else if (tap(PAD.b) || tap(PAD.start)) this.back();
    else if (tap(PAD.lb)) this.top?.tab?.(-1);
    else if (tap(PAD.rb)) this.top?.tab?.(1);
  }
}
