// Sky.js's scattering model (Preetham, as three.js r187 writes it) on the CPU, without clouds or the sun's disc. It
// gives the fog's colour and the sky's light in the same units the sky is drawn in, so the haze matches the horizon
// and the water's ambient light matches the sky it reflects.

export interface SkyParams {
  turbidity: number;
  rayleigh: number;
  mieCoefficient: number;
  mieDirectionalG: number;
}

export type RGB = [number, number, number];

const TOTAL_RAYLEIGH: RGB = [5.804542996261093e-6, 1.3562911419845635e-5, 3.0265902468824876e-5];
const MIE_CONST: RGB = [1.8399918514433978e14, 2.7798023919660528e14, 4.0790479543861094e14];
const CUTOFF_ANGLE = 1.6110731556870734;
const STEEPNESS = 1.5;
const EE = 1000;
const NIGHT_TINT: RGB = [0, 0.0003, 0.00075];

function sunIntensity(cosZenith: number): number {
  const c = Math.max(-1, Math.min(1, cosZenith));
  return EE * Math.max(0, 1 - Math.exp(-((CUTOFF_ANGLE - Math.acos(c)) / STEEPNESS)));
}

/** The sky's radiance looking along the unit vector `dir`, with the sun along the unit vector `sun`. */
export function skyRadiance(dir: { x: number; y: number; z: number }, sun: { x: number; y: number; z: number }, p: SkyParams): RGB {
  const sunE = sunIntensity(sun.y);
  const mieC = 0.434 * (0.2 * p.turbidity * 10e-18);
  const zenith = Math.acos(Math.max(0, dir.y));
  const inv = 1 / (Math.cos(zenith) + 0.15 * Math.pow(93.885 - (zenith * 180) / Math.PI, -1.253));
  const sR = 8.4e3 * inv, sM = 1.25e3 * inv;
  const cosTheta = dir.x * sun.x + dir.y * sun.y + dir.z * sun.z;
  const rPhase = 0.05968310365946075 * (1 + (cosTheta * 0.5 + 0.5) ** 2);
  const g = p.mieDirectionalG, g2 = g * g;
  const mPhase = 0.07957747154594767 * ((1 - g2) / Math.pow(1 - 2 * g * cosTheta + g2, 1.5));
  const low = Math.max(0, Math.min(1, Math.pow(1 - sun.y, 5)));
  const out: RGB = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const betaR = TOTAL_RAYLEIGH[i] * p.rayleigh;
    const betaM = mieC * MIE_CONST[i] * p.mieCoefficient;
    const fex = Math.exp(-(betaR * sR + betaM * sM));
    const ratio = (betaR * rPhase + betaM * mPhase) / (betaR + betaM);
    let lin = Math.pow(sunE * ratio * (1 - fex), 1.5);
    lin *= 1 + (Math.pow(sunE * ratio * fex, 0.5) - 1) * low;
    out[i] = (lin + 0.1 * fex) * 0.04 + NIGHT_TINT[i];
  }
  return out;
}

/** The sky's mean radiance along the horizon (a degree up), all the way round: the colour distance fades into. */
export function horizonRadiance(sun: { x: number; y: number; z: number }, p: SkyParams): RGB {
  const sum: RGB = [0, 0, 0];
  const n = 16;
  const el = (1.5 * Math.PI) / 180;
  for (let k = 0; k < n; k++) {
    const az = (2 * Math.PI * k) / n;
    const c = skyRadiance({ x: Math.cos(az) * Math.cos(el), y: Math.sin(el), z: Math.sin(az) * Math.cos(el) }, sun, p);
    for (let i = 0; i < 3; i++) sum[i] += c[i] / n;
  }
  return sum;
}

/** The light the sky (without the sun) puts on a level surface: its radiance times cos, over the upper hemisphere. */
export function skyIrradiance(sun: { x: number; y: number; z: number }, p: SkyParams): RGB {
  const sum: RGB = [0, 0, 0];
  const rings = 8, n = 16;
  for (let r = 0; r < rings; r++) {
    // Even steps in sin(elevation) weight each ring by its share of the cosine-weighted hemisphere.
    const y = (r + 0.5) / rings;
    const el = Math.asin(y);
    for (let k = 0; k < n; k++) {
      const az = (2 * Math.PI * k) / n;
      const c = skyRadiance({ x: Math.cos(az) * Math.cos(el), y, z: Math.sin(az) * Math.cos(el) }, sun, p);
      // ∫ L cosθ dω with dω = d(sinθ) dφ: each sample stands for (1/rings) × (2π/n) of it.
      for (let i = 0; i < 3; i++) sum[i] += c[i] * y * (1 / rings) * ((2 * Math.PI) / n);
    }
  }
  return sum;
}
