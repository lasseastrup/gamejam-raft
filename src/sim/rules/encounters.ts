// What the river has on the way besides its water (docs/GAME-DESIGN.md §5, §7): treasure crates adrift, and the set
// pieces a run meets: a stranded otter wanting a lift, a family of thieving otters, a toll bridge, a rival courier and
// a trader's raft. Where each goes is drawn from the seed (sim/encounters/place.ts); what each does is in
// sim/encounters/. Every number is here.
import type { BuildPiece } from './pieces.ts';
import type { SegmentKind } from './river.ts';

export type SetPieceKind = 'rider' | 'thieves' | 'toll' | 'rival' | 'trader';

/** The set pieces: how many a run meets, which, and where they may go. */
export const ENCOUNTERS = {
  /** How many a run meets, fewest and most (each count as likely), fewer only where the river has no room. */
  count: [2, 4],
  /** How likely each kind is to be among them (relative weights): no kind comes twice. */
  weight: { rider: 3, thieves: 3, toll: 2, rival: 2, trader: 2 } as Readonly<Record<SetPieceKind, number>>,
  /** The weight of each stretch, first to last, when one is picked for a set piece: later ones a little busier. */
  stretch: [1, 1.25, 1.5, 1.75, 2],
  /** m two set pieces keep apart along the river. */
  spacing: 70,
  /** Where a set piece may stand: calm water only. */
  calm: ['glide', 'bend'] as readonly SegmentKind[],
  /** m below fast water (rocks, rapids, narrows, a waterfall) kept clear: its run-out. */
  runOut: 30,
  /** m kept from a segment's ends, and from a jetty, a fallen tree, a bridge or a whirlpool's reach. */
  endClear: 12,
  clear: 25,
  /** m clear of any boulder. */
  boulderClear: 8,
} as const;

/** Treasure crates (GAME-DESIGN §10): a few coins each, adrift in calm water as driftwood is. */
export const CRATES = {
  /** The chance a stretch has one, first stretch to last. Lucky Current draws them again and keeps every other one. */
  chance: [0.35, 0.4, 0.45, 0.5, 0.55],
  /** Coins inside, fewest and most. */
  coins: [5, 15],
  /** m: across, up and along; and kg (it floats about a third under). */
  size: [0.7, 0.5, 0.5],
  mass: 55,
  /** m kept from either bank, from a boulder's edge and from anything else adrift. */
  bankClear: 3,
  boulderClear: 2.5,
  spacing: 8,
  /**
   * Set afloat this far ahead of the raft, as driftwood is (rules/river.ts DRIFTWOOD), and held where it lies, bobbing,
   * till the raft's middle comes this near: a crate let go sooner drifts on as fast as the raft and is never caught.
   */
  ahead: 120,
  release: 6,
  /** The water on it, as on a package (rules/cargo.ts CARGO): drag toward the water per kg when under, and spin. */
  drag: 1.5,
  spinDrag: 2,
  spinDamping: 0.05,
  /** m from the raft beyond which it is let go (as loose pieces are). */
  range: 150,
} as const;

/** A stranded otter wanting a lift to the next trading post or the harbour. */
export const RIDER = {
  /** m from its rock to the middle of the nearest cell: it hops aboard. */
  hop: 5,
  /** s a hop takes, and m it rises over the straight line. */
  hopTime: 0.7,
  hopHeight: 1.2,
  /** m from the bank's edge its rock stands, in the water. */
  fromBank: 0.6,
  /** Coins it pays, fewest and most, when it hops off at a trading post's or the harbour's mooring. */
  fare: [6, 12],
  /** m: a package or the bear this near the middle of its cell moves it to another. */
  crowd: 0.55,
  /** s between its looks for a quieter cell. */
  look: 0.5,
  /** m/s it swims off at when it leaves (paid or not), and m it swims before it is gone. */
  swim: 1.8,
  away: 25,
} as const;

/** A family of thieving otters on a bank of calm water: one swims out to raid a passing raft, once. */
export const THIEVES = {
  /** Otters in the family: one swims out, the rest watch. */
  family: 3,
  /** m from the family's spot at the water's edge. */
  fromBank: 0.5,
  /** Only where the water runs slower than this (m/s), there and at the raft: never in fast water. */
  maxFlow: 2.5,
  /** m from the family to the raft's middle when one sets out (and only while a package it can carry lies loose aboard). */
  notice: 20,
  /**
   * kg: the most it swims off with: letters, a parcel, jam jars, fish or honey, never a stove, an anvil or a crate of
   * chickens (rules/cargo.ts PACKAGES). A raft with nothing lighter lying loose draws none out.
   */
  carry: 12,
  /** m/s it swims through the water, and m from the raft's edge it climbs aboard. */
  swim: 2.4,
  reach: 0.5,
  /** s it takes to climb aboard and pick a package; the bear this near (m) scares it off, swimming or aboard. */
  climb: 0.8,
  scare: 2.5,
  /** s it chases before giving up; m behind the raft it lets it go. */
  chase: 30,
  behind: 30,
  /** m/s it swims home at, and m it swims before it is gone (with a package, or none). */
  flee: 2.8,
  away: 30,
} as const;

/** A toll bridge: one of the river's low bridges over a glide, with a keeper in a booth on its bank. */
export const TOLL = {
  /** Coins to pass under, fewest and most; a raft with fewer pays what it has. */
  price: [4, 8],
  /** m from the bank's edge to the booth's middle, and m upstream of the bridge's middle it stands. */
  fromBank: 2.2,
  upstream: 3.5,
} as const;

/** A rival courier bear on its own small raft, racing the run to each landing (scripted: it meets nothing). */
export const RIVAL = {
  /** The chance it sets off with the raft from the post office; else from a landing (each as likely). */
  fromOffice: 0.6,
  /** Its pace: a share of the water's speed, fewest and most, and m/s it rows on top. */
  pace: [0.95, 1.1],
  row: 0.35,
  /** s it waits at each landing's trading post, fewest and most. */
  wait: [20, 35],
  /** Coins a trading post pays the raft that beats it there. */
  bonus: 5,
  /** Its line: m kept from rock and banks, m across per m along at most, and m planned ahead at a time. */
  clearance: 1.7,
  maxSlope: 0.3,
  plan: 60,
  /** Where it ties up: m below a trading post's jetty, and m out from its bank. */
  stopBelow: 5,
  stopOut: 2.5,
  /** m it comes in to its stop over, and m beside the raft it starts. */
  approach: 30,
  beside: 4,
  /** Its raft: m across and along, and how fast it turns to its heading (1/s). */
  size: [2, 3],
  turn: 2,
} as const;

/** A trader bear's raft, anchored in a glide's calm water: tie up at its post to trade. */
export const TRADER = {
  /** The stretches it may anchor in (0 is the first). */
  stretches: [1, 2, 3] as readonly number[],
  /** m from the bank's edge to its raft's middle; its raft's half size across and along (m). */
  fromBank: 5,
  half: [1.5, 2],
  /** m of its raft above the surface, and below it. */
  above: 0.25,
  below: 0.6,
  /** m kept from driftwood and anything else afloat where it anchors. */
  spacing: 6,
  /** Coins to swap the raft's most battered cell for a fresh piece of the same kind, if it is this battered or worse. */
  swap: 4,
  battered: 0.85,
  /** Pieces it sells besides, fewest and most, at this share of a shop's price, and what it may have. */
  goods: [1, 2],
  discount: 0.6,
  pool: ['log', 'barrel', 'deck', 'net', 'bumper'] as readonly BuildPiece[],
} as const;
