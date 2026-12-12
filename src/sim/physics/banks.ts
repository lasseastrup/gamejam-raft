// The banks as static walls along both sides of the channel, built from the river field so they sit exactly where
// the water ends.
import { quatOfYaw, yawOf } from '../core/frames.ts';
import type { RiverField } from '../river/field.ts';
import { RAPIER, type World } from './rapier.ts';

/** m between wall pieces, and the pieces' size. */
const SPACING = 3;
const HALF_LENGTH = 1.8;
const HALF_HEIGHT = 1.5;
const HALF_THICK = 0.8;

export function buildBanks(world: World, river: RiverField): void {
  for (let s = 0; s <= river.length; s += SPACING) {
    const c = river.centre(s);
    const hw = river.halfWidth(s);
    const rot = quatOfYaw(yawOf(c.tx, c.tz));
    for (const side of [-1, 1]) {
      // Right of downstream is (-tz, tx).
      const off = side * (hw + HALF_THICK);
      const desc = RAPIER.ColliderDesc.cuboid(HALF_THICK, HALF_HEIGHT, HALF_LENGTH)
        .setTranslation(c.x - c.tz * off, c.y + 0.4, c.z + c.tx * off)
        .setRotation(rot)
        .setFriction(0.4)
        .setRestitution(0.1);
      world.createCollider(desc);
    }
  }
}
