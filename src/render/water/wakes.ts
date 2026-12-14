// What pushes the wake simulation (ripples.ts), read from the sim's snapshots: the raft's edges where they move
// through the water and as the raft heaves, the oar's blade, loose pieces, packages and crates afloat or falling in,
// otters swimming, and the boulders the river runs past. Speeds are relative to the water, so a raft drifting with the current leaves no wake
// and one rowed across it or pinned on a rock leaves a big one.
import { Quaternion, Vector3 } from 'three';
import { DT } from '../../sim/core/time.ts';
import { emptySample, type RiverField } from '../../sim/river/field.ts';
import { CELL } from '../../sim/rules/raft.ts';
import type { Snapshot } from '../../sim/sim.ts';
import type { RippleSource } from './ripples.ts';
import { RIPPLE_SIZE } from './ripples.ts';

/** m of height pushed per second, per m/s an edge moves into the water. */
const EDGE_PUSH = 0.16;
/** The same for the raft rising and sinking. */
const HEAVE_PUSH = 0.35;
/** m between the points along the raft's edges that push. */
const EDGE_SPACING = 0.8;
/**
 * The white an edge or the oar churns into the water: per second, per m/s past a threshold of speed through the
 * water. Gentle on purpose: a raft rowed or swept hard leaves a lacy trail that fades, and the ripple simulation caps
 * what its sources make (ripples.ts), so even an oar swept back and forth in one place never piles up a white lump.
 */
const EDGE_FOAM = { from: 0.9, rate: 0.25, radius: 0.35, heaveFrom: 0.3, heave: 0.35 };
const BLADE_FOAM = { from: 1, rate: 0.3, radius: 0.3 };
const HALF_CELL = CELL.size / 2;

type Body = { p: [number, number, number]; q: [number, number, number, number] };

export class Wakes {
  private readonly list: RippleSource[] = [];
  private used = 0;
  private readonly sample = emptySample();
  private readonly qa = new Quaternion();
  private readonly qb = new Quaternion();
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly lastBlade = new Vector3();
  private hasBlade = false;
  private readonly oa: Body = { p: [0, 0, 0], q: [0, 0, 0, 1] };
  private readonly ob: Body = { p: [0, 0, 0], q: [0, 0, 0, 1] };

  /** A source from the pool, its foam laid as far as it pushes unless the caller narrows it. */
  private next(): RippleSource {
    if (this.used === this.list.length) this.list.push({ x: 0, z: 0, radius: 1, rate: 0, foam: 0, foamRadius: 0 });
    const src = this.list[this.used++];
    src.foamRadius = 0;
    return src;
  }

  /**
   * The sources for the frame `alpha` of the way from `prev` to `next`, around (cx, cz). `blade` is the oar blade's
   * place in the world, or null; `dt` the frame's seconds (for the blade's speed).
   */
  collect(river: RiverField, prev: Snapshot, next: Snapshot, alpha: number, cx: number, cz: number,
    blade: Vector3 | null, dt: number): RippleSource[] {
    this.used = 0;
    const s = this.sample;
    const reach = RIPPLE_SIZE / 2 - 2;
    const near = (x: number, z: number) => Math.abs(x - cx) < reach && Math.abs(z - cz) < reach;

    // The raft's outline: the box round its cells, walked edge by edge, each point pushing along its outward normal.
    const cells = next.raft.cells;
    if (cells.length) {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const c of cells) {
        x0 = Math.min(x0, c.x - HALF_CELL); x1 = Math.max(x1, c.x + HALF_CELL);
        z0 = Math.min(z0, c.z - HALF_CELL); z1 = Math.max(z1, c.z + HALF_CELL);
      }
      const edges: [number, number, number, number, number, number][] = [
        [x0, z0, x1, z0, 0, -1], [x1, z0, x1, z1, 1, 0], [x1, z1, x0, z1, 0, 1], [x0, z1, x0, z0, -1, 0],
      ];
      for (const [ax, az, bx, bz, nx, nz] of edges) {
        const len = Math.hypot(bx - ax, bz - az);
        const n = Math.max(1, Math.round(len / EDGE_SPACING));
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) / n;
          this.edgePoint(river, prev.raft, next.raft, alpha, ax + (bx - ax) * t, az + (bz - az) * t, nx, nz, near);
        }
      }
    }

    // Loose pieces adrift: each a small hull, pushing as it moves through the water and bobs.
    for (const piece of next.loose) {
      const before = prev.loose.find((l) => l.id === piece.id) ?? piece;
      this.body(river, before, piece, alpha, 0.5 + 0.35 * Math.sqrt(piece.cells.length), near, 0);
    }

    // Packages that touch the water: a splash as they fall in, a ripple as they float.
    for (const pkg of next.cargo) {
      const before = prev.cargo.find((c) => c.id === pkg.id) ?? pkg;
      river.sample(pkg.p[0], pkg.p[2], s, s.segment);
      if (!s.inChannel || pkg.p[1] - pkg.size[1] * 0.5 > s.surfaceY + 0.05) continue;
      this.body(river, before, pkg, alpha, Math.max(pkg.size[0], pkg.size[2]) * 0.8, near, pkg.size[1]);
    }

    // Treasure crates adrift, and otters swimming (sim/encounters): small bodies in the water.
    for (const crate of next.encounters.crates) {
      const before = prev.encounters.crates.find((c) => c.id === crate.id) ?? crate;
      this.body(river, before, crate, alpha, 0.6, near, 0.5);
    }
    for (const otter of next.encounters.otters) {
      if (otter.pose !== 'swim' && otter.pose !== 'dive') continue;
      const before = prev.encounters.otters.find((o) => o.id === otter.id) ?? otter;
      this.body(river, bodyOf(before, this.oa), bodyOf(otter, this.ob), alpha, 0.35, near, 0.1);
    }

    // The oar's blade: it stirs where it moves through the water. Its speed is over the frame's game time, so a frame
    // after a jump (`dt` 0: a paused game stepped, a tool's leap) stirs nothing rather than a stroke of many metres.
    if (blade) {
      river.sample(blade.x, blade.z, s, s.segment);
      if (this.hasBlade && dt > 0 && s.inChannel && blade.y < s.surfaceY + 0.15 && near(blade.x, blade.z)) {
        const vx = (blade.x - this.lastBlade.x) / dt - s.flowX, vz = (blade.z - this.lastBlade.z) / dt - s.flowZ;
        const speed = Math.hypot(vx, vz);
        if (speed > 0.15) {
          // Water piles up in front of the blade and hollows behind it, where a hard stroke churns a little white in:
          // laid frame after frame as the blade moves, a thin swirl along the stroke.
          const ux = vx / speed, uz = vz / speed;
          const ahead = this.next();
          Object.assign(ahead, { x: blade.x + ux * 0.25, z: blade.z + uz * 0.25, radius: 0.45, rate: 0.5 * speed, foam: 0 });
          const behind = this.next();
          Object.assign(behind, { x: blade.x - ux * 0.25, z: blade.z - uz * 0.25, radius: 0.45, rate: -0.5 * speed, foam: 0 });
          const churn = Math.max(0, speed - BLADE_FOAM.from) * BLADE_FOAM.rate;
          if (churn > 0) {
            const swirl = this.next();
            Object.assign(swirl, { x: blade.x - ux * 0.35, z: blade.z - uz * 0.35, radius: BLADE_FOAM.radius, rate: 0, foam: churn });
          }
        }
      }
      this.lastBlade.copy(blade);
      this.hasBlade = true;
    } else {
      this.hasBlade = false;
    }

    // Boulders in the flow: a mound on the upstream face and a hollow behind, which the current draws out into a V.
    for (const rock of river.boulders) {
      if (!near(rock.x, rock.z)) continue;
      // The flow a little upstream of the rock: at the rock itself the field is still.
      const c = river.centre(rock.s);
      river.sample(rock.x - c.tx * (rock.r + 1.5), rock.z - c.tz * (rock.r + 1.5), s, s.segment);
      const fx = s.flowX, fz = s.flowZ;
      const speed = Math.hypot(fx, fz);
      if (speed < 0.4) continue;
      const ux = fx / speed, uz = fz / speed;
      const push = 0.05 * speed * speed;
      const up = this.next();
      Object.assign(up, { x: rock.x - ux * rock.r * 0.95, z: rock.z - uz * rock.r * 0.95, radius: rock.r * 0.7, rate: push, foam: Math.max(0, speed - 1.6) * 0.5 });
      const down = this.next();
      Object.assign(down, { x: rock.x + ux * rock.r * 1.1, z: rock.z + uz * rock.r * 1.1, radius: rock.r * 0.8, rate: -push * 0.8, foam: Math.max(0, speed - 2.2) * 0.3 });
    }
    return this.list.slice(0, this.used);
  }

  /** One point on a raft edge, (lx, lz) in the raft's frame with outward normal (nx, nz). */
  private edgePoint(river: RiverField, pa: Body, pb: Body, alpha: number, lx: number, lz: number, nx: number, nz: number,
    near: (x: number, z: number) => boolean): void {
    this.qa.fromArray(pa.q);
    this.qb.fromArray(pb.q);
    this.a.set(lx, 0, lz).applyQuaternion(this.qa).add(this.v3(pa.p));
    this.b.set(lx, 0, lz).applyQuaternion(this.qb).add(this.v3b(pb.p));
    const x = this.a.x + (this.b.x - this.a.x) * alpha, z = this.a.z + (this.b.z - this.a.z) * alpha;
    if (!near(x, z)) return;
    const s = this.sample;
    river.sample(x, z, s, s.segment);
    if (!s.inChannel) return;
    const vx = (this.b.x - this.a.x) / DT - s.flowX, vz = (this.b.z - this.a.z) / DT - s.flowZ;
    const vy = (this.b.y - this.a.y) / DT;
    // The normal turned into the world.
    const n = this.a.set(nx, 0, nz).applyQuaternion(this.qb);
    const vn = vx * n.x + vz * n.z;
    const src = this.next();
    src.x = x + n.x * 0.15;
    src.z = z + n.z * 0.15;
    src.radius = 0.9;
    src.rate = EDGE_PUSH * vn - HEAVE_PUSH * vy;
    // White where the edge drives into the water (its leading side, not the one drawing away) or the raft drops onto
    // it, laid along the waterline: spread over the whole ripple it pushes, it ringed the raft with a pale band.
    src.foam = Math.max(0, vn - EDGE_FOAM.from) * EDGE_FOAM.rate + Math.max(0, -vy - EDGE_FOAM.heaveFrom) * EDGE_FOAM.heave;
    src.foamRadius = EDGE_FOAM.radius;
  }

  /** A small floating body: its whole footprint pushes by its speed through the water and its bobbing. */
  private body(river: RiverField, pa: Body, pb: Body, alpha: number, radius: number, near: (x: number, z: number) => boolean,
    height: number): void {
    const x = pa.p[0] + (pb.p[0] - pa.p[0]) * alpha, z = pa.p[2] + (pb.p[2] - pa.p[2]) * alpha;
    if (!near(x, z)) return;
    const s = this.sample;
    river.sample(x, z, s, s.segment);
    if (!s.inChannel) return;
    const vx = (pb.p[0] - pa.p[0]) / DT - s.flowX, vz = (pb.p[2] - pa.p[2]) / DT - s.flowZ;
    const vy = (pb.p[1] - pa.p[1]) / DT;
    const speed = Math.hypot(vx, vz);
    const src = this.next();
    src.x = x;
    src.z = z;
    src.radius = radius;
    // Falling in throws water out in a ring; moving through it pushes a little ahead.
    src.rate = -HEAVE_PUSH * vy * (1 + height) + 0.04 * speed;
    src.foam = Math.max(0, -vy - 0.8) * 1.5 + Math.max(0, speed - 0.8) * 0.3;
  }

  private v3(p: [number, number, number]): Vector3 {
    return tmpA.set(p[0], p[1], p[2]);
  }

  private v3b(p: [number, number, number]): Vector3 {
    return tmpB.set(p[0], p[1], p[2]);
  }
}

const tmpA = new Vector3();
const tmpB = new Vector3();

/** An otter as a small body: where it is (it has no turn of its own to speak of). */
function bodyOf(o: { x: number; y: number; z: number }, out: Body): Body {
  out.p[0] = o.x;
  out.p[1] = o.y;
  out.p[2] = o.z;
  return out;
}
