// The playground's world (docs/PLAYTESTING.md §7): ground with steps, boxes, ramps and docks at several heights, a
// pool with a shallow end, a drifting, turning, rocking platform that stands in for the raft (with a tiller at its
// stern), and packages to carry, throw and catch. Rapier holds the bodies; each has a three.js mesh.
import {
  BoxGeometry, Color, CylinderGeometry, GridHelper, Group, type LineBasicMaterial, Matrix4, Mesh, MeshStandardMaterial,
  PlaneGeometry, Quaternion, Vector3,
} from 'three';
import { DT } from '../../src/sim/core/time.ts';
import { type Collider, RAPIER, type RigidBody, type World } from '../../src/sim/physics/rapier.ts';

export const WATER_Y = -0.35;
const POOL = { x0: -16, x1: -2, z0: -12, z1: 4, floor: -2.4 };
const SHELF = { x0: -16, x1: -13, top: -1.1 };
/** The platform: a 3 × 4 m deck of logs, its top this far above the water. */
const DECK = { halfX: 1.5, halfZ: 2, thick: 0.4, freeboard: 0.25, logRadius: 0.2 };
/** The tiller at the platform's stern (as the raft's, src/render/raft.ts): post, pivot height, oar pitch, inboard. */
const TILLER = { z: 1.95, pivot: 0.72, pitch: (30 * Math.PI) / 180, inboard: 0.95, swing: 0.45 };

export interface Hit {
  point: Vector3;
  normal: Vector3;
  collider: Collider;
  /** The Rapier handle of the body hit, or -1 for the fixed world. */
  body: number;
}

export interface PackSpec {
  kind: 'letters' | 'parcel' | 'crate';
  size: [number, number, number];
  mass: number;
  color: Color;
}

export const PACKS: Record<PackSpec['kind'], PackSpec> = {
  letters: { kind: 'letters', size: [0.34, 0.14, 0.26], mass: 2, color: new Color(0.93, 0.9, 0.82) },
  parcel: { kind: 'parcel', size: [0.42, 0.36, 0.42], mass: 6, color: new Color(0.62, 0.45, 0.27) },
  crate: { kind: 'crate', size: [0.62, 0.55, 0.62], mass: 30, color: new Color(0.45, 0.31, 0.18) },
};

export interface Pack {
  id: number;
  spec: PackSpec;
  body: RigidBody;
  collider: Collider;
  mesh: Mesh;
  carried: boolean;
  /** Last tick's pose, for drawing between ticks. */
  prevP: Vector3;
  prevQ: Quaternion;
  home: Vector3;
}

const mat = (r: number, g: number, b: number, rough = 0.9) => new MeshStandardMaterial({ color: new Color(r, g, b), roughness: rough });

/** The platform's pose at time t, from a slow loop round the pool with a turn, a rock and a bob of its own. */
function platformPose(t: number, steer: number, p: Vector3, q: Quaternion): void {
  const w = (2 * Math.PI) / 48;
  p.set(-9 + 2.2 * Math.cos(w * t), WATER_Y + DECK.freeboard + 0.035 * Math.sin((2 * Math.PI * t) / 2.9), -4 + 2.2 * Math.sin(w * t));
  const yaw = 0.35 * Math.sin(0.13 * t) + steer;
  const pitch = ((3.5 * Math.PI) / 180) * Math.sin((2 * Math.PI * t) / 3.3);
  const roll = ((4.5 * Math.PI) / 180) * Math.sin((2 * Math.PI * t) / 2.6 + 1);
  const qy = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw);
  const qx = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), pitch);
  const qz = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), roll);
  q.copy(qy).multiply(qx).multiply(qz);
}

export class Platform {
  readonly body: RigidBody;
  readonly collider: Collider;
  readonly group = new Group();
  readonly oar = new Group();
  readonly p = new Vector3();
  readonly q = new Quaternion();
  readonly prevP = new Vector3();
  readonly prevQ = new Quaternion();
  /** Its motion over the last tick at a point, for riding: the pose before and after. */
  readonly lastP = new Vector3();
  readonly lastQ = new Quaternion();
  /** The oar's sweep (rad, + to the bear's left when it faces the bow) and where the stick wants it. */
  sweep = 0;
  sweepWant = 0;
  steer = 0;
  rocking = true;
  time = 0;

  constructor(world: World) {
    platformPose(0, 0, this.p, this.q);
    this.prevP.copy(this.p);
    this.prevQ.copy(this.q);
    this.lastP.copy(this.p);
    this.lastQ.copy(this.q);
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(this.p.x, this.p.y, this.p.z).setRotation(this.q),
    );
    this.collider = world.createCollider(
      RAPIER.ColliderDesc.cuboid(DECK.halfX, DECK.thick / 2, DECK.halfZ).setTranslation(0, -DECK.thick / 2, 0).setFriction(1),
      this.body,
    );
    // Logs along its length, lashed; a beam across each end; the tiller at the stern.
    const log = new CylinderGeometry(DECK.logRadius, DECK.logRadius, DECK.halfZ * 2, 12);
    const logMat = mat(0.47, 0.33, 0.2);
    const pitch = (DECK.halfX * 2) / 8;
    for (let i = 0; i < 8; i++) {
      const m = new Mesh(log, i % 2 ? logMat : mat(0.43, 0.3, 0.18));
      m.rotation.x = Math.PI / 2;
      m.position.set(-DECK.halfX + pitch * (i + 0.5), -DECK.logRadius, 0);
      m.castShadow = m.receiveShadow = true;
      this.group.add(m);
    }
    for (const z of [-DECK.halfZ + 0.25, DECK.halfZ - 0.25]) {
      const beam = new Mesh(new BoxGeometry(DECK.halfX * 2 + 0.1, 0.08, 0.14), mat(0.3, 0.22, 0.14));
      beam.position.set(0, -0.36, z);
      this.group.add(beam);
    }
    const post = new Mesh(new BoxGeometry(0.12, 0.78, 0.12), mat(0.3, 0.22, 0.14));
    post.position.set(0, 0.39, TILLER.z);
    post.castShadow = true;
    const length = 3.2;
    const shaft = new Mesh(new CylinderGeometry(0.035, 0.035, length, 8), mat(0.4, 0.25, 0.12, 0.7));
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = length / 2 - TILLER.inboard;
    const blade = new Mesh(new BoxGeometry(0.04, 0.3, 0.9), mat(0.4, 0.25, 0.12, 0.7));
    blade.position.z = length - TILLER.inboard - 0.4;
    this.oar.add(shaft, blade);
    this.oar.position.set(0, TILLER.pivot, TILLER.z);
    this.oar.rotation.order = 'YXZ';
    this.group.add(post, this.oar);
  }

  /** One tick: the next pose, kept for riding and drawing. */
  step(): void {
    this.time += DT;
    this.prevP.copy(this.p);
    this.prevQ.copy(this.q);
    this.lastP.copy(this.p);
    this.lastQ.copy(this.q);
    this.sweep += Math.max(-6 * DT, Math.min(6 * DT, this.sweepWant - this.sweep));
    // The oar steers it a little: the stand-in for the raft's tiller.
    this.steer -= this.sweep * 0.25 * DT;
    platformPose(this.rocking ? this.time : 0, this.steer, this.p, this.q);
    this.body.setNextKinematicTranslation(this.p);
    this.body.setNextKinematicRotation(this.q);
  }

  /** The deck's frame (origin at the middle of its top, x right, z to the stern) between two ticks. */
  matrixAt(alpha: number, out: Matrix4): Matrix4 {
    const p = new Vector3().lerpVectors(this.prevP, this.p, alpha);
    const q = new Quaternion().slerpQuaternions(this.prevQ, this.q, alpha);
    return out.compose(p, q, new Vector3(1, 1, 1));
  }

  /** A point given in the deck's frame, in the world now. */
  toWorld(local: Vector3, out = new Vector3()): Vector3 {
    return out.copy(local).applyQuaternion(this.q).add(this.p);
  }

  /** A world point in the deck's frame now. */
  toLocal(world: Vector3, out = new Vector3()): Vector3 {
    return out.copy(world).sub(this.p).applyQuaternion(this.q.clone().invert());
  }

  /** The deck's yaw now (the sim's convention: 0 faces -z). */
  yaw(q = this.q): number {
    const f = new Vector3(0, 0, -1).applyQuaternion(q);
    return Math.atan2(-f.x, -f.z);
  }

  /** The top of the logs under a point of the deck's frame (they are round: the foot IK puts paws on them). */
  logTop(lx: number): number {
    const r = DECK.logRadius;
    const pitch = (DECK.halfX * 2) / 8;
    const i = Math.min(7, Math.max(0, Math.floor((lx + DECK.halfX) / pitch)));
    const cx = -DECK.halfX + pitch * (i + 0.5);
    const d = Math.min(Math.abs(lx - cx), r);
    return -(r - Math.sqrt(r * r - d * d)) * 0.6;
  }

  /** Where the bear stands to work the tiller, in the deck's frame, facing the bow; and the oar's two grips. It stands
   * beside the shaft and behind the handle, so the handle is in front of its chest: closer, the shaft runs into its
   * round side. */
  station(): { spot: Vector3; yaw: number } {
    return { spot: new Vector3(0.45, 0, TILLER.z - 0.47), yaw: 0 };
  }

  grips(sweep = this.sweep): { L: Vector3; R: Vector3 } {
    const point = (inboard: number) => {
      const v = new Vector3(0, Math.sin(TILLER.pitch) * inboard, -Math.cos(TILLER.pitch) * inboard);
      v.applyAxisAngle(new Vector3(0, 1, 0), sweep);
      return v.add(new Vector3(0, TILLER.pivot, TILLER.z));
    };
    return { L: point(TILLER.inboard * 0.98), R: point(TILLER.inboard * 0.74) };
  }

  /** Draws it `alpha` of the way through the tick. */
  sync(alpha: number): void {
    this.group.position.lerpVectors(this.prevP, this.p, alpha);
    this.group.quaternion.slerpQuaternions(this.prevQ, this.q, alpha);
    this.oar.rotation.set(TILLER.pitch, this.sweep, 0);
  }
}

export class PlayWorld {
  readonly world: World;
  readonly scene = new Group();
  readonly platform: Platform;
  readonly packs: Pack[] = [];
  private readonly fixed: Collider[] = [];

  constructor() {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = DT;
    this.build();
    this.platform = new Platform(this.world);
    this.scene.add(this.platform.group);
    this.addPacks();
  }

  /** A fixed box: a collider and its mesh. */
  private box(cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, color: MeshStandardMaterial, rotX = 0): void {
    const q = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), rotX);
    const c = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(cx, cy, cz).setRotation(q).setFriction(0.9),
    );
    this.fixed.push(c);
    const m = new Mesh(new BoxGeometry(hx * 2, hy * 2, hz * 2), color);
    m.position.set(cx, cy, cz);
    m.quaternion.copy(q);
    m.castShadow = m.receiveShadow = true;
    this.scene.add(m);
  }

  private build(): void {
    const ground = mat(0.62, 0.66, 0.55);
    const tile = mat(0.34, 0.55, 0.58);
    const stone = mat(0.6, 0.58, 0.52);
    const wood = mat(0.5, 0.36, 0.22);
    const dark = mat(0.36, 0.27, 0.18);
    // Ground round the pool, 3 m deep so the pool has walls.
    this.box(-23, -1.5, 0, 7, 1.5, 30, ground);
    this.box(14, -1.5, 0, 16, 1.5, 30, ground);
    this.box(-9, -1.5, -21, 7, 1.5, 9, ground);
    this.box(-9, -1.5, 17, 7, 1.5, 13, ground);
    this.box(-9, POOL.floor - 0.3, -4, 7, 0.3, 8, tile);
    this.box((SHELF.x0 + SHELF.x1) / 2, (SHELF.top + POOL.floor) / 2, -4, (SHELF.x1 - SHELF.x0) / 2, (SHELF.top - POOL.floor) / 2, 8, tile);
    // Docks over the water at the ground's level, 0.6 m up and 1.2 m up, on posts.
    const docks: [number, number, number, number, number][] = [[-3.5, 0, -11, 1.5, 1], [-9.5, 0.6, -11, 1.5, 1], [-6.5, 1.2, 3, 1.5, 1]];
    for (const [x, top, z, hx, hz] of docks) {
      this.box(x, top - 0.1, z, hx, 0.1, hz, wood);
      for (const sx of [-1, 1]) {
        const h = top - POOL.floor;
        this.box(x + sx * (hx - 0.15), POOL.floor + h / 2, z + (z < 0 ? 1 : -1) * (hz - 0.15), 0.1, h / 2 - 0.1, 0.1, dark);
      }
    }
    // Steps up to a landing 1.2 m high, which drops off at its back (to teeter at).
    for (let i = 0; i < 6; i++) {
      const top = 0.2 * (i + 1);
      this.box(4.2, top / 2, -2 - 0.45 * i - 0.225, 1.2, top / 2, 0.225, stone);
    }
    this.box(4.2, 0.6, -5.7, 1.2, 0.6, 1, stone);
    // Boxes to jump on, grab and climb: 0.5, 0.9, 1.15 (Climb_Low's height), 1.5 (a hang) and 2 m.
    [0.5, 0.9, 1.15, 1.5, 2].forEach((h, i) => this.box(8 + 2.6 * i, h / 2, 3, 0.8, h / 2, 0.8, i % 2 ? wood : stone));
    // Ramps of 15° and 25° up to blocks.
    for (const [x, deg] of [[10, 15], [16, 25]] as const) {
      const a = (deg * Math.PI) / 180;
      const len = 4;
      const h = len * Math.sin(a);
      this.box(x, (h / 2) - 0.1 / Math.cos(a) + 0.02, -8, 1.2, 0.1, len / 2, stone, a);
      this.box(x, h / 2, -10 - len * Math.cos(a) / 2 + 0.6, 1.2, h / 2, 1, stone);
    }
    // The water, and a grid on the ground for judging motion in pictures.
    const water = new Mesh(new PlaneGeometry(POOL.x1 - POOL.x0, POOL.z1 - POOL.z0), new MeshStandardMaterial({
      color: new Color(0.12, 0.36, 0.42), roughness: 0.15, transparent: true, opacity: 0.72,
    }));
    water.rotation.x = -Math.PI / 2;
    water.position.set((POOL.x0 + POOL.x1) / 2, WATER_Y, (POOL.z0 + POOL.z1) / 2);
    water.receiveShadow = true;
    this.scene.add(water);
    const grid = new GridHelper(60, 60, 0x6e7a66, 0x8b957f);
    grid.position.y = 0.003;
    const lines = grid.material as LineBasicMaterial;
    lines.transparent = true;
    lines.opacity = 0.5;
    this.scene.add(grid);
  }

  private addPacks(): void {
    const kinds: [PackSpec['kind'], number, number, number][] = [
      ['letters', 2.2, 0, -0.6], ['parcel', 2.3, 0, 0.8], ['crate', 2.6, 0, 2.4], ['parcel', 1.2, 0, 3.4],
      ['letters', -0.8, 0, 3.6], ['parcel', 8, 0.5, 3], ['parcel', 13.2, 1.15, 3],
    ];
    for (const [kind, x, y, z] of kinds) this.addPack(PACKS[kind], new Vector3(x, y + PACKS[kind].size[1] / 2 + 0.01, z));
  }

  addPack(spec: PackSpec, at: Vector3): Pack {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(at.x, at.y, at.z).setLinearDamping(0.05).setAngularDamping(0.3).setCcdEnabled(true),
    );
    const [sx, sy, sz] = spec.size;
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2).setMass(spec.mass).setFriction(0.8).setRestitution(0.1),
      body,
    );
    const mesh = new Mesh(new BoxGeometry(sx, sy, sz), new MeshStandardMaterial({ color: spec.color, roughness: 0.85 }));
    mesh.castShadow = mesh.receiveShadow = true;
    // Tape round parcels and crates, so they read as packages.
    if (spec.kind !== 'letters') {
      const tape = new Mesh(new BoxGeometry(sx * 1.01, sy * 1.01, 0.07), mat(0.85, 0.78, 0.55));
      mesh.add(tape);
    }
    this.scene.add(mesh);
    const pack: Pack = {
      id: this.packs.length, spec, body, collider, mesh, carried: false, prevP: at.clone(), prevQ: new Quaternion(), home: at.clone(),
    };
    this.packs.push(pack);
    return pack;
  }

  /** One tick of everything but the bear: the platform moves, the packages fall, float and are pushed. */
  step(): void {
    for (const p of this.packs) {
      const t = p.body.translation();
      const r = p.body.rotation();
      p.prevP.set(t.x, t.y, t.z);
      p.prevQ.set(r.x, r.y, r.z, r.w);
      if (p.carried) continue;
      // The pool floats them: a lift for the share under water, and the water's drag.
      const half = p.spec.size[1] / 2;
      const under = Math.min(1, Math.max(0, (WATER_Y - (t.y - half)) / (2 * half)));
      if (under > 0 && this.inPool(t.x, t.z)) {
        const vol = p.spec.size[0] * p.spec.size[1] * p.spec.size[2];
        const lift = Math.min(vol * 1000 * 9.81 * under, p.spec.mass * 9.81 * 1.6);
        p.body.applyImpulse({ x: 0, y: lift * DT, z: 0 }, true);
        const v = p.body.linvel();
        const k = Math.min(1, 2.5 * under * DT);
        p.body.setLinvel({ x: v.x * (1 - k), y: v.y * (1 - k), z: v.z * (1 - k) }, true);
      }
      // One that fell out of the world comes back home.
      if (t.y < -10) {
        p.body.setTranslation(p.home, true);
        p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      }
    }
    this.platform.step();
    this.world.step();
  }

  inPool(x: number, z: number): boolean {
    return x > POOL.x0 && x < POOL.x1 && z > POOL.z0 && z < POOL.z1;
  }

  /** The water at a point: its surface and how deep it is to the floor. */
  waterAt(x: number, z: number): { surface: number; depth: number } | null {
    if (!this.inPool(x, z)) return null;
    const floor = x < SHELF.x1 ? SHELF.top : POOL.floor;
    return { surface: WATER_Y, depth: WATER_Y - floor };
  }

  private handle(c: Collider): number {
    const b = c.parent();
    return b && !b.isFixed() ? b.handle : -1;
  }

  /** The first surface straight down from a point. */
  castDown(x: number, y: number, z: number, length: number, exclude?: Collider, skip?: (c: Collider) => boolean): Hit | null {
    const ray = new RAPIER.Ray({ x, y, z }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRayAndGetNormal(ray, length, true, undefined, undefined, exclude, undefined, skip ? (c) => !skip(c) : undefined);
    if (!hit) return null;
    return {
      point: new Vector3(x, y - hit.timeOfImpact, z), normal: new Vector3(hit.normal.x, hit.normal.y, hit.normal.z),
      collider: hit.collider, body: this.handle(hit.collider),
    };
  }

  /** The first surface along a ray. */
  cast(from: Vector3, dir: Vector3, length: number, exclude?: Collider, skip?: (c: Collider) => boolean): Hit | null {
    const ray = new RAPIER.Ray(from, dir);
    const hit = this.world.castRayAndGetNormal(ray, length, true, undefined, undefined, exclude, undefined, skip ? (c) => !skip(c) : undefined);
    if (!hit) return null;
    return {
      point: from.clone().addScaledVector(dir, hit.timeOfImpact), normal: new Vector3(hit.normal.x, hit.normal.y, hit.normal.z),
      collider: hit.collider, body: this.handle(hit.collider),
    };
  }

  isPack(c: Collider): Pack | undefined {
    return this.packs.find((p) => p.collider.handle === c.handle);
  }

  /** The ground under a world point as a paw would stand on it (the platform's round logs), for the foot IK. */
  groundAt(x: number, z: number, from: number, exclude?: Collider): number | null {
    const hit = this.castDown(x, from + 0.6, z, 1.6, exclude, (c) => !!this.isPack(c));
    if (!hit) return null;
    if (hit.collider.handle === this.platform.collider.handle) {
      const local = this.platform.toLocal(hit.point);
      // A paw is about 14 cm across: it rests on the higher of the logs under it.
      const top = Math.max(this.platform.logTop(local.x - 0.07), this.platform.logTop(local.x + 0.07));
      return this.platform.toWorld(new Vector3(local.x, top, local.z)).y;
    }
    return hit.point.y;
  }

  /** Draws everything `alpha` of the way through the tick. */
  sync(alpha: number): void {
    this.platform.sync(alpha);
    for (const p of this.packs) {
      if (p.carried) continue;
      const t = p.body.translation();
      const r = p.body.rotation();
      p.mesh.position.lerpVectors(p.prevP, new Vector3(t.x, t.y, t.z), alpha);
      p.mesh.quaternion.slerpQuaternions(p.prevQ, new Quaternion(r.x, r.y, r.z, r.w), alpha);
    }
  }

  /** Every package back where it started. */
  resetPacks(): void {
    for (const p of this.packs) {
      p.carried = false;
      p.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
      p.body.setTranslation(p.home, true);
      p.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      p.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      p.prevP.copy(p.home);
      p.prevQ.identity();
    }
  }

  get fixedColliders(): readonly Collider[] {
    return this.fixed;
  }
}
