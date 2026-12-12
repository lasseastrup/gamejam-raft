// The ground pound: Crouch in the air. It tucks and hangs where it is for POUND.tuck s, then slams down at
// POUND.speed; landing, it pops loose packages up and its weight dunks that corner (transitions.ts).
import { POUND } from '../../rules/bear.ts';
import type { StateModule } from '../state.ts';

export const pound: StateModule = {
  enter(b) {
    b.phase = 'tuck';
    b.rel.x = b.rel.y = b.rel.z = 0;
    b.jumpHeld = false;
  },
  tick(b) {
    b.wantX = b.wantZ = 0;
    if (b.phase === 'tuck' && b.stateTime >= POUND.tuck - 1e-9) b.phase = 'slam';
    b.rel.x = b.rel.z = 0;
    b.rel.y = b.phase === 'slam' ? -POUND.speed : 0;
    b.fly(0, POUND.speed, false);
  },
};
