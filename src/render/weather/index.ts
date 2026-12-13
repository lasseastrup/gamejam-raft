// The weather on screen (docs/LOOK.md §3), all of it read from the sim's snapshots (Snapshot.weather) between the
// last two ticks; nothing here writes to the sim. The view hands each part to what draws it: the sky's grey deck,
// dimmed sun and lightning to the SkyRig, the fog banks and the rain's shorter haze to the composite, the rain's
// streaks to their own mesh, its rings to the ripples, the wet to the ground and rocks, the wind to the plants and
// the spray. The look's numbers are LOOK's Weather group, read here at use time over whatever the biome set.
import { Color, type PerspectiveCamera, Vector3 } from 'three';
import { DT } from '../../sim/core/time.ts';
import type { RiverField } from '../../sim/river/field.ts';
import type { Snapshot } from '../../sim/sim.ts';
import type { FogBank } from '../../sim/weather/weather.ts';
import { LOOK } from '../look.ts';
import type { PostFrame } from '../post/pipeline.ts';
import type { Quality } from '../quality.ts';
import type { SkyRig } from '../sky.ts';
import { FogBlobs } from './fog.ts';
import { RainView } from './rain.ts';
import { FLASH_COLOR, type SkyWeather } from './sky.ts';
import { setRainWet } from './wet.ts';

/** The sky's weather comes in steps this fine: each step re-bakes the light. */
const SKY_STEPS = 20;
/** s: lightning's flash, a few strokes down the same channel, and how long it can last. */
const STROKES = [[0, 0.06, 1], [0.14, 0.07, 0.75], [0.33, 0.12, 0.45]] as const;
const FLASH_LONG = 1.5;
/** m: a strike this far off flashes half as bright as one close by. */
const FLASH_HALF = 1200;
/** Per m/s of wind: how much it adds to the plants' sway (1 is a breeze's), and how far it bends them over. */
const SWAY_PER_MS = 0.15;
const LEAN_PER_MS = 1;

const smoothstep = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/**
 * One of the sky's values in steps, holding on to the step it is on until the value is three quarters of a step off
 * it. It then lands a quarter of a step past its new step's middle, so it must come back half a step to step back:
 * a value wobbling about an edge re-bakes the light once, not with every wobble.
 */
function stepped(value: number, current: number): number {
  if (Math.abs(value - current) < 0.75 / SKY_STEPS) return current;
  return Math.round(value * SKY_STEPS) / SKY_STEPS;
}

export class WeatherView {
  readonly rain: RainView;
  /** How hard it rains (0..1), how wet the land is, and the storm, now. */
  rainNow = 0;
  wet = 0;
  storm = 0;
  /** The wind at the raft now (m/s in the world), its speed. */
  readonly wind = { x: 0, z: 0, speed: 0 };
  /** The sky's weather, in its steps. */
  readonly sky: SkyWeather = { cover: 0, grey: 0, storm: 0 };
  /** Lightning's light now (the sky's units) and the way to the strike from the raft. */
  readonly flash = new Color();
  readonly flashDir = new Vector3(0, 0, -1);
  private fog: readonly FogBank[] = [];
  private readonly blobs = new FogBlobs();
  private readonly light = new Color();

  constructor(quality: Quality) {
    this.rain = new RainView(quality.rain);
  }

  /** Reads the weather `a` of the way from `prev` to `next`. */
  read(prev: Snapshot, next: Snapshot, a: number): void {
    const p = prev.weather, n = next.weather;
    const mix = (x: number, y: number) => x + (y - x) * a;
    const sky = mix(p.sky, n.sky);
    this.rainNow = mix(p.rain, n.rain);
    this.wet = mix(p.wet, n.wet);
    this.storm = mix(p.storm, n.storm);
    this.wind.x = mix(p.wind.x, n.wind.x);
    this.wind.z = mix(p.wind.z, n.wind.z);
    this.wind.speed = Math.hypot(this.wind.x, this.wind.z);
    this.fog = n.fog;
    // A fair sky gathers cloud; past about a third it closes over, and is grey through by nine tenths.
    this.sky.cover = stepped(smoothstep(0, 0.7, sky), this.sky.cover);
    this.sky.grey = stepped(smoothstep(0.35, 0.95, sky), this.sky.grey);
    this.sky.storm = stepped(this.storm, this.sky.storm);

    // Lightning: how long ago it struck (ticks between the two snapshots count), and how far off.
    const strike = n.lightning;
    this.flash.setRGB(0, 0, 0);
    if (strike) {
      const age = (prev.tick + a - strike.tick) * DT;
      if (age >= 0 && age < FLASH_LONG) {
        let f = 0;
        for (const [at, fade, peak] of STROKES) if (age >= at) f += peak * Math.exp(-(age - at) / fade);
        const near = 1 / (1 + (strike.distance / FLASH_HALF) ** 2);
        this.flash.copy(FLASH_COLOR).multiplyScalar(f * near * LOOK.flash);
        // The strike's yaw from the raft (sim/core/frames.ts): yaw 0 faces -z, turning toward -x.
        this.flashDir.set(-Math.sin(strike.bearing), 0, -Math.cos(strike.bearing));
      }
    }
  }

  /** The sky's part: its grey and storm (re-baked only when a step changes) and lightning's flash. */
  lightSky(sky: SkyRig): void {
    sky.setWeather(this.sky);
    sky.setFlash(this.flash, this.flashDir);
  }

  /** The plants in the wind (PropsView.update): how hard they sway, and how far over it bends them, the way it blows. */
  sway(): { strength: number; x: number; z: number } {
    const w = this.wind;
    return { strength: 1 + SWAY_PER_MS * w.speed, x: w.x * LEAN_PER_MS, z: w.z * LEAN_PER_MS };
  }

  /**
   * The frame's part, once the sky is lit: the rain round the camera (`heightPx` the frame's height in pixels, `time`
   * game seconds), the wet land, and the air: the rain's shorter haze and the fog banks (thinned round `raft`), into
   * `post`.
   */
  dress(camera: PerspectiveCamera, sky: SkyRig, river: RiverField | null, raft: Vector3, post: PostFrame, heightPx: number, time: number): void {
    const r = Math.min(1, this.rainNow);
    // What a drop shows is mostly the sky behind the eye, bright against the dark under it; a flash lights it too.
    this.light.copy(sky.skyLight).multiplyScalar(1.5 / Math.PI);
    this.rain.update(camera, r, this.wind.x, this.wind.z, time, this.light, LOOK.rainStreaks, heightPx);
    setRainWet(this.wet);

    // Rain closes the haze in: the near edge comes in by half, the far end to LOOK.rainHaze of a dry day's.
    const near = post.fogNear * (1 - 0.5 * r);
    const far = near + (post.fogFar - post.fogNear) * (1 + (LOOK.rainHaze - 1) * r);
    post.fogNear = near;
    post.fogFar = far;

    // Fog banks: pale, whatever the hour's tint, and lit by a flash like the rest of the air.
    if (river && this.fog.length && LOOK.fogBank > 0) {
      this.blobs.set(river, this.fog, LOOK.fogBank, camera.position.x, camera.position.z, raft.x, raft.z);
      const f = post.fogColor;
      const lum = 0.2126 * f.r + 0.7152 * f.g + 0.0722 * f.b;
      post.fogBankColor.setRGB(0.94, 0.97, 1).multiplyScalar(lum * 1.08).lerp(f, 0.35);
      post.fogCount = this.blobs.count;
      post.fogBlobs = this.blobs.blobs;
    } else {
      post.fogCount = 0;
    }
  }

  dispose(): void {
    this.rain.dispose();
  }
}
