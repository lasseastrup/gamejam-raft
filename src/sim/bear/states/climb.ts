// Climbing onto an edge, from the water or from a hang: the root follows the climb clip's baked path exactly, over
// exactly its duration (bear/climbs.ts), scaled to the edge's real height and eased in from where the bear started.
// Afterwards it steps EDGE.stepIn further in, clear of the edge (transitions.ts).
import { forwardOf } from '../../core/frames.ts';
import { EDGE } from '../../rules/bear.ts';
import { CLIMB, rootAt } from '../climbs.ts';
import { ease } from '../moves.ts';
import type { Bear } from '../bear.ts';
import type { StateModule } from '../state.ts';

const root = { forward: 0, up: 0 };

/** Puts the bear where the climb has it `t` s in. */
function place(b: Bear, t: number): void {
  const k = b.climb!, e = b.edge!;
  const clip = CLIMB[k.clip];
  const f = forwardOf(e.yaw);
  const scale = k.rise / clip.edge.up;
  // Where the clip's root would have started for this edge, and how far from there the bear really started.
  const ox = e.x - f.x * clip.edge.forward, oy = e.y - k.rise, oz = e.z - f.z * clip.edge.forward;
  const off = 1 - ease(t / EDGE.climbBlend);
  rootAt(clip, t, root);
  b.body.setLocal(
    ox + f.x * root.forward + (k.sx - ox) * off,
    oy + root.up * scale + (k.sy - oy) * off,
    oz + f.z * root.forward + (k.sz - oz) * off,
    e.yaw,
  );
}

export const climb: StateModule = {
  enter(b) {
    const k = b.climb!;
    b.phase = k.clip === 'Climb_Low' ? 'low' : 'high';
    b.rel.x = b.rel.y = b.rel.z = 0;
    b.grounded = false;
    b.wantX = b.wantZ = 0;
    place(b, 0);
  },
  tick(b) {
    place(b, Math.min(b.stateTime, CLIMB[b.climb!.clip].duration));
  },
  exit(b) {
    if (b.climb && b.edge) place(b, CLIMB[b.climb.clip].duration);
    b.events.push({ type: 'climbed' });
    b.climb = null;
  },
};
