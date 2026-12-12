// The view's yaw lives in the simulation, because the stick means "up the screen", and a replay must turn the same
// stick into the same direction. Only the yaw: pitch, distance and shake are the renderer's.

export const VIEW = {
  /** rad/s, the natural frequency of the critically damped spring that turns the view toward the river's heading. */
  turnRate: 0.9,
  /** m ahead along the river where the view looks for its heading. */
  lookAhead: 14,
} as const;
