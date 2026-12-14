// The heads-up display (docs/LOOK.md §9): the river strip (the run's stretches, docks, landings, falls and the
// harbour, with the bear's raft moving along it), the distance and speed with the wind beside them, a hint for what
// the controls do now, the pause and sound buttons, the pause card and the end-of-run postcard, plus the debug panel
// with ?debug. Plain DOM over the canvas; it reads observations and never touches the sim. The cards are screens for
// the menu navigation (nav.ts), so a gamepad, the keyboard or a finger can work them.
import type { Observation } from '../sim/observe.ts';
import type { Outcome } from '../sim/sim.ts';
import { LIVE } from '../sim/rules/cargo.ts';
import type { Action } from '../game/bindings.ts';
import type { InputDevice } from '../game/input.ts';
import type { TillerMode } from '../game/steer.ts';
import { BEAR, ICONS, MARKS, POSTMARK } from './art.ts';
import { type Course, courseOf, type RunInfo } from './course.ts';
import type { MenuNav, Screen } from './nav.ts';
import { Toasts } from './toasts.ts';
import { windGauge } from './weather.ts';

type Tone = 'good' | 'meh' | 'bad';

const ENDINGS: Record<Outcome, { title: string; line: string; stamp: string; tone: Tone }> = {
  finished: { title: 'Made it!', line: 'The raft reached the harbour.', stamp: 'Arrived', tone: 'good' },
  timeout: { title: 'Out of time', line: 'The day ran out before the river did.', stamp: 'Late', tone: 'meh' },
  stuck: { title: 'Stuck', line: 'The raft ran aground and stayed there.', stamp: 'Stuck', tone: 'meh' },
  sunk: { title: 'Sunk', line: 'More aboard than the floats could hold: the raft went under.', stamp: 'Sunk', tone: 'bad' },
  capsized: { title: 'Capsized', line: 'The raft tipped over.', stamp: 'Tipped', tone: 'bad' },
  wrecked: { title: 'Wrecked', line: 'The rocks broke the raft apart.', stamp: 'Wrecked', tone: 'bad' },
  outside: { title: 'Lost the river', line: 'The raft left the water. That should not happen: please send the replay.', stamp: 'Lost', tone: 'bad' },
  broken: { title: 'Something broke', line: 'The simulation hit an impossible state. Please send the replay.', stamp: 'Error', tone: 'bad' },
};

/** What the bear is doing at the mast or the anchor (sim/raft/rig.ts statuses). */
const STATION_WORK: Record<string, string> = {
  setting: 'Setting the sail', striking: 'Striking the sail: the mast lowers along the deck',
  dropping: 'Dropping the anchor', raising: 'Hauling up the anchor',
  set: 'The sail is set', struck: 'The sail is struck', down: 'At anchor', dragging: 'The anchor drags: the water is too fast to hold',
  up: 'The anchor is aboard',
};

/**
 * The rig in a word beside the speed: the sail's state while the bear is at or by the mast, the anchor's at or by
 * the anchor, and whenever the raft lies at anchor; else nothing.
 */
function rigWord(obs: Observation): string {
  const b = obs.bear;
  const at = b.station === 'mast' || b.station === 'anchor' ? { name: b.station, status: b.stationStatus } :
    b.nearUsable === 'mast' || b.nearUsable === 'anchor' ? { name: b.nearUsable, status: b.nearStatus } : null;
  if (at?.name === 'mast') return at.status === 'set' || at.status === 'setting' ? 'sail set' : 'sail struck';
  if (at?.name === 'anchor' && (at.status === 'up' || at.status === 'raising')) return 'anchor up';
  if (at?.name === 'anchor' || obs.rig?.anchored) return obs.rig?.dragging ? 'anchor dragging' : 'at anchor';
  return '';
}

/** Seconds of run time the opening hint (how to move) stays up; the hints for what is near stay whenever they fit. */
const OPENING_HINT_S = 14;
/** ms between the run ending and its postcard, so the crash or the arrival can be seen. */
const END_DELAY_MS = 1100;

export interface HudActions {
  resume(): void;
  settings(): void;
  /** This river again, from the top (the pause card). */
  restart(): void;
  /** Another run (the end card): a new river unless the seed is fixed. */
  again(): void;
  title(): void;
  pause(): void;
  mute(): void;
  /** The build screen, at the post office (src/ui/builder.ts). */
  build(): void;
}

/** What the app knows about a run that ended: whether it set a record, and how it stands on the day's river. */
export interface EndNote {
  newBest: boolean;
  /**
   * A run on a day's river (game/daily.ts), on the player's own run: which ("Today's river", or yesterday's for a run
   * that went on past midnight), that day's best after it, and whether this run went further than an earlier one on it.
   */
  daily?: { name: string; best: number; newBest: boolean } | null;
}

const noop = () => {};

export class Hud {
  readonly root: HTMLDivElement;
  actions: HudActions = { resume: noop, settings: noop, restart: noop, again: noop, title: noop, pause: noop, mute: noop, build: noop };
  /** Set by the app: the cards open as menu screens. */
  nav: MenuNav | null = null;
  /** The key or button bound to an action, as a keycap for the hints ('' on touch). */
  glyph: (action: Action) => string = () => '';
  /** Asked once, when a run's postcard is built. */
  endNote: (obs: Observation) => EndNote = () => ({ newBest: false });
  /** Asked once too: more for the postcard, under its numbers (the run's summary: ui/summary.ts). */
  endExtra: ((obs: Observation) => HTMLElement | null) | null = null;
  device: InputDevice = 'keyboard';
  hints = true;
  /** How the stick works the tiller (Settings > Controls), for its hint. */
  tiller: TillerMode = 'point';
  readonly pauseScreen: Screen;
  readonly endScreen: Screen;
  private readonly strip: HTMLDivElement;
  private readonly track: HTMLDivElement;
  private readonly fill: HTMLDivElement;
  private readonly raft: HTMLDivElement;
  private readonly label: HTMLDivElement;
  private readonly labelMain: HTMLSpanElement;
  private readonly wind: HTMLSpanElement;
  private readonly windArrow: HTMLSpanElement;
  private readonly windText: HTMLSpanElement;
  private windShown = '';
  /** The arrow's turn (degrees), kept unwrapped so it turns the short way round. */
  private windDeg = 0;
  private readonly hint: HTMLDivElement;
  /** What the encounters did: a crate's coins, a toll, an otter's fare, a theft, the race. */
  private readonly toasts = new Toasts();
  private readonly muteButton: HTMLButtonElement;
  /** Opens the build screen, while the post office's slip holds the raft (setBuild). */
  private readonly buildButton: HTMLButtonElement;
  private buildKey = '';
  private readonly pauseLine: HTMLParagraphElement;
  private readonly endCard: HTMLDivElement;
  private readonly debugPanel: HTMLPreElement | null;
  private course: Course | null = null;
  private labelText = '';
  private hintText = '';
  private progress = -1;
  private shownOutcome: Outcome | null = null;
  private endDue = 0;
  private endObs: Observation | null = null;
  private paused = false;
  private replayLink: string | null = null;
  /** The run's rules were changed with the debug menu: the end card says so. */
  private tuned = false;
  /** The run time (s) the bear was first free to move, no board open (game.ts holds it still then); -1 till then. */
  private freeAt = -1;
  private seenTime = -1;

  constructor(parent: HTMLElement, debug: boolean) {
    this.root = el('div', 'hud');
    this.strip = el('div', 'strip');
    this.strip.setAttribute('aria-hidden', 'true');
    this.track = el('div', 'strip-track');
    this.fill = el('div', 'strip-fill');
    this.track.append(this.fill);
    this.raft = el('div', 'strip-raft');
    this.raft.innerHTML = BEAR;
    this.strip.append(this.track, this.raft);
    this.label = el('div', 'hud-label');
    this.labelMain = el('span', 'hud-label-main');
    // The wind beside the speed: an arrow the way it blows on the screen, how hard, and whether it holds the raft back.
    this.wind = el('span', 'hud-wind');
    this.wind.hidden = true;
    this.windArrow = el('span', 'hud-wind-arrow');
    this.windArrow.innerHTML = ICONS.arrow;
    this.windText = el('span', 'hud-wind-text');
    this.wind.append(this.windArrow, this.windText);
    this.label.append(this.labelMain, this.wind);
    this.hint = el('div', 'hud-hint');
    this.hint.hidden = true;
    const buttons = el('div', 'hud-buttons');
    this.muteButton = iconButton('hud-btn hud-mute', ICONS.soundOn, 'Sound on or off', () => this.actions.mute());
    this.muteButton.dataset.sound = 'toggle';
    const pause = iconButton('hud-btn hud-pause', ICONS.pause, 'Pause', () => this.actions.pause());
    buttons.append(this.muteButton, pause);
    this.buildButton = textButton('btn primary small hud-build', ICONS.hammer, 'Build', () => this.actions.build());
    this.buildButton.setAttribute('aria-label', 'Build the raft');
    this.buildButton.dataset.sound = 'start';
    this.buildButton.hidden = true;
    this.debugPanel = debug ? document.createElement('pre') : null;
    if (this.debugPanel) this.debugPanel.className = 'hud-debug';
    this.root.append(this.strip, this.label, this.hint, this.toasts.root, buttons, this.buildButton);
    if (this.debugPanel) this.root.append(this.debugPanel);

    // The pause card.
    const pauseRoot = el('div', 'screen dim');
    pauseRoot.hidden = true;
    const pauseCard = el('div', 'card pause-card screen-in');
    pauseCard.innerHTML = '<h1>Paused</h1>';
    this.pauseLine = document.createElement('p');
    const menu = el('div', 'menu');
    const resume = textButton('btn primary big', ICONS.play, 'Resume', () => this.actions.resume());
    resume.dataset.sound = 'back';
    menu.append(
      resume,
      textButton('btn', ICONS.gear, 'Settings', () => this.actions.settings()),
      textButton('btn', ICONS.again, 'Restart river', () => this.actions.restart()),
      textButton('btn', ICONS.home, 'Title', () => this.actions.title()),
    );
    pauseCard.append(this.pauseLine, menu);
    pauseRoot.append(pauseCard);
    this.pauseScreen = { root: pauseRoot, back: () => this.actions.resume(), initial: () => resume };

    // The end card.
    const endRoot = el('div', 'screen dim');
    endRoot.hidden = true;
    this.endCard = el('div', 'card end-card screen-in');
    endRoot.append(this.endCard);
    this.endScreen = { root: endRoot, back: null, initial: () => this.endCard.querySelector<HTMLElement>('.btn.primary') };

    parent.append(this.root, pauseRoot, endRoot);
  }

  update(obs: Observation, run: RunInfo): void {
    if (!this.course || this.course.river !== run.river) this.setCourse(courseOf(run));
    const course = this.course!;
    const progress = Math.max(0, Math.min(1, obs.raft.s / course.finish));
    if (Math.abs(progress - this.progress) > 0.0005) {
      this.progress = progress;
      this.fill.style.width = `${(progress * 100).toFixed(2)}%`;
      this.raft.style.left = `${(progress * 100).toFixed(2)}%`;
    }
    const rig = rigWord(obs);
    const label = `<b>${Math.max(0, Math.round(obs.raft.s))} m</b> <span class="of">of ${Math.round(course.finish)}</span> · ${obs.raft.speed.toFixed(1)} m/s` +
      (rig ? ` · <span class="hud-rig">${rig}</span>` : '');
    if (label !== this.labelText) this.labelMain.innerHTML = this.labelText = label;
    this.updateWind(obs);
    // A new run starts its clock again. While a board is open the controls work its screen, not the bear: no hint.
    if (obs.time < this.seenTime) this.freeAt = -1;
    this.seenTime = obs.time;
    const board = obs.post?.board ?? null;
    if (this.freeAt < 0 && !board) this.freeAt = obs.time;
    if (run.events) this.toasts.update(run.events, obs.time, board !== null);
    const hint = this.hints && !obs.outcome && !board ? this.hintFor(obs) : '';
    if (hint !== this.hintText) {
      this.hintText = hint;
      this.hint.innerHTML = hint;
      this.hint.hidden = hint === '';
    }
    const outcome = obs.outcome as Outcome | null;
    if (outcome !== this.shownOutcome) {
      this.shownOutcome = outcome;
      if (outcome) {
        this.endDue = performance.now() + END_DELAY_MS;
        this.endObs = obs;
      } else {
        this.endDue = 0;
        this.endObs = null;
        this.showEnd(null);
      }
    }
    if (this.endDue && performance.now() >= this.endDue) {
      this.endDue = 0;
      this.showEnd(this.endObs ? obs : null);
    }
    if (this.paused) this.pauseLine.textContent = `River No. ${obs.seed} · ${Math.round(obs.raft.s)} of ${Math.round(course.finish)} m`;
  }

  /** The wind gauge: hidden in a calm; its text rewritten and its arrow turned only when they change. */
  private updateWind(obs: Observation): void {
    const w = obs.weather ? windGauge(obs.weather.wind, obs.viewYaw) : null;
    const show = w !== null && w.show;
    if (this.wind.hidden === show) this.wind.hidden = !show;
    if (!w || !show) return;
    const text = `${w.speed} m/s <span class="hud-wind-word">${w.word}</span>`;
    if (text !== this.windShown) {
      this.windShown = text;
      this.windText.innerHTML = text;
      this.wind.classList.toggle('head', w.word === 'headwind');
    }
    const turn = ((w.deg - this.windDeg + 540) % 360) - 180;
    if (Math.abs(turn) > 2) {
      this.windDeg += turn;
      this.windArrow.style.transform = `rotate(${this.windDeg.toFixed(0)}deg)`;
    }
  }

  private setCourse(course: Course): void {
    this.course = course;
    this.progress = -1;
    for (const old of this.strip.querySelectorAll('.strip-mark')) old.remove();
    for (const old of this.track.querySelectorAll('.strip-stretch')) old.remove();
    course.stretches.forEach((s, i) => {
      if (i % 2 === 0) return;
      const band = el('div', 'strip-stretch');
      band.style.left = `${(s.from * 100).toFixed(2)}%`;
      band.style.width = `${((s.to - s.from) * 100).toFixed(2)}%`;
      this.track.insertBefore(band, this.fill);
    });
    // Falls under the rest, then docks and landings, the harbour last; the raft rides over them all.
    const order = { falls: 0, landing: 1, dock: 2, office: 3, harbour: 4 } as const;
    for (const m of [...course.marks].sort((a, b) => order[a.kind] - order[b.kind])) {
      const mark = el('div', `strip-mark ${m.kind}`);
      mark.innerHTML = MARKS[m.kind];
      mark.style.left = `${(m.at * 100).toFixed(2)}%`;
      this.strip.insertBefore(mark, this.raft);
    }
  }

  private hintFor(obs: Observation): string {
    const g = (a: Action) => this.glyph(a);
    const bear = obs.bear;
    if (bear.steering) {
      const how = this.tiller === 'point' ? 'point where to go' : 'left and right turn, up rows, down back-rows';
      return `At the tiller: ${how} · Use${g('use')} lets go`;
    }
    if (bear.canClimb) return `Jump${g('jump')} climbs out`;
    if (bear.swimming) return 'Swim back to the raft and jump by its edge';
    // A piece to build in: its ghost on the raft says where it would go.
    if (bear.carrying && bear.carrying.kind !== 'package') {
      return obs.build.ghost?.valid
        ? `Grab${g('grab')} builds it in where the ghost shows`
        : `Face the raft till the ghost shows green · Grab${g('grab')} puts it down`;
    }
    if (bear.carry === 'heavy') return `Grab${g('grab')} puts it down · too heavy to throw: tied up, set it down facing the dock`;
    if (bear.carrying) return `Grab${g('grab')} puts it down · hold Throw${g('throw')} to aim, let go to throw`;
    // The mast and the anchor: a job each, done at a press (and the tiller's spot may be in reach too: Use works the
    // one the bear faces).
    if (bear.station === 'mast' || bear.station === 'anchor') return STATION_WORK[bear.stationStatus ?? ''] ?? '';
    // A chicken loose within reach: the same Grab that takes a package puts it back in its crate.
    if (obs.chickens.some((c) => Math.hypot(c.x - bear.wx, c.z - bear.wz) <= LIVE.catch)) return `Grab${g('grab')} catches the chicken`;
    if (bear.nearUsable === 'mast') {
      const set = bear.nearStatus === 'set' || bear.nearStatus === 'setting';
      return set ? `Use${g('use')} strikes the sail: lower it for a low bridge or a headwind` : `Use${g('use')} sets the sail`;
    }
    if (bear.nearUsable === 'anchor') {
      const up = bear.nearStatus === 'up' || bear.nearStatus === 'raising';
      return up ? `Use${g('use')} drops the anchor: it holds in slow water` : `Use${g('use')} hauls up the anchor`;
    }
    if (bear.nearTiller) return `Use${g('use')} takes the tiller`;
    if (bear.nearUsable === 'mooring') return obs.post.moored >= 0 ? `Use${g('use')} casts off` : `Use${g('use')} ties up to the post`;
    // At the post office: the pile in reach. The lever waits till the opening hint is down, since the bear starts beside
    // it and the first thing to learn is to move and build, not to launch the bare raft.
    const pile = bear.grabbables.some((x) => x.kind === 'pile' && x.inReach);
    const lever = bear.nearUsable === 'lever';
    if (pile) return `Grab${g('grab')} takes a piece off the pile${lever ? ` · Use${g('use')} pulls the lever: the raft goes` : ''}`;
    // The opening hint from when the bear may move: a run at the post office opens on its contract board.
    if (obs.time - this.freeAt <= OPENING_HINT_S) {
      if (this.device === 'touch') return 'The stick runs · Jump, Grab and Throw · the tiller is at the stern';
      const move = this.device === 'gamepad' ? 'The stick runs' : `${g('up')}${g('left')}${g('down')}${g('right')} run`;
      return `${move} · Jump${g('jump')} · Grab${g('grab')} · Throw${g('throw')} · the tiller is at the stern`;
    }
    if (lever) return `Use${g('use')} pulls the lever: the raft goes`;
    // Still in the slip: what the post office is for.
    return obs.build.held ? 'Build the pile into the raft, then pull the lever by the slip' : '';
  }

  private showEnd(obs: Observation | null): void {
    const open = obs !== null && obs.outcome !== null;
    this.endScreen.root.hidden = !open;
    if (!open) {
      this.nav?.close(this.endScreen);
      return;
    }
    const outcome = obs.outcome as Outcome;
    const e = ENDINGS[outcome];
    const note = this.endNote(obs);
    const finish = this.course ? Math.round(this.course.finish) : 0;
    const aboard = obs.cargo.filter((c) => c.where === 'aboard' && c.condition > 0).length;
    // With contracts (M4), what was delivered of what was taken; else what is still aboard and whole.
    const taken = obs.post.contracts.length;
    const delivered = obs.post.contracts.filter((c) => c.state === 'delivered').length;
    const cargo = taken
      ? `<div><dt>Delivered</dt><dd>${delivered} of ${taken}</dd></div>`
      : obs.cargo.length
        ? `<div><dt>Parcels</dt><dd>${aboard} of ${obs.cargo.length}</dd></div>`
        : `<div><dt>Raft</dt><dd>${obs.raft.cells} of ${obs.raft.cells + obs.raft.cellsLost}</dd></div>`;
    const daily = note.daily ?? null;
    // The record it set: the farthest ever, or failing that the farthest on the day's river.
    const best = note.newBest ? '<em class="best">Best!</em>' : daily?.newBest ? '<em class="best">Best today!</em>' : '';
    this.endCard.innerHTML =
      `<div class="postmark ${e.tone}">${POSTMARK}<span>${e.stamp}</span></div>` +
      `<h1>${e.title}</h1><p class="line">${e.line}</p>` +
      '<dl class="stats">' +
      `<div><dt>Distance</dt><dd>${formatMetres(obs.raft.s)}${best}</dd></div>` +
      `<div><dt>Time</dt><dd>${formatTime(obs.time)}</dd></div>` +
      cargo +
      (daily
        ? `<div class="daily"><dt>${daily.name}</dt><dd><small>best</small> ${formatMetres(daily.best)}</dd></div>`
        : `<div><dt>River</dt><dd>No. ${obs.seed}</dd></div>`) +
      (this.tuned ? '<div class="tuned" title="Rules changed with the debug menu"><dt>Rules</dt><dd>Tuned</dd></div>' : '') +
      '</dl>';
    if (outcome !== 'finished' && finish > 0) {
      const left = Math.max(0, finish - Math.round(obs.raft.s));
      this.endCard.querySelector('.line')!.textContent += ` ${left} m short of the harbour.`;
    }
    const extra = this.endExtra?.(obs);
    if (extra) this.endCard.append(extra);
    const row = el('div', 'row');
    const again = textButton('btn primary', ICONS.again, 'Go again', () => this.actions.again());
    again.dataset.sound = 'start';
    row.append(again, textButton('btn', ICONS.home, 'Title', () => this.actions.title()));
    this.endCard.append(row);
    if (this.replayLink) {
      const a = document.createElement('a');
      a.href = this.replayLink;
      a.download = `rapid-post-${obs.seed}.json`;
      a.textContent = 'Save replay';
      a.className = 'replay-link';
      this.endCard.append(a);
    }
    this.nav?.open(this.endScreen);
  }

  /** A tuned run (rules changed with the debug menu): marked on the end card. */
  setTuned(tuned: boolean): void {
    this.tuned = tuned;
  }

  /** With ?record, the end card offers the run's replay as a file. */
  setReplay(url: string | null): void {
    this.replayLink = url;
  }

  setPaused(paused: boolean, ended: boolean): void {
    const show = paused && !ended;
    if (show === this.paused) return;
    this.paused = show;
    this.pauseScreen.root.hidden = !show;
    if (show) this.nav?.open(this.pauseScreen);
    else this.nav?.close(this.pauseScreen);
  }

  /**
   * Shows the Build button (the build screen, at the post office) or hides it; `key` is what opens it from the keys or
   * the pad, as a keycap ('' for none).
   */
  setBuild(show: boolean, key: string): void {
    if (this.buildButton.hidden === show) this.buildButton.hidden = !show;
    if (show && key !== this.buildKey) {
      this.buildKey = key;
      this.buildButton.innerHTML = `${ICONS.hammer}<span>Build</span>${key}`;
    }
  }

  setMuted(muted: boolean): void {
    this.muteButton.innerHTML = muted ? ICONS.soundOff : ICONS.soundOn;
    this.muteButton.setAttribute('aria-pressed', String(muted));
  }

  /** Forgets the hint, so the next update writes it again (the device or the bindings changed). */
  refreshHint(): void {
    this.hintText = '\u0000';
  }

  debug(text: string): void {
    if (this.debugPanel) this.debugPanel.textContent = text;
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = className;
  return e;
}

export function textButton(className: string, icon: string, text: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', className);
  b.type = 'button';
  b.innerHTML = `${icon}<span>${text}</span>`;
  b.addEventListener('click', onClick);
  return b;
}

export function iconButton(className: string, icon: string, label: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', className);
  b.type = 'button';
  b.innerHTML = icon;
  b.setAttribute('aria-label', label);
  b.title = label;
  b.addEventListener('click', onClick);
  return b;
}

/** A distance as the menus show it: whole metres, the thousands marked ("1,240 m"). */
export function formatMetres(m: number): string {
  return `${String(Math.round(m)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')} m`;
}

export function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}
