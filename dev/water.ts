// The water lab (docs/PLAYTESTING.md §7): the river drawn by the game's own view, with a slider for every look number,
// the time of day, the weather, the quality tiers, camera places and the water's debug views. The sim runs underneath,
// so the raft floats, drifts and leaves its wake as in the game. `window.__lab` drives it for the shots tool and the
// tests.
import { Vector3 } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { captureErrors, capturedErrors } from '../src/game/errors.ts';
import { CAMERA_MODES, type CameraMode } from '../src/render/camera.ts';
import { LOOK, LOOK_SPEC, type LookKey, type LookSpec, lookChanges } from '../src/render/look.ts';
import { detectTier, gpuName, isQualityTier, quality, TIERS } from '../src/render/quality.ts';
import { View, type ViewMetrics } from '../src/render/view.ts';
import { WATER_DEBUG, type WaterDebug } from '../src/render/water/material.ts';
import type { ParityResult } from '../src/render/water/parity.ts';
import { type Bot, createBot } from '../src/sim/bots/index.ts';
import { DT } from '../src/sim/core/time.ts';
import { isWeatherName, WEATHER_NAMES } from '../src/sim/rules/weather.ts';
import { NEUTRAL } from '../src/sim/input.ts';
import { emptySample, type RiverField } from '../src/sim/river/field.ts';
import { Sim, type Snapshot } from '../src/sim/sim.ts';

captureErrors();

const q = new URLSearchParams(location.search);
const num = (key: string, fallback: number) => {
  const v = Number(q.get(key));
  return q.has(key) && Number.isFinite(v) ? v : fallback;
};
const gpu = gpuName();
const tierParam = q.get('quality');
const tier = isQualityTier(tierParam) ? tierParam : detectTier(gpu);
const scenario = q.get('scenario') ?? 'lab';
const seed = num('seed', 1);
/** ?weather=rain, ...: fixed weather (rules/weather.ts WEATHER_PRESETS); none for the seed's own. */
let weather: string | null = isWeatherName(q.get('weather')) ? q.get('weather') : null;

const canvas = document.getElementById('view') as HTMLCanvasElement;
const panel = document.getElementById('panel') as HTMLDivElement;
const controlsRoot = document.getElementById('controls') as HTMLDivElement;
const view = new View(canvas, quality(tier), gpu, '../models/bear.glb');
view.setTiming(true);
const orbit = new OrbitControls(view.rig.camera, canvas);
orbit.enableDamping = true;
orbit.dampingFactor = 0.12;
orbit.maxPolarAngle = Math.PI * 0.495;
orbit.enabled = false;

let sim: Sim;
let prev: Snapshot;
let next: Snapshot;
let bot: Bot | null = null;
let paused = q.has('paused');
let speed = 1;
let acc = 0;
let frozen: number | null = q.has('freeze') ? num('freeze', 0) : null;
let cameraName = q.get('camera') ?? 'follow';
let hours = num('time', 10.5);
const sample = emptySample();

function tick(): void {
  const input = bot ? bot.next(sim.observe()) : NEUTRAL;
  sim.step(input);
  prev = next;
  next = sim.snapshot();
  view.ticked(prev, next);
}

function waterTime(alpha: number): number {
  return frozen ?? sim.time + alpha * DT;
}

function render(alpha: number, dt: number): void {
  view.resize();
  if (cameraName !== 'follow' && !isRigMode(cameraName)) orbit.update();
  view.render(prev, next, alpha, dt, waterTime(alpha));
}

// Camera places. The game's own framings, and free ones set from the river and the raft, so they work on any river.
type Place = { pos: Vector3; target: Vector3; fov?: number };
const isRigMode = (name: string): name is CameraMode => (CAMERA_MODES as readonly string[]).includes(name);

/** The river's frame at s: the centre, the downstream tangent, the right normal, the surface, the half width. */
function frameAt(river: RiverField, s: number) {
  const c = river.centre(Math.max(0, Math.min(river.length, s)));
  river.sample(c.x, c.z, sample, -1);
  return { x: c.x, z: c.z, tx: c.tx, tz: c.tz, nx: -c.tz, nz: c.tx, y: sample.surfaceY, hw: river.halfWidth(s), speed: Math.hypot(sample.flowX, sample.flowZ) };
}

function at(river: RiverField, s: number, d: number, h: number): Vector3 {
  const f = frameAt(river, s);
  return new Vector3(f.x + f.nx * d, f.y + h, f.z + f.nz * d);
}

/** Where the river's standing waves start and end (m along it), or its fastest stretch if it has none. */
function waveTrain(): [number, number] {
  const r = sim.river;
  let first = -1, last = -1;
  for (let s = 4; s < r.length - 4; s += 2) {
    const c = r.centre(s);
    if (r.sample(c.x, c.z, sample, -1).waveAmp > 0.1) {
      if (first < 0) first = s;
      last = s;
    } else if (first >= 0) break;
  }
  if (first >= 0) return [first, last];
  let best = 0, fast = 0;
  for (let s = 4; s < r.length - 4; s += 2) {
    const c = r.centre(s);
    r.sample(c.x, c.z, sample, -1);
    const v = Math.hypot(sample.flowX, sample.flowZ);
    if (v > fast) { fast = v; best = s; }
  }
  return [best - 20, best + 20];
}

function raftS(): number {
  const p = next.raft.p;
  sim.river.sample(p[0], p[2], sample, -1);
  return sample.s;
}

/** Where along the river something is most: fastest, widest. */
function argmax(river: RiverField, score: (s: number) => number): number {
  let best = 0, bestScore = -Infinity;
  for (let s = 10; s < river.length - 10; s += 2) {
    const v = score(s);
    if (v > bestScore) { best = s; bestScore = v; }
  }
  return best;
}

const PLACES: Record<string, { note: string; place: () => Place }> = {
  beside: {
    note: 'Low beside the raft, looking along it',
    place: () => {
      const s = raftS(), r = sim.river;
      const p = next.raft.p;
      const f = frameAt(r, s);
      return { pos: new Vector3(p[0] + f.nx * 7 - f.tx * 5, f.y + 1.8, p[2] + f.nz * 7 - f.tz * 5), target: new Vector3(p[0] + f.tx * 2, f.y + 0.2, p[2] + f.tz * 2) };
    },
  },
  bank: {
    note: 'From the left bank, looking across the water at the raft',
    place: () => {
      const s = raftS(), r = sim.river;
      const p = next.raft.p;
      const f = frameAt(r, s + 10);
      return { pos: at(r, s + 10, -(f.hw + 4), 3.6), target: new Vector3(p[0], f.y + 0.3, p[2]), fov: 45 };
    },
  },
  ahead: {
    note: 'Downstream of the raft, looking back up the river at it',
    place: () => {
      const s = raftS(), r = sim.river;
      const p = next.raft.p;
      return { pos: at(r, s + 26, 4, 3.5), target: new Vector3(p[0], frameAt(r, s).y + 0.4, p[2]), fov: 45 };
    },
  },
  fast: {
    note: 'Above the fastest water, looking downstream into it',
    place: () => {
      const r = sim.river;
      const s = argmax(r, (x) => frameAt(r, x).speed);
      return { pos: at(r, s - 24, frameAt(r, s).hw * 0.45, 4.5), target: at(r, s + 12, 0, 0) };
    },
  },
  pool: {
    note: 'Low over the widest water, looking downstream: reflections and glitter',
    place: () => {
      const r = sim.river;
      const s = argmax(r, (x) => r.halfWidth(x));
      const hw = r.halfWidth(s);
      return { pos: at(r, s - 22, -hw * 0.55, 1.2), target: at(r, s + 18, hw * 0.25, 0.3), fov: 48 };
    },
  },
  falls: {
    note: 'In the pool below the waterfall, looking up at the curtain',
    place: () => {
      const r = sim.river;
      const fall = r.falls[0];
      if (!fall) return PLACES.pool.place();
      return { pos: at(r, fall.s + 24, -fall.halfWidth * 0.5, 2.2), target: at(r, fall.s + 1, 0, -0.6), fov: 50 };
    },
  },
  lip: {
    note: 'High beside the waterfall\'s lip, looking over it and down into the pool',
    place: () => {
      const r = sim.river;
      const fall = r.falls[0];
      if (!fall) return PLACES.fast.place();
      const hw = fall.halfWidth;
      return { pos: at(r, fall.s - 9, hw * 0.8, 7.5), target: at(r, fall.s + 9, -hw * 0.1, -fall.drop), fov: 50 };
    },
  },
  waves: {
    note: 'From the bank beside the rapids, looking up the train of standing waves',
    place: () => {
      const [first, last] = waveTrain();
      const r = sim.river, mid = (first + last) / 2, hw = r.halfWidth(mid);
      return { pos: at(r, mid + 12, hw + 2, 3.2), target: at(r, mid - 14, -hw * 0.2, 0), fov: 50 };
    },
  },
  rapids: {
    note: 'High over the rapids, looking down the train of standing waves',
    place: () => {
      const [first, last] = waveTrain();
      const r = sim.river;
      return { pos: at(r, first - 12, 0, 16), target: at(r, (first + last) / 2 + 6, 0, 0), fov: 50 };
    },
  },
  rocks: {
    note: 'Over the rock garden, looking downstream through the boulders',
    place: () => {
      const r = sim.river;
      if (!r.boulders.length) return PLACES.aerial.place();
      const first = r.boulders[0].s, mid = r.boulders[Math.floor(r.boulders.length / 3)].s;
      return { pos: at(r, first - 18, -3, 5.5), target: at(r, mid + 8, 2, 0), fov: 50 };
    },
  },
  dock: {
    note: 'On the water upstream of the first jetty, looking at it and the eddy behind it',
    place: () => {
      const r = sim.river;
      const dock = r.docks[0];
      if (!dock) return PLACES.bank.place();
      const d = dock.side * (dock.edge - dock.reach * 0.5);
      return { pos: at(r, dock.s - 16, d - dock.side * 6, 3.4), target: at(r, dock.s + 4, d, 0), fov: 50 };
    },
  },
  island: {
    note: 'Above a fork, looking down the island between its two channels',
    place: () => {
      const r = sim.river;
      const fork = r.forks[0];
      if (!fork) return PLACES.aerial.place();
      return { pos: at(r, fork.head - 30, fork.d, 9), target: at(r, (fork.head + fork.tail) / 2, fork.d, 0), fov: 55 };
    },
  },
  aerial: {
    note: 'High behind the raft, the river ahead',
    place: () => {
      const s = raftS(), r = sim.river;
      return { pos: at(r, s - 40, 0, 34), target: at(r, s + 35, 0, 0), fov: 50 };
    },
  },
  overhead: {
    note: 'Straight down over the raft: depth colour, caustics, the wake',
    place: () => {
      const p = next.raft.p;
      const f = frameAt(sim.river, raftS());
      return { pos: new Vector3(p[0] + 0.01, f.y + 26, p[2] + 0.01), target: new Vector3(p[0], f.y, p[2]), fov: 50 };
    },
  },
};

function setCamera(name: string): string {
  if (isRigMode(name)) {
    view.freeFocus = null;
    orbit.enabled = false;
    view.rig.mode = name;
    view.rig.snap();
    cameraName = name;
  } else {
    const preset = PLACES[name];
    if (!preset) throw new Error(`unknown camera "${name}" (known: ${[...CAMERA_MODES, ...Object.keys(PLACES)].join(', ')})`);
    const place = preset.place();
    goFree(place);
    cameraName = name;
  }
  markOn('camera', cameraName);
  return cameraName;
}

function goFree(place: Place): void {
  const cam = view.rig.camera;
  cam.position.copy(place.pos);
  orbit.target.copy(place.target);
  cam.fov = place.fov ?? 50;
  cam.updateProjectionMatrix();
  cam.lookAt(place.target);
  view.freeFocus = orbit.target;
  orbit.enabled = true;
  orbit.update();
}

// Dragging the view in a game framing takes it over from where it is.
canvas.addEventListener('pointerdown', () => {
  if (!isRigMode(cameraName)) return;
  const cam = view.rig.camera;
  const dir = new Vector3();
  cam.getWorldDirection(dir);
  goFree({ pos: cam.position.clone(), target: cam.position.clone().addScaledVector(dir, cam.position.distanceTo(view.rig.focus)), fov: cam.fov });
  cameraName = 'free';
  markOn('camera', cameraName);
}, { capture: true });

function setTime(h: number): number {
  hours = h;
  view.setTime(h);
  const slider = document.getElementById('hours') as HTMLInputElement | null;
  if (slider) slider.value = String(h);
  const out = document.getElementById('hours-out');
  if (out) out.textContent = formatHours(h);
  return h;
}

function formatHours(h: number): string {
  const m = Math.round(h * 60);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

function tune(key: string, value: number): number {
  const v = view.tune(key, value);
  const input = document.getElementById(`look-${key}`) as HTMLInputElement | null;
  if (input) {
    input.value = String(v);
    refreshSlider(key as LookKey);
  }
  return v;
}

/** Restarts the river with fixed weather (null: the seed's own). */
async function setWeather(name: string | null): Promise<string | null> {
  if (name !== null && !isWeatherName(name)) throw new Error(`unknown weather "${name}" (known: ${WEATHER_NAMES.join(', ')})`);
  weather = name;
  if (name) q.set('weather', name);
  else q.delete('weather');
  history.replaceState(null, '', `${location.pathname}?${q.toString()}`);
  markOn('weather', name ?? '');
  await reset();
  return name;
}

async function reset(): Promise<void> {
  sim?.dispose();
  sim = await Sim.create({ seed, scenario, weather });
  prev = next = sim.snapshot();
  view.setRiver(sim.river);
  bot = q.get('bot') ? createBot(q.get('bot')!, seed) : null;
  const ticks = num('ticks', 150);
  for (let i = 0; i < ticks; i++) tick();
}

// The panel.
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
}

const groups = new Map<string, HTMLElement>();
function heading(text: string): void {
  controlsRoot.append(el('h2', { textContent: text }));
}

function buttonRow(group: string, items: { label: string; title?: string; value: string; onClick: () => void }[]): void {
  const row = el('div', { className: 'row' });
  for (const item of items) {
    const b = el('button', { textContent: item.label, title: item.title ?? '' });
    b.dataset.group = group;
    b.dataset.value = item.value;
    b.addEventListener('click', item.onClick);
    row.append(b);
  }
  controlsRoot.append(row);
}

function markOn(group: string, value: string): void {
  for (const b of controlsRoot.querySelectorAll<HTMLButtonElement>(`button[data-group="${group}"]`)) b.classList.toggle('on', b.dataset.value === value);
}

function refreshSlider(key: LookKey): void {
  const out = document.getElementById(`look-${key}-out`);
  if (out) out.textContent = fmt(LOOK[key]);
  const name = document.getElementById(`look-${key}-name`);
  name?.classList.toggle('changed', LOOK[key] !== LOOK_SPEC[key].v);
}

const fmt = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : Math.abs(v) >= 1 ? v.toFixed(2) : v.toFixed(3));

function buildPanel(): void {
  heading('Quality tier');
  buttonRow('tier', TIERS.map((t) => ({
    label: t, value: t, onClick: () => {
      q.set('quality', t);
      location.search = q.toString();
    },
  })));
  markOn('tier', tier);

  heading('Time of day');
  const hoursRow = el('label', { className: 'slider' },
    el('span', { textContent: 'hours' }), el('output', { id: 'hours-out', textContent: formatHours(hours) }),
    el('input', { id: 'hours', type: 'range', min: '4.5', max: '21', step: '0.05', value: String(hours) }));
  hoursRow.querySelector('input')!.addEventListener('input', (e) => setTime(Number((e.target as HTMLInputElement).value)));
  controlsRoot.append(hoursRow);
  buttonRow('hours', [
    { label: 'dawn', value: '6.4', onClick: () => setTime(6.4) },
    { label: 'morning', value: '8', onClick: () => setTime(8) },
    { label: 'noon', value: '12.5', onClick: () => setTime(12.5) },
    { label: 'golden', value: '18.6', onClick: () => setTime(18.6) },
    { label: 'dusk', value: '19.8', onClick: () => setTime(19.8) },
  ]);

  heading('Weather');
  buttonRow('weather', [{ label: 'seed\'s', value: '', title: 'the weather this river\'s seed plans', onClick: () => void setWeather(null) },
    ...WEATHER_NAMES.filter((n) => n !== 'wind').map((n) => ({ label: n, value: n, onClick: () => void setWeather(n) }))]);
  markOn('weather', weather ?? '');

  heading('Camera');
  buttonRow('camera', [...CAMERA_MODES.map((m) => ({ label: m, value: m, title: 'the game\'s framing', onClick: () => setCamera(m) })),
    ...Object.entries(PLACES).map(([name, p]) => ({ label: name, value: name, title: p.note, onClick: () => setCamera(name) }))]);

  heading('Run');
  buttonRow('run', [
    { label: 'pause', value: 'pause', onClick: () => { paused = !paused; markOn('run', paused ? 'pause' : ''); } },
    { label: 'step 50', value: 'step', onClick: () => { for (let i = 0; i < 50; i++) tick(); } },
    { label: '×¼', value: 'slow', onClick: () => { speed = speed === 0.25 ? 1 : 0.25; } },
    { label: '×4', value: 'fast', onClick: () => { speed = speed === 4 ? 1 : 4; } },
    { label: 'restart', value: 'restart', onClick: () => void reset() },
  ]);
  markOn('run', paused ? 'pause' : '');
  const dbg = el('select', { title: 'the water\'s debug views' });
  for (const mode of WATER_DEBUG) dbg.append(el('option', { value: mode, textContent: mode === 'off' ? 'debug: off' : `debug: ${mode}` }));
  dbg.addEventListener('change', () => view.setWaterDebug(dbg.value as WaterDebug));
  const parityBtn = el('button', { textContent: 'parity', title: 'GPU against CPU surface and flow at 64 points' });
  const parityOut = el('div', { id: 'parity' });
  parityBtn.addEventListener('click', () => {
    const r = view.parity();
    parityOut.textContent = r ? `${r.pass ? 'pass' : 'FAIL'}: height ±${r.maxHeightError} m, waves ±${r.maxWaveError} m (${r.onWaves} on waves), flow ±${r.maxFlowError} m/s (${r.rough} rough), ${r.missing} missing` : 'no river';
  });
  controlsRoot.append(el('div', { className: 'row' }, dbg, parityBtn), parityOut);

  heading('Frame');
  controlsRoot.append(el('div', { id: 'stats' }));

  const byGroup = new Map<string, LookKey[]>();
  for (const key of Object.keys(LOOK_SPEC) as LookKey[]) {
    const g = (LOOK_SPEC[key] as LookSpec).group;
    if (!byGroup.has(g)) byGroup.set(g, []);
    byGroup.get(g)!.push(key);
  }
  for (const [group, keys] of byGroup) {
    heading(group);
    const box = el('div');
    groups.set(group, box);
    for (const key of keys) {
      const spec = LOOK_SPEC[key] as LookSpec;
      const span = (spec.max - spec.min);
      const step = span <= 0.1 ? 0.0005 : span <= 2 ? 0.005 : span <= 20 ? 0.05 : 1;
      const input = el('input', { id: `look-${key}`, type: 'range', min: String(spec.min), max: String(spec.max), step: String(step), value: String(LOOK[key]) });
      input.addEventListener('input', () => {
        view.tune(key, Number(input.value));
        refreshSlider(key);
      });
      input.addEventListener('dblclick', () => tune(key, spec.v));
      box.append(el('label', { className: 'slider', title: `${key}: ${spec.note} (double-click resets)` },
        el('span', { id: `look-${key}-name`, textContent: key }), el('output', { id: `look-${key}-out`, textContent: fmt(LOOK[key]) }), input));
    }
    controlsRoot.append(box);
  }
  const copyOut = el('textarea', { rows: 4, readOnly: true });
  copyOut.style.cssText = 'width:100%;margin-top:6px;background:#0c1d20;color:#e7dcc2;border:1px solid #22413f;border-radius:6px;font:12px ui-monospace,monospace';
  const copyBtn = el('button', { textContent: 'Copy changes' });
  copyBtn.addEventListener('click', () => {
    // The camera too, as a shot's "place" for shots/shots.json.
    const cam = view.rig.camera;
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const place = { pos: cam.position.toArray().map(r2), target: orbit.target.toArray().map(r2), fov: r2(cam.fov) };
    const text = JSON.stringify({ ...lookChanges(), hours, place }, null, 1);
    copyOut.value = text;
    void navigator.clipboard?.writeText(text).catch(() => undefined);
  });
  const resetBtn = el('button', { textContent: 'Reset all' });
  resetBtn.addEventListener('click', () => {
    for (const key of Object.keys(LOOK_SPEC) as LookKey[]) tune(key, LOOK_SPEC[key].v);
  });
  heading('Changes');
  controlsRoot.append(el('div', { className: 'row' }, copyBtn, resetBtn), copyOut);
}

function statsText(m: ViewMetrics): string {
  const gpuMs = Object.entries(m.gpuMs).map(([k, v]) => `${k.padEnd(10)}${v.toFixed(2)} ms`).join('\n');
  return `${m.tier} · ${m.width}×${m.height} @${m.pixelRatio}\n${m.fps} fps · p95 ${m.frameMs.p95} ms · cpu ${m.renderCpuMs} ms\n` +
    `${m.drawCalls} draws · ${(m.triangles / 1000).toFixed(0)}k tris\n${m.geometries} geo · ${m.textures} tex` +
    (gpuMs ? `\nGPU\n${gpuMs}` : '\nGPU timing unavailable');
}

document.getElementById('toggle')!.addEventListener('click', () => panel.classList.toggle('hidden'));
if (q.get('panel') === '0') {
  panel.classList.add('hidden');
  document.getElementById('toggle')!.style.display = 'none';
}

export interface LabApi {
  ready: boolean;
  setCamera(name: string): string;
  /** Places the camera exactly: position, target, field of view. */
  place(pos: [number, number, number], target: [number, number, number], fov?: number): void;
  cameras(): string[];
  setTime(hours: number): number;
  /** Restarts the river with fixed weather by name (rules/weather.ts), or the seed's own with null. */
  setWeather(name: string | null): Promise<string | null>;
  tune(key: string, value: number): number;
  look(): Record<string, number>;
  debug(mode: WaterDebug): void;
  /** Steps the sim `n` ticks, drawing each so the wakes run (or not, to be quick). */
  step(n: number, draw?: boolean): number;
  pause(): void;
  resume(): void;
  /** Holds the water's clock at `t` seconds (null lets it run), so pictures repeat. */
  freeze(t: number | null): void;
  /** Draws `frames` frames now, with no time passing. */
  draw(frames?: number): void;
  metrics(): ViewMetrics;
  resetMetrics(): void;
  /** GPU timings per pass in metrics().gpuMs. */
  timing(on: boolean): void;
  parity(): ParityResult | null;
  errors(): string[];
  /** The river's falls, forks and docks, and a point at s (d across, h above the surface): for placing cameras. */
  river(): { name: string; length: number; falls: unknown[]; forks: unknown[]; docks: unknown[] };
  at(s: number, d: number, h: number): [number, number, number];
}

const api: LabApi = {
  ready: false,
  setCamera,
  place: (pos, target, fov) => {
    goFree({ pos: new Vector3(...pos), target: new Vector3(...target), fov });
    cameraName = 'free';
  },
  cameras: () => [...CAMERA_MODES, ...Object.keys(PLACES)],
  setTime,
  setWeather,
  tune,
  look: () => view.look(),
  debug: (mode) => view.setWaterDebug(mode),
  step: (n, draw = true) => {
    for (let i = 0; i < n; i++) {
      tick();
      if (draw) render(1, DT);
    }
    return sim.tick;
  },
  pause: () => { paused = true; },
  resume: () => { paused = false; },
  freeze: (t) => { frozen = t; },
  draw: (frames = 1) => {
    for (let i = 0; i < frames; i++) render(1, 0);
  },
  metrics: () => view.metrics(),
  resetMetrics: () => view.resetMetrics(),
  timing: (on) => view.setTiming(on),
  parity: () => view.parity(),
  errors: () => capturedErrors(),
  river: () => ({ name: sim.river.name, length: sim.river.length, falls: [...sim.river.falls], forks: [...sim.river.forks], docks: [...sim.river.docks] }),
  at: (s, d, h) => at(sim.river, s, d, h).toArray() as [number, number, number],
};
(window as unknown as { __lab: LabApi }).__lab = api;

async function boot(): Promise<void> {
  buildPanel();
  await reset();
  setTime(hours);
  setCamera(cameraName);
  let last = performance.now();
  let lastStats = 0;
  const stats = document.getElementById('stats')!;
  const loop = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!paused) {
      acc += dt * speed;
      let n = 0;
      while (acc >= DT && n++ < 10) {
        tick();
        acc -= DT;
      }
      if (n >= 10) acc = 0;
    }
    render(paused ? 1 : acc / DT, dt);
    if (now - lastStats > 500) {
      lastStats = now;
      stats.textContent = statsText(view.metrics());
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  api.ready = true;
}

boot().catch((e: unknown) => {
  console.error(e);
  controlsRoot.prepend(el('p', { textContent: `Something went wrong: ${e instanceof Error ? e.message : String(e)}` }));
});
