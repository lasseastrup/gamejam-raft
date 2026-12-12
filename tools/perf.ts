// Performance against the budgets (docs/LOOK.md §7, docs/PLAYTESTING.md §4): the game and the water lab at 1080p in
// a real (headed) Chrome window placed off-screen, and the emulated phone for its draw calls and triangles. Headless
// frame pacing is not a real browser's, so this is the run that counts.
//
// With vsync (the default) the display paces frames, so a frame that costs 3 ms still arrives every refresh: if the
// display refreshes at least as often as the budget asks and the slowest 5 % of frames are at most a quarter of a
// refresh late, every frame held the budget. The GPU's timer cannot say more there, because the GPU clocks down when
// it has time to spare and its frames stretch toward the refresh. --uncapped lifts vsync: then the mean frame
// (1000 / fps) and the GPU's 95th percentile per frame are the cost (tools/lib/perf.ts).
//
//   npm run perf                          game and lab on high at 1920×1080, phone counts; three samples each
//   npm run perf -- --seed 7 --samples 5  another river, more samples
//   npm run perf -- --only game           just the game (or lab, or phone)
//   npm run perf -- --uncapped            vsync off: frames as fast as the GPU goes (fps shows the headroom, but the
//                                         main thread then waits on a full GPU queue, so its time is not its own)
//
// Other programs on the machine (other agents' browsers) cost frames: it reports every sample, so the spread shows.
// Writes tmp/perf/report.json. Exits 1 if draw calls or triangles are over the tier's budget (those do not depend on
// what else runs); frame times over budget are reported, not failed, for the same reason.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { QUALITY_BUDGETS } from '../src/render/quality.ts';
import { args, ROOT } from './lib/args.ts';
import { type Device, launchBrowser, openPage, PHONE } from './lib/browser.ts';
import { describeFrames, type FrameMetrics, HD, judgeFrames, perfFlags } from './lib/perf.ts';
import { serve } from './lib/server.ts';

const o = args(process.argv.slice(2));
const seed = o.number('seed', 1);
const samples = o.number('samples', 3);
const seconds = o.number('seconds', 5);
const only = o.optional('only')?.split(',');
const uncapped = o.flag('uncapped');

interface Target {
  name: string;
  path: string;
  device: Device;
  tier: 'high' | 'medium' | 'phone';
  /** Frame times count (headed desktop) or only the counts (the emulated phone runs on this GPU). */
  frames: boolean;
  lab?: { camera: string; hours: number };
}

const all: Target[] = [
  { name: 'game high, drifting with the helmsman', path: `?seed=${seed}&quality=high&bot=helmsman`, device: HD, tier: 'high', frames: true },
  ...[['follow', 10], ['rocks', 8], ['waves', 12.5], ['falls', 18.6], ['pool', 18.4]].map(([camera, hours]) => ({
    name: `lab high, ${camera}`, path: `dev/water.html?quality=high&scenario=lab&panel=0`, device: HD, tier: 'high' as const,
    frames: true, lab: { camera: String(camera), hours: Number(hours) },
  })),
  { name: 'game medium (counts only)', path: `?seed=${seed}&quality=medium&bot=helmsman`, device: HD, tier: 'medium', frames: false },
  { name: 'game phone (emulated: counts only)', path: `?seed=${seed}&quality=phone&bot=helmsman`, device: PHONE, tier: 'phone', frames: false },
  { name: 'lab phone, falls (emulated: counts only)', path: `dev/water.html?quality=phone&scenario=lab&panel=0`, device: PHONE, tier: 'phone', frames: false, lab: { camera: 'falls', hours: 18.6 } },
];
const targets = all.filter((t) => !only || only.some((w) => t.name.startsWith(w)));

const server = await serve({ dist: o.flag('dist') });
const launched = await launchBrowser({ headed: !o.flag('headless'), args: perfFlags(uncapped) });
console.log(`perf: ${launched.name} ${o.flag('headless') ? 'headless' : 'headed, off-screen'}${uncapped ? ', uncapped' : ''}, ${launched.renderer}`);
const report: { target: string; tier: string; samples: FrameMetrics[]; over: string[] }[] = [];
let failed = false;
try {
  for (const t of targets) {
    const { page, problems, close } = await openPage(launched.browser, server.url + t.path, t.device);
    await ready(page, Boolean(t.lab));
    if (t.lab) await page.evaluate(([cam, h]) => {
      const l = (window as unknown as { __lab: { setCamera(c: string): void; setTime(h: number): void; timing(on: boolean): void } }).__lab;
      l.setTime(h as number);
      l.setCamera(cam as string);
      l.timing(true);
    }, [t.lab.camera, t.lab.hours]);
    else await page.evaluate(() => (window as unknown as { __game: { timing(on: boolean): void } }).__game.timing(true));
    await page.waitForTimeout(2500);
    const got: FrameMetrics[] = [];
    for (let i = 0; i < (t.frames ? samples : 1); i++) {
      await call(page, t, 'resetMetrics');
      await page.waitForTimeout(t.frames ? seconds * 1000 : 1500);
      got.push(await call(page, t, 'metrics') as FrameMetrics);
    }
    const budget = QUALITY_BUDGETS[t.tier];
    const over: string[] = [];
    const draws = Math.max(...got.map((m) => m.drawCalls)), tris = Math.max(...got.map((m) => m.triangles));
    if (draws > budget.drawCalls) over.push(`${draws} draw calls (budget ${budget.drawCalls})`);
    if (tris > budget.triangles) over.push(`${Math.round(tris / 1000)}k triangles (budget ${budget.triangles / 1000}k)`);
    const countsOver = over.length > 0;
    if (t.frames && got.every((g) => !judgeFrames(g, budget.frameMs, uncapped).ok)) over.push(`frames over ${budget.frameMs} ms in every sample`);
    if (countsOver) failed = true;
    report.push({ target: t.name, tier: t.tier, samples: got, over });
    const m = got[0];
    console.log(`  ${t.name}: ${m.width}×${m.height}, ${draws} draws, ${Math.round(tris / 1000)}k tris${over.length ? `  OVER: ${over.join('; ')}` : ''}`);
    if (t.frames) {
      for (const g of got) console.log(`      ${describeFrames(g, budget.frameMs, uncapped)}`);
    }
    if (problems.length) {
      failed = true;
      console.log(`      problems: ${problems.slice(0, 3).join(' | ')}`);
    }
    await close();
  }
} finally {
  await launched.browser.close();
  await server.close();
}
const dir = join(ROOT, 'tmp', 'perf');
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'report.json'), JSON.stringify({ at: new Date().toISOString(), renderer: launched.renderer, seed, report }, null, 1));
console.log(`perf: ${failed ? 'over budget' : 'within the draw-call and triangle budgets'}; tmp/perf/report.json`);
process.exit(failed ? 1 : 0);

async function ready(page: Page, lab: boolean): Promise<void> {
  await page.waitForFunction((isLab) => {
    const w = window as unknown as { __lab?: { ready: boolean }; __game?: { ready: boolean } };
    return isLab ? w.__lab?.ready === true : w.__game?.ready === true;
  }, lab, { timeout: 120000, polling: 200 });
}

async function call(page: Page, t: Target, method: 'metrics' | 'resetMetrics'): Promise<unknown> {
  return page.evaluate(([m, isLab]) => {
    const w = window as unknown as Record<string, Record<string, () => unknown>>;
    return (isLab ? w.__lab : w.__game)[m as string]();
  }, [method, Boolean(t.lab)] as const);
}
