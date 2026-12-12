// Poses of the bear's 18 bones, sampled from its clips and blended by hand rather than by three.js's mixer: the
// runtime decides every weight and every clip's time itself (phase-matched locomotion, clips held in step with the
// sim), and a pose is written to the bones whole each frame, so nothing a procedural layer did last frame lingers
// (the Shred Planet lesson: a mixer writes only what its actions touch).
import { type AnimationClip, type Bone, type Interpolant, type KeyframeTrack, Quaternion, Vector3 } from 'three';
import { BEAR_BONES, type BearBone } from './model.ts';

/** The body's parts, which play clips of their own (docs/BEAR.md §5). */
export type Part = 'legs' | 'spine' | 'armL' | 'armR';

export const PARTS: Record<Part, readonly BearBone[]> = {
  legs: ['Root', 'Spine_01', 'Thigh_L', 'Shin_L', 'Foot_L', 'Thigh_R', 'Shin_R', 'Foot_R'],
  spine: ['Spine_02', 'Spine_03', 'Neck', 'Head'],
  armL: ['Shoulder_L', 'Elbow_L', 'Hand_L'],
  armR: ['Shoulder_R', 'Elbow_R', 'Hand_R'],
};

export const BONE_COUNT = BEAR_BONES.length;

/** A weight per bone, from weights per part. */
export function mask(parts: Partial<Record<Part, number>>): Float32Array {
  const out = new Float32Array(BONE_COUNT);
  for (const [part, w] of Object.entries(parts) as [Part, number][]) {
    for (const b of PARTS[part]) out[BEAR_BONES.indexOf(b)] = w;
  }
  return out;
}

export const FULL = mask({ legs: 1, spine: 1, armL: 1, armR: 1 });
export const UPPER = mask({ spine: 1, armL: 1, armR: 1 });

export interface BonePose {
  p: Vector3;
  q: Quaternion;
}

export type Pose = BonePose[];

export function newPose(): Pose {
  return BEAR_BONES.map(() => ({ p: new Vector3(), q: new Quaternion() }));
}

export function copyPose(to: Pose, from: Pose): Pose {
  for (let i = 0; i < BONE_COUNT; i++) {
    to[i].p.copy(from[i].p);
    to[i].q.copy(from[i].q);
  }
  return to;
}

/** to = to blended toward `from` by `w` (per bone, times `m` if given): position lerped, rotation slerped. */
export function blendPose(to: Pose, from: Pose, w: number, m?: Float32Array): void {
  if (w <= 0) return;
  for (let i = 0; i < BONE_COUNT; i++) {
    const k = m ? w * m[i] : w;
    if (k <= 0) continue;
    if (k >= 1) {
      to[i].p.copy(from[i].p);
      to[i].q.copy(from[i].q);
    } else {
      to[i].p.lerp(from[i].p, k);
      to[i].q.slerp(from[i].q, k);
    }
  }
}

/** A weighted average of poses, built up one at a time: add() each with its weight, then finish(). */
export class PoseSum {
  private readonly p = BEAR_BONES.map(() => new Vector3());
  private readonly q = BEAR_BONES.map(() => new Quaternion(0, 0, 0, 0));
  private total = 0;

  clear(): void {
    for (let i = 0; i < BONE_COUNT; i++) {
      this.p[i].set(0, 0, 0);
      this.q[i].set(0, 0, 0, 0);
    }
    this.total = 0;
  }

  add(pose: Pose, w: number): void {
    if (w <= 0) return;
    for (let i = 0; i < BONE_COUNT; i++) {
      this.p[i].addScaledVector(pose[i].p, w);
      const q = pose[i].q;
      const acc = this.q[i];
      // Quaternions q and -q are the same turn: add each on the side of what is already summed.
      const s = acc.x * q.x + acc.y * q.y + acc.z * q.z + acc.w * q.w < 0 ? -w : w;
      acc.set(acc.x + q.x * s, acc.y + q.y * s, acc.z + q.z * s, acc.w + q.w * s);
    }
    this.total += w;
  }

  get weight(): number {
    return this.total;
  }

  finish(out: Pose): Pose {
    if (this.total <= 0) return out;
    for (let i = 0; i < BONE_COUNT; i++) {
      out[i].p.copy(this.p[i]).divideScalar(this.total);
      out[i].q.copy(this.q[i]).normalize();
    }
    return out;
  }
}

/** The track's own interpolant (slerp for rotations): setInterpolation() installs it at runtime, three's types leave
 * it out. */
function interpolant(track: KeyframeTrack): Interpolant {
  return (track as KeyframeTrack & { createInterpolant(): Interpolant }).createInterpolant();
}

/** One clip, ready to sample at any time. */
export class ClipPose {
  readonly name: string;
  readonly duration: number;
  private readonly position: (Interpolant | null)[] = [];
  private readonly rotation: (Interpolant | null)[] = [];
  private readonly rest: Pose;

  constructor(clip: AnimationClip, rest: Pose) {
    this.rest = rest;
    this.name = clip.name;
    this.duration = clip.duration;
    for (let i = 0; i < BONE_COUNT; i++) {
      this.position.push(null);
      this.rotation.push(null);
    }
    for (const track of clip.tracks) {
      const dot = track.name.lastIndexOf('.');
      const bone = BEAR_BONES.indexOf(track.name.slice(0, dot) as BearBone);
      if (bone < 0) continue;
      const path = track.name.slice(dot + 1);
      if (path === 'position') this.position[bone] = interpolant(track);
      else if (path === 'quaternion') this.rotation[bone] = interpolant(track);
    }
  }

  /** The pose at `time` s: looped into the clip if `loop`, else held at its ends. */
  sample(time: number, out: Pose, loop: boolean): Pose {
    let t = time;
    if (loop) t = ((t % this.duration) + this.duration) % this.duration;
    else t = Math.min(Math.max(t, 0), this.duration);
    for (let i = 0; i < BONE_COUNT; i++) {
      const p = this.position[i];
      const q = this.rotation[i];
      if (p) out[i].p.fromArray(p.evaluate(t) as unknown as number[]);
      else out[i].p.copy(this.rest[i].p);
      if (q) out[i].q.fromArray(q.evaluate(t) as unknown as number[]);
      else out[i].q.copy(this.rest[i].q);
    }
    return out;
  }
}

/** Every clip of the bear by name, and the rest pose (the bones as loaded). */
export class ClipBank {
  readonly rest: Pose = newPose();
  private readonly clips = new Map<string, ClipPose>();

  constructor(bones: Record<BearBone, Bone>, clips: Map<string, AnimationClip>) {
    BEAR_BONES.forEach((name, i) => {
      this.rest[i].p.copy(bones[name].position);
      this.rest[i].q.copy(bones[name].quaternion);
    });
    for (const [name, clip] of clips) this.clips.set(name, new ClipPose(clip, this.rest));
  }

  get(name: string): ClipPose {
    const c = this.clips.get(name);
    if (!c) throw new Error(`bear.glb has no clip ${name}`);
    return c;
  }

  has(name: string): boolean {
    return this.clips.has(name);
  }

  names(): string[] {
    return [...this.clips.keys()];
  }
}

/** Writes a pose onto the bones (their local position and rotation). */
export function applyPose(pose: Pose, bones: Record<BearBone, Bone>): void {
  BEAR_BONES.forEach((name, i) => {
    bones[name].position.copy(pose[i].p);
    bones[name].quaternion.copy(pose[i].q);
  });
}

export function boneIndex(name: BearBone): number {
  return BEAR_BONES.indexOf(name);
}
