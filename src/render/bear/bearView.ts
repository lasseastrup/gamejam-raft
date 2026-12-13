// The animated bear for a scene (docs/BEAR.md §5): give it the sim's bear at two ticks and it draws the bear between
// them. three.js only, no DOM; it reads the snapshots and never writes to the sim.
//
//   const bear = await BearView.load('./models/bear.glb');   // dev pages: '../models/bear.glb'
//   scene.add(bear.object);
//   each tick (optional, so no event is missed when a frame runs several ticks):  bear.noteTick(sim.snapshot().bear);
//   each frame:  bear.update(prev.bear, next.bear, alpha, dt, groundMatrix);
//   bear.dispose();  BearView.disposeShared() when no bear is left.
//
// The object tree: object (the feet, turned to the facing) > body (lean, bank, the float, the squash, all about the
// feet) > model (the glTF scene, turned by pi: the model faces +z, the sim's yaw 0 faces -z).
import { type Bone, type BufferGeometry, type Color, Euler, Group, Matrix4, type Object3D, type Quaternion, SkinnedMesh, Vector3 } from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { DT } from '../../sim/core/time.ts';
import { BearAnimator, type BearFrame } from './animator.ts';
import { bearMaterial, type BearMaterial } from './material.ts';
import { type BearBone, type BearModel, bonesOf, HELMET_DEFAULT, loadBear } from './model.ts';
import { ClipBank } from './pose.ts';
import type { BearEvent, BearSnap } from './snapshot.ts';
import { BEAR_LOOK } from './tuning.ts';

const shared = new Map<string, Promise<BearModel>>();

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export class BearView {
  /** Add this to the scene. */
  readonly object = new Group();
  readonly animator: BearAnimator;
  /** The ground's height under a world point, for the foot IK (null: no ground there). Without it the feet stay
   * where the clips put them. */
  groundAt: ((x: number, z: number) => number | null) | null = null;
  /** The tiller's two grips in the world, for the paws, when the snapshot does not carry them: the scene that draws
   * the oar fills `out` and returns true. */
  gripsAt: ((out: { L: Vector3; R: Vector3 }) => boolean) | null = null;
  /** Where the bear looks (a throw's target, the next hazard, a package flying past), or null. */
  look: Vector3 | null = null;
  private readonly body = new Group();
  private readonly model: Group;
  private readonly mesh: SkinnedMesh;
  private readonly material: BearMaterial;
  private readonly bones: Record<BearBone, Bone>;
  private pending: BearEvent[] = [];
  private seenTick = -1;
  private shownSpeed = 0;
  private readonly feet = new Vector3();
  private readonly forward = new Vector3();
  private readonly v = new Vector3();
  private readonly euler = new Euler();

  /**
   * Loads the bear once per url (later views share it) and makes a view of it: its helmet in `tint`, and its fur
   * scaled by `fur` (another bear: the rival courier, the trader, the toll keeper).
   */
  static async load(url: string, tint?: Color, fur?: Color): Promise<BearView> {
    let model = shared.get(url);
    if (!model) {
      model = loadBear(url);
      shared.set(url, model);
    }
    return new BearView(await model, tint, fur);
  }

  /** Frees the loaded models' geometry, once no view is left. */
  static async disposeShared(): Promise<void> {
    for (const model of shared.values()) (await model).mesh.geometry.dispose();
    shared.clear();
  }

  constructor(source: BearModel, tint?: Color, fur?: Color) {
    this.model = cloneSkinned(source.scene) as Group;
    this.model.rotation.y = Math.PI;
    let mesh: SkinnedMesh | undefined;
    this.model.traverse((o) => {
      if (o instanceof SkinnedMesh) mesh = o;
    });
    this.mesh = mesh!;
    this.material = bearMaterial(tint ?? HELMET_DEFAULT, fur);
    this.mesh.material = this.material;
    this.mesh.castShadow = true;
    // The clips move the body far from the bind pose's bounds (a climb rises 1.5 m): never cull it.
    this.mesh.frustumCulled = false;
    this.object.name = 'bear';
    this.object.add(this.body);
    this.body.add(this.model);
    this.bones = bonesOf(this.model);
    this.animator = new BearAnimator(this.model, this.bones, new ClipBank(this.bones, source.clips));
  }

  /** The helmet's colour. */
  setTint(color: Color): void {
    this.material.tint.copy(color);
  }

  /**
   * Puts `hat` on the bear's head (another bear's straw hat or cap, over the helmet): it rides the head bone. Build it
   * in metres standing on the helmet's rim, its axis through the helmet's crown, +y up and +z the way the bear faces.
   */
  wear(hat: Object3D): void {
    hat.matrixAutoUpdate = false;
    hat.matrix.copy(hatFrame(this.mesh));
    this.bones.Head.add(hat);
  }

  /** Call after every sim tick with that tick's bear, so a frame that ran several ticks misses none of their events.
   * Without it, update() takes the events of `next` alone. */
  noteTick(bear: BearSnap): void {
    if (bear.tick === this.seenTick) return;
    this.seenTick = bear.tick;
    for (const e of bear.events) this.pending.push(e);
  }

  /**
   * Draws the bear `alpha` of the way from `prev` to `next` (two consecutive ticks), `dt` real seconds after the last
   * frame. `ground` is the world matrix, at the same alpha, of the body the bear stands on (`next.groundBody`): when
   * both ticks stand on it, the bear is placed by its pose in that body's frame, so it rides a rocking raft without a
   * wobble of its own; otherwise by its world position.
   */
  update(prev: BearSnap, next: BearSnap, alpha: number, dt: number, ground?: Matrix4 | null): void {
    const a = Math.min(Math.max(alpha, 0), 1);
    this.noteTick(next);
    const events = this.pending;
    this.pending = [];
    let yaw: number;
    if (ground && next.groundBody >= 0 && prev.groundBody === next.groundBody) {
      this.feet.set(prev.lx + (next.lx - prev.lx) * a, prev.ly + (next.ly - prev.ly) * a, prev.lz + (next.lz - prev.lz) * a);
      this.feet.applyMatrix4(ground);
      // The body's own facing on the ground, with the sim's yaw convention (0 faces -z).
      this.forward.set(0, 0, -1).transformDirection(ground);
      yaw = Math.atan2(-this.forward.x, -this.forward.z) + prev.lyaw + wrap(next.lyaw - prev.lyaw) * a;
    } else {
      this.feet.set(prev.x + (next.x - prev.x) * a, prev.y + (next.y - prev.y) * a, prev.z + (next.z - prev.z) * a);
      yaw = prev.yaw + wrap(next.yaw - prev.yaw) * a;
    }
    this.forward.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    const vx = prev.vx + (next.vx - prev.vx) * a;
    const vy = prev.vy + (next.vy - prev.vy) * a;
    const vz = prev.vz + (next.vz - prev.vz) * a;
    const speed = Math.hypot(vx, vz);
    // The shown speed follows the real one: at once from standing, smoothed by speedSmooth at full speed; slowing, a
    // few times faster, or a stop runs on in place for a stride after the bear has halted.
    const slowing = speed < this.shownSpeed ? BEAR_LOOK.stopSmooth : 1;
    const tau = BEAR_LOOK.speedSmooth * slowing * Math.min(1, this.shownSpeed / BEAR_LOOK.runSpeed);
    this.shownSpeed = tau <= 1e-3 || dt <= 0 ? (dt > 0 ? speed : this.shownSpeed) : this.shownSpeed + (speed - this.shownSpeed) * (1 - Math.exp(-dt / tau));
    const k = speed > 1e-4 ? this.shownSpeed / speed : 0;
    const frame: BearFrame = {
      dt,
      snap: next,
      stateTime: Math.max(0, next.stateTime - (1 - a) * DT),
      speed: this.shownSpeed,
      forwardSpeed: (vx * this.forward.x + vz * this.forward.z) * k,
      sideSpeed: (vx * -this.forward.z + vz * this.forward.x) * k,
      vy,
      yawRate: wrap(next.yaw - prev.yaw) / DT,
      events,
    };
    this.object.position.copy(this.feet);
    this.object.rotation.set(0, yaw, 0);
    this.animator.update(frame);
    const shape = this.animator.shape;
    this.body.position.set(0, shape.rise, 0);
    this.body.rotation.set(-shape.lean, 0, -shape.bank);
    this.body.scale.set(1, 1, 1);
    this.object.updateMatrixWorld(true);
    this.animator.solve(frame, { groundAt: this.groundAt, feet: this.feet, forward: this.forward, look: this.look, gripsAt: this.gripsAt });
    // The squash last, about the feet: the IK above works in unscaled space.
    const s = shape.squash;
    this.body.scale.set(1 / Math.sqrt(s), s, 1 / Math.sqrt(s));
    this.object.updateMatrixWorld(true);
  }

  /** The animation viewer: one clip at `time` s, standing at `at` facing `yaw`, nothing layered on it. */
  showClip(name: string, time: number, at: Vector3, yaw: number, loop = true): void {
    this.object.position.copy(at);
    this.object.rotation.set(0, yaw, 0);
    this.body.position.set(0, 0, 0);
    this.body.rotation.set(0, 0, 0);
    this.body.scale.set(1, 1, 1);
    this.animator.showClip(name, time, loop);
    this.object.updateMatrixWorld(true);
  }

  /** A bone's world position (a paw for a held package, the head for a camera). */
  bonePosition(name: BearBone, out = new Vector3()): Vector3 {
    return this.bones[name].getWorldPosition(out);
  }

  /** Between the paws. */
  carryPoint(out = new Vector3()): Vector3 {
    this.bones.Hand_L.getWorldPosition(out);
    return out.add(this.bones.Hand_R.getWorldPosition(this.v)).multiplyScalar(0.5);
  }

  /** Where to draw a carried package (call after update): on the paws, a little up so it rests on them, square to the
   * bear; or, in the low carry, in the right paw against the hip, stood on its edge (lying flat, it reads as a belt). */
  carryPlace(carry: BearSnap['carry'], pos: Vector3, quat: Quaternion): void {
    const yaw = this.object.rotation.y;
    if (carry === 'low' || carry === 'light') {
      this.bones.Hand_R.getWorldPosition(pos);
      pos.addScaledVector(this.v.set(Math.cos(yaw), 0, -Math.sin(yaw)), 0.07).y -= 0.04;
      quat.setFromEuler(this.euler.set(0, yaw, Math.PI / 2, 'YXZ'));
    } else {
      this.carryPoint(pos).y += carry === 'high' ? 0.12 : 0.04;
      quat.setFromEuler(this.euler.set(0, yaw, 0, 'YXZ'));
    }
  }

  /** What is playing, for a readout. */
  describe(): string {
    return this.animator.describe();
  }

  dispose(): void {
    this.object.removeFromParent();
    this.material.dispose();
    this.mesh.skeleton.dispose();
  }
}

const hatFrames = new WeakMap<BufferGeometry, Matrix4>();

/**
 * Where a hat sits in the head bone's frame, found from the helmet's shell (vertex alpha 0) in the bind pose, so it
 * follows the model: the shell's rim height, and the middle of its upper half (the visor juts forward lower down).
 * The rig's bones carry no scale (bear.glb's quantising scale is in the inverse bind matrices), so it is in metres.
 */
function hatFrame(mesh: SkinnedMesh): Matrix4 {
  const known = hatFrames.get(mesh.geometry);
  if (known) return known;
  const skeleton = mesh.skeleton;
  const head = skeleton.bones.findIndex((b) => b.name === 'Head');
  const toHead = new Matrix4().multiplyMatrices(skeleton.boneInverses[head], mesh.bindMatrix);
  const pos = mesh.geometry.getAttribute('position');
  const color = mesh.geometry.getAttribute('color');
  const p = new Vector3();
  let low = Infinity, high = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    if (color.getW(i) >= 0.5) continue;
    p.fromBufferAttribute(pos, i).applyMatrix4(mesh.bindMatrix);
    low = Math.min(low, p.y);
    high = Math.max(high, p.y);
  }
  const min = new Vector3(Infinity, 0, Infinity), max = new Vector3(-Infinity, 0, -Infinity);
  for (let i = 0; i < pos.count; i++) {
    if (color.getW(i) >= 0.5) continue;
    p.fromBufferAttribute(pos, i).applyMatrix4(mesh.bindMatrix);
    if (p.y < (low + high) / 2) continue;
    min.min(p);
    max.max(p);
  }
  const origin = new Vector3((min.x + max.x) / 2, low, (min.z + max.z) / 2).applyMatrix4(toHead);
  const up = new Vector3(0, 1, 0).transformDirection(toHead);
  const forward = new Vector3(0, 0, 1).transformDirection(toHead);
  const side = new Vector3().crossVectors(up, forward);
  const frame = new Matrix4().makeBasis(side, up, forward).setPosition(origin);
  hatFrames.set(mesh.geometry, frame);
  return frame;
}
