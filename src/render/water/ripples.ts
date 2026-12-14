// Wakes and splashes (docs/LOOK.md §2): a height field 64 m across that follows the raft, solved on the GPU with the
// wave equation and carried downstream with the water, so a wake trails the way the river goes rather than staying
// put on the screen. The raft's edges push it as they move through the water, the oar stirs it, things that fall in
// splash it, and boulders standing in the flow raise steady V-shaped wakes. Where its waves grow steep they break
// into foam, which the water material draws with the field's own.
//
// The state is a float texture: R the height now, G the height a step ago, B foam. The flow comes from drawing the
// water's own chunks from above with a material that writes the field's flow and the channel's depth (so the waves
// die out on the shore instead of running up the bank).
//
// Rain (src/render/weather) dents it too: the world is cut into cells a metre across, and in each a drop lands now and
// then, at a place and a moment its cell's hash picks, so the rings it leaves stay put on the water whatever the
// camera does and the same rain falls the same way every run.
import {
  DoubleSide, HalfFloatType, LinearFilter, Mesh, NoBlending, OrthographicCamera, Scene, ShaderMaterial, type Texture,
  Vector2, Vector4, type WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

/** m across the simulated square. */
export const RIPPLE_SIZE = 64;
/** The most sources one step takes. */
const MAX_SOURCES = 48;
/** s per step: fixed, so the waves move the same at any frame rate. */
const STEP = 1 / 60;
/** m/s: how fast ripples run out (short waves on deep water, without their dispersion). */
const WAVE_SPEED = 1.1;
/** m over which a wave's slope is taken for its breaking foam, on every tier (texels: 12.5 cm high, 25 cm medium). */
const STEEP_SPAN = 0.25;
/**
 * Rain: m across a drop's cell (one drop in it at a time), drops landing per m² per second in a downpour (only the
 * ones worth a ring), m: a drop's radius (never under a texel and a half), and how steep its dent is (m a m), the
 * dent no deeper than a quarter-metre drop's: on a coarse field the drops are wider, not deeper.
 */
const RAIN = { cell: 1, rate: 1.6, radius: 0.15, slope: 0.1, deepest: 0.25 } as const;
/** Where the rain rings thin out toward the field's edge, as a share of its half width (out to its border fade). */
const RAIN_EDGE = [0.55, 0.9] as const;
/** Steps the rain's clock counts before it starts again (an hour at 60 a second): float precision. */
const RAIN_WRAP = 216000;

export interface RippleSource {
  x: number;
  z: number;
  /** m. */
  radius: number;
  /** m of height pushed into the water per second (negative pulls it down). */
  rate: number;
  /** Foam made per second where it pushes. */
  foam: number;
  /** m: how far out the foam is laid, or 0 for as far as it pushes (a raft's edge whitens along its waterline, not
   * all over the ripple it pushes). */
  foamRadius: number;
}

const quadVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const stepFragment = /* glsl */ `
uniform sampler2D tState;
uniform sampler2D tFlow;
uniform vec2 uShift;
uniform float uTexel;
uniform float uSteepSpan;
uniform float uDt;
uniform float uSize;
uniform float uC2;
uniform float uDamp;
uniform float uFoamKeep;
uniform vec4 uSrc[${MAX_SOURCES}];
uniform vec2 uSrcFoam[${MAX_SOURCES}];
uniform int uCount;
uniform vec4 uBox;
uniform vec2 uOrigin;
uniform float uRain;
uniform vec2 uRainEdge;
uniform float uRainStep;
uniform vec4 uDrop;
varying vec2 vUv;
const float FOAM_CAP = 0.35;

vec3 rainHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}

vec3 stateAt(vec2 uv) {
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec3(0.0);
  return texture2D(tState, uv).rgb;
}

void main() {
  vec4 fl = texture2D(tFlow, vUv);
  // Where this water was a step ago: up the flow, and in the old square's coordinates if the square moved.
  vec2 back = vUv + uShift - fl.xy * uDt / uSize;
  vec3 s = stateAt(back);
  float hl = stateAt(back - vec2(uTexel, 0.0)).r;
  float hr = stateAt(back + vec2(uTexel, 0.0)).r;
  float hd = stateAt(back - vec2(0.0, uTexel)).r;
  float hu = stateAt(back + vec2(0.0, uTexel)).r;
  float h = (2.0 * s.r - s.g + uC2 * (hl + hr + hd + hu - 4.0 * s.r)) * uDamp;
  float foam = s.b * uFoamKeep;

  if (vUv.x > uBox.x && vUv.y > uBox.y && vUv.x < uBox.z && vUv.y < uBox.w) {
    for (int i = 0; i < ${MAX_SOURCES}; i++) {
      if (i >= uCount) break;
      vec4 src = uSrc[i];
      float d = length((vUv - src.xy) * uSize);
      float w = 1.0 - smoothstep(0.0, src.z, d);
      w *= w;
      h += src.w * w * uDt;
      // Foam builds toward a cap rather than to solid white: churned water is a lace of bubbles with the dark river
      // between them, however long an oar works one place.
      float wf = 1.0 - smoothstep(0.0, uSrcFoam[i].y, d);
      foam += uSrcFoam[i].x * wf * wf * uDt * max(0.0, 1.0 - foam / FOAM_CAP);
    }
  }

  // Toward the field's edge the drops thin out, so its rings fade into the water beyond instead of ending at a line.
  vec2 centred = abs(vUv - 0.5) * 2.0;
  float rain = uRain * (1.0 - smoothstep(uRainEdge.x, uRainEdge.y, max(centred.x, centred.y)));
  if (rain > 0.0) {
    // This texel's cell, and whether a drop lands in it this step: once a period (its phase the cell's own), and only
    // as often as the rain is hard. uDrop: the cell (m), the period (steps), the drop's radius (m) and its dent (m).
    vec2 world = uOrigin + (vUv - 0.5) * uSize;
    vec2 cell = floor(world / uDrop.x);
    vec3 r = rainHash(vec3(cell, 7.0));
    float t = uRainStep + r.x * uDrop.y;
    float epoch = floor(t / uDrop.y);
    if (t - epoch * uDrop.y < 1.0) {
      vec3 q = rainHash(vec3(cell, epoch));
      if (q.z < rain) {
        // Somewhere inside the cell, kept clear of its edges so the dent is whole.
        vec2 at = (cell + 0.5 + (q.xy - 0.5) * max(0.0, 1.0 - 2.0 * uDrop.z / uDrop.x)) * uDrop.x;
        float d = length(world - at);
        float w = 1.0 - smoothstep(0.0, uDrop.z, d);
        h -= uDrop.w * w * w;
      }
    }
  }

  // Waves steep enough to break turn white. Their slope is taken over the same span on every tier: over neighbouring
  // texels, high's finer grid found the raft's own ripples steeper than medium's did and foamed a band round it.
  vec2 span = vec2(uSteepSpan, 0.0);
  float sl = stateAt(back - span.xy).r, sr = stateAt(back + span.xy).r;
  float sd = stateAt(back - span.yx).r, su = stateAt(back + span.yx).r;
  float steep = length(vec2(sr - sl, su - sd)) / (2.0 * uSteepSpan * uSize);
  foam += max(steep - 0.22, 0.0) * 2.5 * uDt * 60.0 * 0.05 * max(0.0, 1.0 - foam / FOAM_CAP);
  // The shore: no water, no waves; shallows damp them.
  float wet = smoothstep(0.0, 0.25, fl.z);
  h *= mix(0.8, 1.0, wet) * step(0.001, fl.w);
  foam *= step(0.001, fl.w);
  gl_FragColor = vec4(clamp(h, -0.4, 0.4), s.r, clamp(foam, 0.0, 1.0), 1.0);
}
`;

const flowVertex = /* glsl */ `
attribute vec3 aField;
attribute float aDepth;
varying vec3 vField;
varying float vDepth;
void main() {
  vField = aField;
  vDepth = aDepth;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const flowFragment = /* glsl */ `
precision highp sampler2DArray;
uniform highp sampler2DArray uField;
varying vec3 vField;
varying float vDepth;
void main() {
  vec4 f = texture(uField, vField);
  gl_FragColor = vec4(f.xy, vDepth, 1.0);
}
`;

export class RippleSim {
  readonly texels: number;
  /** World x, z of the square's middle (snapped to whole texels, so moving it never blurs the waves). */
  readonly centre = new Vector2();
  private readonly state: [WebGLRenderTarget, WebGLRenderTarget];
  private current = 0;
  private readonly flowRT: WebGLRenderTarget;
  private readonly stepMat: ShaderMaterial;
  private readonly flowMat: ShaderMaterial;
  private readonly quad = new FullScreenQuad();
  private readonly flowScene = new Scene();
  private readonly flowCamera: OrthographicCamera;
  private readonly sources: Vector4[] = [];
  private readonly sourceFoam: Vector2[] = [];
  private accumulator = 0;
  private started = false;
  /** Steps taken, for the rain's clock. */
  private steps = 0;

  constructor(texels: number) {
    this.texels = texels;
    const opts = { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter };
    this.state = [new WebGLRenderTarget(texels, texels, opts), new WebGLRenderTarget(texels, texels, opts)];
    // The flow needs far less detail than the waves.
    const flowTexels = Math.max(32, texels / 4);
    this.flowRT = new WebGLRenderTarget(flowTexels, flowTexels, opts);
    for (let i = 0; i < MAX_SOURCES; i++) {
      this.sources.push(new Vector4());
      this.sourceFoam.push(new Vector2());
    }
    const dx = RIPPLE_SIZE / texels;
    const courant = (WAVE_SPEED * STEP) / dx;
    this.stepMat = new ShaderMaterial({
      vertexShader: quadVertex,
      fragmentShader: stepFragment,
      uniforms: {
        tState: { value: null }, tFlow: { value: this.flowRT.texture }, uShift: { value: new Vector2() },
        uTexel: { value: 1 / texels }, uDt: { value: STEP }, uSize: { value: RIPPLE_SIZE },
        uSteepSpan: { value: Math.max(1, Math.round(STEEP_SPAN / (RIPPLE_SIZE / texels))) / texels },
        uC2: { value: Math.min(0.45, courant * courant) },
        // Ripples fade over a few seconds, and foam faster: a drifting raft carries its foam along with it, so foam
        // that lived longer gathered round the raft as a cloud instead of trailing off behind it.
        uDamp: { value: Math.exp(-STEP / 2.6) }, uFoamKeep: { value: Math.exp(-STEP / 1.6) },
        uSrc: { value: this.sources }, uSrcFoam: { value: this.sourceFoam }, uCount: { value: 0 },
        uBox: { value: new Vector4() },
        uOrigin: { value: new Vector2() }, uRain: { value: 0 }, uRainStep: { value: 0 }, uDrop: { value: new Vector4() },
        uRainEdge: { value: new Vector2(...RAIN_EDGE) },
      },
      blending: NoBlending,
      depthTest: false,
      depthWrite: false,
    });
    this.flowMat = new ShaderMaterial({
      vertexShader: flowVertex,
      fragmentShader: flowFragment,
      uniforms: { uField: { value: null } },
      side: DoubleSide,
      blending: NoBlending,
      depthTest: false,
      depthWrite: false,
    });
    // Looking straight down with -z up the screen, but the projection flipped so v grows with +z, as the water's
    // shader reads it: uv = (xz - centre) / size + 0.5.
    const h = RIPPLE_SIZE / 2;
    this.flowCamera = new OrthographicCamera(-h, h, -h, h, 1, 1000);
    this.flowCamera.up.set(0, 0, -1);
  }

  /** The state to draw with: R height (m), B foam. */
  get texture(): Texture {
    return this.state[this.current].texture;
  }

  /** The water's chunk meshes, drawn from above for the flow (sharing their geometry), and the field they read. */
  setRiver(chunks: readonly Mesh[], field: Texture): void {
    this.clearRiver();
    this.flowMat.uniforms.uField.value = field;
    for (const chunk of chunks) {
      const mesh = new Mesh(chunk.geometry, this.flowMat);
      mesh.matrixAutoUpdate = false;
      this.flowScene.add(mesh);
    }
    this.reset();
  }

  clearRiver(): void {
    this.flowScene.clear();
    this.flowMat.uniforms.uField.value = null;
  }

  /**
   * Moves the square to `focus` and steps the waves `dt` seconds on, pushed by `sources`, with rain falling on them
   * (`rain` 0..1, `rings` how deep a drop dents the water: LOOK.rainRings).
   */
  update(renderer: WebGLRenderer, focusX: number, focusZ: number, surfaceY: number, dt: number,
    sources: readonly RippleSource[], rain = 0, rings = 1): void {
    if (!this.flowScene.children.length) return;
    const dx = RIPPLE_SIZE / this.texels;
    const cx = Math.round(focusX / dx) * dx, cz = Math.round(focusZ / dx) * dx;
    if (!this.started) {
      this.centre.set(cx, cz);
      this.clear(renderer);
      this.started = true;
    }
    this.accumulator = Math.min(this.accumulator + dt, STEP * 4);
    if (this.accumulator < STEP) return;

    // The flow under the square, from the water's own meshes.
    const camera = this.flowCamera;
    camera.position.set(cx, surfaceY + 200, cz);
    camera.lookAt(cx, surfaceY - 1, cz);
    camera.updateMatrixWorld();
    renderer.setRenderTarget(this.flowRT);
    renderer.setClearColor(0x000000, 0);
    renderer.render(this.flowScene, camera);
    renderer.setClearColor(0x000000, 1);

    // The sources, in the square's coordinates, and the box they cover (the step skips them elsewhere).
    const u = this.stepMat.uniforms;
    const count = Math.min(sources.length, MAX_SOURCES);
    let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
    for (let i = 0; i < count; i++) {
      const s = sources[i];
      const ux = (s.x - cx) / RIPPLE_SIZE + 0.5, uy = (s.z - cz) / RIPPLE_SIZE + 0.5;
      this.sources[i].set(ux, uy, s.radius, s.rate);
      // In m, as the shader measures `d` (and the push's own radius in `uSrc`).
      this.sourceFoam[i].set(s.foam, s.foamRadius > 0 ? Math.min(s.radius, s.foamRadius) : s.radius);
      const r = s.radius / RIPPLE_SIZE;
      x0 = Math.min(x0, ux - r); y0 = Math.min(y0, uy - r);
      x1 = Math.max(x1, ux + r); y1 = Math.max(y1, uy + r);
    }
    u.uCount.value = count;
    (u.uBox.value as Vector4).set(x0, y0, x1, y1);
    // The rain: a drop needs a texel and a half to dent.
    const radius = Math.max(RAIN.radius, 1.5 * dx);
    (u.uOrigin.value as Vector2).set(cx, cz);
    u.uRain.value = rings > 0 ? Math.min(1, rain) : 0;
    (u.uDrop.value as Vector4).set(RAIN.cell, 1 / (RAIN.rate * RAIN.cell * RAIN.cell * STEP), radius,
      RAIN.slope * Math.min(radius, RAIN.deepest) * rings);

    this.quad.material = this.stepMat;
    let first = true;
    while (this.accumulator >= STEP) {
      this.accumulator -= STEP;
      // The first step also moves the square; the shift is whole texels, so nothing blurs.
      (u.uShift.value as Vector2).set(first ? (cx - this.centre.x) / RIPPLE_SIZE : 0, first ? (cz - this.centre.y) / RIPPLE_SIZE : 0);
      first = false;
      u.tState.value = this.state[this.current].texture;
      u.uRainStep.value = this.steps;
      this.steps = (this.steps + 1) % RAIN_WRAP;
      this.current = 1 - this.current;
      renderer.setRenderTarget(this.state[this.current]);
      this.quad.render(renderer);
    }
    this.centre.set(cx, cz);
  }

  private clear(renderer: WebGLRenderer): void {
    renderer.setClearColor(0x000000, 0);
    for (const rt of this.state) {
      renderer.setRenderTarget(rt);
      renderer.clear(true, false, false);
    }
    renderer.setClearColor(0x000000, 1);
  }

  /** Forgets every wave (a new river, a restart). */
  reset(): void {
    this.started = false;
    this.accumulator = 0;
  }

  dispose(): void {
    this.clearRiver();
    for (const rt of this.state) rt.dispose();
    this.flowRT.dispose();
    this.stepMat.dispose();
    this.flowMat.dispose();
    this.quad.dispose();
  }
}
