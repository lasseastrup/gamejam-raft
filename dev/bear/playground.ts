// The bear's playground (docs/PLAYTESTING.md §7): the real controller (src/sim/bear, in a Sim) in the bear's yard (the
// yard scenario: a quay with a course of blocks, a still pond and a raft), drawn by the game's own View, played with
// the game's controls round an orbit camera, with the animation viewer, the debug menu, filmstrips and window.__bear
// for tools. Every reset is a fresh Sim, so a film plays out the same each time.
import { Vector3 } from 'three';
import { Input } from '../../src/game/input.ts';
import { Loop } from '../../src/game/loop.ts';
import type { BearView } from '../../src/render/bear/bearView.ts';
import type { BearEvent, BearSnap } from '../../src/render/bear/snapshot.ts';
import { BEAR_LOOK } from '../../src/render/bear/tuning.ts';
import { LOOK } from '../../src/render/look.ts';
import { detectTier, gpuName, isQualityTier, quality } from '../../src/render/quality.ts';
import { View } from '../../src/render/view.ts';
import type { Load } from '../../src/sim/cargo/cargo.ts';
import { stickToWorld, worldToStick } from '../../src/sim/core/frames.ts';
import { DT } from '../../src/sim/core/time.ts';
import { type InputFrame, NEUTRAL } from '../../src/sim/input.ts';
import { scenario, type Scenario, type ScenarioStart, YARD_SPOTS } from '../../src/sim/scenarios/index.ts';
import { Sim, type Snapshot } from '../../src/sim/sim.ts';
import { DebugMenu, rulesGroups } from '../../src/ui/debugMenu.ts';
import { type Film, FILMS } from './films.ts';

const MODEL = '../models/bear.glb';

export interface FilmResult {
  strips: { label: string; png: string }[];
  missed: string[];
}

/** Ticks of standing before a film's own steps. */
const LEAD = 20;

/**
 * Spots on the yard's 4 × 6 log raft (its frame: x right, z toward the stern; the bow row at z = -2.5): on its deck, 2 m
 * aft of its middle, or swimming 0.6 m off the quay's edge, alongside the raft's left. 'tiller' leaves the bear at the
 * tiller's grip, where a raft's bear starts.
 */
const RAFT_SPOTS: Record<string, { x: number; z: number; swimming?: boolean }> = {
  deck: { x: 0, z: 1 },
  aft: { x: 0, z: 2 },
  afloat: { x: -7.4, z: 0, swimming: true },
};

/** The spots the bar offers. */
const SPOTS = ['start', 'runway', 'hang', 'boxes', 'steps', 'ramp', 'ledge', 'box2m', 'pool', 'shallows', 'deck', 'tiller'];

/** window.__bear: the playground on game time, for tools/filmstrip.ts and agents. */
export interface BearApi {
  ready: boolean;
  state(): { bear: BearSnap; events: { tick: number; e: BearEvent }[]; playing: string };
  pause(): void;
  resume(): void;
  /** Runs n ticks at once with one input (its stick up the camera's view), and draws. */
  step(n?: number, input?: Partial<InputFrame>): BearSnap;
  /** Queues an input for the next n ticks of the clock. */
  hold(input: Partial<InputFrame>, ticks: number): void;
  /** A fresh yard with the bear at a spot (YARD_SPOTS, or the raft's: deck, aft, afloat, tiller). */
  place(spot: string): Promise<void>;
  reset(spot?: string): Promise<void>;
  emote(name: string): void;
  /** Sets a debug-menu value: 'BEAR.runSpeed', 'BEAR_LOOK.fade'. */
  tune(path: string, value: number | boolean): boolean;
  changes(): Record<string, Record<string, number | boolean>>;
  tunables(): { path: string; file: string; value: number | boolean; initial: number | boolean }[];
  films(): { name: string; about: string }[];
  /** A film's strips (PNG data URLs), and the moments it was to film that never happened. */
  film(name: string): Promise<FilmResult>;
  internals: Playground;
}

declare global {
  interface Window {
    __bear?: BearApi;
  }
}

interface Queued {
  input: InputFrame;
  ticks: number;
}

/** The yard with the bear at a spot, and the packages a film puts aboard its raft; or a named scenario as it is. */
export function scenarioFor(spot: string, film?: Film): Scenario {
  if (film?.scenario) return scenario(film.scenario);
  const base = scenario('yard');
  const start: ScenarioStart = { raft: base.start.raft, layout: base.start.layout, carried: base.start.carried };
  const ashore = YARD_SPOTS[spot];
  const aboard = RAFT_SPOTS[spot];
  if (ashore) start.ashore = ashore;
  else if (aboard) start.bear = aboard;
  else if (spot !== 'tiller') start.ashore = YARD_SPOTS.start;
  const cargo: Load[] | undefined = film?.cargo;
  if (cargo) start.cargo = cargo;
  return { ...base, start };
}

/** The orbit camera: round the bear at a yaw and pitch, following it; it moves the View's camera itself. */
class Orbit {
  yaw = 0.5;
  pitch = 0.32;
  distance = 6;
  readonly target = new Vector3();
  private readonly at = new Vector3();

  update(view: View, at: Vector3, dt: number, snap: boolean): void {
    const k = snap ? 1 : 1 - Math.exp(-8 * dt);
    this.target.lerp(this.at.set(at.x, at.y + 0.9, at.z), k);
    const camera = view.rig.camera;
    const flat = Math.cos(this.pitch) * this.distance;
    camera.position.set(
      this.target.x + Math.sin(this.yaw) * flat,
      this.target.y + Math.sin(this.pitch) * this.distance,
      this.target.z + Math.cos(this.yaw) * flat,
    );
    camera.lookAt(this.target);
    view.freeFocus?.copy(this.target);
  }
}

export class Playground {
  readonly view: View;
  readonly orbit = new Orbit();
  readonly canvas: HTMLCanvasElement;
  sim!: Sim;
  prev!: Snapshot;
  next!: Snapshot;
  readonly log: { tick: number; e: BearEvent }[] = [];
  readonly queue: Queued[] = [];
  /** The stick's frame: the camera's yaw while playing, the bear's start facing in films. */
  stickYaw: number | null = null;
  /** s of game time, for the water's motion. */
  time = 0;
  private readonly bearAt = new Vector3();

  constructor(host: HTMLElement) {
    this.canvas = document.createElement('canvas');
    host.append(this.canvas);
    const params = new URLSearchParams(location.search);
    const gpu = gpuName();
    const tier = params.get('quality');
    this.view = new View(this.canvas, quality(isQualityTier(tier) ? tier : detectTier(gpu)), gpu, MODEL);
    this.view.freeFocus = new Vector3();
  }

  get bear(): BearView | null {
    return this.view.bearView;
  }

  /** A fresh Sim with the bear at a spot (or as a film starts): everything as it was the last time, so films repeat. */
  async reset(spot = 'start', film?: Film): Promise<void> {
    await this.view.ready;
    const sim = await Sim.create({ seed: 1, scenario: scenarioFor(spot, film) });
    this.sim?.dispose();
    this.sim = sim;
    this.view.setRiver(sim.river);
    this.prev = this.next = sim.snapshot();
    this.log.length = 0;
    this.queue.length = 0;
    this.orbit.yaw = this.next.bear.yaw + 0.55;
    this.snapCamera();
  }

  /** One sim tick with this input (or the next queued one), its stick turned from the stick's frame to the sim's. */
  tick(input: InputFrame): void {
    let frame = input;
    const q = this.queue[0];
    if (q) {
      frame = q.input;
      if (--q.ticks <= 0) this.queue.shift();
    }
    const w = stickToWorld(frame.mx, frame.my, this.stickYaw ?? this.orbit.yaw);
    const stick = worldToStick(w.x, w.z, this.next.viewYaw);
    this.sim.step({ ...frame, mx: stick.mx, my: stick.my });
    this.prev = this.next;
    this.next = this.sim.snapshot();
    this.time += DT;
    // Every tick's events reach the animation, even when a frame runs several ticks.
    this.bear?.noteTick(this.next.bear);
    for (const e of this.next.bear.events) this.log.push({ tick: this.next.tick, e });
    if (this.log.length > 400) this.log.splice(0, this.log.length - 400);
  }

  /** Draws the world `alpha` into the tick, the camera following the bear. */
  draw(alpha: number, dt: number, snapCamera = false): void {
    this.view.resize();
    const a = this.prev.bear, b = this.next.bear;
    this.bearAt.set(a.x + (b.x - a.x) * alpha, a.y + (b.y - a.y) * alpha, a.z + (b.z - a.z) * alpha);
    this.orbit.update(this.view, this.bearAt, dt, snapCamera);
    this.view.render(this.prev, this.next, alpha, dt, this.time - DT + alpha * DT);
  }

  snapCamera(): void {
    const b = this.next.bear;
    this.orbit.update(this.view, this.bearAt.set(b.x, b.y, b.z), 0, true);
  }

  emote(name: string): void {
    this.bear?.animator.emote(name);
  }

  /** A filmstrip: the film run twice (once to find its events, once to draw), 8 frames 100 ms apart round each. */
  async film(film: Film): Promise<FilmResult> {
    const run = async (draw: ((tick: number) => void) | null): Promise<{ tick: number; e: BearEvent }[]> => {
      await this.reset(film.spot ?? 'start', film);
      // The film's stick is the bear's own: up is the way it starts facing.
      const yaw0 = this.next.bear.yaw;
      this.stickYaw = yaw0;
      this.orbit.yaw = yaw0 + ((film.camera?.yaw ?? 125) * Math.PI) / 180;
      this.orbit.pitch = ((film.camera?.pitch ?? 10) * Math.PI) / 180;
      this.orbit.distance = film.camera?.distance ?? 3.6;
      const events: { tick: number; e: BearEvent }[] = [];
      let tick = 0;
      // A moment of standing first, so a move at the very start still has frames before it.
      for (const step of [{ ticks: LEAD }, ...film.steps]) {
        step.do?.(this);
        for (let i = 0; i < (step.ticks ?? 0); i++) {
          const was = this.next.bear.state;
          this.tick({ mx: step.mx ?? 0, my: step.my ?? 0, buttons: step.buttons ?? 0, aim: step.aim ?? 0 });
          for (const e of this.next.bear.events) events.push({ tick, e });
          if (this.next.bear.state !== was) events.push({ tick, e: { type: `state:${this.next.bear.state}` } });
          draw?.(tick);
          tick++;
        }
      }
      return events;
    };
    // First pass: when the focus events happen.
    const events = await run(null);
    const marks: { label: string; tick: number }[] = [];
    const missed: string[] = [];
    for (const f of film.focus) {
      if (typeof f === 'number') marks.push({ label: `${f.toFixed(1)} s`, tick: LEAD + Math.round(f / DT) });
      else {
        const [type, nth] = f.split('#');
        const hit = events.filter((x) => x.e.type === type || `${x.e.type}:${x.e.kind ?? ''}` === type)[Number(nth ?? 1) - 1];
        if (hit) marks.push({ label: f, tick: hit.tick });
        else missed.push(f);
      }
    }
    if (!marks.length) {
      this.stickYaw = null;
      return { strips: [], missed };
    }
    // Second pass: draw every tick at the strip's size (the bear animates between the frames kept), keep 8 per mark.
    const W = 240;
    const H = 300;
    const strips = marks.map((m) => {
      const canvas = document.createElement('canvas');
      canvas.width = W * 8;
      canvas.height = H + 26;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#e9e4d8';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#10262a';
      ctx.font = '600 15px system-ui, sans-serif';
      ctx.fillText(`${film.name} · ${m.label} · 8 frames 100 ms apart`, 10, 18);
      return { mark: m, canvas, ctx };
    });
    const style = this.canvas.style;
    style.width = `${W}px`;
    style.height = `${H}px`;
    try {
      await run((tick) => {
        this.draw(1, DT, tick === 0);
        for (const s of strips) {
          const k = (tick - s.mark.tick) / 5 + 3;
          if (!Number.isInteger(k) || k < 0 || k > 7) continue;
          s.ctx.drawImage(this.canvas, k * W, 26, W, H);
          s.ctx.fillStyle = 'rgba(16, 38, 42, 0.8)';
          s.ctx.font = '12px system-ui, sans-serif';
          const n = this.next.bear;
          const t = ((tick - s.mark.tick) * DT).toFixed(1).replace('-0.0', '0.0');
          s.ctx.fillText(`${Number(t) > 0 ? '+' : ''}${t} s · ${n.state}${n.phase ? ` ${n.phase}` : ''}`, k * W + 6, 42);
        }
      });
    } finally {
      style.width = style.height = '';
      this.view.resize();
      this.stickYaw = null;
    }
    return { strips: strips.map((s) => ({ label: s.mark.label, png: s.canvas.toDataURL('image/png') })), missed };
  }
}

function keyHelp(): string {
  return 'WASD move · Space jump · Shift crouch · E grab · F throw · Q use · R start again · ` tune · V viewer · drag to look round';
}

export async function startPlayground(params: URLSearchParams): Promise<void> {
  const host = document.getElementById('view')!;
  const hud = document.getElementById('hud')!;
  const bar = document.getElementById('bar')!;
  const pg = new Playground(host);
  let spot = params.get('spot') ?? 'start';
  await pg.reset(spot);
  const input = new Input();
  let paused = params.has('paused');

  // The debug menu: the sim's rules, the bear's animation numbers and the look.
  const menu = new DebugMenu(document.getElementById('menu')!, [
    { file: 'src/render/bear/tuning.ts', name: 'BEAR_LOOK', target: BEAR_LOOK, open: true },
    ...rulesGroups().map((g) => ({ ...g, open: g.name === 'BEAR' })),
    { file: 'src/render/look.ts', name: 'LOOK', target: LOOK },
  ]);
  document.getElementById('menuToggle')!.addEventListener('click', () => menu.toggle());

  // The animation viewer: any clip, scrubbed or played, on the bear where it stands.
  const viewer = document.getElementById('viewer')!;
  const viewerState = { open: false, clip: 'Idle', time: 0, playing: true, rate: 1 };
  const bear = pg.bear!;
  const select = document.createElement('select');
  for (const name of bear.animator.clipNames()) select.append(new Option(name, name));
  select.value = 'Idle';
  const play = document.createElement('button');
  play.textContent = 'Pause';
  const scrub = document.createElement('input');
  scrub.type = 'range';
  scrub.min = '0';
  scrub.max = '1';
  scrub.step = '0.001';
  const time = document.createElement('span');
  const rate = document.createElement('select');
  for (const r of ['0.1', '0.25', '0.5', '1']) rate.append(new Option(`${r}×`, r));
  rate.value = '1';
  const close = document.createElement('button');
  close.textContent = 'Close';
  viewer.append(select, play, scrub, time, rate, close);
  select.addEventListener('change', () => {
    viewerState.clip = select.value;
    viewerState.time = 0;
  });
  play.addEventListener('click', () => {
    viewerState.playing = !viewerState.playing;
    play.textContent = viewerState.playing ? 'Pause' : 'Play';
  });
  scrub.addEventListener('input', () => {
    viewerState.playing = false;
    play.textContent = 'Play';
    viewerState.time = Number(scrub.value) * bear.animator.clipDuration(viewerState.clip);
  });
  rate.addEventListener('change', () => {
    viewerState.rate = Number(rate.value);
  });
  const toggleViewer = (open = !viewerState.open) => {
    viewerState.open = open;
    viewer.style.display = open ? 'flex' : 'none';
  };
  close.addEventListener('click', () => toggleViewer(false));

  // The bar: places to go and the viewer.
  const goTo = (name: string) => {
    spot = name;
    pg.reset(name).catch(console.error);
  };
  for (const name of SPOTS) {
    const b = document.createElement('button');
    b.textContent = name;
    b.addEventListener('click', () => goTo(name));
    bar.append(b);
  }
  const viewerButton = document.createElement('button');
  viewerButton.textContent = 'viewer';
  viewerButton.addEventListener('click', () => toggleViewer());
  bar.append(viewerButton);

  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.code === 'Backquote') menu.toggle();
    if (e.code === 'KeyV') toggleViewer();
  });
  input.onRestart = () => goTo(spot);
  input.onPause = () => {
    paused = !paused;
  };

  // Drag to turn the camera, wheel to come closer.
  let drag: { x: number; y: number } | null = null;
  host.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY };
  });
  window.addEventListener('pointerup', () => {
    drag = null;
  });
  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    pg.orbit.yaw -= (e.clientX - drag.x) * 0.006;
    pg.orbit.pitch = Math.min(1.3, Math.max(-0.1, pg.orbit.pitch + (e.clientY - drag.y) * 0.004));
    drag = { x: e.clientX, y: e.clientY };
  });
  host.addEventListener('wheel', (e) => {
    pg.orbit.distance = Math.min(30, Math.max(2, pg.orbit.distance * (e.deltaY > 0 ? 1.1 : 0.9)));
    e.preventDefault();
  }, { passive: false });

  let frames = 0;
  let fpsTime = 0;
  let fps = 0;
  const at = new Vector3();
  const loop = new Loop({
    tick: () => pg.tick(paused ? NEUTRAL : input.sample()),
    frame: (alpha, dt) => {
      frames++;
      fpsTime += dt;
      if (fpsTime > 0.5) {
        fps = frames / fpsTime;
        frames = 0;
        fpsTime = 0;
      }
      const n = pg.next.bear;
      if (viewerState.open) {
        const d = bear.animator.clipDuration(viewerState.clip);
        if (viewerState.playing) viewerState.time = (viewerState.time + dt * viewerState.rate) % d;
        scrub.value = String(viewerState.time / d);
        time.textContent = `${viewerState.time.toFixed(2)} / ${d.toFixed(2)} s`;
        at.set(n.x, n.y, n.z);
        bear.showClip(viewerState.clip, viewerState.time, at, n.yaw);
        pg.view.resize();
        pg.orbit.update(pg.view, at, dt, false);
        pg.view.draw(pg.time, 0);
      } else {
        pg.draw(alpha, dt);
      }
      const speed = Math.hypot(n.vx, n.vz);
      const recent = pg.log.slice(-5).map((l) => `${l.e.type}${l.e.kind ? `:${l.e.kind}` : ''}`).join(', ');
      hud.innerHTML = `<b>${n.state}</b>${n.phase ? ` ${n.phase}` : ''} · ${n.stateTime.toFixed(2)} s · ${speed.toFixed(2)} m/s` +
        `${n.carry !== 'none' ? ` · carrying ${n.carry}` : ''}${n.groundBody === pg.next.raft.handle ? ' · on the raft' : ''}` +
        `<br>${bear.describe()}<br>${recent}<div class="keys">${keyHelp()} · ${fps.toFixed(0)} fps${paused ? ' · paused' : ''}</div>`;
    },
  });
  loop.paused = paused;
  loop.start();
  document.getElementById('loading')?.remove();

  // For tools (tools/filmstrip.ts) and agents: the playground on game time.
  const api: BearApi = {
    ready: true,
    state: () => ({ bear: pg.next.bear, events: pg.log.slice(-20), playing: bear.describe() }),
    pause: () => {
      loop.paused = paused = true;
    },
    resume: () => {
      loop.paused = paused = false;
    },
    step: (n = 1, inputFrame: Partial<InputFrame> = {}) => {
      for (let i = 0; i < n; i++) pg.tick({ ...NEUTRAL, ...inputFrame });
      pg.draw(1, DT * n);
      return pg.next.bear;
    },
    hold: (inputFrame: Partial<InputFrame>, ticks: number) => {
      pg.queue.push({ input: { ...NEUTRAL, ...inputFrame }, ticks });
    },
    place: async (name: string) => {
      spot = name;
      await pg.reset(name);
    },
    reset: async (name?: string) => {
      spot = name ?? spot;
      await pg.reset(spot);
    },
    emote: (name: string) => pg.emote(name),
    tune: (path: string, value: number | boolean) => menu.set(path, value),
    changes: () => menu.changes(),
    tunables: () => menu.registry.tunables.map((t) => ({ path: t.path, file: t.group.file, value: t.get(), initial: t.initial })),
    films: () => FILMS.map((f) => ({ name: f.name, about: f.about })),
    film: async (name: string) => {
      const f = FILMS.find((x) => x.name === name);
      if (!f) throw new Error(`no film ${name}`);
      const was = loop.paused;
      loop.paused = true;
      try {
        return await pg.film(f);
      } finally {
        await pg.reset(spot);
        loop.paused = was;
      }
    },
    internals: pg,
  };
  window.__bear = api;
}
