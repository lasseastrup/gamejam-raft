// The river's low bridges (RiverField.bridges): plank footbridges on timber trestles, from bank to bank, with a rail
// either side and a log crib under each end where it meets the bank. All of them are one merged mesh in vertex colours,
// so they cost one draw. The deck's underside and the piers stand where the sim's slab and posts stand, so what knocks
// the bear off is what the player sees.
import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, Group, Matrix4, Mesh, MeshStandardMaterial,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Rng } from '../sim/core/rng.ts';
import { type Bridge, emptySample, type RiverField } from '../sim/river/field.ts';
import type { Ground } from './terrain.ts';

const PLANK = new Color(0.5, 0.38, 0.25);
const BEAM = new Color(0.3, 0.21, 0.13);
const POST = new Color(0.26, 0.19, 0.12);
const WET = new Color(0.13, 0.1, 0.07);
const CRIB = new Color(0.35, 0.26, 0.17);

function painted(g: BufferGeometry, color: Color, k = 1): BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  const n = flat.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    colors[i * 3] = color.r * k;
    colors[i * 3 + 1] = color.g * k;
    colors[i * 3 + 2] = color.b * k;
  }
  flat.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return flat;
}

/** A log along x, `length` m long, centred at (x, y, z). */
function logX(length: number, radius: number, x: number, y: number, z: number): BufferGeometry {
  const g = new CylinderGeometry(radius, radius, length, 7, 1);
  g.rotateZ(Math.PI / 2);
  g.translate(x, y, z);
  return g;
}

/** A log along z, `length` m long, centred at (x, y, z). */
function logZ(length: number, radius: number, x: number, y: number, z: number): BufferGeometry {
  const g = new CylinderGeometry(radius, radius, length, 7, 1);
  g.rotateX(Math.PI / 2);
  g.translate(x, y, z);
  return g;
}

/** An upright post from y0 to y1 at (x, z). */
function post(radius: number, x: number, y0: number, y1: number, z: number, sides = 8): BufferGeometry {
  const g = new CylinderGeometry(radius * 0.92, radius, y1 - y0, sides, 1);
  g.translate(x, (y0 + y1) / 2, z);
  return g;
}

/**
 * One bridge in its own frame: x across the river (right of downstream), y up from the deck's underside, z upstream,
 * so the frame stays right-handed. `ground(x)` is the bank's height (in the frame) under x, and `bed(x)` the riverbed's.
 */
function bridge(b: Bridge, rng: Rng, parts: BufferGeometry[], place: Matrix4, ground: (x: number) => number, bed: (x: number) => number, water: number): void {
  const add = (g: BufferGeometry, color: Color, k = 1) => {
    g.applyMatrix4(place);
    parts.push(painted(g, color, k));
  };
  const half = b.halfWidth + b.abutment;
  const w = b.wide;
  // Two stringer logs from bank to bank under the deck, and the planks across them, each as wide as the deck.
  for (const z of [-w / 2 + 0.28, w / 2 - 0.28]) add(logX(2 * half, 0.13, 0, 0.13, z), BEAM, rng.range(0.9, 1.05));
  for (let x = -half + 0.15; x < half; x += 0.3) {
    add(new BoxGeometry(0.26, 0.05, w).translate(x + rng.range(-0.01, 0.01), b.thick - 0.025, 0), PLANK, rng.range(0.82, 1.08));
  }
  // The rails: a post every 2.4 m along each edge and a log along their tops.
  const rail = 1;
  for (const z of [-w / 2 + 0.08, w / 2 - 0.08]) {
    for (let x = -half + 0.3; x <= half - 0.29; x += (2 * half - 0.6) / Math.max(1, Math.round((2 * half - 0.6) / 2.4))) {
      add(post(0.06, x, b.thick, b.thick + rail, z, 6), BEAM, rng.range(0.9, 1.05));
    }
    add(logX(2 * half - 0.4, 0.05, 0, b.thick + rail - 0.04, z), BEAM);
    add(logX(2 * half - 0.4, 0.035, 0, b.thick + rail * 0.5, z), BEAM, 0.92);
  }
  // Each pier: a post from the bed to the deck as thick as the sim's, dark and wet up to a little over the water, a cap
  // under the stringers, and two braces out to the deck's edges.
  for (const d of b.piers) {
    const foot = bed(d) - 0.3, wet = water + 0.35;
    add(post(b.pierRadius, d, foot, wet, 0, 10), WET);
    add(post(b.pierRadius, d, wet, 0, 0, 10), POST, rng.range(0.9, 1.05));
    add(new BoxGeometry(0.34, 0.22, w + 0.3).translate(d, -0.11, 0), BEAM);
    for (const side of [-1, 1]) {
      const from = new Vector3(d, Math.max(wet + 0.2, -1.3), 0), to = new Vector3(d, -0.15, side * (w / 2 - 0.1));
      const axis = to.clone().sub(from);
      const brace = new CylinderGeometry(0.07, 0.08, axis.length(), 6, 1);
      brace.translate(0, axis.length() / 2, 0);
      brace.rotateX(Math.atan2(axis.z, axis.y));
      brace.translate(from.x, from.y, from.z);
      add(brace, POST, 0.95);
    }
  }
  // Cribs of logs from the ground up to the stringers, where each end leaves the water and where it comes to rest on
  // the bank, so no end hangs in the air.
  for (const side of [-1, 1]) {
    for (const x of [side * (b.halfWidth + 0.9), side * (half - 0.9)]) {
      const base = Math.min(ground(x), ground(x - 0.6), ground(x + 0.6)) - 0.2;
      for (let y = -0.13, k = 0; y > base - 0.13 && k < 24; y -= 0.24, k++) {
        if (k % 2 === 0) for (const z of [-w / 2 + 0.2, w / 2 - 0.2]) add(logX(1.7, 0.12, x, y, z), CRIB, rng.range(0.85, 1.05));
        else for (const dx of [-0.65, 0.65]) add(logZ(w, 0.12, x + dx, y, 0), CRIB, rng.range(0.85, 1.05));
      }
    }
  }
}

export function buildBridges(river: RiverField, ground: Ground): { group: Group; dispose(): void } {
  const group = new Group();
  const parts: BufferGeometry[] = [];
  const place = new Matrix4();
  const xAxis = new Vector3(), yAxis = new Vector3(0, 1, 0), zAxis = new Vector3();
  const probe = emptySample();
  for (const b of river.bridges) {
    xAxis.set(-b.tz, 0, b.tx);
    zAxis.set(-b.tx, 0, -b.tz);
    place.makeBasis(xAxis, yAxis, zAxis).setPosition(b.x, b.under, b.z);
    const world = (x: number) => ({ x: b.x - b.tz * x, z: b.z + b.tx * x });
    const groundAt = (x: number) => {
      const p = world(x);
      return ground.height(p.x, p.z) - b.under;
    };
    const bedAt = (x: number) => {
      const p = world(x);
      return river.sample(p.x, p.z, probe).groundY - b.under;
    };
    const mid = world(0);
    const water = river.sample(mid.x, mid.z, probe).surfaceY - b.under;
    bridge(b, new Rng(b.id + 1, `bridge:${river.name}`), parts, place, groundAt, bedAt, water);
  }
  if (parts.length === 0) return { group, dispose() {} };
  const geometry = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  geometry.computeVertexNormals();
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.88 });
  const mesh = new Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return {
    group,
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
