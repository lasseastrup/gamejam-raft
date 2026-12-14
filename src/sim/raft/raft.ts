// The raft as one rigid body: a collider per cell, each carrying exactly its pieces' mass and inertia (raft/hull.ts),
// the tiller's post on the stern edge, the fittings built on (cargo nets, lanterns, bumpers), any ballast lashed to
// the deck, and whoever stands on it. Its cells sit on a lattice that stays put in the raft's frame (hull.ts), held
// in a grid of slots ((j - j0) * cols + (i - i0), row 0 at the bow), so a cell keeps its place while others break off
// or are built on. Rock wears cells down (raft/damage.ts), a cell at 0 HP breaks free with whatever no longer holds
// to the tiller (raft/breakup.ts), and the raft carries on with the rest (docs/GAME-DESIGN.md §4). The bear builds
// pieces in where they snap (raft/build.ts), and the grid grows to hold them.
import { quatOfYaw, rotate } from '../core/frames.ts';
import { HullWater } from '../physics/water.ts';
import { type Collider, RAPIER, type RigidBody, type World } from '../physics/rapier.ts';
import { CARGO, NET } from '../rules/cargo.ts';
import { type BuildPiece, FITTINGS, isFloatPiece, massOf, type Part, type PieceName, pieceByLetter, PIECES, type Shape } from '../rules/pieces.ts';
import { BALLAST, BODY, CELL, DAMAGE, TILLER } from '../rules/raft.ts';
import { MAST } from '../rules/rig.ts';
import { breakUp } from './breakup.ts';
import { check, checkTakeOff, findSlot, type Fixture, poseOf, type RaftPlan, type Side, type Slot, slotAt, type SlotRef } from './build.ts';
import type { SlotCollider } from './damage.ts';
import { buildHull, cellAt, cellBox, cellMass, type Hull, type HullFrame } from './hull.ts';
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
 * Cells that float off together: their layout on the raft's whole grid and where that grid lies on its lattice, so
 * that their frame is the raft's, and each cell's HP in slot order (the order its hull lists its cells). A piece of
 * driftwood is a layout of one letter, with no frame.
 */
export interface Fragment {
  layout: string[];
  frame?: HullFrame;
  hp: number[];
}

/** A fitting built on the raft: where (its cell on the lattice, and its side for an edge piece), its HP, its colliders. */
export interface Fitting {
  kind: Fixture;
  i: number;
  j: number;
  side: Side | null;
  hp: number;
  colliders: Collider[];
  /**
   * A mast lowered along the deck: the way it lies (-1 toward the bow, 1 toward the stern), or 0 standing (raft/rig.ts
   * sets it). Its colliders and its weight's place follow.
   */
  lie: number;
}

/** What building a piece in did: the slot it went into, and the grid's renumbering if it grew (else null). */
export interface Placed {
  slot: Slot;
  /** Each old slot's new slot: carry per-slot state kept outside the raft across (Wear.regrid in raft/damage.ts). */
  regrid: Int32Array | null;
}

/** What breaking cells off a raft left: the pieces that float away, and the packages held on cells that went. */
export interface Breakup {
  fragments: Fragment[];
  dropped: number[];
}

const IDENTITY = { x: 0, y: 0, z: 0, w: 1 };
/** Turns a cylinder's own axis (Rapier's y) onto the raft's z, or x. */
const Y_TO_Z = { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 };
const Y_TO_X = { x: 0, y: 0, z: -Math.SQRT1_2, w: Math.SQRT1_2 };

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
  /**
   * A mast lowered along the deck: it only carries the mast's weight and meets nothing, so lowering it over the bear
   * or a package neither traps nor throws them, and its head out over the bow or the stern catches on nothing.
   */
  lying: RAFT_GROUP << 16,
} as const;

/** How a raft part, or a loose piece (`groups`), grips and bounces off rock. */
function solid(desc: InstanceType<typeof RAPIER.ColliderDesc>, groups: number = GROUPS.raft): InstanceType<typeof RAPIER.ColliderDesc> {
  return desc.setFriction(BODY.friction).setRestitution(BODY.restitution).setCollisionGroups(groups);
}

/** The collider of the hull's cell `c` on `body`, carrying exactly its pieces' mass and inertia. */
export function addCellCollider(world: World, body: RigidBody, hull: Hull, c: number, groups: number = GROUPS.raft): Collider {
  const box = cellBox(hull, c);
  const mass = cellMass(hull, c);
  const com = { x: mass.com.x - box.x, y: mass.com.y - box.y, z: mass.com.z - box.z };
  return world.createCollider(solid(RAPIER.ColliderDesc.cuboid(box.hx, box.hy, box.hz), groups)
    .setTranslation(box.x, box.y, box.z)
    .setMassProperties(mass.mass, com, mass.inertia, IDENTITY), body);
}

/** A collider per cell on `body`, each carrying exactly its pieces' mass and inertia, in the hull's cell order. */
export function addCellColliders(world: World, body: RigidBody, hull: Hull, groups: number = GROUPS.raft): Collider[] {
  return hull.cells.map((_, c) => addCellCollider(world, body, hull, c, groups));
}

/** A shape as a collider, and the turn that lays a cylinder along its axis. */
function shapeDesc(shape: Shape): { desc: InstanceType<typeof RAPIER.ColliderDesc>; turn: typeof IDENTITY } {
  if (shape.kind === 'box') return { desc: RAPIER.ColliderDesc.cuboid(shape.hx, shape.hy, shape.hz), turn: IDENTITY };
  return { desc: RAPIER.ColliderDesc.cylinder(shape.halfLength, shape.radius), turn: shape.axis === 'z' ? Y_TO_Z : Y_TO_X };
}

/** The rotation a then b: b's turn applied after a's. */
function mul(b: typeof IDENTITY, a: typeof IDENTITY): typeof IDENTITY {
  return {
    x: b.w * a.x + b.x * a.w + b.y * a.z - b.z * a.y,
    y: b.w * a.y - b.x * a.z + b.y * a.w + b.z * a.x,
    z: b.w * a.z + b.x * a.y - b.y * a.x + b.z * a.w,
    w: b.w * a.w - b.x * a.x - b.y * a.y - b.z * a.z,
  };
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

/**
 * A mast's part laid along the deck: turned about the foot of the spar so that what stood `y` m up lies `y` m along
 * the deck toward `lie` (-1 the bow, 1 the stern), its middle MAST.rest over the deck; the tabernacle stays put.
 */
function lyingPart(p: Part, lie: number): Part {
  if (p.name === 'step') return p;
  const shape: Shape = p.shape.kind === 'box' ? { kind: 'box', hx: p.shape.hx, hy: p.shape.hz, hz: p.shape.hy } : p.shape;
  return { ...p, shape, y: MAST.rest, z: MAST.foot + lie * p.y };
}

/**
 * The mass, centre of mass and inertia (about the centre of mass, along the cell's axes) of a few parts, each a solid
 * box or cylinder: what one collider carries for all of them. Products of inertia are left out: the parts stand in a
 * line on the cell's middle, where they are small.
 */
function massProps(parts: readonly Part[]): { mass: number; com: { x: number; y: number; z: number }; inertia: { x: number; y: number; z: number } } {
  let mass = 0, cx = 0, cy = 0, cz = 0;
  for (const p of parts) {
    mass += p.mass;
    cx += p.mass * p.x;
    cy += p.mass * p.y;
    cz += p.mass * p.z;
  }
  cx /= mass;
  cy /= mass;
  cz /= mass;
  let ix = 0, iy = 0, iz = 0;
  for (const p of parts) {
    const dx = p.x - cx, dy = p.y - cy, dz = p.z - cz;
    let ox: number, oy: number, oz: number;
    if (p.shape.kind === 'box') {
      const a = 2 * p.shape.hx, b = 2 * p.shape.hy, c = 2 * p.shape.hz;
      ox = (b * b + c * c) / 12;
      oy = (a * a + c * c) / 12;
      oz = (a * a + b * b) / 12;
    } else {
      const r2 = p.shape.radius * p.shape.radius, l = 2 * p.shape.halfLength;
      const along = r2 / 2, across = (3 * r2 + l * l) / 12;
      ox = p.shape.axis === 'x' ? along : across;
      oy = across;
      oz = p.shape.axis === 'z' ? along : across;
    }
    ix += p.mass * (ox + dy * dy + dz * dz);
    iy += p.mass * (oy + dx * dx + dz * dz);
    iz += p.mass * (oz + dx * dx + dy * dy);
  }
  return { mass, com: { x: cx, y: cy, z: cz }, inertia: { x: ix, y: iy, z: iz } };
}

export class Raft {
  readonly body: RigidBody;
  /** The grid's window on the lattice: its first column and row, and how many of each. It grows as the raft does. */
  i0 = 0;
  j0 = 0;
  cols: number;
  rows: number;
  /** The lattice place of the frame's origin: the middle of the grid the raft was first built on. */
  readonly ci: number;
  readonly cj: number;
  /** Per slot: the piece there, or null where there is none (there never was, or it broke off). */
  pieces: (PieceName | null)[];
  /** Per slot: HP left. */
  hp: Float64Array;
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
  /**
   * Every collider and the slot whose cell takes its knocks: cells, the post (its cell), crates (the cell under) and
   * fittings (theirs; a bumper shares its knocks with its cell).
   */
  contacts: SlotCollider[] = [];
  /** The fittings built on, in the order they came: cargo nets (each a thin mat with its mass), lanterns, bumpers. */
  fittings: Fitting[] = [];
  private readonly world: World;
  private cellCollider: (Collider | null)[];
  private post: Collider;
  private crates: Collider[];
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
    this.ci = (this.cols - 1) / 2;
    this.cj = (this.rows - 1) / 2;
    this.hull = buildHull(layout, this.frame());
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

  /** Where the grid lies on the raft's lattice. */
  frame(): HullFrame {
    return { i0: this.i0, j0: this.j0, ci: this.ci, cj: this.cj };
  }

  /** The slot of lattice cell (i, j), or -1 off the grid. */
  slot(i: number, j: number): number {
    const a = i - this.i0, b = j - this.j0;
    return a < 0 || b < 0 || a >= this.cols || b >= this.rows ? -1 : b * this.cols + a;
  }

  /** The lattice cell of slot `s`. */
  cellOf(s: number): { i: number; j: number } {
    return { i: this.i0 + (s % this.cols), j: this.j0 + Math.floor(s / this.cols) };
  }

  /** The slot of the hull's cell `c`. */
  slotOf(c: number): number {
    const cell = this.hull.cells[c];
    return this.slot(cell.i, cell.j);
  }

  /** The slot under the point (x, z) on the deck, or -1. */
  slotAt(x: number, z: number): number {
    const c = cellAt(this.hull, x, z);
    return c < 0 ? -1 : this.slotOf(c);
  }

  /** The middle of slot `s`'s cell on the deck, in the raft's frame (a cell keeps its place for the raft's life). */
  cellCentre(s: number): { x: number; z: number } {
    const i = this.i0 + (s % this.cols), j = this.j0 + Math.floor(s / this.cols);
    return { x: (i - this.ci) * CELL.size, z: (j - this.cj) * CELL.size };
  }

  /** Slots with a cargo net, in the order they were laid. */
  get nets(): number[] {
    const out: number[] = [];
    for (const f of this.fittings) if (f.kind === 'net') out.push(this.slot(f.i, f.j));
    return out;
  }

  /** Lays a cargo net with `hp` on slot `s`'s cell, whatever is there: a scenario's setup (place checks first). */
  addNet(s: number, hp: number = NET.hp): void {
    const c = this.cellCentre(s);
    const h = NET.thickness / 2, w = CELL.size * 0.45;
    const mat = this.world.createCollider(solid(RAPIER.ColliderDesc.cuboid(w, h, w))
      .setTranslation(c.x, h, c.z).setMass(NET.mass), this.body);
    const { i, j } = this.cellOf(s);
    this.fittings.push({ kind: 'net', i, j, side: null, hp, colliders: [mat], lie: 0 });
    this.reweigh();
  }

  /** What the building rules need to know about the raft (raft/build.ts). */
  plan(): RaftPlan {
    const p = this.tiller.post;
    return {
      cells: this.hull.cells.map((c) => ({ i: c.i, j: c.j, kind: c.kind })),
      ci: this.ci,
      cj: this.cj,
      fittings: this.fittings.map((f) => ({ kind: f.kind, i: f.i, j: f.j, side: f.side })),
      tiller: { i: Math.round(p.x / CELL.size + this.ci), j: Math.round((p.z - CELL.size / 2) / CELL.size + this.cj) },
    };
  }

  /** The slot the bear would build `piece` into from `at`, facing `facing` (raft frame; raft/build.ts findSlot). */
  findSlot(piece: BuildPiece, at: { x: number; z: number }, facing: number): Slot | null {
    return findSlot(this.plan(), piece, at, facing);
  }

  /**
   * Builds `piece`, with `hp` left, into `ref` if it may go there (raft/build.ts), making room as the rules say: the
   * oar goes back for a cell built astern of it, a bumper moves out for a cell built where it hangs. The grid grows
   * to hold a new cell, and the hull, the water's columns, the colliders, the mass and the inertia follow. The raft
   * keeps its pose and its motion: every point of it moves on as it was moving. Returns the slot, and how the grid was
   * renumbered if it grew; returns null, changing nothing, if the piece may not go there.
   */
  place(piece: BuildPiece, hp: number, ref: SlotRef): Placed | null {
    const plan = this.plan();
    const { reason, moves } = check(plan, piece, ref);
    // The tiller is the raft's own: every raft has one, so the rules never let a second in.
    if (reason || piece === 'tiller') return null;
    const slot = slotAt(plan, piece, ref);
    const v = this.body.linvel(), w = this.body.angvel(), com = this.body.worldCom();
    let regrid: Int32Array | null = null;
    if (isFloatPiece(piece)) {
      regrid = this.grow(ref.i, ref.j);
      const s = this.slot(ref.i, ref.j);
      this.pieces[s] = piece;
      this.hp[s] = hp;
      this.reshape();
      const c = this.hull.cells.findIndex((cell) => cell.i === ref.i && cell.j === ref.j);
      this.cellCollider[s] = addCellCollider(this.world, this.body, this.hull, c);
      for (const m of moves.bumpers) this.refit(this.fittings[m.index], m);
      if (moves.tiller) {
        // The bear sets the oar up again on the new stern edge of its column.
        const at = poseOf(this, { i: moves.tiller.i, j: moves.tiller.j, side: 'stern' });
        this.tiller = new Tiller(this.hull, at);
        this.world.removeCollider(this.post, false);
        this.post = this.addPost();
      }
    } else {
      this.fittings.push({ kind: piece, i: ref.i, j: ref.j, side: ref.side, hp, colliders: this.fittingColliders(piece, ref, 0), lie: 0 });
    }
    this.mass = this.weigh();
    this.body.recomputeMassPropertiesFromColliders();
    this.keepMotion(v, w, com);
    this.listContacts();
    return { slot, regrid };
  }

  /**
   * Takes `piece` off `ref` if it may come off (raft/build.ts checkTakeOff): a fitting off its cell or side, or a bare
   * cell out of the hull, the oar coming forward a cell if it stood on that one. The grid keeps its window, as when
   * cells break off, and the hull, the water's columns, the colliders, the mass and the inertia follow; the raft keeps
   * its pose and its motion. Whatever stands or is held on the cell is the caller's to see to first. Returns the HP the
   * piece had, or null, changing nothing, if it may not come off.
   */
  takeOff(piece: BuildPiece, ref: SlotRef): number | null {
    const { reason, tiller } = checkTakeOff(this.plan(), piece, ref);
    if (reason) return null;
    if (!isFloatPiece(piece)) {
      const f = this.fittings.find((x) => x.kind === piece && x.i === ref.i && x.j === ref.j && x.side === ref.side);
      if (!f) return null;
      this.remove(f);
      return f.hp;
    }
    const s = this.slot(ref.i, ref.j);
    const hp = this.hp[s];
    const v = this.body.linvel(), w = this.body.angvel(), com = this.body.worldCom();
    this.world.removeCollider(this.cellCollider[s]!, false);
    this.cellCollider[s] = null;
    this.pieces[s] = null;
    this.hp[s] = 0;
    this.reshape();
    if (tiller) {
      // The bear sets the oar up again on the stern edge of the cell ahead.
      this.tiller = new Tiller(this.hull, poseOf(this, { i: tiller.i, j: tiller.j, side: 'stern' }));
      this.world.removeCollider(this.post, false);
      this.post = this.addPost();
    }
    this.mass = this.weigh();
    this.body.recomputeMassPropertiesFromColliders();
    this.keepMotion(v, w, com);
    this.listContacts();
    return hp;
  }

  /**
   * A knock on `collider`, a bumper's, cost its tyre `hp`; at 0 HP the tyre is gone. Returns the bumper if it went,
   * else null.
   */
  absorb(collider: Collider, hp: number): Fitting | null {
    const f = this.fittings.find((x) => x.colliders.includes(collider));
    if (!f) return null;
    f.hp -= hp;
    if (f.hp > 0) return null;
    this.remove(f);
    return f;
  }

  /** Takes fitting `f` off the raft (a tyre worn through, a mast broken at a bridge): its colliders and weight go. */
  remove(f: Fitting): void {
    if (!this.fittings.includes(f)) return;
    const v = this.body.linvel(), w = this.body.angvel(), com = this.body.worldCom();
    for (const c of f.colliders) this.world.removeCollider(c, false);
    this.fittings = this.fittings.filter((x) => x !== f);
    this.mass = this.weigh();
    this.body.recomputeMassPropertiesFromColliders();
    this.keepMotion(v, w, com);
    this.listContacts();
  }

  /**
   * Lays mast `f` along the deck the way `lie` says (-1 toward the bow, 1 toward the stern), or stands it up (0): its
   * colliders and the place of its weight follow, and the raft keeps its motion.
   */
  setLie(f: Fitting, lie: number): void {
    if (f.kind !== 'mast' || f.lie === lie || !this.fittings.includes(f)) return;
    const v = this.body.linvel(), w = this.body.angvel(), com = this.body.worldCom();
    for (const c of f.colliders) this.world.removeCollider(c, false);
    f.lie = lie;
    f.colliders = this.fittingColliders(f.kind, f, lie);
    this.body.recomputeMassPropertiesFromColliders();
    this.keepMotion(v, w, com);
    this.listContacts();
  }

  /** The packages held under slot `s`'s net. */
  nettedOn(s: number): number[] {
    const out: number[] = [];
    for (const [id, p] of this.stowed) if (p.slot === s && p.net) out.push(id);
    return out;
  }

  /** The packages held on slot `s`'s cell, under a net or by their grip alone. */
  heldOn(s: number): number[] {
    const out: number[] = [];
    for (const [id, p] of this.stowed) if (p.slot === s) out.push(id);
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
      frame: this.frame(),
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
    this.reshape();
    // Crates on a cell that broke off go over the side.
    const kept = this.ballast.map((b) => this.slotAt(b.x, b.z) >= 0);
    this.crates.forEach((c, k) => {
      if (!kept[k]) this.world.removeCollider(c, false);
    });
    this.crates = this.crates.filter((_, k) => kept[k]);
    this.ballast = this.ballast.filter((_, k) => kept[k]);
    const stays = new Set(split.kept);
    // Fittings on a cell that broke off go with it.
    this.fittings = this.fittings.filter((f) => {
      if (stays.has(this.slot(f.i, f.j))) return true;
      for (const c of f.colliders) this.world.removeCollider(c, false);
      return false;
    });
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
    this.keepMotion(v, w, com);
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

  /** The hull, its water and its middle, after its cells changed. */
  private reshape(): void {
    this.hull = buildHull(layoutOf(this.cols, this.rows, this.pieces), this.frame());
    this.centre = middleOf(this.hull);
    const segment = this.water.segment;
    this.water = new HullWater(this.hull);
    this.water.segment = segment;
  }

  /**
   * Widens the grid to hold lattice cell (i, j) when it does not: to the box around every cell and that one, every
   * slot renumbered. Returns each old slot's new slot, or null if the grid already held it.
   */
  private grow(i: number, j: number): Int32Array | null {
    if (this.slot(i, j) >= 0) return null;
    let iMin = i, iMax = i, jMin = j, jMax = j;
    for (const c of this.hull.cells) {
      iMin = Math.min(iMin, c.i);
      iMax = Math.max(iMax, c.i);
      jMin = Math.min(jMin, c.j);
      jMax = Math.max(jMax, c.j);
    }
    const cols = iMax - iMin + 1, rows = jMax - jMin + 1;
    const map = new Int32Array(this.pieces.length);
    const pieces: (PieceName | null)[] = new Array<PieceName | null>(cols * rows).fill(null);
    const hp = new Float64Array(cols * rows);
    const colliders: (Collider | null)[] = new Array<Collider | null>(cols * rows).fill(null);
    for (let s = 0; s < this.pieces.length; s++) {
      const c = this.cellOf(s);
      const a = c.i - iMin, b = c.j - jMin;
      const t = a < 0 || b < 0 || a >= cols || b >= rows ? -1 : b * cols + a;
      map[s] = t;
      if (t < 0) continue;
      pieces[t] = this.pieces[s];
      hp[t] = this.hp[s];
      colliders[t] = this.cellCollider[s];
    }
    this.i0 = iMin;
    this.j0 = jMin;
    this.cols = cols;
    this.rows = rows;
    this.pieces = pieces;
    this.hp = hp;
    this.cellCollider = colliders;
    for (const p of this.stowed.values()) p.slot = p.slot < 0 ? -1 : map[p.slot];
    return map;
  }

  /**
   * A fitting's colliders at `ref`, turned the way it goes, each part with its own shape and mass. A mast's are one
   * spar carrying all its weight where its parts put it: standing, only its foot (below any bridge's deck: raft/rig.ts
   * decides what a bridge does to it); lowered (`lie`), the spar along the deck.
   */
  private fittingColliders(kind: Fixture, ref: SlotRef, lie: number): Collider[] {
    if (kind === 'net') {
      const c = this.cellCentre(this.slot(ref.i, ref.j));
      const h = NET.thickness / 2, w = CELL.size * 0.45;
      return [this.world.createCollider(solid(RAPIER.ColliderDesc.cuboid(w, h, w)).setTranslation(c.x, h, c.z).setMass(NET.mass), this.body)];
    }
    const pose = poseOf(this, ref);
    if (kind === 'mast') {
      const parts = lie === 0 ? FITTINGS.mast.parts : FITTINGS.mast.parts.map((p) => lyingPart(p, lie));
      const box = lie === 0
        ? { hx: MAST.half, hy: MAST.collider / 2, hz: MAST.half, x: 0, y: MAST.collider / 2, z: MAST.foot }
        : { hx: MAST.half * 1.5, hy: 0.08, hz: MAST.height / 2, x: 0, y: MAST.rest, z: MAST.foot + (lie * MAST.height) / 2 };
      const m = massProps(parts);
      return [this.world.createCollider(solid(RAPIER.ColliderDesc.cuboid(box.hx, box.hy, box.hz), lie === 0 ? GROUPS.raft : GROUPS.lying)
        .setTranslation(pose.x + box.x, box.y, pose.z + box.z)
        .setMassProperties(m.mass, { x: m.com.x - box.x, y: m.com.y - box.y, z: m.com.z - box.z }, m.inertia, IDENTITY), this.body)];
    }
    const q = quatOfYaw(pose.yaw);
    const at = { x: 0, y: 0, z: 0 };
    return FITTINGS[kind].parts.map((part) => {
      const { desc, turn } = shapeDesc(part.shape);
      rotate(q, part.x, part.y, part.z, at);
      return this.world.createCollider(solid(desc)
        .setTranslation(pose.x + at.x, pose.y + at.y, pose.z + at.z)
        .setRotation(mul(q, turn))
        .setMass(part.mass), this.body);
    });
  }

  /** Moves fitting `f` to another cell or side, its colliders with it. */
  private refit(f: Fitting, to: { i: number; j: number; side: Side }): void {
    for (const c of f.colliders) this.world.removeCollider(c, false);
    f.i = to.i;
    f.j = to.j;
    f.side = to.side;
    f.colliders = this.fittingColliders(f.kind, to, f.lie);
  }

  /** After mass came or went: the new centre of mass moves on as that point of the body was moving (v, w at com). */
  private keepMotion(v: { x: number; y: number; z: number }, w: { x: number; y: number; z: number }, com: { x: number; y: number; z: number }): void {
    const c = this.body.worldCom();
    const dx = c.x - com.x, dy = c.y - com.y, dz = c.z - com.z;
    this.body.setLinvel({ x: v.x + w.y * dz - w.z * dy, y: v.y + w.z * dx - w.x * dz, z: v.z + w.x * dy - w.y * dx }, true);
  }

  private weigh(): number {
    let nets = 0;
    for (const f of this.fittings) if (f.kind === 'net') nets++;
    let kg = this.hull.mass + TILLER.mass + nets * NET.mass;
    for (const f of this.fittings) if (f.kind !== 'net') kg += massOf(f.kind);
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
    // A net lies flat on its deck; a lantern's pole knocks its cell, and a bumper takes its cell's knocks and shares them.
    for (const f of this.fittings) {
      const slot = this.slot(f.i, f.j);
      if (f.kind === 'net' || slot < 0) continue;
      for (const collider of f.colliders) list.push(f.kind === 'bumper' ? { collider, slot, share: DAMAGE.bumper } : { collider, slot });
    }
    this.contacts = list;
  }
}
