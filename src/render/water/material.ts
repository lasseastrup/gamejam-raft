// The river's material: our own lighting for water (docs/LOOK.md §2). It is drawn after the opaque scene, reading a
// copy of it (colour, and depth in the alpha) for refraction, depth colour, the shore's fade, caustics on whatever
// lies under the water, and screen-space reflections; the sky's cube for everything SSR cannot find.
//
// Lighting is in the sky's units (docs/LOOK.md §3): the sun's light on a surface facing it, the sky's on a level
// one. The output is linear HDR; fog, tone mapping and grading happen in the post pipeline. Alpha is 0, which tells
// the composite pass this pixel is water (no ambient occlusion on it).
import { Color, Matrix4, ShaderMaterial, UniformsLib, UniformsUtils, Vector2, Vector3, Vector4 } from 'three';
import { LANTERN_DECAY } from '../lanterns.ts';
import { STANDING_WAVE_GLSL } from './waveGlsl.ts';

export const WATER_DEBUG = ['off', 'flow', 'thickness', 'foam', 'reflection', 'normals', 'caustics', 'ripples', 'waves'] as const;
export type WaterDebug = (typeof WATER_DEBUG)[number];

const vertexShader = /* glsl */ `
attribute vec3 aField;
attribute vec2 aRiver;
attribute vec4 aWave;
attribute vec3 aFrame;
varying vec3 vWorld;
varying vec3 vField;
varying vec2 vRiver;
varying vec4 vWave;
varying vec3 vFrame;
varying float vViewZ;
#include <common>
#include <shadowmap_pars_vertex>
${STANDING_WAVE_GLSL}
void main() {
  vec3 p = position;
  // The standing waves, from the sim's own formula: the vertex holds the mean surface.
  p.y += standingWave(aWave.x, aWave.y, clamp(aWave.z, -1.0, 1.0));
  vec4 worldPosition = modelMatrix * vec4(p, 1.0);
  vWorld = worldPosition.xyz;
  vField = aField;
  vRiver = aRiver;
  vWave = aWave;
  vFrame = aFrame;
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
uniform float uCausticLayers;
uniform float uShoreFade;
uniform float uSSR;
uniform float uSSRSteps;
uniform float uGlint;
uniform float uReflect;
uniform float uWake;
uniform int uDebug;
// The river's whirlpools (river/field.ts Whirlpool): x, z, core, reach; dip, speed, sense, and a spare.
uniform vec4 uWhirlA[MAX_WHIRLPOOLS];
uniform vec4 uWhirlB[MAX_WHIRLPOOLS];
uniform int uWhirls;
// The raft's lanterns (render/lanterns.ts): each one's place in the world (w: how far it reaches) and its light; the
// first uLamps of them are lit.
uniform vec4 uLampPos[MAX_LAMPS];
uniform vec3 uLampLight[MAX_LAMPS];
uniform int uLamps;
varying vec3 vWorld;
varying vec3 vField;
varying vec2 vRiver;
varying vec4 vWave;
varying vec3 vFrame;
varying float vViewZ;

#include <common>
#include <packing>
#include <shadowmap_pars_fragment>
${SHADOW_AT}
${STANDING_WAVE_GLSL}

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

// The foam lace (G of the foam texture, ranked so its values spread evenly over 0-1), slid along the flow as
// flowSample does. Two copies blended bunch toward the middle, which would thin the foam half-way through each
// period, so the blend is spread back out.
float laceSample(vec2 p, vec2 flow, float tile, float period, vec2 offset) {
  float t = uTime / period;
  float ph0 = fract(t);
  float ph1 = fract(t + 0.5);
  float w = abs(ph0 - 0.5) * 2.0;
  float a = texture2D(uFoamTex, (p - flow * ph0 * period) / tile + offset).g;
  float b = texture2D(uFoamTex, (p - flow * ph1 * period) / tile + offset + vec2(0.5, 0.25)).g;
  return 0.5 + (mix(a, b, w) - 0.5) / sqrt(w * w + (1.0 - w) * (1.0 - w));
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

// The whirlpools' hollows, as river/polyline.ts swirl() has them (Rankine, faded toward the reach): their slope at p,
// for the normal (the mesh is too coarse to bend the light round the bowl), leaned half as much again so the shallow
// bowl reads. Into foam: thin streaks winding in toward each eye along the water's own spiral (it turns round the eye
// as it draws in), turning with the core.
vec2 whirlpools(vec2 p, inout float foam) {
  vec2 slope = vec2(0.0);
  for (int i = 0; i < MAX_WHIRLPOOLS; i++) {
    if (i >= uWhirls) break;
    vec4 a = uWhirlA[i];
    vec4 b = uWhirlB[i];
    vec2 d = p - a.xy;
    float r = length(d);
    if (r >= a.w) continue;
    float core = a.z, halfReach = a.w * 0.5, dip = b.x;
    float fade = 1.0, dFade = 0.0;
    if (r > halfReach) {
      float t = (r - halfReach) / halfReach;
      fade = 1.0 - t * t * (3.0 - 2.0 * t);
      dFade = -6.0 * t * (1.0 - t) / halfReach;
    }
    float rc2 = core * core, r2 = max(r * r, 1e-6);
    float hollow = r < core ? -dip * (1.0 - r2 / (2.0 * rc2)) : -dip * rc2 / (2.0 * r2);
    float dHollow = r < core ? dip * r / rc2 : dip * rc2 / (r2 * r);
    slope += 1.5 * (dHollow * fade + hollow * dFade) / max(r, 1e-4) * d;
    // The water itself goes round in nearly closed circles (its inward pull is slight), so the streaks are drawn wound
    // into a looser spiral that reads as a whirlpool's arms. They turn at half the core's rate, and each breaks off and
    // starts again along its length.
    float theta = atan(d.y, d.x);
    float spin = b.y / core;
    float lr = log(max(r, 0.05) / core);
    float arm = 5.0 * (theta - b.z * (lr * 2.3 + spin * 0.5 * uTime));
    float streak = pow(0.5 + 0.5 * cos(arm), 5.0) * (0.55 + 0.45 * sin(lr * 9.0 + arm * 0.4 + 1.7));
    float band = smoothstep(0.15, 0.7, r / core) * (1.0 - smoothstep(1.0, 2.3, r / core));
    foam = max(foam, streak * band * fade * 0.6 * clamp(b.y / 2.0, 0.0, 1.0));
  }
  return slope;
}

void main() {
  vec3 toEye = cameraPosition - vWorld;
  float dist = length(toEye);
  vec3 V = toEye / dist;

  vec4 field = texture(uField, vField);
  vec2 flow = field.xy;
  float speed = length(flow);
  float turb = field.z;
  // The standing waves: how high this point stands on its wave (crests are where the water turns white and lets
  // light through).
  float amp = vWave.x;
  float rise = amp > 0.0 ? standingWave(amp, vWave.y, clamp(vWave.z, -1.0, 1.0)) : 0.0;
  float crest = amp > 0.02 ? clamp(rise / amp, 0.0, 1.0) : 0.0;
  // Below a fall the water boils: churning but going nowhere.
  float boil = turb * (1.0 - smoothstep(0.6, 1.8, speed));

  // Ripples at two scales, sliding with the water. Choppier where it churns and on the waves, calmer far away (fewer,
  // smaller ripples alias less).
  vec4 big = flowSample(uNormals, vWorld.xz, flow, 7.0, 1.7, vec2(0.0));
  vec4 small = flowSample(uNormals, vWorld.xz, flow, 2.1, 1.1, vec2(0.37, 0.71));
  vec2 slope = (big.xy - 0.5) * 0.55 + (small.xy - 0.5) * 0.4 * uDetail;
  float chop = mix(0.7, 2.3, turb) + amp * 2.5;
  slope *= uRipple * chop * mix(1.0, 0.35, smoothstep(40.0, 260.0, dist));
  if (boil > 0.05) {
    // Domes of upwelling water, rising and spreading, at two sizes drifting different ways.
    vec2 b1 = texture2D(uNormals, vWorld.xz / 4.5 + vec2(sin(uTime * 0.31), cos(uTime * 0.23)) * 0.35).xy - 0.5;
    vec2 b2 = texture2D(uNormals, vWorld.xz / 2.2 + vec2(cos(uTime * 0.41), sin(uTime * 0.37)) * 0.5 + 0.3).xy - 0.5;
    slope += (b1 * 0.65 + b2 * 0.4) * boil;
  }
  slope += amp > 0.0 ? standingWaveSlope(vWave, vFrame) : vec2(0.0);
  float whirlFoam = 0.0;
  if (uWhirls > 0) slope += whirlpools(vWorld.xz, whirlFoam);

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
  // The bend saturates on steep chop, or rough water smears what is under it sideways.
  vec2 bendSlope = slope / (1.0 + length(slope) * 1.5);
  vec2 uvR = uv + bendSlope * uRefract * min(thickZ, 2.0) / max(vViewZ, 1.0);
  vec4 seen = texture2D(uScene, uvR);
  if (seen.a < vViewZ) { uvR = uv; seen = straight; }
  vec3 B = worldAt(uvR, seen.a);
  float path = min(distance(B, vWorld), 60.0);
  float depthBelow = max(vWorld.y - B.y, 0.0);

  float shadowHere = sunShadowAt(vWorld, vViewZ);
  float sunUp = max(uSunDir.y, 0.0);
  vec3 inLight = (uSunLight * sunUp * shadowHere + uSkyLight) / PI;

  // The lanterns, falling off as three's point lights do: their light on the water as on a level surface, and their
  // glints, the lamp mirrored in the ripples as the sun's glitter is.
  vec3 lampIn = vec3(0.0);
  vec3 lampGlint = vec3(0.0);
  for (int i = 0; i < MAX_LAMPS; i++) {
    if (i >= uLamps) break;
    vec3 toLamp = uLampPos[i].xyz - vWorld;
    float d = length(toLamp);
    float reach = uLampPos[i].w;
    if (d >= reach) continue;
    vec3 L = toLamp / d;
    float window = 1.0 - pow(d / reach, 4.0);
    vec3 E = uLampLight[i] * window * window / max(pow(d, LAMP_DECAY), 0.01);
    lampIn += E * max(L.y, 0.0);
    vec3 Hl = normalize(L + V);
    float nh = max(dot(N, Hl), 0.0);
    float nl = max(dot(N, L), 0.0);
    float al = uRoughness * uRoughness * 2.25;
    al *= al;
    float dl = nh * nh * (al - 1.0) + 1.0;
    float fl = 0.02 + 0.98 * pow(1.0 - max(dot(V, Hl), 0.0), 5.0);
    lampGlint += E * al / (PI * dl * dl) * fl * nl / max(4.0 * nl * NdotV, 0.05);
  }
  inLight += lampIn / PI;

  // How much white water there is here: the field's (rocks, rapids, the boil), at the shore where fast water runs
  // over the edge, on the crests of the waves, and in the wakes.
  float shoreFoam = (1.0 - smoothstep(0.0, 0.35, path)) * smoothstep(0.4, 1.8, speed) * 0.7;
  // Rapids: white water breaks just upstream of each wave's crest and trails off downstream through the trough (the
  // phase grows downstream), strongest mid-channel where the waves stand highest; the troughs beyond stay clear.
  float crestFoam = 0.0;
  if (amp > 0.02) {
    float u = clamp(vWave.z, -1.0, 1.0);
    float e = 1.0 - u * u;
    float past = fract((vWave.y + WAVE_BOW * u * u - 1.2) / 6.2831853);
    float trail = exp(-past * 9.0) + 0.3 * exp(-past * 3.0);
    crestFoam = turb * smoothstep(0.05, 0.25, amp) * e * clamp(trail, 0.0, 1.0);
  }
  // Even the whitest water keeps some darker lanes: coverage stops short of a sheet.
  float amount = clamp(max(max(field.w * uFoamAmount, shoreFoam), max(wakeFoam, max(crestFoam, whirlFoam) * uFoamAmount)), 0.0, 0.88);
  // How churned the river itself is, for the milky, bubbly body below. The raft's own wake is left out: a drifting
  // raft carries its foam along with it, and a milky body under that foam read as a pale cloud round it.
  float churn = clamp(max(max(field.w * uFoamAmount, shoreFoam), max(crestFoam, whirlFoam) * uFoamAmount), 0.0, 0.88);

  // Caustics on whatever is seen under the water: the sun focused by the ripples, strongest a little under the
  // surface and fading with depth, gone in shadow and under foam.
  float caustic = 0.0;
  if (uCaustic > 0.0) {
    float c1 = texture2D(uCaustics, (B.xz + vec2(uTime * 0.13, uTime * 0.07)) / 4.3).r;
    float web = c1 * 2.0;
    if (uCausticLayers > 1.5) {
      float c2 = texture2D(uCaustics, (B.xz * 1.37 + vec2(-uTime * 0.09, uTime * 0.12)) / 4.3 + 0.37).r;
      web = min(c1, c2) * 4.0;
    }
    float reach = smoothstep(0.02, 0.35, depthBelow) * exp(-depthBelow * 0.45);
    float lit = sunShadowAt(B, seen.a) * smoothstep(0.0, 0.25, uSunDir.y) * (1.0 - churn);
    caustic = (web - 0.55) * reach * lit * uCaustic;
  }

  // Beer–Lambert: light from what is seen loses colour over its path through the water (and on its way down to it),
  // and the water's own colour, scattered back from the body, takes its place. Churned water is full of bubbles:
  // milkier and less clear.
  vec3 absorb = uAbsorb * (1.0 + churn * 1.5);
  vec3 T = exp(-absorb * path);
  vec3 Tdown = exp(-absorb * depthBelow * uDown);
  vec3 body = uScatter * (1.0 + churn * 5.0);
  vec3 refracted = seen.rgb * max(1.0 + caustic, 0.0) * T * Tdown + body * inLight * (1.0 - T);
  // A lantern's warm pool: the silt and bubbles in the water near it scatter its own colour back.
  refracted += lampIn * LAMP_POOL * (1.0 + churn * 3.0) / PI;

  // Light through the thin crests of the waves when the sun is behind them.
  float back = pow(max(dot(V, -uSunDir) * 0.5 + 0.5, 0.0), 3.0);
  refracted += uScatter * 9.0 * uSunLight * shadowHere * crest * crest * back * smoothstep(0.08, 0.3, amp) * sunUp;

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

  // Foam: its lace slides with the flow, stretched along it into streaks. The amount is the share of the water it
  // covers: thin foam is a broken web, thicker foam a net with holes, thick foam a sheet with dark holes left.
  float foam = 0.0;
  if (amount > 0.01) {
    // In the river's own coordinates (s along, d across): turning world coordinates to the local flow would shear
    // the lace wherever the flow turns, by the turn times the distance from the world's origin.
    vec2 along = normalize(vFrame.xy);
    vec2 fr = vec2(dot(flow, along), dot(flow, vec2(-along.y, along.x)));
    float stretch = mix(1.0, 0.6, smoothstep(0.5, 3.0, speed));
    vec2 p = vec2(vRiver.x * stretch, vRiver.y);
    vec2 f2 = vec2(fr.x * stretch, fr.y);
    float tile = 4.5 * uFoamScale;
    float a = laceSample(p, f2, tile, 2.3, vec2(0.0));
    float b = laceSample(p * 2.3, f2 * 2.3, tile, 1.6, vec2(0.21, 0.63));
    float v = 0.5 + (a * 0.75 + b * 0.25 - 0.5) / 0.79;
    // Thin foam covers less than its amount: a trace is a few threads, not a fifth of the water.
    float cover = pow(amount, 1.4);
    float t = 1.0 - cover;
    // Soft-edged by about a pixel, so the texture's texels do not show as steps along the threads.
    float soft = 0.05 + fwidth(v) * 0.75;
    float sharp = smoothstep(t - soft, t + soft, v) * mix(0.7, 1.0, smoothstep(t, t + 0.3, v));
    // Far off the lace's threads are finer than a pixel and its texture's mipmaps average them away: show the
    // river's own foam as a pale film instead. Not the raft's: the raft is never far, and the film had already taken
    // over round it on high, where its foam read as a pale cloud.
    float texels = length(fwidth(p)) / tile * 256.0;
    foam = mix(sharp, pow(churn, 1.4) * 0.75, smoothstep(3.0, 12.0, texels));
  }
  // The sun's glitter goes out under the foam's threads and in churned water, not in a smooth patch round the raft.
  vec3 col = mix(refracted, reflection, F) + (glint + lampGlint) * (1.0 - max(churn, foam));
  vec3 foamN = normalize(N + vec3(0.0, 1.5, 0.0));
  vec3 foamCol = uFoamAlbedo * (uSunLight * max(dot(foamN, uSunDir), 0.0) * shadowHere + uSkyLight * 1.15 + lampIn) / PI;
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
  else if (uDebug == 8) col = vec3(0.5 + rise * 2.0, crest, amp * 2.0) * 4.0;

  gl_FragColor = vec4(col, 0.0);
}
`;

/** How many whirlpools the water draws: a river has at most one a stretch. */
export const MAX_WHIRLPOOLS = 8;
/** How many lanterns' lights the water takes: the most any tier has (Quality.lanterns). */
export const MAX_LAMPS = 2;
/**
 * How much of a lantern's light the water near it scatters back, as an albedo: its warm pool. Far more than clear
 * water would, so the pool reads round the raft from the follow camera, which sees its mirror image of the lamp hidden
 * under the raft.
 */
const LAMP_POOL = 0.3;

export function waterMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    name: 'Water',
    vertexShader,
    fragmentShader,
    // A float literal, as GLSL's pow wants.
    defines: { MAX_WHIRLPOOLS, MAX_LAMPS, LAMP_DECAY: LANTERN_DECAY.toFixed(3), LAMP_POOL: LAMP_POOL.toFixed(3) },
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
        uCausticLayers: { value: 2 },
        uShoreFade: { value: 0.12 },
        uSSR: { value: 1 },
        uSSRSteps: { value: 24 },
        uGlint: { value: 1 },
        uReflect: { value: 1 },
        uWake: { value: 1 },
        uDebug: { value: 0 },
        uWhirlA: { value: Array.from({ length: MAX_WHIRLPOOLS }, () => new Vector4()) },
        uWhirlB: { value: Array.from({ length: MAX_WHIRLPOOLS }, () => new Vector4()) },
        uWhirls: { value: 0 },
        uLampPos: { value: Array.from({ length: MAX_LAMPS }, () => new Vector4()) },
        uLampLight: { value: Array.from({ length: MAX_LAMPS }, () => new Color()) },
        uLamps: { value: 0 },
      },
    ]),
    lights: true,
    fog: false,
  });
}
