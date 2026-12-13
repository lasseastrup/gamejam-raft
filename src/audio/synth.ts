// Every sound of the first audio pass, made in code (docs/LOOK.md §6, docs/ASSETS.md): short one-shots and the noise
// the river's layers are filtered from. Each is a few damped sines and shaped noise, written into a Float32Array at
// load, so nothing is downloaded and nothing needs a licence. Pure functions of a sample rate and a seed: the same
// sound every load, and tests can check them in Node.

export type Samples = Float32Array<ArrayBuffer>;

/** A small seeded generator (mulberry32): the page's sounds never touch the sim's streams. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TAU = Math.PI * 2;

/** A biquad filter (the RBJ cookbook's), run sample by sample; its frequency may move as it runs. */
class Biquad {
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private z1 = 0;
  private z2 = 0;
  private readonly kind: 'lowpass' | 'highpass' | 'bandpass';
  private readonly sr: number;

  constructor(kind: 'lowpass' | 'highpass' | 'bandpass', freq: number, q: number, sr: number) {
    this.kind = kind;
    this.sr = sr;
    this.set(freq, q);
  }

  set(freq: number, q: number): void {
    const w = (TAU * Math.min(freq, this.sr * 0.45)) / this.sr;
    const cos = Math.cos(w), alpha = Math.sin(w) / (2 * q);
    const a0 = 1 + alpha;
    let b0: number, b1: number, b2: number;
    if (this.kind === 'lowpass') {
      b0 = (1 - cos) / 2;
      b1 = 1 - cos;
      b2 = b0;
    } else if (this.kind === 'highpass') {
      b0 = (1 + cos) / 2;
      b1 = -(1 + cos);
      b2 = b0;
    } else {
      b0 = alpha;
      b1 = 0;
      b2 = -alpha;
    }
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = (-2 * cos) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  run(x: number): number {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

function buffer(seconds: number, sr: number): Samples {
  return new Float32Array(Math.max(1, Math.round(seconds * sr)));
}

/** Scales a sound so its loudest sample is `peak`. */
function normalize(out: Samples, peak = 0.9): Samples {
  let max = 0;
  for (let i = 0; i < out.length; i++) max = Math.max(max, Math.abs(out[i]));
  if (max > 0) {
    const k = peak / max;
    for (let i = 0; i < out.length; i++) out[i] *= k;
  }
  // A few milliseconds of fade at the end, so a sound cut short never clicks.
  const fade = Math.min(out.length, 64);
  for (let i = 0; i < fade; i++) out[out.length - 1 - i] *= i / fade;
  return out;
}

/** Adds a damped sine: frequency f (Hz), from f to f1 exponentially over `glide` s, decaying with time constant tau. */
function tone(out: Samples, sr: number, at: number, f: number, amp: number, tau: number, f1 = f, glide = 0.1, attack = 0.002): void {
  const start = Math.round(at * sr);
  const len = Math.min(out.length - start, Math.round(tau * 7 * sr));
  // Stepped multiplicatively, not computed per sample: the whole bank is made in a few frames, on phones too.
  const decay = Math.exp(-1 / (tau * sr));
  const glideN = glide > 0 && f1 !== f ? Math.max(1, Math.round(glide * sr)) : 0;
  const ratio = glideN > 0 ? Math.pow(f1 / f, 1 / glideN) : 1;
  const attackN = Math.max(1, attack * sr);
  const k = TAU / sr;
  let env = amp;
  if (glideN === 0) {
    // A steady pitch: the sine by recurrence (y[n] = 2 cos w · y[n-1] - y[n-2]), a multiply and a subtract a sample.
    const w = k * f, c = 2 * Math.cos(w);
    let y0 = 0, y1 = Math.sin(w);
    for (let i = 0; i < len; i++) {
      out[start + i] += y1 * env * (i < attackN ? i / attackN : 1);
      const y2 = c * y1 - y0;
      y0 = y1;
      y1 = y2;
      env *= decay;
    }
    return;
  }
  let phase = 0, freq = f;
  for (let i = 0; i < len; i++) {
    phase += k * freq;
    if (i < glideN) freq *= ratio;
    out[start + i] += Math.sin(phase) * env * (i < attackN ? i / attackN : 1);
    env *= decay;
  }
}

/** Adds filtered noise with an envelope: `env(t)` for t in seconds from `at`. */
function noise(
  out: Samples, sr: number, r: () => number, at: number, seconds: number, env: (t: number) => number,
  filter: { kind: 'lowpass' | 'highpass' | 'bandpass'; f: (t: number) => number; q: number } | null, amp = 1,
): void {
  const start = Math.round(at * sr);
  const len = Math.min(out.length - start, Math.round(seconds * sr));
  const bq = filter ? new Biquad(filter.kind, filter.f(0), filter.q, sr) : null;
  // The envelope and the filter move every 16 samples (half a millisecond), the envelope eased between.
  const BLOCK = 16;
  let e0 = env(0);
  for (let b = 0; b < len; b += BLOCK) {
    const e1 = env((b + BLOCK) / sr);
    if (bq && filter && b > 0 && (b & 31) === 0) bq.set(filter.f(b / sr), filter.q);
    const n = Math.min(BLOCK, len - b);
    for (let j = 0; j < n; j++) {
      const x = r() * 2 - 1;
      out[start + b + j] += (bq ? bq.run(x) : x) * (e0 + (e1 - e0) * (j / BLOCK)) * amp;
    }
    e0 = e1;
  }
}

/** A wooden knock: a few modes of a log, each damped. `pitch` scales them all. */
function wood(out: Samples, sr: number, r: () => number, at: number, pitch: number, amp: number, long = 1): void {
  const modes: [number, number, number][] = [[118, 0.15, 0.8], [252, 0.08, 0.5], [445, 0.045, 0.32], [810, 0.025, 0.18]];
  for (const [f, tau, a] of modes) tone(out, sr, at, f * pitch * (0.95 + r() * 0.1), a * amp, tau * long);
  noise(out, sr, r, at, 0.012, (t) => Math.exp(-t / 0.003), { kind: 'bandpass', f: () => 2600 * pitch, q: 1.2 }, 0.45 * amp);
}

/** Water: a body of noise falling in pitch, a low plunk and droplets after, all by size (0 a pebble, 1 a raft). */
export function splash(sr: number, size: number, seed: number): Samples {
  const r = rng(seed);
  const d = 0.24 + 0.75 * size;
  const out = buffer(d, sr);
  const f0 = 2600 - 1300 * size, f1 = 330 + 160 * (1 - size);
  const decay = 0.05 + 0.2 * size;
  noise(out, sr, r, 0, d, (t) => Math.min(1, t / 0.004) * (0.7 * Math.exp(-t / decay) + 0.3 * Math.exp(-t / (d * 0.4))),
    { kind: 'bandpass', f: (t) => f0 + (f1 - f0) * Math.pow(Math.min(1, t / (d * 0.7)), 0.6), q: 0.9 });
  if (size > 0.25) tone(out, sr, 0.004, 150, 0.55 * size, 0.07, 52, 0.12);
  const drops = 4 + Math.floor(14 * size);
  for (let k = 0; k < drops; k++) {
    const at = 0.03 + Math.pow(r(), 1.5) * (d - 0.08);
    const f = 800 + r() * 2300;
    tone(out, sr, at, f, 0.22 * (1 - at / d) * (0.5 + 0.5 * r()), 0.016, f * (1.3 + r() * 0.4), 0.02, 0.001);
  }
  return normalize(out);
}

/** One drop: the lapping of calm water and drips. */
export function drip(sr: number, seed: number): Samples {
  const r = rng(seed);
  const out = buffer(0.1, sr);
  const f = 1000 + r() * 1500;
  tone(out, sr, 0.002, f, 1, 0.022, f * 1.7, 0.03, 0.001);
  noise(out, sr, r, 0, 0.004, (t) => Math.exp(-t / 0.001), { kind: 'highpass', f: () => 3000, q: 0.7 }, 0.3);
  return normalize(out, 0.7);
}

/** The raft knocking rock: a log's thunk, a stony clack and a low boom. */
export function knock(sr: number, seed: number): Samples {
  const r = rng(seed);
  const out = buffer(0.5, sr);
  wood(out, sr, r, 0, 0.9 + r() * 0.2, 1);
  tone(out, sr, 0.001, 1650 * (0.9 + r() * 0.2), 0.25, 0.02);
  tone(out, sr, 0.001, 2700 * (0.9 + r() * 0.2), 0.18, 0.014);
  tone(out, sr, 0, 72, 0.6, 0.18, 52, 0.2);
  return normalize(out);
}

/** Wood splintering: a thunk, then crackles through the wood's resonances, thinning out. */
export function crunch(sr: number, seed: number, seconds = 0.7): Samples {
  const r = rng(seed);
  const out = buffer(seconds, sr);
  wood(out, sr, r, 0, 0.75, 0.8, 1.3);
  const crackle = new Float32Array(out.length);
  const count = Math.round(26 * seconds / 0.7);
  for (let k = 0; k < count; k++) {
    const at = Math.pow(r(), 2.2) * seconds * 0.85;
    noise(crackle, sr, r, at, 0.004, (t) => Math.exp(-t / 0.0012), null, (1 - at / seconds) * (0.4 + 0.6 * r()));
  }
  for (const [f, q, a] of [[380, 7, 1], [820, 8, 0.8], [1500, 9, 0.6], [2900, 10, 0.35]] as const) {
    const bq = new Biquad('bandpass', f * (0.9 + r() * 0.2), q, sr);
    for (let i = 0; i < out.length; i++) out[i] += bq.run(crackle[i]) * a * 3;
  }
  return normalize(out);
}

/** Running into a fallen tree: twigs snapping, leaves, and a duller thunk. */
export function branch(sr: number, seed: number): Samples {
  const r = rng(seed);
  const out = buffer(0.6, sr);
  wood(out, sr, r, 0, 1.4, 0.6, 0.7);
  for (let k = 0; k < 30; k++) {
    const at = Math.pow(r(), 1.6) * 0.5;
    noise(out, sr, r, at, 0.003, (t) => Math.exp(-t / 0.0009), { kind: 'highpass', f: () => 2200, q: 0.7 }, 0.5 * (1 - at / 0.6) * (0.4 + r()));
  }
  noise(out, sr, r, 0.01, 0.5, (t) => Math.sin(Math.PI * Math.min(1, t / 0.5)) * (0.6 + 0.4 * Math.sin(t * 60 + r())),
    { kind: 'bandpass', f: () => 4800, q: 0.8 }, 0.25);
  return normalize(out);
}

/** Cells breaking off: a long crunch, a rope's snap and a heavy thunk. */
export function breakup(sr: number, seed: number): Samples {
  const r = rng(seed);
  const out = crunch(sr, seed + 17, 1.0);
  for (let i = 0; i < out.length; i++) out[i] *= 0.7;
  tone(out, sr, 0.05, 340, 0.5, 0.1, 170, 0.12);
  tone(out, sr, 0.05, 680, 0.25, 0.06, 340, 0.12);
  wood(out, sr, r, 0.02, 0.6, 0.9, 1.6);
  return normalize(out);
}

/** Wood under load: stick-slip pulses gliding in pitch, through the timber's resonances, swelling and fading. */
export function creak(sr: number, seed: number): Samples {
  const r = rng(seed);
  const d = 0.35 + r() * 0.5;
  const out = buffer(d, sr);
  const f0 = 70 + r() * 120, f1 = 70 + r() * 120;
  const exc = new Float32Array(out.length);
  let phase = 0, wobble = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / sr / d;
    wobble += (r() - 0.5) * 0.02;
    wobble *= 0.995;
    const f = (f0 + (f1 - f0) * (t * t * (3 - 2 * t))) * (1 + wobble);
    phase += f / sr;
    if (phase >= 1) {
      phase -= 1;
      exc[i] = (0.6 + 0.8 * r()) * Math.pow(Math.sin(Math.PI * t), 0.7);
    }
  }
  for (const [f, q, a] of [[520, 7, 1], [1150, 9, 0.7], [2400, 10, 0.35]] as const) {
    const bq = new Biquad('bandpass', f * (0.85 + r() * 0.3), q, sr);
    for (let i = 0; i < out.length; i++) out[i] += bq.run(exc[i]) * a;
  }
  const low = new Biquad('lowpass', 300, 0.7, sr);
  for (let i = 0; i < out.length; i++) out[i] += low.run(exc[i]) * 0.4;
  return normalize(out, 0.8);
}

export type Surface = 'wood' | 'ground' | 'wade';

/** One footfall: on the raft's logs, on earth and gravel, or in the shallows. */
export function step(sr: number, surface: Surface, seed: number): Samples {
  const r = rng(seed);
  if (surface === 'wade') return splash(sr, 0.1 + r() * 0.08, seed);
  const out = buffer(0.14, sr);
  if (surface === 'wood') {
    tone(out, sr, 0, 185 * (0.9 + r() * 0.2), 0.8, 0.045);
    tone(out, sr, 0, 410 * (0.9 + r() * 0.2), 0.35, 0.025);
    tone(out, sr, 0, 880 * (0.9 + r() * 0.2), 0.15, 0.012);
    noise(out, sr, r, 0, 0.02, (t) => Math.exp(-t / 0.005), { kind: 'bandpass', f: () => 1800, q: 1 }, 0.35);
  } else {
    noise(out, sr, r, 0, 0.1, (t) => Math.min(1, t / 0.003) * Math.exp(-t / 0.028), { kind: 'lowpass', f: () => 1400, q: 0.7 }, 1);
    for (let k = 0; k < 7; k++) {
      noise(out, sr, r, r() * 0.05, 0.002, (t) => Math.exp(-t / 0.0006), { kind: 'bandpass', f: () => 3000 + r() * 2500, q: 2 }, 0.5 * r());
    }
  }
  return normalize(out, 0.8);
}

/** A jump: a rising whoosh with a little "hup". */
export function jump(sr: number, seed: number): Samples {
  const r = rng(seed);
  const d = 0.24;
  const out = buffer(d, sr);
  noise(out, sr, r, 0, d, (t) => Math.min(1, t / 0.04) * Math.exp(-Math.max(0, t - 0.04) / 0.06),
    { kind: 'bandpass', f: (t) => 600 + 1300 * Math.min(1, t / 0.16), q: 1.2 }, 0.8);
  tone(out, sr, 0.005, 250 + r() * 30, 0.3, 0.035, 400, 0.07, 0.004);
  return normalize(out, 0.75);
}

/** Landing: a soft thump, with a touch of wood. */
export function land(sr: number, seed: number): Samples {
  const r = rng(seed);
  const out = buffer(0.26, sr);
  tone(out, sr, 0, 96, 1, 0.06, 45, 0.12);
  noise(out, sr, r, 0, 0.08, (t) => Math.exp(-t / 0.022), { kind: 'lowpass', f: () => 700, q: 0.7 }, 0.6);
  tone(out, sr, 0, 190, 0.3, 0.035);
  return normalize(out, 0.85);
}

/** The ground pound's slam: a deep boom, a crack and the deck ringing. */
export function pound(sr: number, seed: number): Samples {
  const r = rng(seed);
  const out = buffer(0.6, sr);
  tone(out, sr, 0, 78, 1, 0.14, 32, 0.3);
  noise(out, sr, r, 0, 0.2, (t) => Math.exp(-t / 0.05), { kind: 'lowpass', f: () => 900, q: 0.7 }, 0.8);
  wood(out, sr, r, 0, 0.8, 0.7, 1.4);
  noise(out, sr, r, 0, 0.01, (t) => Math.exp(-t / 0.002), { kind: 'highpass', f: () => 2500, q: 0.7 }, 0.5);
  return normalize(out);
}

/** The pound's tuck: a slide whistle falling, as in a cartoon. */
export function whistle(sr: number): Samples {
  const d = 0.32;
  const out = buffer(d, sr);
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / sr;
    const f = 1700 * Math.pow(650 / 1700, t / d) * (1 + 0.02 * Math.sin(TAU * 7 * t));
    phase += (TAU * f) / sr;
    const env = Math.min(1, t / 0.02) * Math.min(1, (d - t) / 0.06);
    out[i] = (Math.sin(phase) + 0.25 * Math.sin(2 * phase)) * env;
  }
  return normalize(out, 0.5);
}

/** Something flying past: a throw, a dive. */
export function whoosh(sr: number, seed: number): Samples {
  const r = rng(seed);
  const d = 0.28 + r() * 0.06;
  const out = buffer(d, sr);
  noise(out, sr, r, 0, d, (t) => Math.pow(Math.sin(Math.PI * Math.min(1, t / d)), 1.5),
    { kind: 'bandpass', f: (t) => { const k = t / d; return k < 0.5 ? 700 + 3400 * k : 2400 - 2600 * (k - 0.5); }, q: 1.5 });
  return normalize(out, 0.7);
}

/** Paws on a package: cardboard rustling, then a soft thump. */
export function grab(sr: number, seed: number): Samples {
  const r = rng(seed);
  const out = buffer(0.16, sr);
  noise(out, sr, r, 0, 0.12, (t) => Math.max(0, Math.sin(TAU * 25 * t + r())) * Math.exp(-t / 0.05), { kind: 'highpass', f: () => 2200, q: 0.7 }, 0.6);
  tone(out, sr, 0.02, 160, 0.45, 0.025);
  return normalize(out, 0.7);
}

/** Setting something down: a thud and a cardboard tap. */
export function place(sr: number, seed: number): Samples {
  const r = rng(seed);
  const out = buffer(0.18, sr);
  tone(out, sr, 0, 130 * (0.9 + r() * 0.2), 0.8, 0.05, 85, 0.08);
  noise(out, sr, r, 0, 0.06, (t) => Math.exp(-t / 0.018), { kind: 'lowpass', f: () => 500, q: 0.7 }, 0.4);
  noise(out, sr, r, 0, 0.02, (t) => Math.exp(-t / 0.006), { kind: 'bandpass', f: () => 900, q: 2 }, 0.3);
  return normalize(out, 0.75);
}

/** A bonk: the bear stumbling or knocked over. */
export function bump(sr: number, seed: number): Samples {
  const r = rng(seed);
  const out = buffer(0.2, sr);
  tone(out, sr, 0, 430 * (0.9 + r() * 0.2), 0.7, 0.05, 260, 0.09);
  tone(out, sr, 0, 700, 0.25, 0.02);
  wood(out, sr, r, 0, 1.3, 0.3, 0.6);
  return normalize(out, 0.7);
}

/** Climbing out: a scrape and a heave. */
export function climb(sr: number, seed: number): Samples {
  const r = rng(seed);
  const out = buffer(0.32, sr);
  noise(out, sr, r, 0, 0.26, (t) => Math.sin(Math.PI * t / 0.26) * (0.6 + 0.4 * Math.sin(TAU * 18 * t)), { kind: 'bandpass', f: () => 1400, q: 2 }, 0.7);
  tone(out, sr, 0.24, 120, 0.4, 0.04);
  return normalize(out, 0.65);
}

/** The heron: wingbeats, then its call. */
export function heron(sr: number, seed: number): Samples {
  const r = rng(seed);
  const out = buffer(1.05, sr);
  for (let k = 0; k < 4; k++) {
    noise(out, sr, r, k * 0.16, 0.12, (t) => Math.min(1, t / 0.01) * Math.exp(-t / 0.055), { kind: 'lowpass', f: () => 450, q: 0.8 }, 1 - k * 0.15);
  }
  const call = Math.round(0.62 * sr);
  const bq = new Biquad('bandpass', 1400, 2, sr);
  let phase = 0;
  for (let i = 0; call + i < out.length; i++) {
    const t = i / sr;
    const f = 520 - 100 * Math.min(1, t / 0.3);
    phase += (TAU * f) / sr;
    let saw = 0;
    for (let h = 1; h <= 6; h++) saw += Math.sin(h * phase) / h;
    out[call + i] += bq.run(saw) * Math.min(1, t / 0.015) * Math.exp(-t / 0.13) * 1.6;
  }
  return normalize(out, 0.8);
}

/** Jam jars breaking: tinkles and a crash. */
export function glass(sr: number, seed: number): Samples {
  const r = rng(seed);
  const out = buffer(0.5, sr);
  noise(out, sr, r, 0, 0.2, (t) => Math.exp(-t / 0.05), { kind: 'highpass', f: () => 3000, q: 0.7 }, 0.6);
  for (let k = 0; k < 9; k++) {
    const at = r() * 0.25, f = 2400 + r() * 4000;
    tone(out, sr, at, f, 0.4 * (0.5 + r() * 0.5), 0.05);
    tone(out, sr, at, f * 2.37, 0.15, 0.03);
  }
  return normalize(out, 0.75);
}

/** Chickens objecting: buk, buk, BAAK. */
export function cluck(sr: number, seed: number): Samples {
  const r = rng(seed);
  const out = buffer(0.44, sr);
  const syllables: [number, number, number, number][] = [[0, 0.05, 380, 380], [0.11, 0.05, 400, 400], [0.24, 0.12, 480, 620]];
  for (const [at, len, f0, f1] of syllables) {
    const exc = new Float32Array(Math.round(len * sr));
    let phase = 0;
    for (let i = 0; i < exc.length; i++) {
      const t = i / sr;
      phase += (f0 + (f1 - f0) * (t / len)) / sr;
      if (phase >= 1) {
        phase -= 1;
        exc[i] = 1;
      }
    }
    const a = new Biquad('bandpass', 900 + r() * 100, 4, sr), b = new Biquad('bandpass', 2000, 4, sr);
    const start = Math.round(at * sr);
    for (let i = 0; i < exc.length && start + i < out.length; i++) {
      const t = i / sr;
      const env = Math.min(1, t / 0.005) * Math.min(1, (len - t) / 0.015);
      out[start + i] += (a.run(exc[i]) + 0.6 * b.run(exc[i])) * env;
    }
  }
  return normalize(out, 0.7);
}

/** A marimba-like note: the pitch, a quieter fourth partial that dies fast, and a soft mallet. */
function mallet(out: Samples, sr: number, at: number, f: number, amp: number, tau = 0.12): void {
  tone(out, sr, at, f, amp, tau, f, 0, 0.001);
  tone(out, sr, at, f * 3.9, amp * 0.22, tau * 0.25, f * 3.9, 0, 0.001);
}

/** A small bell, for the start and the arrival. */
function bell(out: Samples, sr: number, at: number, f: number, amp: number): void {
  const partials: [number, number, number][] = [[1, 1, 0.9], [2, 0.5, 0.6], [2.76, 0.45, 0.45], [4.07, 0.25, 0.3], [5.4, 0.2, 0.2]];
  for (const [ratio, a, tau] of partials) tone(out, sr, at, f * ratio, a * amp, tau, f * ratio, 0, 0.001);
}

export type UiSound = 'move' | 'select' | 'back' | 'toggle' | 'adjust' | 'start' | 'coin' | 'stamp' | 'fanfare' | 'sad';

/** The menus' sounds, and the jingles for arriving or failing. */
export function ui(sr: number, kind: UiSound): Samples {
  switch (kind) {
    case 'move': {
      const out = buffer(0.07, sr);
      tone(out, sr, 0, 1320, 1, 0.018);
      tone(out, sr, 0, 2640, 0.3, 0.01);
      return normalize(out, 0.4);
    }
    case 'select': {
      const out = buffer(0.24, sr);
      mallet(out, sr, 0, 880, 1, 0.06);
      mallet(out, sr, 0.055, 1320, 0.9, 0.07);
      return normalize(out, 0.6);
    }
    case 'back': {
      const out = buffer(0.24, sr);
      mallet(out, sr, 0, 1100, 1, 0.06);
      mallet(out, sr, 0.055, 740, 0.9, 0.07);
      return normalize(out, 0.55);
    }
    case 'toggle': {
      const out = buffer(0.12, sr);
      mallet(out, sr, 0, 990, 1, 0.05);
      return normalize(out, 0.55);
    }
    case 'adjust': {
      const out = buffer(0.04, sr);
      tone(out, sr, 0, 1700, 1, 0.008);
      return normalize(out, 0.35);
    }
    case 'start': {
      const out = buffer(1.0, sr);
      bell(out, sr, 0, 1046.5, 1);
      bell(out, sr, 0.12, 1318.5, 0.9);
      return normalize(out, 0.6);
    }
    case 'coin': {
      const out = buffer(0.45, sr);
      for (const at of [0, 0.07]) {
        tone(out, sr, at, 1975.5, 1, 0.12);
        tone(out, sr, at, 2637, 0.8, 0.1);
      }
      return normalize(out, 0.55);
    }
    case 'stamp': {
      const r = rng(7);
      const out = buffer(0.2, sr);
      tone(out, sr, 0, 110, 1, 0.05, 70, 0.08);
      noise(out, sr, r, 0, 0.04, (t) => Math.exp(-t / 0.012), { kind: 'bandpass', f: () => 1800, q: 1 }, 0.6);
      return normalize(out, 0.75);
    }
    case 'fanfare': {
      const out = buffer(1.4, sr);
      [523.25, 659.25, 783.99].forEach((f, k) => mallet(out, sr, k * 0.12, f, 0.9, 0.18));
      bell(out, sr, 0.38, 1046.5, 1);
      return normalize(out, 0.65);
    }
    case 'sad': {
      const out = buffer(1.0, sr);
      mallet(out, sr, 0, 392, 1, 0.25);
      mallet(out, sr, 0.26, 311.1, 1, 0.35);
      tone(out, sr, 0.26, 313, 0.3, 0.3);
      return normalize(out, 0.55);
    }
  }
}

/**
 * Thunder (src/audio/weather.ts): near, a tearing crack and then the roll; far, only the roll, lower and softer
 * edged. The roll is low noise swelling and fading in a few uneven waves over two to three seconds, as the sound
 * from each part of the stroke's channel arrives in turn.
 */
export function thunder(sr: number, near: boolean, seed: number): Samples {
  const r = rng(seed);
  const d = near ? 3.2 : 3.6;
  const out = buffer(d, sr);
  // The rolls: when each wave of it arrives, how loud, how fast it swells and dies away.
  const rolls: [number, number, number, number][] = [];
  const count = near ? 4 : 5;
  for (let k = 0; k < count; k++) {
    const at = (near ? 0.05 : 0.15) + (k / count) * (near ? 1.5 : 1.9) + r() * 0.25;
    rolls.push([at, (k === 0 ? 1 : 0.45 + 0.5 * r()) * (1 - 0.1 * k), 0.08 + 0.2 * r(), 0.35 + 0.45 * r()]);
  }
  const roll = (t: number) => {
    let e = 0;
    for (const [at, amp, rise, fall] of rolls) {
      if (t < at) continue;
      const u = t - at;
      e += amp * Math.min(1, u / rise) * Math.exp(-Math.max(0, u - rise) / fall);
    }
    // The tail always dies away before the end.
    return e * Math.min(1, (d - t) / 0.5);
  };
  const low = near ? 260 : 170;
  noise(out, sr, r, 0, d, roll, { kind: 'lowpass', f: (t) => low * (1 - 0.35 * Math.min(1, t / d)), q: 0.8 }, 1);
  noise(out, sr, r, 0, d, roll, { kind: 'bandpass', f: () => (near ? 520 : 330), q: 0.9 }, near ? 0.35 : 0.18);
  if (near) {
    // The crack: a bright tearing burst, a few sharp ticks in it.
    noise(out, sr, r, 0, 0.35, (t) => Math.min(1, t / 0.004) * Math.exp(-t / 0.07), { kind: 'highpass', f: () => 1400, q: 0.7 }, 0.9);
    for (let k = 0; k < 6; k++) {
      const at = r() * 0.12;
      noise(out, sr, r, at, 0.02, (t) => Math.exp(-t / 0.004), { kind: 'bandpass', f: () => 2200 + r() * 2500, q: 1.1 }, 0.6);
    }
    tone(out, sr, 0.02, 62, 0.8, 0.35, 38, 0.6);
  }
  return normalize(out, near ? 0.95 : 0.8);
}

export type NoiseColour = 'white' | 'pink' | 'brown';

/**
 * Noise that loops without a seam: its last `fade` blends into its first, so a looping buffer never clicks. Pink is
 * Paul Kellet's filter on white; brown is white integrated with a leak.
 */
export function noiseLoop(sr: number, seconds: number, colour: NoiseColour, seed: number): Samples {
  const r = rng(seed);
  const n = Math.round(seconds * sr), fade = Math.round(0.08 * sr);
  const raw = new Float32Array(n + fade);
  let b0 = 0, b1 = 0, b2 = 0, brown = 0;
  for (let i = 0; i < raw.length; i++) {
    const w = r() * 2 - 1;
    if (colour === 'white') raw[i] = w;
    else if (colour === 'pink') {
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      raw[i] = (b0 + b1 + b2 + w * 0.1848) * 0.25;
    } else {
      brown = (brown + 0.02 * w) / 1.02;
      raw[i] = brown * 3.5;
    }
  }
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = raw[i];
  for (let i = 0; i < fade; i++) {
    const k = i / fade;
    out[i] = raw[i] * k + raw[n + i] * (1 - k);
  }
  let max = 0;
  for (let i = 0; i < n; i++) max = Math.max(max, Math.abs(out[i]));
  if (max > 0) for (let i = 0; i < n; i++) out[i] *= 0.9 / max;
  return out;
}

/**
 * A plucked string (Karplus–Strong), for the music (music.ts): a burst of soft noise, plucked a fifth of the way along
 * the string (which thins the overtones a node falls on), going round a delay one period long whose averaging lets
 * the highs die before the fundamental, tuned to the exact pitch by an allpass for the fraction of a sample. `decay`
 * is the seconds the note takes to fall 60 dB; `bright` from 0 (a thumb) to 1 (a pick). The music plays it at other
 * pitches by speed.
 */
export function pluck(sr: number, f: number, seconds: number, decay: number, seed: number, bright = 0.5): Samples {
  const out = buffer(seconds, sr);
  const r = rng(seed);
  // The loop's delay in samples: the averaging takes half a sample of it, the allpass the fraction left.
  const total = sr / f - 0.5;
  let n = Math.floor(total), frac = total - n;
  if (frac < 0.1) {
    n -= 1;
    frac += 1;
  }
  const c = (1 - frac) / (1 + frac);
  const line = new Float32Array(n);
  const soft = 0.12 + 0.8 * bright;
  let lp = 0;
  for (let i = 0; i < n; i++) {
    lp += soft * (r() * 2 - 1 - lp);
    line[i] = lp;
  }
  const at = Math.max(1, Math.round(n * 0.2));
  for (let i = n - 1; i >= at; i--) line[i] -= line[i - at];
  let mean = 0;
  for (let i = 0; i < n; i++) mean += line[i];
  mean /= n;
  for (let i = 0; i < n; i++) line[i] -= mean;
  const loss = Math.pow(10, -3 / (decay * f));
  let prev = 0, apIn = 0, apOut = 0, k = 0;
  // A gentle body: a soft low-pass that rounds the pluck's edge.
  const body = new Biquad('lowpass', 2600 + 2400 * bright, 0.6, sr);
  for (let i = 0; i < out.length; i++) {
    const y = line[k];
    const avg = 0.5 * (y + prev) * loss;
    prev = y;
    const ap = c * avg + apIn - c * apOut;
    apIn = avg;
    apOut = ap;
    line[k] = ap;
    k = k + 1 === n ? 0 : k + 1;
    out[i] = body.run(y);
  }
  // The end fades to nothing, so a buffer cut short never clicks.
  const fade = Math.min(out.length, Math.round(0.08 * sr));
  for (let i = 0; i < fade; i++) out[out.length - 1 - i] *= i / fade;
  return normalize(out, 0.9);
}
