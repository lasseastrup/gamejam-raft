// The sky, the sun and the light they cast: one light for everything (docs/LOOK.md §1, §3). The sky's own picture
// is baked into a cube map for the water's reflections and a PMREM environment for every other material, and re-baked
// only when the time of day or the look changes. The haze and the ambient light come from the same sky model, on the
// CPU (skyModel.ts), so everything agrees on how bright the day is.
//
// Shadows: on desktops the sun casts cascaded shadow maps that cover the whole view (three's SunLight: two cascades,
// fitted to the camera each frame, no material patching); on phones one map follows the raft.
//
// The weather (src/render/weather/sky.ts) lays over the clear sky at use time: more cloud, a grey deck and its grey
// light, the sun dimmed behind it. It is part of what the bake shows, so it comes in quantized steps; lightning only
// lights the sky, the haze and the hemisphere light for a moment, and is never baked. At night the moon takes over the
// light and a dome of our own the sky (night.ts); the weather covers them as it does the sun and its sky.
import {
  CircleGeometry, Color, CubeCamera, DirectionalLight, HalfFloatType, HemisphereLight, LinearMipmapLinearFilter,
  MathUtils, Mesh, MeshBasicMaterial, PMREMGenerator, Scene, Vector3, WebGLCubeRenderTarget, type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import { SunLight } from 'three/examples/jsm/lights/SunLight.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { LOOK } from './look.ts';
import { MOON_COLOR, moonDirection, NightSky, nightOf } from './night.ts';
import type { Quality } from './quality.ts';
import { horizonRadiance, type SkyParams, skyIrradiance } from './skyModel.ts';
import { CLEAR_SKY, patchSky, type SkyWeather, weatherLight } from './weather/sky.ts';

/** Where the sun is at a time of day (hours). North is +z, so the river (flowing toward -z) runs into the light. */
export function sunDirection(hours: number, out = new Vector3()): Vector3 {
  const day = MathUtils.clamp((hours - 6) / 14, -0.1, 1.1);
  const elevation = MathUtils.degToRad(57) * Math.sin(Math.PI * day);
  const azimuth = MathUtils.degToRad(90 + 180 * day);
  // Azimuth turns clockwise from north (+z) through east (-x).
  return out.set(-Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));
}

/**
 * The night sky's light on a level surface (its radiance, night.ts, over the hemisphere) and the colour the haze
 * takes at night, at LOOK.night 1, in Sky.js's units: a deep blue that the night's open exposure makes readable.
 */
const NIGHT_SKY: [number, number, number] = [0.32, 0.46, 0.92];
const NIGHT_HAZE: [number, number, number] = [0.13, 0.18, 0.34];
/** A rough albedo of the land around the river (grass, trees, shade), for the light it bounces. */
const LAND_ALBEDO: [number, number, number] = [0.07, 0.1, 0.05];
/** m: how far from the camera the cascades reach; beyond it the haze carries the distance. */
const SHADOW_REACH = 220;
/** m: the half width of the phone's single shadow map around the raft. */
export const SINGLE_HALF = 40;
/**
 * m beyond the single map's edge from which a prop may still throw a shadow into it: a 16 m pine's shadow is this long
 * with the sun 9° up. Props further off cast none (PropsView.castNear), as lower suns are dusk's, whose shadows fade.
 */
export const SINGLE_CASTERS = 100;
/**
 * The sun's share of its clear light (weather/sky.ts weatherLight) below which its shadows are gone, and above which
 * they are whole: under a closed deck (5 %) it lights too little for a shadow to read against the grey sky's light.
 */
const SHADOWLESS = [0.1, 0.25] as const;
const WORLD_UP = new Vector3(0, 1, 0);

export class SkyRig {
  readonly sky: Sky;
  /** The sun as a light: cascaded on desktops, one following map on phones. */
  readonly sun: SunLight | DirectionalLight;
  readonly hemi: HemisphereLight;
  /** The sky as a cube map, for the water. */
  readonly envCube: WebGLCubeRenderTarget;
  /** Where the light comes from: the sun by day, the moon once the sun is down (night.ts). */
  readonly sunDir = new Vector3();
  /** Where the sun itself is, below the horizon at night: Sky.js and the sky model need it. */
  readonly solarDir = new Vector3();
  /** How far into the night it is: 0 by day, 1 once the sun is well down. */
  night = 0;
  private readonly nightSky = new NightSky();
  private readonly moonDir = new Vector3();
  private readonly lightRight = new Vector3();
  private readonly lightUp = new Vector3();
  private readonly snapped = new Vector3();
  /** The sun's light on a surface facing it, and the sky's on a level one: the water lights itself with these. */
  readonly sunLight = new Color();
  readonly skyLight = new Color();
  /** The horizon's radiance: the colour distance fades into. */
  readonly fogColor = new Color();
  /** The weather the sky shows (set with setWeather), and the deck's colours under it. */
  private weather: SkyWeather = { ...CLEAR_SKY };
  private readonly deck = { zenith: new Color(), horizon: new Color() };
  /** The sky's light and the horizon as the weather leaves them, before a flash of lightning adds to them. */
  private readonly baseSkyLight = new Color();
  private readonly baseFog = new Color();
  /** Lightning now: its light (the sky's units) and the way to it. */
  private readonly flashLight = new Color();
  /** The exposure for the light as it is now: the eye adapting over the day. */
  exposure = LOOK.exposure;
  /** How dark the sun's shadows are (1 on a clear day, 0 under a closed grey sky, where none are drawn). */
  shadows = 1;
  /** Valley mist density at the river, thicker at dawn. */
  mist = 0;
  hours = 10.5;
  private readonly skyScene = new Scene();
  private readonly ground: Mesh<CircleGeometry, MeshBasicMaterial>;
  private readonly cubeCamera: CubeCamera;
  private readonly pmrem: PMREMGenerator;
  private env: WebGLRenderTarget | null = null;
  private readonly renderer: WebGLRenderer;
  private readonly scene: Scene;
  private bakedKey = '';

  constructor(renderer: WebGLRenderer, scene: Scene, quality: Quality) {
    this.renderer = renderer;
    this.scene = scene;
    this.sky = new Sky();
    patchSky(this.sky);
    this.sky.scale.setScalar(10000);
    this.sky.renderOrder = -1;
    scene.add(this.sky);
    this.nightSky.scale.setScalar(10000);
    scene.add(this.nightSky);

    const size = quality.shadowMapSize;
    if (quality.shadows === 'cascades') {
      const sun = new SunLight(0xffffff, LOOK.sun);
      sun.castShadow = size > 0;
      sun.shadow.mapSize.set(size, size);
      sun.shadow.camera.near = 0.5;
      sun.shadow.camera.far = SHADOW_REACH;
      sun.shadow.bias = -0.0003;
      sun.shadow.normalBias = 0.04;
      this.sun = sun;
      scene.add(sun);
    } else {
      const sun = new DirectionalLight(0xffffff, LOOK.sun);
      sun.castShadow = size > 0;
      sun.shadow.mapSize.set(size, size);
      const cam = sun.shadow.camera;
      cam.left = -SINGLE_HALF;
      cam.right = SINGLE_HALF;
      cam.top = SINGLE_HALF;
      cam.bottom = -SINGLE_HALF;
      cam.near = 1;
      cam.far = 280;
      sun.shadow.bias = -0.0004;
      sun.shadow.normalBias = 0.05;
      this.sun = sun;
      scene.add(sun, sun.target);
    }
    // The environment already holds the sky; this adds only the light bounced up from the ground.
    this.hemi = new HemisphereLight(0x000000, 0x000000, 1);
    scene.add(this.hemi);
    // Lights light every layer: the water is drawn in a pass of its own (src/render/layers.ts).
    this.sun.layers.enableAll();
    this.hemi.layers.enableAll();

    // The bake sees the sky above and the land below; Sky.js alone repeats the horizon under it.
    this.ground = new Mesh(new CircleGeometry(6000, 32).rotateX(-Math.PI / 2).translate(0, -20, 0), new MeshBasicMaterial());
    this.skyScene.add(this.ground);
    this.envCube = new WebGLCubeRenderTarget(128, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter });
    this.cubeCamera = new CubeCamera(0.1, 20000, this.envCube);
    this.pmrem = new PMREMGenerator(renderer);
    this.setTime(this.hours);
  }

  private params(): SkyParams {
    return { turbidity: LOOK.turbidity, rayleigh: LOOK.rayleigh, mieCoefficient: LOOK.mie, mieDirectionalG: LOOK.mieG };
  }

  /** Moves the sun to a time of day (hours) and re-bakes the light; also picks up changes to LOOK. */
  setTime(hours: number): void {
    this.light(hours, true);
  }

  /**
   * Moves the sun, its light and the sky dome to a time of day without re-baking the reflections and the environment
   * (a few milliseconds and about 55 draw calls). Cheap enough for every frame, so the light and its shadows turn
   * smoothly between the bakes setTime makes, instead of jumping at each one.
   */
  moveSun(hours: number): void {
    this.light(hours, false);
  }

  private light(hours: number, bake: boolean): void {
    this.hours = hours;
    sunDirection(hours, this.solarDir);
    const u = this.sky.material.uniforms;
    u.sunPosition.value.copy(this.solarDir);
    u.turbidity.value = LOOK.turbidity;
    u.rayleigh.value = LOOK.rayleigh;
    u.mieCoefficient.value = LOOK.mie;
    u.mieDirectionalG.value = LOOK.mieG;
    // Weather: a fair sky gathers cloud, and a grey one is full of it under its deck.
    const w = this.weather;
    const cloud = Math.max(w.cover, w.grey);
    u.cloudCoverage.value = LOOK.cloudCoverage + (1 - LOOK.cloudCoverage) * cloud * 0.8;
    u.cloudDensity.value = 0.5 + 0.45 * cloud;
    u.cloudScale.value = 0.00025;

    // Warmer and dimmer toward the horizon, gone below it; then the moon takes over the light. Both are dark where
    // they hand over (the sun just under the horizon), so the light's turn to the moon shows no jump: the moon comes up
    // over the next few degrees of the sun's going down, while the night sky's own light fills in from before sunset.
    this.night = nightOf(this.solarDir.y);
    moonDirection(hours, this.moonDir);
    if (this.solarDir.y > -0.02) {
      this.sunDir.copy(this.solarDir);
      const warm = MathUtils.smoothstep(this.sunDir.y, 0.02, 0.55);
      const up = MathUtils.smoothstep(this.sunDir.y, -0.02, 0.12);
      this.sun.color.setRGB(1, 0.6 + 0.37 * warm, 0.38 + 0.52 * warm);
      this.sun.intensity = LOOK.sun * up;
    } else {
      this.sunDir.copy(this.moonDir);
      this.sun.color.copy(MOON_COLOR);
      this.sun.intensity = LOOK.moon * this.night * MathUtils.smoothstep(-this.solarDir.y, 0.02, 0.05);
    }
    const el = Math.max(0, this.sunDir.y);
    this.sunLight.copy(this.sun.color).multiplyScalar(this.sun.intensity);
    if (this.sun instanceof DirectionalLight) this.sun.shadow.radius = LOOK.shadowSoft;
    else this.sun.shadow.radius = LOOK.shadowSoft;

    // The sky's light and the haze's colour from the sun's sky, and from the night's once the sun is down: the night
    // sky's radiance (night.ts) seen over a hemisphere, and its horizon.
    const sky = skyIrradiance(this.solarDir, this.params());
    const n = this.night * LOOK.night;
    this.skyLight.setRGB(sky[0] + NIGHT_SKY[0] * n, sky[1] + NIGHT_SKY[1] * n, sky[2] + NIGHT_SKY[2] * n).multiplyScalar(LOOK.env);
    const horizon = horizonRadiance(this.solarDir, this.params());
    this.fogColor.setRGB(horizon[0] + NIGHT_HAZE[0] * n, horizon[1] + NIGHT_HAZE[1] * n, horizon[2] + NIGHT_HAZE[2] * n);
    let share = 1;
    if (w.grey > 0 || w.storm > 0) {
      // The grey deck's light, worked out from the clear sky's on level ground (the night's too), and the sun or the
      // moon behind it.
      const clear = this.sunLight.clone().multiplyScalar(el).add(this.skyLight);
      share = weatherLight(w, clear, this.skyLight, this.fogColor, this.deck, this.night);
      this.sun.intensity *= share;
      this.sunLight.copy(this.sun.color).multiplyScalar(this.sun.intensity);
    }
    // Under a closed deck the light's shadows fade out with it, and once they are gone their map is not drawn at all:
    // that pays for the rain's own draw call on a phone, and more.
    this.shadows = MathUtils.smoothstep(share, SHADOWLESS[0], SHADOWLESS[1]);
    this.sun.shadow.intensity = this.shadows;
    u.uOvercast.value = w.grey;
    u.uStorm.value = w.storm;
    (u.uDeckZenith.value as Color).copy(this.deck.zenith);
    (u.uDeckHorizon.value as Color).copy(this.deck.horizon);
    // The sun's disc goes behind the deck long before it is closed: a sliver of it is still blinding. So does the
    // moon's; the night sky's blue gives way to the deck as it closes, and its stars go with any cloud.
    const behind = Math.max(0, 1 - 3 * w.grey);
    u.showSunDisc.value = behind;
    this.nightSky.set(this.night, this.moonDir, LOOK.night, LOOK.stars * (1 - cloud), 1 - w.grey, behind);
    this.baseSkyLight.copy(this.skyLight);
    this.baseFog.copy(this.fogColor);
    // Mist lies in the valley at dawn and burns off by mid-morning; a little gathers again at dusk.
    const dawn = (1 - MathUtils.smoothstep(hours, 6.5, 9.5)) * (hours < 13 ? 1 : 0) + MathUtils.smoothstep(hours, 17.5, 20) * 0.4;
    this.mist = LOOK.mist * (1 + LOOK.mistDawn * dawn);

    // The land's brightness: its albedo under the sun and the sky (what it bounces back up).
    const level = this.sunLight.clone().multiplyScalar(el).add(this.baseSkyLight);
    const luminance = 0.2126 * level.r + 0.7152 * level.g + 0.0722 * level.b;
    // The eye opens up as the light fades, but not all the way at night, so the night still looks dark.
    this.exposure = LOOK.exposure * Math.pow(LOOK.exposureRef / Math.max(LOOK.exposureFloor, luminance), LOOK.exposureAdapt) *
      (1 + (LOOK.nightExposure - 1) * this.night);
    const land = new Color(LAND_ALBEDO[0] * level.r, LAND_ALBEDO[1] * level.g, LAND_ALBEDO[2] * level.b).multiplyScalar(1 / Math.PI);
    this.ground.material.color.copy(land);
    this.hemi.groundColor.copy(land).multiplyScalar(LOOK.bounce);
    this.scene.environmentIntensity = LOOK.env;
    // The bake costs a few milliseconds: only when what it shows has changed.
    const key = [
      hours, LOOK.turbidity, LOOK.rayleigh, LOOK.mie, LOOK.mieG, LOOK.cloudCoverage, LOOK.sun, LOOK.env, LOOK.bounce,
      LOOK.moon, LOOK.night, LOOK.stars, w.cover, w.grey, w.storm, LOOK.overcastSun, LOOK.overcastLight, LOOK.stormLight,
      LOOK.stormNight,
    ].join(',');
    if (bake && key !== this.bakedKey) {
      this.bakedKey = key;
      this.bake();
    }
    this.applyFlash();
  }

  /**
   * The weather the sky shows from now on (each value quantized by the caller: every change re-bakes the light).
   * True if it changed, and the light was worked out again.
   */
  setWeather(w: Readonly<SkyWeather>): boolean {
    const was = this.weather;
    if (w.cover === was.cover && w.grey === was.grey && w.storm === was.storm) return false;
    this.weather = { cover: w.cover, grey: w.grey, storm: w.storm };
    this.setTime(this.hours);
    return true;
  }

  /**
   * Lightning this frame: `light` is the flash's radiance in the sky's units (black for none), `toward` the way to the
   * strike. It lights the sky toward it, the haze, the sky's light the water and spray read, and the hemisphere light
   * for everything else; nothing is re-baked.
   */
  setFlash(light: Color, toward: Vector3): void {
    if (light.equals(this.flashLight) && light.g === 0) return;
    this.flashLight.copy(light);
    (this.sky.material.uniforms.uFlashDir.value as Vector3).copy(toward);
    this.applyFlash();
  }

  private applyFlash(): void {
    const f = this.flashLight;
    (this.sky.material.uniforms.uFlash.value as Color).copy(f);
    // The sky glows a little all over and brightly toward the strike: level ground gets a share of it.
    this.hemi.color.copy(f).multiplyScalar(0.35);
    this.skyLight.copy(this.baseSkyLight).add(this.hemi.color);
    this.fogColor.copy(f).multiplyScalar(0.2).add(this.baseFog);
  }

  /** Re-bakes the reflections and the environment light from the sky as it is now. */
  private bake(): void {
    const u = this.sky.material.uniforms;
    // The sun's disc stays out of the bake: the water draws its own glitter, and a disc in the cube map doubles it.
    const disc = u.showSunDisc.value;
    u.showSunDisc.value = 0;
    // Nor a flash of lightning: it lasts a moment, and the bake until the next.
    const flash = (u.uFlash.value as Color).clone();
    (u.uFlash.value as Color).setRGB(0, 0, 0);
    this.skyScene.add(this.sky, this.nightSky);
    this.cubeCamera.update(this.renderer, this.skyScene);
    this.env?.dispose();
    this.env = this.pmrem.fromCubemap(this.envCube.texture);
    this.scene.environment = this.env.texture;
    this.scene.add(this.sky, this.nightSky);
    u.showSunDisc.value = disc;
    (u.uFlash.value as Color).copy(flash);
  }

  /** Keeps the light on what the camera looks at, and the clouds moving. */
  follow(target: Vector3, time: number): void {
    if (this.sun instanceof DirectionalLight) {
      // Move the shadow map across the light in whole texels, so its grid stays put on the ground and shadow edges do
      // not crawl as the raft drifts (the desktop's cascades snap the same way). The axes are the shadow camera's own.
      const texel = (2 * SINGLE_HALF) / this.sun.shadow.mapSize.x;
      const right = this.lightRight.crossVectors(WORLD_UP, this.sunDir);
      if (right.lengthSq() < 1e-8) right.set(1, 0, 0);
      else right.normalize();
      const up = this.lightUp.crossVectors(this.sunDir, right);
      const a = target.dot(right), b = target.dot(up);
      const snapped = this.snapped.copy(target)
        .addScaledVector(right, Math.round(a / texel) * texel - a)
        .addScaledVector(up, Math.round(b / texel) * texel - b);
      this.sun.target.position.copy(snapped);
      this.sun.position.copy(snapped).addScaledVector(this.sunDir, 140);
    } else {
      this.sun.position.copy(this.sunDir);
    }
    this.sky.material.uniforms.time.value = time;
  }

  dispose(): void {
    this.env?.dispose();
    this.envCube.dispose();
    this.pmrem.dispose();
    this.sky.geometry.dispose();
    this.sky.material.dispose();
    this.nightSky.geometry.dispose();
    this.nightSky.material.dispose();
    this.ground.geometry.dispose();
    this.ground.material.dispose();
    this.sun.dispose();
  }
}
