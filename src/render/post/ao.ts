// Ambient occlusion from the opaque scene's depth: three's GTAO shader, with normals rebuilt from depth (no second
// render of the scene for normals), then a depth-aware blur over its 5 × 5 noise tile. It darkens the ground under
// trees and rocks and the raft's gaps; the composite applies it to everything but the water.
import {
  type DepthTexture, NoBlending, type PerspectiveCamera, ShaderMaterial, type Texture, UniformsUtils, Vector2,
  type WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { generateMagicSquareNoise, GTAOShader } from 'three/examples/jsm/shaders/GTAOShader.js';

const blurShader = /* glsl */ `
uniform sampler2D tAO;
uniform sampler2D tDepth;
uniform vec2 uTexel;
uniform vec2 uDir;
uniform float uNear;
uniform float uFar;
varying vec2 vUv;
#include <packing>
float viewZ(vec2 uv) { return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, uNear, uFar); }
void main() {
  float z0 = viewZ(vUv);
  float sum = 0.0, wsum = 0.0;
  for (int i = -2; i <= 2; i++) {
    vec2 uv = vUv + uDir * uTexel * float(i);
    float z = viewZ(uv);
    float w = 1.0 / (1.0 + abs(z - z0) / max(0.05 * z0, 0.05) * 8.0);
    sum += texture2D(tAO, uv).r * w;
    wsum += w;
  }
  gl_FragColor = vec4(vec3(sum / wsum), 1.0);
}
`;

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export class AmbientOcclusion {
  private readonly raw = new WebGLRenderTarget(1, 1, { depthBuffer: false });
  private readonly half = new WebGLRenderTarget(1, 1, { depthBuffer: false });
  private readonly out = new WebGLRenderTarget(1, 1, { depthBuffer: false });
  private readonly gtao: ShaderMaterial;
  private readonly blur: ShaderMaterial;
  private readonly noise: Texture;
  private readonly quad = new FullScreenQuad();

  constructor(samples: number) {
    this.noise = generateMagicSquareNoise();
    this.gtao = new ShaderMaterial({
      defines: { ...GTAOShader.defines, NORMAL_VECTOR_TYPE: 0, SAMPLES: samples },
      uniforms: UniformsUtils.clone(GTAOShader.uniforms),
      vertexShader: GTAOShader.vertexShader,
      fragmentShader: GTAOShader.fragmentShader,
      blending: NoBlending,
      depthTest: false,
      depthWrite: false,
    });
    this.gtao.uniforms.tNoise.value = this.noise;
    this.gtao.uniforms.radius.value = 1.4;
    this.gtao.uniforms.thickness.value = 1.6;
    this.gtao.uniforms.distanceExponent.value = 1.6;
    this.gtao.uniforms.distanceFallOff.value = 1;
    this.gtao.uniforms.scale.value = 1;
    this.blur = new ShaderMaterial({
      vertexShader,
      fragmentShader: blurShader,
      uniforms: {
        tAO: { value: null }, tDepth: { value: null }, uTexel: { value: new Vector2() }, uDir: { value: new Vector2() },
        uNear: { value: 0.3 }, uFar: { value: 4000 },
      },
      blending: NoBlending,
      depthTest: false,
      depthWrite: false,
    });
  }

  get texture(): Texture {
    return this.out.texture;
  }

  setSize(width: number, height: number): void {
    this.raw.setSize(width, height);
    this.half.setSize(width, height);
    this.out.setSize(width, height);
    (this.gtao.uniforms.resolution.value as Vector2).set(width, height);
    (this.blur.uniforms.uTexel.value as Vector2).set(1 / width, 1 / height);
  }

  render(renderer: WebGLRenderer, depth: DepthTexture, camera: PerspectiveCamera): void {
    const g = this.gtao.uniforms;
    g.tDepth.value = depth;
    g.cameraNear.value = camera.near;
    g.cameraFar.value = camera.far;
    (g.cameraProjectionMatrix.value as typeof camera.projectionMatrix).copy(camera.projectionMatrix);
    (g.cameraProjectionMatrixInverse.value as typeof camera.projectionMatrix).copy(camera.projectionMatrixInverse);
    (g.cameraWorldMatrix.value as typeof camera.matrixWorld).copy(camera.matrixWorld);
    this.quad.material = this.gtao;
    // GTAO skips the sky; cleared to white, the sky reads as unoccluded. The clear colour goes back to black after,
    // for SMAA, whose edge pass relies on a black clear.
    renderer.setRenderTarget(this.raw);
    renderer.setClearColor(0xffffff, 1);
    this.quad.render(renderer);
    renderer.setClearColor(0x000000, 1);
    const b = this.blur.uniforms;
    b.tDepth.value = depth;
    b.uNear.value = camera.near;
    b.uFar.value = camera.far;
    this.quad.material = this.blur;
    b.tAO.value = this.raw.texture;
    (b.uDir.value as Vector2).set(1, 0);
    renderer.setRenderTarget(this.half);
    this.quad.render(renderer);
    b.tAO.value = this.half.texture;
    (b.uDir.value as Vector2).set(0, 1);
    renderer.setRenderTarget(this.out);
    this.quad.render(renderer);
  }

  dispose(): void {
    this.raw.dispose();
    this.half.dispose();
    this.out.dispose();
    this.gtao.dispose();
    this.blur.dispose();
    this.noise.dispose();
    this.quad.dispose();
  }
}
