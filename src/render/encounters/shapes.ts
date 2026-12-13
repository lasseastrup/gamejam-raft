// A small kit for the encounters' models (render/encounters): primitives placed, turned and painted in vertex
// colours, then merged into one geometry, so each model costs one draw. Colours are given as they look (sRGB).
import {
  BoxGeometry, type BufferGeometry, Color, CylinderGeometry, Euler, Float32BufferAttribute, IcosahedronGeometry,
  Matrix4, Quaternion, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Rng } from '../../sim/core/rng.ts';

/** A colour as it looks, [r, g, b] in 0–1 sRGB. */
export type Rgb = readonly [number, number, number];

export function rgb(c: Rgb, k = 1): Color {
  return new Color().setRGB(c[0] * k, c[1] * k, c[2] * k, SRGBColorSpace);
}

const m4 = new Matrix4();
const q4 = new Quaternion();
const e3 = new Euler();
const p3 = new Vector3();
const s3 = new Vector3();
const n3 = new Vector3();

/** Where a part goes: its middle, its turn (x, y, z in that order, radians) and its scale. */
export interface At {
  x?: number;
  y?: number;
  z?: number;
  rx?: number;
  ry?: number;
  rz?: number;
}

/**
 * Parts of one model in its own frame. Each is painted one colour, darkened toward its underside by `shade` (a share)
 * so round things read round under the soft light, and the lot merges into one geometry.
 */
export class Parts {
  private readonly list: BufferGeometry[] = [];
  /** The frame later parts are placed in (a limb's, a goods pile's), on top of their own placing. */
  frame = new Matrix4();

  /** Places, paints and keeps a primitive. */
  add(g: BufferGeometry, color: Rgb, at: At = {}, scale?: [number, number, number], shade = 0.12): this {
    const flat = g.index ? g.toNonIndexed() : g;
    if (flat !== g) g.dispose();
    flat.deleteAttribute('uv');
    flat.applyMatrix4(m4.compose(p3.set(at.x ?? 0, at.y ?? 0, at.z ?? 0), q4.setFromEuler(e3.set(at.rx ?? 0, at.ry ?? 0, at.rz ?? 0)),
      scale ? s3.set(scale[0], scale[1], scale[2]) : s3.set(1, 1, 1)));
    flat.applyMatrix4(this.frame);
    const base = rgb(color);
    const normals = flat.getAttribute('normal');
    const n = flat.getAttribute('position').count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      n3.fromBufferAttribute(normals, i);
      const k = 1 - shade * (0.5 - 0.5 * n3.y);
      colors[i * 3] = base.r * k;
      colors[i * 3 + 1] = base.g * k;
      colors[i * 3 + 2] = base.b * k;
    }
    flat.setAttribute('color', new Float32BufferAttribute(colors, 3));
    this.list.push(flat);
    return this;
  }

  box(color: Rgb, w: number, h: number, l: number, at: At = {}, shade = 0.08): this {
    return this.add(new BoxGeometry(w, h, l), color, at, undefined, shade);
  }

  /** An ellipsoid with radii (rx, ry, rz). */
  ball(color: Rgb, rx: number, ry: number, rz: number, at: At = {}, detail = 1, shade = 0.12): this {
    const g = new SphereGeometry(1, Math.round(12 * detail), Math.round(9 * detail));
    return this.add(g, color, at, [rx, ry, rz], shade);
  }

  /** A cylinder along y, `r1` at the top and `r2` at the bottom. */
  rod(color: Rgb, r1: number, r2: number, h: number, at: At = {}, sides = 10, shade = 0.08): this {
    return this.add(new CylinderGeometry(r1, r2, h, sides), color, at, undefined, shade);
  }

  /** A ring in the xy plane (turn it into place), radius `r` and tube `t`. */
  ring(color: Rgb, r: number, t: number, at: At = {}, arc = Math.PI * 2): this {
    return this.add(new TorusGeometry(r, t, 6, 20, arc), color, at, undefined, 0.05);
  }

  /** A rounded rock of radius `r`, squashed by `squash`, its faces nudged by seeded noise. */
  rock(color: Rgb, r: number, squash: number, seed: number, at: At = {}): this {
    const g = new IcosahedronGeometry(1, 2);
    const pos = g.getAttribute('position');
    const rng = new Rng(seed, 'render:rock');
    // Nudge shared corners alike, so the rock stays closed: by position, rounded.
    const nudge = new Map<string, number>();
    for (let i = 0; i < pos.count; i++) {
      p3.fromBufferAttribute(pos, i);
      const key = `${p3.x.toFixed(3)},${p3.y.toFixed(3)},${p3.z.toFixed(3)}`;
      let k = nudge.get(key);
      if (k === undefined) nudge.set(key, (k = rng.range(0.86, 1.1)));
      p3.multiplyScalar(k);
      // A flatter top to sit on.
      if (p3.y > 0.55) p3.y = 0.55 + (p3.y - 0.55) * 0.35;
      pos.setXYZ(i, p3.x, p3.y, p3.z);
    }
    g.computeVertexNormals();
    return this.add(g, color, at, [r, r * squash, r], 0.3);
  }

  /** Everything added so far, as one geometry (null if nothing was). */
  merge(): BufferGeometry | null {
    if (!this.list.length) return null;
    const g = mergeGeometries(this.list);
    for (const p of this.list) p.dispose();
    this.list.length = 0;
    g.computeBoundingSphere();
    return g;
  }
}

/** A frame: placed at (x, y, z), turned (rx, ry, rz) in that order. */
export function frameAt(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): Matrix4 {
  return new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz)), new Vector3(1, 1, 1));
}
