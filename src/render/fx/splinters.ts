// Splinters (docs/LOOK.md §6): fresh wood knocked off the raft, a few for a knock and more for a cell breaking off.
// They tumble through the air, land on the water and float off on the current, or come to rest on a bank, and go
// after some seconds. A small pool, simulated on the CPU on game time (the hit-stop and a pause keep them still) and
// drawn as one instanced mesh of slim boxes, pale as wood just split; the oldest makes way when it is full. Seeded,
// so a shot repeats.
import {
  BoxGeometry, Color, DynamicDrawUsage, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3,
} from 'three';
import { emptySample, type RiverField } from '../../sim/river/field.ts';
import { GRAVITY } from '../../sim/rules/world.ts';

/**
 * How splinters fly and float. m: their length and thickness; s: how long one lasts, and the last part of that in
 * which it shrinks away; per s: how fast the air and the water slow one, and how quickly the current takes it.
 */
export const SPLINTER = {
  length: [0.14, 0.32], thick: [0.028, 0.05],
  life: [7, 11], fade: 0.8,
  air: 0.3, spin: [6, 16], water: 1.4, current: 0.8,
  /** Fresh wood, and the bark side of a log (linear RGB): one splinter in `bark` is dark. */
  fresh: [0.85, 0.62, 0.33], barkColor: [0.3, 0.19, 0.1], bark: 0.15,
} as const;

/** A seeded generator (mulberry32), as spray.ts: the splinters come out the same way every run of a shot. */
function generator(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const AIR = 0;
const AFLOAT = 1;
const AGROUND = 2;

const q = new Quaternion();
const q2 = new Quaternion();
const axis = new Vector3();
const pos = new Vector3();
const size = new Vector3();
const matrix = new Matrix4();
const color = new Color();

export class Splinters {
  readonly mesh: InstancedMesh;
  private readonly max: number;
  private readonly random: () => number;
  private readonly river: RiverField;
  private readonly sample = emptySample();
  // Per splinter: position, velocity, orientation, spin (axis × rad/s), length and thickness, age, life, state, and the
  // river segment it was last found in (a hint for the next look-up).
  private readonly p: Float32Array;
  private readonly v: Float32Array;
  private readonly rot: Float32Array;
  private readonly w: Float32Array;
  private readonly dims: Float32Array;
  private readonly age: Float32Array;
  private readonly life: Float32Array;
  private readonly state: Uint8Array;
  private readonly segment: Int32Array;
  /** Live splinters fill slots 0..count-1, oldest first. */
  private count = 0;

  constructor(river: RiverField, max: number, seed = 1) {
    this.river = river;
    this.max = max;
    this.random = generator(seed * 4099 + 31);
    this.p = new Float32Array(max * 3);
    this.v = new Float32Array(max * 3);
    this.rot = new Float32Array(max * 4);
    this.w = new Float32Array(max * 3);
    this.dims = new Float32Array(max * 2);
    this.age = new Float32Array(max);
    this.life = new Float32Array(max);
    this.state = new Uint8Array(max);
    this.segment = new Int32Array(max).fill(-1);
    const material = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
    material.name = 'Splinters';
    this.mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), material, max);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    // Every slot gets a colour now, so the instance colour buffer exists from the first draw.
    for (let i = 0; i < max; i++) this.mesh.setColorAt(i, color.setRGB(1, 1, 1));
  }

  /** Live splinters, for the debug overlay. */
  get live(): number {
    return this.count;
  }

  /**
   * Throws `n` splinters from (x, y, z): out along (dx, dz) (a unit vector, or 0 0 for every way) at about `speed`
   * m/s and up at `up`, carried at (vx, vz) with what they broke off, `age` s ago. `barky` is the share that are bark.
   */
  burst(x: number, y: number, z: number, n: number, dx: number, dz: number, speed: number, up: number, vx: number, vz: number,
    age: number, barky: number = SPLINTER.bark): void {
    const r = this.random, S = SPLINTER;
    for (let k = 0; k < n; k++) {
      if (this.count >= this.max) this.drop(0);
      const i = this.count++;
      const a = r() * Math.PI * 2;
      // A fan about the way out, or any way when there is none.
      const out = dx || dz ? Math.atan2(dz, dx) + (r() - 0.5) * 1.8 : a;
      const s = speed * (0.5 + r() * 0.8);
      const o = i * 3;
      this.p[o] = x + (r() - 0.5) * 0.3;
      this.p[o + 1] = y + r() * 0.1;
      this.p[o + 2] = z + (r() - 0.5) * 0.3;
      this.v[o] = vx + Math.cos(out) * s;
      this.v[o + 1] = up * (0.6 + r() * 0.8);
      this.v[o + 2] = vz + Math.sin(out) * s;
      q.setFromAxisAngle(axis.set(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), r() * Math.PI * 2);
      q.toArray(this.rot, i * 4);
      axis.set(r() - 0.5, r() - 0.5, r() - 0.5).normalize().multiplyScalar(S.spin[0] + r() * (S.spin[1] - S.spin[0]));
      axis.toArray(this.w, o);
      this.dims[i * 2] = S.length[0] + r() * (S.length[1] - S.length[0]);
      this.dims[i * 2 + 1] = S.thick[0] + r() * (S.thick[1] - S.thick[0]);
      this.life[i] = S.life[0] + r() * (S.life[1] - S.life[0]);
      this.age[i] = 0;
      this.state[i] = AIR;
      this.segment[i] = -1;
      const c = r() < barky ? S.barkColor : S.fresh;
      const shade = 0.85 + r() * 0.3;
      this.mesh.setColorAt(i, color.setRGB(c[0] * shade, c[1] * shade, c[2] * shade));
      if (age > 0) this.advance(i, age);
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  /** Advances every splinter by `dt` s of game time. */
  step(dt: number): void {
    if (dt <= 0 || this.count === 0) return;
    let n = 0;
    for (let i = 0; i < this.count; i++) {
      this.advance(i, dt);
      if (this.age[i] >= this.life[i]) continue;
      if (n !== i) this.move(i, n);
      n++;
    }
    this.count = n;
  }

  /** Writes the live splinters' poses for the GPU. */
  update(): void {
    const S = SPLINTER;
    for (let i = 0; i < this.count; i++) {
      const left = this.life[i] - this.age[i];
      const k = left < S.fade ? Math.max(0.05, left / S.fade) : 1;
      pos.fromArray(this.p, i * 3);
      q.fromArray(this.rot, i * 4);
      const t = this.dims[i * 2 + 1] * k;
      size.set(this.dims[i * 2] * k, t, t * 0.7);
      this.mesh.setMatrixAt(i, matrix.compose(pos, q, size));
    }
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceMatrix.clearUpdateRanges();
    this.mesh.instanceMatrix.addUpdateRange(0, this.count * 16);
    this.mesh.visible = this.count > 0;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as MeshStandardMaterial).dispose();
    this.mesh.dispose();
  }

  private advance(i: number, dt: number): void {
    const S = SPLINTER, o = i * 3, p = this.p, v = this.v;
    this.age[i] += dt;
    const state = this.state[i];
    if (state === AGROUND) return;
    const sample = this.river.sample(p[o], p[o + 2], this.sample, this.segment[i]);
    this.segment[i] = sample.segment;
    const wet = sample.inChannel && sample.depth > 0;
    if (state === AIR) {
      v[o + 1] -= GRAVITY * dt;
      const drag = Math.exp(-S.air * dt);
      v[o] *= drag;
      v[o + 2] *= drag;
      p[o] += v[o] * dt;
      p[o + 1] += v[o + 1] * dt;
      p[o + 2] += v[o + 2] * dt;
      this.turn(i, dt);
      const floor = wet ? Math.max(sample.surfaceY, sample.groundY) : sample.groundY;
      if (p[o + 1] <= floor && v[o + 1] < 0) {
        p[o + 1] = floor;
        v[o + 1] = 0;
        this.state[i] = wet && sample.surfaceY >= sample.groundY ? AFLOAT : AGROUND;
        if (this.state[i] === AGROUND) v[o] = v[o + 2] = 0;
        this.lieFlat(i);
      }
      return;
    }
    // Afloat: the current takes it, it turns slowly, and it rides the surface.
    const take = 1 - Math.exp(-dt / S.current);
    v[o] += (sample.flowX - v[o]) * take;
    v[o + 2] += (sample.flowZ - v[o + 2]) * take;
    p[o] += v[o] * dt;
    p[o + 2] += v[o + 2] * dt;
    p[o + 1] = wet ? sample.surfaceY : sample.groundY;
    const calm = Math.exp(-S.water * dt);
    this.w[o] *= calm;
    this.w[o + 1] *= calm;
    this.w[o + 2] *= calm;
    // Only its turn about the vertical shows on the water: a slow drift round.
    q.fromArray(this.rot, i * 4);
    q2.setFromAxisAngle(axis.set(0, 1, 0), this.w[o + 1] * dt);
    q.premultiply(q2).toArray(this.rot, i * 4);
    if (!wet) {
      this.state[i] = AGROUND;
      v[o] = v[o + 2] = 0;
    }
  }

  /** Tumbles splinter i by its spin over `dt`. */
  private turn(i: number, dt: number): void {
    const o = i * 3;
    axis.fromArray(this.w, o);
    const rate = axis.length();
    if (rate < 1e-6) return;
    q.fromArray(this.rot, i * 4);
    q2.setFromAxisAngle(axis.divideScalar(rate), rate * dt);
    q.premultiply(q2).toArray(this.rot, i * 4);
  }

  /** Lays splinter i flat where it landed, keeping the way its length points across the ground, and slows its spin. */
  private lieFlat(i: number): void {
    q.fromArray(this.rot, i * 4);
    axis.set(1, 0, 0).applyQuaternion(q);
    const yaw = Math.atan2(-axis.z, axis.x);
    q.setFromAxisAngle(axis.set(0, 1, 0), yaw).toArray(this.rot, i * 4);
    const o = i * 3;
    this.w[o] = 0;
    this.w[o + 2] = 0;
    this.w[o + 1] *= 0.15;
  }

  /** Frees slot `i` (the oldest, when the pool is full) by moving the rest down. */
  private drop(i: number): void {
    for (let k = i + 1; k < this.count; k++) this.move(k, k - 1);
    this.count--;
  }

  private move(from: number, to: number): void {
    this.p.copyWithin(to * 3, from * 3, from * 3 + 3);
    this.v.copyWithin(to * 3, from * 3, from * 3 + 3);
    this.w.copyWithin(to * 3, from * 3, from * 3 + 3);
    this.rot.copyWithin(to * 4, from * 4, from * 4 + 4);
    this.dims.copyWithin(to * 2, from * 2, from * 2 + 2);
    this.age[to] = this.age[from];
    this.life[to] = this.life[from];
    this.state[to] = this.state[from];
    this.segment[to] = this.segment[from];
    const colors = this.mesh.instanceColor;
    if (colors) {
      const c = colors.array as Float32Array;
      c.copyWithin(to * 3, from * 3, from * 3 + 3);
      colors.needsUpdate = true;
    }
  }
}
