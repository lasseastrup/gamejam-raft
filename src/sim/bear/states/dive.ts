// The dive: Grab in the air with empty paws. Forward on its belly, DIVE.boost faster (at most DIVE.maxSpeed) with a
// little hop; it catches any package or piece it touches. Onto something it becomes a belly slide; into the river, a
// clean dive.
import { forwardOf } from '../../core/frames.ts';
import { DIVE, JUMP } from '../../rules/bear.ts';
import type { StateModule } from '../state.ts';

export const dive: StateModule = {
  enter(b) {
    const f = forwardOf(b.body.yaw);
    const along = b.rel.x * f.x + b.rel.z * f.z;
    const speed = Math.min(DIVE.maxSpeed, Math.max(0, along) + DIVE.boost);
    b.rel.x = f.x * speed;
    b.rel.z = f.z * speed;
    b.rel.y = DIVE.hop;
    b.jumpHeld = false;
    b.events.push({ type: 'dove' });
  },
  tick(b) {
    b.wantX = b.wantZ = 0;
    b.fly(DIVE.gravity, JUMP.maxFall, false);
    if (!b.item) {
      const near = b.grabbables(true).find((g) => g.inReach);
      if (near) b.pickUp(near, 'caught');
    }
  },
};
