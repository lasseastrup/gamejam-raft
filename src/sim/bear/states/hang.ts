// Hanging from an edge it caught falling: its paws on the edge, its root HANG below and behind it (the clip's own
// offset, bear/climbs.ts). The stick shimmies it along the edge as far as the edge goes; Jump climbs up, Crouch lets
// go. It hangs from whatever the edge belongs to, so a raft carries it along.
import { rightOf } from '../../core/frames.ts';
import { DT } from '../../core/time.ts';
import { EDGE } from '../../rules/bear.ts';
import { BearBody } from '../body.ts';
import { edgeBeside, ledgeAt, ledgeWorld } from '../ledges.ts';
import type { StateModule } from '../state.ts';

const at = { x: 0, y: 0, z: 0 };
const v = { x: 0, y: 0, z: 0 };

export const hang: StateModule = {
  enter(b, _c, from) {
    const e = b.edge!;
    // Catching it, what the bear brought goes into what the edge belongs to.
    const own = b.velocity({ x: 0, y: 0, z: 0 });
    b.body.ride(e.body);
    ledgeWorld(e, at);
    if (b.body.frame) BearBody.pointVelocity(b.body.frame, at, v);
    else v.x = v.y = v.z = 0;
    b.hangAt();
    b.press(v.x - own.x, v.y - own.y, v.z - own.z, at);
    b.rel.x = b.rel.y = b.rel.z = 0;
    b.base.x = v.x;
    b.base.y = v.y;
    b.base.z = v.z;
    b.grounded = false;
    if (from !== 'hang') b.events.push({ type: 'grabbedEdge' });
  },
  tick(b, c) {
    const e = b.edge;
    if (!e || (e.body && !b.body.frame)) {
      b.facts.lostEdge = true;
      return;
    }
    const { yaw } = ledgeWorld(e, at);
    const r = rightOf(yaw);
    const side = c.stickX * r.x + c.stickZ * r.z;
    b.wantX = b.wantZ = 0;
    b.rel.x = b.rel.z = 0;
    if (Math.abs(side) > 0.3) {
      const step = Math.sign(side) * EDGE.shimmySpeed * Math.min(1, Math.abs(side)) * DT;
      const next = edgeBeside(b.body, at, yaw, step);
      if (next) {
        b.edge = ledgeAt(e.body, next.x, next.y, next.z, next.yaw);
        b.rel.x = (r.x * step) / DT;
        b.rel.z = (r.z * step) / DT;
      }
    }
    b.hangAt();
  },
};
