// The river camera's gallery: the game's own camera at the moments that test it, on any seeds, on a desktop and an
// emulated phone, so camera work can be judged on before-and-after pictures (docs/PLAYTESTING.md §4).
//
//   npm run camera -- --seeds 7,162 --label before        every moment on those seeds, desktop
//   npm run camera -- --seeds 7 --phone --label after     an emulated phone in portrait
//   npm run camera -- --seeds 7 --only bend,dock --label after --compare before
//   npm run camera -- --scenario slipway-build --only start,launch --label after
//
// A headless run of the same seed, scenario and bot finds the moments, so the browser plays the identical run:
//   start   the first tick (in the slip, on a run that starts in the post office's slipway)
//   launch  2 s after the raft leaves the slip
//   bend    entering the sharpest bend the raft passes
//   dock    12 m before the first stretch's first dock
//   bank    beside the highest bank along the raft's way (ground 4–10 m past the water's edge)
//   rapids  10 m before the fastest water
//   fall    10 m before a waterfall's lip
//   drop    the raft 6 m past the lip, in the pool below it
//   bridge  the raft under the first low bridge on its way
//   hit     just after the hardest knock
// The page is stepped on game time up to each moment and drawn on the way, so the camera's springs run as they would.
// Writes tmp/camera/<label>/<seed>-<moment>[-phone].png and sheet.png; --compare <label> adds compare-<label>.png, the
// two labels side by side.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { makeGround } from '../src/render/terrain.ts';
import { createBot } from '../src/sim/bots/index.ts';
import { emptySample } from '../src/sim/river/field.ts';
import { Sim } from '../src/sim/sim.ts';
import { args, ROOT } from './lib/args.ts';
import { DESKTOP, launchBrowser, openPage, PHONE, waitForGame } from './lib/browser.ts';
import { serve } from './lib/server.ts';

const o = args(process.argv.slice(2));
const seeds = o.range('seeds') ?? [o.number('seed', 7)];
const scenario = o.string('scenario', 'drift');
const bot = o.string('bot', 'helmsman');
const label = o.string('label', 'current');
const only = o.optional('only')?.split(',');
const compare = o.optional('compare');
const hours = o.optional('time');
const device = o.flag('phone') ? PHONE : DESKTOP;
const suffix = device === PHONE ? '-phone' : '';
const OUT = join(ROOT, 'tmp', 'camera', label);
mkdirSync(OUT, { recursive: true });

interface Moment {
  name: string;
  tick: number;
  note: string;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Plays the run headless and picks its moments. */
async function moments(seed: number): Promise<Moment[]> {
  const sim = await Sim.create({ seed, scenario });
  const driver = createBot(bot, seed);
  const s: number[] = [];
  let launched = -1;
  while (!sim.outcome && sim.tick < 50 * 900) {
    sim.step(driver.next(sim.observe()));
    s.push(sim.observe().raft.s);
    if (launched < 0 && sim.events.all.some((e) => e.type === 'launch')) launched = sim.tick;
  }
  const river = sim.river;
  const events = sim.events.all.slice();
  sim.dispose();
  const s0 = s[0] ?? 0, s1 = s[s.length - 1] ?? 0;
  const reach = (target: number) => {
    const k = s.findIndex((v) => v >= target);
    return k < 0 ? -1 : k + 1;
  };
  const found: Moment[] = [{ name: 'start', tick: 0, note: 'the first tick' }];
  if (launched >= 0) found.push({ name: 'launch', tick: launched + 100, note: '2 s after the launch' });
  // The sharpest bend: the heading's change over 20 m, along the raft's way.
  let bend = { s: -1, turn: 0 };
  for (let x = s0 + 30; x < s1 - 30; x += 2) {
    const turn = Math.abs(wrap(river.heading(x + 10) - river.heading(x - 10)));
    if (turn > bend.turn) bend = { s: x, turn };
  }
  if (bend.s > 0) found.push({ name: 'bend', tick: reach(bend.s - 12), note: `entering a bend that turns ${Math.round((bend.turn * 180) / Math.PI)}° in 20 m at ${Math.round(bend.s)} m` });
  const dock = river.docks.find((d) => d.kind === 'dock' && d.s > s0 + 25 && d.s < s1);
  if (dock) found.push({ name: 'dock', tick: reach(dock.s - 12), note: `12 m before the dock at ${Math.round(dock.s)} m` });
  const ground = makeGround(river);
  let bank = { s: -1, rise: -Infinity };
  for (let x = s0 + 20; x < s1 - 10; x += 4) {
    const c = river.centre(x), hw = river.halfWidth(x);
    for (const side of [-1, 1]) {
      for (const out of [4, 7, 10]) {
        const d = side * (hw + out);
        const rise = ground.height(c.x - c.tz * d, c.z + c.tx * d) - c.y;
        if (rise > bank.rise) bank = { s: x, rise };
      }
    }
  }
  if (bank.s > 0) found.push({ name: 'bank', tick: reach(bank.s - 4), note: `a bank ${bank.rise.toFixed(1)} m above the water at ${Math.round(bank.s)} m` });
  const probe = emptySample();
  let fast = { s: -1, v: 0 };
  for (let x = s0 + 20; x < s1 - 10; x += 2) {
    const c = river.centre(x);
    river.sample(c.x, c.z, probe, probe.segment);
    const v = Math.hypot(probe.flowX, probe.flowZ);
    if (v > fast.v) fast = { s: x, v };
  }
  if (fast.s > 0) found.push({ name: 'rapids', tick: reach(fast.s - 10), note: `${fast.v.toFixed(1)} m/s water at ${Math.round(fast.s)} m` });
  const fall = river.falls.find((f) => f.s > s0 + 20 && f.s < s1);
  if (fall) found.push({ name: 'fall', tick: reach(fall.s - 10), note: `a ${fall.drop.toFixed(1)} m fall at ${Math.round(fall.s)} m` });
  if (fall) found.push({ name: 'drop', tick: reach(fall.s + 6), note: `6 m past the lip of a ${fall.drop.toFixed(1)} m fall` });
  const bridge = river.bridges.find((b) => b.s > s0 + 20 && b.s < s1);
  if (bridge) found.push({ name: 'bridge', tick: reach(bridge.s + 1), note: `under the low bridge at ${Math.round(bridge.s)} m` });
  const hits = events.filter((e) => e.type === 'hit').sort((a, b) => (b.speed as number) - (a.speed as number));
  if (hits.length) found.push({ name: 'hit', tick: hits[0].tick + 3, note: `a ${hits[0].speed} m/s knock` });
  return found.filter((m) => m.tick >= 0 && (!only || only.includes(m.name))).sort((a, b) => a.tick - b.tick);
}

const served = await serve();
const launchedBrowser = await launchBrowser({});
const shots: { file: string; seed: number; moment: Moment }[] = [];
let failed = false;
try {
  for (const seed of seeds) {
    const list = await moments(seed);
    const opened = await openPage(launchedBrowser.browser, `${served.url}?seed=${seed}&scenario=${scenario}&bot=${bot}&paused${hours ? `&time=${hours}` : ''}`, device);
    const page = opened.page;
    await waitForGame(page);
    // The loading veil fades out over 0.4 s once the game is ready: shoot the game, not the veil.
    await page.waitForFunction(() => document.getElementById('loading')?.hidden ?? true, null, { timeout: 5000 }).catch(() => {});
    let tick = 0;
    for (const m of list) {
      // Coarse steps until 5 s before, then 2 ticks a draw, so the camera settles as it would at a frame rate.
      while (tick < m.tick) {
        const n = Math.min(m.tick - tick, m.tick - tick > 250 ? 50 : 2);
        await page.evaluate((k) => window.__game!.step(k), n);
        tick += n;
      }
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const file = `${seed}-${m.name}${suffix}.png`;
      await page.screenshot({ path: join(OUT, file) });
      shots.push({ file, seed, moment: m });
      console.log(`  ${file}: tick ${m.tick}, ${m.note}`);
    }
    const problems = [...opened.problems, ...(await page.evaluate(() => window.__game!.errors()))];
    if (problems.length) {
      failed = true;
      console.log(`  seed ${seed} problems: ${problems.slice(0, 4).join(' | ')}`);
    }
    await opened.close();
  }
  // One sheet of this label; and side by side with another, if asked.
  const portrait = device === PHONE;
  const cell = (dir: string, f: string) => `<img src="${pathToFileURL(join(dir, f)).href}">`;
  const style = `body { margin: 0; padding: 12px; background: #0f2226; color: #e8e4da; font: 13px system-ui, sans-serif; }
    h1 { font-size: 16px; margin: 0 0 8px; } figure { margin: 0; } img { width: 100%; display: block; border-radius: 4px; }
    figcaption { padding: 3px 0 0; color: #cdd; }`;
  const sheet = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${style}
    .grid { display: grid; grid-template-columns: repeat(${portrait ? 6 : 3}, 1fr); gap: 8px; }</style></head><body>
    <h1>camera: ${label}, ${device.name}, ${scenario}, ${bot}</h1><div class="grid">${shots.map((s) =>
      `<figure>${cell(OUT, s.file)}<figcaption>seed ${s.seed} · ${s.moment.name} · ${s.moment.note}</figcaption></figure>`).join('')}</div></body></html>`;
  await render(sheet, join(OUT, `sheet${suffix}.html`), join(OUT, `sheet${suffix}.png`));
  if (compare) {
    const other = join(ROOT, 'tmp', 'camera', compare);
    const rows = shots.filter((s) => existsSync(join(other, s.file)));
    const pairs = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${style}
      .grid { display: grid; grid-template-columns: repeat(${portrait ? 4 : 2}, 1fr); gap: 8px; }</style></head><body>
      <h1>camera: ${compare} (left) and ${label} (right), ${device.name}</h1><div class="grid">${rows.map((s) =>
        `<figure>${cell(other, s.file)}<figcaption>${compare} · seed ${s.seed} · ${s.moment.name}</figcaption></figure>` +
        `<figure>${cell(OUT, s.file)}<figcaption>${label} · ${s.moment.note}</figcaption></figure>`).join('')}</div></body></html>`;
    await render(pairs, join(OUT, `compare-${compare}${suffix}.html`), join(OUT, `compare-${compare}${suffix}.png`));
    console.log(`  ${rows.length} pairs in compare-${compare}${suffix}.png`);
  }
  console.log(`camera: ${shots.length} shots in ${OUT}`);
} finally {
  await launchedBrowser.browser.close();
  await served.close();
}
process.exit(failed ? 1 : 0);

async function render(html: string, htmlFile: string, pngFile: string): Promise<void> {
  writeFileSync(htmlFile, html);
  const page = await launchedBrowser.browser.newPage({ viewport: { width: 1600, height: 900 } });
  await page.goto(pathToFileURL(htmlFile).href, { waitUntil: 'load' });
  await page.screenshot({ path: pngFile, fullPage: true });
  await page.close();
}
