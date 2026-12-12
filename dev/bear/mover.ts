// A stand-in for the bear's controller, so the animation runtime has a bear to draw before the real one lands
// (src/sim/bear, docs/BEAR.md §4, built on its own branch to the same snapshot). It makes the moves of BEAR §4 with
// its starting numbers in the playground's world, through Rapier's character controller, and writes the snapshot
// the runtime reads (src/render/bear/snapshot.ts). Dev code: plain Math, and simpler than the real thing.
import { Vector3 } from 'three';
import type { BearEvent, BearSnap, BearStateName } from '../../src/render/bear/snapshot.ts';
import { stickToWorld } from '../../src/sim/core/frames.ts';
import { DT } from '../../src/sim/core/time.ts';
import { BTN, type InputFrame } from '../../src/sim/input.ts';
import { type Collider, RAPIER } from '../../src/sim/physics/rapier.ts';
import CLIMBS from '../../src/sim/rules/climbs.json' with { type: 'json' };
import { type Pack, type PlayWorld } from './world.ts';

/** BEAR §4's starting numbers, for the stand-in only (the controller's live in src/sim/rules/bear.ts). */
export const STANDIN = {
  runSpeed: 4,
  sprintSpeed: 5.25,
  sprintAfter: 2,
  accel: 20,
  decel: 11,
  turnRate: 720,
  jumpTop: 0.36,
  jumpHigh: 1.5,
  cutGravity: 3,
  fallGravity: 1.6,
  maxFall: 20,
  airControl: 0.4,
  coyote: 0.1,
  buffer: 0.12,
  longSpeed: 7,
  longTop: 0.9,
  longGravity: 9,
  poundHang: 0.25,
  poundSpeed: 20,
  diveBoost: 2,
  diveMax: 7.5,
  diveHop: 2.5,
  slideDecel: 5,
  swimSpeed: 2,
  swimDepth: 1.1,
  /** m: the feet's depth under the surface while swimming. */
  floatDepth: 1.15,
  heavySpeed: 0.6,
  carryJump: 0.8,
  teeterSpeed: 1.5,
  teeterDrop: 0.5,
  teeterPush: 0.4,
  shimmySpeed: 0.7,
  knockDown: 0.7,
  getUp: 0.86667,
  stationStep: 0.3,
};

type Path = number[][];
interface ClimbSpec {
  duration: number;
  edge: { forward: number; up: number };
  path: Path;
}

const CLIMB: Record<'low' | 'high', ClimbSpec> = {
  low: CLIMBS.Climb_Low as ClimbSpec,
  high: CLIMBS.Climb_High as ClimbSpec,
};

const UP = new Vector3(0, 1, 0);

function forwardOf(yaw: number): Vector3 {
  return new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
}

function yawOf(dir: Vector3): number {
  return Math.atan2(-dir.x, -dir.z);
}

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** The climb's root at time t: (forward, up) along its baked path. */
function along(path: Path, t: number): [number, number] {
  if (t <= path[0][0]) return [path[0][1], path[0][2]];
  for (let i = 1; i < path.length; i++) {
    if (t <= path[i][0]) {
      const a = path[i - 1];
      const b = path[i];
      const k = (t - a[0]) / (b[0] - a[0]);
      return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
    }
  }
  const last = path[path.length - 1];
  return [last[1], last[2]];
}

export class StandIn {
  tick = 0;
  state: BearStateName = 'ground';
  stateTime = 0;
  phase = '';
  readonly pos = new Vector3();
  readonly vel = new Vector3();
  yaw = 0;
  grounded = true;
  groundBody = -1;
  readonly groundNormal = new Vector3(0, 1, 0);
  readonly local = new Vector3();
  localYaw = 0;
  readonly want = new Vector3();
  carried: Pack | null = null;
  edge: { x: number; y: number; z: number; yaw: number } | null = null;
  jolt: { x: number; z: number; magnitude: number } | null = null;
  events: BearEvent[] = [];
  aim = 0;
  private readonly collider: Collider;
  private readonly controller;
  private readonly w: PlayWorld;
  private buttons = 0;
  private sinceGround = 0;
  private buffered = 99;
  private fullStick = 0;
  private jumpHeld = false;
  private gravity = 23;
  private climb: { spec: ClimbSpec; start: Vector3; facing: Vector3; scale: number } | null = null;
  private throwAt = -1;
  private teeterPush = 0;
  private overEdge = 0;
  private stepIn = 0;
  private noGrab = 0;
  private stationFrom: { p: Vector3; yaw: number } | null = null;
  private readonly requests: (() => void)[] = [];

  constructor(world: PlayWorld) {
    this.w = world;
    this.collider = world.world.createCollider(RAPIER.ColliderDesc.capsule(0.4, 0.35).setTranslation(0, 0.75, 0));
    const c = world.world.createCharacterController(0.02);
    c.setUp({ x: 0, y: 1, z: 0 });
    c.setMaxSlopeClimbAngle((30 * Math.PI) / 180);
    c.setMinSlopeSlideAngle((30 * Math.PI) / 180);
    c.enableAutostep(0.3, 0.2, false);
    c.enableSnapToGround(0.2);
    c.setApplyImpulsesToDynamicBodies(true);
    c.setCharacterMass(120);
    this.controller = c;
  }

  /** Puts the bear at a place, standing, facing yaw. */
  place(at: Vector3, yaw: number): void {
    this.dropCarried(false);
    this.pos.copy(at);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.enter('ground');
    this.grounded = true;
    this.groundBody = -1;
    this.climb = null;
    this.edge = null;
    this.throwAt = -1;
    this.syncCollider();
    this.findGround(0.6);
  }

  get bearCollider(): Collider {
    return this.collider;
  }

  /** Starts a state: its time reads 0 in this tick's snapshot (the tick adds DT at its end). */
  private enter(state: BearStateName, phase = ''): void {
    this.state = state;
    this.stateTime = -DT;
    this.phase = phase;
  }

  private emit(e: BearEvent): void {
    this.events.push(e);
  }

  private syncCollider(): void {
    this.collider.setTranslation({ x: this.pos.x, y: this.pos.y + 0.75, z: this.pos.z });
  }

  private onPlatform(): boolean {
    return this.groundBody >= 0 && this.groundBody === this.w.platform.body.handle;
  }

  /** The platform's velocity at a world point over the last tick. */
  private platformVelocity(at: Vector3): Vector3 {
    const pf = this.w.platform;
    const local = at.clone().sub(pf.p).applyQuaternion(pf.q.clone().invert());
    const before = local.clone().applyQuaternion(pf.lastQ).add(pf.lastP);
    return at.clone().sub(before).divideScalar(DT);
  }

  /** Leaves the ground: what it stood on keeps moving under it, so its velocity joins the bear's. */
  private leaveGround(): void {
    if (this.onPlatform()) this.vel.add(this.platformVelocity(this.pos));
    this.grounded = false;
    this.groundBody = -1;
    this.sinceGround = 0;
  }

  private skipCarried = (c: Collider): boolean => !(this.carried && this.carried.collider.handle === c.handle);

  /** Moves the capsule through the character controller. On the ground the move is level: its snap keeps the feet
   * down, and a push down into the ground can stall Rapier's controller short of an edge. */
  private move(delta: Vector3): void {
    this.syncCollider();
    this.controller.computeColliderMovement(this.collider, delta, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, this.skipCarried);
    const m = this.controller.computedMovement();
    this.pos.x += m.x;
    this.pos.y += m.y;
    this.pos.z += m.z;
    // A wall stops the velocity into it.
    for (let i = 0; i < this.controller.numComputedCollisions(); i++) {
      const hit = this.controller.computedCollision(i);
      if (!hit) continue;
      const n = new Vector3(hit.normal1.x, hit.normal1.y, hit.normal1.z);
      const into = this.vel.dot(n);
      if (into < 0 && Math.abs(n.y) < 0.7) this.vel.addScaledVector(n, -into);
      if (n.y < -0.7 && this.vel.y > 0) this.vel.y = 0;
    }
    this.syncCollider();
  }

  /** Looks for ground under the feet within `reach`; stands on it if the bear is not rising. */
  private findGround(reach: number): boolean {
    const hit = this.w.castDown(this.pos.x, this.pos.y + 0.3, this.pos.z, 0.3 + reach, this.collider, (c) => !this.skipCarried(c));
    if (!hit || hit.normal.y < 0.5 || this.vel.y > 0.5) return false;
    this.pos.y = hit.point.y;
    this.groundNormal.copy(hit.normal);
    this.groundBody = hit.body;
    if (this.onPlatform()) {
      this.local.copy(this.w.platform.toLocal(this.pos));
      this.localYaw = wrap(this.yaw - this.w.platform.yaw());
    }
    return true;
  }

  /** An edge ahead at hand height: the wall's face point at the top, its outward normal, and its height. */
  private edgeAhead(facing: Vector3, lo: number, hi: number, reach = 0.75): { point: Vector3; normal: Vector3; height: number } | null {
    for (const h of [0.45, 0.9, 1.15, 1.3, 1.45, 1.6]) {
      const from = this.pos.clone().addScaledVector(UP, h);
      const wall = this.w.cast(from, facing, reach, this.collider, (c) => !!this.w.isPack(c));
      if (!wall || Math.abs(wall.normal.y) > 0.5) continue;
      const n = wall.normal.clone().setY(0).normalize();
      const over = wall.point.clone().addScaledVector(n, -0.12);
      const top = this.w.castDown(over.x, this.pos.y + hi + 0.6, over.z, hi - lo + 0.6, this.collider);
      if (!top || top.normal.y < 0.8) continue;
      const height = top.point.y - this.pos.y;
      if (height < lo || height > hi) continue;
      return { point: new Vector3(wall.point.x, top.point.y, wall.point.z), normal: n, height };
    }
    return null;
  }

  private carryStyle(): BearSnap['carry'] {
    if (!this.carried) return 'none';
    return this.carried.spec.kind === 'crate' ? 'heavy' : this.carried.spec.kind === 'letters' ? 'low' : 'high';
  }

  private take(p: Pack): void {
    this.carried = p;
    p.carried = true;
    p.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    this.emit({ type: 'caught', item: p.id });
  }

  private dropCarried(thrown: boolean): void {
    const p = this.carried;
    if (!p) return;
    this.carried = null;
    p.carried = false;
    p.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    const f = forwardOf(this.yaw);
    if (thrown) {
      const aim = this.aim;
      const v = f.clone().multiplyScalar(5.5 + 4 * aim).addScaledVector(UP, 4.5 - 2 * aim);
      if (!this.grounded) v.add(new Vector3(this.vel.x, Math.max(0, this.vel.y), this.vel.z));
      else if (this.onPlatform()) v.add(this.platformVelocity(this.pos));
      p.body.setLinvel(v, true);
      p.body.setAngvel({ x: 3 * f.z, y: 0.5, z: -3 * f.x }, true);
      this.emit({ type: 'threw', item: p.id });
    } else {
      const at = this.pos.clone().addScaledVector(f, 0.65).addScaledVector(UP, p.spec.size[1] / 2 + 0.02);
      p.body.setTranslation(at, true);
      p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      this.emit({ type: 'putDown', item: p.id });
    }
  }

  /** Where a carried package rides, by its carry style (the view draws it between the paws). */
  private carryPoint(): Vector3 {
    const f = forwardOf(this.yaw);
    const style = this.carryStyle();
    if (style === 'low') return this.pos.clone().addScaledVector(f, 0.12).add(new Vector3(-f.z, 0, f.x).multiplyScalar(0.3)).addScaledVector(UP, 0.55);
    if (style === 'high') return this.pos.clone().addScaledVector(f, 0.15).addScaledVector(UP, 1.75);
    return this.pos.clone().addScaledVector(f, 0.42).addScaledVector(UP, 0.85);
  }

  /** A package in reach: in front for a grab, anywhere near the chest for a catch. */
  private packNear(grab: boolean): Pack | null {
    const chest = this.pos.clone().addScaledVector(UP, this.state === 'dive' || this.state === 'slide' ? 0.4 : 1.0);
    const f = forwardOf(this.yaw);
    let best: Pack | null = null;
    let bestD = Infinity;
    for (const p of this.w.packs) {
      if (p.carried) continue;
      const t = p.body.translation();
      const at = new Vector3(t.x, t.y, t.z);
      const v = p.body.linvel();
      const flying = Math.hypot(v.x, v.y, v.z) > 2.5;
      if (grab) {
        const to = at.clone().sub(this.pos).setY(0);
        const d = to.length();
        if (d > 1.15 || Math.abs(at.y - this.pos.y - 0.4) > 0.9) continue;
        if (d > 0.3 && to.normalize().dot(f) < 0.3) continue;
        if (d < bestD) {
          best = p;
          bestD = d;
        }
      } else if (flying || this.state === 'dive' || this.state === 'slide') {
        const d = at.distanceTo(chest);
        if (d < 0.85 && d < bestD) {
          best = p;
          bestD = d;
        }
      }
    }
    return best;
  }

  /** A jolt from the ground (the playground's J key), at the next tick: a shove, a stumble. */
  joltNow(x: number, z: number, magnitude: number): void {
    this.requests.push(() => this.applyJolt(x, z, magnitude));
  }

  private applyJolt(x: number, z: number, magnitude: number): void {
    this.jolt = { x, z, magnitude };
    if (this.state === 'station' && magnitude < 40) return;
    const push = new Vector3(-x, 0, -z).normalize().multiplyScalar(Math.min(3, (magnitude - 12) * 0.12));
    this.vel.add(push);
    if (magnitude > 45) this.applyKnock();
    else if (magnitude > 25) this.emit({ type: 'stumbled' });
  }

  /** Knocked over at the next tick (the playground's K key). */
  knock(): void {
    this.requests.push(() => this.applyKnock());
  }

  private applyKnock(): void {
    if (this.state === 'stunned' || this.state === 'climb' || this.state === 'hang') return;
    this.dropCarried(false);
    this.enter('stunned', 'down');
    this.emit({ type: 'knocked' });
  }

  /** One tick. `viewYaw` turns the stick into the world. */
  step(input: InputFrame, viewYaw: number): void {
    this.events = [];
    this.jolt = null;
    for (const r of this.requests.splice(0)) r();
    const pressed = input.buttons & ~this.buttons;
    this.buttons = input.buttons;
    this.aim = input.aim;
    const s = STANDIN;
    this.noGrab = Math.max(0, this.noGrab - DT);
    // Ride the ground: the platform moved under the bear in the physics step.
    if (this.onPlatform() && (this.grounded || this.state === 'station')) {
      const pf = this.w.platform;
      this.pos.copy(pf.toWorld(this.local));
      this.yaw = wrap(pf.yaw() + this.localYaw);
    }
    const stick = stickToWorld(input.mx, input.my, viewYaw);
    const dir = new Vector3(stick.x, 0, stick.z);
    const amount = Math.min(1, dir.length());
    if (amount > 0.01) dir.divideScalar(Math.max(amount, 1e-6));
    this.buffered = pressed & BTN.JUMP ? 0 : this.buffered + DT;
    if (input.buttons & BTN.JUMP) this.jumpHeld = true;
    else this.jumpHeld = false;
    const water = this.w.waterAt(this.pos.x, this.pos.z);
    const heavy = this.carried?.spec.kind === 'crate';
    let speedCap = s.runSpeed * (heavy ? s.heavySpeed : 1);
    this.fullStick = amount > 0.95 && this.state === 'ground' ? this.fullStick + DT : 0;
    if (this.fullStick > 0) speedCap += (s.sprintSpeed - s.runSpeed) * Math.min(1, this.fullStick / s.sprintAfter) * (heavy ? s.heavySpeed : 1);
    if (water && water.surface - this.pos.y > 0.45 && this.state === 'ground') speedCap *= 0.5;
    this.want.copy(dir).multiplyScalar(amount * speedCap);

    switch (this.state) {
      case 'ground':
      case 'teeter':
        this.tickGround(input, pressed, dir, amount);
        break;
      case 'air':
      case 'longJump':
      case 'dive':
      case 'pound':
        this.tickAir(pressed, dir, amount, speedCap);
        break;
      case 'slide':
        this.tickSlide(pressed);
        break;
      case 'hang':
        this.tickHang(input, pressed, dir);
        break;
      case 'climb':
        this.tickClimb();
        break;
      case 'swim':
        this.tickSwim(pressed, dir, amount);
        break;
      case 'station':
        this.tickStation(input, pressed);
        break;
      case 'stunned':
        this.tickStunned();
        break;
    }
    // The throw runs over whatever the body does: wind-up, release at 0.2 s, follow-through.
    if (this.throwAt >= 0) {
      const t = this.stateClock - this.throwAt;
      if (t >= 0.2 && this.carried) this.dropCarried(true);
      this.phaseOverride = t < 0.13 ? 'windup' : t < 0.2 ? 'release' : t < 0.6 ? 'follow' : '';
      if (t >= 0.6) this.throwAt = -1;
    } else {
      this.phaseOverride = '';
    }
    if (this.carried) {
      const at = this.carryPoint();
      this.carried.body.setNextKinematicTranslation(at);
      this.carried.body.setNextKinematicRotation({ x: 0, y: Math.sin(this.yaw / 2), z: 0, w: Math.cos(this.yaw / 2) });
    }
    this.syncCollider();
    this.stateTime += DT;
    this.stateClock += DT;
    this.tick++;
  }

  private stateClock = 0;
  private phaseOverride = '';

  private tickGround(input: InputFrame, pressed: number, dir: Vector3, amount: number): void {
    const s = STANDIN;
    const heavy = this.carried?.spec.kind === 'crate';
    // Picking up, putting down and throwing.
    if (pressed & BTN.GRAB) {
      if (this.carried) this.dropCarried(false);
      else {
        const p = this.packNear(true);
        if (p) this.take(p);
      }
    }
    if (pressed & BTN.THROW && this.carried && this.throwAt < 0 && !heavy) this.throwAt = this.stateClock;
    if (!this.carried) {
      const flying = this.packNear(false);
      if (flying) this.take(flying);
    }
    // Use: the tiller, when near its grip on the platform.
    if (pressed & BTN.USE && this.onPlatform() && !this.carried) {
      const st = this.w.platform.station();
      if (this.local.distanceTo(st.spot) < 1.2) {
        this.stationFrom = { p: this.local.clone(), yaw: this.localYaw };
        this.vel.set(0, 0, 0);
        this.enter('station', 'step');
        this.emit({ type: 'steppedOnStation' });
        return;
      }
    }
    // The run: speed toward the stick's wish, facing toward the velocity.
    const target = this.stepIn > 0 ? forwardOf(this.yaw).multiplyScalar(1.4) : this.want.clone();
    this.stepIn = Math.max(0, this.stepIn - DT);
    const planar = new Vector3(this.vel.x, 0, this.vel.z);
    const diff = target.clone().sub(planar);
    const rate = (target.lengthSq() > 0.01 ? s.accel : s.decel) * DT;
    if (diff.length() > rate) diff.setLength(rate);
    planar.add(diff);
    // Teetering: slow, toward a drop or water, stops at the edge until pushed on for a while.
    const speed = planar.length();
    if (this.overEdge > 0) this.overEdge -= DT;
    // Only on dry feet: wading on, the bear walks into deeper water rather than balancing at its edge.
    const here = this.w.waterAt(this.pos.x, this.pos.z);
    const dry = !here || this.pos.y >= here.surface;
    if (amount > 0.2 && speed < s.teeterSpeed + 0.2 && this.overEdge <= 0 && !heavy && dry) {
      const ahead = this.pos.clone().addScaledVector(dir, 0.42);
      const below = this.w.castDown(ahead.x, this.pos.y + 0.4, ahead.z, 0.4 + s.teeterDrop, this.collider, (c) => !!this.w.isPack(c));
      const wet = this.w.waterAt(ahead.x, ahead.z);
      if (!below || (wet && below.point.y < wet.surface)) {
        if (this.state !== 'teeter') {
          this.enter('teeter');
          this.teeterPush = 0;
          const e = this.pos.clone().addScaledVector(dir, 0.3);
          this.edge = { x: e.x, y: this.pos.y, z: e.z, yaw: yawOf(dir.clone().negate()) };
        }
        const into = planar.dot(dir);
        if (into > 0) planar.addScaledVector(dir, -into);
        this.teeterPush += DT;
        if (this.teeterPush > s.teeterPush) {
          this.overEdge = 0.6;
          this.enter('ground');
        }
      } else if (this.state === 'teeter') {
        this.enter('ground');
        this.edge = null;
      }
    } else if (this.state === 'teeter' && (amount < 0.2 || this.overEdge > 0)) {
      if (amount < 0.2) this.teeterPush = 0;
      if (this.overEdge > 0) this.enter('ground');
    }
    if (this.state !== 'teeter') this.edge = null;
    this.vel.x = planar.x;
    this.vel.z = planar.z;
    this.vel.y = 0;
    if (planar.lengthSq() > 0.04 || amount > 0.1) {
      const to = planar.lengthSq() > 0.04 ? yawOf(planar) : yawOf(dir);
      const turn = wrap(to - this.yaw);
      const max = ((s.turnRate * Math.PI) / 180) * DT;
      this.yaw = wrap(this.yaw + Math.max(-max, Math.min(max, turn)));
    }
    // Jumps: a climb onto a ledge in front, a long jump out of a run, or a plain jump.
    const jump = (pressed & BTN.JUMP) || (this.buffered < s.buffer && this.sinceGround === 0 && this.stateTime < s.buffer);
    if (jump && !heavy) {
      const f = forwardOf(this.yaw);
      const ledge = this.edgeAhead(f, 0.75, 1.3);
      if (ledge && (amount < 0.2 || dir.dot(f) > 0.4)) {
        this.startClimb('low', ledge);
        return;
      }
      if (input.buttons & BTN.CROUCH && speed > 3 && !this.carried) {
        const lf = forwardOf(this.yaw);
        const side = planar.clone().addScaledVector(lf, -planar.dot(lf)).multiplyScalar(0.5);
        this.vel.copy(side.addScaledVector(lf, s.longSpeed));
        this.leaveGround();
        this.vel.y += Math.sqrt(2 * s.longGravity * s.longTop);
        this.gravity = s.longGravity;
        this.enter('longJump');
        this.emit({ type: 'tookOff', kind: 'longJump' });
        this.buffered = 99;
        return;
      }
      const h = s.jumpHigh * (this.carried ? s.carryJump : 1);
      this.leaveGround();
      this.vel.y += (2 * h) / s.jumpTop;
      this.gravity = (2 * h) / (s.jumpTop * s.jumpTop);
      this.enter('air');
      this.emit({ type: 'tookOff', kind: 'jump' });
      this.buffered = 99;
      return;
    }
    this.move(new Vector3(this.vel.x * DT, 0, this.vel.z * DT));
    if (!this.findGround(0.25)) {
      // Walked off an edge: coyote time starts.
      this.leaveGround();
      this.enter('air');
      this.gravity = 23;
    } else {
      this.sinceGround = 0;
      const wet = this.w.waterAt(this.pos.x, this.pos.z);
      if (wet && wet.surface - this.pos.y > s.swimDepth) this.enterSwim(false);
    }
  }

  private tickAir(pressed: number, dir: Vector3, amount: number, speedCap: number): void {
    const s = STANDIN;
    this.sinceGround += DT;
    // Coyote time: a jump just after running off an edge still counts.
    if (pressed & BTN.JUMP && this.state === 'air' && this.sinceGround < s.coyote && this.vel.y <= 0 && !this.carried) {
      this.vel.y = (2 * s.jumpHigh) / s.jumpTop;
      this.gravity = (2 * s.jumpHigh) / (s.jumpTop * s.jumpTop);
      this.emit({ type: 'tookOff', kind: 'jump' });
      this.sinceGround = 99;
    }
    if (this.state === 'air' || this.state === 'longJump') {
      if (pressed & BTN.CROUCH && this.state === 'air') {
        this.enter('pound', 'tuck');
        this.vel.set(0, 0, 0);
      } else if (pressed & BTN.GRAB && !this.carried && this.noGrab <= 0) {
        const f = forwardOf(this.yaw);
        const horiz = new Vector3(this.vel.x, 0, this.vel.z);
        const fwd = Math.min(s.diveMax, Math.max(horiz.dot(f), 0) + s.diveBoost);
        this.vel.x = f.x * fwd;
        this.vel.z = f.z * fwd;
        this.vel.y = s.diveHop;
        this.gravity = 23;
        this.enter('dive');
        this.emit({ type: 'dove' });
      } else if (pressed & BTN.GRAB && this.carried) {
        this.dropCarried(false);
      } else if (pressed & BTN.THROW && this.carried && this.throwAt < 0) {
        this.throwAt = this.stateClock;
      }
    }
    if (this.state === 'pound') {
      if (this.phase === 'tuck') {
        this.vel.set(0, 0, 0);
        if (this.stateTime >= s.poundHang) {
          this.phase = 'slam';
          this.vel.y = -s.poundSpeed;
        }
      } else {
        this.vel.y = -s.poundSpeed;
      }
    } else {
      // Gravity: lighter while Jump is held on the way up, heavier once it is let go and when falling.
      let g = this.gravity;
      if (this.state === 'air') {
        if (this.vel.y > 0 && !this.jumpHeld) g *= s.cutGravity;
        else if (this.vel.y <= 0) g *= s.fallGravity;
      }
      this.vel.y = Math.max(-s.maxFall, this.vel.y - g * DT);
      // Air control steers at a share of the ground's acceleration.
      if (this.state === 'air' && amount > 0.05) {
        const planar = new Vector3(this.vel.x, 0, this.vel.z);
        const target = dir.clone().multiplyScalar(amount * Math.max(speedCap, planar.length()));
        const diff = target.sub(planar);
        const rate = s.accel * s.airControl * DT;
        if (diff.length() > rate) diff.setLength(rate);
        this.vel.x += diff.x;
        this.vel.z += diff.z;
        const turn = wrap(yawOf(dir) - this.yaw);
        const max = ((s.turnRate * 0.5 * Math.PI) / 180) * DT;
        this.yaw = wrap(this.yaw + Math.max(-max, Math.min(max, turn)));
      }
    }
    // Catches: a package flying into the paws, or one the dive touches.
    if (!this.carried && (this.state === 'dive' || this.state === 'air')) {
      const p = this.packNear(false);
      if (p) this.take(p);
    }
    // Edge grab: falling past an edge at chest height in front.
    if (this.vel.y < 0 && !this.carried && this.state !== 'pound' && this.noGrab <= 0) {
      const f = forwardOf(this.yaw);
      const e = this.edgeAhead(f, 1.25, 1.8, 0.7);
      if (e) {
        this.grabEdge(e.point, e.normal);
        return;
      }
    }
    const vy = this.vel.y;
    this.move(this.vel.clone().multiplyScalar(DT));
    const wet = this.w.waterAt(this.pos.x, this.pos.z);
    if (wet && this.pos.y < wet.surface - 0.5 && wet.surface - this.pos.y < 6) {
      const floor = this.w.castDown(this.pos.x, this.pos.y + 0.3, this.pos.z, 0.5, this.collider);
      if (!floor || wet.surface - floor.point.y > s.swimDepth) {
        this.enterSwim(Math.abs(vy) > 2);
        return;
      }
    }
    if (vy <= 0 && this.findGround(0.05)) {
      this.land(vy);
    }
  }

  private land(vy: number): void {
    if (this.onPlatform()) this.vel.sub(this.platformVelocity(this.pos));
    this.grounded = true;
    this.sinceGround = 0;
    const was = this.state;
    if (was === 'pound') {
      this.emit({ type: 'pounded' });
      // Packages near the slam pop up.
      for (const p of this.w.packs) {
        if (p.carried) continue;
        const t = p.body.translation();
        const d = Math.hypot(t.x - this.pos.x, t.z - this.pos.z);
        if (d < 2.5 && Math.abs(t.y - this.pos.y) < 0.8) p.body.applyImpulse({ x: 0, y: p.spec.mass * (3.5 - d), z: 0 }, true);
      }
    }
    this.emit({ type: 'landed', impactVy: vy });
    if (was === 'dive') {
      this.enter('slide');
      return;
    }
    this.vel.y = 0;
    if (was === 'longJump' || was === 'pound') {
      const planar = new Vector3(this.vel.x, 0, this.vel.z);
      planar.multiplyScalar(was === 'pound' ? 0 : 0.6);
      this.vel.x = planar.x;
      this.vel.z = planar.z;
    }
    this.enter('ground');
  }

  private tickSlide(pressed: number): void {
    const s = STANDIN;
    const planar = new Vector3(this.vel.x, 0, this.vel.z);
    const speed = Math.max(0, planar.length() - s.slideDecel * DT);
    planar.setLength(speed);
    this.vel.set(planar.x, 0, planar.z);
    if (!this.carried) {
      const p = this.packNear(false);
      if (p) this.take(p);
    }
    if (pressed & BTN.JUMP) {
      this.leaveGround();
      this.vel.y = 4.5;
      this.gravity = 23;
      this.enter('air');
      this.emit({ type: 'tookOff', kind: 'hop' });
      return;
    }
    this.move(new Vector3(this.vel.x * DT, 0, this.vel.z * DT));
    if (!this.findGround(0.25)) {
      this.leaveGround();
      this.enter('air');
      return;
    }
    if (speed < 0.6 && this.stateTime > 0.3) {
      this.vel.set(0, 0, 0);
      this.enter('ground');
      this.emit({ type: 'gotUp' });
    }
  }

  private grabEdge(point: Vector3, normal: Vector3): void {
    const facing = normal.clone().negate();
    this.yaw = yawOf(facing);
    this.edge = { x: point.x, y: point.y, z: point.z, yaw: yawOf(normal) };
    const hang = CLIMBS.hang;
    this.pos.copy(point).addScaledVector(facing, -hang.forward).addScaledVector(UP, -hang.up);
    this.vel.set(0, 0, 0);
    this.grounded = false;
    this.groundBody = -1;
    this.enter('hang');
    this.emit({ type: 'grabbedEdge' });
  }

  private tickHang(input: InputFrame, pressed: number, dir: Vector3): void {
    const s = STANDIN;
    const e = this.edge!;
    const out = forwardOf(e.yaw);
    const facing = out.clone().negate();
    if (pressed & BTN.JUMP) {
      const top = new Vector3(e.x, e.y, e.z);
      this.startClimb('high', { point: top, normal: out, height: CLIMB.high.edge.up });
      return;
    }
    if (pressed & BTN.CROUCH) {
      this.vel.copy(out).multiplyScalar(1);
      this.enter('air');
      this.gravity = 23;
      this.noGrab = 0.35;
      return;
    }
    // Shimmy along the edge while it goes on.
    const side = new Vector3(-facing.z, 0, facing.x);
    const along2 = dir.dot(side) * Math.min(1, Math.hypot(input.mx, input.my));
    this.vel.set(0, 0, 0);
    if (Math.abs(along2) > 0.2) {
      const step = side.clone().multiplyScalar(Math.sign(along2) * s.shimmySpeed * DT);
      const probe = this.pos.clone().add(step).addScaledVector(side, Math.sign(along2) * 0.3);
      const wall = this.w.cast(probe.clone().addScaledVector(UP, CLIMB.high.edge.up - 0.1), facing, 0.6, this.collider);
      if (wall) {
        this.pos.add(step);
        e.x += step.x;
        e.z += step.z;
        this.vel.copy(step).divideScalar(DT);
      }
    }
  }

  private startClimb(kind: 'low' | 'high', ledge: { point: Vector3; normal: Vector3; height: number }): void {
    const spec = CLIMB[kind];
    const from = this.state;
    const facing = ledge.normal.clone().negate().setY(0).normalize();
    this.yaw = yawOf(facing);
    const start = ledge.point.clone().addScaledVector(facing, -spec.edge.forward);
    start.y = ledge.point.y - ledge.height;
    if (kind === 'high') start.copy(this.pos);
    this.climb = { spec, start, facing, scale: ledge.height / spec.edge.up };
    if (from !== 'hang') this.leaveGround();
    this.edge = { x: ledge.point.x, y: ledge.point.y, z: ledge.point.z, yaw: yawOf(ledge.normal) };
    this.vel.set(0, 0, 0);
    this.enter('climb', kind);
    this.emit({ type: 'tookOff', kind: from === 'swim' ? 'climbOut' : 'climb' });
  }

  private tickClimb(): void {
    const c = this.climb!;
    const t = this.stateTime + DT;
    const [f, u] = along(c.spec.path, Math.min(t, c.spec.duration));
    const prev = this.pos.clone();
    this.pos.copy(c.start).addScaledVector(c.facing, f).addScaledVector(UP, u * c.scale);
    this.vel.copy(this.pos).sub(prev).divideScalar(DT);
    if (t >= c.spec.duration) {
      this.vel.set(0, 0, 0);
      this.climb = null;
      this.edge = null;
      this.enter('ground');
      this.stepIn = 0.25;
      this.findGround(0.3);
      this.grounded = true;
      this.emit({ type: 'climbed' });
    }
  }

  private enterSwim(splash: boolean): void {
    this.leaveGround();
    this.vel.y = Math.max(this.vel.y, -2);
    this.enter('swim');
    if (splash) this.emit({ type: 'splashed' });
  }

  private tickSwim(pressed: number, dir: Vector3, amount: number): void {
    const s = STANDIN;
    const wet = this.w.waterAt(this.pos.x, this.pos.z);
    const surface = wet ? wet.surface : this.pos.y + s.floatDepth;
    const f = forwardOf(this.yaw);
    if (pressed & BTN.JUMP) {
      const ledge = this.edgeAhead(f, 0.6, 2.0, 1.0);
      if (ledge) {
        this.startClimb('low', ledge);
        return;
      }
      this.vel.y = 3.5;
      this.enter('air');
      this.gravity = 23;
      this.emit({ type: 'tookOff', kind: 'hop' });
      return;
    }
    const target = dir.clone().multiplyScalar(amount * s.swimSpeed);
    const planar = new Vector3(this.vel.x, 0, this.vel.z);
    const diff = target.sub(planar);
    const rate = 2.2 * DT;
    if (diff.length() > rate) diff.setLength(rate);
    planar.add(diff);
    this.vel.x = planar.x;
    this.vel.z = planar.z;
    // Float: ease the feet to their depth under the surface.
    const wantY = surface - s.floatDepth;
    this.vel.y = (wantY - this.pos.y) * 4;
    if (amount > 0.1) {
      const turn = wrap(yawOf(dir) - this.yaw);
      const max = ((360 * Math.PI) / 180) * DT;
      this.yaw = wrap(this.yaw + Math.max(-max, Math.min(max, turn)));
    }
    this.move(this.vel.clone().multiplyScalar(DT));
    // Shallow enough to stand: wade out.
    const floor = this.w.castDown(this.pos.x, this.pos.y + 0.3, this.pos.z, 0.6, this.collider);
    if (floor && surface - floor.point.y < s.swimDepth - 0.05) {
      this.pos.y = floor.point.y;
      this.vel.y = 0;
      this.findGround(0.1);
      this.grounded = true;
      this.enter('ground');
    }
  }

  private tickStation(input: InputFrame, pressed: number): void {
    const pf = this.w.platform;
    const st = pf.station();
    if (this.phase === 'step' && this.stationFrom) {
      const k = Math.min(1, this.stateTime / STANDIN.stationStep);
      const e = k * k * (3 - 2 * k);
      this.local.lerpVectors(this.stationFrom.p, st.spot, e);
      this.localYaw = this.stationFrom.yaw + wrap(st.yaw - this.stationFrom.yaw) * e;
      if (k >= 1) this.phase = '';
    }
    pf.sweepWant = -input.mx * 0.45;
    this.pos.copy(pf.toWorld(this.local));
    this.yaw = wrap(pf.yaw() + this.localYaw);
    this.vel.set(0, 0, 0);
    if (this.phase !== 'step' && (pressed & BTN.USE || pressed & BTN.JUMP)) {
      pf.sweepWant = 0;
      this.enter('ground');
      this.emit({ type: 'steppedOffStation' });
    }
  }

  private tickStunned(): void {
    const s = STANDIN;
    const planar = new Vector3(this.vel.x, 0, this.vel.z).multiplyScalar(Math.max(0, 1 - 6 * DT));
    this.vel.set(planar.x, 0, planar.z);
    this.move(new Vector3(this.vel.x * DT, 0, this.vel.z * DT));
    this.findGround(0.25);
    if (this.phase === 'down' && this.stateTime >= s.knockDown) {
      this.phase = 'up';
      this.stunnedUpAt = this.stateTime;
    } else if (this.phase === 'up' && this.stateTime - this.stunnedUpAt >= s.getUp) {
      this.enter('ground');
      this.emit({ type: 'gotUp' });
    }
  }

  private stunnedUpAt = 0;

  /** The sim's bear, as the runtime reads it. */
  snapshot(): BearSnap {
    const wet = this.w.waterAt(this.pos.x, this.pos.z);
    const pf = this.w.platform;
    const station = this.state === 'station'
      ? (() => {
        const g = pf.grips();
        const L = pf.toWorld(g.L);
        const R = pf.toWorld(g.R);
        return { gripL: { x: L.x, y: L.y, z: L.z }, gripR: { x: R.x, y: R.y, z: R.z }, sweep: pf.sweep };
      })()
      : null;
    const onPf = this.onPlatform() && (this.grounded || this.state === 'station');
    return {
      tick: this.tick,
      state: this.state,
      stateTime: this.stateTime,
      phase: this.phaseOverride || this.phase || undefined,
      x: this.pos.x, y: this.pos.y, z: this.pos.z, yaw: this.yaw,
      groundBody: onPf ? this.groundBody : -1,
      lx: this.local.x, ly: this.local.y, lz: this.local.z, lyaw: this.localYaw,
      grounded: this.grounded,
      groundNormal: { x: this.groundNormal.x, y: this.groundNormal.y, z: this.groundNormal.z },
      vx: this.vel.x, vy: this.vel.y, vz: this.vel.z,
      wantX: this.want.x, wantZ: this.want.z,
      carry: this.carryStyle(),
      carried: this.carried?.id ?? -1,
      aim: this.aim,
      edge: this.edge ? { ...this.edge } : null,
      station,
      water: wet && this.pos.y < wet.surface ? { surface: wet.surface, depth: wet.surface - this.pos.y } : null,
      jolt: this.jolt,
      events: this.events.slice(),
    };
  }
}
