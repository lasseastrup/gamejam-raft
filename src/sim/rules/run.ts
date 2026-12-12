// How a run ends, for now: the M0 run is one drift down the sample river, which the raft can also sink or capsize in.

export const RUN = {
  /** s; a run that has not finished by then times out. */
  maxSeconds: 420,
  /** m before the river's end that counts as arriving. */
  finishMargin: 15,
  /** A raft slower than this (m/s) for `stuckSeconds` is stuck. */
  stuckSpeed: 0.15,
  stuckSeconds: 20,
  /** m beyond the bank line that means the raft has left the river: an invariant, never a normal outcome. */
  outsideMargin: 4,
  /** m: a raft whose whole deck is this far under the surface has sunk. */
  sinkDepth: 0.4,
  /** A raft tilted further than this from upright (degrees) for `capsizeSeconds` has capsized. */
  capsizeDegrees: 70,
  capsizeSeconds: 1,
} as const;
