// Everything on screen, drawn from the sim's snapshots. The view reads the sim and never writes to it: each display
// frame it draws between the last two snapshots by the fraction of a tick that has passed (docs/ARCHITECTURE.md §8).
import {
  AgXToneMapping, type DataTexture, MathUtils, PCFShadowMap, Quaternion, Scene, SRGBColorSpace, Vector2, Vector3,
  WebGLRenderer,
} from 'three';
import { emptySample, type RiverField } from '../sim/river/field.ts';
import type { Snapshot } from '../sim/sim.ts';
import { CameraRig } from './camera.ts';
import { CargoView } from './cargo.ts';
import { isLookKey, LOOK, type LookKey } from './look.ts';
import { waterNormalTexture } from './noise.ts';
import { PropsView } from './props.ts';
import type { Quality } from './quality.ts';
import { RaftView } from './raft.ts';
import { SkyRig } from './sky.ts';
import { StandIn } from './standin.ts';
import { TerrainView } from './terrain.ts';
import { WaterView } from './water.ts';

export interface ViewMetrics {
  tier: string;
  gpu: string;
  fps: number;
  frameMs: { p50: number; p95: number; max: number };
  renderCpuMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  pixelRatio: number;
  width: number;
  height: number;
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
  private river: RiverField | null = null;
  private water: WaterView | null = null;
  private terrain: TerrainView | null = null;
  private props: PropsView | null = null;
  private readonly raft = new RaftView();
  private readonly cargo = new CargoView();
  private readonly standIn = new StandIn();
  private readonly ripples: DataTexture;
  private readonly frameTimes: number[] = [];
  private renderCpu = 0;
  private lastInfo = { calls: 0, triangles: 0 };
  private readonly p = new Vector3();
  private readonly q = new Quaternion();
  private readonly q2 = new Quaternion();
  private readonly target = new Vector3();
  private readonly feet = new Vector3();
  private readonly forward = new Vector3();
  private readonly size = new Vector2();
  private readonly sample = emptySample();

  constructor(canvas: HTMLCanvasElement, quality: Quality, gpu: string) {
    this.quality = quality;
    this.gpu = gpu;
    this.renderer = new WebGLRenderer({ canvas, antialias: quality.antialias, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality.maxPixelRatio));
    this.renderer.toneMapping = AgXToneMapping;
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.shadowMap.enabled = quality.shadowMapSize > 0;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.sky = new SkyRig(this.renderer, this.scene, quality.shadowMapSize);
    this.ripples = waterNormalTexture(quality.waterNormalSize);
    this.scene.add(this.raft.group, this.raft.loose, this.cargo.group, this.standIn.group);
    this.resize();
  }

  /** Builds the water, ground and props for a river; nothing happens if it is the river already shown. */
  setRiver(river: RiverField): void {
    if (river === this.river) return;
    this.clearRiver();
    this.river = river;
    this.water = new WaterView(river, this.sky.envCube.texture, this.ripples, this.quality.waterDetail);
    this.terrain = new TerrainView(river, this.quality.terrainStep);
    this.props = new PropsView(river, this.terrain.ground, this.quality.trees, this.quality.rocks);
    this.scene.add(this.water.group, this.terrain.group, this.props.group);
    this.rig.snap();
  }

  private clearRiver(): void {
    for (const part of [this.water, this.terrain, this.props]) {
      if (!part) continue;
      this.scene.remove(part.group);
      part.dispose();
    }
    this.water = this.terrain = this.props = null;
  }

  setTime(hours: number): void {
    this.sky.setTime(hours);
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

  /** Draws the world `alpha` of the way from `prev` to `next`. `time` is seconds of game time, for the water's motion. */
  render(prev: Snapshot, next: Snapshot, alpha: number, dt: number, time: number): void {
    const started = performance.now();
    const a = MathUtils.clamp(alpha, 0, 1);
    const pa = prev.raft.p, pb = next.raft.p;
    this.p.set(pa[0] + (pb[0] - pa[0]) * a, pa[1] + (pb[1] - pa[1]) * a, pa[2] + (pb[2] - pa[2]) * a);
    this.q.fromArray(prev.raft.q).slerp(this.q2.fromArray(next.raft.q), a);
    this.raft.setRaft(next.raft, next);
    this.raft.setLoose(prev.loose, next.loose, a);
    this.cargo.set(prev.cargo, next.cargo, a);
    this.raft.setTiller(prev.tiller, next.tiller, a, time);
    this.raft.group.position.copy(this.p);
    this.raft.group.quaternion.copy(this.q);
    this.raft.group.updateMatrixWorld();
    // The stand-in stands on the deck where the sim says, upright, facing its way on the raft.
    const ra = prev.rider, rb = next.rider;
    this.feet.set(ra.x + (rb.x - ra.x) * a, 0, ra.z + (rb.z - ra.z) * a);
    this.raft.group.localToWorld(this.feet);
    this.forward.set(0, 0, -1).applyQuaternion(this.q);
    let turn = rb.yaw - ra.yaw;
    if (turn > Math.PI) turn -= 2 * Math.PI;
    if (turn < -Math.PI) turn += 2 * Math.PI;
    this.standIn.place(this.feet, Math.atan2(-this.forward.x, -this.forward.z) + ra.yaw + turn * a);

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
    this.rig.update(this.target, yaw, dt, aspect);
    this.sky.follow(this.rig.focus, time);
    this.water?.update(time, this.sky.sunDir, this.sky.sunLight, this.sky.skyLight);
    this.renderer.toneMappingExposure = this.sky.exposure;
    this.renderer.render(this.scene, this.rig.camera);
    this.lastInfo = { calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles };
    this.renderCpu = performance.now() - started;
    if (dt > 0) {
      this.frameTimes.push(dt * 1000);
      if (this.frameTimes.length > 240) this.frameTimes.shift();
    }
  }

  resize(): void {
    const canvas = this.renderer.domElement;
    const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
    const size = this.renderer.getSize(this.size);
    if (size.x !== w || size.y !== h) this.renderer.setSize(w, h, false);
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
    };
  }

  dispose(): void {
    this.clearRiver();
    this.raft.dispose();
    this.cargo.dispose();
    this.standIn.dispose();
    this.sky.dispose();
    this.ripples.dispose();
    this.renderer.dispose();
  }
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
