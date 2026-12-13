// The post office's routine, the same for every bot (docs/GAME-DESIGN.md §2): while the slip holds the raft, build the
// pile into it and pull the lever, through the same InputFrames a person presses. Each bot plays its own way once the
// raft floats free; a board pick (InputFrame.choice) rides along with what this returns.
import { cos, hypot, sin } from '../core/dmath.ts';
import { BTN, type InputFrame, NEUTRAL } from '../input.ts';
import type { Observation } from '../observe.ts';
import { BUILD } from '../rules/build.ts';
import { isFloatPiece } from '../rules/pieces.ts';
import { walkTo } from './helm.ts';

export interface Office {
  /** The input while the slip holds the raft, or null once it floats free (or a script builds it). */
  next(obs: Observation): InputFrame | null;
  /** Still building (as of the last next()): the pile has pieces for the raft, or one is in the paws. */
  readonly building: boolean;
}

export interface OfficeOptions {
  /** Whether it may pull the lever yet, by it with the pile built in (the courier takes its contracts first); always, if
   * absent. */
  ready?(obs: Observation): boolean;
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
 * and Grabs again once the ghost shows that cell green. With the pile done (or after OFFICE.giveUp s) it walks to the
 * raft's corner by the lever and, once `ready` says so, pulls it with Use: the launch (Sim.launch), which closes the
 * post office's board and starts the clock. Once the raft floats free, next() returns null and the bot plays its own
 * way.
 */
export function postOffice(options: OfficeOptions = {}): Office {
  let started = -1;
  /** The tick it reached its spot by the cell it builds, and the cells it gave up on. */
  let at = -1;
  const skipped = new Set<string>();
  let building = true;
  /** The tick the lever came in reach, from when `ready` is waited for (at most OFFICE.readyWait s). */
  let leverAt = -1;
  return {
    get building() {
      return building;
    },
    next(obs) {
      const b = obs.build;
      if (!b.held || b.scripted) {
        building = false;
        return null;
      }
      if (started < 0) started = obs.tick;
      building = true;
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
      // The nearest piece for the raft on the pile, however far off it lies.
      let piece: Observation['build']['pile'][number] | null = null;
      for (const p of target ? b.pile : []) {
        if (!isFloatPiece(p.piece)) continue;
        if (!piece || hypot(p.x - bear.wx, p.z - bear.wz) < hypot(piece.x - bear.wx, piece.z - bear.wz)) piece = p;
      }
      if (piece) {
        const g = bear.grabbables.find((x) => x.kind === 'pile' && x.id === piece.spot);
        if (g && g.inReach && g.ahead) return { ...NEUTRAL, buttons: tap ? BTN.GRAB : 0 };
        return goWorld(obs, piece.x, piece.z, OFFICE.slow);
      }
      // The pile is built in: the lever, from the raft's corner nearest it, pulled once ready (or tired of waiting). It
      // waits by the lever, not on its way: what is taken while it waits lands on the deck clear of the bear.
      building = false;
      if (!b.lever) return { ...NEUTRAL };
      if (bear.nearUsable === 'lever') {
        if (leverAt < 0) leverAt = obs.tick;
        const waiting = options.ready !== undefined && !options.ready(obs) && obs.tick - leverAt < OFFICE.readyWait * TICKS;
        return { ...NEUTRAL, buttons: tap && !waiting ? BTN.USE : 0 };
      }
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
 * `giveUp` s; by the lever it waits at most `readyWait` s for `ready`. Between the jetty and the raft it
 * crosses from `cross` m either side of the gap, at least that far inside the raft's ends.
 */
const OFFICE = {
  stand: 0.9, approach: 0.7, lined: 0.15, slow: 0.5, there: 0.08, patience: 1, pileBy: 0.5, corner: 0.1, giveUp: 150,
  readyWait: 5, cross: 0.6,
} as const;
const TICKS = 50;
