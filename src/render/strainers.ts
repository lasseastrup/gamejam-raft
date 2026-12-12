// The river's fallen trees (RiverField.strainers): pines toppled from an undercut bank, the torn-up root plate at the
// bank, the trunk lying out across the current with its tiers of needles half in the water. All of them are one
// merged mesh in vertex colours, so they cost one draw. The trunk and boughs lie where the sim's capsules lie, so a
// raft pins on what the player sees; the needles are softer and reach a little past them.
import {
  BufferGeometry, Color, ConeGeometry, CylinderGeometry, DodecahedronGeometry, Float32BufferAttribute, Group, Mesh,
  MeshStandardMaterial, Quaternion, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Rng } from '../sim/core/rng.ts';
import type { RiverField, Strainer } from '../sim/river/field.ts';

const BARK = new Color(0.3, 0.23, 0.17);
const SOIL = new Color(0.27, 0.2, 0.13);
const ROOT = new Color(0.38, 0.29, 0.2);
const NEEDLES = new Color(0.1, 0.24, 0.11);

const UP = new Vector3(0, 1, 0);

function painted(g: BufferGeometry, color: Color, rng: Rng, shade = 0.12): BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  const n = flat.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  // One shade for the whole part, so no two boughs or clumps match.
  const k = 1 + rng.range(-shade, shade);
  for (let i = 0; i < n; i++) {
    colors[i * 3] = color.r * k;
    colors[i * 3 + 1] = color.g * k;
    colors[i * 3 + 2] = color.b * k;
  }
  flat.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return flat;
}

/** A tapered cylinder from a (radius r0) to b (radius r1). */
function limb(a: Vector3, b: Vector3, r0: number, r1: number, sides: number): BufferGeometry {
  const axis = new Vector3().subVectors(b, a);
  const length = axis.length();
  const g = new CylinderGeometry(r1, r0, length, sides, 1);
  g.translate(0, length / 2, 0);
  g.applyQuaternion(new Quaternion().setFromUnitVectors(UP, axis.normalize()));
  g.translate(a.x, a.y, a.z);
  return g;
}

/**
 * One of the banks' stylized pines (render/props.ts), toppled: the same stacked tiers of needles, lying along the
 * trunk and half in the water, the root plate torn up with the bank's soil standing at the root end, and the boughs
 * where the sim's capsules are, showing between the tiers and reaching out of them.
 */
function tree(st: Strainer, rng: Rng, parts: BufferGeometry[]): void {
  const root = new Vector3(st.rootX, st.y, st.rootZ), tip = new Vector3(st.tipX, st.y, st.tipZ);
  const along = new Vector3().subVectors(tip, root);
  const length = along.length();
  along.normalize();
  const side = new Vector3().crossVectors(along, UP).normalize();
  const roll = new Quaternion();
  // The trunk, a little thicker than its capsule at the root and thinner at the top, carried a metre on into the bank
  // so it never ends in the air where the bank falls away.
  const buried = root.clone().addScaledVector(along, -1);
  parts.push(painted(limb(buried, tip, st.radius * 1.15, st.radius * 0.55, 10), BARK, rng, 0.06));
  // The root plate: a lumpy disc of soil standing across the trunk where it leaves the bank, roots reaching out of it.
  const plateRadius = st.radius * rng.range(3.6, 4.6);
  const plate = new DodecahedronGeometry(1, 1);
  const pos = plate.getAttribute('position');
  const v = new Vector3();
  const lumps = new Map<string, number>();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    let k = lumps.get(key);
    if (k === undefined) {
      k = rng.range(0.8, 1.15);
      lumps.set(key, k);
    }
    pos.setXYZ(i, v.x * k * plateRadius, v.y * k * 0.32, v.z * k * plateRadius);
  }
  plate.applyQuaternion(new Quaternion().setFromUnitVectors(UP, along));
  const plateAt = root.clone().addScaledVector(along, 0.25);
  plateAt.y += plateRadius * 0.4;
  plate.translate(plateAt.x, plateAt.y, plateAt.z);
  plate.computeVertexNormals();
  parts.push(painted(plate, SOIL, rng, 0.08));
  for (let k = 0, n = rng.int(7, 11); k < n; k++) {
    const a = (k / n) * Math.PI * 2 + rng.range(-0.3, 0.3);
    const out = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(UP, Math.sin(a));
    const from = plateAt.clone().addScaledVector(out, plateRadius * 0.75);
    const to = from.clone().addScaledVector(out, rng.range(0.4, 0.9)).addScaledVector(along, -rng.range(0.1, 0.5));
    parts.push(painted(limb(from, to, rng.range(0.05, 0.08), 0.015, 5), ROOT, rng));
  }
  // The boughs, each along its capsule.
  for (const b of st.boughs) {
    parts.push(painted(limb(new Vector3(b.x0, b.y0, b.z0), new Vector3(b.x1, b.y1, b.z1), b.radius * 1.15, b.radius * 0.5, 6), BARK, rng, 0.08));
  }
  // The tiers, as the standing pines have them (radius and length in tenths of the tree, from its foot), each turned
  // about the trunk so no two trees match. The top tier reaches a little past the trunk's tip, as a pine's top does.
  const height = length * 1.06;
  const tiers = [
    { at: 0.5, r: 0.17, h: 0.38 },
    { at: 0.68, r: 0.14, h: 0.33 },
    { at: 0.85, r: 0.1, h: 0.28 },
  ];
  for (const [i, t] of tiers.entries()) {
    const radius = Math.min(t.r * height, 2.2 - 0.4 * i) * rng.range(0.9, 1.08);
    const cone = new ConeGeometry(radius, t.h * height, 9, 1);
    cone.applyQuaternion(roll.setFromAxisAngle(UP, rng.range(0, Math.PI * 2)));
    cone.applyQuaternion(new Quaternion().setFromUnitVectors(UP, along));
    const centre = root.clone().addScaledVector(along, t.at * height);
    cone.translate(centre.x, centre.y, centre.z);
    parts.push(painted(cone, new Color(NEEDLES.r + i * 0.012, NEEDLES.g + i * 0.02, NEEDLES.b), rng, 0.05));
  }
}

export function buildFallenTrees(river: RiverField): { group: Group; dispose(): void } {
  const group = new Group();
  const parts: BufferGeometry[] = [];
  for (const st of river.strainers) tree(st, new Rng(st.id + 1, `strainer:${river.name}`), parts);
  if (parts.length === 0) return { group, dispose() {} };
  const geometry = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  // The parts keep their own normals (smooth cones and trunks, a faceted root plate).
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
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
