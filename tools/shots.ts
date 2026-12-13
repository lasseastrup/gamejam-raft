// The look gallery (docs/PLAYTESTING.md §6): renders every shot in shots/shots.json through the water lab, each with
// its own tier, river, weather, time of day and camera, to tmp/shots/current/, and lays them out on one gallery sheet.
//
//   npm run shots                         every shot, and tmp/shots/current/gallery.png
//   npm run shots -- --only falls-noon    some of them (comma-separated)
//   npm run shots -- --compare            also side-by-side and diff sheets against shots/approved/, failing on a
//                                         shot that differs past the tolerance (GPUs are not bit-exact)
//   npm run shots -- --approve falls-noon copies current pictures into shots/approved/: the owner's call, or an
//                                         agent's when the owner has said so ("all" for every one)
//   --headed                              a visible window, for watching
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { args, ROOT } from './lib/args.ts';
import { decodePng, type Device, launchBrowser, openPage, PHONE } from './lib/browser.ts';
import { serve } from './lib/server.ts';

interface Shot {
  name: string;
  note?: string;
  tier: 'phone' | 'medium' | 'high';
  device?: 'desktop' | 'phone';
  scenario?: string;
  seed?: number;
  bot?: string;
  /** Fixed weather by name (rules/weather.ts WEATHER_PRESETS: rain, fog, storm, headwind, ...); none for the seed's. */
  weather?: string;
  /** Sim ticks before the picture; the last 240 are drawn, so the wakes have run. */
  ticks?: number;
  hours: number;
  /** A camera place of the lab's (window.__lab.cameras()), or an exact one. */
  camera?: string;
  place?: { pos: [number, number, number]; target: [number, number, number]; fov?: number };
  /** Seconds on the water's clock, held so the picture repeats. */
  freeze?: number;
  debug?: string;
}

interface ShotList {
  desktop: { width: number; height: number };
  /** Tolerance for --compare: the mean difference per channel (0–255) and the share of pixels off by more than 24. */
  tolerance: { mean: number; changed: number };
  shots: Shot[];
}

const o = args(process.argv.slice(2));
const list = JSON.parse(readFileSync(join(ROOT, 'shots', 'shots.json'), 'utf8')) as ShotList;
const outDir = join(ROOT, 'tmp', 'shots', 'current');
const approvedDir = join(ROOT, 'shots', 'approved');
mkdirSync(outDir, { recursive: true });

const approve = o.optional('approve');
if (approve) {
  mkdirSync(approvedDir, { recursive: true });
  const names = approve === 'all' ? list.shots.map((s) => s.name) : approve.split(',');
  for (const name of names) {
    const from = join(outDir, `${name}.png`);
    if (!existsSync(from)) throw new Error(`no ${from}: render it first`);
    copyFileSync(from, join(approvedDir, `${name}.png`));
    console.log(`approved ${name}`);
  }
  process.exit(0);
}

const only = o.optional('only')?.split(',');
const shots = only ? list.shots.filter((s) => only.includes(s.name)) : list.shots;
if (!shots.length) throw new Error(`no shots match ${only?.join(', ')}`);
const desktop: Device = { name: 'desktop', viewport: list.desktop, deviceScaleFactor: 1 };

// Shots that share a page (tier, device, river and run) are taken in one visit.
const groupKey = (s: Shot) => [s.tier, s.device ?? 'desktop', s.scenario ?? 'lab', s.seed ?? 1, s.bot ?? '', s.weather ?? '', s.ticks ?? 150].join('|');
const groups = new Map<string, Shot[]>();
for (const s of shots) {
  const k = groupKey(s);
  if (!groups.has(k)) groups.set(k, []);
  groups.get(k)!.push(s);
}

const server = await serve();
const launched = await launchBrowser({ headed: o.flag('headed') });
console.log(`shots: ${shots.length} in ${groups.size} visits, ${launched.name} ${launched.gl} (${launched.renderer})`);
const failures: string[] = [];
const started = performance.now();
/** How long a screenshot may take (ms). */
const SHOT_TIMEOUT = 300000;
try {
  for (const group of groups.values()) {
    const first = group[0];
    const q = new URLSearchParams({ quality: first.tier, scenario: first.scenario ?? 'lab', seed: String(first.seed ?? 1), ticks: '0', paused: '', panel: '0' });
    if (first.bot) q.set('bot', first.bot);
    if (first.weather) q.set('weather', first.weather);
    const device = first.device === 'phone' ? PHONE : desktop;
    const { page, problems, close } = await openPage(launched.browser, `${server.url}dev/water.html?${q}`, device);
    await page.waitForFunction(() => (window as unknown as { __lab?: { ready: boolean } }).__lab?.ready === true, undefined, { timeout: 120000 });
    const ticks = first.ticks ?? 150;
    await lab(page, (l, n) => {
      l.step(Math.max(0, n - 240), false);
      l.step(Math.min(240, n), true);
    }, ticks);
    for (const shot of group) {
      await lab(page, (l, s) => {
        l.setTime(s.hours);
        if (s.place) l.place(s.place.pos, s.place.target, s.place.fov);
        else l.setCamera(s.camera ?? 'follow');
        l.debug((s.debug ?? 'off') as never);
        l.freeze(s.freeze ?? 30);
        l.draw(4);
      }, shot);
      const file = join(outDir, `${shot.name}.png`);
      // On a software GPU under load a frame can take many seconds, and the screenshot waits for one.
      await page.screenshot({ path: file, timeout: SHOT_TIMEOUT });
      console.log(`  ${shot.name.padEnd(24)} ${shot.tier.padEnd(7)} ${String(shot.hours).padEnd(5)} ${shot.camera ?? 'placed'}`);
    }
    if (problems.length) failures.push(...problems.map((p) => `${first.tier}/${first.scenario ?? 'lab'}: ${p}`));
    await close();
  }

  // The gallery sheet: every shot, labelled, on one page.
  const all = list.shots.filter((s) => existsSync(join(outDir, `${s.name}.png`)));
  const sheet = await launched.browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const cell = (s: Shot) => `<figure><img src="data:image/png;base64,${readFileSync(join(outDir, `${s.name}.png`)).toString('base64')}">` +
    `<figcaption><b>${s.name}</b> · ${s.tier} · ${hhmm(s.hours)}${s.weather ? ` · ${s.weather}` : ''}${s.note ? ` · ${s.note}` : ''}</figcaption></figure>`;
  await sheet.setContent(`<html><body style="margin:0;background:#0b1a1d;color:#e7dcc2;font:14px system-ui">
    <h1 style="font-size:18px;margin:12px 16px">Rapid Post · look gallery · ${new Date().toISOString().slice(0, 10)}</h1>
    <style>main{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;padding:0 12px 12px}figure{margin:0;background:#10262a;
    border-radius:6px;overflow:hidden;display:flex;flex-direction:column}img{width:100%;height:260px;object-fit:contain;background:#000}
    figcaption{padding:5px 8px;font-size:12px}</style><main>${all.map(cell).join('')}</main></body></html>`);
  await sheet.screenshot({ path: join(outDir, 'gallery.png'), fullPage: true, timeout: SHOT_TIMEOUT });
  await sheet.close();
  console.log(`gallery: ${join(outDir, 'gallery.png')}`);

  if (o.flag('compare')) {
    const compareDir = join(ROOT, 'tmp', 'shots', 'compare');
    mkdirSync(compareDir, { recursive: true });
    const rows: string[] = [];
    for (const s of shots) {
      const approvedFile = join(approvedDir, `${s.name}.png`);
      if (!existsSync(approvedFile)) {
        console.log(`  ${s.name.padEnd(24)} no approved picture yet`);
        continue;
      }
      const a = decodePng(readFileSync(approvedFile)), b = decodePng(readFileSync(join(outDir, `${s.name}.png`)));
      let sum = 0, changed = 0;
      const n = Math.min(a.data.length, b.data.length);
      for (let i = 0; i < n; i += 4) {
        const d = (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2])) / 3;
        sum += d;
        if (d > 24) changed++;
      }
      const sizeOk = a.width === b.width && a.height === b.height;
      const mean = sum / (n / 4), share = changed / (n / 4);
      const ok = sizeOk && mean <= list.tolerance.mean && share <= list.tolerance.changed;
      console.log(`  ${s.name.padEnd(24)} ${ok ? 'ok  ' : 'DIFF'} mean ${mean.toFixed(2)}, ${(share * 100).toFixed(1)} % changed${sizeOk ? '' : ', size differs'}`);
      if (!ok) failures.push(`${s.name}: differs from the approved picture (mean ${mean.toFixed(2)}, ${(share * 100).toFixed(1)} % changed)`);
      rows.push(s.name);
    }
    if (rows.length) {
      const page = await launched.browser.newPage({ viewport: { width: 1920, height: 1080 } });
      const img = (f: string) => `data:image/png;base64,${readFileSync(f).toString('base64')}`;
      const items = rows.map((name) => ({ name, a: img(join(approvedDir, `${name}.png`)), b: img(join(outDir, `${name}.png`)) }));
      await page.setContent(`<html><body style="margin:0;background:#0b1a1d;color:#e7dcc2;font:13px system-ui"><main id="m"></main>
        <script>const items = ${JSON.stringify(items)};</script></body></html>`);
      await page.evaluate(async () => {
        const m = document.getElementById('m')!;
        const load = (src: string) => new Promise<HTMLImageElement>((res) => { const i = new Image(); i.onload = () => res(i); i.src = src; });
        for (const it of (window as unknown as { items: { name: string; a: string; b: string }[] }).items) {
          const [a, b] = await Promise.all([load(it.a), load(it.b)]);
          const w = 420, h = Math.round((a.height / a.width) * w);
          const row = document.createElement('div');
          row.style.cssText = 'display:flex;gap:6px;padding:6px;align-items:flex-start';
          const label = document.createElement('div');
          label.textContent = it.name;
          label.style.cssText = 'width:140px';
          row.append(label);
          const canvases = [0, 1, 2].map(() => Object.assign(document.createElement('canvas'), { width: w, height: h }));
          canvases[0].getContext('2d')!.drawImage(a, 0, 0, w, h);
          canvases[1].getContext('2d')!.drawImage(b, 0, 0, w, h);
          const da = canvases[0].getContext('2d')!.getImageData(0, 0, w, h), db = canvases[1].getContext('2d')!.getImageData(0, 0, w, h);
          const diff = canvases[2].getContext('2d')!.createImageData(w, h);
          for (let i = 0; i < da.data.length; i += 4) {
            const d = Math.min(255, 4 * (Math.abs(da.data[i] - db.data[i]) + Math.abs(da.data[i + 1] - db.data[i + 1]) + Math.abs(da.data[i + 2] - db.data[i + 2])) / 3);
            diff.data[i] = d; diff.data[i + 1] = d * 0.4; diff.data[i + 2] = 0; diff.data[i + 3] = 255;
          }
          canvases[2].getContext('2d')!.putImageData(diff, 0, 0);
          row.append(...canvases);
          document.getElementById('m')!.append(row);
        }
        void m;
      });
      await page.screenshot({ path: join(compareDir, 'sheet.png'), fullPage: true });
      await page.close();
      console.log(`compare sheet (approved | current | difference × 4): ${join(compareDir, 'sheet.png')}`);
    }
  }
} finally {
  await launched.browser.close();
  await server.close();
}
writeFileSync(join(outDir, 'shots.json'), JSON.stringify({ at: new Date().toISOString(), renderer: launched.renderer, shots: shots.map((s) => s.name) }, null, 1));
console.log(`shots: done in ${((performance.now() - started) / 1000).toFixed(0)} s${failures.length ? `, ${failures.length} problems` : ''}`);
for (const f of failures) console.log(`  ${f}`);
process.exit(failures.length ? 1 : 0);

// Runs `fn` in the page against window.__lab.
type Lab = {
  step(n: number, draw?: boolean): number;
  setTime(h: number): number;
  setCamera(name: string): string;
  place(pos: [number, number, number], target: [number, number, number], fov?: number): void;
  debug(mode: string): void;
  freeze(t: number | null): void;
  draw(frames?: number): void;
};
async function lab<T>(page: Page, fn: (l: Lab, arg: T) => void, arg: T): Promise<void> {
  await page.evaluate(([src, a]) => {
    const f = new Function('l', 'a', `return (${src})(l, a);`) as (l: unknown, a: unknown) => void;
    f((window as unknown as { __lab: unknown }).__lab, a);
  }, [fn.toString(), arg] as const);
}

function hhmm(h: number): string {
  const m = Math.round(h * 60);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
