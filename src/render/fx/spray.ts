// Spray and mist (docs/LOOK.md §2): droplets thrown up where water breaks (the foot of a waterfall, the crests of
// standing waves, boulders in fast water) and mist that rolls off a plunge pool; and the splashes and drips of what
// meets the water (fx/impacts.ts), as big as it met it. A small pool of particles, simulated on the CPU on game time
// (a paused game holds them still) and drawn as camera-facing quads in one instanced draw. Render-only, seeded per
// river, so a shot repeats.
import {
  Color, CustomBlending, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor,
  OneMinusSrcAlphaFactor, PlaneGeometry, ShaderMaterial, SrcAlphaFactor, type Texture, Vector2, Vector3, ZeroFactor,
} from 'three';
import { emptySample, type RiverField } from '../../sim/river/field.ts';
import { GRAVITY } from '../../sim/rules/world.ts';
import { LAYER_FX } from '../layers.ts';

const DROPLET = 0;
const MIST = 1;

interface Emitter {
  kind: 'foot' | 'waves' | 'rock';
  x: number;
  z: number;
  /** Downstream and across (right of downstream) unit vectors, and the half width to spread over. */
  tx: number;
  tz: number;
  half: number;
  /** The water's surface and velocity there. */
  y: number;
  fx: number;
  fz: number;
  /** Particles a second, on the high tier; the standing waves' height for 'waves'. */
  rate: number;
  amp: number;
  /** Fractional particles carried to the next frame. */
  owed: number;
}

/** A seeded generator (mulberry32): the particles must come out the same way every run of a shot. */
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

const vertexShader = /* glsl */ `
attribute vec4 aPos;
attribute vec4 aInfo;
varying vec2 vUv;
varying float vAlpha;
varying float vKind;
varying float vViewZ;
varying float vAbove;
varying float vSize;
void main() {
  vUv = position.xy + 0.5;
  vAlpha = aInfo.x;
  vKind = aInfo.y;
  vSize = aPos.w;
  // Face the camera: the quad's corners spread along the camera's right and up.
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  float c = cos(aInfo.z), s = sin(aInfo.z);
  vec2 corner = mat2(c, s, -s, c) * position.xy;
  vec3 world = aPos.xyz + (right * corner.x + up * corner.y) * aPos.w;
  vAbove = world.y - aInfo.w;
  vec4 mv = viewMatrix * vec4(world, 1.0);
  vViewZ = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

const fragmentShader = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunLight;
uniform vec3 uSkyLight;
uniform sampler2D uScene;
uniform vec2 uResolution;
uniform sampler2D uNoise;
varying vec2 vUv;
varying float vAlpha;
varying float vKind;
varying float vViewZ;
varying float vAbove;
varying float vSize;
#include <common>
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;
  float a;
  if (vKind > 0.5) {
    // Mist: a soft, lumpy puff.
    float n = texture2D(uNoise, vUv * 0.7 + vec2(vAlpha * 3.1, vSize * 0.37)).r;
    a = exp(-r2 * 3.0) * (0.55 + 0.9 * n);
  } else {
    // A droplet: a small bright bead.
    a = smoothstep(1.0, 0.2, r2);
  }
  a *= vAlpha;
  // Soft where it meets the water and anything solid, so no hard line shows where a quad passes through them.
  a *= smoothstep(0.0, 0.5 * vSize, vAbove);
  float scene = texture2D(uScene, gl_FragCoord.xy / uResolution).a;
  a *= smoothstep(0.0, max(vSize, 0.3), scene - vViewZ);
  if (a < 0.003) discard;
  // Lit by the sun and sky; spray glows when the sun is behind it (forward scattering, Henyey–Greenstein). The camera's
  // back axis stands in for the direction to the eye.
  float g = vKind > 0.5 ? 0.55 : 0.7;
  float cosT = dot(normalize(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2])), uSunDir);
  float hg = (1.0 - g * g) / pow(1.0 + g * g + 2.0 * g * cosT, 1.5) / (4.0 * PI);
  vec3 col = (uSunLight * max(uSunDir.y, 0.0) * (0.25 + hg * 4.0) + uSkyLight * 1.1) / PI * (vKind > 0.5 ? 0.85 : 1.0);
  gl_FragColor = vec4(col, a);
}
`;

export class SprayView {
  readonly mesh: Mesh;
  private readonly material: ShaderMaterial;
  private readonly geometry: InstancedBufferGeometry;
  private readonly max: number;
  private readonly scale: number;
  private readonly emitters: Emitter[] = [];
  /** A splash's droplets on this tier, as a share of the high tier's: a phone's smaller pool throws fewer. */
  private readonly splashShare: number;
  private readonly random: () => number;
  // Per particle: position, velocity, age and life, size and growth, kind, surface below, spin.
  private readonly p: Float32Array;
  private readonly v: Float32Array;
  private readonly age: Float32Array;
  private readonly life: Float32Array;
  private readonly size: Float32Array;
  private readonly grow: Float32Array;
  private readonly kind: Uint8Array;
  private readonly floor: Float32Array;
  private readonly spin: Float32Array;
  private count = 0;
  private readonly aPos: InstancedBufferAttribute;
  private readonly aInfo: InstancedBufferAttribute;
  private readonly river: RiverField;
  private readonly sample = emptySample();

  /** `max` particles at once; `scale` the share of the high tier's rates. */
  constructor(river: RiverField, max: number, scale: number, noise: Texture, seed = 1) {
    this.river = river;
    this.max = max;
    this.scale = scale;
    this.splashShare = Math.min(1, max / 450);
    this.random = generator(seed * 7919 + 17);
    this.p = new Float32Array(max * 3);
    this.v = new Float32Array(max * 3);
    this.age = new Float32Array(max);
    this.life = new Float32Array(max);
    this.size = new Float32Array(max);
    this.grow = new Float32Array(max);
    this.kind = new Uint8Array(max);
    this.floor = new Float32Array(max);
    this.spin = new Float32Array(max);
    this.geometry = new InstancedBufferGeometry();
    const quad = new PlaneGeometry(1, 1);
    this.geometry.index = quad.index;
    this.geometry.setAttribute('position', quad.getAttribute('position'));
    this.aPos = new InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(DynamicDrawUsage);
    this.aInfo = new InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(DynamicDrawUsage);
    this.geometry.setAttribute('aPos', this.aPos);
    this.geometry.setAttribute('aInfo', this.aInfo);
    this.geometry.instanceCount = 0;
    this.material = new ShaderMaterial({
      name: 'Spray',
      vertexShader,
      fragmentShader,
      uniforms: {
        uSunDir: { value: new Vector3(0, 1, 0) }, uSunLight: { value: new Color() }, uSkyLight: { value: new Color() },
        uScene: { value: null }, uResolution: { value: new Vector2(1, 1) }, uNoise: { value: noise },
      },
      transparent: true,
      depthWrite: false,
      // Colour over what is there; the target's alpha (it marks solid ground for the AO) stays as it was.
      blending: CustomBlending,
      blendSrc: SrcAlphaFactor,
      blendDst: OneMinusSrcAlphaFactor,
      blendSrcAlpha: ZeroFactor,
      blendDstAlpha: OneFactor,
    });
    this.mesh = new Mesh(this.geometry, this.material);
    this.mesh.layers.set(LAYER_FX);
    this.mesh.frustumCulled = false;
    this.buildEmitters();
  }

  private buildEmitters(): void {
    const river = this.river, q = this.sample;
    for (const f of river.falls) {
      // Where the curtain lands: speed × the fall's time out from the lip.
      const reach = f.speed * Math.sqrt((2 * f.drop) / GRAVITY);
      const x = f.x + f.tx * reach, z = f.z + f.tz * reach;
      river.sample(x + f.tx * 2, z + f.tz * 2, q, -1);
      this.emitters.push({
        kind: 'foot', x, z, tx: f.tx, tz: f.tz, half: f.halfWidth * 0.95, y: f.bottom, fx: q.flowX, fz: q.flowZ,
        rate: 90 * f.halfWidth / 9, amp: f.drop, owed: 0,
      });
    }
    // Standing waves throw spray off their crests: one emitter for every 4 m of wavy river.
    for (let s = 2; s < river.length - 2; s += 4) {
      const c = river.centre(s);
      river.sample(c.x, c.z, q, q.segment);
      if (q.waveAmp < 0.12) continue;
      this.emitters.push({
        kind: 'waves', x: c.x, z: c.z, tx: c.tx, tz: c.tz, half: river.halfWidth(s) * 0.75, y: c.y, fx: q.flowX,
        fz: q.flowZ, rate: 14 * q.waveAmp / 0.35, amp: q.waveAmp, owed: 0,
      });
    }
    // Boulders in fast water break it on their upstream side.
    for (const b of river.boulders) {
      river.sample(b.x, b.z, q, -1);
      const c = river.centre(q.s);
      river.sample(b.x - c.tx * (b.r + 1), b.z - c.tz * (b.r + 1), q, q.segment);
      const speed = Math.hypot(q.flowX, q.flowZ);
      if (speed < 2.2) continue;
      this.emitters.push({
        kind: 'rock', x: b.x - (c.tx * b.r) * 0.9, z: b.z - (c.tz * b.r) * 0.9, tx: c.tx, tz: c.tz, half: b.r * 0.8,
        y: q.surfaceY, fx: q.flowX, fz: q.flowZ, rate: 3 * speed * speed / 6, amp: speed, owed: 0,
      });
    }
  }

  /** Runs a few seconds at once around (cx, cz): after the camera jumps, the spray there is already in the air. */
  prewarm(cx: number, cz: number, seconds = 4): void {
    for (let t = 0; t < seconds; t += 1 / 30) this.step(1 / 30, cx, cz);
  }

  /** The wind (m/s in the world): spray and mist drift with it, droplets less than mist (setWind). */
  private windX = 0;
  private windZ = 0;

  /** The wind the spray drifts with, m/s in the world. */
  setWind(x: number, z: number): void {
    this.windX = x;
    this.windZ = z;
  }

  /** Advances the particles by `dt` s of game time, emitting near the camera at (cx, cz). */
  step(dt: number, cx: number, cz: number): void {
    if (dt <= 0) return;
    for (const e of this.emitters) {
      const dist = Math.hypot(e.x - cx, e.z - cz);
      if (dist > (e.kind === 'foot' ? 160 : 70)) {
        e.owed = 0;
        continue;
      }
      e.owed += e.rate * this.scale * dt;
      while (e.owed >= 1) {
        e.owed -= 1;
        this.emit(e);
      }
    }
    const p = this.p, v = this.v;
    // What drag slows each kind toward: the air, moving with the wind (a heavy droplet only part of the way).
    const dropX = this.windX * 0.6, dropZ = this.windZ * 0.6;
    const mistX = this.windX * 0.85, mistZ = this.windZ * 0.85;
    let n = 0;
    for (let i = 0; i < this.count; i++) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) continue;
      const k = i * 3;
      if (this.kind[i] === DROPLET) {
        v[k + 1] -= GRAVITY * dt;
        const drag = Math.exp(-dt * 0.8);
        v[k] = dropX + (v[k] - dropX) * drag; v[k + 2] = dropZ + (v[k + 2] - dropZ) * drag;
      } else {
        // Mist drifts with the river, rises a little and slows, and the wind carries it off.
        const drag = Math.exp(-dt * 0.35);
        v[k] = mistX + (v[k] - mistX) * drag; v[k + 1] = v[k + 1] * drag + 0.12 * dt; v[k + 2] = mistZ + (v[k + 2] - mistZ) * drag;
      }
      p[k] += v[k] * dt; p[k + 1] += v[k + 1] * dt; p[k + 2] += v[k + 2] * dt;
      this.size[i] += this.grow[i] * dt;
      if (this.kind[i] === DROPLET && p[k + 1] < this.floor[i] - 0.05) continue;
      if (n !== i) this.move(i, n);
      n++;
    }
    this.count = n;
  }

  private move(from: number, to: number): void {
    this.p.copyWithin(to * 3, from * 3, from * 3 + 3);
    this.v.copyWithin(to * 3, from * 3, from * 3 + 3);
    this.age[to] = this.age[from];
    this.life[to] = this.life[from];
    this.size[to] = this.size[from];
    this.grow[to] = this.grow[from];
    this.kind[to] = this.kind[from];
    this.floor[to] = this.floor[from];
    this.spin[to] = this.spin[from];
  }

  private emit(e: Emitter): void {
    if (this.count >= this.max) return;
    const r = this.random;
    const i = this.count++;
    const k = i * 3;
    const across = (r() * 2 - 1) * e.half;
    // Right of downstream is (-tz, tx).
    let x = e.x - e.tz * across, z = e.z + e.tx * across, y = e.y;
    const mist = e.kind === 'foot' ? r() < 0.4 : e.kind === 'waves' ? r() < 0.12 : r() < 0.15;
    if (e.kind === 'waves') {
      // Spread along the wave train, and only from where the water stands high (a crest).
      const along = (r() * 2 - 1) * 2;
      x += e.tx * along;
      z += e.tz * along;
      this.river.sample(x, z, this.sample, this.sample.segment);
      y = this.sample.surfaceY;
      const crest = (y - e.y) / Math.max(0.05, e.amp);
      if (crest < 0.45) {
        this.count--;
        return;
      }
    } else if (e.kind === 'foot') {
      const back = r() * 2.5;
      x += e.tx * back;
      z += e.tz * back;
    }
    this.p[k] = x; this.p[k + 2] = z;
    this.floor[i] = y;
    this.kind[i] = mist ? MIST : DROPLET;
    this.age[i] = 0;
    this.spin[i] = r() * Math.PI * 2;
    if (mist) {
      const big = e.kind === 'foot' ? 1 : 0.5;
      this.size[i] = (0.8 + r() * 1.2) * big;
      this.grow[i] = (0.5 + r() * 0.7) * big;
      this.life[i] = (2.5 + r() * 2.5) * (e.kind === 'foot' ? 1 : 0.6);
      this.p[k + 1] = y + this.size[i] * 0.35 + r() * 0.4;
      this.v[k] = e.fx * 0.8 + (r() - 0.5) * 0.8;
      this.v[k + 1] = 0.25 + r() * 0.5;
      this.v[k + 2] = e.fz * 0.8 + (r() - 0.5) * 0.8;
    } else {
      const power = e.kind === 'foot' ? 2.5 + r() * 3.5 : e.kind === 'waves' ? 1.2 + r() * 2.2 : 1.5 + e.amp * 0.5 * r();
      this.size[i] = 0.035 + r() * 0.05;
      this.grow[i] = 0;
      this.life[i] = 1.5;
      this.p[k + 1] = y + 0.05;
      const a = r() * Math.PI * 2;
      const spread = e.kind === 'foot' ? 0.6 : 0.35;
      this.v[k] = e.fx * 0.6 + Math.cos(a) * power * spread;
      this.v[k + 1] = power;
      this.v[k + 2] = e.fz * 0.6 + Math.sin(a) * power * spread;
      if (e.kind === 'rock') {
        // Thrown up and back off the rock's face.
        this.v[k] -= e.tx * power * 0.4;
        this.v[k + 2] -= e.tz * power * 0.4;
      }
    }
  }

  /**
   * A splash where something met the water at (x, y, z), y the surface: `n` droplets (on the high tier) thrown up at
   * about `power` m/s in a crown, carried at (vx, vz), and a few puffs of mist (`mist` of them), `age` s ago.
   */
  splash(x: number, y: number, z: number, n: number, power: number, vx: number, vz: number, mist: number, age: number): void {
    const r = this.random;
    const count = Math.max(1, Math.round(n * this.splashShare));
    for (let k = 0; k < count && this.count < this.max; k++) {
      const i = this.count++;
      const o = i * 3;
      const puff = r() < mist;
      const a = r() * Math.PI * 2;
      const out = 0.15 + r() * 0.25;
      this.p[o] = x + Math.cos(a) * out;
      this.p[o + 2] = z + Math.sin(a) * out;
      this.floor[i] = y;
      this.age[i] = 0;
      this.spin[i] = r() * Math.PI * 2;
      if (puff) {
        this.kind[i] = MIST;
        this.size[i] = 0.3 + r() * 0.4 + power * 0.06;
        this.grow[i] = 0.5 + r() * 0.5;
        this.life[i] = 0.9 + r() * 0.9;
        this.p[o + 1] = y + this.size[i] * 0.3;
        this.v[o] = vx * 0.8 + Math.cos(a) * 0.4;
        this.v[o + 1] = 0.3 + r() * 0.4;
        this.v[o + 2] = vz * 0.8 + Math.sin(a) * 0.4;
      } else {
        this.kind[i] = DROPLET;
        this.size[i] = 0.03 + r() * 0.05;
        this.grow[i] = 0;
        this.life[i] = 1.5;
        this.p[o + 1] = y + 0.03;
        const up = power * (0.6 + r() * 0.5), side = power * (0.15 + r() * 0.35);
        this.v[o] = vx * 0.8 + Math.cos(a) * side;
        this.v[o + 1] = up;
        this.v[o + 2] = vz * 0.8 + Math.sin(a) * side;
      }
      if (age > 0) this.age1(i, age);
    }
  }

  /** A drop falling from (x, y, z), anywhere within (sx, sz) of it, to the surface at `floor`, `age` s ago. */
  drip(x: number, y: number, z: number, sx: number, sz: number, floor: number, age: number): void {
    if (this.count >= this.max) return;
    const r = this.random;
    const i = this.count++;
    const o = i * 3;
    this.p[o] = x + (r() * 2 - 1) * sx;
    this.p[o + 1] = y;
    this.p[o + 2] = z + (r() * 2 - 1) * sz;
    this.v[o] = 0;
    this.v[o + 1] = -0.2 - r() * 0.3;
    this.v[o + 2] = 0;
    this.kind[i] = DROPLET;
    this.size[i] = 0.02 + r() * 0.018;
    this.grow[i] = 0;
    this.life[i] = 1.5;
    this.floor[i] = floor;
    this.age[i] = 0;
    this.spin[i] = 0;
    if (age > 0) this.age1(i, age);
  }

  /** Ages one particle just made by `t` s at once: it flew that long before the frame that draws it. */
  private age1(i: number, t: number): void {
    const o = i * 3;
    this.age[i] = t;
    this.p[o] += this.v[o] * t;
    this.p[o + 2] += this.v[o + 2] * t;
    if (this.kind[i] === DROPLET) {
      this.p[o + 1] += this.v[o + 1] * t - 0.5 * GRAVITY * t * t;
      this.v[o + 1] -= GRAVITY * t;
    } else {
      this.p[o + 1] += this.v[o + 1] * t;
      this.size[i] += this.grow[i] * t;
    }
  }

  /** Writes the particles for the GPU and sets the light and frame (the scene copy, for soft edges). */
  update(sunDir: Vector3, sunLight: Color, skyLight: Color, scene: Texture | null, resolution: Vector2): void {
    const pos = this.aPos.array as Float32Array, info = this.aInfo.array as Float32Array;
    for (let i = 0; i < this.count; i++) {
      const k = i * 3, o = i * 4;
      const t = this.age[i] / this.life[i];
      pos[o] = this.p[k]; pos[o + 1] = this.p[k + 1]; pos[o + 2] = this.p[k + 2];
      pos[o + 3] = this.size[i];
      // Mist fades in and out; droplets are there at once and gone at the end.
      info[o] = this.kind[i] === MIST ? Math.min(1, t * 5) * (1 - t) * (1 - t) * 0.5 : (1 - t * t) * 0.9;
      info[o + 1] = this.kind[i];
      info[o + 2] = this.spin[i] + this.age[i] * (this.kind[i] === MIST ? 0.2 : 0);
      info[o + 3] = this.floor[i];
    }
    this.geometry.instanceCount = this.count;
    this.aPos.needsUpdate = true;
    this.aInfo.needsUpdate = true;
    this.aPos.clearUpdateRanges();
    this.aPos.addUpdateRange(0, this.count * 4);
    this.aInfo.clearUpdateRanges();
    this.aInfo.addUpdateRange(0, this.count * 4);
    const u = this.material.uniforms;
    (u.uSunDir.value as Vector3).copy(sunDir);
    (u.uSunLight.value as Color).copy(sunLight);
    (u.uSkyLight.value as Color).copy(skyLight);
    u.uScene.value = scene;
    (u.uResolution.value as Vector2).copy(resolution);
    this.mesh.visible = this.count > 0;
  }

  /** Live particles, for the debug overlay. */
  get live(): number {
    return this.count;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
