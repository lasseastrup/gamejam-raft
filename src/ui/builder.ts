// The post office's build screen (docs/GAME-DESIGN.md §2 and §4): the raft seen from above in its slip, a tray of the
// piece kinds on the pile with their counts, and pieces dragged from the tray onto the raft. While a piece is dragged
// the slot under the pointer shows its ghost, green where it may go and red, with the reason, where it may not; let go
// on a green slot and it goes in, anywhere else and it goes back. A built piece comes off again where the raft stays
// whole: tap it and choose Take off, or drag it back to the tray. Tapping a piece in the tray and then a slot works
// too, for a finger that would rather not drag. The keyboard and the gamepad: left and right pick a tray item, A or
// Grab picks it up, the arrows or the stick move its ghost from slot to slot, A builds it in, B puts it back.
//
// The screen only asks and sends. Each build goes to the sim as an InputFrame build (sim/input.ts BuildAction), which
// applies the same rules as the bear's paws (Sim.buildCheck, sim/raft/build.ts), and the screen hears from the sim's
// events what came of it. It is open only on the player's own run, while the slip holds the raft (src/game/app.ts).
import type { Bench } from '../render/camera.ts';
import type { EventLog, SimEvent } from '../sim/core/events.ts';
import type { BuildAction } from '../sim/input.ts';
import {
  builtAt, checkTakeOff, mountOf, poseOf, type RaftPlan, type Slot, type SlotRef, slotNear, slotsFor,
} from '../sim/raft/build.ts';
import { BUILD } from '../sim/rules/build.ts';
import { type BuildPiece, isFloatPiece } from '../sim/rules/pieces.ts';
import { CELL, DAMAGE } from '../sim/rules/raft.ts';
import type { BuildRefusal, BuildVerdict } from '../sim/sim.ts';
import type { InputDevice } from '../game/input.ts';
import { ICONS, pieceIcon } from './art.ts';
import { iconButton, textButton } from './hud.ts';
import type { Dir, MenuNav, NavSound, Screen } from './nav.ts';
import { PIECE_NOTES, pieceName } from './shop.ts';

/** What the screen needs from the page: the sim to ask, the game to send to, the view to show and point with. */
export interface BuildHost {
  /** The raft as the building rules see it (Sim.buildPlan), or null with no run. */
  plan(): RaftPlan | null;
  /** What would come of a build now (Sim.buildCheck). */
  check(action: BuildAction): BuildVerdict | null;
  /** Sends a build with the next tick (Game.build), and how many are still waiting for one. */
  send(action: BuildAction): void;
  waiting(): number;
  /** The pieces on the pile, as the last snapshot has them. */
  pile(): readonly { piece: BuildPiece; hp: number }[];
  /** The point on the deck under a point on the page, and where a point on the raft shows (View.deckPoint, deckScreen). */
  deckAt(clientX: number, clientY: number): { x: number; z: number } | null;
  screenAt(x: number, z: number, y?: number): { x: number; y: number } | null;
  /** The canvas's box on the page, for the part of it the camera may frame the raft in. */
  canvas(): DOMRect;
  /** Shows this ghost (null: none, undefined: the bear's own) and frames the camera on the raft (null: the river's). */
  ghost(ghost: { slot: Slot; over: boolean } | null | undefined): void;
  frame(bench: Bench | null): void;
  /** The device the player used last: the hints name its keys or buttons. */
  device(): InputDevice;
  sound(sound: NavSound): void;
  /** The game's pause (the HUD's pause button is under the screen). */
  pause(): void;
  /** The screen opened or closed: while it is open the bear stands still (Game.building). */
  opened(open: boolean): void;
}

/** The tray's order: the floats, then what goes on them. */
const PIECE_ORDER: readonly BuildPiece[] = ['log', 'barrel', 'deck', 'iron', 'net', 'bumper', 'lantern', 'mast', 'anchor'];
/** px a press moves before it is a drag rather than a tap. */
const DRAG_PX = 8;
/** px above a finger that a dragged piece rides, and its ghost is aimed from, so the finger hides neither. */
const FINGER_LIFT = 52;
/** m from a slot's middle the pointer may be and still mean it: a cell's, and an edge's (where a bumper hangs). */
const NEAR_CELL = 0.75;
const NEAR_EDGE = 0.5;
/** m from a bumper's middle a press picks it rather than the cell it hangs from. */
const EDGE_PICK = 0.3;
/** How long the screen says why a build was refused (ms). */
const SAY_MS = 3200;
/** 1/s: how quickly the camera's box follows the raft as it grows or shrinks. */
const FRAME_FOLLOW = 5;
/** m above the deck where a refusal's tag points at the ghost from. */
const TAG_HEIGHT = 0.5;
/** ms after a tap opens the chooser in which the click the tap makes is not a press on the chooser. */
const TAP_CLICK_MS = 600;
/** px between the chooser and the tap that opened it, so a finger hides none of it. */
const CHOOSER_GAP = 18;

/** A built piece, as a thing to take off. */
interface Target {
  piece: BuildPiece;
  ref: SlotRef;
}

/**
 * A press of the pointer in progress. `kind`: a piece off the tray or the one in hand being placed ('place'), a
 * built piece dragged off the raft toward the tray ('take'), the piece to take off following the pointer ('pick'),
 * or not yet known (a press that has not moved: a tap so far).
 */
interface Press {
  id: number;
  /** Where it went down, and where it was last (client px): the release is read from there, not from the up event. */
  x: number;
  y: number;
  lastX: number;
  lastY: number;
  touch: boolean;
  from: BuildPiece | 'take' | 'stage';
  kind: 'place' | 'take' | 'pick' | null;
  /** It moved past DRAG_PX: a drag, not a tap. */
  moved: boolean;
  /** For a drag off the raft: the piece it took hold of. */
  target: Target | null;
}

const DIRS: Record<Dir, { x: number; z: number }> = {
  up: { x: 0, z: -1 }, down: { x: 0, z: 1 }, left: { x: -1, z: 0 }, right: { x: 1, z: 0 },
};

export class BuildScreen {
  readonly screen: Screen;
  private readonly host: BuildHost;
  private readonly nav: MenuNav;
  private readonly root: HTMLDivElement;
  private readonly hintLine: HTMLParagraphElement;
  private readonly tray: HTMLDivElement;
  private readonly items: HTMLDivElement;
  private readonly stage: HTMLDivElement;
  /** The piece riding a drag, and the tag saying why a ghost is red (or that a piece goes back onto the pile). */
  private readonly chipIcon: HTMLDivElement;
  private readonly chipTag: HTMLDivElement;
  private readonly sayLine: HTMLDivElement;
  private chooser: HTMLDivElement | null = null;
  /** The chooser's row in focus or under the pointer: the ghost marks its piece. */
  private chooserMark: Target | null = null;
  private sayUntil = 0;
  private isOpen = false;
  /** The kinds the tray shows: those on the pile, and any it has shown this run (at none left, faded). */
  private readonly kinds = new Set<BuildPiece>();
  private itemsKey = '';
  private hintShown = '';
  /** The piece being placed, from the tray (null: none); and whether pieces are being taken off instead. */
  private hand: BuildPiece | null = null;
  private taking = false;
  /** Where the ghost is: the slot the piece in hand would go in, or the built piece to take off. */
  private cursor: SlotRef | null = null;
  private target: Target | null = null;
  private press: Press | null = null;
  /** Where a drag has the piece on the page (client px): the pointer, lifted above a finger. */
  private dragAt: { x: number; y: number } | null = null;
  /** A drag that started on a tray item ended: the click that may follow is not a tap on it. */
  private swallowClick = false;
  /** A press on the stage that only closed the chooser: its release does nothing more. */
  private swallowPress = false;
  /** Until when (performance.now) a click is the one a tap on the raft makes after its release opened the chooser. */
  private tapClickUntil = 0;
  /** A build sent and not carried by a tick yet: the next waits for it, so one press makes one build. */
  private pending = false;
  private log: EventLog | null = null;
  private heard = 0;
  /** The box the camera frames, eased toward the raft's as it grows. */
  private box: Bench['box'] | null = null;
  /** The piece built in last on this screen: Take off marks it first, to undo it. */
  private lastBuilt: Target | null = null;

  constructor(parent: HTMLElement, nav: MenuNav, host: BuildHost) {
    this.nav = nav;
    this.host = host;
    const root = el('div', 'screen build-screen');
    root.hidden = true;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', 'Build the raft');
    this.root = root;

    const head = el('div', 'build-head');
    const title = el('div', 'build-title');
    title.innerHTML = `<h1>${ICONS.hammer}<span>Build the raft</span></h1>`;
    this.hintLine = el('p', 'build-hint');
    title.append(this.hintLine);
    const done = textButton('btn primary small build-done', ICONS.check, 'Done', () => this.close());
    done.dataset.key = 'done';
    done.dataset.sound = 'start';
    // The HUD's pause button is under the screen; the keys and the pad have Esc and Start, so the focus skips this.
    const pause = iconButton('btn icon small build-pause', ICONS.pause, 'Pause', () => this.host.pause());
    pause.tabIndex = -1;
    head.append(title, done, pause);

    this.tray = el('div', 'build-tray');
    this.tray.setAttribute('role', 'toolbar');
    this.tray.setAttribute('aria-label', 'The pile');
    const label = el('div', 'build-tray-label');
    label.innerHTML = `${ICONS.pile}<span>The pile</span>`;
    this.items = el('div', 'build-items');
    this.tray.append(label, this.items);

    this.stage = el('div', 'build-stage');
    this.sayLine = el('div', 'build-say');
    this.sayLine.setAttribute('role', 'status');
    this.sayLine.hidden = true;
    this.stage.append(this.sayLine);

    this.chipIcon = el('div', 'build-chip');
    this.chipTag = el('div', 'build-tag');
    for (const c of [this.chipIcon, this.chipTag]) {
      c.setAttribute('aria-hidden', 'true');
      c.hidden = true;
    }
    root.append(head, this.stage, this.tray, this.chipIcon, this.chipTag);
    parent.append(root);

    root.addEventListener('pointerdown', (e) => this.onDown(e));
    root.addEventListener('pointermove', (e) => this.onMove(e));
    root.addEventListener('pointerup', (e) => this.onUp(e));
    root.addEventListener('pointercancel', (e) => this.onCancel(e));
    // A touch screen sends a tap's click to whatever is under the finger after its release: the chooser that release
    // opened, which would take the piece off unasked.
    root.addEventListener('click', (e) => {
      if (this.tapClickUntil && performance.now() < this.tapClickUntil && this.chooser?.contains(e.target as Node)) {
        e.stopPropagation();
        e.preventDefault();
      }
      this.tapClickUntil = 0;
    }, true);
    // A long press on a phone is a drag here, not the page's menu.
    root.addEventListener('contextmenu', (e) => e.preventDefault());

    this.screen = {
      root,
      back: () => this.back(),
      // Start pauses, as everywhere in a run; Esc and B put the piece in hand back, or close the screen.
      startPauses: true,
      escBacks: true,
      initial: () => this.items.querySelector<HTMLElement>('.build-item:not(.empty)') ?? done,
      steer: (dir) => this.steer(dir),
      grab: () => this.grab(),
    };
  }

  get open(): boolean {
    return this.isOpen;
  }

  /** Opens the screen over the raft in its slip (nothing happens without a run). */
  show(): void {
    if (this.isOpen || !this.host.plan()) return;
    this.isOpen = true;
    this.reset();
    this.box = null;
    this.lastBuilt = null;
    this.root.hidden = false;
    document.body.classList.add('build-open');
    this.syncTray();
    this.host.opened(true);
    this.nav.open(this.screen);
  }

  /** Closes it: the bear is the player's again, and the camera eases back to the river's framing. */
  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.reset();
    this.root.hidden = true;
    document.body.classList.remove('build-open');
    this.host.ghost(undefined);
    this.host.frame(null);
    this.host.opened(false);
    this.nav.close(this.screen);
  }

  /** A new run: the tray forgets the last run's pile. */
  newRun(): void {
    this.close();
    this.kinds.clear();
    this.itemsKey = '';
  }

  /** Each frame. `can`: the screen may be open (the player's run, the slip holding the raft, no board up). */
  update(can: boolean, dt: number): void {
    if (this.isOpen && !can) this.close();
    if (!this.isOpen) return;
    const plan = this.host.plan();
    if (!plan) {
      this.close();
      return;
    }
    if (this.sayUntil && performance.now() >= this.sayUntil) this.hush();
    // The last of a kind built in: the hand is empty.
    if (this.hand && !this.pending && this.count(this.hand) <= 0 && this.press?.kind !== 'place') this.putBack();
    this.syncTray();
    const hint = this.hintText();
    if (hint !== this.hintShown) this.hintLine.innerHTML = this.hintShown = hint;
    this.showGhost();
    this.frameCamera(plan, dt);
  }

  /**
   * After every tick of the run (the app, through Game.onTick): the sim's new events say what came of the builds sent,
   * a refusal with its reason, a build or a piece taken off.
   */
  tick(log: EventLog): void {
    if (log !== this.log) {
      this.log = log;
      this.heard = log.all.length;
      this.pending = false;
      return;
    }
    const from = this.heard;
    this.heard = log.all.length;
    this.pending = this.host.waiting() > 0;
    if (!this.isOpen) return;
    for (let k = from; k < log.all.length; k++) {
      const e = log.all[k];
      if (e.type === 'refused') this.refuse(e.why as BuildRefusal, e.op as BuildAction['op'], e.piece as BuildPiece);
      else if (e.type === 'build' || e.type === 'unbuild') this.went(e);
    }
  }

  // ---- What the player does ----------------------------------------------------------------------------------------

  private reset(): void {
    this.closeChooser();
    this.hand = null;
    this.taking = false;
    this.cursor = null;
    this.target = null;
    this.press = null;
    this.dragAt = null;
    this.swallowClick = this.swallowPress = false;
    this.pending = this.host.waiting() > 0;
    this.chipIcon.hidden = this.chipTag.hidden = true;
    this.tray.classList.remove('drop');
    this.hush();
  }

  /** B, Esc, Start: the chooser closes, the piece in hand goes back, or the screen closes. */
  private back(): void {
    if (this.chooser) this.closeChooser();
    else if (this.hand || this.taking) this.putBack();
    else this.close();
  }

  /** Puts the piece in hand back (or stops taking pieces off), the focus on its tray item. */
  private putBack(): void {
    const key = this.hand ? `piece:${this.hand}` : this.taking ? 'take' : '';
    this.hand = null;
    this.taking = false;
    this.cursor = null;
    this.target = null;
    if (key) this.focusItem(key);
  }

  /** A tray item pressed: a tap or a click, or Enter, Space, A or Grab on it (no pointer: `detail` 0). */
  private tapItem(kind: BuildPiece | 'take', e: MouseEvent): void {
    if (this.swallowClick) {
      this.swallowClick = false;
      return;
    }
    this.closeChooser();
    // Pressed again: with a pointer it goes back; with Enter, A or Grab it builds in (or takes off) where the ghost is.
    const keyed = e.detail === 0;
    if (kind === 'take') {
      if (this.taking) {
        if (keyed) this.takeAtTarget();
        else this.putBackSound();
        return;
      }
      this.hand = null;
      this.cursor = null;
      this.taking = true;
      this.target = this.bestTarget(null);
      this.host.sound('select');
      return;
    }
    if (this.hand === kind) {
      if (keyed) this.placeAtCursor();
      else this.putBackSound();
      return;
    }
    if (this.count(kind) <= 0) {
      this.refuse('none left', 'place', kind);
      return;
    }
    const plan = this.host.plan();
    const near = plan && this.cursor ? poseOf(plan, this.cursor) : null;
    this.taking = false;
    this.target = null;
    this.hand = kind;
    this.cursor = this.bestSlot(kind, near);
    this.host.sound('select');
  }

  private putBackSound(): void {
    this.host.sound('back');
    this.putBack();
  }

  /** Grab: picks up the tray item in focus, builds the piece in hand in, or takes off the piece the ghost marks. */
  private grab(): void {
    if (this.chooser) return;
    if (this.hand) this.placeAtCursor();
    else if (this.taking) this.takeAtTarget();
    else {
      const el = document.activeElement;
      if (el instanceof HTMLElement && this.items.contains(el)) el.click();
    }
  }

  /** A direction: moves the ghost, or along the tray. False leaves it to the menu's own focus. */
  private steer(dir: Dir): boolean {
    if (this.chooser || !this.isOpen) return false;
    const plan = this.host.plan();
    if (!plan) return false;
    if (this.hand) {
      if (!this.cursor) this.cursor = this.bestSlot(this.hand, null);
      else {
        // From slot to slot where nothing is built yet: green, or red with a reason worth reading.
        const hand = this.hand;
        const refs = slotsFor(plan, hand).filter((r) => {
          const why = this.host.check({ op: 'place', piece: hand, ...r })?.reason;
          return why !== 'occupied' && why !== 'taken';
        });
        const k = stepFrom(poseOf(plan, this.cursor), dir, refs.map((r) => poseOf(plan, r)));
        if (k >= 0) this.cursor = refs[k];
        if (k >= 0) this.host.sound('move');
      }
      return true;
    }
    if (this.taking) {
      if (!this.target) this.target = this.bestTarget(null);
      else {
        const all = this.targets(plan);
        const k = stepFrom(poseOf(plan, this.target.ref), dir, all.map((t) => poseOf(plan, t.ref)));
        if (k >= 0) this.target = all[k];
        if (k >= 0) this.host.sound('move');
      }
      return true;
    }
    return this.alongTray(dir);
  }

  /** Left and right go along the tray (up and down too, where it stands on its end); false at its ends. */
  private alongTray(dir: Dir): boolean {
    const items = [...this.items.querySelectorAll<HTMLElement>('.build-item')];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return false;
    const upright = getComputedStyle(this.items).flexDirection.startsWith('column');
    const step = dir === 'left' ? -1 : dir === 'right' ? 1 : !upright ? 0 : dir === 'up' ? -1 : 1;
    const next = items[at + step];
    if (!step || !next) return false;
    this.nav.focus(next);
    this.host.sound('move');
    return true;
  }

  private placeAtCursor(): void {
    if (!this.hand) return;
    if (!this.cursor) this.cursor = this.bestSlot(this.hand, null);
    if (this.cursor) this.tryPlace(this.hand, this.cursor);
  }

  private takeAtTarget(): void {
    if (!this.target) this.target = this.bestTarget(null);
    if (this.target) this.tryTake(this.target);
  }

  /** Builds `piece` into `ref` if the sim would have it now; else says why. True if it was sent. */
  private tryPlace(piece: BuildPiece, ref: SlotRef): boolean {
    return this.tryAct({ op: 'place', piece, i: ref.i, j: ref.j, side: ref.side });
  }

  private tryTake(t: Target): boolean {
    return this.tryAct({ op: 'take', piece: t.piece, i: t.ref.i, j: t.ref.j, side: t.ref.side });
  }

  private tryAct(action: BuildAction): boolean {
    if (this.pending) return false;
    const v = this.host.check(action);
    if (!v) return false;
    if (v.reason) {
      this.refuse(v.reason, action.op, action.piece);
      return false;
    }
    this.host.send(action);
    this.pending = true;
    return true;
  }

  /** A build went in or a piece came off: the next slot or piece is picked near it, for the next press. */
  private went(e: SimEvent): void {
    this.hush();
    const plan = this.host.plan();
    if (!plan) return;
    const ref = { i: Number(e.i), j: Number(e.j), side: (e.side ?? null) as SlotRef['side'] };
    this.lastBuilt = e.type === 'build' ? { piece: e.piece as BuildPiece, ref } : null;
    const near = { x: (Number(e.i) - plan.ci) * CELL.size, z: (Number(e.j) - plan.cj) * CELL.size };
    if (this.hand && this.press?.kind !== 'place' && this.count(this.hand) > 0) this.cursor = this.bestSlot(this.hand, near);
    if (this.taking && this.press?.kind !== 'pick') this.target = this.bestTarget(near);
  }

  /** A refusal: the no, and why. */
  private refuse(why: BuildRefusal, op: BuildAction['op'], piece: BuildPiece): void {
    this.host.sound('back');
    this.say(whyText(why, op, piece));
  }

  private say(text: string): void {
    this.sayLine.innerHTML = ICONS.alert;
    const span = document.createElement('span');
    span.textContent = text;
    this.sayLine.append(span);
    this.sayLine.hidden = false;
    // In again from the start, so a second no in a row shows too.
    this.sayLine.classList.remove('build-say-in');
    void this.sayLine.offsetWidth;
    this.sayLine.classList.add('build-say-in');
    this.sayUntil = performance.now() + SAY_MS;
  }

  private hush(): void {
    this.sayLine.hidden = true;
    this.sayUntil = 0;
  }

  // ---- The pointer -------------------------------------------------------------------------------------------------

  private onDown(e: PointerEvent): void {
    this.swallowClick = this.swallowPress = false;
    if (!this.isOpen || this.press || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const t = e.target as Element;
    const touch = e.pointerType !== 'mouse';
    const item = t.closest<HTMLElement>('.build-item');
    if (item) {
      const from = (item.dataset.piece as BuildPiece | undefined) ?? 'take';
      this.press = {
        id: e.pointerId, x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, touch, from, kind: null, moved: false, target: null,
      };
      return;
    }
    // The head, the chooser and their buttons are pressed as controls.
    if (t.closest('.build-head, .build-chooser, .build-tray')) return;
    // A press on the raft: with the chooser up it only closes the chooser.
    if (this.chooser) {
      this.closeChooser();
      this.swallowPress = true;
      return;
    }
    const press: Press = {
      id: e.pointerId, x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, touch, from: 'stage', kind: null, moved: false, target: null,
    };
    this.press = press;
    // With a piece in hand, or pieces coming off, the ghost goes to the press at once and follows it.
    if (this.hand || this.taking) {
      press.kind = this.hand ? 'place' : 'pick';
      this.capture(press);
      this.track(press, e.clientX, e.clientY);
    } else {
      const at = this.host.deckAt(e.clientX, e.clientY);
      const plan = this.host.plan();
      press.target = at && plan ? pieceAt(plan, at) : null;
    }
  }

  private onMove(e: PointerEvent): void {
    if (!this.isOpen) return;
    const p = this.press;
    if (p && e.pointerId === p.id) {
      p.lastX = e.clientX;
      p.lastY = e.clientY;
      if (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) > DRAG_PX) this.startDrag(p);
      if (p.kind) this.track(p, e.clientX, e.clientY);
      return;
    }
    // The mouse over the raft, a button up: the piece in hand, or the piece to take off, follows it.
    if (!p && e.pointerType === 'mouse' && (this.hand || this.taking) && !this.overControls(e.target)) {
      const plan = this.host.plan();
      if (!plan) return;
      if (this.hand) {
        const slot = this.slotUnder(plan, this.hand, e.clientX, e.clientY);
        if (slot) this.cursor = slot;
      } else {
        const t = this.pieceUnder(plan, e.clientX, e.clientY);
        if (t) this.target = t;
      }
    }
  }

  /** A press moved far enough to be a drag: a piece off the tray, or a built piece off the raft. */
  private startDrag(p: Press): void {
    p.moved = true;
    if (p.kind) return;
    if (p.from === 'take') return;
    if (p.from === 'stage') {
      if (!p.target) return;
      // A built piece taken hold of: it shows where it is, and goes to the pile if it is let go over the tray.
      this.closeChooser();
      p.kind = 'take';
    } else {
      if (this.count(p.from) <= 0) return;
      this.closeChooser();
      this.taking = false;
      this.target = null;
      this.hand = p.from;
      this.cursor = null;
      p.kind = 'place';
    }
    this.capture(p);
  }

  /** Follows a drag: the piece on the page (above a finger), its ghost at the slot under it. */
  private track(p: Press, x: number, y: number): void {
    const lift = p.touch && p.moved ? FINGER_LIFT : 0;
    this.dragAt = { x, y: y - lift };
    const plan = this.host.plan();
    if (!plan) return;
    if (p.kind === 'place' && this.hand) this.cursor = this.slotUnder(plan, this.hand, x, y - lift);
    else if (p.kind === 'pick') this.target = this.pieceUnder(plan, x, y - lift);
    else if (p.kind === 'take') this.tray.classList.toggle('drop', this.overTray(x, y));
  }

  private onUp(e: PointerEvent): void {
    if (this.swallowPress) {
      this.swallowPress = false;
      return;
    }
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    this.press = null;
    this.release(p);
    this.dragAt = null;
    this.tray.classList.remove('drop');
    if (!p.kind) {
      // A tap. One on a tray item is its click (tapItem); one on the raft shows what is built there.
      if (p.from === 'stage') this.tapStage(p.x, p.y);
      return;
    }
    if (p.from !== 'stage') this.swallowClick = true;
    // Where it was last moved to: some touch screens report a lifted finger somewhere else.
    const overTray = this.overTray(p.lastX, p.lastY);
    if (p.kind === 'place') {
      const piece = this.hand;
      const offTray = p.from !== 'stage';
      // Let go over the tray, or away from the raft: it goes back.
      if (piece && this.cursor && !overTray) this.tryPlace(piece, this.cursor);
      else if (offTray) this.host.sound('back');
      if (offTray) this.putBack();
    } else if (p.kind === 'take') {
      if (overTray && p.target) this.tryTake(p.target);
      else this.host.sound('back');
    } else if (p.kind === 'pick' && this.target) {
      this.tryTake(this.target);
    }
  }

  private onCancel(e: PointerEvent): void {
    this.swallowPress = false;
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    this.press = null;
    this.release(p);
    this.dragAt = null;
    this.tray.classList.remove('drop');
    if (p.kind === 'place' && p.from !== 'stage') this.putBack();
  }

  private capture(p: Press): void {
    try {
      this.root.setPointerCapture(p.id);
    } catch {
      // The pointer is already gone: its up or cancel comes anyway.
    }
  }

  private release(p: Press): void {
    if (this.root.hasPointerCapture?.(p.id)) this.root.releasePointerCapture(p.id);
  }

  /** A tap on the raft with nothing in hand: what is built there, to take off. */
  private tapStage(x: number, y: number): void {
    const plan = this.host.plan();
    const at = this.host.deckAt(x, y);
    if (!plan || !at) return;
    const t = pieceAt(plan, at);
    if (!t) return;
    this.openChooser(builtAt(plan, t.ref.i, t.ref.j), x, y);
    if (this.chooser) this.tapClickUntil = performance.now() + TAP_CLICK_MS;
  }

  private overTray(x: number, y: number): boolean {
    const r = this.tray.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }

  private overControls(target: EventTarget | null): boolean {
    return target instanceof Element && target.closest('.build-head, .build-tray, .build-chooser') !== null;
  }

  /** The slot for `piece` nearest the deck under a point on the page, within reach of it; null with none. */
  private slotUnder(plan: RaftPlan, piece: BuildPiece, x: number, y: number): SlotRef | null {
    const at = this.host.deckAt(x, y);
    if (!at) return null;
    return slotNear(plan, piece, at, mountOf(piece) === 'edge' ? NEAR_EDGE : NEAR_CELL);
  }

  private pieceUnder(plan: RaftPlan, x: number, y: number): Target | null {
    const at = this.host.deckAt(x, y);
    return at ? pieceAt(plan, at) : null;
  }

  // ---- The chooser: what is built on a cell, to take off -----------------------------------------------------------

  private openChooser(built: Target[], x: number, y: number): void {
    this.closeChooser();
    if (!built.length) return;
    this.chooserMark = null;
    const box = el('div', 'build-chooser');
    const head = el('div', 'build-chooser-head');
    head.textContent = 'Take off';
    box.append(head);
    let first: HTMLElement | null = null;
    for (const b of built) {
      const v = this.host.check({ op: 'take', piece: b.piece, i: b.ref.i, j: b.ref.j, side: b.ref.side });
      const why = !v ? 'closed' : v.reason;
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'build-choice';
      // The sound comes from what the sim makes of it: the piece coming off, or the no.
      row.dataset.sound = 'none';
      const icon = el('span', 'build-choice-icon');
      icon.innerHTML = pieceIcon(b.piece);
      const main = el('span', 'build-choice-main');
      const name = document.createElement('b');
      name.textContent = pieceName(b.piece);
      const note = document.createElement('small');
      note.textContent = why ? whyText(why, 'take', b.piece) : 'Back onto the pile';
      main.append(name, note);
      row.append(icon, main);
      if (why) {
        // Faded, but pressable, so the screen can say why.
        row.classList.add('off');
        row.setAttribute('aria-disabled', 'true');
      } else {
        first ??= row;
      }
      row.addEventListener('click', () => {
        // Asked again on the press: the raft may have changed since the chooser opened.
        if (this.tryTake(b)) this.closeChooser();
        else nope(row);
      });
      // The ghost marks the piece of the row in focus or under the pointer.
      row.addEventListener('focus', () => (this.chooserMark = b));
      row.addEventListener('pointerenter', () => (this.chooserMark = b));
      if (!why && !this.chooserMark) this.chooserMark = b;
      box.append(row);
    }
    this.chooserMark ??= built[0];
    this.root.append(box);
    this.chooser = box;
    // Beside the tap where it fits, else above or below it, inside the part of the screen over the raft: never on the
    // tap, where the finger is.
    const r = this.root.getBoundingClientRect(), s = this.stage.getBoundingClientRect();
    const w = box.offsetWidth, h = box.offsetHeight, g = CHOOSER_GAP, m = 8;
    const clampX = (v: number) => Math.min(Math.max(v, s.left + m), s.right - w - m);
    const clampY = (v: number) => Math.min(Math.max(v, s.top + m), s.bottom - h - m);
    let left: number, top: number;
    if (x + g + w <= s.right - m) [left, top] = [x + g, clampY(y - h / 2)];
    else if (x - g - w >= s.left + m) [left, top] = [x - g - w, clampY(y - h / 2)];
    else if (y - g - h >= s.top + m) [left, top] = [clampX(x - w / 2), y - g - h];
    else [left, top] = [clampX(x - w / 2), clampY(y + g)];
    box.style.left = `${Math.max(m, left - r.left)}px`;
    box.style.top = `${Math.max(m, top - r.top)}px`;
    this.nav.focus(first ?? box.querySelector<HTMLElement>('.build-choice'));
  }

  private closeChooser(): void {
    if (!this.chooser) return;
    const had = this.chooser.contains(document.activeElement);
    this.chooser.remove();
    this.chooser = null;
    this.chooserMark = null;
    if (had) this.nav.refresh();
  }

  // ---- Where the ghost goes ----------------------------------------------------------------------------------------

  /** The slot for `piece` to start a ghost at: a valid one before any other, then the nearest `near` (or the middle). */
  private bestSlot(piece: BuildPiece, near: { x: number; z: number } | null): SlotRef | null {
    const plan = this.host.plan();
    if (!plan) return null;
    const from = near ?? middle(plan);
    let best: SlotRef | null = null, bestD = Infinity, bestValid = false;
    for (const ref of slotsFor(plan, piece)) {
      const valid = this.host.check({ op: 'place', piece, i: ref.i, j: ref.j, side: ref.side })?.reason === null;
      const p = poseOf(plan, ref);
      const d = (p.x - from.x) ** 2 + (p.z - from.z) ** 2;
      if ((valid && !bestValid) || (valid === bestValid && d < bestD)) {
        best = ref;
        bestD = d;
        bestValid = valid;
      }
    }
    return best;
  }

  /**
   * The built piece to start taking off at: one that may come off before any other; of those, the piece built last
   * on this screen (to undo it), then one that leaves the oar where it is, then one at the raft's edge (fewest
   * neighbours), then the nearest `near` (or the middle).
   */
  private bestTarget(near: { x: number; z: number } | null): Target | null {
    const plan = this.host.plan();
    if (!plan) return null;
    const from = near ?? middle(plan);
    const cells = new Set(plan.cells.map((c) => `${c.i},${c.j}`));
    const last = this.lastBuilt;
    let best: Target | null = null, bestScore: number[] = [];
    for (const t of this.targets(plan)) {
      const valid = this.host.check({ op: 'take', piece: t.piece, i: t.ref.i, j: t.ref.j, side: t.ref.side })?.reason === null;
      const isLast = last !== null && last.piece === t.piece && last.ref.i === t.ref.i && last.ref.j === t.ref.j && last.ref.side === t.ref.side;
      const movesOar = checkTakeOff(plan, t.piece, t.ref).tiller !== null;
      let around = 0;
      if (isFloatPiece(t.piece)) {
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (cells.has(`${t.ref.i + di},${t.ref.j + dj}`)) around++;
      }
      const p = poseOf(plan, t.ref);
      // Smaller is better, compared in order.
      const score = [valid ? 0 : 1, isLast ? 0 : 1, movesOar ? 1 : 0, around, (p.x - from.x) ** 2 + (p.z - from.z) ** 2];
      if (!best || before(score, bestScore)) {
        best = t;
        bestScore = score;
      }
    }
    return best;
  }

  /** What the ghost can mark to take off: each cell's top piece (what is on its deck, else the cell), and each bumper. */
  private targets(plan: RaftPlan): Target[] {
    const out: Target[] = [];
    for (const c of plan.cells) {
      const top = builtAt(plan, c.i, c.j).find((b) => b.ref.side === null && b.piece !== 'tiller');
      if (top) out.push(top);
    }
    for (const f of plan.fittings) if (f.side !== null) out.push({ piece: f.kind, ref: { i: f.i, j: f.j, side: f.side } });
    return out;
  }

  /** Hands the view the ghost (green or red by what the sim would say), and puts the chip and the tag with it. */
  private showGhost(): void {
    const p = this.press;
    let action: BuildAction | null = null;
    if (this.hand && this.cursor) action = { op: 'place', piece: this.hand, ...this.cursor };
    const marked = p?.kind === 'take' ? p.target : this.chooser ? this.chooserMark : this.taking ? this.target : null;
    if (!action && marked) action = { op: 'take', piece: marked.piece, ...marked.ref };
    const v = action ? this.host.check(action) : null;
    this.host.ghost(v && action ? { slot: { ...v.slot, valid: v.reason === null }, over: action.op === 'take' } : null);
    // Through a drag the piece rides above the pointer and the tag sits below it (above the piece, with a finger under
    // the pointer), the ghost in sight between them; otherwise a red ghost has its reason over it (the chooser says its
    // own).
    const dragging = (p?.kind === 'place' || p?.kind === 'take') && this.dragAt !== null;
    const why = v?.reason && action && !this.chooser ? whyText(v.reason, action.op, action.piece) : '';
    const toPile = p?.kind === 'take' && this.tray.classList.contains('drop') && !why;
    const r = this.root.getBoundingClientRect();
    const piece = (p?.kind === 'take' ? p.target?.piece : this.hand) ?? null;
    const shown = dragging && piece ? piece : '';
    this.chipIcon.hidden = !shown;
    if (shown && this.dragAt) {
      if (this.chipIcon.dataset.piece !== shown) {
        this.chipIcon.dataset.piece = shown;
        this.chipIcon.innerHTML = pieceIcon(shown);
      }
      place(this.chipIcon, this.dragAt.x - r.left, this.dragAt.y - r.top);
    }
    const tag = why || (toPile ? 'Back onto the pile' : '');
    let at: { x: number; y: number } | null = null;
    if (tag && dragging) at = this.dragAt;
    else if (tag && v) at = this.host.screenAt(v.slot.x, v.slot.z, TAG_HEIGHT);
    this.chipTag.hidden = !at;
    if (!at) return;
    if (this.chipTag.textContent !== tag) this.chipTag.textContent = tag;
    this.chipTag.classList.toggle('ok', toPile);
    this.chipTag.classList.toggle('below', dragging && !p?.touch);
    this.chipTag.classList.toggle('high', dragging && !!p?.touch);
    // All of it on the screen, by a slot at its edge too (it is centred on its point).
    const half = this.chipTag.offsetWidth / 2 + 8;
    place(this.chipTag, Math.min(Math.max(at.x - r.left, half), r.width - half), at.y - r.top);
  }

  /** The camera over the raft and the cells round it, in the part of the screen the tray and the head leave clear. */
  private frameCamera(plan: RaftPlan, dt: number): void {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const c of plan.cells) {
      const x = (c.i - plan.ci) * CELL.size, z = (c.j - plan.cj) * CELL.size;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    if (x0 > x1) return;
    // Half a cell to each cell's edge, and a cell more all round, where the next ones may go.
    const m = CELL.size * 1.5;
    const goal = { x0: x0 - m, x1: x1 + m, z0: z0 - m, z1: z1 + m };
    const box = this.box;
    if (!box) this.box = goal;
    else {
      const k = 1 - Math.exp(-FRAME_FOLLOW * Math.max(0, dt));
      box.x0 += (goal.x0 - box.x0) * k;
      box.x1 += (goal.x1 - box.x1) * k;
      box.z0 += (goal.z0 - box.z0) * k;
      box.z1 += (goal.z1 - box.z1) * k;
    }
    const c = this.host.canvas(), s = this.stage.getBoundingClientRect();
    if (c.width < 1 || c.height < 1 || s.width < 1 || s.height < 1) return;
    const fx = (v: number) => Math.min(1, Math.max(0, (v - c.left) / c.width));
    const fy = (v: number) => Math.min(1, Math.max(0, (v - c.top) / c.height));
    this.host.frame({ box: { ...this.box! }, rect: { left: fx(s.left), top: fy(s.top), right: fx(s.right), bottom: fy(s.bottom) } });
  }

  // ---- The tray ----------------------------------------------------------------------------------------------------

  private count(piece: BuildPiece): number {
    let n = 0;
    for (const p of this.host.pile()) if (p.piece === piece) n++;
    return n;
  }

  /** The tray's items as the pile has them: rebuilt when the kinds change, otherwise only their counts and marks. */
  private syncTray(): void {
    const counts = new Map<BuildPiece, number>();
    for (const p of this.host.pile()) counts.set(p.piece, (counts.get(p.piece) ?? 0) + 1);
    for (const k of counts.keys()) this.kinds.add(k);
    const kinds = PIECE_ORDER.filter((k) => this.kinds.has(k));
    const key = kinds.join(',');
    if (key !== this.itemsKey) {
      this.itemsKey = key;
      const focused = (document.activeElement as HTMLElement | null)?.dataset?.key ?? '';
      this.items.replaceChildren(...kinds.map((k) => this.item(k)), this.item('take'));
      if (focused) this.focusItem(focused);
      if (this.isOpen) this.nav.refresh();
    }
    for (const node of this.items.querySelectorAll<HTMLElement>('.build-item')) {
      const kind = node.dataset.piece as BuildPiece | undefined;
      if (kind) {
        const n = counts.get(kind) ?? 0;
        const badge = node.querySelector('.build-count')!;
        if (badge.textContent !== String(n)) badge.textContent = String(n);
        node.classList.toggle('empty', n === 0);
        node.classList.toggle('held', this.hand === kind);
        node.setAttribute('aria-label', `${pieceName(kind)}: ${n} on the pile`);
        node.setAttribute('aria-pressed', String(this.hand === kind));
      } else {
        node.classList.toggle('held', this.taking);
        node.setAttribute('aria-pressed', String(this.taking));
      }
    }
  }

  private item(kind: BuildPiece | 'take'): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `build-item${kind === 'take' ? ' take' : ''}`;
    b.dataset.key = kind === 'take' ? 'take' : `piece:${kind}`;
    if (kind === 'take') {
      b.innerHTML = `<span class="build-item-icon">${ICONS.back}</span><span class="build-item-name">Take off</span>`;
      b.title = 'Take a piece off the raft, back onto the pile';
    } else {
      b.dataset.piece = kind;
      b.innerHTML = `<span class="build-item-icon">${pieceIcon(kind)}</span><span class="build-item-name">${pieceName(kind)}</span>` +
        '<span class="build-count">0</span>';
      b.title = `${pieceName(kind)}: ${PIECE_NOTES[kind] ?? ''}`;
    }
    // Its sounds are its own: a pick-up, a putting back, or what the sim makes of a build.
    b.dataset.sound = 'none';
    b.addEventListener('click', (e) => this.tapItem(kind, e));
    return b;
  }

  private focusItem(key: string): void {
    const node = this.root.querySelector<HTMLElement>(`[data-key="${key}"]`);
    if (node) this.nav.focus(node);
  }

  /** What the controls do now, in the head: with the player's keys or buttons where they use them. */
  private hintText(): string {
    const d = this.host.device();
    const pad = d === 'gamepad', keys = d === 'keyboard';
    const ok = pad ? '<span class="pad pad-a">A</span>' : '<span class="key">Enter</span>';
    const no = pad ? '<span class="pad pad-b">B</span>' : '<span class="key">Esc</span>';
    const moves = pad ? 'The stick moves it' : 'The arrows move it';
    const p = this.press;
    if (p?.kind === 'place') return 'Let go over a green spot to build it in';
    if (p?.kind === 'take') return 'Let go over the pile to take it off';
    const tap = d === 'mouse' ? 'click' : 'tap';
    if (this.hand) {
      const what = PIECE_NOTES[this.hand];
      const note = what ? `${pieceName(this.hand)} – ${what[0].toLowerCase()}${what.slice(1)}` : pieceName(this.hand);
      return pad || keys ? `${note} · ${moves} · ${ok} builds it in · ${no} puts it back` : `${note} · ${tap} a green spot to build it in`;
    }
    if (this.taking) return pad || keys ? `${moves} · ${ok} takes it off · ${no} stops` : `${cap(tap)} a piece on the raft to take it off`;
    if (pad || keys) return `${ok} picks a piece up · ${no} when you are done`;
    return `Drag a piece onto the raft · ${tap} one on the raft to take it off`;
  }
}

/** Why a build does not go through, as the screen says it. */
export function whyText(why: BuildRefusal, op: BuildAction['op'], piece: BuildPiece): string {
  const name = pieceName(piece).toLowerCase();
  switch (why) {
    case 'occupied': return 'There is a float there already';
    case 'apart': return 'It has to go beside the raft';
    case 'too big': return `The raft is as big as it gets: ${BUILD.maxCols} by ${BUILD.maxRows}`;
    case 'no float': return piece === 'bumper' ? 'A bumper hangs from a float' : `A ${name} needs a float under it`;
    case 'inner edge': return 'A bumper goes on an outside edge';
    case 'taken': return 'Something is fitted there already';
    case 'tiller':
      if (op === 'take') return piece === 'tiller' ? 'The tiller stays: every raft has one' : 'The oar has nowhere to go from there';
      return 'The bear steers from there';
    case 'one tiller': return 'The raft has its tiller';
    case 'bumper': return 'A bumper is in the way';
    case 'jetty': return 'That side is against the jetty';
    case 'wrong slot': return 'It does not go there';
    case 'not there': return 'There is no such piece there';
    case 'fitted': return 'Take off what is fitted to it first';
    case 'split': return 'The raft would come apart';
    case 'too few': return `A raft needs at least ${DAMAGE.minCells} floats`;
    case 'closed': return 'The raft has left the slip';
    case 'none left': return `No ${name} left on the pile`;
    case 'bear': return 'The bear is in the way';
    case 'cargo': return op === 'take' && piece === 'net' ? 'The net holds a parcel' : 'Something is lying there';
    case 'pile full': return 'The pile has no room for it';
    default: return 'It does not go there';
  }
}

/**
 * The built piece under a point on the deck (raft frame), to take off: a bumper whose middle is within EDGE_PICK of
 * it, else the cell under it, the piece on its deck first. Never the tiller (it never comes off; the chooser names it).
 */
function pieceAt(plan: RaftPlan, at: { x: number; z: number }): Target | null {
  let best: Target | null = null, bestD = EDGE_PICK * EDGE_PICK;
  for (const f of plan.fittings) {
    if (f.side === null) continue;
    const p = poseOf(plan, f);
    const d = (p.x - at.x) ** 2 + (p.z - at.z) ** 2;
    if (d < bestD) {
      best = { piece: f.kind, ref: { i: f.i, j: f.j, side: f.side } };
      bestD = d;
    }
  }
  if (best) return best;
  const i = Math.round(at.x / CELL.size + plan.ci), j = Math.round(at.z / CELL.size + plan.cj);
  return builtAt(plan, i, j).find((b) => b.ref.side === null && b.piece !== 'tiller') ?? null;
}

/** Whether score `a` comes before `b`: the first place they differ decides. */
function before(a: readonly number[], b: readonly number[]): boolean {
  for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return a[k] < b[k];
  return false;
}

/** The middle of the raft's cells, in its frame. */
function middle(plan: RaftPlan): { x: number; z: number } {
  let x = 0, z = 0;
  for (const c of plan.cells) {
    x += (c.i - plan.ci) * CELL.size;
    z += (c.j - plan.cj) * CELL.size;
  }
  const n = Math.max(1, plan.cells.length);
  return { x: x / n, z: z / n };
}

/**
 * Of `options` (points on the deck), the one a press of `dir` goes to from `from`: up the screen is toward the bow
 * (the build camera keeps it so). The nearest that way wins, a step straight that way before one off to the side.
 * -1 with none that way.
 */
export function stepFrom(from: { x: number; z: number }, dir: Dir, options: readonly { x: number; z: number }[]): number {
  const d = DIRS[dir];
  let best = -1, bestScore = Infinity;
  options.forEach((o, k) => {
    const dx = o.x - from.x, dz = o.z - from.z;
    const along = dx * d.x + dz * d.z;
    if (along < 0.2) return;
    const score = along + 2 * Math.abs(dx * d.z - dz * d.x);
    if (score < bestScore) {
      bestScore = score;
      best = k;
    }
  });
  return best;
}

function cap(s: string): string {
  return s[0].toUpperCase() + s.slice(1);
}

/** Puts an absolutely placed element's anchor (its CSS transform says which of its points) at x, y. */
function place(node: HTMLElement, x: number, y: number): void {
  node.style.left = `${Math.round(x)}px`;
  node.style.top = `${Math.round(y)}px`;
}

/** Shakes a control that was pressed for nothing. */
function nope(node: HTMLElement): void {
  node.classList.remove('nope');
  void node.offsetWidth;
  node.classList.add('nope');
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = className;
  return e;
}
