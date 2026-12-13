// The balance report: how the bots fare on many generated rivers, and whether the generator keeps its invariants.
// Runs spread over worker threads, so a thousand seeds take a couple of minutes (docs/PLAYTESTING.md §3).
//
//   npm run balance                       1,000 seeds: river invariants, then the helmsman, idle and courier bots,
//                                         each run from the post office (building the raft, then the river: scenario run)
//   npm run balance -- --quick            what `npm run check` runs: 24 seeds, the helmsman twice (determinism),
//                                         idle, the courier on 12 and chaos on 8, and river invariants over 200 seeds
//   npm run balance -- --seeds 1-200 --bots helmsman,chaos --scenario barrels
//   npm run balance -- --workers 4        how many worker threads (default: every core on a small machine, all but
//                                         two on one with more than 8)
//
// Writes tmp/balance/report.json and report.md: each bot's outcomes, times, hits and cells lost, where on the river its
// failures happened (which segment kind), which says what to tune, for the courier its deliveries, pay and stamps, and
// what the run's encounters came to (crates, otters, thieves, tolls, the race, the trader).
// Fails (exit 1) on a broken river invariant, a NaN, a raft outside the river, a run that is not deterministic, or a
// done line missed: the helmsman must get through 1 km (M3a's line, set when a river was about that long; the harbour
// on a shorter one) on at least 80 % of seeds and reach stretch 3 on 70 %, the idle bot must not get through and must
// sink within stretch 2 on 95 %, and the courier must reach the harbour on 30 to 60 % (M3a, M4). A quick run's few
// seeds hold looser lines: the helmsman 75 %, the courier through on some seed and delivering something.
import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import type { SimEvent } from '../src/sim/core/events.ts';
import { generatedRiver, generateRiver } from '../src/sim/river/generate.ts';
import { riverProblems } from '../src/sim/river/invariants.ts';
import { runHeadless } from '../src/sim/run.ts';
import { DEFAULT_SCENARIO, SCENARIOS } from '../src/sim/scenarios/index.ts';
import { args, ROOT } from './lib/args.ts';

type Job =
  | { kind: 'river'; seed: number }
  | { kind: 'run'; seed: number; bot: string; scenario: string; twice: boolean };

interface RunSummary {
  seed: number;
  bot: string;
  outcome: string;
  seconds: number;
  distance: number;
  riverLength: number;
  hits: number;
  cellsLost: number;
  cargo: { loaded: number; aboard: number; whole: number };
  /** The run's loop (sim/post): contracts delivered, failed and still owed at the end, pay, stamps, basket throws. */
  post: { delivered: number; failed: number; owed: number; pay: number; stamps: number; baskets: number; passed: number };
  /** What the run's encounters came to (sim/encounters), counted from its events. */
  meet: Meet;
  hash: string;
  deterministic: boolean;
}

interface Meet {
  crates: number; crateCoins: number;
  /** Otters that came aboard, paid their fare (and its coins), or swam off unpaid. */
  aboard: number; paid: number; fares: number; unpaid: number;
  /** Thieves that swam out, stole a package, or were scared off. */
  thieves: number; stolen: number; scared: number;
  tolls: number; tollCoins: number;
  /** The race's legs won and lost, and the bonus coins. */
  won: number; lost: number; bonus: number;
  /** Times tied up at a trader, swaps and pieces bought there. */
  trader: number; swaps: number; bought: number;
}

type Answer = { kind: 'river'; seed: number; problems: string[] } | { kind: 'run'; summary: RunSummary };

/** m: how far the helmsman must get on most rivers (M3a's done line, docs/ROADMAP.md). */
const THROUGH = 1000;

if (!isMainThread) {
  // A worker: answer jobs until told to stop.
  parentPort!.on('message', async (job: Job | null) => {
    if (!job) return process.exit(0);
    if (job.kind === 'river') {
      parentPort!.postMessage({ kind: 'river', seed: job.seed, problems: riverProblems(generateRiver(job.seed)) } satisfies Answer);
      return;
    }
    const r = await runHeadless({ seed: job.seed, bot: job.bot, scenario: job.scenario });
    let deterministic = true;
    if (job.twice) {
      const again = await runHeadless({ seed: job.seed, bot: job.bot, scenario: job.scenario });
      deterministic = again.hash === r.hash && again.hashes.every((h, i) => h === r.hashes[i]);
    }
    const summary: RunSummary = {
      seed: r.seed, bot: r.bot, outcome: r.outcome ?? 'unfinished', seconds: r.seconds, distance: r.distance,
      riverLength: r.riverLength, hits: r.hits, cellsLost: r.cellsLost, cargo: r.cargo, hash: r.hash, deterministic,
      post: {
        delivered: r.summary.deliveries.length, failed: r.summary.failed.length, owed: r.summary.undelivered, pay: r.summary.pay,
        stamps: r.summary.stamps.total, baskets: r.summary.basketThrows, passed: r.summary.stretchesPassed,
      },
      meet: meetOf(r.events),
    };
    parentPort!.postMessage({ kind: 'run', summary } satisfies Answer);
  });
} else {
  await main();
}

async function main(): Promise<void> {
  const opts = args(process.argv.slice(2));
  const quick = opts.flag('quick');
  const seeds = opts.range('seeds') ?? range(1, quick ? 24 : 1000);
  const riverSeeds = quick ? range(1, 200) : seeds;
  const bots = opts.string('bots', quick ? 'helmsman,idle,courier,chaos' : 'helmsman,idle,courier').split(',');
  const scenario = opts.string('scenario', DEFAULT_SCENARIO);
  // A hand-made river has no segments or stretches to say where a run failed.
  const generated = !(SCENARIOS as Record<string, { river?: string }>)[scenario]?.river;
  // The done lines judge a whole run as the game starts it (at the post office), or from the old start at rest.
  const fullRun = scenario === DEFAULT_SCENARIO || scenario === 'drift';
  const started = performance.now();

  const jobs: Job[] = riverSeeds.map((seed) => ({ kind: 'river', seed }) as Job);
  for (const bot of bots) {
    // Chaos only hunts for crashes, so a few seeds do; the courier is the slowest to run; a quick run checks
    // determinism on the helmsman.
    const botSeeds = quick && bot === 'chaos' ? seeds.slice(0, 8) : quick && bot === 'courier' ? seeds.slice(0, 12) : seeds;
    for (const seed of botSeeds) jobs.push({ kind: 'run', seed, bot, scenario, twice: quick && bot === 'helmsman' });
  }
  // A big machine keeps two cores for the rest of the desk; a small one (4 cores in a cloud box) needs them all.
  const cores = availableParallelism();
  const workers = opts.number('workers', cores > 8 ? cores - 2 : cores);
  const answers = await pool(jobs, Math.max(1, Math.min(jobs.length, workers, 16)));

  const problems: string[] = [];
  const riverAnswers = answers.filter((a): a is Extract<Answer, { kind: 'river' }> => a.kind === 'river');
  for (const a of riverAnswers) problems.push(...a.problems);
  const lines: string[] = [];
  const say = (line: string) => {
    lines.push(line);
    console.log(line);
  };
  say(`# Balance: ${seeds.length} seeds, scenario ${scenario}${quick ? ' (quick)' : ''}`);
  say('');
  say(`River invariants over ${riverAnswers.length} seeds: ${problems.length === 0 ? 'all hold' : `${problems.length} broken`}`);

  const report: Record<string, unknown> = { seeds: seeds.length, scenario, quick, riverProblems: problems, bots: {} };
  for (const bot of bots) {
    const runs = answers.flatMap((a) => (a.kind === 'run' && a.summary.bot === bot ? [a.summary] : [])).sort((a, b) => a.seed - b.seed);
    if (runs.length === 0) continue;
    const by = new Map<string, number>();
    for (const r of runs) by.set(r.outcome, (by.get(r.outcome) ?? 0) + 1);
    const finished = runs.filter((r) => r.outcome === 'finished');
    const share = finished.length / runs.length;
    const mean = (list: RunSummary[], f: (r: RunSummary) => number) => (list.length ? list.reduce((a, r) => a + f(r), 0) / list.length : 0);
    // Where the failures were: the segment kind at the place each run ended.
    const where = new Map<string, number>();
    for (const r of runs) {
      if (r.outcome === 'finished' || !generated) continue;
      const seg = generatedRiver(r.seed).segments.find((s) => r.distance >= s.s && r.distance < s.s + s.length);
      const kind = seg?.kind ?? 'end';
      where.set(kind, (where.get(kind) ?? 0) + 1);
    }
    say('');
    say(`## ${bot}`);
    say(`- ${runs.length} runs: ${[...by.entries()].sort().map(([k, n]) => `${k} ${n} (${pct(n / runs.length)})`).join(', ')}`);
    const damaged = finished.filter((r) => r.cellsLost > 0).length;
    say(`- finished runs: mean ${mean(finished, (r) => r.seconds).toFixed(1)} s, ${mean(finished, (r) => r.hits).toFixed(1)} hits, ` +
      `${mean(finished, (r) => r.cellsLost).toFixed(1)} cells lost (${damaged} of them lost any)`);
    say(`- every run: mean ${Math.round(mean(runs, (r) => r.distance))} m, ${mean(runs, (r) => r.hits).toFixed(1)} hits, ` +
      `${mean(runs, (r) => r.cellsLost).toFixed(1)} cells lost`);
    const loaded = runs[0]?.cargo.loaded ?? 0;
    if (loaded > 0) {
      say(`- cargo (${loaded} packages loaded): finished runs end with ${mean(finished, (r) => r.cargo.aboard).toFixed(1)} aboard, ` +
        `${mean(finished, (r) => r.cargo.whole).toFixed(1)} of them whole; ${finished.filter((r) => r.cargo.whole === loaded).length} of ` +
        `${finished.length} kept every package whole`);
    }
    if (where.size) say(`- failures ended in: ${[...where.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}`);
    const delivering = runs.filter((r) => r.post.delivered > 0).length;
    if (delivering > 0) {
      say(`- deliveries: mean ${mean(runs, (r) => r.post.delivered).toFixed(1)} a run (${mean(runs, (r) => r.post.baskets).toFixed(1)} into the basket), ` +
        `${mean(runs, (r) => r.post.failed).toFixed(1)} failed, ${mean(runs, (r) => r.post.owed).toFixed(1)} still owed at the end; ` +
        `pay ${mean(runs, (r) => r.post.pay).toFixed(0)} coins, ${mean(runs, (r) => r.post.stamps).toFixed(1)} stamps; ` +
        `${delivering} of ${runs.length} runs delivered something`);
    }
    const met = (f: (m: Meet) => number) => runs.reduce((a, r) => a + f(r.meet), 0);
    const per = (f: (m: Meet) => number) => (met(f) / runs.length).toFixed(2);
    const of = (f: (m: Meet) => number, g: (m: Meet) => number) => (met(g) > 0 ? pct(met(f) / met(g)) : '-');
    const each = (f: (m: Meet) => number, g: (m: Meet) => number) => (met(g) > 0 ? (met(f) / met(g)).toFixed(1) : '-');
    if (runs.some((r) => Object.values(r.meet).some((n) => n > 0))) {
      say(`- encounters, a run: ${per((m) => m.crates)} crates (${each((m) => m.crateCoins, (m) => m.crates)} coins each); ` +
        `${per((m) => m.aboard)} otters aboard, ${of((m) => m.paid, (m) => m.aboard)} paid (${each((m) => m.fares, (m) => m.paid)} coins); ` +
        `${per((m) => m.thieves)} thieves, ${of((m) => m.stolen, (m) => m.thieves)} stole and ${of((m) => m.scared, (m) => m.thieves)} scared off; ` +
        `${per((m) => m.tolls)} tolls (${each((m) => m.tollCoins, (m) => m.tolls)} coins); race legs ${met((m) => m.won)} won, ` +
        `${met((m) => m.lost)} lost; ${per((m) => m.trader)} trader visits (${met((m) => m.swaps)} swaps, ${met((m) => m.bought)} pieces bought)`);
    }
    // How far into the run each got (docs/GAME-DESIGN.md §10's bot targets): a run reaches a stretch once past the
    // start of its first segment, and sinks within it if it ends, short of the harbour, before the next one.
    if (generated) {
      const reached = (k: number) => runs.filter((r) => r.outcome === 'finished' || r.distance >= generatedRiver(r.seed).stretches[k]?.s0).length;
      const stretches = generatedRiver(runs[0]?.seed ?? 1).stretches.length;
      const parts: string[] = [];
      for (let k = 1; k < stretches; k++) parts.push(`stretch ${k + 1} ${pct(reached(k) / runs.length)}`);
      const sankBy2 = runs.length - reached(2);
      say(`- reached ${parts.join(', ')}; sank within stretch 2 on ${pct(sankBy2 / runs.length)}`);
      // M4's lines (docs/ROADMAP.md): on a full run's many seeds, the idle bot sinks within stretch 2 and the
      // helmsman reaches stretch 3.
      if (!quick && fullRun && stretches >= 3) {
        if (bot === 'idle' && sankBy2 / runs.length < 0.95) problems.push(`the idle bot sank within stretch 2 on ${pct(sankBy2 / runs.length)}, under 95 %`);
        if (bot === 'helmsman' && reached(2) / runs.length < 0.7) problems.push(`the helmsman reached stretch 3 on ${pct(reached(2) / runs.length)}, under 70 %`);
      }
    }
    const failed = runs.filter((r) => r.outcome !== 'finished').slice(0, 12);
    if (failed.length) say(`- first failures: ${failed.map((r) => `seed ${r.seed} ${r.outcome} at ${Math.round(r.distance)} m`).join('; ')}`);
    for (const r of runs) {
      if (r.outcome === 'broken' || r.outcome === 'outside') problems.push(`${bot} seed ${r.seed}: ${r.outcome}`);
      if (!r.deterministic) problems.push(`${bot} seed ${r.seed}: not deterministic`);
    }
    const done = quick ? 0.75 : 0.8;
    if (bot === 'helmsman') {
      // Through 1 km, or to the harbour of a river shorter than that: the last stretches of a run's river are its
      // test, and the helmsman has no target for the harbour (docs/GAME-DESIGN.md §10).
      const through = runs.filter((r) => r.outcome === 'finished' || r.distance >= THROUGH).length / runs.length;
      say(`- got through ${THROUGH / 1000} km on ${pct(through)}`);
      if (through < done) problems.push(`the helmsman got through ${THROUGH / 1000} km on ${pct(through)} of seeds, under ${pct(done)}`);
    }
    if (bot === 'idle' && !quick && share >= 0.8) problems.push(`the idle bot got through on ${pct(share)} of seeds: the river does not bite`);
    if (bot === 'courier' && fullRun) {
      if (!quick && (share < 0.3 || share > 0.6)) problems.push(`the courier reached the harbour on ${pct(share)} of seeds, outside 30 to 60 %`);
      if (quick && (finished.length === 0 || delivering === 0)) problems.push('the courier never got through, or never delivered a thing');
    }
    (report.bots as Record<string, unknown>)[bot] = { finished: share, outcomes: Object.fromEntries(by), where: Object.fromEntries(where), runs };
  }

  const out = join(ROOT, 'tmp', 'balance');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 1));
  writeFileSync(join(out, 'report.md'), lines.join('\n') + '\n');
  console.log(`\n${answers.length} jobs in ${((performance.now() - started) / 1000).toFixed(1)} s; wrote ${join(out, 'report.md')}`);
  if (problems.length) {
    console.log(`FAIL\n  ${problems.slice(0, 30).join('\n  ')}${problems.length > 30 ? `\n  ...and ${problems.length - 30} more` : ''}`);
    process.exit(1);
  }
}

/** Runs the jobs on `size` workers, handing each a new job as it answers. */
function pool(jobs: Job[], size: number): Promise<Answer[]> {
  return new Promise((resolve, reject) => {
    const answers: Answer[] = [];
    let next = 0, open = size;
    for (let w = 0; w < size; w++) {
      const worker = new Worker(new URL(import.meta.url), { workerData: null });
      const feed = () => worker.postMessage(next < jobs.length ? jobs[next++] : null);
      worker.on('message', (a: Answer) => {
        answers.push(a);
        if (answers.length % 100 === 0) process.stdout.write(`  ${answers.length}/${jobs.length}\r`);
        feed();
      });
      worker.on('error', reject);
      worker.on('exit', () => {
        if (--open === 0) resolve(answers);
      });
      feed();
    }
  });
}

/** Counts what the run's encounters came to from its events (docs/GAME-DESIGN.md §7). */
function meetOf(events: readonly SimEvent[]): Meet {
  const m: Meet = { crates: 0, crateCoins: 0, aboard: 0, paid: 0, fares: 0, unpaid: 0, thieves: 0, stolen: 0, scared: 0, tolls: 0, tollCoins: 0, won: 0, lost: 0, bonus: 0, trader: 0, swaps: 0, bought: 0 };
  for (const e of events) {
    const n = (v: unknown) => (typeof v === 'number' ? v : 0);
    if (e.type === 'crate') {
      m.crates++;
      m.crateCoins += n(e.coins);
    } else if (e.type === 'otter') {
      if (e.what === 'aboard') m.aboard++;
      else if (e.what === 'paid') {
        m.paid++;
        m.fares += n(e.coins);
      } else if (e.what === 'left') m.unpaid++;
    } else if (e.type === 'otters') {
      if (e.what === 'coming') m.thieves++;
      else if (e.what === 'stole') m.stolen++;
      else if (e.what === 'scared') m.scared++;
    } else if (e.type === 'toll') {
      m.tolls++;
      m.tollCoins += n(e.paid);
    } else if (e.type === 'race' && e.winner) {
      if (e.winner === 'you') m.won++;
      else m.lost++;
    } else if (e.type === 'raceBonus') m.bonus += n(e.coins);
    else if (e.type === 'moored' && e.trader) m.trader++;
    else if (e.type === 'traded' && !e.refused) m.swaps++;
    else if (e.type === 'bought' && e.from === 'trader' && !e.refused) m.bought++;
  }
  return m;
}

function range(a: number, b: number): number[] {
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}

function pct(share: number): string {
  return `${Math.round(share * 100)} %`;
}

void workerData;
