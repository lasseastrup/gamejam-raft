// The water's mesh: one grid per chunk of the ribbon, rows along the river and columns across it. Every vertex
// carries where it is in the river (s, d) and where that falls in the field texture, so the fragment shader reads the
// field at its own place in the river.
import { BufferAttribute, BufferGeometry } from 'three';
import { emptySample, type RiverField } from '../../sim/river/field.ts';
import { fieldCoords, type FieldBake } from './field.ts';
import { CHUNK_LENGTH, extendedCentre, extendedHalfWidth, SKIRT } from './layout.ts';

export interface ChunkOptions {
  /** m between rows. */
  step: number;
  /** Columns across. */
  cols: number;
}

/** The mesh of chunk `index`: from s0 + index × CHUNK_LENGTH, one chunk long. */
export function chunkGeometry(river: RiverField, bake: FieldBake, index: number, opts: ChunkOptions): BufferGeometry {
  const { step, cols } = opts;
  const rows = Math.round(CHUNK_LENGTH / step);
  const s0 = bake.layout.s0 + index * CHUNK_LENGTH;
  const sample = emptySample();
  const n = (rows + 1) * (cols + 1);
  const pos = new Float32Array(n * 3);
  const field = new Float32Array(n * 3);
  const sd = new Float32Array(n * 2);
  const depth = new Float32Array(n);
  let hint = -1;
  for (let r = 0; r <= rows; r++) {
    // The last row sits exactly on the next chunk's first, so the two meet without a crack.
    const s = s0 + r * step;
    const c = extendedCentre(river, s);
    const hw = extendedHalfWidth(river, s) + SKIRT;
    for (let k = 0; k <= cols; k++) {
      const d = -hw + (2 * hw * k) / cols;
      // Right of downstream is (-tz, tx).
      const x = c.x - c.tz * d, z = c.z + c.tx * d;
      river.sample(x, z, sample, hint);
      hint = sample.segment;
      const v = r * (cols + 1) + k;
      pos[v * 3] = x;
      pos[v * 3 + 1] = sample.surfaceY;
      pos[v * 3 + 2] = z;
      const at = fieldCoords(bake, s0 + Math.min(r * step, CHUNK_LENGTH - 1e-4), d);
      // The layer is the chunk's own, even on its last row (which the next layer starts with).
      at.v = ((r * step) / bake.ds + 0.5) / bake.rows;
      field[v * 3] = at.u;
      field[v * 3 + 1] = at.v;
      field[v * 3 + 2] = index;
      sd[v * 2] = s;
      sd[v * 2 + 1] = d;
      depth[v] = sample.inChannel ? sample.depth : 0;
    }
  }
  const index32 = new Uint32Array(rows * cols * 6);
  let i = 0;
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k++) {
      // Rows run downstream and columns to the right of it, so this order faces up. A reversed winding culls the
      // whole river without an error: look at a picture after touching this.
      const a = r * (cols + 1) + k, b = a + 1, c = a + cols + 1, d = c + 1;
      index32[i++] = a; index32[i++] = b; index32[i++] = c;
      index32[i++] = b; index32[i++] = d; index32[i++] = c;
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('aField', new BufferAttribute(field, 3));
  g.setAttribute('aRiver', new BufferAttribute(sd, 2));
  // The channel's depth, for passes that need to know where the water is without the scene (the wake simulation).
  g.setAttribute('aDepth', new BufferAttribute(depth, 1));
  g.setIndex(new BufferAttribute(index32, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}
