// The bear's numbers (docs/BEAR.md §4). M2 adds the controller's; until then the stand-in that walks the deck uses
// these.

export const BEAR = {
  /** kg: what it weighs on the deck, at real gravity. */
  mass: 120,
  /** m: its capsule. */
  radius: 0.35,
  height: 1.5,
  /** m above its feet: where its weight sits, which decides how much it rocks a raft. */
  comHeight: 0.75,
  /** kg·m² about its centre of mass: a capsule's, across and about its length. */
  inertiaAcross: 26,
  inertiaAlong: 7.4,
  /** m/s on the deck, and m/s² to get there (Featherless's run: 90 % of its speed in 0.2 s). */
  runSpeed: 4,
  acceleration: 20,
  /** m: how close to the deck's edge its feet go (its centre stays this far in). */
  edgeMargin: 0.15,
} as const;
