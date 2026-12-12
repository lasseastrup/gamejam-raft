// The river field: the one description of the river that the simulation and the renderer both read. Flow, depth,
// surface height and turbulence at any point come from here, so the water you see moving is the water that moves the
// raft (docs/LOOK.md §2).
import type { BiomeId } from '../rules/biomes.ts';

export interface RiverSample {
  /** m/s, the water's velocity in world x and z. */
  flowX: number;
  flowZ: number;
  /** m, water depth here, from the mean surface (the standing waves ride on it); 0 outside the channel. */
  depth: number;
  /** m, the water surface's height. */
  surfaceY: number;
  /**
   * The surface's slope: how much it rises per metre in world x and z (negative downstream). Water presses on
   * anything afloat from high to low, so a floating body is pushed downhill by its buoyancy times the slope.
   */
  slopeX: number;
  slopeZ: number;
  /** m, the bed's (or the bank's) height. */
  groundY: number;
  /** 0 (calm) to 1 (white water). */
  turbulence: number;
  /**
   * The standing waves here (river/waves.ts): how high they stand (m, mid-channel) and their phase (rad). surfaceY
   * and the slopes already include them; a renderer bakes these to draw the same waves.
   */
  waveAmp: number;
  wavePhase: number;
  /** m along the centreline from the river's start. */
  s: number;
  /** m from the centreline: positive to the right when facing downstream. */
  d: number;
  /** m, half the channel's width at s. */
  halfWidth: number;
  inChannel: boolean;
  /** The centreline segment found, to pass back as a hint for the next nearby query. */
  segment: number;
}

export interface CentrePoint {
  x: number;
  y: number;
  z: number;
  /** The unit tangent, pointing downstream. */
  tx: number;
  tz: number;
}

/** A boulder in the channel: the raft hits it, and the water parts around it and idles in its wake. */
export interface Boulder {
  x: number;
  z: number;
  /** m. */
  r: number;
  /** Where it is along (s) and across (d) the river. */
  s: number;
  d: number;
  /** A low bridge's pier: the bridge's id. Drawn as timber, and built up to the bridge's deck. */
  bridge?: number;
}

/**
 * A waterfall: the river drops over a ledge straight across the channel at s. Above it the surface is `top`, below
 * it `bottom`; the water leaves the lip at `speed`, so its curtain arcs out `speed` × √(2 × drop / g) before it
 * meets the pool.
 */
export interface Fall {
  /** m along the river of the lip, and the lip's middle and the downstream direction there. */
  s: number;
  x: number;
  z: number;
  tx: number;
  tz: number;
  /** m, half the channel's width at the lip. */
  halfWidth: number;
  /** m: the surface at the lip and the pool's surface, and how far it falls between them. */
  top: number;
  bottom: number;
  drop: number;
  /** m/s, the water's mean speed over the lip. */
  speed: number;
}

/**
 * A fork: between s0 and s1 an island parts the river into two channels, one fast and rocky and one slow
 * (docs/GAME-DESIGN.md §5). The river parts between s0 and the island's head and rejoins between its tail and s1.
 */
export interface Fork {
  s0: number;
  head: number;
  tail: number;
  s1: number;
  /** m across the river of the island's spine, and its half width at its widest. */
  d: number;
  half: number;
  /** Which channel runs fast, facing downstream: -1 the left, 1 the right. */
  fast: -1 | 1;
}

/**
 * A jetty out from a bank (docs/GAME-DESIGN.md §6): a dock to deliver to, a landing's trading post, or the harbour's
 * pier. It stands from the bed to its deck, `reach` m out from the water's edge and `length` m along it, with a
 * mooring post at its tip on the downstream side and a basket on its deck. In its lee the water slows (an eddy).
 */
export interface Dock {
  /** Its place in the river's docks, which are in order along the river. */
  id: number;
  kind: 'dock' | 'post' | 'harbour';
  /** The stretch it serves (0 for the first), or -1 for a landing's post and the harbour. */
  stretch: number;
  /** m along the river of its middle; its bank, facing downstream (-1 left, 1 right). */
  s: number;
  side: -1 | 1;
  /** m: out from the water's edge, and along the bank. */
  reach: number;
  length: number;
  /** m across the river of the water's edge where it stands (positive, the half width there). */
  edge: number;
  /** The middle of its footprint, from 1 m into the bank to its tip, and the river's heading there. */
  x: number;
  z: number;
  tx: number;
  tz: number;
  /** m: its deck's height, and the mooring post's and the basket's places on it. */
  deckY: number;
  postX: number;
  postZ: number;
  basketX: number;
  basketZ: number;
}

/** A fallen tree from a bank into the river (docs/GAME-DESIGN.md §5): the water strains through it, a raft does not. */
export interface Strainer {
  /** Its place in the river's strainers, which are in order along the river. */
  id: number;
  /** m along the river of its root; the bank it fell from, facing downstream (-1 left, 1 right). */
  s: number;
  side: -1 | 1;
  /** m: the water's edge there (the half width), and how far out from it the trunk's tip and the farthest bough reach. */
  edge: number;
  reach: number;
  out: number;
  /** m along the river that its trunk and boughs span. */
  s0: number;
  s1: number;
  /** The trunk: from its root, in the bank, to its tip, lying at height y, `radius` m thick. */
  rootX: number;
  rootZ: number;
  tipX: number;
  tipZ: number;
  y: number;
  radius: number;
  /** Each bough, from its foot on the trunk to its end. */
  boughs: readonly StrainerBough[];
}

export interface StrainerBough {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  radius: number;
}

/**
 * A low bridge across the river (docs/GAME-DESIGN.md §5): a plank deck on timber piers, low enough to knock off what
 * stands tall on a raft. Its piers are boulders too (Boulder.bridge), so the water parts round them and a raft hits
 * them as rock.
 */
export interface Bridge {
  /** Its place in the river's bridges, which are in order along the river. */
  id: number;
  /** m along the river of its middle, and the stretch it is in. */
  s: number;
  stretch: number;
  /** Its middle over the centreline, and the river's heading there: the deck runs across, square to (tx, tz). */
  x: number;
  z: number;
  tx: number;
  tz: number;
  /** m: the water's half width there; the deck runs `abutment` m past each edge onto the banks. */
  halfWidth: number;
  abutment: number;
  /** The deck's underside (world y), how deep it is and how wide along the river (m). */
  under: number;
  thick: number;
  wide: number;
  /** m across the river (right of downstream positive) of each pier, in order, and their radius. */
  piers: readonly number[];
  pierRadius: number;
}

/**
 * A whirlpool (docs/GAME-DESIGN.md §5): a vortex standing at the edge of a current. Its water turns round the eye and
 * draws in toward it, and its surface dips there, so it spins what drifts into it and holds it a while.
 */
export interface Whirlpool {
  /** Its place in the river's whirlpools, which are in order along the river. */
  id: number;
  stretch: number;
  /** Its eye: m along the river and across it (right of downstream positive), and in the world. */
  s: number;
  d: number;
  x: number;
  z: number;
  /** m: the core, which turns as a solid, and where its turning has faded out. */
  core: number;
  reach: number;
  /** m/s at the core's edge, and which way it turns: 1 from +x toward +z (clockwise seen from above), -1 back. */
  speed: number;
  sense: 1 | -1;
  /** Share of its turning speed that draws in toward the eye, and of the river's own flow it stills at the eye. */
  pull: number;
  hold: number;
  /** m the surface dips at the eye. */
  dip: number;
}

/**
 * A beaver dam (docs/GAME-DESIGN.md §5): a bank of sticks and mud straight across a fork's slow channel, from the
 * island to the bank, which holds that channel back to a still pond and sends the river down the other. A raft cannot
 * pass it.
 */
export interface Dam {
  /** Its place in the river's dams, which are in order along the river. */
  id: number;
  /** m along the river, and the dammed channel's middle (m across, right of downstream positive) and half width. */
  s: number;
  d: number;
  half: number;
  /** Which side of the island it closes, facing downstream: -1 the left, 1 the right. */
  side: -1 | 1;
  /** m along the river of its island's head, where its channel parts from the other: closed from there to the dam. */
  head: number;
  /** The channel's middle at it, on the water (world y the surface), and the river's heading there. */
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
  /** m: the channel's depth at it, its crest over the water, and how thick it is along the river at its foot. */
  depth: number;
  height: number;
  thick: number;
}

/** The island at some s: its spine's d and its half width there (0 where no island stands). */
export interface Island {
  d: number;
  half: number;
}

/** A length of the river in one biome (rules/biomes.ts); the field's spans run in order from 0 to its length. */
export interface BiomeSpan {
  id: BiomeId;
  /** m along the river where it starts and ends; one gives way to the next over BIOME_BLEND m round the boundary. */
  s0: number;
  s1: number;
}

export interface RiverField {
  readonly name: string;
  /** m of centreline. */
  readonly length: number;
  /** In order along the river. */
  readonly boulders: readonly Boulder[];
  /** In order along the river. */
  readonly falls: readonly Fall[];
  /** In order along the river. */
  readonly forks: readonly Fork[];
  /** In order along the river. */
  readonly docks: readonly Dock[];
  /** In order along the river. */
  readonly strainers: readonly Strainer[];
  /** In order along the river. */
  readonly bridges: readonly Bridge[];
  /** In order along the river. */
  readonly whirlpools: readonly Whirlpool[];
  /** In order along the river. */
  readonly dams: readonly Dam[];
  /** The country it runs through, in order from 0 to its length (river/biomes.ts blends them at the boundaries). */
  readonly biomes: readonly BiomeSpan[];
  /** Fills `out` for the point (x, z). `hint` is a segment from an earlier nearby query: it makes the search local. */
  sample(x: number, z: number, out: RiverSample, hint?: number): RiverSample;
  /** The centreline at s (clamped to the river); its y is the mean surface, without the standing waves. */
  centre(s: number, out?: CentrePoint): CentrePoint;
  /** m from the centreline to either bank at s; round an island that is half the channels and the island. */
  halfWidth(s: number): number;
  /** The island at s, if a fork's island stands there (half 0 if not). */
  island(s: number, out: Island): Island;
  /** The heading at s as a yaw (0 looks toward -z; see core/frames.ts). */
  heading(s: number): number;
}

export function emptySample(): RiverSample {
  return {
    flowX: 0, flowZ: 0, depth: 0, surfaceY: 0, slopeX: 0, slopeZ: 0, groundY: 0, turbulence: 0, waveAmp: 0, wavePhase: 0,
    s: 0, d: 0, halfWidth: 0, inChannel: false, segment: -1,
  };
}
