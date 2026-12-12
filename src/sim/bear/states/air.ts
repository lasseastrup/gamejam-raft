// In the air: a jump (higher while Jump is held), a fall, a step off an edge. The stick steers at JUMP.airControl of
// the ground's rates without ever braking what the jump already has; Jump pressed just before landing is kept for
// JUMP.buffer s.
import { yawOf } from '../../core/frames.ts';
import { BTN } from '../../input.ts';
import { BEAR, JUMP } from '../../rules/bear.ts';
import { airGravity, airSteer } from '../moves.ts';
import type { StateModule } from '../state.ts';

export const air: StateModule = {
  enter(b) {
    b.grounded = false;
  },
  tick(b, c) {
    if (!(c.input.buttons & BTN.JUMP)) b.jumpHeld = false;
    // A press in the air that did not jump is kept for landing (a fresh take-off's own press is not).
    if (c.pressed & BTN.JUMP && b.stateTime > 0) b.buffer = JUMP.buffer;
    const pace = b.pace();
    b.wantX = c.stickX * pace;
    b.wantZ = c.stickZ * pace;
    airSteer(b.rel, { x: b.wantX, z: b.wantZ }, JUMP.airControl);
    b.fly(airGravity(b.rel.y, b.jumpHeld), JUMP.maxFall, true);
    if (c.stick > 0.1) b.face(yawOf(c.stickX, c.stickZ), BEAR.turnRate / 2);
  },
};
