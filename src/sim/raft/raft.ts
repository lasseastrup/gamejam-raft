// The raft as one rigid body: a collider per cell, each carrying exactly its pieces' mass and inertia (raft/hull.ts),
// the tiller's post on the stern edge, any ballast lashed to the deck, and whoever stands on it. Building and breaking
// arrive in M3a (docs/GAME-DESIGN.md §4).
import { quatOfYaw } from '../core/frames.ts';
import { HullWater } from '../physics/water.ts';
import { type Collider, RAPIER, type RigidBody, type World } from '../physics/rapier.ts';
import { BALLAST, BODY, TILLER } from '../rules/raft.ts';
import { cellBox, cellMass, buildHull, type Hull } from './hull.ts';
import { Tiller } from './tiller.ts';

export interface RaftPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** A dead weight fixed to the deck: stones, for now (M3 brings real cargo). */
export interface Ballast {
  /** Where it sits on the deck, in the raft's frame. */
  x: number;
  z: number;
  kg: number;
}

const IDENTITY = { x: 0, y: 0, z: 0, w: 1 };

export class Raft {
  readonly body: RigidBody;
  readonly hull: Hull;
  readonly water: HullWater;
  readonly tiller: Tiller;
  readonly colliders: readonly Collider[];
  readonly ballast: readonly Ballast[];
  /** kg: pieces, the tiller and ballast, without riders. */
  readonly mass: number;
  /** kg standing on the deck, and where. */
  private carried = { kg: 0, x: 0, z: 0 };

  constructor(world: World, layout: readonly string[], pose: RaftPose, ballast: readonly Ballast[] = []) {
    this.hull = buildHull(layout);
    this.water = new HullWater(this.hull);
    this.tiller = new Tiller(this.hull);
    this.ballast = ballast;
    const desc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(pose.x, pose.y, pose.z)
      .setRotation(quatOfYaw(pose.yaw))
      .setLinearDamping(BODY.linearDamping)
      .setAngularDamping(BODY.angularDamping)
      .setCcdEnabled(true);
    this.body = world.createRigidBody(desc);
    const colliders: Collider[] = [];
    this.hull.cells.forEach((_, c) => {
      const box = cellBox(this.hull, c);
      const mass = cellMass(this.hull, c);
      const com = { x: mass.com.x - box.x, y: mass.com.y - box.y, z: mass.com.z - box.z };
      colliders.push(world.createCollider(this.solid(RAPIER.ColliderDesc.cuboid(box.hx, box.hy, box.hz))
        .setTranslation(box.x, box.y, box.z)
        .setMassProperties(mass.mass, com, mass.inertia, IDENTITY), this.body));
    });
    // The tiller's post and oar weigh on the stern edge; the post is the part that can knock into things.
    const post = this.tiller.post;
    colliders.push(world.createCollider(this.solid(RAPIER.ColliderDesc.cuboid(0.06, 0.35, 0.06))
      .setTranslation(post.x, 0.35, post.z - 0.06)
      .setMass(TILLER.mass), this.body));
    for (const b of ballast) {
      const h = BALLAST.size / 2;
      colliders.push(world.createCollider(this.solid(RAPIER.ColliderDesc.cuboid(h, h, h))
        .setTranslation(b.x, h, b.z)
        .setMass(b.kg), this.body));
    }
    this.colliders = colliders;
    this.mass = this.hull.mass + TILLER.mass + ballast.reduce((s, b) => s + b.kg, 0);
    this.body.recomputeMassPropertiesFromColliders();
  }

  private solid(desc: InstanceType<typeof RAPIER.ColliderDesc>): InstanceType<typeof RAPIER.ColliderDesc> {
    return desc
      .setFriction(BODY.friction)
      .setRestitution(BODY.restitution)
      .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
      .setContactForceEventThreshold(BODY.hitForce);
  }

  /**
   * Puts `kg` on the deck at (x, z). Someone standing balances over their feet, so their weight presses straight
   * down through the deck there: the body carries it as extra mass at the deck's top. `inertia` is their own, about
   * the vertical, the only way they turn with the raft.
   */
  carry(kg: number, x: number, z: number, inertia: number): void {
    const c = this.carried;
    if (c.kg === kg && c.x === x && c.z === z) return;
    c.kg = kg;
    c.x = x;
    c.z = z;
    this.body.setAdditionalMassProperties(kg, { x, y: 0, z }, { x: 0, y: inertia, z: 0 }, IDENTITY, true);
    this.body.recomputeMassPropertiesFromColliders();
  }

  /** kg: the raft and everything on it. */
  get totalMass(): number {
    return this.mass + this.carried.kg;
  }
}
