// The weather on the page (docs/GAME-DESIGN.md §7): the HUD's wind gauge and the forecast the trading post's counter
// gives for the next stretch. Both read the sim's weather (Observation.weather) and hold no rule of their own.
import { worldToStick } from '../sim/core/frames.ts';
import { PLAN } from '../sim/rules/weather.ts';
import type { Forecast, WeatherSnapshot } from '../sim/weather/weather.ts';

/** m/s: below this the gauge hides; a breeze that pushes nothing worth showing. */
const CALM = 1.5;

/** The next stretch's weather in a few words, for the counter; null when there is no next stretch. */
export function forecastText(f: Forecast | null): string | null {
  if (!f) return null;
  const parts = [f.sky >= PLAN.overcastSky[0] ? 'grey skies' : 'fair skies'];
  const speed = Math.round(Math.abs(f.wind));
  parts.push(Math.abs(f.wind) < CALM ? 'calm' : `${f.wind < 0 ? 'headwind' : 'tailwind'} ${speed} m/s`);
  if (f.squall) parts.push('rain squalls');
  if (f.fog) parts.push('fog banks');
  if (f.storm) parts.push('the dusk storm');
  // Each part kept whole on a line, its dot with it: a narrow counter breaks the line only after a dot.
  return parts.map((p) => p.replace(/ /g, '\u00a0')).join('\u00a0· ');
}

/** The wind as the HUD shows it. */
export interface WindGauge {
  /** False in a calm: the gauge hides. */
  show: boolean;
  /** Degrees clockwise from straight up the screen: the way the wind blows as the player sees it. */
  deg: number;
  /** Whole m/s. */
  speed: number;
  /** Up the river or down it. */
  word: 'headwind' | 'tailwind';
}

/**
 * The wind turned to the screen: the view looks along `viewYaw` (the stick's up, which the camera follows), so up
 * the screen is away from the camera and right is the view's right.
 */
export function windGauge(w: WeatherSnapshot['wind'], viewYaw: number): WindGauge {
  const on = worldToStick(w.x, w.z, viewYaw);
  const deg = (Math.atan2(on.mx, on.my) * 180) / Math.PI;
  return { show: w.speed >= CALM, deg, speed: Math.round(w.speed), word: w.along < 0 ? 'headwind' : 'tailwind' };
}
