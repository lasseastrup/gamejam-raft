// The post office's slipway, where a run starts (docs/GAME-DESIGN.md §2). A jetty along one bank of the calm pool at
// the head of the river, solid enough to walk on; the slip beside it, where the raft lies held, level and still, while
// the bear builds it from the starter pile laid out on the jetty; and the lever that lets it go. Pulled, the raft gets
// a shove out of the slip and floats free, and the current takes it.
//
// The slip holds the raft as a kinematic body: it goes exactly where it is put each tick, whatever the water does, and
// eases to its new place when it grows or gets heavier, so its stern stays on the slip's head and its side clear of
// the jetty. The launch makes it a dynamic body again. Places on the slipway are given along the river from the slip's
// head (downstream positive) and out from the water's edge toward the channel, so it fits any river's head pool; every
// number is SLIPWAY in rules/build.ts.
import { quatOfYaw } from '../core/frames.ts';
import type { Hasher } from '../core/hash.ts';
import { RAPIER, type RigidBody, type World } from '../physics/rapier.ts';
import { restDeckY } from '../physics/water.ts';
import type { Raft } from '../raft/raft.ts';
import { emptySample, type RiverField } from '../river/field.ts';
import { SLIPWAY } from '../rules/build.ts';
import { type BuildPiece, FITTINGS, fullHp, halfHeight, isFloatPiece, PIECES, type Shape } from '../rules/pieces.ts';
import { CELL } from '../rules/raft.ts';

/** Where a slipway stands: m along the river of its slip's head, and its bank (-1 left, 1 right, facing downstream). */
export interface SlipwayPlace {
  s: number;
  side: -1 | 1;
}

/** A piece lying on the pile: what it is, its HP, and which of the pile's spots it lies on. */
export interface PileItem {
  piece: BuildPiece;
  hp: number;
  spot: number;
}

/** What the renderer draws of a slipway: the jetty and slip (they never change), the lever, and the pile. */
export interface SlipwaySnapshot {
  /**
   * Where places on the slipway are measured from (the water's edge at the slip's head), and unit vectors in the world:
   * downstream along the slip, and out from the bank toward the channel.
   */
  edge: { x: number; z: number };
  along: { x: number; z: number };
  out: { x: number; z: number };
  /** The jetty's deck: the middle of its top, its length along the river and its width across, and its thickness. */
  jetty: { x: number; y: number; z: number; length: number; width: number; thickness: number };
  /** The water's surface at the slip, and the middle of the slip's head (the line the raft's stern rests on). */
  surfaceY: number;
  head: { x: number; z: number };
  /** The lever's foot on the deck, and whether it has been pulled. */
  lever: { x: number; y: number; z: number; pulled: boolean };
  /** The pieces lying on the jetty: each standing on the deck at (x, y, z), turned `yaw` like the raft in the slip. */
  pile: { piece: BuildPiece; hp: number; x: number; y: number; z: number; yaw: number }[];
  held: boolean;
}

const sample = emptySample();

export class Slipway {
  readonly place: SlipwayPlace;
  /** The pieces on the pile, in the order they were laid there. */
  readonly pile: PileItem[] = [];
  /** Whether the raft is held in the slip; false once the lever is pulled. */
  held = false;
  pulled = false;
  private readonly world: World;
  private readonly bodies = new Map<PileItem, RigidBody>();
  /** The water's edge at the slip's head, downstream along it, and out toward the channel. */
  private readonly ex: number;
  private readonly ez: number;
  private readonly tx: number;
  private readonly tz: number;
  private readonly ox: number;
  private readonly oz: number;
  /** The raft's heading in the slip: its bow downstream. */
  private readonly yaw: number;
  private readonly surfaceY: number;
  private readonly segment: number;
  private readonly look: Omit<SlipwaySnapshot, 'lever' | 'pile' | 'held'>;
  private pileLook: SlipwaySnapshot['pile'] | null = null;
  /** The rest height last worked out, for the hull and mass it was worked out for. */
  private rest = { hull: null as Raft['hull'] | null, mass: 0, y: 0 };

  constructor(world: World, river: RiverField, place: SlipwayPlace, pile: readonly { piece: BuildPiece; hp?: number }[] = []) {
    this.world = world;
    this.place = place;
    const c = river.centre(place.s);
    const edge = river.halfWidth(place.s);
    // Right of downstream is (-tz, tx); out toward the channel from a bank is away from it.
    this.tx = c.tx;
    this.tz = c.tz;
    this.ox = place.side * c.tz;
    this.oz = -place.side * c.tx;
    this.ex = c.x - c.tz * place.side * edge;
    this.ez = c.z + c.tx * place.side * edge;
    this.yaw = river.heading(place.s);
    river.sample(this.ex + this.ox * 3, this.ez + this.oz * 3, sample);
    this.surfaceY = sample.surfaceY;
    this.segment = sample.segment;
    const j = SLIPWAY.jetty;
    const mid = this.at((j.from + j.to) / 2, (j.reach - j.back) / 2);
    const head = this.at(0, j.reach + SLIPWAY.gap + CELL.size);
    this.look = {
      edge: { x: this.ex, z: this.ez },
      along: { x: this.tx, z: this.tz },
      out: { x: this.ox, z: this.oz },
      jetty: { x: mid.x, y: this.surfaceY + j.deck, z: mid.z, length: j.to - j.from, width: j.reach + j.back, thickness: j.thickness },
      surfaceY: this.surfaceY,
      head,
    };
    // The jetty's block, from below any bed up to its deck, from back in the bank out to its side: walk on it, bump
    // along it.
    world.createCollider(RAPIER.ColliderDesc.cuboid((j.reach + j.back) / 2, j.depth / 2, (j.to - j.from) / 2)
      .setTranslation(mid.x, this.surfaceY + j.deck - j.depth / 2, mid.z)
      .setRotation(quatOfYaw(this.yaw))
      .setFriction(0.6)
      .setRestitution(0.1));
    for (const p of pile) this.put(p.piece, p.hp ?? fullHp(p.piece));
  }

  /** The world point `along` m down the river from the slip's head and `out` m out from the water's edge. */
  at(along: number, out: number): { x: number; z: number } {
    return { x: this.ex + this.tx * along + this.ox * out, z: this.ez + this.tz * along + this.oz * out };
  }

  /** The lever's handle, in the world. */
  get lever(): { x: number; y: number; z: number } {
    const p = this.at(SLIPWAY.lever.along, SLIPWAY.lever.out);
    return { x: p.x, y: this.surfaceY + SLIPWAY.jetty.deck + SLIPWAY.lever.height, z: p.z };
  }

  /** The lever's foot on the deck, in the world: Use pulls it from within SLIPWAY.lever.reach of it. */
  leverFoot(out: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
    const p = this.at(SLIPWAY.lever.along, SLIPWAY.lever.out);
    out.x = p.x;
    out.y = this.deckY;
    out.z = p.z;
    return out;
  }

  /** Where a bear starting here stands, on the jetty's deck, and its facing (downstream). */
  bearStart(): { x: number; y: number; z: number; yaw: number } {
    const p = this.at(SLIPWAY.bear.along, SLIPWAY.bear.out);
    return { x: p.x, y: this.deckY, z: p.z, yaw: this.yaw };
  }

  /** The raft's side that lies against the jetty while it is held (raft/build.ts RaftPlan.jetty), else null. */
  get jettySide(): -1 | 1 | null {
    return this.held ? this.place.side : null;
  }

  /**
   * The pile's pieces where they lie, in the world: each one's spot, the middle of its box, and how far the box reaches
   * from its middle on the deck (its larger half extent).
   */
  lying(): { spot: number; piece: BuildPiece; hp: number; x: number; y: number; z: number; half: number }[] {
    return this.pile.map((p) => {
      const at = this.spot(p.spot);
      const box = footprint(p.piece);
      return { spot: p.spot, piece: p.piece, hp: p.hp, x: at.x, y: this.deckY + box.hy, z: at.z, half: Math.max(box.hx, box.hz) };
    });
  }

  /** Whether a bear with its feet at (x, z) stands by the pile, near enough to lay a piece back on it. */
  byPile(x: number, z: number): boolean {
    const dx = x - this.ex, dz = z - this.ez;
    const along = dx * this.tx + dz * this.tz, out = dx * this.ox + dz * this.oz;
    const p = SLIPWAY.pile;
    const last = p.from + (p.count - 1) * p.every;
    return Math.abs(out - p.out) <= SLIPWAY.lever.reach && along >= p.from - p.every && along <= last + p.every;
  }

  /**
   * Where the slip holds `raft`: bow downstream, level, at the rest draft for all it carries, its stern edge on the
   * slip's head and its side toward the jetty SLIPWAY.gap off it.
   */
  holdPose(raft: Raft): { x: number; y: number; z: number; yaw: number } {
    let minX = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const c of raft.hull.cells) {
      minX = Math.min(minX, c.x);
      maxX = Math.max(maxX, c.x);
      maxZ = Math.max(maxZ, c.z);
    }
    // The raft's x runs out from a left bank and in toward a right one; its z runs upstream.
    const side = this.place.side;
    const edgeX = side < 0 ? minX - CELL.size / 2 : maxX + CELL.size / 2;
    const out = SLIPWAY.jetty.reach + SLIPWAY.gap;
    // The raft's x runs right of downstream, which is -side times out toward the channel.
    const across = -side * out - edgeX;
    const p = this.at(maxZ + CELL.size / 2, 0);
    const rx = -side * this.ox, rz = -side * this.oz;
    const x = p.x + rx * across, z = p.z + rz * across;
    const mass = raft.totalMass;
    if (this.rest.hull !== raft.hull || this.rest.mass !== mass) this.rest = { hull: raft.hull, mass, y: restDeckY(raft.hull, mass, this.surfaceY) };
    return { x, y: this.rest.y, z, yaw: this.yaw };
  }

  /** Puts the raft where the slip holds it, still, and holds it there until the launch. */
  hold(raft: Raft): void {
    const pose = this.holdPose(raft);
    const body = raft.body;
    body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    body.setTranslation({ x: pose.x, y: pose.y, z: pose.z }, true);
    body.setRotation(quatOfYaw(pose.yaw), true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    raft.water.segment = this.segment;
    this.held = true;
  }

  /** Each tick, before the step: eases a held raft toward where the slip holds it now. */
  step(raft: Raft, dt: number): void {
    if (!this.held) return;
    const pose = this.holdPose(raft);
    const t = raft.body.translation();
    const k = Math.min(1, SLIPWAY.settle * dt);
    raft.body.setNextKinematicTranslation({ x: t.x + (pose.x - t.x) * k, y: t.y + (pose.y - t.y) * k, z: t.z + (pose.z - t.z) * k });
    raft.body.setNextKinematicRotation(quatOfYaw(pose.yaw));
  }

  /**
   * Pulls the lever: the raft floats free, shoved downstream and out of the slip (SLIPWAY.launch), and the water and
   * the current take it. Returns false if it was not held.
   */
  launch(raft: Raft): boolean {
    if (!this.held) return false;
    this.held = false;
    this.pulled = true;
    const body = raft.body;
    body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    body.recomputeMassPropertiesFromColliders();
    const v = SLIPWAY.launch;
    body.setLinvel({ x: this.tx * v.along + this.ox * v.out, y: 0, z: this.tz * v.along + this.oz * v.out }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    return true;
  }

  /** The index in the pile of the piece on `spot`, or -1. */
  onSpot(spot: number): number {
    return this.pile.findIndex((p) => p.spot === spot);
  }

  /** Takes pile item `index` off the pile: the bear carries it now. Returns what it was, or null if there is none. */
  take(index: number): { piece: BuildPiece; hp: number } | null {
    const item = this.pile[index];
    if (!item) return null;
    this.world.removeRigidBody(this.bodies.get(item)!);
    this.bodies.delete(item);
    this.pile.splice(index, 1);
    this.pileLook = null;
    return { piece: item.piece, hp: item.hp };
  }

  /** The first pile item of this kind, or -1. */
  find(piece: BuildPiece): number {
    return this.pile.findIndex((p) => p.piece === piece);
  }

  /** Lays a piece with `hp` on the pile's first free spot. Returns false, laying nothing, if every spot is taken. */
  put(piece: BuildPiece, hp: number): boolean {
    let spot = 0;
    while (this.pile.some((p) => p.spot === spot)) spot++;
    if (spot >= SLIPWAY.pile.count) return false;
    const item = { piece, hp, spot };
    const at = this.spot(spot);
    const box = footprint(piece);
    // A fixed body where it lies, so the bear and anything loose meet it.
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed()
      .setTranslation(at.x, this.deckY + box.hy, at.z)
      .setRotation(quatOfYaw(this.yaw)));
    this.world.createCollider(RAPIER.ColliderDesc.cuboid(box.hx, box.hy, box.hz).setFriction(0.6), body);
    this.bodies.set(item, body);
    this.pile.push(item);
    this.pileLook = null;
    return true;
  }

  snapshot(): SlipwaySnapshot {
    this.pileLook ??= this.pile.map((p) => {
      const at = this.spot(p.spot);
      return { piece: p.piece, hp: p.hp, x: at.x, y: this.deckY, z: at.z, yaw: this.yaw };
    });
    const lever = this.at(SLIPWAY.lever.along, SLIPWAY.lever.out);
    return { ...this.look, lever: { x: lever.x, y: this.deckY, z: lever.z, pulled: this.pulled }, pile: this.pileLook, held: this.held };
  }

  hash(h: Hasher): void {
    h.nums([this.held ? 1 : 0, this.pulled ? 1 : 0, this.pile.length]);
    for (const p of this.pile) h.str(p.piece).nums([p.hp, p.spot]);
  }

  private get deckY(): number {
    return this.surfaceY + SLIPWAY.jetty.deck;
  }

  /** The middle of pile spot `k` on the deck. */
  private spot(k: number): { x: number; z: number } {
    return this.at(SLIPWAY.pile.from + k * SLIPWAY.pile.every, SLIPWAY.pile.out);
  }
}

/**
 * The box a piece takes up lying on the jetty: a float piece sits on its bottom, a fitting stands as it would on the
 * raft, and a tyre lies flat.
 */
export function footprint(piece: BuildPiece): { hx: number; hy: number; hz: number } {
  if (isFloatPiece(piece)) {
    const bottom = Math.min(...PIECES[piece].parts.map((p) => p.y - halfHeight(p.shape)));
    return { hx: CELL.size / 2, hy: -bottom / 2, hz: CELL.size / 2 };
  }
  const flat = FITTINGS[piece].mount === 'edge';
  let hx = 0, hz = 0, top = -Infinity, bottom = Infinity;
  for (const p of FITTINGS[piece].parts) {
    const s = half(p.shape);
    const hy = flat ? s.hz : s.hy, y = flat ? 0 : p.y;
    hx = Math.max(hx, s.hx);
    hz = Math.max(hz, flat ? s.hy : s.hz);
    top = Math.max(top, y + hy);
    bottom = Math.min(bottom, y - hy);
  }
  return { hx, hy: (top - bottom) / 2, hz };
}

/** A shape's half extents; a cylinder's stood on end. */
function half(shape: Shape): { hx: number; hy: number; hz: number } {
  if (shape.kind === 'box') return { hx: shape.hx, hy: shape.hy, hz: shape.hz };
  return { hx: shape.radius, hy: shape.halfLength, hz: shape.radius };
}
