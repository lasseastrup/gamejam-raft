// Swimming, in water deeper than SWIM.deep: the river carries it, and the stick swims it at SWIM.speed relative to
// the water, reaching it in about a second. It floats with its feet SWIM.float under the surface, bobbing back there
// like a spring. Near an edge Jump climbs out; with the bed close under its feet it stands and wades.
import { DT } from '../../core/time.ts';
import { BEAR, SWIM } from '../../rules/bear.ts';
import { steer } from '../moves.ts';
import type { StateModule } from '../state.ts';
import { isDeep } from '../water.ts';

const moved = { x: 0, y: 0, z: 0 };

export const swim: StateModule = {
  enter(b) {
    b.grounded = false;
    b.jumpHeld = false;
    b.lookForEdge();
  },
  tick(b, c) {
    const body = b.body, feet = body.feet;
    const w = b.water.read(feet.x, feet.z);
    b.wet = w;
    b.base.x = w.flowX;
    b.base.y = 0;
    b.base.z = w.flowZ;
    // Faster than it swims (it dived in), the water slows it hard.
    const s = Math.sqrt(b.rel.x * b.rel.x + b.rel.z * b.rel.z);
    if (s > SWIM.speed) {
      const k = Math.max(SWIM.speed, s - SWIM.drag * DT) / s;
      b.rel.x *= k;
      b.rel.z *= k;
    }
    b.wantX = c.stickX * SWIM.speed;
    b.wantZ = c.stickZ * SWIM.speed;
    steer(b.rel, { x: b.wantX, z: b.wantZ }, SWIM.acceleration, SWIM.acceleration, SWIM.glide, 2 * SWIM.acceleration);
    // Back to its floating depth, as a critically damped spring.
    const target = w.surface - SWIM.float, om = SWIM.bob;
    b.rel.y += (om * om * (target - feet.y) - 2 * om * b.rel.y) * DT;
    const dx = (b.base.x + b.rel.x) * DT, dz = (b.base.z + b.rel.z) * DT;
    body.depenetrate();
    body.move(dx, b.rel.y * DT, dz, false, moved);
    if (Math.abs(moved.x - dx) > 1e-4 || Math.abs(moved.z - dz) > 1e-4) {
      b.rel.x = moved.x / DT - b.base.x;
      b.rel.z = moved.z / DT - b.base.z;
    }
    b.faceMotion(BEAR.turnRate / 2);
    b.lookForEdge();
    const here = b.water.read(feet.x, feet.z);
    b.wet = here;
    if (!isDeep(here.depth, true) && here.bed >= feet.y - 0.3) b.facts.shallow = true;
  },
};
