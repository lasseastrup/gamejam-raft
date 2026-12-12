// Bots press the same InputFrame a person does, deciding from the Observation alone. Headless runs, browser
// playtests and the balance report all play through them (docs/PLAYTESTING.md §3). Every bot starts a run that starts
// in the slipway the same way (postOffice): it builds the pile into the raft and pulls the lever, then plays its own
// way.
import { cos, hypot, sin, wrapAngle } from '../core/dmath.ts';
import { worldToStick } from '../core/frames.ts';
import { Rng } from '../core/rng.ts';
import { BTN, type InputFrame, NEUTRAL } from '../input.ts';
import { boulderWindow, findLine, type Line, lineAt } from '../river/lines.ts';
import { BUILD } from '../rules/build.ts';
import { isFloatPiece } from '../rules/pieces.ts';
import type { Observation } from '../observe.ts';

export interface Bot {
  readonly name: string;
  next(obs: Observation): InputFrame;
}

/**
 * Does nothing on the river: the baseline, which should fail on its own, which proves the hazards bite. At the post
 * office it builds and launches like any bot: idle means it never steers, not that it never leaves.
 */
function idle(): Bot {
  const office = postOffice();
  return { name: 'idle', next: (obs) => office.next(obs) ?? { ...NEUTRAL } };
}

/**
 * Steers as a person would: walks to the tiller and takes it (Use), climbing back aboard first if it fell in, then
 * reads the boulders ahead and picks a line
 * through them wide enough for its raft (river/lines.ts), which keeps to the middle where nothing is in the way. A raft
 * crosses the current only by rowing at an angle to it, so the bot ferries: with boulders ahead it back-ferries, the
 * stern angled toward where the line will be and the oar pulling back, which crosses faster than rowing ahead and
 * slows the raft, buying time, as rafters do among rocks. In open water it rows ahead, the bow angled toward the line.
 * Pinned on a rock, it back-rows and swings the stern toward the middle of the river. It never pushes the raft
 * itself: everything goes through the oar (raft/tiller.ts).
 */
function helmsman(): Bot {
  const office = postOffice();
  let line: Line | null = null;
  let planned = -Infinity;
  let slowSince = -1;
  let freeing = 0;
  return {
    name: 'helmsman',
    next(obs) {
      const building = office.next(obs);
      if (building) return building;
      const r = obs.raft, bear = obs.bear;
      if (!bear.steering) return toTiller(obs);
      const river = obs.river;
      // The steepest line it trusts itself to follow: what back-ferrying crosses, over how fast the water carries it.
      const slope = Math.max(HELM.minSlope, Math.min(HELM.maxSlope, HELM.ferrySpeed / Math.max(1, r.flowSpeed - HELM.backSpeed)));
      if (!line || obs.tick - planned >= HELM.replan) {
        line = findLine(river, { from: r.s, d: r.d, to: r.s + HELM.plan, clearance: r.beam / 2 + HELM.margin, maxSlope: slope });
        planned = obs.tick;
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
      const off = r.d - lineAt(line, r.s + Math.max(HELM.leadMin, r.speed * HELM.leadTime));
      const slide = -r.vx * c.tz + r.vz * c.tx;
      const angle = Math.max(-HELM.maxCross, Math.min(HELM.maxCross, HELM.cross * off + HELM.crossDamp * slide));
      const rocks = boulderWindow(river.boulders, r.s - r.length, r.s + HELM.rocksAhead).length > 0 ||
        river.strainers.some((st) => st.s1 > r.s - r.length && st.s0 < r.s + HELM.rocksAhead);
      // A positive yaw turns the bow left. Rowing ahead, being right of the line angles the bow left; back-ferrying,
      // it angles the stern left, so the bow right. Only where the water runs fast enough that pulling back still lets
      // it drift down: in slow water (a bridge's piers in a glide) back-rowing would hold it still.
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
 * The helmsman's gains. It plans a line `plan` m ahead every `replan` ticks, keeping `margin` m beyond its raft's
 * half width from boulders and banks. The line crosses at most what back-ferrying gains across (`ferrySpeed`, m/s)
 * over how fast the raft still drifts down (the water's speed less `backSpeed`), between `minSlope` and `maxSlope`
 * m per m. It aims for the line `leadTime` s ahead (at least `leadMin` m), and looks for the river's heading
 * `look` m ahead plus `lookPerSpeed` m per m/s. It angles `cross` rad per m off the line and `crossDamp` rad per
 * m/s it slides across, at most `maxCross`; it puts `turn` stick on per radian of heading error and takes `damp`
 * off per rad/s of turning, and rows only within `rowWithin` rad of its heading. Where the water runs faster than
 * `backSpeed` + `backDrift` m/s it back-ferries with boulders within `rocksAhead` m or when more than `backOff` m
 * off the line, pulling `backRow`; otherwise it rows `row` ahead, both `rowOffLine` harder per m off the line. Slower than `pinnedSpeed` m/s for `pinnedTicks` ticks in
 * moving water, it is pinned, and works free for `freeTicks` ticks. Walking to the tiller, it eases off the stick
 * within `slowWithin` m of the grip.
 */
const HELM = {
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
function toTiller(obs: Observation): InputFrame {
  const bear = obs.bear;
  const tap = obs.tick % 2 === 0;
  const back = recover(obs);
  if (back) return back;
  if (!bear.onRaft) return walkTo(obs, 0, 0, 0);
  if (bear.nearTiller) return { ...NEUTRAL, buttons: tap ? BTN.USE : 0 };
  return walkTo(obs, obs.tiller.x, obs.tiller.z, HELM.slowWithin);
}

/** What a bear does that is not where it should be: waits out a fall or a climb, climbs up, swims back aboard. */
function recover(obs: Observation): InputFrame | null {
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
  return null;
}

/**
 * The post office's routine, the same for every bot (docs/GAME-DESIGN.md §2). While the slip holds the raft it builds
 * the pile's float pieces into it, row by row toward the bow and as wide as the raft's stern row: it walks to the
 * nearest piece on the pile and Grabs it, walks onto the raft to stand astern of the next empty cell facing the bow,
 * and Grabs again once the ghost shows that cell green. With the pile done (or after OFFICE.giveUp s), it walks to the
 * raft's corner by the lever and pulls it with Use. Once the raft floats free, next() returns null and the bot plays
 * its own way.
 */
function postOffice(): { next(obs: Observation): InputFrame | null } {
  let started = -1;
  /** The tick it reached its spot by the cell it builds, and the cells it gave up on. */
  let at = -1;
  const skipped = new Set<string>();
  return {
    next(obs) {
      const b = obs.build;
      if (!b.held || b.scripted) return null;
      if (started < 0) started = obs.tick;
      const back = recover(obs);
      if (back) return back;
      const bear = obs.bear, tap = obs.tick % 2 === 0;
      const late = obs.tick - started > OFFICE.giveUp * TICKS;
      const carrying = bear.carrying !== null && bear.carrying.kind !== 'package';
      const target = late ? null : nextCell(b.cells, skipped);
      if (carrying && target) {
        const stand = { x: target.x, z: target.z + OFFICE.stand };
        // Come at it from astern, so the bear faces the bow when it stops.
        const lined = Math.abs(bear.x - stand.x) < OFFICE.lined && bear.z > stand.z - 0.05;
        if (!lined) {
          at = -1;
          return go(obs, stand.x, stand.z + OFFICE.approach, OFFICE.slow);
        }
        if (hypot(bear.x - stand.x, bear.z - stand.z) > OFFICE.there) {
          at = -1;
          return walkTo(obs, stand.x, stand.z, OFFICE.slow);
        }
        if (at < 0) at = obs.tick;
        const g = b.ghost;
        const onTarget = g !== null && g.valid && Math.abs(g.x - target.x) < 0.3 && Math.abs(g.z - target.z) < 0.3;
        const waited = obs.tick - at;
        if (onTarget || (g?.valid && waited > OFFICE.patience * TICKS)) return { ...NEUTRAL, buttons: tap ? BTN.GRAB : 0 };
        if (waited > 2 * OFFICE.patience * TICKS) {
          // That cell will not take it from here: try the next.
          skipped.add(`${target.x},${target.z}`);
          at = -1;
        }
        return { ...NEUTRAL };
      }
      if (carrying) {
        // Nothing left to build: back on the pile with it.
        const pile = bear.grabbables.find((g) => g.kind === 'pile');
        if (pile && pile.distance > OFFICE.pileBy) return goWorld(obs, pile.x, pile.z, 0);
        return { ...NEUTRAL, buttons: tap ? BTN.GRAB : 0 };
      }
      const piece = target ? bear.grabbables.find((g) => g.kind === 'pile' && g.piece !== null && isFloatPiece(g.piece)) : undefined;
      if (piece) {
        if (piece.inReach && piece.ahead) return { ...NEUTRAL, buttons: tap ? BTN.GRAB : 0 };
        return goWorld(obs, piece.x, piece.z, OFFICE.slow);
      }
      // The pile is built in: the lever, from the raft's corner nearest it.
      if (!b.lever) return { ...NEUTRAL };
      if (bear.nearUsable === 'lever') return { ...NEUTRAL, buttons: tap ? BTN.USE : 0 };
      const xs = b.cells.map((c) => c.x), zs = b.cells.map((c) => c.z);
      const inset = 0.5 - OFFICE.corner;
      const cx = Math.max(Math.min(...xs) - inset, Math.min(Math.max(...xs) + inset, b.lever.rx));
      const cz = Math.max(Math.min(...zs) - inset, Math.min(Math.max(...zs) + inset, b.lever.rz));
      if (hypot(bear.x - cx, bear.z - cz) > OFFICE.there) return go(obs, cx, cz, OFFICE.slow);
      // There, but turned away from it: a little stick toward the lever turns it.
      return walkTo(obs, b.lever.rx, b.lever.rz, 8);
    },
  };
}

/**
 * Walks toward a spot in the raft's frame, crossing between the jetty and the raft in the slip square to the raft's side
 * and within its length: never round its ends, where there is only water.
 */
function go(obs: Observation, x: number, z: number, slow: number): InputFrame {
  const b = obs.build, bear = obs.bear;
  const side = b.jetty;
  if (!side) return walkTo(obs, x, z, slow);
  const xs = b.cells.map((c) => c.x), zs = b.cells.map((c) => c.z);
  const edge = side < 0 ? Math.min(...xs) - 0.5 : Math.max(...xs) + 0.5;
  const ashore = (px: number) => (px - edge) * side > 0;
  if (ashore(bear.x) === ashore(x)) return walkTo(obs, x, z, slow);
  const lo = Math.min(...zs) - 0.5 + OFFICE.cross, hi = Math.max(...zs) + 0.5 - OFFICE.cross;
  const zc = Math.max(lo, Math.min(hi, bear.z));
  // Its own side of the gap beside the raft, then straight across to well inside the other.
  if (Math.abs(bear.z - zc) > 0.1 || Math.abs(bear.x - edge) > OFFICE.cross + 0.3) {
    return walkTo(obs, edge + (ashore(bear.x) ? side : -side) * OFFICE.cross, zc, 0);
  }
  return walkTo(obs, edge + (ashore(x) ? side : -side) * 2 * OFFICE.cross, zc, 0);
}

/** go() toward a point in the world. */
function goWorld(obs: Observation, x: number, z: number, slow: number): InputFrame {
  const c = cos(obs.raft.yaw), s = sin(obs.raft.yaw);
  const dx = x - obs.bear.wx, dz = z - obs.bear.wz;
  return go(obs, obs.bear.x + dx * c - dz * s, obs.bear.z + dx * s + dz * c, slow);
}

/**
 * The next cell to build in: the raft grows toward the bow a row at a time, as wide as its stern row, each row filled
 * before the next, to BUILD.maxRows rows.
 */
function nextCell(cells: Observation['build']['cells'], skipped: ReadonlySet<string>): { x: number; z: number } | null {
  const maxZ = Math.max(...cells.map((c) => c.z));
  const columns = cells.filter((c) => Math.abs(c.z - maxZ) < 0.01).map((c) => c.x).sort((a, b) => a - b);
  for (let row = 0; row < BUILD.maxRows; row++) {
    const z = maxZ - row;
    for (const x of columns) {
      if (cells.some((c) => Math.abs(c.x - x) < 0.01 && Math.abs(c.z - z) < 0.01)) continue;
      if (skipped.has(`${x},${z}`)) continue;
      return { x, z };
    }
  }
  return null;
}

/**
 * The post office routine's numbers. It stands `stand` m astern of the middle of the cell it builds (0.4 m inside the
 * deck's edge), coming at it from `approach` m further astern and lined up within `lined` m, easing off the stick
 * within `slow` m; within `there` m it is there. With the ghost on another slot it waits `patience` s before building
 * there anyway, and twice that before trying the next cell. A piece it has no cell for goes back on the pile from
 * within `pileBy` m of it. It pulls the lever from `corner` m inside the raft's corner, and gives up building after
 * `giveUp` s. Between the jetty and the raft it crosses from `cross` m either side of the gap, at least that far
 * inside the raft's ends.
 */
const OFFICE = {
  stand: 0.9, approach: 0.7, lined: 0.15, slow: 0.5, there: 0.08, patience: 1, pileBy: 0.5, corner: 0.1, giveUp: 150,
  cross: 0.6,
} as const;
const TICKS = 50;

/**
 * Walks (or swims) the bear toward a spot in the raft's frame, with the stick relative to the view as a person's
 * is: all the way over, easing off within `slow` m.
 */
function walkTo(obs: Observation, x: number, z: number, slow: number): InputFrame {
  const dx = x - obs.bear.x, dz = z - obs.bear.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d < 0.05) return { ...NEUTRAL };
  const c = cos(obs.raft.yaw), s = sin(obs.raft.yaw);
  const k = (slow > 0 ? Math.min(1, d / slow) : 1) / d;
  const stick = worldToStick((dx * c + dz * s) * k, (-dx * s + dz * c) * k, obs.viewYaw);
  return { mx: stick.mx, my: stick.my, buttons: 0, aim: 0 };
}

function clamp1(v: number): number {
  return v > 1 ? 1 : v < -1 ? -1 : v;
}

/** Random inputs from its own stream, to find crashes and stuck states, once the post office routine launched it. */
function chaos(seed: number): Bot {
  const rng = new Rng(seed, 'bot:chaos');
  const office = postOffice();
  let current: InputFrame = { ...NEUTRAL };
  let hold = 0;
  return {
    name: 'chaos',
    next(obs) {
      const building = office.next(obs);
      if (building) return building;
      if (hold-- <= 0) {
        hold = rng.int(5, 60);
        current = { mx: rng.range(-1, 1), my: rng.range(-1, 1), buttons: rng.int(0, 32), aim: rng.next() };
      }
      return current;
    },
  };
}

export const BOTS = ['idle', 'helmsman', 'chaos'] as const;
export type BotName = (typeof BOTS)[number];

export function createBot(name: string, seed: number): Bot {
  switch (name) {
    case 'idle': return idle();
    case 'helmsman': return helmsman();
    case 'chaos': return chaos(seed);
    default: throw new Error(`unknown bot "${name}" (known: ${BOTS.join(', ')})`);
  }
}
