// Point to steer (steer.ts): the stick says where to go, and the raft turns that way and rows there. Driven on the real
// sim, tick by tick, through the same PointSteer the page runs, and through the page's own Game.
import { describe, expect, it } from 'vitest';
import type { View } from '../render/view.ts';
import { PI } from '../sim/core/dmath.ts';
import { yawOfQuat } from '../sim/core/frames.ts';
import { ticksFor } from '../sim/core/time.ts';
import { BTN, type InputFrame, NEUTRAL } from '../sim/input.ts';
import { Player } from '../sim/replay.ts';
import { STARTER } from '../sim/rules/raft.ts';
import type { Scenario } from '../sim/scenarios/index.ts';
import { Sim, type Snapshot } from '../sim/sim.ts';
import type { Hud } from '../ui/hud.ts';
import { Game } from './game.ts';
import type { Input } from './input.ts';
import { PointSteer, steerToward } from './steer.ts';

const DEG = PI / 180;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const yawOf = (s: Snapshot) => yawOfQuat({ x: s.raft.q[0], y: s.raft.q[1], z: s.raft.q[2], w: s.raft.q[3] });
/** The stick pushed `deg` degrees clockwise from straight up the screen, `len` long. */
const stick = (deg: number, len = 1) => ({ mx: Math.sin(deg * DEG) * len, my: Math.cos(deg * DEG) * len });

/** The still yard river, 44 m wide: room to turn and row any way. */
function pool(layout: readonly string[] = STARTER): Scenario {
  return {
    name: 'pool', description: 'The raft at rest in the middle of a still pool.', river: 'yard', endless: true,
    start: { raft: { s: 60, d: 0, yawOffset: 0 }, layout, carried: 0 },
  };
}

/** A sim with the bear at the oar (Use, then the step to its grip). */
async function atTheOar(scenario: string | Scenario, seed = 1): Promise<Sim> {
  const sim = await Sim.create({ seed, scenario });
  sim.step({ ...NEUTRAL, buttons: BTN.USE });
  for (let i = 0; i < ticksFor(0.5); i++) sim.step(NEUTRAL);
  expect(sim.snapshot().tiller.held).toBe(true);
  return sim;
}

interface Trace {
  /** The heading off the stick's way (or, backing, the stern's way off it), tick by tick, in rad. */
  errors: number[];
  /** m the raft's middle moved along the way the stick pointed in the world at the start, and across it. */
  along: number;
  across: number;
}

/** Holds the player's stick `deg` from up the screen for `seconds`, steered as the page steers it. */
function hold(sim: Sim, deg: number, seconds: number, len = 1, back = false): Trace {
  const steer = new PointSteer();
  let prev = sim.snapshot(), next = prev;
  const start = sim.observe().raft;
  const way = next.viewYaw - deg * DEG;
  const errors: number[] = [];
  for (let i = 0; i < ticksFor(seconds); i++) {
    sim.step(steer.frame({ ...NEUTRAL, ...stick(deg, len) }, prev, next));
    prev = next;
    next = sim.snapshot();
    errors.push(wrap(next.viewYaw - deg * DEG + (back ? PI : 0) - yawOf(next)));
  }
  const end = sim.observe().raft;
  const dx = end.x - start.x, dz = end.z - start.z;
  // Forward of a yaw is (-sin, -cos) and its right (cos, -sin): core/frames.ts.
  const along = -dx * Math.sin(way) - dz * Math.cos(way);
  const across = dx * Math.cos(way) - dz * Math.sin(way);
  return { errors, along, across };
}

/** The first tick on which the heading came within `deg` of the way (Infinity: never). */
function firstWithin(errors: number[], deg: number): number {
  const i = errors.findIndex((e) => Math.abs(e) < deg * DEG);
  return i < 0 ? Infinity : i;
}
/** The furthest the heading swung past the way it was turning to, in rad. */
function overshoot(errors: number[]): number {
  const side = Math.sign(errors[0]);
  return Math.max(0, ...errors.map((e) => -side * e));
}

describe('steerToward', () => {
  it('lets a released stick be, as classic does', () => {
    expect(steerToward(0, 0, 0.3, 1.2, 0.4)).toEqual({ mx: 0, my: 0, down: false });
  });

  it('rows straight ahead when the raft already faces the stick, and turns first when it faces away', () => {
    const ahead = steerToward(0, 1, 0.2, 0.2, 0);
    expect(ahead.mx).toBeCloseTo(0, 5);
    expect(ahead.my).toBeCloseTo(1, 5);
    // Right of a raft facing up the screen: right on the tiller (its yaw falls), and next to no rowing yet.
    const right = steerToward(1, 0, 0, 0, 0);
    expect(right.mx).toBeGreaterThan(0.9);
    expect(Math.abs(right.my)).toBeLessThan(0.1);
    // The stick's length is how hard it rows.
    expect(steerToward(0, 0.5, 0, 0, 0).my).toBeCloseTo(0.5, 5);
  });

  it('eases off a turn the raft is already making', () => {
    // A little right of the raft's heading: some right on the tiller, and less while it already turns right (its yaw
    // falling) at 0.4 rad/s, which carries it there by itself.
    const s = stick(10);
    const still = steerToward(s.mx, s.my, 0, 0, 0).mx;
    expect(still).toBeGreaterThan(0.3);
    expect(steerToward(s.mx, s.my, 0, 0, -0.4).mx).toBeLessThan(still - 0.3);
  });

  it('pulled back, back-rows with the stern toward the stick, unless the bow is the nearer end', () => {
    // A raft facing up the screen: it keeps its heading and back-rows.
    const back = steerToward(0, -1, 0, 0, 0);
    expect(Math.abs(back.mx)).toBeLessThan(0.01);
    expect(back.my).toBeLessThan(-0.99);
    // A raft facing the camera already: it rows straight there.
    const ahead = steerToward(0, -1, 0, PI, 0);
    expect(ahead.my).toBeGreaterThan(0.99);
    // Up the screen on a raft facing the camera: it turns round first.
    expect(Math.abs(steerToward(0, 1, 0, PI, 0).mx)).toBe(1);
  });

  it('holds on either side of the line between rowing and back-rowing until the stick is clearly over it', () => {
    const s = stick(105);
    expect(steerToward(s.mx, s.my, 0, 0, 0, false).down).toBe(false);
    expect(steerToward(s.mx, s.my, 0, 0, 0, true).down).toBe(true);
    const far = stick(130), near = stick(80);
    expect(steerToward(far.mx, far.my, 0, 0, 0, false).down).toBe(true);
    expect(steerToward(near.mx, near.my, 0, 0, 0, true).down).toBe(false);
  });
});

describe('point to steer on the river', () => {
  it('the stick right of downstream turns the raft that way within seconds, without swinging past, and rows it there', async () => {
    const sim = await atTheOar(pool());
    const t = hold(sim, 90, 10);
    sim.dispose();
    // A quarter turn: the starter raft turns at most about 30°/s.
    const within = firstWithin(t.errors, 15);
    expect(within).toBeGreaterThan(0);
    expect(within).toBeLessThan(ticksFor(4.5));
    expect(overshoot(t.errors)).toBeLessThan(8 * DEG);
    // Settled: it stays on the heading, no wobble.
    const last = t.errors.slice(-ticksFor(3));
    expect(Math.max(...last.map(Math.abs))).toBeLessThan(3 * DEG);
    // And it went that way.
    expect(t.along).toBeGreaterThan(3);
    expect(Math.abs(t.across)).toBeLessThan(t.along / 3);
  });

  it('a big raft takes longer, and still settles on the heading without a large overshoot', async () => {
    const sim = await atTheOar(pool(['LLLLL', 'LLLLL', 'LLLLL', 'LLLLL', 'LLLLL', 'LLLLL']));
    const t = hold(sim, -60, 12);
    sim.dispose();
    const within = firstWithin(t.errors, 15);
    expect(within).toBeGreaterThan(0);
    expect(within).toBeLessThan(ticksFor(7));
    expect(overshoot(t.errors)).toBeLessThan(10 * DEG);
    expect(Math.max(...t.errors.slice(-ticksFor(3)).map(Math.abs))).toBeLessThan(4 * DEG);
  });

  it('pushed less far, it rows less hard', async () => {
    const full = await atTheOar(pool()), half = await atTheOar(pool());
    const a = hold(full, 0, 8), b = hold(half, 0, 8, 0.5);
    full.dispose();
    half.dispose();
    expect(b.along).toBeGreaterThan(1);
    expect(b.along).toBeLessThan(0.8 * a.along);
  });

  it('the stick downstream keeps a drifting raft facing downstream, and rows it on faster than the water', async () => {
    const steered = await atTheOar('drift'), drifting = await atTheOar('drift');
    const s0 = steered.observe().raft.s;
    const t = hold(steered, 0, 12);
    for (let i = 0; i < ticksFor(12); i++) drifting.step(NEUTRAL);
    const obs = steered.observe();
    // Facing the view's way, which is down the river, and the river's own heading there.
    expect(Math.max(...t.errors.map(Math.abs))).toBeLessThan(6 * DEG);
    expect(Math.abs(wrap(obs.raft.yaw - steered.river.heading(obs.raft.s)))).toBeLessThan(10 * DEG);
    expect(obs.raft.s - s0).toBeGreaterThan(5);
    expect(obs.raft.s).toBeGreaterThan(drifting.observe().raft.s + 3);
    steered.dispose();
    drifting.dispose();
  });

  it('pulled back, the raft keeps facing downstream and back-rows toward the camera', async () => {
    const sim = await atTheOar(pool());
    const t = hold(sim, 180, 8, 1, true);
    sim.dispose();
    expect(Math.max(...t.errors.map(Math.abs))).toBeLessThan(6 * DEG);
    expect(t.along).toBeGreaterThan(3);
  });

  it('down and to the right, it turns its stern that way and back-ferries there', async () => {
    const sim = await atTheOar(pool());
    const t = hold(sim, 135, 10, 1, true);
    sim.dispose();
    expect(firstWithin(t.errors, 15)).toBeLessThan(ticksFor(3));
    expect(t.along).toBeGreaterThan(3);
    expect(Math.abs(t.across)).toBeLessThan(t.along / 3);
  });
});

/** The page's Game on stand-ins for the view and the HUD, its keys a script of frames (the last one held). */
function page(script: InputFrame[]): Game {
  let i = 0;
  const view = { rig: { setEvents() {}, snap() {} }, setRiver() {}, ticked() {}, resize() {}, setTime() {}, render() {} };
  const hud = { setTuned() {}, setReplay() {}, update() {}, setPaused() {} };
  const input = { sample: () => ({ ...script[Math.min(i++, script.length - 1)] }), touch: null };
  return new Game(view as unknown as View, input as unknown as Input, hud as unknown as Hud);
}

/**
 * The player takes the tiller and pushes the stick right for 4 s, on the page, in a tiller mode: on the lab river's
 * glide, which has no post office whose board would hold the bear still.
 */
async function played(tiller: 'point' | 'classic', push = stick(90)) {
  const take = [{ ...NEUTRAL, buttons: BTN.USE }, ...Array.from({ length: 25 }, () => ({ ...NEUTRAL }))];
  const game = page([...take, { ...NEUTRAL, ...push }]);
  game.tiller = tiller;
  await game.reset({ seed: 1, scenario: 'lab' });
  const sim = game.sim!;
  const start = sim.observe().raft.yaw;
  for (let i = 0; i < take.length + ticksFor(4); i++) game.tick();
  const replay = game.recorder!.replay();
  const player = new Player(replay);
  // What the sim was sent, tick by tick, as the replay keeps it.
  const frames = Array.from({ length: replay.ticks }, () => player.next());
  const result = { turned: wrap(sim.observe().raft.yaw - start), replay, frames, hash: sim.hash() };
  sim.dispose();
  return result;
}

describe('point to steer on the page', () => {
  it('steers the player\'s stick at the oar, records what it sent, and the replay plays it back without it', async () => {
    const run = await played('point');
    // Right of downstream: the raft turned right (its yaw fell) most of the way to a quarter turn.
    expect(run.turned).toBeLessThan(-50 * DEG);
    // What went to the sim is the assist's stick, not the player's (1, 0): by the end it rows.
    expect(run.frames.slice(-ticksFor(1)).every((f) => f.my > 0.5 && f.mx < 0.9)).toBe(true);
    const sim = await Sim.create({ seed: run.replay.seed, scenario: run.replay.scenario });
    const player = new Player(run.replay);
    for (let i = 0; i < run.replay.ticks; i++) sim.step(player.next());
    expect(sim.hash()).toBe(run.hash);
    sim.dispose();
  });

  it('classic hands the stick to the oar as it is', async () => {
    const run = await played('classic');
    expect(run.frames.slice(-ticksFor(1)).every((f) => f.mx === 1 && f.my === 0)).toBe(true);
    expect(run.turned).toBeLessThan(-50 * DEG);
  });

  it('a stick let go sends exactly what classic sends', async () => {
    const point = await played('point', { mx: 0, my: 0 });
    const classic = await played('classic', { mx: 0, my: 0 });
    expect(point.hash).toBe(classic.hash);
  });
});
