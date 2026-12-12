// The game page: reads the URL, picks a quality tier, builds the view, starts a run and the clock.
import { captureErrors } from './errors.ts';
import { detectTier, gpuName, quality } from '../render/quality.ts';
import { View } from '../render/view.ts';
import type { Observation } from '../sim/observe.ts';
import { type Replay, replayIn } from '../sim/replay.ts';
import { BEAR_LOOK } from '../render/bear/tuning.ts';
import { LOOK } from '../render/look.ts';
import { DebugMenu, rulesGroups, simChanges } from '../ui/debugMenu.ts';
import { Hud } from '../ui/hud.ts';
import { Game } from './game.ts';
import { Input } from './input.ts';
import { readParams } from './params.ts';
import { installTestApi } from './testing.ts';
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

async function boot(): Promise<void> {
  const params = readParams(location.search);
  const gpu = gpuName();
  const tier = params.quality ?? detectTier(gpu);
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const ui = document.getElementById('ui') as HTMLDivElement;
  const view = new View(canvas, quality(tier), gpu);
  if (params.time !== null) view.setTime(params.time);

  const input = new Input();
  if (params.touch || matchMedia('(pointer: coarse)').matches) {
    input.touch = new TouchControls(ui);
    document.body.classList.add('has-touch');
  }
  const hud = new Hud(ui, params.debug !== null);
  const game = new Game(view, input, hud);
  game.offerReplay = params.record;

  // Without ?seed every run gets a fresh one; the page may roll dice, the sim never does.
  const restartSeed = () => params.seed ?? Math.floor(Math.random() * 0x7fffffff);
  const restart = () => {
    void game.reset({ seed: restartSeed(), scenario: params.scenario, bot: params.bot, ghost: params.ghost });
  };
  const togglePause = () => {
    if (game.sim?.outcome) return;
    game.loop.paused = !game.loop.paused;
    game.pauseMenu = game.loop.paused;
  };
  input.onPause = togglePause;
  if (input.touch) input.touch.onPause = togglePause;
  hud.onResume = () => {
    game.loop.paused = false;
    game.pauseMenu = false;
  };
  input.onRestart = () => {
    if (game.sim?.outcome) restart();
  };
  hud.onRestart = restart;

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
  await game.reset({ seed: restartSeed(), scenario: params.scenario, bot: params.bot, replay, ghost: params.ghost });
  await view.ready;
  game.loop.paused = params.paused;
  game.loop.speed = params.speed;
  game.loop.start();
  window.addEventListener('resize', () => view.resize());

  if (params.debug !== null) {
    // ?debug=render adds the GPU's milliseconds per pass of the post pipeline (where the timer query exists).
    const render = params.debug === 'render';
    if (render) view.setTiming(true);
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
          (s ? `tick ${s.tick} · seed ${s.seed} · ${s.scenario} · ${game.driver}\nhash ${s.hash()}\n${afloat(s.observe())}` : ''),
      );
    }, 500);
  }

  api.ready = true;
  resolveReady();
  document.getElementById('loading')?.remove();
}

boot().catch((e: unknown) => {
  console.error(e);
  const loading = document.getElementById('loading');
  if (loading) loading.textContent = `Something went wrong: ${e instanceof Error ? e.message : String(e)}`;
});
