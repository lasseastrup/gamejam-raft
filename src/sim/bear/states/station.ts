// At a station: it steps to the station's point in its body's frame over TILLER.stepTime s, turns to the station's
// facing, and stays. At the tiller the stick works the oar (sim.ts hands it over) until Use or Jump lets go; at a
// station with a job (bear/usables.ts Usable.work) it does the job as it gets there and steps off once it is done
// (transitions.ts).
import { wrapAngle } from '../../core/dmath.ts';
import { TILLER } from '../../rules/raft.ts';
import { ease, turnToward } from '../moves.ts';
import type { StateModule } from '../state.ts';

const p = { x: 0, y: 0, z: 0 };

export const station: StateModule = {
  enter(b) {
    const u = b.target!;
    b.press(-b.rel.x, 0, -b.rel.z);
    b.rel.x = b.rel.y = b.rel.z = 0;
    b.body.ride(u.body());
    b.station = { usable: u, fx: b.body.local.x, fy: b.body.local.y, fz: b.body.local.z, acted: false };
    b.grounded = true;
    b.events.push({ type: 'steppedOnStation', station: u.name });
  },
  tick(b) {
    const s = b.station!;
    s.usable.point(p);
    const k = ease(b.stateTime / TILLER.stepTime);
    const yaw = s.usable.facing === undefined ? b.body.localYaw : turnToward(b.body.localYaw, s.usable.facing);
    b.body.setLocal(s.fx + (p.x - s.fx) * k, s.fy + (p.y - s.fy) * k, s.fz + (p.z - s.fz) * k, wrapAngle(yaw));
    b.base.x = b.gv.x;
    b.base.y = b.gv.y;
    b.base.z = b.gv.z;
    b.wantX = b.wantZ = 0;
    // A job is done the moment it gets there: the sail goes up or down, the anchor over the side or up.
    if (s.usable.work !== undefined && !s.acted && b.stateTime >= TILLER.stepTime - 1e-9) {
      s.acted = true;
      s.usable.act?.();
    }
  },
  exit(b) {
    if (b.station) b.events.push({ type: 'steppedOffStation', station: b.station.usable.name });
    b.station = null;
  },
};
