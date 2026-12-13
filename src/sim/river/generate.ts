// The river generator: a run's river from its seed (docs/GAME-DESIGN.md §2, §5). It lays out the run: the post
// office's pool, then stretches that each start with a glide and chain bends, rock gardens, rapids, narrows,
// waterfalls, forks and glides as FOLLOWS allows, a landing between each two stretches and the harbour at the mouth.
// It turns the centreline through them without ever heading back upstream. It picks one discharge for the whole
// river, so each segment's depth follows from its width and speed, scatters boulders through rock gardens and
// rapids, always leaving a line through them, fells trees (strainers) from the outside bank of bends and into rapids,
// builds docks into each stretch's calm water, a trading post at each landing and the harbour's pier, throws a low
// bridge across a glide or narrows in most stretches, sets whirlpools turning where fast water gives way to calm, and
// lays driftwood through the calm water. The result is a RiverSpec like the hand-made sample's, so everything that
// reads a river reads this one. Every number is in rules/river.ts; the dev page dev/river.html draws any seed's river
// as a map.
import { cos, hypot, PI, sin } from '../core/dmath.ts';
import { Rng } from '../core/rng.ts';
import type { PieceName } from '../rules/pieces.ts';
import { CELL } from '../rules/raft.ts';
import {
  BOULDERS, BRIDGES, DAMS, DOCKS, DRIFTWOOD, FALLS, FOLLOWS, FORKS, RIVER, SEGMENTS, type SegmentKind, STRAINERS, STRETCHES,
  WHIRLPOOL_ABOVE, WHIRLPOOLS,
} from '../rules/river.ts';
import { BIOME_TIERS, type BiomeId, BIOMES } from '../rules/biomes.ts';
import { GRAVITY } from '../rules/world.ts';
import {
  type BiomeSpan, type Boulder, emptySample, type Island, type RiverField, type Strainer, type Whirlpool,
} from './field.ts';
import { hasClearLine, passesStrainer, STARTER_CLEARANCE } from './lines.ts';
import {
  type BridgeSpec, type DockSpec, type ForkChannel, type ForkSpec, placeStrainer, PolylineRiver, type Profile, type RiverSpec,
  type StrainerSpec, type WhirlpoolSpec,
} from './polyline.ts';

export interface Segment {
  kind: SegmentKind;
  /** The stretch it belongs to (0 for the first), or -1 for the post office's pool, a landing and the harbour. */
  stretch: number;
  /** The biome it runs through: its stretch's (the post office's pool the first's, a landing the one above it). */
  biome: BiomeId;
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
  /**
   * A fork's: which channel runs fast (-1 left, 1 right), both channels, the island's half width (m), and, where a
   * beaver dam closes the slow channel, where along the island it stands (a share of the way from its head to its tail).
   */
  fork?: { fast: -1 | 1; left: ForkChannel; right: ForkChannel; island: number; dam?: number };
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

/** A stretch of the run, between the post office or a landing and the next landing or the harbour. */
export interface Stretch {
  index: number;
  /** m along the river where it starts and ends. */
  s0: number;
  s1: number;
  biome: BiomeId;
}

export interface GeneratedRiver {
  seed: number;
  /** m³/s through every section. */
  discharge: number;
  segments: Segment[];
  stretches: Stretch[];
  /** m along the river where the harbour's bay starts: reaching it ends the run. */
  harbour: number;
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
  const segments = chain(rng, new Rng(seed, 'river:detail'), discharge, chooseBiomes(new Rng(seed, 'river:biomes')));
  damForks(new Rng(seed, 'river:dams'), segments, discharge);
  const points = centreline(segments);
  // The spline through the points is a little shorter than the arcs it follows: scale the segments to fit it.
  const planned = segments.reduce((sum, seg) => sum + seg.length, 0);
  const fit = new PolylineRiver(spec(seed, points, segments, discharge, [], [], [], [], [])).length / planned;
  for (const seg of segments) {
    seg.s *= fit;
    seg.length *= fit;
  }
  const bare = new PolylineRiver(spec(seed, points, segments, discharge, [], [], [], [], []));
  const boulders = scatter(rng, segments, bare);
  // The strainers, the docks, the bridges, the whirlpools and the driftwood have their own streams, so none moves the
  // river, its boulders or the others.
  const rocky = new PolylineRiver(spec(seed, points, segments, discharge, boulders, [], [], [], []));
  const strainers = placeStrainers(new Rng(seed, 'river:strainers'), segments, rocky);
  const wooded = new PolylineRiver(spec(seed, points, segments, discharge, boulders, [], strainers, [], []));
  const docks = placeDocks(new Rng(seed, 'river:docks'), segments, wooded);
  const docked = new PolylineRiver(spec(seed, points, segments, discharge, boulders, docks, strainers, [], []));
  const bridged = placeBridges(new Rng(seed, 'river:bridges'), segments, docked);
  // The piers join the boulders, in order along the river.
  const all = [...boulders, ...bridged.piers].sort((a, b) => a.s - b.s);
  const bridgedRiver = new PolylineRiver(spec(seed, points, segments, discharge, all, docks, strainers, bridged.bridges, []));
  const whirlpools = placeWhirlpools(new Rng(seed, 'river:whirlpools'), segments, bridgedRiver);
  const river = new PolylineRiver(spec(seed, points, segments, discharge, all, docks, strainers, bridged.bridges, whirlpools));
  const stretches: Stretch[] = [];
  for (const seg of segments) {
    if (seg.stretch < 0) continue;
    const last = stretches[stretches.length - 1];
    if (last && last.index === seg.stretch) last.s1 = seg.s + seg.length;
    else stretches.push({ index: seg.stretch, s0: seg.s, s1: seg.s + seg.length, biome: seg.biome });
  }
  const harbour = segments[segments.length - 1].s;
  return { seed, discharge, segments, stretches, harbour, river, driftwood: driftwood(new Rng(seed, 'river:driftwood'), segments, river) };
}

/**
 * Fallen trees: one on the outside bank of a bend, where the water carries drift, with chance `STRAINERS.bend` (two
 * if the bend is long), and one on either bank of rapids with chance `STRAINERS.rapids`. Each reaches out as far as leaves `way` m of open water
 * past its crown, falls clear of the boulders on its own bank, and never where it would close the line past it or
 * through a boulder field: its own rapids, or the field just below its bend.
 */
function placeStrainers(rng: Rng, segments: readonly Segment[], river: PolylineRiver): StrainerSpec[] {
  const out: StrainerSpec[] = [];
  const shapes: Strainer[] = [];
  for (const seg of segments) {
    const kind = seg.kind === 'bend' ? STRAINERS.bend : seg.kind === 'rapids' ? STRAINERS.rapids : 0;
    if (kind === 0) continue;
    const chance = kind * BIOMES[seg.biome].strainers;
    const spans = seg.kind === 'bend' && seg.length >= STRAINERS.pair ? [STRAINERS.first, STRAINERS.at] : [STRAINERS.at];
    for (const span of spans) {
      // Every candidate draws all its numbers, so whether one tree falls never moves another.
      const roll = rng.next(), at = rng.range(span[0], span[1]), bank = rng.next();
      const share = rng.range(STRAINERS.reach[0], STRAINERS.reach[1]), lean = rng.range(STRAINERS.lean[0], STRAINERS.lean[1]);
      const radius = rng.range(STRAINERS.radius[0], STRAINERS.radius[1]);
      const count = rng.int(STRAINERS.boughs[0], STRAINERS.boughs[1] + 1);
      const boughs: StrainerSpec['boughs'][number][] = [];
      for (let k = 0; k < count; k++) {
        // Spread out along the trunk's outer two thirds, on alternate sides, some reaching up and some dipping into the
        // water; the last two make the crown, one to either side of the tip, so a raft pinned on the trunk cannot slide
        // off round it.
        const crown = k >= count - 2;
        const t = crown ? 1 : 0.35 + (0.65 * (k + rng.next())) / (count - 2);
        const length = rng.range(STRAINERS.bough[0], STRAINERS.bough[1]), spread = crown ? rng.range(0.7, 1.3) : rng.range(0.4, 1.1);
        const rise = crown ? rng.range(-0.25, 0.35) : rng.next() < 0.55 ? rng.range(0.25, 0.9) : rng.range(-0.6, -0.15);
        boughs.push({ t, way: k % 2 === 0 ? 1 : -1, length, spread, rise, radius: rng.range(STRAINERS.boughRadius[0], STRAINERS.boughRadius[1]) });
      }
      if (roll >= chance) continue;
      const s = seg.s + at * seg.length;
      const side: -1 | 1 = seg.kind === 'bend' ? (seg.turn > 0 ? 1 : -1) : bank < 0.5 ? -1 : 1;
      const edge = river.halfWidth(s), c = river.centre(s);
      const tree: StrainerSpec = { s, side, reach: share * 2 * edge, lean, radius, boughs };
      // Its crown reaches past the trunk's tip: shorten the trunk until the way past it is open.
      const over = placeStrainer(tree, c, edge, 0).out - (2 * edge - STRAINERS.way);
      if (over > 0) tree.reach -= over;
      const shape = placeStrainer(tree, c, edge, 0);
      if (tree.reach < STRAINERS.shortest || shape.out > 2 * edge - STRAINERS.way) continue;
      const crowded = (b: Boulder) => b.s > shape.s0 - STRAINERS.clear - b.r && b.s < shape.s1 + STRAINERS.clear + b.r &&
        side * b.d > edge - shape.out - STRAINERS.clear - b.r;
      if (river.boulders.some(crowded)) continue;
      const view = withTrees(river, [...shapes, shape]);
      const below = segments[segments.indexOf(seg) + 1];
      const fields = [seg, below].filter((f) => f && (SEGMENTS[f.kind].boulders > 0 || f.fork));
      const closes = (f: Segment) => !hasClearLine(view, f.s - 10, f.s + f.length, STARTER_CLEARANCE, (1.6 * BOULDERS.lineCross) / f.speed);
      if (fields.some(closes) || !passesStrainer(view, shape)) continue;
      shapes.push(shape);
      out.push(tree);
    }
  }
  return out;
}

/** The river as the line finder sees it, with these fallen trees in it. */
function withTrees(river: PolylineRiver, strainers: readonly Strainer[]): RiverField {
  return {
    name: river.name, length: river.length, boulders: river.boulders, falls: river.falls, forks: river.forks, docks: river.docks, strainers,
    bridges: river.bridges, whirlpools: river.whirlpools, dams: river.dams, biomes: river.biomes,
    sample: (x, z, out, hint) => river.sample(x, z, out, hint),
    centre: (s, out) => river.centre(s, out),
    halfWidth: (s) => river.halfWidth(s),
    island: (s, out) => river.island(s, out),
    heading: (s) => river.heading(s),
  };
}

/**
 * The run's jetties: docks in the calm water of each stretch (on the inside of a bend, where its eddy is; on either
 * bank of a glide; on the outer bank of a fork's slow channel, along its island), off the boulders and apart, then
 * a trading post halfway along each landing and the harbour's pier.
 */
function placeDocks(rng: Rng, segments: readonly Segment[], river: PolylineRiver): DockSpec[] {
  const docks: DockSpec[] = [];
  const bank = (): -1 | 1 => (rng.next() < 0.5 ? -1 : 1);
  for (let k = 0; k < STRETCHES.count; k++) {
    // Where in each candidate segment a dock may stand: clear of its ends, or along a fork's island.
    const spans: { seg: Segment; from: number; to: number; slow: -1 | 1 | 0 }[] = [];
    for (const seg of segments) {
      if (seg.stretch !== k) continue;
      if (seg.kind === 'glide' || seg.kind === 'bend') spans.push({ seg, from: seg.s + DOCKS.endClear, to: seg.s + seg.length - DOCKS.endClear, slow: 0 });
      // Not in a pond behind a beaver dam: the river does not go there.
      const fork = seg.fork && seg.fork.dam === undefined ? river.forks.find((f) => f.s0 >= seg.s && f.s1 <= seg.s + seg.length) : undefined;
      if (fork) spans.push({ seg, from: fork.head + DOCKS.endClear, to: fork.tail - DOCKS.endClear, slow: fork.fast < 0 ? 1 : -1 });
    }
    const room = spans.filter((sp) => sp.to - sp.from > DOCKS.length);
    // A first dock in the middle of the only calm water can leave no room for a second: then the stretch starts over,
    // a few times, and keeps its best try.
    let best: DockSpec[] = [];
    for (let round = 0; round < DOCKS.rounds && best.length < DOCKS.perStretch; round++) {
      const mine: DockSpec[] = [];
      for (let tries = 0; mine.length < DOCKS.perStretch && room.length > 0 && tries < 80; tries++) {
        const { seg, from, to, slow } = room[rng.int(0, room.length)];
        const s = rng.range(from, to);
        const side = slow !== 0 ? slow : seg.kind === 'bend' ? (seg.turn > 0 ? -1 : 1) : bank();
        const reach = rng.range(DOCKS.reach[0], DOCKS.reach[1]);
        if (docks.some((o) => Math.abs(o.s - s) < DOCKS.spacing) || mine.some((o) => Math.abs(o.s - s) < DOCKS.spacing)) continue;
        if (river.strainers.some((st) => s > st.s0 - STRAINERS.spacing && s < st.s1 + STRAINERS.spacing)) continue;
        const tip = river.halfWidth(s) - reach;
        if (river.boulders.some((b) => Math.abs(b.s - s) < DOCKS.clear + DOCKS.length && side * b.d > tip - DOCKS.clear - b.r)) continue;
        mine.push({ kind: 'dock', stretch: k, s, side, reach, length: DOCKS.length });
      }
      if (mine.length > best.length) best = mine;
    }
    docks.push(...best);
  }
  for (const seg of segments) {
    if (seg.kind === 'landing') docks.push({ kind: 'post', stretch: -1, s: seg.s + seg.length / 2, side: bank(), reach: DOCKS.post.reach, length: DOCKS.post.length });
    if (seg.kind === 'harbour') docks.push({ kind: 'harbour', stretch: -1, s: seg.s + Math.min(30, seg.length / 2), side: bank(), reach: DOCKS.harbour.reach, length: DOCKS.harbour.length });
  }
  return docks.sort((a, b) => a.s - b.s);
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
      // Nor where it would lie against a jetty or in its eddy, where it would never float free.
      if (river.docks.some((k) => Math.abs(k.s - s) < k.length / 2 + DRIFTWOOD.spacing && k.side * d > k.edge - k.reach - DRIFTWOOD.bankClear - DOCKS.beside)) continue;
      // Nor caught in a fallen tree's boughs.
      if (river.strainers.some((st) => s > st.s0 - DRIFTWOOD.spacing && s < st.s1 + DRIFTWOOD.spacing && st.side * d > st.edge - st.out - DRIFTWOOD.bankClear)) continue;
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

/**
 * The run's country: a biome of each tier (rules/biomes.ts), each drawn whether or not a stretch is in that tier, and
 * then each stretch's by BIOME_TIERS.
 */
function chooseBiomes(rng: Rng): BiomeId[] {
  const ids = Object.keys(BIOMES) as BiomeId[];
  const tiers = [...new Set(ids.map((id) => BIOMES[id].tier))].sort((a, b) => a - b);
  const chosen = new Map<number, BiomeId>();
  for (const tier of tiers) {
    const options = ids.filter((id) => BIOMES[id].tier === tier);
    chosen.set(tier, options[rng.int(0, options.length)]);
  }
  return Array.from({ length: STRETCHES.count }, (_, k) => chosen.get(BIOME_TIERS[Math.min(k, BIOME_TIERS.length - 1)])!);
}

/**
 * The run's segments, in order, each with its width, speed, depth and turn: the post office's pool, then each
 * stretch from a glide on as FOLLOWS allows (scaled by its ramp and its biome's leanings) until it is long enough,
 * with a landing after it, or the harbour after the last.
 */
function chain(rng: Rng, detail: Rng, discharge: number, biomes: readonly BiomeId[]): Segment[] {
  const segments: Segment[] = [];
  let s = 0;
  let heading = 0;
  let biome = biomes[0];
  const add = (kind: SegmentKind, stretch: number) => {
    const rule = SEGMENTS[kind];
    const length = rng.range(rule.length[0], rule.length[1]);
    const width = rng.range(rule.width[0], rule.width[1]);
    // A bend in the last stretches runs faster than its kind (STRETCHES.swift): where the river turns, fast water is
    // what carries a raft onto the outside bank and its fallen trees.
    const swift = kind === 'bend' && stretch >= 0 ? STRETCHES.swift[Math.min(stretch, STRETCHES.swift.length - 1)] : 1;
    let speed = rng.range(rule.speed[0], rule.speed[1]) * swift;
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
    const seg: Segment = { kind, stretch, biome, s, length, width, depth, speed, turn };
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
  };
  add('office', -1);
  for (let k = 0; k < STRETCHES.count; k++) {
    const end = s + rng.range(STRETCHES.length[0], STRETCHES.length[1]) * STRETCHES.longer[Math.min(k, STRETCHES.longer.length - 1)];
    const ramp = STRETCHES.ramp[Math.min(k, STRETCHES.ramp.length - 1)];
    biome = biomes[k];
    const lean = BIOMES[biome].kinds;
    let kind: SegmentKind = 'glide';
    let bends = 0;
    const need = STRETCHES.bends[Math.min(k, STRETCHES.bends.length - 1)];
    for (;;) {
      add(kind, k);
      if (kind === 'bend') bends++;
      if (s >= end && bends >= need) break;
      kind = pick(rng, FOLLOWS[kind].map(([next, w]) => [next, w * (ramp[next] ?? 1) * (lean[next] ?? 1)] as const));
      // A fork is long: one starting near the stretch's end would carry it far past, so the water glides on instead.
      if (kind === 'fork' && s + SEGMENTS.fork.length[1] > end + STRETCHES.forkOver) kind = 'glide';
      // A stretch still owing bends bends here if after this segment there might be too little room for the rest. Its
      // first glide and a bend (220 m at most) never fill a stretch (240 m at least), so a second bend always fits; a
      // third may not, and the stretch then runs on past its end into it (the break above waits for it).
      const owed = need - bends;
      if (owed > 0 && s + SEGMENTS[kind].length[1] + (owed - 1) * SEGMENTS.bend.length[1] >= end) kind = 'bend';
    }
    add(k < STRETCHES.count - 1 ? 'landing' : 'harbour', -1);
  }
  return segments;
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

/**
 * Beaver dams: each fork has its slow channel dammed with chance DAMS.chance (by stretch). The pond behind the dam lets
 * through only DAMS.seep of the river; the fast channel carries the rest at its own speed, so it runs deeper. Every
 * fork draws the same numbers dammed or not, so one fork's dam never moves another's.
 */
function damForks(rng: Rng, segments: readonly Segment[], discharge: number): void {
  for (const seg of segments) {
    if (!seg.fork) continue;
    const roll = rng.next(), at = rng.range(DAMS.at[0], DAMS.at[1]);
    if (roll >= DAMS.chance[Math.min(Math.max(0, seg.stretch), DAMS.chance.length - 1)] * BIOMES[seg.biome].dams) continue;
    const f = seg.fork;
    const quick = f.fast < 0 ? f.left : f.right, slow = f.fast < 0 ? f.right : f.left;
    const speed = (quick.share * discharge) / ((2 / 3) * quick.width * quick.depth);
    quick.share = 1 - DAMS.seep;
    quick.depth = Math.max(RIVER.depth[0], Math.min(RIVER.depth[1], (quick.share * discharge) / ((2 / 3) * quick.width * speed)));
    slow.share = DAMS.seep;
    f.dam = at;
  }
}

/** The fork a segment holds, placed where its section holds: it parts after the blend and has rejoined before the next. */
function forkSpecOf(seg: Segment): ForkSpec {
  const f = seg.fork!;
  const s0 = seg.s + RIVER.blend, s1 = seg.s + seg.length - RIVER.blend;
  const dam = f.dam === undefined ? undefined : s0 + FORKS.ramp + f.dam * (s1 - s0 - 2 * FORKS.ramp);
  return { s0, s1, ramp: FORKS.ramp, island: f.island, left: f.left, right: f.right, fast: f.fast, dam };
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

function spec(
  seed: number, points: [number, number][], segments: readonly Segment[], discharge: number, boulders: Boulder[], docks: DockSpec[],
  strainers: StrainerSpec[], bridges: BridgeSpec[], whirlpools: WhirlpoolSpec[],
): RiverSpec {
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
    docks,
    strainers,
    bridges,
    whirlpools,
    biomes: biomeSpans(segments),
  };
}

/**
 * Where the river's country changes: each stretch's biome runs from the middle of the landing above it to the middle
 * of the one below (the post office's pool goes with the first stretch, the harbour with the last). Stretches of the
 * same biome share one span.
 */
function biomeSpans(segments: readonly Segment[]): BiomeSpan[] {
  const spans: BiomeSpan[] = [];
  let from = 0;
  const close = (id: BiomeId, to: number) => {
    const last = spans[spans.length - 1];
    if (last && last.id === id) last.s1 = to;
    else spans.push({ id, s0: from, s1: to });
    from = to;
  };
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (seg.kind === 'landing') close(seg.biome, seg.s + seg.length / 2);
  }
  const end = segments[segments.length - 1];
  close(end.biome, end.s + end.length);
  return spans;
}

/**
 * Low bridges: each stretch has one with chance BRIDGES.chance, somewhere in its glides and narrows clear of their
 * ends, the jetties, the fallen trees and the boulders, with piers about BRIDGES.span apart that never leave a gap
 * narrower than BRIDGES.narrowest. Each stretch draws the same numbers whether it gets a bridge or not, so one
 * stretch's bridge never moves another's.
 */
function placeBridges(rng: Rng, segments: readonly Segment[], river: PolylineRiver): { bridges: BridgeSpec[]; piers: Boulder[] } {
  const bridges: BridgeSpec[] = [], piers: Boulder[] = [];
  const stretches = [...new Set(segments.filter((seg) => seg.stretch >= 0).map((seg) => seg.stretch))];
  for (const stretch of stretches) {
    const roll = rng.next(), pick = rng.next();
    const span = rng.range(BRIDGES.span[0], BRIDGES.span[1]);
    const radius = rng.range(BRIDGES.pier[0], BRIDGES.pier[1]);
    const clearance = rng.range(BRIDGES.clearance[0], BRIDGES.clearance[1]);
    if (roll >= BRIDGES.chance[Math.min(stretch, BRIDGES.chance.length - 1)]) continue;
    const spots: number[] = [];
    for (const seg of segments) {
      if (seg.stretch !== stretch || !BRIDGES.segments.includes(seg.kind)) continue;
      for (let s = seg.s + BRIDGES.clear; s <= seg.s + seg.length - BRIDGES.clear; s += 2) if (bridgeFits(river, s)) spots.push(s);
    }
    if (spots.length === 0) continue;
    const s = spots[Math.min(spots.length - 1, Math.floor(pick * spots.length))];
    const width = 2 * river.halfWidth(s);
    let n = Math.max(0, Math.round(width / span) - 1);
    while (n > 0 && width / (n + 1) < BRIDGES.narrowest) n--;
    const id = bridges.length;
    const at: number[] = [];
    const c = river.centre(s);
    // Over the highest water across the river, crests of standing waves and all: a raft rides them.
    let top = c.y;
    const probe = emptySample();
    for (let d = -width / 2; d <= width / 2; d += 0.5) top = Math.max(top, river.sample(c.x - c.tz * d, c.z + c.tx * d, probe).surfaceY);
    for (let k = 1; k <= n; k++) {
      const d = -width / 2 + (width * k) / (n + 1);
      at.push(d);
      piers.push({ x: c.x - c.tz * d, z: c.z + c.tx * d, r: radius, s, d, bridge: id });
    }
    bridges.push({ stretch, s, piers: at, pierRadius: radius, clearance: clearance + (top - c.y) });
  }
  return { bridges, piers };
}

/**
 * Whirlpools: each stretch has one with chance WHIRLPOOLS.chance where fast water gives way to calm, in the first
 * WHIRLPOOLS.zone m of a glide or bend just below rapids, narrows, a rock garden or a waterfall, off to one side (a
 * bend's inside), clear of everything else and never closing the way past. It turns its side toward the centreline
 * downstream, as the current that peels off into it does, at a share of the water's own speed at its eye. Each stretch
 * draws the same numbers whether it gets one or not, so one stretch's whirlpool never moves another's.
 */
function placeWhirlpools(rng: Rng, segments: readonly Segment[], river: PolylineRiver): WhirlpoolSpec[] {
  const out: WhirlpoolSpec[] = [];
  const stretches = [...new Set(segments.filter((seg) => seg.stretch >= 0).map((seg) => seg.stretch))];
  const probe = emptySample();
  for (const stretch of stretches) {
    const roll = rng.next(), pick = rng.next(), bank = rng.next();
    const across = rng.range(WHIRLPOOLS.across[0], WHIRLPOOLS.across[1]);
    const core = rng.range(WHIRLPOOLS.core[0], WHIRLPOOLS.core[1]);
    const spin = rng.range(WHIRLPOOLS.spin[0], WHIRLPOOLS.spin[1]);
    const biome = segments.find((seg) => seg.stretch === stretch)!.biome;
    if (roll >= WHIRLPOOLS.chance[Math.min(stretch, WHIRLPOOLS.chance.length - 1)] * BIOMES[biome].whirlpools) continue;
    const reach = core * WHIRLPOOLS.reach;
    const spots: { s: number; d: number; k: number }[] = [];
    for (let k = 1; k < segments.length; k++) {
      const seg = segments[k];
      if (seg.stretch !== stretch || (seg.kind !== 'glide' && seg.kind !== 'bend') || !WHIRLPOOL_ABOVE.includes(segments[k - 1].kind)) continue;
      // A bend's eddy turns on its inside (a bend that turns left has its inside on the left); below straight fast water
      // either bank will do.
      const side = seg.kind === 'bend' ? (seg.turn > 0 ? -1 : 1) : bank < 0.5 ? -1 : 1;
      const to = Math.min(seg.s + WHIRLPOOLS.zone[1], seg.s + seg.length - 10);
      for (let s = seg.s + WHIRLPOOLS.zone[0]; s <= to; s += 2) {
        const d = side * across * river.halfWidth(s);
        if (whirlpoolFits(river, s, d, core, reach)) spots.push({ s, d, k });
      }
    }
    // From the spot picked, the first that leaves a line past it.
    const first = Math.floor(pick * spots.length);
    for (let n = 0; n < spots.length; n++) {
      const { s, d, k } = spots[(first + n) % spots.length];
      const c = river.centre(s);
      river.sample(c.x - c.tz * d, c.z + c.tx * d, probe);
      const speed = Math.max(WHIRLPOOLS.speed[0], Math.min(WHIRLPOOLS.speed[1], spin * hypot(probe.flowX, probe.flowZ)));
      const w: WhirlpoolSpec = {
        stretch, s, d, core, reach, speed, sense: d > 0 ? 1 : -1, pull: WHIRLPOOLS.pull, hold: WHIRLPOOLS.hold,
        dip: (WHIRLPOOLS.dip * speed * speed) / GRAVITY,
      };
      const view = withWhirlpools(river, [{ ...w, id: 0, x: c.x - c.tz * d, z: c.z + c.tx * d }]);
      if (!hasClearLine(view, Math.max(0, s - 20), Math.min(river.length, s + 20), STARTER_CLEARANCE, 0.3)) continue;
      // Nor the line into a boulder field just below, which a raft lines up for from 10 m above it: at the foot of a
      // tight bend, a whirlpool there could leave it no way to cross to the field's line in time (seed 500).
      const below = segments[k + 1];
      if (below && (SEGMENTS[below.kind].boulders > 0 || below.fork) &&
        !hasClearLine(view, below.s - 10, below.s + below.length, STARTER_CLEARANCE, (1.6 * BOULDERS.lineCross) / below.speed)) continue;
      out.push(w);
      break;
    }
  }
  return out;
}

/**
 * Whether a whirlpool with its eye at (s, d) keeps WHIRLPOOLS.rocks m beyond its reach from every boulder, its core
 * inside the channel, its reach and WHIRLPOOLS.clear m more along the river from every jetty, fallen tree and bridge,
 * and WHIRLPOOLS.clear m from every waterfall and fork. Only the eye kept clear of a jetty, its reach could cover the
 * way past it (five rivers in 1,000).
 */
function whirlpoolFits(river: PolylineRiver, s: number, d: number, core: number, reach: number): boolean {
  const near = WHIRLPOOLS.clear;
  if (Math.abs(d) + core + 1 > river.halfWidth(s)) return false;
  if (river.boulders.some((b) => hypot(b.s - s, b.d - d) < reach + b.r + WHIRLPOOLS.rocks)) return false;
  if (river.docks.some((k) => Math.abs(k.s - s) < near + reach + k.length / 2)) return false;
  if (river.strainers.some((st) => s > st.s0 - near - reach && s < st.s1 + near + reach)) return false;
  if (river.bridges.some((b) => Math.abs(b.s - s) < near + reach)) return false;
  if (river.falls.some((f) => s > f.s - near && s < f.s + FALLS.boil + near)) return false;
  return !river.forks.some((f) => s > f.s0 - near && s < f.s1 + near);
}

/** The river as the line finder sees it, with these whirlpools in it. */
function withWhirlpools(river: PolylineRiver, whirlpools: readonly Whirlpool[]): RiverField {
  return { ...withTrees(river, river.strainers), whirlpools };
}

/** Whether a bridge at s keeps BRIDGES.clear m from every jetty, fallen tree, boulder, waterfall and fork. */
function bridgeFits(river: PolylineRiver, s: number): boolean {
  const near = BRIDGES.clear;
  if (river.docks.some((k) => Math.abs(k.s - s) < near + k.length / 2)) return false;
  if (river.strainers.some((st) => s > st.s0 - near && s < st.s1 + near)) return false;
  if (river.boulders.some((b) => Math.abs(b.s - s) < near)) return false;
  if (river.falls.some((f) => Math.abs(f.s - s) < near)) return false;
  return !river.forks.some((f) => s > f.s0 - near && s < f.s1 + near);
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

/**
 * More driftwood for the Lucky Current boon (rules/post.ts): the same rules drawn again from their own stream, every
 * other piece of that, none where the river's own lies, so a run with the boon finds half as much again.
 */
export function luckyDriftwood(river: GeneratedRiver): Driftwood[] {
  const more = driftwood(new Rng(river.seed, 'river:lucky'), river.segments, river.river);
  return more.filter((d, k) => k % 2 === 0 && !river.driftwood.some((o) => near(o.s, o.d, d.s, d.d, DRIFTWOOD.spacing)));
}
