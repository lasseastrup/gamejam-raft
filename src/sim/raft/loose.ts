// Pieces afloat that are not the raft: cells broken off it, alone or as chunks that kept their lashings, and driftwood
// lying in the river (river/generate.ts). Each is its own body with its own hull, so the water floats it and carries
// it exactly as it does the raft (physics/water.ts): a log rides low, a barrel high, and both drift with the current
// and catch on rocks. A piece just broken off passes through the raft until it is clear of it (GROUPS in
// raft/raft.ts); driftwood meets it from the start. Driftwood waits where it lies, caught in the slack water, until the
// raft draws near (DRIFTWOOD in rules/river.ts). Each keeps its cells' HP for when the bear builds it in. A single
// cell the bear takes up leaves the world while it is in its paws (src/sim/sim.ts takeAfloat); set down or let go, it
// is a loose piece again.
import { quatOfYaw } from '../core/frames.ts';
import { HullWater, restDeckY } from '../physics/water.ts';
import { type Collider, RAPIER, type RigidBody, type World } from '../physics/rapier.ts';
import { type PieceName, PIECES } from '../rules/pieces.ts';
import { BODY } from '../rules/raft.ts';
import { DRIFTWOOD } from '../rules/river.ts';
import type { RiverSample } from '../river/field.ts';
import type { Driftwood } from '../river/generate.ts';
import type { Motion } from './damage.ts';
import { buildHull, type Hull } from './hull.ts';
import { addCellColliders, type Fragment, GROUPS, middleOf } from './raft.ts';

const force = { x: 0, y: 0, z: 0 };

export class Loose {
  /** Counts up through a run, so the view can tell pieces apart from one snapshot to the next. */
  readonly id: number;
  /** Broken off the raft, lying in the river from the start (driftwood), or set down by the bear. */
  readonly from: 'raft' | 'river' | 'bear';
  readonly body: RigidBody;
  readonly hull: Hull;
  readonly water: HullWater;
  /** HP per hull cell. */
  readonly hp: number[];
  /** The middle of its cells in its own frame, and how far they reach from it (m). */
  readonly centre: { x: number; z: number; reach: number };
  /** Whether it meets the raft: driftwood always does, a piece broken off it once clear of it. */
  solid: boolean;
  /** Where driftwood waits, caught in the slack water, until the raft draws near; null once it floats free. */
  snag: { x: number; z: number } | null = null;
  private readonly colliders: Collider[];

  /** Built where it starts (`at`, `q`), so Rapier works out its centre of mass there. */
  private constructor(world: World, id: number, from: Loose['from'], fragment: Fragment, segment: number,
    at: { x: number; y: number; z: number }, q: { x: number; y: number; z: number; w: number }) {
    this.id = id;
    this.from = from;
    this.hull = buildHull(fragment.layout, fragment.frame);
    this.hp = fragment.hp.slice();
    this.centre = middleOf(this.hull);
    this.water = new HullWater(this.hull);
    this.water.segment = segment;
    this.solid = from !== 'raft';
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(at.x, at.y, at.z)
      .setRotation(q)
      .setLinearDamping(BODY.linearDamping)
      .setAngularDamping(BODY.angularDamping)
      .setCcdEnabled(true));
    this.colliders = addCellColliders(world, this.body, this.hull, this.solid ? GROUPS.afloat : GROUPS.loose);
    this.body.recomputeMassPropertiesFromColliders();
  }

  /**
   * Floats `fragment` off a raft whose body has `pose` and moved as `motion` says: its cells start where they were on
   * the raft (its frame is the raft's) and move on as those points of the raft were moving.
   */
  static brokenOff(world: World, id: number, fragment: Fragment, pose: RigidBody, motion: Motion, segment: number): Loose {
    const l = new Loose(world, id, 'raft', fragment, segment, pose.translation(), pose.rotation());
    const c = l.body.worldCom();
    const dx = c.x - motion.cx, dy = c.y - motion.cy, dz = c.z - motion.cz;
    l.body.setLinvel({
      x: motion.vx + motion.wy * dz - motion.wz * dy,
      y: motion.vy + motion.wz * dx - motion.wx * dz,
      z: motion.vz + motion.wx * dy - motion.wy * dx,
    }, true);
    l.body.setAngvel({ x: motion.wx, y: motion.wy, z: motion.wz }, true);
    return l;
  }

  /**
   * A piece of driftwood, level at its rest draft where the river sample `at` was taken. Snagged, it waits there at
   * rest; free, it moves with the water.
   */
  static driftwood(world: World, id: number, d: Driftwood, at: RiverSample, snagged: boolean): Loose {
    const spec = PIECES[d.piece];
    const l = new Loose(world, id, 'river', { layout: [spec.letter], hp: [spec.hp * d.hp] }, at.segment,
      { x: d.x, y: at.surfaceY, z: d.z }, quatOfYaw(d.yaw));
    l.body.setTranslation({ x: d.x, y: restDeckY(l.hull, l.body.mass(), at.surfaceY), z: d.z }, true);
    l.body.recomputeMassPropertiesFromColliders();
    if (snagged) l.snag = { x: d.x, z: d.z };
    else l.body.setLinvel({ x: at.flowX, y: 0, z: at.flowZ }, true);
    return l;
  }

  /**
   * A float piece the bear set down or let go of: its cell's middle at `at` (the deck's top, as a cell's frame has it),
   * turned `yaw`, moving at `v`, meeting everything from the start.
   */
  static setDown(world: World, id: number, piece: PieceName, hp: number, at: { x: number; y: number; z: number }, yaw: number,
    v: { x: number; y: number; z: number }, segment: number): Loose {
    const l = new Loose(world, id, 'bear', { layout: [PIECES[piece].letter], hp: [hp] }, segment, at, quatOfYaw(yaw));
    l.body.setLinvel(v, true);
    return l;
  }

  /** From now on it meets the raft. */
  harden(): void {
    for (const c of this.colliders) c.setCollisionGroups(GROUPS.afloat);
    this.solid = true;
  }

  /** Holds snagged driftwood near where it lies, as a snag in slack water would; call after the water's forces. */
  hold(): void {
    if (!this.snag) return;
    const t = this.body.translation(), v = this.body.linvel();
    const k = DRIFTWOOD.snag.stiffness, c = DRIFTWOOD.snag.damping;
    force.x = -k * (t.x - this.snag.x) - c * v.x;
    force.z = -k * (t.z - this.snag.z) - c * v.z;
    this.body.addForce(force, true);
  }

  /** Its middle in the world, into `out`. */
  middle(out: { x: number; z: number }): { x: number; z: number } {
    const t = this.body.translation(), q = this.body.rotation();
    const cx = this.centre.x, cz = this.centre.z;
    const xx = 1 - 2 * (q.y * q.y + q.z * q.z), xz = 2 * (q.x * q.z - q.w * q.y);
    const zx = 2 * (q.x * q.z + q.w * q.y), zz = 1 - 2 * (q.x * q.x + q.y * q.y);
    out.x = t.x + xx * cx + zx * cz;
    out.z = t.z + xz * cx + zz * cz;
    return out;
  }
}
