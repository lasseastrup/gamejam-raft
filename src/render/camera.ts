// The river camera (docs/GAME-DESIGN.md §9): behind and above the raft, looking ahead along the current. Its yaw is
// the sim's view yaw, exactly, so "up the screen" means the same thing to the stick and the eye; how far back, how
// high and how far ahead it is, its smoothing and its shake are the renderer's own. They run on the sim's clock (the
// snapshots' ticks), so a paused game holds the camera still and a stepped playtest takes the same picture every time.
import { MathUtils, PerspectiveCamera, Quaternion, Vector3, Vector4 } from 'three';
import type { EventLog, SimEvent } from '../sim/core/events.ts';
import { DT } from '../sim/core/time.ts';
import { emptySample, type RiverField } from '../sim/river/field.ts';
import { CELL } from '../sim/rules/raft.ts';
import type { Snapshot } from '../sim/sim.ts';

export type CameraMode = 'follow' | 'wide' | 'top' | 'deck';
export const CAMERA_MODES: readonly CameraMode[] = ['follow', 'wide', 'top', 'deck'];

/** The ground the camera keeps clear of: the terrain's height (src/render/terrain.ts). */
export interface CameraGround {
  height(x: number, z: number): number;
}

/**
 * How the river camera frames the raft. `pitch` is the camera's angle above the raft and `distance` its distance from
 * it (m); it aims at a point `ahead` m further down the view, so its own line of sight is shallower than `pitch` and
 * the raft rides below the middle of the screen. Each runs from a small raft at rest to a big raft and fast water.
 * The renderer's numbers, not the game's: they change nothing the sim does.
 */
export const RIVER_CAMERA = {
  fov: 50,
  distance: 16, distanceSize: 5, distanceSpeed: 4, distanceMost: 24,
  pitch: 48, pitchSize: -1.5, pitchSpeed: -5,
  ahead: 8, aheadSize: 2, aheadSpeed: 8,
  /** m, the raft's half diagonal: the starter raft (3 by 4 cells) is small, one of 5 by 7 big. */
  small: 2.5, big: 4.3,
  /** m/s: drifting on calm water, and racing down rapids. */
  slow: 1.2, fast: 4.5,
  /**
   * The top of the screen shows the ground at most `reach` m past the raft, and stays at least `horizon` degrees below
   * the horizon: a fast raft sees 40 s of river ahead without the frame filling with far-off land, which costs draw
   * calls and triangles (on a phone held upright, fast water drew 189 calls and 454k triangles without it).
   */
  reach: 200, horizon: 2,
  /** How far down the screen the raft may ride: in landscape, and on a phone held upright, above the thumbs' buttons. */
  raftLow: 0.82, raftLowPortrait: 0.64,
  /** A phone held upright: a wider view from further back and higher, which sees further down the river. */
  portrait: { fov: 0.3, distance: 0.6, pitch: 5, ahead: 0.25 },
  /**
   * Building, in the post office's slip or moored at a landing: close and steep, and turned toward the work. At a
   * landing the view leans `toward` the post. In the slip the bear does the work, fetching from a pile that reaches 8 m
   * or more from the raft: the view sits `bear` of the way from the raft to the bear and pulls back `spread` m for
   * every metre between them, so both stay in the picture.
   */
  build: { distance: 11, distanceSize: 2, pitch: 52, ahead: 1, toward: 0.45, bear: 0.6, spread: 0.7, landingSpeed: 0.35, landingRange: 30 },
  /**
   * A dock coming up: widen, and slide the view toward its basket. Full weight from `full` m before it to `past` m
   * after (along the river), fading out by `from` and `gone`.
   */
  dock: { from: 45, full: 25, past: -4, gone: -15, widen: 0.2, toward: 0.5, most: 0.3 },
  /** The bear away from the raft (overboard, ashore): from `free` m off, lean toward it and widen, fully at `far`. */
  stray: { free: 4, far: 12, toward: 0.45, widen: 6 },
  /**
   * Banks and falls: keep the line from the camera to the bear's head (`head` m above the deck) `clear` m above the
   * ground and the water, and the camera `cameraClear` m; rise at `rise` rad/s, sink back at `fall`.
   */
  bank: { samples: 12, head: 1.2, clear: 1, cameraClear: 2.5, rise: 5, fall: 0.8 },
  /**
   * What stands between the camera and the bear and cannot be risen over (a low bridge's deck while the raft passes
   * under it) goes see-through within `radius` m of the line to the bear's middle, `middle` m above the water.
   */
  sight: { middle: 0.9, radius: 2.2 },
  /**
   * The post office's build screen (src/ui/builder.ts, CameraRig.bench): `pitch` degrees over the raft and turned so
   * its bow is up the screen, so the arrows move a piece the way they point; as near as fits the box the screen asks
   * for (the raft and the cells round it) into the part of the screen its tray and head leave clear, `margin` m to
   * spare round it, `near` to `far` m away.
   */
  bench: { pitch: 64, margin: 0.35, near: 5, far: 40 },
  /** rad/s, the springs' natural frequencies: how quickly each part settles (critically damped, no overshoot). */
  smooth: { focus: 4, frame: 1.5, speed: 1, build: 1.2, lateral: 1.5, bench: 3 },
} as const;

/**
 * What the build screen asks the camera to frame (CameraRig.bench): a box on the raft's deck, in the raft's frame (m,
 * x to the right, z astern), and the part of the canvas left clear for it (fractions of its width and height from its
 * top left corner).
 */
export interface Bench {
  box: { x0: number; x1: number; z0: number; z1: number };
  rect: { left: number; top: number; right: number; bottom: number };
}

/**
 * Shake: a trauma model (big knocks add trauma, it decays; the shake goes as its square, so small knocks barely
 * stir it). Degrees and m at full trauma; decay per s; a hit's trauma grows from `hitFrom` m/s to full at `hitFull`.
 */
export const SHAKE = { decay: 1.6, hitFrom: 0.8, hitFull: 4, broken: 0.3, yaw: 2.5, pitch: 2, roll: 3, offset: 0.3 } as const;

/**
 * The tools' fixed framings (`npm run rp -- camera`, the shots): the same meaning of pitch, distance and ahead; `orbit`
 * swings the camera round from straight behind. `deck` is low and close from the rear quarter, where the waterline,
 * the floats and a list show.
 */
const FIXED: Record<Exclude<CameraMode, 'follow'>, { pitch: number; distance: number; ahead: number; fov: number; orbit: number }> = {
  wide: { pitch: 36, distance: 52, ahead: 24, fov: 50, orbit: 0 },
  top: { pitch: 89, distance: 70, ahead: 0, fov: 45, orbit: 0 },
  deck: { pitch: 13, distance: 7.5, ahead: 0, fov: 45, orbit: 40 },
};

interface Spring {
  x: number;
  v: number;
}

/** A critically damped spring's exact step over dt toward `goal` at natural frequency w: steady at any frame rate. */
function spring(s: Spring, goal: number, w: number, dt: number): number {
  const c1 = s.x - goal, c2 = s.v + w * c1;
  const e = Math.exp(-w * dt);
  s.x = goal + (c1 + c2 * dt) * e;
  s.v = (c2 - w * (c1 + c2 * dt)) * e;
  return s.x;
}

function settle(s: Spring, goal: number): number {
  s.x = goal;
  s.v = 0;
  return goal;
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const UP = new Vector3(0, 1, 0);
/** m above the deck the bench keeps in the picture too: a lantern's top, the bear's knees. */
const BENCH_HEIGHT = 0.6;
/** 0 at a, 1 at b (either way round), smoothly. */
function ramp(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

/** m, half the diagonal of the box round the raft's cells. */
function halfDiagonal(cells: Snapshot['raft']['cells']): number {
  if (!cells.length) return 0;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const c of cells) {
    x0 = Math.min(x0, c.x);
    x1 = Math.max(x1, c.x);
    z0 = Math.min(z0, c.z);
    z1 = Math.max(z1, c.z);
  }
  return 0.5 * Math.hypot(x1 - x0 + CELL.size, z1 - z0 + CELL.size);
}

/** A hit's size, 0 to 1, as the camera feels it (the page's hit-stop and rumble go by it too: src/game/juice.ts). */
export function hitTrauma(e: SimEvent): number {
  return clamp01(((e.speed as number) - SHAKE.hitFrom) / (SHAKE.hitFull - SHAKE.hitFrom));
}

export class CameraRig {
  readonly camera = new PerspectiveCamera(50, 1, 0.3, 4000);
  mode: CameraMode = 'follow';
  /** The point the camera frames: the raft at water level, smoothed, leaning toward the work or the bear. */
  readonly focus = new Vector3();
  /** 0 to 1: how much the shake shows. The page sets 0 for prefers-reduced-motion and for the setting that turns it off. */
  shakeScale = 1;
  /** The page holds the picture (its hit-stop): the shake waits for it, and starts as the clock does. */
  still = false;
  /** m from the camera to the raft, in the river framing (0 in the tools' framings): trees nearer than about half that thin out. */
  fadeDistance = 0;
  /** The bear's middle in the camera's view space (xyz) and the see-through radius round the line to it (w, m; 0: off). */
  readonly sight = new Vector4();
  /**
   * The build screen is open: the river framing gives way to one from steeply above the raft, its bow up the screen,
   * fitting this box into this part of the screen (null: the river framing). The view eases between the two.
   */
  bench: Bench | null = null;
  /** The last bench asked for, kept while the view eases back from it; and how far the view is into it (0 to 1). */
  private benchLast: Bench | null = null;
  private readonly benchK: Spring = { x: 0, v: 0 };
  private readonly raftP = new Vector3();
  private readonly raftQ = new Quaternion();
  private readonly raftQ2 = new Quaternion();
  private readonly look = new Vector3();
  private readonly benchEye = new Vector3();
  private readonly benchLook = new Vector3();
  private readonly v1 = new Vector3();
  private readonly v3 = new Vector3();
  private readonly bow = new Vector3();
  private readonly benchDir = new Vector3();
  private readonly benchRight = new Vector3();
  private readonly benchUp = new Vector3();
  private readonly focusVel = new Vector3();
  private readonly goal = new Vector3();
  private readonly anchor = new Vector3();
  /** How far the building view leans toward its anchor, and m between the raft and the bear (in the slip). */
  private towardK = 0;
  private apart = 0;
  private slipK = 0;
  private placed = false;
  private placedMode: CameraMode = 'follow';
  private clock = 0;
  private river: RiverField | null = null;
  private ground: CameraGround | null = null;
  private readonly sample = emptySample();
  private readonly probe = emptySample();
  private readonly speed: Spring = { x: 0, v: 0 };
  private readonly distance: Spring = { x: 20, v: 0 };
  private readonly pitch: Spring = { x: 46, v: 0 };
  private readonly ahead: Spring = { x: 8, v: 0 };
  private readonly lateral: Spring = { x: 0, v: 0 };
  private readonly build: Spring = { x: 0, v: 0 };
  private readonly rise: Spring = { x: 0, v: 0 };
  private events: EventLog | null = null;
  private seen = 0;
  private lastHit: SimEvent | null = null;
  private lastHitTrauma = 0;
  private trauma = 0;

  constructor() {
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) this.shakeScale = 0;
  }

  /** The river and ground of the run: for docks and landings, and to keep the camera over the banks. */
  setWorld(river: RiverField | null, ground: CameraGround | null): void {
    this.river = river;
    this.ground = ground;
    this.sample.segment = -1;
    this.probe.segment = -1;
    this.placed = false;
  }

  /** The sim's events, read (never written) for the knocks that shake the camera. */
  setEvents(events: EventLog | null): void {
    this.events = events;
    this.seen = events ? events.all.length : 0;
    this.lastHit = null;
    this.trauma = 0;
  }

  /** Frames `target` (the raft at water level, interpolated) under the view yaw, `alpha` of the way from prev to next. */
  update(target: Vector3, viewYaw: number, aspect: number, prev: Snapshot, next: Snapshot, alpha: number): void {
    const clock = (prev.tick + (next.tick - prev.tick) * MathUtils.clamp(alpha, 0, 1)) * DT;
    let dt = clock - this.clock;
    // A reset, a new mode, or a jump of seconds (a scrub, a long step): cut there instead of gliding.
    const cut = !this.placed || dt < 0 || dt > 3 || this.mode !== this.placedMode;
    if (cut) {
      dt = 0;
      this.trauma = 0;
      this.seen = this.events ? this.events.all.length : 0;
      this.lastHit = null;
    }
    this.clock = clock;
    // The raft's pose as drawn: the bench frames its deck.
    const a = MathUtils.clamp(alpha, 0, 1), pa = prev.raft.p, pb = next.raft.p;
    this.raftP.set(pa[0] + (pb[0] - pa[0]) * a, pa[1] + (pb[1] - pa[1]) * a, pa[2] + (pb[2] - pa[2]) * a);
    this.raftQ.fromArray(prev.raft.q).slerp(this.raftQ2.fromArray(next.raft.q), a);
    if (this.mode === 'follow') this.follow(target, viewYaw, aspect, prev, next, dt, cut);
    else this.fixed(target, viewYaw, aspect, dt, cut);
    if (this.mode === 'follow') {
      const S = RIVER_CAMERA.sight;
      this.camera.updateMatrixWorld();
      this.sight.set(target.x, target.y + S.middle, target.z, 1).applyMatrix4(this.camera.matrixWorldInverse);
      this.sight.w = S.radius;
    } else {
      this.sight.set(0, 0, 0, 0);
    }
    this.placed = true;
    this.placedMode = this.mode;
  }

  /** Jumps to the target next update instead of gliding there (after a reset). */
  snap(): void {
    this.placed = false;
  }

  private follow(target: Vector3, yaw: number, aspect: number, prev: Snapshot, next: Snapshot, dt: number, cut: boolean): void {
    const C = RIVER_CAMERA;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const move = (s: Spring, goal: number, w: number) => (cut ? settle(s, goal) : spring(s, goal, w, dt));

    // The raft's speed from the last two snapshots, smoothed so the framing breathes with the river, not each wave.
    const ticks = next.tick - prev.tick;
    const pa = prev.raft.p, pb = next.raft.p;
    const raw = ticks > 0 ? Math.hypot(pb[0] - pa[0], pb[2] - pa[2]) / (ticks * DT) : this.speed.x;
    const speed = move(this.speed, raw, C.smooth.speed);
    const kSpeed = clamp01((speed - C.slow) / (C.fast - C.slow));
    const kSize = clamp01((halfDiagonal(next.raft.cells) - C.small) / (C.big - C.small));
    const kPortrait = aspect < 1 ? Math.min(1, (1 / aspect - 1) / 0.6) : 0;
    const river = this.river;
    let s = 0;
    if (river) s = river.sample(target.x, target.z, this.sample, this.sample.segment).s;

    // Building: held in the post office's slip, or stopped beside a landing's post. Until the snapshot says when the
    // raft is moored at a landing (the run's phases, M4), stopped means slower than `landingSpeed` within
    // `landingRange` of the post. Lying at anchor frames the same way, over the raft.
    // The anchor and its weight stay as they were once the building ends, so the view eases back to the raft.
    let building = 0;
    const slip = next.slipway;
    if (slip?.held) {
      building = 1;
      this.anchor.set(next.bear.x, target.y, next.bear.z);
      this.towardK = C.build.bear;
      this.apart = Math.hypot(next.bear.x - target.x, next.bear.z - target.z);
      this.slipK = 1;
    } else if (river && speed < C.build.landingSpeed) {
      for (const d of river.docks) {
        if (d.kind !== 'post' || Math.hypot(d.x - target.x, d.z - target.z) > C.build.landingRange) continue;
        building = 1;
        this.anchor.set(d.x, target.y, d.z);
        this.towardK = C.build.toward;
        this.apart = 0;
        this.slipK = 0;
        break;
      }
    }
    // Lying at anchor (sim/raft/rig.ts): still on purpose, so the view settles close over the raft as at a landing.
    if (building === 0 && speed < C.build.landingSpeed && next.raft.fittings.some((f) => f.kind === 'anchor' && (f.hold ?? 0) >= 1 && !f.dragging)) {
      building = 1;
      this.anchor.set(target.x, target.y, target.z);
      this.towardK = 0;
      this.apart = 0;
      this.slipK = 0;
    }
    const wb = move(this.build, building, C.smooth.build);

    // A dock coming up (or the landing's post, passing by): widen, and lean toward its basket.
    let dock = 0, basket = 0;
    if (river) {
      for (const d of river.docks) {
        const ds = d.s - s;
        if (d.kind === 'harbour' || ds > C.dock.from || ds < C.dock.gone) continue;
        const w = ramp(C.dock.from, C.dock.full, ds) * ramp(C.dock.gone, C.dock.past, ds);
        if (w <= dock) continue;
        dock = w;
        basket = (d.basketX - target.x) * rx + (d.basketZ - target.z) * rz;
      }
    }
    dock *= 1 - wb;

    // The bear away from the raft: lean toward it, so a bear overboard or ashore stays in the picture.
    const bx = next.bear.x - target.x, bz = next.bear.z - target.z;
    // In the slip the building view already frames the bear.
    const stray = ramp(C.stray.free, C.stray.far, Math.hypot(bx, bz)) * (1 - wb * this.slipK);

    let distance = Math.min(C.distanceMost, C.distance + C.distanceSize * kSize + C.distanceSpeed * kSpeed);
    let pitch = C.pitch + C.pitchSize * kSize + C.pitchSpeed * kSpeed;
    let ahead = C.ahead + C.aheadSize * kSize + C.aheadSpeed * kSpeed;
    distance *= 1 + C.dock.widen * dock;
    distance += C.stray.widen * stray;
    distance = MathUtils.lerp(distance, C.build.distance + C.build.distanceSize * kSize + C.build.spread * this.apart, wb);
    pitch = MathUtils.lerp(pitch, C.build.pitch, wb);
    ahead = MathUtils.lerp(ahead, C.build.ahead, wb);
    const fov = C.fov * (1 + C.portrait.fov * kPortrait);
    distance *= 1 + C.portrait.distance * kPortrait;
    pitch += C.portrait.pitch * kPortrait;
    ahead *= 1 + C.portrait.ahead * kPortrait;
    const D = move(this.distance, distance, C.smooth.frame);
    const e = MathUtils.degToRad(move(this.pitch, pitch, C.smooth.frame));
    const h = D * Math.sin(e), b = D * Math.cos(e);
    // How far ahead it may look: no further than keeps the raft above `raftLow` and the far land off the screen.
    const half = MathUtils.degToRad(fov / 2);
    const low = MathUtils.lerp(C.raftLow, C.raftLowPortrait, kPortrait);
    const below = Math.atan((2 * low - 1) * Math.tan(half));
    const byRaft = e - below > 0.01 ? h / Math.tan(e - below) - b : Infinity;
    const top = Math.max(MathUtils.degToRad(C.horizon), Math.atan2(h, b + C.reach));
    const byHorizon = h / Math.tan(half + top) - b;
    const L = Math.max(0, Math.min(move(this.ahead, ahead, C.smooth.frame), byRaft, byHorizon));
    const halfWide = D * Math.tan(half) * Math.max(aspect, 0.2);
    const lean = MathUtils.clamp(C.dock.toward * basket, -C.dock.most * halfWide, C.dock.most * halfWide) * dock;
    const lat = move(this.lateral, lean, C.smooth.lateral);

    this.goal.copy(target);
    this.goal.x += (this.anchor.x - target.x) * this.towardK * wb + bx * C.stray.toward * stray;
    this.goal.z += (this.anchor.z - target.z) * this.towardK * wb + bz * C.stray.toward * stray;
    this.chase(this.goal, C.smooth.focus, dt, cut);
    const F = this.focus;
    const ox = F.x + rx * lat, oz = F.z + rz * lat;
    const cx = ox - fx * b, cz = oz - fz * b, cy = F.y + h;
    const rise = this.clearance(target, cx, cy, cz);
    const w = rise > this.rise.x ? C.bank.rise : C.bank.fall;
    const up = cut ? settle(this.rise, rise) : spring(this.rise, rise, w, dt);
    const camera = this.camera;
    camera.position.set(cx, cy + Math.max(0, up), cz);
    camera.up.set(0, 1, 0);
    this.look.set(ox + fx * L, F.y, oz + fz * L);
    // The build screen: eased into its framing over the raft, and back out once it closes.
    if (this.bench) this.benchLast = this.bench;
    const wBench = move(this.benchK, this.bench ? 1 : 0, C.smooth.bench);
    if (this.benchLast && wBench > 1e-3) {
      this.benchPose(this.benchLast, fov, aspect, this.benchEye, this.benchLook);
      camera.position.lerp(this.benchEye, wBench);
      this.look.lerp(this.benchLook, wBench);
    }
    camera.lookAt(this.look);
    this.fadeDistance = camera.position.distanceTo(target);
    this.lens(fov, aspect);
    // A shake would throw the piece being placed off the slot under the pointer.
    if (wBench < 0.5) this.shake(dt);
  }

  /**
   * Where the bench puts the camera and what it looks at: `pitch` over the middle of the box, the raft's bow up the
   * screen, moved sideways in its own plane (looking the same way) so the box's middle shows in the middle of the clear
   * part of the screen, and as near as lets the box's corners (on the deck, and a lantern's height above it) fill that
   * part one way or the other. The perspective makes the near end loom larger, so the distance is found by measuring.
   */
  private benchPose(bench: Bench, fov: number, aspect: number, eye: Vector3, look: Vector3): void {
    const B = RIVER_CAMERA.bench;
    const { box, rect } = bench;
    const mid = this.v1.set((box.x0 + box.x1) / 2, 0, (box.z0 + box.z1) / 2).applyQuaternion(this.raftQ).add(this.raftP);
    const bow = this.bow.set(0, 0, -1).applyQuaternion(this.raftQ);
    bow.y = 0;
    if (bow.lengthSq() < 1e-6) bow.set(0, 0, -1);
    bow.normalize();
    const e = MathUtils.degToRad(B.pitch), t = Math.tan(MathUtils.degToRad(fov / 2));
    const fw = Math.max(0.1, rect.right - rect.left), fh = Math.max(0.1, rect.bottom - rect.top);
    const nx = rect.left + rect.right - 1, ny = 1 - (rect.top + rect.bottom);
    const x0 = box.x0 - B.margin, x1 = box.x1 + B.margin, z0 = box.z0 - B.margin, z1 = box.z1 + B.margin;
    // A first guess from the box's size: its width across the bow, its length along it foreshortened by the pitch.
    let D = MathUtils.clamp(Math.max(((z1 - z0) / 2) * Math.sin(e) / (fh * t), (x1 - x0) / 2 / (fw * t * aspect)), B.near, B.far);
    for (let k = 0; k < 4; k++) {
      this.benchAt(mid, bow, e, D, t, aspect, nx, ny, eye, look);
      // The share of the clear part the worst corner takes (1: on its edge). Things look smaller in proportion to
      // their distance, so scaling the distance by it brings that corner to the edge.
      let worst = 0;
      for (const x of [x0, x1]) {
        for (const z of [z0, z1]) {
          for (const y of [0, BENCH_HEIGHT]) {
            const v = this.v3.set(x, y, z).applyQuaternion(this.raftQ).add(this.raftP).sub(eye);
            const depth = v.dot(this.benchDir);
            if (depth < 0.1) {
              worst = 2;
              continue;
            }
            const sx = v.dot(this.benchRight) / (depth * t * aspect), sy = v.dot(this.benchUp) / (depth * t);
            worst = Math.max(worst, Math.abs(sx - nx) / fw, Math.abs(sy - ny) / fh);
          }
        }
      }
      const next = MathUtils.clamp(D * worst, B.near, B.far);
      if (Math.abs(next - D) < 0.01 * D) break;
      D = next;
    }
    this.benchAt(mid, bow, e, D, t, aspect, nx, ny, eye, look);
  }

  /** The bench's eye and look point at distance D from the box's middle, and the camera's axes there. */
  private benchAt(mid: Vector3, bow: Vector3, e: number, D: number, t: number, aspect: number, nx: number, ny: number, eye: Vector3, look: Vector3): void {
    eye.copy(bow).multiplyScalar(-D * Math.cos(e)).add(mid);
    eye.y += D * Math.sin(e);
    const dir = this.benchDir.copy(mid).sub(eye).normalize();
    const right = this.benchRight.crossVectors(dir, UP).normalize();
    const up = this.benchUp.crossVectors(right, dir).normalize();
    // Moving the eye and the look point together by s along the camera's right moves what it sees by -s: this puts
    // the box's middle at (nx, ny) on the screen.
    const sx = -nx * D * t * aspect, sy = -ny * D * t;
    eye.addScaledVector(right, sx).addScaledVector(up, sy);
    look.copy(mid).addScaledVector(right, sx).addScaledVector(up, sy);
  }

  /**
   * m the camera must rise so the bear's head on the raft stays in sight over the banks and over the lip of a fall the
   * raft has just gone down (the water above it stands higher than the raft), and the camera keeps above the ground.
   */
  private clearance(target: Vector3, cx: number, cy: number, cz: number): number {
    const ground = this.ground;
    if (!ground) return 0;
    const B = RIVER_CAMERA.bank;
    const river = this.river, probe = this.probe;
    const hx = target.x, hy = target.y + B.head, hz = target.z;
    let need = 0;
    for (let i = 2; i <= B.samples; i++) {
      const f = i / B.samples;
      const x = hx + (cx - hx) * f, z = hz + (cz - hz) * f, y = hy + (cy - hy) * f;
      let top = ground.height(x, z);
      if (river) top = Math.max(top, river.sample(x, z, probe, probe.segment).surfaceY);
      const over = top + (i === B.samples ? B.cameraClear : B.clear) - y;
      // Raising the camera by r raises this point of the line by r × f.
      if (over > 0) need = Math.max(need, over / f);
    }
    return need;
  }

  /** The tools' framings: fixed, following the smoothed raft. */
  private fixed(target: Vector3, yaw: number, aspect: number, dt: number, cut: boolean): void {
    const f = FIXED[this.mode as Exclude<CameraMode, 'follow'>];
    this.chase(target, RIVER_CAMERA.smooth.focus, dt, cut);
    const F = this.focus;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const pitch = MathUtils.degToRad(f.pitch);
    const back = Math.cos(pitch) * f.distance;
    const swung = yaw + MathUtils.degToRad(f.orbit);
    const bx = -Math.sin(swung), bz = -Math.cos(swung);
    const camera = this.camera;
    camera.position.set(F.x - bx * back, F.y + Math.sin(pitch) * f.distance, F.z - bz * back);
    // Straight down, up the screen is downstream.
    if (this.mode === 'top') camera.up.set(fx, 0, fz);
    else camera.up.set(0, 1, 0);
    camera.lookAt(F.x + fx * f.ahead, F.y, F.z + fz * f.ahead);
    this.fadeDistance = 0;
    this.lens(f.fov, aspect);
  }

  /** Moves the focus toward `goal` on three critically damped springs. */
  private chase(goal: Vector3, w: number, dt: number, cut: boolean): void {
    const F = this.focus, V = this.focusVel;
    if (cut) {
      F.copy(goal);
      V.set(0, 0, 0);
      return;
    }
    const sx: Spring = { x: F.x, v: V.x }, sy: Spring = { x: F.y, v: V.y }, sz: Spring = { x: F.z, v: V.z };
    F.set(spring(sx, goal.x, w, dt), spring(sy, goal.y, w, dt), spring(sz, goal.z, w, dt));
    V.set(sx.v, sy.v, sz.v);
  }

  private lens(fov: number, aspect: number): void {
    const camera = this.camera;
    if (camera.aspect === aspect && Math.abs(camera.fov - fov) < 1e-4) return;
    camera.aspect = aspect;
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }

  /** Feels the sim's new knocks and shakes the camera by the trauma left, on the sim's clock. */
  private shake(dt: number): void {
    const log = this.events;
    if (log) {
      if (log.all.length < this.seen) this.seen = 0;
      for (let i = this.seen; i < log.all.length; i++) {
        const e = log.all[i];
        if (e.type === 'hit') {
          this.lastHit = e;
          this.lastHitTrauma = hitTrauma(e);
          this.trauma += this.lastHitTrauma;
        } else if (e.type === 'break') {
          this.trauma += SHAKE.broken;
        }
      }
      this.seen = log.all.length;
      // Knocks within a moment of each other merge into the last hit, which can grow after it was felt.
      if (this.lastHit) {
        const t = hitTrauma(this.lastHit);
        if (t > this.lastHitTrauma) {
          this.trauma += t - this.lastHitTrauma;
          this.lastHitTrauma = t;
        }
      }
    }
    this.trauma = clamp01(this.trauma) - SHAKE.decay * dt;
    if (this.trauma <= 0) {
      this.trauma = 0;
      return;
    }
    if (this.still) return;
    const k = this.trauma * this.trauma * this.shakeScale;
    if (k <= 1e-4) return;
    // Smooth noise of the sim's clock: a few incommensurate waves, so it never repeats visibly.
    const t = this.clock;
    const n = (a: number, b: number, c: number) => 0.6 * Math.sin(t * a + c) + 0.4 * Math.sin(t * b + 1.7 * c);
    const deg = MathUtils.DEG2RAD;
    const camera = this.camera;
    camera.rotateY(SHAKE.yaw * deg * k * n(21.3, 34.1, 0.4));
    camera.rotateX(SHAKE.pitch * deg * k * n(25.7, 39.3, 1.9));
    camera.rotateZ(SHAKE.roll * deg * k * n(19.1, 31.7, 3.1));
    camera.translateX(SHAKE.offset * k * n(23.9, 36.7, 4.3));
    camera.translateY(SHAKE.offset * k * n(27.1, 41.9, 5.2));
  }
}
