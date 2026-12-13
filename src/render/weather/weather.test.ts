// The weather view on real snapshots: lightning flashes the moment the sim says it struck, toward where it struck,
// dimmer far off and gone in a second and a half; the sky's grey moves in steps that a value wobbling about a step's
// edge does not flip back and forth (each flip re-bakes the light); and dry weather draws no rain.
import { PerspectiveCamera, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { DT } from '../../sim/core/time.ts';
import { NEUTRAL } from '../../sim/input.ts';
import { initPhysics } from '../../sim/physics/rapier.ts';
import { Sim, type Snapshot } from '../../sim/sim.ts';
import { quality } from '../quality.ts';
import { WeatherView } from './index.ts';

beforeAll(async () => {
  await initPhysics();
});

const lum = (c: { r: number; g: number; b: number }) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

/** Steps `sim` until a snapshot shows a strike newer than tick `after`: the snapshots before and after that step. */
function untilStrike(sim: Sim, after = -1): [Snapshot, Snapshot] {
  let prev = sim.snapshot();
  for (let t = 0; t < 30 / DT; t++) {
    sim.step(NEUTRAL);
    const next = sim.snapshot();
    if (next.weather.lightning && next.weather.lightning.tick > after) return [prev, next];
    prev = next;
  }
  throw new Error('no lightning in 30 s of storm');
}

describe('weather view', () => {
  it('flashes as lightning strikes, toward it, and is dark again within a second and a half', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'lab', weather: 'storm' });
    const view = new WeatherView(quality('phone'));
    const [prev, next] = untilStrike(sim);
    const strike = next.weather.lightning!;
    view.read(prev, next, 0);
    const first = lum(view.flash);
    expect(first).toBeGreaterThan(0);
    const toward = new Vector3(-Math.sin(strike.bearing), 0, -Math.cos(strike.bearing));
    expect(view.flashDir.dot(toward)).toBeGreaterThan(0.99);
    // At the storm's height strikes come at least 2.4 s apart, so this one is the last for the next 1.6 s.
    let a = next, late = 0, end = -1;
    for (let t = 0; t < 1.6 / DT; t++) {
      sim.step(NEUTRAL);
      const b = sim.snapshot();
      expect(b.weather.lightning!.tick).toBe(strike.tick);
      view.read(a, b, 0);
      const age = (a.tick - strike.tick) * DT;
      if (age > 0.5) late = Math.max(late, lum(view.flash));
      if (age >= 1.5) end = lum(view.flash);
      a = b;
    }
    expect(late).toBeLessThan(first * 0.5);
    expect(end).toBe(0);
    sim.dispose();
  });

  it('flashes dimmer for a far strike than for a near one', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'lab', weather: 'storm' });
    const view = new WeatherView(quality('phone'));
    const flashes: { distance: number; light: number }[] = [];
    let after = -1;
    for (let k = 0; k < 10; k++) {
      const [prev, next] = untilStrike(sim, after);
      after = next.weather.lightning!.tick;
      // The same moment of each: as it strikes.
      view.read(prev, next, 0);
      flashes.push({ distance: next.weather.lightning!.distance, light: lum(view.flash) });
    }
    flashes.sort((x, y) => x.distance - y.distance);
    const near = flashes[0], far = flashes[flashes.length - 1];
    expect(far.distance).toBeGreaterThan(near.distance * 1.5);
    expect(far.light).toBeLessThan(near.light);
    sim.dispose();
  });

  it('moves the sky in steps, and holds a step while the grey wobbles about its edge', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'lab', weather: 'overcast' });
    const view = new WeatherView(quality('phone'));
    const base = sim.snapshot();
    const at = (sky: number): Snapshot => ({ ...base, weather: { ...base.weather, sky } });
    const steps = new Set<number>();
    let flips = 0, last = 0;
    // The sky closes from clear to grey, wobbling a little as it goes.
    for (let i = 0; i <= 400; i++) {
      const sky = Math.max(0, Math.min(1, (i / 400) * 1.1 + 0.004 * Math.sin(i * 1.7)));
      view.read(at(sky), at(sky), 0);
      steps.add(view.sky.grey);
      if (view.sky.grey !== last) flips++;
      last = view.sky.grey;
    }
    // Every value is a twentieth, it ends closed, and it moved about once a step rather than with every wobble.
    for (const g of steps) expect(Math.abs(g * 20 - Math.round(g * 20))).toBeLessThan(1e-9);
    expect(last).toBe(1);
    expect(flips).toBeLessThanOrEqual(22);
    sim.dispose();
  });

  it('draws no rain in dry weather, and some in rain', async () => {
    const camera = new PerspectiveCamera(55, 0.5, 0.1, 1000);
    for (const [weather, wet] of [['clear', false], ['rain', true]] as const) {
      const sim = await Sim.create({ seed: 1, scenario: 'lab', weather });
      sim.step(NEUTRAL);
      const view = new WeatherView(quality('phone'));
      const s = sim.snapshot();
      view.read(s, s, 0);
      view.rain.update(camera, view.rainNow, view.wind.x, view.wind.z, 0, view.flash, 1, 800);
      expect(view.rain.mesh.visible).toBe(wet);
      expect(view.rain.mesh.geometry.instanceCount > 0).toBe(wet);
      view.dispose();
      sim.dispose();
    }
  });
});
