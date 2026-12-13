// The bear's body in the physics world: a kinematic capsule moved by Rapier's character controller. It is a collider
// with no rigid body, in a collision group of its own that meets nothing in the solver (so it never pushes anything by
// contact; its weight and steps reach the raft as Raft.carry and impulses, bear/bear.ts), while the controller and
// the probes here look for what it stands on and bumps into. It keeps its pose in the frame of the body it rides
// (the deck it stands on, the edge it hangs from, the station it works) and is put back there after every physics
// step, so it moves, rises and turns with a raft exactly and the controller only has to resolve the bear's own steps.
//
// Rapier's scene queries see the world as its last step left it (a collider made since is found only after the next
// step), so the sim ticks the bear right after the step (sim.ts).
import { PI, wrapAngle } from '../core/dmath.ts';
import { rotate, yawOfQuat } from '../core/frames.ts';
import { PACKAGE_BODY } from '../cargo/cargo.ts';
import { CHICKEN_BODY } from '../cargo/live.ts';
import { type Collider, RAPIER, type RigidBody, type World } from '../physics/rapier.ts';
import { AFLOAT_GROUP, CARGO_GROUP, LOOSE_GROUP, RAFT_GROUP } from '../raft/raft.ts';
import { BEAR } from '../rules/bear.ts';
import type { Vec3 } from './types.ts';

/** The bear's collision group: nothing meets it in the solver. */
export const BEAR_GROUP = 0x0010;
/** What the bear's controller and probes meet: the raft and what is on it, pieces afloat, packages, and everything fixed. */
export const BEAR_MEETS = (BEAR_GROUP << 16) | RAFT_GROUP | LOOSE_GROUP | AFLOAT_GROUP | CARGO_GROUP;

/** A ray's hit: where, the surface's normal there, and what it hit. */
export interface RayHit {
  x: number;
  y: number;
  z: number;
  distance: number;
  normal: Vec3;
  collider: Collider;
  /** The body it belongs to; null for something fixed. */
  body: RigidBody | null;
}

const tmp = { x: 0, y: 0, z: 0 };
const desired = { x: 0, y: 0, z: 0 };
const probe = { x: 0, y: 0, z: 0 };

export class BearBody {
  readonly world: World;
  readonly collider: Collider;
  /** Its feet, the bottom of the capsule, in the world, and its facing. */
  readonly feet: Vec3;
  yaw: number;
  /** The body whose frame its pose is kept in, and its pose there; null while it is fixed in the world or free. */
  frame: RigidBody | null = null;
  readonly local: Vec3 = { x: 0, y: 0, z: 0 };
  localYaw = 0;
  /** The frame body's yaw when the local pose was last taken or followed. */
  private frameYaw = 0;
  private readonly controller: InstanceType<typeof RAPIER.KinematicCharacterController>;
  private readonly ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  /** Packages loose on their own bodies are pushed, not stood on or walked into (bear.ts shoves them). */
  readonly skip: (c: Collider) => boolean;
  private stepping = false;

  constructor(world: World, feet: Vec3, yaw: number) {
    this.world = world;
    this.feet = { x: feet.x, y: feet.y, z: feet.z };
    this.yaw = yaw;
    const half = BEAR.height / 2 - BEAR.radius;
    this.collider = world.createCollider(RAPIER.ColliderDesc.capsule(half, BEAR.radius)
      .setTranslation(feet.x, feet.y + BEAR.height / 2 + BEAR.skin + BEAR.hover, feet.z)
      .setCollisionGroups(BEAR_GROUP << 16));
    const c = world.createCharacterController(BEAR.skin);
    c.setUp({ x: 0, y: 1, z: 0 });
    c.setSlideEnabled(true);
    c.setMaxSlopeClimbAngle((BEAR.maxSlope * PI) / 180);
    c.setMinSlopeSlideAngle((BEAR.maxSlope * PI) / 180);
    c.disableSnapToGround();
    c.disableAutostep();
    c.setApplyImpulsesToDynamicBodies(false);
    this.controller = c;
    // Inside the controller's filter Rapier may not be asked about a collider (it is mid-query), so this reads only
    // what the JavaScript side keeps: the parent body and the mark cargo puts on a package's or a chicken's own body.
    this.skip = (other: Collider) => {
      const parent = other.parent();
      return !(parent && (parent.userData === PACKAGE_BODY || parent.userData === CHICKEN_BODY));
    };
  }

  /** Puts the capsule over the feet. */
  sync(): void {
    tmp.x = this.feet.x;
    tmp.y = this.feet.y + BEAR.height / 2 + BEAR.skin + BEAR.hover;
    tmp.z = this.feet.z;
    this.collider.setTranslation(tmp);
  }

  /** Sets the feet (world) and puts the capsule there. */
  place(x: number, y: number, z: number): void {
    this.feet.x = x;
    this.feet.y = y;
    this.feet.z = z;
    this.sync();
  }

  /**
   * Moves the bear by (dx, dy, dz) through the character controller, which slides it along what it meets and, with
   * `step`, climbs steps up to BEAR.stepHeight. Writes the movement done into `out`.
   */
  move(dx: number, dy: number, dz: number, step: boolean, out: Vec3): Vec3 {
    const c = this.controller;
    if (step !== this.stepping) {
      if (step) c.enableAutostep(BEAR.stepHeight, BEAR.stepWidth, true);
      else c.disableAutostep();
      this.stepping = step;
    }
    desired.x = dx;
    desired.y = dy;
    desired.z = dz;
    c.computeColliderMovement(this.collider, desired, undefined, BEAR_MEETS, this.skip);
    const m = c.computedMovement();
    out.x = m.x;
    out.y = m.y;
    out.z = m.z;
    this.place(this.feet.x + m.x, this.feet.y + m.y, this.feet.z + m.z);
    return out;
  }

  /** What the last move bumped into: each collider it met, and that collider's normal where it met it. */
  bumps(): { collider: Collider; normal: Vec3 }[] {
    const out: { collider: Collider; normal: Vec3 }[] = [];
    const n = this.controller.numComputedCollisions();
    for (let i = 0; i < n; i++) {
      const hit = this.controller.computedCollision(i);
      if (hit?.collider) out.push({ collider: hit.collider, normal: { x: hit.normal1.x, y: hit.normal1.y, z: hit.normal1.z } });
    }
    return out;
  }

  /** The first thing a ray from (x, y, z) along the unit (dx, dy, dz) meets within `length` m. */
  cast(x: number, y: number, z: number, dx: number, dy: number, dz: number, length: number): RayHit | null {
    const ray = this.ray;
    ray.origin.x = x;
    ray.origin.y = y;
    ray.origin.z = z;
    ray.dir.x = dx;
    ray.dir.y = dy;
    ray.dir.z = dz;
    const hit = this.world.castRayAndGetNormal(ray, length, true, undefined, BEAR_MEETS, undefined, undefined, this.skip);
    if (!hit) return null;
    const t = hit.timeOfImpact;
    return {
      x: x + dx * t, y: y + dy * t, z: z + dz * t, distance: t,
      normal: { x: hit.normal.x, y: hit.normal.y, z: hit.normal.z }, collider: hit.collider, body: hit.collider.parent(),
    };
  }

  /** The top of whatever is under (x, z) between the heights `top` and `bottom`, or null. */
  down(x: number, z: number, top: number, bottom: number): RayHit | null {
    return top > bottom ? this.cast(x, top, z, 0, -1, 0, top - bottom) : null;
  }

  /**
   * Pushes the capsule out sideways from anything that moved into it (a raft drifting onto a swimming bear): the
   * controller only stops it walking into things, it does not free it from what it starts inside.
   */
  depenetrate(): void {
    const r = BEAR.radius;
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      for (const up of [r, BEAR.height / 2, BEAR.height - r]) {
        probe.x = this.feet.x;
        probe.y = this.feet.y + BEAR.skin + BEAR.hover + up;
        probe.z = this.feet.z;
        // The nearest point on the nearest surface, and whether the capsule's axis is inside that collider.
        const hit = this.world.projectPoint(probe, false, undefined, BEAR_MEETS, undefined, undefined, this.skip);
        if (!hit) continue;
        let dx = probe.x - hit.point.x, dy = probe.y - hit.point.y, dz = probe.z - hit.point.z;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d < 1e-6) continue;
        if (hit.isInside) {
          dx = -dx;
          dy = -dy;
          dz = -dz;
        } else if (d >= r) {
          continue;
        }
        // Out sideways only: what is under or over it is the ground's and the jump's business.
        const flat = Math.sqrt(dx * dx + dz * dz);
        if (flat < 0.5 * d) continue;
        const depth = hit.isInside ? d + r : r - d;
        this.place(this.feet.x + (dx / flat) * depth, this.feet.y, this.feet.z + (dz / flat) * depth);
        moved = true;
      }
      if (!moved) return;
    }
  }

  /** From now on keeps the bear's pose in `body`'s frame (null, or a body that is not dynamic: in the world). */
  ride(body: RigidBody | null): void {
    // A moving body, dynamic or kinematic (a raft held in the slip), carries the bear; fixed ones are the world.
    this.frame = body && !body.isFixed() ? body : null;
    this.keep();
  }

  /**
   * Lets go of a frame body that has left the world (culled, or taken from under its feet), before anything asks that
   * body where it is: Rapier traps on a removed body. Returns true if it let go.
   */
  dropGone(): boolean {
    const b = this.frame;
    if (!b || this.world.getRigidBody(b.handle)) return false;
    this.frame = null;
    this.keep();
    return true;
  }

  /** Takes the local pose from the world pose, after the bear moved itself. */
  keep(): void {
    const b = this.frame;
    if (!b) {
      this.local.x = this.feet.x;
      this.local.y = this.feet.y;
      this.local.z = this.feet.z;
      this.localYaw = this.yaw;
      return;
    }
    const t = b.translation(), q = b.rotation();
    rotate({ x: -q.x, y: -q.y, z: -q.z, w: q.w }, this.feet.x - t.x, this.feet.y - t.y, this.feet.z - t.z, this.local);
    this.frameYaw = yawOfQuat(q);
    this.localYaw = wrapAngle(this.yaw - this.frameYaw);
  }

  /** Sets the pose in the frame body's frame (the world's, without one) and puts the bear there. */
  setLocal(x: number, y: number, z: number, yaw: number): void {
    this.local.x = x;
    this.local.y = y;
    this.local.z = z;
    this.localYaw = yaw;
    const b = this.frame;
    if (!b) {
      this.yaw = yaw;
      this.place(x, y, z);
      return;
    }
    const t = b.translation(), q = b.rotation();
    rotate(q, x, y, z, tmp);
    this.frameYaw = yawOfQuat(q);
    this.yaw = wrapAngle(yaw + this.frameYaw);
    this.place(t.x + tmp.x, t.y + tmp.y, t.z + tmp.z);
  }

  /**
   * After a physics step: back to where its pose is in the frame body. Returns how far that body turned (rad, about
   * the vertical), so the bear's velocity over it turns too. A frame body that has left the world lets the bear go.
   */
  follow(): number {
    const b = this.frame;
    if (!b || this.dropGone()) return 0;
    const t = b.translation(), q = b.rotation();
    rotate(q, this.local.x, this.local.y, this.local.z, tmp);
    const by = yawOfQuat(q);
    const turn = wrapAngle(by - this.frameYaw);
    this.frameYaw = by;
    this.yaw = wrapAngle(this.localYaw + by);
    this.place(t.x + tmp.x, t.y + tmp.y, t.z + tmp.z);
    return turn;
  }

  /** A point in the frame body's frame (the world's, without one), in the world. */
  toWorld(x: number, y: number, z: number, out: Vec3): Vec3 {
    const b = this.frame;
    if (!b) {
      out.x = x;
      out.y = y;
      out.z = z;
      return out;
    }
    const t = b.translation();
    rotate(b.rotation(), x, y, z, out);
    out.x += t.x;
    out.y += t.y;
    out.z += t.z;
    return out;
  }

  /** The frame body's yaw (0 without one). */
  frameYawNow(): number {
    return this.frame ? yawOfQuat(this.frame.rotation()) : 0;
  }

  /** The velocity (world) of the point `p` of body `b`, into `out`. */
  static pointVelocity(b: RigidBody, p: Vec3, out: Vec3): Vec3 {
    const v = b.linvel(), w = b.angvel(), c = b.worldCom();
    const rx = p.x - c.x, ry = p.y - c.y, rz = p.z - c.z;
    out.x = v.x + w.y * rz - w.z * ry;
    out.y = v.y + w.z * rx - w.x * rz;
    out.z = v.z + w.x * ry - w.y * rx;
    return out;
  }

  /** Frees the controller (the world frees the collider). */
  dispose(): void {
    this.world.removeCharacterController(this.controller);
  }
}
