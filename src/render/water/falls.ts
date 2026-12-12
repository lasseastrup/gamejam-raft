// Waterfall curtains (docs/LOOK.md §2): the sheet of water from each lip down to its pool, along the parabola the
// field's numbers give (the water leaves the lip at the fall's speed and drops under gravity). Glassy and green where
// it leaves the lip, it streaks and turns white as it falls and breaks up, and it is ragged at its edges. Like the
// river it reads the scene copy, so what is behind the thin water shows through it.
import {
  BufferAttribute, BufferGeometry, Color, CustomBlending, DoubleSide, Group, Mesh, OneMinusSrcAlphaFactor, ShaderMaterial,
  SrcAlphaFactor, type Texture, UniformsLib, UniformsUtils, Vector2, Vector3, ZeroFactor,
} from 'three';
import { emptySample, type RiverField } from '../../sim/river/field.ts';
import { GRAVITY } from '../../sim/rules/world.ts';
import { LAYER_WATER } from '../layers.ts';
import { SHADOW_AT } from './material.ts';

/** m the curtain runs on below the pool's surface, so it meets the pool without a seam. */
const UNDER = 0.5;
const ROWS = 18;

const vertexShader = /* glsl */ `
attribute vec4 aCurtain;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vCurtain;
varying float vViewZ;
#include <common>
#include <shadowmap_pars_vertex>
void main() {
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vWorld = worldPosition.xyz;
  vNormal = normalize(normal);
  vCurtain = aCurtain;
  vec4 mvPosition = viewMatrix * worldPosition;
  vViewZ = -mvPosition.z;
  gl_Position = projectionMatrix * mvPosition;
  #ifdef USE_SHADOWMAP
    #if NUM_SUN_LIGHT_SHADOWS > 0
      vSunShadowWorldPosition = vec4(worldPosition.xyz, -mvPosition.z);
      vSunShadowWorldNormal = normal;
    #endif
    #if NUM_DIR_LIGHT_SHADOWS > 0
      #pragma unroll_loop_start
      for (int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i++) {
        vDirectionalShadowCoord[i] = directionalShadowMatrix[i] * worldPosition;
      }
      #pragma unroll_loop_end
    #endif
  #endif
}
`;

const fragmentShader = /* glsl */ `
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunLight;
uniform vec3 uSkyLight;
uniform samplerCube uEnv;
uniform sampler2D uFoamTex;
uniform sampler2D uNormals;
uniform sampler2D uScene;
uniform vec2 uResolution;
uniform vec3 uAbsorb;
uniform vec3 uScatter;
uniform float uFoamAlbedo;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vCurtain;
varying float vViewZ;

#include <common>
#include <packing>
#include <shadowmap_pars_fragment>
${SHADOW_AT}

void main() {
  // vCurtain: how far down the fall (0 at the lip, 1 at the pool), across it (-1 to 1), how much water spills over
  // the lip there (0 where the lip runs into the bank), and seconds since the water there left the lip. Patterns ride
  // on that time, so they fall with the water and stretch as it speeds up, as streaks do.
  float down = vCurtain.x, across = vCurtain.y, spill = vCurtain.z, tau = vCurtain.w;
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 N = normalize(vNormal);
  if (dot(N, V) < 0.0) N = -N;

  // Streaks: the foam's lace drawn out down the fall, sliding at the water's speed, two layers at two scales, with
  // their contrast raised so the sheet reads as ropes of white water with darker glassy gaps between them.
  vec2 p = vec2(across * 9.0, 0.0);
  float s1 = texture2D(uFoamTex, vec2(p.x / 2.6, (tau - uTime) * 0.45)).r;
  float s2 = texture2D(uFoamTex, vec2(p.x / 1.2 + 0.37, (tau - uTime * 1.1) * 0.9)).r;
  float streak = clamp((s1 * 0.6 + s2 * 0.4 - 0.45) * 2.2 + 0.5, 0.0, 1.0);
  // Columns that break up sooner than their neighbours, so the white does not start on a ruled line.
  float column = texture2D(uFoamTex, vec2(across * 2.3, 0.37)).r;
  // The sheet leaves the lip glassy and breaks up into white as it falls; at the bottom it is all white.
  float aerated = smoothstep(-0.05, 0.75, down + (column - 0.45) * 0.5);
  float white = smoothstep(1.0 - aerated, 1.0 - aerated + 0.2, streak);
  white = max(white, smoothstep(0.75, 1.0, down) * 0.9);
  // A curl of white right at the lip, where the water breaks over the edge.
  white = max(white, (1.0 - smoothstep(0.0, 0.05, down)) * smoothstep(0.3, 0.7, s2) * 0.7);

  // The glassy water: what is behind it, bent a little and tinted by the thin sheet, plus the sky's reflection.
  vec2 uv = gl_FragCoord.xy / uResolution;
  vec2 bend = (texture2D(uNormals, vec2(across * 3.0, (tau - uTime) * 1.4)).xy - 0.5) * 0.04;
  vec3 behind = texture2D(uScene, uv + bend).rgb;
  vec3 T = exp(-uAbsorb * 0.6);
  float shadow = sunShadowAt(vWorld, vViewZ);
  vec3 inLight = (uSunLight * max(uSunDir.y, 0.0) * shadow + uSkyLight) / PI;
  vec3 glass = behind * T + uScatter * inLight * 3.0;
  float F = 0.02 + 0.98 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
  glass = mix(glass, textureLod(uEnv, reflect(-V, N), 2.0).rgb, F);

  // The white water, lit from in front and glowing where the sun is behind the thin spray.
  float lit = max(dot(N, uSunDir), 0.0) * 0.7 + 0.3;
  float back = pow(max(dot(V, -uSunDir), 0.0), 4.0) * 0.6;
  vec3 foam = uFoamAlbedo * (uSunLight * (lit + back) * shadow + uSkyLight * 1.2) / PI;
  vec3 col = mix(glass, foam * mix(0.8, 1.05, streak), white);

  // Ragged at the edges: the sheet thins and tears into strands. Blended over what the water pass has drawn already
  // (the river's surface, which the scene copy does not hold), so a thin edge never shows the bed through the water.
  float edge = (1.0 - smoothstep(0.82, 1.0, abs(across) + (streak - 0.5) * 0.25)) * smoothstep(0.0, 1.0, spill + (streak - 0.5) * 0.4);
  gl_FragColor = vec4(col, edge);
}
`;

export class FallsView {
  readonly group = new Group();
  readonly material: ShaderMaterial;
  private readonly geometries: BufferGeometry[] = [];

  constructor(river: RiverField) {
    this.material = new ShaderMaterial({
      name: 'Waterfall',
      vertexShader,
      fragmentShader,
      uniforms: UniformsUtils.merge([
        UniformsLib.lights,
        {
          uTime: { value: 0 }, uSunDir: { value: new Vector3(0, 1, 0) }, uSunLight: { value: new Color() },
          uSkyLight: { value: new Color() }, uEnv: { value: null }, uFoamTex: { value: null }, uNormals: { value: null },
          uScene: { value: null }, uResolution: { value: new Vector2(1, 1) }, uAbsorb: { value: new Vector3() },
          uScatter: { value: new Color() }, uFoamAlbedo: { value: 0.75 },
        },
      ]),
      lights: true,
      side: DoubleSide,
      // Over the river's surface, after it: colour by the sheet's cover; alpha (where the composite puts its ambient
      // occlusion) cleared where the sheet covers, as the water clears it.
      transparent: true,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: SrcAlphaFactor,
      blendDst: OneMinusSrcAlphaFactor,
      blendSrcAlpha: ZeroFactor,
      blendDstAlpha: OneMinusSrcAlphaFactor,
    });
    for (const fall of river.falls) {
      const g = curtainGeometry(river, fall);
      this.geometries.push(g);
      const mesh = new Mesh(g, this.material);
      mesh.layers.set(LAYER_WATER);
      this.group.add(mesh);
    }
  }

  get count(): number {
    return this.geometries.length;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    this.material.dispose();
  }
}

/** Shares the river material's light, look and frame uniforms by value. */
export function syncFalls(falls: FallsView, water: ShaderMaterial, env: Texture | null): void {
  const f = falls.material.uniforms, w = water.uniforms;
  f.uTime.value = w.uTime.value;
  (f.uSunDir.value as Vector3).copy(w.uSunDir.value as Vector3);
  (f.uSunLight.value as Color).copy(w.uSunLight.value as Color);
  (f.uSkyLight.value as Color).copy(w.uSkyLight.value as Color);
  f.uEnv.value = env;
  f.uFoamTex.value = w.uFoamTex.value;
  f.uNormals.value = w.uNormals.value;
  f.uScene.value = w.uScene.value;
  (f.uResolution.value as Vector2).copy(w.uResolution.value as Vector2);
  (f.uAbsorb.value as Vector3).copy(w.uAbsorb.value as Vector3);
  (f.uScatter.value as Color).copy(w.uScatter.value as Color);
  f.uFoamAlbedo.value = w.uFoamAlbedo.value;
}

/** The sheet from a fall's lip at (x, z), facing downstream (tx, tz), `halfWidth` either side, falling `drop` from `top`. */
function curtainGeometry(river: RiverField, fall: RiverField['falls'][number]): BufferGeometry {
  const { x, z, tx, tz, halfWidth, top, drop, speed } = fall;
  const cols = Math.max(8, Math.round((2 * halfWidth) / 0.7));
  // How much water goes over the lip across it: where the bank is higher than the water just above the lip, none,
  // so the sheet's ends do not hang in the air beside the bank.
  const spill = new Float32Array(cols + 1);
  const probe = emptySample();
  for (let k = 0; k <= cols; k++) {
    const d = (-1 + (2 * k) / cols) * halfWidth * 0.97;
    river.sample(x - tz * d - tx * 0.6, z + tx * d - tz * 0.6, probe, -1);
    const depth = probe.inChannel ? probe.surfaceY - probe.groundY : 0;
    spill[k] = Math.min(1, Math.max(0, (depth - 0.05) / 0.3));
  }
  const tEnd = Math.sqrt((2 * (drop + UNDER)) / GRAVITY);
  const n = (ROWS + 1) * (cols + 1);
  const pos = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  const curtain = new Float32Array(n * 4);
  // Right of downstream is (-tz, tx).
  const rx = -tz, rz = tx;
  for (let j = 0; j <= ROWS; j++) {
    // Rows closer together near the lip, where the sheet bends most.
    const f = Math.pow(j / ROWS, 1.3);
    const t = f * tEnd;
    const ahead = speed * t, y = top - 0.5 * GRAVITY * t * t;
    // The path's direction: speed along the river, gt down. The normal is square to it, toward the downstream side.
    const vy = -GRAVITY * t, len = Math.hypot(speed, vy);
    const ny = speed / len, nf = -vy / len;
    for (let k = 0; k <= cols; k++) {
      const u = -1 + (2 * k) / cols;
      const d = u * halfWidth * 0.97;
      const v = j * (cols + 1) + k;
      pos[v * 3] = x + rx * d + tx * ahead;
      pos[v * 3 + 1] = y;
      pos[v * 3 + 2] = z + rz * d + tz * ahead;
      nor[v * 3] = tx * nf;
      nor[v * 3 + 1] = ny;
      nor[v * 3 + 2] = tz * nf;
      curtain[v * 4] = f;
      curtain[v * 4 + 1] = u;
      curtain[v * 4 + 2] = spill[k];
      curtain[v * 4 + 3] = t;
    }
  }
  const index: number[] = [];
  for (let j = 0; j < ROWS; j++) {
    for (let k = 0; k < cols; k++) {
      const a = j * (cols + 1) + k, b = a + 1, c = a + cols + 1, d = c + 1;
      index.push(a, c, b, b, c, d);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(nor, 3));
  g.setAttribute('aCurtain', new BufferAttribute(curtain, 4));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}
