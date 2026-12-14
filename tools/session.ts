// A long-lived browser session that agents drive from the command line with `npm run rp` (docs/PLAYTESTING.md §5).
//
//   npm run session                          the game on seed 1, paused, in headless Chrome
//   npm run session -- --query "?seed=3&scenario=narrows"
//   npm run session -- --phone               an emulated phone (touch, phone tier)
//   npm run session -- --headed              a visible window, to watch
//   npm run session -- --dist                the last build instead of the sources
//
// It serves the game (hot reload and file watching off), opens it, and listens for commands on a local port written
// to tmp/session.json. Ctrl+C or `npm run rp -- stop` ends it. Screenshots go to tmp/session/.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { join, resolve } from 'node:path';
import type { BuildAction, InputFrame } from '../src/sim/input.ts';
import { BTN } from '../src/sim/input.ts';
import { args, ROOT } from './lib/args.ts';
import { DESKTOP, decodePng, launchBrowser, type OpenPage, openPage, PHONE, pictureStats, waitForGame } from './lib/browser.ts';
import { serve } from './lib/server.ts';

const opts = args(process.argv.slice(2));
const OUT = join(ROOT, 'tmp', 'session');
const STATE_FILE = join(ROOT, 'tmp', 'session.json');
mkdirSync(OUT, { recursive: true });

const device = opts.flag('phone') ? PHONE : DESKTOP;
const served = await serve({ dist: opts.flag('dist') });
const launched = await launchBrowser({ headed: opts.flag('headed'), software: opts.flag('software') });
let query = opts.string('query', '?seed=1&paused');
let opened: OpenPage = await openPage(launched.browser, served.url + query, device);
await waitForGame(opened.page);
let shots = 0;

type Args = Record<string, unknown>;

function buttonsOf(value: unknown): number {
  if (typeof value === 'number') return value;
  const names = Array.isArray(value) ? value : typeof value === 'string' && value ? value.split(',') : [];
  let bits = 0;
  for (const n of names) {
    const bit = (BTN as Record<string, number>)[String(n).trim().toUpperCase()];
    if (!bit) throw new Error(`unknown button "${n}" (known: ${Object.keys(BTN).join(', ').toLowerCase()})`);
    bits |= bit;
  }
  return bits;
}

function inputOf(a: Args): InputFrame {
  const move = typeof a.move === 'string' ? a.move.split(',').map(Number) : Array.isArray(a.move) ? a.move.map(Number) : [0, 0];
  return { mx: move[0] ?? 0, my: move[1] ?? 0, buttons: buttonsOf(a.buttons), aim: Number(a.aim ?? 0) };
}

/** A build from the build screen's command-line form: --op place|take --piece log --at i,j[,side]. */
function buildOfArgs(a: Args): BuildAction {
  const [i, j, side] = String(a.at ?? '').split(',').map((v) => v.trim());
  if (i === undefined || j === undefined || i === '' || j === '') throw new Error('build needs --at i,j (and a side for an edge piece: i,j,right)');
  const op = String(a.op ?? 'place');
  if (op !== 'place' && op !== 'take') throw new Error(`unknown op "${op}" (place or take)`);
  return { op, piece: String(a.piece ?? 'log') as BuildAction['piece'], i: Number(i), j: Number(j), side: (side || null) as BuildAction['side'] };
}

async function shot(a: Args) {
  const page = opened.page;
  if (a.camera) await page.evaluate((m) => window.__game!.camera(m as never), String(a.camera));
  if (a.time !== undefined) await page.evaluate((h) => window.__game!.setTime(h), Number(a.time));
  // Two real frames, so the picture is a settled one.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const name = String(a.name ?? `shot-${String(++shots).padStart(3, '0')}`);
  const file = join(OUT, `${name}.png`);
  const png = await page.screenshot({ path: file });
  const stats = pictureStats(decodePng(png));
  return { file, distinct: stats.distinct, meanLuma: Math.round(stats.meanLuma), sdLuma: Math.round(stats.sdLuma) };
}

const commands: Record<string, (a: Args) => Promise<unknown>> = {
  state: () => opened.page.evaluate(() => window.__game!.state()),
  observe: () => opened.page.evaluate(() => window.__game!.observe()),
  step: (a) => opened.page.evaluate(([n, input, point]) => window.__game!.step(n, input, { point }), [Number(a.n ?? a.ticks ?? 1), inputOf(a), a.point === true] as const),
  async act(a) {
    const state = await opened.page.evaluate(([n, input, point]) => window.__game!.step(n, input, { point }), [Number(a.ticks ?? 50), inputOf(a), a.point === true] as const);
    return a.shot ? { state, shot: await shot(a) } : state;
  },
  advance: (a) => opened.page.evaluate((s) => window.__game!.advance(s), Number(a.seconds ?? 1)),
  // A build as the post office's build screen sends it, in one tick: what the sim said of it first, and the events
  // of that tick ('take' and 'build', 'unbuild' and 'put', or 'refused' with why).
  async build(a) {
    const action = buildOfArgs(a);
    const result = await opened.page.evaluate((b) => {
      const g = window.__game!;
      const verdict = g.buildCheck(b);
      const from = g.state().tick;
      const state = g.step(1, { build: b });
      return { verdict: { reason: verdict.reason, slot: verdict.slot }, events: state.events.filter((e) => e.tick >= from), cells: state.raft.cells, tick: state.tick };
    }, action);
    return a.shot ? { ...result, shot: await shot(a) } : result;
  },
  plan: () => opened.page.evaluate(() => window.__game!.buildPlan()),
  shot,
  reset: (a) => opened.page.evaluate((o) => window.__game!.reset(o), {
    seed: a.seed === undefined ? undefined : Number(a.seed),
    scenario: a.scenario === undefined ? undefined : String(a.scenario),
    bot: a.bot === undefined ? undefined : String(a.bot),
  }),
  async goto(a) {
    query = String(a.query ?? '?seed=1&paused');
    await opened.close();
    opened = await openPage(launched.browser, served.url + query, device);
    await waitForGame(opened.page);
    return opened.page.evaluate(() => window.__game!.state());
  },
  tune: (a) => opened.page.evaluate(([k, v]) => window.__game!.tune(k, v), [String(a.key), Number(a.value)] as const),
  look: () => opened.page.evaluate(() => window.__game!.look()),
  time: (a) => opened.page.evaluate((h) => window.__game!.setTime(h), Number(a.hours)),
  camera: (a) => opened.page.evaluate((m) => window.__game!.camera(m as never), String(a.mode ?? 'follow')),
  metrics: () => opened.page.evaluate(() => window.__game!.metrics()),
  errors: async () => ({ page: await opened.page.evaluate(() => window.__game!.errors()), browser: opened.problems }),
  hash: () => opened.page.evaluate(() => window.__game!.hash()),
  pause: () => opened.page.evaluate(() => window.__game!.pause()),
  resume: () => opened.page.evaluate(() => window.__game!.resume()),
  speed: (a) => opened.page.evaluate((x) => window.__game!.speed(x), a.x === undefined ? undefined : Number(a.x)),
  async record(a) {
    const replay = await opened.page.evaluate(() => window.__game!.record());
    const file = join(OUT, `${String(a.name ?? 'replay')}.json`);
    writeFileSync(file, JSON.stringify(replay));
    return { file, ticks: replay?.ticks };
  },
  async play(a) {
    const replay = JSON.parse(readFileSync(resolve(String(a.file)), 'utf8'));
    return opened.page.evaluate((r) => window.__game!.play(r), replay);
  },
  eval: (a) => opened.page.evaluate(String(a.js)),
  info: async () => ({ url: served.url + query, device: device.name, browser: launched.name, gl: launched.gl, renderer: launched.renderer }),
  async stop() {
    setTimeout(() => void shutdown(), 50);
    return 'stopping';
  },
};

function body(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  let status = 200;
  let result: unknown;
  try {
    const { cmd, args: a = {} } = JSON.parse((await body(req)) || '{}') as { cmd?: string; args?: Args };
    const run = cmd ? commands[cmd] : undefined;
    if (!run) throw new Error(`unknown command "${cmd}" (known: ${Object.keys(commands).join(', ')})`);
    result = await run(a);
  } catch (e) {
    status = 400;
    result = { error: e instanceof Error ? e.message : String(e) };
  }
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(result ?? null));
}

const control = createServer((req, res) => void handle(req, res));
control.listen(0, '127.0.0.1', () => {
  const address = control.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  writeFileSync(STATE_FILE, JSON.stringify({ port, url: served.url + query, pid: process.pid, device: device.name }, null, 1));
  console.log(`session: ${served.url + query} on ${device.name} (${launched.name}, ${launched.gl}); control on port ${port}`);
  console.log('  npm run rp -- state | act --move 0,1 --ticks 50 --shot | shot | reset --seed 3 | stop');
});

let stopping = false;
async function shutdown(): Promise<void> {
  if (stopping) return;
  stopping = true;
  control.close();
  rmSync(STATE_FILE, { force: true });
  await launched.browser.close().catch(() => {});
  await served.close().catch(() => {});
  process.exit(0);
}
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
