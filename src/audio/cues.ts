// What the run sounds like (docs/LOOK.md §6): each tick's bear events and sim events, and what the snapshots show
// (footsteps from the bear's stride, creaks from the raft rocking under its load, a splash when it lands from a
// fall), turned into one-shots. It reads the sim after each tick and never writes to it. Ticks that arrive in a
// burst (a tool stepping the sim, a stalled tab catching up) are passed over, so nothing machine-guns.
import type { BearEvent, BearSnapshot } from '../sim/bear/types.ts';
import { DT } from '../sim/core/time.ts';
import type { SimEvent } from '../sim/core/events.ts';
import type { RiverField } from '../sim/river/field.ts';
import type { Outcome, Sim, Snapshot } from '../sim/sim.ts';
import type { AudioEngine, PlayOptions, SoundName } from './engine.ts';
import type { Ear } from './river.ts';

/** More ticks than this in one frame is a burst: their sounds are skipped. */
const BURST = 6;

export class Cues {
  private readonly engine: AudioEngine;
  private prev: Snapshot | null = null;
  private sim: Sim | null = null;
  /**
   * How many of the sim's events have been heard. By count, not by tick: the sim logs some events (a pick on a board,
   * a scripted build) before its tick advances, so they carry the tick already read.
   */
  private heard = 0;
  private burst = 0;
  private stride = 0;
  private stroke = 0;
  private creakDue = 0;
  private strainDue = 0;
  private vy = 0;
  private hp = -1;
  private ear: Ear = { x: 0, z: 0, rightX: 1, rightZ: 0 };
  /** Whether the music plays a sting for a run ending so (music.ts): then the end's jingle keeps quiet. */
  musicStings: (outcome: Outcome) => boolean = () => false;

  constructor(engine: AudioEngine) {
    this.engine = engine;
  }

  /** Each display frame: where the ear is now, and the burst count starts again. */
  frame(ear: Ear): void {
    this.ear = ear;
    this.burst = 0;
  }

  /** After each tick of the sim, with its new snapshot. */
  tick(sim: Sim, snap: Snapshot): void {
    if (sim !== this.sim) {
      this.sim = sim;
      this.prev = null;
      this.heard = sim.events.all.length;
      this.hp = -1;
    }
    const prev = this.prev;
    this.prev = snap;
    const events = sim.events.all.slice(this.heard);
    this.heard = sim.events.all.length;
    if (!prev || !this.engine.audible('effects') || ++this.burst > BURST) return;
    let hit = false;
    for (const e of events) hit = this.simEvent(e, snap, sim.river) || hit;
    for (const e of snap.bear.events) this.bearEvent(e, snap, prev);
    this.footsteps(snap.bear, snap);
    this.raft(prev, snap, hit);
  }

  /** Pan and loudness for something at (x, z): the raft is the middle of the picture. */
  private at(x: number, z: number, options: PlayOptions = {}): PlayOptions {
    const dx = x - this.ear.x, dz = z - this.ear.z;
    const d = Math.hypot(dx, dz);
    const pan = Math.max(-0.8, Math.min(0.8, (dx * this.ear.rightX + dz * this.ear.rightZ) / 12));
    return { ...options, pan, gain: (options.gain ?? 1) / (1 + (d / 30) ** 2) };
  }

  private play(name: SoundName, options: PlayOptions = {}): void {
    this.engine.play(name, options);
  }

  private bearEvent(e: BearEvent, snap: Snapshot, prev: Snapshot): void {
    const b = snap.bear;
    const here = (options: PlayOptions = {}) => this.at(b.x, b.z, options);
    const onRaft = b.groundBody >= 0 && b.groundBody === snap.raft.handle;
    switch (e.type) {
      case 'tookOff':
        if (e.kind === 'jump' || e.kind === 'hop') this.play('jump', here({ gain: e.kind === 'hop' ? 0.45 : 0.7 }));
        else if (e.kind === 'longJump') {
          this.play('jump', here({ gain: 0.7, rate: 0.9 }));
          this.play('whoosh', here({ gain: 0.5 }));
        } else if (e.kind === 'climbOut') this.play('climb', here({ gain: 0.8 }));
        else if (e.kind === 'knocked') this.play('bump', here({ gain: 0.8 }));
        break;
      case 'landed': {
        const v = Math.abs(e.impactVy);
        if (v < 1.2 || b.water) break;
        this.play('land', here({ gain: Math.min(1, 0.25 + v / 8), rate: 1.1 - Math.min(0.25, v / 30) }));
        if (onRaft && v > 3) this.play('creak', here({ gain: Math.min(0.7, v / 10) }));
        break;
      }
      case 'pounded':
        this.play('pound', here({ gain: 1 }));
        if (onRaft) this.play('creak', here({ gain: 0.7, rate: 0.85 }));
        break;
      case 'dove':
        this.play('whoosh', here({ gain: 0.7, rate: 0.85 }));
        break;
      case 'caught':
      case 'pickedUp':
        this.play('grab', here({ gain: 0.8 }));
        break;
      case 'caughtChicken':
        this.play('grab', here({ gain: 0.6, rate: 1.3 }));
        break;
      case 'putDown':
        this.play('place', here({ gain: 0.8 }));
        break;
      case 'threw':
        this.play('whoosh', here({ gain: 0.45 + 0.5 * e.aim, rate: 1.15 - 0.3 * e.aim }));
        break;
      case 'grabbedEdge':
        this.play('grab', here({ gain: 0.5, rate: 0.8 }));
        break;
      case 'climbed':
        this.play('place', here({ gain: 0.5, rate: 0.8 }));
        break;
      case 'splashed': {
        const name = e.speed > 5 ? 'splash.l' : e.speed > 2.4 ? 'splash.m' : 'splash.s';
        this.play(name, here({ gain: Math.min(1, 0.4 + e.speed / 8) }));
        break;
      }
      case 'stumbled':
        this.play('bump', here({ gain: 0.4, rate: 1.2 }));
        break;
      case 'knocked':
        this.play('bump', here({ gain: 0.8 }));
        break;
      case 'steppedOnStation':
        this.play('place', here({ gain: 0.45, rate: 1.3 }));
        break;
      case 'rescued':
        this.play('heron', here({ gain: 0.9 }));
        break;
      default:
        break;
    }
    // The pound's tuck starts in the air: a falling whistle until it lands.
    if (b.state === 'pound' && prev.bear.state !== 'pound') this.play('whistle', here({ gain: 0.35 }));
  }

  private footsteps(b: BearSnapshot, snap: Snapshot): void {
    const speed = Math.hypot(b.vx, b.vz);
    if (b.state === 'swim') {
      this.stroke += DT;
      if (speed > 0.3 && this.stroke > 0.75) {
        this.stroke = 0;
        this.play('splash.s', this.at(b.x, b.z, { gain: 0.22, rate: 1.3, bus: 'effects' }));
      }
      return;
    }
    if (!b.grounded || (b.state !== 'ground' && b.state !== 'teeter') || speed < 0.35) {
      // The first step comes soon after setting off.
      this.stride = Math.min(this.stride, 0.3);
      return;
    }
    this.stride += speed * DT;
    const length = 0.45 + 0.13 * speed;
    if (this.stride < length) return;
    this.stride -= length;
    const wading = b.water !== null && b.water.depth > 0.12;
    const wood = b.groundBody >= 0 || this.onDock(b, snap);
    const name = wading ? 'step.wade' : wood ? 'step.wood' : 'step.ground';
    this.play(name, this.at(b.x, b.z, { gain: Math.min(0.75, 0.3 + speed / 10) * (wading ? 0.7 : 1) }));
  }

  /** On a jetty or the slipway: fixed ground, but timber. */
  private onDock(b: BearSnapshot, snap: Snapshot): boolean {
    const river = this.sim?.river;
    if (snap.slipway) return true;
    if (!river) return false;
    for (const d of river.docks) {
      if (Math.hypot(d.x - b.x, d.z - b.z) < Math.max(d.reach, d.length) * 0.7 && b.y > d.deckY - 0.3) return true;
    }
    return false;
  }

  /** The run's events: knocks and hits, breaking up, cargo going over or breaking, deliveries, the end. True on a hit. */
  private simEvent(e: SimEvent, snap: Snapshot, river: RiverField): boolean {
    const [rx, , rz] = snap.raft.p;
    switch (e.type) {
      case 'hit': {
        const damage = Number(e.damage) || 0;
        const gain = Math.min(1, 0.35 + damage / 25);
        this.play('knock', this.at(rx, rz, { gain, rate: 1.05 - Math.min(0.25, damage / 80) }));
        if (damage >= 10) this.play(nearTree(river, rx, rz) ? 'branch' : 'crunch', this.at(rx, rz, { gain: Math.min(1, damage / 40) }));
        else if (nearTree(river, rx, rz)) this.play('branch', this.at(rx, rz, { gain: 0.5 }));
        return true;
      }
      case 'break':
        this.play('break', this.at(rx, rz, { gain: 1 }));
        this.play('splash.l', this.at(rx, rz, { gain: 0.6, delay: 0.08 }));
        return true;
      case 'lost':
        // A mast at a bridge's deck: the spar cracks and goes over the side.
        if (e.why === 'bridge') {
          this.play('break', this.at(rx, rz, { gain: 0.9 }));
          this.play('splash.m', this.at(rx, rz, { gain: 0.6, delay: 0.5 }));
          return false;
        }
        this.play('crunch', this.at(rx, rz, { gain: 0.45, rate: 1.2 }));
        return false;
      case 'sail':
        // The halyard creaks as the mast comes up or goes down.
        this.play('creak', this.at(rx, rz, { gain: 0.6, rate: e.set ? 1.25 : 0.95 }));
        return false;
      case 'anchor':
        if (e.down) this.play('splash.m', this.at(rx, rz, { gain: 0.6, delay: 0.25 }));
        else this.play('creak', this.at(rx, rz, { gain: 0.5, rate: 0.8 }));
        return false;
      case 'cargo': {
        const kind = String(e.kind);
        const p = snap.cargo.find((c) => c.id === e.id);
        const x = p ? p.p[0] : rx, z = p ? p.p[2] : rz;
        if (e.what === 'overboard') {
          this.play(kind === 'heavy' ? 'splash.m' : 'splash.s', this.at(x, z, { gain: 0.7 }));
          if (kind === 'live') this.play('cluck', this.at(x, z, { gain: 0.7 }));
        } else if (e.what === 'broken') {
          this.play(kind === 'fragile' ? 'glass' : 'crunch', this.at(x, z, { gain: 0.7, rate: 1.3 }));
        } else if (e.what === 'aboard') {
          this.play('place', this.at(x, z, { gain: 0.5 }));
        }
        return false;
      }
      case 'launch':
        this.play('splash.m', this.at(rx, rz, { gain: 0.7 }));
        this.play('creak', this.at(rx, rz, { gain: 0.6 }));
        return false;
      case 'build':
        this.play('place', this.at(rx, rz, { gain: 0.8 }));
        this.play('knock', this.at(rx, rz, { gain: 0.35, rate: 1.4, delay: 0.06 }));
        return false;
      case 'take':
        this.play('grab', this.at(rx, rz, { gain: 0.6 }));
        return false;
      case 'unbuild':
        // A piece prised off the raft on the build screen (it goes onto the pile).
        this.play('creak', this.at(rx, rz, { gain: 0.5, rate: 1.35 }));
        this.play('grab', this.at(rx, rz, { gain: 0.55, delay: 0.07 }));
        return false;
      case 'end':
        if (!this.musicStings(e.outcome as Outcome)) this.play(e.outcome === 'finished' ? 'ui.fanfare' : 'ui.sad', { bus: 'effects', gain: 0.8, exact: true });
        return false;
      default:
        return false;
    }
  }

  /** The raft: creaking as it rocks under its load, groaning while rock wears it, splashing down from a fall. */
  private raft(prev: Snapshot, snap: Snapshot, hit: boolean): void {
    const [x, y, z] = snap.raft.p;
    const q0 = prev.raft.q, q1 = snap.raft.q;
    const dot = Math.min(1, Math.abs(q0[0] * q1[0] + q0[1] * q1[1] + q0[2] * q1[2] + q0[3] * q1[3]));
    const spin = (2 * Math.acos(dot)) / DT;
    const vy = (y - prev.raft.p[1]) / DT;
    // Down a fall: the raft drops, then the pool stops it.
    if (this.vy < -2.5 && vy > this.vy + 1.5) {
      const v = -this.vy;
      this.play('splash.l', this.at(x, z, { gain: Math.min(1, v / 5) }));
      this.play('creak', this.at(x, z, { gain: 0.7, rate: 0.8 }));
    }
    this.vy = vy;
    const aboard = snap.cargo.length;
    const bearAboard = snap.bear.groundBody === snap.raft.handle ? 1 : 0;
    const load = 0.55 + 0.35 * Math.min(1, aboard / 6) + 0.2 * bearAboard;
    this.creakDue += Math.max(0, spin - 0.06) * load * DT * 2.4;
    if (this.creakDue > 1) {
      this.creakDue = Math.random() * 0.3;
      this.play('creak', this.at(x, z, { gain: Math.min(0.6, 0.15 + spin * 0.5), rate: 0.85 + Math.random() * 0.35 }));
    }
    // Worn without a knock: pinned on rock or a tree, the current pressing it.
    let hp = 0;
    for (const c of snap.raft.cells) hp += c.hp;
    if (this.hp >= 0 && hp < this.hp - 1e-4 && !hit) {
      this.strainDue += (this.hp - hp) * 40;
      if (this.strainDue > 1) {
        this.strainDue = 0;
        this.play('creak', this.at(x, z, { gain: 0.6, rate: 0.7 }));
        if (Math.random() < 0.4) this.play('crunch', this.at(x, z, { gain: 0.3, rate: 1.3 }));
      }
    }
    this.hp = hp;
  }
}

/** Within a few metres of a fallen tree's trunk: a knock there snaps twigs. */
function nearTree(river: RiverField, x: number, z: number): boolean {
  for (const t of river.strainers) {
    const ex = t.tipX - t.rootX, ez = t.tipZ - t.rootZ;
    const len2 = ex * ex + ez * ez || 1;
    const k = Math.max(0, Math.min(1, ((x - t.rootX) * ex + (z - t.rootZ) * ez) / len2));
    if (Math.hypot(t.rootX + ex * k - x, t.rootZ + ez * k - z) < 4.5) return true;
  }
  return false;
}
