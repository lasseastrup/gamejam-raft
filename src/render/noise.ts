// Render-only noise: hills beyond the banks, scattering trees and rocks, the water's ripple texture. None of it
// affects what happens, so it may use Math freely; it is still seeded, so every run of a seed looks the same.
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, UnsignedByteType } from 'three';
import { Rng } from '../sim/core/rng.ts';

function hash(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iy, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise in [0, 1); `period` > 0 makes it tile every `period` units. */
export function valueNoise(x: number, y: number, seed = 0, period = 0): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const wrap = (v: number) => (period > 0 ? ((v % period) + period) % period : v);
  const x0 = wrap(ix), x1 = wrap(ix + 1), y0 = wrap(iy), y1 = wrap(iy + 1);
  const a = hash(x0, y0, seed), b = hash(x1, y0, seed), c = hash(x0, y1, seed), d = hash(x1, y1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** Fractal value noise in about [0, 1). */
export function fbm(x: number, y: number, octaves = 4, seed = 0): number {
  let sum = 0, amp = 0.5, norm = 0, f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise(x * f, y * f, seed + o * 17) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return sum / norm;
}

/**
 * A tileable ripple texture for the water: R and G hold the surface's slope (0.5 is flat), B a foam noise. The
 * ripples are a sum of sine waves with whole wave numbers, so the texture tiles exactly and looks like water rather
 * than blobs.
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
    const foam = (valueNoise((i / size) * 8, (j / size) * 8, seed, 8) * 0.6 + valueNoise((i / size) * 21, (j / size) * 21, seed + 3, 21) * 0.4);
    data[p * 4] = Math.round(127.5 + (sx[p] / maxSlope) * 127);
    data[p * 4 + 1] = Math.round(127.5 + (sy[p] / maxSlope) * 127);
    data[p * 4 + 2] = Math.round(foam * 255);
    data[p * 4 + 3] = 255;
  }
  const tex = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}
