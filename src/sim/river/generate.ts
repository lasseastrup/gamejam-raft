// The river generator: a run's river from its seed (docs/GAME-DESIGN.md §5). It chains segments (a glide to start,
// then bends, rock gardens, rapids, narrows, waterfalls, forks and glides as FOLLOWS allows, and a landing to end) and turns the
// centreline through them without ever heading back upstream. It picks one discharge for the whole river, so each
// segment's depth follows from its width and speed, and scatters boulders through rock gardens and rapids, always
// leaving a line through them, and driftwood through the calm water. The result is a RiverSpec like the hand-made
// sample's, so everything that reads a river reads this one. Every number is in rules/river.ts; the dev page
// dev/river.html draws any seed's river as a map.
import { cos, PI, sin } from '../core/dmath.ts';
import { Rng } from '../core/rng.ts';
import type { PieceName } from '../rules/pieces.ts';
import { CELL } from '../rules/raft.ts';
import { BOULDERS, DRIFTWOOD, FALLS, FOLLOWS, FORKS, RIVER, SEGMENTS, type SegmentKind } from '../rules/river.ts';
import type { Boulder, Island } from './field.ts';
import { type ForkChannel, type ForkSpec, PolylineRiver, type Profile, type RiverSpec } from './polyline.ts';

export interface Segment {
  kind: SegmentKind;
  /** m along the river where it starts, and how long it is. */
  s: number;
  length: number;
  /** m: the full channel, and the deepest point of its section. */
  width: number;
  depth: number;
  /** m/s: the mean speed the run's discharge gives it. */
  speed: number;
  /** rad it turns over its length (positive turns left, as yaw does). */
  turn: number;
  /** A waterfall's: where its lip is (a share of the segment's length), how far it drops (m), and its pool. */
  fall?: { lip: number; drop: number; poolWidth: number; poolDepth: number };
  /** A fork's: which channel runs fast (-1 left, 1 right), both channels, and the island's half width (m). */
  fork?: { fast: -1 | 1; left: ForkChannel; right: ForkChannel; island: number };
}

/** A piece adrift where the river is calm, set afloat as the raft draws near (rules/river.ts, DRIFTWOOD). */
export interface Driftwood {
  s: number;
  d: number;
  x: number;
  z: number;
  /** Which way it lies. */
  yaw: number;
  piece: PieceName;
  /** Its HP as a share of its piece's. */
  hp: number;
}

export interface GeneratedRiver {
  seed: number;
  /** m³/s through every section. */
  discharge: number;
  segments: Segment[];
  river: PolylineRiver;
  /** In order along the river. */
  driftwood: Driftwood[];
}

/** Where every generated river starts, as the sample does. */
const START: readonly [number, number] = [0, 20];

export function generateRiver(seed: number): GeneratedRiver {
  const rng = new Rng(seed, 'river');
  const discharge = rng.range(RIVER.discharge[0], RIVER.discharge[1]);
  // The chain's own stream decides the segments; what a segment holds besides (a waterfall's drop) has its own, so
  // adding to one kind never reshuffles the rest of the river.
  const segments = chain(rng, new Rng(seed, 'river:detail'), discharge);
  const points = centreline(segments);
  // The spline through the points is a little shorter than the arcs it follows: scale the segments to fit it.
  const planned = segments.reduce((sum, seg) => sum + seg.length, 0);
  const fit = new PolylineRiver(spec(seed, points, segments, discharge, [])).length / planned;
  for (const seg of segments) {
    seg.s *= fit;
    seg.length *= fit;
  }
  const bare = new PolylineRiver(spec(seed, points, segments, discharge, []));
  const boulders = scatter(rng, segments, bare);
  const river = new PolylineRiver(spec(seed, points, segments, discharge, boulders));
  // Its own stream, so the driftwood never moves the river or its boulders.
  return { seed, discharge, segments, river, driftwood: driftwood(new Rng(seed, 'river:driftwood'), segments, river) };
}

/** m from a piece's middle to its corners. */
export const PIECE_REACH = CELL.size * Math.SQRT1_2;

/** Pieces adrift through the calm segments: off the banks, clear of boulders and of each other. */
function driftwood(rng: Rng, segments: readonly Segment[], river: PolylineRiver): Driftwood[] {
  const out: Driftwood[] = [];
  const total = DRIFTWOOD.pieces.reduce((sum, [, w]) => sum + w, 0);
  for (const seg of segments) {
    const count = rng.int(0, DRIFTWOOD.most[seg.kind] + 1);
    for (let placed = 0, tries = 0; placed < count && tries < 20; tries++) {
      const s = rng.range(Math.max(seg.s, DRIFTWOOD.startClear), seg.s + seg.length);
      const room = river.halfWidth(s) - DRIFTWOOD.bankClear;
      const d = rng.range(-1, 1) * room;
      const yaw = rng.range(0, 2 * PI);
      let pick = rng.range(0, total);
      let piece: PieceName = DRIFTWOOD.pieces[0][0];
      for (const [name, w] of DRIFTWOOD.pieces) {
        if (pick < w) {
          piece = name;
          break;
        }
        pick -= w;
      }
      const hp = rng.range(DRIFTWOOD.hp[0], DRIFTWOOD.hp[1]);
      if (room <= 0 || s >= seg.s + seg.length) continue;
      // Not on an island, nor so near one that a piece would rest against it.
      river.island(s, isle);
      if (isle.half > 0 && Math.abs(d - isle.d) < isle.half + DRIFTWOOD.bankClear) continue;
      if (river.boulders.some((b) => near(b.s, b.d, s, d, b.r + DRIFTWOOD.boulderClear + PIECE_REACH))) continue;
      if (out.some((o) => near(o.s, o.d, s, d, DRIFTWOOD.spacing))) continue;
      const c = river.centre(s);
      out.push({ s, d, x: c.x - c.tz * d, z: c.z + c.tx * d, yaw, piece, hp });
      placed++;
    }
  }
  return out.sort((a, b) => a.s - b.s);
}

function near(s0: number, d0: number, s1: number, d1: number, gap: number): boolean {
  const ds = s1 - s0, dd = d1 - d0;
  return ds * ds + dd * dd < gap * gap;
}

/** The run's segments, in order, each with its width, speed, depth and turn. */
function chain(rng: Rng, detail: Rng, discharge: number): Segment[] {
  const segments: Segment[] = [];
  let kind: SegmentKind = 'glide';
  let s = 0;
  let heading = 0;
  for (;;) {
    const rule = SEGMENTS[kind];
    const length = rng.range(rule.length[0], rule.length[1]);
    const width = rng.range(rule.width[0], rule.width[1]);
    let speed = rng.range(rule.speed[0], rule.speed[1]);
    // The section carries the discharge: Q = 2/3 × width × depth × speed over a rounded bed.
    let depth = discharge / ((2 / 3) * width * speed);
    if (depth < RIVER.depth[0] || depth > RIVER.depth[1]) {
      depth = Math.max(RIVER.depth[0], Math.min(RIVER.depth[1], depth));
      speed = discharge / ((2 / 3) * width * depth);
    }
    // Turn either way, leaning back toward the start's heading, and never so far the river could loop over itself.
    let turn = rng.range(rule.turn[0], rule.turn[1]);
    const lean = Math.max(-0.4, Math.min(0.4, -heading / (2 * RIVER.maxHeading)));
    if (rng.next() >= 0.5 + lean) turn = -turn;
    if (Math.abs(heading + turn) > RIVER.maxHeading) turn = -turn;
    if (Math.abs(heading + turn) > RIVER.maxHeading) turn = Math.sign(turn) * (RIVER.maxHeading - Math.abs(heading));
    const radius = Math.max(RIVER.minRadius, RIVER.minRadiusWidths * width);
    if (Math.abs(turn) * radius > length) turn = (Math.sign(turn) * length) / radius;
    const seg: Segment = { kind, s, length, width, depth, speed, turn };
    if (kind === 'falls') {
      seg.fall = {
        lip: detail.range(FALLS.lip[0], FALLS.lip[1]),
        drop: detail.range(FALLS.drop[0], FALLS.drop[1]),
        poolWidth: width * detail.range(FALLS.poolWidth[0], FALLS.poolWidth[1]),
        poolDepth: detail.range(FALLS.poolDepth[0], FALLS.poolDepth[1]),
      };
    }
    if (kind === 'fork') seg.fork = forkOf(detail, discharge, width);
    segments.push(seg);
    s += length;
    heading += turn;
    if (kind === 'landing') return segments;
    kind = s + SEGMENTS.landing.length[0] >= RIVER.length ? 'landing' : pick(rng, FOLLOWS[kind]);
    // A fork is long: near the end one would carry the river far past its length, so the water glides on instead.
    if (kind === 'fork' && s + SEGMENTS.fork.length[1] + SEGMENTS.landing.length[1] > RIVER.length + 200) kind = 'glide';
  }
}

/** A fork's two channels for a river this wide where it parts: one fast and shallow, one slow, sharing the discharge. */
function forkOf(rng: Rng, discharge: number, width: number): NonNullable<Segment['fork']> {
  const fast: -1 | 1 = rng.next() < 0.5 ? -1 : 1;
  const split = rng.range(FORKS.split[0], FORKS.split[1]);
  const share = rng.range(FORKS.share[0], FORKS.share[1]);
  const channel = (w: number, q: number, speed: number): ForkChannel => {
    const depth = Math.max(RIVER.depth[0], Math.min(RIVER.depth[1], q / ((2 / 3) * w * speed)));
    return { width: w, depth, share: q / discharge };
  };
  const quick = channel(width * split, discharge * share, rng.range(FORKS.fastSpeed[0], FORKS.fastSpeed[1]));
  const slow = channel(width * (1 - split), discharge * (1 - share), rng.range(FORKS.slowSpeed[0], FORKS.slowSpeed[1]));
  const island = rng.range(FORKS.island[0], FORKS.island[1]) / 2;
  return fast < 0 ? { fast, left: quick, right: slow, island } : { fast, left: slow, right: quick, island };
}

/** The fork a segment holds, placed where its section holds: it parts after the blend and has rejoined before the next. */
function forkSpecOf(seg: Segment): ForkSpec {
  const f = seg.fork!;
  return { s0: seg.s + RIVER.blend, s1: seg.s + seg.length - RIVER.blend, ramp: FORKS.ramp, island: f.island, left: f.left, right: f.right, fast: f.fast };
}

function pick(rng: Rng, options: readonly (readonly [SegmentKind, number])[]): SegmentKind {
  let total = 0;
  for (const [, w] of options) total += w;
  let roll = rng.next() * total;
  for (const [kind, w] of options) {
    roll -= w;
    if (roll < 0) return kind;
  }
  return options[options.length - 1][0];
}

/** Control points along the segments, each turning at an even rate along its length: arcs, joined smoothly. */
function centreline(segments: readonly Segment[]): [number, number][] {
  let [x, z] = START;
  let heading = 0;
  const points: [number, number][] = [[x, z]];
  for (const seg of segments) {
    const n = Math.max(1, Math.round(seg.length / RIVER.pointSpacing));
    const step = seg.length / n;
    for (let k = 0; k < n; k++) {
      const h = heading + (seg.turn * (k + 0.5)) / n;
      x -= sin(h) * step;
      z -= cos(h) * step;
      points.push([x, z]);
    }
    heading += seg.turn;
  }
  return points;
}

function spec(seed: number, points: [number, number][], segments: readonly Segment[], discharge: number, boulders: Boulder[]): RiverSpec {
  const width: [number, number][] = [];
  const depth: [number, number][] = [];
  const falls: { s: number; drop: number }[] = [];
  const forks: ForkSpec[] = [];
  for (const seg of segments) {
    if (seg.fork) forks.push(forkSpecOf(seg));
    // Hold each segment's section through its middle and blend into the next across the join.
    const blend = Math.min(RIVER.blend, seg.length / 4);
    const end = seg.s + seg.length;
    if (seg.fall) {
      // The approach, shallowing over the lip, then the pool: wider and deep, below the drop.
      const lip = seg.s + seg.fall.lip * seg.length;
      width.push([seg.s + blend, seg.width], [lip, seg.width], [lip + FALLS.poolWiden, seg.fall.poolWidth], [end - blend, seg.fall.poolWidth]);
      depth.push([seg.s + blend, seg.depth], [lip - FALLS.brink, seg.depth], [lip, seg.depth * FALLS.lipDepth]);
      depth.push([lip + FALLS.poolDeepen, seg.fall.poolDepth], [end - blend, seg.fall.poolDepth]);
      falls.push({ s: lip, drop: seg.fall.drop });
      continue;
    }
    width.push([seg.s + blend, seg.width], [end - blend, seg.width]);
    depth.push([seg.s + blend, seg.depth], [end - blend, seg.depth]);
  }
  return {
    name: `river ${seed}`,
    points,
    width: width as Profile,
    depth: depth as Profile,
    discharge,
    slope: RIVER.slope,
    surfaceY: 0,
    boulders,
    falls,
    forks,
  };
}

/**
 * Boulders through each rock garden and rapid: spaced apart, off the banks, and never on the field's line, a way
 * through that weaves across the channel (BOULDERS.corridor). Off the line a raft can be pinned between two of them.
 */
function scatter(rng: Rng, segments: readonly Segment[], river: PolylineRiver): Boulder[] {
  const boulders: Boulder[] = [];
  for (const seg of segments) {
    if (seg.fork) {
      fastChannelRocks(rng, seg, river, boulders);
      continue;
    }
    const rule = SEGMENTS[seg.kind];
    if (rule.boulders <= 0) continue;
    const line = weave(rng, seg, river);
    const count = Math.round((seg.length / 100) * rule.boulders * rng.range(0.7, 1.3));
    for (let placed = 0, tries = 0; placed < count && tries < count * 25; tries++) {
      const r = rng.range(BOULDERS.radius[0], BOULDERS.radius[1]);
      const s = rng.range(seg.s + BOULDERS.endClear, seg.s + seg.length - BOULDERS.endClear);
      const room = river.halfWidth(s) - r - BOULDERS.bankClear;
      if (room <= 0) continue;
      const d = rng.range(-room, room);
      if (onLine(line, s, d, r) || crowded(boulders, s, d, r)) continue;
      const c = river.centre(s);
      boulders.push({ x: c.x - c.tz * d, z: c.z + c.tx * d, r, s, d });
      placed++;
    }
  }
  return boulders.sort((a, b) => a.s - b.s);
}

const isle: Island = { d: 0, half: 0 };

/**
 * Boulders down a fork's fast channel, beside its island, off its bank and the island's edge, clear of a line that
 * weaves gently down the channel's middle. The slow channel stays open water.
 */
function fastChannelRocks(rng: Rng, seg: Segment, river: PolylineRiver, boulders: Boulder[]): void {
  const fork = forkSpecOf(seg);
  const side = fork.fast;
  const width = side < 0 ? fork.left.width : fork.right.width;
  const head = fork.s0 + fork.ramp, tail = fork.s1 - fork.ramp;
  // The channel's middle at s, across the river.
  const middle = (s: number) => {
    river.island(s, isle);
    return isle.d + side * (isle.half + width / 2);
  };
  const room = Math.max(0, width / 2 - BOULDERS.corridor / 2 - BOULDERS.bankClear);
  const line = { s: [] as number[], d: [] as number[] };
  let off = rng.range(-1, 1) * room;
  for (let at = head - BOULDERS.lineStep; at <= tail + 2 * BOULDERS.lineStep; at += BOULDERS.lineStep) {
    off = Math.max(-room, Math.min(room, off + rng.range(-1, 1) * (BOULDERS.lineCross / 3.5) * BOULDERS.lineStep));
    line.s.push(at);
    line.d.push(middle(Math.max(head, Math.min(tail, at))) + off);
  }
  const count = Math.round(((tail - head) / 100) * FORKS.boulders * rng.range(0.7, 1.3));
  for (let placed = 0, tries = 0; placed < count && tries < count * 25; tries++) {
    const r = rng.range(BOULDERS.radius[0], BOULDERS.radius[1]);
    const s = rng.range(head + BOULDERS.endClear, tail - BOULDERS.endClear);
    // A centimetre spare: the field's widths are drawn straight between its points, the island's edge curves.
    const across = width / 2 - r - BOULDERS.bankClear - 0.01;
    if (across <= 0) continue;
    const d = middle(s) + rng.range(-across, across);
    if (onLine(line, s, d, r) || crowded(boulders, s, d, r)) continue;
    const c = river.centre(s);
    boulders.push({ x: c.x - c.tz * d, z: c.z + c.tx * d, r, s, d });
    placed++;
  }
}

/**
 * The field's line: waypoints every BOULDERS.lineStep m, from a little above the segment to a little below it. It
 * keeps within the room the segment's narrowest place leaves, so it never has to jump across where the channel
 * narrows into the next segment.
 */
function weave(rng: Rng, seg: Segment, river: PolylineRiver): { s: number[]; d: number[] } {
  const s: number[] = [], d: number[] = [];
  let narrowest = Infinity;
  for (let at = seg.s; at <= seg.s + seg.length; at += 1) narrowest = Math.min(narrowest, river.halfWidth(at));
  const room = Math.max(0, narrowest - BOULDERS.corridor / 2 - BOULDERS.bankClear);
  let dd = rng.range(-1, 1) * room;
  for (let at = seg.s - BOULDERS.lineStep; at <= seg.s + seg.length + 2 * BOULDERS.lineStep; at += BOULDERS.lineStep) {
    dd = Math.max(-room, Math.min(room, dd + rng.range(-1, 1) * (BOULDERS.lineCross / seg.speed) * BOULDERS.lineStep));
    s.push(at);
    d.push(dd);
  }
  return { s, d };
}

/** Whether a boulder at (s, d) would reach into the line's corridor, anywhere along the stretch it spans. */
function onLine(line: { s: number[]; d: number[] }, s: number, d: number, r: number): boolean {
  const keep = r + BOULDERS.corridor / 2;
  for (let at = s - keep; at <= s + keep; at += 0.5) {
    const k = Math.max(0, Math.min(line.s.length - 2, Math.floor((at - line.s[0]) / BOULDERS.lineStep)));
    const t = Math.max(0, Math.min(1, (at - line.s[k]) / BOULDERS.lineStep));
    const e = t * t * (3 - 2 * t);
    const ld = line.d[k] + (line.d[k + 1] - line.d[k]) * e;
    const ds = at - s, dd = ld - d;
    if (ds * ds + dd * dd < keep * keep) return true;
  }
  return false;
}

function crowded(boulders: readonly Boulder[], s: number, d: number, r: number): boolean {
  for (const b of boulders) {
    const gap = r + b.r + BOULDERS.spacing;
    const ds = b.s - s, dd = b.d - d;
    if (ds * ds + dd * dd < gap * gap) return true;
  }
  return false;
}

const cache = new Map<number, GeneratedRiver>();

/**
 * The river for a seed, built once: a river never changes after it is built, so sims and views share it, and a
 * restart on the same seed does not rebuild the view's water and banks.
 */
export function generatedRiver(seed: number): GeneratedRiver {
  const key = seed >>> 0;
  let found = cache.get(key);
  if (!found) {
    found = generateRiver(key);
    cache.set(key, found);
    // Keep the last few: a session hops between a handful of seeds.
    if (cache.size > 6) cache.delete(cache.keys().next().value!);
  }
  return found;
}
