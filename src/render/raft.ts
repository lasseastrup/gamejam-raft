// The raft drawn from the same parts the sim floats (src/sim/rules/pieces.ts), so what holds it up is what you see:
// lashed logs, plank decks on light frames, sealed barrels under the planks, ballast crates on top, and the tiller:
// a post on the stern edge with the sweep oar pivoting on it, its blade in the water where the sim pushes it.
import {
  BoxGeometry, type BufferGeometry, Color, CylinderGeometry, Group, InstancedMesh, LatheGeometry, type Material,
  Matrix4, Mesh, MeshStandardMaterial, Quaternion, TorusGeometry, Vector2, Vector3,
} from 'three';
import { Rng } from '../sim/core/rng.ts';
import { PIECES, type PieceName } from '../sim/rules/pieces.ts';
import { BALLAST, TILLER } from '../sim/rules/raft.ts';
import type { Snapshot } from '../sim/sim.ts';

type RaftSnapshot = Snapshot['raft'];
type TillerSnapshot = Snapshot['tiller'];

/** m: the tiller's post, the oar's pivot on it, the shaft inboard of the pivot, and the blade's length. */
const POST_HEIGHT = 0.78;
const PIVOT_HEIGHT = 0.72;
const INBOARD = 0.95;
const BLADE_LENGTH = 0.9;
/** Sculling, the oar wags this far (rad) at full stick, this often (Hz). */
const SCULL_SWING = 0.22;
const SCULL_RATE = 1.3;

const PLANKS = 5;
/** Where a barrel's three hoops sit along it, as a share of its half length. */
const HOOPS = [-0.72, 0, 0.72];

/** A barrel's outline: narrower at the heads than across its belly. */
function barrelGeometry(radius: number, halfLength: number): LatheGeometry {
  const points: Vector2[] = [];
  const steps = 10;
  for (let k = 0; k <= steps; k++) {
    const t = -1 + (2 * k) / steps;
    points.push(new Vector2(barrelRadius(radius, t), t * halfLength));
  }
  // Lathe turns about y; lay it along x.
  return new LatheGeometry(points, 18).rotateZ(-Math.PI / 2);
}

function barrelRadius(radius: number, t: number): number {
  return radius * (0.88 + 0.12 * (1 - t * t));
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
  private key = '';
  private meshes: InstancedMesh[] = [];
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
  };
  /** The tiller: the post on the stern edge, and the oar on its pivot (the oar's +z runs down to the blade). */
  private readonly tiller = new Group();
  private readonly oar = new Group();
  private readonly oarLength: number;
  private readonly oarPitch: number;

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
    this.group.add(this.tiller);
  }

  /** Places the tiller between two ticks: its post, the oar's swing, and a wag while the bear sculls. */
  setTiller(a: TillerSnapshot, b: TillerSnapshot, alpha: number, time: number): void {
    this.tiller.position.set(b.x, 0, b.z);
    const scull = Math.abs(a.scull + (b.scull - a.scull) * alpha);
    const swing = a.swing + (b.swing - a.swing) * alpha + scull * SCULL_SWING * Math.sin(2 * Math.PI * SCULL_RATE * time);
    this.oar.rotation.set(this.oarPitch, swing, 0);
  }

  /** Rebuilds the meshes when the raft's pieces change. */
  setRaft(raft: RaftSnapshot): void {
    const key = raft.cells.map((c) => `${c.i},${c.j},${c.kind}`).join(';') + '|' +
      raft.ballast.map((b) => `${b.x},${b.z},${b.kg}`).join(';');
    if (key === this.key) return;
    this.key = key;
    this.clear();
    const rng = new Rng(raft.cells.length, 'render:raft');
    const batches = new Map<string, Batch>();
    type Name = 'log' | 'beam' | 'plank' | 'joist' | 'barrel' | 'hoop' | 'crate';
    const add = (name: Name, at: Vector3, q: Quaternion, scale: Vector3, shade: number) => {
      let b = batches.get(name);
      if (!b) batches.set(name, (b = { geometry: this.geometries[name], material: this.materials[name], matrices: [], tints: [] }));
      b.matrices.push(new Matrix4().compose(at, q, scale));
      b.tints.push(new Color().setRGB(shade, shade * rng.range(0.96, 1.03), shade * rng.range(0.92, 1.02)));
    };
    const one = new Vector3(1, 1, 1);
    const level = new Quaternion();
    const zAxis = new Vector3(0, 0, 1);
    for (const c of raft.cells) {
      for (const part of PIECES[c.kind as PieceName].parts) {
        const x = c.x + part.x, y = part.y, z = c.z + part.z;
        if (part.name === 'log') {
          const roll = new Quaternion().setFromAxisAngle(zAxis, rng.range(0, Math.PI * 2));
          add('log', new Vector3(x, y + rng.range(-0.012, 0.012), z + rng.range(-0.03, 0.03)), roll, one, rng.range(0.85, 1.12));
        } else if (part.name === 'boards') {
          for (let k = 0; k < PLANKS; k++) {
            const px = x - 0.5 + (k + 0.5) / PLANKS;
            add('plank', new Vector3(px, -0.02 + rng.range(-0.004, 0.004), z + rng.range(-0.015, 0.015)), level, one, rng.range(0.82, 1.15));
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
      if (c.kind === 'log') {
        for (const dz of [-0.3, 0.3]) add('beam', new Vector3(c.x, 0.035, c.z + dz), level, one, rng.range(0.9, 1.1));
      }
    }
    for (const b of raft.ballast) add('crate', new Vector3(b.x, BALLAST.size / 2, b.z), level, one, rng.range(0.9, 1.1));
    for (const b of batches.values()) {
      const mesh = new InstancedMesh(b.geometry, b.material, b.matrices.length);
      b.matrices.forEach((m, k) => mesh.setMatrixAt(k, m));
      b.tints.forEach((t, k) => mesh.setColorAt(k, t));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      this.group.add(mesh);
      this.meshes.push(mesh);
    }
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
    for (const g of Object.values(this.geometries)) g.dispose();
    for (const m of Object.values(this.materials)) m.dispose();
  }
}
