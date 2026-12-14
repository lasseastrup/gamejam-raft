// What building shows (src/sim/raft/build.ts, src/sim/structures/slipway.ts): the ghost of the piece the bear holds,
// where it would snap and turned the way it would go, green where it may go and red where it may not; the lanterns and
// bumpers on the raft (its masts and anchors move, so render/rig.ts draws those); and the post office's slipway: its
// jetty on piles, the slip's head beam, the lever, and the pile of pieces laid out on the jetty; and a scenario's fixed
// blocks (the bear's yard) as plain stone. Plain stylised wood, rope and rubber, like the raft. RaftView hosts it.
import {
  BoxGeometry, type BufferGeometry, Color, ConeGeometry, CylinderGeometry, Group, InstancedMesh, type Material, Matrix4,
  Mesh, MeshStandardMaterial, type Object3D, Quaternion, SphereGeometry, TorusGeometry, Vector3,
} from 'three';
import { Rng } from '../sim/core/rng.ts';
import type { PlacedBlock } from '../sim/physics/blocks.ts';
import type { Slot } from '../sim/raft/build.ts';
import { BUILD, SLIPWAY } from '../sim/rules/build.ts';
import { NET } from '../sim/rules/cargo.ts';
import { type BuildPiece, FITTINGS, fullHp, halfHeight, isFloatPiece, PIECES, type PieceName } from '../sim/rules/pieces.ts';
import { CELL } from '../sim/rules/raft.ts';
import { MAST } from '../sim/rules/rig.ts';
import type { Snapshot } from '../sim/sim.ts';
import type { SlipwaySnapshot } from '../sim/structures/slipway.ts';
import { LAYER_FX, LAYER_WORLD } from './layers.ts';
import { AnchorLook, MastLook, RigKit } from './rig.ts';

type Fittings = Snapshot['raft']['fittings'];
/** Builds a float piece's cells as the raft draws them, from RaftView. */
export type CellBuilder = (cells: readonly { i: number; j: number; x: number; z: number; kind: string; hp: number }[]) => InstancedMesh[];

/** m: a jetty plank's width along the jetty, and the gap between planks. */
const PLANK = 0.24;
const PLANK_GAP = 0.025;
/** m: how far the jetty's piles reach under the water, and how far its outer bollards stand above the deck. */
const PILE_DEPTH = 2;
const BOLLARD = 0.3;
/** rad: the lever's handle leans upstream while set and downstream once pulled. */
const LEVER_SET = -0.5;
const LEVER_PULLED = 0.65;
/** No blocks: one list, so a snapshot without them changes nothing frame to frame. */
const NO_BLOCKS: readonly PlacedBlock[] = [];
/** The fittings render/rig.ts draws, as they move. */
const RIGGED = new Set(['mast', 'anchor']);
/** How much bigger a ghost over a built piece (one to take off) is drawn, so it tints the piece to its edges. */
const GHOST_MARK_SCALE = 1.05;

/**
 * How a ghost is drawn. 'paws': the piece the bear holds, where it would go, as the world hides it (in the water, under
 * the jetty). The build screen's (src/ui/builder.ts) are drawn over everything, so the whole of the piece shows from
 * above: 'place', the piece in hand where it would go; 'take', over a built piece, the one to take off.
 */
export type GhostLook = 'paws' | 'place' | 'take';

export class BuildView {
  /** In the raft's frame: RaftView adds it to its group. */
  readonly onRaft = new Group();
  /** In the world: RaftView adds it beside the loose pieces. */
  readonly world = new Group();
  private readonly cells: CellBuilder;
  private readonly ghost = new Group();
  private ghostKey = '';
  private readonly fittings = new Group();
  private fittingsKey = '';
  private slipway: Group | null = null;
  private slipwayKey = '';
  private readonly pile = new Group();
  private pileKey = '';
  /** In the world: the piece in the bear's paws. */
  private readonly carried = new Group();
  private carriedKey = '';
  private lever: Group | null = null;
  /** In the world: the blocks, rebuilt when the list changes (the sim hands over the same list every tick). */
  private readonly blocks = new Group();
  private blocksOf: readonly PlacedBlock[] | null = null;
  /** Instanced meshes RaftView built for this view: they share its geometry, so only they are disposed. */
  private readonly borrowed = new Map<Object3D, InstancedMesh[]>();
  private readonly geometries = {
    box: new BoxGeometry(1, 1, 1),
    tyre: new TorusGeometry(0.21, 0.09, 8, 18),
    pole: new CylinderGeometry(0.025, 0.032, 1, 6),
    lamp: new BoxGeometry(0.15, 0.2, 0.15),
    cap: new ConeGeometry(0.13, 0.1, 4).rotateY(Math.PI / 4),
    post: new CylinderGeometry(0.11, 0.12, 1, 8),
    rod: new CylinderGeometry(0.028, 0.032, 1, 6),
    knob: new SphereGeometry(0.06, 8, 6),
  };
  private readonly materials = {
    ok: ghostMaterial(new Color(0.35, 0.95, 0.45), false),
    bad: ghostMaterial(new Color(1, 0.32, 0.22), false),
    okOnTop: ghostMaterial(new Color(0.35, 0.95, 0.45), true),
    badOnTop: ghostMaterial(new Color(1, 0.32, 0.22), true),
    rubber: new MeshStandardMaterial({ color: new Color(0.05, 0.05, 0.055), roughness: 0.88 }),
    rope: new MeshStandardMaterial({ color: new Color(0.42, 0.33, 0.2), roughness: 0.95 }),
    deck: new MeshStandardMaterial({ color: new Color(0.44, 0.33, 0.21), roughness: 0.8 }),
    beam: new MeshStandardMaterial({ color: new Color(0.3, 0.21, 0.13), roughness: 0.85 }),
    post: new MeshStandardMaterial({ color: new Color(0.22, 0.16, 0.1), roughness: 0.9 }),
    iron: new MeshStandardMaterial({ color: new Color(0.13, 0.13, 0.14), roughness: 0.5, metalness: 0.6 }),
    paint: new MeshStandardMaterial({ color: new Color(0.72, 0.12, 0.08), roughness: 0.55 }),
    brass: new MeshStandardMaterial({ color: new Color(0.55, 0.42, 0.18), roughness: 0.4, metalness: 0.7 }),
    glass: new MeshStandardMaterial({ color: new Color(1, 0.82, 0.5), emissive: new Color(1, 0.62, 0.25), emissiveIntensity: 1.6 }),
    stone: new MeshStandardMaterial({ color: new Color(0.34, 0.33, 0.31), roughness: 0.92 }),
  };
  /** The mast's and the anchor's parts, for their ghosts and as they lie on the pile or in the paws. */
  private readonly rigKit = new RigKit();

  constructor(cells: CellBuilder) {
    this.cells = cells;
    this.ghost.visible = false;
    this.onRaft.add(this.ghost, this.fittings);
    this.carried.visible = false;
    this.world.add(this.pile, this.carried, this.blocks);
  }

  /** The lanterns' glass: render/lanterns.ts lights it at night. */
  get glass(): Material {
    return this.materials.glass;
  }

  /** The piece in the bear's paws (null: none), resting on them as it would lie on the jetty, at `at` turned `q`. */
  setCarried(piece: BuildPiece | null, hp: number, at: Vector3, q: Quaternion): void {
    this.carried.visible = piece !== null;
    if (!piece) return;
    const key = `${piece}:${Math.round(hp * 10)}`;
    if (key !== this.carriedKey) {
      this.carriedKey = key;
      this.empty(this.carried);
      this.carried.add(this.lying(piece, hp, 0));
    }
    this.carried.position.copy(at);
    this.carried.quaternion.copy(q);
  }

  /** Brings what it draws up to date with a snapshot: rebuilt only when it changes, placed every frame. */
  set(
    fittings: Fittings, ghost: Slot | null, slipway: SlipwaySnapshot | null, blocks: readonly PlacedBlock[] = NO_BLOCKS,
    look: GhostLook = 'paws',
  ): void {
    this.setGhost(ghost, look);
    this.setFittings(fittings);
    this.setSlipway(slipway);
    this.setBlocks(blocks);
  }

  private setBlocks(blocks: readonly PlacedBlock[]): void {
    if (blocks === this.blocksOf) return;
    this.blocksOf = blocks;
    this.blocks.clear();
    for (const b of blocks) {
      const m = new Mesh(this.geometries.box, this.materials.stone);
      m.position.fromArray(b.p);
      m.quaternion.fromArray(b.q);
      m.scale.set(b.half[0] * 2, b.half[1] * 2, b.half[2] * 2);
      m.castShadow = m.receiveShadow = true;
      this.blocks.add(m);
    }
  }

  private setGhost(slot: Slot | null, look: GhostLook): void {
    this.ghost.visible = slot !== null;
    if (!slot) return;
    const key = `${slot.piece}:${slot.valid}:${slot.i},${slot.j}:${look}`;
    if (key !== this.ghostKey) {
      this.ghostKey = key;
      this.empty(this.ghost);
      const m = this.materials;
      const material = look === 'paws' ? (slot.valid ? m.ok : m.bad) : slot.valid ? m.okOnTop : m.badOnTop;
      this.ghost.add(this.piece(slot.piece, 1, material, slot.i, slot.j));
      const onTop = look !== 'paws';
      this.ghost.traverse((o) => {
        o.castShadow = false;
        // Over everything: drawn after the water (whose refraction would bend it and foam cover it) and the spray.
        o.renderOrder = onTop ? 10 : 1;
        o.layers.set(onTop ? LAYER_FX : LAYER_WORLD);
      });
    }
    this.ghost.position.set(slot.x, slot.y, slot.z);
    this.ghost.rotation.set(0, slot.yaw, 0);
    this.ghost.scale.setScalar(look === 'take' ? GHOST_MARK_SCALE : 1);
  }

  private setFittings(fittings: Fittings): void {
    const still = fittings.filter((f) => !RIGGED.has(f.kind));
    const key = still.map((f) => `${f.kind},${f.x},${f.z},${f.yaw}`).join(';');
    if (key === this.fittingsKey) return;
    this.fittingsKey = key;
    this.empty(this.fittings);
    for (const f of still) {
      const look = this.piece(f.kind as BuildPiece, f.hp);
      look.position.set(f.x, f.y, f.z);
      look.rotation.y = f.yaw;
      this.fittings.add(look);
    }
  }

  private setSlipway(slip: SlipwaySnapshot | null): void {
    const key = slip ? `${slip.edge.x},${slip.edge.z},${slip.along.x},${slip.along.z}` : '';
    if (key !== this.slipwayKey) {
      this.slipwayKey = key;
      if (this.slipway) {
        this.world.remove(this.slipway);
        this.empty(this.slipway);
      }
      this.slipway = slip ? this.buildSlipway(slip) : null;
      if (this.slipway) this.world.add(this.slipway);
    }
    if (this.lever && slip) this.lever.rotation.x = slip.lever.pulled ? LEVER_PULLED : LEVER_SET;
    const pileKey = slip ? slip.pile.map((p) => `${p.piece},${p.hp},${p.x},${p.z}`).join(';') : '';
    if (pileKey === this.pileKey) return;
    this.pileKey = pileKey;
    this.empty(this.pile);
    slip?.pile.forEach((p, k) => {
      const look = new Group();
      look.add(this.lying(p.piece, Math.min(1, p.hp / fullHp(p.piece)), k));
      look.position.set(p.x, p.y, p.z);
      look.rotation.y = p.yaw;
      this.pile.add(look);
    });
  }

  /**
   * The jetty, the slip's head and the lever, in a frame at the water's edge by the slip's head: its z runs downstream,
   * its x out from the bank (or in, on a left bank: `s` turns it), its y is the world's.
   */
  private buildSlipway(slip: SlipwaySnapshot): Group {
    const frame = new Group();
    frame.position.set(slip.edge.x, 0, slip.edge.z);
    frame.rotation.y = Math.atan2(slip.along.x, slip.along.z);
    const s = Math.sign(slip.out.x * slip.along.z - slip.out.z * slip.along.x) || 1;
    const j = SLIPWAY.jetty;
    const deckY = slip.jetty.y, under = deckY - j.thickness, water = slip.surfaceY;
    const rng = new Rng(1, 'render:slipway');
    const boxes = new Instances(this.geometries.box);
    const posts = new Instances(this.geometries.post);
    // Planks across the jetty, each a little different, on three stringers along it.
    const width = j.reach + j.back, middle = s * (j.reach - j.back) / 2;
    for (let z = j.from + PLANK / 2; z < j.to; z += PLANK + PLANK_GAP) {
      const shade = rng.range(0.85, 1.12);
      boxes.add(this.materials.deck, new Vector3(middle + rng.range(-0.03, 0.03), deckY - j.thickness / 2 + rng.range(-0.006, 0.006), z),
        new Vector3(width, j.thickness, PLANK), shade, rng.range(-0.02, 0.02));
    }
    for (const out of [-j.back + 0.25, (j.reach - j.back) / 2, j.reach - 0.2]) {
      boxes.add(this.materials.beam, new Vector3(s * out, under - 0.07, (j.from + j.to) / 2), new Vector3(0.14, 0.14, j.to - j.from), 1, 0);
    }
    // Piles every few metres on both sides, down into the river bed; the outer ones stand up as bollards.
    for (let z = j.from + 0.3; z <= j.to - 0.29; z += j.pileEvery) {
      for (const [out, top] of [[-j.back + 0.2, under], [j.reach - 0.12, deckY + BOLLARD]] as const) {
        const bottom = water - PILE_DEPTH;
        posts.add(this.materials.post, new Vector3(s * out, (top + bottom) / 2, z), new Vector3(1, top - bottom, 1), rng.range(0.85, 1.1), 0);
      }
    }
    // A fender along the jetty's side where the raft lies, at the waterline.
    boxes.add(this.materials.beam, new Vector3(s * (j.reach + 0.06), water + 0.12, BUILD.maxRows * CELL.size / 2),
      new Vector3(0.1, 0.18, BUILD.maxRows * CELL.size + 1), 0.9, 0);
    // The slip's head: a beam across at the waterline that the raft's stern lies against, on a post at its far end.
    const from = j.reach + SLIPWAY.gap, span = BUILD.maxCols * CELL.size;
    boxes.add(this.materials.beam, new Vector3(s * (from + span / 2), water + 0.04, -0.12), new Vector3(span + 0.3, 0.22, 0.2), 1, 0);
    const far = from + span + 0.1;
    posts.add(this.materials.post, new Vector3(s * far, (water + 0.6 + water - PILE_DEPTH) / 2, -0.12), new Vector3(1, 0.6 + PILE_DEPTH, 1), 1, 0);
    frame.add(...boxes.meshes(), ...posts.meshes());
    // The lever: an iron block on the deck, its red-knobbed handle on a pivot.
    const l = SLIPWAY.lever;
    const foot = new Group();
    foot.position.set(s * l.out, deckY, l.along);
    const block = new Mesh(this.geometries.box, this.materials.iron);
    block.scale.set(0.3, 0.22, 0.34);
    block.position.y = 0.11;
    const lever = new Group();
    lever.position.y = 0.2;
    const rod = new Mesh(this.geometries.rod, this.materials.iron);
    rod.scale.y = l.height - 0.2;
    rod.position.y = (l.height - 0.2) / 2;
    const knob = new Mesh(this.geometries.knob, this.materials.paint);
    knob.position.y = l.height - 0.2;
    lever.add(rod, knob);
    foot.add(block, lever);
    this.lever = lever;
    frame.add(foot);
    frame.traverse((o) => {
      o.castShadow = true;
      o.receiveShadow = true;
    });
    return frame;
  }

  /** A piece as it lies on the jetty: a float piece on its bottom, a tyre flat, the rest standing as on the raft. */
  private lying(piece: BuildPiece, hp: number, k: number): Object3D {
    if (isFloatPiece(piece)) {
      const look = this.piece(piece, hp, null, 50 + k, 0);
      look.position.y = -Math.min(...PIECES[piece].parts.map((p) => p.y - halfHeight(p.shape)));
      return look;
    }
    if (piece === 'mast') {
      // Struck, lying along the deck with its sail furled on the yard, its middle on the spot.
      const mast = new MastLook(this.rigKit);
      mast.pose(0, 1, 0, 0, 0);
      mast.group.position.z = -(MAST.foot + MAST.height / 2);
      const look = new Group();
      look.add(mast.group);
      return look;
    }
    if (piece === 'net') {
      // Rolled up.
      const roll = new Group();
      const rope = new Mesh(this.geometries.rod, this.materials.rope);
      rope.scale.set(4, 0.8 * CELL.size, 4);
      rope.rotation.z = Math.PI / 2;
      rope.position.y = 0.12;
      rope.castShadow = true;
      roll.add(rope);
      return roll;
    }
    const look = this.piece(piece, hp);
    if (FITTINGS[piece].mount === 'edge') {
      // Laid face down, the tyre's middle (20 cm under the deck and 10 cm out on the raft) comes to (0, -0.1, 0.2):
      // move it onto the spot, its 9 cm thick half above the jetty.
      look.rotation.x = -Math.PI / 2;
      look.position.set(0, 0.19, -0.2);
    }
    return look;
  }

  /**
   * A piece in its own frame (deck top at y = 0; a fitting on an edge at the edge's middle, out along -z), drawn in
   * `material` for a ghost. Float pieces come from the raft's own builder, seeded by the cell they go in.
   */
  private piece(piece: BuildPiece, hp: number, material: Material | null = null, i = 0, j = 0): Group {
    const look = new Group();
    if (isFloatPiece(piece)) {
      const meshes = this.cells([{ i, j, x: 0, z: 0, kind: piece as PieceName, hp }]);
      for (const mesh of meshes) {
        if (material) mesh.material = material;
        look.add(mesh);
      }
      this.borrowed.set(look, meshes);
      return look;
    }
    const part = (geometry: BufferGeometry, own: Material, x: number, y: number, z: number, scale?: Vector3) => {
      const mesh = new Mesh(geometry, material ?? own);
      mesh.position.set(x, y, z);
      if (scale) mesh.scale.copy(scale);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      look.add(mesh);
      return mesh;
    };
    if (piece === 'mast' || piece === 'anchor') {
      // Set, its sail filling a little, so the ghost shows which way it will face; the anchor aboard on its coil.
      const rigged = piece === 'mast' ? new MastLook(this.rigKit, material) : new AnchorLook(this.rigKit, material);
      if (rigged instanceof MastLook) rigged.pose(1, -1, 0, -3, 0);
      look.add(rigged.group);
      return look;
    }
    const spec = FITTINGS[piece];
    if (piece === 'bumper') {
      // Lashed to the deck's edge: the tyre's face against the side, its top just above the deck.
      const tyre = spec.parts[0];
      part(this.geometries.tyre, this.materials.rubber, tyre.x, tyre.y, tyre.z);
      part(this.geometries.box, this.materials.rope, 0, 0.06, -0.02, new Vector3(0.05, 0.05, 0.2));
    } else if (piece === 'lantern') {
      const pole = spec.parts[0], lamp = spec.parts[1];
      const height = 2 * (pole.shape.kind === 'box' ? pole.shape.hy : 0.6);
      part(this.geometries.pole, this.materials.beam, 0, height / 2, 0, new Vector3(1, height, 1));
      part(this.geometries.box, this.materials.beam, 0, 0.02, 0, new Vector3(0.14, 0.04, 0.14));
      part(this.geometries.lamp, this.materials.glass, 0, lamp.y, 0);
      part(this.geometries.cap, this.materials.brass, 0, lamp.y + 0.15, 0);
      part(this.geometries.box, this.materials.brass, 0, lamp.y - 0.11, 0, new Vector3(0.17, 0.025, 0.17));
    } else if (piece === 'net') {
      const span = 0.9 * CELL.size;
      part(this.geometries.box, this.materials.rope, 0, NET.thickness / 2, 0, new Vector3(span, NET.thickness, span));
    } else if (piece === 'tiller') {
      const post = spec.parts[0];
      part(this.geometries.box, this.materials.beam, post.x, post.y, post.z, new Vector3(0.12, 0.7, 0.12));
      const shaft = part(this.geometries.rod, this.materials.beam, 0, 0.72, 0.9, new Vector3(1.4, 2.2, 1.4));
      shaft.rotation.x = Math.PI / 2 - 0.35;
    }
    return look;
  }

  /** Takes everything out of `group`, disposing what RaftView built for it. */
  private empty(group: Group): void {
    group.traverse((o) => {
      const meshes = this.borrowed.get(o);
      if (!meshes) return;
      for (const mesh of meshes) mesh.dispose();
      this.borrowed.delete(o);
    });
    group.traverse((o) => {
      if (o instanceof InstancedMesh && o.userData.own) o.dispose();
      // A mast's canvas is its own (render/rig.ts).
      else if (o instanceof Mesh && o.userData.ownGeometry) o.geometry.dispose();
    });
    group.clear();
    if (group === this.slipway) this.lever = null;
  }

  dispose(): void {
    for (const g of [this.ghost, this.fittings, this.pile, this.carried]) this.empty(g);
    this.blocks.clear();
    if (this.slipway) this.empty(this.slipway);
    for (const g of Object.values(this.geometries)) g.dispose();
    for (const m of Object.values(this.materials)) m.dispose();
    this.rigKit.dispose();
  }
}

/** `onTop`: drawn over whatever is in front of it (the build screen's ghosts: GhostLook). */
function ghostMaterial(color: Color, onTop: boolean): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color, emissive: color.clone().multiplyScalar(0.35), roughness: 0.6, transparent: true, opacity: 0.5, depthWrite: false,
    depthTest: !onTop,
  });
}

/** Boxes or posts of one geometry, gathered per material into instanced meshes. */
class Instances {
  private readonly geometry: BufferGeometry;
  private readonly batches = new Map<Material, { matrices: Matrix4[]; tints: Color[] }>();
  private readonly q = new Quaternion();
  private static readonly Y = new Vector3(0, 1, 0);

  constructor(geometry: BufferGeometry) {
    this.geometry = geometry;
  }

  add(material: Material, at: Vector3, scale: Vector3, shade: number, yaw: number): void {
    let batch = this.batches.get(material);
    if (!batch) this.batches.set(material, (batch = { matrices: [], tints: [] }));
    batch.matrices.push(new Matrix4().compose(at, this.q.setFromAxisAngle(Instances.Y, yaw), scale));
    batch.tints.push(new Color(shade, shade, shade));
  }

  meshes(): InstancedMesh[] {
    return [...this.batches].map(([material, b]) => {
      const mesh = new InstancedMesh(this.geometry, material, b.matrices.length);
      b.matrices.forEach((m, k) => mesh.setMatrixAt(k, m));
      b.tints.forEach((t, k) => mesh.setColorAt(k, t));
      mesh.userData.own = true;
      mesh.computeBoundingSphere();
      return mesh;
    });
  }
}
