// The river's sound (docs/LOOK.md §6): looping noise through filters, in layers the field turns up and down. Calm
// water is always there, low and soft, with drops lapping; the current comes in with the water's speed at the raft;
// rapids with the roughest water within a few tens of metres up- and downstream, so their roar grows as the raft
// nears them; falls with the nearest lip's drop and distance, panned to where it is. Three looping sources feed every
// layer, and their levels change ten times a second, never per sample, so the phone tier pays little for it.
import type { RiverField } from '../sim/river/field.ts';
import { emptySample } from '../sim/river/field.ts';
import type { AudioEngine } from './engine.ts';

/** Where the ear is: the raft (the camera's focus) and the camera's right, for panning. */
export interface Ear {
  x: number;
  z: number;
  rightX: number;
  rightZ: number;
}

const UPDATE_S = 0.1;
/** m ahead of and behind the raft, along the river, where it listens for rough water. */
const LISTEN = [-18, -9, 9, 18, 27, 36];

export class RiverSound {
  private readonly engine: AudioEngine;
  private started = false;
  private sources: AudioBufferSourceNode[] = [];
  private calm: { filter: BiquadFilterNode; gain: GainNode } | null = null;
  private current: { filter: BiquadFilterNode; gain: GainNode } | null = null;
  private rapids: { filter: BiquadFilterNode; gain: GainNode } | null = null;
  private falls: { filter: BiquadFilterNode; gain: GainNode; pan: StereoPannerNode } | null = null;
  private since = UPDATE_S;
  private wander = 0;
  private lap = 0;
  private readonly sample = emptySample();
  private readonly ahead = emptySample();
  /** The levels last set, for the debug panel and tests. */
  readonly levels = { calm: 0, current: 0, rapids: 0, falls: 0 };

  constructor(engine: AudioEngine) {
    this.engine = engine;
  }

  /** Builds the layers once sound is unlocked. */
  private start(): boolean {
    const ctx = this.engine.ctx, out = this.engine.bus('water');
    const white = this.engine.noise('white'), pink = this.engine.noise('pink'), brown = this.engine.noise('brown');
    if (!ctx || !out || !white || !pink || !brown) return false;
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
      src.connect(filter).connect(gain);
      return { filter, gain };
    };
    const pinkSrc = loop(pink, 1), whiteSrc = loop(white, 0.97), brownSrc = loop(brown, 1);
    this.calm = layer(pinkSrc, 'lowpass', 600, 0.5);
    this.calm.gain.connect(out);
    // The phone tier folds the current into the calm layer's brightness: one filter fewer.
    if (!this.engine.light) {
      this.current = layer(pinkSrc, 'bandpass', 900, 0.6);
      this.current.gain.connect(out);
    }
    this.rapids = layer(whiteSrc, 'highpass', 700, 0.6);
    this.rapids.gain.connect(out);
    const falls = layer(brownSrc, 'lowpass', this.engine.light ? 900 : 1300, 0.5);
    const pan = ctx.createStereoPanner();
    falls.gain.connect(pan).connect(out);
    this.falls = { ...falls, pan };
    this.started = true;
    return true;
  }

  /** Called every frame; the levels follow the river ten times a second. */
  update(river: RiverField | null, ear: Ear, dt: number): void {
    if (!this.engine.audible('water')) return;
    if (!this.started && !this.start()) return;
    this.since += dt;
    this.lapping(dt);
    if (this.since < UPDATE_S || !river) return;
    this.since = 0;
    const ctx = this.engine.ctx!;
    const s = river.sample(ear.x, ear.z, this.sample, this.sample.segment);
    const speed = Math.hypot(s.flowX, s.flowZ);
    let rough = s.inChannel ? s.turbulence + s.waveAmp : 0;
    for (const off of LISTEN) {
      const c = river.centre(s.s + off);
      const a = river.sample(c.x, c.z, this.ahead, this.ahead.segment);
      const far = Math.abs(off);
      rough = Math.max(rough, (a.turbulence + a.waveAmp) / (1 + (far / 16) ** 2));
    }
    rough = Math.min(1, rough);
    let falls = 0, pan = 0;
    for (const f of river.falls) {
      const dx = f.x - ear.x, dz = f.z - ear.z;
      const d = Math.hypot(dx, dz);
      if (d > 240) continue;
      const level = (0.5 + f.drop / 4) / (1 + (d / 22) ** 1.6);
      if (level > falls) {
        falls = level;
        pan = d > 1 ? ((dx * ear.rightX + dz * ear.rightZ) / d) * 0.75 : 0;
      }
    }
    falls = Math.min(1.2, falls);
    const flow = Math.min(1, Math.max(0, (speed - 0.3) / 2.7));
    this.wander = Math.max(-1, Math.min(1, this.wander + (Math.random() - 0.5) * 0.4));
    const levels = this.levels;
    levels.calm = 0.32 + 0.2 * (1 - flow) * (1 - rough);
    levels.current = 0.55 * flow;
    levels.rapids = Math.min(1, rough ** 1.3 * 1.25);
    levels.falls = falls;
    const now = ctx.currentTime, tau = 0.35;
    const calm = this.calm!, rapids = this.rapids!, fall = this.falls!;
    calm.gain.gain.setTargetAtTime(levels.calm + (this.current ? 0 : levels.current * 0.7), now, tau);
    calm.filter.frequency.setTargetAtTime(560 + 120 * this.wander + (this.current ? 0 : 700 * flow), now, tau);
    if (this.current) {
      this.current.gain.gain.setTargetAtTime(levels.current, now, tau);
      this.current.filter.frequency.setTargetAtTime(750 + 450 * flow, now, tau);
    }
    rapids.gain.gain.setTargetAtTime(levels.rapids * 0.8, now, tau);
    rapids.filter.frequency.setTargetAtTime(900 - 350 * rough, now, tau);
    fall.gain.gain.setTargetAtTime(levels.falls, now, tau);
    fall.pan.pan.setTargetAtTime(pan, now, 0.2);
  }

  /** Drops lapping against the logs, more in calm water, a few a second. */
  private lapping(dt: number): void {
    const calm = 1 - this.levels.rapids;
    this.lap += dt * (this.engine.light ? 1.2 : 2.6) * (0.3 + 0.7 * calm);
    if (this.lap < 1) return;
    this.lap -= 0.6 + Math.random() * 0.8;
    this.engine.play('drip', { bus: 'water', gain: 0.05 + Math.random() * 0.08 * calm, rate: 0.75 + Math.random() * 0.6, pan: (Math.random() - 0.5) * 1.2 });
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
