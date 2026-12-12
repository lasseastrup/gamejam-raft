// The river generator's numbers (docs/GAME-DESIGN.md §2, §5). A run's river is the post office's pool, then stretches
// of segments drawn from its seed with a landing between each two, and the harbour at its mouth.
// Real rivers keep their discharge along their length, so a run picks one discharge, each segment picks a width and
// the speed it is known for, and its depth follows (discharge = 2/3 × width × depth × speed over a rounded bed):
// narrows run fast because they are narrow, and the same water idles across a wide landing.
import type { PieceName } from './pieces.ts';

export type SegmentKind = 'office' | 'glide' | 'bend' | 'rocks' | 'rapids' | 'narrows' | 'falls' | 'fork' | 'landing' | 'harbour';

export interface SegmentRule {
  /** m along the river. */
  length: readonly [number, number];
  /** m, the full channel. */
  width: readonly [number, number];
  /** m/s, the mean speed across the section. */
  speed: readonly [number, number];
  /** rad the river turns over the segment, either way. */
  turn: readonly [number, number];
  /** Boulders per 100 m of segment. */
  boulders: number;
}

export const SEGMENTS: Record<SegmentKind, SegmentRule> = {
  // The pool at the head of the river where the post office's slipway launches the raft.
  office: { length: [36, 44], width: [30, 38], speed: [0.9, 1.2], turn: [0, 0.1], boulders: 0 },
  glide: { length: [60, 120], width: [20, 40], speed: [1.2, 2], turn: [0, 0.3], boulders: 0 },
  bend: { length: [50, 100], width: [16, 30], speed: [2, 3], turn: [0.6, 1.3], boulders: 0 },
  rocks: { length: [40, 80], width: [18, 30], speed: [2.5, 3.5], turn: [0, 0.35], boulders: 13 },
  rapids: { length: [40, 90], width: [12, 18], speed: [4, 5.5], turn: [0, 0.25], boulders: 5 },
  narrows: { length: [30, 60], width: [9, 12], speed: [4, 5], turn: [0, 0.2], boulders: 0 },
  // Width and speed are the approach's; the lip and the plunge pool below it follow FALLS.
  falls: { length: [60, 85], width: [14, 22], speed: [2, 3], turn: [0, 0.08], boulders: 0 },
  // Width and speed are the two channels' together where the river parts; the channels and the island follow FORKS.
  fork: { length: [160, 240], width: [28, 38], speed: [2, 3], turn: [0, 0.25], boulders: 0 },
  landing: { length: [50, 70], width: [40, 60], speed: [0.5, 1], turn: [0, 0.15], boulders: 0 },
  // The river's mouth: a wide, slow bay with the harbour's pier.
  harbour: { length: [80, 100], width: [50, 64], speed: [0.5, 0.8], turn: [0, 0.1], boulders: 0 },
};

/** What may follow each segment, and how likely: fast water always gives way to calmer water. */
export const FOLLOWS: Record<SegmentKind, readonly (readonly [SegmentKind, number])[]> = {
  glide: [['bend', 0.26], ['rocks', 0.21], ['rapids', 0.13], ['narrows', 0.13], ['glide', 0.12], ['falls', 0.08], ['fork', 0.07]],
  bend: [['glide', 0.26], ['rocks', 0.21], ['rapids', 0.13], ['narrows', 0.13], ['bend', 0.12], ['falls', 0.08], ['fork', 0.07]],
  rocks: [['glide', 0.4], ['bend', 0.4], ['narrows', 0.2]],
  rapids: [['glide', 0.5], ['bend', 0.5]],
  narrows: [['glide', 0.4], ['bend', 0.4], ['rocks', 0.2]],
  falls: [['glide', 0.6], ['bend', 0.4]],
  fork: [['glide', 0.5], ['bend', 0.5]],
  // A landing and the post office's pool lead into a stretch, which starts with a glide; nothing follows the harbour.
  office: [['glide', 1]],
  landing: [['glide', 1]],
  harbour: [],
};

/**
 * A run (docs/GAME-DESIGN.md §2): the post office's pool at the head of the river, then `count` stretches about
 * `length` m long, a landing between each two and the harbour after the last. A stretch starts with a glide and
 * chains segments as FOLLOWS allows, each kind's chance scaled by that stretch's `ramp` (the last entry for any
 * stretch past them), so the first stretch is the gentlest. A fork that would run more than `forkOver` m past its
 * stretch's end glides instead.
 */
export const STRETCHES = {
  count: 3,
  length: [240, 300],
  ramp: [{ falls: 0, narrows: 0.5, rapids: 0.7 }, { falls: 0.8 }, {}] as readonly Partial<Record<SegmentKind, number>>[],
  forkOver: 100,
} as const;

/**
 * Docks (docs/GAME-DESIGN.md §6). Each stretch has `perStretch`, in the calm water of its glides and on the inside
 * of its bends, `endClear` m from a segment's ends, `clear` m from any boulder and `spacing` m apart. A dock is a
 * jetty `reach` m out from the bank and `length` m along it, its deck `deck` m above the water, with a mooring post
 * at its tip and a basket on its deck. Each landing has a trading post's longer jetty, and the harbour a pier. In a
 * jetty's lee the water slows to `slack` of its speed for `lee` reaches downstream, easing back over `beside` m out
 * into the river: an eddy to moor in. Ahead of a jetty, from `approach` reaches upstream, the water turns out to
 * pass its tip, flowing out at up to `turn` of its speed, so it carries drift round the jetty rather than pinning it
 * on its face.
 */
export const DOCKS = {
  perStretch: 2,
  reach: [3, 4],
  length: 2.4,
  deck: 0.55,
  endClear: 15,
  clear: 8,
  spacing: 20,
  post: { reach: 5, length: 6 },
  harbour: { reach: 8, length: 12 },
  slack: 0.15,
  lee: 4,
  beside: 3,
  approach: 2,
  turn: 0.5,
} as const;

/**
 * Waterfalls. A falls segment is an approach, a lip `lip` of the way along it where the river drops `drop` m over a
 * ledge, and the plunge pool below. Over the last `brink` m above the lip the surface draws down by `drawdown` m
 * as the water speeds up into the fall, and over the lip it runs `lipDepth` as deep as in the approach (critical
 * flow over a ledge), fast and glassy. The pool is `poolWidth` times the approach's width and `poolDepth` m deep,
 * so it runs slow; for `boil` m below the lip its water churns white and runs slack, down to `slack` of its
 * speed at the foot of the fall. A raft goes over by itself: past the lip the water under its cells is metres down,
 * so they stop floating, it tips and falls, and lands in the pool.
 */
export const FALLS = {
  drop: [2, 5],
  lip: [0.4, 0.5],
  brink: 8,
  drawdown: 0.3,
  lipDepth: 0.55,
  poolWidth: [1.3, 1.6],
  poolDepth: [3.5, 4.5],
  boil: 14,
  slack: 0.35,
  /** m: the pool widens and deepens over these lengths below the lip. */
  poolWiden: 12,
  poolDeepen: 1,
} as const;

export const RIVER = {
  /** m³/s: a run's discharge. */
  discharge: [60, 100],
  /** m of surface drop per m along the river. */
  slope: 0.004,
  /** m: the shallowest and deepest a section's middle may be, whatever its width and speed ask for. */
  depth: [0.9, 4.5],
  /** rad: the river never heads further than this from its start, so it cannot loop back over itself. */
  maxHeading: 1.15,
  /** A bend is never tighter than this many times its width, nor than the radius (m). */
  minRadiusWidths: 1.6,
  minRadius: 30,
  /** m: control points of the centreline are this far apart. */
  pointSpacing: 10,
  /** m: widths and depths blend from one segment into the next over twice this. */
  blend: 12,
} as const;

/**
 * Forks: an island parts the river into two channels that rejoin below it, one fast and rocky, the other slow and
 * safe (docs/GAME-DESIGN.md §5). The fast channel takes `split` of the segment's width, runs `fastSpeed` and carries
 * `share` of the discharge; the slow one takes the rest at `slowSpeed`; each is as deep as that makes it. The river
 * parts over `ramp` m and rejoins over as many, and the island between is a lens `island` m across at its widest.
 * The fast channel holds `boulders` per 100 m, with a line through them as every boulder field has.
 */
export const FORKS = {
  split: [0.35, 0.45],
  fastSpeed: [3.5, 4.5],
  slowSpeed: [1.5, 2.3],
  share: [0.4, 0.5],
  ramp: 25,
  island: [8, 16],
  boulders: 9,
} as const;

/**
 * Standing waves (docs/LOOK.md §2): where the river runs fast it piles up into waves that stand still in the current,
 * as a wave travelling upstream at the water's own speed does. Their crests lie across the channel, a wavelength of
 * 2π v² / g apart for water running v m/s (13 m at 4.5 m/s), `height` m from the mean surface to a crest at most,
 * reached at `full` m/s, with none below `from` m/s. They flatten toward the banks and bow there by `bow` rad of
 * phase. Over a waterfall's tongue and in its boil the water runs too disturbed for them. They stand still, so the
 * raft rides the same waves the renderer draws.
 */
export const WAVES = {
  height: 0.45,
  from: 3.6,
  full: 5.2,
  bow: 1.2,
  /** m/s: slower water spaces its (flat) phase as this would, so the phase stays small enough for a GPU's floats. */
  slowest: 3,
} as const;

export const BOULDERS = {
  /** m: a boulder's radius. */
  radius: [0.6, 1.5],
  /** m: kept clear between boulders' edges, from the banks, and at a segment's ends. */
  spacing: 3,
  bankClear: 1,
  endClear: 8,
  /**
   * Every boulder field has a line through it: a way this wide (m) between boulders' edges, wide enough for a starter
   * raft (3 m) to steer down, that weaves across the channel through a waypoint every `lineStep` m. Between them it
   * crosses no faster than a raft ferrying at `lineCross` m/s while the water carries it down, so in fast water it
   * weaves more gently.
   */
  corridor: 7,
  lineStep: 15,
  lineCross: 0.3,
  /** How far behind a boulder its wake slows the water (in radii), and by how much at most. */
  wakeLength: 8,
  wakeStrength: 0.8,
} as const;

/**
 * Driftwood: pieces adrift for the bear to fish out and build in (M3b). They lie in calm water, where a raft can get
 * alongside them: each segment holds up to `most` of them for its kind, and they keep `startClear` m from the
 * start, `bankClear` m from the banks, `boulderClear` m from a boulder's edge and `spacing` m from each other.
 * Logs drift most often (`pieces`, by weight), and each has been in the water a while (`hp`, a share of its
 * piece's). A piece is set afloat when the raft comes within `ahead` m along the river, and waits where it lies,
 * caught in the slack water (`snag`: a soft spring, N/m, and its damping, N·s/m), until the raft comes within
 * `release` m: drifting from the start it would keep ahead of a raft carried by the same water.
 */
export const DRIFTWOOD = {
  most: { office: 0, glide: 2, bend: 1, rocks: 0, rapids: 0, narrows: 0, falls: 0, fork: 1, landing: 2, harbour: 0 } as Readonly<Record<SegmentKind, number>>,
  pieces: [['log', 0.7], ['deck', 0.2], ['barrel', 0.1]] as readonly (readonly [PieceName, number])[],
  hp: [0.5, 1],
  startClear: 40,
  bankClear: 2.5,
  boulderClear: 2,
  spacing: 4,
  ahead: 120,
  release: 25,
  snag: { stiffness: 400, damping: 400 },
} as const;
