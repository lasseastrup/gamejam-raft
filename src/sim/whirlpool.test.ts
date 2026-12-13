// A whirlpool below fast water: its water turns round the eye, the side toward the centreline running downstream with
// the current that peels off into it, and its surface dips at the eye. A raft drifting into it is drawn in, spun
// round and let go; the helmsman steers past it.
import { describe, expect, it } from 'vitest';
import { createBot } from './bots/index.ts';
import { NEUTRAL } from './input.ts';
import { emptySample } from './river/field.ts';
import { generateRiver } from './river/generate.ts';
import { riverProblems } from './river/invariants.ts';
import { PolylineRiver } from './river/polyline.ts';
import { WHIRLPOOL_RIVER, whirlpoolRiver } from './river/sample.ts';
import { STRETCHES, WHIRLPOOL_ABOVE } from './rules/river.ts';
import { Sim } from './sim.ts';

/** How far the river runs along its centreline at (s, d) in this river: the flow's part along the tangent. */
function along(river: PolylineRiver, s: number, d: number): number {
  const c = river.centre(s), out = emptySample();
  river.sample(c.x - c.tz * d, c.z + c.tx * d, out);
  return out.flowX * c.tx + out.flowZ * c.tz;
}

function wrap(a: number): number {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

describe('a whirlpool', () => {
  it('turns the water round its eye, its side toward the centreline downstream, and hollows the surface there', () => {
    const river = whirlpoolRiver(), w = river.whirlpools[0];
    const plain = new PolylineRiver({ ...WHIRLPOOL_RIVER, whirlpools: [] });
    // Toward the centreline it runs downstream at its own speed, faster than the river there (whose own flow it
    // stills); toward the bank it runs against the current, upstream.
    expect(along(river, w.s, w.d - w.core)).toBeGreaterThan(Math.max(0.9 * w.speed, along(plain, w.s, w.d - w.core)));
    expect(along(river, w.s, w.d + w.core)).toBeLessThan(0);
    // The surface dips at the eye by its dip, and is the plain river's beyond its reach.
    const a = emptySample(), b = emptySample();
    river.sample(w.x, w.z, a);
    plain.sample(w.x, w.z, b);
    expect(b.surfaceY - a.surfaceY).toBeGreaterThan(0.9 * w.dip);
    expect(b.surfaceY - a.surfaceY).toBeLessThan(1.1 * w.dip);
    // Its slope leans in toward the eye, so the water presses what floats there inward.
    const c = river.centre(w.s);
    river.sample(c.x - c.tz * (w.d + w.core), c.z + c.tx * (w.d + w.core), a);
    plain.sample(c.x - c.tz * (w.d + w.core), c.z + c.tx * (w.d + w.core), b);
    const out = { x: -c.tz, z: c.tx };
    expect((a.slopeX - b.slopeX) * out.x + (a.slopeZ - b.slopeZ) * out.z).toBeGreaterThan(0);
    expect(along(river, w.s + w.reach + 1, w.d)).toBeCloseTo(along(plain, w.s + w.reach + 1, w.d), 9);
  });

  it('draws in a raft drifting at its eye, spins it round and lets the river carry it on', async () => {
    const w = whirlpoolRiver().whirlpools[0];
    const sim = await Sim.create({ seed: 1, scenario: 'whirlpool' });
    let inside = 0, turned = 0, last = sim.observe().raft.yaw;
    while (sim.observe().raft.s < w.s + 30 && !sim.outcome && sim.tick < 50 * 150) {
      sim.step(NEUTRAL);
      const r = sim.observe().raft;
      const step = wrap(r.yaw - last);
      last = r.yaw;
      if (Math.hypot(r.x - w.x, r.z - w.z) < w.reach) {
        inside++;
        turned += step;
      }
    }
    expect(sim.outcome).toBeNull();
    expect(sim.observe().raft.s).toBeGreaterThan(w.s + 30);
    // Held a while and turned well round, the way its water turns (clockwise seen from above lowers the yaw).
    expect(inside / 50).toBeGreaterThan(5);
    expect(-turned).toBeGreaterThan(Math.PI / 4);
    sim.dispose();
  });

  it('is steered past by the helmsman, who keeps off its core', async () => {
    const w = whirlpoolRiver().whirlpools[0];
    const sim = await Sim.create({ seed: 1, scenario: 'whirlpool' });
    const bot = createBot('helmsman', 1);
    let closest = Infinity;
    while (sim.observe().raft.s < w.s + 30 && !sim.outcome && sim.tick < 50 * 150) {
      sim.step(bot.next(sim.observe()));
      const r = sim.observe().raft;
      closest = Math.min(closest, Math.hypot(r.x - w.x, r.z - w.z));
    }
    expect(sim.observe().raft.s).toBeGreaterThan(w.s + 30);
    expect(closest).toBeGreaterThan(w.core + 1.5);
    sim.dispose();
  });
});

describe('the generator', () => {
  it('sets whirlpools turning below fast water, more often further down the river', () => {
    const byStretch = new Array<number>(STRETCHES.count).fill(0);
    for (let seed = 1; seed <= 60; seed++) {
      const g = generateRiver(seed);
      for (const w of g.river.whirlpools) {
        const k = g.segments.findIndex((x) => w.s >= x.s && w.s < x.s + x.length);
        expect(['glide', 'bend']).toContain(g.segments[k].kind);
        expect(WHIRLPOOL_ABOVE).toContain(g.segments[k - 1].kind);
        expect(w.sense).toBe(w.d > 0 ? 1 : -1);
        byStretch[w.stretch]++;
      }
    }
    expect(byStretch.reduce((a, b) => a + b, 0)).toBeGreaterThan(30);
    expect(byStretch[0]).toBeLessThan(byStretch[STRETCHES.count - 1]);
  });

  it('leaves the line into a rock garden below a whirlpool open', () => {
    // Seed 500's last stretch: narrows, a tight bend, then a rock garden. A whirlpool at the bend's foot once closed
    // every way of crossing to the field's line in time.
    expect(riverProblems(generateRiver(500))).toEqual([]);
  });
});
