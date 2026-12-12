// The controller's feel, worked out from the numbers in rules/bear.ts: how the bear speeds up, slows and turns on the
// ground, the gravities and launch speeds its jumps take from their heights and times, and a throw's velocity. Pure
// functions on plain numbers, so the tests can check them on their own.
import { cos, PI, sin, wrapAngle } from '../core/dmath.ts';
import { DT } from '../core/time.ts';
import { BEAR, CARRY, JUMP, LONG_JUMP, THROW } from '../rules/bear.ts';
import { GRAVITY } from '../rules/world.ts';
import type { CarryStyle } from './types.ts';

/** m/s²: the full jump's rising gravity, 2h/t². */
export function riseGravity(): number {
  return (2 * JUMP.height) / (JUMP.apexTime * JUMP.apexTime);
}

/** m/s: the jump's launch speed, 2h/t, scaled so a light load jumps CARRY.lightJump as high. */
export function jumpSpeed(carry: CarryStyle): number {
  const v = (2 * JUMP.height) / JUMP.apexTime;
  return carry === 'low' || carry === 'high' ? v * Math.sqrt(CARRY.lightJump) : v;
}

/** m/s: the long jump's launch speed upward, from its height and its own gravity. */
export function longJumpRise(): number {
  return Math.sqrt(2 * LONG_JUMP.gravity * LONG_JUMP.height);
}

/** m/s²: gravity in an ordinary jump or fall, by whether it is rising and Jump is still held. */
export function airGravity(vy: number, held: boolean): number {
  const g = riseGravity();
  if (vy > 0) return held ? g : g * JUMP.releaseGravity;
  return g * JUMP.fallGravity;
}

/**
 * One tick of vertical motion under constant gravity `g`, exactly (so a jump tops out at its height whatever the
 * tick): the climb this tick, and the new vertical speed, at most `maxFall` down.
 */
export function fall(vy: number, g: number, maxFall: number): { dy: number; vy: number } {
  let v = vy - g * DT;
  let dy = vy * DT - 0.5 * g * DT * DT;
  if (v < -maxFall) {
    // Reached the fastest fall during the tick: the rest of the tick at that speed.
    const t = Math.max(0, Math.min(DT, (vy + maxFall) / g));
    dy = vy * t - 0.5 * g * t * t - maxFall * (DT - t);
    v = -maxFall;
  }
  return { dy, vy: v };
}

export interface Planar {
  x: number;
  z: number;
}

/**
 * Moves a planar velocity `v` one tick toward `want` the way Featherless's ground feel does: speeding up along the
 * stick at `accel`, reversing at `reverse`, slowing past the wanted speed (or with the stick let go) at `stop`, and
 * shedding speed across the stick at `side`. Writes the result into `v`.
 */
export function steer(v: Planar, want: Planar, accel: number, reverse: number, stop: number, side: number): void {
  const wl = Math.sqrt(want.x * want.x + want.z * want.z);
  if (wl < 1e-9) {
    const s = Math.sqrt(v.x * v.x + v.z * v.z);
    const k = s > 1e-9 ? Math.max(0, s - stop * DT) / s : 0;
    v.x *= k;
    v.z *= k;
    return;
  }
  const ux = want.x / wl, uz = want.z / wl;
  let along = v.x * ux + v.z * uz;
  let acrossX = v.x - along * ux, acrossZ = v.z - along * uz;
  // Along the stick.
  if (along < 0) along = Math.min(wl, along + reverse * DT);
  else if (along < wl) along = Math.min(wl, along + accel * DT);
  else along = Math.max(wl, along - stop * DT);
  // Across it.
  const across = Math.sqrt(acrossX * acrossX + acrossZ * acrossZ);
  if (across > 1e-9) {
    const k = Math.max(0, across - side * DT) / across;
    acrossX *= k;
    acrossZ *= k;
  }
  v.x = along * ux + acrossX;
  v.z = along * uz + acrossZ;
}

/**
 * Air control: like steer, at a share of the ground's rates, and it only ever adds speed the stick asks for. It never
 * brakes a jump that is already faster that way (a long jump keeps its speed), and with the stick let go it keeps
 * the bear's momentum.
 */
export function airSteer(v: Planar, want: Planar, share: number): void {
  const wl = Math.sqrt(want.x * want.x + want.z * want.z);
  if (wl < 1e-9) return;
  const ux = want.x / wl, uz = want.z / wl;
  let along = v.x * ux + v.z * uz;
  let acrossX = v.x - along * ux, acrossZ = v.z - along * uz;
  if (along < wl) along = Math.min(wl, along + (along < 0 ? BEAR.reversing : BEAR.acceleration) * share * DT);
  const across = Math.sqrt(acrossX * acrossX + acrossZ * acrossZ);
  if (across > 1e-9) {
    const k = Math.max(0, across - BEAR.sideways * share * DT) / across;
    acrossX *= k;
    acrossZ *= k;
  }
  v.x = along * ux + acrossX;
  v.z = along * uz + acrossZ;
}

/** Turns `yaw` toward `target` by at most `rate` (degrees a second) this tick. */
export function turnToward(yaw: number, target: number, rate: number = BEAR.turnRate): number {
  const most = (rate * PI / 180) * DT;
  const d = wrapAngle(target - yaw);
  return wrapAngle(yaw + (d > most ? most : d < -most ? -most : d));
}

/** Smootherstep on [0, 1]. */
export function ease(t: number): number {
  const u = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return u * u * u * (u * (u * 6 - 15) + 10);
}

/**
 * A throw's velocity relative to the bear, along its facing `yaw` at THROW.angle above level: as fast as it takes to
 * land THROW.near m away on level ground at no charge and THROW.far m at full charge (`aim` 0 to 1). Packages fly
 * under real gravity.
 */
export function throwVelocity(aim: number, yaw: number): { x: number; y: number; z: number } {
  const a = aim < 0 ? 0 : aim > 1 ? 1 : aim;
  const range = THROW.near + (THROW.far - THROW.near) * a;
  const angle = (THROW.angle * PI) / 180;
  const speed = Math.sqrt((range * GRAVITY) / sin(2 * angle));
  const flat = speed * cos(angle);
  return { x: -sin(yaw) * flat, y: speed * sin(angle), z: -cos(yaw) * flat };
}
