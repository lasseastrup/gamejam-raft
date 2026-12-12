// Low bridges (docs/GAME-DESIGN.md §5): what is overhead where the bear stands. A bridge's deck is a slab across the
// river and onto both banks (physics/banks.ts builds it); a bear standing below its top whose head reaches into it is
// being carried into it by what it rides.
import type { Bridge, RiverField } from '../river/field.ts';

/**
 * The bridge whose deck the upright capsule from feet (x, y, z) up `height` m, `radius` m thick, reaches into from
 * below, or null. A bear standing on the deck (its feet at the deck's top) is not under it.
 */
export function deckOverhead(river: RiverField, x: number, y: number, z: number, height: number, radius: number): Bridge | null {
  for (const b of river.bridges) {
    if (y + height <= b.under || y >= b.under + b.thick - 0.05) continue;
    const px = x - b.x, pz = z - b.z;
    if (Math.abs(px * b.tx + pz * b.tz) > b.wide / 2 + radius) continue;
    if (Math.abs(-px * b.tz + pz * b.tx) > b.halfWidth + b.abutment) continue;
    return b;
  }
  return null;
}
