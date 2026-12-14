// Everything on screen, drawn from the sim's snapshots. The view reads the sim and never writes to it: each display
// frame it draws between the last two snapshots by the fraction of a tick that has passed (docs/ARCHITECTURE.md §8).
// The frame itself goes through the post pipeline (src/render/post/pipeline.ts): the world, then the water over a
// copy of it, then the air, bloom, tone mapping and the grade. The weather (src/render/weather) lays over all of it.
import {
  Color, LinearSRGBColorSpace, MathUtils, Matrix4, NoToneMapping, PCFShadowMap, Quaternion, Scene, Vector2, Vector3,
  WebGLRenderer,
} from 'three';
import type { Slot } from '../sim/raft/build.ts';
import { emptySample, type RiverField } from '../sim/river/field.ts';
import type { Snapshot } from '../sim/sim.ts';
import { BearView } from './bear/bearView.ts';
import { BiomeLooks } from './biomes.ts';
import { CameraRig } from './camera.ts';
import { CargoView } from './cargo.ts';
import { EncountersView } from './encounters/view.ts';
import { Impacts } from './fx/impacts.ts';
import { Splinters } from './fx/splinters.ts';
import { SprayView } from './fx/spray.ts';
import { Lanterns } from './lanterns.ts';
import { isLookKey, LOOK, type LookKey } from './look.ts';
import { Pipeline, type PostFrame } from './post/pipeline.ts';
import { PropsView } from './props.ts';
import type { Quality } from './quality.ts';
import { RaftView } from './raft.ts';
import { SINGLE_CASTERS, SINGLE_HALF, SkyRig } from './sky.ts';
import { TerrainView } from './terrain.ts';
import { WaterTextures, WaterView } from './water/index.ts';
import type { WaterDebug } from './water/material.ts';
import { checkParity, type ParityResult } from './water/parity.ts';
import { RippleSim } from './water/ripples.ts';
import { Wakes } from './water/wakes.ts';
import { WeatherView } from './weather/index.ts';

export interface ViewMetrics {
  tier: string;
  gpu: string;
  fps: number;
  frameMs: { p50: number; p95: number; max: number };
  renderCpuMs: number;
  /** Every pass of the last frame: shadows, world, water, post. */
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  pixelRatio: number;
  width: number;
  height: number;
  /** GPU ms per pass (running means), when timing is on (?debug=render) and the browser can time. */
  gpuMs: Record<string, number>;
  /** Whole frames' GPU time (with timing on) and the render's CPU time, per frame. */
  gpuFrameMs: { p50: number; p95: number };
  cpuFrameMs: { p50: number; p95: number };
}

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

export class View {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly rig = new CameraRig();
  readonly sky: SkyRig;
  readonly quality: Quality;
  readonly gpu: string;
  readonly pipeline: Pipeline;
  private river: RiverField | null = null;
  private water: WaterView | null = null;
  private terrain: TerrainView | null = null;
  private props: PropsView | null = null;
  private spray: SprayView | null = null;
  private splinters: Splinters | null = null;
  private impacts: Impacts | null = null;
  /** Keeps the water's colour, the air and the grade to the biome the camera is in. */
  private biomeLooks: BiomeLooks | null = null;
  private readonly raft = new RaftView();
  /** The lanterns' light at night (src/render/lanterns.ts). */
  private readonly lanterns: Lanterns;
  private readonly cargo = new CargoView();
  /** The otters, crates, toll booth, trader's raft and rival courier (src/render/encounters). */
  private readonly encounters: EncountersView;
  /** Rain, fog banks, wind and lightning, from the snapshots' weather. */
  private readonly weather: WeatherView;
  /** The rigged bear (src/render/bear), once its model has loaded. */
  private bear: BearView | null = null;
  /** Resolves once the bear is loaded and in the scene: pages wait for it before they call themselves ready. */
  readonly ready: Promise<void>;
  private disposed = false;
  private readonly groundMatrix = new Matrix4();
  private readonly groundP = new Vector3();
  private readonly groundQ = new Quaternion();
  private readonly groundQ2 = new Quaternion();
  private readonly unit = new Vector3(1, 1, 1);
  /** The bear stands on the raft this frame: its feet plant on the drawn deck. */
  private onDeck = false;
  private readonly deckUp = new Vector3();
  private readonly carryP = new Vector3();
  private readonly carryQ = new Quaternion();
  private readonly waterTextures: WaterTextures;
  private readonly ripples: RippleSim | null;
  private readonly wakes = new Wakes();
  private readonly blade = new Vector3();
  private lastTime = 0;
  private readonly cpuTimes: number[] = [];
  /** Where the camera was last frame: spray is warmed up where it jumps to. */
  private readonly lastEye = new Vector3(1e9, 0, 0);
  private waterDebug: WaterDebug = 'off';
  private readonly frameTimes: number[] = [];
  private renderCpu = 0;
  private lastInfo = { calls: 0, triangles: 0 };
  private readonly p = new Vector3();
  private readonly q = new Quaternion();
  private readonly q2 = new Quaternion();
  private readonly target = new Vector3();
  private readonly size = new Vector2();
  private readonly sample = emptySample();
  private readonly post: PostFrame;
  /**
   * Set by pages that move the camera themselves (the water lab's orbit controls, the shots): the view leaves the
   * camera where it is, keeps its aspect current, and lights and shadows this point instead of the raft.
   */
  freeFocus: Vector3 | null = null;
  /**
   * The build screen's ghost (src/ui/builder.ts), drawn in place of the one for the piece in the bear's paws: a slot
   * (`over` a built piece, for one to take off), null for none, or undefined for the bear's own from the snapshot.
   */
  buildGhost: { slot: Slot; over: boolean } | null | undefined = undefined;
  private readonly probe = new Vector3();
  private readonly probeEye = new Vector3();
  private readonly toRaft = new Matrix4();

  /** `bearModel` is the bear's glTF, relative to the page (dev pages: '../models/bear.glb'). */
  constructor(canvas: HTMLCanvasElement, quality: Quality, gpu: string, bearModel = './models/bear.glb') {
    this.quality = quality;
    this.gpu = gpu;
    // No MSAA: the pipeline draws into its own targets and anti-aliases at the end.
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality.maxPixelRatio));
    // The composite tone-maps and encodes; the renderer itself only ever draws linear light into targets.
    this.renderer.toneMapping = NoToneMapping;
    this.renderer.outputColorSpace = LinearSRGBColorSpace;
    this.renderer.shadowMap.enabled = quality.shadowMapSize > 0;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.pipeline = new Pipeline(this.renderer, quality);
    this.sky = new SkyRig(this.renderer, this.scene, quality);
    this.waterTextures = new WaterTextures(quality);
    this.ripples = quality.ripples > 0 ? new RippleSim(quality.ripples) : null;
    this.encounters = new EncountersView(bearModel, quality.tier === 'phone');
    this.weather = new WeatherView(quality);
    this.lanterns = new Lanterns(quality, this.raft.lanternGlass);
    this.scene.add(this.raft.group, this.raft.loose, this.cargo.group, this.encounters.group, this.weather.rain.mesh);
    this.ready = BearView.load(bearModel).then((bear) => {
      if (this.disposed) {
        bear.dispose();
        return;
      }
      // Its feet plant on the drawn deck as the raft rocks, and its paws on the drawn oar.
      bear.groundAt = (x, z) => this.deckAt(x, z);
      bear.gripsAt = (out) => this.raft.grips(out);
      this.bear = bear;
      this.scene.add(bear.object);
    });
    this.post = {
      exposure: 0.1, toneMap: 0, bloom: 0, bloomThreshold: 1, ao: 0, vignette: 0, fogColor: new Color(),
      sunColor: new Color(), sunDir: new Vector3(0, 1, 0), fogNear: 70, fogFar: 950, mist: 0, mistHeight: 9,
      mistBase: 0, sunGlow: 0, grade: { saturation: 1, contrast: 0, warmth: 0, shadowTint: 0 },
      fogBlobs: [], fogCount: 0, fogBankColor: new Color(), shadows: true,
    };
    this.resize();
  }

  /**
   * Builds the water, ground and props for a river, the whole of it at once; nothing happens if it is the river
   * already shown. Streaming chunks round the raft would start here (docs/ARCHITECTURE.md §6 says why not yet).
   */
  setRiver(river: RiverField): void {
    if (river === this.river) return;
    this.clearRiver();
    this.river = river;
    this.biomeLooks = new BiomeLooks(river);
    this.water = new WaterView(river, this.sky.envCube.texture, this.waterTextures, this.quality, this.ripples);
    this.water.setDebug(this.waterDebug);
    const q = this.quality;
    this.terrain = new TerrainView(river, {
      step: q.terrainStep, textureSize: q.tier === 'phone' ? 128 : 256, tile: q.terrainTile, bankRows: q.bankRows, far: q.terrainFar,
    });
    this.props = new PropsView(river, this.terrain.ground, { trees: q.trees, rocks: q.rocks, grass: q.grass, reach: q.propReach, lean: q.leanProps }, this.terrain.textures);
    this.rig.setWorld(river, this.terrain.ground);
    this.encounters.setRiver(river, this.terrain.ground);
    this.spray = new SprayView(river, this.quality.spray, this.quality.spray / 900, this.waterTextures.foam);
    this.splinters = new Splinters(river, this.quality.splinters);
    this.impacts = new Impacts(river, this.spray, this.splinters);
    this.scene.add(this.water.group, this.terrain.group, this.props.group, this.spray.mesh, this.splinters.mesh);
    this.lanterns.newRiver();
    this.rig.snap();
  }

  private clearRiver(): void {
    this.biomeLooks?.dispose();
    this.biomeLooks = null;
    for (const part of [this.water, this.terrain, this.props]) {
      if (!part) continue;
      this.scene.remove(part.group);
      part.dispose();
    }
    if (this.spray) {
      this.scene.remove(this.spray.mesh);
      this.spray.dispose();
    }
    if (this.splinters) {
      this.scene.remove(this.splinters.mesh);
      this.splinters.dispose();
    }
    this.water = this.terrain = this.props = this.spray = null;
    this.splinters = null;
    this.impacts = null;
    this.encounters.setRiver(null, null);
  }

  setTime(hours: number): void {
    this.sky.setTime(hours);
  }

  /** Moves the sun and its light without re-baking the sky (src/render/sky.ts): for every frame between bakes. */
  moveSun(hours: number): void {
    this.sky.moveSun(hours);
  }

  /** Changes one look number live (src/render/look.ts) and returns the new value. */
  tune(key: string, value: number): number {
    if (!isLookKey(key)) throw new Error(`unknown look key "${key}" (known: ${Object.keys(LOOK).join(', ')})`);
    if (!Number.isFinite(value)) throw new Error(`${key} needs a number`);
    LOOK[key as LookKey] = value;
    this.sky.setTime(this.sky.hours);
    return LOOK[key as LookKey];
  }

  /** Every look number as it is now. */
  look(): Record<string, number> {
    return { ...LOOK, hours: this.sky.hours };
  }

  /** Shows one of the water's debug views (flow, thickness, foam, ...; 'off' for the picture). */
  setWaterDebug(mode: WaterDebug): void {
    this.waterDebug = mode;
    this.water?.setDebug(mode);
  }

  /** The water parity check (src/render/water/parity.ts): the GPU's surface against the sim's, at 64 points. */
  parity(): ParityResult | null {
    if (!this.water || !this.river) return null;
    const bake = this.water.bake;
    return checkParity(this.renderer, this.river, this.water.chunks(), bake.texture, Math.max(bake.ds, (2 * bake.layout.halfSpan) / (bake.cols - 1)));
  }

  /** GPU timing per pass, for ?debug=render and the perf runs. */
  /** The rigged bear once its model has loaded: the bear playground's animation viewer and emotes reach it here. */
  get bearView(): BearView | null {
    return this.bear;
  }

  setTiming(on: boolean): void {
    this.pipeline.timer.enabled = on;
  }

  /** After each sim tick, with the snapshots before and after it: what the tick knocked, splashed and broke. */
  ticked(prev: Snapshot, next: Snapshot): void {
    this.impacts?.ticked(prev, next);
  }

  /**
   * Draws the world `alpha` of the way from `prev` to `next`. `time` is seconds of game time, for the water's motion;
   * `dt` the real seconds since the last frame, in which game time ran at `rate` of real time (0 in the page's
   * hit-stop, which holds the picture still: src/game/loop.ts).
   */
  render(prev: Snapshot, next: Snapshot, alpha: number, dt: number, time: number, rate = 1): void {
    const started = performance.now();
    const a = MathUtils.clamp(alpha, 0, 1);
    this.weather.read(prev, next, a);
    const pa = prev.raft.p, pb = next.raft.p;
    this.p.set(pa[0] + (pb[0] - pa[0]) * a, pa[1] + (pb[1] - pa[1]) * a, pa[2] + (pb[2] - pa[2]) * a);
    this.q.fromArray(prev.raft.q).slerp(this.q2.fromArray(next.raft.q), a);
    const build = this.buildGhost;
    if (build === undefined) this.raft.setRaft(next.raft, next);
    else this.raft.setRaft(next.raft, { ghost: build?.slot ?? null, slipway: next.slipway, blocks: next.blocks }, build?.over ? 'take' : 'place');
    this.raft.setLoose(prev.loose, next.loose, a);
    this.cargo.set(prev.cargo, next.cargo, a);
    this.cargo.setChickens(prev.chickens, next.chickens, a, time);
    this.raft.setTiller(prev.tiller, next.tiller, a, time);
    this.raft.group.position.copy(this.p);
    this.raft.group.quaternion.copy(this.q);
    this.raft.group.updateMatrixWorld();
    this.raft.setRig(prev.raft.fittings, next.raft.fittings, a, time, next.bear.station);
    this.lanterns.update(this.scene, next.raft.fittings, this.raft.group.matrixWorld, this.sky.solarDir.y);
    this.drawBear(prev, next, a, dt * rate);

    let dy = next.viewYaw - prev.viewYaw;
    if (dy > Math.PI) dy -= 2 * Math.PI;
    if (dy < -Math.PI) dy += 2 * Math.PI;
    const yaw = prev.viewYaw + dy * a;

    let surface = this.p.y;
    if (this.river) {
      this.river.sample(this.p.x, this.p.z, this.sample, this.sample.segment);
      surface = this.sample.surfaceY;
    }
    this.target.set(this.p.x, surface, this.p.z);
    const canvas = this.renderer.domElement;
    const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
    if (this.freeFocus) {
      const camera = this.rig.camera;
      if (camera.aspect !== aspect) {
        camera.aspect = aspect;
        camera.updateProjectionMatrix();
      }
      this.rig.focus.copy(this.freeFocus);
    } else {
      this.rig.still = rate === 0;
      this.rig.update(this.target, yaw, aspect, prev, next, a);
    }
    this.encounters.set(prev, next, a, dt, time, this.rig.camera.position);
    // The wakes step on game time, so a paused game holds them still and a sped-up one runs them faster.
    const gameDt = MathUtils.clamp(time - this.lastTime, 0, 0.1);
    // A frame after a jump of game time (a paused game stepped many ticks at once) gives the oar's blade no speed.
    const bladeDt = time - this.lastTime > 0.1 ? 0 : gameDt;
    this.lastTime = time;
    if (this.water && this.river) {
      const sources = this.wakes.collect(this.river, prev, next, a, this.p.x, this.p.z, this.raft.bladeWorld(this.blade), bladeDt);
      this.water.stepRipples(this.renderer, this.p.x, this.p.z, surface, gameDt, sources, this.weather.rainNow);
    }
    const eye = this.rig.camera.position;
    this.spray?.setWind(this.weather.wind.x, this.weather.wind.z);
    if (this.spray && eye.distanceTo(this.lastEye) > 40) this.spray.prewarm(eye.x, eye.z);
    this.lastEye.copy(eye);
    this.spray?.step(gameDt, eye.x, eye.z);
    this.splinters?.step(gameDt);
    // What the ticks since the last frame hit, set going as old as it is now.
    this.impacts?.spawn(next.tick, a);
    this.draw(time, surface);
    this.renderCpu = performance.now() - started;
    this.cpuTimes.push(this.renderCpu);
    if (this.cpuTimes.length > 240) this.cpuTimes.shift();
    if (dt > 0) {
      this.frameTimes.push(dt * 1000);
      if (this.frameTimes.length > 240) this.frameTimes.shift();
    }
  }

  /**
   * The bear between the two ticks: on what it stands on as that is drawn (so it rides the raft without a wobble of
   * its own), and what it carries in its paws.
   */
  private drawBear(prev: Snapshot, next: Snapshot, a: number, dt: number): void {
    const bear = this.bear;
    const b = next.bear;
    if (!bear) {
      this.raft.setCarried(null, 0, this.carryP, this.carryQ);
      return;
    }
    this.onDeck = b.groundBody === next.raft.handle;
    bear.update(prev.bear, b, a, dt, this.groundOf(prev, next, a));
    if (b.carriedPiece) {
      bear.carryPlace(b.carry, this.carryP, this.carryQ);
      this.raft.setCarried(b.carriedPiece.piece, b.carriedPiece.hp, this.carryP, this.carryQ);
    } else {
      this.raft.setCarried(null, 0, this.carryP, this.carryQ);
      if (b.carried >= 0) {
        bear.carryPlace(b.carry, this.carryP, this.carryQ);
        this.cargo.place(b.carried, this.carryP, this.carryQ);
      }
    }
  }

  /** The drawn world matrix of the body the bear stands on: the raft or a loose piece (null: fixed ground or none). */
  private groundOf(prev: Snapshot, next: Snapshot, a: number): Matrix4 | null {
    const handle = next.bear.groundBody;
    if (handle < 0) return null;
    if (handle === next.raft.handle) return this.raft.group.matrixWorld;
    const nb = next.loose.find((l) => l.handle === handle);
    if (!nb) return null;
    const pb = prev.loose.find((l) => l.id === nb.id) ?? nb;
    this.groundP.set(pb.p[0] + (nb.p[0] - pb.p[0]) * a, pb.p[1] + (nb.p[1] - pb.p[1]) * a, pb.p[2] + (nb.p[2] - pb.p[2]) * a);
    this.groundQ.fromArray(pb.q).slerp(this.groundQ2.fromArray(nb.q), a);
    return this.groundMatrix.compose(this.groundP, this.groundQ, this.unit);
  }

  /** The drawn deck's height under a world point, for the bear's feet while it stands on the raft; else null. */
  private deckAt(x: number, z: number): number | null {
    if (!this.onDeck) return null;
    // The deck's top is the raft frame's y = 0 plane.
    const m = this.raft.group.matrixWorld.elements;
    const up = this.deckUp.set(m[4], m[5], m[6]).normalize();
    if (up.y < 0.2) return null;
    return m[13] - (up.x * (x - m[12]) + up.z * (z - m[14])) / up.y;
  }

  /**
   * The point on the raft's deck (its frame's y = 0 plane: x to the right, z astern, m) under a point on the page, as
   * the last frame drew them; null where the line of sight misses the plane. The build screen drags pieces with it.
   */
  deckPoint(clientX: number, clientY: number): { x: number; z: number } | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    const camera = this.rig.camera;
    // Through the pointer from the eye, both in the raft's frame.
    this.toRaft.copy(this.raft.group.matrixWorld).invert();
    const eye = this.probeEye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(this.toRaft);
    const far = this.probe.set(((clientX - r.left) / r.width) * 2 - 1, 1 - ((clientY - r.top) / r.height) * 2, 0.5)
      .unproject(camera).applyMatrix4(this.toRaft);
    const dy = far.y - eye.y;
    if (Math.abs(dy) < 1e-9) return null;
    const k = -eye.y / dy;
    if (k <= 0) return null;
    return { x: eye.x + (far.x - eye.x) * k, z: eye.z + (far.z - eye.z) * k };
  }

  /** Where a point in the raft's frame shows on the page (client px), as the last frame drew it; null behind the eye. */
  deckScreen(x: number, z: number, y = 0): { x: number; y: number } | null {
    const v = this.probe.set(x, y, z).applyMatrix4(this.raft.group.matrixWorld).project(this.rig.camera);
    if (v.z > 1 || v.z < -1) return null;
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }

  /** One frame through the pipeline, from wherever the camera rig is. */
  draw(time: number, surface: number): void {
    const camera = this.rig.camera;
    camera.updateMatrixWorld();
    // A new biome's water, air and grade: the sky re-reads the look when they change.
    if (this.biomeLooks?.update(this.rig.focus)) this.sky.setTime(this.sky.hours);
    // The weather's sky: a new step of grey re-bakes the light; lightning only lights it.
    this.weather.lightSky(this.sky);
    this.sky.follow(this.rig.focus, time);
    const water = this.water;
    water?.update(time, this.sky);
    water?.setLamps(this.lanterns);
    const sway = this.weather.sway();
    this.props?.update(time, sway.strength, sway.x, sway.z);
    this.props?.setFade(this.freeFocus ? 0 : this.rig.fadeDistance);
    this.props?.setSight(this.freeFocus ? null : this.rig.sight);
    this.props?.cull(camera.position.x, camera.position.z);
    this.terrain?.lod(camera.position.x, camera.position.z);
    // The phone's one shadow map lies round the focus: only props near it can shade it.
    if (this.quality.shadows === 'single') this.props?.castNear(this.rig.focus.x, this.rig.focus.z, SINGLE_HALF * Math.SQRT2 + SINGLE_CASTERS);
    const post = this.post;
    post.exposure = this.sky.exposure;
    post.toneMap = LOOK.toneMap;
    post.bloom = LOOK.bloom;
    post.bloomThreshold = LOOK.bloomThreshold;
    post.ao = LOOK.ao;
    post.vignette = LOOK.vignette;
    post.fogColor.copy(this.sky.fogColor);
    post.sunColor.copy(this.sky.sunLight);
    post.sunDir.copy(this.sky.sunDir);
    post.fogNear = LOOK.fogNear;
    post.fogFar = LOOK.fogFar;
    post.mist = this.sky.mist;
    post.mistHeight = LOOK.mistHeight;
    post.mistBase = surface;
    post.sunGlow = LOOK.sunGlow;
    // At night the eye loses colour and leans blue (night.ts): the grade follows how far into the night it is.
    const night = this.sky.night;
    post.grade.saturation = LOOK.saturation * (1 + (LOOK.nightSaturation - 1) * night);
    post.grade.contrast = LOOK.contrast;
    post.grade.warmth = LOOK.warmth + LOOK.nightWarmth * night;
    post.grade.shadowTint = LOOK.shadowTint;
    this.weather.dress(camera, this.sky, this.river, this.rig.focus, post, this.size.y, time);
    post.shadows = this.sky.shadows > 0;
    const spray = this.spray, sky = this.sky;
    this.splinters?.update();
    this.pipeline.render(this.scene, camera, post, (copy, size) => {
      water?.setFrame(copy, size, camera);
      spray?.update(sky.sunDir, sky.sunLight, sky.skyLight, copy, size);
    });
    this.lastInfo = { calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles };
    // Counted from the end of one frame to the end of the next, not from the start of render: a sky bake asked for in
    // between (Game.frame moves the sky to the run's clock just before it renders) holds up this frame, so it counts.
    this.renderer.info.reset();
  }

  resize(): void {
    const canvas = this.renderer.domElement;
    const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
    const size = this.renderer.getSize(this.size);
    if (size.x !== w || size.y !== h) this.renderer.setSize(w, h, false);
    this.renderer.getDrawingBufferSize(this.size);
    this.pipeline.setSize(this.size.x, this.size.y);
  }

  metrics(): ViewMetrics {
    const sorted = [...this.frameTimes].sort((x, y) => x - y);
    const mean = this.frameTimes.reduce((s, t) => s + t, 0) / Math.max(1, this.frameTimes.length);
    const canvas = this.renderer.domElement;
    return {
      tier: this.quality.tier,
      gpu: this.gpu,
      fps: mean > 0 ? Math.round(1000 / mean) : 0,
      frameMs: { p50: round2(percentile(sorted, 0.5)), p95: round2(percentile(sorted, 0.95)), max: round2(sorted[sorted.length - 1] ?? 0) },
      renderCpuMs: round2(this.renderCpu),
      drawCalls: this.lastInfo.calls,
      triangles: this.lastInfo.triangles,
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
      pixelRatio: this.renderer.getPixelRatio(),
      width: canvas.width,
      height: canvas.height,
      gpuMs: this.pipeline.timer.results(),
      gpuFrameMs: spread(this.pipeline.timer.frames),
      cpuFrameMs: spread(this.cpuTimes),
    };
  }

  /** Forgets the frame times measured so far (the perf runs measure from a settled start). */
  resetMetrics(): void {
    this.frameTimes.length = 0;
    this.cpuTimes.length = 0;
    this.pipeline.timer.reset();
  }

  dispose(): void {
    this.clearRiver();
    this.raft.dispose();
    this.lanterns.dispose();
    this.cargo.dispose();
    this.encounters.dispose();
    this.weather.dispose();
    this.disposed = true;
    this.bear?.dispose();
    this.bear = null;
    this.sky.dispose();
    this.waterTextures.dispose();
    this.ripples?.dispose();
    this.pipeline.dispose();
    this.renderer.dispose();
  }
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/** The median and 95th percentile of some milliseconds. */
function spread(values: readonly number[]): { p50: number; p95: number } {
  const sorted = [...values].sort((x, y) => x - y);
  return { p50: round2(percentile(sorted, 0.5)), p95: round2(percentile(sorted, 0.95)) };
}
