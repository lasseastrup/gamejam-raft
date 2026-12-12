// The view's yaw lives in the simulation, because the stick means "up the screen", and a replay must turn the same
// stick into the same direction. Only the yaw: distance, pitch, look-ahead, smoothing and shake are the renderer's
// (src/render/camera.ts).
//
// The view turns toward the river ahead rather than the river where the raft is: toward the chord from the
// centreline at the raft to the centreline `reach + reachPerSpeed × speed` m further down. In a bend that chord
// already points round the bend, so the view leans into it before the raft gets there, and faster water looks
// further ahead. Measured over 16 helmsman runs (2026-12-12): the river 25 m ahead stays within 3.5° of straight up
// the screen (p95; 6° at most) and the river 50 m ahead within 6° (10° at most), where the old target (the heading
// 14 m ahead) let it wander to 11° (20°); the view turns at 1.4°/s p95 and 3.5°/s at most.

export const VIEW = {
  /** rad/s, the natural frequency of the critically damped spring that turns the view toward its target. */
  turnRate: 0.8,
  /** m ahead along the river, at rest, of the centreline point the view's chord runs to. */
  reach: 35,
  /** s: how much further the chord reaches per m/s of the raft's speed. */
  reachPerSpeed: 4,
  /**
   * Degrees per second the view may turn at most. Today's rivers never ask for more than about 4; the cap keeps a held
   * stick from swimming on screen whatever a river does (the bear's direction in the world turns with the view).
   */
  maxTurn: 10,
} as const;
