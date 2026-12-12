// What the water does to the raft. It lifts every part by the weight of the water the part pushes aside (only the
// share of it below the surface), presses the faces that meet it, rubs along the wet bottom and soaks up bobbing.
// All of it comes from the hull's real shape (raft/hull.ts) and the river field (flow, surface height and slope), so
// a raft rides as high, lists as far and drifts as fast as its pieces make it: a float under the deck holds it up, a
// plank above the water only weighs. The forces add up to one push and one twist on the body each tick, given to
// Rapier as forces rather than impulses: it spreads them over its solver's substeps exactly as it spreads gravity,
// so the two cancel within the step and the velocity it reports is the velocity the body moved at. (Impulses land
// all at the start while gravity is spread out, which leaves a floating body's reported vertical speed about
// 3/8 g·dt too low, and the damping would hold it up on that phantom speed.)
import { type Hull, SIDES } from '../raft/hull.ts';
import { CELL, HYDRO } from '../rules/raft.ts';
import { GRAVITY, WATER_DENSITY } from '../rules/world.ts';
import { emptySample, type RiverField } from '../river/field.ts';
import type { RigidBody } from './rapier.ts';

const sample = emptySample();
const force = { x: 0, y: 0, z: 0 };

export class HullWater {
  readonly hull: Hull;
  /** The river segment near the raft: a hint that keeps field queries local. */
  segment = -1;
  /** m³ of hull under water after the last tick. */
  submerged = 0;
  /** Per cell, from the last tick: the water's surface height, flow and slope at its centre. */
  readonly surface: Float64Array;
  private readonly flowX: Float64Array;
  private readonly flowZ: Float64Array;
  private readonly slopeX: Float64Array;
  private readonly slopeZ: Float64Array;
  /** Per cell: m³ under water, that volume times its height (for its middle), and m² of wet bottom. */
  readonly cellVolume: Float64Array;
  private readonly cellMoment: Float64Array;
  private readonly cellWet: Float64Array;
  private readonly partVolume: Float64Array;
  /** Per cell and axis: m² of the cell's submerged outline seen by water coming along that axis. */
  private readonly outline: Float64Array;
  // The force and the twist about the centre of mass, summed over the tick.
  private fx = 0;
  private fy = 0;
  private fz = 0;
  private tx = 0;
  private ty = 0;
  private tz = 0;

  constructor(hull: Hull) {
    this.hull = hull;
    const n = hull.cells.length;
    this.surface = new Float64Array(n);
    this.flowX = new Float64Array(n);
    this.flowZ = new Float64Array(n);
    this.slopeX = new Float64Array(n);
    this.slopeZ = new Float64Array(n);
    this.cellVolume = new Float64Array(n);
    this.cellMoment = new Float64Array(n);
    this.cellWet = new Float64Array(n);
    this.partVolume = new Float64Array(hull.parts.length);
    this.outline = new Float64Array(n * 2);
  }

  /** Reads the water under each cell. */
  sense(body: RigidBody, river: RiverField): void {
    const t = body.translation(), q = body.rotation();
    const r = matrix(q);
    const cells = this.hull.cells;
    for (let c = 0; c < cells.length; c++) {
      const x = t.x + r[0] * cells[c].x + r[2] * cells[c].z;
      const z = t.z + r[6] * cells[c].x + r[8] * cells[c].z;
      river.sample(x, z, sample, this.segment);
      this.segment = sample.segment;
      this.surface[c] = sample.surfaceY;
      this.flowX[c] = sample.flowX;
      this.flowZ[c] = sample.flowZ;
      this.slopeX[c] = sample.slopeX;
      this.slopeZ[c] = sample.slopeZ;
    }
  }

  /** Senses the water and sets the body's forces from it for the next step (replacing any set before). */
  apply(body: RigidBody, river: RiverField): void {
    this.sense(body, river);
    const { cells, columns, parts, neighbours, shadows } = this.hull;
    const t = body.translation(), q = body.rotation(), com = body.worldCom(), v = body.linvel(), w = body.angvel();
    const r = matrix(q);
    this.fx = this.fy = this.fz = this.tx = this.ty = this.tz = 0;
    this.cellVolume.fill(0);
    this.cellMoment.fill(0);
    this.cellWet.fill(0);
    this.partVolume.fill(0);
    const rhoG = WATER_DENSITY * GRAVITY;

    // Lift: each column by the weight of the water its submerged share displaces, pressing up through that share's
    // middle and tipped with the surface, which pushes a floating body downhill.
    let submerged = 0;
    for (let k = 0; k < columns.length; k++) {
      const col = columns[k];
      const c = col.cell;
      const height = col.top - col.bottom;
      const yb = t.y + r[3] * col.x + r[4] * col.bottom + r[5] * col.z;
      const yt = yb + r[4] * height;
      const lo = yb < yt ? yb : yt;
      const hi = yb < yt ? yt : yb;
      const s = this.surface[c];
      if (s <= lo) continue;
      const f = hi - lo > 1e-9 ? Math.min(1, (s - lo) / (hi - lo)) : 1;
      const volume = f * col.area * height;
      // The submerged share's middle, in the raft's frame: up from whichever end is lower.
      const y = yb <= yt ? col.bottom + (f * height) / 2 : col.top - (f * height) / 2;
      const lift = rhoG * volume;
      this.push(r, t, com, col.x, y, col.z, -this.slopeX[c] * lift, lift, -this.slopeZ[c] * lift);
      submerged += volume;
      this.cellVolume[c] += volume;
      this.cellMoment[c] += volume * y;
      this.partVolume[col.part] += volume;
      const wet = (f * height) / HYDRO.wetting;
      this.cellWet[c] += col.area * (wet < 1 ? wet : 1);
    }
    this.submerged = submerged;

    // Per cell: the outline it shows the water along each axis, then damping and skin friction at its wet middle.
    const footprint = CELL.size * CELL.size;
    for (let c = 0; c < cells.length; c++) {
      for (let axis = 0; axis < 2; axis++) {
        let area = 0;
        for (const group of shadows[c][axis]) {
          let biggest = 0;
          for (const p of group) {
            const a = this.partVolume[p] / (axis === 0 ? parts[p].extentX : parts[p].extentZ);
            if (a > biggest) biggest = a;
          }
          area += biggest;
        }
        this.outline[c * 2 + axis] = area;
      }
      const volume = this.cellVolume[c];
      if (volume <= 0) continue;
      const y = this.cellMoment[c] / volume;
      const wet = Math.min(footprint, this.cellWet[c]);
      const rel = this.relative(r, t, com, v, w, c, cells[c].x, y, cells[c].z);
      const rub = 0.5 * WATER_DENSITY * HYDRO.bottomFriction * wet * Math.sqrt(rel.x * rel.x + rel.z * rel.z);
      this.push(r, t, com, cells[c].x, y, cells[c].z, -rub * rel.x, -HYDRO.heaveDamping * wet * rel.y, -rub * rel.z);
    }

    // Form drag on every side that meets the water: the part of a cell's outline its neighbour does not cover, pushed
    // against by water it moves into and pulled back by the wake on the side it moves away from.
    const half = CELL.size / 2;
    for (let c = 0; c < cells.length; c++) {
      const volume = this.cellVolume[c];
      if (volume <= 0) continue;
      const y = this.cellMoment[c] / volume;
      for (let s = 0; s < 4; s++) {
        const side = SIDES[s];
        const n = neighbours[c][s];
        const area = this.outline[c * 2 + side.axis] - (n >= 0 ? this.outline[n * 2 + side.axis] : 0);
        if (area <= 0) continue;
        const x = cells[c].x + side.nx * half, z = cells[c].z + side.nz * half;
        const rel = this.relative(r, t, com, v, w, c, x, y, z);
        const nx = r[0] * side.nx + r[2] * side.nz;
        const ny = r[3] * side.nx + r[5] * side.nz;
        const nz = r[6] * side.nx + r[8] * side.nz;
        const into = nx * rel.x + ny * rel.y + nz * rel.z;
        const drag = 0.5 * WATER_DENSITY * (into > 0 ? HYDRO.frontDrag : HYDRO.backDrag) * area * Math.abs(into) * into;
        this.push(r, t, com, x, y, z, -drag * nx, -drag * ny, -drag * nz);
      }
    }

    body.resetForces(false);
    body.resetTorques(false);
    force.x = this.fx;
    force.y = this.fy;
    force.z = this.fz;
    body.addForce(force, true);
    force.x = this.tx;
    force.y = this.ty;
    force.z = this.tz;
    body.addTorque(force, true);
  }

  /**
   * The velocity of a point of the body (given in the raft's frame) relative to the water at cell `c`. The water
   * runs along its sloping surface, so it sinks a little as it goes, and a raft riding with it sinks as much.
   */
  private relative(r: number[], t: Vec, com: Vec, v: Vec, w: Vec, c: number, lx: number, ly: number, lz: number): Vec {
    const px = t.x + r[0] * lx + r[1] * ly + r[2] * lz - com.x;
    const py = t.y + r[3] * lx + r[4] * ly + r[5] * lz - com.y;
    const pz = t.z + r[6] * lx + r[7] * ly + r[8] * lz - com.z;
    const fx = this.flowX[c], fz = this.flowZ[c];
    relScratch.x = v.x + w.y * pz - w.z * py - fx;
    relScratch.y = v.y + w.z * px - w.x * pz - (fx * this.slopeX[c] + fz * this.slopeZ[c]);
    relScratch.z = v.z + w.x * py - w.y * px - fz;
    return relScratch;
  }

  /** Adds a force (world) acting at a point given in the raft's frame. */
  private push(r: number[], t: Vec, com: Vec, lx: number, ly: number, lz: number, fx: number, fy: number, fz: number): void {
    const px = t.x + r[0] * lx + r[1] * ly + r[2] * lz - com.x;
    const py = t.y + r[3] * lx + r[4] * ly + r[5] * lz - com.y;
    const pz = t.z + r[6] * lx + r[7] * ly + r[8] * lz - com.z;
    this.fx += fx;
    this.fy += fy;
    this.fz += fz;
    this.tx += py * fz - pz * fy;
    this.ty += pz * fx - px * fz;
    this.tz += px * fy - py * fx;
  }
}

interface Vec {
  x: number;
  y: number;
  z: number;
}

const relScratch = { x: 0, y: 0, z: 0 };

const m = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** The rotation matrix of a unit quaternion, row by row. */
export function matrix(q: { x: number; y: number; z: number; w: number }): number[] {
  const { x, y, z, w } = q;
  m[0] = 1 - 2 * (y * y + z * z);
  m[1] = 2 * (x * y - z * w);
  m[2] = 2 * (x * z + y * w);
  m[3] = 2 * (x * y + z * w);
  m[4] = 1 - 2 * (x * x + z * z);
  m[5] = 2 * (y * z - x * w);
  m[6] = 2 * (x * z - y * w);
  m[7] = 2 * (y * z + x * w);
  m[8] = 1 - 2 * (x * x + y * y);
  return m;
}

/**
 * kg the hull holds up when level with its deck's top at `deckY` and the surface at `surfaceY`: the same columns,
 * for placing a raft at rest.
 */
export function levelLift(hull: Hull, deckY: number, surfaceY: number): number {
  let volume = 0;
  for (const col of hull.columns) {
    const under = surfaceY - (deckY + col.bottom);
    if (under <= 0) continue;
    const height = col.top - col.bottom;
    volume += col.area * (under < height ? under : height);
  }
  return volume * WATER_DENSITY;
}

/** The height of the deck's top at which a level hull holds up `mass`: its rest draft. Overloaded, it is awash. */
export function restDeckY(hull: Hull, mass: number, surfaceY: number): number {
  let lo = surfaceY - 3, hi = surfaceY + 3;
  if (levelLift(hull, lo, surfaceY) < mass) return surfaceY;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (levelLift(hull, mid, surfaceY) > mass) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
