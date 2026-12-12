// public/models/bear.glb: one skinned mesh on the 18-bone skeleton, its clips, flat vertex colours with the helmet's
// shell marked by alpha 0 for tinting (docs/BEAR.md §1). It parses in the browser and in Node (npm run verify:bear),
// so this file touches no DOM.
import { type AnimationClip, Bone, Color, type Object3D, SkinnedMesh } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

/** The skeleton contract: every bear has these bones, by these names (docs/BEAR.md §1). */
export const BEAR_BONES = [
  'Root', 'Spine_01', 'Spine_02', 'Spine_03', 'Neck', 'Head',
  'Shoulder_L', 'Elbow_L', 'Hand_L', 'Shoulder_R', 'Elbow_R', 'Hand_R',
  'Thigh_L', 'Shin_L', 'Foot_L', 'Thigh_R', 'Shin_R', 'Foot_R',
] as const;

export type BearBone = (typeof BEAR_BONES)[number];

export interface BearModel {
  /** The glTF scene: Bear_Rig above Root, and the skinned mesh. Clone it per bear (SkeletonUtils.clone). */
  scene: Object3D;
  mesh: SkinnedMesh;
  clips: Map<string, AnimationClip>;
}

export async function parseBear(data: ArrayBuffer): Promise<BearModel> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.parseAsync(data, '');
  let mesh: SkinnedMesh | undefined;
  gltf.scene.traverse((o) => {
    if (o instanceof SkinnedMesh) mesh = o;
  });
  if (!mesh) throw new Error('bear.glb has no skinned mesh');
  return { scene: gltf.scene, mesh, clips: new Map(gltf.animations.map((c) => [c.name, c])) };
}

export async function loadBear(url: string): Promise<BearModel> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return parseBear(await response.arrayBuffer());
}

/** The bones of a (cloned) bear by name. */
export function bonesOf(root: Object3D): Record<BearBone, Bone> {
  const out: Partial<Record<BearBone, Bone>> = {};
  root.traverse((o) => {
    if (o instanceof Bone && (BEAR_BONES as readonly string[]).includes(o.name)) out[o.name as BearBone] = o;
  });
  for (const name of BEAR_BONES) if (!out[name]) throw new Error(`bear.glb lacks the bone ${name}`);
  return out as Record<BearBone, Bone>;
}

/** The helmet's colour, from the shell's alpha mask: a team colour, a recipient's hat. */
export const HELMET_DEFAULT = new Color(0.0, 0.42, 0.38);
