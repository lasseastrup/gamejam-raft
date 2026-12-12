// What rock does to the raft (docs/GAME-DESIGN.md §4 and §10; the numbers are DAMAGE in rules/raft.ts). After each
// physics step it reads every contact the raft's colliders have with rock or the banks. A knock costs the cell that
// took it HP by the speed at which that point of the raft was closing on the rock before the step. A raft held against
// rock harder than its lashings take, as when the current pins it on a boulder, strains them: the cells pressed share
// the wear by how hard each is pressed, for as long as it lasts, so a pin wears the raft down however its load
// spreads. A raft the current keeps bouncing on the rock it is pinned against is pinned all the same: gaps shorter
// than `settle` do not end the contact. Bumping into something afloat (driftwood, a piece broken off) costs nothing, but a raft held against one,
// as when driftwood caught on a boulder lies between them, strains just as it would on the rock itself. A knock taken
// on a bumper costs its cell only a share of the HP (DAMAGE.bumper); the caller gives the rest to the tyre.
import { DT, ticksFor } from '../core/time.ts';
import type { Collider, ContactManifold, RigidBody, World } from '../physics/rapier.ts';
import { DAMAGE } from '../rules/raft.ts';
import { AFLOAT_GROUP, LOOSE_GROUP } from './raft.ts';

/** HP a knock at `speed` m/s takes off a cell. */
export function impactDamage(speed: number): number {
  const over = speed - DAMAGE.knockSpeed;
  return over > 0 ? DAMAGE.impact * over * over : 0;
}

/** A body's motion before a step: its centre of mass, and how it moves there and turns. */
export interface Motion {
  cx: number;
  cy: number;
  cz: number;
  vx: number;
  vy: number;
  vz: number;
  wx: number;
  wy: number;
  wz: number;
}

export function emptyMotion(): Motion {
  return { cx: 0, cy: 0, cz: 0, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 };
}

/** Reads `body`'s motion into `out`. */
export function motionOf(body: RigidBody, out: Motion): Motion {
  const c = body.worldCom(), v = body.linvel(), w = body.angvel();
  out.cx = c.x;
  out.cy = c.y;
  out.cz = c.z;
  out.vx = v.x;
  out.vy = v.y;
  out.vz = v.z;
  out.wx = w.x;
  out.wy = w.y;
  out.wz = w.z;
  return out;
}

/** A collider of the raft and the slot whose cell takes what happens to it. */
export interface SlotCollider {
  collider: Collider;
  slot: number;
  /** The share of a knock on this collider that its cell takes (a bumper's tyre takes the rest); 1 if not given. */
  share?: number;
}

/**
 * A knock one cell took this tick: how fast it closed on the rock (m/s), the HP the cell lost to that, and, when the
 * hardest contact was on a collider that shares knocks (a bumper), which one (its index in the list read) and the HP
 * it took instead.
 */
export interface Knock {
  slot: number;
  speed: number;
  damage: number;
  contact: number;
  absorbed: number;
}

const normal = { x: 0, y: 0, z: 0 };
const point = { x: 0, y: 0, z: 0 };
const SETTLE = ticksFor(DAMAGE.settle);

/**
 * Wears a raft's cells down, slot by slot. For each it remembers the knock speed already charged while it stays in
 * contact (the solver can take two steps over one knock, which must count once, at its hardest) and how long it has
 * been clear of the rock.
 */
export class Wear {
  charged: Float64Array;
  apart: Int32Array;
  /**
   * Per slot: ticks since it came against rock, through gaps shorter than `settle`; only a cell pressed that long is
   * strained.
   */
  touching: Int32Array;
  private closing: Float64Array;
  private pressed: Float64Array;
  /** Per slot: the force from things afloat pressing on it this step (N); it only ever strains. */
  private pushed: Float64Array;
  private touched: Uint8Array;
  /** Per slot this step: the share of the knock its cell takes, and the contact it came by (see Knock). */
  private share: Float64Array;
  private via: Int32Array;
  // The collider being read and the motion it had, for the callbacks below (made once, not per tick).
  private world: World | null = null;
  private collider: Collider | null = null;
  private slot = 0;
  private contact = 0;
  private soften = 1;
  private before: Motion = emptyMotion();

  constructor(slots: number) {
    this.charged = new Float64Array(slots);
    this.apart = new Int32Array(slots).fill(SETTLE);
    this.touching = new Int32Array(slots);
    this.closing = new Float64Array(slots);
    this.pressed = new Float64Array(slots);
    this.pushed = new Float64Array(slots);
    this.touched = new Uint8Array(slots);
    this.share = new Float64Array(slots);
    this.via = new Int32Array(slots);
  }

  /**
   * The raft's grid grew (raft/raft.ts): `map` gives each old slot's new slot (or -1), and the grid has `slots` now.
   * What each cell remembers moves with it; a new slot starts clear of the rock.
   */
  regrid(map: ArrayLike<number>, slots: number): void {
    const charged = new Float64Array(slots);
    const apart = new Int32Array(slots).fill(SETTLE);
    const touching = new Int32Array(slots);
    for (let s = 0; s < map.length; s++) {
      const t = map[s];
      if (t < 0) continue;
      charged[t] = this.charged[s];
      apart[t] = this.apart[s];
      touching[t] = this.touching[s];
    }
    this.charged = charged;
    this.apart = apart;
    this.touching = touching;
    this.closing = new Float64Array(slots);
    this.pressed = new Float64Array(slots);
    this.pushed = new Float64Array(slots);
    this.touched = new Uint8Array(slots);
    this.share = new Float64Array(slots);
    this.via = new Int32Array(slots);
  }

  /**
   * Reads the contacts of the step just taken, takes the damage off `hp` (per slot) and adds each cell's knock to
   * `knocks`. `before` is the raft's motion before that step.
   */
  read(world: World, colliders: readonly SlotCollider[], before: Motion, hp: Float64Array, knocks: Knock[]): void {
    this.closing.fill(0);
    this.pressed.fill(0);
    this.pushed.fill(0);
    this.touched.fill(0);
    this.world = world;
    this.before = before;
    for (let k = 0; k < colliders.length; k++) {
      const c = colliders[k];
      this.collider = c.collider;
      this.slot = c.slot;
      this.contact = k;
      this.soften = c.share ?? 1;
      world.contactPairsWith(c.collider, this.visit);
    }
    this.world = this.collider = null;
    let held = 0;
    for (let s = 0; s < hp.length; s++) {
      if (!this.touched[s]) {
        if (this.apart[s] < SETTLE) {
          if (++this.apart[s] >= SETTLE) this.charged[s] = this.touching[s] = 0;
          else if (this.touching[s] < SETTLE) this.touching[s]++;
        }
        continue;
      }
      this.apart[s] = 0;
      if (this.touching[s] < SETTLE) this.touching[s]++;
      const v = this.closing[s];
      if (v > this.charged[s]) {
        const knock = impactDamage(v) - impactDamage(this.charged[s]);
        this.charged[s] = v;
        if (knock > 0) {
          // Taken on a bumper, the cell loses only its share; the tyre takes the rest.
          const share = this.share[s];
          const damage = share === 1 ? knock : knock * share;
          hp[s] -= damage;
          knocks.push({ slot: s, speed: v, damage, contact: share === 1 ? -1 : this.via[s], absorbed: knock - damage });
        }
      }
      // Strain is a steady press, so neither a knock (whose step's impulses read as an enormous force) nor the
      // first moments after one count toward it.
      const steady = this.touching[s] >= SETTLE;
      this.pressed[s] = (steady && v <= DAMAGE.knockSpeed ? this.pressed[s] : 0) + (steady ? this.pushed[s] : 0);
      held += this.pressed[s];
    }
    const over = held - DAMAGE.strainForce;
    if (over <= 0) return;
    const wear = DAMAGE.strainRate * (over / 1000) * DT;
    for (let s = 0; s < hp.length; s++) {
      if (this.touched[s] && this.pressed[s] > 0) hp[s] -= wear * (this.pressed[s] / held);
    }
  }

  /**
   * One collider the raft's collider may touch: rock and banks (no body, or a fixed one), or something afloat. Cargo
   * on the deck is neither: it is the raft's load, which the water holds up.
   */
  private readonly visit = (other: Collider): void => {
    const parent = other.parent();
    if (!parent || parent.isFixed()) this.world!.contactPair(this.collider!, other, this.manifold);
    else if ((other.collisionGroups() >>> 16) & (AFLOAT_GROUP | LOOSE_GROUP)) this.world!.contactPair(this.collider!, other, this.push);
  };

  /** One contact manifold with something afloat: only how hard it pressed on the cell over the step. */
  private readonly push = (m: ContactManifold): void => {
    let impulse = 0;
    for (let k = 0; k < m.numContacts(); k++) impulse += m.contactImpulse(k);
    if (!(impulse > 0)) return;
    this.touched[this.slot] = 1;
    this.pushed[this.slot] += impulse / DT;
  };

  /**
   * One contact manifold: what pressed on the cell in the step (the impulses over the step's length), and how fast
   * the raft's points in contact were closing on the rock before it, along the normal out of the raft.
   */
  private readonly manifold = (m: ContactManifold, flipped: boolean): void => {
    let impulse = 0;
    for (let k = 0; k < m.numContacts(); k++) impulse += m.contactImpulse(k);
    if (!(impulse > 0)) return;
    const s = this.slot;
    this.touched[s] = 1;
    this.pressed[s] += impulse / DT;
    m.normal(normal);
    // The normal points out of the manifold's first shape; flipped, that is the rock.
    const sign = flipped ? -1 : 1;
    const b = this.before;
    for (let k = 0; k < m.numSolverContacts(); k++) {
      if (!m.solverContactPoint(k, point)) continue;
      const rx = point.x - b.cx, ry = point.y - b.cy, rz = point.z - b.cz;
      const vx = b.vx + b.wy * rz - b.wz * ry;
      const vy = b.vy + b.wz * rx - b.wx * rz;
      const vz = b.vz + b.wx * ry - b.wy * rx;
      const closing = sign * (vx * normal.x + vy * normal.y + vz * normal.z);
      if (closing > this.closing[s]) {
        this.closing[s] = closing;
        this.share[s] = this.soften;
        this.via[s] = this.contact;
      }
    }
  };
}
