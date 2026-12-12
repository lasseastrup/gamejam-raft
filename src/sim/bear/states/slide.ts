// A belly slide: a dive that came down on something. It slides on, slowing at DIVE.slideFriction, over edges too, and
// gets up below DIVE.slideStop; Jump hops up out of it.
import { DT } from '../../core/time.ts';
import { DIVE } from '../../rules/bear.ts';
import type { StateModule } from '../state.ts';

export const slide: StateModule = {
  enter(b) {
    b.grounded = true;
  },
  tick(b) {
    b.base.x = b.gv.x;
    b.base.y = b.gv.y;
    b.base.z = b.gv.z;
    const bx = b.rel.x, bz = b.rel.z;
    const s = Math.sqrt(bx * bx + bz * bz);
    if (s > 1e-9) {
      const k = Math.max(0, s - DIVE.slideFriction * DT) / s;
      b.rel.x *= k;
      b.rel.z *= k;
    }
    b.wantX = b.wantZ = 0;
    b.checkWater();
    const frame = b.body.frame;
    b.walk(true);
    if (b.body.frame === frame) b.press(b.rel.x - bx, 0, b.rel.z - bz);
    if (Math.sqrt(b.rel.x * b.rel.x + b.rel.z * b.rel.z) < DIVE.slideStop) b.facts.done = true;
  },
};
