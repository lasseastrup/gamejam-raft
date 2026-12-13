// The sound engine (docs/ARCHITECTURE.md §7): one AudioContext, made on the player's first touch, key or click
// (browsers, phones above all, keep sound locked until then). Four buses, the water, the effects, the menus and the
// music, each with its own volume, three of them ducked while the game is paused, into a master volume and a
// compressor.
// One-shots are buffers synthesized at unlock (synth.ts), played with a little random pitch, a cap on how many sound
// at once and a minimum gap per sound, so a burst of events never piles up. The sim never makes a sound: the page
// turns what the sim did into sounds (cues.ts, river.ts).
import type { Volumes } from '../game/save.ts';
import { PLUCK_BASES, pluckOf } from './music.ts';
import {
  branch, breakup, bump, climb, cluck, creak, crunch, drip, glass, grab, heron, jump, knock, land, noiseLoop, type NoiseColour,
  place, pound, type Samples, splash, step, thunder, ui, type UiSound, whistle, whoosh,
} from './synth.ts';

export type Bus = 'water' | 'effects' | 'ui' | 'music';
const BUSES: readonly Bus[] = ['water', 'effects', 'ui', 'music'];

interface BankEntry {
  variants: number;
  make: (sr: number, k: number) => Samples;
  /** s: the least time between two of this sound. */
  gap?: number;
}

/** Every one-shot, by name: how many variants, and how to make variant k. */
const BANK = {
  'splash.s': { variants: 3, make: (sr, k) => splash(sr, 0.18 + 0.06 * k, 100 + k), gap: 0.04 },
  'splash.m': { variants: 3, make: (sr, k) => splash(sr, 0.5 + 0.06 * k, 200 + k), gap: 0.08 },
  'splash.l': { variants: 2, make: (sr, k) => splash(sr, 0.92 + 0.08 * k, 300 + k), gap: 0.2 },
  drip: { variants: 5, make: (sr, k) => drip(sr, 400 + k), gap: 0.03 },
  knock: { variants: 3, make: (sr, k) => knock(sr, 500 + k), gap: 0.08 },
  crunch: { variants: 2, make: (sr, k) => crunch(sr, 600 + k), gap: 0.15 },
  branch: { variants: 2, make: (sr, k) => branch(sr, 700 + k), gap: 0.15 },
  break: { variants: 2, make: (sr, k) => breakup(sr, 800 + k), gap: 0.25 },
  creak: { variants: 6, make: (sr, k) => creak(sr, 900 + k), gap: 0.3 },
  'step.wood': { variants: 4, make: (sr, k) => step(sr, 'wood', 1000 + k), gap: 0.07 },
  'step.ground': { variants: 4, make: (sr, k) => step(sr, 'ground', 1100 + k), gap: 0.07 },
  'step.wade': { variants: 3, make: (sr, k) => step(sr, 'wade', 1200 + k), gap: 0.07 },
  jump: { variants: 2, make: (sr, k) => jump(sr, 1300 + k), gap: 0.1 },
  land: { variants: 2, make: (sr, k) => land(sr, 1400 + k), gap: 0.1 },
  pound: { variants: 1, make: (sr, k) => pound(sr, 1500 + k), gap: 0.2 },
  whistle: { variants: 1, make: (sr) => whistle(sr), gap: 0.3 },
  whoosh: { variants: 2, make: (sr, k) => whoosh(sr, 1600 + k), gap: 0.1 },
  grab: { variants: 2, make: (sr, k) => grab(sr, 1700 + k), gap: 0.08 },
  place: { variants: 2, make: (sr, k) => place(sr, 1800 + k), gap: 0.08 },
  bump: { variants: 2, make: (sr, k) => bump(sr, 1900 + k), gap: 0.15 },
  climb: { variants: 1, make: (sr, k) => climb(sr, 2000 + k), gap: 0.3 },
  heron: { variants: 1, make: (sr, k) => heron(sr, 2100 + k), gap: 1 },
  glass: { variants: 2, make: (sr, k) => glass(sr, 2200 + k), gap: 0.1 },
  cluck: { variants: 2, make: (sr, k) => cluck(sr, 2300 + k), gap: 0.3 },
  'thunder.near': { variants: 2, make: (sr, k) => thunder(sr, true, 2400 + k), gap: 0.8 },
  'thunder.far': { variants: 2, make: (sr, k) => thunder(sr, false, 2500 + k), gap: 0.8 },
} satisfies Record<string, BankEntry>;
const ENTRIES: Record<string, BankEntry> = BANK;
const UI_SOUNDS: readonly UiSound[] = ['move', 'select', 'back', 'toggle', 'adjust', 'start', 'coin', 'stamp', 'fanfare', 'sad'];
/** The menu sounds a first press can make, made in that press. */
const FIRST_UI_SOUNDS: readonly UiSound[] = ['move', 'select', 'back', 'start'];

export type SoundName = keyof typeof BANK | `ui.${UiSound}`;

/** The rate the sounds are made at: plenty for these, and a third less work than 48 kHz. */
const SYNTH_RATE = 32000;

export interface PlayOptions {
  /** 0 to 1 and a little over. */
  gain?: number;
  /** Playback rate (pitch); a little random spread is added unless `exact`. */
  rate?: number;
  exact?: boolean;
  /** -1 left to 1 right. */
  pan?: number;
  bus?: Bus;
  /** s from now. */
  delay?: number;
}

const slider = (v: number) => v * v;

export class AudioEngine {
  ctx: AudioContext | null = null;
  /** The phone tier: fewer voices at once and a simpler river. */
  readonly light: boolean;
  /** Called once the context exists and the menu sounds are made (the river starts then). */
  onReady: () => void = () => {};
  private master: GainNode | null = null;
  private readonly buses = new Map<Bus, GainNode>();
  private readonly ducks = new Map<Bus, GainNode>();
  private readonly bank = new Map<string, AudioBuffer[]>();
  private readonly noises = new Map<NoiseColour, AudioBuffer>();
  /** The music's strings (music.ts), made with the rest. */
  private readonly instruments = new Map<string, AudioBuffer>();
  private readonly lastPlayed = new Map<string, number>();
  private readonly lastVariant = new Map<string, number>();
  private voices = 0;
  private readonly maxVoices: number;
  private volumes: Volumes = { master: 0.8, water: 0.8, effects: 0.9, ui: 0.7, music: 0.5 };
  private muted = false;
  private duck = { water: 1, effects: 1, music: 1 };
  /** What making the sounds cost on this device, in ms: the menus' (in the unlocking press), all, the longest job. */
  readonly synthMs = { ui: 0, total: 0, longest: 0, longestName: '', done: false };

  constructor(light: boolean) {
    this.light = light;
    this.maxVoices = light ? 10 : 24;
    document.addEventListener('visibilitychange', () => {
      // A hidden tab makes no sound and spends no battery on it.
      if (!this.ctx) return;
      if (document.hidden) void this.ctx.suspend();
      else void this.ctx.resume();
    });
  }

  /** Sound can play: the context runs and the menu sounds exist. */
  get running(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  /** Wakes sound up; call from a user gesture (the first does the work, later ones resume a suspended context). */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended' && !document.hidden) void this.ctx.resume().catch(() => {});
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    let ctx: AudioContext;
    try {
      ctx = new Ctor({ latencyHint: 'interactive' });
    } catch {
      return;
    }
    this.ctx = ctx;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 12;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.2;
    compressor.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.connect(compressor);
    for (const bus of BUSES) {
      const gain = ctx.createGain();
      const duck = ctx.createGain();
      gain.connect(duck).connect(this.master);
      this.buses.set(bus, gain);
      this.ducks.set(bus, duck);
    }
    this.applyLevels(true);
    // The sounds the unlocking press itself may make (a menu's), now; then the other menu sounds, the river's noise
    // and every variant of the rest, one per timer between frames (about 90 ms in all on a desktop, 320 ms on a CPU
    // four times slower), so no job holds a frame up for long.
    const cost = this.synthMs;
    const t0 = performance.now();
    for (const kind of FIRST_UI_SOUNDS) this.bank.set(`ui.${kind}`, [this.toBuffer(ui(SYNTH_RATE, kind))]);
    cost.ui = cost.total = cost.longest = performance.now() - t0;
    cost.longestName = 'ui';
    void ctx.resume().catch(() => {});
    this.onReady();
    const jobs: [string, () => void][] = [];
    for (const kind of UI_SOUNDS) {
      if (!FIRST_UI_SOUNDS.includes(kind)) jobs.push([`ui.${kind}`, () => this.bank.set(`ui.${kind}`, [this.toBuffer(ui(SYNTH_RATE, kind))])]);
    }
    for (const colour of ['white', 'pink', 'brown'] as const) {
      jobs.push([`noise.${colour}`, () => this.noises.set(colour, this.toBuffer(noiseLoop(SYNTH_RATE, this.light ? 3 : 4.5, colour, colour.length * 31)))]);
    }
    // The music's strings next, so the title's tune can start soon after the first press.
    for (let k = 0; k < PLUCK_BASES.length; k++) {
      jobs.push([`pluck.${k}`, () => this.instruments.set(`pluck.${k}`, this.toBuffer(pluckOf(SYNTH_RATE, k)))]);
    }
    for (const [name, spec] of Object.entries(ENTRIES)) {
      // A sound plays as soon as its first variant exists; the rest join it.
      const variants: AudioBuffer[] = [];
      for (let k = 0; k < spec.variants; k++) {
        jobs.push([name, () => {
          variants.push(this.toBuffer(spec.make(SYNTH_RATE, k)));
          this.bank.set(name, variants);
        }]);
      }
    }
    const next = () => {
      const job = jobs.shift();
      if (!job) {
        cost.done = true;
        return;
      }
      const t = performance.now();
      job[1]();
      const ms = performance.now() - t;
      cost.total += ms;
      if (ms > cost.longest) {
        cost.longest = ms;
        cost.longestName = job[0];
      }
      setTimeout(next, 0);
    };
    setTimeout(next, 0);
  }

  private toBuffer(samples: Samples): AudioBuffer {
    const buf = this.ctx!.createBuffer(1, samples.length, SYNTH_RATE);
    buf.copyToChannel(samples, 0);
    return buf;
  }

  /** A looping noise buffer for the river's layers (null until sound is unlocked). */
  noise(colour: NoiseColour): AudioBuffer | null {
    return this.noises.get(colour) ?? null;
  }

  /** One of the music's strings, `pluck.k` (null until it is made). */
  instrument(name: string): AudioBuffer | null {
    return this.instruments.get(name) ?? null;
  }

  bus(bus: Bus): GainNode | null {
    return this.buses.get(bus) ?? null;
  }

  setVolumes(volumes: Volumes, muted: boolean): void {
    this.volumes = { ...volumes };
    this.muted = muted;
    this.applyLevels(false);
  }

  /** How loud the water, the effects and the music are against their volumes: 1 in play, less while paused. */
  setDuck(water: number, effects: number, music: number): void {
    if (water === this.duck.water && effects === this.duck.effects && music === this.duck.music) return;
    this.duck = { water, effects, music };
    this.applyLevels(false);
  }

  private applyLevels(now: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const set = (param: AudioParam, value: number, tau: number) => {
      if (now) param.value = value;
      else param.setTargetAtTime(value, ctx.currentTime, tau);
    };
    set(this.master.gain, this.muted ? 0 : slider(this.volumes.master), 0.04);
    for (const bus of BUSES) set(this.buses.get(bus)!.gain, slider(this.volumes[bus]), 0.04);
    set(this.ducks.get('water')!.gain, this.duck.water, 0.25);
    set(this.ducks.get('effects')!.gain, this.duck.effects, 0.12);
    set(this.ducks.get('music')!.gain, this.duck.music, 0.4);
  }

  /** Whether anything on this bus would be heard, so callers can skip work. */
  audible(bus: Bus): boolean {
    if (!this.running || this.muted || this.volumes.master <= 0 || this.volumes[bus] <= 0) return false;
    return bus === 'ui' || this.duck[bus] > 0.01;
  }

  /** Plays a one-shot. Quietly does nothing if sound is locked, the sound is not made yet, or too much is playing. */
  play(name: SoundName, options: PlayOptions = {}): void {
    const ctx = this.ctx;
    const bus = options.bus ?? (name.startsWith('ui.') ? 'ui' : 'effects');
    if (!ctx || !this.audible(bus)) return;
    const variants = this.bank.get(name);
    if (!variants || variants.length === 0 || this.voices >= this.maxVoices) return;
    const now = ctx.currentTime;
    const gap = ENTRIES[name]?.gap ?? 0.02;
    if (now - (this.lastPlayed.get(name) ?? -1) < gap) return;
    this.lastPlayed.set(name, now);
    // Never the same variant twice running, where there are others.
    let k = Math.floor(Math.random() * variants.length);
    if (variants.length > 1 && k === this.lastVariant.get(name)) k = (k + 1) % variants.length;
    this.lastVariant.set(name, k);
    const src = ctx.createBufferSource();
    src.buffer = variants[k];
    const spread = options.exact ? 0 : (Math.random() - 0.5) * 0.12;
    src.playbackRate.value = Math.max(0.25, (options.rate ?? 1) * (1 + spread));
    const gain = ctx.createGain();
    gain.gain.value = Math.max(0, Math.min(1.5, options.gain ?? 1));
    src.connect(gain);
    let out: AudioNode = gain;
    const pan = options.pan ?? 0;
    if (Math.abs(pan) > 0.02) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      gain.connect(panner);
      out = panner;
    }
    out.connect(this.buses.get(bus)!);
    this.voices++;
    src.onended = () => {
      this.voices--;
      out.disconnect();
      gain.disconnect();
    };
    src.start(now + Math.max(0, options.delay ?? 0));
  }

  /** How many one-shots are sounding now (for the debug panel and tests). */
  get playing(): number {
    return this.voices;
  }
}
