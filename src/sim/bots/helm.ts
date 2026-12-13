// Steering for bots: the helmsman's way down the river, which the courier shares, and getting the bear about the
// deck. Bots decide from the Observation alone and answer with an InputFrame, exactly as a person would.
import { cos, sin, wrapAngle } from '../core/dmath.ts';
import { worldToStick } from '../core/frames.ts';
import { BTN, type InputFrame, NEUTRAL } from '../input.ts';
import type { Observation } from '../observe.ts';
import { boulderWindow, findLine, type Line, type LineQuery, lineAt } from '../river/lines.ts';

/** Where a line would rather run for a while (LineQuery.prefer): the courier's way in to a dock. */
export type Prefer = NonNullable<LineQuery['prefer']>;

export interface Helm {
  /**
   * The stick at the tiller this tick, on a line through what is ahead, drawn toward `prefer` where it is clear; or,
   * given `aimD`, straight for that place across the river, whatever is there (the last few metres in to a jetty,
   * which the line keeps its distance from).
   */
  steer(obs: Observation, prefer?: Prefer | null, aimD?: number): InputFrame;
}

/**
 * Steers as a person would: reads the boulders ahead and picks a line through them wide enough for its raft
 * (river/lines.ts), which keeps to the middle where nothing is in the way. A raft crosses the current only by rowing
 * at an angle to it, so the helm ferries: with boulders ahead it back-ferries, the stern angled toward where the line
 * will be and the oar pulling back, which crosses faster than rowing ahead and slows the raft, buying time, as rafters
 * do among rocks. In open water it rows ahead, the bow angled toward the line. Pinned on a rock, it back-rows and
 * swings the stern toward the middle of the river. It never pushes the raft itself: everything goes through the oar
 * (raft/tiller.ts). Call it only while the bear is at the tiller.
 */
export function makeHelm(): Helm {
  let line: Line | null = null;
  let planned = -Infinity;
  let plannedFor: Prefer | null = null;
  let slowSince = -1;
  let freeing = 0;
  return {
    steer(obs, prefer = null, aimD) {
      const r = obs.raft;
      const river = obs.river;
      // The steepest line it trusts itself to follow: what back-ferrying crosses, over how fast the water carries it.
      const slope = Math.max(HELM.minSlope, Math.min(HELM.maxSlope, HELM.ferrySpeed / Math.max(1, r.flowSpeed - HELM.backSpeed)));
      if (!line || obs.tick - planned >= HELM.replan || prefer !== plannedFor) {
        const q: LineQuery = { from: r.s, d: r.d, to: r.s + HELM.plan, clearance: r.beam / 2 + HELM.margin, maxSlope: slope };
        if (prefer) q.prefer = prefer;
        // The trader's raft at anchor, as a rock (sim/encounters).
        if (obs.encounters.avoid.length) q.avoid = obs.encounters.avoid;
        line = findLine(river, q);
        planned = obs.tick;
        plannedFor = prefer;
      }
      const c = river.centre(r.s);
      // Pinned: slow in fast water for a while. Back-row and swing the stern toward mid-river for a few seconds.
      if (r.speed < HELM.pinnedSpeed && r.flowSpeed > 1) {
        if (slowSince < 0) slowSince = obs.tick;
        else if (obs.tick - slowSince > HELM.pinnedTicks) {
          freeing = HELM.freeTicks;
          slowSince = -1;
        }
      } else slowSince = -1;
      if (freeing > 0) {
        freeing--;
        const towardLeft = r.d > 0;
        // Stern toward the left means the bow swings right, which is right on the stick.
        return { mx: towardLeft ? 1 : -1, my: -1, buttons: 0, aim: 0 };
      }
      // How far (m) the raft is right of where the line will be a little ahead, and how fast it slides to the right.
      const off = r.d - (aimD ?? lineAt(line, r.s + Math.max(HELM.leadMin, r.speed * HELM.leadTime)));
      const slide = -r.vx * c.tz + r.vz * c.tx;
      const angle = Math.max(-HELM.maxCross, Math.min(HELM.maxCross, HELM.cross * off + HELM.crossDamp * slide));
      const rocks = boulderWindow(river.boulders, r.s - r.length, r.s + HELM.rocksAhead).length > 0 ||
        river.strainers.some((st) => st.s1 > r.s - r.length && st.s0 < r.s + HELM.rocksAhead);
      // A positive yaw turns the bow left. Rowing ahead, being right of the line angles the bow left; back-ferrying,
      // it angles the stern left, so the bow right.
      // Only where the water runs fast enough that pulling back still lets it drift down: in slow water (a bridge's
      // piers in a glide, a landing's slack) back-rowing would hold it still.
      const ferry = r.flowSpeed > HELM.backSpeed + HELM.backDrift;
      const back = ferry && (rocks || Math.abs(off) > HELM.backOff);
      const want = river.heading(r.s + HELM.look + r.speed * HELM.lookPerSpeed) + (back ? -angle : angle);
      // Right on the stick turns the raft right (its yaw falls), so it steers by -err, easing off as it already turns.
      const err = wrapAngle(want - r.yaw);
      const turn = clamp1(-(HELM.turn * err - HELM.damp * r.yawRate));
      if (Math.abs(err) > HELM.rowWithin) return { mx: turn, my: 0, buttons: 0, aim: 0 };
      const row = back ? -Math.min(1, HELM.backRow + Math.abs(off) * HELM.rowOffLine) : Math.min(1, HELM.row + Math.abs(off) * HELM.rowOffLine);
      return { mx: turn, my: row, buttons: 0, aim: 0 };
    },
  };
}

/**
 * The helm's gains. It plans a line `plan` m ahead every `replan` ticks, keeping `margin` m beyond its raft's
 * half width from boulders and banks. The line crosses at most what back-ferrying gains across (`ferrySpeed`, m/s)
 * over how fast the raft still drifts down (the water's speed less `backSpeed`), between `minSlope` and `maxSlope`
 * m per m. It aims for the line `leadTime` s ahead (at least `leadMin` m), and looks for the river's heading
 * `look` m ahead plus `lookPerSpeed` m per m/s. It angles `cross` rad per m off the line and `crossDamp` rad per
 * m/s it slides across, at most `maxCross`; it puts `turn` stick on per radian of heading error and takes `damp`
 * off per rad/s of turning, and rows only within `rowWithin` rad of its heading. It back-ferries with boulders
 * within `rocksAhead` m or when more than `backOff` m off the line (only where the water runs faster than `backSpeed`
 * + `backDrift` m/s), pulling `backRow`, and otherwise rows `row`
 * ahead, both `rowOffLine` harder per m off the line. Slower than `pinnedSpeed` m/s for `pinnedTicks` ticks in
 * moving water, it is pinned, and works free for `freeTicks` ticks. Walking to the tiller, it eases off the stick
 * within `slowWithin` m of the grip.
 */
export const HELM = {
  plan: 50, replan: 10, margin: 0.8, ferrySpeed: 0.35, backSpeed: 0.8, minSlope: 0.06, maxSlope: 0.35,
  leadTime: 3, leadMin: 8, look: 4, lookPerSpeed: 1, cross: 0.5, crossDamp: 0.8, maxCross: 1, turn: 2.5, damp: 4,
  rowWithin: 0.5, rocksAhead: 40, backOff: 2, backRow: 0.6, backDrift: 0.6, row: 0.4, rowOffLine: 0.25,
  pinnedSpeed: 0.4, pinnedTicks: 75, freeTicks: 150, slowWithin: 2,
} as const;

/**
 * Gets the bear back to the tiller and takes it: up from the water (swimming to the raft and climbing out), up from
 * hanging on an edge, then over the deck to the grip, slowing as it comes so it does not run off the stern. Buttons
 * are pressed on every other tick, since the sim acts on a press, not on a held button.
 */
export function toTiller(obs: Observation): InputFrame {
  const bear = obs.bear;
  const tap = obs.tick % 2 === 0;
  switch (bear.state) {
    case 'stunned':
    case 'climb':
      return { ...NEUTRAL };
    case 'hang':
      return { ...NEUTRAL, buttons: tap ? BTN.JUMP : 0 };
    case 'swim':
      if (bear.canClimb) return { ...NEUTRAL, buttons: tap ? BTN.JUMP : 0 };
      return walkTo(obs, 0, 0, 0);
  }
  if (!bear.onRaft) return walkTo(obs, 0, 0, 0);
  if (bear.nearTiller) return { ...NEUTRAL, buttons: tap ? BTN.USE : 0 };
  return walkTo(obs, obs.tiller.x, obs.tiller.z, HELM.slowWithin);
}

/**
 * Walks (or swims) the bear toward a spot in the raft's frame, with the stick relative to the view as a person's
 * is: all the way over, easing off within `slow` m.
 */
export function walkTo(obs: Observation, x: number, z: number, slow: number): InputFrame {
  const dx = x - obs.bear.x, dz = z - obs.bear.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d < 0.05) return { ...NEUTRAL };
  const c = cos(obs.raft.yaw), s = sin(obs.raft.yaw);
  const k = (slow > 0 ? Math.min(1, d / slow) : 1) / d;
  const stick = worldToStick((dx * c + dz * s) * k, (-dx * s + dz * c) * k, obs.viewYaw);
  return { mx: stick.mx, my: stick.my, buttons: 0, aim: 0 };
}

export function clamp1(v: number): number {
  return v > 1 ? 1 : v < -1 ? -1 : v;
}
