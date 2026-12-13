// The weather on the page: the counter's forecast in words, and the wind gauge turned to the screen.
import { describe, expect, it } from 'vitest';
import type { WeatherSnapshot } from '../sim/weather/weather.ts';
import { forecastText, windGauge } from './weather.ts';

const plain = (s: string | null) => s?.replace(/ /g, ' ') ?? null;
const wind = (x: number, z: number, along: number): WeatherSnapshot['wind'] =>
  ({ x, z, along, speed: Math.hypot(x, z), base: along, gust: 0 });

describe('the weather on the page', () => {
  it('says the next stretch in a few words, and nothing on the last', () => {
    expect(forecastText(null)).toBeNull();
    const grey = plain(forecastText({ stretch: 2, sky: 0.8, wind: -5.6, squall: true, fog: false, storm: true }));
    expect(grey).toBe('grey skies · headwind 6 m/s · rain squalls · the dusk storm');
    const fair = plain(forecastText({ stretch: 1, sky: 0.1, wind: 3.2, squall: false, fog: true, storm: false }));
    expect(fair).toBe('fair skies · tailwind 3 m/s · fog banks');
  });

  it('turns the wind to the screen: up is away from the camera, and a calm hides it', () => {
    // The view looks along -z at yaw 0 (core/frames.ts), so a wind toward +z blows at the camera.
    const head = windGauge(wind(0, 5, -5), 0);
    expect(head.show).toBe(true);
    expect(head.word).toBe('headwind');
    expect(Math.abs(head.deg)).toBeGreaterThan(175);
    const tail = windGauge(wind(0, -5, 5), 0);
    expect(Math.abs(tail.deg)).toBeLessThan(5);
    expect(tail.word).toBe('tailwind');
    // Toward +x is the view's right at yaw 0; turned a quarter round, the same wind blows up or down the screen.
    expect(windGauge(wind(5, 0, 5), 0).deg).toBeCloseTo(90, 5);
    expect(Math.abs(Math.abs(windGauge(wind(5, 0, 5), Math.PI / 2).deg) - 90)).toBeGreaterThan(80);
    expect(windGauge(wind(0.6, 0.6, 0.8), 0).show).toBe(false);
  });
});
