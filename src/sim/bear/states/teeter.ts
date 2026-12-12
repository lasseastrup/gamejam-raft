// Slow at a drop with the stick toward it: the bear stops at the edge and wobbles. Pushing on for EDGE.pushOver s
// takes it over; easing off the stick (or turning it along the edge) lets it walk again; Jump jumps.
import { forwardOf } from '../../core/frames.ts';
import { DT } from '../../core/time.ts';
import { EDGE } from '../../rules/bear.ts';
import type { StateModule } from '../state.ts';

export const teeter: StateModule = {
  enter(b) {
    const e = b.facts.edge;
    if (e) b.body.yaw = e.yaw;
    b.press(-b.rel.x, 0, -b.rel.z);
    b.rel.x = b.rel.z = 0;
    b.pushing = 0;
  },
  tick(b, c) {
    b.base.x = b.gv.x;
    b.base.y = b.gv.y;
    b.base.z = b.gv.z;
    b.checkWater();
    const f = forwardOf(b.body.yaw);
    const toward = c.stickX * f.x + c.stickZ * f.z;
    const pace = b.pace();
    b.wantX = c.stickX * pace;
    b.wantZ = c.stickZ * pace;
    if (c.stick > 0.2 && toward > 0.5 * c.stick) b.pushing += DT;
    else b.pushing = 0;
    if (b.pushing >= EDGE.pushOver - 1e-9) b.facts.over = true;
    else if (c.stick <= 0.2 || toward < 0.3 * c.stick) b.facts.leave = true;
  },
  exit(b) {
    b.pushing = 0;
  },
};
