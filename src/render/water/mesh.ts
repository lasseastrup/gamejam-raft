// The water's mesh: one grid per chunk of the ribbon, rows along the river and columns across it. Every vertex
// carries where it is in the river (s, d), where that falls in the field texture, and the standing waves' height and
// phase there, so the vertex shader raises the same waves the sim floats the raft on (src/sim/river/waves.ts) and the
// fragment shader reads the field at its own place in the river.
//
// Rows are finer where waves stand and over a waterfall's brink, and the grid is cut at each lip: the surface above
// ends at the lip, the pool's starts below it, and the curtain between them is a mesh of its own (falls.ts).
import { BufferAttribute, BufferGeometry } from 'three';
import { emptySample, type RiverField } from '../../sim/river/field.ts';
import { standingWave } from '../../sim/river/waves.ts';
import { FALLS } from '../../sim/rules/river.ts';
import { fieldCoords, type FieldBake } from './field.ts';
import { CHUNK_LENGTH, extendedCentre, extendedHalfWidth, SKIRT } from './layout.ts';

export interface ChunkOptions {
  /** m between rows in calm water. */
  step: number;
  /** m between rows where waves stand or the surface bends over a brink. */
  fineStep: number;
  /** Columns across. */
  cols: number;
}

/** m: how far either side of a lip the two rows that meet there sit. */
const LIP_GAP = 0.002;

interface Row {
  s: number;
  /** No triangles join this row to the one before it (the lip of a fall). */
  cut: boolean;
}

/** Where the rows of the chunk starting at s0 fall along the river. */
function chunkRows(river: RiverField, s0: number, opts: ChunkOptions): Row[] {
  const s1 = s0 + CHUNK_LENGTH;
  const sample = emptySample();
  const fine = (s: number) => {
    const c = river.centre(Math.max(0, Math.min(river.length, s)));
    river.sample(c.x, c.z, sample, sample.segment);
    if (sample.waveAmp > 0.005) return true;
    if (river.whirlpools.some((w) => Math.abs(s - w.s) < w.reach)) return true;
    return river.falls.some((f) => s > f.s - FALLS.brink - 2 && s < f.s + 2);
  };
  const rows: Row[] = [{ s: s0, cut: false }];
  let s = s0;
  while (s < s1 - 1e-6) {
    let next = Math.min(s1, s + (fine(s) || fine(Math.min(s1, s + opts.step)) ? opts.fineStep : opts.step));
    const lip = river.falls.find((f) => f.s > s + 1e-6 && f.s <= next + 1e-6);
    if (lip && lip.s - LIP_GAP > s + 1e-6 && lip.s + LIP_GAP < s1) {
      rows.push({ s: lip.s - LIP_GAP, cut: false }, { s: lip.s + LIP_GAP, cut: true });
      s = lip.s + LIP_GAP;
      continue;
    }
    next = Math.max(next, s + 1e-3);
    rows.push({ s: next, cut: false });
    s = next;
  }
  return rows;
}

/** The mesh of chunk `index`: from s0 + index × CHUNK_LENGTH, one chunk long. */
export function chunkGeometry(river: RiverField, bake: FieldBake, index: number, opts: ChunkOptions): BufferGeometry {
  const { cols } = opts;
  const s0 = bake.layout.s0 + index * CHUNK_LENGTH;
  const rows = chunkRows(river, s0, opts);
  const sample = emptySample();
  const n = rows.length * (cols + 1);
  const pos = new Float32Array(n * 3);
  const field = new Float32Array(n * 3);
  const sd = new Float32Array(n * 2);
  const depth = new Float32Array(n);
  const wave = new Float32Array(n * 4);
  const frame = new Float32Array(n * 3);
  let hint = -1;
  for (let r = 0; r < rows.length; r++) {
    const s = rows[r].s;
    const c = extendedCentre(river, s);
    const hw = extendedHalfWidth(river, s) + SKIRT;
    // The waves' phase grows along the river; its rate turns the wave's slope per unit of phase into one per metre.
    const inRiver = s >= 0 && s <= river.length;
    let rate = 0;
    if (inRiver) {
      const lo = Math.max(0, s - 0.5), hi = Math.min(river.length, s + 0.5);
      const a = river.centre(lo), b = river.centre(hi);
      const pa = river.sample(a.x, a.z, sample, -1).wavePhase;
      const pb = river.sample(b.x, b.z, sample, -1).wavePhase;
      rate = (pb - pa) / Math.max(1e-3, hi - lo);
    }
    for (let k = 0; k <= cols; k++) {
      const d = -hw + (2 * hw * k) / cols;
      // Right of downstream is (-tz, tx).
      const x = c.x - c.tz * d, z = c.z + c.tx * d;
      river.sample(x, z, sample, hint);
      hint = sample.segment;
      const v = r * (cols + 1) + k;
      // The vertex sits on the mean surface; the shader adds the waves from the same formula the field used.
      const u = Math.max(-1, Math.min(1, sample.d / Math.max(0.1, sample.halfWidth)));
      const amp = inRiver && sample.inChannel ? sample.waveAmp : 0;
      const rise = amp > 0 ? standingWave(amp, sample.wavePhase, u) : 0;
      pos[v * 3] = x;
      pos[v * 3 + 1] = sample.surfaceY - rise;
      pos[v * 3 + 2] = z;
      const at = fieldCoords(bake, s0 + Math.min(s - s0, CHUNK_LENGTH - 1e-4), d);
      // The layer is the chunk's own, even on its last row (which the next layer starts with).
      at.v = ((s - s0) / bake.ds + 0.5) / bake.rows;
      field[v * 3] = at.u;
      field[v * 3 + 1] = at.v;
      field[v * 3 + 2] = index;
      sd[v * 2] = s;
      sd[v * 2 + 1] = d;
      depth[v] = sample.inChannel ? sample.depth : 0;
      wave[v * 4] = amp;
      wave[v * 4 + 1] = sample.wavePhase;
      wave[v * 4 + 2] = u;
      wave[v * 4 + 3] = rate;
      frame[v * 3] = c.tx;
      frame[v * 3 + 1] = c.tz;
      frame[v * 3 + 2] = Math.max(0.1, sample.halfWidth);
    }
  }
  const quads: number[] = [];
  for (let r = 1; r < rows.length; r++) {
    if (rows[r].cut) continue;
    for (let k = 0; k < cols; k++) {
      // Rows run downstream and columns to the right of it, so this order faces up. A reversed winding culls the
      // whole river without an error: look at a picture after touching this.
      const a = (r - 1) * (cols + 1) + k, b = a + 1, c = a + cols + 1, d = c + 1;
      quads.push(a, b, c, b, d, c);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('aField', new BufferAttribute(field, 3));
  g.setAttribute('aRiver', new BufferAttribute(sd, 2));
  // The channel's depth, for passes that need to know where the water is without the scene (the wake simulation).
  g.setAttribute('aDepth', new BufferAttribute(depth, 1));
  // The standing waves: height, phase, place across the channel (-1 to 1), phase per metre along it.
  g.setAttribute('aWave', new BufferAttribute(wave, 4));
  // The river's downstream direction and half width, to turn the waves' slopes into the world.
  g.setAttribute('aFrame', new BufferAttribute(frame, 3));
  g.setIndex(new BufferAttribute(new Uint32Array(quads), 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  // The waves raise the surface up to their height above the mean: keep them inside the culling bounds.
  if (g.boundingBox && g.boundingSphere) {
    g.boundingBox.max.y += 0.5;
    g.boundingBox.min.y -= 0.5;
    g.boundingSphere.radius += 0.5;
  }
  return g;
}
