// The raft's numbers. What each piece weighs, how much water it displaces and how much it takes before it breaks
// are in pieces.ts; here are the grid, the water's grip on the hull, the tiller, and what rock does to the raft.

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
  /**
   * m: where the bear stands to work it, forward of the post and to its right, so its paws meet the drawn oar's handle
   * (M2 measured it on the rigged bear), and how near that spot it must be for Use to take it.
   */
  grip: 0.47,
  gripSide: 0.45,
  reachToUse: 1.2,
  /** s: about how long the bear takes to step to the grip. */
  stepTime: 0.3,
  /** kg: the post and the oar, on the stern edge. */
  mass: 15,
  /** rad: how far the oar swings to a side at full stick (drawn only), and how fast it gets there (1/s). */
  swing: 0.45,
  swingRate: 6,
} as const;

/**
 * Point to steer: the page's assist at the tiller (src/game/steer.ts; Settings > Controls > Tiller, the default;
 * docs/GAME-DESIGN.md §3). The stick says where to go as the player sees it on the screen, and the page turns that
 * into the tiller's own stick (x turns, y rows) before the sim sees it, so the sim, the bots and the replays never
 * know. The raft turns toward the stick: `turn` of the stick per radian it is off, less `damp` per rad/s it already
 * turns that way, so it settles on the heading rather than swinging past it; a stick shorter than `turnFull` turns
 * it less hard, in step. It rows with the stick's length: in full within `rowFull` degrees of the heading, less
 * further off, not at all from `rowNone`, and only with what the turn leaves of the stick. Pulled down the screen
 * more than `backFrom` degrees from straight up (until it comes back within `backUntil`), the stick back-rows
 * instead, the stern turned toward it, unless the bow is the nearer end. A stick shorter than `dead` lets the oar
 * be, as a released one.
 */
export const STEER = {
  dead: 0.05,
  turn: 3.5,
  damp: 1.4,
  turnFull: 0.5,
  rowFull: 15,
  rowNone: 75,
  backFrom: 115,
  backUntil: 95,
} as const;

export const BODY = {
  /** The water does the damping (HYDRO); this little only keeps a spin from running on in the air. */
  linearDamping: 0,
  angularDamping: 0.05,
  friction: 0.6,
  restitution: 0.15,
} as const;

/**
 * What rock does to the raft (docs/GAME-DESIGN.md §4 and §10, raft/damage.ts). A knock against a boulder or a bank
 * costs the cell that took it `impact` × (v − `knockSpeed`)² HP, v the speed (m/s) at which that point of the raft
 * closed on the rock: a 3 m/s knock does 16, a 5 m/s hit 64, and a log cell has 60. A raft held against rock harder
 * than its lashings take (`strainForce`, N, over all its cells), as when the current pins it on a boulder, has them
 * work loose: it loses `strainRate` HP a second for every kN beyond, shared by the cells pressed as they are pressed.
 * At 0 HP a cell breaks free as a loose piece with `looseHp` of its piece's HP, and whatever no longer holds to the
 * tiller's cell breaks free with it. A knock taken on a bumper (a tyre on an outer side) costs its cell only `bumper`
 * of the HP, and the tyre the rest; a tyre at 0 HP is gone. Strain wears a cell the same, bumper or not.
 */
export const DAMAGE = {
  impact: 4,
  knockSpeed: 1,
  strainForce: 1500,
  strainRate: 5,
  bumper: 0.5,
  /** s clear of the rock after which a cell's next knock counts in full (one knock the solver takes two steps over counts once). */
  settle: 0.3,
  /** A knock taking at least this much HP is a hit (an event and a count); hits within `hitMerge` s are one hit. */
  hitDamage: 1,
  hitMerge: 0.25,
  looseHp: 0.6,
  /** A raft left with fewer cells than this is wrecked, and the run ends. */
  minCells: 4,
} as const;

/**
 * Pieces afloat besides the raft: the most kept at once (the oldest goes first), how far (m) one may drift from the
 * raft, and the gap (m) between their reaches at which a piece broken off is clear of the raft and meets it again.
 */
export const LOOSE = { most: 24, range: 150, clear: 0.2 } as const;

/** m: the side of a ballast crate (a dead weight on the deck, for trying loads until M3 brings cargo). */
export const BALLAST = { size: 0.6 } as const;

/** The starter raft, bow row first: twelve log cells (docs/GAME-DESIGN.md §4). */
export const STARTER = ['LLL', 'LLL', 'LLL', 'LLL'] as const;
