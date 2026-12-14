// Moving through menus without a mouse (docs/GAME-DESIGN.md §8): the arrows, WASD, the d-pad or the left stick move a
// visible focus to the nearest control that way, Enter, Space or A press it, Esc or B go back, LB and RB switch tabs.
// A screen may take the directions and Grab for itself (the build screen moves a piece with them). Touch and the
// mouse press controls directly. Any DOM screen can use it: open(screen) puts it on top of the stack, and whatever
// focusable it holds (buttons, inputs, links, [data-nav]) can be reached. While a screen is open the sim is paused or
// over (or, under a run's board or the build screen, the bear is held still), so the game's own input does not
// compete; when the last one closes, what is still held is swallowed, so the press that closed a menu does not also
// jump.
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
  /**
   * Start and Esc pause the game here rather than go back: a screen over the running clock (a run's board). A pause
   * button on it calls `MenuNav.pause()`, the same pause.
   */
  startPauses?: boolean;
  /** With startPauses, Esc still goes back (the build screen: Start pauses, Esc puts the piece in hand back). */
  escBacks?: boolean;
  /**
   * The arrows, WASD, the d-pad and the stick: the screen's own use of a direction (the build screen moves the piece in
   * hand from slot to slot). True keeps the direction from moving the focus.
   */
  steer?: (dir: Dir) => boolean;
  /** Grab, on the key or the button the player grabs with: what it does here (the build screen picks up or puts down). */
  grab?: () => void;
}

export type NavSound = 'move' | 'select' | 'back' | 'adjust' | 'start' | 'toggle' | 'coin' | 'stamp';
export type Dir = 'up' | 'down' | 'left' | 'right';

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
  /** Per screen with another open over it: the control to focus again when that one closes. */
  private readonly returnTo = new WeakMap<Screen, HTMLElement>();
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
    // The control that opened it gets the focus back when it closes (Settings returns to Settings, not to Play).
    const below = this.top;
    if (below && below !== screen && this.focused && below.root.contains(this.focused)) this.returnTo.set(below, this.focused);
    this.stack.push(screen);
    if (!screen.root.dataset.navClicks) {
      screen.root.dataset.navClicks = '1';
      // One place for the click sound, whatever pressed the control: a finger, the mouse, Enter or A.
      screen.root.addEventListener('click', (e) => {
        const el = (e.target as Element | null)?.closest?.(FOCUSABLE);
        // data-sound="none": the control makes its own sound once it has done its job (a purchase that may fail).
        if (el instanceof HTMLElement && !(el instanceof HTMLInputElement && el.type === 'range') && el.dataset.sound !== 'none') {
          this.onSound((el.dataset.sound as NavSound | undefined) ?? 'select');
        }
      });
    }
    document.body.classList.add('menu-open');
    this.input.touch?.reset();
    // A button held as a screen opens (the Start that paused) is not a press on it.
    const pad = firstPad();
    this.padPrev = pad ? padMask(pad) : 0;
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
      if (at === this.stack.length) {
        const back = this.returnTo.get(top);
        this.returnTo.delete(top);
        if (back && top.root.contains(back) && this.usable(back)) this.setFocus(back, true);
        else this.focusFirst(top);
      }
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
    if (!top || top.steer?.(dir)) return;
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
    const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    // Up and down go to the nearest row of controls that way, to the one in it most nearly in line, so a list moves
    // row by row whatever side its controls sit on. Left and right stay within the row: a d-pad press sideways
    // never jumps to another line. A control in a scrolling area the focus is not in counts first by the part of it
    // in sight: up from a narrow end card's buttons goes to the postcard showing just above them, whose whole box
    // runs on under the fold. Only when nothing in sight lies that way does the focus go to what is scrolled away.
    const pick = (inSight: boolean): HTMLElement | null => {
      const cands: { el: HTMLElement; along: number; off: number }[] = [];
      for (const el of this.controls(top.root)) {
        if (el === cur) continue;
        const b = inSight ? shownBox(el, cur) : el.getBoundingClientRect();
        if (!b) continue;
        const bx = b.left + b.width / 2, by = b.top + b.height / 2;
        let along: number, off: number;
        if (dir === 'down' || dir === 'up') {
          if (dir === 'down' ? by <= ay + 1 || b.top < ay : by >= ay - 1 || b.bottom > ay) continue;
          along = dir === 'down' ? b.top - a.bottom : a.top - b.bottom;
          off = Math.abs(bx - ax);
        } else {
          if (dir === 'right' ? bx <= ax + 1 : bx >= ax - 1) continue;
          if (b.top >= a.bottom - 2 || b.bottom <= a.top + 2) continue;
          along = dir === 'right' ? b.left - a.right : a.left - b.right;
          off = Math.abs(by - ay);
        }
        cands.push({ el, along: Math.max(0, along), off });
      }
      if (cands.length === 0) return null;
      const nearest = Math.min(...cands.map((c) => c.along));
      let found: HTMLElement | null = null, bestOff = Infinity;
      for (const c of cands) {
        if (c.along <= nearest + 12 && c.off < bestOff) {
          found = c.el;
          bestOff = c.off;
        }
      }
      return found;
    };
    let best = pick(true) ?? pick(false);
    // Into a row of tabs from outside it: the open tab, not whichever is nearest.
    if (best?.getAttribute('role') === 'tab' && cur.getAttribute('role') !== 'tab') {
      const open = best.parentElement?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      if (open && this.usable(open)) best = open;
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

  /**
   * What Start and Esc do over a screen that startPauses (a run's board): the game's own pause, for a control a
   * finger can press there (the HUD's pause button is under the screen).
   */
  pause(): void {
    if (this.top?.startPauses) this.input.onPause();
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
        if (typing && !caretAt(e.target, 'start')) handled = false;
        else this.move('left');
        break;
      case 'ArrowRight':
        if (typing && !caretAt(e.target, 'end')) handled = false;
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
        // Left to the game's own Esc (pause) where the screen asks for it.
        if (this.top.startPauses && !this.top.escBacks) handled = false;
        else this.back();
        break;
      default: {
        // The keys the player walks with move the focus too (WASD unless rebound).
        const action = typing ? null : actionOfKey(this.input.keys, e.code);
        if (action === 'up' || action === 'down' || action === 'left' || action === 'right') this.move(action);
        else if (action === 'grab' && this.top.grab) {
          if (!e.repeat) this.top.grab();
        } else handled = false;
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
    else if (tap(this.input.pad.grab) && this.top?.grab) this.top.grab();
    else if (tap(PAD.b) || (tap(PAD.start) && !this.top?.startPauses)) this.back();
    else if (tap(PAD.lb)) this.top?.tab?.(-1);
    else if (tap(PAD.rb)) this.top?.tab?.(1);
  }
}

/**
 * What shows of a control, seen from the focused one: its box cut to each scrolling area it sits in that the focused
 * one is not in, or null when it is scrolled wholly out of sight there.
 */
function shownBox(el: HTMLElement, from: HTMLElement): DOMRect | null {
  let { left, top, right, bottom } = el.getBoundingClientRect();
  for (let p = el.parentElement; p && !p.contains(from); p = p.parentElement) {
    const style = getComputedStyle(p);
    if (!/auto|scroll/.test(style.overflowX + style.overflowY)) continue;
    const view = p.getBoundingClientRect();
    left = Math.max(left, view.left);
    top = Math.max(top, view.top);
    right = Math.min(right, view.right);
    bottom = Math.min(bottom, view.bottom);
  }
  return right > left && bottom > top ? new DOMRect(left, top, right - left, bottom - top) : null;
}

/** The caret sits at that end of a text field with nothing selected: an arrow key that way leaves the field. */
function caretAt(target: EventTarget | null, end: 'start' | 'end'): boolean {
  if (!(target instanceof HTMLInputElement)) return false;
  const { selectionStart: from, selectionEnd: to } = target;
  if (from === null || to === null || from !== to) return false;
  return end === 'start' ? from === 0 : from === target.value.length;
}
