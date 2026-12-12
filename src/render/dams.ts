// The river's beaver dams (RiverField.dams): a bank of sticks and mud straight across a fork's slow channel, from the
// island into the bank, peeled pale sticks and dark barked ones laid across it and leaning on its faces, mud packed in
// along its crest, a few leafy twigs still green. It stands where the sim's block stands, its crest as high. All of a
// river's dams are one merged mesh in vertex colours, so they cost one draw.
import {
  BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, Group, IcosahedronGeometry, Matrix4, Mesh,
  MeshStandardMaterial, Quaternion, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Rng } from '../sim/core/rng.ts';
import type { Dam, RiverField } from '../sim/river/field.ts';

const PEELED = new Color(0.72, 0.64, 0.48);
const BARK = new Color(0.3, 0.23, 0.16);
const MUD = new Color(0.2, 0.15, 0.1);
const LEAF = new Color(0.32, 0.45, 0.18);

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

const up = new Vector3(0, 1, 0);
const dir = new Vector3();
const turn = new Quaternion();

/** A stick from a to b (in the dam's frame). */
function stick(radius: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number): BufferGeometry {
  dir.set(bx - ax, by - ay, bz - az);
  const length = dir.length();
  const g = new CylinderGeometry(radius * 0.8, radius, length, 5, 1);
  turn.setFromUnitVectors(up, dir.normalize());
  g.applyQuaternion(turn);
  g.translate((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
  return g;
}

/**
 * One dam in its own frame: x across the channel (right of downstream), y up from the water, z upstream, so the frame
 * stays right-handed. Its foot is `thick` m through along the river, narrowing to its crest `height` m up.
 */
function dam(m: Dam, rng: Rng, parts: BufferGeometry[], place: Matrix4): void {
  const add = (g: BufferGeometry, color: Color, k = 1) => {
    g.applyMatrix4(place);
    parts.push(painted(g, color, k));
  };
  const half = m.half + 0.8, foot = m.thick / 2, top = m.height, bottom = -Math.min(1.2, m.depth);
  // How far either face stands from the middle at height y: the full foot at the water, a third of it at the crest.
  const face = (y: number) => foot * (1 - (0.66 * Math.max(0, y)) / top);
  // The mud core: lumps packed along the channel, overlapping into a ridge whose faces slope in to the crest.
  for (let x = -half; x <= half; x += rng.range(0.45, 0.75)) {
    const lump = new IcosahedronGeometry(1, 1);
    lump.scale(rng.range(0.55, 0.85), (top - bottom) * rng.range(0.42, 0.55), foot * rng.range(0.6, 0.85));
    lump.translate(x, (top + bottom) / 2 - rng.range(0.05, 0.2), rng.range(-0.15, 0.15));
    add(lump, MUD, rng.range(0.8, 1.25));
  }
  // Sticks laid across, a few hundred, more toward the crest's middle, each leaning a little up or down and askew.
  const count = Math.round(half * 32);
  for (let k = 0; k < count; k++) {
    const y = bottom * 0.4 + (top - bottom * 0.4) * Math.sqrt(rng.next());
    const z = rng.range(-1, 1) * face(y);
    const x = rng.range(-half, half);
    const length = rng.range(0.8, 2.6), yaw = rng.range(-0.7, 0.7), pitch = rng.range(-0.35, 0.35);
    const hx = (Math.cos(yaw) * length) / 2, hz = (Math.sin(yaw) * length) / 2, hy = (Math.sin(pitch) * length) / 2;
    const r = rng.range(0.025, 0.07);
    const peeled = rng.next() < 0.45;
    add(stick(r, x - hx, y - hy, z - hz, x + hx, y + hy, z + hz), peeled ? PEELED : BARK, rng.range(0.8, 1.1));
  }
  // Sticks leaning on both faces, butts in the water, tops against the crest: the pond's side packed with them.
  for (const side of [-1, 1]) {
    const lean = Math.round(half * (side > 0 ? 14 : 9));
    for (let k = 0; k < lean; k++) {
      const x = rng.range(-half, half), drift = rng.range(-0.5, 0.5);
      const y1 = top * rng.range(0.5, 1.05), z1 = side * face(y1) * rng.range(0.6, 1);
      const y0 = bottom * rng.range(0.2, 0.6), z0 = side * (foot + rng.range(0.2, 0.9));
      add(stick(rng.range(0.03, 0.065), x + drift, y0, z0, x, y1, z1), rng.next() < 0.35 ? PEELED : BARK, rng.range(0.8, 1.05));
    }
  }
  // Mud packed along the crest, and leafy twigs poking up from it here and there.
  for (let x = -half + 0.3; x < half; x += rng.range(0.5, 0.9)) {
    const lump = new IcosahedronGeometry(1, 0);
    lump.scale(rng.range(0.3, 0.55), rng.range(0.1, 0.18), rng.range(0.25, 0.4));
    lump.translate(x, top * rng.range(0.82, 0.95), rng.range(-0.15, 0.15));
    add(lump, MUD, rng.range(0.85, 1.15));
    if (rng.next() < 0.3) {
      const leaves = new IcosahedronGeometry(rng.range(0.18, 0.3), 0);
      leaves.translate(x + rng.range(-0.3, 0.3), top + rng.range(0.15, 0.35), rng.range(-0.3, 0.3));
      add(leaves, LEAF, rng.range(0.8, 1.15));
    }
  }
}

export function buildDams(river: RiverField): { group: Group; dispose(): void } {
  const group = new Group();
  const parts: BufferGeometry[] = [];
  const place = new Matrix4();
  const xAxis = new Vector3(), yAxis = new Vector3(0, 1, 0), zAxis = new Vector3();
  for (const m of river.dams) {
    xAxis.set(-m.tz, 0, m.tx);
    zAxis.set(-m.tx, 0, -m.tz);
    place.makeBasis(xAxis, yAxis, zAxis).setPosition(m.x, m.y, m.z);
    dam(m, new Rng(m.id + 1, `dam:${river.name}`), parts, place);
  }
  if (parts.length === 0) return { group, dispose() {} };
  const geometry = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  geometry.computeVertexNormals();
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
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
