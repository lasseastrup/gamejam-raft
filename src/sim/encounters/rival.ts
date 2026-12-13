// The rival courier (docs/GAME-DESIGN.md §7): a bear on its own small raft racing the run to each landing. It is
// scripted and kinematic: it follows a plausible line down the river (river/lines.ts) at a pace from the water's speed
// and its seed, waits a while at each landing's trading post, and meets nothing, so it can never push the raft or
// be pushed. Whoever reaches a landing first wins that leg: the rival's leaves the trading post's board a contract
// short; the raft's earns a bonus there. Numbers in rules/encounters.ts (RIVAL).
import { hypot, wrapAngle } from '../core/dmath.ts';
import type { EventLog } from '../core/events.ts';
import { yawOf } from '../core/frames.ts';
import type { Hasher } from '../core/hash.ts';
import { DT } from '../core/time.ts';
import type { Section } from '../post/map.ts';
import { RIVAL } from '../rules/encounters.ts';
import { GRAVITY } from '../rules/world.ts';
import { type Dock, emptySample, type RiverField } from '../river/field.ts';
import { findLine, type Line, lineAt } from '../river/lines.ts';
import type { RivalPlan } from './place.ts';

export type RivalState = 'ready' | 'racing' | 'stopped' | 'done';
const STATES: readonly RivalState[] = ['ready', 'racing', 'stopped', 'done'];

/** A leg of the race: to landing `landing` (-1: the harbour), from where along the river it counts, and who won. */
export interface Leg {
  landing: number;
  s: number;
  winner: 'you' | 'rival' | null;
}

const sample = emptySample();

interface Stop {
  /** The landing it waits at (-1: the harbour, where it stays). */
  landing: number;
  s: number;
  d: number;
}

export class Rival {
  readonly plan: RivalPlan;
  state: RivalState;
  s: number;
  d: number;
  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  readonly legs: Leg[] = [];
  private vy = 0;
  private until = 0;
  private readonly stops: Stop[] = [];
  private next = 0;
  private line: Line | null = null;
  private lineTo = -Infinity;
  /** The trading post it waits at before it sets off from a landing; null when it sets off with the raft. */
  private readonly startPost: Dock | null;
  /** What its line keeps off besides the river's own (the trader's raft). */
  private readonly avoid: readonly { s: number; d: number; r: number }[];

  /**
   * `sections` are the run's (post/map.ts); `start` is where the raft starts (m along and across), for a rival setting off
   * with it.
   */
  constructor(plan: RivalPlan, river: RiverField, sections: readonly Section[], start: { s: number; d: number }, avoid: readonly { s: number; d: number; r: number }[]) {
    this.plan = plan;
    this.avoid = avoid;
    const posts = river.docks.filter((k) => k.kind === 'post');
    for (const sec of sections) {
      if (sec.kind === 'landing' && sec.index > plan.from) {
        const post = posts.find((k) => k.s >= sec.s0 && k.s <= sec.s1);
        this.legs.push({ landing: sec.index, s: sec.s0, winner: null });
        if (post) this.stops.push(stopAt(river, post, sec.index));
      }
      if (sec.kind === 'harbour') {
        this.legs.push({ landing: -1, s: sec.s0, winner: null });
        const s = Math.min(river.length - 10, sec.s0 + RIVAL.approach);
        this.stops.push({ landing: -1, s, d: 0 });
      }
    }
    if (plan.from < 0) {
      this.startPost = null;
      this.state = 'ready';
      this.s = start.s;
      const room = river.halfWidth(start.s) - RIVAL.clearance - 1;
      this.d = Math.max(-room, Math.min(room, start.d + (start.d > 0 ? -RIVAL.beside : RIVAL.beside)));
    } else {
      const sec = sections.find((x) => x.kind === 'landing' && x.index === plan.from);
      this.startPost = sec ? posts.find((k) => k.s >= sec.s0 && k.s <= sec.s1) ?? null : null;
      const stop = this.startPost ? stopAt(river, this.startPost, plan.from) : { landing: plan.from, s: sec?.s1 ?? 0, d: 0 };
      this.state = 'stopped';
      this.until = Infinity;
      this.s = stop.s;
      this.d = stop.d;
    }
    this.place(river, true);
    this.yaw = river.heading(this.s);
  }

  /**
   * One tick: `raftS` is where the raft is (m along the river), `launched` whether it has left the post office. Returns
   * the legs the raft has just won (Encounters pays their bonus).
   */
  step(river: RiverField, raftS: number, launched: boolean, tick: number, events: EventLog): Leg[] {
    const won: Leg[] = [];
    for (const leg of this.legs) {
      if (leg.winner === null && raftS >= leg.s && this.state !== 'ready') {
        leg.winner = 'you';
        won.push(leg);
        events.push({ tick, type: 'race', landing: leg.landing, winner: 'you' });
      }
    }
    if (this.state === 'ready') {
      if (!launched) return won;
      this.state = 'racing';
      events.push({ tick, type: 'race', what: 'start' });
    }
    if (this.state === 'stopped') {
      // Setting off from a landing once the raft comes by its trading post; else when its wait is up.
      const go = this.until === Infinity ? this.startPost !== null && raftS >= this.startPost.s - RIVAL.beside * 2 : tick >= this.until;
      if (!go) {
        this.place(river, false);
        return won;
      }
      if (this.until === Infinity) events.push({ tick, type: 'race', what: 'start' });
      this.state = 'racing';
    }
    if (this.state === 'done') {
      this.place(river, false);
      return won;
    }
    river.sample(this.x, this.z, sample);
    const v = hypot(sample.flowX, sample.flowZ) * this.plan.pace + RIVAL.row;
    const ds = v * DT;
    this.s += ds;
    if (!this.line || this.s > this.lineTo - RIVAL.plan / 3) {
      this.line = findLine(river, {
        from: this.s, d: this.d, to: Math.min(river.length, this.s + RIVAL.plan), clearance: RIVAL.clearance, maxSlope: RIVAL.maxSlope, avoid: this.avoid,
      });
      this.lineTo = this.s + RIVAL.plan;
    }
    let want = lineAt(this.line, this.s + 4);
    const stop = this.stops[this.next];
    if (stop && this.s > stop.s - RIVAL.approach) {
      const k = Math.min(1, (this.s - (stop.s - RIVAL.approach)) / RIVAL.approach);
      want += (stop.d - want) * k;
    }
    const most = RIVAL.maxSlope * ds * 2;
    this.d += Math.max(-most, Math.min(most, want - this.d));
    // Judged where it is now, before it stops.
    for (const leg of this.legs) {
      if (leg.winner === null && this.s >= leg.s) {
        leg.winner = 'rival';
        events.push({ tick, type: 'race', landing: leg.landing, winner: 'rival' });
      }
    }
    if (stop && this.s >= stop.s) {
      this.s = stop.s;
      this.next++;
      if (stop.landing < 0) this.state = 'done';
      else {
        this.state = 'stopped';
        this.until = tick + Math.round((this.plan.waits[stop.landing] ?? RIVAL.wait[0]) / DT);
      }
      this.line = null;
    }
    this.place(river, false);
    return won;
  }

  /** Who won the leg to landing `landing`, so far. */
  winner(landing: number): 'you' | 'rival' | null {
    return this.legs.find((l) => l.landing === landing)?.winner ?? null;
  }

  hash(h: Hasher): void {
    h.nums([STATES.indexOf(this.state), this.s, this.d, this.x, this.y, this.z, this.yaw, this.vy, this.until === Infinity ? -1 : this.until, this.next, this.lineTo]);
    for (const l of this.legs) h.num(l.winner === null ? 0 : l.winner === 'you' ? 1 : 2);
  }

  /** Its place in the world from s and d: on the surface, dropping as a body falls where the surface does. */
  private place(river: RiverField, first: boolean): void {
    const c = river.centre(this.s);
    const x = c.x - c.tz * this.d, z = c.z + c.tx * this.d;
    river.sample(x, z, sample);
    const moved = hypot(x - this.x, z - this.z);
    if (!first && moved > 1e-4) {
      const err = wrapAngle(yawOf(x - this.x, z - this.z) - this.yaw);
      this.yaw = wrapAngle(this.yaw + Math.max(-1, Math.min(1, err * RIVAL.turn * DT)));
    }
    this.x = x;
    this.z = z;
    if (first || this.y <= sample.surfaceY) {
      this.y = sample.surfaceY;
      this.vy = 0;
      return;
    }
    this.vy -= GRAVITY * DT;
    this.y += this.vy * DT;
    if (this.y <= sample.surfaceY) {
      this.y = sample.surfaceY;
      this.vy = 0;
    }
  }
}

/** Where it ties up at a trading post: just below its jetty, near its bank. */
function stopAt(river: RiverField, post: Dock, landing: number): Stop {
  const s = post.s + post.length / 2 + RIVAL.stopBelow;
  return { landing, s, d: post.side * (river.halfWidth(s) - RIVAL.stopOut) };
}
