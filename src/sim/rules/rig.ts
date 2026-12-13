// The raft's rig (docs/GAME-DESIGN.md §3, §4): the mast and its square sail, and the anchor. Both are top pieces and
// stations: the bear steps to one with Use and works it (raft/rig.ts), setting or striking the sail, dropping or
// raising the anchor, then steps off. Their parts and masses are in pieces.ts (FITTINGS); how they work is here.

/**
 * The mast: a 10 cm pine spar stepped in a tabernacle (a hinged step) a little forward of its cell's middle, so it can
 * be lowered along the deck for a low bridge. `height` is its head over the deck: taller than any bridge's clearance
 * (BRIDGES in river.ts), so a set mast always meets the deck and breaks there. Setting or striking takes `time` s;
 * the bear stands `stand` m astern of it and as far to its side to work it, hauling for `work` s once it gets there.
 */
export const MAST = {
  /** m over the deck: the masthead, the yard across it, and the spar's half thickness. */
  height: 2.6,
  yardAt: 2.45,
  half: 0.05,
  /** m: the yard's half length and radius. */
  yard: 0.95,
  yardRadius: 0.035,
  /** m: where the step stands in its cell, toward the bow of its middle (z in the cell's frame). */
  foot: -0.15,
  /** s to set the sail (raise the mast, sheet the canvas home) or strike it (lower it along the deck). */
  time: 1.5,
  /** m astern of the step, and to its side, the bear stands to work it; s it hauls once there before it steps off. */
  stand: 0.45,
  work: 0.8,
  /**
   * m: the standing spar's collider reaches this high, below any bridge's deck, so only the bridge rule (raft/rig.ts)
   * decides what a bridge does to a mast; above it the spar is drawn but meets nothing.
   */
  collider: 1.1,
  /** m: a struck mast lies along the deck on a crutch, its middle this high over the deck. */
  rest: 0.14,
  /** A mast less than this share set counts as struck: its colliders lie along the deck. */
  lowered: 0.5,
} as const;

/**
 * The square sail on the mast's yard: `area` m² of canvas from `foot` to `head` m over the deck, facing along the
 * raft (the ghost turns it so). The wind pushes it as it pushes anything above the water (weather/wind.ts), with a
 * bellied square sail's `drag` coefficient, on the share of it that stands square to the wind past it. Struck, the
 * lowered spar and the furled canvas show the wind `struck` m², low on the deck.
 */
export const SAIL = {
  area: 3,
  foot: 0.75,
  head: 2.45,
  /** A flat plate face-on is about 1.2; a square sail bellied before the wind catches more, as a cup does. */
  drag: 1.4,
  struck: 0.2,
  /** kg/m²: heavy canvas, with its bolt rope. */
  weight: 0.6,
} as const;

/**
 * The anchor: an iron anchor and its line, coiled on the deck. Dropped, it sinks and bites over `bite` s; then its
 * line holds the raft at the spot as a critically damped spring of `stiffness` rad/s on the raft's mass (MOORING's
 * kind in post.ts), pulling no harder than `grip` N. In water faster than `fast` m/s at the anchor it cannot bite: it
 * drags along the bed, pulling `drag` N, and only slows the raft. Hauled up, its hold goes over `raise` s. The bear
 * stands `stand` m forward of it to work it, facing astern, for `work` s.
 */
export const ANCHOR = {
  bite: 2,
  raise: 3,
  stiffness: 0.8,
  grip: 30000,
  fast: 4,
  drag: 1500,
  stand: 0.4,
  work: 0.8,
  /** kg: the iron anchor and the coiled line. */
  iron: 20,
  line: 5,
} as const;
