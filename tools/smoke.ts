// Every page in a real browser, on a desktop viewport and an emulated phone (docs/PLAYTESTING.md §9).
//
//   npm run smoke                 Vite's dev server, headless Chrome (Edge if there is no Chrome)
//   npm run smoke -- --dist       the last build in dist/ instead (npm run build first)
//   npm run smoke -- --software   WebGL by SwiftShader even when the GPU works (what CI gets)
//   npm run smoke -- --headed     watch it happen
//
// For each page: no errors, a frame that is not black, blank or flat, and the game's own checks: it runs, the raft
// floats in the river, Chrome replays a run recorded in Node to the same hash, and five restarts leak nothing.
// Screenshots and smoke.json go to tmp/smoke/. Exits 1 on any failure.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { runHeadless } from '../src/sim/run.ts';
import { args, ROOT } from './lib/args.ts';
import { DESKTOP, decodePng, type Device, launchBrowser, looksAlive, openPage, PHONE, pictureStats, waitForGame } from './lib/browser.ts';
import { serve } from './lib/server.ts';
import { PAGES, type PageSpec } from './pages.ts';

const opts = args(process.argv.slice(2));
const OUT = join(ROOT, 'tmp', 'smoke');
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

interface Check {
  device: string;
  page: string;
  name: string;
  ok: boolean;
  detail: string;
}

const checks: Check[] = [];
const started = performance.now();
const log = (s: string) => console.log(s);

function check(device: string, page: string, name: string, ok: boolean, detail = ''): void {
  checks.push({ device, page, name, ok, detail });
  log(`  ${ok ? 'ok  ' : 'FAIL'} ${device}/${page}: ${name}${detail ? ` (${detail})` : ''}`);
}

async function screenshot(page: Page, file: string) {
  const png = await page.screenshot({ path: join(OUT, file) });
  return pictureStats(decodePng(png));
}

/** Heap in use after a forced garbage collection, through the DevTools protocol. */
async function heapAfterGc(page: Page): Promise<number> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('HeapProfiler.collectGarbage');
  const { usedSize } = await cdp.send('Runtime.getHeapUsage');
  await cdp.detach();
  return usedSize;
}

async function gameChecks(page: Page, device: Device, problems: string[]): Promise<void> {
  const d = device.name;
  await waitForGame(page);
  const before = await page.evaluate(() => window.__game!.state());
  check(d, 'game', 'boots paused at tick 0', before.tick === 0 && before.paused, `tick ${before.tick}`);
  const after = await page.evaluate(() => window.__game!.step(150));
  const inRiver = Math.abs(after.raft.d) < after.raft.halfWidth;
  check(d, 'game', 'steps 150 ticks and stays in the river', after.tick === 150 && after.outcome === null && inRiver,
    `tick ${after.tick}, d ${after.raft.d.toFixed(2)} of ±${after.raft.halfWidth.toFixed(1)}, outcome ${after.outcome}`);
  // A run starts at the post office (scenario run): the raft lies in the slip until the bear pulls the lever.
  check(d, 'game', 'lies in the slip', Math.abs(after.raft.s - before.raft.s) < 0.5, `s ${before.raft.s.toFixed(1)} → ${after.raft.s.toFixed(1)}`);
  // Let a few real frames draw, so the screenshot shows a settled picture and metrics have frames to count.
  await page.evaluate(() => new Promise((r) => setTimeout(r, 600)));
  const metrics = await page.evaluate(() => window.__game!.metrics());
  const stats = await screenshot(page, `${d}-game.png`);
  const dead = looksAlive(stats);
  check(d, 'game', 'draws a living frame', dead === null,
    dead ?? `${stats.distinct} colours, luma ${stats.meanLuma.toFixed(0)} ± ${stats.sdLuma.toFixed(0)}`);
  log(`       ${metrics.tier} tier, ${metrics.width}×${metrics.height}, ${metrics.drawCalls} draws, ${Math.round(metrics.triangles / 1000)}k tris, ${metrics.geometries} geometries, ${metrics.textures} textures`);
  if (d === 'phone') {
    check(d, 'game', 'picks the phone tier', metrics.tier === 'phone', metrics.tier);
    const touch = await page.evaluate(() => document.querySelectorAll('.touch .touch-btn').length);
    check(d, 'game', 'shows touch controls', touch >= 4, `${touch} buttons`);
  }
  await page.evaluate(() => window.__game!.camera('wide'));
  await page.evaluate(() => window.__game!.step(1));
  await screenshot(page, `${d}-game-wide.png`);
  await page.evaluate(() => window.__game!.camera('follow'));
  // A free raft goes with the water: the drift scenario, from rest at the top of the river.
  const rest = await page.evaluate(() => window.__game!.reset({ seed: 1, scenario: 'drift' }));
  const drifted = await page.evaluate(() => window.__game!.step(150));
  check(d, 'game', 'drifts downstream', drifted.raft.s > rest.raft.s + 1, `s ${rest.raft.s.toFixed(1)} → ${drifted.raft.s.toFixed(1)}`);

  if (d === 'desktop') {
    // Determinism across engines: a run recorded in Node replays in Chrome to the same hash.
    const run = await runHeadless({ seed: 7, bot: 'chaos', maxTicks: 1500 });
    const browserHash = await page.evaluate(async (replay) => {
      const g = window.__game!;
      await g.play(replay);
      g.step(replay.ticks);
      return g.hash();
    }, run.replay);
    check(d, 'game', 'replays a Node run to the same hash', browserHash === run.hash, `node ${run.hash}, chrome ${browserHash}`);

    // Restarts: five runs in a row leave no geometries or textures behind and grow the heap by at most 8 MB. Each
    // river draws its own boulders, falls and driftwood, so the count is compared on the same river before and after;
    // and the renderer counts a shared part (a barrel's hoops, a crate) only once one is first drawn, so one round of
    // the same restarts goes first.
    const restarts = async () => {
      for (let i = 0; i < 5; i++) {
        await page.evaluate((seed) => window.__game!.reset({ seed, scenario: 'drift' }), 100 + i);
        await page.evaluate(() => window.__game!.step(100));
      }
      await page.evaluate(() => window.__game!.reset({ seed: 1, scenario: 'drift' }));
      await page.evaluate(() => window.__game!.step(100));
    };
    await restarts();
    const m0 = await page.evaluate(() => window.__game!.metrics());
    const heap0 = await heapAfterGc(page);
    await restarts();
    const m1 = await page.evaluate(() => window.__game!.metrics());
    const heap1 = await heapAfterGc(page);
    const grew = (heap1 - heap0) / 1e6;
    check(d, 'game', 'five restarts leak nothing',
      m1.geometries <= m0.geometries && m1.textures <= m0.textures && grew <= 8,
      `geometries ${m0.geometries} → ${m1.geometries}, textures ${m0.textures} → ${m1.textures}, heap ${grew >= 0 ? '+' : ''}${grew.toFixed(1)} MB`);
  }
  const pageErrors = await page.evaluate(() => window.__game!.errors());
  const all = [...problems, ...pageErrors];
  check(d, 'game', 'no errors', all.length === 0, all.slice(0, 3).join(' | '));
}

async function plainChecks(page: Page, device: Device, spec: PageSpec, problems: string[]): Promise<void> {
  const d = device.name, name = spec.name;
  const expect = spec.expect ?? { what: 'renders its links', selector: 'a', count: 5 };
  await page.waitForLoadState('networkidle');
  await page.waitForFunction((sel) => document.querySelectorAll(sel).length > 0, expect.selector, { timeout: 20000 }).catch(() => {});
  const found = await page.evaluate((sel) => document.querySelectorAll(sel).length, expect.selector);
  check(d, name, expect.what, found >= expect.count, `${found} × ${expect.selector}`);
  if (spec.parity) {
    // The water parity check (docs/LOOK.md §2): the water the GPU draws against the sim's river at 64 points.
    type Lab = { ready: boolean; parity(): { pass: boolean; maxHeightError: number; maxWaveError: number; onWaves: number; maxFlowError: number; rough: number; missing: number } | null };
    await page.waitForFunction(() => (window as unknown as { __lab?: Lab }).__lab?.ready === true, undefined, { timeout: 60000 }).catch(() => {});
    const r = await page.evaluate(() => (window as unknown as { __lab?: Lab }).__lab?.parity() ?? null);
    check(d, name, 'water parity: GPU surface and flow match the sim', r?.pass === true,
      r ? `height ±${r.maxHeightError} m, waves ±${r.maxWaveError} m on ${r.onWaves}, flow ±${r.maxFlowError} m/s (${r.rough} rough), ${r.missing} missing` : 'no lab');
  }
  // A page that draws on a 2D canvas (the river map) must draw something with detail, not a flat fill.
  const colours = await page.evaluate(() => {
    const canvas = document.querySelector('canvas');
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || canvas.width === 0) return -1;
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const seen = new Set<number>();
    for (let i = 0; i < data.length; i += 4 * 97) seen.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
    return seen.size;
  });
  if (colours >= 0) check(d, name, 'draws its canvas', colours > 50, `${colours} colours`);
  await screenshot(page, `${d}-${name}.png`);
  check(d, name, 'no errors', problems.length === 0, problems.slice(0, 3).join(' | '));
}

const served = await serve({ dist: opts.flag('dist') });
const launched = await launchBrowser({ headed: opts.flag('headed'), software: opts.flag('software') });
log(`smoke: ${opts.flag('dist') ? 'dist' : 'dev server'} at ${served.url}; ${launched.name}, WebGL 2 by ${launched.gl}: ${launched.renderer}`);
try {
  for (const device of [DESKTOP, PHONE]) {
    for (const spec of PAGES) {
      const opened = await openPage(launched.browser, served.url + spec.path, device);
      try {
        if (spec.game) await gameChecks(opened.page, device, opened.problems);
        else await plainChecks(opened.page, device, spec, opened.problems);
      } catch (e) {
        check(device.name, spec.name, 'runs its checks', false, e instanceof Error ? e.message.split('\n')[0] : String(e));
      } finally {
        await opened.close();
      }
    }
  }
} finally {
  await launched.browser.close();
  await served.close();
}

const failed = checks.filter((c) => !c.ok);
const seconds = (performance.now() - started) / 1000;
writeFileSync(join(OUT, 'smoke.json'), JSON.stringify({ browser: launched.name, gl: launched.gl, renderer: launched.renderer, seconds, checks }, null, 1));
log(`smoke: ${checks.length - failed.length}/${checks.length} checks passed in ${seconds.toFixed(0)} s; screenshots in tmp/smoke/`);
if (failed.length) process.exit(1);
