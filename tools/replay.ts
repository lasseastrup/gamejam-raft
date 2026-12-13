// Plays a recorded run again (docs/PLAYTESTING.md §3): a replay file, a run from `npm run sim` (tmp/runs/*.json) or
// a playtest's replay.json.
//
//   npm run replay -- tmp/runs/7-helmsman-drift.json             in Node: the outcome, the hash, where it diverges
//   npm run replay -- tmp/runs/7-helmsman-drift.json --browser   also in headless Chrome, which must agree with Node
//   npm run replay -- tmp/runs/7-helmsman-drift.json --headed    watch it in a Chrome window (close it to stop)
//
// Exits 1 if the run goes its own way: its recorded hashes (every 50 ticks) differ from this build's, or Chrome and
// Node disagree. A replay recorded by another sim version may differ on purpose; the tool says so.
import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { Player, replayIn, SIM_VERSION } from '../src/sim/replay.ts';
import { Sim } from '../src/sim/sim.ts';
import { args, ROOT } from './lib/args.ts';
import { DESKTOP, launchBrowser, openPage, waitForGame } from './lib/browser.ts';
import { serve } from './lib/server.ts';

const opts = args(process.argv.slice(2));
const file = opts.positional[0];
if (!file) {
  console.log('usage: npm run replay -- <replay.json | tmp/runs/<run>.json> [--browser | --headed] [--dist]');
  process.exit(1);
}
const path = resolve(file);
const data: unknown = JSON.parse(readFileSync(path, 'utf8'));
const replay = replayIn(data);
if (!replay) {
  console.log(`${file} holds no replay (expected format "rapid-post-replay", or a run from npm run sim)`);
  process.exit(1);
}

const problems: string[] = [];
if (replay.simVersion !== SIM_VERSION) {
  console.log(`note: recorded with sim version ${replay.simVersion}, this build is ${SIM_VERSION}: it may play out differently`);
}
if (replay.tuned) {
  // The debug menu changed its rules mid-run; this plays it on the code's, so it may part from its hashes.
  console.log(`note: a tuned run (rules changed with the debug menu): ${JSON.stringify(replay.tuned)}`);
}

// Node first: the reference.
const sim = await Sim.create({ seed: replay.seed, scenario: replay.scenario, unlocks: replay.unlocks, weather: replay.weather });
const player = new Player(replay);
let diverged = -1;
try {
  while (!sim.outcome && sim.tick < replay.ticks) {
    sim.step(player.next());
    if (sim.tick % 50 === 0 && diverged < 0) {
      const recorded = replay.hashes?.[sim.tick / 50 - 1];
      if (recorded !== undefined && recorded !== sim.hash()) diverged = sim.tick;
    }
  }
} catch (e) {
  sim.dispose();
  throw e;
}
const obs = sim.observe();
const hash = sim.hash();
const outcome = sim.outcome ?? 'unfinished';
const ticks = sim.tick;
console.log(`replay of seed ${replay.seed} on ${replay.scenario}: ${outcome} at ${sim.time.toFixed(1)} s, ` +
  `${Math.round(obs.raft.s)}/${Math.round(sim.river.length)} m, hash ${hash}`);
sim.dispose();
if (ticks < replay.ticks && outcome !== 'unfinished') {
  problems.push(`the run ended at tick ${ticks}, before the replay's ${replay.ticks} ticks: it went its own way`);
}
if (diverged >= 0) problems.push(`it diverges from the recorded hashes by tick ${diverged}`);
else if (replay.hashes?.length) console.log(`  matches all ${replay.hashes.length} recorded hashes`);

if (opts.flag('browser') || opts.flag('headed')) {
  const headed = opts.flag('headed');
  const served = await serve({ dist: opts.flag('dist') });
  const launched = await launchBrowser({ headed, software: opts.flag('software') });
  const opened = await openPage(launched.browser, `${served.url}?paused`, DESKTOP);
  try {
    const page = opened.page;
    await waitForGame(page);
    await page.evaluate((r) => window.__game!.play(r), replay);
    if (headed) {
      await page.evaluate(() => window.__game!.resume());
      console.log('  playing in the Chrome window at real speed; close it to stop');
      await page.waitForEvent('close', { timeout: 0 });
    } else {
      let state = await page.evaluate(() => window.__game!.state());
      while (state.phase === 'running' && state.tick < replay.ticks) {
        state = await page.evaluate((n) => window.__game!.step(n), Math.min(1000, replay.ticks - state.tick));
      }
      const chrome = await page.evaluate(() => window.__game!.hash());
      if (chrome === hash && state.tick === ticks) console.log(`  Chrome agrees: ${chrome} at tick ${state.tick}`);
      else problems.push(`Chrome disagrees: ${chrome} at tick ${state.tick}, Node ${hash} at tick ${ticks}`);
      problems.push(...opened.problems);
    }
  } finally {
    await opened.close().catch(() => {});
    await launched.browser.close();
    await served.close();
  }
}

const inside = relative(ROOT, path);
if (!inside.startsWith('..')) {
  console.log(`  to watch it: npm run dev, then open http://localhost:5173/?replay=/${inside.replace(/\\/g, '/')}`);
}
if (problems.length) {
  console.log(`FAIL\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
