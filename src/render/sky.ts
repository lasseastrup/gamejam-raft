// The sky, the sun and the light they cast: one light for everything (docs/LOOK.md §1, §3). The sky's own picture
// is baked into a cube map for the water's reflections and a PMREM environment for every other material, and re-baked
// only when the time of day or the look changes. The haze and the ambient light come from the same sky model, on the
// CPU (skyModel.ts), so everything agrees on how bright the day is.
import {
  CircleGeometry, Color, CubeCamera, DirectionalLight, Fog, HalfFloatType, HemisphereLight, LinearMipmapLinearFilter,
  MathUtils, Mesh, MeshBasicMaterial, PMREMGenerator, Scene, Vector3, WebGLCubeRenderTarget, type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { LOOK } from './look.ts';
import { horizonRadiance, type SkyParams, skyIrradiance } from './skyModel.ts';

/** Where the sun is at a time of day (hours). North is +z, so the river (flowing toward -z) runs into the light. */
export function sunDirection(hours: number, out = new Vector3()): Vector3 {
  const day = MathUtils.clamp((hours - 6) / 14, -0.1, 1.1);
  const elevation = MathUtils.degToRad(57) * Math.sin(Math.PI * day);
  const azimuth = MathUtils.degToRad(90 + 180 * day);
  // Azimuth turns clockwise from north (+z) through east (-x).
  return out.set(-Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));
}

/** A rough albedo of the land around the river (grass, trees, shade), for the light it bounces. */
const LAND_ALBEDO: [number, number, number] = [0.07, 0.1, 0.05];

export class SkyRig {
  readonly sky: Sky;
  readonly sun: DirectionalLight;
  readonly hemi: HemisphereLight;
  readonly fog: Fog;
  /** The sky as a cube map, for the water. */
  readonly envCube: WebGLCubeRenderTarget;
  readonly sunDir = new Vector3();
  /** The sun's light on a surface facing it, and the sky's on a level one: the water lights itself with these. */
  readonly sunLight = new Color();
  readonly skyLight = new Color();
  /** The exposure for the light as it is now: the eye adapting over the day. */
  exposure = LOOK.exposure;
  hours = 10.5;
  private readonly skyScene = new Scene();
  private readonly ground: Mesh<CircleGeometry, MeshBasicMaterial>;
  private readonly cubeCamera: CubeCamera;
  private readonly pmrem: PMREMGenerator;
  private env: WebGLRenderTarget | null = null;
  private readonly renderer: WebGLRenderer;
  private readonly scene: Scene;

  constructor(renderer: WebGLRenderer, scene: Scene, shadowMapSize: number) {
    this.renderer = renderer;
    this.scene = scene;
    this.sky = new Sky();
    this.sky.scale.setScalar(10000);
    this.sky.renderOrder = -1;
    scene.add(this.sky);

    this.sun = new DirectionalLight(0xffffff, LOOK.sun);
    this.sun.castShadow = shadowMapSize > 0;
    this.sun.shadow.mapSize.set(shadowMapSize, shadowMapSize);
    const cam = this.sun.shadow.camera;
    cam.left = -40;
    cam.right = 40;
    cam.top = 40;
    cam.bottom = -40;
    cam.near = 1;
    cam.far = 280;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.05;
    scene.add(this.sun, this.sun.target);

    // The environment already holds the sky; this adds only the light bounced up from the ground.
    this.hemi = new HemisphereLight(0x000000, 0x000000, 1);
    scene.add(this.hemi);
    this.fog = new Fog(0xffffff, LOOK.fogNear, LOOK.fogFar);
    scene.fog = this.fog;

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
    this.hours = hours;
    sunDirection(hours, this.sunDir);
    const u = this.sky.material.uniforms;
    u.sunPosition.value.copy(this.sunDir);
    u.turbidity.value = LOOK.turbidity;
    u.rayleigh.value = LOOK.rayleigh;
    u.mieCoefficient.value = LOOK.mie;
    u.mieDirectionalG.value = LOOK.mieG;
    u.cloudCoverage.value = LOOK.cloudCoverage;
    u.cloudDensity.value = 0.5;
    u.cloudScale.value = 0.00025;

    // Warmer and dimmer toward the horizon, gone below it.
    const el = Math.max(0, this.sunDir.y);
    const warm = MathUtils.smoothstep(el, 0.02, 0.55);
    const up = MathUtils.smoothstep(this.sunDir.y, -0.02, 0.12);
    this.sun.color.setRGB(1, 0.6 + 0.37 * warm, 0.38 + 0.52 * warm);
    this.sun.intensity = LOOK.sun * up;
    this.sunLight.copy(this.sun.color).multiplyScalar(this.sun.intensity);

    const sky = skyIrradiance(this.sunDir, this.params());
    this.skyLight.setRGB(sky[0], sky[1], sky[2]).multiplyScalar(LOOK.env);
    const horizon = horizonRadiance(this.sunDir, this.params());
    this.fog.color.setRGB(horizon[0], horizon[1], horizon[2]);
    this.fog.near = LOOK.fogNear;
    this.fog.far = LOOK.fogFar;

    // The land's brightness: its albedo under the sun and the sky (what it bounces back up).
    const level = this.sunLight.clone().multiplyScalar(el).add(this.skyLight);
    const luminance = 0.2126 * level.r + 0.7152 * level.g + 0.0722 * level.b;
    this.exposure = LOOK.exposure * Math.pow(LOOK.exposureRef / Math.max(0.5, luminance), LOOK.exposureAdapt);
    const land = new Color(LAND_ALBEDO[0] * level.r, LAND_ALBEDO[1] * level.g, LAND_ALBEDO[2] * level.b).multiplyScalar(1 / Math.PI);
    this.ground.material.color.copy(land);
    this.hemi.groundColor.copy(land).multiplyScalar(LOOK.bounce);
    this.scene.environmentIntensity = LOOK.env;
    this.bake();
  }

  /** Re-bakes the reflections and the environment light from the sky as it is now. */
  private bake(): void {
    const u = this.sky.material.uniforms;
    // The sun's disc stays out of the bake: the water draws its own glitter, and a disc in the cube map doubles it.
    const disc = u.showSunDisc.value;
    u.showSunDisc.value = 0;
    this.skyScene.add(this.sky);
    this.cubeCamera.update(this.renderer, this.skyScene);
    this.env?.dispose();
    this.env = this.pmrem.fromCubemap(this.envCube.texture);
    this.scene.environment = this.env.texture;
    this.scene.add(this.sky);
    u.showSunDisc.value = disc;
  }

  /** Keeps the sun's shadow box on what the camera looks at. */
  follow(target: Vector3, time: number): void {
    this.sun.target.position.copy(target);
    this.sun.position.copy(target).addScaledVector(this.sunDir, 140);
    this.sky.material.uniforms.time.value = time;
  }

  dispose(): void {
    this.env?.dispose();
    this.envCube.dispose();
    this.pmrem.dispose();
    this.sky.geometry.dispose();
    this.sky.material.dispose();
    this.ground.geometry.dispose();
    this.ground.material.dispose();
  }
}
