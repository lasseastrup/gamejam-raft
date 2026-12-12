// The river camera (docs/GAME-DESIGN.md §9): behind and above the raft, looking ahead along the current. Its yaw is
// the sim's view yaw, so "up the screen" means the same thing to the stick and the eye; its distance, pitch and
// smoothing are the renderer's own.
import { MathUtils, PerspectiveCamera, Vector3 } from 'three';

export type CameraMode = 'follow' | 'wide' | 'top' | 'deck';
export const CAMERA_MODES: readonly CameraMode[] = ['follow', 'wide', 'top', 'deck'];

/**
 * The camera sits `distance` from the raft, `pitch` degrees above it, swung `orbit` degrees round from straight
 * behind, and looks at a point `ahead` of it. `deck` is for looking at the raft itself: low and close, from the rear
 * quarter, where the waterline, the floats and a list show.
 */
const FRAMING: Record<CameraMode, { pitch: number; distance: number; ahead: number; fov: number; orbit: number }> = {
  follow: { pitch: 46, distance: 20, ahead: 8, fov: 50, orbit: 0 },
  wide: { pitch: 36, distance: 52, ahead: 24, fov: 50, orbit: 0 },
  top: { pitch: 89, distance: 70, ahead: 0, fov: 45, orbit: 0 },
  deck: { pitch: 13, distance: 7.5, ahead: 0, fov: 45, orbit: 40 },
};

export class CameraRig {
  readonly camera = new PerspectiveCamera(50, 1, 0.3, 4000);
  mode: CameraMode = 'follow';
  /** The point the camera looks at, smoothed so the raft's bobbing does not shake the view. */
  readonly focus = new Vector3();
  private readonly focusVel = new Vector3();
  private placed = false;

  /** Moves the camera to frame `target` (the raft at water level) under the view yaw. */
  update(target: Vector3, viewYaw: number, dt: number, aspect: number): void {
    if (!this.placed || dt <= 0 || dt > 0.5) {
      this.focus.copy(target);
      this.focusVel.set(0, 0, 0);
      this.placed = true;
    } else {
      // A critically damped spring.
      const w = 5;
      const ax = w * w * (target.x - this.focus.x) - 2 * w * this.focusVel.x;
      const ay = w * w * (target.y - this.focus.y) - 2 * w * this.focusVel.y;
      const az = w * w * (target.z - this.focus.z) - 2 * w * this.focusVel.z;
      this.focusVel.x += ax * dt;
      this.focusVel.y += ay * dt;
      this.focusVel.z += az * dt;
      this.focus.addScaledVector(this.focusVel, dt);
    }
    const f = FRAMING[this.mode];
    // A phone held upright: a narrow view with thumbs over its lower quarter. Widen the view and pull back to keep the
    // banks in sight, and look less far ahead so the raft rides above the touch buttons (at about 60 % of the height,
    // against 74 % in landscape) while still showing about 100 m of river ahead.
    const k = aspect < 1 ? Math.min(1, (1 / aspect - 1) / 0.6) : 0;
    const fov = f.fov * (1 + 0.2 * k);
    const distance = f.distance * (1 + 0.3 * k);
    const ahead = f.ahead * (1 - 0.35 * k);
    const fx = -Math.sin(viewYaw), fz = -Math.cos(viewYaw);
    const pitch = MathUtils.degToRad(f.pitch);
    const lookX = this.focus.x + fx * ahead, lookZ = this.focus.z + fz * ahead;
    const back = Math.cos(pitch) * distance;
    const swung = viewYaw + MathUtils.degToRad(f.orbit);
    const bx = -Math.sin(swung), bz = -Math.cos(swung);
    this.camera.position.set(this.focus.x - bx * back, this.focus.y + Math.sin(pitch) * distance, this.focus.z - bz * back);
    if (this.mode === 'top') {
      // Straight down, with up the screen downstream.
      this.camera.up.set(fx, 0, fz);
    } else {
      this.camera.up.set(0, 1, 0);
    }
    this.camera.lookAt(lookX, this.focus.y, lookZ);
    if (this.camera.aspect !== aspect || this.camera.fov !== fov) {
      this.camera.aspect = aspect;
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  /** Jumps to the target next update instead of gliding there (after a reset). */
  snap(): void {
    this.placed = false;
  }
}
