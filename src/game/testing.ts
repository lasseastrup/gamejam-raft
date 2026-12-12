// window.__game: how agents (and tests) play, inspect and measure the page (docs/PLAYTESTING.md §8). It is in every
// build, so the deployed game can be playtested too. Everything it returns is plain JSON.
import { CAMERA_MODES, type CameraMode } from '../render/camera.ts';
import type { ViewMetrics } from '../render/view.ts';
import { BOTS } from '../sim/bots/index.ts';
import { ticksFor } from '../sim/core/time.ts';
import type { InputFrame } from '../sim/input.ts';
import type { BearObservation, CargoObservation, RaftObservation } from '../sim/observe.ts';
import { type Replay, replayIn, SIM_VERSION } from '../sim/replay.ts';
import { DEFAULT_SCENARIO, SCENARIOS } from '../sim/scenarios/index.ts';
import { capturedErrors, capturedWarnings } from './errors.ts';
import type { Game } from './game.ts';

export interface GameState {
  ready: boolean;
  tick: number;
  time: number;
  seed: number;
  scenario: string;
  driver: string;
  phase: 'running' | 'ended';
  outcome: string | null;
  paused: boolean;
  speed: number;
  raft: RaftObservation;
  bear: BearObservation;
  cargo: CargoObservation[];
  viewYaw: number;
  riverLength: number;
  events: { tick: number; type: string; [key: string]: unknown }[];
  errors: number;
  warnings: number;
}

export interface GameMetrics extends ViewMetrics {
  simTickMs: number;
}

export interface GameApi {
  ready: boolean;
  simVersion: number;
  whenReady(): Promise<void>;
  state(): GameState;
  observe(): { tick: number; time: number; seed: number; raft: RaftObservation; bear: BearObservation; viewYaw: number; outcome: string | null };
  pause(): void;
  resume(): void;
  step(n?: number, input?: Partial<InputFrame>): GameState;
  advance(seconds: number): GameState;
  speed(x?: number): number;
  hold(input: Partial<InputFrame>, ticks: number): void;
  reset(options?: { seed?: number; scenario?: string; bot?: string | null }): Promise<GameState>;
  setTime(hours: number): void;
  /** Changes one look number live (src/render/look.ts); returns the new value. */
  tune(key: string, value: number): number;
  /** Every look number as it is now. */
  look(): Record<string, number>;
  camera(mode?: CameraMode): CameraMode;
  metrics(): GameMetrics;
  /** Forgets the frame times so far, so the next metrics() measure from now. */
  resetMetrics(): void;
  /** GPU timings per pass in metrics().gpuMs (the timer query costs a little, so it is off unless asked for). */
  timing(on: boolean): void;
  hash(): string;
  record(): Replay | null;
  /** Plays a replay, or a run from `npm run sim` that carries one. */
  play(replay: Replay | { replay: Replay }): Promise<GameState>;
  errors(): string[];
  warnings(): string[];
  scenarios(): string[];
  bots(): string[];
}

declare global {
  interface Window {
    __game?: GameApi;
  }
}

function frameOf(input: Partial<InputFrame> | undefined): InputFrame | undefined {
  if (!input) return undefined;
  return { mx: input.mx ?? 0, my: input.my ?? 0, buttons: input.buttons ?? 0, aim: input.aim ?? 0 };
}

export function installTestApi(game: Game, restartSeed: () => number, ready: Promise<void>): GameApi {
  const sim = () => {
    if (!game.sim) throw new Error('the game is not ready yet: await window.__game.whenReady()');
    return game.sim;
  };
  const state = (): GameState => {
    const s = sim();
    const obs = s.observe();
    return {
      ready: api.ready,
      tick: s.tick,
      time: s.time,
      seed: s.seed,
      scenario: s.scenario,
      driver: game.driver,
      phase: s.outcome ? 'ended' : 'running',
      outcome: s.outcome,
      paused: game.loop.paused,
      speed: game.loop.speed,
      raft: obs.raft,
      bear: obs.bear,
      cargo: obs.cargo,
      viewYaw: obs.viewYaw,
      riverLength: s.river.length,
      events: s.events.all.slice(-20).map((e) => ({ ...e })),
      errors: capturedErrors().length,
      warnings: capturedWarnings().length,
    };
  };
  const api: GameApi = {
    ready: false,
    simVersion: SIM_VERSION,
    whenReady: () => ready,
    state,
    observe() {
      const o = sim().observe();
      return { tick: o.tick, time: o.time, seed: o.seed, raft: o.raft, bear: o.bear, viewYaw: o.viewYaw, outcome: o.outcome };
    },
    pause() {
      game.loop.paused = true;
    },
    resume() {
      game.loop.paused = false;
      game.pauseMenu = false;
    },
    step(n = 1, input) {
      const frame = frameOf(input);
      for (let i = 0; i < n; i++) game.tick(frame);
      game.draw();
      return state();
    },
    advance(seconds) {
      game.loop.run(ticksFor(seconds));
      game.draw();
      return state();
    },
    speed(x) {
      if (x !== undefined) game.loop.speed = Math.max(0, x);
      return game.loop.speed;
    },
    hold(input, ticks) {
      game.hold(frameOf(input)!, ticks);
    },
    async reset(options = {}) {
      const s = game.sim;
      await game.reset({
        seed: options.seed ?? restartSeed(),
        scenario: options.scenario ?? s?.scenario ?? DEFAULT_SCENARIO,
        bot: options.bot === undefined ? null : options.bot,
      });
      game.draw();
      return state();
    },
    setTime(hours) {
      game.view.setTime(hours);
      game.draw();
    },
    tune(key, value) {
      const v = game.view.tune(key, value);
      game.draw();
      return v;
    },
    look: () => game.view.look(),
    camera(mode) {
      if (mode !== undefined) {
        if (!CAMERA_MODES.includes(mode)) throw new Error(`unknown camera "${mode}" (known: ${CAMERA_MODES.join(', ')})`);
        game.view.rig.mode = mode;
        game.view.rig.snap();
      }
      return game.view.rig.mode;
    },
    resetMetrics() {
      game.view.resetMetrics();
    },
    timing(on) {
      game.view.setTiming(on);
    },
    metrics() {
      return { ...game.view.metrics(), simTickMs: Math.round(game.takeSimMs() * 1000) / 1000 };
    },
    hash: () => sim().hash(),
    record: () => game.recorder?.replay() ?? null,
    async play(file) {
      const replay = replayIn(file);
      if (!replay) throw new Error('not a replay (expected format "rapid-post-replay", or a run that carries one)');
      if (replay.simVersion !== SIM_VERSION) {
        console.warn(`replay was recorded with sim version ${replay.simVersion}; this build is ${SIM_VERSION}`);
      }
      await game.reset({ seed: replay.seed, scenario: replay.scenario, replay });
      game.draw();
      return state();
    },
    errors: capturedErrors,
    warnings: capturedWarnings,
    scenarios: () => Object.keys(SCENARIOS),
    bots: () => [...BOTS],
  };
  // For ad-hoc inspection with `rp eval` only: live objects, not JSON, and not a stable API.
  Object.defineProperty(api, 'internals', { value: { game, view: game.view }, enumerable: false });
  window.__game = api;
  return api;
}
