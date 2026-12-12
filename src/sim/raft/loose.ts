// Loose pieces adrift: cells broken off the raft, alone or as chunks that kept their lashings. Each is its own body
// with its own hull, so the water floats it and carries it exactly as it does the raft (physics/water.ts): a log
// rides low, a barrel high, and both drift with the current and catch on rocks. They pass through the raft (GROUPS in
// raft/raft.ts). Each keeps its cells' HP for when the bear builds them back in (M3b).
import { HullWater } from '../physics/water.ts';
import { RAPIER, type RigidBody, type World } from '../physics/rapier.ts';
import { BODY } from '../rules/raft.ts';
import type { Motion } from './damage.ts';
import { buildHull, type Hull } from './hull.ts';
import { addCellColliders, type Fragment, GROUPS } from './raft.ts';

export class Loose {
  /** Counts up through a run, so the view can tell pieces apart from one snapshot to the next. */
  readonly id: number;
  readonly body: RigidBody;
  readonly hull: Hull;
  readonly water: HullWater;
  /** HP per hull cell. */
  readonly hp: number[];

  /**
   * Floats `fragment` off a raft whose body has `pose` and moved as `motion` says: its cells start where they were on
   * the raft (its frame is the raft's) and move on as those points of the raft were moving.
   */
  constructor(world: World, id: number, fragment: Fragment, pose: RigidBody, motion: Motion, segment: number) {
    this.id = id;
    this.hull = buildHull(fragment.layout);
    this.hp = fragment.hp.slice();
    this.water = new HullWater(this.hull);
    this.water.segment = segment;
    const t = pose.translation(), q = pose.rotation();
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(t.x, t.y, t.z)
      .setRotation(q)
      .setLinearDamping(BODY.linearDamping)
      .setAngularDamping(BODY.angularDamping)
      .setCcdEnabled(true));
    addCellColliders(world, this.body, this.hull, GROUPS.loose);
    this.body.recomputeMassPropertiesFromColliders();
    const c = this.body.worldCom();
    const dx = c.x - motion.cx, dy = c.y - motion.cy, dz = c.z - motion.cz;
    this.body.setLinvel({
      x: motion.vx + motion.wy * dz - motion.wz * dy,
      y: motion.vy + motion.wz * dx - motion.wx * dz,
      z: motion.vz + motion.wx * dy - motion.wy * dx,
    }, true);
    this.body.setAngvel({ x: motion.wx, y: motion.wy, z: motion.wz }, true);
  }
}
