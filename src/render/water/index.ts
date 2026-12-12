// The river's surface (docs/LOOK.md §2): the field baked into a texture array, a ribbon of chunk meshes along the
// centreline, and the water material that refracts, reflects, foams and glitters. The pipeline draws it after the
// opaque scene, from a copy of which it reads what lies under and around it.
import {
  type Color, type DataTexture, Group, Mesh, type PerspectiveCamera, type ShaderMaterial, type Texture,
  type Vector2, type Vector3,
} from 'three';
import type { RiverField } from '../../sim/river/field.ts';
import { LAYER_WATER } from '../layers.ts';
import { LOOK } from '../look.ts';
import type { Quality } from '../quality.ts';
import { bakeField, type FieldBake } from './field.ts';
import { ribbonLayout } from './layout.ts';
import { WATER_DEBUG, type WaterDebug, waterMaterial } from './material.ts';
import { chunkGeometry } from './mesh.ts';
import { causticsTexture, foamTexture, waterNormalTexture } from './textures.ts';

export { EXTEND_DOWN, EXTEND_UP, extendedCentre } from './layout.ts';

/** The water's procedural textures: made once, shared by every river shown. */
export class WaterTextures {
  readonly normals: DataTexture;
  readonly foam: DataTexture;
  readonly caustics: DataTexture;

  constructor(quality: Quality) {
    this.normals = waterNormalTexture(quality.waterNormalSize);
    this.foam = foamTexture(quality.waterNormalSize);
    this.caustics = causticsTexture(quality.tier === 'phone' ? 128 : 256);
  }

  dispose(): void {
    this.normals.dispose();
    this.foam.dispose();
    this.caustics.dispose();
  }
}

export interface WaterLight {
  sunDir: Vector3;
  sunLight: Color;
  skyLight: Color;
}

export class WaterView {
  readonly group = new Group();
  readonly material: ShaderMaterial;
  readonly bake: FieldBake;
  private readonly meshes: Mesh[] = [];
  private debug: WaterDebug = 'off';
  private readonly quality: Quality;

  constructor(river: RiverField, envCube: Texture, textures: WaterTextures, quality: Quality) {
    this.quality = quality;
    const layout = ribbonLayout(river);
    this.bake = bakeField(river, layout, { ds: quality.fieldStep, cols: quality.fieldCols });
    this.material = waterMaterial();
    const u = this.material.uniforms;
    // Textures go in after the material's uniforms are made: UniformsUtils clones values, and a texture must stay
    // shared.
    u.uEnv.value = envCube;
    u.uNormals.value = textures.normals;
    u.uFoamTex.value = textures.foam;
    u.uCaustics.value = textures.caustics;
    u.uField.value = this.bake.texture;
    u.uDetail.value = quality.waterDetail ? 1 : 0;
    for (let i = 0; i < layout.chunks; i++) {
      const mesh = new Mesh(chunkGeometry(river, this.bake, i, { step: 2, cols: 20 }), this.material);
      mesh.layers.set(LAYER_WATER);
      mesh.receiveShadow = true;
      this.meshes.push(mesh);
      this.group.add(mesh);
    }
  }

  /** The look numbers, the time and the light: once a frame. */
  update(time: number, light: WaterLight): void {
    const u = this.material.uniforms;
    u.uTime.value = time;
    (u.uSunDir.value as Vector3).copy(light.sunDir);
    (u.uSunLight.value as Color).copy(light.sunLight);
    (u.uSkyLight.value as Color).copy(light.skyLight);
    (u.uAbsorb.value as Vector3).set(LOOK.absorbR, LOOK.absorbG, LOOK.absorbB);
    (u.uScatter.value as Color).setRGB(LOOK.waterR, LOOK.waterG, LOOK.waterB);
    u.uDown.value = LOOK.waterDown;
    u.uRipple.value = LOOK.ripples;
    u.uRefract.value = LOOK.refract;
    u.uRoughness.value = LOOK.roughness;
    u.uFoamAlbedo.value = LOOK.foam;
    u.uFoamAmount.value = LOOK.foamAmount;
    u.uFoamScale.value = LOOK.foamScale;
    u.uCaustic.value = LOOK.caustics * (this.quality.caustics ? 1 : 0);
    u.uShoreFade.value = LOOK.shoreFade;
    u.uSSR.value = this.quality.ssrSteps > 0 ? LOOK.ssr : 0;
    u.uSSRSteps.value = this.quality.ssrSteps;
    u.uGlint.value = LOOK.glint;
    u.uReflect.value = LOOK.reflect;
    u.uWake.value = LOOK.wake;
    u.uDebug.value = WATER_DEBUG.indexOf(this.debug);
  }

  /** What the water reads from the frame: the scene copy (colour, linear depth in alpha) and the camera. */
  setFrame(copy: Texture, resolution: Vector2, camera: PerspectiveCamera): void {
    const u = this.material.uniforms;
    u.uScene.value = copy;
    (u.uResolution.value as Vector2).copy(resolution);
    (u.uCameraWorld.value as typeof camera.matrixWorld).copy(camera.matrixWorld);
    const p = camera.projectionMatrix.elements;
    (u.uProjScale.value as Vector2).set(1 / p[0], 1 / p[5]);
  }

  /** The ripple simulation's state, where it lies and how fine it is (src/render/water/ripples.ts). */
  setRipples(texture: Texture | null, x: number, z: number, size: number, texels: number): void {
    const u = this.material.uniforms;
    u.uRipples.value = texture;
    (u.uRippleRect.value as { set(x: number, y: number, z: number, w: number): void }).set(x, z, size, texture ? 1 : 0);
    (u.uRippleTexel.value as Vector2).set(1 / texels, 1 / texels);
  }

  setDebug(mode: WaterDebug): void {
    this.debug = mode;
  }

  /** The chunk meshes, for passes that draw the water with another material (the ripples' flow capture). */
  chunks(): readonly Mesh[] {
    return this.meshes;
  }

  dispose(): void {
    for (const m of this.meshes) m.geometry.dispose();
    this.material.dispose();
    this.bake.texture.dispose();
  }
}
