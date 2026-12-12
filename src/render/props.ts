// Trees and rocks along the banks: chunky shapes that give the river its scale. Drawn instanced, placed by a seeded
// render-only stream so a seed always looks the same, and never inside the channel. The boulders in the channel are
// the sim's (RiverField.boulders): each is drawn where the raft would hit it, from the bed to above the surface.
import {
  BufferGeometry, Color, ConeGeometry, CylinderGeometry, Float32BufferAttribute, Group, IcosahedronGeometry,
  InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Rng } from '../sim/core/rng.ts';
import { emptySample, type RiverField } from '../sim/river/field.ts';
import { buildDocks } from './docks.ts';
import type { Ground } from './terrain.ts';
import { extendedCentre } from './water.ts';

function paint(g: BufferGeometry, color: Color, shadeTop = 0): BufferGeometry {
  const pos = g.getAttribute('position');
  const colors: number[] = [];
  g.computeBoundingBox();
  const box = g.boundingBox!;
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) - box.min.y) / Math.max(1e-6, box.max.y - box.min.y);
    const k = 1 + shadeTop * (t - 0.5);
    colors.push(color.r * k, color.g * k, color.b * k);
  }
  g.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return g;
}

/** A tall stylized pine, 1 m tall at scale 1, its base at the origin. */
function pineGeometry(): BufferGeometry {
  const trunk = paint(new CylinderGeometry(0.035, 0.05, 0.3, 7).translate(0, 0.15, 0), new Color(0.3, 0.2, 0.12));
  const tiers = [
    { r: 0.24, h: 0.42, y: 0.38 },
    { r: 0.19, h: 0.36, y: 0.58 },
    { r: 0.13, h: 0.3, y: 0.78 },
  ].map((t, i) => paint(new ConeGeometry(t.r, t.h, 9, 1).translate(0, t.y, 0), new Color(0.1 + i * 0.012, 0.25 + i * 0.02, 0.12), 0.5));
  // The parts keep their own smooth normals; recomputing them on the merged, unindexed mesh would facet it.
  return mergeGeometries([trunk, ...tiers].map((g) => g.toNonIndexed()));
}

/** A rounded, lumpy boulder about 1 m across. */
function rockGeometry(rng: Rng): BufferGeometry {
  const g = new IcosahedronGeometry(0.5, 1);
  const pos = g.getAttribute('position');
  const v = new Vector3();
  // Push shared corners by the same amount: key by rounded position, so the surface stays closed.
  const offsets = new Map<string, number>();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    let k = offsets.get(key);
    if (k === undefined) {
      k = rng.range(0.82, 1.15);
      offsets.set(key, k);
    }
    v.multiplyScalar(k);
    v.y *= 0.72;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return paint(g, new Color(0.3, 0.29, 0.27), 0.35);
}

export class PropsView {
  readonly group = new Group();
  private readonly disposables: { dispose(): void }[] = [];

  constructor(river: RiverField, ground: Ground, trees: number, rocks: number, seed = 1) {
    const rng = new Rng(seed, 'render:props');
    const m = new Matrix4(), q = new Quaternion(), scale = new Vector3(), at = new Vector3(), up = new Vector3(0, 1, 0);

    const treeGeo = pineGeometry();
    const treeMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.88 });
    const treeMesh = new InstancedMesh(treeGeo, treeMat, trees);
    treeMesh.castShadow = true;
    treeMesh.receiveShadow = true;
    const tint = new Color();
    let placed = 0;
    for (let tries = 0; placed < trees && tries < trees * 8; tries++) {
      const s = rng.range(-100, river.length + 380);
      const side = rng.chance(0.5) ? 1 : -1;
      const out = 6 + -Math.log(1 - rng.next()) * 32;
      if (out > 220) continue;
      const c = extendedCentre(river, s);
      const hw = river.halfWidth(Math.max(0, Math.min(river.length, s)));
      const d = side * (hw + out);
      at.set(c.x - c.tz * d, 0, c.z + c.tx * d);
      // Bends can put a spot from one stretch into another's channel: ask the field.
      if (ground.beyond(at.x, at.z) < 5) continue;
      at.y = ground.height(at.x, at.z) - 0.4;
      const height = rng.range(6, 13) * (out < 12 ? 0.8 : 1);
      scale.set(height * rng.range(0.85, 1.15), height, height * rng.range(0.85, 1.15));
      q.setFromAxisAngle(up, rng.range(0, Math.PI * 2));
      m.compose(at, q, scale);
      treeMesh.setMatrixAt(placed, m);
      tint.setRGB(rng.range(0.8, 1.15), rng.range(0.85, 1.12), rng.range(0.8, 1.1));
      treeMesh.setColorAt(placed, tint);
      placed++;
    }
    treeMesh.count = placed;
    treeMesh.computeBoundingSphere();
    this.group.add(treeMesh);
    this.disposables.push(treeGeo, treeMat, treeMesh);

    const rockGeo = rockGeometry(rng);
    const rockMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.82, flatShading: true });
    const rockMesh = new InstancedMesh(rockGeo, rockMat, rocks);
    rockMesh.castShadow = true;
    rockMesh.receiveShadow = true;
    placed = 0;
    for (let tries = 0; placed < rocks && tries < rocks * 8; tries++) {
      const s = rng.range(-60, river.length + 200);
      const side = rng.chance(0.5) ? 1 : -1;
      // Most sit on the shore, some up the bank.
      const out = rng.chance(0.65) ? rng.range(0.4, 4) : rng.range(4, 60);
      const c = extendedCentre(river, s);
      const hw = river.halfWidth(Math.max(0, Math.min(river.length, s)));
      const d = side * (hw + out);
      at.set(c.x - c.tz * d, 0, c.z + c.tx * d);
      if (ground.beyond(at.x, at.z) < 0.3) continue;
      const size = out < 4 ? rng.range(0.5, 1.8) : rng.range(0.8, 3.2);
      at.y = ground.height(at.x, at.z) - size * 0.15;
      scale.set(size * rng.range(0.8, 1.3), size * rng.range(0.7, 1.1), size * rng.range(0.8, 1.3));
      q.setFromAxisAngle(up, rng.range(0, Math.PI * 2));
      m.compose(at, q, scale);
      rockMesh.setMatrixAt(placed, m);
      const g = rng.range(0.75, 1.1);
      tint.setRGB(g, g * rng.range(0.96, 1.02), g * rng.range(0.92, 1));
      rockMesh.setColorAt(placed, tint);
      placed++;
    }
    rockMesh.count = placed;
    rockMesh.computeBoundingSphere();
    this.group.add(rockMesh);
    this.disposables.push(rockGeo, rockMat, rockMesh);

    this.addBoulders(river, rockMat);
    // The jetties: docks, trading posts and the harbour's pier.
    const docks = buildDocks(river, ground);
    this.group.add(docks.group);
    this.disposables.push(docks);
  }

  /**
   * The channel's boulders: two lumpy shapes so neighbours differ, each as wide at the waterline as the sim's pillar
   * and reaching from below the bed to a rounded top above the surface, wet and dark low down.
   */
  private addBoulders(river: RiverField, material: MeshStandardMaterial): void {
    const list = river.boulders;
    if (list.length === 0) return;
    const rng = new Rng(1, 'render:boulders');
    const shapes = [rockGeometry(rng), rockGeometry(rng)];
    const meshes = shapes.map((g) => {
      const mesh = new InstancedMesh(g, material, list.length);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.count = 0;
      return mesh;
    });
    const m = new Matrix4(), q = new Quaternion(), scale = new Vector3(), at = new Vector3(), up = new Vector3(0, 1, 0);
    const tint = new Color();
    const probe = emptySample();
    for (const b of list) {
      river.sample(b.x, b.z, probe);
      // The shape is 1 m across and 0.72 m tall at scale 1, its middle at the origin.
      const above = b.r * rng.range(0.45, 0.75);
      const depth = Math.max(0.5, probe.surfaceY - probe.groundY) + 0.4;
      const height = above + depth;
      at.set(b.x, probe.surfaceY + above - height / 2, b.z);
      scale.set(2 * b.r * rng.range(1.02, 1.12), height / 0.72, 2 * b.r * rng.range(1.02, 1.12));
      q.setFromAxisAngle(up, rng.range(0, Math.PI * 2));
      m.compose(at, q, scale);
      const mesh = meshes[rng.int(0, meshes.length)];
      mesh.setMatrixAt(mesh.count, m);
      const g = rng.range(0.6, 0.85);
      tint.setRGB(g, g * rng.range(0.97, 1.02), g * rng.range(0.93, 1));
      mesh.setColorAt(mesh.count, tint);
      mesh.count++;
    }
    for (const mesh of meshes) {
      mesh.computeBoundingSphere();
      this.group.add(mesh);
      this.disposables.push(mesh);
    }
    this.disposables.push(...shapes);
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
