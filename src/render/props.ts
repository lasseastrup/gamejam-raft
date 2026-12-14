// Trees, bushes, grass and rocks along the banks (docs/LOOK.md §4): they give the river its scale. Everything is made
// here in code, drawn instanced (one draw per kind), and placed by a seeded render-only stream so a seed always looks
// the same, never inside the channel. Trees grow in clumps with clearings between, birches nearer the water and pines
// further up; grass and reeds crowd the water's edge. Trees, bushes and grass sway in the wind in the vertex shader.
// The boulders in the channel are the sim's (RiverField.boulders): each is drawn where the raft would hit it.
import {
  BufferGeometry, Color, ConeGeometry, CylinderGeometry, type DataArrayTexture, DoubleSide, Float32BufferAttribute,
  Group, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, Matrix4, type Material, MeshStandardMaterial,
  Mesh, Quaternion, Vector2, Vector3, Vector4,
} from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Rng } from '../sim/core/rng.ts';
import { emptyMix } from '../sim/river/biomes.ts';
import { emptySample, type Island, type RiverField } from '../sim/river/field.ts';
import { BIOME_LOOKS, emptyLand, landAt } from './biomes.ts';
import { buildBridges } from './bridges.ts';
import { buildDams } from './dams.ts';
import { buildDocks } from './docks.ts';
import { buildFallenTrees } from './strainers.ts';
import { fbm, valueNoise } from './noise.ts';
import type { Ground } from './terrain.ts';
import { extendedCentre } from './water/layout.ts';
import { RAIN_WET, RAIN_WET_GLSL } from './weather/wet.ts';

/** How many of each kind, from the tier's tree and rock counts. */
export interface PropCounts {
  trees: number;
  rocks: number;
  grass: number;
  /** How far from the camera each kind is drawn, as a share of its REACH (the quality tier's propReach); 1 if absent. */
  reach?: number;
  /** One rock shape and one boulder shape, and shadows from trees only (the quality tier's leanProps). */
  lean?: boolean;
}

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** Vertex colours from a function of each vertex's position (in the shape's own space) and normal. */
function paint(g: BufferGeometry, color: (p: Vector3, n: Vector3, out: Color) => void): BufferGeometry {
  const pos = g.getAttribute('position'), nor = g.getAttribute('normal');
  const colors = new Float32Array(pos.count * 3);
  const p = new Vector3(), n = new Vector3(), c = new Color();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    n.fromBufferAttribute(nor, i);
    color(p, n, c);
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return g;
}

/** Bends normals toward pointing out from `centre`: foliage then shades as one soft mass, not as facets. */
function softenNormals(g: BufferGeometry, centre: Vector3, amount: number): void {
  const pos = g.getAttribute('position'), nor = g.getAttribute('normal');
  const p = new Vector3(), n = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).sub(centre).normalize();
    n.fromBufferAttribute(nor, i).lerp(p, amount).normalize();
    nor.setXYZ(i, n.x, n.y, n.z);
  }
}

/**
 * A conifer 1 m tall at scale 1, its base at the origin: a bare trunk and five drooping, ragged tiers of ten spokes
 * (62 triangles), or, lean, four of eight (40).
 */
function pineGeometry(rng: Rng, lean = false): BufferGeometry {
  const bark = new Color(0.16, 0.11, 0.08);
  const trunk = paint(new CylinderGeometry(0.022, 0.04, 0.36, lean ? 4 : 6, 1, true).translate(0, 0.18, 0), (p, _n, c) => {
    c.copy(bark).multiplyScalar(0.7 + p.y);
  });
  const tiers: BufferGeometry[] = [];
  const count = lean ? 4 : 5, spokes = lean ? 8 : 10;
  for (let t = 0; t < count; t++) {
    const f = t / (count - 1);
    const r = 0.27 - f * 0.17, h = 0.36 - f * 0.12, y = 0.2 + f * 0.62;
    const g = new ConeGeometry(r, h, spokes, 1, true);
    const pos = g.getAttribute('position');
    const twist = rng.range(0, Math.PI);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), py = pos.getY(i);
      const a = Math.atan2(z, x) + twist;
      // The rim droops and is ragged: every other spoke longer, and lower.
      const rim = smooth(0, -h / 2, py);
      const k = 1 + rim * (0.16 * Math.sin(a * spokes / 2) + rng.range(-0.08, 0.08));
      pos.setXYZ(i, x * k, py - rim * (0.03 + 0.03 * Math.cos(a * spokes / 2)), z * k);
    }
    g.translate(0, y + h / 2, 0);
    g.computeVertexNormals();
    tiers.push(g);
  }
  const foliage = mergeGeometries(tiers.map((g) => g.toNonIndexed()));
  softenNormals(foliage, new Vector3(0, 0.45, 0), 0.45);
  const deep = new Color(0.035, 0.085, 0.05), tip = new Color(0.1, 0.19, 0.09);
  paint(foliage, (p, _n, c) => {
    // Darker inside and underneath each tier, lighter at the tips and toward the top.
    const out = Math.min(1, Math.hypot(p.x, p.z) / (0.3 - p.y * 0.22));
    c.copy(deep).lerp(tip, out * 0.7 + p.y * 0.3);
  });
  return mergeGeometries([trunk.toNonIndexed(), foliage]);
}

/** A lumpy blob of leaves, `r` across, for birches and bushes: 80 triangles, or 20 when `coarse`. */
function blob(rng: Rng, r: number, x: number, y: number, z: number, coarse = false): BufferGeometry {
  const g = mergeVertices(new IcosahedronGeometry(r, coarse ? 0 : 1));
  const pos = g.getAttribute('position');
  const v = new Vector3();
  const seed = rng.int(0, 1000);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const k = 0.8 + 0.45 * valueNoise(v.x * 9 + seed, v.z * 9 + v.y * 7, seed);
    v.multiplyScalar(k);
    v.y *= 0.85;
    pos.setXYZ(i, v.x + x, v.y + y, v.z + z);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * A birch 1 m tall at scale 1: a slim pale trunk and a loose crown of a few leafy blobs (156 triangles), or, lean, a
 * coarser trunk and crown (80).
 */
function birchGeometry(rng: Rng, lean = false): BufferGeometry {
  const trunk = paint(new CylinderGeometry(0.014, 0.024, 0.8, lean ? 5 : 6, lean ? 2 : 3, true).translate(0, 0.4, 0), (p, _n, c) => {
    // White bark with dark bands.
    const band = Math.sin(p.y * 70 + Math.sin(p.y * 13) * 3) > 0.75 ? 0.35 : 1;
    c.setRGB(0.78, 0.76, 0.7).multiplyScalar(band * (0.75 + p.y * 0.3));
  });
  const parts = [
    blob(rng, 0.17, 0, 0.78, 0, lean), blob(rng, 0.13, 0.09, 0.62, 0.05, true), blob(rng, 0.12, -0.08, 0.66, -0.06, true),
  ];
  const crown = mergeGeometries(parts.map((g) => g.toNonIndexed()));
  softenNormals(crown, new Vector3(0, 0.75, 0), 0.5);
  const dark = new Color(0.07, 0.13, 0.04), light = new Color(0.2, 0.28, 0.08);
  paint(crown, (p, n, c) => c.copy(dark).lerp(light, Math.max(0, n.y) * 0.6 + (p.y - 0.55) * 0.9));
  return mergeGeometries([trunk.toNonIndexed(), crown]);
}

/** A dead tree 1 m tall at scale 1: a bare grey trunk, its top broken off, and a few bare branches. */
function snagGeometry(rng: Rng): BufferGeometry {
  const grey = new Color(0.36, 0.33, 0.3);
  const parts: BufferGeometry[] = [new CylinderGeometry(0.012, 0.035, 1, 6, 4, true).translate(0, 0.5, 0)];
  const count = rng.int(4, 7);
  for (let k = 0; k < count; k++) {
    const y = rng.range(0.35, 0.9), length = rng.range(0.12, 0.3) * (1.1 - y * 0.5);
    const g = new CylinderGeometry(0.003, 0.009, length, 4, 1, true).translate(0, length / 2, 0);
    // Out from the trunk and up, all round it.
    g.rotateZ(-(Math.PI / 2 - rng.range(0.4, 1)));
    g.rotateY(rng.range(0, Math.PI * 2));
    g.translate(0, y, 0);
    parts.push(g);
  }
  const g = mergeGeometries(parts.map((p) => p.toNonIndexed()));
  return paint(g, (p, _n, c) => c.copy(grey).multiplyScalar(0.7 + p.y * 0.5));
}

/**
 * A number in [0, 1) that stays with a place, for choices that must not draw on the props' stream; each choice its
 * own `salt`, so one never follows another.
 */
function hash01(x: number, z: number, salt: number): number {
  let h = Math.imul(Math.floor(x * 97.13) | 0, 0x27d4eb2d) ^ Math.imul(Math.floor(z * 89.71) | 0, 0x165667b1);
  h ^= Math.imul(salt + 1, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const SNAG = 0, GROVE = 2, THIN_BUSHES = 3, FLOWER = 4, FLOWER_COLOUR = 5, THIN_ROCKS = 6;

/** Flowers in a meadow's grass: white, yellow and violet. */
const FLOWERS = [[1.7, 1.7, 1.6], [1.8, 1.5, 0.35], [1.15, 0.8, 1.6]];

/** A bush about 1 m tall at scale 1. */
function bushGeometry(rng: Rng): BufferGeometry {
  const parts = [blob(rng, 0.45, 0, 0.42, 0, true), blob(rng, 0.34, 0.32, 0.3, 0.12, true), blob(rng, 0.3, -0.28, 0.28, -0.1, true)];
  const g = mergeGeometries(parts.map((p) => p.toNonIndexed()));
  softenNormals(g, new Vector3(0, 0.3, 0), 0.5);
  const dark = new Color(0.04, 0.09, 0.035), light = new Color(0.12, 0.19, 0.06);
  return paint(g, (p, n, c) => c.copy(dark).lerp(light, Math.max(0, n.y) * 0.5 + p.y * 0.5));
}

/** A tuft of grass blades 1 m tall at scale 1 (scaled down where placed), or reeds when scaled tall and thin. */
function tuftGeometry(rng: Rng): BufferGeometry {
  const pos: number[] = [], col: number[] = [], nor: number[] = [];
  const base = new Color(0.05, 0.1, 0.03), tip = new Color(0.3, 0.36, 0.13);
  for (let b = 0; b < 7; b++) {
    const a = rng.range(0, Math.PI * 2), lean = rng.range(0.1, 0.45), h = rng.range(0.6, 1);
    const ox = Math.cos(a) * 0.04, oz = Math.sin(a) * 0.04;
    const w = 0.03;
    const px = -Math.sin(a) * w, pz = Math.cos(a) * w;
    pos.push(ox - px, 0, oz - pz, ox + px, 0, oz + pz, ox + Math.cos(a) * lean * h, h, oz + Math.sin(a) * lean * h);
    col.push(base.r, base.g, base.b, base.r, base.g, base.b, tip.r, tip.g, tip.b);
    // Normals up and out: blades lit like the ground they grow from, not like edge-on cards.
    for (let k = 0; k < 3; k++) nor.push(Math.cos(a) * 0.3, 0.95, Math.sin(a) * 0.3);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  return g;
}

/** A rounded, lumpy boulder about 1 m across, with ambient occlusion in its vertex colours. */
function rockGeometry(rng: Rng): BufferGeometry {
  const g = mergeVertices(new IcosahedronGeometry(0.5, 2));
  const pos = g.getAttribute('position');
  const v = new Vector3();
  const seed = rng.int(0, 1000);
  const dents = new Float32Array(pos.count);
  // A few big planes cut it, so it has faces and edges like a broken stone, then noise roughens it.
  const cuts = Array.from({ length: 5 }, () => {
    const n = new Vector3(rng.range(-1, 1), rng.range(-0.6, 1), rng.range(-1, 1)).normalize();
    return { n, d: rng.range(0.3, 0.42) };
  });
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const dir = v.clone().normalize();
    let r = 0.5 * (0.88 + 0.24 * fbm(dir.x * 2.2 + seed, dir.z * 2.2 + dir.y * 1.7, 3, seed));
    for (const c of cuts) {
      const along = dir.dot(c.n);
      if (along > 0) r = Math.min(r, c.d / along);
    }
    const lump = (valueNoise(dir.x * 7 + seed, dir.y * 7 + dir.z * 5, seed + 1) - 0.5) * 0.05;
    dents[i] = lump;
    v.copy(dir).multiplyScalar(r + lump);
    v.y = v.y < 0 ? v.y * 0.55 : v.y * 0.78;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  const light = new Color(0.62, 0.6, 0.56);
  let i = 0;
  return paint(g, (p, _n, c) => {
    // Darker low down, where the ground and its neighbours shade it, and in its hollows.
    const ao = smooth(-0.3, 0.25, p.y) * 0.55 + 0.45 + dents[i++] * 3;
    c.copy(light).multiplyScalar(Math.max(0.25, ao));
  });
}

/**
 * See-through round the line from the camera to the bear (`sight`: the bear's middle in view space, the radius in w,
 * 0 for off): whatever is nearer the camera than the bear and within the radius of that line is dithered away, so a
 * low bridge's deck does not hide the bear as the raft passes under it. Shadows stay whole.
 */
function seeThrough(material: Material, sight: { value: Vector4 }): void {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.uSight = sight;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform vec4 uSight;`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
if (uSight.w > 0.0) {
  float far = length(uSight.xyz);
  vec3 line = uSight.xyz / far;
  float along = dot(-vViewPosition, line);
  float off = length(-vViewPosition - line * along);
  float keep = max(smoothstep(0.6 * uSight.w, uSight.w, off), smoothstep(far - 1.5, far - 0.5, along));
  ivec2 cell = ivec2(mod(gl_FragCoord.xy, 4.0));
  const float bayer[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
  if (keep < (bayer[cell.x + cell.y * 4] + 0.5) / 16.0) discard;
}`);
  };
  material.customProgramCacheKey = () => `${key.call(material)}-sight`;
}

/**
 * Sway in the wind: the higher a vertex above the shape's base, the further it moves (`uWind` = time, how hard it
 * sways, and the lean: the way the wind blows in x, z, as long as how far it bends plants over). A breeze only sways
 * them; a wind bends them over downwind too, and they sway about that lean.
 */
function windy(material: MeshStandardMaterial, wind: { value: Vector4 }, stiffness: number, fade?: { value: Vector2 }): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = wind;
    if (fade) {
      // A screen-door fade by distance from the camera (uFade: hidden nearer than x, whole beyond y; off at 0): trees
      // between the river camera and the raft thin out instead of filling a corner of the picture. Shadows stay.
      shader.uniforms.uFade = fade;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
uniform vec2 uFade;`)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
if (uFade.y > 0.0) {
  float keep = smoothstep(uFade.x, uFade.y, vViewPosition.z);
  ivec2 cell = ivec2(mod(gl_FragCoord.xy, 4.0));
  const float bayer[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
  if (keep < (bayer[cell.x + cell.y * 4] + 0.5) / 16.0) discard;
}`);
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
uniform vec4 uWind;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  float h = max(position.y, 0.0);
  #ifdef USE_INSTANCING
    vec2 root = instanceMatrix[3].xz;
  #else
    vec2 root = vec2(0.0);
  #endif
  float ph = dot(root, vec2(0.21, 0.17));
  float gust = 0.6 + 0.4 * sin(uWind.x * 0.23 + root.x * 0.013);
  float sway = (sin(uWind.x * 1.3 + ph) * 0.7 + sin(uWind.x * 2.9 + ph * 1.7) * 0.3) * gust;
  transformed.xz += vec2(1.0, 0.6) * sway * uWind.y * ${stiffness.toFixed(3)} * h * h;
  #ifdef USE_INSTANCING
    // The lean is the world's way, as a share of the shape's height (at most about a third: grass flattens but stays
    // grass), taken into each shape's own frame, which is turned and stretched its own way.
    float lean = length(uWind.zw);
    if (lean > 0.0) {
      mat3 im = mat3(instanceMatrix);
      vec2 bend = uWind.zw * min(${stiffness.toFixed(3)}, 0.35 / lean) * (0.75 + 0.25 * gust) * length(im[1]);
      vec3 w = vec3(bend.x, 0.0, bend.y);
      transformed.xz += vec2(dot(im[0], w) / dot(im[0], im[0]), dot(im[2], w) / dot(im[2], im[2])) * h * h;
    }
  #endif
}`);
  };
  material.customProgramCacheKey = () => `windy2-${stiffness}${fade ? '-fade' : ''}`;
}

/**
 * Rock: the ground's rock texture from three sides in world space over the vertex colours' occlusion, and a wet
 * band, darker and glossier, up to where the water reaches (instance attribute `aWet`: the water's height there and
 * how far above it splashes keep the stone wet). Moss on the tops of the dry ones.
 */
function rockMaterial(textures: DataArrayTexture): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGround = { value: textures };
    shader.uniforms.uRainWet = RAIN_WET;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec2 aWet;
varying vec3 vRockPos;
varying vec3 vRockNormal;
varying vec2 vWet;`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
{
  vec4 rp = vec4(transformed, 1.0);
  vec3 rn = objectNormal;
  #ifdef USE_INSTANCING
    rp = instanceMatrix * rp;
    rn = mat3(instanceMatrix) * rn;
  #endif
  vRockPos = (modelMatrix * rp).xyz;
  vRockNormal = normalize(mat3(modelMatrix) * rn);
  vWet = aWet;
}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform highp sampler2DArray uGround;
${RAIN_WET_GLSL}
varying vec3 vRockPos;
varying vec3 vRockNormal;
varying vec2 vWet;
float rockWet;`)
      .replace('#include <map_fragment>', `
{
  vec3 n = normalize(vRockNormal);
  vec3 tw = pow(abs(n), vec3(4.0));
  tw /= tw.x + tw.y + tw.z;
  vec3 p = vRockPos / 2.2;
  vec3 rock = texture(uGround, vec3(p.zy, 4.0)).rgb * tw.x + texture(uGround, vec3(p.xz, 4.0)).rgb * tw.y +
    texture(uGround, vec3(p.xy, 4.0)).rgb * tw.z;
  float above = vRockPos.y - vWet.x;
  rockWet = 1.0 - smoothstep(vWet.y * 0.4, vWet.y + 0.05, above);
  vec3 moss = vec3(0.16, 0.2, 0.07);
  rock = mix(rock, moss, smoothstep(0.6, 0.9, n.y) * smoothstep(0.6, 1.5, above) * 0.6);
  diffuseColor.rgb *= rock * 1.6 * mix(1.0, 0.5, rockWet) * mix(uRainWet.x, 1.0, rockWet);
}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.3, rockWet);
roughnessFactor = mix(roughnessFactor, min(roughnessFactor, uRainWet.z), uRainWet.y);`);
  };
  material.customProgramCacheKey = () => 'rock-v2';
  return material;
}

/** The prop budgets are set on the lab's sample river, this long (m); a longer river gets as many more per metre. */
const BUDGET_LENGTH = 525;
/** Props are cut into chunks of ground this wide (m), and each kind is drawn this far from the camera (m). */
const CHUNK = 300;
const REACH = { trees: 1600, bushes: 700, grass: 260, rocks: 800, boulders: 1000 };

interface Chunk {
  mesh: InstancedMesh;
  /** The middle of its square of ground, and how far from the camera it is drawn. */
  x: number;
  z: number;
  reach: number;
  /** Whether its kind casts shadows at all. */
  casts: boolean;
}

/**
 * One kind of prop's instances, gathered as they are placed, then cut into a mesh for each CHUNK m square of ground
 * they stand on (finish): the camera draws only the chunks within reach, and three culls the rest by frustum, so a
 * long river keeps its density without drawing all of it.
 */
class Batch {
  readonly geometry: BufferGeometry;
  readonly material: Material;
  readonly capacity: number;
  readonly shadows: boolean;
  readonly reach: number;
  count = 0;
  private readonly matrices: Float32Array;
  private readonly colors: Float32Array;
  private readonly wet: Float32Array | null;

  constructor(geometry: BufferGeometry, material: Material, capacity: number, shadows: boolean, wet: boolean, reach: number) {
    this.geometry = geometry;
    this.material = material;
    this.capacity = Math.max(1, capacity);
    this.shadows = shadows;
    this.reach = reach;
    this.matrices = new Float32Array(this.capacity * 16);
    this.colors = new Float32Array(this.capacity * 3);
    this.wet = wet ? new Float32Array(this.capacity * 2) : null;
  }

  setMatrixAt(k: number, m: Matrix4): void {
    m.toArray(this.matrices, k * 16);
  }

  setColorAt(k: number, c: Color): void {
    c.toArray(this.colors, k * 3);
  }

  /** The water's height at a rock and how far up its splash band reaches (rockMaterial's wet band). */
  setWet(k: number, water: number, splash: number): void {
    if (!this.wet) return;
    this.wet[k * 2] = water;
    this.wet[k * 2 + 1] = splash;
  }

  finish(): Chunk[] {
    const cells = new Map<string, number[]>();
    for (let k = 0; k < this.count; k++) {
      const key = `${Math.floor(this.matrices[k * 16 + 12] / CHUNK)},${Math.floor(this.matrices[k * 16 + 14] / CHUNK)}`;
      const list = cells.get(key);
      if (list) list.push(k);
      else cells.set(key, [k]);
    }
    const chunks: Chunk[] = [];
    for (const [key, list] of cells) {
      // Rocks carry their wet band per instance, so each chunk has a geometry of its own sharing the shape's buffers.
      const geometry = this.wet ? sharedShape(this.geometry) : this.geometry;
      const mesh = new InstancedMesh(geometry, this.material, list.length);
      const colors = new Float32Array(list.length * 3);
      const wet = this.wet ? new Float32Array(list.length * 2) : null;
      list.forEach((k, i) => {
        mesh.instanceMatrix.array.set(this.matrices.subarray(k * 16, k * 16 + 16), i * 16);
        colors.set(this.colors.subarray(k * 3, k * 3 + 3), i * 3);
        if (wet && this.wet) wet.set(this.wet.subarray(k * 2, k * 2 + 2), i * 2);
      });
      mesh.instanceColor = new InstancedBufferAttribute(colors, 3);
      if (wet) geometry.setAttribute('aWet', new InstancedBufferAttribute(wet, 2));
      mesh.castShadow = this.shadows;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      const [i, j] = key.split(',').map(Number);
      chunks.push({ mesh, x: (i + 0.5) * CHUNK, z: (j + 0.5) * CHUNK, reach: this.reach, casts: this.shadows });
    }
    return chunks;
  }
}

/** A geometry sharing a shape's buffers, for a mesh that adds attributes of its own. */
function sharedShape(shape: BufferGeometry): BufferGeometry {
  const g = new BufferGeometry();
  for (const [name, attribute] of Object.entries(shape.attributes)) g.setAttribute(name, attribute);
  g.setIndex(shape.index);
  return g;
}

export class PropsView {
  readonly group = new Group();
  private readonly disposables: { dispose(): void }[] = [];
  /** x: seconds, y: strength. */
  private readonly wind = { value: new Vector4(0, 1, 0, 0) };
  private readonly fade = { value: new Vector2(0, 0) };
  private readonly sight = { value: new Vector4(0, 0, 0, 0) };
  /** The share of each kind's REACH drawn on this tier. */
  private readonly reach: number;
  /** A phone's lean props (PropCounts.lean). */
  private readonly lean: boolean;

  constructor(river: RiverField, ground: Ground, counts: PropCounts, textures: DataArrayTexture, seed = 1) {
    this.reach = counts.reach ?? 1;
    this.lean = counts.lean ?? false;
    const rng = new Rng(seed, 'render:props');
    const probe = emptySample();
    const isle: Island = { d: 0, half: 0 };
    const spot = new Vector3();
    /** A point `out` metres past the bank at s, on `side` (or null if a bend puts it in another stretch's water). */
    const bankSpot = (s: number, side: number, out: number, minLand: number): Vector3 | null => {
      const c = extendedCentre(river, s);
      const hw = river.halfWidth(Math.max(0, Math.min(river.length, s)));
      const d = side * (hw + out);
      spot.set(c.x - c.tz * d, 0, c.z + c.tx * d);
      if (ground.beyond(spot.x, spot.z) < minLand) return null;
      // Nothing grows where a low bridge comes ashore.
      if (river.bridges.some((b) => Math.abs(b.s - s) < b.wide / 2 + 2.5 && out < b.abutment + 4)) return null;
      spot.y = ground.height(spot.x, spot.z);
      return spot;
    };
    // Forest clumps and clearings: trees take root where this is high. Most of the land is forest, and dense, and
    // the clearings between stay open.
    const forest = (x: number, z: number) => smooth(0.34, 0.56, fbm(x / 70, z / 70, 3, seed + 40));
    // A biome with fewer trees (a meadow, a marsh) keeps them in groves as dense as any forest, with open ground
    // between, rather than thinning them evenly into a sparse scatter: a tree stands where this noise is in the top
    // `trees` share of its values (from its sorted samples).
    const grove = (x: number, z: number) => fbm(x / 45, z / 45, 3, seed + 41);
    const groveSamples = Float32Array.from({ length: 2048 }, (_, i) => grove((i % 64) * 37.3, Math.floor(i / 64) * 41.9)).sort();
    const inGrove = (x: number, z: number, share: number) =>
      share >= 1 || grove(x, z) >= groveSamples[Math.min(groveSamples.length - 1, Math.floor((1 - share) * groveSamples.length))];
    // Each biome's plants (biomes.ts): how many trees, which kinds, their colours. Choices the pine gorge does not make
    // come from hash01 rather than the stream, so a river all in pine gorge looks as it always has.
    const land = emptyLand(), mix = emptyMix();
    const landSpans = river.biomes.map((sp) => BIOME_LOOKS[sp.id].land);
    const most = (k: 'trees' | 'bushes' | 'rocks') => Math.max(1, ...landSpans.map((l) => l[k]));
    const mean = (k: 'trees' | 'bushes' | 'rocks') =>
      river.biomes.reduce((sum, sp) => sum + (sp.s1 - sp.s0) * BIOME_LOOKS[sp.id].land[k], 0) / river.length;
    // The budgets hold for the lab's river: a longer one gets as many more per metre (cut into chunks, so the camera
    // draws only those near it). `extra` is how far past the river's ends a kind of prop grows.
    const per = (extra: number) => Math.max(1, (river.length + extra) / (BUDGET_LENGTH + extra));
    const treeQuota = Math.ceil(counts.trees * per(480));
    // As many bushes as when there were half as many trees: the forests grew denser, the undergrowth did not.
    const bushPer = per(260), bushQuota = Math.ceil(counts.trees * 0.2 * bushPer);
    const grassQuota = Math.ceil(counts.grass * per(80)), rockPer = per(260);
    // The rocks fill their meshes long before their tries run out, so the meshes hold the river's mean.
    const meanRocks = mean('rocks'), rockiest = most('rocks');

    // Pines and birches.
    let pineGeo = pineGeometry(rng), birchGeo = birchGeometry(rng);
    const bushGeo = bushGeometry(rng);
    if (this.lean) {
      // A phone draws lighter trees, made from streams of their own: the props' stream runs as on every other tier,
      // so its forest stands where theirs does, as dense, for about half the triangles.
      pineGeo.dispose();
      birchGeo.dispose();
      pineGeo = pineGeometry(new Rng(seed, 'render:lean-pines'), true);
      birchGeo = birchGeometry(new Rng(seed, 'render:lean-birches'), true);
    }
    const leafy = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
    windy(leafy, this.wind, 0.025, this.fade);
    const pines = this.batch(pineGeo, leafy, Math.ceil(treeQuota * most('trees')), true, false, this.reach * REACH.trees);
    const groves = Math.max(...landSpans.map((l) => l.groves));
    const birches = this.batch(birchGeo, leafy, Math.ceil(treeQuota * (0.25 + groves * 0.5)), true, false, this.reach * REACH.trees);
    const bushes = this.batch(bushGeo, leafy, Math.ceil(bushQuota * most('bushes')), !this.lean, false, this.reach * REACH.bushes);
    // Dead snags only where some biome on the river has them.
    const snagShare = Math.max(...landSpans.map((l) => l.snags));
    const snags = snagShare > 0
      ? this.batch(snagGeometry(new Rng(seed, 'render:snags')), this.snagMaterial(), Math.ceil(treeQuota * snagShare), true, false, this.reach * REACH.trees)
      : null;
    const tint = new Color();
    // The quota counts the spots the pine gorge fills with pines, wherever they are: a biome with fewer trees leaves
    // some of its spots empty and one with more takes extra, so each keeps its own density whatever else the river
    // runs through. In the pine gorge every spot is a pine, so a river all in it is laid out as it always was.
    for (let tries = 0, quota = 0; tries < treeQuota * 10 && quota < treeQuota; tries++) {
      const s = rng.range(-100, river.length + 380);
      const side = rng.chance(0.5) ? 1 : -1;
      const out = 5 + -Math.log(1 - rng.next()) * 40;
      if (out > 230) continue;
      const at = bankSpot(s, side, out, 4.5);
      if (!at) continue;
      const b = landAt(river, s, land, mix);
      const base = 0.06 + 0.94 * forest(at.x, at.z), roll = rng.next();
      if (roll > base * Math.max(1, b.trees)) continue;
      const birch = out < 30 && rng.next() < b.birches && birches.count < birches.capacity;
      if (!birch && roll <= base) quota++;
      if (!inGrove(at.x, at.z, b.trees)) continue;
      // Birch groves away from the water; a drowned or dead tree stands bare.
      const grove = !birch && hash01(at.x, at.z, GROVE) < b.groves && birches.count < birches.capacity;
      const snag = !birch && !grove && snags !== null && hash01(at.x, at.z, SNAG) < b.snags && snags.count < snags.capacity;
      if (!birch && !grove && !snag && pines.count >= pines.capacity) continue;
      const height = birch || grove ? rng.range(5, 9) : rng.range(6.5, 14) * (out < 12 ? 0.8 : 1) * (snag ? 0.7 : b.pineHeight);
      tint.setRGB(rng.range(0.85, 1.12), rng.range(0.88, 1.12), rng.range(0.85, 1.1));
      if (!snag) tint.setRGB(tint.r * b.leaves[0], tint.g * b.leaves[1], tint.b * b.leaves[2]);
      // Squat pines (a juniper) spread wider than tall ones.
      const width = birch || grove || snag ? 1 : Math.min(1.8, 1 / Math.sqrt(b.pineHeight));
      this.place(birch || grove ? birches : snag ? snags! : pines, at.x, at.y - 0.3, at.z, height, rng, tint, width);
    }
    // Bushes along the banks and at the forest's edges.
    // A quota as for the trees, so each biome keeps its own number of bushes.
    for (let tries = 0, quota = 0; tries < bushQuota * 10 && quota < bushQuota; tries++) {
      const s = rng.range(-60, river.length + 200);
      const out = rng.chance(0.6) ? rng.range(2, 9) : rng.range(9, 60);
      const at = bankSpot(s, rng.chance(0.5) ? 1 : -1, out, 1.8);
      if (!at) continue;
      const b = landAt(river, s, land, mix);
      const base = 0.3 + 0.7 * forest(at.x + 20, at.z), roll = rng.next();
      if (roll > base * Math.max(1, b.bushes)) continue;
      if (roll <= base) quota++;
      if (hash01(at.x, at.z, THIN_BUSHES) > b.bushes || bushes.count >= bushes.capacity) continue;
      tint.setRGB(rng.range(0.85, 1.15), rng.range(0.9, 1.15), rng.range(0.85, 1.1));
      this.place(bushes, at.x, at.y - 0.15, at.z, rng.range(0.7, 1.8), rng, tint.setRGB(tint.r * b.leaves[0], tint.g * b.leaves[1], tint.b * b.leaves[2]));
    }
    // Islands: a few trees and bushes on each fork's island.
    for (const fork of river.forks) {
      for (let k = 0; k < 120; k++) {
        const s = rng.range(fork.head + 6, fork.tail - 6);
        river.island(s, isle);
        if (isle.half < 3.5) continue;
        const c = river.centre(s);
        const d = isle.d + rng.range(-1, 1) * (isle.half - 2.5);
        const x = c.x - c.tz * d, z = c.z + c.tx * d;
        if (ground.beyond(x, z) < 2.2) continue;
        const y = ground.height(x, z);
        const r = rng.next();
        if (r < 0.3 && pines.count < pines.capacity) this.place(pines, x, y - 0.3, z, rng.range(5, 10), rng, tint.setRGB(1, 1, 1));
        else if (r < 0.55 && birches.count < birches.capacity) this.place(birches, x, y - 0.3, z, rng.range(4, 8), rng, tint.setRGB(1, 1, 1));
        else if (bushes.count < bushes.capacity) this.place(bushes, x, y - 0.1, z, rng.range(0.7, 1.6), rng, tint.setRGB(1, 1, 1));
      }
    }

    // Grass tufts crowding the water's edge, and reeds standing in slow shallows.
    const tuftGeo = tuftGeometry(rng);
    const grassMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: DoubleSide });
    windy(grassMat, this.wind, 0.12);
    const grass = this.batch(tuftGeo, grassMat, grassQuota, false, false, this.reach * REACH.grass);
    for (let tries = 0; tries < grassQuota * 4 && grass.count < grassQuota; tries++) {
      const s = rng.range(-20, river.length + 60);
      const side = rng.chance(0.5) ? 1 : -1;
      const b = landAt(river, s, land, mix);
      const reed = rng.next() < b.reeds;
      const out = reed ? rng.range(-0.8, 0.6) : -Math.log(1 - rng.next()) * 4 + 0.3;
      const c = extendedCentre(river, s);
      const hw = river.halfWidth(Math.max(0, Math.min(river.length, s)));
      const d = side * (hw + out);
      const x = c.x - c.tz * d, z = c.z + c.tx * d;
      river.sample(x, z, probe, probe.segment);
      if (reed) {
        // Reeds want slow water no deeper than half a metre.
        if (Math.hypot(probe.flowX, probe.flowZ) > 1.1 || probe.surfaceY - ground.height(x, z) > 0.5) continue;
      } else if (ground.beyond(x, z) < 0.3) continue;
      const y = ground.height(x, z);
      const h = reed ? rng.range(0.9, 1.6) : rng.range(0.25, 0.55);
      const k = grass.count;
      spot.set(x, y - 0.03, z);
      this.matrix.compose(spot, this.quat.setFromAxisAngle(UP, rng.range(0, Math.PI * 2)), this.scale.set(reed ? h * 0.5 : h * 1.4, h, reed ? h * 0.5 : h * 1.4));
      grass.setMatrixAt(k, this.matrix);
      if (reed) tint.setRGB(0.75, 0.8, 0.55);
      else {
        tint.setRGB(rng.range(0.8, 1.15) * b.tufts[0], rng.range(0.9, 1.15) * b.tufts[1], rng.range(0.7, 1) * b.tufts[2]);
        // A meadow's tufts are in flower.
        if (hash01(x, z, FLOWER) < b.flowers) tint.fromArray(FLOWERS[Math.floor(hash01(x, z, FLOWER_COLOUR) * FLOWERS.length)]);
      }
      grass.setColorAt(k, tint);
      grass.count++;
    }

    // Rocks on the shore and up the bank, wet where the water reaches.
    const rockMat = rockMaterial(textures);
    // Every shape is made, so the props' stream runs the same on every tier; a lean tier uses the first.
    const shapes = [rockGeometry(rng), rockGeometry(rng), rockGeometry(rng)].slice(0, this.lean ? 1 : 3);
    const extra = river.falls.length * 8;
    // Tries for the rockiest biome on the river, the others taking their share of them; room for the river's mean.
    const rocks = shapes.map((g) => this.batch(g, rockMat, Math.ceil((counts.rocks * rockPer * meanRocks) / shapes.length) + extra, !this.lean, true, this.reach * REACH.rocks));
    // Each waterfall's ledge: broken rock heaped at both ends of the lip and along the plunge pool's sides.
    for (const f of river.falls) {
      for (let k = 0; k < 20; k++) {
        const mesh = rocks[k % rocks.length];
        const atFoot = k >= 8;
        const s = atFoot ? f.s + rng.range(1, 12) : f.s + rng.range(-4, 1.5);
        const hw = river.halfWidth(s);
        const side = k % 2 === 0 ? 1 : -1;
        const c = river.centre(s);
        const d = side * (hw + rng.range(-1.2, 2.5));
        const x = c.x - c.tz * d, z = c.z + c.tx * d;
        river.sample(x, z, probe, probe.segment);
        const size = rng.range(1, 2.8);
        this.placeRock(mesh, x, ground.height(x, z) - size * 0.2, z, size, rng, probe.surfaceY, atFoot ? 0.8 : 0.3, landAt(river, s, land, mix).rock);
      }
    }
    for (let tries = 0; tries < counts.rocks * 8 * rockiest * rockPer; tries++) {
      const mesh = rocks[tries % rocks.length];
      if (mesh.count >= mesh.capacity) continue;
      const s = rng.range(-60, river.length + 200);
      const side = rng.chance(0.5) ? 1 : -1;
      // Most sit on the shore, some up the bank, a few half in the water.
      const out = rng.chance(0.6) ? rng.range(-0.4, 3) : rng.range(3, 60);
      const c = extendedCentre(river, s);
      const hw = river.halfWidth(Math.max(0, Math.min(river.length, s)));
      const d = side * (hw + out);
      const x = c.x - c.tz * d, z = c.z + c.tx * d;
      if (ground.beyond(x, z) < -0.6) continue;
      river.sample(x, z, probe, probe.segment);
      const size = out < 3 ? rng.range(0.4, 1.6) : rng.range(0.7, 3);
      const y = ground.height(x, z) - size * 0.18;
      const b = landAt(river, s, land, mix);
      if (hash01(x, z, THIN_ROCKS) > b.rocks / rockiest) continue;
      this.placeRock(mesh, x, y, z, size, rng, probe.surfaceY, out < 3 ? 0.35 : 0.1, b.rock);
    }
    this.addBoulders(river, rockMat);
    // The jetties: docks, trading posts and the harbour's pier.
    const docks = buildDocks(river, ground);
    this.group.add(docks.group);
    this.disposables.push(docks);
    // The fallen trees: strainers on the outside of bends and in rapids.
    const trees = buildFallenTrees(river);
    this.group.add(trees.group);
    this.disposables.push(trees);
    // The low bridges, their piers among the boulders but drawn as timber.
    const bridges = buildBridges(river, ground);
    bridges.group.traverse((o) => {
      if (o instanceof Mesh) seeThrough(o.material as Material, this.sight);
    });
    this.group.add(bridges.group);
    this.disposables.push(bridges);
    // Beaver dams across forks' slow channels.
    const dams = buildDams(river);
    this.group.add(dams.group);
    this.disposables.push(dams);
    // Each kind of prop into its chunks.
    for (const batch of this.batches) {
      for (const chunk of batch.finish()) {
        this.group.add(chunk.mesh);
        this.chunks.push(chunk);
        this.disposables.push(chunk.mesh);
        if (chunk.mesh.geometry !== batch.geometry) this.disposables.push(chunk.mesh.geometry);
      }
    }
  }

  private readonly matrix = new Matrix4();
  private readonly quat = new Quaternion();
  private readonly scale = new Vector3();
  private readonly at = new Vector3();

  private readonly batches: Batch[] = [];
  private readonly chunks: Chunk[] = [];

  private batch(geometry: BufferGeometry, material: Material, capacity: number, shadows: boolean, wet: boolean, reach: number): Batch {
    const batch = new Batch(geometry, material, capacity, shadows, wet, reach);
    this.batches.push(batch);
    this.disposables.push(geometry);
    if (!this.disposables.includes(material)) this.disposables.push(material);
    return batch;
  }

  /** Dead snags: grey wood that barely sways, and thins out between the camera and the raft as live trees do. */
  private snagMaterial(): MeshStandardMaterial {
    const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
    windy(material, this.wind, 0.008, this.fade);
    return material;
  }

  private place(mesh: Batch, x: number, y: number, z: number, height: number, rng: Rng, tint: Color, width = 1): void {
    const k = mesh.count++;
    this.at.set(x, y, z);
    this.scale.set(height * width * rng.range(0.85, 1.15), height, height * width * rng.range(0.85, 1.15));
    this.matrix.compose(this.at, this.quat.setFromAxisAngle(UP, rng.range(0, Math.PI * 2)), this.scale);
    mesh.setMatrixAt(k, this.matrix);
    mesh.setColorAt(k, tint);
  }

  private placeRock(
    mesh: Batch, x: number, y: number, z: number, size: number, rng: Rng, water: number, splash: number,
    colour: readonly number[] = WHITE,
  ): void {
    const k = mesh.count++;
    this.at.set(x, y, z);
    this.scale.set(size * rng.range(0.8, 1.3), size * rng.range(0.7, 1.1), size * rng.range(0.8, 1.3));
    this.matrix.compose(this.at, this.quat.setFromAxisAngle(UP, rng.range(0, Math.PI * 2)), this.scale);
    mesh.setMatrixAt(k, this.matrix);
    const g = rng.range(0.8, 1.15);
    mesh.setColorAt(k, TINT.setRGB(g * colour[0], g * rng.range(0.96, 1.02) * colour[1], g * rng.range(0.92, 1) * colour[2]));
    mesh.setWet(k, water, splash);
  }

  /**
   * The channel's boulders: a few lumpy shapes so neighbours differ, each as wide at the waterline as the sim's pillar
   * and reaching from below the bed to a rounded top above the surface, wet up to where the water piles against it.
   */
  private addBoulders(river: RiverField, material: MeshStandardMaterial): void {
    const list = river.boulders;
    if (list.length === 0) return;
    const rng = new Rng(1, 'render:boulders');
    const shapes = [rockGeometry(rng), rockGeometry(rng)].slice(0, this.lean ? 1 : 2);
    const meshes = shapes.map((g) => this.batch(g, material, list.length, !this.lean, true, this.reach * REACH.boulders));
    const probe = emptySample();
    const land = emptyLand(), mix = emptyMix();
    for (const b of list) {
      if (b.bridge !== undefined) continue;
      river.sample(b.x, b.z, probe);
      // The shape is 1 m across and about 0.66 m tall at scale 1, its middle at the origin.
      const above = b.r * rng.range(0.45, 0.75);
      const depth = Math.max(0.5, probe.surfaceY - probe.groundY) + 0.4;
      const height = above + depth;
      const mesh = meshes[rng.int(0, meshes.length)];
      const k = mesh.count++;
      this.at.set(b.x, probe.surfaceY + above - height / 2, b.z);
      this.scale.set(2 * b.r * rng.range(1.02, 1.12), height / 0.66, 2 * b.r * rng.range(1.02, 1.12));
      this.matrix.compose(this.at, this.quat.setFromAxisAngle(UP, rng.range(0, Math.PI * 2)), this.scale);
      mesh.setMatrixAt(k, this.matrix);
      const g = rng.range(0.75, 1);
      const c = landAt(river, b.s, land, mix).rock;
      mesh.setColorAt(k, TINT.setRGB(g * c[0], g * rng.range(0.97, 1.02) * c[1], g * rng.range(0.93, 1) * c[2]));
      const speed = Math.hypot(probe.flowX, probe.flowZ);
      mesh.setWet(k, probe.surfaceY, 0.15 + speed * 0.08);
    }
  }

  /**
   * The wind's clock, how hard plants sway (1 a breeze), and how far it bends them over, the way it blows (x, z: 0
   * for a breeze, which only sways them).
   */
  update(time: number, sway = 1, leanX = 0, leanZ = 0): void {
    this.wind.value.set(time, sway, leanX, leanZ);
  }

  /** Thins out trees nearer the camera than 35-75 % of `distance` (m, the camera to the raft); 0 shows them all. */
  setFade(distance: number): void {
    this.fade.value.set(0.35 * distance, 0.75 * distance);
  }

  /** The see-through round the line to the bear (CameraRig.sight); null turns it off. */
  setSight(sight: Vector4 | null): void {
    if (sight) this.sight.value.copy(sight);
    else this.sight.value.set(0, 0, 0, 0);
  }

  /** Shows only the chunks of props within their kind's reach of (x, z), the camera. */
  cull(x: number, z: number): void {
    for (const c of this.chunks) {
      const dx = c.x - x, dz = c.z - z, r = c.reach + CHUNK * 0.71;
      c.mesh.visible = dx * dx + dz * dz < r * r;
    }
  }

  /**
   * Lets only the chunks whose ground comes within `reach` m of (x, z) cast shadows, for a shadow map that covers only
   * the ground round there (the phone's single map). Three tests casters against the map's frustum by their bounding
   * spheres, and a chunk's sphere is as wide as its 300 m square: without this, every kind drew four to six chunks
   * into an 80 m map, half the phone's draw calls for props.
   */
  castNear(x: number, z: number, reach: number): void {
    const half = CHUNK / 2;
    for (const c of this.chunks) {
      if (!c.casts) continue;
      const dx = Math.max(0, Math.abs(c.x - x) - half), dz = Math.max(0, Math.abs(c.z - z) - half);
      c.mesh.castShadow = dx * dx + dz * dz < reach * reach;
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}

const UP = new Vector3(0, 1, 0);
const TINT = new Color();
const WHITE = [1, 1, 1];
