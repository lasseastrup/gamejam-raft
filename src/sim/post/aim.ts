// The throw's aim (docs/GAME-DESIGN.md §3): a throw near enough a dock's basket in heading and in range is bent
// onto it. The bear throws at a speed relative to itself; the bent throw is what that speed, in the heading and
// strength the basket needs, gives from the moving raft, within what a full throw could do. Numbers in AIM.
import { atan2, cos, PI, sin } from '../core/dmath.ts';
import { THROW } from '../rules/bear.ts';
import { AIM, DELIVERY } from '../rules/post.ts';
import { GRAVITY } from '../rules/world.ts';
import type { Dock } from '../river/field.ts';

type Vec = { x: number; y: number; z: number };

const sqrt = Math.sqrt;

/**
 * The world velocity that drops a package thrown from `from` into the best basket for this throw, or null to leave it
 * as thrown. `v` is the throw relative to the bear (its arc as charged, with Strong Arm in it) and `own` the bear's
 * velocity; `range` is Strong Arm's factor on the range, for the most a throw can do, and `eye` Eagle Eye's on how far
 * off a throw may be (AIM.snap and AIM.slack).
 */
export function aimAtBasket(from: Vec, v: Vec, own: Vec, docks: readonly Dock[], range: number, eye = 1): Vec | null {
  const flat = sqrt(v.x * v.x + v.z * v.z);
  if (flat < 1e-6) return null;
  const ANGLE = (THROW.angle * PI) / 180;
  // Where this throw would come down at the height it left from: its charged range.
  const charged = (2 * flat * Math.max(0, v.y)) / GRAVITY;
  const heading = atan2(v.x, v.z);
  const slack = AIM.slack * eye;
  const most = sqrt((GRAVITY * THROW.far * range) / sin(2 * ANGLE)) * (1 + slack / 2);
  let best: Vec | null = null, bestOff = (AIM.snap * eye * PI) / 180;
  for (const d of docks) {
    const dx = d.basketX - from.x, dz = d.basketZ - from.z;
    const reach = sqrt(dx * dx + dz * dz);
    if (reach < AIM.nearest || Math.abs(charged - reach) > slack * reach) continue;
    let off = Math.abs(atan2(dx, dz) - heading);
    if (off > PI) off = 2 * PI - off;
    if (off > bestOff) continue;
    // Over the rim at the basket's middle, on the throw's own arc: the speed that carries it there.
    const rise = d.deckY + DELIVERY.height - from.y;
    const lift = reach * (sin(ANGLE) / cos(ANGLE)) - rise;
    if (lift <= 0.05) continue;
    const speed = sqrt((GRAVITY * reach * reach) / (2 * cos(ANGLE) * cos(ANGLE) * lift));
    const u = { x: (dx / reach) * speed * cos(ANGLE), y: speed * sin(ANGLE), z: (dz / reach) * speed * cos(ANGLE) };
    const rx = u.x - own.x, ry = u.y - own.y, rz = u.z - own.z;
    if (sqrt(rx * rx + ry * ry + rz * rz) > most) continue;
    best = u;
    bestOff = off;
  }
  return best;
}
