// How a run ends, for now: a run is one trip down its river to the harbour at its mouth, and the raft can also sink,
// capsize or get stuck on the way.

export const RUN = {
  /** s; a run that has not finished by then times out. */
  maxSeconds: 900,
  /** m into a generated river's harbour bay that counts as arriving; on a hand-made river, m before its end. */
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
