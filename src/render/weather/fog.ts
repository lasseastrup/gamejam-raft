// Fog banks (docs/LOOK.md §3): the sim's banks (spans of river, Snapshot.weather.fog) drawn as fog lying on the water
// in the composite pass. Each bank is a row of soft blobs along the river's centreline, each a Gaussian of density,
// wide across the river and shallow over the water, so the fog follows the river round its bends. The light a view
// ray loses to them is integrated in closed form (an anisotropic Gaussian along a line is an erf), for the sky's
// pixels too, so a bank ahead stands as a pale wall against the hills and the sky, and from inside one the near
// river stays clear while the far one greys out.
import { Vector4 } from 'three';
import type { RiverField } from '../../sim/river/field.ts';
import type { FogBank } from '../../sim/weather/weather.ts';

/** The most blobs the composite takes (the nearest to the camera, when more are near). */
export const MAX_FOG_BLOBS = 24;
/** m along the river between a bank's blobs, and their spread across it and up from the water (σ). */
const SPACING = 20;
export const FOG_SIGMA = { across: 15, up: 12 } as const;
/** m above the water where a blob is thickest: fog lies on the river, thinning upward, deep enough to stand in. */
const LIFT = 2;
/**
 * The sum of a row of Gaussians `SPACING` apart, through their middles, is about √(2π)·σ/SPACING times one's peak:
 * a blob's peak is set so the bank's heart has the density asked for.
 */
const ROW = Math.sqrt(2 * Math.PI) * FOG_SIGMA.across / SPACING;
/**
 * The fog thins round the raft, by this share at its heart and over about this many metres (m), so that from inside
 * a bank the raft and the river just ahead still show: a bank hides the distance, never the raft.
 */
const CLEARING = { share: 0.55, radius: 40 } as const;

/** The composite's GLSL: optical depth of the fog banks along a ray (the uniforms come from FogBlobs). */
export const FOG_GLSL = /* glsl */ `
#define MAX_FOG_BLOBS ${MAX_FOG_BLOBS}
uniform vec4 uFogBlobs[MAX_FOG_BLOBS];
uniform int uFogCount;
uniform vec2 uFogSigma;
uniform vec3 uFogBankColor;

// erf to within 2e-4 (Winitzki's approximation).
float fogErf(float x) {
  float x2 = x * x;
  float a = 0.147;
  float e = sqrt(1.0 - exp(-x2 * (1.2732395 + a * x2) / (1.0 + a * x2)));
  return x < 0.0 ? -e : e;
}

// The fog banks' optical depth from eye along the unit vector dir for len metres: each blob's density
// w·exp(-(dx²+dz²)/2σa² - dy²/2σu²) integrated along the ray, in closed form.
float fogBanks(vec3 eye, vec3 dir, float len) {
  float tau = 0.0;
  vec3 inv = vec3(1.0 / uFogSigma.x, 1.0 / uFogSigma.y, 1.0 / uFogSigma.x);
  vec3 e = dir * inv;
  float a = dot(e, e);
  float ra = inversesqrt(a);
  for (int i = 0; i < MAX_FOG_BLOBS; i++) {
    if (i >= uFogCount) break;
    vec4 blob = uFogBlobs[i];
    vec3 q = (eye - blob.xyz) * inv;
    float b = dot(q, e);
    float c = dot(q, q);
    // |q + t e|² = a (t + b/a)² + c - b²/a.
    float miss = c - b * b / a;
    if (miss > 18.0) continue;
    float k = sqrt(0.5 * a);
    float span = fogErf(k * (len + b / a)) - fogErf(k * (b / a));
    tau += blob.w * exp(-0.5 * miss) * 1.2533141 * ra * span;
  }
  return tau;
}
`;

/** The blobs for the banks near the raft, for the composite's uniforms. */
export class FogBlobs {
  readonly blobs: Vector4[] = Array.from({ length: MAX_FOG_BLOBS }, () => new Vector4());
  count = 0;
  private all: { x: number; y: number; z: number; w: number }[] = [];
  private key = '';

  /**
   * Lays the banks' blobs along the river (only when the banks near change), `thick` the density 1 stands for (1/m),
   * the nearest to the eye first, thinned round the raft at (raftX, raftZ).
   */
  set(river: RiverField, banks: readonly FogBank[], thick: number, eyeX: number, eyeZ: number, raftX: number, raftZ: number): void {
    const key = banks.map((b) => `${b.s0.toFixed(1)}:${b.s1.toFixed(1)}:${b.density.toFixed(3)}`).join('|') + `@${thick}`;
    if (key !== this.key) {
      this.key = key;
      this.all = [];
      for (const b of banks) {
        // Blobs from just inside each end, so the bank thins out over its first and last few tens of metres.
        const n = Math.max(1, Math.round((b.s1 - b.s0) / SPACING));
        const step = (b.s1 - b.s0) / n;
        for (let k = 0; k < n; k++) {
          const s = Math.max(0, Math.min(river.length, b.s0 + step * (k + 0.5)));
          const c = river.centre(s);
          this.all.push({ x: c.x, y: c.y + LIFT, z: c.z, w: (thick * b.density) / ROW });
        }
      }
    }
    // The nearest to the camera, when there are more than the composite takes.
    const all = this.all;
    if (all.length > MAX_FOG_BLOBS) all.sort((p, q) => (p.x - eyeX) ** 2 + (p.z - eyeZ) ** 2 - ((q.x - eyeX) ** 2 + (q.z - eyeZ) ** 2));
    this.count = Math.min(all.length, MAX_FOG_BLOBS);
    const r2 = CLEARING.radius * CLEARING.radius;
    for (let i = 0; i < this.count; i++) {
      const b = all[i];
      const clear = 1 - CLEARING.share * Math.exp(-((b.x - raftX) ** 2 + (b.z - raftZ) ** 2) / r2);
      this.blobs[i].set(b.x, b.y, b.z, b.w * clear);
    }
  }
}
