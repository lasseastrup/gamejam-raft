// The raft's numbers. What each piece weighs and how much water it displaces is in pieces.ts; here are the grid, the
// water's grip on the hull, and the placeholder steering.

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

/** Until the bear works the tiller (M2), the stick pushes the raft while the stand-in holds the helm: N at full stick. */
export const DIRECT_STEER_FORCE = 2000;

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
