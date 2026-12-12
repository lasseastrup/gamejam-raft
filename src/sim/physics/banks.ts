// The banks as static walls along both sides of the channel, built from the river field so they sit exactly where
// the water ends, the boulders as static pillars from the bed to above the surface, and each fork's island as a row
// of pillars along its spine as wide as the island is there, each jetty as a block from the bed to its deck, each
// fallen tree as capsules along its trunk and boughs, and each low bridge as its deck and its piers up to it.
import { quatOfYaw, yawOf } from '../core/frames.ts';
import type { Island, RiverField } from '../river/field.ts';
import { STRAINERS } from '../rules/river.ts';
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
    // A bridge's piers stand up to its deck: buildBridges builds them.
    if (b.bridge !== undefined) continue;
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
 * Each low bridge: its deck as a slab across the river and onto both banks, and its piers as posts from 3 m under the
 * surface up into the deck, so what stands too tall on a raft meets the deck and the raft meets the piers.
 */
export function buildBridges(world: World, river: RiverField): void {
  for (const br of river.bridges) {
    const yaw = quatOfYaw(yawOf(br.tx, br.tz));
    const deck = RAPIER.ColliderDesc.cuboid(br.halfWidth + br.abutment, br.thick / 2, br.wide / 2)
      .setTranslation(br.x, br.under + br.thick / 2, br.z)
      .setRotation(yaw)
      .setFriction(0.6)
      .setRestitution(0.1);
    world.createCollider(deck);
    for (const b of river.boulders) {
      if (b.bridge !== br.id) continue;
      const bottom = river.centre(b.s).y - 3;
      const top = br.under + br.thick / 2;
      const post = RAPIER.ColliderDesc.cylinder((top - bottom) / 2, b.r)
        .setTranslation(b.x, (top + bottom) / 2, b.z)
        .setFriction(0.5)
        .setRestitution(0.15);
      world.createCollider(post);
    }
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
 * Each beaver dam: a block straight across its channel, from the bed to its crest and a little into the island and the
 * bank, so a raft runs up against it and the bear can walk along it.
 */
export function buildDams(world: World, river: RiverField): void {
  for (const m of river.dams) {
    const top = m.y + m.height, bottom = m.y - m.depth - 0.3;
    const desc = RAPIER.ColliderDesc.cuboid(m.half + 0.8, (top - bottom) / 2, m.thick / 2)
      .setTranslation(m.x, (top + bottom) / 2, m.z)
      .setRotation(quatOfYaw(yawOf(m.tx, m.tz)))
      .setFriction(0.8)
      .setRestitution(0.1);
    world.createCollider(desc);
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

/**
 * Each fallen tree: its trunk and every bough as fixed capsules, so a raft swept onto it is held there by the current
 * as on rock (and worn down as on rock), while the water runs on through.
 */
export function buildStrainers(world: World, river: RiverField): void {
  for (const st of river.strainers) {
    capsule(world, st.rootX, st.y, st.rootZ, st.tipX, st.y, st.tipZ, st.radius);
    for (const b of st.boughs) capsule(world, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1, b.radius);
  }
}

/** A fixed capsule from (x0, y0, z0) to (x1, y1, z1). Rapier's capsules stand along y, so y is turned onto the axis. */
function capsule(world: World, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r: number): void {
  const ax = x1 - x0, ay = y1 - y0, az = z1 - z0;
  const len = Math.sqrt(ax * ax + ay * ay + az * az);
  if (len < 1e-6) return;
  const nx = ax / len, ny = ay / len, nz = az / len;
  // The shortest turn from y to the axis: the quaternion (y × n, 1 + y · n), normalised; straight down, half a turn.
  let qx = nz, qz = -nx, qw = 1 + ny;
  const ql = Math.sqrt(qx * qx + qz * qz + qw * qw);
  if (ql < 1e-9) {
    qx = 1;
    qz = 0;
    qw = 0;
  } else {
    qx /= ql;
    qz /= ql;
    qw /= ql;
  }
  const desc = RAPIER.ColliderDesc.capsule(len / 2, r)
    .setTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
    .setRotation({ x: qx, y: 0, z: qz, w: qw })
    .setFriction(STRAINERS.grip)
    .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Max)
    .setRestitution(0.05);
  world.createCollider(desc);
}

/** m from a jetty's deck down to the bottom of its block: below any bed it stands in. */
const DOCK_DEPTH = 3.6;
