// Two-bone IK on the bear's bones, in world space: a leg (thigh, shin, paw) or an arm (shoulder, elbow, hand)
// reaches for a point, the middle joint bending toward a pole. The end bone keeps its world rotation (a paw stays
// flat on the ground, a hand keeps its grip). Callers update world matrices first and keep the bear's outer groups
// free of non-uniform scale while solving (the squash is applied after).
import { type Bone, Quaternion, Vector3 } from 'three';

const a = new Vector3();
const b = new Vector3();
const c = new Vector3();
const t = new Vector3();
const dir = new Vector3();
const bend = new Vector3();
const want = new Vector3();
const from = new Vector3();
const endQ = new Quaternion();
const parentQ = new Quaternion();
const turn = new Quaternion();
const tmp = new Quaternion();

/** Turns a bone by a world-space rotation (its children follow). */
function turnWorld(bone: Bone, rotation: Quaternion): void {
  bone.parent!.getWorldQuaternion(parentQ);
  // local' = parent^-1 * R * parent * local
  tmp.copy(parentQ).invert().multiply(rotation).multiply(parentQ);
  bone.quaternion.premultiply(tmp);
  bone.updateMatrixWorld(true);
}

/** Sets a bone's world rotation. */
function setWorldRotation(bone: Bone, q: Quaternion): void {
  bone.parent!.getWorldQuaternion(parentQ);
  bone.quaternion.copy(parentQ.invert()).multiply(q);
  bone.updateMatrixWorld(true);
}

/**
 * Bends upper and lower so that `end`'s joint reaches `target` (as near as the bones allow), the middle joint toward
 * `pole` (a direction). `weight` blends from the pose as it was (0) to the solved one (1). Returns how far the end
 * joint stays from the target.
 */
export function reach(upper: Bone, lower: Bone, end: Bone, target: Vector3, pole: Vector3, weight = 1): number {
  if (weight <= 0) return 0;
  upper.getWorldPosition(a);
  lower.getWorldPosition(b);
  end.getWorldPosition(c);
  end.getWorldQuaternion(endQ);
  const l1 = a.distanceTo(b);
  const l2 = b.distanceTo(c);
  t.copy(c).lerp(target, Math.min(1, weight));
  dir.subVectors(t, a);
  const d = Math.min(Math.max(dir.length(), Math.abs(l1 - l2) + 1e-4), (l1 + l2) * 0.9995);
  dir.normalize();
  bend.copy(pole).addScaledVector(dir, -pole.dot(dir));
  if (bend.lengthSq() < 1e-8) bend.subVectors(b, a).addScaledVector(dir, -b.clone().sub(a).dot(dir));
  if (bend.lengthSq() < 1e-8) return t.distanceTo(c);
  bend.normalize();
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const up = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  // The middle joint's new place, then each bone turned onto its new direction.
  want.copy(a).addScaledVector(dir, along).addScaledVector(bend, up);
  from.subVectors(b, a).normalize();
  turn.setFromUnitVectors(from, want.clone().sub(a).normalize());
  turnWorld(upper, turn);
  lower.getWorldPosition(b);
  end.getWorldPosition(c);
  from.subVectors(c, b).normalize();
  const goal = a.clone().addScaledVector(dir, d);
  turn.setFromUnitVectors(from, goal.sub(b).normalize());
  turnWorld(lower, turn);
  setWorldRotation(end, endQ);
  end.getWorldPosition(c);
  return c.distanceTo(target);
}
