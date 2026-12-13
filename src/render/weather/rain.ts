// Rain (docs/LOOK.md §3): streaks falling through a box that travels with the camera, drawn as one instanced mesh on
// LAYER_FX after the water. Each drop's place is a fixed seed in the box carried along by the rain's velocity and
// wrapped round the box in the vertex shader, so the CPU does nothing per drop: the drops stay put in the world as the
// camera moves, fall on game time (a paused game holds them still, a frozen shot repeats) and lean with the wind. How
// many show follows how hard it rains; the tier sets the most.
import {
  Color, CustomBlending, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor,
  type PerspectiveCamera, ShaderMaterial, SrcAlphaFactor, Uint16BufferAttribute, Float32BufferAttribute, Vector3,
  ZeroFactor,
} from 'three';
import { LAYER_FX } from '../layers.ts';

/** m: the box of rain round the camera, across, up and along the view. */
const BOX = new Vector3(30, 22, 30);
/** m: how far ahead of the camera the box's middle is, along its line of sight: most drops fall where it looks. */
const AHEAD = 11;
/** m/s: how fast the drops fall (a drop of a few millimetres falls at 6 to 9 m/s). */
const FALL = 8.5;
/** s of fall each streak is drawn over: the blur a film camera's shutter gives a falling drop. */
const BLUR = 0.055;
/** m: a streak's width, at least a pixel and a bit wherever it is. */
const WIDTH = 0.012;

const vertexShader = /* glsl */ `
attribute vec4 aSeed;
uniform vec3 uBox;
uniform vec3 uCorner;
uniform vec3 uVel;
uniform float uTime;
uniform float uBlur;
uniform float uWidth;
uniform float uPixel;
varying vec2 vUv;
varying float vFade;
void main() {
  vUv = position.xy;
  // Each drop falls at its own speed, so they never march in step.
  vec3 vel = uVel * (0.82 + 0.36 * aSeed.w);
  vec3 p = uCorner + mod(aSeed.xyz * uBox + vel * uTime - uCorner, uBox);
  vec3 head = (viewMatrix * vec4(p, 1.0)).xyz;
  vec3 tail = (viewMatrix * vec4(p - vel * uBlur, 1.0)).xyz;
  vec3 mid = (head + tail) * 0.5;
  float dist = max(-mid.z, 0.01);
  vec3 axis = head - tail;
  // Across the streak, the way that keeps the quad facing the camera.
  vec3 side = cross(mid, axis);
  side = length(side) > 1e-6 ? normalize(side) : vec3(1.0, 0.0, 0.0);
  // Never thinner than about a pixel and a half; a streak widened to that fades, though less than it would to keep
  // its light the same, so far rain still reads as rain.
  float width = max(uWidth, dist * uPixel * 1.5);
  vFade = sqrt(uWidth / width);
  // Gone near the lens and toward the far end of the box, so neither its edge nor a blur across the screen shows.
  vFade *= smoothstep(1.2, 3.0, dist) * (1.0 - smoothstep(uBox.z * 0.55, uBox.z * 0.85, dist));
  vec3 v = mix(tail, head, position.y) + side * position.x * width;
  gl_Position = projectionMatrix * vec4(v, 1.0);
}
`;

const fragmentShader = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying vec2 vUv;
varying float vFade;
void main() {
  // Soft across, and thinning toward the tail.
  float across = 1.0 - abs(vUv.x) * 2.0;
  float a = across * across * smoothstep(0.0, 0.45, vUv.y) * uAlpha * vFade;
  if (a < 0.002) discard;
  gl_FragColor = vec4(uColor, a);
}
`;

/** A seeded generator (mulberry32): the drops fall in the same places every run of a shot. */
function generator(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class RainView {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly max: number;
  private readonly forward = new Vector3();
  private readonly centre = new Vector3();

  /** `max` drops in the box in a downpour. */
  constructor(max: number) {
    this.max = max;
    const geometry = new InstancedBufferGeometry();
    // One quad a drop: x across the streak (-0.5..0.5), y from its tail (0) to its head (1).
    geometry.setAttribute('position', new Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0], 3));
    geometry.setIndex(new Uint16BufferAttribute([0, 1, 2, 2, 1, 3], 1));
    const random = generator(4111);
    const seeds = new Float32Array(max * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = random();
    geometry.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 4));
    geometry.instanceCount = 0;
    const material = new ShaderMaterial({
      name: 'Rain',
      vertexShader,
      fragmentShader,
      uniforms: {
        uBox: { value: BOX.clone() }, uCorner: { value: new Vector3() }, uVel: { value: new Vector3(0, -FALL, 0) },
        uTime: { value: 0 }, uBlur: { value: BLUR }, uWidth: { value: WIDTH }, uPixel: { value: 0.001 },
        uColor: { value: new Color() }, uAlpha: { value: 0.3 },
      },
      transparent: true,
      depthWrite: false,
      // Light over what is there; the target's alpha (it marks solid ground for the AO) stays as it was.
      blending: CustomBlending,
      blendSrc: SrcAlphaFactor,
      blendDst: OneMinusSrcAlphaFactor,
      blendSrcAlpha: ZeroFactor,
      blendDstAlpha: OneFactor,
    });
    this.mesh = new Mesh(geometry, material);
    this.mesh.layers.set(LAYER_FX);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /**
   * Sets the rain for this frame: how hard (0..1), the wind (m/s in the world), the seconds of game time it falls by,
   * its light (linear, in the sky's units: what a drop shows is mostly the sky behind the eye) and how strongly the
   * streaks show (LOOK.rainStreaks). Nothing is drawn in dry weather.
   */
  update(camera: PerspectiveCamera, rain: number, windX: number, windZ: number, time: number, light: Color, strength: number, heightPx: number): void {
    const count = Math.round(this.max * Math.min(1, rain) ** 0.8);
    this.mesh.visible = count > 0 && strength > 0;
    this.mesh.geometry.instanceCount = count;
    if (!this.mesh.visible) return;
    const u = this.mesh.material.uniforms;
    camera.getWorldDirection(this.forward);
    this.centre.copy(camera.position).addScaledVector(this.forward, AHEAD);
    (u.uCorner.value as Vector3).copy(this.centre).addScaledVector(BOX, -0.5);
    // Drops lean with the wind, but only so far: a drop falls through the air the wind carries.
    (u.uVel.value as Vector3).set(windX * 0.8, -FALL, windZ * 0.8);
    // Wrapped, so a long run never loses the drops' precision in float32.
    u.uTime.value = time % 3600;
    u.uPixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, heightPx);
    (u.uColor.value as Color).copy(light);
    // Light rain is a few faint streaks; a downpour a little more of each.
    u.uAlpha.value = Math.min(1, (0.3 + 0.25 * Math.min(1, rain)) * strength);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
