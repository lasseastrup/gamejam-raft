// The river camera on real runs: the raft stays where the framing promises, the camera's yaw is the sim's view yaw (so
// the stick means up the screen), it keeps over the ground and rises over a fall's lip, and the same ticks give the
// same camera; and the build screen's view from above fits the raft into the part of the screen it leaves clear.
import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createBot } from '../sim/bots/index.ts';
import { EventLog } from '../sim/core/events.ts';
import { emptySample } from '../sim/river/field.ts';
import { NEUTRAL } from '../sim/input.ts';
import { generatedRiver } from '../sim/river/generate.ts';
import { CELL } from '../sim/rules/raft.ts';
import { Sim, type Snapshot } from '../sim/sim.ts';
import { type Bench, CameraRig, RIVER_CAMERA } from './camera.ts';
import { makeGround } from './terrain.ts';

const LANDSCAPE = 16 / 9, PORTRAIT = 390 / 844;

interface Seen {
  /** The raft's place on screen: 0 at the top, 1 at the bottom; 0 left, 1 right. */
  worstLow: number;
  worstHigh: number;
  worstSide: number;
  /** rad, the largest gap between the camera's yaw and the view yaw. */
  yawGap: number;
  /** m, the least height of the camera over the ground. */
  clearance: number;
  /** m, the largest gap between the see-through's line (CameraRig.sight) and the line from the camera to the raft. */
  sightGap: number;
  frames: number;
  last: number[];
  /** While the raft is held in the post office's slip: the bear's middle on screen, farthest from the middle (NDC). */
  slipFrames: number;
  bearDown: number;
  bearUp: number;
  bearSide: number;
}

/** Plays a seed with the helmsman, feeding the rig every tick (as a 50 Hz screen would) and checking every 5th. */
async function watch(seed: number, aspect: number, ticks: number, stride = 1): Promise<Seen> {
  const sim = await Sim.create({ seed });
  const ground = makeGround(sim.river);
  const rig = new CameraRig();
  rig.shakeScale = 0;
  rig.setWorld(sim.river, ground);
  rig.setEvents(sim.events);
  const bot = createBot('helmsman', seed);
  const sample = emptySample();
  const target = new Vector3(), at = new Vector3(), dir = new Vector3();
  const seen: Seen = {
    worstLow: 0, worstHigh: 1, worstSide: 0, yawGap: 0, clearance: Infinity, sightGap: 0, frames: 0, last: [],
    slipFrames: 0, bearDown: -1, bearUp: 1, bearSide: 0,
  };
  let prev: Snapshot = sim.snapshot();
  // The river framing is judged from 3 s after the raft leaves the slip (the building view has eased out by then).
  let river = sim.snapshot().slipway?.held ? Infinity : 100;
  for (let k = 0; k < ticks && !sim.outcome; k++) {
    sim.step(bot.next(sim.observe()));
    const next = sim.snapshot();
    if (k % stride === 0) {
      const p = next.raft.p;
      sim.river.sample(p[0], p[2], sample, sample.segment);
      target.set(p[0], sample.surfaceY, p[2]);
      rig.update(target, next.viewYaw, aspect, prev, next, 1);
      const camera = rig.camera;
      camera.updateMatrixWorld();
      if (next.slipway?.held) {
        if (k > 50 && k % 5 === 0) {
          at.set(next.bear.x, next.bear.y + 0.9, next.bear.z).project(camera);
          seen.bearDown = Math.max(seen.bearDown, -at.y);
          seen.bearUp = Math.min(seen.bearUp, -at.y);
          seen.bearSide = Math.max(seen.bearSide, Math.abs(at.x));
          seen.slipFrames++;
        }
      } else if (river === Infinity) {
        river = k + 150;
      }
      if (k > river && k % 5 === 0) {
        at.copy(target).project(camera);
        const down = 0.5 - 0.5 * at.y, across = 0.5 + 0.5 * at.x;
        seen.worstLow = Math.max(seen.worstLow, down);
        seen.worstHigh = Math.min(seen.worstHigh, down);
        seen.worstSide = Math.max(seen.worstSide, Math.abs(across - 0.5));
        camera.getWorldDirection(dir);
        const yaw = Math.atan2(-dir.x, -dir.z);
        seen.yawGap = Math.max(seen.yawGap, Math.abs(Math.atan2(Math.sin(yaw - next.viewYaw), Math.cos(yaw - next.viewYaw))));
        seen.clearance = Math.min(seen.clearance, camera.position.y - ground.height(camera.position.x, camera.position.z));
        // The see-through ends at the bear's middle, just above the raft, in front of the camera.
        const sight = rig.sight;
        const length = Math.hypot(sight.x, sight.y, sight.z);
        seen.sightGap = Math.max(seen.sightGap, sight.z < 0 && sight.w > 0 ? Math.abs(length - camera.position.distanceTo(target)) : Infinity);
        seen.frames++;
      }
      seen.last = camera.matrixWorld.toArray();
    }
    prev = next;
  }
  sim.dispose();
  return seen;
}

describe('the river camera', () => {
  it('keeps the raft low on a landscape screen and the camera turned exactly with the view', async () => {
    const seen = await watch(3, LANDSCAPE, 3600);
    expect(seen.frames).toBeGreaterThan(400);
    expect(seen.worstLow).toBeLessThan(RIVER_CAMERA.raftLow + 0.06);
    expect(seen.worstHigh).toBeGreaterThan(0.45);
    expect(seen.worstSide).toBeLessThan(0.25);
    expect(seen.yawGap).toBeLessThan(1e-6);
    expect(seen.clearance).toBeGreaterThan(2);
    expect(seen.sightGap).toBeLessThan(1);
  });

  it('keeps the bear in the picture while it builds in the slip, fetching from the far end of the pile', async () => {
    for (const aspect of [LANDSCAPE, PORTRAIT]) {
      const seen = await watch(4, aspect, 1400);
      expect(seen.slipFrames).toBeGreaterThan(150);
      expect(seen.bearDown).toBeLessThan(0.75);
      expect(seen.bearUp).toBeGreaterThan(-0.75);
      expect(seen.bearSide).toBeLessThan(0.75);
    }
  });

  it('keeps the raft above the thumbs on a phone held upright', async () => {
    const seen = await watch(3, PORTRAIT, 3600);
    expect(seen.worstLow).toBeLessThan(RIVER_CAMERA.raftLowPortrait + 0.06);
    expect(seen.worstHigh).toBeGreaterThan(0.35);
    expect(seen.worstSide).toBeLessThan(0.3);
    expect(seen.yawGap).toBeLessThan(1e-6);
  });

  it('runs on the sim clock: the same ticks give the same camera at any frame rate', async () => {
    const a = await watch(6, LANDSCAPE, 1201, 1);
    const b = await watch(6, LANDSCAPE, 1201, 1);
    expect(b.last).toEqual(a.last);
    // Drawn every 4th tick instead (a slower screen), it ends in nearly the same place: the springs are exact.
    const c = await watch(6, LANDSCAPE, 1201, 4);
    const gap = Math.hypot(c.last[12] - a.last[12], c.last[13] - a.last[13], c.last[14] - a.last[14]);
    expect(gap).toBeLessThan(0.6);
  });

  it('rises over the lip of a fall so the raft stays in sight in the pool below', async () => {
    // The first seed whose helmsman goes over a fall early enough to watch quickly. Two rigs watch the same run: one
    // sees the ground and the water, the other does not and so never rises.
    const seed = Array.from({ length: 30 }, (_, i) => i + 1).find((n) => (generatedRiver(n).river.falls[0]?.s ?? Infinity) < 700) ?? 0;
    expect(seed).toBeGreaterThan(0);
    const sim = await Sim.create({ seed });
    const ground = makeGround(sim.river);
    const rigs = [new CameraRig(), new CameraRig()];
    rigs[0].setWorld(sim.river, ground);
    rigs[1].setWorld(sim.river, null);
    for (const rig of rigs) rig.shakeScale = 0;
    const bot = createBot('helmsman', seed);
    const lip = sim.river.falls[0].s;
    const sample = emptySample(), probe = emptySample();
    const target = new Vector3();
    // m: how far the lip, the water above it or the banks reach into the line from the raft's deck to each camera.
    const worst = [-Infinity, -Infinity];
    let prev = sim.snapshot(), frames = 0;
    while (!sim.outcome && sim.tick < 50 * 900) {
      sim.step(bot.next(sim.observe()));
      const next = sim.snapshot();
      const s = sim.observe().raft.s;
      if (s > lip + 20) break;
      if (s > lip - 60) {
        const p = next.raft.p;
        sim.river.sample(p[0], p[2], sample, sample.segment);
        target.set(p[0], sample.surfaceY, p[2]);
        // The deck, wherever the raft is: on the water, or still falling past the lip.
        const deck = Math.max(p[1], target.y) + 0.3;
        for (let r = 0; r < 2; r++) {
          rigs[r].update(target, next.viewYaw, LANDSCAPE, prev, next, 1);
          if (s < lip + 1) continue;
          const c = rigs[r].camera.position;
          for (let i = 1; i <= 20; i++) {
            const f = i / 20;
            const x = p[0] + (c.x - p[0]) * f, y = deck + (c.y - deck) * f, z = p[2] + (c.z - p[2]) * f;
            const top = Math.max(ground.height(x, z), sim.river.sample(x, z, probe, probe.segment).surfaceY);
            worst[r] = Math.max(worst[r], top - y);
          }
        }
        if (s >= lip + 1) frames++;
      }
      prev = next;
    }
    sim.dispose();
    expect(frames).toBeGreaterThan(100);
    // Rising, the camera keeps the deck in sight with room to spare, and clearly more than it would without.
    expect(worst[0]).toBeLessThan(-0.5);
    expect(worst[1] - worst[0]).toBeGreaterThan(0.5);
  });

  it('frames the raft in the slip from above, bow up, in the part of the screen the build screen leaves clear', async () => {
    // The stage's share of the canvas as the build screen lays it out: beside the tray and under the head on a wide
    // screen, between the head and the tray on a phone held upright (src/ui/builder.ts frameCamera).
    const layouts: [number, Bench['rect']][] = [
      [LANDSCAPE, { left: 0.12, top: 0.1, right: 1, bottom: 1 }],
      [PORTRAIT, { left: 0, top: 0.09, right: 1, bottom: 0.84 }],
    ];
    for (const [aspect, rect] of layouts) {
      const sim = await Sim.create({ seed: 7 });
      const sample = emptySample();
      const target = new Vector3();
      const rig = new CameraRig();
      rig.shakeScale = 0;
      rig.setWorld(sim.river, makeGround(sim.river));
      rig.setEvents(sim.events);
      const plan = sim.buildPlan();
      const xs = plan.cells.map((c) => (c.i - plan.ci) * CELL.size), zs = plan.cells.map((c) => (c.j - plan.cj) * CELL.size);
      const m = 1.5 * CELL.size;
      const box = { x0: Math.min(...xs) - m, x1: Math.max(...xs) + m, z0: Math.min(...zs) - m, z1: Math.max(...zs) + m };
      rig.bench = { box, rect };
      let prev = sim.snapshot();
      // Eased in over a few seconds of ticks, with the board up and the bear still.
      for (let k = 0; k < 400; k++) {
        sim.step(NEUTRAL);
        const next = sim.snapshot();
        const p = next.raft.p;
        sim.river.sample(p[0], p[2], sample, sample.segment);
        target.set(p[0], sample.surfaceY, p[2]);
        rig.update(target, next.viewYaw, aspect, prev, next, 1);
        prev = next;
      }
      const camera = rig.camera;
      camera.updateMatrixWorld();
      const q = new Quaternion().fromArray(prev.raft.q), at = new Vector3().fromArray(prev.raft.p);
      const onScreen = (x: number, y: number, z: number) => new Vector3(x, y, z).applyQuaternion(q).add(at).project(camera);
      // Every corner of the box, on the deck and a bear's middle above it, inside the clear part (NDC, y up).
      const left = rect.left * 2 - 1, right = rect.right * 2 - 1, top = 1 - rect.top * 2, bottom = 1 - rect.bottom * 2;
      for (const x of [box.x0, box.x1]) {
        for (const z of [box.z0, box.z1]) {
          for (const y of [0, 0.6]) {
            const v = onScreen(x, y, z);
            expect(v.x).toBeGreaterThan(left - 0.02);
            expect(v.x).toBeLessThan(right + 0.02);
            expect(v.y).toBeGreaterThan(bottom - 0.02);
            expect(v.y).toBeLessThan(top + 0.02);
          }
        }
      }
      // Its middle near the middle of the clear part, and the bow up the screen (so up on the stick is toward it).
      const mid = onScreen((box.x0 + box.x1) / 2, 0, (box.z0 + box.z1) / 2);
      expect(Math.abs(mid.x - (left + right) / 2)).toBeLessThan(0.15);
      expect(Math.abs(mid.y - (top + bottom) / 2)).toBeLessThan(0.2);
      expect(onScreen(0, 0, box.z0).y).toBeGreaterThan(onScreen(0, 0, box.z1).y + 0.2);
      // Looking down steeply: the deck's middle is well below the camera.
      expect(camera.position.y - at.y).toBeGreaterThan(3);
      sim.dispose();
    }
  });

  it('shakes on a big knock and settles back exactly on the view yaw', async () => {
    const sim = await Sim.create({ seed: 2 });
    const sample = emptySample();
    const target = new Vector3(), dir = new Vector3();
    const rig = new CameraRig();
    rig.shakeScale = 1;
    rig.setWorld(sim.river, makeGround(sim.river));
    const log = new EventLog();
    rig.setEvents(log);
    const bot = createBot('idle', 2);
    let prev = sim.snapshot();
    const gaps: number[] = [];
    for (let k = 0; k < 150; k++) {
      sim.step(bot.next(sim.observe()));
      const next = sim.snapshot();
      // A hard knock at tick 60 (the sim's own hits come from rocks; this one is fed to the camera alone).
      if (k === 60) log.push({ tick: next.tick, type: 'hit', speed: 4.5, damage: 30, cells: 2 });
      const p = next.raft.p;
      sim.river.sample(p[0], p[2], sample, sample.segment);
      target.set(p[0], sample.surfaceY, p[2]);
      rig.update(target, next.viewYaw, LANDSCAPE, prev, next, 1);
      rig.camera.updateMatrixWorld();
      rig.camera.getWorldDirection(dir);
      const yaw = Math.atan2(-dir.x, -dir.z);
      gaps.push(Math.abs(Math.atan2(Math.sin(yaw - next.viewYaw), Math.cos(yaw - next.viewYaw))));
      prev = next;
    }
    sim.dispose();
    const before = Math.max(...gaps.slice(0, 60)), during = Math.max(...gaps.slice(60, 80)), after = Math.max(...gaps.slice(120));
    expect(before).toBeLessThan(1e-6);
    expect(during).toBeGreaterThan(0.005);
    expect(after).toBeLessThan(1e-6);
  });
});
