// The night (docs/LOOK.md §3): a five-stretch run often ends after dark, and Sky.js has nothing to show once the sun
// is down. A moon takes over the light, rising in the south-east soon after sunset so that, like the sun by day, it
// lies ahead of a raft going down the river and lays a glitter path on the water; a dome of our own adds the night
// sky's deep blue, the stars and the moon's disc over Sky.js's black. Lanterns come with the lantern piece.
import {
  AdditiveBlending, BackSide, BoxGeometry, Color, MathUtils, Mesh, ShaderMaterial, Vector3,
} from 'three';

/** The moon's colour as a light: a cool white, which reads as moonlight against the warm lanterns to come. */
export const MOON_COLOR = new Color(0.62, 0.74, 1);

/**
 * Where the moon is at a time of day (hours), as sunDirection is for the sun: low in the east-south-east as the light
 * goes, climbing toward the south-south-east by midnight (north is +z, east is -x).
 */
export function moonDirection(hours: number, out = new Vector3()): Vector3 {
  const t = MathUtils.smoothstep(hours, 19, 24);
  const elevation = MathUtils.degToRad(24 + 18 * t);
  const azimuth = MathUtils.degToRad(125 + 35 * t);
  return out.set(-Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));
}

/**
 * How far into the night the sky is, from the sun's height (its direction's y): 0 by day, 1 once it is well down.
 * It starts while the sun is still a couple of degrees up: the sun's light and its sky fade out over the minutes
 * either side of the horizon, and a night that waited for them left the river all but black for twenty seconds.
 */
export function nightOf(sunY: number): number {
  return 1 - MathUtils.smoothstep(sunY, -0.08, 0.04);
}

/**
 * The night sky over Sky.js: drawn after it at the far plane and added to it, so by day (`uNight` 0) it adds nothing.
 * Radiance is in Sky.js's units (its horizon is about 6 by day): the exposure opens up at night, so a horizon of a few
 * tenths reads as a deep blue rather than black.
 */
export class NightSky extends Mesh<BoxGeometry, ShaderMaterial> {
  constructor() {
    super(new BoxGeometry(1, 1, 1), new ShaderMaterial({
      name: 'NightSky',
      side: BackSide,
      // Drawn where nothing nearer is (it sits at the far plane), added to what Sky.js drew there.
      depthWrite: false,
      transparent: true,
      blending: AdditiveBlending,
      uniforms: {
        uNight: { value: 0 },
        uMoonDir: { value: new Vector3(0, 1, 0) },
        uMoonColor: { value: MOON_COLOR.clone() },
        uHorizon: { value: new Color(0.16, 0.22, 0.42) },
        uZenith: { value: new Color(0.035, 0.06, 0.16) },
        uStars: { value: 1 },
        uOpen: { value: 1 },
        uMoonShow: { value: 1 },
      },
      vertexShader: /* glsl */`
        varying vec3 vWorldPosition;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorldPosition = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
          gl_Position.z = gl_Position.w; // at the far plane, as Sky.js is
        }`,
      fragmentShader: /* glsl */`
        uniform float uNight;
        uniform vec3 uMoonDir;
        uniform vec3 uMoonColor;
        uniform vec3 uHorizon;
        uniform vec3 uZenith;
        uniform float uStars;
        uniform float uOpen;
        uniform float uMoonShow;
        varying vec3 vWorldPosition;

        // A sinless hash, so every GPU draws the same stars.
        vec3 hash3(vec3 p) {
          p = fract(p * vec3(0.1031, 0.1030, 0.0973));
          p += dot(p, p.yxz + 33.33);
          return fract((p.xxy + p.yxx) * p.zyx);
        }

        void main() {
          if (uNight <= 0.0) discard;
          vec3 dir = normalize(vWorldPosition - cameraPosition);
          float up = max(dir.y, 0.0);
          // Brighter toward the horizon, where the air glows with the last of the light and the land's lamps.
          vec3 col = mix(uHorizon, uZenith, sqrt(up)) * uOpen;
          // Stars: one at a random point in some of the cells of a 3D grid around the eye, faint near the horizon.
          vec3 q = dir * 420.0;
          vec3 cell = floor(q);
          vec3 h = hash3(cell);
          if (h.x > 0.965) {
            float d = length(q - cell - h);
            float star = smoothstep(0.42, 0.0, d) * (0.4 + 2.6 * h.y * h.y) * smoothstep(0.02, 0.25, dir.y);
            col += vec3(0.85, 0.9, 1.0) * star * uStars;
          }
          // The moon: a disc about twice the real one's size, so it reads on a phone, and a soft halo round it.
          float c = max(dot(dir, uMoonDir), 0.0);
          float disc = smoothstep(0.99975, 0.99988, c);
          float halo = pow(c, 900.0) * 0.5 + pow(c, 40.0) * 0.06;
          col += uMoonColor * (disc * 9.0 + halo) * uMoonShow;
          // Below the horizon the land hides the sky: keep only a little for the bake's lower half.
          col *= mix(0.35, 1.0, smoothstep(-0.05, 0.02, dir.y));
          gl_FragColor = vec4(col * uNight, 1.0);
        }`,
    }));
    this.name = 'NightSky';
    this.frustumCulled = false;
  }

  /**
   * Sets how far into the night it is (0 hides it), where the moon is, and how bright the night sky and stars are;
   * under the weather (sky.ts), how much of the sky's blue shows past the grey deck (`open`) and of the moon (`moon`).
   */
  set(night: number, moonDir: Vector3, brightness: number, stars: number, open = 1, moon = 1): void {
    const u = this.material.uniforms;
    u.uNight.value = night * brightness;
    (u.uMoonDir.value as Vector3).copy(moonDir);
    u.uStars.value = stars;
    u.uOpen.value = open;
    u.uMoonShow.value = moon;
    this.visible = night > 0;
  }
}
