// On its feet on something: the deck, a log, a dock, the bed in the shallows. The stick runs it with Featherless's
// ground feel (bear/moves.ts); it faces the way it goes, stops at drops when slow (then teeters), and walks off them
// when fast. Its velocity over the ground changes push the ground back.
import { DT } from '../../core/time.ts';
import { BEAR } from '../../rules/bear.ts';
import { steer } from '../moves.ts';
import type { StateModule } from '../state.ts';

export const ground: StateModule = {
  enter(b) {
    b.grounded = true;
    b.jumpHeld = false;
    b.coyote = 0;
  },
  tick(b, c) {
    b.base.x = b.gv.x;
    b.base.y = b.gv.y;
    b.base.z = b.gv.z;
    const bx = b.rel.x, bz = b.rel.z;
    b.joltPush();
    b.checkWater();
    const speed = Math.sqrt(b.rel.x * b.rel.x + b.rel.z * b.rel.z);
    // Full stick, running, builds toward top speed; anything less starts over.
    if (c.stick > 0.95 && speed >= 0.9 * BEAR.runSpeed) b.build = Math.min(BEAR.buildTime, b.build + DT);
    else b.build = 0;
    const pace = b.lock > 0 ? 0 : b.pace();
    b.wantX = c.stickX * pace;
    b.wantZ = c.stickZ * pace;
    if (b.forced) {
      b.rel.x = b.forced.x;
      b.rel.z = b.forced.z;
      b.forced.time -= DT;
      if (b.forced.time <= 1e-9) b.forced = null;
    } else {
      steer(b.rel, { x: b.wantX, z: b.wantZ }, BEAR.acceleration, BEAR.reversing, BEAR.stopping, BEAR.sideways);
    }
    const frame = b.body.frame;
    b.walk(false);
    if (b.body.frame === frame) b.press(b.rel.x - bx, 0, b.rel.z - bz);
    b.faceMotion();
  },
};
