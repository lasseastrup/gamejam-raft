// The game page: reads the URL and the save, picks a quality tier, builds the view, starts a run and the clock, and
// hands the page to the app (the title, menus, settings and sound: app.ts). The loading screen names each stage.
import '../ui/style.css';
import { captureErrors } from './errors.ts';
import { detectTier, gpuName, quality } from '../render/quality.ts';
import { View } from '../render/view.ts';
import type { Observation } from '../sim/observe.ts';
import { type Replay, replayIn } from '../sim/replay.ts';
import { BEAR_LOOK } from '../render/bear/tuning.ts';
import { LOOK } from '../render/look.ts';
import { DebugMenu, rulesGroups, simChanges } from '../ui/debugMenu.ts';
import { Hud } from '../ui/hud.ts';
import { Loading, painted, settled, track } from '../ui/loading.ts';
import { randomSeed } from '../ui/title.ts';
import { App } from './app.ts';
import { today } from './daily.ts';
import { Game } from './game.ts';
import { Input } from './input.ts';
import { readParams } from './params.ts';
import { browserStorage, SaveStore } from './save.ts';
import { type GameApi, installTestApi } from './testing.ts';
import { TouchControls } from './touch.ts';

captureErrors();

/** How the raft sits in the water, how worn it is and how its cargo fares, for the debug panel. */
function afloat(o: Observation): string {
  const r = o.raft;
  const aboard = o.cargo.filter((c) => c.where === 'aboard').length;
  const spoilt = o.cargo.filter((c) => c.condition === 0).length;
  return `heel ${r.heel.toFixed(1)}° · trim ${r.trim.toFixed(1)}° · freeboard ${(r.freeboard * 100).toFixed(0)} cm\n` +
    `${r.mass.toFixed(0)} kg aboard · floats ${(r.load * 100).toFixed(0)} % in · bear ${o.bear.x.toFixed(1)}, ${o.bear.z.toFixed(1)}` +
    ` ${o.bear.steering ? 'at the helm' : o.bear.state}` +
    `\n${r.cells} cells${r.cellsLost ? ` (${r.cellsLost} lost)` : ''} · weakest at ${(r.weakest * 100).toFixed(0)} % HP` +
    (o.cargo.length ? `\n${aboard}/${o.cargo.length} packages aboard${spoilt ? ` · ${spoilt} broken or ruined` : ''}` : '');
}

/** The window.__game calls that drive the run: a tool making one takes the page over from the title and menus. */
const TOOL_CALLS = ['pause', 'resume', 'step', 'advance', 'hold', 'reset', 'play', 'setWeather'] as const;

async function boot(loading: Loading): Promise<void> {
  const params = readParams(location.search);
  await loading.stage('Unpacking the parcels…', 0.15);
  const save = new SaveStore(browserStorage());
  const gpu = gpuName();
  const auto = detectTier(gpu);
  const saved = save.data.settings.quality;
  const tier = params.quality ?? (saved === 'auto' ? auto : saved);
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const ui = document.getElementById('ui') as HTMLDivElement;
  const view = new View(canvas, quality(tier), gpu);
  // The loading screen waits for the bear's model (within settled()'s limit), so the first frame has the bear in it. A
  // model that fails to load leaves the run playable without a bear drawn, and says so where smoke and rp look.
  track(view.ready).catch((e: unknown) => console.error('the bear did not load:', e));
  if (params.time !== null) view.setTime(params.time);

  const input = new Input();
  if (params.touch || matchMedia('(pointer: coarse)').matches) {
    input.touch = new TouchControls(ui);
    input.device = 'touch';
    document.body.classList.add('has-touch');
  }
  const hud = new Hud(ui, params.debug !== null);
  const game = new Game(view, input, hud);
  // ?time holds the sky at an hour; otherwise it follows the run's clock.
  game.skyClock = params.time === null;
  game.offerReplay = params.record;
  const app = new App({ params, game, input, hud, save, loading, ui, tiers: { active: tier, auto, url: params.quality } });

  // Without ?seed every run gets a fresh one (with ?daily, today's); the page may roll dice and read the clock, the
  // sim never does.
  const restartSeed = () => params.seed ?? (params.daily ? today().seed : randomSeed());

  // The debug menu (docs/PLAYTESTING.md §8) on the backquote key, built the first time it opens. Changing a rule of the
  // sim marks the run tuned, on its end card and in its replay.
  let menu: DebugMenu | null = null;
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Backquote' || e.repeat) return;
    if (!menu) {
      const root = document.createElement('div');
      document.body.appendChild(root);
      const m = new DebugMenu(root, [
        ...rulesGroups(),
        { file: 'src/render/look.ts', name: 'LOOK', target: LOOK },
        { file: 'src/render/bear/tuning.ts', name: 'BEAR_LOOK', target: BEAR_LOOK },
      ]);
      const note = () => game.noteTuning(simChanges(m.changes()));
      m.onChange = note;
      m.onReset = note;
      menu = m;
    }
    menu.toggle();
  });

  let resolveReady!: () => void;
  const ready = new Promise<void>((r) => (resolveReady = r));
  const api = installTestApi(game, restartSeed, ready);
  // `rp eval` reaches the app (sound, save, menus) beside the game and the view.
  (api as unknown as { internals: Record<string, unknown> }).internals.app = app;
  for (const name of TOOL_CALLS) {
    const call = api[name] as (...args: unknown[]) => unknown;
    (api as unknown as Record<string, unknown>)[name] = (...args: unknown[]) => {
      app.toolTook();
      return call.apply(api, args);
    };
  }

  let replay: Replay | null = null;
  if (params.replay) {
    // A missing file comes back as the page itself (the server's fallback), so read text and check, not r.json().
    const res = await fetch(params.replay);
    let data: unknown = null;
    try {
      data = JSON.parse(await res.text());
    } catch {
      // Not JSON: reported below.
    }
    replay = replayIn(data);
    if (!replay) throw new Error(`${params.replay} holds no replay${res.ok ? '' : ` (HTTP ${res.status})`}: is the path right?`);
  }
  await loading.stage('Carving the river…', 0.4);
  game.weather = params.weather;
  await game.reset({ seed: restartSeed(), scenario: params.scenario, bot: params.bot, replay, ghost: params.ghost, unlocks: app.unlocks() });
  await loading.stage('Waking the bear…', 0.8);
  // Whatever else the first frame needs (src/ui/loading.ts track()), within reason.
  await settled(8000);
  const showTitle = params.title ?? !(params.driven || params.daily);
  game.loop.paused = params.paused || showTitle;
  game.loop.speed = params.speed;
  game.loop.start();
  window.addEventListener('resize', () => view.resize());

  if (params.debug !== null) startDebugPanel(params.debug, api, game, hud, app);

  api.ready = true;
  resolveReady();
  app.start(showTitle);
  // One frame drawn behind the loading screen, so it fades into the river and not a blank canvas.
  game.draw();
  await painted();
  loading.hide();
}

/** ?debug: the frame, the GPU's work, the run and the sound, twice a second. ?debug=render adds the passes' times. */
function startDebugPanel(mode: string, api: GameApi, game: Game, hud: Hud, app: App): void {
  // ?debug=render adds the GPU's milliseconds per pass of the post pipeline (where the timer query exists).
  const render = mode === 'render';
  if (render) game.view.setTiming(true);
  setInterval(() => {
    const m = api.metrics();
    const s = game.sim;
    const gpu = render
      ? (Object.keys(m.gpuMs).length ? `gpu ${Object.entries(m.gpuMs).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(' · ')}\n` : 'gpu: no timer query here\n')
      : '';
    hud.debug(
      `${m.tier} · ${m.width}×${m.height} @${m.pixelRatio}\n` +
        `${m.fps} fps · p95 ${m.frameMs.p95} ms · render ${m.renderCpuMs} ms · sim ${m.simTickMs} ms/tick\n` +
        `${m.drawCalls} draws · ${(m.triangles / 1000).toFixed(0)}k tris · ${m.geometries} geo · ${m.textures} tex\n` + gpu +
        `${app.debugLine()}\n` +
        (s ? `tick ${s.tick} · seed ${s.seed} · ${s.scenario} · ${game.driver}\nhash ${s.hash()}\n${afloat(s.observe())}` : ''),
    );
  }, 500);
}

const loading = new Loading();
boot(loading).catch((e: unknown) => {
  console.error(e);
  loading.fail(e);
});
