// The weather's sound (docs/LOOK.md §6), on the river's bus: like the river's layers, looping noise through filters
// whose levels follow the weather ten times a second. Rain hisses and patters by how hard it falls; the wind
// breathes by its speed and swells with its gusts, and whistles when it blows hard; thunder (synthesized in the bank,
// synth.ts) follows each lightning strike after the time its sound takes to come (distance / 343 m/s), nearer ones
// louder, sharper and closer to where the strike is. The page reads all of it from the snapshot's weather.
import { DT } from '../sim/core/time.ts';
import type { WeatherSnapshot } from '../sim/weather/weather.ts';
import type { AudioEngine } from './engine.ts';
import type { Ear } from './river.ts';

const UPDATE_S = 0.1;
/** m/s: sound's speed in air, for thunder's delay. */
const SOUND_SPEED = 343;
/** m: nearer than this a strike cracks before it rolls. */
const NEAR = 900;
/** s: a strike longer ago than this when the page first sees it (a burst of ticks, a replay jump) stays silent. */
const STALE = 1;

export class WeatherSound {
  private readonly engine: AudioEngine;
  private started = false;
  private sources: AudioBufferSourceNode[] = [];
  private rain: { filter: BiquadFilterNode; gain: GainNode } | null = null;
  private patter: { filter: BiquadFilterNode; gain: GainNode } | null = null;
  private wind: { filter: BiquadFilterNode; gain: GainNode } | null = null;
  private whistle: { filter: BiquadFilterNode; gain: GainNode } | null = null;
  private since = UPDATE_S;
  /** The tick of the last strike heard (or let pass). */
  private lastStrike = -1;
  /** The levels last set, for the debug panel. */
  readonly levels = { rain: 0, wind: 0 };

  constructor(engine: AudioEngine) {
    this.engine = engine;
  }

  /** Builds the layers once sound is unlocked. */
  private start(): boolean {
    const ctx = this.engine.ctx, out = this.engine.bus('water');
    const white = this.engine.noise('white'), pink = this.engine.noise('pink');
    if (!ctx || !out || !white || !pink) return false;
    const loop = (buffer: AudioBuffer, rate: number) => {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.playbackRate.value = rate;
      src.start(0, Math.random() * buffer.duration);
      this.sources.push(src);
      return src;
    };
    const layer = (src: AudioNode, type: BiquadFilterType, freq: number, q: number) => {
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      filter.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(out);
      return { filter, gain };
    };
    // Their own sources, at other rates than the river's, so the same noise never lines up with itself.
    const whiteSrc = loop(white, 1.07), pinkSrc = loop(pink, 0.91);
    this.rain = layer(whiteSrc, 'highpass', 1800, 0.5);
    this.wind = layer(pinkSrc, 'bandpass', 320, 0.7);
    // The phone tier keeps one layer of each.
    if (!this.engine.light) {
      this.patter = layer(whiteSrc, 'bandpass', 2600, 0.8);
      this.whistle = layer(pinkSrc, 'bandpass', 1100, 5);
    }
    this.started = true;
    return true;
  }

  /** Called every frame with the weather now and the tick it is for; the levels follow ten times a second. */
  update(weather: WeatherSnapshot, tick: number, ear: Ear, dt: number): void {
    this.thunder(weather, tick, ear);
    if (!this.engine.audible('water')) return;
    if (!this.started && !this.start()) return;
    this.since += dt;
    if (this.since < UPDATE_S) return;
    this.since = 0;
    const ctx = this.engine.ctx!;
    const now = ctx.currentTime, tau = 0.4;
    const rain = Math.min(1, weather.rain);
    const w = weather.wind;
    // Wind is heard from a breeze up, the gust on top of it; under 1.5 m/s the river covers it.
    const blow = Math.min(1, Math.max(0, (w.speed - 1.5) / 8.5));
    const gust = Math.max(-0.5, Math.min(1, w.gust / Math.max(1, w.base)));
    this.levels.rain = rain;
    this.levels.wind = blow;
    const r = this.rain!, wind = this.wind!;
    r.gain.gain.setTargetAtTime(0.42 * rain ** 0.7, now, tau);
    r.filter.frequency.setTargetAtTime(2400 - 900 * rain, now, tau);
    this.patter?.gain.gain.setTargetAtTime(0.22 * rain ** 1.2, now, tau);
    wind.gain.gain.setTargetAtTime(0.5 * blow * (1 + 0.45 * gust), now, tau);
    wind.filter.frequency.setTargetAtTime(240 + 60 * w.speed + 80 * Math.max(0, gust), now, tau);
    this.whistle?.gain.gain.setTargetAtTime(0.06 * Math.max(0, blow - 0.45) * (1 + gust), now, tau);
    this.whistle?.filter.frequency.setTargetAtTime(900 + 70 * w.speed, now, tau);
  }

  /** Thunder for a new strike, if it struck just now: after its delay, panned toward it, by how far off it is. */
  private thunder(weather: WeatherSnapshot, tick: number, ear: Ear): void {
    const strike = weather.lightning;
    if (!strike || strike.tick === this.lastStrike) return;
    this.lastStrike = strike.tick;
    const age = (tick - strike.tick) * DT;
    if (age < 0 || age > STALE) return;
    const d = strike.distance;
    // Yaw 0 faces -z (sim/core/frames.ts): the way to it, against the camera's right.
    const pan = (-Math.sin(strike.bearing) * ear.rightX - Math.cos(strike.bearing) * ear.rightZ) * 0.6;
    this.engine.play(d < NEAR ? 'thunder.near' : 'thunder.far', {
      bus: 'water',
      gain: Math.min(1, 1.1 / (1 + (d / 1400) ** 2) + 0.12),
      rate: d < NEAR ? 1 : 0.9 - Math.min(0.15, d / 25000),
      pan,
      delay: Math.max(0, d / SOUND_SPEED - age),
    });
  }

  dispose(): void {
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        // Already stopped.
      }
      s.disconnect();
    }
    this.sources = [];
    this.started = false;
  }
}
