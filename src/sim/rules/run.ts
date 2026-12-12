// How a run ends: a run is one trip down its river to the harbour at its mouth, and the raft can also sink, capsize
// or get stuck on the way.

export const RUN = {
  /**
   * s; a run that has not finished by then times out. A day of daylight is 13 game hours (rules/post.ts CLOCK), about
   * 910 s, and arriving after dark still counts; this only ends a run that has stopped going anywhere.
   */
  maxSeconds: 1500,
  /**
   * m past the harbour's pier (its downstream end) that counts as arriving, so the last deliveries can be made there;
   * m into the harbour's bay if a river has no pier; on a hand-made river, m before its end.
   */
  pastPier: 8,
  harbourIn: 20,
  finishMargin: 15,
  /** A raft slower than this (m/s) for `stuckSeconds` is stuck, unless the slipway or a whirlpool holds it. */
  stuckSpeed: 0.15,
  stuckSeconds: 20,
  /** m beyond the bank line that means the raft has left the river: an invariant, never a normal outcome. */
  outsideMargin: 4,
  /**
   * m: a raft whose deck stays this far under the surface for `sinkSeconds` has sunk. A raft landing from a
   * waterfall plunges deeper than this and bobs back up within a second.
   */
  sinkDepth: 0.4,
  sinkSeconds: 2,
  /** A raft tilted further than this from upright (degrees) for `capsizeSeconds` has capsized. */
  capsizeDegrees: 70,
  capsizeSeconds: 1,
} as const;
