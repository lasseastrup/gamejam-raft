// The raft's numbers. What each piece weighs and how much water it displaces is in pieces.ts; here are the grid, the
// water's grip on the hull, and the tiller.

/** m: the grid's cell, square. */
export const CELL = { size: 1 } as const;

/**
 * How the water holds and drags the hull (physics/water.ts). The drag coefficients are the textbook ones for blunt
 * shapes: a face meeting the water head-on, the wake behind one, and rough wood sliding over water.
 */
export const HYDRO = {
  /** Pressure drag on an outside face moving into the water (a flat plate is about 1). */
  frontDrag: 0.9,
  /** Suction on an outside face moving away from the water, in its wake. */
  backDrag: 0.35,
  /** Skin friction on the wetted bottom: grooved logs and planks, rough. */
  bottomFriction: 0.03,
  /** N per m/s of vertical speed, per m² of wetted footprint: the waves a bobbing raft makes carry its energy away. */
  heaveDamping: 800,
  /** m: a part's damping and friction fade in over this much depth as it touches the water. */
  wetting: 0.05,
} as const;

/**
 * The tiller: a sweep oar on a post at the stern edge, worked by the bear (docs/GAME-DESIGN.md §3, raft/tiller.ts).
 * The water's push on its blade is what steers: the bear sweeps the blade through the water at up to sweepSpeed and
 * pushes with at most its strength, so once the stern itself slides that fast the oar has nothing left to give.
 */
export const TILLER = {
  /** m: from the post back to the blade's middle (level), and the blade's middle under the deck's top. */
  reach: 2.2,
  depth: 0.55,
  /** m: the blade's height; it pushes only with the share of it under water. */
  bladeHeight: 0.3,
  /** m²: the blade, and its drag coefficient face-on (a flat plate is about 1.2). */
  bladeArea: 0.4,
  bladeDrag: 1.2,
  /** Edge-on (held still in line while the raft slides fore or aft), its drag is this share of face-on. */
  edgeDrag: 0.05,
  /**
   * N: the most the bear pushes or holds the oar with. A bear is several times as strong as a rower, and this one is
   * tuned for play: the starter raft answers the oar within a second or two, and a big raft much more slowly.
   */
  strength: 2400,
  /** m/s: how fast the bear sweeps the blade sideways, and how fast sculling drives it fore and aft. */
  sweepSpeed: 3,
  scullSpeed: 2.5,
  /** m: where the bear stands to work it, forward of the post, and how near it must be for Use to take it. */
  grip: 0.6,
  reachToUse: 1.2,
  /** s: about how long the bear takes to step to the grip. */
  stepTime: 0.3,
  /** kg: the post and the oar, on the stern edge. */
  mass: 15,
  /** rad: how far the oar swings to a side at full stick (drawn only), and how fast it gets there (1/s). */
  swing: 0.45,
  swingRate: 6,
} as const;

export const BODY = {
  /** The water does the damping (HYDRO); this little only keeps a spin from running on in the air. */
  linearDamping: 0,
  angularDamping: 0.05,
  friction: 0.6,
  restitution: 0.15,
  /** A bank or rock pushing on the raft harder than this (N) is a hit. */
  hitForce: 2500,
  /** s between two hit events. */
  hitCooldown: 0.5,
} as const;

/** m: the side of a ballast crate (a dead weight on the deck, for trying loads until M3 brings cargo). */
export const BALLAST = { size: 0.6 } as const;

/** The starter raft, bow row first: twelve log cells (docs/GAME-DESIGN.md §4). */
export const STARTER = ['LLL', 'LLL', 'LLL', 'LLL'] as const;
