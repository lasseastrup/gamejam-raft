// One source of truth (docs/LOOK.md §2): the water the player sees must be the water the sim floats the raft on. This
// draws the water's own meshes, with its own field texture, from straight above at sample points in the channel and
// reads back the surface height and flow the GPU has there, to compare with the sim's river field on the CPU.
import {
  DoubleSide, FloatType, Mesh, NearestFilter, NoBlending, OrthographicCamera, RGBAFormat, Scene, ShaderMaterial,
  type Texture, type WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { emptySample, type RiverField } from '../../sim/river/field.ts';

const vertexShader = /* glsl */ `
attribute vec3 aField;
varying vec3 vField;
varying float vHeight;
void main() {
  vField = aField;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vHeight = world.y;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const fragmentShader = /* glsl */ `
precision highp sampler2DArray;
uniform highp sampler2DArray uField;
varying vec3 vField;
varying float vHeight;
void main() {
  vec4 f = texture(uField, vField);
  gl_FragColor = vec4(vHeight, f.x, f.y, 1.0);
}
`;

export interface ParityPoint {
  x: number;
  z: number;
  cpu: { y: number; fx: number; fz: number };
  gpu: { y: number; fx: number; fz: number } | null;
}

export interface ParityResult {
  points: number;
  /** m. */
  maxHeightError: number;
  /** m/s. */
  maxFlowError: number;
  /** Points the GPU drew no water at. */
  missing: number;
  pass: boolean;
  worst: ParityPoint[];
}

/** m and m/s the two may differ by: the field is baked on a 0.5 m grid in half floats, and drawn on a 2 m mesh. */
export const PARITY_TOLERANCE = { height: 0.03, flow: 0.2 };

/** `count` points in the channel, spread evenly along it and across it: the same points every time. */
export function parityPoints(river: RiverField, count = 64): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  const golden = 0.6180339887;
  for (let i = 0; i < count; i++) {
    const s = 6 + (river.length - 12) * ((i + 0.5) / count);
    const across = ((i * golden) % 1) * 2 - 1;
    const c = river.centre(s);
    const d = across * river.halfWidth(s) * 0.8;
    out.push({ x: c.x - c.tz * d, z: c.z + c.tx * d });
  }
  return out;
}

export function checkParity(renderer: WebGLRenderer, river: RiverField, chunks: readonly Mesh[], field: Texture,
  count = 64): ParityResult {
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
  let maxH = 0, maxF = 0, missing = 0;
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
    const cpu = { y: sample.surfaceY, fx: sample.flowX, fz: sample.flowZ };
    const gpu = pixel[3] > 0.5 ? { y: pixel[0], fx: pixel[1], fz: pixel[2] } : null;
    if (!gpu) missing++;
    else {
      maxH = Math.max(maxH, Math.abs(gpu.y - cpu.y));
      maxF = Math.max(maxF, Math.hypot(gpu.fx - cpu.fx, gpu.fz - cpu.fz));
    }
    points.push({ x: p.x, z: p.z, cpu, gpu });
  }
  renderer.setRenderTarget(previous);
  renderer.setClearColor(0x000000, 1);
  target.dispose();
  material.dispose();
  const err = (q: ParityPoint) => (q.gpu ? Math.abs(q.gpu.y - q.cpu.y) / PARITY_TOLERANCE.height + Math.hypot(q.gpu.fx - q.cpu.fx, q.gpu.fz - q.cpu.fz) / PARITY_TOLERANCE.flow : 99);
  const worst = [...points].sort((a, b) => err(b) - err(a)).slice(0, 3);
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return {
    points: points.length,
    maxHeightError: round(maxH),
    maxFlowError: round(maxF),
    missing,
    pass: missing === 0 && maxH <= PARITY_TOLERANCE.height && maxF <= PARITY_TOLERANCE.flow,
    worst,
  };
}
