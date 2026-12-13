// The bear's numbers (docs/BEAR.md §4). The controller (src/sim/bear/) reads every number it uses from here. Heights
// and times are tuned in metres and seconds: the gravities and launch speeds come from them where they are used
// (bear/moves.ts), so changing a jump's height or its time to the top keeps the other.

export const BEAR = {
  /** kg: what it weighs on the deck, at real gravity (its jump gravity is a feel number and does not count). */
  mass: 120,
  /** m: its capsule. */
  radius: 0.35,
  height: 1.5,
  /** m above its feet: where its weight sits, which decides how much it rocks a raft. */
  comHeight: 0.75,
  /** kg·m² about its centre of mass: a capsule's, across and about its length. */
  inertiaAcross: 26,
  inertiaAlong: 7.4,
  /** m/s on the ground at full stick (Featherless's run), and what full stick builds it to over `buildTime` s. */
  runSpeed: 4,
  topSpeed: 5.25,
  buildTime: 2,
  /**
   * m/s², Featherless's ground feel: speeding up toward the stick (90 % of run speed in 0.2 s), slowing with the stick
   * let go (from a run to under 0.5 m/s in 0.35 s), reversing (the speed crosses zero in 0.25 s), and shedding speed
   * across the stick (a 90° turn at run speed in 0.12 s).
   */
  acceleration: 18,
  stopping: 10,
  reversing: 16,
  sideways: 33,
  /** Degrees a second: how fast it turns to face the way it moves. */
  turnRate: 720,
  /** m: how close to an edge its feet go when it stops there (its centre stays this far in). */
  edgeMargin: 0.15,
  /**
   * Rapier's character controller: the gap it keeps from everything (m), the steps it climbs (m high, with at least
   * `stepWidth` m of room on top), how far down it keeps to the ground (m), and the steepest slope it stands on (°).
   * The capsule rides `hover` m higher than the skin over the ground under its feet, so on a level walk the ground
   * never comes inside the skin: Rapier's controller stops dead at a seam between two of a raft's cells it touches.
   */
  skin: 0.01,
  hover: 0.01,
  stepHeight: 0.3,
  stepWidth: 0.1,
  snap: 0.2,
  maxSlope: 30,
} as const;

/**
 * The jump: higher the longer Jump is held. A full hold rises `height` m in `apexTime` s, which sets the rising
 * gravity (2h/t², 23 m/s²) and the launch speed (2h/t, 8.3 m/s). Let go while rising, gravity is `releaseGravity`
 * times that, so a one-tick tap tops out at about 0.6 m; falling it is `fallGravity` times, down to `maxFall`.
 */
export const JUMP = {
  height: 1.5,
  apexTime: 0.36,
  releaseGravity: 3,
  fallGravity: 1.6,
  /** m/s. */
  maxFall: 20,
  /** s: a jump still works this long after running off an edge, and a press this long before landing counts. */
  coyote: 0.1,
  buffer: 0.12,
  /** Air control, as a share of the ground's acceleration. */
  airControl: 0.4,
  /** m/s: a hop out of the water, or up out of a belly slide. */
  hop: 4,
} as const;

/** Crouch, then Jump, while running: long and low, `speed` m/s forward and `height` m up under its own gravity (m/s²). */
export const LONG_JUMP = {
  speed: 7,
  height: 0.9,
  gravity: 9,
  /** m/s: the least speed over the ground it starts from. */
  minSpeed: 2.5,
} as const;

/**
 * Crouch in the air: the bear tucks and hangs where it is for `tuck` s, then slams down at `speed` m/s. Landing, it
 * pops loose packages within `popRadius` m up at `popSpeed` m/s and stays squashed for `land` s.
 */
export const POUND = {
  tuck: 0.267,
  speed: 20,
  popRadius: 1.5,
  popSpeed: 3,
  land: 0.2,
} as const;

/**
 * Grab in the air with empty paws: a belly dive, `boost` m/s faster forward (at most `maxSpeed`) with a `hop` m/s pop up,
 * falling under `gravity` m/s². It catches what it touches within `catchReach` m of its middle. Landing on something it
 * becomes a belly slide that slows at `slideFriction` m/s² and ends below `slideStop` m/s.
 */
export const DIVE = {
  boost: 2,
  maxSpeed: 7.5,
  hop: 2.5,
  gravity: 23,
  catchReach: 0.7,
  slideFriction: 5,
  slideStop: 0.8,
} as const;

/**
 * Edges. Walking slower than `teeterSpeed` m/s toward a drop of more than `drop` m, or toward water, stops the bear
 * at the edge; pushing on for `pushOver` s steps it over (`overStep` m out in `overTime` s), and falling past a high
 * edge it may catch it. Falling with its paws
 * passing an edge's top within `grabReach` m of its middle catches it; it cannot catch again for `regrab` s after
 * letting go. Hanging, it shimmies along at `shimmySpeed` m/s. It climbs out of the water onto an edge whose top is
 * `climbRise` m above its feet and whose face is within `climbReach` m of its middle. After a climb it steps
 * `stepIn` m further in, and the climb eases from where it started onto the clip's path over `climbBlend` s. A gap
 * narrower than `crack` m with ground beyond it (the water between the slipway's jetty and the raft in its slip) is
 * no drop: it walks over it.
 */
export const EDGE = {
  teeterSpeed: 1.5,
  drop: 0.5,
  pushOver: 0.4,
  overStep: 0.5,
  overTime: 0.25,
  grabReach: 0.75,
  regrab: 0.3,
  shimmySpeed: 1,
  climbRise: [0.5, 1.8],
  climbReach: 1,
  stepIn: 0.32,
  climbBlend: 0.35,
  crack: 0.3,
} as const;

/**
 * Water. Deeper than `deep` m the bear swims, its feet `float` m under the surface, at `speed` m/s relative to the
 * water, reaching it in about a second (`acceleration`), gliding to a stop at `glide` with the stick let go, and
 * slowing at `drag` when faster; it bobs back to its floating depth like a spring of `bob` rad/s. The river carries it. In shallower water deeper than `wade` m it
 * wades at `wadeSpeed` of its pace, and the current pulls it along by up to `wadeDrift` of the water's speed.
 * `hysteresis` m keeps it from flickering between swimming and wading.
 */
export const SWIM = {
  deep: 1.1,
  hysteresis: 0.05,
  float: 1,
  speed: 2,
  acceleration: 2,
  glide: 2,
  drag: 6,
  bob: 6,
  wade: 0.3,
  wadeSpeed: 0.5,
  wadeDrift: 0.3,
} as const;

/**
 * Carrying. Heavy packages take both paws: `heavySpeed` of its pace and no jumping. Anything else jumps `lightJump`
 * as high, with no long jump or dive. It reaches a package within `reach` m of its middle (to the package's side), a
 * piece afloat within `pieceReach` m from where it stands (the raft's edge) or `swimReach` m while swimming, and lifts
 * pieces of at most `pieceCells` cells, and a piece on the slipway's pile within `pileReach` m of its middle (to the
 * piece's side), taking what lies within `ahead` degrees of its facing before anything else in reach (Use, too,
 * works what it faces before what is nearer). Where it holds things, in its own frame (m right, up, forward): a light
 * package `low` in one paw, a piece or a heavy package `high` in both (the carry styles of bear/types.ts). A heavy
 * package cannot be thrown (Throw sets it down as Grab does); set down facing a ledge (a dock's deck from a raft tied
 * up alongside) at most `putUp` m above its feet and within `putUpReach` m of them, it is heaved up onto it.
 */
export const CARRY = {
  heavySpeed: 0.6,
  lightJump: 0.8,
  reach: 0.8,
  pieceReach: 1.5,
  swimReach: 1,
  pieceCells: 1,
  pileReach: 0.8,
  ahead: 60,
  low: [0.32, 0.55, 0.3],
  high: [0, 1.75, 0.05],
  /** m in front of its feet where it sets a package down, and a piece. */
  putDown: 0.6,
  putDownPiece: 0.95,
  putUp: 0.6,
  putUpReach: 1.3,
} as const;

/**
 * Throwing: hold Throw to aim (the input's aim charges it; on keys and pads a full charge takes `charge` s), let go to
 * throw. The package leaves `release` s into the throw, and the follow-through takes `follow` s more. It flies along
 * the bear's facing at `angle` degrees above level, as fast as it takes to land `near` m away on level ground at no
 * charge and `far` m at full charge (GAME-DESIGN §10: 9 m).
 */
export const THROW = {
  charge: 0.5,
  release: 0.2,
  follow: 0.3,
  angle: 35,
  near: 2,
  far: 9,
} as const;

/**
 * Jolts: the ground's acceleration at the bear's feet (m/s²), averaged over `period` s. Above `push` the excess pushes the
 * bear the other way; above `stumble` it stumbles (`stumbleTime` s without control); above `knock` it is thrown
 * (`knockPop` m/s up) and knocked over (`downTime` s down, `upTime` s getting up). At a station it holds on below
 * `hold`. A low bridge's deck that its head runs into as what it rides carries it on holds it back as hard as a jolt
 * of `bonk`.
 */
export const JOLT = {
  period: 0.1,
  push: 12,
  stumble: 25,
  knock: 40,
  hold: 40,
  stumbleTime: 0.4,
  knockPop: 3,
  downTime: 0.8,
  upTime: 0.5,
  bonk: 45,
} as const;

/**
 * The heron: a bear more than `distance` m from the raft for `seconds` s is dropped back aboard from `drop` m above
 * the deck, and the heron keeps one random package as its fee.
 */
export const RESCUE = {
  distance: 40,
  seconds: 15,
  drop: 1,
} as const;
