// The raft's rig drawn (src/sim/raft/rig.ts): each mast on its tabernacle, standing or lowered along the deck as the
// snapshot has it, with the yard across its head and the square sail hung from the yard, bellied by the wind past it
// (the snapshot's, in the raft's frame) and furled as the mast comes down, and a pennant at the masthead streaming
// downwind; a mast lost to a bridge topples astern and goes into the river. Each anchor lies by its coiled line on the
// deck, and once it is over the side its line runs from the coil over the raft's edge and down into the water toward
// where it lies. Made in code like the raft: plain wood, rope, canvas and iron. RaftView hosts it; BuildView borrows
// the looks for the ghost, the jetty's pile and the bear's paws.
import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, Group, type Material, MathUtils,
  Matrix4, Mesh, MeshStandardMaterial, Quaternion, SphereGeometry, TorusGeometry, Vector3,
} from 'three';
import { ANCHOR, MAST, SAIL } from '../sim/rules/rig.ts';
import type { Snapshot } from '../sim/sim.ts';

type Fittings = Snapshot['raft']['fittings'];
/** The station the bear works and where it stands to (the world), as its snapshot has it. */
export type StationAt = { name: string; x: number; z: number } | null;
/** The raft's deck in its own frame: the rope over the side leaves it at these edges. */
export interface DeckBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** m: the yard and the canvas hang this far forward of the spar's middle (rules/pieces.ts has it so). */
const FORE = MAST.half + MAST.yardRadius;
/** m: the canvas's half width, and its height from foot to head. */
const CANVAS_HALF = SAIL.area / (SAIL.head - SAIL.foot) / 2;
const CANVAS_HEIGHT = SAIL.head - SAIL.foot;
/** The canvas's grid: points across, and rows down at these shares of its height (close pairs make the band sharp). */
const SAIL_COLS = 10;
const SAIL_ROWS = [0, 0.13, 0.26, 0.38, 0.39, 0.59, 0.6, 0.73, 0.86, 1];
/** The post's red band across the canvas, as shares of its height. */
const BAND = [0.385, 0.595];
/** m: how deep the canvas bellies before a full wind, and how far a wind from ahead presses it back on the spar. */
const BELLY = 0.34;
const ABACK = 0.06;
/** m/s past the canvas that fills it. */
const FULL_WIND = 6;
/** m: where the lowered spar rests on its chock, along the deck from the step. */
const CHOCK_AT = 1.75;
/** m: a pennant's length and its width at the mast. */
const PENNANT = [0.55, 0.13] as const;
/** s a mast lost to a bridge takes to topple and go under. */
const FALL_TIME = 2.4;
/** m: where the anchor's line leaves its coil, in its cell (raft/rig.ts makes it fast at the cell's middle). */
const COIL_Z = 0.08;
const COIL_TOP = 0.09;

const Y_AXIS = new Vector3(0, 1, 0);

/** The rig's geometries and materials, shared by every mast and anchor drawn from them. */
export class RigKit {
  readonly geometries = {
    box: new BoxGeometry(1, 1, 1),
    spar: new CylinderGeometry(0.04, MAST.half, 1, 10),
    yard: new CylinderGeometry(MAST.yardRadius, MAST.yardRadius, 2 * MAST.yard, 8).rotateZ(Math.PI / 2),
    furl: new CylinderGeometry(1, 1, 2 * CANVAS_HALF * 0.94, 8).rotateZ(Math.PI / 2),
    pin: new CylinderGeometry(0.014, 0.014, 0.2, 6).rotateZ(Math.PI / 2),
    truck: new SphereGeometry(0.055, 8, 6),
    /** A rope 1 m long from its end at the origin up +y: placed and stretched between two points. */
    rope: new CylinderGeometry(0.011, 0.011, 1, 5).translate(0, 0.5, 0),
    /** The anchor's line, the same way: thicker, so it reads over the side from the camera. */
    line: new CylinderGeometry(0.017, 0.017, 1, 6).translate(0, 0.5, 0),
    coil: new TorusGeometry(0.1, 0.028, 6, 18).rotateX(Math.PI / 2),
    ring: new TorusGeometry(0.045, 0.011, 6, 14).rotateX(Math.PI / 2),
    stock: new CylinderGeometry(0.014, 0.014, 0.3, 6).rotateX(Math.PI / 2),
    bitt: new CylinderGeometry(0.035, 0.04, 0.24, 8),
    pennant: pennantGeometry(),
  };
  readonly materials = {
    pine: new MeshStandardMaterial({ color: new Color(0.52, 0.36, 0.2), roughness: 0.7 }),
    oak: new MeshStandardMaterial({ color: new Color(0.3, 0.2, 0.11), roughness: 0.8 }),
    iron: new MeshStandardMaterial({ color: new Color(0.1, 0.1, 0.11), roughness: 0.5, metalness: 0.6 }),
    // Pale hemp, so lines and coils read against the darker logs and planks.
    rope: new MeshStandardMaterial({ color: new Color(0.62, 0.5, 0.31), roughness: 0.95 }),
    canvas: new MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: DoubleSide }),
    furl: new MeshStandardMaterial({ color: new Color(0.8, 0.74, 0.6), roughness: 0.92 }),
    pennant: new MeshStandardMaterial({ color: new Color(0.75, 0.12, 0.07), roughness: 0.7, side: DoubleSide }),
  };

  dispose(): void {
    for (const g of Object.values(this.geometries)) g.dispose();
    for (const m of Object.values(this.materials)) m.dispose();
  }
}

/** A long thin triangle from the mast out along +x. */
function pennantGeometry(): BufferGeometry {
  const g = new BufferGeometry();
  const [length, width] = PENNANT;
  g.setAttribute('position', new BufferAttribute(new Float32Array([0, width / 2, 0, 0, -width / 2, 0, length, 0, 0]), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
  return g;
}

/** Places a rope (RigKit's) from a to b. */
function stretch(rope: Mesh, a: Vector3, b: Vector3, q: Quaternion, d: Vector3): void {
  d.subVectors(b, a);
  const length = d.length();
  rope.position.copy(a);
  rope.quaternion.copy(length > 1e-6 ? q.setFromUnitVectors(Y_AXIS, d.divideScalar(length)) : q.identity());
  rope.scale.set(1, Math.max(length, 1e-4), 1);
}

/**
 * A mast in its cell's frame (deck top at y = 0, the cell's middle at x = z = 0, the bow toward -z): the tabernacle,
 * and on the pivot at its pin the spar, the yard and the canvas, which turn down along the deck as it is struck.
 */
export class MastLook {
  readonly group = new Group();
  /** The side the bear works it from (raft/rig.ts): toward the raft's middle. */
  side = 1;
  private readonly pivot = new Group();
  private readonly canvas: Mesh<BufferGeometry, Material>;
  private readonly positions: Float32Array;
  private readonly furl: Mesh;
  private readonly pennant: Mesh;
  private readonly chock: Mesh;
  private readonly sheets: Mesh[] = [];
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly d = new Vector3();
  private readonly q = new Quaternion();

  /** `ghost`: one material for every part (the build ghost). */
  constructor(kit: RigKit, ghost: Material | null = null) {
    const g = kit.geometries, m = kit.materials;
    const part = (parent: Group, geometry: BufferGeometry, material: Material, x: number, y: number, z: number, scale?: Vector3) => {
      const mesh = new Mesh(geometry, ghost ?? material);
      mesh.position.set(x, y, z);
      if (scale) mesh.scale.copy(scale);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    // The tabernacle: two oak cheeks on a base, the spar's heel between them on an iron pin.
    part(this.group, g.box, m.oak, 0, 0.02, MAST.foot, new Vector3(0.3, 0.04, 0.3));
    for (const x of [-1, 1]) part(this.group, g.box, m.oak, x * (MAST.half + 0.02), 0.19, MAST.foot, new Vector3(0.035, 0.3, 0.17));
    part(this.group, g.pin, m.iron, 0, MAST.rest, MAST.foot);
    this.chock = part(this.group, g.box, m.oak, 0, (MAST.rest - MAST.half) / 2, MAST.foot, new Vector3(0.16, MAST.rest - MAST.half, 0.1));
    this.pivot.position.set(0, MAST.rest, MAST.foot);
    this.group.add(this.pivot);
    // The spar from its heel to the masthead, the yard across it and the truck on top.
    const spar = MAST.height - MAST.rest + 0.12;
    part(this.pivot, g.spar, m.pine, 0, spar / 2 - 0.12, 0, new Vector3(1, spar, 1));
    part(this.pivot, g.truck, m.oak, 0, MAST.height - MAST.rest + 0.02, 0);
    part(this.pivot, g.yard, m.pine, 0, MAST.yardAt - MAST.rest, -FORE);
    this.furl = part(this.pivot, g.furl, m.furl, 0, SAIL.head - MAST.rest - 0.07, -FORE, new Vector3(1, 0.06, 0.06));
    this.pennant = part(this.pivot, g.pennant, m.pennant, 0, MAST.height - MAST.rest - 0.08, 0);
    this.pennant.castShadow = false;
    // The canvas: a grid the wind bellies, cream with the post's red band across it.
    const rows = SAIL_ROWS.length, cols = SAIL_COLS + 1;
    this.positions = new Float32Array(rows * cols * 3);
    const colors = new Float32Array(rows * cols * 3);
    const cream = new Color(0.84, 0.78, 0.64), red = new Color(0.7, 0.15, 0.1);
    for (let r = 0; r < rows; r++) {
      const c = SAIL_ROWS[r] > BAND[0] && SAIL_ROWS[r] < BAND[1] ? red : cream;
      for (let k = 0; k < cols; k++) colors.set([c.r, c.g, c.b], (r * cols + k) * 3);
    }
    const index: number[] = [];
    for (let r = 0; r < rows - 1; r++) {
      for (let k = 0; k < cols - 1; k++) {
        const v = r * cols + k;
        index.push(v, v + cols, v + 1, v + 1, v + cols, v + cols + 1);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new BufferAttribute(colors, 3));
    geometry.setIndex(index);
    this.canvas = part(this.pivot, geometry, m.canvas, 0, 0, -FORE);
    // Its own geometry: whoever drops the look disposes it (BuildView.empty, RigView).
    this.canvas.userData.ownGeometry = true;
    this.canvas.frustumCulled = false;
    // The sheets from the canvas's lower corners down to the deck astern of the mast.
    for (let k = 0; k < 2; k++) {
      const sheet = part(this.group, g.rope, m.rope, 0, 0, 0);
      sheet.castShadow = false;
      this.sheets.push(sheet);
    }
    this.pose(1, -1, 0, 0, 0);
  }

  /**
   * `up`: 0 struck to 1 set; `lie`: the way it lowers along the deck (-1 toward the bow); `airX`, `airZ`: the wind
   * past the canvas in the raft's frame (m/s); `time`: s, for the canvas's flutter and the pennant's flap. A mast
   * `falling` (lost to a bridge) keeps its canvas spread and leaves its chock and sheets behind.
   */
  pose(up: number, lie: number, airX: number, airZ: number, time: number, falling = false): void {
    this.pivot.rotation.x = lie * (Math.PI / 2) * (1 - up);
    this.chock.position.z = MAST.foot + lie * CHOCK_AT;
    this.chock.visible = up < MAST.lowered && !falling;
    // The canvas comes down off the yard as the mast goes up, and is furled on it before the mast comes down.
    const unfurl = falling ? 1 : MathUtils.smoothstep(up, 0.6, 0.95);
    this.canvas.visible = unfurl > 0.03;
    this.furl.visible = unfurl < 0.97;
    const bundle = 0.035 + 0.04 * (1 - unfurl);
    this.furl.scale.set(1, bundle, bundle);
    this.furl.position.y = SAIL.head - MAST.rest - bundle;
    const wind = Math.hypot(airX, airZ);
    if (this.canvas.visible) this.shapeCanvas(unfurl, airX, airZ, wind, time);
    // The pennant streams downwind, flapping harder the more wind there is.
    this.pennant.visible = up > 0.9 && !falling;
    const flap = Math.min(1, wind / 4);
    this.pennant.rotation.set(Math.sin(time * 9.3) * 0.35 * flap, Math.atan2(-airZ, airX) + Math.sin(time * 6.1) * 0.12, -0.5 * (1 - flap));
    // The sheets hold the canvas's lower corners while it is set.
    const sheeted = up > 0.999 && unfurl > 0.99 && !falling;
    this.sheets.forEach((sheet, k) => {
      sheet.visible = sheeted;
      if (!sheeted) return;
      const x = (k === 0 ? -1 : 1) * CANVAS_HALF;
      this.a.set(x, SAIL.foot, MAST.foot - FORE);
      this.b.set(x * 0.8, 0.02, MAST.foot + 0.6);
      stretch(sheet, this.a, this.b, this.q, this.d);
    });
  }

  /**
   * Bellies the canvas: forward of the mast before a wind from astern, back on it before one from ahead, most where
   * the wind finds it squarest and toward the lee side of a wind across, held at its head by the yard and at its lower
   * corners by the sheets. With little wind it hangs and flutters.
   */
  private shapeCanvas(unfurl: number, airX: number, airZ: number, wind: number, time: number): void {
    const full = Math.pow(Math.min(1, Math.abs(airZ) / FULL_WIND), 0.7);
    const depth = Math.sign(airZ) * (airZ < 0 ? BELLY : ABACK) * full;
    const lee = wind > 0.5 ? MathUtils.clamp(airX / wind, -1, 1) * 0.5 : 0;
    const slack = 0.012 + 0.03 * (1 - full);
    const top = SAIL.head - MAST.rest, height = CANVAS_HEIGHT * unfurl, cols = SAIL_COLS + 1;
    for (let r = 0; r < SAIL_ROWS.length; r++) {
      const t = SAIL_ROWS[r];
      const hang = Math.sin(Math.PI * 0.8 * t);
      for (let k = 0; k < cols; k++) {
        const u = -1 + (2 * k) / SAIL_COLS;
        // The leeches billow too, less than the middle, down to the clews the sheets hold.
        const across = (1 - u * u * (0.55 + 0.45 * t * t)) * (1 + lee * u);
        const flutter = slack * Math.sin(7 * u + 11 * time + 3 * t) * Math.sin(Math.PI * t) * (1 - u * u);
        const v = (r * cols + k) * 3;
        this.positions[v] = u * CANVAS_HALF;
        this.positions[v + 1] = top - t * height;
        this.positions[v + 2] = (depth * across * hang + flutter) * unfurl;
      }
    }
    const geometry = this.canvas.geometry;
    geometry.attributes.position.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
  }

  /** Where the bear stands to work it, in the world (its group's matrix up to date). */
  stand(out: Vector3): Vector3 {
    this.group.updateWorldMatrix(true, false);
    return out.set(this.side * MAST.stand, 0, MAST.foot + MAST.stand).applyMatrix4(this.group.matrixWorld);
  }

  /** The bear's paws on the spar, on its side toward the bear, in the world. */
  grips(out: { L: Vector3; R: Vector3 }): void {
    this.pivot.updateWorldMatrix(true, false);
    // Toward the bear from the spar, and the bear's left as it faces the spar.
    const nx = this.side * Math.SQRT1_2, nz = Math.SQRT1_2;
    const lx = -Math.SQRT1_2, lz = this.side * Math.SQRT1_2;
    out.L.set(nx * 0.055 + lx * 0.075, 1.05 - MAST.rest, nz * 0.055 + lz * 0.075).applyMatrix4(this.pivot.matrixWorld);
    out.R.set(nx * 0.055 - lx * 0.075, 0.86 - MAST.rest, nz * 0.055 - lz * 0.075).applyMatrix4(this.pivot.matrixWorld);
  }

  dispose(): void {
    this.canvas.geometry.dispose();
  }
}

/**
 * An anchor in its cell's frame: its line coiled by a bitt, and the iron anchor lying astern of them while it is
 * aboard. Its line over the side is RigView's, in the raft's frame.
 */
export class AnchorLook {
  readonly group = new Group();
  private readonly iron = new Group();

  constructor(kit: RigKit, ghost: Material | null = null) {
    const g = kit.geometries, m = kit.materials;
    const part = (parent: Group, geometry: BufferGeometry, material: Material, x: number, y: number, z: number, scale?: Vector3, yaw = 0) => {
      const mesh = new Mesh(geometry, ghost ?? material);
      mesh.position.set(x, y, z);
      mesh.rotation.y = yaw;
      if (scale) mesh.scale.copy(scale);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    // The line, coiled in two turns, and the bitt it is made fast to.
    part(this.group, g.coil, m.rope, 0, 0.028, COIL_Z);
    part(this.group, g.coil, m.rope, 0, 0.074, COIL_Z, new Vector3(0.82, 1, 0.82));
    part(this.group, g.bitt, m.oak, 0.22, 0.12, COIL_Z - 0.04);
    // The anchor lying flat across the cell: its shank, the ring and the stock at one end, two arms with their flukes
    // at the crown.
    this.iron.position.set(0, 0, 0.33);
    part(this.iron, g.box, m.iron, 0, 0.02, 0, new Vector3(0.46, 0.035, 0.035));
    part(this.iron, g.ring, m.iron, -0.27, 0.012, 0);
    part(this.iron, g.stock, m.iron, -0.19, 0.045, 0);
    // Each arm reaches back from the crown toward the ring and out to its side, a fluke at its end.
    const crown = 0.23, spread = 0.75;
    for (const s of [-1, 1]) {
      const dx = -Math.cos(spread), dz = s * Math.sin(spread);
      part(this.iron, g.box, m.iron, crown + dx * 0.09, 0.02, dz * 0.09, new Vector3(0.18, 0.03, 0.03), s * spread);
      part(this.iron, g.box, m.iron, crown + dx * 0.18, 0.014, dz * 0.18, new Vector3(0.09, 0.012, 0.065), s * spread);
    }
    this.group.add(this.iron);
  }

  /** Aboard (true), or over the side. */
  pose(aboard: boolean): void {
    this.iron.visible = aboard;
  }

  /** Where the bear stands to work it, in the world (its group's matrix up to date). */
  stand(out: Vector3): Vector3 {
    this.group.updateWorldMatrix(true, false);
    return out.set(0, 0, -ANCHOR.stand).applyMatrix4(this.group.matrixWorld);
  }

  /** The bear's paws on the line, hauling it in front of itself at its waist, in the world. */
  grips(out: { L: Vector3; R: Vector3 }): void {
    this.group.updateWorldMatrix(true, false);
    // The bear faces astern (+z), so its left is +x.
    out.L.set(0.1, 0.62, -ANCHOR.stand + 0.3).applyMatrix4(this.group.matrixWorld);
    out.R.set(-0.1, 0.7, -ANCHOR.stand + 0.38).applyMatrix4(this.group.matrixWorld);
  }
}

interface Falling {
  look: MastLook;
  t: number;
  lie: number;
}

/** Every mast and anchor on the raft, posed between two ticks. */
export class RigView {
  /** In the raft's frame: RaftView adds it to its group. */
  readonly group = new Group();
  /** In the world: masts lost to a bridge, falling. RaftView adds it beside the loose pieces. */
  readonly world = new Group();
  private readonly kit = new RigKit();
  private readonly masts = new Map<string, MastLook>();
  private readonly anchors = new Map<string, { look: AnchorLook; ropes: [Mesh, Mesh] }>();
  private readonly falling: Falling[] = [];
  private lastTime = 0;
  private readonly inverse = new Matrix4();
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly e = new Vector3();
  private readonly d = new Vector3();
  private readonly q = new Quaternion();
  private readonly at = new Vector3();

  /**
   * Poses them `alpha` of the way from `prev` to `next` (the fittings, in the raft's frame) at `time` s; `raft` is the
   * raft's drawn world matrix, `deck` its outline.
   */
  update(prev: Fittings, next: Fittings, alpha: number, time: number, raft: Matrix4, deck: DeckBounds): void {
    const dt = MathUtils.clamp(time - this.lastTime, 0, 0.1);
    this.lastTime = time;
    const seen = new Set<string>();
    let inverted = false;
    for (const f of next) {
      if (f.kind !== 'mast' && f.kind !== 'anchor') continue;
      const key = `${f.kind},${f.x},${f.z}`;
      seen.add(key);
      const p = prev.find((g) => g.kind === f.kind && g.x === f.x && g.z === f.z) ?? f;
      if (f.kind === 'mast') {
        let look = this.masts.get(key);
        if (!look) {
          look = new MastLook(this.kit);
          look.group.position.set(f.x, f.y, f.z);
          this.group.add(look.group);
          this.masts.set(key, look);
        }
        look.side = f.x > 0 ? -1 : 1;
        const up = MathUtils.lerp(p.up ?? 1, f.up ?? 1, alpha);
        look.group.userData.up = up;
        look.group.userData.lie = f.lie ?? -1;
        look.pose(up, f.lie ?? -1, f.air?.[0] ?? 0, f.air?.[1] ?? 0, time);
        continue;
      }
      let anchor = this.anchors.get(key);
      if (!anchor) {
        const look = new AnchorLook(this.kit);
        look.group.position.set(f.x, f.y, f.z);
        const { line } = this.kit.geometries, { rope } = this.kit.materials;
        const ropes: [Mesh, Mesh] = [new Mesh(line, rope), new Mesh(line, rope)];
        for (const r of ropes) r.castShadow = true;
        this.group.add(look.group, ...ropes);
        this.anchors.set(key, (anchor = { look, ropes }));
      }
      const bed = f.bed ?? null;
      anchor.look.pose(bed === null);
      for (const r of anchor.ropes) r.visible = bed !== null;
      if (bed === null) continue;
      if (!inverted) {
        this.inverse.copy(raft).invert();
        inverted = true;
      }
      // From the coil over the deck's edge toward the anchor, and down into the water to it.
      this.a.set(f.x, COIL_TOP, f.z + COIL_Z);
      this.b.set(bed[0], bed[1], bed[2]).applyMatrix4(this.inverse);
      this.edge(this.a, this.b, deck, this.e);
      stretch(anchor.ropes[0], this.a, this.e, this.q, this.d);
      stretch(anchor.ropes[1], this.e, this.b, this.q, this.d);
    }
    for (const [key, look] of this.masts) {
      if (seen.has(key)) continue;
      this.masts.delete(key);
      this.group.remove(look.group);
      // A mast that goes while it stands was lost to a bridge: it falls astern into the river where it broke.
      if ((look.group.userData.up ?? 0) > 0.3) this.fall(look, raft);
      else look.dispose();
    }
    for (const [key, anchor] of this.anchors) {
      if (seen.has(key)) continue;
      this.anchors.delete(key);
      this.group.remove(anchor.look.group, ...anchor.ropes);
    }
    this.topple(dt);
  }

  /** The bear's paws on the station it works (the mast or the anchor nearest where it stands); false for any other. */
  grips(station: NonNullable<StationAt>, out: { L: Vector3; R: Vector3 }): boolean {
    let best = Infinity;
    let grip: (() => void) | null = null;
    if (station.name === 'mast') {
      for (const look of this.masts.values()) {
        const d = look.stand(this.at).setY(0).distanceToSquared(this.d.set(station.x, 0, station.z));
        if (d < best) {
          best = d;
          grip = () => look.grips(out);
        }
      }
    } else if (station.name === 'anchor') {
      for (const { look } of this.anchors.values()) {
        const d = look.stand(this.at).setY(0).distanceToSquared(this.d.set(station.x, 0, station.z));
        if (d < best) {
          best = d;
          grip = () => look.grips(out);
        }
      }
    }
    if (!grip) return false;
    grip();
    return true;
  }

  /** Where a line from `a` toward `b` leaves the deck (all in the raft's frame), a little out and down over the edge. */
  private edge(a: Vector3, b: Vector3, deck: DeckBounds, out: Vector3): Vector3 {
    let dx = b.x - a.x, dz = b.z - a.z;
    const flat = Math.hypot(dx, dz);
    // Just over the side and under the raft: the line goes straight down astern.
    if (flat < 0.05) {
      dx = 0;
      dz = 1;
    } else {
      dx /= flat;
      dz /= flat;
    }
    const tx = dx > 1e-6 ? (deck.maxX - a.x) / dx : dx < -1e-6 ? (deck.minX - a.x) / dx : Infinity;
    const tz = dz > 1e-6 ? (deck.maxZ - a.z) / dz : dz < -1e-6 ? (deck.minZ - a.z) / dz : Infinity;
    const t = Math.max(0, Math.min(tx, tz)) + 0.04;
    return out.set(a.x + dx * t, 0.02, a.z + dz * t);
  }

  /** Takes a lost mast into the world where it stands now, to fall. */
  private fall(look: MastLook, raft: Matrix4): void {
    look.group.updateMatrix();
    look.group.matrix.premultiply(raft).decompose(look.group.position, look.group.quaternion, look.group.scale);
    this.world.add(look.group);
    this.falling.push({ look, t: 0, lie: look.group.userData.lie ?? -1 });
  }

  /** The falling masts: broken off at the deck, they topple astern faster and faster and sink. */
  private topple(dt: number): void {
    for (let k = this.falling.length - 1; k >= 0; k--) {
      const f = this.falling[k];
      f.t += dt;
      const angle = Math.min(Math.PI / 2 + 0.25, 1.6 * f.t * f.t);
      // Astern: the bridge's deck caught its head as the raft went on under it.
      f.look.pose(1 - angle / (Math.PI / 2), 1, 0, 0, f.t, true);
      f.look.group.position.y -= dt * Math.max(0, f.t - 0.8) * 1.2;
      if (f.t >= FALL_TIME) {
        this.world.remove(f.look.group);
        f.look.dispose();
        this.falling.splice(k, 1);
      }
    }
  }

  dispose(): void {
    for (const look of this.masts.values()) look.dispose();
    for (const f of this.falling) f.look.dispose();
    this.masts.clear();
    this.anchors.clear();
    this.falling.length = 0;
    this.group.clear();
    this.world.clear();
    this.kit.dispose();
  }
}
