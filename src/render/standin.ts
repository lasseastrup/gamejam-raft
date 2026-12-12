// The bear's stand-in until M2 brings the rigged bear: a brown capsule with a snout and round ears, standing upright
// (it balances, whatever the raft does) where the sim's bear is and facing its way. On its belly in a dive or a
// slide, on its side when knocked down.
import { CapsuleGeometry, Color, Group, Mesh, MeshStandardMaterial, type Object3D, SphereGeometry, Vector3 } from 'three';
import type { BearSnapshot } from '../sim/bear/types.ts';
import { BEAR } from '../sim/rules/bear.ts';

export class StandIn {
  readonly group = new Group();
  private readonly geometries = [
    new CapsuleGeometry(BEAR.radius, BEAR.height - 2 * BEAR.radius, 6, 16),
    new SphereGeometry(1, 16, 12),
  ];
  private readonly materials = {
    fur: new MeshStandardMaterial({ color: new Color(0.22, 0.13, 0.07), roughness: 0.95 }),
    muzzle: new MeshStandardMaterial({ color: new Color(0.42, 0.3, 0.19), roughness: 0.9 }),
    dark: new MeshStandardMaterial({ color: new Color(0.02, 0.015, 0.012), roughness: 0.4 }),
  };

  constructor() {
    const [capsule, sphere] = this.geometries;
    const body = new Mesh(capsule, this.materials.fur);
    body.position.y = BEAR.height / 2;
    const part = (material: MeshStandardMaterial, x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
      const m = new Mesh(sphere, material);
      m.position.set(x, y, z);
      m.scale.set(sx, sy, sz);
      return m;
    };
    // Forward is -z, as everywhere.
    const head = BEAR.height - BEAR.radius;
    this.group.add(
      body,
      part(this.materials.muzzle, 0, head - 0.06, -0.3, 0.13, 0.1, 0.13),
      part(this.materials.dark, 0, head - 0.02, -0.42, 0.04, 0.035, 0.03),
      part(this.materials.dark, 0.12, head + 0.08, -0.29, 0.03, 0.03, 0.02),
      part(this.materials.dark, -0.12, head + 0.08, -0.29, 0.03, 0.03, 0.02),
      part(this.materials.fur, 0.2, head + 0.27, -0.04, 0.09, 0.09, 0.05),
      part(this.materials.fur, -0.2, head + 0.27, -0.04, 0.09, 0.09, 0.05),
    );
    this.group.traverse((o) => {
      if (o instanceof Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
  }

  private readonly feet = new Vector3();

  /** Stands it with its feet at `feet` (world), facing `yaw`. */
  place(feet: Vector3, yaw: number): void {
    this.group.position.copy(feet);
    this.group.rotation.set(0, yaw, 0);
  }

  /**
   * Puts it `alpha` of the way from `a` to `b`. Riding the raft in both (its body's handle is `raftHandle`), it is
   * placed on the drawn raft (`raft`, already posed for this frame), so it stays exactly on the deck however fast the
   * raft moves; anywhere else it moves through the world.
   */
  follow(a: BearSnapshot, b: BearSnapshot, alpha: number, raft: Object3D, raftHandle: number): void {
    let yaw: number;
    if (a.groundBody === raftHandle && b.groundBody === raftHandle) {
      this.feet.set(a.lx + (b.lx - a.lx) * alpha, a.ly + (b.ly - a.ly) * alpha, a.lz + (b.lz - a.lz) * alpha);
      raft.localToWorld(this.feet);
      // The raft's yaw: its forward (-z) in the world is minus its matrix's third column.
      const e = raft.matrixWorld.elements;
      const ry = Math.atan2(e[8], e[10]);
      yaw = ry + a.lyaw + turn(b.lyaw - a.lyaw) * alpha;
    } else {
      this.feet.set(a.x + (b.x - a.x) * alpha, a.y + (b.y - a.y) * alpha, a.z + (b.z - a.z) * alpha);
      yaw = a.yaw + turn(b.yaw - a.yaw) * alpha;
    }
    this.place(this.feet, yaw);
    // A rough pose for what the capsule cannot show standing.
    if (b.state === 'dive' || b.state === 'slide') {
      this.group.rotateX(-1.35);
      this.group.position.y += BEAR.radius * 0.6;
    } else if (b.state === 'stunned' && b.phase === 'down') {
      this.group.rotateZ(1.4);
      this.group.position.y += BEAR.radius * 0.6;
    }
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of Object.values(this.materials)) m.dispose();
  }
}

/** An angle difference brought into (-π, π]. */
function turn(d: number): number {
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return d;
}
