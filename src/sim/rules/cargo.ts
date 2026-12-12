// Packages and nets (docs/GAME-DESIGN.md §4 and §6). A package is a box with a real size and mass: it rests on the
// deck by its grip (cargo/cargo.ts), slides when the raft tips or jolts it, and goes over the side if it slides far
// enough; in the water it floats or sinks by its density. A cargo net holds packages fast on its cell. Pay and
// contracts come with M4.

export type PackageKind = 'letters' | 'parcel' | 'fragile' | 'heavy' | 'perishable' | 'live';

export interface PackageSpec {
  name: PackageKind;
  /** kg. */
  mass: number;
  /** m: the box's width (x), height (y) and length (z). */
  size: readonly [number, number, number];
  /** Coins for delivering it whole (M4). */
  pay: number;
  /** s wet before it is ruined, for what water ruins. */
  wetLimit?: number;
  /** m/s: a jolt this hard breaks it. */
  breakSpeed?: number;
}

/**
 * The packages of §6. Their sizes set their density, so the water decides what floats: everything but the heavy
 * package (an anvil, a stove) floats, and that one sinks.
 */
export const PACKAGES: Record<PackageKind, PackageSpec> = {
  letters: { name: 'letters', mass: 3, size: [0.4, 0.15, 0.3], pay: 8, wetLimit: 2 },
  parcel: { name: 'parcel', mass: 12, size: [0.5, 0.35, 0.4], pay: 15 },
  fragile: { name: 'fragile', mass: 8, size: [0.45, 0.4, 0.45], pay: 30, breakSpeed: 4 },
  heavy: { name: 'heavy', mass: 50, size: [0.45, 0.3, 0.3], pay: 35 },
  perishable: { name: 'perishable', mass: 10, size: [0.5, 0.3, 0.35], pay: 25 },
  live: { name: 'live', mass: 15, size: [0.6, 0.45, 0.45], pay: 40 },
};

export const CARGO = {
  /** How a package grips the deck and bounces (Rapier friction and restitution, averaged with the deck's). */
  friction: 0.6,
  restitution: 0.1,
  /** 1/s: in the water, the drag toward the water's motion, per unit of the package's mass, when fully under. */
  drag: 1.5,
  /** 1/s: and how fast it damps the package's spin when fully under, and in the air or on the deck. */
  spinDrag: 2,
  spinDamping: 0.05,
  /** m: a package's bottom this far under the surface is wet: on a deck awash, the water runs over it. */
  wetDepth: 0.01,
  /** m: a package that slid this far below the deck's top, or off it, is over the side. */
  overboardDrop: 0.25,
  /** m: one this far under the surface has sunk, and is lost. */
  sunkDepth: 1.5,
  /** m/s: a package held by its grip breaks free once what friction cannot hold has it sliding this fast. */
  slipSpeed: 0.1,
  /**
   * A loose package lying on one of its faces on the deck (one of its axes within restTilt degrees of the deck's up,
   * its lowest point within restGap m of the deck) and moving with it (within restSpeed m/s and restSpin rad/s) for
   * restTime s is held by its grip again.
   */
  restTime: 0.3,
  restSpeed: 0.05,
  restSpin: 0.1,
  restTilt: 8,
  restGap: 0.05,
  /** m: a package overboard that comes down over the deck with its middle lower than this above it is aboard again. */
  aboardHeight: 0.6,
} as const;

/** A cargo net: a top piece that holds packages fast on its cell. */
export const NET = {
  /** Packages one holds. */
  holds: 2,
  /** kg, and HP. */
  mass: 5,
  hp: 30,
  /** m: how thick it lies on the deck. */
  thickness: 0.03,
} as const;
