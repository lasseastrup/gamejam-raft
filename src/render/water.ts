// The river's surface. Its mesh follows the centreline, and every vertex carries the river field's flow, depth and
// turbulence, so the ripples move exactly as fast as the water that carries the raft (docs/LOOK.md §2).
//
// This is M0's water: flow-mapped ripples at two scales, sky reflections with Fresnel, sun glitter, depth colour and
// foam where the field says the water is fast or thin. M1's water lab adds refraction, screen-space reflections,
// wakes, rapids and caustics.
import {
  BufferAttribute, BufferGeometry, Color, Group, Mesh, ShaderMaterial, type Texture, UniformsLib, UniformsUtils,
  type Vector3,
} from 'three';
import { emptySample, type RiverField } from '../sim/river/field.ts';
import { LOOK } from './look.ts';

/** m between cross-sections. */
const STEP = 2;
/** Cross-sections per mesh chunk, so off-screen stretches are culled. */
const CHUNK = 24;
/** m the mesh reaches past the channel's edge, under the bank, so the shore is where the terrain meets it. */
const SKIRT = 1.6;
/** m the mesh runs on past both ends of the river, so the water does not stop in view. */
export const EXTEND_UP = 120;
export const EXTEND_DOWN = 480;

/** The centreline at s, carried straight on past the river's ends along their tangents. */
export function extendedCentre(river: RiverField, s: number): { x: number; z: number; tx: number; tz: number } {
  const clamped = Math.max(0, Math.min(river.length, s));
  const c = river.centre(clamped);
  const over = s - clamped;
  return { x: c.x + c.tx * over, z: c.z + c.tz * over, tx: c.tx, tz: c.tz };
}

function buildChunk(river: RiverField, s0: number, rows: number, cols: number): BufferGeometry {
  const sample = emptySample();
  const n = (rows + 1) * (cols + 1);
  const pos = new Float32Array(n * 3);
  const flow = new Float32Array(n * 2);
  const depth = new Float32Array(n);
  const turb = new Float32Array(n);
  let hint = -1;
  for (let r = 0; r <= rows; r++) {
    const s = s0 + r * STEP;
    const c = extendedCentre(river, s);
    const hw = river.halfWidth(Math.max(0, Math.min(river.length, s))) + SKIRT;
    for (let k = 0; k <= cols; k++) {
      const d = -hw + (2 * hw * k) / cols;
      // Right of downstream is (-tz, tx).
      const x = c.x - c.tz * d, z = c.z + c.tx * d;
      river.sample(x, z, sample, hint);
      hint = sample.segment;
      const v = r * (cols + 1) + k;
      pos[v * 3] = x;
      pos[v * 3 + 1] = sample.surfaceY;
      pos[v * 3 + 2] = z;
      flow[v * 2] = sample.flowX;
      flow[v * 2 + 1] = sample.flowZ;
      depth[v] = sample.depth;
      turb[v] = sample.turbulence;
    }
  }
  const index = new Uint32Array(rows * cols * 6);
  let i = 0;
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k++) {
      // Rows run downstream and columns to the right of it, so this order faces up.
      const a = r * (cols + 1) + k, b = a + 1, c = a + cols + 1, d = c + 1;
      index[i++] = a; index[i++] = b; index[i++] = c;
      index[i++] = b; index[i++] = d; index[i++] = c;
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('aFlow', new BufferAttribute(flow, 2));
  g.setAttribute('aDepth', new BufferAttribute(depth, 1));
  g.setAttribute('aTurb', new BufferAttribute(turb, 1));
  g.setIndex(new BufferAttribute(index, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

const vertexShader = /* glsl */ `
attribute vec2 aFlow;
attribute float aDepth;
attribute float aTurb;
varying vec3 vWorld;
varying vec2 vFlow;
varying float vDepth;
varying float vTurb;
#include <fog_pars_vertex>
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vFlow = aFlow;
  vDepth = aDepth;
  vTurb = aTurb;
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const fragmentShader = /* glsl */ `
uniform float uTime;
uniform vec3 uSunDir;
/** The sun's light on a surface facing it, and the sky's on a level surface, in the sky's units. */
uniform vec3 uSunLight;
uniform vec3 uSkyLight;
uniform samplerCube uEnv;
uniform sampler2D uRipples;
uniform vec3 uScatter;
uniform float uBody;
uniform float uRipple;
uniform float uFoamAlbedo;
uniform float uDetail;
varying vec3 vWorld;
varying vec2 vFlow;
varying float vDepth;
varying float vTurb;
#include <common>
#include <fog_pars_fragment>

// Two-phase flow mapping: two copies of the ripples slide along the flow, each fading out as it resets, so the
// pattern moves at the water's speed forever without stretching.
vec3 flowLayer(vec2 p, vec2 flow, float tile, float period, vec2 offset) {
  float t = uTime / period;
  float ph0 = fract(t);
  float ph1 = fract(t + 0.5);
  float w = abs(ph0 - 0.5) * 2.0;
  vec3 a = texture2D(uRipples, (p - flow * ph0 * period) / tile + offset).xyz;
  vec3 b = texture2D(uRipples, (p - flow * ph1 * period) / tile + offset + vec2(0.5, 0.25)).xyz;
  return mix(a, b, w);
}

void main() {
  vec3 toEye = cameraPosition - vWorld;
  float dist = length(toEye);
  vec3 V = toEye / dist;

  vec3 big = flowLayer(vWorld.xz, vFlow, 7.0, 1.7, vec2(0.0));
  vec3 small = flowLayer(vWorld.xz, vFlow, 2.1, 1.1, vec2(0.37, 0.71));
  vec2 slope = (big.xy - 0.5) * 0.55 + (small.xy - 0.5) * 0.4 * uDetail;
  // Choppier where the water runs fast, calmer far away (fewer, smaller ripples alias less).
  slope *= uRipple * mix(0.7, 1.9, vTurb) * mix(1.0, 0.3, smoothstep(40.0, 260.0, dist));
  vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));

  float NdotV = clamp(dot(N, V), 0.0, 1.0);
  float F = 0.02 + 0.98 * pow(1.0 - NdotV, 5.0);
  vec3 R = reflect(-V, N);
  R.y = max(R.y, 0.03);
  vec3 sky = textureCube(uEnv, R).rgb;

  // Sun glitter: a sharp GGX lobe on the rippled normal, E D F / (4 N.V).
  vec3 H = normalize(uSunDir + V);
  float NdotH = max(dot(N, H), 0.0);
  float NdotL = dot(N, uSunDir);
  float a2 = 0.0036;
  float dd = NdotH * NdotH * (a2 - 1.0) + 1.0;
  float D = a2 / (PI * dd * dd);
  vec3 glitter = uSunLight * D * F / (4.0 * max(NdotV, 0.1)) * smoothstep(0.0, 0.1, NdotL);

  // The light that gets into the water: the sun's at its height, and the sky's.
  vec3 inLight = (uSunLight * max(uSunDir.y, 0.0) + uSkyLight) / PI;
  // The water's own colour, scattered back from inside it. Ripples facing the sun catch more of it.
  vec2 sunFlat = normalize(uSunDir.xz + vec2(1e-4));
  float shade = clamp(1.0 + dot(slope, sunFlat) * 2.2, 0.4, 1.8);
  vec3 scatter = uScatter * inLight * shade;
  // Thicker at grazing angles. Where it is thin the riverbed shows through (the bed's colour is already absorbed by
  // depth in the terrain).
  float thickness = vDepth / max(0.3, V.y);
  float body = 1.0 - exp(-thickness * uBody);

  // Foam: on fast, turbulent water and in a band along the shore, broken up by noise that travels with the flow.
  float noise = big.z * 0.55 + small.z * 0.45;
  float rapids = smoothstep(0.62, 0.9, noise + vTurb * 0.5 - 0.15) * smoothstep(0.05, 0.5, vTurb);
  float shore = (1.0 - smoothstep(0.06, 0.24, vDepth)) * smoothstep(0.58, 0.8, noise + 0.12);
  float foam = clamp(max(rapids, shore * 0.6), 0.0, 1.0);

  // Composed premultiplied: the bed shows through (1 - alpha) of the pixel.
  float alpha = body * (1.0 - F) + F;
  vec3 col = scatter * body * (1.0 - F) + sky * F + glitter;
  vec3 foamCol = uFoamAlbedo * inLight * (0.8 + 0.2 * max(NdotL, 0.0));
  col = mix(col, foamCol, foam);
  alpha = mix(alpha, 1.0, foam);
  // The edge where the water runs out on the bank fades instead of cutting off.
  float edge = smoothstep(0.0, 0.07, vDepth);
  col *= edge;
  alpha *= edge;

  #ifdef USE_FOG
    float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
    col = mix(col, fogColor * alpha, fogFactor);
  #endif

  gl_FragColor = vec4(col / max(alpha, 1e-4), alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb *= gl_FragColor.a;
}
`;

export class WaterView {
  readonly group = new Group();
  readonly material: ShaderMaterial;
  private readonly geometries: BufferGeometry[] = [];

  constructor(river: RiverField, envCube: Texture, ripples: Texture, detail: boolean) {
    this.material = new ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: UniformsUtils.merge([
        UniformsLib.fog,
        {
          uTime: { value: 0 },
          uSunDir: { value: null },
          uSunLight: { value: new Color() },
          uSkyLight: { value: new Color() },
          uEnv: { value: null },
          uRipples: { value: null },
          uScatter: { value: new Color() },
          uBody: { value: 0.75 },
          uRipple: { value: 1 },
          uFoamAlbedo: { value: 0.75 },
          uDetail: { value: detail ? 1 : 0 },
        },
      ]),
      fog: true,
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
    });
    // Textures go in after the merge: UniformsUtils.merge clones uniform values, and a texture must stay shared.
    this.material.uniforms.uEnv.value = envCube;
    this.material.uniforms.uRipples.value = ripples;
    const cols = 20;
    for (let s0 = -EXTEND_UP; s0 < river.length + EXTEND_DOWN; s0 += CHUNK * STEP) {
      const g = buildChunk(river, s0, CHUNK, cols);
      this.geometries.push(g);
      const mesh = new Mesh(g, this.material);
      mesh.renderOrder = 1;
      this.group.add(mesh);
    }
  }

  update(time: number, sunDir: Vector3, sunLight: Color, skyLight: Color): void {
    const u = this.material.uniforms;
    u.uTime.value = time;
    u.uSunDir.value = sunDir;
    u.uSunLight.value.copy(sunLight);
    u.uSkyLight.value.copy(skyLight);
    u.uScatter.value.setRGB(LOOK.waterR, LOOK.waterG, LOOK.waterB);
    u.uBody.value = LOOK.waterBody;
    u.uRipple.value = LOOK.ripples;
    u.uFoamAlbedo.value = LOOK.foam;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    this.material.dispose();
  }
}
