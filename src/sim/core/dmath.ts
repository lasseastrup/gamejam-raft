// Transcendental functions computed the same way everywhere.
//
// The ECMAScript spec lets engines approximate Math.sin, Math.exp and their kin, and they do differ in the last bit
// (V8 ports fdlibm; JavaScriptCore calls the platform's libm). One bit is enough to send two replays of the same run
// apart, so the simulation never calls them: it uses these, written with + - * / and Math.sqrt only, which IEEE 754
// rounds exactly on every engine. The algorithms and constants are FreeBSD msun's (derived from Sun's fdlibm), so
// the results are within an ulp or so of the true value.

const view = new DataView(new ArrayBuffer(8));

function highWord(x: number): number {
  view.setFloat64(0, x);
  return view.getInt32(0);
}

function withHighWord(x: number, hi: number): number {
  view.setFloat64(0, x);
  view.setInt32(0, hi);
  return view.getFloat64(0);
}

/** 2^k for an integer k in the normal range [-1022, 1023], built from its bits. */
function pow2(k: number): number {
  view.setInt32(0, (k + 1023) << 20);
  view.setUint32(4, 0);
  return view.getFloat64(0);
}

export const PI = 3.141592653589793;
export const TAU = 6.283185307179586;
export const HALF_PI = 1.5707963267948966;

// ---- sin, cos ------------------------------------------------------------------------------------------------------

const S1 = -1.66666666666666324348e-1;
const S2 = 8.33333333332248946124e-3;
const S3 = -1.98412698298579493134e-4;
const S4 = 2.75573137070700676789e-6;
const S5 = -2.50507602534068634195e-8;
const S6 = 1.58969099521155010221e-10;

const C1 = 4.16666666666666019037e-2;
const C2 = -1.38888888888741095749e-3;
const C3 = 2.48015872894767294178e-5;
const C4 = -2.75573143513906633035e-7;
const C5 = 2.08757232129817482790e-9;
const C6 = -1.13596475577881948265e-11;

/** sin(x + y) for |x + y| <= pi/4, y the tail of a reduced argument (0 when there is none). */
function kernelSin(x: number, y: number, hasTail: boolean): number {
  const z = x * x;
  const w = z * z;
  const r = S2 + z * (S3 + z * S4) + z * w * (S5 + z * S6);
  const v = z * x;
  if (!hasTail) return x + v * (S1 + z * r);
  return x - ((z * (0.5 * y - v * r) - y) - v * S1);
}

/** cos(x + y) for |x + y| <= pi/4. */
function kernelCos(x: number, y: number): number {
  const z = x * x;
  let w = z * z;
  const r = z * (C1 + z * (C2 + z * C3)) + w * w * (C4 + z * (C5 + z * C6));
  const hz = 0.5 * z;
  w = 1 - hz;
  return w + (((1 - w) - hz) + (z * r - x * y));
}

const INV_PIO2 = 6.36619772367581382433e-1;
const PIO2_1 = 1.57079632673412561417;
const PIO2_2 = 6.07710050630396597660e-11;
const PIO2_2T = 2.02226624879595063154e-21;

/**
 * Reduces x by multiples of pi/2: x = n * pi/2 + (y0 + y1), with |y0 + y1| <= pi/4. Accurate for |x| up to
 * 2^20 * pi/2 (about 1.6e6), far beyond any angle in the game; beyond that it is still deterministic, just less exact.
 */
function reduce(x: number, out: { n: number; y0: number; y1: number }): void {
  const fn = Math.round(x * INV_PIO2);
  // Cody-Waite reduction with pi/2 split into three parts: msun's medium-size path with its second round always on,
  // which is good to about 118 bits. (Its first round alone would use pi/2's second part whole, 6.0771005065061922e-11.)
  const t = x - fn * PIO2_1;
  let w = fn * PIO2_2;
  const r = t - w;
  w = fn * PIO2_2T - ((t - r) - w);
  const y0 = r - w;
  out.n = fn;
  out.y0 = y0;
  out.y1 = (r - y0) - w;
}

const reduced = { n: 0, y0: 0, y1: 0 };

/** The quadrant 0..3 of an integer that may be negative. */
function quadrant(n: number): number {
  const q = n % 4;
  return q < 0 ? q + 4 : q;
}

export function sin(x: number): number {
  if (!(x === x) || x === Infinity || x === -Infinity) return NaN;
  if (Math.abs(x) <= 0.7853981633974483) return kernelSin(x, 0, false);
  reduce(x, reduced);
  const { y0, y1 } = reduced;
  switch (quadrant(reduced.n)) {
    case 0: return kernelSin(y0, y1, true);
    case 1: return kernelCos(y0, y1);
    case 2: return -kernelSin(y0, y1, true);
    default: return -kernelCos(y0, y1);
  }
}

export function cos(x: number): number {
  if (!(x === x) || x === Infinity || x === -Infinity) return NaN;
  if (Math.abs(x) <= 0.7853981633974483) return kernelCos(x, 0);
  reduce(x, reduced);
  const { y0, y1 } = reduced;
  switch (quadrant(reduced.n)) {
    case 0: return kernelCos(y0, y1);
    case 1: return -kernelSin(y0, y1, true);
    case 2: return -kernelCos(y0, y1);
    default: return kernelSin(y0, y1, true);
  }
}

export function tan(x: number): number {
  return sin(x) / cos(x);
}

// ---- atan, atan2, asin, acos ---------------------------------------------------------------------------------------

const ATAN_HI = [4.63647609000806093515e-1, 7.85398163397448278999e-1, 9.82793723247329054082e-1, 1.57079632679489655800];
const ATAN_LO = [2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17];
const AT = [
  3.33333333333329318027e-1, -1.99999999998764832476e-1, 1.42857142725034663711e-1, -1.11111104054623557880e-1,
  9.09088713343650656196e-2, -7.69187620504482999495e-2, 6.66107313738753120669e-2, -5.83357013379057348645e-2,
  4.97687799461593236017e-2, -3.65315727442169155270e-2, 1.62858201153657823623e-2,
];

export function atan(x: number): number {
  if (!(x === x)) return NaN;
  const negative = x < 0;
  let ax = Math.abs(x);
  if (ax >= 7.378697629483821e19) return negative ? -(ATAN_HI[3] + ATAN_LO[3]) : ATAN_HI[3] + ATAN_LO[3];
  let id = -1;
  if (ax < 0.4375) {
    if (ax < 7.450580596923828e-9) return x;
  } else if (ax < 1.1875) {
    if (ax < 0.6875) { id = 0; ax = (2 * ax - 1) / (2 + ax); } else { id = 1; ax = (ax - 1) / (ax + 1); }
  } else if (ax < 2.4375) {
    id = 2; ax = (ax - 1.5) / (1 + 1.5 * ax);
  } else {
    id = 3; ax = -1 / ax;
  }
  const v = id < 0 ? x : ax;
  const z = v * v;
  const w = z * z;
  const s1 = z * (AT[0] + w * (AT[2] + w * (AT[4] + w * (AT[6] + w * (AT[8] + w * AT[10])))));
  const s2 = w * (AT[1] + w * (AT[3] + w * (AT[5] + w * (AT[7] + w * AT[9]))));
  if (id < 0) return v - v * (s1 + s2);
  const r = ATAN_HI[id] - ((v * (s1 + s2) - ATAN_LO[id]) - v);
  return negative ? -r : r;
}

const PI_LO = 1.2246467991473531772e-16;

export function atan2(y: number, x: number): number {
  if (!(x === x) || !(y === y)) return NaN;
  if (y === 0) {
    // atan2(±0, +x) = ±0 and atan2(±0, -x) = ±pi, as Math.atan2 has it.
    if (x > 0 || (x === 0 && 1 / x > 0)) return y;
    return 1 / y > 0 || y > 0 ? PI : -PI;
  }
  if (x === 0) return y > 0 ? HALF_PI : -HALF_PI;
  if (x === Infinity || x === -Infinity || y === Infinity || y === -Infinity) {
    if (x === Infinity) return y === Infinity ? PI / 4 : y === -Infinity ? -PI / 4 : y > 0 ? 0 : -0;
    if (x === -Infinity) return y === Infinity ? 3 * PI / 4 : y === -Infinity ? -3 * PI / 4 : y > 0 ? PI : -PI;
    return y > 0 ? HALF_PI : -HALF_PI;
  }
  const z = atan(Math.abs(y / x));
  if (x > 0) return y >= 0 ? z : -z;
  return y >= 0 ? PI - (z - PI_LO) : (z - PI_LO) - PI;
}

export function asin(x: number): number {
  if (x > 1 || x < -1) return NaN;
  return atan2(x, Math.sqrt((1 - x) * (1 + x)));
}

export function acos(x: number): number {
  if (x > 1 || x < -1) return NaN;
  return atan2(Math.sqrt((1 - x) * (1 + x)), x);
}

// ---- exp, log, pow -------------------------------------------------------------------------------------------------

const LN2_HI = 6.93147180369123816490e-1;
const LN2_LO = 1.90821492927058770002e-10;
const INV_LN2 = 1.44269504088896338700;
const P1 = 1.66666666666666019037e-1;
const P2 = -2.77777777770155933842e-3;
const P3 = 6.61375632143793436117e-5;
const P4 = -1.65339022054652515390e-6;
const P5 = 4.13813679705723846039e-8;

export function exp(x: number): number {
  if (!(x === x)) return NaN;
  if (x > 709.782712893384) return Infinity;
  if (x < -745.1332191019411) return 0;
  const ax = Math.abs(x);
  let hi = 0, lo = 0, k = 0;
  if (ax > 0.34657359027997264) {
    if (ax < 1.0397207708399179) {
      hi = x > 0 ? x - LN2_HI : x + LN2_HI;
      lo = x > 0 ? LN2_LO : -LN2_LO;
      k = x > 0 ? 1 : -1;
    } else {
      k = Math.trunc(INV_LN2 * x + (x > 0 ? 0.5 : -0.5));
      hi = x - k * LN2_HI;
      lo = k * LN2_LO;
    }
    x = hi - lo;
  } else if (ax < 3.725290298461914e-9) {
    return 1 + x;
  }
  const t = x * x;
  const c = x - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
  if (k === 0) return 1 - ((x * c) / (c - 2) - x);
  const y = 1 - ((lo - (x * c) / (2 - c)) - hi);
  if (k >= -1021) return k === 1024 ? y * 2 * pow2(1023) : y * pow2(k);
  return y * pow2(k + 1000) * pow2(-1000);
}

const TWO54 = 1.80143985094819840000e16;
const LG1 = 6.666666666666735130e-1;
const LG2 = 3.999999999940941908e-1;
const LG3 = 2.857142874366239149e-1;
const LG4 = 2.222219843214978396e-1;
const LG5 = 1.818357216161805012e-1;
const LG6 = 1.531383769920937332e-1;
const LG7 = 1.479819860511658591e-1;

export function log(x: number): number {
  if (!(x === x) || x < 0) return NaN;
  if (x === 0) return -Infinity;
  if (x === Infinity) return Infinity;
  let hx = highWord(x);
  let k = 0;
  if (hx < 0x00100000) {
    // Subnormal: scale up first.
    k -= 54;
    x *= TWO54;
    hx = highWord(x);
  }
  k += (hx >> 20) - 1023;
  hx &= 0x000fffff;
  const i0 = (hx + 0x95f64) & 0x100000;
  x = withHighWord(x, hx | (i0 ^ 0x3ff00000)); // x or x/2, in [sqrt(2)/2, sqrt(2))
  k += i0 >> 20;
  const f = x - 1;
  const dk = k;
  if ((0x000fffff & (2 + hx)) < 3) {
    if (f === 0) return k === 0 ? 0 : dk * LN2_HI + dk * LN2_LO;
    const R = f * f * (0.5 - 0.33333333333333333 * f);
    return k === 0 ? f - R : dk * LN2_HI - ((R - dk * LN2_LO) - f);
  }
  const s = f / (2 + f);
  const z = s * s;
  let i = hx - 0x6147a;
  const w = z * z;
  const j = 0x6b851 - hx;
  const t1 = w * (LG2 + w * (LG4 + w * LG6));
  const t2 = z * (LG1 + w * (LG3 + w * (LG5 + w * LG7)));
  i |= j;
  const R = t2 + t1;
  if (i > 0) {
    const hfsq = 0.5 * f * f;
    return k === 0 ? f - (hfsq - s * (hfsq + R)) : dk * LN2_HI - ((hfsq - (s * (hfsq + R) + dk * LN2_LO)) - f);
  }
  return k === 0 ? f - s * (f - R) : dk * LN2_HI - ((s * (f - R) - dk * LN2_LO) - f);
}

/** x^y. Exact for small integer y; exp(y log x) otherwise, which is within a few ulps for game-sized values. */
export function pow(x: number, y: number): number {
  if (y === 0) return 1;
  if (Number.isInteger(y) && Math.abs(y) <= 64) {
    let result = 1;
    let base = y < 0 ? 1 / x : x;
    let e = Math.abs(y);
    while (e > 0) {
      if (e & 1) result *= base;
      base *= base;
      e >>= 1;
    }
    return result;
  }
  if (x < 0) return Number.isInteger(y) ? (Math.abs(y) % 2 === 1 ? -1 : 1) * exp(y * log(-x)) : NaN;
  if (x === 0) return y > 0 ? 0 : Infinity;
  return exp(y * log(x));
}

export function hypot(a: number, b: number): number {
  return Math.sqrt(a * a + b * b);
}

export function tanh(x: number): number {
  if (x > 20) return 1;
  if (x < -20) return -1;
  const e = exp(2 * x);
  return (e - 1) / (e + 1);
}

/** Wraps an angle into (-pi, pi]. */
export function wrapAngle(a: number): number {
  const w = a - TAU * Math.floor((a + PI) / TAU);
  return w === -PI ? PI : w;
}
