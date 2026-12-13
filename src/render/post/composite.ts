// The last full-screen pass but anti-aliasing: ambient occlusion on everything but the water, the air (distance haze
// tinted by the sky, valley mist, the glow of haze toward the sun, fog banks on the river), exposure, bloom, tone
// mapping, the grade and a vignette, then sRGB with a little dither against banding (docs/LOOK.md §3).
import { Color, Matrix4, NoBlending, ShaderMaterial, Vector2, Vector3, Vector4 } from 'three';
import { FOG_GLSL, FOG_SIGMA, MAX_FOG_BLOBS } from '../weather/fog.ts';

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const fragmentShader = /* glsl */ `
precision highp sampler3D;
uniform sampler2D tScene;
uniform sampler2D tDepth;
uniform sampler2D tAO;
uniform sampler2D tBloom;
uniform sampler3D tLut;
uniform float uLutSize;
uniform float uUseAO;
uniform float uAO;
uniform float uUseBloom;
uniform float uBloom;
uniform float uExposure;
uniform float uToneMap;
uniform float uVignette;
uniform vec2 uResolution;
uniform float uNear;
uniform float uFar;
uniform mat4 uProjInverse;
uniform mat4 uCameraWorld;
uniform vec3 uEye;
uniform vec3 uFogColor;
uniform vec3 uSunColor;
uniform vec3 uSunDir;
uniform float uFogNear;
uniform float uFogDensity;
uniform float uMist;
uniform float uMistHeight;
uniform float uMistBase;
uniform float uSunGlow;
uniform float uFrame;
varying vec2 vUv;
${FOG_GLSL}

#include <common>
#include <packing>
#include <tonemapping_pars_fragment>

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 toSrgb(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}

void main() {
  vec4 scene = texture2D(tScene, vUv);
  vec3 col = scene.rgb;
  float depth = texture2D(tDepth, vUv).x;

  if (uUseAO > 0.5) {
    float ao = texture2D(tAO, vUv).r;
    // Alpha is 1 on opaque surfaces and 0 on water, which takes no occlusion.
    col *= mix(1.0, 1.0 - (1.0 - ao) * uAO, scene.a);
  }

  vec4 vp = uProjInverse * vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  vp /= vp.w;
  vec3 world = (uCameraWorld * vec4(vp.xyz, 1.0)).xyz;
  vec3 eye = uEye;
  vec3 ray = world - eye;
  float dist = length(ray);
  vec3 dir = ray / dist;
  if (depth < 1.0) {
    // Distance haze, and mist thickest down at the river and thinning with height (an exponential atmosphere,
    // integrated along the ray in closed form).
    float haze = max(dist - uFogNear, 0.0) * uFogDensity;
    float h0 = (eye.y - uMistBase) / uMistHeight;
    float dy = ray.y / uMistHeight;
    float mistDepth = abs(dy) > 1e-3 ? (exp(-h0) - exp(-h0 - dy)) / dy : exp(-h0);
    float mist = uMist * dist * min(mistDepth, 4.0);
    float T = exp(-(haze + mist));
    // Haze toward the sun glows with its light.
    float toward = max(dot(dir, uSunDir), 0.0);
    vec3 inscatter = uFogColor + uSunColor * uSunGlow * (pow(toward, 8.0) * 0.6 + pow(toward, 48.0) * 1.4) * 0.02;
    col = col * T + inscatter * (1.0 - T);
  }
  if (uFogCount > 0) {
    // Fog banks lying on the river (src/render/weather/fog.ts), in front of the sky as much as of the hills.
    float T = exp(-fogBanks(eye, dir, depth < 1.0 ? dist : 3000.0));
    col = col * T + uFogBankColor * (1.0 - T);
  }

  col *= uExposure;
  if (uUseBloom > 0.5) col += texture2D(tBloom, vUv).rgb * uBloom;

  vec2 q = vUv - 0.5;
  q.x *= uResolution.x / max(uResolution.y, 1.0);
  col *= 1.0 - uVignette * smoothstep(0.35, 1.2, length(q));

  col = uToneMap < 0.5 ? AgXToneMapping(col) : NeutralToneMapping(col);
  col = toSrgb(clamp(col, 0.0, 1.0));
  // The grade: a lookup in the 3D table, sampled between texel centres.
  col = texture(tLut, col * ((uLutSize - 1.0) / uLutSize) + 0.5 / uLutSize).rgb;
  col += (hash12(gl_FragCoord.xy + uFrame * 17.0) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}
`;

export function compositeMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    name: 'Composite',
    vertexShader,
    fragmentShader,
    uniforms: {
      tScene: { value: null },
      tDepth: { value: null },
      tAO: { value: null },
      tBloom: { value: null },
      tLut: { value: null },
      uLutSize: { value: 32 },
      uUseAO: { value: 0 },
      uAO: { value: 1 },
      uUseBloom: { value: 0 },
      uBloom: { value: 0.05 },
      uExposure: { value: 0.12 },
      uToneMap: { value: 0 },
      uVignette: { value: 0.2 },
      uResolution: { value: new Vector2(1, 1) },
      uNear: { value: 0.3 },
      uFar: { value: 4000 },
      uProjInverse: { value: new Matrix4() },
      uCameraWorld: { value: new Matrix4() },
      uEye: { value: new Vector3() },
      uFogColor: { value: new Color() },
      uSunColor: { value: new Color() },
      uSunDir: { value: new Vector3(0, 1, 0) },
      uFogNear: { value: 70 },
      uFogDensity: { value: 0.003 },
      uMist: { value: 0 },
      uMistHeight: { value: 9 },
      uMistBase: { value: 0 },
      uSunGlow: { value: 0.6 },
      uFrame: { value: 0 },
      uFogBlobs: { value: Array.from({ length: MAX_FOG_BLOBS }, () => new Vector4()) },
      uFogCount: { value: 0 },
      uFogSigma: { value: new Vector2(FOG_SIGMA.across, FOG_SIGMA.up) },
      uFogBankColor: { value: new Color() },
      toneMappingExposure: { value: 1 },
    },
    blending: NoBlending,
    depthTest: false,
    depthWrite: false,
  });
}
