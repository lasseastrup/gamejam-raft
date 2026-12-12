// The bear's stand-in until M2 brings the rigged bear: a brown capsule with a snout and round ears, standing upright
// on the deck (it balances, whatever the raft does) and facing the way it last walked.
import { CapsuleGeometry, Color, Group, Mesh, MeshStandardMaterial, SphereGeometry, type Vector3 } from 'three';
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

  /** Stands it with its feet at `feet` (world), facing `yaw`. */
  place(feet: Vector3, yaw: number): void {
    this.group.position.copy(feet);
    this.group.rotation.set(0, yaw, 0);
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of Object.values(this.materials)) m.dispose();
  }
}
