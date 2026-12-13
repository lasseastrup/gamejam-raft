// URL parameters (docs/PLAYTESTING.md §8): how agents and the owner start the page in a given state.
import { isQualityTier, type QualityTier } from '../render/quality.ts';
import { isWeatherName, type WeatherName } from '../sim/rules/weather.ts';
import { DEFAULT_SCENARIO } from '../sim/scenarios/index.ts';

export interface Params {
  /** null: a fresh random seed for every run. */
  seed: number | null;
  scenario: string;
  bot: string | null;
  quality: QualityTier | null;
  paused: boolean;
  speed: number;
  /** Hours, 0–24. */
  time: number | null;
  touch: boolean;
  /** '' for ?debug, or what follows it (?debug=render). */
  debug: string | null;
  record: boolean;
  replay: string | null;
  /** A piece (?ghost=log) whose ghost the sim shows from a fixed spot on the deck, to look at the build ghost. */
  ghost: string | null;
  /** Fixed weather for every run (?weather=rain: rules/weather.ts WEATHER_PRESETS); null for each seed's own. */
  weather: WeatherName | null;
  /**
   * The address drives the page (a tool, or a link to a seed): any of ?seed, ?scenario, ?bot, ?paused, ?replay,
   * ?ghost or ?speed. The title screen is skipped then, so tools start straight in the run.
   */
  driven: boolean;
  /**
   * ?daily: the run is on today's river (game/daily.ts), started straight away like a link to a seed. Unlike ?seed it
   * is the player's own run in every way (their unlocks, the day's best), so it does not count as `driven`.
   */
  daily: boolean;
  /** ?title shows the title screen even so, ?title=0 skips it; null decides by `driven` and `daily`. */
  title: boolean | null;
}

/** The parameters that start the page in a given state, which skip the title (docs/PLAYTESTING.md §8). */
export const DRIVING_PARAMS: readonly string[] = ['seed', 'scenario', 'bot', 'paused', 'replay', 'ghost', 'speed'];

export function readParams(search: string): Params {
  const q = new URLSearchParams(search);
  const num = (name: string): number | null => {
    const v = q.get(name);
    if (v === null || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const flag = (name: string) => q.has(name) && q.get(name) !== '0' && q.get(name) !== 'false';
  const tier = q.get('quality');
  const seed = num('seed');
  return {
    seed: seed === null ? null : Math.floor(seed) >>> 0,
    scenario: q.get('scenario') || DEFAULT_SCENARIO,
    bot: q.get('bot') || null,
    quality: isQualityTier(tier) ? tier : null,
    paused: flag('paused'),
    speed: Math.max(0, num('speed') ?? 1),
    time: num('time'),
    touch: flag('touch'),
    debug: q.has('debug') ? (q.get('debug') ?? '') : null,
    record: flag('record'),
    replay: q.get('replay') || null,
    ghost: q.get('ghost') || null,
    weather: isWeatherName(q.get('weather')) ? q.get('weather') as WeatherName : null,
    driven: DRIVING_PARAMS.some((name) => q.has(name)),
    daily: flag('daily'),
    title: q.has('title') ? flag('title') : null,
  };
}
