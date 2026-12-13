// The river's surface (docs/LOOK.md §2): the field baked into a texture array, a ribbon of chunk meshes along the
// centreline, and the water material that refracts, reflects, foams and glitters. The pipeline draws it after the
// opaque scene, from a copy of which it reads what lies under and around it.
import {
  type BufferGeometry, type Color, type DataTexture, Group, Mesh, type PerspectiveCamera, type ShaderMaterial,
  type Texture, type Vector2, type Vector3, type Vector4, type WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RiverField } from '../../sim/river/field.ts';
import type { Lamps } from '../lanterns.ts';
import { LAYER_WATER } from '../layers.ts';
import { LOOK } from '../look.ts';
import type { Quality } from '../quality.ts';
import { FallsView, syncFalls } from './falls.ts';
import { bakeField, type FieldBake } from './field.ts';
import { ribbonLayout } from './layout.ts';
import { MAX_LAMPS, MAX_WHIRLPOOLS, WATER_DEBUG, type WaterDebug, waterMaterial } from './material.ts';
import { chunkGeometry } from './mesh.ts';
import { RIPPLE_SIZE, type RippleSim, type RippleSource } from './ripples.ts';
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
  /** How dark the sun's shadows are (sky.ts `SkyRig.shadows`; 1 when left out): its glitter goes with them. */
  shadows?: number;
}

export class WaterView {
  readonly group = new Group();
  readonly material: ShaderMaterial;
  readonly bake: FieldBake;
  private readonly meshes: Mesh[] = [];
  private debug: WaterDebug = 'off';
  private readonly quality: Quality;
  private readonly ripples: RippleSim | null;
  private readonly falls: FallsView;
  private readonly envCube: Texture;

  constructor(river: RiverField, envCube: Texture, textures: WaterTextures, quality: Quality, ripples: RippleSim | null) {
    this.quality = quality;
    this.ripples = ripples;
    this.envCube = envCube;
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
    // The whirlpools never move: hand them over once.
    const whirls = river.whirlpools.slice(0, MAX_WHIRLPOOLS);
    whirls.forEach((w, i) => {
      (u.uWhirlA.value as Vector4[])[i].set(w.x, w.z, w.core, w.reach);
      (u.uWhirlB.value as Vector4[])[i].set(w.dip, w.speed, w.sense, 0);
    });
    u.uWhirls.value = whirls.length;
    // A tier may draw a few chunks as one mesh (Quality.waterChunks): each vertex names its chunk's layer, so they
    // merge as they are, and a wide view of the river draws fewer calls.
    const fineStep = quality.tier === 'phone' ? 1 : 0.6;
    for (let i = 0; i < layout.chunks; i += quality.waterChunks) {
      const parts: BufferGeometry[] = [];
      for (let k = i; k < Math.min(layout.chunks, i + quality.waterChunks); k++) {
        parts.push(chunkGeometry(river, this.bake, k, { step: 2, fineStep, cols: 20 }));
      }
      const geometry = parts.length === 1 ? parts[0] : mergeGeometries(parts);
      if (parts.length > 1) for (const g of parts) g.dispose();
      const mesh = new Mesh(geometry, this.material);
      mesh.layers.set(LAYER_WATER);
      mesh.receiveShadow = true;
      this.meshes.push(mesh);
      this.group.add(mesh);
    }
    ripples?.setRiver(this.meshes, this.bake.texture);
    this.falls = new FallsView(river);
    this.group.add(this.falls.group);
  }

  /** Steps the wakes around (x, z) by `dt` seconds, pushed by `sources` and dented by `rain` (0..1), for the material. */
  stepRipples(renderer: WebGLRenderer, x: number, z: number, surfaceY: number, dt: number, sources: readonly RippleSource[], rain = 0): void {
    const sim = this.ripples;
    const u = this.material.uniforms;
    if (!sim) {
      (u.uRippleRect.value as Vector4).w = 0;
      return;
    }
    sim.update(renderer, x, z, surfaceY, dt, sources, rain, LOOK.rainRings);
    u.uRipples.value = sim.texture;
    (u.uRippleRect.value as Vector4).set(sim.centre.x, sim.centre.y, RIPPLE_SIZE, 1);
    (u.uRippleTexel.value as Vector2).set(1 / sim.texels, 1 / sim.texels);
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
    // Phones get one cheap layer of caustics; the others the sharper web where two layers cross.
    u.uCausticLayers.value = this.quality.tier === 'phone' ? 1 : 2;
    u.uShoreFade.value = LOOK.shoreFade;
    u.uSSR.value = this.quality.ssrSteps > 0 ? LOOK.ssr : 0;
    u.uSSRSteps.value = this.quality.ssrSteps;
    // The glitter is the sun's disc mirrored (the moon's at night). Under a closed grey deck the disc is gone and
    // what light gets through is diffuse, so the glitter fades out with the shadows rather than with the light.
    u.uGlint.value = LOOK.glint * (light.shadows ?? 1);
    u.uReflect.value = LOOK.reflect;
    u.uWake.value = LOOK.wake;
    u.uDebug.value = WATER_DEBUG.indexOf(this.debug);
    u.uEnvLod.value = 1 + LOOK.roughness * 4;
  }

  /** The lanterns lit on the raft (render/lanterns.ts): their light on the water and their glints. */
  setLamps(lamps: Lamps): void {
    const u = this.material.uniforms;
    const n = Math.min(lamps.count, MAX_LAMPS);
    for (let i = 0; i < n; i++) {
      (u.uLampPos.value as Vector4[])[i].copy(lamps.pos[i]);
      (u.uLampLight.value as Color[])[i].copy(lamps.light[i]);
    }
    u.uLamps.value = n;
  }

  /** What the water reads from the frame: the scene copy (colour, linear depth in alpha) and the camera. */
  setFrame(copy: Texture, resolution: Vector2, camera: PerspectiveCamera): void {
    const u = this.material.uniforms;
    u.uScene.value = copy;
    (u.uResolution.value as Vector2).copy(resolution);
    (u.uCameraWorld.value as typeof camera.matrixWorld).copy(camera.matrixWorld);
    const p = camera.projectionMatrix.elements;
    (u.uProjScale.value as Vector2).set(1 / p[0], 1 / p[5]);
    if (this.falls.count) syncFalls(this.falls, this.material, this.envCube);
  }

  setDebug(mode: WaterDebug): void {
    this.debug = mode;
  }

  /** The water's meshes (a chunk or a few each), for passes that draw it with another material (the ripples' flow capture). */
  chunks(): readonly Mesh[] {
    return this.meshes;
  }

  dispose(): void {
    this.ripples?.clearRiver();
    this.falls.dispose();
    for (const m of this.meshes) m.geometry.dispose();
    this.material.dispose();
    this.bake.texture.dispose();
  }
}
