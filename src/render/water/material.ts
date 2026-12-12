// The river's material: our own lighting for water (docs/LOOK.md §2). It is drawn after the opaque scene, reading a
// copy of it (colour, and depth in the alpha) for refraction, depth colour, the shore's fade, caustics on whatever
// lies under the water, and screen-space reflections; the sky's cube for everything SSR cannot find.
//
// Lighting is in the sky's units (docs/LOOK.md §3): the sun's light on a surface facing it, the sky's on a level
// one. The output is linear HDR; fog, tone mapping and grading happen in the post pipeline. Alpha is 0, which tells
// the composite pass this pixel is water (no ambient occlusion on it).
import { Color, Matrix4, ShaderMaterial, UniformsLib, UniformsUtils, Vector2, Vector3, Vector4 } from 'three';

export const WATER_DEBUG = ['off', 'flow', 'thickness', 'foam', 'reflection', 'normals', 'caustics', 'ripples'] as const;
export type WaterDebug = (typeof WATER_DEBUG)[number];

const vertexShader = /* glsl */ `
attribute vec3 aField;
attribute vec2 aRiver;
varying vec3 vWorld;
varying vec3 vField;
varying vec2 vRiver;
varying float vViewZ;
#include <common>
#include <shadowmap_pars_vertex>
void main() {
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vWorld = worldPosition.xyz;
  vField = aField;
  vRiver = aRiver;
  vec4 mvPosition = viewMatrix * worldPosition;
  vViewZ = -mvPosition.z;
  gl_Position = projectionMatrix * mvPosition;
  #ifdef USE_SHADOWMAP
    #if NUM_SUN_LIGHT_SHADOWS > 0
      vSunShadowWorldPosition = vec4(worldPosition.xyz, -mvPosition.z);
      vSunShadowWorldNormal = vec3(0.0, 1.0, 0.0);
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

/** The sun's shadow at any world point (not just this fragment's): for the water itself and for what lies under it. */
export const SHADOW_AT = /* glsl */ `
#if defined(USE_SHADOWMAP) && NUM_SUN_LIGHT_SHADOWS > 0
float sunShadowAt(vec3 wp, float viewDepth) {
  vec4 p = vec4(wp, 1.0);
  float shadow = 1.0;
  for (int i = SUN_LIGHT_CASCADES - 1; i >= 0; i--) {
    vec4 cascade = sunShadowCascade[i];
    if (viewDepth >= cascade.x && viewDepth < cascade.y) {
      float s = getShadow(sunShadowMap[0], sunLightShadows[0].shadowMapSize, sunLightShadows[0].shadowIntensity,
        sunLightShadows[0].shadowBias, sunLightShadows[0].shadowRadius, sunShadowMatrix[i] * p);
      shadow = mix(s, shadow, smoothstep(cascade.z, cascade.y, viewDepth));
    }
  }
  return shadow;
}
#elif defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
uniform mat4 directionalShadowMatrix[NUM_DIR_LIGHT_SHADOWS];
float sunShadowAt(vec3 wp, float viewDepth) {
  return getShadow(directionalShadowMap[0], directionalLightShadows[0].shadowMapSize,
    directionalLightShadows[0].shadowIntensity, directionalLightShadows[0].shadowBias,
    directionalLightShadows[0].shadowRadius, directionalShadowMatrix[0] * vec4(wp, 1.0));
}
#else
float sunShadowAt(vec3 wp, float viewDepth) { return 1.0; }
#endif
`;

const fragmentShader = /* glsl */ `
precision highp sampler2DArray;
// three declares the projection only for vertex shaders; the reflection march needs it here too.
uniform mat4 projectionMatrix;
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunLight;
uniform vec3 uSkyLight;
uniform samplerCube uEnv;
uniform float uEnvLod;
uniform sampler2D uNormals;
uniform sampler2D uFoamTex;
uniform sampler2D uCaustics;
uniform highp sampler2DArray uField;
uniform sampler2D uScene;
uniform vec2 uResolution;
uniform mat4 uCameraWorld;
uniform vec2 uProjScale;
uniform sampler2D uRipples;
uniform vec4 uRippleRect;
uniform vec2 uRippleTexel;
uniform vec3 uAbsorb;
uniform vec3 uScatter;
uniform float uDown;
uniform float uRipple;
uniform float uDetail;
uniform float uRefract;
uniform float uRoughness;
uniform float uFoamAlbedo;
uniform float uFoamAmount;
uniform float uFoamScale;
uniform float uCaustic;
uniform float uShoreFade;
uniform float uSSR;
uniform float uSSRSteps;
uniform float uGlint;
uniform float uReflect;
uniform float uWake;
uniform int uDebug;
varying vec3 vWorld;
varying vec3 vField;
varying vec2 vRiver;
varying float vViewZ;

#include <common>
#include <packing>
#include <shadowmap_pars_fragment>
${SHADOW_AT}

// Two-phase flow mapping: two copies of a texture slide along the flow, each fading out as it resets, so the pattern
// moves at the water's speed forever without stretching.
vec4 flowSample(sampler2D tex, vec2 p, vec2 flow, float tile, float period, vec2 offset) {
  float t = uTime / period;
  float ph0 = fract(t);
  float ph1 = fract(t + 0.5);
  float w = abs(ph0 - 0.5) * 2.0;
  vec4 a = texture2D(tex, (p - flow * ph0 * period) / tile + offset);
  vec4 b = texture2D(tex, (p - flow * ph1 * period) / tile + offset + vec2(0.5, 0.25));
  return mix(a, b, w);
}

vec3 viewPosAt(vec2 uv, float z) {
  return vec3((uv * 2.0 - 1.0) * uProjScale * z, -z);
}

vec3 worldAt(vec2 uv, float z) {
  return (uCameraWorld * vec4(viewPosAt(uv, z), 1.0)).xyz;
}

float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

// Screen-space reflection: march the reflected ray through the scene copy's depth until it passes behind something.
// Returns the colour found and, in .a, how far to trust it.
vec4 traceReflection(vec3 P, vec3 R) {
  vec3 vp = (viewMatrix * vec4(P, 1.0)).xyz;
  vec3 vr = normalize(mat3(viewMatrix) * R);
  float t = 0.25 + 0.35 * ign(gl_FragCoord.xy);
  vec2 hitUv = vec2(-1.0);
  float lastT = 0.0;
  for (int i = 0; i < 40; i++) {
    if (float(i) >= uSSRSteps) break;
    vec3 q = vp + vr * t;
    if (q.z > -0.35) break;
    vec4 clip = projectionMatrix * vec4(q, 1.0);
    vec2 suv = clip.xy / clip.w * 0.5 + 0.5;
    if (suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0) break;
    float sceneZ = textureLod(uScene, suv, 0.0).a;
    float rayZ = -q.z;
    float slack = max(0.6, t * 0.12);
    if (rayZ > sceneZ && rayZ - sceneZ < slack) {
      // Halve back toward the last point in front, for a clean edge.
      float a = lastT, b = t;
      for (int k = 0; k < 4; k++) {
        float m = 0.5 * (a + b);
        vec3 qm = vp + vr * m;
        vec4 cm = projectionMatrix * vec4(qm, 1.0);
        vec2 um = cm.xy / cm.w * 0.5 + 0.5;
        if (-qm.z > textureLod(uScene, um, 0.0).a) { b = m; suv = um; } else { a = m; }
      }
      hitUv = suv;
      break;
    }
    lastT = t;
    t *= 1.22;
  }
  if (hitUv.x < 0.0) return vec4(0.0);
  vec2 edge = smoothstep(0.0, 0.08, hitUv) * (1.0 - smoothstep(0.92, 1.0, hitUv));
  float trust = edge.x * edge.y * (1.0 - smoothstep(60.0, 110.0, t));
  return vec4(textureLod(uScene, hitUv, 0.0).rgb, trust);
}

void main() {
  vec3 toEye = cameraPosition - vWorld;
  float dist = length(toEye);
  vec3 V = toEye / dist;

  vec4 field = texture(uField, vField);
  vec2 flow = field.xy;
  float speed = length(flow);
  float turb = field.z;

  // Ripples at two scales, sliding with the water. Choppier where it churns, calmer far away (fewer, smaller
  // ripples alias less).
  vec4 big = flowSample(uNormals, vWorld.xz, flow, 7.0, 1.7, vec2(0.0));
  vec4 small = flowSample(uNormals, vWorld.xz, flow, 2.1, 1.1, vec2(0.37, 0.71));
  vec2 slope = (big.xy - 0.5) * 0.55 + (small.xy - 0.5) * 0.4 * uDetail;
  slope *= uRipple * mix(0.7, 2.1, turb) * mix(1.0, 0.35, smoothstep(40.0, 260.0, dist));

  // Wakes and splashes from the ripple simulation around the raft.
  float wakeFoam = 0.0;
  vec2 rippleSlope = vec2(0.0);
  if (uRippleRect.w > 0.0) {
    vec2 ruv = (vWorld.xz - uRippleRect.xy) / uRippleRect.z + 0.5;
    if (ruv.x > 0.0 && ruv.x < 1.0 && ruv.y > 0.0 && ruv.y < 1.0) {
      vec4 c = texture2D(uRipples, ruv);
      float hx = texture2D(uRipples, ruv + vec2(uRippleTexel.x, 0.0)).x - texture2D(uRipples, ruv - vec2(uRippleTexel.x, 0.0)).x;
      float hz = texture2D(uRipples, ruv + vec2(0.0, uRippleTexel.y)).x - texture2D(uRipples, ruv - vec2(0.0, uRippleTexel.y)).x;
      vec2 border = smoothstep(0.0, 0.1, ruv) * (1.0 - smoothstep(0.9, 1.0, ruv));
      float fade = border.x * border.y;
      rippleSlope = vec2(hx, hz) / (2.0 * uRippleTexel * uRippleRect.z) * fade * uWake;
      wakeFoam = clamp(c.z, 0.0, 1.0) * fade;
    }
  }
  slope += rippleSlope;
  vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
  float NdotV = clamp(dot(N, V), 0.0, 1.0);

  // What is under the water, from the scene copy: bent by the surface's tilt (more through thicker water), unless
  // that would pick up something standing in front of the water.
  vec2 uv = gl_FragCoord.xy / uResolution;
  vec4 straight = texture2D(uScene, uv);
  float thickZ = max(straight.a - vViewZ, 0.0);
  vec2 uvR = uv + slope * uRefract * min(thickZ, 2.0) / max(vViewZ, 1.0);
  vec4 seen = texture2D(uScene, uvR);
  if (seen.a < vViewZ) { uvR = uv; seen = straight; }
  vec3 B = worldAt(uvR, seen.a);
  float path = min(distance(B, vWorld), 60.0);
  float depthBelow = max(vWorld.y - B.y, 0.0);

  float shadowHere = sunShadowAt(vWorld, vViewZ);
  float sunUp = max(uSunDir.y, 0.0);
  vec3 inLight = (uSunLight * sunUp * shadowHere + uSkyLight) / PI;

  // Caustics on whatever is seen under the water: the sun focused by the ripples, strongest a little under the
  // surface and fading with depth, gone in shadow.
  float caustic = 0.0;
  if (uCaustic > 0.0) {
    float c1 = texture2D(uCaustics, (B.xz + vec2(uTime * 0.13, uTime * 0.07)) / 4.3).r;
    float c2 = texture2D(uCaustics, (B.xz * 1.37 + vec2(-uTime * 0.09, uTime * 0.12)) / 4.3 + 0.37).r;
    float web = min(c1, c2) * 4.0;
    float reach = smoothstep(0.02, 0.35, depthBelow) * exp(-depthBelow * 0.45);
    float lit = sunShadowAt(B, seen.a) * smoothstep(0.0, 0.25, uSunDir.y);
    caustic = (web - 0.55) * reach * lit * uCaustic;
  }

  // Beer–Lambert: light from what is seen loses colour over its path through the water (and on its way down to it),
  // and the water's own colour, scattered back from the body, takes its place.
  vec3 T = exp(-uAbsorb * path);
  vec3 Tdown = exp(-uAbsorb * depthBelow * uDown);
  vec3 refracted = seen.rgb * max(1.0 + caustic, 0.0) * T * Tdown + uScatter * inLight * (1.0 - T);

  // Reflection: the sky's cube, and the banks, trees and raft found by tracing the copy.
  vec3 R = reflect(-V, N);
  R.y = max(R.y, 0.02);
  vec3 sky = textureLod(uEnv, R, uEnvLod).rgb;
  vec4 traced = vec4(0.0);
  if (uSSR > 0.0) {
    traced = traceReflection(vWorld, normalize(R));
    traced.a *= uSSR;
  }
  vec3 reflection = mix(sky, traced.rgb, traced.a) * uReflect;
  float F = 0.02 + 0.98 * pow(1.0 - NdotV, 5.0);

  // Sun glitter: a sharp GGX lobe on the rippled normal.
  vec3 H = normalize(uSunDir + V);
  float NdotH = max(dot(N, H), 0.0);
  float NdotL = max(dot(N, uSunDir), 0.0);
  float a2 = uRoughness * uRoughness * uRoughness * uRoughness;
  float dd = NdotH * NdotH * (a2 - 1.0) + 1.0;
  float D = a2 / (PI * dd * dd);
  float FH = 0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0);
  vec3 glint = uSunLight * shadowHere * D * FH * NdotL / max(4.0 * NdotL * NdotV, 0.05) * smoothstep(0.0, 0.08, NdotL) * uGlint;

  vec3 col = mix(refracted, reflection, F) + glint;

  // Foam: where the field says white water (rocks, rapids, fast thin water), at the shore where water runs over
  // the edge, and in the wakes. Its lace slides with the flow and the thin edges erode away.
  float shoreFoam = (1.0 - smoothstep(0.0, 0.35, path)) * smoothstep(0.4, 1.8, speed) * 0.7;
  float amount = clamp(max(max(field.w * uFoamAmount, shoreFoam), wakeFoam), 0.0, 1.0);
  float foam = 0.0;
  if (amount > 0.01) {
    vec2 dir = speed > 0.05 ? flow / speed : vec2(0.0, -1.0);
    // Stretched along the flow, so foam trails into streaks.
    vec2 p = vec2(dot(vWorld.xz, dir) * 0.45, dot(vWorld.xz, vec2(-dir.y, dir.x)));
    vec2 f2 = vec2(speed, 0.0) * 0.45;
    float lace = flowSample(uFoamTex, p, f2, 3.2 * uFoamScale, 2.3, vec2(0.0)).r;
    float lace2 = flowSample(uFoamTex, p * 2.3, f2 * 2.3, 3.2 * uFoamScale, 1.6, vec2(0.21, 0.63)).r;
    float l = lace * 0.65 + lace2 * 0.35;
    foam = smoothstep(1.0 - amount, 1.0 - amount + 0.22, l) * smoothstep(0.0, 0.15, amount);
  }
  vec3 foamCol = uFoamAlbedo * (uSunLight * max(dot(normalize(N + vec3(0.0, 1.5, 0.0)), uSunDir), 0.0) * shadowHere + uSkyLight) / PI;
  col = mix(col, foamCol, foam);

  // The shore: where the water thins out to nothing it fades into the bank instead of ending in a line.
  float edge = smoothstep(0.0, uShoreFade, path);
  col = mix(straight.rgb, col, edge);

  if (uDebug == 1) col = vec3(0.5 + flow * 0.12, turb).xzy * 4.0;
  else if (uDebug == 2) col = vec3(path * 0.25, depthBelow * 0.25, edge) * 4.0;
  else if (uDebug == 3) col = vec3(amount, foam, field.w) * 4.0;
  else if (uDebug == 4) col = vec3(traced.a, F, 0.0) * 4.0;
  else if (uDebug == 5) col = (N * 0.5 + 0.5) * 4.0;
  else if (uDebug == 6) col = vec3(max(caustic, 0.0) + 0.1) * 4.0;
  else if (uDebug == 7) col = vec3(0.5 + rippleSlope * 2.0, wakeFoam) * 4.0;

  gl_FragColor = vec4(col, 0.0);
}
`;

export interface WaterUniforms {
  [name: string]: { value: unknown };
}

export function waterMaterial(): ShaderMaterial {
  const material = new ShaderMaterial({
    name: 'Water',
    vertexShader,
    fragmentShader,
    uniforms: UniformsUtils.merge([
      UniformsLib.lights,
      {
        uTime: { value: 0 },
        uSunDir: { value: new Vector3(0, 1, 0) },
        uSunLight: { value: new Color() },
        uSkyLight: { value: new Color() },
        uEnv: { value: null },
        uEnvLod: { value: 0 },
        uNormals: { value: null },
        uFoamTex: { value: null },
        uCaustics: { value: null },
        uField: { value: null },
        uScene: { value: null },
        uResolution: { value: new Vector2(1, 1) },
        uCameraWorld: { value: new Matrix4() },
        uProjScale: { value: new Vector2(1, 1) },
        uRipples: { value: null },
        uRippleRect: { value: new Vector4(0, 0, 64, 0) },
        uRippleTexel: { value: new Vector2(1 / 256, 1 / 256) },
        uAbsorb: { value: new Vector3() },
        uScatter: { value: new Color() },
        uDown: { value: 1 },
        uRipple: { value: 1 },
        uDetail: { value: 1 },
        uRefract: { value: 1 },
        uRoughness: { value: 0.08 },
        uFoamAlbedo: { value: 0.75 },
        uFoamAmount: { value: 1 },
        uFoamScale: { value: 1 },
        uCaustic: { value: 1 },
        uShoreFade: { value: 0.12 },
        uSSR: { value: 1 },
        uSSRSteps: { value: 24 },
        uGlint: { value: 1 },
        uReflect: { value: 1 },
        uWake: { value: 1 },
        uDebug: { value: 0 },
      },
    ]),
    lights: true,
    fog: false,
  });
  return material;
}
