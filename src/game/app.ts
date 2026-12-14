// The game page around the run (docs/ARCHITECTURE.md §7): the title screen, pausing, the end of a run, Settings,
// the records, the postcards and the day's river, and the sound. game.ts runs one run; this decides when runs start
// and what the player sees between them. A page started by a tool (any of ?seed, ?scenario, ?bot, ?paused, ...) or on
// ?daily skips the title, and a tool calling window.__game takes the page over: the title and menus close and the run
// keeps no records.
import { AudioEngine } from '../audio/engine.ts';
import { Cues } from '../audio/cues.ts';
import { MusicSound } from '../audio/music.ts';
import { RiverSound } from '../audio/river.ts';
import { WeatherSound } from '../audio/weather.ts';
import type { QualityTier } from '../render/quality.ts';
import type { Sim } from '../sim/sim.ts';
import { BuildScreen } from '../ui/builder.ts';
import { type EndNote, formatMetres, type Hud } from '../ui/hud.ts';
import type { Loading } from '../ui/loading.ts';
import { painted } from '../ui/loading.ts';
import { MenuNav } from '../ui/nav.ts';
import { bankPostcards, type EarnedCard } from '../ui/postcards.ts';
import { Rewards } from '../ui/rewards.ts';
import { RunScreens } from '../ui/screens.ts';
import { StampBook } from '../ui/stampbook.ts';
import { bankRun, ownedUnlocks } from '../ui/stamps.ts';
import { summaryBlock } from '../ui/summary.ts';
import { keycap, reducedMotion, SettingsScreen } from '../ui/settings.ts';
import { randomSeed, TitleScreen } from '../ui/title.ts';
import { actionOfKey, PAD_NAMES } from './bindings.ts';
import { dayOf, today } from './daily.ts';
import type { Game } from './game.ts';
import { Haptics } from './haptics.ts';
import { firstPad, type Input, type InputDevice, isTyping, padMask, padPressed } from './input.ts';
import { install, installed, installHelp, setupInstall } from './install.ts';
import type { Params } from './params.ts';
import type { SaveData, SaveStore } from './save.ts';

export type Scene = 'loading' | 'title' | 'play' | 'paused' | 'ended';

/** When the run's stamps land on the postcard after it shows (the badge's pop in style.css lands then too). */
const STAMPS_LAND_MS = 560;
/**
 * When the first new postcard's postmark lands after the end card shows, and how far apart the next ones land: each
 * thumps as its mark hits the card (style.css .end-card .pc-mark keeps the same times).
 */
const POSTMARK_LAND_MS = 1250;
const POSTMARK_STEP_MS = 350;

/** What opens the build screen from the keys and the pad while the Build button shows, unless bound to an action. */
const BUILD_KEY = 'KeyB';
const BUILD_PAD = 8;

/** How loud the water, the effects and the music are in each scene, against their volumes. */
const DUCK: Record<Scene, { water: number; effects: number; music: number }> = {
  loading: { water: 0, effects: 0, music: 0 },
  title: { water: 0.6, effects: 0, music: 1 },
  play: { water: 1, effects: 1, music: 1 },
  paused: { water: 0.35, effects: 0.25, music: 0.5 },
  ended: { water: 0.7, effects: 1, music: 1 },
};

export interface AppOptions {
  params: Params;
  game: Game;
  input: Input;
  hud: Hud;
  save: SaveStore;
  loading: Loading;
  ui: HTMLElement;
  /** The tier the page runs at, the one Auto picks here, and ?quality if the address sets one. */
  tiers: { active: QualityTier; auto: QualityTier; url: QualityTier | null };
}

export class App {
  readonly audio: AudioEngine;
  readonly nav: MenuNav;
  readonly title: TitleScreen;
  readonly settings: SettingsScreen;
  /** The stamps and the unlocks they buy, between runs (off the title and the postcard). */
  readonly stampBook: StampBook;
  /** The run's boards (contracts, the landing's counter) and the ledger in the corner. */
  readonly runScreens: RunScreens;
  /** A delivery's coins flying to the ledger, and its stamp thumping down. */
  readonly rewards: Rewards;
  /** The post office's build screen: the raft from above, pieces dragged from the pile onto it. */
  readonly builder: BuildScreen;
  /** A tool used window.__game: the run is not the player's (no records, no pausing when the tab hides). */
  toolTouched = false;
  scene: Scene = 'loading';
  private readonly params: Params;
  private readonly game: Game;
  private readonly input: Input;
  private readonly hud: Hud;
  private readonly save: SaveStore;
  private readonly loading: Loading;
  private readonly river: RiverSound;
  private readonly weatherSound: WeatherSound;
  private readonly cues: Cues;
  private readonly music: MusicSound;
  private readonly haptics = new Haptics();
  /** The next run keeps this river (the address set it, or the player typed it) rather than rolling a new one. */
  private seedFixed: boolean;
  private busy = false;
  private recorded: Sim | null = null;
  private note: EndNote = { newBest: false };
  /** The postcards the run that ended brought (banked on the save), for its end card. */
  private cards: EarnedCard[] = [];
  /** The post office's board was open last frame, on the player's run in the slip: its closing opens the build screen. */
  private boardWasUp = false;
  /** The build screen may open now (the Build button shows), and the pad's button for it was held last frame. */
  private buildable = false;
  private buildPadDown = false;

  constructor(o: AppOptions) {
    this.params = o.params;
    this.game = o.game;
    this.input = o.input;
    this.hud = o.hud;
    this.save = o.save;
    this.loading = o.loading;
    this.seedFixed = o.params.seed !== null || o.params.daily;
    this.audio = new AudioEngine(o.tiers.active === 'phone');
    this.river = new RiverSound(this.audio);
    this.weatherSound = new WeatherSound(this.audio);
    this.cues = new Cues(this.audio);
    this.music = new MusicSound(this.audio);
    // The music's sting stands in for the end's jingle, where the music is on.
    this.cues.musicStings = (outcome) => this.music.stings(outcome);
    this.nav = new MenuNav(this.input);
    this.nav.onSound = (s) => this.audio.play(`ui.${s}`);
    this.hud.nav = this.nav;
    this.title = new TitleScreen(o.ui, this.nav, {
      play: (seed) => void this.play(seed),
      daily: () => void this.play(today().seed, true),
      rolled: (seed) => void this.rebuild(seed).then(() => this.title.markRolled(seed)),
      settings: () => this.settings.openOn(),
      stamps: () => this.stampBook.show(),
      install: () => void install(),
    });
    this.settings = new SettingsScreen(o.ui, { save: this.save, nav: this.nav, input: this.input, tiers: o.tiers, installHelp: installHelp() });
    this.stampBook = new StampBook(o.ui, { save: this.save, nav: this.nav, sound: (s) => this.audio.play(`ui.${s}`) });
    this.runScreens = new RunScreens(o.ui, this.nav);
    this.runScreens.onChoose = (code) => this.game.choose(code);
    this.runScreens.onSound = (s) => this.audio.play(`ui.${s}`);
    this.rewards = new Rewards(o.ui);
    const view = this.game.view;
    this.builder = new BuildScreen(o.ui, this.nav, {
      plan: () => this.game.sim?.buildPlan() ?? null,
      check: (a) => this.game.sim?.buildCheck(a) ?? null,
      send: (a) => this.game.build(a),
      waiting: () => this.game.buildsWaiting,
      pile: () => this.game.next?.slipway?.pile ?? [],
      deckAt: (x, y) => view.deckPoint(x, y),
      screenAt: (x, z, y) => view.deckScreen(x, z, y),
      canvas: () => view.renderer.domElement.getBoundingClientRect(),
      ghost: (g) => {
        view.buildGhost = g;
      },
      frame: (bench) => {
        view.rig.bench = bench;
      },
      device: () => this.input.device,
      sound: (s) => this.audio.play(`ui.${s}`),
      pause: () => this.togglePause(),
      opened: (open) => {
        this.game.building = open;
      },
    });
    // The stamp thumps; the first coin to land rings (brighter for a basket), and the rest tink up the scale.
    this.rewards.onSound = (r) => {
      if (r.kind === 'stamp') this.audio.play('ui.stamp', { bus: 'effects', gain: 0.75, exact: true });
      else if (r.first) this.audio.play('ui.coin', { bus: 'effects', gain: r.basket ? 0.85 : 0.65, rate: r.basket ? 1.12 : 1, exact: true });
      else this.audio.play('ui.coin', { bus: 'effects', gain: 0.25, rate: 1.25 + 0.06 * r.k, exact: true });
    };

    this.hud.actions = {
      resume: () => this.resume(),
      settings: () => this.settings.openOn(),
      restart: () => void this.again(true),
      again: () => void this.again(false),
      title: () => void this.toTitle(),
      pause: () => {
        this.audio.play('ui.select');
        this.togglePause();
      },
      mute: () => this.toggleMute(),
      build: () => this.openBuilder(),
    };
    this.hud.endNote = () => this.note;
    // The run's summary on the postcard; on the player's own run, with its stamps (they land with a coin's ring, after
    // the end's tune has had its moment) and the way to the stamp book.
    this.hud.endExtra = () => {
      const sim = this.game.sim;
      if (!sim) return null;
      const mine = this.playersRun();
      const run = sim.summary();
      if (!mine) return summaryBlock(run, null);
      if (run.stamps.total > 0) window.setTimeout(() => this.audio.play('ui.coin'), STAMPS_LAND_MS);
      // Each new postcard's postmark lands with the stamp's thump (and a tap in the hand), after the stamps have rung in.
      this.cards.forEach((_, i) => window.setTimeout(() => {
        this.audio.play('ui.stamp');
        this.haptics.play({ kind: 'postmark' }, this.input.device, performance.now());
      }, POSTMARK_LAND_MS + i * POSTMARK_STEP_MS));
      return summaryBlock(run, this.save, {
        openStamps: () => this.stampBook.show(),
        postcards: this.cards,
        openStory: (who) => this.stampBook.show('postcards', who),
      });
    };
    this.hud.glyph = (a) => keycap(this.input.device, a, this.input.keys, this.input.pad, this.settings.keyLayout);
    this.input.onPause = () => this.togglePause();
    this.input.onRestart = () => {
      if (this.game.sim?.outcome && !this.busy) void this.again(false);
    };
    this.input.onKey = (code) => {
      // M mutes, unless the player gave M to an action, or is typing a river number.
      if (code === 'KeyM' && !actionOfKey(this.input.keys, code) && !isTyping(document.activeElement)) this.toggleMute();
      // B opens the build screen while the Build button shows (and B does nothing else).
      if (code === BUILD_KEY && this.buildable && !actionOfKey(this.input.keys, code) && !this.nav.active) this.openBuilder();
    };
    this.input.onDevice = (d) => this.setDevice(d);
    this.setDevice(this.input.device);

    this.apply(this.save.data);
    this.save.onChange((data) => this.apply(data));

    // Sound wakes on the first touch, click or key (browsers keep it locked until then), and again after the phone
    // took it away (a call, the lock screen).
    const unlock = () => this.audio.unlock();
    for (const type of ['pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(type, unlock, { capture: true, passive: true });

    setupInstall((can) => this.title.setInstallable(can && !installed()));
    document.addEventListener('visibilitychange', () => {
      // A phone call or another app: the run waits on the pause card instead of carrying on unseen.
      if (document.hidden && this.scene === 'play' && this.playersRun()) this.togglePause();
    });
    this.game.onTick = (sim, snap) => {
      this.cues.tick(sim, snap);
      if (this.game.prev) this.rewards.tick(sim, this.game.prev, snap);
      // A press on a board hears what came of it once the sim has had it (the coin only for a purchase made).
      this.runScreens.answer(this.game.sentChoice, snap.post, sim.events);
      // And a build on the build screen, once the sim has had it.
      this.builder.tick(sim.events);
    };
    this.game.onFrame = (dt) => this.frame(dt);
    // The rumble answers the player's own run only: a bot's or a replay's knocks are not in their hands.
    this.game.juice.onBeat = (beat) => {
      if (this.playersRun()) this.haptics.play(beat, this.input.device, performance.now());
    };
  }

  /** After the first run is built: the title, or straight into the run. */
  start(showTitle: boolean): void {
    if (!showTitle || !this.game.sim) return;
    this.game.loop.paused = true;
    this.game.idle = true;
    this.title.setDaily(this.dailyBest());
    this.title.show(this.game.sim.seed, this.recordsLine(), this.seedFixed);
  }

  /** A tool called window.__game: the page is the tool's now. */
  toolTook(): void {
    if (this.toolTouched) return;
    this.toolTouched = true;
    this.builder.close();
    if (this.settings.open) this.settings.close();
    if (this.stampBook.open) this.stampBook.close();
    if (this.title.open) this.title.hide();
    this.game.idle = false;
  }

  private playersRun(): boolean {
    return !this.toolTouched && this.game.driver === 'player';
  }

  // ---- Runs --------------------------------------------------------------------------------------------------------

  /** A run from the title: on `seed`, kept for the next run too if it was `fixed` (typed, or the day's river). */
  private async play(seed: number, fixed = this.title.chosen): Promise<void> {
    if (this.busy) return;
    this.seedFixed = fixed;
    this.title.setSeed(seed);
    this.title.hide();
    const sim = this.game.sim;
    if (!sim || sim.seed !== seed || sim.tick > 0) await this.rebuild(seed);
    this.go();
  }

  /** Another run: the same river (`same`, the pause card's Restart), or a new one unless the river is fixed. */
  private async again(same: boolean): Promise<void> {
    if (this.busy) return;
    const sim = this.game.sim;
    const seed = sim && (same || this.seedFixed) ? sim.seed : (this.params.seed ?? randomSeed());
    this.game.pauseMenu = false;
    this.hud.setPaused(false, false);
    if (this.settings.open) this.settings.close();
    if (this.stampBook.open) this.stampBook.close();
    await this.rebuild(seed);
    this.go();
  }

  private async toTitle(): Promise<void> {
    if (this.busy) return;
    const sim = this.game.sim;
    const seed = sim && this.seedFixed ? sim.seed : randomSeed();
    this.game.pauseMenu = false;
    this.hud.setPaused(false, false);
    if (this.settings.open) this.settings.close();
    if (this.stampBook.open) this.stampBook.close();
    this.game.idle = true;
    await this.rebuild(seed);
    // The day may have turned while the run went on: the button's best is the new day's.
    this.title.setDaily(this.dailyBest());
    this.title.show(seed, this.recordsLine(), this.seedFixed);
  }

  /** Builds the run for `seed` behind the loading veil; the clock waits until it is done. */
  private async rebuild(seed: number): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.game.loop.paused = true;
    try {
      await this.loading.veil('Carving the river…');
      this.builder.newRun();
      this.boardWasUp = false;
      await this.game.reset({ seed, scenario: this.params.scenario, bot: this.params.bot, ghost: this.params.ghost, unlocks: this.unlocks() });
      this.game.draw();
      await painted();
      this.loading.hide();
    } catch (e) {
      console.error(e);
      this.loading.fail(e);
    } finally {
      this.busy = false;
    }
  }

  /** What the save's stamps bought, for the next run; none on a page a tool drives, so its runs are the same everywhere. */
  unlocks(): string[] {
    return this.params.driven || this.toolTouched ? [] : ownedUnlocks(this.save.data);
  }

  private go(): void {
    this.game.idle = false;
    this.game.pauseMenu = false;
    this.game.loop.paused = false;
    this.input.swallow();
  }

  togglePause(): void {
    const sim = this.game.sim;
    if (!sim || sim.outcome || this.title.open || this.busy) return;
    const paused = !this.game.loop.paused;
    this.game.loop.paused = paused;
    this.game.pauseMenu = paused;
    this.hud.setPaused(paused, false);
  }

  private resume(): void {
    this.game.loop.paused = false;
    this.game.pauseMenu = false;
    this.hud.setPaused(false, false);
    this.input.swallow();
  }

  // ---- Every frame -------------------------------------------------------------------------------------------------

  private frame(dt: number): void {
    const game = this.game, sim = game.sim;
    if (!sim || !game.next) return;
    this.scene = this.busy ? 'loading' : this.title.open ? 'title' : sim.outcome ? 'ended' : game.loop.paused ? 'paused' : 'play';
    const duck = DUCK[this.scene];
    this.audio.setDuck(duck.water, duck.effects, duck.music);
    this.music.update(this.scene === 'title' ? 'title' : this.scene === 'loading' ? null : 'run', sim, game.next, dt);
    if (this.audio.ctx) {
      const m = game.view.rig.camera.matrixWorld.elements;
      const len = Math.hypot(m[0], m[2]) || 1;
      const ear = { x: game.next.raft.p[0], z: game.next.raft.p[2], rightX: m[0] / len, rightZ: m[2] / len };
      this.cues.frame(ear);
      this.river.update(sim.river, ear, dt);
      this.weatherSound.update(game.next.weather, game.next.tick, ear, dt);
    } else {
      this.cues.frame({ x: 0, z: 0, rightX: 1, rightZ: 0 });
      // A gamepad press counts as the first input too, where the browser allows sound from it.
      const pad = firstPad();
      if (pad && padMask(pad) !== 0) this.audio.unlock();
    }
    if (sim.outcome && this.recorded !== sim) {
      this.recorded = sim;
      this.recordEnd(sim);
    }
    // The coins on their way to the ledger, and its stamp, as they land in it.
    this.rewards.frame(sim, game.shownTime, game.view.rig.camera, game.view.renderer.domElement, this.runScreens.ledgerTargets);
    this.runScreens.coinsAway = this.rewards.away;
    this.runScreens.stamps = this.rewards.stamps;
    // A board is open: the player picks on its screen, unless a bot or a replay drives or another menu is up.
    const picking = this.playersRun() && !sim.outcome && !this.title.open && !this.busy;
    this.runScreens.update(game.next.post, sim.observe(), picking);
    // The build screen: while the post office's slip holds the raft, on the player's run, with no board up. It opens by
    // itself as the contract board closes (the raft is next), and from the HUD's Build button.
    const held = picking && (game.next.slipway?.held ?? false);
    const board = game.next.post.board !== null;
    if (this.boardWasUp && !board && held && !this.builder.open) this.openBuilder(false);
    this.boardWasUp = held && board;
    this.builder.update(held && !board, dt);
    this.buildable = held && !board && !this.builder.open;
    const pad = firstPad();
    const padDown = pad !== null && padPressed(pad, BUILD_PAD);
    if (padDown && !this.buildPadDown && this.buildable && !this.padBound(BUILD_PAD) && !this.nav.active) this.openBuilder();
    this.buildPadDown = padDown;
    this.hud.setBuild(this.buildable && !game.loop.paused, this.buildKeycap());
  }

  /** Opens the build screen (with its sound, unless it opened by itself). */
  private openBuilder(sound = true): void {
    if (sound) this.audio.play('ui.start');
    this.builder.show();
  }

  /** Whether the player gave a gamepad button to an action. */
  private padBound(button: number): boolean {
    return Object.values(this.input.pad).includes(button);
  }

  /** The key or the pad's button that opens the build screen, as a keycap on the Build button ('' on touch). */
  private buildKeycap(): string {
    const d = this.input.device;
    if (d === 'keyboard' && !actionOfKey(this.input.keys, BUILD_KEY)) return '<span class="key">B</span>';
    if (d === 'gamepad' && !this.padBound(BUILD_PAD)) return `<span class="pad">${PAD_NAMES[BUILD_PAD]}</span>`;
    return '';
  }

  private recordEnd(sim: Sim): void {
    this.note = { newBest: false };
    this.cards = [];
    if (!this.playersRun()) return;
    // The records, the run's stamps (ui/stamps.ts) and its postcards (ui/postcards.ts), before the end card shows them.
    const run = sim.summary();
    const hadRuns = this.save.data.records.runs > 0;
    const best = bankRun(this.save, run);
    this.cards = bankPostcards(this.save, run);
    // On a day's river (whatever started it: the title's button, ?daily or the number typed), that day's best too.
    const day = dayOf(sim.seed);
    let daily: EndNote['daily'] = null;
    if (day) {
      const dayBest = this.save.recordDaily(day.date, sim.seed, { distance: run.distance, haul: run.pay, finished: run.outcome === 'finished' });
      daily = { name: day.name, best: this.save.daily(day.date)?.distance ?? Math.round(run.distance), newBest: dayBest };
    }
    this.note = { newBest: best && hadRuns, daily };
  }

  // ---- Settings, sound, devices ------------------------------------------------------------------------------------

  private apply(data: SaveData): void {
    const s = data.settings;
    this.audio.setVolumes(s.volume, s.muted);
    // The shake and the hit-stop go together, and stay off while the system asks for reduced motion.
    const motion = s.shake && !reducedMotion();
    this.game.view.rig.shakeScale = motion ? 1 : 0;
    this.game.juice.motion = motion;
    this.haptics.enabled = s.vibration;
    this.rewards.still = reducedMotion();
    this.hud.setMuted(s.muted);
    this.hud.hints = s.hints;
    this.input.keys = s.keys;
    this.input.pad = s.pad;
    this.game.tiller = s.tiller;
    this.hud.tiller = s.tiller;
    this.hud.refreshHint();
    this.title.setStamps(data.stamps);
    this.title.setDaily(this.dailyBest());
  }

  /** The farthest run on today's river so far, in metres; null before one has ended. */
  private dailyBest(): number | null {
    const day = today();
    const best = this.save.daily(day.date);
    return best && best.seed === day.seed ? best.distance : null;
  }

  private toggleMute(): void {
    const muted = !this.save.data.settings.muted;
    this.save.update((d) => {
      d.settings.muted = muted;
    });
    if (!muted) this.audio.play('ui.toggle');
  }

  private setDevice(d: InputDevice): void {
    const body = document.body.classList;
    for (const c of ['input-keyboard', 'input-gamepad', 'input-touch', 'input-mouse']) body.remove(c);
    body.add(`input-${d}`);
    this.hud.device = d;
    this.hud.refreshHint();
  }

  private recordsLine(): string {
    const r = this.save.data.records;
    if (r.runs === 0) return '';
    const harbour = r.finished ? ` · ${r.finished} to the harbour` : '';
    return `Best ${formatMetres(r.bestDistance)} · ${r.runs} ${r.runs === 1 ? 'run' : 'runs'}${harbour}`;
  }

  /** One line for the ?debug panel. */
  debugLine(): string {
    const ctx = this.audio.ctx;
    if (!ctx) return 'sound: waiting for the first input';
    const l = this.river.levels, w = this.weatherSound.levels;
    return `sound ${ctx.state} · ${this.audio.playing} voices · river ${l.calm.toFixed(2)} ${l.current.toFixed(2)} ${l.rapids.toFixed(2)} ${l.falls.toFixed(2)} · rain ${w.rain.toFixed(2)} wind ${w.wind.toFixed(2)} · music ${this.music.playing} · ${this.scene}`;
  }
}
