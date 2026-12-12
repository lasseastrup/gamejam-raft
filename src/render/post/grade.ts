// The colour grade as a 3D lookup table (docs/LOOK.md §1: each biome gets a palette and a grading LUT). Built here
// from a few numbers in src/render/look.ts rather than painted, so an agent can tune it with sliders and a biome is
// a handful of values. The table maps sRGB-encoded colour after tone mapping to the graded colour, also encoded.
import { Data3DTexture, LinearFilter, RGBAFormat, UnsignedByteType } from 'three';

export interface Grade {
  saturation: number;
  /** S-curve strength around mid grey. */
  contrast: number;
  /** Warm (+) or cool (−) white balance. */
  warmth: number;
  /** Cool shadows and warm highlights (+). */
  shadowTint: number;
}

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const toSrgb = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

export class GradeLut {
  readonly size: number;
  readonly texture: Data3DTexture;
  private readonly data: Uint8Array;
  private key = '';

  constructor(size = 32) {
    this.size = size;
    this.data = new Uint8Array(size * size * size * 4);
    this.texture = new Data3DTexture(this.data, size, size, size);
    this.texture.format = RGBAFormat;
    this.texture.type = UnsignedByteType;
    this.texture.magFilter = this.texture.minFilter = LinearFilter;
    this.texture.generateMipmaps = false;
    this.texture.unpackAlignment = 1;
  }

  /** Rebuilds the table if the grade changed. */
  update(g: Grade): void {
    const key = `${g.saturation},${g.contrast},${g.warmth},${g.shadowTint}`;
    if (key === this.key) return;
    this.key = key;
    const n = this.size;
    // White balance in linear light, keeping luminance.
    const wb = [1 + 0.55 * g.warmth, 1 + 0.05 * g.warmth, 1 - 0.75 * g.warmth];
    const wl = 0.2126 * wb[0] + 0.7152 * wb[1] + 0.0722 * wb[2];
    for (let b = 0; b < n; b++) {
      for (let gg = 0; gg < n; gg++) {
        for (let r = 0; r < n; r++) {
          let lr = toLinear(r / (n - 1)) * wb[0] / wl;
          let lg = toLinear(gg / (n - 1)) * wb[1] / wl;
          let lb = toLinear(b / (n - 1)) * wb[2] / wl;
          const y = 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
          // Split toning: shadows lean blue-teal, highlights lean warm, by how dark or bright the colour is.
          const shadow = Math.pow(1 - clamp01(y * 2.2), 2), light = clamp01((y - 0.35) * 1.6);
          lr *= 1 - 0.35 * g.shadowTint * shadow + 0.12 * g.shadowTint * light;
          lg *= 1 + 0.05 * g.shadowTint * shadow + 0.04 * g.shadowTint * light;
          lb *= 1 + 0.45 * g.shadowTint * shadow - 0.18 * g.shadowTint * light;
          // Saturation about the luminance.
          const y2 = 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
          lr = y2 + (lr - y2) * g.saturation;
          lg = y2 + (lg - y2) * g.saturation;
          lb = y2 + (lb - y2) * g.saturation;
          // Contrast as an S-curve on the encoded values, pivoting on mid grey.
          const curve = (c: number) => {
            const x = clamp01(toSrgb(Math.max(0, c)));
            const s = x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) * (1 - x);
            return clamp01(x + (s - x) * g.contrast * 2);
          };
          const o = ((b * n + gg) * n + r) * 4;
          this.data[o] = Math.round(curve(lr) * 255);
          this.data[o + 1] = Math.round(curve(lg) * 255);
          this.data[o + 2] = Math.round(curve(lb) * 255);
          this.data[o + 3] = 255;
        }
      }
    }
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}
