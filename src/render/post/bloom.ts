// Bloom: the brightest light (sun glitter, the sky round the sun, white water in sunlight) spilling softly into its
// surroundings. A chain of half-size mips, each filtered down with a 13-tap kernel, then added back up with a tent
// filter, as in Jimenez's "Next generation post-processing in Call of Duty: Advanced Warfare" (2014). Cheap at every
// size, and free of the boxy steps of a plain mip chain.
import {
  AdditiveBlending, HalfFloatType, LinearFilter, NoBlending, ShaderMaterial, type Texture, Vector2, type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const downShader = /* glsl */ `
uniform sampler2D tSource;
uniform vec2 uTexel;
uniform float uPrefilter;
uniform float uExposure;
uniform float uThreshold;
varying vec2 vUv;
vec3 tap(vec2 o) { return texture2D(tSource, vUv + uTexel * o).rgb; }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
// A Karis average on the first step keeps single bright texels (fireflies) from blooming into flicker.
vec3 karis(vec3 a, vec3 b, vec3 c, vec3 d) {
  float wa = 1.0 / (1.0 + luma(a)), wb = 1.0 / (1.0 + luma(b)), wc = 1.0 / (1.0 + luma(c)), wd = 1.0 / (1.0 + luma(d));
  return (a * wa + b * wb + c * wc + d * wd) / (wa + wb + wc + wd);
}
void main() {
  vec3 a = tap(vec2(-2.0, 2.0)), b = tap(vec2(0.0, 2.0)), c = tap(vec2(2.0, 2.0));
  vec3 d = tap(vec2(-2.0, 0.0)), e = tap(vec2(0.0)), f = tap(vec2(2.0, 0.0));
  vec3 g = tap(vec2(-2.0, -2.0)), h = tap(vec2(0.0, -2.0)), i = tap(vec2(2.0, -2.0));
  vec3 j = tap(vec2(-1.0, 1.0)), k = tap(vec2(1.0, 1.0)), l = tap(vec2(-1.0, -1.0)), m = tap(vec2(1.0, -1.0));
  vec3 col;
  if (uPrefilter > 0.5) {
    col = karis(j, k, l, m) * 0.5 + karis(a, b, d, e) * 0.125 + karis(b, c, e, f) * 0.125 +
      karis(d, e, g, h) * 0.125 + karis(e, f, h, i) * 0.125;
    col = min(col * uExposure, vec3(60.0));
    // A soft knee rather than a hard cut.
    float br = max(col.r, max(col.g, col.b));
    float knee = uThreshold * 0.5 + 1e-4;
    float soft = clamp(br - uThreshold + knee, 0.0, 2.0 * knee);
    soft = soft * soft / (4.0 * knee);
    col *= max(soft, br - uThreshold) / max(br, 1e-4);
  } else {
    col = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

const upShader = /* glsl */ `
uniform sampler2D tSource;
uniform vec2 uTexel;
varying vec2 vUv;
vec3 tap(vec2 o) { return texture2D(tSource, vUv + uTexel * o).rgb; }
void main() {
  vec3 col = tap(vec2(0.0)) * 4.0 +
    (tap(vec2(-1.0, 0.0)) + tap(vec2(1.0, 0.0)) + tap(vec2(0.0, -1.0)) + tap(vec2(0.0, 1.0))) * 2.0 +
    tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0));
  gl_FragColor = vec4(col / 16.0, 1.0);
}
`;

export class Bloom {
  private readonly mips: WebGLRenderTarget[] = [];
  private readonly down: ShaderMaterial;
  private readonly up: ShaderMaterial;
  private readonly quad = new FullScreenQuad();
  private readonly levels: number;

  constructor(levels: number) {
    this.levels = levels;
    for (let i = 0; i < levels; i++) {
      this.mips.push(new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter }));
    }
    this.down = new ShaderMaterial({
      vertexShader, fragmentShader: downShader, blending: NoBlending, depthTest: false, depthWrite: false,
      uniforms: { tSource: { value: null }, uTexel: { value: new Vector2() }, uPrefilter: { value: 0 }, uExposure: { value: 1 }, uThreshold: { value: 1 } },
    });
    this.up = new ShaderMaterial({
      vertexShader, fragmentShader: upShader, blending: AdditiveBlending, depthTest: false, depthWrite: false,
      uniforms: { tSource: { value: null }, uTexel: { value: new Vector2() } },
    });
  }

  /** The bloom, added up into the largest mip (half the frame's size). */
  get texture(): Texture | null {
    return this.levels > 0 ? this.mips[0].texture : null;
  }

  setSize(width: number, height: number): void {
    let w = width, h = height;
    for (const mip of this.mips) {
      w = Math.max(1, Math.floor(w / 2));
      h = Math.max(1, Math.floor(h / 2));
      mip.setSize(w, h);
    }
  }

  render(renderer: WebGLRenderer, source: Texture, sourceWidth: number, sourceHeight: number, exposure: number, threshold: number): void {
    if (this.levels === 0) return;
    const d = this.down.uniforms;
    let input = source;
    let iw = sourceWidth, ih = sourceHeight;
    for (let i = 0; i < this.levels; i++) {
      d.tSource.value = input;
      (d.uTexel.value as Vector2).set(1 / iw, 1 / ih);
      d.uPrefilter.value = i === 0 ? 1 : 0;
      d.uExposure.value = exposure;
      d.uThreshold.value = threshold;
      this.quad.material = this.down;
      renderer.setRenderTarget(this.mips[i]);
      this.quad.render(renderer);
      input = this.mips[i].texture;
      iw = this.mips[i].width;
      ih = this.mips[i].height;
    }
    const u = this.up.uniforms;
    this.quad.material = this.up;
    // Each level is added onto the one above it, so nothing may clear it first.
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    for (let i = this.levels - 1; i > 0; i--) {
      u.tSource.value = this.mips[i].texture;
      (u.uTexel.value as Vector2).set(1 / this.mips[i].width, 1 / this.mips[i].height);
      renderer.setRenderTarget(this.mips[i - 1]);
      this.quad.render(renderer);
    }
    renderer.autoClear = autoClear;
  }

  dispose(): void {
    for (const mip of this.mips) mip.dispose();
    this.down.dispose();
    this.up.dispose();
    this.quad.dispose();
  }
}
