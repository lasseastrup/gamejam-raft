// Treasure crates (docs/GAME-DESIGN.md §7): a small wooden box adrift with a few coins inside. Each is its own body
// that the water lifts and carries as it does a package (cargo/cargo.ts), held where it lies, as driftwood is, till the
// raft comes near; the bear takes it from the water as it takes driftwood, and it opens in its paws: its coins go to
// the purse. Numbers in rules/encounters.ts (CRATES).
import { PACKAGE_BODY } from '../cargo/cargo.ts';
import { quatOfYaw } from '../core/frames.ts';
import type { Hasher } from '../core/hash.ts';
import { matrix } from '../physics/water.ts';
import { RAPIER, type RigidBody, type World } from '../physics/rapier.ts';
import { GROUPS } from '../raft/raft.ts';
import { CRATES } from '../rules/encounters.ts';
import { DRIFTWOOD } from '../rules/river.ts';
import { GRAVITY, WATER_DENSITY } from '../rules/world.ts';
import { emptySample, type RiverField } from '../river/field.ts';
import type { CrateSpot } from './place.ts';

const HALF = { x: CRATES.size[0] / 2, y: CRATES.size[1] / 2, z: CRATES.size[2] / 2 };
const VOLUME = CRATES.size[0] * CRATES.size[1] * CRATES.size[2];
const sample = emptySample();
const force = { x: 0, y: 0, z: 0 };

export class Crate {
  readonly id: number;
  readonly coins: number;
  readonly body: RigidBody;
  /** Where it is held till the raft comes near (null once it floats free). */
  snag: { x: number; z: number } | null;
  private segment: number;

  constructor(world: World, id: number, spot: CrateSpot, river: RiverField, snagged: boolean) {
    this.id = id;
    this.coins = spot.coins;
    river.sample(spot.x, spot.z, sample);
    this.segment = sample.segment;
    // Floating at rest: a third of it under, as its weight over the water it pushes aside says.
    const under = CRATES.mass / (WATER_DENSITY * CRATES.size[0] * CRATES.size[2]);
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(spot.x, sample.surfaceY - under + HALF.y, spot.z)
      .setRotation(quatOfYaw(spot.yaw))
      .setAngularDamping(CRATES.spinDamping)
      .setCcdEnabled(true));
    // The bear walks through it as through a package (bear/body.ts), so it never stands on one.
    body.userData = PACKAGE_BODY;
    world.createCollider(RAPIER.ColliderDesc.cuboid(HALF.x, HALF.y, HALF.z)
      .setMass(CRATES.mass)
      .setFriction(0.5)
      .setRestitution(0.2)
      .setCollisionGroups(GROUPS.cargo), body);
    if (!snagged) body.setLinvel({ x: sample.flowX, y: 0, z: sample.flowZ }, true);
    this.body = body;
    this.snag = snagged ? { x: spot.x, z: spot.z } : null;
  }

  /** m from its middle to its furthest side across the water. */
  static get half(): number {
    return HALF.x;
  }

  /** The water's lift and drag on it, and its snag's hold; call before the physics step. */
  float(river: RiverField): void {
    const b = this.body;
    const t = b.translation(), v = b.linvel();
    b.resetForces(false);
    river.sample(t.x, t.z, sample, this.segment);
    this.segment = sample.segment;
    const r = matrix(b.rotation());
    // How far its lowest corner reaches below its middle.
    const reach = Math.abs(r[3]) * HALF.x + Math.abs(r[4]) * HALF.y + Math.abs(r[5]) * HALF.z;
    const depth = sample.surfaceY - (t.y - reach);
    const share = depth <= 0 ? 0 : depth >= 2 * reach ? 1 : depth / (2 * reach);
    b.setAngularDamping(CRATES.spinDamping + CRATES.spinDrag * share);
    force.x = force.y = force.z = 0;
    if (share > 0) {
      const m = CRATES.mass, k = CRATES.drag * share;
      force.x = m * k * (sample.flowX - v.x);
      force.y = WATER_DENSITY * GRAVITY * VOLUME * share - m * k * v.y;
      force.z = m * k * (sample.flowZ - v.z);
    }
    if (this.snag) {
      // As snagged driftwood is held (raft/loose.ts).
      const k = DRIFTWOOD.snag.stiffness, c = DRIFTWOOD.snag.damping;
      force.x += -k * (t.x - this.snag.x) - c * v.x;
      force.z += -k * (t.z - this.snag.z) - c * v.z;
    }
    b.addForce(force, true);
  }

  hash(h: Hasher): void {
    const b = this.body;
    const t = b.translation(), q = b.rotation(), v = b.linvel(), w = b.angvel();
    h.nums([this.id, this.coins, this.snag ? 1 : 0, t.x, t.y, t.z, q.x, q.y, q.z, q.w, v.x, v.y, v.z, w.x, w.y, w.z]);
  }
}
