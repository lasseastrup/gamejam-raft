// The river field: the one description of the river that the simulation and the renderer both read. Flow, depth,
// surface height and turbulence at any point come from here, so the water you see moving is the water that moves the
// raft (docs/LOOK.md §2).

export interface RiverSample {
  /** m/s, the water's velocity in world x and z. */
  flowX: number;
  flowZ: number;
  /** m, water depth here (0 outside the channel). */
  depth: number;
  /** m, the water surface's height. */
  surfaceY: number;
  /**
   * The surface's slope: how much it rises per metre in world x and z (negative downstream). Water presses on
   * anything afloat from high to low, so a floating body is pushed downhill by its buoyancy times the slope.
   */
  slopeX: number;
  slopeZ: number;
  /** m, the bed's (or the bank's) height. */
  groundY: number;
  /** 0 (calm) to 1 (white water). */
  turbulence: number;
  /** m along the centreline from the river's start. */
  s: number;
  /** m from the centreline: positive to the right when facing downstream. */
  d: number;
  /** m, half the channel's width at s. */
  halfWidth: number;
  inChannel: boolean;
  /** The centreline segment found, to pass back as a hint for the next nearby query. */
  segment: number;
}

export interface CentrePoint {
  x: number;
  y: number;
  z: number;
  /** The unit tangent, pointing downstream. */
  tx: number;
  tz: number;
}

/** A boulder in the channel: the raft hits it, and the water parts around it and idles in its wake. */
export interface Boulder {
  x: number;
  z: number;
  /** m. */
  r: number;
  /** Where it is along (s) and across (d) the river. */
  s: number;
  d: number;
}

export interface RiverField {
  readonly name: string;
  /** m of centreline. */
  readonly length: number;
  /** In order along the river. */
  readonly boulders: readonly Boulder[];
  /** Fills `out` for the point (x, z). `hint` is a segment from an earlier nearby query: it makes the search local. */
  sample(x: number, z: number, out: RiverSample, hint?: number): RiverSample;
  /** The centreline at s (clamped to the river). */
  centre(s: number, out?: CentrePoint): CentrePoint;
  halfWidth(s: number): number;
  /** The heading at s as a yaw (0 looks toward -z; see core/frames.ts). */
  heading(s: number): number;
}

export function emptySample(): RiverSample {
  return {
    flowX: 0, flowZ: 0, depth: 0, surfaceY: 0, slopeX: 0, slopeZ: 0, groundY: 0, turbulence: 0, s: 0, d: 0,
    halfWidth: 0, inChannel: false, segment: -1,
  };
}
