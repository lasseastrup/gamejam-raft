// The bear's animation numbers (docs/BEAR.md §5). They change only how the bear is drawn, never what it does, so the
// playground's debug menu tunes them live; write the result back here. The clips' ground speeds and playback rates
// are checked by npm run verify:bear (foot sliding), so change them there first.

export const BEAR_LOOK = {
  // ---- Locomotion: each clip's ground speed (m/s) and its playback per m/s, so a clip plays at rate × speed.
  walkSpeed: 1,
  walkRate: 0.67,
  /** Run_Moderate_02 covers both 2.5 and 4 m/s. */
  jogSpeed: 2.5,
  runSpeed: 4,
  jogRate: 0.28,
  sprintSpeed: 5.5,
  sprintRate: 0.189,
  /** A heavy load: Sneak_01 on the legs at this rate per m/s, weighing in fully (to sneakWeight) by sneakFullAt m/s. */
  sneakRate: 0.506,
  sneakWeight: 0.8,
  sneakFullAt: 0.6,
  /** Wading (Walk_Wade_Max) and swimming (Crawl), per m/s. */
  wadeRate: 0.77,
  swimRate: 0.6,
  /** Swimming, degrees the body pitches forward about the hips: treading water, and paddling at full speed (head up). */
  swimTiltIdle: 7,
  swimTiltMoving: -24,
  /** m: the head's base above the surface while swimming (the float puts it there). */
  swimHeadClear: 0.14,
  /** s: the shown speed follows the real one this fast at full speed, and at once from standing (Featherless). */
  speedSmooth: 0.25,
  /** Slowing down, the smoothing's share of speedSmooth. */
  stopSmooth: 0.35,

  // ---- Crossfades, s.
  fadeAir: 0.1,
  fade: 0.2,
  armsFade: 0.25,

  // ---- Lean and bank (Featherless's ActorLeanModule), degrees.
  leanMax: 15,
  leanPerSpeed: 1.5,
  bankMax: 10,
  bankPerTurn: 2,
  leanRate: 10,
  /** s of moving before the bear leans into it. */
  leanDelay: 0.2,

  // ---- Squash and stretch: how far the body stretches per m/s of vertical speed, and the landing squash.
  stretchPerSpeed: 0.012,
  stretchMax: 0.12,
  squashLand: 0.16,
  squashTime: 0.18,

  // ---- Feet and paws.
  /** How far the foot IK may lift a foot or drop the hips, m. */
  footReach: 0.35,
  /** How quickly the hips follow the lower foot down, per s. */
  hipsFollow: 12,
  /** The head turns toward what the bear looks at by at most this, degrees. */
  headTurn: 50,
  /** At the tiller, Sneak_Idle's share of the legs (braced) under an upright body. */
  stationBrace: 0.6,
  /** Degrees the arms come down and forward from the jump clips' level fling while in the air. */
  airArmsDown: 35,
  airArmsForward: 10,
  /** Degrees the paws come down from Carry_High under a heavy load, so a crate sits below the face. */
  heavyArmsDown: 30,
};

export type BearLookKey = keyof typeof BEAR_LOOK;

export interface LocomotionPoint {
  clip: string;
  speed: number;
  rate: number;
}

/** The locomotion blend's points, slowest first: npm run verify:bear checks foot sliding at each. */
export function locomotionPoints(look = BEAR_LOOK): LocomotionPoint[] {
  return [
    { clip: 'Walk', speed: look.walkSpeed, rate: look.walkRate },
    { clip: 'Run_Moderate_02', speed: look.jogSpeed, rate: look.jogRate },
    { clip: 'Run_Moderate_02', speed: look.runSpeed, rate: look.jogRate },
    { clip: 'Run_Fast_03', speed: look.sprintSpeed, rate: look.sprintRate },
  ];
}

/** The other clips whose feet must not slide, at a typical speed each. */
export function otherGaits(look = BEAR_LOOK): LocomotionPoint[] {
  return [
    { clip: 'Sneak_01', speed: 1.5, rate: look.sneakRate },
    { clip: 'Walk_Wade_Max', speed: 2, rate: look.wadeRate },
  ];
}
