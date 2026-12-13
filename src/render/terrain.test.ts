// The ground far off (docs/LOOK.md §7): every tier draws the grid's far tiles (past Quality.terrainFar) at every other
// grid line and the banks' far chunks at every other column, and hangs a skirt from every tile's edges so the seam
// where a coarse tile meets a fine one shows ground, not sky.
import { type BufferGeometry, type Mesh, type MeshStandardMaterial, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { labRiver } from '../sim/river/sample.ts';
import { quality, type QualityTier } from './quality.ts';
import { TerrainView } from './terrain.ts';

const isGrid = (m: Mesh) => (m.material as MeshStandardMaterial).polygonOffset;

interface Triangle {
  normal: Vector3;
  centre: Vector3;
}

/** The triangles of g's index from `start`, `count` indices long. */
function triangles(g: BufferGeometry, start: number, count: number): Triangle[] {
  const index = g.index!.array, pos = g.getAttribute('position');
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  const out: Triangle[] = [];
  for (let k = start; k < start + count; k += 3) {
    a.fromBufferAttribute(pos, index[k]);
    b.fromBufferAttribute(pos, index[k + 1]);
    c.fromBufferAttribute(pos, index[k + 2]);
    const normal = new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a)).normalize();
    out.push({ normal, centre: new Vector3().add(a).add(b).add(c).divideScalar(3) });
  }
  return out;
}

/** The full density's range and the half's, after it: with the camera over the piece, and far off. */
function ranges(view: TerrainView, g: BufferGeometry): { full: number; half: number } {
  const saved = { ...g.drawRange };
  g.computeBoundingBox();
  const over = g.boundingBox!.getCenter(new Vector3());
  view.lod(over.x, over.z);
  const near = { ...g.drawRange };
  view.lod(1e6, 1e6);
  const far = { ...g.drawRange };
  g.setDrawRange(saved.start, saved.count);
  expect(near.start).toBe(0);
  expect(far.start).toBe(near.count);
  expect(far.start + far.count).toBe(g.index!.count);
  return { full: near.count, half: far.count };
}

describe.each(['high', 'medium', 'phone'] as QualityTier[])('the ground far off on %s', (tier) => {
  const q = quality(tier);
  const view = new TerrainView(labRiver(), {
    step: q.terrainStep, textureSize: 16, tile: q.terrainTile, bankRows: q.bankRows, far: q.terrainFar,
  });
  const meshes = view.group.children as Mesh[];

  it('has grid tiles and bank chunks, every one with a coarser range', () => {
    expect(meshes.filter(isGrid).length).toBeGreaterThan(2);
    expect(meshes.filter((m) => !isGrid(m)).length).toBeGreaterThan(0);
    for (const m of meshes) ranges(view, m.geometry);
  });

  it('draws a tile at a quarter of its ground triangles, and its skirts upright and facing out of it', () => {
    for (const m of meshes.filter(isGrid)) {
      const g = m.geometry;
      g.computeBoundingBox();
      const middle = g.boundingBox!.getCenter(new Vector3());
      const { full, half } = ranges(view, g);
      const count = (from: number, n: number) => {
        let ground = 0, skirts = 0;
        for (const t of triangles(g, from, n)) {
          if (t.normal.y > 0.05) {
            ground++;
          } else {
            // A skirt: upright, and facing away from the tile's middle.
            expect(Math.abs(t.normal.y)).toBeLessThan(1e-3);
            expect(t.normal.x * (t.centre.x - middle.x) + t.normal.z * (t.centre.z - middle.z)).toBeGreaterThan(0);
            skirts++;
          }
        }
        return { ground, skirts };
      };
      const fine = count(0, full), coarse = count(full, half);
      expect(fine.skirts).toBeGreaterThan(0);
      expect(coarse.skirts).toBeGreaterThan(0);
      expect(coarse.ground / fine.ground).toBeGreaterThan(0.2);
      expect(coarse.ground / fine.ground).toBeLessThan(0.32);
    }
  });

  it('draws a bank chunk at about half its triangles, all facing up', () => {
    for (const m of meshes.filter((x) => !isGrid(x))) {
      const g = m.geometry;
      const { full, half } = ranges(view, g);
      for (const t of triangles(g, 0, full + half)) expect(t.normal.y).toBeGreaterThan(0);
      expect(half / full).toBeGreaterThan(0.4);
      expect(half / full).toBeLessThan(0.6);
    }
  });

  it('draws what lies within the tier\'s reach of the camera fine, and what lies beyond it coarse', () => {
    const g = meshes.filter(isGrid)[0].geometry;
    g.computeBoundingBox();
    const box = g.boundingBox!;
    view.lod(box.max.x + q.terrainFar - 10, (box.min.z + box.max.z) / 2);
    expect(g.drawRange.start).toBe(0);
    view.lod(box.max.x + q.terrainFar + 10, (box.min.z + box.max.z) / 2);
    expect(g.drawRange.start).toBeGreaterThan(0);
  });
});
