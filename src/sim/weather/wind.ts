// The wind's push on what stands above the water (docs/ARCHITECTURE.md §4): the sides of a hull's cells above the
// surface, what stands on its deck (packages, the bear) and sails (raft/rig.ts). Each takes the air's
// pressure on the air's speed past it, as the water's form drag does below (physics/water.ts): a tailwind carries a
// raft along faster than the current, a headwind holds it back, and the push goes in where it acts, so a raft with
// its cargo stacked at one end turns in the wind. Like the water's forces these are forces, not impulses.
import type { Package } from '../cargo/cargo.ts';
import type { RigidBody } from '../physics/rapier.ts';
import { type HullWater, matrix } from '../physics/water.ts';
import { type Hull, SIDES } from '../raft/hull.ts';
import { CELL } from '../rules/raft.ts';
import { AIR, BEAR_WINDAGE } from '../rules/weather.ts';

/**
 * Something on a deck that stands in the wind: its middle in the body's frame and the m² it shows the wind, which
 * pushes on it with AIR.drag. A sail is one too (raft/rig.ts), with its own drag coefficient and a face: a flat sheet
 * shows the wind only the share of its area that stands square to the wind past it (a sail's lift, should it need
 * it, would add here).
 */
export interface AirLoad {
  x: number;
  y: number;
  z: number;
  area: number;
  /** Its drag coefficient, if not AIR.drag. */
  drag?: number;
  /** A flat sheet's normal in the body's frame (level, unit length). */
  face?: { x: number; z: number };
}

/** The wind, m/s in the world. */
export interface Wind {
  x: number;
  z: number;
}

/** Per hull: each cell's top and bottom (the raft's frame), from its columns. */
const spans = new WeakMap<Hull, Float64Array>();

function spanOf(hull: Hull): Float64Array {
  let span = spans.get(hull);
  if (span) return span;
  span = new Float64Array(hull.cells.length * 2);
  for (let c = 0; c < hull.cells.length; c++) {
    span[c * 2] = -Infinity;
    span[c * 2 + 1] = Infinity;
  }
  for (const col of hull.columns) {
    const c = col.cell;
    if (col.top > span[c * 2]) span[c * 2] = col.top;
    if (col.bottom < span[c * 2 + 1]) span[c * 2 + 1] = col.bottom;
  }
  spans.set(hull, span);
  return span;
}

const force = { x: 0, y: 0, z: 0 };

/** Sums the wind's push on one body and hands it to Rapier, after the water's forces (which reset the body's). */
export class Windage {
  private fx = 0;
  private fz = 0;
  private tx = 0;
  private ty = 0;
  private tz = 0;

  /**
   * Adds the wind's push on `body`: on its hull's sides above the water, read from `water`'s last sense (so call it
   * after water.apply), and on `loads`.
   */
  apply(body: RigidBody, water: HullWater, wind: Readonly<Wind>, loads: readonly AirLoad[]): void {
    const hull = water.hull;
    const span = spanOf(hull);
    const t = body.translation(), q = body.rotation(), com = body.worldCom(), v = body.linvel(), w = body.angvel();
    const r = matrix(q);
    this.fx = this.fz = this.tx = this.ty = this.tz = 0;
    const half = CELL.size / 2;
    const k = 0.5 * AIR.density;
    const cells = hull.cells;
    for (let c = 0; c < cells.length; c++) {
      const top = span[c * 2], bottom = span[c * 2 + 1];
      // How much of the cell stands out of the water at its middle.
      const yTop = t.y + r[3] * cells[c].x + r[4] * top + r[5] * cells[c].z;
      let height = yTop - water.surface[c];
      if (height <= 0) continue;
      if (height > top - bottom) height = top - bottom;
      const y = top - height / 2;
      for (let s = 0; s < 4; s++) {
        if (hull.neighbours[c][s] >= 0) continue;
        const side = SIDES[s];
        const x = cells[c].x + side.nx * half, z = cells[c].z + side.nz * half;
        const p = this.point(r, t, com, x, y, z);
        const rx = v.x + w.y * p.z - w.z * p.y - wind.x;
        const rz = v.z + w.x * p.y - w.y * p.x - wind.z;
        const nx = r[0] * side.nx + r[2] * side.nz;
        const nz = r[6] * side.nx + r[8] * side.nz;
        const into = nx * rx + nz * rz;
        const drag = k * (into > 0 ? AIR.front : AIR.back) * CELL.size * height * Math.abs(into) * into;
        this.add(p, -drag * nx, -drag * nz);
      }
    }
    for (const l of loads) {
      const p = this.point(r, t, com, l.x, l.y, l.z);
      const rx = v.x + w.y * p.z - w.z * p.y - wind.x;
      const rz = v.z + w.x * p.y - w.y * p.x - wind.z;
      const speed = Math.sqrt(rx * rx + rz * rz);
      let area = l.area;
      if (l.face) {
        const nx = r[0] * l.face.x + r[2] * l.face.z, nz = r[6] * l.face.x + r[8] * l.face.z;
        area *= speed > 1e-9 ? Math.abs(nx * rx + nz * rz) / speed : 0;
      }
      const drag = k * (l.drag ?? AIR.drag) * area * speed;
      this.add(p, -drag * rx, -drag * rz);
    }
    force.x = this.fx;
    force.y = 0;
    force.z = this.fz;
    body.addForce(force, true);
    force.x = this.tx;
    force.y = this.ty;
    force.z = this.tz;
    body.addTorque(force, true);
  }

  /** A point given in the body's frame, from its centre of mass, in the world's axes. */
  private point(r: number[], t: Vec, com: Vec, lx: number, ly: number, lz: number): Vec {
    pointScratch.x = t.x + r[0] * lx + r[1] * ly + r[2] * lz - com.x;
    pointScratch.y = t.y + r[3] * lx + r[4] * ly + r[5] * lz - com.y;
    pointScratch.z = t.z + r[6] * lx + r[7] * ly + r[8] * lz - com.z;
    return pointScratch;
  }

  /** A level push (fx, fz) at p (from the centre of mass). */
  private add(p: Vec, fx: number, fz: number): void {
    this.fx += fx;
    this.fz += fz;
    this.tx += p.y * fz;
    this.ty += p.z * fx - p.x * fz;
    this.tz += -p.y * fx;
  }
}

interface Vec {
  x: number;
  y: number;
  z: number;
}

const pointScratch = { x: 0, y: 0, z: 0 };

/**
 * What stands in the wind on the raft's deck, into `out`: every package held there (the area of its side, an average
 * over which way it is turned) and the bear, standing at `bear` (the raft's frame) or elsewhere (null).
 */
export function deckLoads(packages: readonly Package[], bear: { x: number; z: number } | null, out: AirLoad[]): AirLoad[] {
  out.length = 0;
  for (const p of packages) {
    const h = p.held;
    if (!h) continue;
    const [sx, sy, sz] = p.spec.size;
    out.push({ x: h.x, y: h.y, z: h.z, area: (sy * (sx + sz)) / 2 });
  }
  if (bear) out.push({ x: bear.x, y: BEAR_WINDAGE.height, z: bear.z, area: BEAR_WINDAGE.area });
  return out;
}

/**
 * The wind's push on a loose package's body (in the air or afloat): on the share of it above the water (`above`,
 * 0..1), into `out` as a force in the world.
 */
export function packageWind(p: Package, v: { x: number; z: number }, wind: Readonly<Wind>, above: number, out: { x: number; z: number }): void {
  const [sx, sy, sz] = p.spec.size;
  const rx = v.x - wind.x, rz = v.z - wind.z;
  const drag = 0.5 * AIR.density * AIR.drag * ((sy * (sx + sz)) / 2) * above * Math.sqrt(rx * rx + rz * rz);
  out.x = -drag * rx;
  out.z = -drag * rz;
}
