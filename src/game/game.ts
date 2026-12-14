// One run on the page: the sim, what drives it (a person, a bot or a replay), its recording, and the two snapshots
// the view draws between. Input reaches the sim only as InputFrames, one per tick.
import type { View } from '../render/view.ts';
import { type Bot, createBot } from '../sim/bots/index.ts';
import { DT } from '../sim/core/time.ts';
import { type BuildAction, CHOICE, type InputFrame, NEUTRAL } from '../sim/input.ts';
import { Player, Recorder, type Replay } from '../sim/replay.ts';
import { Sim, type Snapshot } from '../sim/sim.ts';
import type { Hud } from '../ui/hud.ts';
import type { Input } from './input.ts';
import { Juice } from './juice.ts';
import { Loop } from './loop.ts';
import { PointSteer, type TillerMode } from './steer.ts';

export interface RunSetup {
  seed: number;
  scenario: string;
  /** A bot's name, to let it play. */
  bot?: string | null;
  /** A replay to play back (its seed and scenario win). */
  replay?: Replay | null;
  /** A piece whose build ghost to show (?ghost=). */
  ghost?: string | null;
  /** What the player's stamps bought (rules/post.ts UNLOCKS): the run starts with them. A replay brings its own. */
  unlocks?: readonly string[];
  /** Fixed weather by name (rules/weather.ts), null for the seed's own; left out, the game's `weather`. A replay brings its own. */
  weather?: string | null;
}

export type Driver = 'player' | 'bot' | 'replay';

export class Game {
  readonly view: View;
  readonly input: Input;
  readonly hud: Hud;
  readonly loop: Loop;
  /** The hit-stop, the slow beat and the knocks the rumble answers: they bend the loop's time, never the sim's. */
  readonly juice: Juice;
  sim: Sim | null = null;
  prev: Snapshot | null = null;
  next: Snapshot | null = null;
  driver: Driver = 'player';
  recorder: Recorder | null = null;
  /** The weather new runs get (?weather, __game.setWeather): a preset's name, or null for each seed's own. */
  weather: string | null = null;
  /** Set by ?record: the end card offers the replay. */
  offerReplay = false;
  /**
   * How the player's stick works the tiller (Settings > Controls): 'point' steers toward where it points (steer.ts),
   * 'classic' hands it to the oar as it is. Only the player's own input: a bot, a replay and a tool's frames are sent
   * as they are, unless a tool asks (window.__game.step's `point`).
   */
  tiller: TillerMode = 'point';
  private readonly steer = new PointSteer();
  /** The sim's rules as the debug menu has them, where they differ from the code (by path): a run on them is tuned. */
  private tuning: Record<string, number | boolean> = {};
  private bot: Bot | null = null;
  /** The bot driving the run, by name (null: none). */
  get botName(): string | null {
    return this.bot?.name ?? null;
  }
  private player: Player | null = null;
  private held: { input: InputFrame; ticks: number } | null = null;
  private generation = 0;
  private replayUrl: string | null = null;
  private simMs = 0;
  private simTicks = 0;
  /** The player paused (Esc, Start, the button): show the pause card. Tools pause without it, to see the scene. */
  pauseMenu = false;
  /** Seconds the world has kept moving while the sim stood still (after the run ended, or on the title screen). */
  private afterEnd = 0;
  /** The title screen is up: the sim waits for Play, but the water and the clouds move. */
  idle = false;
  /** After every tick, with the new snapshot (the page's sound follows the run this way: src/audio/cues.ts). */
  onTick: ((sim: Sim, snap: Snapshot) => void) | null = null;
  /** Every frame, before the HUD (the app's menus and sound: src/game/app.ts). */
  onFrame: ((dt: number) => void) | null = null;
  /** Game time as the last frame drew it (s): what the page's own animations of the run go by (src/ui/rewards.ts). */
  shownTime = 0;
  /** The sky follows the run's clock (Snapshot.post.hour) unless ?time or a tool set the hour. */
  skyClock = true;
  /** The five-minute step the sky was last baked at, and the hour the sun was last moved to. */
  private skyHour = -1;
  private sunHour = -1;
  /** Picks the player made on an open board (CHOICE codes), sent one a tick in the InputFrame. */
  private readonly choices: number[] = [];
  /** The pick the last tick's frame carried (a CHOICE code, NONE for none), so the board hears what came of a press. */
  sentChoice: number = CHOICE.NONE;
  /** Builds the player made on the build screen (src/ui/builder.ts), sent one a tick in the InputFrame. */
  private readonly builds: BuildAction[] = [];
  /** The build screen is open: the controls work it, so the bear stands still, as while a board is open. */
  building = false;

  constructor(view: View, input: Input, hud: Hud) {
    this.view = view;
    this.input = input;
    this.hud = hud;
    this.loop = new Loop({ tick: () => this.tick(), frame: (alpha, dt, rate) => this.frame(alpha, dt, rate) });
    this.juice = new Juice(this.loop);
  }

  /** Starts a new run. Resolves once it is ready to step. */
  async reset(setup: RunSetup): Promise<void> {
    const gen = ++this.generation;
    const replay = setup.replay ?? null;
    const seed = replay ? replay.seed : setup.seed;
    const scenario = replay ? replay.scenario : setup.scenario;
    const unlocks = replay ? (replay.unlocks ?? []) : (setup.unlocks ?? []);
    const weather = replay ? (replay.weather ?? null) : setup.weather === undefined ? this.weather : setup.weather;
    const sim = await Sim.create({ seed, scenario, ghost: setup.ghost ?? null, unlocks, weather });
    if (gen !== this.generation) {
      sim.dispose();
      return;
    }
    this.sim?.dispose();
    this.sim = sim;
    this.player = replay ? new Player(replay) : null;
    this.bot = !replay && setup.bot ? createBot(setup.bot, seed) : null;
    this.driver = replay ? 'replay' : this.bot ? 'bot' : 'player';
    this.held = null;
    this.steer.reset();
    this.choices.length = 0;
    this.sentChoice = CHOICE.NONE;
    this.builds.length = 0;
    this.skyHour = this.sunHour = -1;
    this.recorder = new Recorder(sim.seed, sim.scenario, [...sim.unlocks], sim.weatherName);
    this.recorder.tune(this.tuning);
    this.hud.setTuned(this.recorder.isTuned);
    this.prev = this.next = sim.snapshot();
    this.afterEnd = 0;
    this.juice.reset(sim);
    if (this.replayUrl) URL.revokeObjectURL(this.replayUrl);
    this.replayUrl = null;
    this.hud.setReplay(null);
    this.view.setRiver(sim.river);
    this.view.rig.setEvents(sim.events);
    this.view.rig.snap();
  }

  /** The debug menu changed the sim's rules: these differ from the code now. The run is tuned once any do. */
  noteTuning(changes: Record<string, number | boolean>): void {
    this.tuning = changes;
    this.recorder?.tune(changes);
    this.hud.setTuned(this.recorder?.isTuned ?? false);
  }

  /** A pick on the open board (sim/input.ts CHOICE), sent with the player's next InputFrame. */
  choose(code: number): void {
    if (this.driver === 'player') this.choices.push(code);
  }

  /** A build from the build screen (sim/input.ts BuildAction), sent with the player's next InputFrame. */
  build(action: BuildAction): void {
    if (this.driver === 'player') this.builds.push(action);
  }

  /** Builds waiting for a tick to carry them. */
  get buildsWaiting(): number {
    return this.builds.length;
  }

  /** Holds `input` for the next `ticks` ticks of the running clock (window.__game.hold). */
  hold(input: InputFrame, ticks: number): void {
    this.held = { input, ticks };
  }

  /**
   * One tick: pick the input, record it, step. A tool's `input` goes as it is, or with `point` as the player's stick
   * would in point-to-steer.
   */
  tick(input?: InputFrame, point = false): void {
    const sim = this.sim;
    if (!sim || sim.outcome) return;
    let frame: InputFrame;
    if (input) frame = point ? this.pointed(input) : input;
    else if (this.held && this.held.ticks > 0) {
      frame = this.held.input;
      if (--this.held.ticks === 0) this.held = null;
    } else if (this.player) frame = this.player.next();
    else if (this.bot) frame = this.bot.next(sim.observe());
    else {
      frame = this.input.sample();
      // A board or the build screen open: the controls work the screen (ui/screens.ts, ui/builder.ts), so the bear
      // stands still; the picks and the builds ride along.
      if (this.next?.post.board || this.building) frame = { ...NEUTRAL };
      const choice = this.choices.shift();
      if (choice !== undefined) frame = { ...frame, choice };
      const build = this.builds.shift();
      if (build) frame = { ...frame, build };
      if (this.tiller === 'point') frame = this.pointed(frame);
    }
    // What the sim gets is what is recorded: a replay plays the assist's frames back without it.
    this.recorder?.push(frame);
    this.sentChoice = frame.choice ?? CHOICE.NONE;
    const t0 = performance.now();
    sim.step(frame);
    this.simMs += performance.now() - t0;
    this.simTicks++;
    const prev = this.next ?? sim.snapshot();
    const next = sim.snapshot();
    this.prev = prev;
    this.next = next;
    this.juice.tick(sim, prev, next);
    this.view.ticked(prev, next);
    this.onTick?.(sim, this.next);
    if (sim.outcome) this.onEnd();
  }

  /** `frame` steered toward where its stick points while the bear is at the oar (steer.ts), by the last snapshots. */
  private pointed(frame: InputFrame): InputFrame {
    return this.prev && this.next ? this.steer.frame(frame, this.prev, this.next) : frame;
  }

  private onEnd(): void {
    if (this.offerReplay && this.recorder) {
      const blob = new Blob([JSON.stringify(this.recorder.replay())], { type: 'application/json' });
      this.replayUrl = URL.createObjectURL(blob);
      this.hud.setReplay(this.replayUrl);
    }
  }

  /** Game time in seconds, including the part of a tick the clock is into: what the water and clouds move by. */
  time(alpha: number): number {
    return this.sim ? this.sim.time + alpha * DT + this.afterEnd : 0;
  }

  /** Draws a frame `dt` real seconds after the last, game time having run at `rate` of real time in it (loop.ts). */
  frame(alpha: number, dt: number, rate = 1): void {
    const sim = this.sim;
    if (!sim || !this.prev || !this.next) return;
    if (this.idle) this.afterEnd += dt;
    else if (sim.outcome && !this.loop.paused) this.afterEnd += dt * rate * this.loop.speed;
    this.view.resize();
    // The sky by the run's clock. The sun, its light and its shadows follow the clock every frame, so they turn
    // smoothly; the sky's reflections and environment re-bake in five-minute steps, since each bake costs a few
    // milliseconds and about 55 draw calls (src/render/sky.ts).
    if (this.skyClock) {
      const shown = this.prev.post.hour + (this.next.post.hour - this.prev.post.hour) * alpha;
      const step = Math.round(shown * 12) / 12;
      if (step !== this.skyHour) {
        this.skyHour = step;
        this.view.setTime(shown);
      } else if (shown !== this.sunHour) {
        this.view.moveSun(shown);
      }
      this.sunHour = shown;
    }
    this.shownTime = this.time(alpha);
    this.view.render(this.prev, this.next, alpha, dt, this.shownTime, rate);
    this.onFrame?.(dt);
    const obs = sim.observe();
    this.hud.update(obs, sim);
    this.hud.setPaused(this.loop.paused && this.pauseMenu, sim.outcome !== null);
    this.input.touch?.showUse(obs.bear.steering || obs.bear.nearUsable !== null);
  }

  /** Draws the current state right away (after synchronous stepping, so a screenshot shows it). */
  draw(): void {
    this.frame(1, 0);
  }

  /** Mean milliseconds per sim tick since the last call. */
  takeSimMs(): number {
    const ms = this.simTicks ? this.simMs / this.simTicks : 0;
    this.simMs = 0;
    this.simTicks = 0;
    return ms;
  }
}
