// The frame, pass by pass (docs/LOOK.md §3, §7):
//
//   1. shadows and the opaque world into an HDR target with a depth texture;
//   2. ambient occlusion from that depth (high and medium);
//   3. a copy of the opaque scene, its linear depth in alpha, which the water refracts and reflects (half size on
//      phones);
//   4. the water, then spray and mist, into the same HDR target, depth-tested against the opaque world;
//   5. bloom from the HDR colour;
//   6. the composite: occlusion, the air (fog banks too), exposure, bloom, tone mapping, the grade;
//   7. anti-aliasing (SMAA on high, FXAA elsewhere) onto the screen.
//
// The copy is what lets the water bend, tint and fade what lies under it without drawing the scene twice.
import {
  Color, DepthTexture, FloatType, HalfFloatType, LinearFilter, NoBlending, type PerspectiveCamera,
  type Scene, ShaderMaterial, type Texture, UnsignedByteType, UnsignedIntType, Vector2, Vector3, type Vector4,
  type WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import { LAYER_FX, LAYER_WATER, LAYER_WORLD } from '../layers.ts';
import type { Quality } from '../quality.ts';
import { AmbientOcclusion } from './ao.ts';
import { Bloom } from './bloom.ts';
import { compositeMaterial } from './composite.ts';
import { type Grade, GradeLut } from './grade.ts';
import { GpuTimer } from './timer.ts';

/** What the composite needs to know about the frame: the light, the air and the look. */
export interface PostFrame {
  exposure: number;
  toneMap: number;
  bloom: number;
  bloomThreshold: number;
  ao: number;
  vignette: number;
  fogColor: Color;
  sunColor: Color;
  sunDir: Vector3;
  fogNear: number;
  fogFar: number;
  mist: number;
  mistHeight: number;
  /** The height the mist is thickest at: the river's surface near the camera. */
  mistBase: number;
  sunGlow: number;
  grade: Grade;
  /** Fog banks on the river: the first `fogCount` blobs (src/render/weather/fog.ts) and the light a thick one shows. */
  fogBlobs: readonly Vector4[];
  fogCount: number;
  fogBankColor: Color;
  /** Whether the sun casts shadows this frame: none under a closed grey sky, so its shadow map is not drawn. */
  shadows: boolean;
}

const quadVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const copyFragment = /* glsl */ `
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform sampler2D tAO;
uniform float uUseAO;
uniform float uAO;
uniform float uNear;
uniform float uFar;
varying vec2 vUv;
#include <packing>
void main() {
  vec3 c = texture2D(tColor, vUv).rgb;
  if (uUseAO > 0.5) c *= 1.0 - (1.0 - texture2D(tAO, vUv).r) * uAO;
  float d = texture2D(tDepth, vUv).x;
  float z = d >= 1.0 ? uFar : -perspectiveDepthToViewZ(d, uNear, uFar);
  gl_FragColor = vec4(c, z);
}
`;

export class Pipeline {
  readonly timer: GpuTimer;
  /** The frame's size in pixels (the drawing buffer's), and the HDR target's. */
  readonly size = new Vector2(1, 1);
  private readonly renderer: WebGLRenderer;
  private readonly quality: Quality;
  private readonly sceneRT: WebGLRenderTarget;
  private readonly copyRT: WebGLRenderTarget;
  private readonly ldrRT: WebGLRenderTarget;
  private readonly ao: AmbientOcclusion | null;
  private readonly bloom: Bloom;
  private readonly lut = new GradeLut(32);
  private readonly copy: ShaderMaterial;
  private readonly composite: ShaderMaterial;
  private readonly fxaa: ShaderMaterial | null;
  private readonly smaa: SMAAPass | null;
  private readonly quad = new FullScreenQuad();
  private readonly clear = new Color(0, 0, 0);
  private frame = 0;

  constructor(renderer: WebGLRenderer, quality: Quality) {
    this.renderer = renderer;
    this.quality = quality;
    this.timer = new GpuTimer(renderer.getContext() as WebGL2RenderingContext);
    const depthTexture = new DepthTexture(1, 1, quality.tier === 'phone' ? UnsignedIntType : FloatType);
    this.sceneRT = new WebGLRenderTarget(1, 1, {
      type: HalfFloatType, depthTexture, minFilter: LinearFilter, magFilter: LinearFilter,
    });
    this.copyRT = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
    this.ldrRT = new WebGLRenderTarget(1, 1, { type: UnsignedByteType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
    this.ao = quality.ao === 'off' ? null : new AmbientOcclusion(quality.ao === 'full' ? 16 : 8);
    this.bloom = new Bloom(quality.bloomLevels);
    this.copy = new ShaderMaterial({
      vertexShader: quadVertex,
      fragmentShader: copyFragment,
      uniforms: {
        tColor: { value: null }, tDepth: { value: null }, tAO: { value: null }, uUseAO: { value: 0 }, uAO: { value: 1 },
        uNear: { value: 0.3 }, uFar: { value: 4000 },
      },
      blending: NoBlending,
      depthTest: false,
      depthWrite: false,
    });
    this.composite = compositeMaterial();
    this.composite.uniforms.tLut.value = this.lut.texture;
    this.composite.uniforms.uLutSize.value = this.lut.size;
    if (quality.aa === 'smaa') {
      this.smaa = new SMAAPass();
      this.smaa.renderToScreen = true;
      this.fxaa = null;
    } else if (quality.aa === 'fxaa') {
      this.smaa = null;
      this.fxaa = new ShaderMaterial({
        vertexShader: FXAAShader.vertexShader,
        fragmentShader: FXAAShader.fragmentShader,
        uniforms: { tDiffuse: { value: null }, resolution: { value: new Vector2() } },
        blending: NoBlending,
        depthTest: false,
        depthWrite: false,
      });
    } else {
      this.smaa = null;
      this.fxaa = null;
    }
    renderer.shadowMap.autoUpdate = false;
    renderer.info.autoReset = false;
  }

  /** The depth texture, which holds the water's depth once the frame is drawn. */
  get depth(): DepthTexture {
    return this.sceneRT.depthTexture as DepthTexture;
  }

  /** The frame in pixels (the drawing buffer's size). */
  setSize(width: number, height: number): void {
    if (width === this.size.x && height === this.size.y) return;
    this.size.set(width, height);
    this.sceneRT.setSize(width, height);
    const rs = this.quality.refraction;
    this.copyRT.setSize(Math.max(1, Math.round(width * rs)), Math.max(1, Math.round(height * rs)));
    this.ldrRT.setSize(width, height);
    if (this.ao) {
      const s = this.quality.ao === 'half' ? 0.5 : 1;
      this.ao.setSize(Math.max(1, Math.round(width * s)), Math.max(1, Math.round(height * s)));
    }
    this.bloom.setSize(width, height);
    this.smaa?.setSize(width, height);
    if (this.fxaa) (this.fxaa.uniforms.resolution.value as Vector2).set(1 / width, 1 / height);
  }

  /** Draws one frame. `beforeWater` gets the scene copy, to hand to the water's material. */
  render(scene: Scene, camera: PerspectiveCamera, post: PostFrame, beforeWater: (copy: Texture, size: Vector2) => void): void {
    const r = this.renderer;
    const t = this.timer;
    this.frame++;
    t.poll();

    t.begin('opaque');
    r.shadowMap.needsUpdate = post.shadows;
    camera.layers.set(LAYER_WORLD);
    r.setRenderTarget(this.sceneRT);
    r.setClearColor(this.clear, 1);
    r.clear(true, true, true);
    r.render(scene, camera);

    const useAO = this.ao !== null && post.ao > 0;
    if (this.ao && useAO) {
      t.begin('ao');
      this.ao.render(r, this.depth, camera);
    }

    t.begin('copy');
    const c = this.copy.uniforms;
    c.tColor.value = this.sceneRT.texture;
    c.tDepth.value = this.depth;
    c.tAO.value = this.ao?.texture ?? null;
    c.uUseAO.value = useAO ? 1 : 0;
    c.uAO.value = post.ao;
    c.uNear.value = camera.near;
    c.uFar.value = camera.far;
    this.quad.material = this.copy;
    r.setRenderTarget(this.copyRT);
    this.quad.render(r);

    t.begin('water');
    beforeWater(this.copyRT.texture, this.size);
    camera.layers.set(LAYER_WATER);
    camera.layers.enable(LAYER_FX);
    r.setRenderTarget(this.sceneRT);
    const autoClear = r.autoClear;
    r.autoClear = false;
    r.render(scene, camera);
    r.autoClear = autoClear;
    camera.layers.set(LAYER_WORLD);

    t.begin('bloom');
    this.bloom.render(r, this.sceneRT.texture, this.size.x, this.size.y, post.exposure, post.bloomThreshold);

    t.begin('composite');
    this.lut.update(post.grade);
    const u = this.composite.uniforms;
    u.tScene.value = this.sceneRT.texture;
    u.tDepth.value = this.depth;
    u.tAO.value = this.ao?.texture ?? null;
    u.uUseAO.value = useAO ? 1 : 0;
    u.uAO.value = post.ao;
    u.tBloom.value = this.bloom.texture;
    u.uUseBloom.value = this.bloom.texture && post.bloom > 0 ? 1 : 0;
    u.uBloom.value = post.bloom;
    u.uExposure.value = post.exposure;
    u.uToneMap.value = post.toneMap;
    u.uVignette.value = post.vignette;
    (u.uResolution.value as Vector2).copy(this.size);
    u.uNear.value = camera.near;
    u.uFar.value = camera.far;
    (u.uProjInverse.value as typeof camera.projectionMatrixInverse).copy(camera.projectionMatrixInverse);
    (u.uCameraWorld.value as typeof camera.matrixWorld).copy(camera.matrixWorld);
    (u.uEye.value as Vector3).setFromMatrixPosition(camera.matrixWorld);
    (u.uFogColor.value as Color).copy(post.fogColor);
    (u.uSunColor.value as Color).copy(post.sunColor);
    (u.uSunDir.value as Vector3).copy(post.sunDir);
    u.uFogNear.value = post.fogNear;
    // Optical depth 1.2 (70 % hazed) at fogFar: a clear mountain day, the far ridges still there but blue.
    u.uFogDensity.value = 1.2 / Math.max(1, post.fogFar - post.fogNear);
    u.uMist.value = post.mist;
    u.uMistHeight.value = post.mistHeight;
    u.uMistBase.value = post.mistBase;
    u.uSunGlow.value = post.sunGlow;
    const blobs = u.uFogBlobs.value as Vector4[];
    for (let i = 0; i < post.fogCount; i++) blobs[i].copy(post.fogBlobs[i]);
    u.uFogCount.value = post.fogCount;
    (u.uFogBankColor.value as Color).copy(post.fogBankColor);
    u.uFrame.value = this.frame % 64;
    this.quad.material = this.composite;
    const aa = this.smaa !== null || this.fxaa !== null;
    r.setRenderTarget(aa ? this.ldrRT : null);
    this.quad.render(r);

    if (this.smaa) {
      t.begin('aa');
      this.smaa.render(r, null as unknown as WebGLRenderTarget, this.ldrRT, 0, false);
    } else if (this.fxaa) {
      t.begin('aa');
      this.fxaa.uniforms.tDiffuse.value = this.ldrRT.texture;
      this.quad.material = this.fxaa;
      r.setRenderTarget(null);
      this.quad.render(r);
    }
    t.end();
  }

  dispose(): void {
    this.sceneRT.depthTexture?.dispose();
    this.sceneRT.dispose();
    this.copyRT.dispose();
    this.ldrRT.dispose();
    this.ao?.dispose();
    this.bloom.dispose();
    this.lut.dispose();
    this.copy.dispose();
    this.composite.dispose();
    this.fxaa?.dispose();
    this.smaa?.dispose();
    this.quad.dispose();
    this.timer.dispose();
  }
}

