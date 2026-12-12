// What the animation runtime reads of the sim's bear each tick: the interface agreed with the controller
// (src/sim/bear, M2/M3b). Positions are world metres, y up; yaw 0 faces -z (src/sim/core/frames.ts). Fields a
// controller does not fill are read with defaults, so the runtime works with a partial bear (the playground's
// stand-in mover, an early controller).

export type BearStateName =
  | 'ground' | 'air' | 'longJump' | 'pound' | 'dive' | 'slide' | 'hang' | 'climb' | 'swim' | 'station' | 'stunned'
  | 'teeter';

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface BearEvent {
  /** tookOff (kind: jump, longJump, hop, climbOut), landed (impactVy), pounded, dove, caught (item), threw (item),
   * grabbedEdge, climbed, splashed, stumbled, knocked, gotUp, steppedOnStation, steppedOffStation. Other types and
   * fields (a controller's own) pass through unread. */
  type: string;
  kind?: string;
  impactVy?: number;
  item?: unknown;
  [extra: string]: unknown;
}

export interface BearSnap {
  tick: number;
  state: BearStateName;
  /** s since the state began. */
  stateTime: number;
  /** A state's step: pound tuck|slam, climb low|high, stunned down|up, throw windup|release|follow. */
  phase?: string | null;
  /** The feet (the capsule's bottom) and facing, in the world. */
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** The body it stands on (a Rapier handle, -1 for none or fixed ground) and its pose in that body's frame. */
  groundBody: number;
  lx: number;
  ly: number;
  lz: number;
  lyaw: number;
  grounded: boolean;
  groundNormal?: Vec3Like;
  /** Velocity relative to what it stands on (the water when swimming), world axes. */
  vx: number;
  vy: number;
  vz: number;
  /** The stick's wish: the planar velocity it asks for, relative to the ground. */
  wantX: number;
  wantZ: number;
  /** What it holds and how (BEAR §5): low (one paw at the hip), high (both paws up), heavy (both paws, burdened
   * legs). 'light' reads as low. */
  carry: 'none' | 'low' | 'high' | 'heavy' | 'light';
  carried: number;
  /** The throw's aim, 0 (a lob) to 1 (a hard flat throw). */
  aim?: number;
  /** The edge it hangs from, climbs or teeters on: a point on it and the way it faces (outward, toward the bear). */
  edge: (Vec3Like & { yaw: number }) | null;
  /** At the tiller: the oar's sweep (rad, + to the bear's left) and the grips' points in the world. Without grips
   * (the controller sends where the bear stands), BearView.gripsAt supplies them from the drawn oar. */
  station: { gripL?: Vec3Like; gripR?: Vec3Like; sweep: number } | null;
  /** With its feet under water: the surface's height (world y) and how deep the feet are under it (m); null when the
   * feet are dry. Wading deeper than 0.45 m plays the wade; swimming floats the head just out at the surface. */
  water: { surface: number; depth: number } | null;
  /** The ground's lurch this tick, pushing the bear (world, horizontal) and its size, m/s²; null when calm. */
  jolt: { x: number; z: number; magnitude: number } | null;
  events: BearEvent[];
}

/** A bear standing still at the origin: a starting point for stand-ins and tests. */
export function restingBear(): BearSnap {
  return {
    tick: 0, state: 'ground', stateTime: 0, x: 0, y: 0, z: 0, yaw: 0, groundBody: -1, lx: 0, ly: 0, lz: 0, lyaw: 0,
    grounded: true, vx: 0, vy: 0, vz: 0, wantX: 0, wantZ: 0, carry: 'none', carried: -1, edge: null, station: null,
    water: null, jolt: null, events: [],
  };
}
