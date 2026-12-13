// A whole run in the browser with a bot, for an agent to look at (docs/PLAYTESTING.md §4).
//
//   npm run playtest -- --seed 7 --bot helmsman            the run from the post office, a shot every 10 s of game time
//   npm run playtest -- --seed 7 --scenario narrows --every 5
//   npm run playtest -- --seed 7 --software --every 30 --chunk 100   a whole run on SwiftShader: fewer frames drawn
//   npm run playtest -- --seed 7 --weather storm            fixed weather (rules/weather.ts WEATHER_PRESETS)
//   npm run playtest -- --phone | --quality medium | --dist | --software | --headed
//   npm run playtest -- --perf               frame times against the tier's budget, at 1080p in a headed window placed
//                                            off-screen (headless pacing is not a real browser's); --uncapped lifts vsync
//
// The bot plays on game time: the page is paused and stepped, so a four-minute run takes seconds and every run of a
// seed draws the same pictures. A shot is taken every `--every` seconds, at each event (at most one every 3 s) and at
// the end. Then the same seed runs for 5 s at real speed to measure frame times (headless, so indicative only, unless
// --perf).
//
// Writes tmp/playtests/<date>-<seed>-<bot>-<scenario>/: report.md, report.json, replay.json, shots/*.png, and
// contact.png with every shot on one sheet. Node then plays the same seed and bot and must reach the same hash.
// Exits 1 on page or console errors, a blank or frozen frame, a shot's frame over the tier's draw calls or triangles
// (docs/LOOK.md §7), a broken invariant (outcome broken or outside), or a hash that Node does not reproduce.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { RUN } from '../src/sim/rules/run.ts';
import { runHeadless } from '../src/sim/run.ts';
import { DEFAULT_SCENARIO } from '../src/sim/scenarios/index.ts';
import { args, ROOT } from './lib/args.ts';
import { QUALITY_BUDGETS, isQualityTier } from '../src/render/quality.ts';
import { DESKTOP, decodePng, launchBrowser, looksAlive, openPage, PHONE, pictureStats, waitForGame } from './lib/browser.ts';
import { describeFrames, type FrameMetrics, HD, judgeFrames, perfFlags } from './lib/perf.ts';
import { serve } from './lib/server.ts';

const opts = args(process.argv.slice(2));
const seed = opts.number('seed', 1);
const bot = opts.string('bot', 'helmsman');
const scenario = opts.string('scenario', DEFAULT_SCENARIO);
const weather = opts.optional('weather') ?? null;
const every = opts.number('every', 10);
const quality = opts.optional('quality');
const perf = opts.flag('perf');
const uncapped = opts.flag('uncapped');
const device = opts.flag('phone') ? PHONE : perf ? HD : DESKTOP;
/**
 * Ticks per step between looks at the run, each step one drawn frame: events are caught within this much game time.
 * On SwiftShader every frame costs about a second, so a batch of whole runs there steps 100 at a time.
 */
const CHUNK = Math.max(1, Math.round(opts.number('chunk', 25)));
/** s: the least game time between two shots taken for events, so a raft grinding along a bank is not 40 shots. */
const EVENT_GAP = 3;

const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
const OUT = join(ROOT, 'tmp', 'playtests', `${stamp}-${seed}-${bot}-${scenario}`);
mkdirSync(join(OUT, 'shots'), { recursive: true });

interface Shot {
  file: string;
  time: number;
  s: number;
  note: string;
  event: boolean;
  /** The shot's frame, every pass: what the tier's budget counts (docs/LOOK.md §7). */
  draws: number;
  triangles: number;
}

const started = Date.now();
const served = await serve({ dist: opts.flag('dist') });
const launched = await launchBrowser({
  headed: opts.flag('headed') || perf, software: opts.flag('software'), args: perf ? perfFlags(uncapped) : [],
});
const query = `?seed=${seed}&scenario=${scenario}&bot=${bot}&paused${quality ? `&quality=${quality}` : ''}${weather ? `&weather=${weather}` : ''}`;
console.log(`playtest: ${served.url}${query} on ${device.name}, ${launched.name} (${launched.gl}: ${launched.renderer})`);
const opened = await openPage(launched.browser, served.url + query, device);
const problems: string[] = [];
const shots: Shot[] = [];
let failed = false;
try {
  const page = opened.page;
  await waitForGame(page);
  let previous: Buffer | null = null;
  let tier = '';
  const shoot = async (note: string, event = false) => {
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const state = await page.evaluate(() => window.__game!.state());
    const drawn = await page.evaluate(() => window.__game!.metrics());
    tier = drawn.tier;
    const file = `shots/${String(shots.length).padStart(3, '0')}.png`;
    const png = await page.screenshot({ path: join(OUT, file) });
    const dead = looksAlive(pictureStats(decodePng(png)));
    if (dead) problems.push(`${file}: ${dead}`);
    if (previous && previous.equals(png)) problems.push(`${file}: frozen (the same picture as the shot before)`);
    previous = png;
    shots.push({ file, time: state.time, s: state.raft.s, note, event, draws: drawn.drawCalls, triangles: drawn.triangles });
  };

  await shoot('start');
  let state = await page.evaluate(() => window.__game!.state());
  let nextShot = every;
  let lastEventTick = Math.max(-1, ...state.events.map((e) => e.tick));
  let lastEventShot = -Infinity;
  // The sim ends a run itself at RUN.maxSeconds (a timeout), so this bound only guards against a page that stops
  // ending runs; five stretches take 15 to 20 minutes of game time.
  while (state.phase === 'running' && state.time <= RUN.maxSeconds + 1) {
    state = await page.evaluate((n) => window.__game!.step(n), CHUNK);
    const fresh = state.events.filter((e) => e.tick > lastEventTick);
    if (fresh.length) lastEventTick = fresh[fresh.length - 1].tick;
    if (state.phase !== 'running') break;
    if (fresh.length && state.time - lastEventShot >= EVENT_GAP) {
      lastEventShot = state.time;
      await shoot(fresh.map((e) => e.type).join(', '), true);
    } else if (state.time >= nextShot) {
      await shoot(`${Math.round(state.raft.s)} m`);
    }
    while (nextShot <= state.time) nextShot += every;
  }
  await shoot(`end: ${state.outcome ?? 'unfinished'}`, true);
  const final = await page.evaluate(() => window.__game!.state());
  const hash = await page.evaluate(() => window.__game!.hash());
  const replay = await page.evaluate(() => window.__game!.record());
  writeFileSync(join(OUT, 'replay.json'), JSON.stringify(replay));

  // Node plays the same seed, bot and scenario, and must land on the same hash at the same tick.
  const node = await runHeadless({ seed, bot, scenario, weather, maxTicks: final.tick });
  const agrees = node.hash === hash && node.ticks === final.tick;
  if (!agrees) problems.push(`Node does not reproduce the run: Node ${node.hash} at tick ${node.ticks}, Chrome ${hash} at tick ${final.tick}`);
  if (final.outcome === 'broken' || final.outcome === 'outside') problems.push(`the run broke an invariant: ${final.outcome}`);

  // Every shot's frame against the tier's budget: draw calls and triangles do not depend on the machine, so a whole
  // run of them says whether the river stays within budget all the way down. A shot's frame is the second after a
  // step, with the clock still, so it is not one that re-bakes the sky for the clock (LOOK §7 counts that apart).
  const most = (key: 'draws' | 'triangles') => shots.reduce((a, b) => (b[key] > a[key] ? b : a));
  const peakDraws = most('draws'), peakTriangles = most('triangles');
  let drawnLine = `at most ${peakDraws.draws} draws (${peakDraws.file}) and ${Math.round(peakTriangles.triangles / 1000)}k ` +
    `triangles (${peakTriangles.file}) over ${shots.length} shots (${tier})`;
  if (isQualityTier(tier)) {
    const budget = QUALITY_BUDGETS[tier];
    drawnLine += `, against ${budget.drawCalls} and ${budget.triangles / 1000}k`;
    if (peakDraws.draws > budget.drawCalls) problems.push(`${peakDraws.file}: ${peakDraws.draws} draw calls, over the ${tier} budget of ${budget.drawCalls}`);
    if (peakTriangles.triangles > budget.triangles) {
      problems.push(`${peakTriangles.file}: ${Math.round(peakTriangles.triangles / 1000)}k triangles, over the ${tier} budget of ${budget.triangles / 1000}k`);
    }
  }

  // Real time, for frame times: the same seed again, played by the bot for 5 s once the first frames have settled.
  await page.evaluate((o) => window.__game!.reset(o), { seed, scenario, bot });
  if (perf) await page.evaluate(() => window.__game!.timing(true));
  await page.evaluate(() => window.__game!.resume());
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.__game!.resetMetrics());
  await page.waitForTimeout(5000);
  const metrics = await page.evaluate(() => window.__game!.metrics());
  await page.evaluate(() => window.__game!.pause());
  // --perf: the tier's budget (docs/LOOK.md §7). Draw calls and triangles do not depend on what else the machine
  // runs, so going over fails; frame times are judged as tools/lib/perf.ts says, and reported.
  let budgetLine = '';
  if (perf && isQualityTier(metrics.tier)) {
    const budget = QUALITY_BUDGETS[metrics.tier];
    const frames = judgeFrames(metrics as FrameMetrics, budget.frameMs, uncapped);
    if (metrics.drawCalls > budget.drawCalls) problems.push(`${metrics.drawCalls} draw calls, over the ${metrics.tier} budget of ${budget.drawCalls}`);
    if (metrics.triangles > budget.triangles) problems.push(`${Math.round(metrics.triangles / 1000)}k triangles, over the ${metrics.tier} budget of ${budget.triangles / 1000}k`);
    budgetLine = `${metrics.tier} budget ${budget.frameMs} ms, ${budget.drawCalls} draws, ${budget.triangles / 1e6}M triangles: ` +
      `frames ${frames.ok ? 'within' : 'OVER'}; ${describeFrames(metrics as FrameMetrics, budget.frameMs, uncapped)}`;
  }
  problems.push(...opened.problems, ...(await page.evaluate(() => window.__game!.errors())));

  const outcome = final.outcome ?? 'unfinished';
  const summary = `seed ${seed} ${bot} on ${scenario}: ${outcome} at ${final.time.toFixed(1)} s, ` +
    `${Math.round(final.raft.s)}/${Math.round(final.riverLength)} m, ${node.hits} hits, hash ${hash}` +
    ` (Node ${agrees ? 'agrees' : 'DISAGREES'})`;
  const perfText = `${metrics.fps} fps, frame p50 ${metrics.frameMs.p50} ms, p95 ${metrics.frameMs.p95} ms, ` +
    `${metrics.drawCalls} draws, ${Math.round(metrics.triangles / 1000)}k triangles, ${metrics.width}×${metrics.height} ` +
    `(${metrics.tier}, ${metrics.gpu})`;
  const report = {
    summary, seed, bot, scenario, device: device.name, browser: launched.name, gl: launched.gl,
    renderer: launched.renderer, outcome, seconds: final.time, ticks: final.tick, distance: final.raft.s,
    riverLength: final.riverLength, hits: node.hits, hash, nodeHash: node.hash, nodeAgrees: agrees, metrics, shots,
    events: node.events, problems, wallSeconds: (Date.now() - started) / 1000,
  };
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 1));
  writeFileSync(join(OUT, 'report.md'), [
    `# Playtest: seed ${seed}, ${bot}, ${scenario}`,
    '',
    summary,
    '',
    `- Device: ${device.name}; ${launched.name} on ${launched.gl === 'gpu' ? 'the GPU' : 'SwiftShader'} (${launched.renderer})`,
    perf ? `- Frame times (5 s at real speed, headed off-screen${uncapped ? ', uncapped' : ''}): ${perfText}` :
      `- Frame times (5 s at real speed, headless, so indicative): ${perfText}`,
    ...(budgetLine ? [`- Budget: ${budgetLine}`] : []),
    `- Drawn: ${drawnLine}`,
    `- Problems: ${problems.length ? '' : 'none'}`,
    ...problems.map((p) => `  - ${p}`),
    '',
    '## Events',
    '',
    ...(node.events.length ? node.events.map((e) => `- ${(e.tick / 50).toFixed(1)} s: ${e.type}`) : ['None.']),
    '',
    '## Shots',
    '',
    'contact.png has them all on one sheet.',
    '',
    ...shots.map((s) => `- ${s.file}: ${s.time.toFixed(1)} s, ${Math.round(s.s)} m, ${s.note} (${s.draws} draws, ${Math.round(s.triangles / 1000)}k triangles)`),
    '',
  ].join('\n'));

  // The contact sheet: every shot on one page with its caption, screenshotted by the same browser.
  const portrait = device.viewport.height > device.viewport.width;
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    body { margin: 0; padding: 14px; background: #0f2226; color: #e8e4da; font: 13px system-ui, sans-serif; }
    h1 { font-size: 16px; margin: 0 0 4px; } p { margin: 0 0 12px; color: #aab; }
    .grid { display: grid; grid-template-columns: repeat(${portrait ? 8 : 4}, 1fr); gap: 8px; }
    figure { margin: 0; } img { width: 100%; display: block; border-radius: 4px; }
    figcaption { padding: 3px 0 0; } .ev { color: #f4b740; }
    </style></head><body><h1>${summary}</h1><p>${perfText}${problems.length ? ` · ${problems.length} problems` : ''}</p>
    <div class="grid">${shots.map((s) => `<figure><img src="${s.file}"><figcaption${s.event ? ' class="ev"' : ''}>` +
      `${s.time.toFixed(0)} s · ${s.note}</figcaption></figure>`).join('')}</div></body></html>`;
  writeFileSync(join(OUT, 'contact.html'), html);
  const sheet = await launched.browser.newPage({ viewport: { width: 1600, height: 900 } });
  await sheet.goto(pathToFileURL(join(OUT, 'contact.html')).href, { waitUntil: 'load' });
  await sheet.screenshot({ path: join(OUT, 'contact.png'), fullPage: true });
  await sheet.close();

  console.log(`  ${summary}`);
  console.log(`  ${perfText}`);
  if (budgetLine) console.log(`  ${budgetLine}`);
  console.log(`  drawn: ${drawnLine}`);
  console.log(`  ${shots.length} shots; contact.png, report.md and replay.json in ${OUT}`);
  failed = problems.length > 0;
} catch (e) {
  failed = true;
  problems.push(`playtest crashed: ${e instanceof Error ? e.stack ?? e.message : String(e)}`);
} finally {
  await opened.close();
  await launched.browser.close();
  await served.close();
}

if (failed) {
  console.log(`FAIL (${problems.length} problems)\n  ${problems.slice(0, 12).join('\n  ')}`);
  process.exit(1);
}
console.log(`ok in ${((Date.now() - started) / 1000).toFixed(1)} s`);
