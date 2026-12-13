// A whole run with a bot, headless: what `npm run sim`, the tests and the in-browser determinism check share.
import { type Bot, createBot } from './bots/index.ts';
import type { SimEvent } from './core/events.ts';
import { ticksFor } from './core/time.ts';
import type { RunSummary } from './post/stamps.ts';
import { Recorder, type Replay } from './replay.ts';
import { RUN } from './rules/run.ts';
import { type Outcome, Sim } from './sim.ts';

export interface RunResult {
  seed: number;
  scenario: string;
  bot: string;
  outcome: Outcome | null;
  ticks: number;
  seconds: number;
  /** How far down the river the raft got (m), and the river's length. */
  distance: number;
  riverLength: number;
  /** Knocks that cost the raft HP, and the cells it lost. */
  hits: number;
  cellsLost: number;
  /** Packages loaded at the start, still aboard at the end, and of those still whole (not broken or ruined). */
  cargo: { loaded: number; aboard: number; whole: number };
  /** The run's loop at the end: deliveries, coins, stamps, stretches passed (sim/post). */
  summary: RunSummary;
  hash: string;
  /** The hash every 50 ticks. */
  hashes: string[];
  events: SimEvent[];
  replay: Replay;
  /** Wall-clock ms the run took, for speed reports (not part of the result's identity). */
  ms: number;
}

export interface RunOptions {
  seed: number;
  bot: string;
  scenario?: string;
  /** Stop after this many ticks even if the run goes on. */
  maxTicks?: number;
  /** The post office's unlocks the run has. */
  unlocks?: readonly string[];
  /** Fixed weather for the run (rules/weather.ts WEATHER_PRESETS), in place of the seed's. */
  weather?: string | null;
}

export async function runHeadless(options: RunOptions, now: () => number = () => 0): Promise<RunResult> {
  const started = now();
  const sim = await Sim.create({ seed: options.seed, scenario: options.scenario, unlocks: options.unlocks, weather: options.weather });
  const bot: Bot = createBot(options.bot, options.seed);
  const recorder = new Recorder(sim.seed, sim.scenario, sim.unlocks, sim.weatherName);
  const limit = options.maxTicks ?? ticksFor(RUN.maxSeconds) + 1;
  const hashes: string[] = [];
  try {
    while (!sim.outcome && sim.tick < limit) {
      const input = bot.next(sim.observe());
      recorder.push(input);
      sim.step(input);
      if (sim.tick % 50 === 0) hashes.push(sim.hash());
    }
    recorder.hashes.push(...hashes);
    const obs = sim.observe();
    return {
      seed: sim.seed,
      scenario: sim.scenario,
      bot: bot.name,
      outcome: sim.outcome,
      ticks: sim.tick,
      seconds: sim.time,
      distance: obs.raft.s,
      riverLength: sim.river.length,
      hits: sim.events.all.filter((e) => e.type === 'hit').length,
      cellsLost: obs.raft.cellsLost,
      cargo: {
        loaded: obs.cargo.length,
        aboard: obs.cargo.filter((c) => c.where === 'aboard').length,
        whole: obs.cargo.filter((c) => c.where === 'aboard' && c.condition > 0).length,
      },
      summary: sim.summary(),
      hash: sim.hash(),
      hashes,
      events: sim.events.all.slice(),
      replay: recorder.replay(),
      ms: now() - started,
    };
  } finally {
    sim.dispose();
  }
}
