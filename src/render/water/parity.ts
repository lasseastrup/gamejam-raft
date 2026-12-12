// One source of truth (docs/LOOK.md §2): the water the player sees must be the water the sim floats the raft on. This
// draws the water's own meshes, with its own field texture, from straight above at sample points in the channel and
// reads back the surface height and flow the GPU has there, to compare with the sim's river field on the CPU.
import {
  DoubleSide, FloatType, Mesh, NearestFilter, NoBlending, OrthographicCamera, RGBAFormat, Scene, ShaderMaterial,
  type Texture, type WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { emptySample, type RiverField } from '../../sim/river/field.ts';
import { standingWave } from '../../sim/river/waves.ts';
import { STANDING_WAVE_GLSL } from './waveGlsl.ts';

const vertexShader = /* glsl */ `
attribute vec3 aField;
attribute vec4 aWave;
varying vec3 vField;
varying vec4 vWave;
varying float vMean;
void main() {
  vField = aField;
  vWave = aWave;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vMean = world.y;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

// The water material's own formula, evaluated where the point is rather than read off the mesh's vertices.
const fragmentShader = /* glsl */ `
precision highp sampler2DArray;
uniform highp sampler2DArray uField;
varying vec3 vField;
varying vec4 vWave;
varying float vMean;
${STANDING_WAVE_GLSL}
void main() {
  vec4 f = texture(uField, vField);
  float rise = vWave.x > 0.0 ? standingWave(vWave.x, vWave.y, clamp(vWave.z, -1.0, 1.0)) : 0.0;
  gl_FragColor = vec4(vMean + rise, f.x, f.y, rise);
}
`;

export interface ParityPoint {
  x: number;
  z: number;
  /** The surface, its flow, and the standing waves' rise above the mean surface. */
  cpu: { y: number; fx: number; fz: number; wave: number };
  gpu: { y: number; fx: number; fz: number; wave: number } | null;
  /** Its flow was not compared (see ParityResult.rough). */
  rough: boolean;
}

export interface ParityResult {
  points: number;
  /** Points on standing waves (where the GLSL twin of the wave formula is what is tested). */
  onWaves: number;
  /** m. */
  maxHeightError: number;
  /**
   * m: the shader's standing wave against the sim's own, from the wave's height, phase and place across the channel
   * as the sim has them there. (The sim's surface less the centreline's is not the wave alone: round a bend the mean
   * surface banks up against the outside. The whole surface is compared as the height.)
   */
  maxWaveError: number;
  /** m/s. */
  maxFlowError: number;
  /** Points the GPU drew no water at. */
  missing: number;
  /**
   * Points whose flow is not compared: the sim's flow bends there within a texel of the field texture more sharply
   * than the texture can hold (beside a boulder, at a waterfall's lip). Their height still is.
   */
  rough: number;
  pass: boolean;
  worst: ParityPoint[];
}

/** m and m/s the two may differ by: the field is baked on a 0.5 m grid in half floats, and drawn on a 2 m mesh. */
export const PARITY_TOLERANCE = { height: 0.03, wave: 0.005, flow: 0.2 };

/**
 * `count` points in the channel, spread evenly along it and across it, a quarter of them on standing waves if the
 * river has any: the same points every time. Points on a fork's island (dry land) move to the channel beside it.
 */
export function parityPoints(river: RiverField, count = 64): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  const golden = 0.6180339887;
  const sample = emptySample();
  const wavy: number[] = [];
  for (let s = 6; s < river.length - 6; s += 1) {
    const c = river.centre(s);
    if (river.sample(c.x, c.z, sample, sample.segment).waveAmp > 0.05) wavy.push(s);
  }
  const onWaves = wavy.length ? Math.floor(count / 4) : 0;
  for (let i = 0; i < count; i++) {
    const s = i < onWaves ? wavy[Math.floor(((i + 0.5) / onWaves) * wavy.length)] : 6 + (river.length - 12) * ((i - onWaves + 0.5) / (count - onWaves));
    const across = ((i * golden) % 1) * 2 - 1;
    const c = river.centre(s);
    let d = across * river.halfWidth(s) * 0.8;
    river.sample(c.x - c.tz * d, c.z + c.tx * d, sample, sample.segment);
    if (!sample.inChannel) {
      const isle = river.island(s, { d: 0, half: 0 });
      if (isle.half > 0) d = isle.d + Math.sign(d - isle.d || 1) * (isle.half + (river.halfWidth(s) - Math.abs(isle.d) - isle.half) * 0.3);
    }
    out.push({ x: c.x - c.tz * d, z: c.z + c.tx * d });
  }
  return out;
}

/** `texel`: m between the field texture's samples (the larger of along and across). */
export function checkParity(renderer: WebGLRenderer, river: RiverField, chunks: readonly Mesh[], field: Texture,
  texel: number, count = 64): ParityResult {
  const target = new WebGLRenderTarget(1, 1, { type: FloatType, format: RGBAFormat, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false });
  const material = new ShaderMaterial({
    vertexShader, fragmentShader, uniforms: { uField: { value: field } }, side: DoubleSide, blending: NoBlending,
    depthTest: false, depthWrite: false,
  });
  const scene = new Scene();
  for (const chunk of chunks) scene.add(new Mesh(chunk.geometry, material));
  const camera = new OrthographicCamera(-0.01, 0.01, 0.01, -0.01, 1, 2000);
  camera.up.set(0, 0, -1);
  const pixel = new Float32Array(4);
  const sample = emptySample();
  const points: ParityPoint[] = [];
  let maxH = 0, maxF = 0, maxW = 0, missing = 0, onWaves = 0, rough = 0;
  const a = emptySample(), b = emptySample();
  /**
   * Whether the sim's flow is close to linear across a texel around (x, z): the texture's bilinear filter draws a
   * steady gradient exactly, but not a bend in it sharper than the tolerance within the texel.
   */
  const smooth = (x: number, z: number, fx: number, fz: number) => {
    const h = texel;
    for (const [ox, oz] of [[h, 0], [0, h], [h, h], [h, -h]]) {
      river.sample(x + ox, z + oz, a, sample.segment);
      river.sample(x - ox, z - oz, b, sample.segment);
      // Measured a whole texel out, this is about four times the filter's own error midway between two samples.
      if (Math.hypot((a.flowX + b.flowX) / 2 - fx, (a.flowZ + b.flowZ) / 2 - fz) > PARITY_TOLERANCE.flow) return false;
    }
    return true;
  };
  const previous = renderer.getRenderTarget();
  for (const p of parityPoints(river, count)) {
    river.sample(p.x, p.z, sample, sample.segment);
    camera.position.set(p.x, sample.surfaceY + 500, p.z);
    camera.lookAt(p.x, sample.surfaceY, p.z);
    camera.updateMatrixWorld();
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, 1, 1, pixel);
    const u = Math.max(-1, Math.min(1, sample.d / Math.max(0.1, sample.halfWidth)));
    const wave = sample.inChannel && sample.waveAmp > 0 ? standingWave(sample.waveAmp, sample.wavePhase, u) : 0;
    if (sample.waveAmp > 0.05) onWaves++;
    const cpu = { y: sample.surfaceY, fx: sample.flowX, fz: sample.flowZ, wave };
    // Alpha holds the wave, and the clear is NaN-free zero: a point with no water reads back all zeros.
    const drawn = pixel[0] !== 0 || pixel[1] !== 0 || pixel[2] !== 0;
    const gpu = drawn ? { y: pixel[0], fx: pixel[1], fz: pixel[2], wave: pixel[3] } : null;
    const even = smooth(p.x, p.z, cpu.fx, cpu.fz);
    if (!even) rough++;
    if (!gpu) missing++;
    else {
      maxH = Math.max(maxH, Math.abs(gpu.y - cpu.y));
      if (even) maxF = Math.max(maxF, Math.hypot(gpu.fx - cpu.fx, gpu.fz - cpu.fz));
      maxW = Math.max(maxW, Math.abs(gpu.wave - cpu.wave));
    }
    points.push({ x: p.x, z: p.z, cpu, gpu, rough: !even });
  }
  renderer.setRenderTarget(previous);
  renderer.setClearColor(0x000000, 1);
  target.dispose();
  material.dispose();
  const err = (q: ParityPoint) => (q.gpu ? Math.abs(q.gpu.y - q.cpu.y) / PARITY_TOLERANCE.height + (q.rough ? 0 : Math.hypot(q.gpu.fx - q.cpu.fx, q.gpu.fz - q.cpu.fz) / PARITY_TOLERANCE.flow) : 99);
  const worst = [...points].sort((a, b) => err(b) - err(a)).slice(0, 3);
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return {
    points: points.length,
    onWaves,
    maxHeightError: round(maxH),
    maxWaveError: round(maxW),
    maxFlowError: round(maxF),
    missing,
    rough,
    pass: missing === 0 && maxH <= PARITY_TOLERANCE.height && maxW <= PARITY_TOLERANCE.wave && maxF <= PARITY_TOLERANCE.flow,
    worst,
  };
}
