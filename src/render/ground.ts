// The ground's surfaces (docs/LOOK.md §4): grass, earth, river gravel, sand and rock as tileable textures made at
// load from seeded noise (nothing downloaded, nothing to license), and the material that lays them on the terrain.
// Each vertex says how much of each it wants; the shader blends them by their heights, so gravel shows between
// tufts of grass and sand settles between pebbles instead of the two fading into a smear. Rock takes over on steep
// slopes, mapped from three sides so cliffs do not stretch. Near the water the ground darkens and turns glossy: the
// wet line.
import {
  type Color, DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, RepeatWrapping,
  RGBAFormat, SRGBColorSpace, UnsignedByteType,
} from 'three';
import { Rng } from '../sim/core/rng.ts';
import { valueNoise } from './noise.ts';
import { worley } from './water/textures.ts';
import { RAIN_WET, RAIN_WET_GLSL } from './weather/wet.ts';

/** The layers, in the texture array's order. Rock is the fifth, chosen by slope rather than by the vertex. */
export const GROUND_LAYERS = ['grass', 'earth', 'gravel', 'sand', 'rock'] as const;
/** m each layer's texture spans before it repeats. */
const TILE = [2.6, 2.2, 1.6, 2.4, 5.5];

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth01 = (x: number) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
const toByte = (x: number) => Math.round(clamp01(x) * 255);

/** Fractal value noise that tiles every `period` cells at the first octave. */
function tfbm(x: number, y: number, period: number, octaves: number, seed: number): number {
  let sum = 0, amp = 0.5, norm = 0, f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise(x * f, y * f, seed + o * 31, period * f) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

type Layer = (u: number, v: number, out: Float32Array) => void;

/** sRGB colour from 0–255 values, as 0–1. */
const rgb = (r: number, g: number, b: number) => [r / 255, g / 255, b / 255];

function grassLayer(size: number, rng: Rng): Layer {
  // Blades: short strokes in every direction, lighter and darker, painted into a field first.
  const blades = new Float32Array(size * size);
  const count = size * size * 0.9;
  for (let n = 0; n < count; n++) {
    const x0 = rng.range(0, size), y0 = rng.range(0, size);
    const a = rng.range(0, Math.PI * 2), len = rng.range(2, 7);
    const shade = rng.range(-1, 1);
    for (let t = 0; t < len; t++) {
      const x = Math.floor(x0 + Math.cos(a) * t) & (size - 1), y = Math.floor(y0 + Math.sin(a) * t) & (size - 1);
      blades[y * size + x] = blades[y * size + x] * 0.4 + shade * (0.6 + 0.4 * (t / len));
    }
  }
  const flowers = new Float32Array(size * size);
  for (let n = 0; n < size * 0.35; n++) {
    const x = rng.int(0, size), y = rng.int(0, size);
    flowers[y * size + x] = rng.next() < 0.6 ? 1 : 2;
  }
  const lush = rgb(78, 104, 38), dry = rgb(128, 124, 62), dark = rgb(42, 62, 24);
  return (u, v, out) => {
    const i = Math.floor(u * size), j = Math.floor(v * size);
    const b = blades[j * size + i];
    const patch = tfbm(u * 4, v * 4, 4, 3, 11);
    const dryness = clamp01((tfbm(u * 2, v * 2, 2, 2, 12) - 0.45) * 2.2);
    // The patches are gentle: within one tile they repeat with it, in rows across a meadow seen from afar. The
    // shader's world-space noise gives the grass its larger variety instead.
    for (let c = 0; c < 3; c++) {
      let col = lush[c] + (dry[c] - lush[c]) * dryness * 0.35;
      col = col + (dark[c] - col) * clamp01(0.55 - patch) * 0.45;
      out[c] = col * (1 + b * 0.22);
    }
    const f = flowers[j * size + i];
    if (f === 1) { out[0] = 0.92; out[1] = 0.9; out[2] = 0.8; }
    if (f === 2) { out[0] = 0.85; out[1] = 0.72; out[2] = 0.2; }
    out[3] = clamp01(0.55 + b * 0.35 + (patch - 0.5) * 0.4);
  };
}

function earthLayer(rng: Rng): Layer {
  const pts = Float32Array.from({ length: 24 * 24 * 2 }, () => rng.range(0.1, 0.9));
  const base = rgb(92, 72, 52), dark = rgb(58, 44, 32), pebble = rgb(120, 108, 92);
  return (u, v, out) => {
    const n = tfbm(u * 6, v * 6, 6, 4, 21);
    const [d1, d2] = worley(u * 24, v * 24, 24, pts);
    const stone = clamp01((0.32 - d1) * 6) * (tfbm(u * 3, v * 3, 3, 2, 22) > 0.5 ? 1 : 0.3);
    for (let c = 0; c < 3; c++) {
      const col = base[c] + (dark[c] - base[c]) * clamp01((0.5 - n) * 2);
      out[c] = col + (pebble[c] - col) * stone;
    }
    out[3] = clamp01(0.35 + (n - 0.5) * 0.5 + stone * 0.4 + (d2 - d1) * 0.1);
  };
}

function gravelLayer(rng: Rng): Layer {
  // Two sizes of pebbles, each its own colour, rounded, with sand between them.
  const big = 9, small = 23;
  const pb = Float32Array.from({ length: big * big * 2 }, () => rng.range(0.15, 0.85));
  const ps = Float32Array.from({ length: small * small * 2 }, () => rng.range(0.1, 0.9));
  const tints = [rgb(108, 104, 96), rgb(86, 80, 72), rgb(124, 116, 100), rgb(76, 78, 80), rgb(134, 126, 112), rgb(98, 86, 70)];
  const sand = rgb(104, 92, 74);
  const cellTint = (cx: number, cy: number, n: number) => tints[Math.floor(Math.abs(Math.sin(cx * 12.9898 + cy * 78.233 + n) * 43758.5453) % 1 * tints.length)];
  return (u, v, out) => {
    const [b1, b2, bx, by] = worleyCell(u * big, v * big, big, pb);
    const [s1, s2, sx, sy] = worleyCell(u * small, v * small, small, ps);
    const bigH = clamp01((b2 - b1) * 2.2);
    const smallH = clamp01((s2 - s1) * 2.4) * 0.8;
    const grain = tfbm(u * 32, v * 32, 32, 2, 31);
    let col: number[], h: number;
    if (bigH > 0.18 && bigH * 1.1 > smallH) {
      col = cellTint(bx, by, 1);
      h = 0.45 + bigH * 0.55;
    } else if (smallH > 0.15) {
      col = cellTint(sx, sy, 2);
      h = 0.3 + smallH * 0.45;
    } else {
      col = sand;
      h = 0.1 + grain * 0.15;
    }
    const shade = 0.75 + 0.25 * Math.max(bigH, smallH) + (grain - 0.5) * 0.15;
    for (let c = 0; c < 3; c++) out[c] = col[c] * shade;
    out[3] = h;
  };
}

function sandLayer(): Layer {
  const base = rgb(146, 132, 104), dark = rgb(116, 102, 80);
  return (u, v, out) => {
    const warp = tfbm(u * 3, v * 3, 3, 3, 41);
    const ripple = Math.sin((v * 14 + warp * 3) * Math.PI * 2) * 0.5 + 0.5;
    const grain = tfbm(u * 48, v * 48, 48, 2, 42);
    for (let c = 0; c < 3; c++) out[c] = (base[c] + (dark[c] - base[c]) * (ripple * 0.35 + (1 - warp) * 0.3)) * (0.9 + grain * 0.2);
    out[3] = clamp01(0.2 + ripple * 0.2 + grain * 0.1);
  };
}

function rockLayer(rng: Rng): Layer {
  // Layered rock: bands along the strata, broken by a few long fractures and blotched with lichen, not paving.
  const pts = Float32Array.from({ length: 4 * 4 * 2 }, () => rng.range(0.1, 0.9));
  const grey = rgb(116, 112, 104), dark = rgb(74, 72, 68), warm = rgb(132, 120, 102), lichen = rgb(146, 148, 112);
  return (u, v, out) => {
    const n = tfbm(u * 4, v * 4, 4, 5, 51);
    const warp = tfbm(u * 2, v * 2, 2, 3, 52);
    const band = Math.sin((v * 6 + warp * 1.6) * Math.PI * 2) * 0.5 + 0.5;
    const fine = Math.sin((v * 23 + warp * 4) * Math.PI * 2) * 0.5 + 0.5;
    const [d1, d2] = worley(u * 4, v * 4 * 0.5, 4, pts);
    // Only the few long boundaries between big cells crack, and only where the noise lets them.
    const crack = (1 - clamp01((d2 - d1) * 28)) * smooth01((tfbm(u * 3, v * 3, 3, 2, 54) - 0.45) * 4);
    const spots = clamp01((tfbm(u * 9, v * 9, 9, 3, 53) - 0.6) * 5);
    for (let c = 0; c < 3; c++) {
      let col = grey[c] + (warm[c] - grey[c]) * clamp01((n - 0.45) * 2);
      col = col * (0.8 + band * 0.25 + fine * 0.06);
      col = col + (dark[c] - col) * crack * 0.6;
      out[c] = col + (lichen[c] - col) * spots * 0.5;
    }
    out[3] = clamp01(0.45 + (n - 0.5) * 0.7 + band * 0.15 - crack * 0.35);
  };
}

/** Same as `worley`, also giving the nearest cell's coordinates (for a colour per pebble). */
function worleyCell(x: number, y: number, n: number, points: Float32Array): [number, number, number, number] {
  const ix = Math.floor(x), iy = Math.floor(y);
  let d1 = 9, d2 = 9, cx = 0, cy = 0;
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const gx = ix + ox, gy = iy + oy;
      const wx = ((gx % n) + n) % n, wy = ((gy % n) + n) % n;
      const px = gx + points[(wy * n + wx) * 2], py = gy + points[(wy * n + wx) * 2 + 1];
      const d = Math.hypot(px - x, py - y);
      if (d < d1) { d2 = d1; d1 = d; cx = wx; cy = wy; } else if (d < d2) d2 = d;
    }
  }
  return [d1, d2, cx, cy];
}

/** The five layers as one texture array: RGB albedo (sRGB), A height. */
export function groundTextures(size = 256, seed = 3): DataArrayTexture {
  const rng = new Rng(seed, 'render:ground');
  const layers: Layer[] = [grassLayer(size, rng), earthLayer(rng), gravelLayer(rng), sandLayer(), rockLayer(rng)];
  const data = new Uint8Array(size * size * 4 * layers.length);
  const px = new Float32Array(4);
  layers.forEach((layer, l) => {
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        layer((i + 0.5) / size, (j + 0.5) / size, px);
        const o = ((l * size + j) * size + i) * 4;
        data[o] = toByte(px[0]);
        data[o + 1] = toByte(px[1]);
        data[o + 2] = toByte(px[2]);
        data[o + 3] = toByte(px[3]);
      }
    }
  });
  const tex = new DataArrayTexture(data, size, size, layers.length);
  tex.format = RGBAFormat;
  tex.type = UnsignedByteType;
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/**
 * The terrain's material: three's standard lighting with the albedo, roughness and a bump from the ground layers.
 * Needs the attributes `aGround` (grass, earth, gravel and sand weights) and `aShore` (the river's surface height
 * there, and how much bare rock shows besides what the slope gives).
 */
export function groundMaterial(textures: DataArrayTexture, options: { polygonOffset?: boolean; tint?: Color } = {}): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
  if (options.polygonOffset) {
    material.polygonOffset = true;
    material.polygonOffsetFactor = 1;
    material.polygonOffsetUnits = 2;
  }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGround = { value: textures };
    shader.uniforms.uRainWet = RAIN_WET;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 aGround;
attribute vec2 aShore;
varying vec4 vGround;
varying float vWaterAbove;
varying float vRock;
varying vec3 vGroundPos;
varying vec3 vGroundNormal;`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
vec4 groundWorld = modelMatrix * vec4(transformed, 1.0);
vGroundPos = groundWorld.xyz;
vWaterAbove = groundWorld.y - aShore.x;
vRock = aShore.y;
vGround = aGround;
vGroundNormal = normalize(mat3(modelMatrix) * objectNormal);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform highp sampler2DArray uGround;
${RAIN_WET_GLSL}
varying vec4 vGround;
varying float vWaterAbove;
varying float vRock;
varying vec3 vGroundPos;
varying vec3 vGroundNormal;
float groundWet;
float groundHeight;
const float GROUND_TILE[5] = float[5](${TILE.map((t) => t.toFixed(2)).join(', ')});
vec4 groundLayer(int i, vec2 p) { return texture(uGround, vec3(p / GROUND_TILE[i], float(i))); }
// Value noise in world space (a hash without sin, so it holds up far from the origin), for variety over distances
// longer than a texture's tile.
float groundHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float groundNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(groundHash(i), groundHash(i + vec2(1.0, 0.0)), f.x),
    mix(groundHash(i + vec2(0.0, 1.0)), groundHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// Grass covers whole meadows, where one 2.6 m tile repeats in rows. So it is looked up twice, the second time larger
// and turned, and the two are mixed by slow noise and by their heights (clumps, not a fade); its shade and its
// dryness wander over tens of metres too.
vec4 grassAt(vec2 p) {
  vec4 a = groundLayer(0, p);
  vec4 b = groundLayer(0, mat2(0.6, 0.8, -0.8, 0.6) * p * 0.71 + vec2(31.7, 12.9));
  vec4 g = mix(a, b, smoothstep(0.3, 0.7, groundNoise(p / 7.3) + (b.a - a.a) * 0.6));
  g.rgb *= 0.9 + 0.2 * groundNoise(p / 29.0 + 17.0);
  g.rgb = mix(g.rgb, g.rgb * vec3(1.16, 1.05, 0.74), smoothstep(0.55, 0.9, groundNoise(p / 17.0 - 41.0)) * 0.45);
  return g;
}`)
      .replace('#include <map_fragment>', `
{
  vec2 p = vGroundPos.xz;
  vec4 g0 = grassAt(p), g1 = groundLayer(1, p), g2 = groundLayer(2, p), g3 = groundLayer(3, p);
  // Rock on steep ground, from three sides.
  vec3 n = normalize(vGroundNormal);
  float rockW = max(1.0 - smoothstep(0.6, 0.82, n.y), vRock);
  vec4 g4 = vec4(0.0);
  if (rockW > 0.0) {
    vec3 tw = pow(abs(n), vec3(4.0));
    tw /= tw.x + tw.y + tw.z;
    g4 = groundLayer(4, vGroundPos.zy) * tw.x + groundLayer(4, vGroundPos.xz) * tw.y + groundLayer(4, vGroundPos.xy) * tw.z;
  }
  vec4 w = vGround * (1.0 - rockW);
  // Height blending: each layer's weight raised by its height, then sharpened, so the tallest wins at the edges.
  vec4 hw = w * (vec4(g0.a, g1.a, g2.a, g3.a) + 0.35);
  float rw = rockW * (g4.a + 0.35);
  float m = max(max(max(hw.x, hw.y), max(hw.z, hw.w)), rw) - 0.18;
  hw = max(hw - m, 0.0);
  rw = max(rw - m, 0.0);
  float sum = hw.x + hw.y + hw.z + hw.w + rw + 1e-5;
  vec3 albedo = (g0.rgb * hw.x + g1.rgb * hw.y + g2.rgb * hw.z + g3.rgb * hw.w + g4.rgb * rw) / sum;
  groundHeight = (g0.a * hw.x + g1.a * hw.y + g2.a * hw.z + g3.a * hw.w + g4.a * rw) / sum;
  // Wet near and under the water: darker and glossier, the low places first.
  groundWet = 1.0 - smoothstep(0.02, 0.55, vWaterAbove + (groundHeight - 0.5) * 0.12);
  albedo *= mix(1.0, 0.58, groundWet);
  // Rain soaks the rest (src/render/weather/wet.ts).
  albedo *= mix(uRainWet.x, 1.0, groundWet);
  diffuseColor.rgb *= albedo;
}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.32, groundWet * smoothstep(-0.4, 0.05, vWaterAbove));
roughnessFactor = mix(roughnessFactor, min(roughnessFactor, uRainWet.z), uRainWet.y);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  // A bump from the layers' heights, so pebbles and tufts catch the light.
  // Heights are 0-1 over a few centimetres of relief.
  vec2 dh = vec2(dFdx(groundHeight), dFdy(groundHeight)) * 0.035;
  vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
  vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
  float det = dot(dpx, r1);
  vec3 grad = sign(det) * (dh.x * r1 + dh.y * r2);
  normal = normalize(abs(det) * normal - grad);
}`);
  };
  material.customProgramCacheKey = () => 'ground-v3';
  return material;
}
