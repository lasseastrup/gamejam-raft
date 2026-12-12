// The river field baked for the GPU (docs/LOOK.md §2, "one source of truth"): flow, turbulence and foam on a grid in
// river space, one texture layer per chunk of the ribbon. Each water fragment knows where it is along and across the
// river and reads the same field the sim samples for buoyancy and drag, so the ripples move exactly as fast as the
// water that carries the raft.
//
// Foam is the one thing not sampled straight from the field: white water made by rocks and rapids is carried on
// downstream and fades, so the bake marches down the river row by row, moving each row's foam along the flow into
// the next. That gives the trails behind boulders and the long white tongue below a rapid.
import { DataArrayTexture, DataUtils, HalfFloatType, LinearFilter, RGBAFormat } from 'three';
import { emptySample, type RiverField } from '../../sim/river/field.ts';
import { CHUNK_LENGTH, extendedCentre, type RibbonLayout } from './layout.ts';

export interface FieldOptions {
  /** m between rows along the river. */
  ds: number;
  /** Texels across the span. */
  cols: number;
}

export interface FieldBake {
  texture: DataArrayTexture;
  layout: RibbonLayout;
  /** Rows per layer (both chunk edges included, so neighbouring layers share a row and meet without a seam). */
  rows: number;
  cols: number;
  ds: number;
  /** ms the bake took. */
  ms: number;
}

/** s: how long white water lasts once the rock that made it is behind it. */
const FOAM_LIFE = 9;

/**
 * The field texture for a ribbon: RGBA half floats, R and G the flow (m/s, world x and z), B the turbulence (0–1), A
 * the foam (0–1).
 */
export function bakeField(river: RiverField, layout: RibbonLayout, opts: FieldOptions): FieldBake {
  const started = performance.now();
  const { ds, cols } = opts;
  const perChunk = Math.round(CHUNK_LENGTH / ds);
  const rows = perChunk + 1;
  const totalRows = layout.chunks * perChunk + 1;
  const W = layout.halfSpan;
  const dd = (2 * W) / (cols - 1);
  const sample = emptySample();
  const underFall = (s: number) => river.falls.some((f) => s >= f.s && s < f.s + 18);
  // The whole river first, row by row downstream (the foam needs the row above), then cut into layers.
  const grid = new Float32Array(totalRows * cols * 4);
  let foamPrev = new Float32Array(cols);
  let foamNext = new Float32Array(cols);
  const along = new Float32Array(cols);
  const across = new Float32Array(cols);
  let hint = -1;
  for (let r = 0; r < totalRows; r++) {
    const s = layout.s0 + r * ds;
    const c = extendedCentre(river, s);
    for (let k = 0; k < cols; k++) {
      const d = -W + k * dd;
      // Right of downstream is (-tz, tx).
      const x = c.x - c.tz * d, z = c.z + c.tx * d;
      river.sample(x, z, sample, hint);
      hint = sample.segment;
      const o = (r * cols + k) * 4;
      const wet = sample.inChannel;
      const fx = wet ? sample.flowX : 0, fz = wet ? sample.flowZ : 0;
      grid[o] = fx;
      grid[o + 1] = fz;
      grid[o + 2] = wet ? sample.turbulence : 0;
      along[k] = fx * c.tx + fz * c.tz;
      across[k] = fx * -c.tz + fz * c.tx;
      // Where white water starts: churned water by rocks, below falls and in rapids, and a fringe where fast water
      // runs thin. Plain fast water stays mostly clear: rapids whiten on their waves' crests (the shader's), not all over.
      const speed = Math.hypot(fx, fz);
      // On standing waves the shader whitens the crests itself (the troughs stay green), so the field adds less there.
      let churn = smooth(0.55, 1, sample.turbulence) * 0.8 * (sample.waveAmp > 0.05 ? 0.3 : 1);
      // Below a fall the water boils white for a few metres; from there the foam drifts off and thins to lace.
      if (wet && underFall(sample.s)) churn = Math.max(churn, smooth(0.3, 0.85, sample.turbulence));
      const thin = wet ? (1 - smooth(0.05, 0.35, sample.depth)) * smooth(0.6, 2.2, speed) * 0.5 : 0;
      grid[o + 3] = wet ? Math.max(churn, thin) : 0;
    }
    // Carry the row above's foam down along the flow: from where the water that is here now was one row ago.
    for (let k = 0; k < cols; k++) {
      const o = (r * cols + k) * 4;
      if (r === 0) {
        foamNext[k] = grid[o + 3];
        continue;
      }
      const va = Math.max(0.15, along[k]);
      const from = k - (across[k] / va) * (ds / dd);
      const k0 = Math.floor(from), t = from - k0;
      const at = (i: number) => foamPrev[Math.max(0, Math.min(cols - 1, i))];
      // A little sideways spread as it travels, so trails widen and soften.
      const carried = (at(k0 - 1) * 0.2 + at(k0) * 0.6 + at(k0 + 1) * 0.2) * (1 - t) +
        (at(k0) * 0.2 + at(k0 + 1) * 0.6 + at(k0 + 2) * 0.2) * t;
      const dt = ds / va;
      const kept = carried * Math.exp(-dt / FOAM_LIFE);
      const src = grid[o + 3];
      // White water carried down fades; it does not pile up where more is made, or every long rapid turns white.
      const foam = grid[o] === 0 && grid[o + 1] === 0 ? 0 : Math.max(src, kept);
      foamNext[k] = foam;
      grid[o + 3] = foam;
    }
    const swap = foamPrev;
    foamPrev = foamNext;
    foamNext = swap;
  }

  const data = new Uint16Array(layout.chunks * rows * cols * 4);
  for (let layer = 0; layer < layout.chunks; layer++) {
    for (let r = 0; r < rows; r++) {
      const g = (layer * perChunk + r) * cols * 4;
      const o = (layer * rows + r) * cols * 4;
      for (let i = 0; i < cols * 4; i++) data[o + i] = DataUtils.toHalfFloat(grid[g + i]);
    }
  }
  const texture = new DataArrayTexture(data, cols, rows, layout.chunks);
  texture.format = RGBAFormat;
  texture.type = HalfFloatType;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return { texture, layout, rows, cols, ds, ms: performance.now() - started };
}

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Where (s, d) falls in the field texture: u across, v along, and the layer. */
export function fieldCoords(bake: FieldBake, s: number, d: number): { u: number; v: number; layer: number } {
  const { layout, rows, cols, ds } = bake;
  const fromStart = s - layout.s0;
  const layer = Math.max(0, Math.min(layout.chunks - 1, Math.floor(fromStart / CHUNK_LENGTH)));
  const row = (fromStart - layer * CHUNK_LENGTH) / ds;
  const col = ((d + layout.halfSpan) / (2 * layout.halfSpan)) * (cols - 1);
  return { u: (col + 0.5) / cols, v: (row + 0.5) / rows, layer };
}
