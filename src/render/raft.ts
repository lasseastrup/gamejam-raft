// The raft drawn from the same parts the sim floats (src/sim/rules/pieces.ts), so what holds it up is what you see:
// lashed logs (bound with iron bands in an iron-banded bundle), plank decks on light frames, sealed barrels under the
// planks, ballast crates on top, and the tiller: a post on the stern edge with the sweep oar pivoting on it, its blade
// in the water where the sim pushes it, and the cargo nets, a square of rope on their cells. Masts and anchors are
// render/rig.ts's. Worn cells look battered, and the pieces that break off float away as they looked on the raft.
import {
  BoxGeometry, type BufferGeometry, Color, CylinderGeometry, ExtrudeGeometry, Group, InstancedMesh, LatheGeometry,
  type Material, Matrix4, Mesh, MeshStandardMaterial, Path, Quaternion, Shape, TorusGeometry, Vector2, Vector3,
} from 'three';
import { Rng } from '../sim/core/rng.ts';
import { NET } from '../sim/rules/cargo.ts';
import { type BuildPiece, IRON_BANDS, PIECES, type PieceName } from '../sim/rules/pieces.ts';
import { BALLAST, CELL, TILLER } from '../sim/rules/raft.ts';
import type { Snapshot } from '../sim/sim.ts';
import { BuildView, type GhostLook } from './build.ts';
import { type DeckBounds, RigView, type StationAt } from './rig.ts';

type RaftSnapshot = Snapshot['raft'];
type TillerSnapshot = Snapshot['tiller'];
type LooseSnapshot = Snapshot['loose'];

/** A cell to draw: where it sits in its body's frame, its piece, and its HP as a share of the piece's. */
interface CellLook {
  i: number;
  j: number;
  x: number;
  z: number;
  kind: string;
  hp: number;
}

/** How battered a cell looks, from 0 (unhurt) to WORN_STAGES (about to give way), by its share of HP left. */
const WORN_STAGES = 3;
function wornStage(hp: number): number {
  return hp > 0.9 ? 0 : hp > 0.6 ? 1 : hp > 0.3 ? 2 : 3;
}
/** How much paler the most battered wood shows. */
const WORN_PALE = 0.3;
const X_AXIS = new Vector3(1, 0, 0);
const Y_AXIS = new Vector3(0, 1, 0);
const Z_AXIS = new Vector3(0, 0, 1);

/** m: the tiller's post, the oar's pivot on it, the shaft inboard of the pivot, and the blade's length. */
const POST_HEIGHT = 0.78;
const PIVOT_HEIGHT = 0.72;
const INBOARD = 0.95;
const BLADE_LENGTH = 0.9;
/** Where the bear's paws hold the shaft, as shares of its length inboard of the pivot (M2 fitted them on the rigged
 * bear standing at its grip). */
const GRIP_L = 0.98;
const GRIP_R = 0.74;
/** Sculling, the oar wags this far (rad) at full stick, this often (Hz). */
const SCULL_SWING = 0.22;
const SCULL_RATE = 1.3;

const PLANKS = 5;
/** A net's ropes: this many across each way, over this share of its cell. */
const NET_ROPES = 7;
const NET_SPAN = 0.9;
/** Where a barrel's three hoops sit along it, as a share of its half length. */
const HOOPS = [-0.72, 0, 0.72];
/** m: where an iron-banded bundle's bands sit along it (clear of the beams across its top). */
const BANDS = Array.from({ length: IRON_BANDS.count }, (_, k) => (k - (IRON_BANDS.count - 1) / 2) * 0.42);
/** How much less a worn iron-banded bundle's logs spread than a lashed one's: the bands hold them. */
const BANDED_SPREAD = 0.3;

/** A barrel's outline: narrower at the heads than across its belly, and closed by them (they show on the jetty's pile). */
function barrelGeometry(radius: number, halfLength: number): LatheGeometry {
  const points: Vector2[] = [new Vector2(0, -halfLength)];
  const steps = 10;
  for (let k = 0; k <= steps; k++) {
    const t = -1 + (2 * k) / steps;
    points.push(new Vector2(barrelRadius(radius, t), t * halfLength));
  }
  points.push(new Vector2(0, halfLength));
  // Lathe turns about y; lay it along x.
  return new LatheGeometry(points, 18).rotateZ(-Math.PI / 2);
}

function barrelRadius(radius: number, t: number): number {
  return radius * (0.88 + 0.12 * (1 - t * t));
}

/**
 * An iron band round the three logs of a banded bundle, in the cell's frame about the logs' axis height: a stadium
 * hugging the outer two and lying on the middle one, IRON_BANDS.width wide along them.
 */
function bandGeometry(radius: number): ExtrudeGeometry {
  const half = 2 * radius;
  const stadium = <T extends Path>(r: number, path: T): T => {
    path.absarc(half, 0, r, -Math.PI / 2, Math.PI / 2, false);
    path.absarc(-half, 0, r, Math.PI / 2, (3 * Math.PI) / 2, false);
    return path;
  };
  const shape = stadium(radius + 0.004 + IRON_BANDS.thickness, new Shape());
  shape.holes.push(stadium(radius + 0.004, new Path()));
  return new ExtrudeGeometry(shape, { depth: IRON_BANDS.width, bevelEnabled: false, curveSegments: 10 })
    .translate(0, 0, -IRON_BANDS.width / 2);
}

function cylinderOf(piece: PieceName, part: number): { radius: number; halfLength: number } {
  const shape = PIECES[piece].parts[part].shape;
  if (shape.kind !== 'cylinder') throw new Error(`${piece} part ${part} is not a cylinder`);
  return shape;
}

interface Batch {
  geometry: BufferGeometry;
  material: Material;
  matrices: Matrix4[];
  tints: Color[];
}

const LOG = cylinderOf('log', 0);
const BARREL = cylinderOf('barrel', 1);

export class RaftView {
  readonly group = new Group();
  /** The loose pieces, each placed in the world: add this to the scene beside `group`. */
  readonly loose = new Group();
  private key = '';
  private meshes: InstancedMesh[] = [];
  private readonly drifting = new Map<number, { group: Group; meshes: InstancedMesh[] }>();
  private readonly spin = new Quaternion();
  private readonly geometries = {
    log: new CylinderGeometry(LOG.radius, LOG.radius * 0.94, 2 * LOG.halfLength + 0.04, 12).rotateX(Math.PI / 2),
    beam: new BoxGeometry(1.02, 0.07, 0.13),
    plank: new BoxGeometry(1 / PLANKS - 0.012, 0.04, 1.0),
    joist: new BoxGeometry(1.0, 0.022, 0.08),
    barrel: barrelGeometry(BARREL.radius, BARREL.halfLength),
    hoop: new TorusGeometry(1, 0.016, 6, 24).rotateY(Math.PI / 2),
    crate: new BoxGeometry(BALLAST.size, BALLAST.size, BALLAST.size),
    post: new CylinderGeometry(0.045, 0.06, POST_HEIGHT, 8),
    shaft: new CylinderGeometry(0.042, 0.05, 1, 8).rotateX(Math.PI / 2),
    blade: new BoxGeometry(0.035, TILLER.bladeArea / BLADE_LENGTH, BLADE_LENGTH),
    cord: new BoxGeometry(1, 0.014, 0.014),
    band: bandGeometry(LOG.radius),
  };
  private readonly materials = {
    log: new MeshStandardMaterial({ color: new Color(0.3, 0.19, 0.1), roughness: 0.82 }),
    beam: new MeshStandardMaterial({ color: new Color(0.38, 0.26, 0.15), roughness: 0.75 }),
    plank: new MeshStandardMaterial({ color: new Color(0.34, 0.22, 0.12), roughness: 0.75 }),
    joist: new MeshStandardMaterial({ color: new Color(0.24, 0.16, 0.09), roughness: 0.8 }),
    barrel: new MeshStandardMaterial({ color: new Color(0.36, 0.2, 0.1), roughness: 0.6 }),
    hoop: new MeshStandardMaterial({ color: new Color(0.07, 0.07, 0.07), roughness: 0.45, metalness: 0.7 }),
    crate: new MeshStandardMaterial({ color: new Color(0.33, 0.31, 0.29), roughness: 0.92 }),
    oar: new MeshStandardMaterial({ color: new Color(0.4, 0.25, 0.12), roughness: 0.72 }),
    cord: new MeshStandardMaterial({ color: new Color(0.42, 0.33, 0.2), roughness: 0.95 }),
    // Wrought iron gone dark and a little rusty, so it reads against the wet logs.
    band: new MeshStandardMaterial({ color: new Color(0.2, 0.13, 0.09), roughness: 0.55, metalness: 0.5 }),
  };
  /** The tiller: the post on the stern edge, and the oar on its pivot (the oar's +z runs down to the blade). */
  private readonly tiller = new Group();
  private readonly oar = new Group();
  private readonly oarLength: number;
  private readonly oarPitch: number;
  /** The ghost of the piece the bear holds, the lanterns and bumpers, and the slipway (render/build.ts). */
  private readonly extras = new BuildView((cells) => this.build(cells, []));
  /** The masts and anchors (render/rig.ts). */
  private readonly rig = new RigView();
  /** The station the bear works, for its paws (grips). */
  private station: StationAt = null;
  /** The deck's outline in the raft's frame, for an anchor's line over the side. */
  private readonly deck: DeckBounds = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };

  constructor() {
    const drop = PIVOT_HEIGHT + TILLER.depth;
    this.oarLength = Math.sqrt(drop * drop + TILLER.reach * TILLER.reach);
    this.oarPitch = Math.atan2(drop, TILLER.reach);
    const post = new Mesh(this.geometries.post, this.materials.beam);
    post.position.set(0, POST_HEIGHT / 2, -0.06);
    const shaft = new Mesh(this.geometries.shaft, this.materials.oar);
    const shaftLength = INBOARD + this.oarLength - BLADE_LENGTH / 2;
    shaft.scale.set(1, 1, shaftLength);
    shaft.position.z = -INBOARD + shaftLength / 2;
    const blade = new Mesh(this.geometries.blade, this.materials.oar);
    blade.position.z = this.oarLength;
    this.oar.position.y = PIVOT_HEIGHT;
    this.oar.rotation.order = 'YXZ';
    this.oar.add(shaft, blade);
    this.tiller.add(post, this.oar);
    for (const m of [post, shaft, blade]) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
    this.group.add(this.tiller, this.extras.onRaft, this.rig.group);
    this.loose.add(this.extras.world, this.rig.world);
  }

  /** The lanterns' glass, which glows while they are lit (render/lanterns.ts). */
  get lanternGlass(): Material {
    return this.extras.glass;
  }

  /**
   * Poses the masts and anchors between two ticks (after the group has its matrix for the frame), and notes the
   * station the bear works, for its paws.
   */
  setRig(prev: RaftSnapshot['fittings'], next: RaftSnapshot['fittings'], alpha: number, time: number, station: StationAt): void {
    this.station = station;
    this.rig.update(prev, next, alpha, time, this.group.matrixWorld, this.deck);
  }

  /** Places the tiller between two ticks: its post, the oar's swing, and a wag while the bear sculls. */
  setTiller(a: TillerSnapshot, b: TillerSnapshot, alpha: number, time: number): void {
    this.tiller.position.set(b.x, 0, b.z);
    const scull = Math.abs(a.scull + (b.scull - a.scull) * alpha);
    const swing = a.swing + (b.swing - a.swing) * alpha + scull * SCULL_SWING * Math.sin(2 * Math.PI * SCULL_RATE * time);
    this.oar.rotation.set(this.oarPitch, swing, 0);
  }

  /**
   * Where the bear's paws hold the station it works, in the world (BearView.gripsAt): the drawn oar's two grips, or
   * the mast's spar or the anchor's line.
   */
  grips(out: { L: Vector3; R: Vector3 }): boolean {
    if (this.station && this.station.name !== 'tiller') return this.rig.grips(this.station, out);
    this.oar.updateWorldMatrix(true, false);
    out.L.set(0, 0, -INBOARD * GRIP_L).applyMatrix4(this.oar.matrixWorld);
    out.R.set(0, 0, -INBOARD * GRIP_R).applyMatrix4(this.oar.matrixWorld);
    return true;
  }

  /** The piece in the bear's paws (null: none), where BearView.carryPlace puts it (render/build.ts draws it). */
  setCarried(piece: string | null, hp: number, at: Vector3, q: Quaternion): void {
    this.extras.setCarried(piece as BuildPiece | null, hp, at, q);
  }

  /** Where the oar's blade is in the world (after the raft's group has its matrix for the frame), for the wakes. */
  bladeWorld(out: Vector3): Vector3 {
    this.oar.updateWorldMatrix(true, false);
    return out.set(0, 0, this.oarLength).applyMatrix4(this.oar.matrixWorld);
  }

  /**
   * Rebuilds the meshes when the raft's pieces change, or a cell looks more battered; with the rest of the snapshot, it
   * also draws what building shows (render/build.ts), the ghost as `ghostLook` says.
   */
  setRaft(raft: RaftSnapshot, world?: Pick<Snapshot, 'ghost' | 'slipway' | 'blocks'>, ghostLook: GhostLook = 'paws'): void {
    this.extras.set(raft.fittings, world?.ghost ?? null, world?.slipway ?? null, world?.blocks, ghostLook);
    const key = raft.cells.map((c) => `${c.i},${c.j},${c.kind},${wornStage(c.hp)}`).join(';') + '|' +
      raft.ballast.map((b) => `${b.x},${b.z},${b.kg}`).join(';') + '|' + raft.nets.map((n) => `${n.x},${n.z}`).join(';');
    if (key === this.key) return;
    this.key = key;
    this.clear();
    const half = CELL.size / 2;
    this.deck.minX = Math.min(...raft.cells.map((c) => c.x)) - half;
    this.deck.maxX = Math.max(...raft.cells.map((c) => c.x)) + half;
    this.deck.minZ = Math.min(...raft.cells.map((c) => c.z)) - half;
    this.deck.maxZ = Math.max(...raft.cells.map((c) => c.z)) + half;
    this.meshes = this.build(raft.cells, raft.ballast, raft.nets);
    for (const mesh of this.meshes) this.group.add(mesh);
  }

  /** Places the loose pieces between two ticks: each is built the first time it shows, and let go once it is gone. */
  setLoose(prev: LooseSnapshot, next: LooseSnapshot, alpha: number): void {
    const seen = new Set<number>();
    for (const b of next) {
      seen.add(b.id);
      let piece = this.drifting.get(b.id);
      if (!piece) {
        const group = new Group();
        const meshes = this.build(b.cells, []);
        for (const mesh of meshes) group.add(mesh);
        this.loose.add(group);
        this.drifting.set(b.id, (piece = { group, meshes }));
      }
      const a = prev.find((p) => p.id === b.id) ?? b;
      piece.group.position.set(a.p[0] + (b.p[0] - a.p[0]) * alpha, a.p[1] + (b.p[1] - a.p[1]) * alpha, a.p[2] + (b.p[2] - a.p[2]) * alpha);
      piece.group.quaternion.fromArray(a.q).slerp(this.spin.fromArray(b.q), alpha);
    }
    for (const [id, piece] of this.drifting) {
      if (seen.has(id)) continue;
      this.loose.remove(piece.group);
      for (const mesh of piece.meshes) mesh.dispose();
      this.drifting.delete(id);
    }
  }

  /**
   * The instanced meshes for these cells, crates and nets: every part of every piece, one mesh per kind of part. Each cell
   * draws from its own random numbers, so it looks the same whatever else is on the raft and once it floats off;
   * the wear draws from others, so an unhurt cell looks as it always did. A worn cell's lashings work loose: its logs
   * spread, slew and dip (less in an iron-banded bundle, whose bands hold them), its planks lift and skew, a battered
   * one loses a plank or a beam, and the splintered wood shows paler.
   */
  private build(cells: readonly CellLook[], ballast: readonly { x: number; z: number; kg: number }[],
    nets: readonly { x: number; z: number }[] = []): InstancedMesh[] {
    const batches = new Map<string, Batch>();
    type Name = 'log' | 'beam' | 'plank' | 'joist' | 'barrel' | 'hoop' | 'crate' | 'cord' | 'band';
    let rng = new Rng(1, 'render:raft');
    const add = (name: Name, at: Vector3, q: Quaternion, scale: Vector3, shade: number, pale = 0, skip = false) => {
      const g = rng.range(0.96, 1.03), b = rng.range(0.92, 1.02);
      if (skip) return;
      let batch = batches.get(name);
      if (!batch) batches.set(name, (batch = { geometry: this.geometries[name], material: this.materials[name], matrices: [], tints: [] }));
      batch.matrices.push(new Matrix4().compose(at, q, scale));
      // Fresh splinters are pale and yellow.
      batch.tints.push(new Color().setRGB(shade * (1 + pale), shade * g * (1 + pale), shade * b * (1 + 0.4 * pale)));
    };
    const one = new Vector3(1, 1, 1);
    const level = new Quaternion();
    const turn = (axis: Vector3, angle: number) => new Quaternion().setFromAxisAngle(axis, angle);
    for (const c of cells) {
      const seed = c.i * 97 + c.j * 13 + 1;
      rng = new Rng(seed, 'render:raft');
      const wear = new Rng(seed, 'render:wear');
      const stage = wornStage(c.hp);
      const w = stage / WORN_STAGES;
      const pale = WORN_PALE * w;
      for (const part of PIECES[c.kind as PieceName].parts) {
        const x = c.x + part.x, y = part.y, z = c.z + part.z;
        if (part.name === 'log') {
          const roll = turn(Z_AXIS, rng.range(0, Math.PI * 2));
          const at = new Vector3(x, y + rng.range(-0.012, 0.012), z + rng.range(-0.03, 0.03));
          const shade = rng.range(0.85, 1.12);
          at.x += Math.sign(part.x) * 0.05 * w * (c.kind === 'iron' ? BANDED_SPREAD : 1);
          at.z += wear.range(-0.1, 0.1) * w;
          const q = turn(Y_AXIS, wear.range(-0.09, 0.09) * w).multiply(turn(X_AXIS, wear.range(-0.08, 0.08) * w)).multiply(roll);
          add('log', at, q, one, shade, pale);
        } else if (part.name === 'boards') {
          const missing = stage === WORN_STAGES ? wear.int(0, PLANKS) : -1;
          for (let k = 0; k < PLANKS; k++) {
            const px = x - 0.5 + (k + 0.5) / PLANKS;
            const at = new Vector3(px, -0.02 + rng.range(-0.004, 0.004), z + rng.range(-0.015, 0.015));
            const shade = rng.range(0.82, 1.15);
            at.y += wear.range(0, 0.03) * w;
            at.z += wear.range(-0.06, 0.06) * w;
            add('plank', at, turn(Z_AXIS, wear.range(-0.1, 0.1) * w), one, shade, pale, k === missing);
          }
          for (const dz of [-0.36, 0.36]) add('joist', new Vector3(x, -0.049, z + dz), level, one, rng.range(0.9, 1.1));
        } else if (part.name === 'barrel' && part.shape.kind === 'cylinder') {
          add('barrel', new Vector3(x, y, z), level, one, rng.range(0.9, 1.1));
          for (const t of HOOPS) {
            const r = barrelRadius(part.shape.radius, t) + 0.006;
            add('hoop', new Vector3(x + t * part.shape.halfLength, y, z), level, new Vector3(r, r, r), 1);
          }
        }
      }
      if (c.kind === 'iron') {
        for (const dz of BANDS) add('band', new Vector3(c.x, -LOG.radius, c.z + dz), level, one, rng.range(0.9, 1.1));
      }
      if (c.kind === 'log' || c.kind === 'iron') {
        const missing = stage === WORN_STAGES ? wear.int(0, 2) : -1;
        [-0.3, 0.3].forEach((dz, k) => {
          const shade = rng.range(0.9, 1.1);
          const at = new Vector3(c.x, 0.035, c.z + dz + wear.range(-0.1, 0.1) * w);
          add('beam', at, turn(Y_AXIS, wear.range(-0.2, 0.2) * w), one, shade, pale, k === missing);
        });
      }
    }
    rng = new Rng(1, 'render:crates');
    for (const b of ballast) add('crate', new Vector3(b.x, BALLAST.size / 2, b.z), level, one, rng.range(0.9, 1.1));
    // Each net a square of ropes lying on its mat, the packages under it drawn with its cords over them.
    const span = NET_SPAN * CELL.size, across = turn(Y_AXIS, Math.PI / 2);
    for (const n of nets) {
      for (let k = 0; k < NET_ROPES; k++) {
        const f = -span / 2 + (k * span) / (NET_ROPES - 1);
        const edge = k === 0 || k === NET_ROPES - 1 ? 1.6 : 1;
        const shade = rng.range(0.9, 1.1);
        add('cord', new Vector3(n.x, NET.thickness - 0.007, n.z + f), level, new Vector3(span, edge, edge), shade);
        add('cord', new Vector3(n.x + f, NET.thickness - 0.005, n.z), across, new Vector3(span, edge, edge), shade);
      }
    }
    const meshes: InstancedMesh[] = [];
    for (const b of batches.values()) {
      const mesh = new InstancedMesh(b.geometry, b.material, b.matrices.length);
      b.matrices.forEach((m, k) => mesh.setMatrixAt(k, m));
      b.tints.forEach((t, k) => mesh.setColorAt(k, t));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      meshes.push(mesh);
    }
    return meshes;
  }

  private clear(): void {
    for (const mesh of this.meshes) {
      this.group.remove(mesh);
      mesh.dispose();
    }
    this.meshes = [];
  }

  dispose(): void {
    this.clear();
    this.setLoose([], [], 0);
    this.extras.dispose();
    this.rig.dispose();
    for (const g of Object.values(this.geometries)) g.dispose();
    for (const m of Object.values(this.materials)) m.dispose();
  }
}
