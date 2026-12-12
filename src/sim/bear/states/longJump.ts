// The long jump: Crouch, then Jump, while running. Long and low under its own gravity (LONG_JUMP); the stick still
// steers a little.
import { BTN } from '../../input.ts';
import { JUMP, LONG_JUMP } from '../../rules/bear.ts';
import { airSteer } from '../moves.ts';
import type { StateModule } from '../state.ts';

export const longJump: StateModule = {
  enter(b) {
    b.grounded = false;
    b.jumpHeld = false;
  },
  tick(b, c) {
    if (c.pressed & BTN.JUMP && b.stateTime > 0) b.buffer = JUMP.buffer;
    const pace = b.pace();
    b.wantX = c.stickX * pace;
    b.wantZ = c.stickZ * pace;
    airSteer(b.rel, { x: b.wantX, z: b.wantZ }, JUMP.airControl);
    b.fly(LONG_JUMP.gravity, JUMP.maxFall, true);
  },
};
