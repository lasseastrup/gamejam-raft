// A run is a file: the build's sim version, the seed, the scenario and every tick's input. Replaying it gives the
// same run, bit for bit, in Node and in any browser. Bug reports and recorded playtests are just this file.
import { decode, encode, type InputFrame, NEUTRAL } from './input.ts';

/** Bump when a change to the simulation makes old replays play out differently on purpose. */
export const SIM_VERSION = 30;

export interface Replay {
  format: 'rapid-post-replay';
  simVersion: number;
  seed: number;
  scenario: string;
  ticks: number;
  /** The post office's unlocks the run had (SimOptions.unlocks); absent for none. */
  unlocks?: string[];
  /** The fixed weather the run had (SimOptions.weather); absent for the seed's own. */
  weather?: string;
  /**
   * Runs of identical input: [count, mx, my, buttons, aim], sticks in -127..127, and on a tick with a choice or a build
   * the choice, then on a tick with a build its five numbers (input.ts encode).
   */
  inputs: number[][];
  /** The state hash every 50 ticks, to find where a replay goes its own way. */
  hashes?: string[];
  /**
   * A tuned run: its rules were changed with the debug menu (docs/PLAYTESTING.md §8). By rule path ('BEAR.runSpeed'),
   * the last value each was given away from the code's. Played on the code's rules, it need not keep to its hashes.
   */
  tuned?: Record<string, number | boolean>;
}

export class Recorder {
  private runs: number[][] = [];
  private ticks = 0;
  readonly hashes: string[] = [];
  readonly seed: number;
  readonly scenario: string;
  readonly unlocks: readonly string[];
  readonly weather: string | null;
  /** The rules changed during the run (Replay.tuned), or null for a run on the code's rules. */
  private tuned: Record<string, number | boolean> | null = null;

  constructor(seed: number, scenario: string, unlocks: readonly string[] = [], weather: string | null = null) {
    this.seed = seed;
    this.scenario = scenario;
    this.unlocks = unlocks.slice();
    this.weather = weather;
  }

  push(input: Readonly<InputFrame>): void {
    const code = encode(input);
    const last = this.runs[this.runs.length - 1];
    if (last && last.length === code.length + 1 && code.every((v, k) => last[k + 1] === v)) last[0]++;
    else this.runs.push([1, ...code]);
    this.ticks++;
  }

  /** Notes rules changed from the code: the run is tuned from now on, whatever is changed back later. */
  tune(changes: Record<string, number | boolean>): void {
    if (Object.keys(changes).length === 0) return;
    this.tuned = { ...this.tuned, ...changes };
  }

  get isTuned(): boolean {
    return this.tuned !== null;
  }

  replay(): Replay {
    return {
      format: 'rapid-post-replay',
      simVersion: SIM_VERSION,
      seed: this.seed,
      scenario: this.scenario,
      ticks: this.ticks,
      ...(this.unlocks.length ? { unlocks: this.unlocks.slice() } : {}),
      ...(this.weather ? { weather: this.weather } : {}),
      inputs: this.runs.map((r) => r.slice()),
      hashes: this.hashes.slice(),
      ...(this.tuned ? { tuned: { ...this.tuned } } : {}),
    };
  }
}

/** Plays a replay's inputs back one tick at a time; neutral after the end. */
export class Player {
  private run = 0;
  private left: number;
  readonly replay: Replay;

  constructor(replay: Replay) {
    this.replay = replay;
    this.left = replay.inputs[0]?.[0] ?? 0;
  }

  next(): InputFrame {
    const runs = this.replay.inputs;
    while (this.run < runs.length && this.left === 0) {
      this.run++;
      this.left = runs[this.run]?.[0] ?? 0;
    }
    if (this.run >= runs.length) return { ...NEUTRAL };
    this.left--;
    return decode(runs[this.run].slice(1));
  }
}

export function isReplay(value: unknown): value is Replay {
  return typeof value === 'object' && value !== null && (value as Replay).format === 'rapid-post-replay';
}

/** The replay in a file: a replay itself, or a run from `npm run sim` (tmp/runs/*.json), which carries one. */
export function replayIn(value: unknown): Replay | null {
  if (isReplay(value)) return value;
  const inner = typeof value === 'object' && value !== null ? (value as { replay?: unknown }).replay : undefined;
  return isReplay(inner) ? inner : null;
}
