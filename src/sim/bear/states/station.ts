// At a station (the tiller): it steps to the station's point in its body's frame over TILLER.stepTime s, turns to
// the station's facing, and stays; the stick works the station (sim.ts hands it to the oar) until Use or Jump lets go.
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
    b.station = { usable: u, fx: b.body.local.x, fy: b.body.local.y, fz: b.body.local.z };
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
  },
  exit(b) {
    if (b.station) b.events.push({ type: 'steppedOffStation', station: b.station.usable.name });
    b.station = null;
  },
};
