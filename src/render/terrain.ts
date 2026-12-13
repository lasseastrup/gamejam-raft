// The ground: the riverbed and banks exactly where the river field puts them, and hills beyond that only the eye
// needs. One rectilinear grid, fine near the river and coarser toward the horizon, cut into tiles so the camera culls
// what it cannot see.
import {
  BufferAttribute, BufferGeometry, type DataArrayTexture, Group, Mesh, type MeshStandardMaterial,
} from 'three';
import { emptyMix } from '../sim/river/biomes.ts';
import { emptySample, type Island, type RiverField, type RiverSample } from '../sim/river/field.ts';
import { type BiomeLand, emptyLand, landAt } from './biomes.ts';
import { groundMaterial, groundTextures } from './ground.ts';
import { fbm, valueNoise } from './noise.ts';
import { EXTEND_DOWN, EXTEND_UP, extendedCentre } from './water/layout.ts';

/** m of terrain past the river's bounding box at fine spacing, and in all. */
const FINE_MARGIN = 90;
const FAR_MARGIN = 620;
/**
 * The banks are a mesh of their own, aligned with the river and dense at the water's edge, out to this far (m) past
 * it; the grid sinks out of sight inside that corridor. A grid cannot draw a clean shoreline at a few metres a cell.
 */
const CORRIDOR = 14;
/** m past the water's edge of each column of the bank mesh: dense where the bank meets the water. */
const BANK_COLUMNS = [0, 0.25, 0.6, 1, 1.5, 2.1, 2.8, 3.7, 4.8, 6.2, 8, 10.5, CORRIDOR];
/** Columns across the riverbed: enough to draw an island's shore where a fork parts the river. */
const BED_COLUMNS = 24;
/** m between the bank mesh's cross-sections (each chunk's count is the tier's Quality.bankRows). */
const BANK_STEP = 2;
/**
 * m a tile's skirt hangs below its edges: more than a coarse edge strays from a fine one's vertices, a few dm on the
 * hills and a few m at a red-rock ledge (the gaps by the river are under the bank mesh).
 */
const SKIRT = 6;

export interface TerrainOptions {
  step: number;
  /** Texels per side of the ground's layer textures. */
  textureSize: number;
  tile: number;
  bankRows: number;
  far: number;
}

/** A tile of the grid or a chunk of the banks: its ground, its extent, and where its two densities lie in its index. */
interface Tile {
  geometry: BufferGeometry;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** Indices of the full density (from 0) and of the half (right after it). */
  full: number;
  half: number;
}

/** The bank mesh's triangles over `rows` gaps between cross-sections, through the columns `ks` of each. */
function bankIndex(rows: number, cols: number, ks: readonly number[]): number[] {
  const out: number[] = [];
  for (let r = 0; r < rows; r++) {
    for (let m = 0; m < ks.length - 1; m++) {
      // Rows run downstream and columns to the right of it, so this order faces up.
      const a = r * cols + ks[m], b = r * cols + ks[m + 1], c = a + cols, d = b + cols;
      out.push(a, b, c, b, d, c);
    }
  }
  return out;
}

/** 0, every, 2 × every, ... and n last, whatever n is. */
function stops(n: number, every: number): number[] {
  const out: number[] = [];
  for (let k = 0; k < n; k += every) out.push(k);
  out.push(n);
  return out;
}

/**
 * The triangles of a tile of w × h cells at every `every`th grid line, and with `skirts`, its skirts: the vertices
 * after the grid's are each edge's again, lower, edge by edge (the bottom, the right, the top and the left, each from
 * its lower i or j). Each edge is walked so its skirt faces out of the tile.
 */
function tileIndex(w: number, h: number, every: number, skirts: boolean): number[] {
  const out: number[] = [];
  const is = stops(w, every), js = stops(h, every);
  const at = (i: number, j: number) => j * (w + 1) + i;
  for (let b = 0; b < js.length - 1; b++) {
    for (let a = 0; a < is.length - 1; a++) {
      const p = at(is[a], js[b]), q = at(is[a + 1], js[b]), r = at(is[a], js[b + 1]), t = at(is[a + 1], js[b + 1]);
      out.push(p, r, q, q, r, t);
    }
  }
  if (!skirts) return out;
  const base = (w + 1) * (h + 1);
  const bottom = base, right = bottom + w + 1, top = right + h + 1, left = top + w + 1;
  // Along +x at the bottom (z least), +z on the right, -x at the top, -z on the left: outward each time.
  const walk = (upper: number[], lower: number[]) => {
    for (let k = 0; k < upper.length - 1; k++) {
      out.push(upper[k], upper[k + 1], lower[k], upper[k + 1], lower[k + 1], lower[k]);
    }
  };
  walk(is.map((i) => at(i, 0)), is.map((i) => bottom + i));
  walk(js.map((j) => at(w, j)), js.map((j) => right + j));
  const back = [...is].reverse(), down = [...js].reverse();
  walk(back.map((i) => at(i, h)), back.map((i) => top + i));
  walk(down.map((j) => at(0, j)), down.map((j) => left + j));
  return out;
}


export interface Ground {
  /** The ground's height at (x, z). */
  height(x: number, z: number): number;
  /** How far (x, z) is from the water's edge onto land: negative in the channel, positive on banks and islands. */
  beyond(x: number, z: number): number;
}

/** How far (x, z) is onto land, for a sample of it: from the bank's edge, or from an island's shore. */
function landward(river: RiverField, q: RiverSample, isle: Island): number {
  const beyond = Math.abs(q.d) - q.halfWidth;
  if (beyond >= 0 || q.inChannel) return beyond;
  river.island(q.s, isle);
  return isle.half > 0 ? isle.half - Math.abs(q.d - isle.d) : beyond;
}

export function makeGround(river: RiverField, seed = 1): Ground {
  const s: RiverSample = emptySample();
  const land = emptyLand(), mix = emptyMix();
  const isle: Island = { d: 0, half: 0 };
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
      if (beyond < 0) {
        // An island: the field's rise from its shore, with a few lumps on top so it is not a ruled ridge.
        const inside = landward(river, q, isle);
        const t = Math.min(1, Math.max(0, (inside - 2) / 6));
        return q.groundY + (fbm(x / 9, z / 9, 3, seed + 3) - 0.4) * 1.4 * t * t * (3 - 2 * t);
      }
      const rise = (t0: number, t1: number) => {
        const t = Math.min(1, Math.max(0, (beyond - t0) / (t1 - t0)));
        return t * t * (3 - 2 * t);
      };
      // The biome's country (biomes.ts): lower or higher hills, rising nearer the water in a canyon, stepped into
      // ledges in red rock, mountains behind a glacier's valley.
      const b = landAt(river, q.s, land, mix);
      let hills = fbm(x / 110, z / 110, 4, seed) * 34 * b.hills * rise(8 - 3 * b.steep, 90 - 55 * b.steep);
      if (b.ledges > 0) hills += (terrace(hills, 7) - hills) * b.ledges;
      const lumps = (fbm(x / 21, z / 21, 3, seed + 5) - 0.5) * 3.2 * rise(3, 16);
      const ridge = Math.pow(fbm(x / 260, z / 260, 3, seed + 9), 2) * 120 * b.ridges * rise(140, 420);
      return q.groundY + hills + lumps + ridge;
    },
    beyond(x, z) {
      return landward(river, look(x, z), isle);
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

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** h stepped into ledges `step` m apart: flat treads and steep risers, as a canyon's walls weather. */
function terrace(h: number, step: number): number {
  const k = Math.floor(h / step), f = h / step - k;
  return (k + smooth(0.55, 1, f)) * step;
}

/** The tint snow gives the ground's lightest layer (sand), for white. */
const SNOW = [1.3, 1.38, 1.55];

/** Where a point of ground is, for painting it. */
interface Spot {
  x: number;
  z: number;
  /** m, the ground's height and the water's there. */
  h: number;
  surface: number;
  /** The ground normal's up component: 1 flat, less on slopes. */
  ny: number;
  /** m onto land from the water's edge (negative under water). */
  land: number;
  /** m/s, the water's speed (on land, the nearest water's). */
  speed: number;
  /** m along the river to the nearest waterfall's lip (Infinity without one). */
  toFall: number;
  /** The biome's land here (biomes.ts). */
  biome: BiomeLand;
}

/**
 * What the ground at a spot is made of, as weights of the ground layers (grass, earth, gravel, sand), a tint for
 * variety at scales the textures repeat at, and how much bare rock shows. Written to `out` at `o`: 4 weights, 3 tint,
 * 1 rock.
 */
function paint(p: Spot, out: Float32Array, o: number): void {
  const n1 = valueNoise(p.x / 4.5, p.z / 4.5, 3);
  const n2 = valueNoise(p.x / 13, p.z / 13, 8);
  const above = p.h - p.surface;
  const b = p.biome;
  let grass = 0, earth = 0, gravel = 0, sand = 0, rock = 0, snow = 0;
  let tr = 1, tg = 1, tb = 1;
  if (above < -0.02) {
    // The bed: cobbles and gravel where the water runs fast, sand settling where it is slow and deep, silt in the
    // slowest. Green-brown algae on stones in calm water. The water's colour is the water's job: the bed is dry-coloured.
    const slow = 1 - smooth(0.7, 2.4, p.speed);
    const deep = smooth(0.4, 2.6, -above);
    gravel = Math.max(0, 0.5 + 0.5 * (1 - slow) + (n1 - 0.5) * 0.9);
    sand = Math.max(0, slow * (0.3 + deep * 0.5) + (n2 - 0.45) * 0.8);
    earth = Math.max(0, slow * slow * (n1 - 0.35) * 0.8);
    const algae = slow * smooth(0.45, 0.75, n2) * 0.5;
    tr = 1 - algae * 0.35; tg = 1 - algae * 0.12; tb = 1 - algae * 0.45;
  } else {
    // The shore: a ragged band of gravel and sand the water covers when it rises, then earth, then grass.
    const band = 0.5 + valueNoise(p.x / 3.2, p.z / 3.2, 13) * 1.8;
    const t = smooth(band * 0.35, band, p.land);
    gravel = (1 - t) * (0.45 + n1 * 0.7);
    sand = (1 - t) * (0.25 + (1 - n1) * 0.6) * (1 - smooth(2, 4, p.speed));
    earth = (1 - t) * 0.25 + t * smooth(0.6, 0.85, n2) * 0.55 + t * smooth(0.85, 0.7, p.ny) * 0.8;
    // Some biomes show more bare earth (a marsh's mud, red sand) through the grass.
    earth += t * b.earth * (0.4 + n2 * 0.8);
    grass = t;
    // Grass dries toward straw on open, higher ground; lusher low down by the water.
    const dry = fbm(p.x / 40, p.z / 40, 3, 21) * smooth(0, 8, above) * b.dry;
    tr = 0.9 + dry * 0.35 + (n1 - 0.5) * 0.12; tg = 0.94 + dry * 0.1 + (n1 - 0.5) * 0.1; tb = Math.max(0.4, 0.9 - dry * 0.15);
    // Bare rock along fast water and around a waterfall's ledge, and on the slopes of a rocky biome.
    rock = Math.max((1 - t) * smooth(3.2, 4.6, p.speed) * 0.7, t * b.bare * smooth(0.97, 0.8, p.ny) * (0.5 + n1));
    // Snow on open, high ground, its edge ragged.
    if (b.snow < 9999) {
      snow = smooth(b.snow, b.snow + 8, above + (n2 - 0.5) * 8) * smooth(0.5, 0.72, p.ny);
      sand += snow * 3;
    }
  }
  // The fall's ledge: rock on the banks and the bed just above and below the lip.
  rock = Math.max(rock, (1 - smooth(4, 14, Math.abs(p.toFall))) * (above > -1 ? 1 : 0.7));
  const sum = grass + earth + gravel + sand + 1e-6;
  // The biome's tints, each over its share of what shows: grass, bare soil, and rock (the slope's, as the shader takes
  // it, or the painted rock).
  const rockW = Math.max(1 - smooth(0.6, 0.82, p.ny), Math.min(1, rock));
  const gs = (grass / sum) * (1 - rockW), ss = (1 - grass / sum) * (1 - rockW);
  tr *= b.grass[0] * gs + b.soil[0] * ss + b.rock[0] * rockW;
  tg *= b.grass[1] * gs + b.soil[1] * ss + b.rock[1] * rockW;
  tb *= b.grass[2] * gs + b.soil[2] * ss + b.rock[2] * rockW;
  if (snow > 0) {
    tr += (SNOW[0] - tr) * snow; tg += (SNOW[1] - tg) * snow; tb += (SNOW[2] - tb) * snow;
  }
  out[o] = grass / sum; out[o + 1] = earth / sum; out[o + 2] = gravel / sum; out[o + 3] = sand / sum;
  out[o + 4] = tr; out[o + 5] = tg; out[o + 6] = tb;
  out[o + 7] = Math.min(1, rock);
}

/** m along the river from s to the nearest waterfall's lip. */
function toFall(river: RiverField, s: number): number {
  let best = Infinity;
  for (const f of river.falls) if (Math.abs(s - f.s) < Math.abs(best)) best = s - f.s;
  return best;
}

/** The ground's textures are the same for every river: made once, kept for the page's life. */
let textures: { size: number; texture: DataArrayTexture } | null = null;
function sharedTextures(size: number): DataArrayTexture {
  if (!textures || textures.size !== size) textures = { size, texture: groundTextures(size) };
  return textures.texture;
}

export class TerrainView {
  readonly group = new Group();
  readonly ground: Ground;
  /** The ground's layer textures (the rocks use its rock). */
  readonly textures: DataArrayTexture;
  private readonly material: MeshStandardMaterial;
  private readonly bankMaterial: MeshStandardMaterial;
  private readonly geometries: BufferGeometry[] = [];
  /** The grid's tiles and the banks' chunks, for drawing the far ones coarser. */
  private readonly tiles: Tile[] = [];
  private readonly far: number;

  /**
   * The tier's grid (Quality): `step` m between its vertices near the river, `tile` cells per tile side, `bankRows`
   * bank cross-sections per chunk (each tile and chunk is a draw call), and `far` m from the camera past which a tile
   * draws every other grid line.
   */
  constructor(river: RiverField, options: TerrainOptions) {
    const { step: fineStep, tile, bankRows } = options;
    this.far = options.far;
    this.ground = makeGround(river);
    const tex = sharedTextures(options.textureSize);
    this.textures = tex;
    // The grid is pushed back in depth, so where it meets the bank mesh the bank mesh wins.
    this.material = groundMaterial(tex, { polygonOffset: true });
    this.bankMaterial = groundMaterial(tex);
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
    const along = new Float32Array(nx * nz);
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
        along[k] = probe.s;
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
    // Inside the corridor the bank mesh draws the ground: sink the grid well under it. A cell's width short of the
    // corridor's edge and no further, so the grid's slope up from the sunk vertices stays under the bank mesh.
    const sink = CORRIDOR - Math.max(3.5, fineStep + 0.5);
    for (let k = 0; k < nx * nz; k++) {
      if (beyond[k] < sink) heights[k] = Math.min(heights[k], surface[k] - 6);
    }
    const spot: Spot = { x: 0, z: 0, h: 0, surface: 0, ny: 1, land: 0, speed: 0, toFall: Infinity, biome: emptyLand() };
    const painted = new Float32Array(8);
    const mix = emptyMix();
    // A tier that draws far tiles coarser hangs a skirt from every tile's edges, so where a coarse tile meets a fine
    // one the ground shows through the gap between their edges, not the sky.
    const lod = this.far < Infinity;
    for (let tj = 0; tj < nz - 1; tj += tile) {
      for (let ti = 0; ti < nx - 1; ti += tile) {
        const w = Math.min(tile, nx - 1 - ti), h = Math.min(tile, nz - 1 - tj);
        const count = (w + 1) * (h + 1);
        const mesh = new GroundMesh(lod ? count + 2 * (w + 1) + 2 * (h + 1) : count);
        for (let j = 0; j <= h; j++) {
          for (let i = 0; i <= w; i++) {
            const gi = ti + i, gj = tj + j, g = gj * nx + gi, v = j * (w + 1) + i;
            spot.x = xs[gi]; spot.z = zs[gj]; spot.h = heights[g]; spot.surface = surface[g];
            spot.ny = normals[g * 3 + 1]; spot.land = beyond[g];
            landAt(river, along[g], spot.biome, mix);
            paint(spot, painted, 0);
            mesh.set(v, xs[gi], heights[g], zs[gj], normals[g * 3], normals[g * 3 + 1], normals[g * 3 + 2], painted, surface[g]);
          }
        }
        if (!lod) {
          this.add(mesh.geometry(Uint32Array.from(tileIndex(w, h, 1, false))), this.material);
          continue;
        }
        // The skirts' vertices: each edge's again, SKIRT m lower, after the grid's (see tileIndex for the order).
        let v = count;
        const edge = (i: number, j: number) => mesh.copy(v++, j * (w + 1) + i, -SKIRT);
        for (let i = 0; i <= w; i++) edge(i, 0);
        for (let j = 0; j <= h; j++) edge(w, j);
        for (let i = 0; i <= w; i++) edge(i, h);
        for (let j = 0; j <= h; j++) edge(0, j);
        // Both densities in one index: the full one first, then every other grid line.
        const full = tileIndex(w, h, 1, true), half = tileIndex(w, h, 2, true);
        const geometry = mesh.geometry(Uint32Array.from([...full, ...half]));
        geometry.setDrawRange(0, full.length);
        this.add(geometry, this.material);
        this.tiles.push({
          geometry, x0: xs[ti], x1: xs[ti + w], z0: zs[tj], z1: zs[tj + h], full: full.length, half: half.length,
        });
      }
    }
    this.buildBanks(river, bankRows);
  }

  /**
   * Draws the grid's tiles and the banks' chunks further than the tier's `far` from (x, z), the camera, at every other
   * grid line or column.
   */
  lod(x: number, z: number): void {
    const far2 = this.far * this.far;
    for (const t of this.tiles) {
      const dx = Math.max(t.x0 - x, 0, x - t.x1), dz = Math.max(t.z0 - z, 0, z - t.z1);
      if (dx * dx + dz * dz > far2) t.geometry.setDrawRange(t.full, t.half);
      else t.geometry.setDrawRange(0, t.full);
    }
  }

  private add(g: BufferGeometry, material: MeshStandardMaterial): void {
    this.geometries.push(g);
    const mesh = new Mesh(g, material);
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  /** The riverbed and banks as a river-aligned mesh, in chunks along the river. */
  private buildBanks(river: RiverField, bankRows: number): void {
    const offsets: number[] = [];
    for (let i = BANK_COLUMNS.length - 1; i >= 0; i--) offsets.push(-1 - BANK_COLUMNS[i]);
    for (let k = 1; k < BED_COLUMNS; k++) offsets.push(-1 + (2 * k) / BED_COLUMNS);
    for (const b of BANK_COLUMNS) offsets.push(1 + b);
    // An offset u means: |u| <= 1 a fraction of the half width across the bed, beyond that (|u| - 1) metres past the edge.
    const cols = offsets.length;
    const all = offsets.map((_, k) => k);
    // Every other column, and always the water's edges and the outer ones.
    const coarse = all.filter((k) => k % 2 === 0 || k === cols - 1 || Math.abs(offsets[k]) === 1);
    const lod = this.far < Infinity;
    const probe = emptySample();
    const isle: Island = { d: 0, half: 0 };
    const e = 0.35;
    const total = Math.ceil((river.length + EXTEND_UP + EXTEND_DOWN) / BANK_STEP);
    // Rows every BANK_STEP, and either side of each lip: a lip is a step in the bed and the banks too, and a slope
    // across a whole row's gap would let the water above the lip show over the bank beside it.
    const rowS: number[] = [];
    for (let r = 0; r <= total; r++) rowS.push(-EXTEND_UP + r * BANK_STEP);
    for (const f of river.falls) rowS.push(f.s - 0.01, f.s + 0.01);
    rowS.sort((a, b) => a - b);
    for (let i = rowS.length - 1; i > 0; i--) if (rowS[i] - rowS[i - 1] < 0.005) rowS.splice(i, 1);
    const spot: Spot = { x: 0, z: 0, h: 0, surface: 0, ny: 1, land: 0, speed: 0, toFall: Infinity, biome: emptyLand() };
    const painted = new Float32Array(8);
    const mix = emptyMix();
    for (let r0 = 0; r0 < rowS.length - 1; r0 += bankRows) {
      const rows = Math.min(bankRows, rowS.length - 1 - r0);
      const mesh = new GroundMesh((rows + 1) * cols);
      let hint = -1;
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let r = 0; r <= rows; r++) {
        const s = rowS[r0 + r];
        const c = extendedCentre(river, s);
        const sc = Math.max(0, Math.min(river.length, s));
        const hw = river.halfWidth(sc);
        // The water's speed mid-river here, for the bed's and the shore's make-up.
        river.sample(c.x, c.z, probe, hint);
        const midSpeed = Math.hypot(probe.flowX, probe.flowZ);
        spot.toFall = toFall(river, s);
        landAt(river, s, spot.biome, mix);
        for (let k = 0; k < cols; k++) {
          const u = offsets[k];
          const d = Math.abs(u) <= 1 ? u * hw : Math.sign(u) * (hw + Math.abs(u) - 1);
          const x = c.x - c.tz * d, z = c.z + c.tx * d;
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
          const h = this.ground.height(x, z);
          const dx = (this.ground.height(x + e, z) - this.ground.height(x - e, z)) / (2 * e);
          const dz = (this.ground.height(x, z + e) - this.ground.height(x, z - e)) / (2 * e);
          const len = Math.hypot(dx, 1, dz);
          river.sample(x, z, probe, hint);
          hint = probe.segment;
          spot.x = x; spot.z = z; spot.h = h; spot.surface = probe.surfaceY; spot.ny = 1 / len;
          spot.land = landward(river, probe, isle);
          spot.speed = probe.inChannel ? Math.hypot(probe.flowX, probe.flowZ) : midSpeed;
          paint(spot, painted, 0);
          mesh.set(r * cols + k, x, h, z, -dx / len, 1 / len, -dz / len, painted, probe.surfaceY);
        }
      }
      const full = bankIndex(rows, cols, all);
      if (!lod) {
        this.add(mesh.geometry(Uint32Array.from(full)), this.bankMaterial);
        continue;
      }
      // Far off, every other column (every row still: the lips need theirs). The gaps where a coarse chunk meets a
      // fine one are a few cm, and 300 m off.
      const half = bankIndex(rows, cols, coarse);
      const geometry = mesh.geometry(Uint32Array.from([...full, ...half]));
      geometry.setDrawRange(0, full.length);
      this.add(geometry, this.bankMaterial);
      this.tiles.push({ geometry, x0, x1, z0, z1, full: full.length, half: half.length });
    }
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    this.material.dispose();
    this.bankMaterial.dispose();
  }
}

/** The vertex arrays of a piece of ground, filled one vertex at a time. */
class GroundMesh {
  private readonly pos: Float32Array;
  private readonly nor: Float32Array;
  private readonly col: Float32Array;
  private readonly layers: Float32Array;
  private readonly shore: Float32Array;

  constructor(count: number) {
    this.pos = new Float32Array(count * 3);
    this.nor = new Float32Array(count * 3);
    this.col = new Float32Array(count * 3);
    this.layers = new Float32Array(count * 4);
    this.shore = new Float32Array(count * 2);
  }

  set(v: number, x: number, y: number, z: number, nx: number, ny: number, nz: number, painted: Float32Array, water: number): void {
    this.pos.set([x, y, z], v * 3);
    this.nor.set([nx, ny, nz], v * 3);
    this.layers.set(painted.subarray(0, 4), v * 4);
    this.col.set(painted.subarray(4, 7), v * 3);
    this.shore[v * 2] = water;
    this.shore[v * 2 + 1] = painted[7];
  }

  /** Vertex v as vertex `from`, `dy` m higher. */
  copy(v: number, from: number, dy: number): void {
    this.pos.copyWithin(v * 3, from * 3, from * 3 + 3);
    this.pos[v * 3 + 1] += dy;
    this.nor.copyWithin(v * 3, from * 3, from * 3 + 3);
    this.layers.copyWithin(v * 4, from * 4, from * 4 + 4);
    this.col.copyWithin(v * 3, from * 3, from * 3 + 3);
    this.shore.copyWithin(v * 2, from * 2, from * 2 + 2);
  }

  geometry(index: Uint32Array): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new BufferAttribute(this.nor, 3));
    g.setAttribute('color', new BufferAttribute(this.col, 3));
    g.setAttribute('aGround', new BufferAttribute(this.layers, 4));
    g.setAttribute('aShore', new BufferAttribute(this.shore, 2));
    g.setIndex(new BufferAttribute(index, 1));
    g.computeBoundingSphere();
    return g;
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
