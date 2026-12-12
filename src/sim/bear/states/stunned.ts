// Stumbling (a hard jolt: no control for JOLT.stumbleTime s) or knocked over (the hardest: thrown, then down for
// JOLT.downTime s and getting up for JOLT.upTime s). It keeps sliding as the jolt shoved it, slowing as it would.
import { DT } from '../../core/time.ts';
import { BEAR, JOLT, JUMP } from '../../rules/bear.ts';
import { riseGravity } from '../moves.ts';
import type { StateModule } from '../state.ts';

export const stunned: StateModule = {
  enter(b) {
    b.phase = b.stunned?.down ? 'down' : 'up';
    b.winding = false;
  },
  tick(b) {
    const s = b.stunned!;
    b.wantX = b.wantZ = 0;
    if (s.airborne) {
      b.fly(riseGravity() * JUMP.fallGravity, JUMP.maxFall, false);
      const g = b.facts.landed;
      if (g) {
        b.land(g);
        b.facts.landed = null;
        s.airborne = false;
        s.t = 0;
      }
      return;
    }
    s.t += DT;
    b.base.x = b.gv.x;
    b.base.y = b.gv.y;
    b.base.z = b.gv.z;
    const bx = b.rel.x, bz = b.rel.z;
    const sp = Math.sqrt(bx * bx + bz * bz);
    if (sp > 1e-9) {
      const k = Math.max(0, sp - BEAR.stopping * DT) / sp;
      b.rel.x *= k;
      b.rel.z *= k;
    }
    b.checkWater();
    const frame = b.body.frame;
    b.walk(true);
    if (b.facts.lostGround) {
      b.facts.lostGround = false;
      b.takeOff('walkOff', 0, 0, 0);
      s.airborne = true;
      return;
    }
    if (b.body.frame === frame) b.press(b.rel.x - bx, 0, b.rel.z - bz);
    if (s.down) {
      if (s.t >= JOLT.downTime - 1e-9) {
        s.down = false;
        s.t = 0;
        b.phase = 'up';
      }
    } else if (s.t >= (s.knocked ? JOLT.upTime : JOLT.stumbleTime) - 1e-9) {
      b.facts.done = true;
    }
  },
  exit(b) {
    if (b.stunned?.knocked) b.events.push({ type: 'gotUp' });
    b.stunned = null;
  },
};
