// The raft as one rigid body: a collider per cell, each carrying exactly its pieces' mass and inertia (raft/hull.ts),
// the tiller's post on the stern edge, any ballast lashed to the deck, and whoever stands on it. Its cells sit on a
// fixed grid of slots (j * cols + i, row 0 at the bow), so a cell keeps its place in the raft's frame while others
// break off: rock wears cells down (raft/damage.ts), a cell at 0 HP breaks free with whatever no longer holds to the
// tiller (raft/breakup.ts), and the raft carries on with the rest (docs/GAME-DESIGN.md §4).
import { quatOfYaw } from '../core/frames.ts';
import { HullWater } from '../physics/water.ts';
import { type Collider, RAPIER, type RigidBody, type World } from '../physics/rapier.ts';
import { CARGO, NET } from '../rules/cargo.ts';
import { type PieceName, pieceByLetter, PIECES } from '../rules/pieces.ts';
import { BALLAST, BODY, CELL, DAMAGE, TILLER } from '../rules/raft.ts';
import { breakUp } from './breakup.ts';
import type { SlotCollider } from './damage.ts';
import { buildHull, cellAt, cellBox, cellMass, type Hull } from './hull.ts';
import { Tiller } from './tiller.ts';

export interface RaftPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** A dead weight fixed to the deck: stones. */
export interface Ballast {
  /** Where it sits on the deck, in the raft's frame. */
  x: number;
  z: number;
  kg: number;
}

/**
 * Cells that float off together: their layout on the raft's whole grid, so that their frame is the raft's, and each
 * cell's HP in slot order (the order its hull lists its cells).
 */
export interface Fragment {
  layout: string[];
  hp: number[];
}

/** What breaking cells off a raft left: the pieces that float away, and the packages held on cells that went. */
export interface Breakup {
  fragments: Fragment[];
  dropped: number[];
}

const IDENTITY = { x: 0, y: 0, z: 0, w: 1 };

/**
 * Collision groups (Rapier: what a collider is in the high 16 bits, what it meets in the low 16). A piece just broken
 * off passes through the raft (`loose`): a cell knocked loose against a rock would otherwise stay wedged between the
 * raft and the rock and hold the raft there for good. Once clear of the raft it meets it like anything else afloat
 * (`afloat`, as driftwood is from the start). Everything meets rock, the banks and everything else afloat.
 */
export const RAFT_GROUP = 0x0001;
export const LOOSE_GROUP = 0x0002;
export const AFLOAT_GROUP = 0x0004;
export const CARGO_GROUP = 0x0008;
export const GROUPS = {
  raft: (RAFT_GROUP << 16) | (0xffff & ~LOOSE_GROUP),
  loose: (LOOSE_GROUP << 16) | (0xffff & ~RAFT_GROUP),
  afloat: (AFLOAT_GROUP << 16) | 0xffff,
  /** Packages, aboard or in the water: they meet everything. */
  cargo: (CARGO_GROUP << 16) | 0xffff,
} as const;

/** How a raft part, or a loose piece (`groups`), grips and bounces off rock. */
function solid(desc: InstanceType<typeof RAPIER.ColliderDesc>, groups: number = GROUPS.raft): InstanceType<typeof RAPIER.ColliderDesc> {
  return desc.setFriction(BODY.friction).setRestitution(BODY.restitution).setCollisionGroups(groups);
}

/** A collider per cell on `body`, each carrying exactly its pieces' mass and inertia, in the hull's cell order. */
export function addCellColliders(world: World, body: RigidBody, hull: Hull, groups: number = GROUPS.raft): Collider[] {
  return hull.cells.map((_, c) => {
    const box = cellBox(hull, c);
    const mass = cellMass(hull, c);
    const com = { x: mass.com.x - box.x, y: mass.com.y - box.y, z: mass.com.z - box.z };
    return world.createCollider(solid(RAPIER.ColliderDesc.cuboid(box.hx, box.hy, box.hz), groups)
      .setTranslation(box.x, box.y, box.z)
      .setMassProperties(mass.mass, com, mass.inertia, IDENTITY), body);
  });
}

/** A layout's slots: its rows padded to one width, each slot holding its piece or null. */
export function gridOf(layout: readonly string[]): { cols: number; rows: number; pieces: (PieceName | null)[] } {
  const rows = layout.length;
  const cols = Math.max(0, ...layout.map((r) => r.length));
  const pieces: (PieceName | null)[] = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const letter = layout[j][i] ?? '.';
      pieces.push(letter === '.' || letter === ' ' ? null : (pieceByLetter(letter)?.name ?? null));
    }
  }
  return { cols, rows, pieces };
}

/** The layout of a grid's slots: its pieces' letters, `.` for none, every row the grid's full width. */
export function layoutOf(cols: number, rows: number, pieces: readonly (PieceName | null)[]): string[] {
  const out: string[] = [];
  for (let j = 0; j < rows; j++) {
    let row = '';
    for (let i = 0; i < cols; i++) {
      const p = pieces[j * cols + i];
      row += p ? PIECES[p].letter : '.';
    }
    out.push(row);
  }
  return out;
}

/** The middle of a hull's cells, and how far from it they reach (m, to a cell's far corner). */
export function middleOf(hull: Hull): { x: number; z: number; reach: number } {
  let x = 0, z = 0;
  for (const c of hull.cells) {
    x += c.x;
    z += c.z;
  }
  x /= hull.cells.length;
  z /= hull.cells.length;
  let far = 0;
  for (const c of hull.cells) far = Math.max(far, (c.x - x) * (c.x - x) + (c.z - z) * (c.z - z));
  return { x, z, reach: Math.sqrt(far) + CELL.size * Math.SQRT1_2 };
}

export class Raft {
  readonly body: RigidBody;
  /** The grid the raft was built on. */
  readonly cols: number;
  readonly rows: number;
  /** Per slot: the piece there, or null where there was none or it broke off. */
  readonly pieces: (PieceName | null)[];
  /** Per slot: HP left. */
  readonly hp: Float64Array;
  hull: Hull;
  /**
   * The middle of the cells it has, on the deck, in its frame: where it is, as far as the river and the run go. Its
   * cells reach `reach` m from it.
   */
  centre = { x: 0, z: 0, reach: 0 };
  water: HullWater;
  tiller: Tiller;
  ballast: Ballast[];
  /** kg: pieces, the tiller, nets, ballast and the packages held on the deck, without the bear. */
  mass: number;
  /** Every collider and the slot whose cell takes its knocks: cells, the post (its cell) and crates (the cell under). */
  contacts: SlotCollider[] = [];
  private readonly world: World;
  private readonly cellCollider: (Collider | null)[];
  private post: Collider;
  private crates: Collider[];
  /** Slots with a cargo net, and each net's collider: a thin mat on the deck with the net's mass. */
  nets: number[] = [];
  private netMats: Collider[] = [];
  /** Packages held on the deck, by id: each a collider on the raft's body with the package's mass, under a net or not. */
  private stowed = new Map<number, { collider: Collider; kg: number; slot: number; net: boolean }>();
  /** kg standing on the deck, and where. */
  private carried = { kg: 0, x: 0, z: 0 };

  constructor(world: World, layout: readonly string[], pose: RaftPose, ballast: readonly Ballast[] = []) {
    this.world = world;
    const grid = gridOf(layout);
    this.cols = grid.cols;
    this.rows = grid.rows;
    this.pieces = grid.pieces;
    this.hull = buildHull(layout);
    this.centre = middleOf(this.hull);
    this.hp = new Float64Array(this.pieces.length);
    this.pieces.forEach((p, s) => {
      if (p) this.hp[s] = PIECES[p].hp;
    });
    this.water = new HullWater(this.hull);
    this.tiller = new Tiller(this.hull);
    this.ballast = [...ballast];
    const desc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(pose.x, pose.y, pose.z)
      .setRotation(quatOfYaw(pose.yaw))
      .setLinearDamping(BODY.linearDamping)
      .setAngularDamping(BODY.angularDamping)
      .setCcdEnabled(true);
    this.body = world.createRigidBody(desc);
    this.cellCollider = this.pieces.map(() => null);
    addCellColliders(world, this.body, this.hull).forEach((collider, c) => {
      this.cellCollider[this.slotOf(c)] = collider;
    });
    this.post = this.addPost();
    this.crates = this.ballast.map((b) => {
      const h = BALLAST.size / 2;
      return world.createCollider(solid(RAPIER.ColliderDesc.cuboid(h, h, h)).setTranslation(b.x, h, b.z).setMass(b.kg), this.body);
    });
    this.mass = this.weigh();
    this.body.recomputeMassPropertiesFromColliders();
    this.listContacts();
  }

  /** The slot of the hull's cell `c`. */
  slotOf(c: number): number {
    const cell = this.hull.cells[c];
    return cell.j * this.cols + cell.i;
  }

  /** The slot under the point (x, z) on the deck, or -1. */
  slotAt(x: number, z: number): number {
    const c = cellAt(this.hull, x, z);
    return c < 0 ? -1 : this.slotOf(c);
  }

  /** The middle of slot `s`'s cell on the deck, in the raft's frame (a slot keeps its place for the raft's life). */
  cellCentre(s: number): { x: number; z: number } {
    const i = s % this.cols, j = Math.floor(s / this.cols);
    return { x: (i - (this.cols - 1) / 2) * CELL.size, z: (j - (this.rows - 1) / 2) * CELL.size };
  }

  /** Lays a cargo net on slot `s`'s cell. */
  addNet(s: number): void {
    const c = this.cellCentre(s);
    const h = NET.thickness / 2, w = CELL.size * 0.45;
    this.netMats.push(this.world.createCollider(solid(RAPIER.ColliderDesc.cuboid(w, h, w))
      .setTranslation(c.x, h, c.z).setMass(NET.mass), this.body));
    this.nets.push(s);
    this.reweigh();
  }

  /** The packages held under slot `s`'s net. */
  nettedOn(s: number): number[] {
    const out: number[] = [];
    for (const [id, p] of this.stowed) if (p.slot === s && p.net) out.push(id);
    return out;
  }

  /**
   * Holds package `id` on the deck, under a net (`net`) or by its grip alone: a box of half extents `half` and mass
   * `kg` at (x, y, z) in the raft's frame, turned `turn`, that moves as the raft does (cargo/cargo.ts). Returns its
   * collider.
   */
  stow(id: number, half: { x: number; y: number; z: number }, kg: number, x: number, y: number, z: number,
    turn: { x: number; y: number; z: number; w: number }, net: boolean): Collider {
    const collider = this.world.createCollider(RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z)
      .setTranslation(x, y, z)
      .setRotation(turn)
      .setMass(kg)
      .setFriction(CARGO.friction)
      .setRestitution(CARGO.restitution)
      .setCollisionGroups(GROUPS.cargo), this.body);
    this.stowed.set(id, { collider, kg, slot: this.slotAt(x, z), net });
    this.reweigh();
    return collider;
  }

  /** Lets go of stowed package `id`: its collider goes, and the caller gives it a body of its own. */
  unstow(id: number): void {
    const p = this.stowed.get(id);
    if (!p) return;
    this.world.removeCollider(p.collider, false);
    this.stowed.delete(id);
    this.reweigh();
  }

  /** The slots whose cells are at 0 HP. */
  broken(): number[] {
    const out: number[] = [];
    this.pieces.forEach((p, s) => {
      if (p && this.hp[s] <= 0) out.push(s);
    });
    return out;
  }

  /**
   * Breaks off the cells in `broken` (slots) and whatever no longer holds to the tiller's cell, and returns what
   * floats away. The raft carries on with the rest: its colliders, water, mass and tiller follow, crates and nets on a
   * cell that left go with it (the packages held there are let go, `dropped`, for the caller to set loose), and
   * it keeps its pose and motion. Returns null, changing nothing, if no cell would be left.
   */
  breakOff(broken: readonly number[]): Breakup | null {
    const anchor = this.slotAt(this.tiller.post.x, this.tiller.post.z - CELL.size / 2);
    const split = breakUp(this.cols, this.rows, this.pieces.map((p) => p !== null), broken, anchor);
    if (split.kept.length === 0) return null;
    const fragments = split.loose.map((slots) => ({
      layout: layoutOf(this.cols, this.rows, this.pieces.map((p, s) => (slots.includes(s) ? p : null))),
      hp: slots.map((s) => (broken.includes(s) ? DAMAGE.looseHp * PIECES[this.pieces[s]!].hp : this.hp[s])),
    }));
    const v = this.body.linvel(), w = this.body.angvel(), com = this.body.worldCom();
    for (const slots of split.loose) {
      for (const s of slots) {
        this.world.removeCollider(this.cellCollider[s]!, false);
        this.cellCollider[s] = null;
        this.pieces[s] = null;
        this.hp[s] = 0;
      }
    }
    this.hull = buildHull(layoutOf(this.cols, this.rows, this.pieces));
    this.centre = middleOf(this.hull);
    const segment = this.water.segment;
    this.water = new HullWater(this.hull);
    this.water.segment = segment;
    // Crates on a cell that broke off go over the side.
    const kept = this.ballast.map((b) => this.slotAt(b.x, b.z) >= 0);
    this.crates.forEach((c, k) => {
      if (!kept[k]) this.world.removeCollider(c, false);
    });
    this.crates = this.crates.filter((_, k) => kept[k]);
    this.ballast = this.ballast.filter((_, k) => kept[k]);
    const stays = new Set(split.kept);
    this.netMats = this.netMats.filter((mat, k) => {
      if (stays.has(this.nets[k])) return true;
      this.world.removeCollider(mat, false);
      return false;
    });
    this.nets = this.nets.filter((s) => stays.has(s));
    const dropped: number[] = [];
    for (const [id, p] of this.stowed) {
      if (stays.has(p.slot)) continue;
      this.world.removeCollider(p.collider, false);
      this.stowed.delete(id);
      dropped.push(id);
    }
    if (!split.kept.includes(anchor)) {
      // The bear sets the oar up again at the stern of what is left.
      this.tiller = new Tiller(this.hull);
      this.world.removeCollider(this.post, false);
      this.post = this.addPost();
    }
    this.mass = this.weigh();
    this.body.recomputeMassPropertiesFromColliders();
    // The new centre of mass moves on as that point of the body was moving.
    const c = this.body.worldCom();
    const dx = c.x - com.x, dy = c.y - com.y, dz = c.z - com.z;
    this.body.setLinvel({ x: v.x + w.y * dz - w.z * dy, y: v.y + w.z * dx - w.x * dz, z: v.z + w.x * dy - w.y * dx }, true);
    this.listContacts();
    return { fragments, dropped };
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

  /** The tiller's post and oar, which weigh on the stern edge; the post is the part that can knock into things. */
  private addPost(): Collider {
    const post = this.tiller.post;
    return this.world.createCollider(solid(RAPIER.ColliderDesc.cuboid(0.06, 0.35, 0.06))
      .setTranslation(post.x, 0.35, post.z - 0.06)
      .setMass(TILLER.mass), this.body);
  }

  private weigh(): number {
    let kg = this.hull.mass + TILLER.mass + this.nets.length * NET.mass;
    for (const b of this.ballast) kg += b.kg;
    for (const p of this.stowed.values()) kg += p.kg;
    return kg;
  }

  /** After a net or a package came or went. */
  private reweigh(): void {
    this.mass = this.weigh();
    this.body.recomputeMassPropertiesFromColliders();
  }

  private listContacts(): void {
    const list: SlotCollider[] = [];
    this.cellCollider.forEach((collider, slot) => {
      if (collider) list.push({ collider, slot });
    });
    const others = [{ collider: this.post, slot: this.slotAt(this.tiller.post.x, this.tiller.post.z - CELL.size / 2) }];
    this.crates.forEach((collider, k) => others.push({ collider, slot: this.slotAt(this.ballast[k].x, this.ballast[k].z) }));
    for (const o of others) if (o.slot >= 0) list.push(o);
    this.contacts = list;
  }
}
