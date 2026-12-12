// The bear's animation runtime (docs/BEAR.md §5): which clips play from what the sim says, how they blend, and the
// procedural layers on top. It reads the sim's bear and never writes to it.
//
// Each frame:
//   1. Body: one clip or blend for the state (locomotion matched to speed with phases in step, the air, a climb held
//      in step with the sim, ...), crossfading 0.1 s in and out of the air and 0.2 s elsewhere.
//   2. Parts: a heavy load puts Sneak_01 on the legs; a carry pose takes the arms in 0.25 s; one-shots (landings,
//      the throw, splashes, emotes) play over the parts they own and fade back out.
//   3. The pose is written to every bone (nothing lingers from last frame), then the procedural layers: squash and
//      stretch, lean and bank, levelling in the water and its bob, foot IK onto uneven ground with the hips dropped,
//      arm IK onto a tiller's grips and a hang's edge, and the head's look.
import { type Bone, type Object3D, Quaternion, Vector3 } from 'three';
import { reach } from './ik.ts';
import type { BearBone } from './model.ts';
import {
  applyPose, blendPose, boneIndex, type ClipBank, type ClipPose, copyPose, FULL, mask, newPose, type Pose, PoseSum,
  UPPER,
} from './pose.ts';
import type { BearEvent, BearSnap } from './snapshot.ts';
import { BEAR_LOOK, locomotionPoints } from './tuning.ts';

const DEG = Math.PI / 180;
const LEGS = mask({ legs: 1 });
const ARM_L = mask({ armL: 1 });
const ARM_R = mask({ armR: 1 });
const SPINE = mask({ spine: 1 });
/** Neck and head: the spray reactions key nothing else (their arms stay in the bind pose, straight out). */
const HEAD = (() => {
  const m = new Float32Array(SPINE.length);
  m[boneIndex('Neck')] = 1;
  m[boneIndex('Head')] = 1;
  return m;
})();
/** The pound's hang (BEAR §4): the tuck clip is stretched over it. */
const POUND_HANG = 0.25;

const Y = new Vector3(0, 1, 0);
const turnQ = new Quaternion();
const parentQ = new Quaternion();

/** Turns a bone about the world's up axis (its children follow). */
function turnAboutWorldY(bone: Bone, angle: number): void {
  turnAboutWorld(bone, Y, angle);
}

/** Turns a bone about a world axis through its own joint. */
function turnAboutWorld(bone: Bone, axis: Vector3, angle: number): void {
  if (Math.abs(angle) < 1e-5) return;
  bone.parent!.getWorldQuaternion(parentQ);
  turnQ.setFromAxisAngle(axis, angle);
  // In the parent's frame: parent^-1 * turn * parent.
  bone.quaternion.premultiply(parentQ.clone().invert().multiply(turnQ).multiply(parentQ));
  bone.updateMatrixWorld(true);
}

/** What the animator is told each frame, already interpolated between two sim ticks. */
export interface BearFrame {
  dt: number;
  snap: BearSnap;
  /** s into the state, interpolated. */
  stateTime: number;
  /** Planar speed relative to the ground, and its parts along the facing and to its right. */
  speed: number;
  forwardSpeed: number;
  sideSpeed: number;
  vy: number;
  /** rad/s of the facing (+ turning left). */
  yawRate: number;
  /** Events of ticks not seen before. */
  events: BearEvent[];
}

/** One thing the body can play: a clip or a blend, with its own clock. */
interface Source {
  readonly key: string;
  weight: number;
  fade: number;
  /** Called when it becomes the body's current source (again). */
  start(f: BearFrame): void;
  /** `current`: whether it is the body's current source; one fading out keeps its own clock. */
  sample(out: Pose, f: BearFrame, current: boolean): void;
}

class ClipSource implements Source {
  weight = 0;
  fade = 0.2;
  time = 0;
  readonly key: string;
  private readonly clip: ClipPose;
  private readonly loop: boolean;
  /** Where the clip's time comes from: its own clock at `rate` times speed (or 1), or the frame (sync). */
  rate: (f: BearFrame) => number = () => 1;
  sync: ((f: BearFrame) => number) | null = null;
  startAt = 0;

  constructor(clip: ClipPose, loop: boolean) {
    this.clip = clip;
    this.loop = loop;
    this.key = clip.name;
  }

  start(): void {
    this.time = this.startAt;
  }

  sample(out: Pose, f: BearFrame, current: boolean): void {
    // A clip held in step with the state (a climb, a dive) follows the state's time only while it is current: fading
    // out, the next state's time would wind it back to its start.
    if (this.sync && current) this.time = this.sync(f);
    else this.time += f.dt * (this.sync ? 1 : this.rate(f));
    this.clip.sample(this.time, out, this.loop);
  }

  get done(): boolean {
    return !this.loop && this.time >= this.clip.duration;
  }
}

/** Standing and moving on the ground: Idle under walk speed, then the locomotion clips blended by speed with their
 * phases in step (each plays at its rate times the shown speed). Idle now and then gives way to a stretch. */
class Locomotion implements Source {
  readonly key = 'loco';
  weight = 0;
  fade = 0.2;
  phase = 0;
  wading = false;
  private idleTime = 0;
  private standing = 0;
  private variant: { clip: ClipPose; time: number } | null = null;
  private variantWeight = 0;
  private nextVariant = 0;
  private variants = 0;
  private readonly bank: ClipBank;
  private readonly scratch = newPose();
  private readonly sum = new PoseSum();

  constructor(bank: ClipBank) {
    this.bank = bank;
  }

  start(): void {}

  /** The moving clips and their weights at a speed: [clip, weight, rate per m/s], and Idle's weight. */
  private points(speed: number): { moving: [string, number, number][]; idle: number } {
    const pts = this.wading
      ? [{ clip: 'Walk_Wade_Max', speed: 1.2, rate: BEAR_LOOK.wadeRate }]
      : locomotionPoints();
    const first = pts[0];
    if (speed <= first.speed) {
      const k = speed / first.speed;
      return { moving: [[first.clip, k, first.rate]], idle: 1 - k };
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (speed <= b.speed) {
        const k = (speed - a.speed) / (b.speed - a.speed);
        return { moving: [[a.clip, 1 - k, a.rate], [b.clip, k, b.rate]], idle: 0 };
      }
    }
    const last = pts[pts.length - 1];
    return { moving: [[last.clip, 1, last.rate]], idle: 0 };
  }

  sample(out: Pose, f: BearFrame): void {
    const speed = f.speed;
    const { moving, idle } = this.points(speed);
    // One phase for every moving clip: it advances at the weighted pace of their cycles.
    let pace = 0;
    let total = 0;
    for (const [name, w, rate] of moving) {
      if (w <= 0) continue;
      pace += (w * rate * speed) / this.bank.get(name).duration;
      total += w;
    }
    if (total > 0) this.phase = (this.phase + (f.dt * pace) / total) % 1;
    this.sum.clear();
    for (const [name, w] of moving) {
      if (w <= 0) continue;
      const clip = this.bank.get(name);
      clip.sample(this.phase * clip.duration, this.scratch, true);
      this.sum.add(this.scratch, w);
    }
    if (idle > 0) {
      this.idlePose(this.scratch, f);
      this.sum.add(this.scratch, idle);
    } else {
      this.standing = 0;
    }
    this.sum.finish(out);
  }

  /** Idle, and after 8 s of it now and then Idle_02 or a stretch (in turn, so pictures are repeatable). */
  private idlePose(out: Pose, f: BearFrame): void {
    const idleName = this.wading ? 'Walk_Wade_Max_Idle' : 'Idle';
    this.idleTime += f.dt;
    this.standing = f.speed < 0.1 ? this.standing + f.dt : 0;
    this.bank.get(idleName).sample(this.idleTime, out, true);
    if (!this.variant && this.standing > 8 && this.standing > this.nextVariant && !this.wading) {
      const names = ['Stretching_01', 'Idle_02', 'Stretching_02'];
      this.variant = { clip: this.bank.get(names[this.variants % names.length]), time: 0 };
      this.variants++;
    }
    const v = this.variant;
    if (v) {
      v.time += f.dt;
      const left = v.clip.duration - v.time;
      this.variantWeight = this.standing === 0 ? 0 : Math.min(1, v.time / 0.4, left / 0.4);
      if (left <= 0 || this.standing === 0) {
        this.variant = null;
        this.nextVariant = this.standing + 6 + (this.variants % 3) * 3;
      } else {
        v.clip.sample(v.time, this.scratch2, false);
        blendPose(out, this.scratch2, this.variantWeight);
      }
    }
  }

  private readonly scratch2 = newPose();
}

/** In the water: treading (Walk_Wade_Max_Idle) and the paddle (Crawl) blended by speed. */
class Swim implements Source {
  readonly key = 'swim';
  weight = 0;
  fade = 0.25;
  private time = 0;
  private readonly bank: ClipBank;
  private readonly scratch = newPose();

  constructor(bank: ClipBank) {
    this.bank = bank;
  }

  start(): void {}

  sample(out: Pose, f: BearFrame): void {
    const k = Math.min(1, f.speed / 1.5);
    const crawl = this.bank.get('Crawl');
    this.time += f.dt * Math.max(0.5, BEAR_LOOK.swimRate * Math.max(f.speed, 0.8));
    this.bank.get('Walk_Wade_Max_Idle').sample(this.time, out, true);
    crawl.sample(this.time, this.scratch, true);
    blendPose(out, this.scratch, k);
  }
}

/** Hanging: Ledge_Wall_Idle, and Ledge_Wall_Move when shimmying. */
class Hang implements Source {
  readonly key = 'hang';
  weight = 0;
  fade = 0.1;
  private idle = 0;
  private move = 0;
  private readonly bank: ClipBank;
  private readonly scratch = newPose();

  constructor(bank: ClipBank) {
    this.bank = bank;
  }

  start(): void {}

  sample(out: Pose, f: BearFrame): void {
    const k = Math.min(1, f.speed / 0.6);
    this.idle += f.dt;
    this.move += f.dt * Math.max(0.6, f.speed * 2);
    this.bank.get('Ledge_Wall_Idle').sample(this.idle, out, true);
    this.bank.get('Ledge_Wall_Move').sample(this.move, this.scratch, true);
    blendPose(out, this.scratch, k);
  }
}

/** A clip laid over some parts for a while: a landing, the throw, a splash, an emote. */
interface OneShot {
  clip: ClipPose;
  time: number;
  rate: number;
  mask: Float32Array;
  fadeIn: number;
  fadeOut: number;
  loop: boolean;
  /** For a looping one-shot (a dance), how long it plays. */
  until: number;
  weight: number;
}

export interface BodyShape {
  /** y scale about the feet (x and z keep the volume). */
  squash: number;
  /** rad: forward lean and bank to the right, about the feet. */
  lean: number;
  bank: number;
  /** m: the body's rise above the sim's feet (the water's float and bob). */
  rise: number;
}

export interface SolveContext {
  /** The ground's height under a point of the world, or null where there is none (water, a drop). */
  groundAt: ((x: number, z: number) => number | null) | null;
  /** The bear's feet, world. */
  feet: Vector3;
  /** Its facing, world (unit, level). */
  forward: Vector3;
  /** Where its head should look, if anywhere. */
  look: Vector3 | null;
  /** The tiller's grips in the world when the snapshot has none: from the drawn oar. */
  gripsAt: ((out: { L: Vector3; R: Vector3 }) => boolean) | null;
}

export class BearAnimator {
  readonly shape: BodyShape = { squash: 1, lean: 0, bank: 0, rise: 0 };
  private readonly bank: ClipBank;
  private readonly bones: Record<BearBone, Bone>;
  private readonly sources: Source[] = [];
  private current: Source | null = null;
  private readonly clipSources = new Map<string, ClipSource>();
  private readonly loco: Locomotion;
  private readonly swim: Swim;
  private readonly hang: Hang;
  private readonly oneShots: OneShot[] = [];
  private readonly pose = newPose();
  private readonly scratch = newPose();
  private readonly sum = new PoseSum();
  private state = '';
  private phase = '';
  private phaseStart = 0;
  private airKind = '';
  private moving = 0;
  private squashAt = Infinity;
  private squashSize = 0;
  private sneakTime = 0;
  private sneakWeight = 0;
  private armWeight = { L: 0, R: 0 };
  private armClip = { L: 'Carry_High', R: 'Carry_High' };
  /** Degrees: the swimming pitch about the hips, eased. */
  private tilt = 0;
  /** 0..1: how far the air's arm fix is in. */
  private airArms = 0;
  /** 0..1: Sneak_Idle's share of the legs at the tiller. */
  private braceWeight = 0;
  /** 0..1: how far the heavy carry's lower hold is in. */
  private heavyArms = 0;
  private readonly grip = { L: new Vector3(), R: new Vector3() };
  private readonly v = new Vector3();
  private hipsDrop = 0;
  private readonly footLift = { L: 0, R: 0 };
  /** m: each paw's distance from the middle of the edge while hanging (Ledge_Wall_Idle's grip). */
  hangSpread = 0.24;
  private time = 0;
  private sprays = 0;
  private headTurn = new Quaternion();
  /** The Root bone's rest rotation relative to the model, to turn the hips about the model's own axes. */
  private readonly rootRest = new Quaternion();
  private readonly model: Object3D;

  constructor(model: Object3D, bones: Record<BearBone, Bone>, bank: ClipBank) {
    this.model = model;
    this.bones = bones;
    this.bank = bank;
    this.loco = new Locomotion(bank);
    this.swim = new Swim(bank);
    this.hang = new Hang(bank);
    model.updateMatrixWorld(true);
    const modelQ = model.getWorldQuaternion(new Quaternion());
    bones.Root.getWorldQuaternion(this.rootRest).premultiply(modelQ.invert());
    copyPose(this.pose, bank.rest);
  }

  private clip(name: string, loop: boolean): ClipSource {
    const key = `${name}${loop ? '' : '|once'}`;
    let s = this.clipSources.get(key);
    if (!s) {
      s = new ClipSource(this.bank.get(name), loop);
      this.clipSources.set(key, s);
    }
    return s;
  }

  /** Makes `s` the body's source, fading the rest out over `fade` s. */
  private play(s: Source, fade: number, f: BearFrame): void {
    s.fade = fade;
    if (this.current === s) return;
    if (!this.sources.includes(s)) {
      s.weight = this.sources.length ? 0 : 1;
      this.sources.push(s);
    }
    this.current = s;
    s.start(f);
  }

  /** A one-shot over the parts in `m`; it replaces one already playing on them. */
  oneShot(name: string, m: Float32Array, options: { rate?: number; fadeIn?: number; fadeOut?: number; loop?: boolean; seconds?: number; at?: number } = {}): void {
    if (!this.bank.has(name)) return;
    for (const o of this.oneShots) {
      let overlap = false;
      for (let i = 0; i < m.length; i++) if (m[i] > 0 && o.mask[i] > 0) overlap = true;
      if (overlap) o.until = Math.min(o.until, o.time + 0.1);
    }
    const clip = this.bank.get(name);
    this.oneShots.push({
      clip, time: options.at ?? 0, rate: options.rate ?? 1, mask: m, fadeIn: options.fadeIn ?? 0.1,
      fadeOut: options.fadeOut ?? 0.2, loop: options.loop ?? false,
      until: options.loop ? (options.seconds ?? 4) : clip.duration, weight: 0,
    });
  }

  /** Emotes for the deliveries (BEAR §2): Celebrate_01, Wave, Dance_01, Dialogue_Nod, Dialogue_Shake. */
  emote(name: string): void {
    if (name === 'Wave') this.oneShot('Wave', UPPER);
    else if (name === 'Dance_01') this.oneShot('Dance_01', FULL, { loop: true, seconds: 4 });
    else if (name.startsWith('Dialogue')) this.oneShot(name, SPINE);
    else this.oneShot(name, FULL);
  }

  private events(f: BearFrame): void {
    const speed = f.speed;
    for (const e of f.events) {
      switch (e.type) {
        case 'tookOff':
          this.airKind = e.kind ?? 'jump';
          this.squashAt = Infinity;
          break;
        case 'landed': {
          const impact = Math.abs(e.impactVy ?? 6);
          this.squashAt = this.time;
          this.squashSize = BEAR_LOOK.squashLand * Math.min(1, Math.max(0.25, impact / 12));
          if (f.snap.state === 'ground' || f.snap.state === 'teeter') {
            if (impact > 11.5) this.oneShot('Landing_Medium', speed < 1.5 ? FULL : UPPER, { at: 0.1, fadeOut: 0.25 });
            else if (speed < 1.5) this.oneShot('Jump_Landing_Idle', FULL, { fadeIn: 0.05 });
            else this.oneShot('Jump_Landing_Run', UPPER, { fadeIn: 0.05, at: 0.05 });
          }
          this.airKind = '';
          break;
        }
        case 'pounded':
          this.squashAt = this.time;
          this.squashSize = BEAR_LOOK.squashLand * 1.4;
          this.oneShot('Landing_Medium', FULL, { at: 0.1, fadeIn: 0.03, fadeOut: 0.3 });
          break;
        case 'threw':
          // A throw the sim did not announce with a wind-up: start the clip at its release.
          if (f.snap.phase !== 'release' && f.snap.phase !== 'follow') this.oneShot('Throw', UPPER, { at: 0.2, fadeIn: 0.05 });
          break;
        case 'splashed':
          this.oneShot(this.sprays++ % 2 ? 'Spray_Reaction_02' : 'Spray_Reaction_01', HEAD, { fadeIn: 0.05 });
          break;
        case 'stumbled':
          // Thrown off balance: the skid's lean back and arms out, over whatever the legs are doing.
          this.oneShot('Skid', UPPER, { at: 0.05, fadeIn: 0.06, fadeOut: 0.15 });
          this.oneShot('Spray_Reaction_02', HEAD, { fadeIn: 0.05, rate: 1.3 });
          break;
        default:
          break;
      }
    }
  }

  /** The body's source for the state. */
  private chooseBody(f: BearFrame): void {
    const s = f.snap;
    const air = BEAR_LOOK.fadeAir;
    const fade = BEAR_LOOK.fade;
    const wasAir = this.state === 'air' || this.state === 'longJump' || this.state === 'pound' || this.state === 'dive';
    switch (s.state) {
      case 'ground': {
        this.loco.wading = !!s.water && s.water.depth > 0.45;
        const want = Math.hypot(s.wantX, s.wantZ);
        const against = s.vx * s.wantX + s.vz * s.wantZ;
        // Braking hard or turning about: the skid, until the bear has turned or slowed.
        if (f.speed > 2 && want > 0.5 && against < -0.4 * f.speed * want) {
          this.play(this.clip('Skid', false), 0.08, f);
        } else {
          this.play(this.loco, wasAir ? air : fade, f);
        }
        break;
      }
      case 'teeter':
        // The wobble lasts as long as the push that ends it (0.4 s, BEAR §7): in at once, or it never shows.
        this.play(this.clip('Walk_Balance', true), 0.06, f);
        break;
      case 'air': {
        const jump = this.clip('Jump', false);
        if (this.airKind === 'jump' || this.airKind === 'hop' || this.airKind === 'climbOut') {
          if (this.current !== jump && !this.sources.includes(jump)) jump.startAt = 0;
          if (f.vy > 0 || !jump.done) {
            this.play(jump, air, f);
            break;
          }
        }
        this.play(this.clip('Falling', true), air, f);
        break;
      }
      case 'longJump': {
        const c = this.clip('Long_Jump', false);
        c.sync = (fr) => fr.stateTime;
        this.play(c, air, f);
        break;
      }
      case 'pound': {
        if (s.phase === 'slam') {
          const c = this.clip('Pound_Slam', false);
          c.sync = () => this.phaseTime(f);
          this.play(c, 0.05, f);
        } else {
          const c = this.clip('Pound_Tuck', false);
          c.sync = (fr) => (fr.stateTime * this.bank.get('Pound_Tuck').duration) / POUND_HANG;
          this.play(c, air, f);
        }
        break;
      }
      case 'dive': {
        const c = this.clip('Dive', false);
        c.sync = (fr) => fr.stateTime;
        this.play(c, air, f);
        break;
      }
      case 'slide':
        this.play(this.clip('Belly_Slide', true), 0.12, f);
        break;
      case 'hang':
        this.play(this.hang, air, f);
        break;
      case 'climb': {
        const c = this.clip(s.phase === 'high' ? 'Climb_High' : 'Climb_Low', false);
        c.sync = (fr) => fr.stateTime;
        this.play(c, 0.1, f);
        break;
      }
      case 'swim':
        this.play(this.swim, 0.25, f);
        break;
      case 'station':
        // Upright to reach the oar; the legs brace in Sneak_Idle (a part, below).
        this.play(this.clip('Idle', true), fade, f);
        break;
      case 'stunned': {
        const c = this.clip(s.phase === 'up' ? 'Get_Up' : 'Knocked_Down', false);
        c.sync = () => this.phaseTime(f);
        this.play(c, 0.1, f);
        break;
      }
      default:
        this.play(this.loco, fade, f);
    }
  }

  private phaseTime(f: BearFrame): number {
    return Math.max(0, f.stateTime - this.phaseStart);
  }

  /** Works out this frame's pose from the sim's bear and writes it to the bones. */
  update(f: BearFrame): void {
    const s = f.snap;
    this.time += f.dt;
    if (s.state !== this.state) {
      this.phase = '';
      this.phaseStart = 0;
      // Out of the belly slide: pushing up off all fours (the end of Get_Up).
      if (this.state === 'slide' && s.state === 'ground') this.oneShot('Get_Up', FULL, { at: 0.45, rate: 1.4, fadeIn: 0.08 });
    }
    if ((s.phase ?? '') !== this.phase) {
      this.phase = s.phase ?? '';
      this.phaseStart = f.stateTime;
      if (s.state === 'ground' || s.state === 'air') {
        if (this.phase === 'windup') this.oneShot('Throw', UPPER, { fadeIn: 0.06 });
      }
    }
    this.events(f);
    this.chooseBody(f);
    this.state = s.state;

    // 1. The body: its sources' weights, then their weighted pose.
    const cur = this.current!;
    const step = f.dt / Math.max(1e-3, cur.fade);
    for (const src of this.sources) src.weight = src === cur ? Math.min(1, src.weight + step) : Math.max(0, src.weight - step);
    for (let i = this.sources.length - 1; i >= 0; i--) if (this.sources[i] !== cur && this.sources[i].weight <= 0) this.sources.splice(i, 1);
    this.sum.clear();
    for (const src of this.sources) {
      src.sample(this.scratch, f, src === cur);
      this.sum.add(this.scratch, src.weight);
    }
    this.sum.finish(this.pose);

    // 2. Parts. A heavy load sneaks on the legs; carrying holds the arms.
    const heavy = s.carry === 'heavy';
    const onFeet = s.state === 'ground';
    const sneakTarget = heavy && onFeet ? BEAR_LOOK.sneakWeight * Math.min(1, f.speed / BEAR_LOOK.sneakFullAt) : 0;
    this.sneakWeight += (sneakTarget - this.sneakWeight) * Math.min(1, f.dt / 0.2);
    this.sneakTime += f.dt * BEAR_LOOK.sneakRate * f.speed;
    if (this.sneakWeight > 0.01) {
      this.bank.get('Sneak_01').sample(this.sneakTime, this.scratch, true);
      blendPose(this.pose, this.scratch, this.sneakWeight, LEGS);
    }
    const braceTarget = s.state === 'station' ? BEAR_LOOK.stationBrace : 0;
    this.braceWeight += (braceTarget - this.braceWeight) * Math.min(1, f.dt / 0.2);
    if (this.braceWeight > 0.01) {
      this.bank.get('Sneak_Idle').sample(this.time, this.scratch, true);
      blendPose(this.pose, this.scratch, this.braceWeight, LEGS);
    }
    const busy = s.state === 'hang' || s.state === 'climb' || s.state === 'swim' || s.state === 'stunned' || s.state === 'station';
    const low = s.carry === 'low' || s.carry === 'light';
    const target = { L: !busy && s.carry !== 'none' && !low ? 1 : 0, R: !busy && s.carry !== 'none' ? 1 : 0 };
    if (low) this.armClip.R = 'Carry_Low';
    else if (s.carry !== 'none') this.armClip.R = 'Carry_High';
    for (const side of ['L', 'R'] as const) {
      const w = this.armWeight[side] + Math.sign(target[side] - this.armWeight[side]) * (f.dt / BEAR_LOOK.armsFade);
      this.armWeight[side] = Math.min(1, Math.max(0, w));
      if (this.armWeight[side] > 0) {
        this.bank.get(this.armClip[side]).sample(this.time, this.scratch, true);
        blendPose(this.pose, this.scratch, this.armWeight[side], side === 'L' ? ARM_L : ARM_R);
      }
    }
    for (let i = this.oneShots.length - 1; i >= 0; i--) {
      const o = this.oneShots[i];
      o.time += f.dt * o.rate;
      const left = o.until - o.time;
      o.weight = Math.max(0, Math.min(1, o.time / Math.max(1e-3, o.fadeIn), left / Math.max(1e-3, o.fadeOut)));
      if (left <= 0) {
        this.oneShots.splice(i, 1);
        continue;
      }
      o.clip.sample(o.time, this.scratch, o.loop);
      blendPose(this.pose, this.scratch, o.weight, o.mask);
    }

    // 3. In the water the whole body pitches about the hips: leaning into the water treading it, head up paddling
    // (the paddle is Crawl, a walk on all fours, whose head is no higher than its hips).
    const paddle = Math.min(1, f.speed / 1.5);
    const tiltTarget = s.state === 'swim' ? BEAR_LOOK.swimTiltIdle + (BEAR_LOOK.swimTiltMoving - BEAR_LOOK.swimTiltIdle) * paddle : 0;
    this.tilt += (tiltTarget - this.tilt) * Math.min(1, f.dt / 0.3);
    if (Math.abs(this.tilt) > 0.01) {
      const hips = this.pose[boneIndex('Spine_01')].q;
      const turn = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), this.tilt * DEG);
      // The turn is about the model's own left axis: carried into the Root bone's frame.
      const local = this.rootRest.clone().invert().multiply(turn).multiply(this.rootRest);
      hips.premultiply(local);
    }
    applyPose(this.pose, this.bones);
    this.shapeBody(f);
  }

  /** Squash and stretch, lean and bank, the float. */
  private shapeBody(f: BearFrame): void {
    const s = f.snap;
    const look = BEAR_LOOK;
    const airborne = s.state === 'air' || s.state === 'longJump' || s.state === 'dive' || (s.state === 'pound' && s.phase === 'slam');
    let squash = 1;
    if (airborne) squash = 1 + Math.min(look.stretchMax, Math.abs(f.vy) * look.stretchPerSpeed);
    const since = this.time - this.squashAt;
    if (since >= 0 && since < look.squashTime) squash -= this.squashSize * (1 - since / look.squashTime) ** 2;
    this.shape.squash = squash;
    // Featherless leans the body into its speed after a moment of moving, and banks into turns; neither in the air.
    this.moving = f.speed > 0.5 && s.state === 'ground' ? this.moving + f.dt : 0;
    const leanTo = this.moving > look.leanDelay ? Math.min(Math.max(f.forwardSpeed * look.leanPerSpeed, -look.leanMax), look.leanMax * 1.5) * DEG : 0;
    const bankTo = s.state === 'ground' ? Math.min(Math.max(-f.yawRate * f.speed * look.bankPerTurn, -look.bankMax), look.bankMax) * DEG : 0;
    const k = 1 - Math.exp(-look.leanRate * f.dt);
    this.shape.lean += (leanTo - this.shape.lean) * k;
    this.shape.bank += (bankTo - this.shape.bank) * k;
    // Swimming, the body floats with its head just out of the water, whatever the blend of poses, and bobs.
    let rise = 0;
    if (s.state === 'swim' && s.water) {
      this.model.updateMatrixWorld(true);
      const head = this.model.worldToLocal(this.bones.Head.getWorldPosition(this.v)).y;
      rise = s.water.surface + look.swimHeadClear - s.y - head + Math.sin(this.time * 2.6) * 0.035;
    }
    this.shape.rise += (rise - this.shape.rise) * Math.min(1, f.dt / 0.15);
  }

  /** After the view has placed the bear (outer groups free of squash): the feet onto the ground, the paws onto what
   * they hold, the head toward what it looks at. */
  solve(f: BearFrame, ctx: SolveContext): void {
    const s = f.snap;
    const b = this.bones;
    const look = BEAR_LOOK;
    this.model.updateMatrixWorld(true);
    // Feet: each sole onto the ground under it; the hips drop for the lower one.
    const footed = s.state === 'ground' || s.state === 'teeter' || s.state === 'station';
    const follow = Math.min(1, f.dt * look.hipsFollow);
    const lift = this.footLift;
    for (const side of ['L', 'R'] as const) {
      let want = 0;
      if (footed && ctx.groundAt) {
        const ankle = b[`Foot_${side}`].getWorldPosition(new Vector3());
        const g = ctx.groundAt(ankle.x, ankle.z);
        // Ground further than a paw can reach is no ground: a paw over a drop stays level with the other.
        if (g !== null && Math.abs(g - ctx.feet.y) <= look.footReach) want = g - ctx.feet.y;
      }
      lift[side] += (want - lift[side]) * follow;
    }
    this.hipsDrop += (Math.min(0, lift.L, lift.R) - this.hipsDrop) * follow;
    if (Math.abs(this.hipsDrop) > 0.002 || Math.abs(lift.L) > 0.005 || Math.abs(lift.R) > 0.005) {
      const ankles = { L: b.Foot_L.getWorldPosition(new Vector3()), R: b.Foot_R.getWorldPosition(new Vector3()) };
      const hips = b.Spine_01;
      const world = hips.getWorldPosition(new Vector3());
      world.y += this.hipsDrop;
      hips.position.copy(hips.parent!.worldToLocal(world));
      hips.updateMatrixWorld(true);
      for (const side of ['L', 'R'] as const) {
        const target = ankles[side].clone();
        target.y += lift[side];
        reach(b[`Thigh_${side}`], b[`Shin_${side}`], b[`Foot_${side}`], target, ctx.forward);
      }
    }
    // Paws: on the edge while hanging, on the tiller's grips at a station.
    if (s.state === 'hang' && s.edge) {
      const e = s.edge;
      const out = new Vector3(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
      const along = new Vector3(Math.cos(e.yaw), 0, -Math.sin(e.yaw));
      // The edge faces the bear, so the bear's left is the edge's right (+along).
      for (const [side, sign] of [['L', 1], ['R', -1]] as const) {
        const target = new Vector3(e.x, e.y + 0.03, e.z).addScaledVector(along, sign * this.hangSpread).addScaledVector(out, 0.04);
        const pole = new Vector3(0, -1, 0).addScaledVector(along, sign * 0.6).addScaledVector(out, 0.3);
        reach(b[`Shoulder_${side}`], b[`Elbow_${side}`], b[`Hand_${side}`], target, pole);
      }
    } else if (s.state === 'station' && s.station && this.grips(s.station, ctx)) {
      const st = s.station;
      // The spine turns with the oar's sweep, so the steering reads from the river camera; then the paws grip.
      const sweep = Math.min(Math.max(st.sweep, -1.2), 1.2);
      for (const [name, share] of [['Spine_02', 0.35], ['Spine_03', 0.35]] as const) {
        turnAboutWorldY(b[name], sweep * share);
      }
      for (const [side, grip] of [['L', this.grip.L], ['R', this.grip.R]] as const) {
        const target = grip;
        const pole = new Vector3(0, -1, 0).addScaledVector(ctx.forward, -0.5);
        reach(b[`Shoulder_${side}`], b[`Elbow_${side}`], b[`Hand_${side}`], target, pole);
      }
    }
    // In the air the Sasquatch flings its arms out level, which reads as stiff sticks on a bear's short arms: lower them
    // and bring them forward a little.
    const armsTo = s.state === 'air' && s.carry === 'none' ? 1 : 0;
    this.airArms += (armsTo - this.airArms) * Math.min(1, f.dt / 0.12);
    if (this.airArms > 0.01) {
      const down = look.airArmsDown * DEG * this.airArms;
      const ahead = look.airArmsForward * DEG * this.airArms;
      turnAboutWorld(b.Shoulder_L, ctx.forward, -down);
      turnAboutWorld(b.Shoulder_L, Y, -ahead);
      turnAboutWorld(b.Shoulder_R, ctx.forward, down);
      turnAboutWorld(b.Shoulder_R, Y, ahead);
    }
    // A crate held where a parcel is would hide the face: the paws hold it lower.
    const lowerTo = s.carry === 'heavy' && !['hang', 'climb', 'swim', 'stunned', 'station'].includes(s.state) ? 1 : 0;
    this.heavyArms += (lowerTo - this.heavyArms) * Math.min(1, f.dt / 0.2);
    if (this.heavyArms > 0.01) {
      const left = this.v.set(ctx.forward.z, 0, -ctx.forward.x);
      turnAboutWorld(b.Shoulder_L, left, look.heavyArmsDown * DEG * this.heavyArms);
      turnAboutWorld(b.Shoulder_R, left, look.heavyArmsDown * DEG * this.heavyArms);
    }
    // Head: toward the look target, within reach of a neck.
    let want = new Quaternion();
    if (ctx.look) {
      const head = b.Head.getWorldPosition(new Vector3());
      const to = ctx.look.clone().sub(head);
      const yaw = Math.atan2(to.x, to.z) - Math.atan2(ctx.forward.x, ctx.forward.z);
      const wrapped = Math.atan2(Math.sin(yaw), Math.cos(yaw));
      const limit = look.headTurn * DEG;
      if (Math.abs(wrapped) < limit * 1.6) {
        want = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.min(Math.max(wrapped, -limit), limit));
      }
    }
    this.headTurn.slerp(want, Math.min(1, f.dt * 6));
    if (this.headTurn.w < 0.99999) {
      const angle = 2 * Math.acos(Math.min(1, Math.abs(this.headTurn.w))) * Math.sign(this.headTurn.y * this.headTurn.w || 1);
      turnAboutWorldY(b.Neck, angle * 0.4);
      turnAboutWorldY(b.Head, angle * 0.6);
    }
  }

  /** The tiller's grips into this.grip: the snapshot's, else the scene's; false when neither has them. */
  private grips(st: NonNullable<BearSnap['station']>, ctx: SolveContext): boolean {
    if (st.gripL && st.gripR) {
      this.grip.L.set(st.gripL.x, st.gripL.y, st.gripL.z);
      this.grip.R.set(st.gripR.x, st.gripR.y, st.gripR.z);
      return true;
    }
    return ctx.gripsAt ? ctx.gripsAt(this.grip) : false;
  }

  /** The animation viewer: one clip at one time, nothing layered on it. */
  showClip(name: string, time: number, loop: boolean): void {
    this.bank.get(name).sample(time, this.pose, loop);
    applyPose(this.pose, this.bones);
    this.shape.squash = 1;
    this.shape.lean = 0;
    this.shape.bank = 0;
    this.shape.rise = 0;
    this.tilt = 0;
  }

  clipNames(): string[] {
    return this.bank.names();
  }

  clipDuration(name: string): number {
    return this.bank.get(name).duration;
  }

  /** What is playing, for the playground's readout. */
  describe(): string {
    const body = this.sources.map((s) => `${s.key}${s.weight < 0.99 ? ` ${s.weight.toFixed(2)}` : ''}`).join(' + ');
    const shots = this.oneShots.map((o) => o.clip.name).join(', ');
    return `${body}${shots ? ` | ${shots}` : ''}${this.armWeight.R > 0 ? ` | arms ${this.armClip.R}` : ''}`;
  }
}
