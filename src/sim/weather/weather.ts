// The run's weather (docs/GAME-DESIGN.md §7, docs/ARCHITECTURE.md §3): planned from the seed when the run starts, on
// streams of its own so it moves nothing else, then worked out each tick from where the raft is and the run's clock.
// It gives the wind the raft feels (weather/wind.ts pushes with it), the rain that soaks packages (cargo/cargo.ts),
// the fog banks and the storm's lightning for the look, and the forecast the trading post's counter shows.
import { PI, pow, sin, TAU } from '../core/dmath.ts';
import type { Hasher } from '../core/hash.ts';
import { Rng } from '../core/rng.ts';
import { DT, secondsFor, ticksFor } from '../core/time.ts';
import { CLOCK } from '../rules/post.ts';
import {
  FOG, FOG_NEAR, FORECAST, GUSTS, PLAN, PRESET_FOG, SQUALL, STORM, WEATHER_PRESETS, type WeatherName, WET,
} from '../rules/weather.ts';
import type { CentrePoint, RiverField } from '../river/field.ts';
import type { GeneratedRiver } from '../river/generate.ts';

/** A fog bank: a span of river (m along it) and how thick it is there (0..1). */
export interface FogBank {
  s0: number;
  s1: number;
  density: number;
}

/** A rain squall over a span of river, or one passing over for a while from `delay` s after the raft enters its stretch. */
export type Squall =
  | { kind: 'span'; s0: number; s1: number; rain: number }
  | { kind: 'time'; delay: number; length: number; rain: number };

/** One stretch's weather, as planned. */
export interface StretchWeather {
  index: number;
  s0: number;
  s1: number;
  /** 0 clear .. 1 grey. */
  sky: number;
  /** m/s of steady wind along the river: + down it (a tailwind), - up it (a headwind). */
  wind: number;
  /** The gusts reach about this share above it. */
  gust: number;
  squall: Squall | null;
  fog: FogBank | null;
}

export interface WeatherPlan {
  /** The preset the run has instead of its seed's weather, or null. */
  preset: WeatherName | null;
  stretches: StretchWeather[];
  /** Every fog bank, in order along the river. */
  fog: FogBank[];
  /** The dusk storm: the hour it starts, the hours it takes to build, and which way it blows (+1 down the river). */
  storm: { start: number; build: number; sign: number } | null;
  /** The storm at its height all run (the storm preset). */
  stormHeld: boolean;
  /** A preset's steady rain (0 with the seed's weather, whose rain comes in squalls). */
  rain: number;
  /** The gusts' swells: each a period (s), a phase (rad) and a weight. */
  gusts: { period: number; phase: number; weight: number }[];
}

/** The next stretch's weather, for the trading post's counter. */
export interface Forecast {
  /** Which stretch (0 the first). */
  stretch: number;
  /** 0 clear .. 1 grey. */
  sky: number;
  /** m/s of steady wind along the river: + a tailwind, - a headwind. */
  wind: number;
  squall: boolean;
  fog: boolean;
  /** The dusk storm is due within FORECAST.storm game hours, or already blowing. */
  storm: boolean;
}

/** The weather at the raft this tick: the same in the snapshot and the observation. */
export interface WeatherSnapshot {
  /** 0 clear .. 1 grey: the stretch's sky, greyer under rain and the storm. */
  sky: number;
  /** 0 dry .. 1 a downpour. */
  rain: number;
  /** 0 .. 1: how far the dusk storm has come on. */
  storm: number;
  /** 0 dry .. 1 soaked: how wet the world is from the rain lately, for the look. */
  wet: number;
  /**
   * The wind at the raft: m/s in the world (x, z), along the river (+ down it), its speed, the steady part and what
   * the gust adds to it now (less than 0 in a lull).
   */
  wind: { x: number; z: number; along: number; speed: number; base: number; gust: number };
  /** Fog banks within FOG_NEAR m of the raft, nearest first. */
  fog: FogBank[];
  /** 0 .. 1: how deep in fog the raft is. */
  fogHere: number;
  /** The last lightning: the tick it struck, m from the raft and the yaw it lies at from it (core/frames.ts); null before any. */
  lightning: { tick: number; distance: number; bearing: number } | null;
  /** The next stretch's weather; null once the raft is on the last. */
  ahead: Forecast | null;
}

/** A stretch of a generated river: its number and where it starts and ends (m along the river). */
export interface StretchSpan {
  index: number;
  s0: number;
  s1: number;
}

/**
 * Plans a run's weather: a preset's, or the seed's own over a generated river's stretches (`stretches`; null for a
 * hand-made river, which is calm). `length` is the river's, `startS` where the raft starts.
 */
export function planWeather(seed: number, length: number, generated: readonly StretchSpan[] | null, preset: WeatherName | null, startS: number): WeatherPlan {
  const main = new Rng(seed, 'run:weather');
  // The gusts' swells come first and always: three periods and phases.
  const gusts = GUSTS.periods.map(([lo, hi], k) => ({ period: main.range(lo, hi), phase: main.range(0, TAU), weight: GUSTS.weights[k] }));
  const sections = generated ? generated.map((s) => ({ index: s.index, s0: s.s0, s1: s.s1 })) : [{ index: 0, s0: 0, s1: length }];
  if (preset) {
    const p = WEATHER_PRESETS[preset];
    const fog: FogBank[] = [];
    if (p.fog > 0) {
      for (let s = startS + PRESET_FOG.first; s < length; s += PRESET_FOG.every) fog.push({ s0: s, s1: Math.min(length, s + PRESET_FOG.length), density: p.fog });
    }
    return {
      preset,
      stretches: sections.map((s) => ({ ...s, sky: p.sky, wind: p.wind, gust: p.gust, squall: null, fog: null })),
      fog,
      storm: null,
      stormHeld: p.storm,
      rain: p.rain,
      gusts,
    };
  }
  const storm = generated ? { start: CLOCK.dusk + main.range(-STORM.early, STORM.late), build: STORM.build, sign: main.chance(STORM.head) ? -1 : 1 } : null;
  if (!generated) {
    return { preset: null, stretches: sections.map((s) => ({ ...s, sky: 0, wind: 0, gust: 0, squall: null, fog: null })), fog: [], storm, stormHeld: false, rain: 0, gusts };
  }
  // Each stretch draws from its own stream, so a stretch's weather never shifts with what another drew.
  const stretches = sections.map((sec): StretchWeather => {
    const k = sec.index;
    const rng = new Rng(seed, `run:weather:${k}`);
    const overcast = rng.chance(byStretch(PLAN.overcast, k));
    const skyRange = overcast ? PLAN.overcastSky : PLAN.fairSky;
    const sky = rng.range(skyRange[0], skyRange[1]);
    const speed = rng.range(PLAN.windMin, byStretch(PLAN.windMax, k));
    const wind = rng.chance(PLAN.head) ? -speed : speed;
    const gust = rng.range(PLAN.gust[0], PLAN.gust[1]);
    const span = sec.s1 - sec.s0;
    // The squall's numbers are drawn whether it comes or not, and the fog's, so each stretch draws the same count.
    const squallComes = rng.chance(byStretch(PLAN.squall, k));
    const spanKind = rng.chance(SQUALL.span);
    const squallLength = Math.min(span * 0.8, rng.range(SQUALL.length[0], SQUALL.length[1]));
    const squallAt = rng.next();
    const squallTime = rng.range(SQUALL.time[0], SQUALL.time[1]);
    const squallDelay = rng.range(SQUALL.delay[0], SQUALL.delay[1]);
    const rain = rng.range(SQUALL.rain[0], SQUALL.rain[1]);
    const fogComes = rng.chance(byStretch(PLAN.fog, k));
    const fogLength = Math.min(Math.max(0, span - 2 * FOG.margin), rng.range(FOG.length[0], FOG.length[1]));
    const fogAt = rng.next();
    const density = rng.range(FOG.density[0], FOG.density[1]);
    let squall: Squall | null = null;
    if (squallComes) {
      if (spanKind) {
        const s0 = sec.s0 + (span - squallLength) * squallAt;
        squall = { kind: 'span', s0, s1: s0 + squallLength, rain };
      } else squall = { kind: 'time', delay: squallDelay, length: squallTime, rain };
    }
    let fog: FogBank | null = null;
    if (fogComes && fogLength > 20) {
      const s0 = sec.s0 + FOG.margin + (span - 2 * FOG.margin - fogLength) * fogAt;
      fog = { s0, s1: s0 + fogLength, density };
    }
    return { ...sec, sky, wind, gust, squall, fog };
  });
  return {
    preset: null, stretches, fog: stretches.flatMap((s) => (s.fog ? [s.fog] : [])), storm, stormHeld: false, rain: 0, gusts,
  };
}

/** The entry for stretch `k` in a list by stretch: the last one past its end. */
function byStretch(list: readonly number[], k: number): number {
  return list[Math.min(k, list.length - 1)];
}

/** 0 to 1 smoothly as x goes 0 to 1. */
function smooth(x: number): number {
  const t = x <= 0 ? 0 : x >= 1 ? 1 : x;
  return t * t * (3 - 2 * t);
}

const centre: CentrePoint = { x: 0, y: 0, z: 0, tx: 0, tz: -1 };
const mixed = { sky: 0, wind: 0, gust: 0 };

export class Weather {
  readonly plan: WeatherPlan;
  private readonly river: RiverField;
  /** Lightning's own stream: where and when it strikes. */
  private readonly lightningRng: Rng;
  /** Per stretch: the tick the raft first came into it, or -1. */
  private readonly entered: number[];
  private nextFlash = -1;
  private flash: { tick: number; distance: number; bearing: number } | null = null;
  private wetness: number;
  // This tick's weather at the raft, worked out in step().
  sky = 0;
  rain = 0;
  storm = 0;
  fogHere = 0;
  readonly wind = { x: 0, z: 0, along: 0, speed: 0, base: 0, gust: 0 };
  private s = 0;
  private hour = 0;

  constructor(seed: number, river: RiverField, generated: GeneratedRiver | null, preset: WeatherName | null, startS: number) {
    this.river = river;
    this.plan = planWeather(seed, river.length, generated?.stretches ?? null, preset, startS);
    this.lightningRng = new Rng(seed, 'run:lightning');
    this.entered = this.plan.stretches.map(() => -1);
    // A preset that rains has been raining a while.
    this.wetness = this.plan.rain > 0 || this.plan.stormHeld ? 1 : 0;
    this.s = startS;
  }

  /** Works out the weather for the tick about to be stepped, with the raft `s` m down the river and the clock at `hour`. */
  step(tick: number, s: number, hour: number): void {
    this.s = s;
    this.hour = hour;
    const plan = this.plan;
    const stretches = plan.stretches;
    const k = this.stretchAt(s);
    const here = stretches[k];
    if (this.entered[k] < 0 && s >= here.s0 && s <= here.s1) this.entered[k] = tick;

    // The storm, by the clock.
    this.storm = plan.stormHeld ? 1 : plan.storm ? smooth((hour - plan.storm.start) / plan.storm.build) : 0;

    // Rain: the squalls the raft is under, a preset's, the storm's.
    let rain = plan.rain;
    for (let i = 0; i < stretches.length; i++) {
      const q = stretches[i].squall;
      if (!q) continue;
      let r = 0;
      if (q.kind === 'span') {
        const into = Math.min(s - (q.s0 - SQUALL.edge / 2), q.s1 + SQUALL.edge / 2 - s);
        r = q.rain * smooth(into / SQUALL.edge);
      } else if (this.entered[i] >= 0) {
        const t = secondsFor(tick - this.entered[i]) - q.delay;
        if (t > 0 && t < q.length) r = q.rain * smooth(Math.min(t, q.length - t) / SQUALL.ramp);
      }
      if (r > rain) rain = r;
    }
    const squallRain = rain;
    if (STORM.rain * this.storm > rain) rain = STORM.rain * this.storm;
    this.rain = rain;

    // The sky and wind of the stretch, given way to the next's across a landing; the storm's over them.
    this.mixAt(s);
    this.sky = Math.max(mixed.sky, Math.min(1, rain * 1.2), this.storm);
    let along = mixed.wind;
    let gustiness = mixed.gust + SQUALL.gust * squallRain;
    if (this.storm > 0) {
      const sign = plan.storm ? plan.storm.sign : along < 0 ? -1 : 1;
      along += (sign * STORM.wind - along) * this.storm;
      gustiness += (STORM.gust - gustiness) * this.storm;
    }
    const t = secondsFor(tick);
    let swell = 0, weights = 0;
    for (const g of plan.gusts) {
      swell += g.weight * sin((TAU * t) / g.period + g.phase);
      weights += g.weight;
    }
    swell /= weights;
    if (swell < 0) swell *= GUSTS.lull;
    const base = Math.abs(along);
    const speed = base * (1 + gustiness * swell);
    this.river.centre(Math.max(0, Math.min(this.river.length, s)), centre);
    const w = this.wind;
    w.along = along < 0 ? -speed : speed;
    w.x = w.along * centre.tx;
    w.z = w.along * centre.tz;
    w.speed = speed;
    w.base = base;
    w.gust = speed - base;

    // Fog at the raft: thickest in a bank's middle, thinning over its first and last fifth.
    let fog = 0;
    for (const b of plan.fog) {
      if (s <= b.s0 || s >= b.s1) continue;
      const edge = (b.s1 - b.s0) * 0.2;
      fog = Math.max(fog, b.density * smooth(Math.min(s - b.s0, b.s1 - s) / edge));
    }
    this.fogHere = fog;

    // The world gets wet under rain and dries after it.
    if (rain > 0.02) this.wetness = Math.min(1, this.wetness + (rain * DT) / WET.soak);
    else this.wetness = Math.max(0, this.wetness - DT / WET.dry);

    // Lightning, once the storm is well on: nearer and more often as it deepens.
    if (this.storm >= STORM.from) {
      const rng = this.lightningRng;
      if (this.nextFlash < 0) this.nextFlash = tick + ticksFor(rng.range(1, 4));
      else if (tick >= this.nextFlash) {
        const deep = (this.storm - STORM.from) / (1 - STORM.from);
        const distance = STORM.near + (STORM.far - STORM.near) * pow(rng.next(), 1 + deep);
        const bearing = rng.range(-PI, PI);
        const gap = (STORM.gap[1] + (STORM.gap[0] - STORM.gap[1]) * deep) * rng.range(0.6, 1.4);
        this.flash = { tick, distance: Math.round(distance), bearing };
        this.nextFlash = tick + Math.max(1, ticksFor(gap));
      }
    }
  }

  /** The stretch at s: the one it is in, the next one ahead of a landing, the last past the end. */
  private stretchAt(s: number): number {
    const st = this.plan.stretches;
    for (let i = 0; i < st.length; i++) if (s <= st[i].s1) return i;
    return st.length - 1;
  }

  /** The stretches' sky, wind and gustiness at s, each giving way to the next's across the landing between. */
  private mixAt(s: number): void {
    const st = this.plan.stretches;
    let i = 0;
    let t = 0;
    while (i < st.length - 1) {
      const mid = (st[i].s1 + st[i + 1].s0) / 2;
      const a = Math.min(st[i].s1, mid - PLAN.blend / 2);
      const b = Math.max(st[i + 1].s0, mid + PLAN.blend / 2);
      if (s <= a) break;
      if (s < b) {
        t = smooth((s - a) / (b - a));
        break;
      }
      i++;
    }
    const p = st[i], q = st[Math.min(i + 1, st.length - 1)];
    mixed.sky = p.sky + (q.sky - p.sky) * t;
    mixed.wind = p.wind + (q.wind - p.wind) * t;
    mixed.gust = p.gust + (q.gust - p.gust) * t;
  }

  /** The next stretch's weather, from where the raft is: null on the last. */
  private forecast(): Forecast | null {
    const st = this.plan.stretches;
    const next = st.find((x) => x.s0 > this.s);
    if (!next) return null;
    const storm = this.plan.stormHeld || (this.plan.storm !== null && this.hour >= this.plan.storm.start - FORECAST.storm);
    return {
      stretch: next.index,
      sky: next.sky,
      wind: next.wind,
      squall: next.squall !== null || this.plan.rain > 0,
      fog: next.fog !== null || this.plan.fog.some((b) => b.s1 > next.s0 && b.s0 < next.s1),
      storm,
    };
  }

  snapshot(): WeatherSnapshot {
    const near = this.plan.fog
      .filter((b) => b.s1 > this.s - FOG_NEAR && b.s0 < this.s + FOG_NEAR)
      .map((b) => ({ ...b }))
      .sort((a, b) => distanceTo(a, this.s) - distanceTo(b, this.s));
    return {
      sky: this.sky,
      rain: this.rain,
      storm: this.storm,
      wet: this.wetness,
      wind: { ...this.wind },
      fog: near,
      fogHere: this.fogHere,
      lightning: this.flash ? { ...this.flash } : null,
      ahead: this.forecast(),
    };
  }

  /** What the weather's future depends on: the rest it works out again each tick. */
  hash(h: Hasher): void {
    h.nums(this.entered).nums([this.nextFlash, this.wetness]).nums(this.lightningRng.state());
    if (this.flash) h.nums([this.flash.tick, this.flash.distance, this.flash.bearing]);
  }
}

/** m from s to the bank: 0 inside it. */
function distanceTo(b: FogBank, s: number): number {
  return s < b.s0 ? b.s0 - s : s > b.s1 ? s - b.s1 : 0;
}
