// The bear's playground (docs/PLAYTESTING.md §7): the bear in a small world of its own, played with the game's
// controls, with the animation viewer, the debug menu, filmstrips and window.__bear for tools.
//
// Until the controller lands (src/sim/bear, BEAR §4) a stand-in drives the bear (./mover.ts); the animation runtime
// (src/render/bear) reads its snapshot exactly as it will read the sim's.
import {
  ACESFilmicToneMapping, Color, DirectionalLight, Fog, HemisphereLight, Matrix4, PerspectiveCamera, Scene, SRGBColorSpace,
  Vector2, Vector3, WebGLRenderer,
} from 'three';
import { BearView } from '../../src/render/bear/bearView.ts';
import type { BearEvent, BearSnap } from '../../src/render/bear/snapshot.ts';
import { BEAR_LOOK } from '../../src/render/bear/tuning.ts';
import { LOOK } from '../../src/render/look.ts';
import { Input } from '../../src/game/input.ts';
import { Loop } from '../../src/game/loop.ts';
import { DT } from '../../src/sim/core/time.ts';
import { type InputFrame, NEUTRAL } from '../../src/sim/input.ts';
import { initPhysics } from '../../src/sim/physics/rapier.ts';
import { DebugMenu, rulesGroups } from '../../src/ui/debugMenu.ts';
import { FILMS, type Film } from './films.ts';
import { STANDIN, StandIn } from './mover.ts';
import { type PackSpec, PlayWorld } from './world.ts';

const MODEL = '../models/bear.glb';
export interface FilmResult {
  strips: { label: string; png: string }[];
  missed: string[];
}

/** Ticks of standing before a film's own steps. */
const LEAD = 20;

/** window.__bear: the playground on game time, for tools/filmstrip.ts and agents. */
export interface BearApi {
  ready: boolean;
  state(): { bear: BearSnap; events: { tick: number; e: BearEvent }[]; playing: string };
  pause(): void;
  resume(): void;
  /** Runs n ticks at once with one input, and draws. */
  step(n?: number, input?: Partial<InputFrame>): BearSnap;
  /** Queues an input for the next n ticks of the clock. */
  hold(input: Partial<InputFrame>, ticks: number): void;
  place(spot: string): void;
  reset(spot?: string): Promise<void>;
  toss(): void;
  knock(): void;
  emote(name: string): void;
  /** Sets a debug-menu value: 'BEAR.runSpeed', 'BEAR_LOOK.fade', 'STANDIN.jumpHigh'. */
  tune(path: string, value: number | boolean): boolean;
  changes(): Record<string, Record<string, number | boolean>>;
  tunables(): { path: string; file: string; value: number | boolean; initial: number | boolean }[];
  films(): { name: string; about: string }[];
  /** One film's strips, as PNG data URLs. */
  /** A film's strips (PNG data URLs), and the moments it was to film that never happened. */
  film(name: string): Promise<FilmResult>;
  internals: Playground;
}

declare global {
  interface Window {
    __bear?: BearApi;
  }
}

export interface Spot {
  at: Vector3;
  yaw: number;
  /** On the platform: the spot is in its frame. */
  onPlatform?: boolean;
}

export const SPOTS: Record<string, Spot> = {
  start: { at: new Vector3(0, 0, 0), yaw: 0 },
  /** Open ground to run on, with nothing between the bear and a camera. */
  runway: { at: new Vector3(22, 0, 12), yaw: Math.PI / 2 },
  steps: { at: new Vector3(4.2, 0, 0.6), yaw: 0 },
  ledge: { at: new Vector3(4.2, 1.2, -5.6), yaw: 0 },
  boxes: { at: new Vector3(13.2, 0, 5.3), yaw: 0 },
  box2m: { at: new Vector3(18.4, 2, 2.8), yaw: Math.PI },
  hang: { at: new Vector3(15.8, 0, 5.4), yaw: 0 },
  ramp: { at: new Vector3(10, 0, -4.5), yaw: 0 },
  /** At the pool's near end, facing a lane clear of the platform's loop and the docks' posts. */
  pool: { at: new Vector3(-3, 0, 5.4), yaw: 0 },
  shallows: { at: new Vector3(-14.5, -1.1, 2.5), yaw: 0 },
  platform: { at: new Vector3(0, 0, 0.2), yaw: 0, onPlatform: true },
  tiller: { at: new Vector3(0.3, 0, 0.7), yaw: 0, onPlatform: true },
};

interface Queued {
  input: InputFrame;
  ticks: number;
}

/** The orbit camera: round the bear at a yaw and pitch, following it. */
class Rig {
  readonly camera = new PerspectiveCamera(50, 1, 0.05, 400);
  yaw = 0.5;
  pitch = 0.32;
  distance = 6;
  readonly target = new Vector3();
  follow = true;

  update(at: Vector3, dt: number, snap: boolean): void {
    const k = snap ? 1 : 1 - Math.exp(-8 * dt);
    this.target.lerp(new Vector3(at.x, at.y + 0.9, at.z), k);
    const f = new Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const back = f.clone().multiplyScalar(-Math.cos(this.pitch) * this.distance);
    this.camera.position.copy(this.target).add(back).add(new Vector3(0, Math.sin(this.pitch) * this.distance, 0));
    this.camera.lookAt(this.target);
  }
}

export class Playground {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly rig = new Rig();
  world!: PlayWorld;
  mover!: StandIn;
  bear!: BearView;
  prev!: BearSnap;
  next!: BearSnap;
  readonly log: { tick: number; e: BearEvent }[] = [];
  readonly queue: Queued[] = [];
  /** The stick's frame: the camera's yaw while playing, the spot's in films. */
  viewYaw: number | null = null;
  private readonly sun = new DirectionalLight(0xfff1dc, 2.6);
  private readonly ground = new Matrix4();
  private worldGroup: PlayWorld['scene'] | null = null;

  constructor(host: HTMLElement) {
    this.renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.shadowMap.enabled = true;
    host.append(this.renderer.domElement);
    this.scene.background = new Color(0.62, 0.74, 0.8);
    this.scene.fog = new Fog(this.scene.background as Color, 40, 120);
    this.scene.add(new HemisphereLight(0xdfeeff, 0x6b6450, 1.3));
    this.sun.position.set(6, 12, 4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const c = this.sun.shadow.camera;
    c.left = c.bottom = -9;
    c.right = c.top = 9;
    c.near = 1;
    c.far = 40;
    this.sun.shadow.bias = -0.0005;
    this.scene.add(this.sun, this.sun.target);
  }

  /** A fresh world and bear at a spot: everything starts as it did the last time, so films repeat. */
  async reset(spotName = 'start'): Promise<void> {
    if (this.worldGroup) this.scene.remove(this.worldGroup);
    this.world?.world.free();
    this.world = new PlayWorld();
    this.worldGroup = this.world.scene;
    this.scene.add(this.world.scene);
    this.mover = new StandIn(this.world);
    this.bear?.dispose();
    this.bear = await BearView.load(MODEL);
    this.scene.add(this.bear.object);
    this.bear.groundAt = (x, z) => this.world.groundAt(x, z, this.mover.pos.y, this.mover.bearCollider);
    this.place(spotName);
    this.log.length = 0;
    this.queue.length = 0;
  }

  /** Puts the bear at a spot. */
  place(spotName: string): void {
    const spot = SPOTS[spotName] ?? SPOTS.start;
    if (spot.onPlatform) {
      const pf = this.world.platform;
      this.mover.place(pf.toWorld(spot.at), pf.yaw() + spot.yaw);
    } else {
      this.mover.place(spot.at, spot.yaw);
    }
    this.prev = this.mover.snapshot();
    this.next = this.prev;
    this.rig.yaw = (this.mover.yaw + 0.55) % (2 * Math.PI);
    this.rig.update(this.mover.pos, 0, true);
  }

  /** One sim tick with this input (or the next queued one). */
  tick(input: InputFrame): void {
    let frame = input;
    const q = this.queue[0];
    if (q) {
      frame = q.input;
      if (--q.ticks <= 0) this.queue.shift();
    }
    this.world.step();
    this.mover.step(frame, this.viewYaw ?? this.rig.yaw);
    this.prev = this.next;
    this.next = this.mover.snapshot();
    this.bear.noteTick(this.next);
    for (const e of this.next.events) this.log.push({ tick: this.next.tick, e });
    if (this.log.length > 400) this.log.splice(0, this.log.length - 400);
  }

  /** Draws the world `alpha` into the tick. */
  draw(alpha: number, dt: number, snapCamera = false): void {
    this.world.sync(alpha);
    const n = this.next;
    const ground = n.groundBody >= 0 && n.groundBody === this.world.platform.body.handle
      ? this.world.platform.matrixAt(alpha, this.ground)
      : null;
    this.bear.update(this.prev, n, alpha, dt, ground);
    // A carried package rides in the paws.
    if (n.carried >= 0) {
      const p = this.world.packs[n.carried];
      this.bear.carryPlace(n.carry, p.mesh.position, p.mesh.quaternion);
    }
    this.rig.update(this.bear.object.position, dt, snapCamera);
    this.sun.position.copy(this.rig.target).add(new Vector3(6, 12, 4));
    this.sun.target.position.copy(this.rig.target);
    this.renderer.render(this.scene, this.rig.camera);
  }

  resize(w: number, h: number): void {
    this.renderer.setSize(w, h, false);
    this.rig.camera.aspect = w / Math.max(1, h);
    this.rig.camera.updateProjectionMatrix();
  }

  /** Puts a package of a kind just in front of the bear, on the ground. */
  packAhead(kind: PackSpec['kind']): void {
    const pack = this.world.packs.find((p) => p.spec.kind === kind && !p.carried);
    if (!pack) return;
    const f = new Vector3(-Math.sin(this.mover.yaw), 0, -Math.cos(this.mover.yaw));
    const at = this.mover.pos.clone().addScaledVector(f, 0.75).add(new Vector3(0, pack.spec.size[1] / 2 + 0.01, 0));
    pack.body.setTranslation(at, true);
    pack.body.setRotation({ x: 0, y: Math.sin(this.mover.yaw / 2), z: 0, w: Math.cos(this.mover.yaw / 2) }, true);
    pack.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    pack.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    pack.prevP.copy(at);
  }

  /** Throws a package at the bear from a few metres off, to catch. */
  toss(): void {
    const pack = this.world.packs.find((p) => !p.carried && p.spec.kind !== 'crate' && p.id !== this.next.carried);
    if (!pack) return;
    const chest = this.mover.pos.clone().add(new Vector3(0, 1.1, 0));
    const side = new Vector3(Math.cos(this.mover.yaw), 0, -Math.sin(this.mover.yaw));
    const f = new Vector3(-Math.sin(this.mover.yaw), 0, -Math.cos(this.mover.yaw));
    const from = chest.clone().addScaledVector(f, 4).addScaledVector(side, 2.5).add(new Vector3(0, 0.6, 0));
    const t = 0.85;
    const v = chest.clone().sub(from).divideScalar(t).add(new Vector3(0, 0.5 * 9.81 * t, 0));
    pack.body.setTranslation(from, true);
    pack.body.setLinvel(v, true);
    pack.body.setAngvel({ x: 2, y: 1, z: 0 }, true);
    pack.prevP.copy(from);
  }

  /** A filmstrip: the film run twice (once to find its events, once to draw), 8 frames 100 ms apart round each. */
  async film(film: Film): Promise<FilmResult> {
    const run = async (draw: ((tick: number) => void) | null): Promise<{ tick: number; e: BearEvent }[]> => {
      await this.reset(film.spot);
      // The film's stick is the bear's own: up is the way it starts facing.
      this.viewYaw = this.mover.yaw;
      this.rig.yaw = this.mover.yaw + ((film.camera?.yaw ?? 125) * Math.PI) / 180;
      this.rig.pitch = ((film.camera?.pitch ?? 10) * Math.PI) / 180;
      this.rig.distance = film.camera?.distance ?? 3.6;
      const events: { tick: number; e: BearEvent }[] = [];
      let tick = 0;
      this.bear.update(this.prev, this.next, 1, 0, null);
      // A moment of standing first, so a move at the very start still has frames before it.
      for (const step of [{ ticks: LEAD }, ...film.steps]) {
        step.do?.(this);
        for (let i = 0; i < (step.ticks ?? 0); i++) {
          const was = this.next.state;
          this.tick({ mx: step.mx ?? 0, my: step.my ?? 0, buttons: step.buttons ?? 0, aim: step.aim ?? 0 });
          for (const e of this.next.events) events.push({ tick, e });
          if (this.next.state !== was) events.push({ tick, e: { type: `state:${this.next.state}` } });
          const ground = this.next.groundBody >= 0 ? this.world.platform.matrixAt(1, this.ground) : null;
          if (draw) draw(tick);
          else this.bear.update(this.prev, this.next, 1, DT, ground);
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
    if (!marks.length) return { strips: [], missed };
    // Second pass: draw the frames.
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
    const old = this.renderer.getSize(new Vector2());
    this.renderer.setSize(W * 2, H * 2, false);
    this.rig.camera.aspect = W / H;
    this.rig.camera.updateProjectionMatrix();
    await run((tick) => {
      const n = this.next;
      const ground = n.groundBody >= 0 ? this.world.platform.matrixAt(1, this.ground) : null;
      this.bear.update(this.prev, n, 1, DT, ground);
      for (const s of strips) {
        const k = (tick - s.mark.tick) / 5 + 3;
        if (!Number.isInteger(k) || k < 0 || k > 7) continue;
        this.world.sync(1);
        if (n.carried >= 0) {
          const p = this.world.packs[n.carried];
          this.bear.carryPlace(n.carry, p.mesh.position, p.mesh.quaternion);
        }
        this.rig.update(this.bear.object.position, DT, true);
        this.sun.position.copy(this.rig.target).add(new Vector3(6, 12, 4));
        this.sun.target.position.copy(this.rig.target);
        this.renderer.render(this.scene, this.rig.camera);
        s.ctx.drawImage(this.renderer.domElement, k * W, 26, W, H);
        s.ctx.fillStyle = 'rgba(16, 38, 42, 0.8)';
        s.ctx.font = '12px system-ui, sans-serif';
        const t = ((tick - s.mark.tick) * DT).toFixed(1).replace('-0.0', '0.0');
        s.ctx.fillText(`${Number(t) > 0 ? '+' : ''}${t} s · ${n.state}${n.phase ? ` ${n.phase}` : ''}`, k * W + 6, 42);
      }
    });
    this.renderer.setSize(old.x, old.y, false);
    this.viewYaw = null;
    return { strips: strips.map((s) => ({ label: s.mark.label, png: s.canvas.toDataURL('image/png') })), missed };
  }
}

function keyHelp(): string {
  return 'WASD move · Space jump · Shift crouch · E grab · F throw · Q tiller · P toss a package · K knock · J jolt · ` tune · V viewer';
}

export async function startPlayground(params: URLSearchParams): Promise<void> {
  await initPhysics();
  const host = document.getElementById('view')!;
  const hud = document.getElementById('hud')!;
  const bar = document.getElementById('bar')!;
  const pg = new Playground(host);
  await pg.reset(params.get('spot') ?? 'start');
  const input = new Input();
  let paused = params.has('paused');

  // The debug menu: the sim's rules, the look, the bear's animation numbers, and the stand-in's moves.
  const menu = new DebugMenu(document.getElementById('menu')!, [
    { file: 'src/render/bear/tuning.ts', name: 'BEAR_LOOK', target: BEAR_LOOK, open: true },
    { file: 'dev/bear/mover.ts', name: 'STANDIN', target: STANDIN, open: true },
    ...rulesGroups().map((g) => ({ ...g, open: g.name === 'BEAR' })),
    { file: 'src/render/look.ts', name: 'LOOK', target: LOOK },
  ]);
  document.getElementById('menuToggle')!.addEventListener('click', () => menu.toggle());

  // The animation viewer: any clip, scrubbed or played, on the bear standing still.
  const viewer = document.getElementById('viewer')!;
  const viewerState = { open: false, clip: 'Idle', time: 0, playing: true, rate: 1 };
  const select = document.createElement('select');
  for (const name of pg.bear.animator.clipNames()) select.append(new Option(name, name));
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
    viewerState.time = Number(scrub.value) * pg.bear.animator.clipDuration(viewerState.clip);
  });
  rate.addEventListener('change', () => {
    viewerState.rate = Number(rate.value);
  });
  const toggleViewer = (open = !viewerState.open) => {
    viewerState.open = open;
    viewer.style.display = open ? 'flex' : 'none';
  };
  close.addEventListener('click', () => toggleViewer(false));

  // The bar: places to go and things to do.
  const spotButtons = ['start', 'runway', 'steps', 'ledge', 'boxes', 'ramp', 'pool', 'shallows', 'platform', 'tiller'];
  for (const name of spotButtons) {
    const b = document.createElement('button');
    b.textContent = name;
    b.addEventListener('click', () => pg.place(name));
    bar.append(b);
  }
  for (const [label, fn] of [['toss', () => pg.toss()], ['viewer', () => toggleViewer()]] as const) {
    const b = document.createElement('button');
    b.textContent = label;
    b.addEventListener('click', fn);
    bar.append(b);
  }

  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.code === 'Backquote') menu.toggle();
    if (e.code === 'KeyV') toggleViewer();
    if (e.code === 'KeyP') pg.toss();
    if (e.code === 'KeyK') pg.mover.knock();
    if (e.code === 'KeyJ') {
      const f = new Vector3(-Math.sin(pg.mover.yaw), 0, -Math.cos(pg.mover.yaw));
      pg.mover.joltNow(f.x, f.z, 30);
    }
  });
  input.onRestart = () => {
    pg.place('start');
  };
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
    pg.rig.yaw -= (e.clientX - drag.x) * 0.006;
    pg.rig.pitch = Math.min(1.3, Math.max(-0.1, pg.rig.pitch + (e.clientY - drag.y) * 0.004));
    drag = { x: e.clientX, y: e.clientY };
  });
  host.addEventListener('wheel', (e) => {
    pg.rig.distance = Math.min(30, Math.max(2, pg.rig.distance * (e.deltaY > 0 ? 1.1 : 0.9)));
    e.preventDefault();
  }, { passive: false });

  const resize = () => pg.resize(host.clientWidth, host.clientHeight);
  window.addEventListener('resize', resize);
  resize();

  let frames = 0;
  let fpsTime = 0;
  let fps = 0;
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
      if (viewerState.open) {
        const d = pg.bear.animator.clipDuration(viewerState.clip);
        if (viewerState.playing) viewerState.time = (viewerState.time + dt * viewerState.rate) % d;
        scrub.value = String(viewerState.time / d);
        time.textContent = `${viewerState.time.toFixed(2)} / ${d.toFixed(2)} s`;
        pg.bear.showClip(viewerState.clip, viewerState.time, pg.mover.pos, pg.mover.yaw);
        pg.rig.update(pg.mover.pos, dt, false);
        pg.renderer.render(pg.scene, pg.rig.camera);
      } else {
        pg.draw(alpha, dt);
      }
      const n = pg.next;
      const speed = Math.hypot(n.vx, n.vz);
      const recent = pg.log.slice(-5).map((l) => `${l.e.type}${l.e.kind ? `:${l.e.kind}` : ''}`).join(', ');
      hud.innerHTML = `<b>${n.state}</b>${n.phase ? ` ${n.phase}` : ''} · ${n.stateTime.toFixed(2)} s · ${speed.toFixed(2)} m/s` +
        `${n.carry !== 'none' ? ` · carrying ${n.carry}` : ''}${n.groundBody >= 0 ? ' · on the platform' : ''}` +
        `<br>${pg.bear.describe()}<br>${recent}<div class="keys">${keyHelp()} · ${fps.toFixed(0)} fps${paused ? ' · paused' : ''}</div>`;
    },
  });
  loop.paused = paused;
  loop.start();
  document.getElementById('loading')?.remove();

  // For tools (tools/filmstrip.ts) and agents: the playground on game time.
  const api: BearApi = {
    ready: true,
    state: () => ({ bear: pg.next, events: pg.log.slice(-20), playing: pg.bear.describe() }),
    pause: () => {
      loop.paused = paused = true;
    },
    resume: () => {
      loop.paused = paused = false;
    },
    step: (n = 1, inputFrame: Partial<InputFrame> = {}) => {
      for (let i = 0; i < n; i++) pg.tick({ ...NEUTRAL, ...inputFrame });
      pg.draw(1, DT * n);
      return pg.next;
    },
    hold: (inputFrame: Partial<InputFrame>, ticks: number) => {
      pg.queue.push({ input: { ...NEUTRAL, ...inputFrame }, ticks });
    },
    place: (spot: string) => pg.place(spot),
    reset: (spot?: string) => pg.reset(spot),
    toss: () => pg.toss(),
    knock: () => pg.mover.knock(),
    emote: (name: string) => pg.bear.animator.emote(name),
    tune: (path: string, value: number | boolean) => menu.set(path, value),
    changes: () => menu.changes(),
    tunables: () => menu.registry.tunables.map((t) => ({ path: t.path, file: t.group.file, value: t.get(), initial: t.initial })),
    films: () => FILMS.map((f) => ({ name: f.name, about: f.about })),
    film: async (name: string) => {
      const f = FILMS.find((x) => x.name === name);
      if (!f) throw new Error(`no film ${name}`);
      const was = loop.paused;
      loop.paused = true;
      const out = await pg.film(f);
      await pg.reset('start');
      resize();
      loop.paused = was;
      return out;
    },
    internals: pg,
  };
  window.__bear = api;
}
