// The music (docs/LOOK.md §6, docs/ARCHITECTURE.md §7): light acoustic music made in code, played from the score
// (score.ts) on the audio clock. Plucked strings (synth.ts pluck, made at unlock like every other sound, four
// pitches played at others by speed) and a soft pad of a few oscillators, into the music's own bus. A timer a few
// times a second schedules the next moment's notes ahead of the audio clock, never per frame, so a slow frame never
// makes it stumble. The section changes at a bar's line; a sting comes in on the next beat and the round picks up
// after it. It plays on an OfflineAudioContext the same way, which is how it is checked (dev/music.html).
//
// MusicSound is the page's side: which section the run calls for (calm, busy in rough water, night after dusk, the
// title's), and the sting when a run reaches the harbour or goes down.
import type { RiverField } from '../sim/river/field.ts';
import { emptySample } from '../sim/river/field.ts';
import { CLOCK } from '../sim/rules/post.ts';
import type { Outcome, Sim, Snapshot } from '../sim/sim.ts';
import type { AudioEngine } from './engine.ts';
import { BAR, BEAT, type Bar, barOf, hz, type Note, type Section, type Sting, stingOf } from './score.ts';
import { pluck, type Samples } from './synth.ts';

/** s of notes scheduled ahead of the clock, and how often (ms) the timer looks: the timer may run late by most of it. */
const LOOKAHEAD = 0.4;
const TICK_MS = 100;

/** The pluck buffers' pitches (MIDI: A2, A3, A4, A5); a note plays the nearest, sped up or slowed to its own. */
export const PLUCK_BASES = [45, 57, 69, 81] as const;
/** Each one's length (s), how long it rings (s to fall 60 dB) and how bright its pick is: low strings ring longest. */
const PLUCKS = [
  { seconds: 2.6, decay: 3.4, bright: 0.3 },
  { seconds: 2.2, decay: 2.6, bright: 0.45 },
  { seconds: 1.8, decay: 1.9, bright: 0.55 },
  { seconds: 1.4, decay: 1.3, bright: 0.6 },
] as const;

/** The samples of pluck k (made at unlock by the engine, a job each). */
export function pluckOf(sr: number, k: number): Samples {
  const p = PLUCKS[k];
  return pluck(sr, hz(PLUCK_BASES[k]), p.seconds, p.decay, 3100 + k, p.bright);
}

/**
 * Levels, by voice, before the music's volume: the picking, the bass, the tune, the shaker, and each pad oscillator.
 * The whole peaks near -6 dBFS at full volume, and Settings starts the music at half (a quarter of the level).
 */
const LEVEL = { pluck: 0.3, bass: 0.45, melody: 0.3, shaker: 0.075, pad: 0.045 } as const;

export class Music {
  /** Into the music's bus; it fades out as the music falls quiet. */
  readonly output: GainNode;
  private readonly ctx: BaseAudioContext;
  private readonly padFilter: BiquadFilterNode;
  private readonly bassFilter: BiquadFilterNode;
  private readonly shakerFilter: BiquadFilterNode;
  private readonly plucks: (AudioBuffer | null)[] = PLUCK_BASES.map(() => null);
  private noise: AudioBuffer | null = null;
  /** The section asked for, which starts at the next bar's line (null: quiet). */
  private wanted: Section | null = null;
  private stingWanted: Sting | null = null;
  /** The bar being played: when it started and ends (audio s), its notes not scheduled yet, and the round's count. */
  private barStart = -1;
  private barEnd = -1;
  private pending: Note[] = [];
  private bars = 0;
  private current: Section | null = null;
  /** The bar's pad, all its oscillators through one gain, so a sting can let it go mid-bar. */
  private padGroup: GainNode | null = null;
  /** When the voices sounding end, for the cap on how many sound at once. */
  private readonly ends: number[] = [];
  private readonly maxVoices: number;
  private shakes = 0;
  private timer: ReturnType<typeof setInterval> | 0 = 0;
  /** What is playing (for the debug panel): a section, a sting, or nothing. */
  playing: Section | Sting | null = null;
  /** When the last sting came in (audio s, -1: none yet), and how many notes have sounded (dev/music.ts reads both). */
  stingAt = -1;
  notes = 0;

  constructor(ctx: BaseAudioContext, destination: AudioNode, light: boolean) {
    this.ctx = ctx;
    this.maxVoices = light ? 10 : 18;
    this.output = ctx.createGain();
    this.output.gain.value = 0;
    this.output.connect(destination);
    this.padFilter = ctx.createBiquadFilter();
    this.padFilter.type = 'lowpass';
    this.padFilter.Q.value = 0.5;
    this.padFilter.frequency.value = 1000;
    this.padFilter.connect(this.output);
    this.bassFilter = ctx.createBiquadFilter();
    this.bassFilter.type = 'lowpass';
    this.bassFilter.frequency.value = 700;
    this.bassFilter.connect(this.output);
    this.shakerFilter = ctx.createBiquadFilter();
    this.shakerFilter.type = 'highpass';
    this.shakerFilter.frequency.value = 6000;
    this.shakerFilter.connect(this.output);
  }

  /** The pluck at PLUCK_BASES[k], once it is made. */
  setPluck(k: number, buffer: AudioBuffer): void {
    this.plucks[k] = buffer;
  }

  hasPluck(k: number): boolean {
    return this.plucks[k] !== null;
  }

  /** Noise for the shaker. */
  setNoise(buffer: AudioBuffer | null): void {
    this.noise = buffer;
  }

  /** Whether the strings are made, so it can play. */
  get ready(): boolean {
    return this.plucks.every((b) => b !== null);
  }

  /** The section to play from the next bar's line, or null to fall quiet there. */
  want(section: Section | null): void {
    this.wanted = section;
  }

  /** A sting on the next beat; the round picks up again after it. */
  sting(kind: Sting): void {
    this.stingWanted = kind;
  }

  /** Schedules on a timer from now on, against the audio clock (the page's way; the checks call schedule() themselves). */
  run(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.schedule(this.ctx.currentTime + LOOKAHEAD), TICK_MS);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = 0;
  }

  /** Schedules every note that starts before `until` (audio s). */
  schedule(until: number): void {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    if (this.stingWanted) this.startSting(now);
    for (let guard = 0; guard < 64; guard++) {
      while (this.pending.length && this.barStart + this.pending[0].beat * BEAT < until) {
        const n = this.pending.shift()!;
        this.note(this.barStart + n.beat * BEAT, n);
      }
      if (this.pending.length || (this.barEnd >= 0 && this.barEnd >= until)) return;
      this.nextBar(now);
    }
  }

  /** The bar after the one playing: the section wanted, or quiet. */
  private nextBar(now: number): void {
    // On the line where the last bar ends, unless the clock ran past it (a hidden tab): then a moment from now.
    const start = this.barEnd >= now ? this.barEnd : now + 0.05;
    const section = this.wanted;
    if (section !== this.current) {
      // A new section starts its round from the top.
      this.bars = 0;
      this.current = section;
    }
    if (!section) {
      // Quiet: the clock keeps a bar's time so the music comes back on a line; what still rings fades.
      this.barStart = start;
      this.barEnd = start + BAR;
      this.pending = [];
      this.playing = null;
      this.output.gain.setTargetAtTime(0, Math.max(start, this.ctx.currentTime), 0.8);
      return;
    }
    this.begin(barOf(section, this.bars++), start);
    this.playing = section;
  }

  /** The sting the page asked for, on the next beat after what is already scheduled. */
  private startSting(now: number): void {
    const kind = this.stingWanted!;
    this.stingWanted = null;
    let at = now + LOOKAHEAD;
    if (this.barStart >= 0 && this.barEnd > now) {
      // On a beat of the bar playing, after the notes already sent to the clock.
      at = this.barStart + Math.ceil((at - this.barStart) / BEAT - 1e-6) * BEAT;
    }
    // The bar's pad gives way to the sting's.
    this.padGroup?.gain.setTargetAtTime(0, at, 0.15);
    this.begin(stingOf(kind), at);
    this.playing = kind;
    this.stingAt = at;
    // After it the round starts again from the top.
    this.current = null;
  }

  private begin(bar: Bar, start: number): void {
    this.barStart = start;
    this.barEnd = start + bar.beats * BEAT;
    this.pending = bar.notes.slice();
    // Up just before the line, so the bar's first notes are heard whole after a quiet bar.
    this.output.gain.setTargetAtTime(1, Math.max(this.ctx.currentTime, start - 0.04), 0.01);
    this.pad(bar, start, this.barEnd);
  }

  /** A voice free at `at`, under the cap: notes past it are let go (the picking thins; the tune and bass keep 4 more). */
  private voice(at: number, end: number, important: boolean): boolean {
    for (let i = this.ends.length - 1; i >= 0; i--) if (this.ends[i] <= at) this.ends.splice(i, 1);
    if (this.ends.length >= this.maxVoices + (important ? 4 : 0)) return false;
    this.ends.push(end);
    return true;
  }

  private note(at: number, n: Note): void {
    const ctx = this.ctx;
    if (n.voice === 'shaker') {
      const noise = this.noise;
      if (!noise || !this.voice(at, at + 0.1, false)) return;
      this.notes++;
      const src = ctx.createBufferSource();
      src.buffer = noise;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(LEVEL.shaker * n.vel, at + 0.006);
      g.gain.setTargetAtTime(0, at + 0.012, 0.022);
      src.connect(g).connect(this.shakerFilter);
      // A different stretch of the noise each time, the same every run.
      const offset = (this.shakes++ * 0.137) % Math.max(0.01, noise.duration - 0.2);
      src.start(at, offset, 0.12);
      src.onended = () => g.disconnect();
      return;
    }
    let k = 0;
    for (let i = 1; i < PLUCK_BASES.length; i++) if (Math.abs(n.midi - PLUCK_BASES[i]) < Math.abs(n.midi - PLUCK_BASES[k])) k = i;
    const buffer = this.plucks[k]!;
    const rate = 2 ** ((n.midi - PLUCK_BASES[k]) / 12);
    const ring = Math.min(n.len * BEAT, buffer.duration / rate);
    const end = at + ring + 0.12;
    if (!this.voice(at, end, n.voice !== 'pluck')) return;
    this.notes++;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    const level = (n.voice === 'bass' ? LEVEL.bass : n.voice === 'melody' ? LEVEL.melody : LEVEL.pluck) * n.vel;
    g.gain.setValueAtTime(level, at);
    // Damped at the end of its length, like a palm on the string.
    g.gain.setValueAtTime(level, at + ring);
    g.gain.linearRampToValueAtTime(0, end);
    src.connect(g).connect(n.voice === 'bass' ? this.bassFilter : this.output);
    src.start(at);
    src.stop(end + 0.02);
    src.onended = () => g.disconnect();
  }

  /** The bar's pad: each note two soft oscillators a few cents apart, swelling in and fading under the next bar's. */
  private pad(bar: Bar, start: number, end: number): void {
    const ctx = this.ctx;
    this.padFilter.frequency.setTargetAtTime(bar.padCutoff, start, 0.4);
    const level = LEVEL.pad * bar.padLevel;
    const release = 1.2;
    const group = ctx.createGain();
    group.connect(this.padFilter);
    this.padGroup = group;
    let left = bar.pad.length * 2;
    for (const midi of bar.pad) {
      for (const cents of [-6, 6]) {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = hz(midi);
        osc.detune.value = cents;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, start);
        g.gain.linearRampToValueAtTime(level, start + 0.9);
        g.gain.setValueAtTime(level, end);
        g.gain.linearRampToValueAtTime(0, end + release);
        osc.connect(g).connect(group);
        osc.start(start);
        osc.stop(end + release + 0.05);
        osc.onended = () => {
          g.disconnect();
          if (--left === 0) group.disconnect();
        };
      }
    }
  }
}

/** The end of a run that gets a sting: the harbour reached, or the raft gone down. */
const STING_OF: Partial<Record<Outcome, Sting>> = { finished: 'harbour', sunk: 'sunk', capsized: 'sunk', wrecked: 'sunk' };

/**
 * Rough water: the busy section comes in when the water round the raft (or a little way ahead, or a fall's lip near
 * ahead) is this rough, 0 to 1 as river.ts hears it, and goes when it has been calmer than `leave` for `after` s.
 */
export const BUSY = { enter: 0.45, leave: 0.25, after: 6, every: 0.25, fallAhead: 45 } as const;
/** m along the river, behind and ahead of the raft, where it looks for rough water. */
const LOOK = [-6, 8, 18, 30] as const;

/** Where the page is, for the music: the title, a run (playing, paused or ended), or nowhere (loading). */
export type MusicPlace = 'title' | 'run' | null;

/** The section a moment of a run calls for. */
export function sectionFor(busy: boolean, phase: Snapshot['post']['phase'], hour: number): Section {
  if (busy && phase === 'stretch') return 'busy';
  return hour >= CLOCK.dusk ? 'night' : 'calm';
}

/** Whether the water round the raft calls for the busy section, looked at a few times a second, held against flicker. */
export class RoughWater {
  busy = false;
  /** The last look's roughness, 0 to 1 (for tests and the debug panel). */
  rough = 0;
  private calmFor = 0;
  private since: number = BUSY.every;
  private readonly here = emptySample();
  private readonly there = emptySample();
  private readonly point = { x: 0, y: 0, z: 0, tx: 0, tz: 1 };

  reset(): void {
    this.busy = false;
    this.rough = 0;
    this.calmFor = 0;
    this.since = BUSY.every;
  }

  /** `dt` s after the last call, with the raft at (x, z). */
  update(river: RiverField, x: number, z: number, dt: number): boolean {
    this.since += dt;
    if (this.since < BUSY.every) return this.busy;
    const step = this.since;
    this.since = 0;
    const s = river.sample(x, z, this.here, this.here.segment);
    let rough = s.inChannel ? s.turbulence + s.waveAmp : 0;
    for (const off of LOOK) {
      const c = river.centre(s.s + off, this.point);
      const a = river.sample(c.x, c.z, this.there, this.there.segment);
      rough = Math.max(rough, (a.turbulence + a.waveAmp) / (1 + (off / 16) ** 2));
    }
    for (const f of river.falls) {
      const ahead = f.s - s.s;
      if (ahead > -10 && ahead < BUSY.fallAhead) rough = 1;
    }
    this.rough = rough = Math.min(1, rough);
    if (rough >= BUSY.enter) {
      this.busy = true;
      this.calmFor = 0;
    } else if (rough < BUSY.leave) {
      this.calmFor += step;
      if (this.calmFor >= BUSY.after) this.busy = false;
    } else this.calmFor = 0;
    return this.busy;
  }
}

/** The page's music: made once sound is unlocked, told every frame where the page is. */
export class MusicSound {
  private readonly engine: AudioEngine;
  private music: Music | null = null;
  private sim: Sim | null = null;
  /** The run whose end has had its sting (or was let go without one). */
  private ended: Sim | null = null;
  private readonly water = new RoughWater();

  constructor(engine: AudioEngine) {
    this.engine = engine;
  }

  /** What is playing, for the debug panel. */
  get playing(): string {
    return this.music?.ready ? (this.music.playing ?? 'quiet') : 'not made';
  }

  /** Whether a run ending so gets a sting from the music (then cues.ts keeps its jingle to itself). */
  stings(outcome: Outcome): boolean {
    return STING_OF[outcome] !== undefined && this.engine.audible('music') && this.music?.ready === true;
  }

  update(place: MusicPlace, sim: Sim | null, snap: Snapshot | null, dt: number): void {
    const music = this.start();
    if (sim !== this.sim) {
      this.sim = sim;
      this.water.reset();
    }
    const audible = music !== null && this.engine.audible('music');
    if (sim?.outcome && this.ended !== sim) {
      this.ended = sim;
      const kind = STING_OF[sim.outcome];
      if (kind && audible && place === 'run') music.sting(kind);
    }
    if (!music) return;
    if (!audible || !place || !sim || !snap) music.want(null);
    else if (place === 'title') music.want('title');
    else if (sim.outcome) music.want(null);
    else music.want(sectionFor(this.water.update(sim.river, snap.raft.p[0], snap.raft.p[2], dt), snap.post.phase, snap.post.hour));
  }

  /** Made once the context, the bus and the strings exist; null until then. */
  private start(): Music | null {
    const engine = this.engine;
    if (!this.music) {
      const ctx = engine.ctx, out = engine.bus('music');
      if (!ctx || !out) return null;
      this.music = new Music(ctx, out, engine.light);
      this.music.run();
    }
    const music = this.music;
    if (!music.ready) {
      for (let k = 0; k < PLUCK_BASES.length; k++) {
        const b = music.hasPluck(k) ? null : engine.instrument(`pluck.${k}`);
        if (b) music.setPluck(k, b);
      }
      music.setNoise(engine.noise('white'));
      if (!music.ready) return null;
    }
    return music;
  }
}
