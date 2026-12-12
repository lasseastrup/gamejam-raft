// The banks as static walls along both sides of the channel, built from the river field so they sit exactly where
// the water ends, the boulders as static pillars from the bed to above the surface, and each fork's island as a row
// of pillars along its spine as wide as the island is there, and each jetty as a block from the bed to its deck.
import { quatOfYaw, yawOf } from '../core/frames.ts';
import type { Island, RiverField } from '../river/field.ts';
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

/** m a boulder's pillar stands above the surface: higher than any deck, so a raft hits it rather than rides up. */
const BOULDER_ABOVE = 1.2;

export function buildBoulders(world: World, river: RiverField): void {
  for (const b of river.boulders) {
    const c = river.centre(b.s);
    // From 3 m under the surface, below any bed a boulder stands in, to above any deck.
    const bottom = c.y - 3;
    const top = c.y + BOULDER_ABOVE;
    const desc = RAPIER.ColliderDesc.cylinder((top - bottom) / 2, b.r)
      .setTranslation(b.x, (top + bottom) / 2, b.z)
      .setFriction(0.5)
      .setRestitution(0.15);
    world.createCollider(desc);
  }
}

/**
 * Each fork's island, from its head to its tail: pillars along its spine, each as wide as the island where it stands,
 * close enough that their outline follows the island's edge to within a few centimetres.
 */
export function buildIslands(world: World, river: RiverField): void {
  const isle: Island = { d: 0, half: 0 };
  for (const f of river.forks) {
    for (let s = f.head; s <= f.tail; ) {
      river.island(s, isle);
      const r = Math.max(0.3, isle.half);
      const c = river.centre(s);
      const desc = RAPIER.ColliderDesc.cylinder(2.1, r)
        .setTranslation(c.x - c.tz * isle.d, c.y - 0.9, c.z + c.tx * isle.d)
        .setFriction(0.5)
        .setRestitution(0.15);
      world.createCollider(desc);
      s += Math.min(1.5, r);
    }
  }
}

/**
 * Each jetty: a block from 3 m under the surface to its deck, from 1 m into the bank out to its tip, so a raft
 * bumps along its side and the bear can stand on it.
 */
export function buildDocks(world: World, river: RiverField): void {
  for (const k of river.docks) {
    const bottom = k.deckY - DOCK_DEPTH;
    const desc = RAPIER.ColliderDesc.cuboid((k.reach + 1) / 2, (k.deckY - bottom) / 2, k.length / 2)
      .setTranslation(k.x, (k.deckY + bottom) / 2, k.z)
      .setRotation(quatOfYaw(yawOf(k.tx, k.tz)))
      .setFriction(0.5)
      .setRestitution(0.1);
    world.createCollider(desc);
  }
}

/** m from a jetty's deck down to the bottom of its block: below any bed it stands in. */
const DOCK_DEPTH = 3.6;
