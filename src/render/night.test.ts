// The night's sky model: when the night falls, and where the moon that takes over the light stands.
import { describe, expect, it } from 'vitest';
import { moonDirection, nightOf } from './night.ts';
import { sunDirection } from './sky.ts';

describe('the night', () => {
  it('falls once the sun is down, and deepens until it is well down', () => {
    expect(nightOf(sunDirection(12).y)).toBe(0);
    expect(nightOf(sunDirection(18.5).y)).toBe(0);
    const late = [20, 20.5, 21, 22].map((h) => nightOf(sunDirection(h).y));
    for (let k = 1; k < late.length; k++) expect(late[k]).toBeGreaterThanOrEqual(late[k - 1]);
    expect(late[late.length - 1]).toBe(1);
  });

  it('has the moon up, ahead of a raft going down the river (south), and climbing as the night goes on', () => {
    for (const h of [19, 20, 22, 24]) {
      const m = moonDirection(h);
      expect(m.length()).toBeCloseTo(1, 5);
      expect(m.y).toBeGreaterThan(0.35);
      expect(m.z).toBeLessThan(0);
    }
    expect(moonDirection(24).y).toBeGreaterThan(moonDirection(20).y);
  });
});
