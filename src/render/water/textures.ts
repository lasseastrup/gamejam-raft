// The water's procedural textures, made at load from seeded noise (nothing downloaded, nothing to license): the
// ripples' slopes, the foam's lace and the caustics' web. All of them tile, so the shader can slide them along the
// flow forever.
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RedFormat, RepeatWrapping, RGBAFormat, RGFormat, UnsignedByteType } from 'three';
import { Rng } from '../../sim/core/rng.ts';
import { valueNoise } from '../noise.ts';

function finish(tex: DataTexture, mipmaps = true): DataTexture {
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = mipmaps ? LinearMipmapLinearFilter : LinearFilter;
  tex.generateMipmaps = mipmaps;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Ripples: R and G hold the surface's slope (0.5 is flat), B a soft noise for breaking things up. The ripples are a
 * sum of sine waves with whole wave numbers, so the texture tiles exactly and looks like water rather than blobs.
 */
export function waterNormalTexture(size: number, seed = 11): DataTexture {
  const rng = new Rng(seed, 'render:water-normals');
  const waves: { kx: number; ky: number; amp: number; phase: number }[] = [];
  while (waves.length < 44) {
    const kx = rng.int(-22, 23), ky = rng.int(-22, 23);
    const k = Math.hypot(kx, ky);
    if (k < 2.5 || k > 22) continue;
    waves.push({ kx, ky, amp: 1 / Math.pow(k, 1.35), phase: rng.range(0, Math.PI * 2) });
  }
  const sx = new Float32Array(size * size);
  const sy = new Float32Array(size * size);
  let maxSlope = 0;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let gx = 0, gy = 0;
      for (const w of waves) {
        const a = (2 * Math.PI * (w.kx * i + w.ky * j)) / size + w.phase;
        const c = Math.cos(a) * w.amp * 2 * Math.PI;
        gx += c * w.kx;
        gy += c * w.ky;
      }
      sx[j * size + i] = gx;
      sy[j * size + i] = gy;
      maxSlope = Math.max(maxSlope, Math.abs(gx), Math.abs(gy));
    }
  }
  const data = new Uint8Array(size * size * 4);
  for (let p = 0; p < size * size; p++) {
    const i = p % size, j = Math.floor(p / size);
    const noise = valueNoise((i / size) * 8, (j / size) * 8, seed, 8) * 0.6 + valueNoise((i / size) * 21, (j / size) * 21, seed + 3, 21) * 0.4;
    data[p * 4] = Math.round(127.5 + (sx[p] / maxSlope) * 127);
    data[p * 4 + 1] = Math.round(127.5 + (sy[p] / maxSlope) * 127);
    data[p * 4 + 2] = Math.round(noise * 255);
    data[p * 4 + 3] = 255;
  }
  return finish(new DataTexture(data, size, size, RGBAFormat, UnsignedByteType));
}

/** Distances to the nearest and second-nearest of a jittered point per cell, on a grid that wraps every `cells`. */
export function worley(x: number, y: number, cells: number, rng: Float32Array, reach = 1): [number, number] {
  const ix = Math.floor(x), iy = Math.floor(y);
  let f1 = 9, f2 = 9;
  for (let oy = -reach; oy <= reach; oy++) {
    for (let ox = -reach; ox <= reach; ox++) {
      const cx = ix + ox, cy = iy + oy;
      const wx = ((cx % cells) + cells) % cells, wy = ((cy % cells) + cells) % cells;
      const k = (wy * cells + wx) * 2;
      const px = cx + rng[k], py = cy + rng[k + 1];
      const d = Math.hypot(px - x, py - y);
      if (d < f1) {
        f2 = f1;
        f1 = d;
      } else if (d < f2) f2 = d;
    }
  }
  return [f1, f2];
}

/**
 * Foam. R: bubbles packed in cells with lanes of clear water between patches (the waterfall's streaks and the spray
 * use it). G: the water's foam lace, a web along the borders of warped cells of two sizes, its threads wider in some
 * places than others and gathered into rafts by a slow noise. G is ranked (its values spread evenly over 0–1), so
 * keeping the texels above 1 − x covers x of the water: thin foam is a broken web, thicker foam a net with holes,
 * and thick foam a sheet with a few dark holes left, all from the one threshold.
 */
export function foamTexture(size: number, seed = 7): DataTexture {
  const rng = new Rng(seed, 'render:foam');
  const scales = [5, 13, 31];
  const points = scales.map((n) => Float32Array.from({ length: n * n * 2 }, () => rng.range(0.1, 0.9)));
  const laceRng = new Rng(seed, 'render:foam-lace');
  const BIG = 4, SMALL = 11;
  const lacePoints = [BIG, SMALL].map((n) => Float32Array.from({ length: n * n * 2 }, () => laceRng.range(0.05, 0.95)));
  const data = new Uint8Array(size * size * 2);
  const lace = new Float32Array(size * size);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const u = i / size, v = j / size;
      // Big patches with clear lanes between them.
      const [p1, p2] = worley(u * scales[0], v * scales[0], scales[0], points[0]);
      const patch = Math.min(1, (p2 - p1) * 1.6) * 0.55 + valueNoise(u * 6, v * 6, seed, 6) * 0.45;
      // Bubbles: bright rims, darker middles.
      const [b1] = worley(u * scales[1], v * scales[1], scales[1], points[1]);
      const bubbles = 1 - Math.min(1, b1 * 1.25) * 0.7;
      const [c1] = worley(u * scales[2], v * scales[2], scales[2], points[2]);
      const fine = 1 - Math.min(1, c1 * 1.3);
      const foam = patch * 0.62 + bubbles * 0.24 + fine * 0.14;
      data[(j * size + i) * 2] = Math.round(Math.max(0, Math.min(1, (foam - 0.18) * 1.45)) * 255);
      lace[j * size + i] = laceAt(u, v, seed, BIG, SMALL, lacePoints);
    }
  }
  // Rank the lace: the n-th smallest of N texels gets n / N.
  const order = Array.from(lace.keys()).sort((x, y) => lace[x] - lace[y]);
  for (let n = 0; n < order.length; n++) data[order[n] * 2 + 1] = Math.round((n / (order.length - 1)) * 255);
  const tex = new DataTexture(data, size, size, RGFormat, UnsignedByteType);
  return finish(tex);
}

/** The lace before ranking: high on the borders of warped cells, where foam gathers and lasts. */
function laceAt(u0: number, v0: number, seed: number, big: number, small: number, points: Float32Array[]): number {
  // Warped cells, so the web's meshes are curved and of many sizes rather than a tiling of polygons.
  const wu = (valueNoise(u0 * 5, v0 * 5, seed + 11, 5) - 0.5) + (valueNoise(u0 * 11, v0 * 11, seed + 13, 11) - 0.5) * 0.5;
  const wv = (valueNoise(u0 * 5, v0 * 5, seed + 12, 5) - 0.5) + (valueNoise(u0 * 11, v0 * 11, seed + 14, 11) - 0.5) * 0.5;
  const u = u0 + wu * 0.06, v = v0 + wv * 0.06;
  // Two cells' reach: with points this freely placed the second-nearest can lie past the next cell, and missing it
  // leaves straight seams along the cell grid.
  const [a1, a2] = worley(u * big, v * big, big, points[0], 2);
  const [b1, b2] = worley(u * small, v * small, small, points[1], 2);
  // Threads: wide in places, hair-thin in others.
  const w1 = 0.3 + 0.7 * valueNoise(u0 * 8, v0 * 8, seed + 5, 8);
  const w2 = 0.3 + 0.7 * valueNoise(u0 * 16, v0 * 16, seed + 6, 16);
  const web = Math.max(Math.exp(-(a2 - a1) / (0.16 * w1)), Math.exp(-(b2 - b1) / (0.12 * w2)) * 0.45);
  // Rafts: where the web gathers first; between them the water stays clear until the foam is thick.
  const rafts = valueNoise(u0 * 2, v0 * 2, seed + 7, 2) * 0.5 + valueNoise(u0 * 4, v0 * 4, seed + 8, 4) * 0.3 +
    valueNoise(u0 * 8, v0 * 8, seed + 10, 8) * 0.2;
  const t = Math.max(0, Math.min(1, (rafts - 0.32) / 0.36));
  const gather = 0.15 + 0.85 * t * t * (3 - 2 * t);
  return web * 0.75 * gather + rafts * 0.25;
}

/**
 * Caustics: parallel rays bent by a rippled surface and gathered on a plane below it. The ripples are whole-number
 * waves, so the web tiles. Stored as light / 4 (1 is the mean), so focused lines can be four times the average.
 */
export function causticsTexture(size: number, seed = 5): DataTexture {
  const rng = new Rng(seed, 'render:caustics');
  const waves: { kx: number; ky: number; amp: number; phase: number }[] = [];
  while (waves.length < 9) {
    const kx = rng.int(-6, 7), ky = rng.int(-6, 7);
    const k = Math.hypot(kx, ky);
    if (k < 2 || k > 6.5) continue;
    waves.push({ kx, ky, amp: 1 / (k * k), phase: rng.range(0, Math.PI * 2) });
  }
  const acc = new Float32Array(size * size);
  const rays = size * 2;
  // How far the bent rays travel, in tile widths per unit of slope: sets how sharply the lines focus.
  const reach = 0.0105;
  for (let j = 0; j < rays; j++) {
    for (let i = 0; i < rays; i++) {
      const u = (i + 0.5) / rays, v = (j + 0.5) / rays;
      let gx = 0, gy = 0;
      for (const w of waves) {
        const c = Math.cos(2 * Math.PI * (w.kx * u + w.ky * v) + w.phase) * w.amp * 2 * Math.PI;
        gx += c * w.kx;
        gy += c * w.ky;
      }
      const x = (u + gx * reach) * size, y = (v + gy * reach) * size;
      const x0 = Math.floor(x), y0 = Math.floor(y), tx = x - x0, ty = y - y0;
      const put = (xi: number, yi: number, w: number) => {
        const wx = ((xi % size) + size) % size, wy = ((yi % size) + size) % size;
        acc[wy * size + wx] += w;
      };
      put(x0, y0, (1 - tx) * (1 - ty));
      put(x0 + 1, y0, tx * (1 - ty));
      put(x0, y0 + 1, (1 - tx) * ty);
      put(x0 + 1, y0 + 1, tx * ty);
    }
  }
  // A light blur, so single texels do not sparkle.
  const blurred = new Float32Array(size * size);
  let sum = 0;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let s = 0;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const w = (ox === 0 ? 2 : 1) * (oy === 0 ? 2 : 1);
          s += acc[(((j + oy) % size + size) % size) * size + (((i + ox) % size + size) % size)] * w;
        }
      }
      blurred[j * size + i] = s / 16;
      sum += s / 16;
    }
  }
  const mean = sum / (size * size);
  const data = new Uint8Array(size * size);
  for (let p = 0; p < size * size; p++) data[p] = Math.round(Math.min(1, blurred[p] / mean / 4) * 255);
  return finish(new DataTexture(data, size, size, RedFormat, UnsignedByteType));
}
