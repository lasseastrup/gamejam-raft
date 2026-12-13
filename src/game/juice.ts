// The page's beats (docs/LOOK.md §6): a hold on a big hit (the hit-stop), a slow beat while a throw drops into a
// basket, and the knocks and catches the rumble answers (src/game/haptics.ts). They read the sim's events and
// snapshots after each tick and bend only the page's clock (src/game/loop.ts): the sim steps the same ticks with the
// same inputs whatever they do, so a run's hash and its replay are the same with them on or off.
import { hitTrauma } from '../render/camera.ts';
import type { SimEvent } from '../sim/core/events.ts';
import { DT, ticksFor } from '../sim/core/time.ts';
import { DELIVERY } from '../sim/rules/post.ts';
import { GRAVITY } from '../sim/rules/world.ts';
import type { Outcome, Sim, Snapshot } from '../sim/sim.ts';
import type { Loop } from './loop.ts';

/**
 * The beats' sizes, the page's own (they change nothing the sim does). A hit at least `holdFrom` big (0 to 1, as the
 * camera's shake feels it: 0.3 is about 1.8 m/s) holds the picture from `holdLeast` s, growing to `holdMost` s for the
 * biggest; a cell breaking off holds `holdBreak` s. The slow beat runs game time at `slow` of real time from `ahead` s
 * of game time before a throw drops into a basket to `after` s past the catch (about half a second of real time),
 * `most` s of game time at the very most; a throw counts as going in when its arc comes down within `margin` m of the
 * basket's rim.
 */
export const BEATS = {
  holdFrom: 0.3, holdLeast: 0.06, holdMost: 0.12, holdBreak: 0.12,
  slow: 0.4, ahead: 0.14, after: 0.08, most: 0.6, margin: 0.15,
  /** s of game time a throw is followed before it is given up on. */
  flight: 3,
} as const;

/** What the page felt, for the rumble: a hit's size 0 to 1, a cell breaking off, a basket catch, the raft lost. */
/** What the page feels: Juice's beats in the run, and the end card's postmark striking (app.ts). */
export type Beat = { kind: 'hit'; size: number } | { kind: 'break' } | { kind: 'basket' } | { kind: 'sunk' } | { kind: 'postmark' };

/** The outcomes that lose the raft: the rumble's long one (src/audio/music.ts gives the same ones its falling sting). */
export const SINKINGS: readonly Outcome[] = ['sunk', 'capsized', 'wrecked'];

export class Juice {
  /** The hit-stop is on (Settings' "Screen shake and hit-stop", unless the system asks for reduced motion). */
  motion = true;
  /** Every beat felt, for the rumble (src/game/haptics.ts). */
  onBeat: ((beat: Beat) => void) | null = null;
  /** Holds and slow beats asked, since the run began (the tests read them). */
  holds = 0;
  slows = 0;
  private readonly loop: Loop;
  private seen = 0;
  /** The hit last felt, which knocks within a moment of it join (sim.ts takeDamage): it can grow after it held. */
  private lastHit: SimEvent | null = null;
  private lastHeld = false;
  /** The package thrown last and the tick it left the paws. */
  private thrown: { id: number; tick: number } | null = null;
  /** The tick the slow beat ends by (-1: none). */
  private slowTo = -1;

  constructor(loop: Loop) {
    this.loop = loop;
  }

  /** A new run. */
  reset(sim: Sim | null): void {
    this.seen = sim ? sim.events.all.length : 0;
    this.lastHit = null;
    this.lastHeld = false;
    this.thrown = null;
    this.slowTo = -1;
    this.holds = this.slows = 0;
    this.loop.scale = 1;
  }

  /** After each tick, with the snapshots before and after it. */
  tick(sim: Sim, prev: Snapshot, next: Snapshot): void {
    // Only the running clock's ticks bend time: a tool stepping the run, or speeding it, sees it as it is.
    const live = this.loop.running && this.loop.speed === 1;
    const log = sim.events.all;
    if (log.length < this.seen) this.seen = 0;
    for (let i = this.seen; i < log.length; i++) this.felt(log[i], live);
    this.seen = log.length;
    // A hit merges the knocks that follow it closely, so one can grow big enough to hold after it was first felt.
    if (this.lastHit && !this.lastHeld) {
      const size = hitTrauma(this.lastHit);
      if (size >= BEATS.holdFrom) this.hitHold(size, live);
    }
    for (const e of next.bear.events) {
      if (e.type === 'threw' && e.item.kind === 'package') this.thrown = { id: e.item.id, tick: next.tick };
    }
    this.follow(sim, prev, next);
    const slowing = this.slowTo >= 0 && next.tick < this.slowTo;
    if (!slowing) this.slowTo = -1;
    this.loop.scale = slowing && live ? BEATS.slow : 1;
  }

  private felt(e: SimEvent, live: boolean): void {
    if (e.type === 'hit') {
      this.lastHit = e;
      this.lastHeld = false;
      const size = hitTrauma(e);
      if (size >= BEATS.holdFrom) this.hitHold(size, live);
      else this.onBeat?.({ kind: 'hit', size });
    } else if (e.type === 'break') {
      if (live && this.motion) this.loop.hold(BEATS.holdBreak);
      this.holds++;
      this.onBeat?.({ kind: 'break' });
    } else if (e.type === 'delivered') {
      if (e.how !== 'basket') return;
      this.onBeat?.({ kind: 'basket' });
      // The catch: the slow beat lingers a moment past it, and no longer.
      if (this.slowTo >= 0) this.slowTo = Math.min(this.slowTo, e.tick + ticksFor(BEATS.after));
      this.thrown = null;
    } else if (e.type === 'end') {
      if (SINKINGS.includes(e.outcome as Outcome)) this.onBeat?.({ kind: 'sunk' });
      this.slowTo = -1;
    }
  }

  private hitHold(size: number, live: boolean): void {
    this.lastHeld = true;
    const k = (size - BEATS.holdFrom) / (1 - BEATS.holdFrom);
    if (live && this.motion) this.loop.hold(BEATS.holdLeast + (BEATS.holdMost - BEATS.holdLeast) * k);
    this.holds++;
    this.onBeat?.({ kind: 'hit', size });
  }

  /**
   * Follows the package thrown last down its arc: when it is about to come down into a basket, the slow beat starts.
   * Its velocity is the change between two snapshots; the arc ahead is gravity's alone (a package flies a second or
   * two, too short for the air to matter).
   */
  private follow(sim: Sim, prev: Snapshot, next: Snapshot): void {
    const t = this.thrown;
    if (!t || this.slowTo >= 0) return;
    if (next.tick - t.tick > ticksFor(BEATS.flight)) {
      this.thrown = null;
      return;
    }
    // The tick it left the paws has the paws in the snapshot before it: its flight shows from the next.
    if (next.tick <= t.tick) return;
    const a = prev.cargo.find((c) => c.id === t.id), b = next.cargo.find((c) => c.id === t.id);
    if (!a || !b) {
      this.thrown = null;
      return;
    }
    // Only a package going to someone, and only into its own recipient's basket: the throw that pays.
    const contract = next.post.contracts.find((c) => c.pkg === t.id && c.state === 'taken');
    const d = contract ? sim.river.docks[contract.dock] : undefined;
    if (!d) return;
    const vx = (b.p[0] - a.p[0]) / DT, vz = (b.p[2] - a.p[2]) / DT;
    const vy = (b.p[1] - a.p[1]) / DT - (GRAVITY * DT) / 2;
    // When its middle comes down through the basket's rim: the moment the post counts it in.
    const disc = vy * vy + 2 * GRAVITY * (b.p[1] - (d.deckY + DELIVERY.height));
    if (disc < 0) return;
    const time = (vy + Math.sqrt(disc)) / GRAVITY;
    if (time < 0 || time > BEATS.ahead) return;
    const ox = b.p[0] + vx * time - d.basketX, oz = b.p[2] + vz * time - d.basketZ;
    const reach = DELIVERY.radius + BEATS.margin;
    if (ox * ox + oz * oz > reach * reach) return;
    this.slowTo = next.tick + Math.min(ticksFor(time + BEATS.after), ticksFor(BEATS.most));
    this.slows++;
  }
}
