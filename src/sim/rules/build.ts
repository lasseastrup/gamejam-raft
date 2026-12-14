// Building the raft by hand (docs/GAME-DESIGN.md §2 and §4): how big it may grow, how the ghost picks the slot a
// piece snaps to from where the bear stands and looks (raft/build.ts), and the post office's slipway it builds in
// (structures/slipway.ts).

export const BUILD = {
  /** The largest raft: cells across (columns) and along (rows). */
  maxCols: 6,
  maxRows: 8,
  /** m from the bear to the middle of a slot (a cell, or the middle of an edge) it can still build in: its reach. */
  reach: 1.5,
  /** m ahead of the bear: of the slots in reach, the one whose middle is nearest this point wins. */
  aim: 0.8,
  /** m a slot's middle may lie behind the bear and still count, so the cell under its feet does. */
  behind: 0.3,
  /**
   * m: the build screen (InputFrame.build) builds no cell round the bear, nor takes one from under its feet. Feet this
   * far below the deck's top are in the water or hanging from its edge, and no cell goes within the bear's radius of
   * them; feet higher on a cell stand on it.
   */
  belowDeck: 0.05,
} as const;

/** The dev ghost (?ghost=log): looked for from the right edge of the raft's bow row, this far in, facing right. */
export const GHOST_PROBE = { inset: 0.3 } as const;

/**
 * The post office's slipway (docs/GAME-DESIGN.md §2): a jetty along one bank of the calm pool at the head of the
 * river, the slip beside it where the raft lies held, level and still, until the bear pulls the lever, and the
 * starter pile laid out on the jetty. Places on it are given along the river from the slip's head, where the raft's
 * stern rests (m, downstream positive), and out from the water's edge toward the channel (m).
 */
export const SLIPWAY = {
  /**
   * The jetty: from and to along the river, how far it reaches out over the water and back into the bank, its deck
   * above the water and its deck's thickness, and a pile under its outer side every `pileEvery` m. Its block (the
   * collider) goes `depth` m under the deck, below any bed it stands in. Its deck is level with a log raft's in the
   * slip (0.17 m above the water), so the bear walks on and off the raft over the gap without a step.
   */
  jetty: { from: -7, to: 9, reach: 2.6, back: 1, deck: 0.16, thickness: 0.12, pileEvery: 2, depth: 3.6 },
  /** m of water between the jetty's side and the raft in the slip. */
  gap: 0.15,
  /** The lever: its foot on the jetty (along, out), its handle's height, and how near the bear must be to pull it. */
  lever: { along: -0.6, out: 2.25, height: 1, reach: 1.5 },
  /** The pile: its spots in a row along the jetty's bank side, `out` from the water's edge, from `from` every `every` m. */
  pile: { out: -0.25, from: -6.4, every: 1.2, count: 13 },
  /** 1/s: how fast the held raft eases to its place in the slip after it changed (it grew, or got heavier). */
  settle: 3,
  /** m/s: the shove the bear gives it at the launch, downstream and out toward the channel. */
  launch: { along: 0.8, out: 0.3 },
  /** Where the bear starts a run that starts here: on the jetty between the pile and the slip, facing downstream. */
  bear: { along: -1.2, out: 1.1 },
} as const;

/**
 * A run's start (docs/GAME-DESIGN.md §2): the slipway at the head of the run's river (its slip's head `s` m along it,
 * on the left bank), the raft its slip holds when the bear arrives, and the pile the post office hands it. Built on,
 * the two make the starter raft (rules/raft.ts STARTER): 3 × 4 log bundles.
 */
export const POST_OFFICE = {
  s: 12,
  side: -1,
  raft: ['LLL', 'LLL'],
  pile: ['log', 'log', 'log', 'log', 'log', 'log'],
} as const;
