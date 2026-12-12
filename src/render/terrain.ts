// The ground: the riverbed and banks exactly where the river field puts them, and hills beyond that only the eye
// needs. One rectilinear grid, fine near the river and coarser toward the horizon, cut into tiles so the camera culls
// what it cannot see.
import {
  BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshStandardMaterial,
} from 'three';
import { emptySample, type RiverField, type RiverSample } from '../sim/river/field.ts';
import { fbm, valueNoise } from './noise.ts';
import { EXTEND_DOWN, EXTEND_UP, extendedCentre } from './water.ts';

/** m of terrain past the river's bounding box at fine spacing, and in all. */
const FINE_MARGIN = 90;
const FAR_MARGIN = 620;
/** Grid cells per tile side. */
const TILE = 32;
/**
 * The banks are a mesh of their own, aligned with the river and dense at the water's edge, out to this far (m) past
 * it; the grid sinks out of sight inside that corridor. A grid cannot draw a clean shoreline at a few metres a cell.
 */
const CORRIDOR = 14;
/** m past the water's edge of each column of the bank mesh: dense where the bank meets the water. */
const BANK_COLUMNS = [0, 0.25, 0.6, 1, 1.5, 2.1, 2.8, 3.7, 4.8, 6.2, 8, 10.5, CORRIDOR];
/** Columns across the riverbed. */
const BED_COLUMNS = 12;
/** m between the bank mesh's cross-sections, and cross-sections per chunk. */
const BANK_STEP = 2;
const BANK_CHUNK = 24;

/** Per metre of water, how much red, green and blue the water takes out of the light reaching the bed and back. */
const ABSORB = [0.5, 0.16, 0.11];

export interface Ground {
  /** The ground's height at (x, z). */
  height(x: number, z: number): number;
  /** How far (x, z) is from the water's edge (negative in the channel). */
  beyond(x: number, z: number): number;
}

export function makeGround(river: RiverField, seed = 1): Ground {
  const s: RiverSample = emptySample();
  let hint = -1;
  const look = (x: number, z: number) => {
    river.sample(x, z, s, hint);
    hint = s.segment;
    return s;
  };
  return {
    height(x, z) {
      const q = look(x, z);
      if (q.inChannel) return q.groundY;
      const beyond = Math.abs(q.d) - q.halfWidth;
      const rise = (t0: number, t1: number) => {
        const t = Math.min(1, Math.max(0, (beyond - t0) / (t1 - t0)));
        return t * t * (3 - 2 * t);
      };
      const hills = fbm(x / 110, z / 110, 4, seed) * 34 * rise(8, 90);
      const lumps = (fbm(x / 21, z / 21, 3, seed + 5) - 0.5) * 3.2 * rise(3, 16);
      const ridge = Math.pow(fbm(x / 260, z / 260, 3, seed + 9), 2) * 120 * rise(140, 420);
      return q.groundY + hills + lumps + ridge;
    },
    beyond(x, z) {
      const q = look(x, z);
      return Math.abs(q.d) - q.halfWidth;
    },
  };
}

/** Grid lines from lo to hi: `fine` apart inside [fineLo, fineHi], growing gently to 18 m outside. */
function axis(lo: number, fineLo: number, fineHi: number, hi: number, fine: number): number[] {
  const inner: number[] = [];
  for (let v = fineLo; v <= fineHi + 1e-6; v += fine) inner.push(v);
  const before: number[] = [];
  let step = fine, v = fineLo;
  while (v > lo) {
    step = Math.min(18, step * 1.12);
    v -= step;
    before.unshift(v);
  }
  const after: number[] = [];
  step = fine;
  v = inner[inner.length - 1];
  while (v < hi) {
    step = Math.min(18, step * 1.12);
    v += step;
    after.push(v);
  }
  return [...before, ...inner, ...after];
}

const tmp = new Color();
const tmp2 = new Color();
const GRASS = new Color(0.11, 0.22, 0.05);
const GRASS_DRY = new Color(0.27, 0.28, 0.1);
const MUD = new Color(0.17, 0.13, 0.09);
const GRAVEL = new Color(0.33, 0.3, 0.25);
const ROCK = new Color(0.27, 0.26, 0.24);

function groundColor(out: Color, x: number, z: number, h: number, surface: number, ny: number, beyond: number): Color {
  const above = h - surface;
  const n = valueNoise(x / 6, z / 6, 3);
  if (above < -0.02) {
    // The bed: gravel and sand, darkened and tinted by the water above it.
    out.copy(GRAVEL).lerp(MUD, valueNoise(x / 3, z / 3, 8) * 0.6);
    const depth = -above;
    out.r *= Math.exp(-ABSORB[0] * depth * 2);
    out.g *= Math.exp(-ABSORB[1] * depth * 2);
    out.b *= Math.exp(-ABSORB[2] * depth * 2);
    return out;
  }
  out.copy(GRASS).lerp(GRASS_DRY, fbm(x / 40, z / 40, 3, 21) * 0.7 * Math.min(1, above / 6));
  out.multiplyScalar(0.85 + n * 0.3);
  // A wet, muddy edge where the bank meets the water, ragged rather than a ruled stripe.
  const edge = 0.6 + valueNoise(x / 2.5, z / 2.5, 13) * 1.4;
  if (beyond < edge + 0.6) {
    const wet = Math.min(1, Math.max(0, (edge + 0.6 - beyond) / 0.6));
    tmp2.copy(MUD).lerp(GRAVEL, n * 0.5).multiplyScalar(0.8 + 0.2 * Math.min(1, above / 0.4));
    out.lerp(tmp2, wet);
  }
  if (ny < 0.8) out.lerp(ROCK, Math.min(1, (0.8 - ny) * 4));
  return out;
}

export class TerrainView {
  readonly group = new Group();
  readonly ground: Ground;
  private readonly material: MeshStandardMaterial;
  private readonly bankMaterial: MeshStandardMaterial;
  private readonly geometries: BufferGeometry[] = [];

  constructor(river: RiverField, fineStep: number) {
    this.ground = makeGround(river);
    // The grid is pushed back in depth, so where it meets the bank mesh the bank mesh wins.
    this.material = new MeshStandardMaterial({
      vertexColors: true, roughness: 0.93, metalness: 0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2,
    });
    this.bankMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0 });
    const { x: px, z: pz } = centreline(river);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < px.length; i++) {
      minX = Math.min(minX, px[i]); maxX = Math.max(maxX, px[i]);
      minZ = Math.min(minZ, pz[i]); maxZ = Math.max(maxZ, pz[i]);
    }
    const xs = axis(minX - FAR_MARGIN, minX - FINE_MARGIN, maxX + FINE_MARGIN, maxX + FAR_MARGIN, fineStep);
    const zs = axis(minZ - FAR_MARGIN, minZ - FINE_MARGIN, maxZ + FINE_MARGIN, maxZ + FAR_MARGIN, fineStep);
    const nx = xs.length, nz = zs.length;
    const heights = new Float32Array(nx * nz);
    const surface = new Float32Array(nx * nz);
    const beyond = new Float32Array(nx * nz);
    const probe = emptySample();
    for (let j = 0; j < nz; j++) {
      let hint = -1;
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        heights[k] = this.ground.height(xs[i], zs[j]);
        river.sample(xs[i], zs[j], probe, hint);
        hint = probe.segment;
        surface[k] = probe.surfaceY;
        beyond[k] = Math.abs(probe.d) - probe.halfWidth;
      }
    }
    // Normals from the whole grid at once, so tiles meet without seams.
    const normals = new Float32Array(nx * nz * 3);
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const i0 = Math.max(0, i - 1), i1 = Math.min(nx - 1, i + 1);
        const j0 = Math.max(0, j - 1), j1 = Math.min(nz - 1, j + 1);
        const dx = (heights[j * nx + i1] - heights[j * nx + i0]) / (xs[i1] - xs[i0]);
        const dz = (heights[j1 * nx + i] - heights[j0 * nx + i]) / (zs[j1] - zs[j0]);
        const len = Math.hypot(dx, 1, dz);
        const k = (j * nx + i) * 3;
        normals[k] = -dx / len;
        normals[k + 1] = 1 / len;
        normals[k + 2] = -dz / len;
      }
    }
    // Inside the corridor the bank mesh draws the ground: sink the grid well under it.
    for (let k = 0; k < nx * nz; k++) {
      if (beyond[k] < CORRIDOR - 3.5) heights[k] = Math.min(heights[k], surface[k] - 6);
    }
    for (let tj = 0; tj < nz - 1; tj += TILE) {
      for (let ti = 0; ti < nx - 1; ti += TILE) {
        const w = Math.min(TILE, nx - 1 - ti), h = Math.min(TILE, nz - 1 - tj);
        const count = (w + 1) * (h + 1);
        const pos = new Float32Array(count * 3);
        const nor = new Float32Array(count * 3);
        const col = new Float32Array(count * 3);
        for (let j = 0; j <= h; j++) {
          for (let i = 0; i <= w; i++) {
            const gi = ti + i, gj = tj + j, g = gj * nx + gi, v = j * (w + 1) + i;
            pos[v * 3] = xs[gi];
            pos[v * 3 + 1] = heights[g];
            pos[v * 3 + 2] = zs[gj];
            nor[v * 3] = normals[g * 3];
            nor[v * 3 + 1] = normals[g * 3 + 1];
            nor[v * 3 + 2] = normals[g * 3 + 2];
            groundColor(tmp, xs[gi], zs[gj], heights[g], surface[g], normals[g * 3 + 1], beyond[g]);
            col[v * 3] = tmp.r;
            col[v * 3 + 1] = tmp.g;
            col[v * 3 + 2] = tmp.b;
          }
        }
        const index = new Uint32Array(w * h * 6);
        let n = 0;
        for (let j = 0; j < h; j++) {
          for (let i = 0; i < w; i++) {
            const a = j * (w + 1) + i, b = a + 1, c = a + w + 1, d = c + 1;
            index[n++] = a; index[n++] = c; index[n++] = b;
            index[n++] = b; index[n++] = c; index[n++] = d;
          }
        }
        const g = new BufferGeometry();
        g.setAttribute('position', new BufferAttribute(pos, 3));
        g.setAttribute('normal', new BufferAttribute(nor, 3));
        g.setAttribute('color', new BufferAttribute(col, 3));
        g.setIndex(new BufferAttribute(index, 1));
        g.computeBoundingSphere();
        this.geometries.push(g);
        const mesh = new Mesh(g, this.material);
        mesh.receiveShadow = true;
        this.group.add(mesh);
      }
    }
    this.buildBanks(river);
  }

  /** The riverbed and banks as a river-aligned mesh, in chunks along the river. */
  private buildBanks(river: RiverField): void {
    const offsets: number[] = [];
    for (let i = BANK_COLUMNS.length - 1; i >= 0; i--) offsets.push(-1 - BANK_COLUMNS[i]);
    for (let k = 1; k < BED_COLUMNS; k++) offsets.push(-1 + (2 * k) / BED_COLUMNS);
    for (const b of BANK_COLUMNS) offsets.push(1 + b);
    // An offset u means: |u| <= 1 a fraction of the half width across the bed, beyond that (|u| - 1) metres past the edge.
    const cols = offsets.length;
    const probe = emptySample();
    const e = 0.35;
    const total = Math.ceil((river.length + EXTEND_UP + EXTEND_DOWN) / BANK_STEP);
    for (let r0 = 0; r0 < total; r0 += BANK_CHUNK) {
      const rows = Math.min(BANK_CHUNK, total - r0);
      const count = (rows + 1) * cols;
      const pos = new Float32Array(count * 3);
      const nor = new Float32Array(count * 3);
      const col = new Float32Array(count * 3);
      let hint = -1;
      for (let r = 0; r <= rows; r++) {
        const s = -EXTEND_UP + (r0 + r) * BANK_STEP;
        const c = extendedCentre(river, s);
        const hw = river.halfWidth(Math.max(0, Math.min(river.length, s)));
        for (let k = 0; k < cols; k++) {
          const u = offsets[k];
          const d = Math.abs(u) <= 1 ? u * hw : Math.sign(u) * (hw + Math.abs(u) - 1);
          const x = c.x - c.tz * d, z = c.z + c.tx * d;
          const h = this.ground.height(x, z);
          const dx = (this.ground.height(x + e, z) - this.ground.height(x - e, z)) / (2 * e);
          const dz = (this.ground.height(x, z + e) - this.ground.height(x, z - e)) / (2 * e);
          const len = Math.hypot(dx, 1, dz);
          river.sample(x, z, probe, hint);
          hint = probe.segment;
          const v = r * cols + k;
          pos[v * 3] = x;
          pos[v * 3 + 1] = h;
          pos[v * 3 + 2] = z;
          nor[v * 3] = -dx / len;
          nor[v * 3 + 1] = 1 / len;
          nor[v * 3 + 2] = -dz / len;
          groundColor(tmp, x, z, h, probe.surfaceY, 1 / len, Math.abs(probe.d) - probe.halfWidth);
          col[v * 3] = tmp.r;
          col[v * 3 + 1] = tmp.g;
          col[v * 3 + 2] = tmp.b;
        }
      }
      const index = new Uint32Array(rows * (cols - 1) * 6);
      let n = 0;
      for (let r = 0; r < rows; r++) {
        for (let k = 0; k < cols - 1; k++) {
          // Rows run downstream and columns to the right of it, so this order faces up.
          const a = r * cols + k, b = a + 1, c = a + cols, d = c + 1;
          index[n++] = a; index[n++] = b; index[n++] = c;
          index[n++] = b; index[n++] = d; index[n++] = c;
        }
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(pos, 3));
      g.setAttribute('normal', new BufferAttribute(nor, 3));
      g.setAttribute('color', new BufferAttribute(col, 3));
      g.setIndex(new BufferAttribute(index, 1));
      g.computeBoundingSphere();
      this.geometries.push(g);
      const mesh = new Mesh(g, this.bankMaterial);
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    this.material.dispose();
    this.bankMaterial.dispose();
  }
}

/** The river's dense centreline (from the polyline river, or sampled from any field). */
function centreline(river: RiverField): { x: ArrayLike<number>; z: ArrayLike<number> } {
  const x: number[] = [], z: number[] = [];
  for (let s = 0; s <= river.length; s += 5) {
    const c = river.centre(s);
    x.push(c.x);
    z.push(c.z);
  }
  return { x, z };
}
