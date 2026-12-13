// Headless runs: a bot plays whole runs in Node, far faster than real time.
//
//   npm run sim -- --seed 7 --bot helmsman      one run from the post office: a summary line and tmp/runs/7-helmsman-run.json
//   npm run sim -- --seeds 1-200 --bot idle     a batch, with a table of outcomes
//   npm run sim -- --seed 7 --twice             runs it twice and fails unless every hash matches
//   npm run sim -- --scenario narrows           start from a named scenario (src/sim/scenarios; drift skips the building)
//   npm run sim -- --weather storm              fixed weather (rules/weather.ts WEATHER_PRESETS) instead of the seed's
//
// Fails (exit 1) on a broken invariant: a NaN, a raft outside the river, or a determinism mismatch.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runHeadless, type RunResult } from '../src/sim/run.ts';
import { DEFAULT_SCENARIO } from '../src/sim/scenarios/index.ts';
import { args, ROOT } from './lib/args.ts';

const opts = args(process.argv.slice(2));
const bot = opts.string('bot', 'helmsman');
const scenario = opts.string('scenario', DEFAULT_SCENARIO);
const weather = opts.optional('weather') ?? null;
const twice = opts.flag('twice');
const quiet = opts.flag('quiet');
const seeds = opts.range('seeds') ?? [opts.number('seed', 1)];

const out = join(ROOT, 'tmp', 'runs');
mkdirSync(out, { recursive: true });

const now = () => performance.now();
const results: RunResult[] = [];
const problems: string[] = [];
const INVARIANT_OUTCOMES = new Set(['broken', 'outside']);

/** The clock's hour as the HUD shows it. */
const hhmm = (h: number) => `${String(Math.floor(h) % 24).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;

const line = (r: RunResult) => {
  const p = r.summary;
  const taken = p.deliveries.length + p.failed.length + p.undelivered;
  return `seed ${r.seed} ${r.bot} ${r.scenario}: ${r.outcome ?? 'unfinished'} at ${r.seconds.toFixed(1)} s (${hhmm(p.hour)}), ` +
    `${Math.round(r.distance)}/${Math.round(r.riverLength)} m, ${r.hits} hits, ${r.cellsLost} cells lost, ` +
    (taken ? `${p.deliveries.length}/${taken} delivered, ${p.pay} coins paid, ${p.stamps.total} stamps, ` : '') +
    (r.cargo.loaded ? `${r.cargo.whole}/${r.cargo.loaded} packages whole aboard, ` : '') +
    `hash ${r.hash} (${Math.round(r.ms)} ms)`;
};

for (const seed of seeds) {
  const r = await runHeadless({ seed, bot, scenario, weather }, now);
  results.push(r);
  if (!quiet || seeds.length === 1) console.log(line(r));
  if (r.outcome && INVARIANT_OUTCOMES.has(r.outcome)) problems.push(`seed ${seed}: ${r.outcome}`);
  if (twice) {
    const again = await runHeadless({ seed, bot, scenario, weather }, now);
    const at = r.hashes.findIndex((h, i) => h !== again.hashes[i]);
    if (again.hash !== r.hash || at >= 0) {
      problems.push(`seed ${seed}: not deterministic (first difference near tick ${at >= 0 ? (at + 1) * 50 : r.ticks})`);
    } else if (!quiet || seeds.length === 1) {
      console.log(`  same again: ${again.hash}`);
    }
  }
  if (seeds.length === 1) {
    const file = join(out, `${seed}-${bot}-${scenario}.json`);
    writeFileSync(file, JSON.stringify(r, null, 1));
    console.log(`  wrote ${file}`);
  }
}

if (seeds.length > 1) {
  const by = new Map<string, number>();
  for (const r of results) by.set(r.outcome ?? 'unfinished', (by.get(r.outcome ?? 'unfinished') ?? 0) + 1);
  const table = [...by.entries()].sort().map(([k, n]) => `${k} ${n} (${Math.round((100 * n) / results.length)} %)`);
  const avg = (f: (r: RunResult) => number) => results.reduce((a, r) => a + f(r), 0) / results.length;
  console.log(`${results.length} runs, ${bot}, ${scenario}: ${table.join(', ')}`);
  console.log(`  mean ${avg((r) => r.seconds).toFixed(1)} s, ${Math.round(avg((r) => r.distance))} m, ${avg((r) => r.hits).toFixed(1)} hits, ` +
    `${avg((r) => r.cellsLost).toFixed(1)} cells lost; ` +
    (results[0].cargo.loaded ? `${avg((r) => r.cargo.whole).toFixed(1)} of ${results[0].cargo.loaded} packages whole aboard; ` : '') +
    `${Math.round(avg((r) => r.ms))} ms per run`);
  const file = join(out, `batch-${bot}-${scenario}.json`);
  writeFileSync(file, JSON.stringify(results.map(({ events: _e, replay: _r, hashes: _h, ...rest }) => rest), null, 1));
  console.log(`  wrote ${file}`);
}

if (problems.length) {
  console.log(`FAIL\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
