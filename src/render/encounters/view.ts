// The encounters on screen (sim/encounters, Snapshot.encounters): the stranded otter on its rock and riding the raft,
// the otter family on their log and the thief swimming out, treasure crates adrift, the toll keeper's booth by its
// bridge, the trader's raft, and the rival courier rowing its own. It reads the snapshots and never writes to the sim.
//
// What it costs: each fixed thing is one merged mesh, the otters one instanced mesh per pose, the crates two, the
// rival's raft two (its oar moves), and the other bears one skinned mesh each, all in vertex colours. Only what is
// near the camera is drawn: the bears and otters within a stone's throw, fixed things within a bend or two.
import { Color, Euler, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BufferGeometry } from 'three';
import type { EncounterProp, NpcBear } from '../../sim/encounters/encounters.ts';
import type { OtterPose, OtterSnapshot } from '../../sim/encounters/otters.ts';
import { emptySample, type RiverField } from '../../sim/river/field.ts';
import { RIVAL, TRADER } from '../../sim/rules/encounters.ts';
import type { Snapshot } from '../../sim/sim.ts';
import { BearView } from '../bear/bearView.ts';
import { restingBear } from '../bear/snapshot.ts';
import type { Ground } from '../terrain.ts';
import { otterGeometries } from './otter.ts';
import { crateGeometries, familyLog, RIVAL_OAR, rivalOar, rivalRaft, riderRock, tollBooth, tollSign, traderRaft } from './props.ts';
import { hatGeometry, type HatKind } from './hats.ts';
import { rgb, type Rgb } from './shapes.ts';

type Encounters = Snapshot['encounters'];

/** m from the camera within which each kind is drawn. */
const NEAR = { fixed: 260, bear: 130, otter: 90, crate: 140 } as const;
/** How big the otters are drawn: a little over life size, so they read from the raft's camera. */
const OTTER_SIZE = 1.45;
/** The most otters and crates drawn at once. */
const MOST = { otters: 6, crates: 24 } as const;
/** m: how high the rival's deck stands over the water (as sim/encounters draws its bear). */
const RIVAL_DECK = 0.25;
/** The rival's stroke: rad each way, and strokes a second. */
const STROKE = { swing: 0.38, rate: 0.55 } as const;
/** s between waves while a bear keeps waving. */
const WAVE_EVERY = 2.4;

/** The other bears: their fur (times the bear's own), and a helmet in a colour (as it looks) or a hat over it. */
const NPC_LOOKS: Record<NpcBear['kind'], { fur: [number, number, number]; helmet?: Rgb; hat?: HatKind }> = {
  // A black bear in a red helmet: another courier, in the rival's colour.
  rival: { fur: [0.36, 0.34, 0.36], helmet: [0.86, 0.14, 0.11] },
  // A honey-coloured bear in a straw sun hat.
  trader: { fur: [2.3, 1.7, 1.0], hat: 'straw' },
  // A grizzled grey bear in a navy peaked cap with a gold badge.
  keeper: { fur: [1.5, 1.5, 1.62], hat: 'cap' },
};
/** bear.glb's main fur colour (linear). Under a hat the helmet is painted in it, times the bear's fur and a little
 * over (its darker shade shows at 0.4 of the tint), so what shows of it below the hat reads as the head's own. */
const FUR = [0.098, 0.063, 0.055] as const;

interface NpcLook {
  view: BearView | null;
  loading: boolean;
  act: NpcBear['act'];
  /** When it last started a wave (s of game time). */
  waved: number;
  tick: number;
}

interface PropLook {
  mesh: Mesh;
  x: number;
  z: number;
}

const m4 = new Matrix4();
const q4 = new Quaternion();
const e3 = new Euler(0, 0, 0, 'YXZ');
const p3 = new Vector3();
const s3 = new Vector3();

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export class EncountersView {
  /** Add this to the scene. */
  readonly group = new Group();
  private river: RiverField | null = null;
  private ground: Ground | null = null;
  private readonly sample = emptySample();
  /** The props array the fixed things were built for (the sim keeps one array a run). */
  private built: readonly EncounterProp[] | null = null;
  private fixed: PropLook[] = [];
  private readonly woodMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });
  /** Wet fur: sleek and a little glossy. */
  private readonly otterMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 0.42 });
  private readonly metalMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.75 });
  private readonly otterGeometries = otterGeometries();
  private readonly otters: Record<OtterPose, InstancedMesh>;
  private readonly crateGeometries = crateGeometries();
  private readonly crateWood: InstancedMesh;
  private readonly crateMetal: InstancedMesh;
  private readonly rival = new Group();
  private readonly rivalOar = new Group();
  private readonly rivalGeometries: BufferGeometry[] = [];
  private readonly npcs = new Map<NpcBear['kind'], NpcLook>();
  private readonly hats: BufferGeometry[] = [];
  private readonly bearModel: string;
  /**
   * The phone's budget (150 draws, and some views of the river take 148 alone): the small things (otters, crates, the
   * otters' rock and log) cast no shadows, each caster being a draw more, and the otter family sits still in its
   * log's mesh instead of in the otters' (its watchers only breathe and look about on bigger screens).
   */
  private readonly lean: boolean;
  private disposed = false;
  private readonly v = new Vector3();

  /**
   * `bearModel`: the bear's glTF, as View loads it; the other bears are drawn from it in their own colours. `lean`:
   * drawn to the phone's budget.
   */
  constructor(bearModel: string, lean = false) {
    this.bearModel = bearModel;
    this.lean = lean;
    const instanced = (geometry: BufferGeometry, material: MeshStandardMaterial, count: number) => {
      const mesh = new InstancedMesh(geometry, material, count);
      mesh.count = 0;
      mesh.castShadow = !lean;
      mesh.receiveShadow = true;
      // Instances move about the river: bound them by hand each frame instead.
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    };
    this.otters = {
      sit: instanced(this.otterGeometries.sit, this.otterMaterial, MOST.otters),
      swim: instanced(this.otterGeometries.swim, this.otterMaterial, MOST.otters),
      hop: instanced(this.otterGeometries.hop, this.otterMaterial, MOST.otters),
      dive: instanced(this.otterGeometries.dive, this.otterMaterial, MOST.otters),
    };
    this.crateWood = instanced(this.crateGeometries.wood, this.woodMaterial, MOST.crates);
    this.crateMetal = instanced(this.crateGeometries.metal, this.metalMaterial, MOST.crates);
    const raft = rivalRaft(RIVAL.size, RIVAL_DECK);
    const oar = rivalOar(RIVAL_DECK);
    this.rivalGeometries.push(raft, oar.geometry);
    const hull = new Mesh(raft, this.woodMaterial);
    const blade = new Mesh(oar.geometry, this.woodMaterial);
    for (const m of [hull, blade]) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
    this.rivalOar.add(blade);
    this.rivalOar.position.set(RIVAL_OAR.x, RIVAL_DECK + RIVAL_OAR.pivot, RIVAL_OAR.z);
    this.rivalOar.rotation.order = 'YXZ';
    this.rivalOar.rotation.x = oar.pitch;
    this.rival.add(hull, this.rivalOar);
    this.rival.visible = false;
    this.group.add(this.rival);
  }

  /** The river the encounters are on, and its ground (the booth stands on the bank). */
  setRiver(river: RiverField | null, ground: Ground | null): void {
    this.river = river;
    this.ground = ground;
    this.clearFixed();
  }

  /** Draws the encounters `alpha` of the way from `prev` to `next`; `time` is game seconds, `eye` the camera. */
  set(prev: Snapshot, next: Snapshot, alpha: number, dt: number, time: number, eye: Vector3): void {
    const a = prev.encounters, b = next.encounters;
    if (b.props !== this.built) this.buildFixed(b.props, b.otters);
    for (const f of this.fixed) f.mesh.visible = Math.hypot(f.x - eye.x, f.z - eye.z) < NEAR.fixed;
    this.setCrates(a, b, alpha, eye);
    this.setOtters(a, b, alpha, time, eye);
    this.setRival(a, b, alpha, time, eye);
    this.setBears(a, b, alpha, dt, time, next.tick, eye);
  }

  private setCrates(a: Encounters, b: Encounters, alpha: number, eye: Vector3): void {
    let n = 0;
    for (const c of b.crates) {
      if (n >= MOST.crates) break;
      const before = a.crates.find((x) => x.id === c.id) ?? c;
      p3.set(before.p[0] + (c.p[0] - before.p[0]) * alpha, before.p[1] + (c.p[1] - before.p[1]) * alpha, before.p[2] + (c.p[2] - before.p[2]) * alpha);
      if (Math.hypot(p3.x - eye.x, p3.z - eye.z) > NEAR.crate) continue;
      q4.fromArray(before.q).slerp(this.qb.fromArray(c.q), alpha);
      m4.compose(p3, q4, s3.set(1, 1, 1));
      this.crateWood.setMatrixAt(n, m4);
      this.crateMetal.setMatrixAt(n, m4);
      n++;
    }
    for (const mesh of [this.crateWood, this.crateMetal]) {
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private readonly qb = new Quaternion();

  /**
   * The otters, each in its pose's mesh, with a little life of its own: a sitting one breathes and looks about, a
   * swimming one bobs, a leaping one points along its arc, and one off with a parcel rolls through the water.
   */
  private setOtters(a: Encounters, b: Encounters, alpha: number, time: number, eye: Vector3): void {
    const counts: Record<OtterPose, number> = { sit: 0, swim: 0, hop: 0, dive: 0 };
    for (const o of b.otters) {
      if (o.still && this.lean) continue;
      const before: OtterSnapshot = a.otters.find((x) => x.id === o.id) ?? o;
      const x = before.x + (o.x - before.x) * alpha, z = before.z + (o.z - before.z) * alpha;
      if (Math.hypot(x - eye.x, z - eye.z) > NEAR.otter) continue;
      let y = before.y + (o.y - before.y) * alpha;
      let yaw = before.yaw + wrap(o.yaw - before.yaw) * alpha;
      let pitch = 0, roll = 0;
      const phase = time + o.id * 1.7;
      const pose = before.pose === o.pose || alpha > 0.5 ? o.pose : before.pose;
      if (pose === 'sit') {
        yaw += 0.22 * Math.sin(phase * 0.6);
        y += 0.008 * Math.sin(phase * 2.4);
      } else if (pose === 'swim') {
        y += 0.025 * Math.sin(phase * 3.1);
        roll = 0.06 * Math.sin(phase * 1.6);
      } else if (pose === 'hop') {
        const run = Math.hypot(o.x - before.x, o.z - before.z);
        pitch = Math.max(-0.7, Math.min(0.7, Math.atan2(o.y - before.y, Math.max(1e-3, run))));
      } else {
        const t = phase * 2.6;
        pitch = -0.4 * Math.sin(t);
        y += -0.09 * (1 - Math.cos(t)) * 0.5;
      }
      const k = counts[pose];
      if (k >= MOST.otters) continue;
      m4.compose(p3.set(x, y, z), q4.setFromEuler(e3.set(pitch, yaw, roll, 'YXZ')), s3.set(OTTER_SIZE, OTTER_SIZE, OTTER_SIZE));
      this.otters[pose].setMatrixAt(k, m4);
      counts[pose] = k + 1;
    }
    for (const pose of Object.keys(counts) as OtterPose[]) {
      const mesh = this.otters[pose];
      mesh.count = counts[pose];
      mesh.visible = counts[pose] > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** The rival's raft between the two ticks, rowing while it races. */
  private setRival(a: Encounters, b: Encounters, alpha: number, time: number, eye: Vector3): void {
    const r = b.rival;
    if (!r) {
      this.rival.visible = false;
      return;
    }
    const before = a.rival ?? r;
    const x = before.x + (r.x - before.x) * alpha, z = before.z + (r.z - before.z) * alpha;
    this.rival.visible = Math.hypot(x - eye.x, z - eye.z) < NEAR.bear;
    if (!this.rival.visible) return;
    this.rival.position.set(x, before.y + (r.y - before.y) * alpha, z);
    this.rival.rotation.set(0, before.yaw + wrap(r.yaw - before.yaw) * alpha, 0);
    const rowing = b.bears.some((n) => n.kind === 'rival' && n.act === 'row');
    this.rivalOar.rotation.y = rowing ? STROKE.swing * Math.sin(2 * Math.PI * STROKE.rate * time) : 0;
    this.rival.updateMatrixWorld(true);
  }

  /** The other bears: each made from the bear's model the first time it comes near, then drawn while it is near. */
  private setBears(a: Encounters, b: Encounters, alpha: number, dt: number, time: number, tick: number, eye: Vector3): void {
    for (const n of b.bears) {
      const before = a.bears.find((x) => x.kind === n.kind) ?? n;
      let x = before.x + (n.x - before.x) * alpha, z = before.z + (n.z - before.z) * alpha;
      let y = before.y + (n.y - before.y) * alpha;
      let yaw = before.yaw + wrap(n.yaw - before.yaw) * alpha;
      const near = Math.hypot(x - eye.x, z - eye.z) < NEAR.bear;
      let look = this.npcs.get(n.kind);
      if (!look) this.npcs.set(n.kind, (look = { view: null, loading: false, act: 'stand', waved: -1e9, tick: 0 }));
      if (!look.view) {
        if (near && !look.loading) this.loadBear(n.kind, look);
        continue;
      }
      const view = look.view;
      view.object.visible = near;
      if (!near) continue;
      const snap = restingBear();
      if (n.kind === 'rival') {
        // At its oar: forward of the post and to its right, as the bear stands at the raft's tiller.
        this.v.set(RIVAL_OAR.x + 0.45, RIVAL_DECK, RIVAL_OAR.z - 0.47).applyMatrix4(this.rival.matrixWorld);
        ({ x, y, z } = this.v);
        yaw = this.rival.rotation.y;
        if (n.act === 'row') {
          snap.state = 'station';
          snap.station = { sweep: this.rivalOar.rotation.y };
        }
      } else if (n.kind === 'keeper' && this.ground) {
        // On the booth's floor, which stands on the bank (the sim knows only the river).
        y = this.ground.height(n.x, n.z);
      }
      snap.tick = look.tick = Math.max(look.tick + 1, tick);
      snap.x = x;
      snap.y = y;
      snap.z = z;
      snap.yaw = yaw;
      if (n.act === 'wave' && (look.act !== 'wave' || time - look.waved > WAVE_EVERY)) {
        view.animator.emote('Wave');
        look.waved = time;
      }
      look.act = n.act;
      view.update(snap, snap, 1, dt, null);
    }
    for (const [kind, look] of this.npcs) {
      if (look.view && !b.bears.some((n) => n.kind === kind)) look.view.object.visible = false;
    }
  }

  private loadBear(kind: NpcBear['kind'], look: NpcLook): void {
    look.loading = true;
    const style = NPC_LOOKS[kind];
    const fur = new Color(style.fur[0], style.fur[1], style.fur[2]);
    const helmet = style.helmet ? rgb(style.helmet) : new Color(FUR[0] * fur.r * 1.3, FUR[1] * fur.g * 1.3, FUR[2] * fur.b * 1.3);
    BearView.load(this.bearModel, helmet, fur).then((view) => {
      if (this.disposed) {
        view.dispose();
        return;
      }
      look.view = view;
      view.object.visible = false;
      if (style.hat) {
        const geometry = hatGeometry(style.hat);
        this.hats.push(geometry);
        const hat = new Mesh(geometry, this.woodMaterial);
        hat.castShadow = true;
        view.wear(hat);
      }
      if (kind === 'rival') {
        // Its paws on its own oar, its feet on its deck.
        view.gripsAt = (out) => {
          this.rivalOar.updateWorldMatrix(true, false);
          out.L.set(0, 0, -RIVAL_OAR.inboard * 0.98).applyMatrix4(this.rivalOar.matrixWorld);
          out.R.set(0, 0, -RIVAL_OAR.inboard * 0.74).applyMatrix4(this.rivalOar.matrixWorld);
          return true;
        };
        view.groundAt = () => this.rival.position.y + RIVAL_DECK;
      }
      this.group.add(view.object);
    }).catch(() => {
      // No model (a page without one): the other bears are simply not drawn.
    });
  }

  /** The fixed things for a run's props: built once, each where the sim put it. */
  private buildFixed(props: readonly EncounterProp[], otters: readonly OtterSnapshot[]): void {
    this.clearFixed();
    this.built = props;
    const river = this.river;
    if (!river) return;
    props.forEach((prop, k) => {
      let geometry: BufferGeometry;
      let y = prop.y, yaw = prop.yaw;
      river.sample(prop.x, prop.z, this.sample);
      const side: 1 | -1 = this.sample.d >= 0 ? 1 : -1;
      if (prop.kind === 'rock') geometry = riderRock(k + 11);
      else if (prop.kind === 'log') geometry = familyLog();
      else if (prop.kind === 'booth') {
        geometry = tollBooth();
        if (this.ground) y = this.ground.height(prop.x, prop.z);
        // Open toward the river: facing the centreline.
        const c = river.centre(this.sample.s);
        yaw = Math.atan2(-(c.x - prop.x), -(c.z - prop.z));
      } else {
        // The bank is right of downstream when the raft lies right of the centreline; the frame faces downstream.
        geometry = traderRaft(side, TRADER.half, TRADER.above);
      }
      const small = prop.kind === 'rock' || prop.kind === 'log';
      const place = new Matrix4().compose(p3.set(prop.x, y, prop.z), q4.setFromEuler(e3.set(0, yaw, 0)), s3.set(1, 1, 1));
      if (prop.kind === 'log' && this.lean) geometry = this.withFamily(geometry, place, otters);
      this.addFixed(geometry, place, prop.x, prop.z, small);
      if (prop.kind !== 'booth') return;
      // The bridge it keeps: dressed with a sign and bunting on its upstream rail.
      const bridge = river.bridges.reduce<typeof river.bridges[number] | null>((best, b) =>
        !best || Math.hypot(b.x - prop.x, b.z - prop.z) < Math.hypot(best.x - prop.x, best.z - prop.z) ? b : best, null);
      if (!bridge) return;
      const rail = new Matrix4().makeBasis(p3.set(-bridge.tz, 0, bridge.tx), new Vector3(0, 1, 0), new Vector3(-bridge.tx, 0, -bridge.tz))
        .setPosition(bridge.x, bridge.under, bridge.z);
      this.addFixed(tollSign(bridge.halfWidth, bridge.thick, bridge.wide), rail, bridge.x, bridge.z);
    });
  }

  /** The log with the still otters sitting on it, in one geometry in the log's frame `place` (the lean drawing). */
  private withFamily(log: BufferGeometry, place: Matrix4, otters: readonly OtterSnapshot[]): BufferGeometry {
    const parts = [log];
    const toLog = place.clone().invert();
    for (const o of otters) {
      if (!o.still) continue;
      m4.compose(p3.set(o.x, o.y, o.z), q4.setFromEuler(e3.set(0, o.yaw, 0)), s3.set(OTTER_SIZE, OTTER_SIZE, OTTER_SIZE)).premultiply(toLog);
      parts.push(this.otterGeometries.sit.clone().applyMatrix4(m4));
    }
    if (parts.length === 1) return log;
    const merged = mergeGeometries(parts);
    for (const g of parts) g.dispose();
    merged.computeBoundingSphere();
    return merged;
  }

  private addFixed(geometry: BufferGeometry, matrix: Matrix4, x: number, z: number, small = false): void {
    const mesh = new Mesh(geometry, this.woodMaterial);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(matrix);
    mesh.castShadow = !small || !this.lean;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.fixed.push({ mesh, x, z });
  }

  private clearFixed(): void {
    for (const f of this.fixed) {
      this.group.remove(f.mesh);
      f.mesh.geometry.dispose();
    }
    this.fixed = [];
    this.built = null;
  }

  dispose(): void {
    this.disposed = true;
    this.clearFixed();
    for (const look of this.npcs.values()) look.view?.dispose();
    this.npcs.clear();
    for (const g of [...Object.values(this.otterGeometries), this.crateGeometries.wood, this.crateGeometries.metal, ...this.rivalGeometries, ...this.hats]) g.dispose();
    for (const m of [...Object.values(this.otters), this.crateWood, this.crateMetal]) m.dispose();
    this.woodMaterial.dispose();
    this.otterMaterial.dispose();
    this.metalMaterial.dispose();
    this.group.removeFromParent();
  }
}
