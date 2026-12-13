// The packages' looks: every kind and variant builds as one mesh (one draw call, the phone's budget), of a bounded
// size, its UVs on the palette's texels; loose chickens are two instanced meshes however many there are.
import { type BufferGeometry, InstancedMesh, Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { ITEMS, LIVE, PACKAGES, type PackageKind } from '../sim/rules/cargo.ts';
import type { Snapshot } from '../sim/sim.ts';
import { CargoView } from './cargo.ts';

type CargoSnapshot = Snapshot['cargo'][number];
type ChickenSnapshot = Snapshot['chickens'][number];

function pkg(id: number, kind: PackageKind, more: Partial<CargoSnapshot> = {}): CargoSnapshot {
  return {
    id, kind, p: [id, 0.3, 0], q: [0, 0, 0, 1], size: [...PACKAGES[kind].size], netted: false, condition: 1, wet: false,
    item: 0, express: false, inside: kind === 'live' ? LIVE.chickens : 0, loose: 0, ...more,
  };
}

/** Every kind in every look it has: each item, express or not, netted or not, whole or ruined, and every crate count. */
function everyLook(): CargoSnapshot[] {
  const list: CargoSnapshot[] = [];
  for (const kind of Object.keys(PACKAGES) as PackageKind[]) {
    for (let item = 0; item < ITEMS[kind].length; item++) {
      for (const express of [false, true]) {
        for (const netted of [false, true]) {
          for (const condition of [1, 0]) {
            const counts = kind === 'live' ? Array.from({ length: LIVE.chickens + 1 }, (_, k) => k) : [0];
            for (const inside of counts) list.push(pkg(list.length, kind, { item, express, netted, condition, inside }));
          }
        }
      }
    }
  }
  return list;
}

const triangles = (g: BufferGeometry) => (g.index ? g.index.count : g.getAttribute('position').count) / 3;

describe('the packages as drawn', () => {
  it('builds each package as one mesh of at most a few thousand triangles, its UVs on the palette', () => {
    const view = new CargoView();
    const all = everyLook();
    view.set(all, all, 1);
    const meshes = view.group.children.filter((c): c is Mesh => c instanceof Mesh && !(c instanceof InstancedMesh));
    expect(meshes.length).toBe(all.length);
    let most = 0;
    for (const mesh of meshes) {
      most = Math.max(most, triangles(mesh.geometry));
      const uv = mesh.geometry.getAttribute('uv');
      for (let k = 0; k < uv.count; k++) {
        expect(uv.getX(k)).toBeGreaterThan(0);
        expect(uv.getX(k)).toBeLessThan(1);
      }
    }
    expect(most).toBeLessThan(4000);
    view.dispose();
  });

  it('rebuilds a crate as its chickens leave and come back, and lets go of packages gone from the snapshot', () => {
    const view = new CargoView();
    const full = [pkg(0, 'live'), pkg(1, 'parcel')];
    view.set(full, full, 1);
    const before = (view.group.children.find((c) => c instanceof Mesh && c.position.x === 0) as Mesh).geometry;
    const burst = [pkg(0, 'live', { inside: 0, loose: LIVE.chickens }), pkg(1, 'parcel')];
    view.set(full, burst, 1);
    const after = (view.group.children.find((c) => c instanceof Mesh && c.position.x === 0) as Mesh).geometry;
    expect(after).not.toBe(before);
    expect(triangles(after)).toBeLessThan(triangles(before));
    view.set(burst, [pkg(1, 'parcel')], 1);
    expect(view.group.children.filter((c) => c instanceof Mesh && !(c instanceof InstancedMesh)).length).toBe(1);
    view.dispose();
  });

  it('draws loose chickens as two instanced meshes, bodies and wings, and nothing with none loose', () => {
    const view = new CargoView();
    const birds = (n: number, air: boolean): ChickenSnapshot[] =>
      Array.from({ length: n }, (_, k) => ({ id: k, crate: 0, p: [k * 0.5, 0.2, 0], yaw: k, air }));
    const flock = () => view.group.children.find((c) => !(c instanceof Mesh))!;
    view.setChickens([], [], 1, 0);
    expect(flock().visible).toBe(false);
    view.setChickens(birds(12, false), birds(12, true), 0.5, 3);
    expect(flock().visible).toBe(true);
    const meshes = flock().children as InstancedMesh[];
    expect(meshes.length).toBe(2);
    expect(meshes.map((m) => m.count).sort((a, b) => a - b)).toEqual([12, 24]);
    view.setChickens(birds(12, true), [], 1, 4);
    expect(flock().visible).toBe(false);
    view.dispose();
  });
});
