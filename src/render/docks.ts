// The river's jetties (RiverField.docks): plank docks on piles with a mooring post and a basket, the landings' trading
// posts with a hut on the bank, and the harbour's pier with its shed. All of them are one merged mesh in vertex
// colours, so they cost one draw. Each stands where the sim's block stands, so the raft bumps along what it sees.
import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, Group, Matrix4, Mesh, MeshStandardMaterial,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Dock, RiverField } from '../sim/river/field.ts';
import type { Ground } from './terrain.ts';

const WOOD = new Color(0.46, 0.31, 0.18);
const PILE = new Color(0.24, 0.17, 0.11);
const WICKER = new Color(0.72, 0.56, 0.3);
const WALL = new Color(0.62, 0.46, 0.3);
const ROOF = new Color(0.55, 0.2, 0.14);
const SHED_ROOF = new Color(0.28, 0.36, 0.42);
const ROPE = new Color(0.78, 0.7, 0.52);

function painted(g: BufferGeometry, color: Color): BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  const n = flat.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  flat.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return flat;
}

/** A small shade change, so planks and piles do not look cut from one block. */
function vary(color: Color, k: number): Color {
  return new Color(color.r * k, color.g * k, color.b * k);
}

/**
 * One jetty in its own frame: x out from the bank toward the channel (0 at the end 1 m into the bank), y up from the
 * water's surface, z along the bank: downstream on the right bank and upstream on the left, so the frame stays
 * right-handed on either bank.
 */
function jetty(dock: Dock, parts: BufferGeometry[], place: Matrix4): void {
  const span = dock.reach + 1;
  const top = 0.55;
  const add = (g: BufferGeometry, color: Color, x: number, y: number, z: number) => {
    g.translate(x, y, z);
    g.applyMatrix4(place);
    parts.push(painted(g, color));
  };
  // Planks across the jetty's width, every 25 cm out from the bank.
  for (let u = 0.12, i = 0; u < span; u += 0.25, i++) {
    add(new BoxGeometry(0.22, 0.06, dock.length), vary(WOOD, 0.9 + 0.2 * ((i * 7) % 5) / 4), u, top - 0.03, 0);
  }
  // Two beams under the planks, along the jetty.
  for (const z of [-dock.length / 2 + 0.2, dock.length / 2 - 0.2]) add(new BoxGeometry(span, 0.14, 0.14), PILE, span / 2, top - 0.13, z);
  // Piles down into the bed, every 1.5 m out, at both sides.
  for (let u = 0.6; u < span + 0.01; u += Math.max(1, (span - 0.6) / Math.max(1, Math.round((span - 0.6) / 1.5)))) {
    for (const z of [-dock.length / 2 + 0.2, dock.length / 2 - 0.2]) add(new CylinderGeometry(0.12, 0.14, 2.6, 7), vary(PILE, 0.9), Math.min(u, span - 0.2), top - 1.35, z);
  }
  if (dock.kind === 'dock' || dock.kind === 'post') {
    // The mooring post at the tip, downstream, with a coil of rope; the basket near the bank.
    const postZ = dock.side * (dock.length / 2 - 0.3);
    add(new CylinderGeometry(0.1, 0.11, 0.95, 8), PILE, span - 0.3, top + 0.47, postZ);
    add(new CylinderGeometry(0.15, 0.15, 0.12, 10), ROPE, span - 0.3, top + 0.7, postZ);
    add(new CylinderGeometry(0.36, 0.28, 0.42, 12, 1, true), WICKER, 1.9, top + 0.21, 0);
    add(new CylinderGeometry(0.28, 0.28, 0.04, 12), vary(WICKER, 0.8), 1.9, top + 0.02, 0);
  }
}

/** A hut with a pitched roof, its floor at y 0 in its own frame, door facing +x. */
function hut(parts: BufferGeometry[], place: Matrix4, w: number, h: number, d: number, roof: Color): void {
  const add = (g: BufferGeometry, color: Color, x: number, y: number, z: number) => {
    g.translate(x, y, z);
    g.applyMatrix4(place);
    parts.push(painted(g, color));
  };
  add(new BoxGeometry(w, h, d), WALL, 0, h / 2, 0);
  // The roof: a triangular prism along z, from a three-sided cylinder.
  const prism = new CylinderGeometry(w * 0.72, w * 0.72, d + 0.5, 3, 1);
  prism.rotateX(Math.PI / 2);
  prism.rotateZ(Math.PI / 2);
  prism.scale(1, 0.55, 1);
  add(prism, roof, 0, h + w * 0.2, 0);
  add(new BoxGeometry(0.06, 1.6, 0.9), vary(WOOD, 0.7), w / 2 + 0.01, 0.8, 0);
}

export function buildDocks(river: RiverField, ground: Ground): { group: Group; dispose(): void } {
  const group = new Group();
  const parts: BufferGeometry[] = [];
  const place = new Matrix4();
  const xAxis = new Vector3(), yAxis = new Vector3(0, 1, 0), zAxis = new Vector3();
  for (const dock of river.docks) {
    // Out toward the channel is -side × right of downstream, and right of downstream is (-tz, tx); x × y = z.
    xAxis.set(dock.side * dock.tz, 0, -dock.side * dock.tx);
    zAxis.set(dock.tx, 0, dock.tz).multiplyScalar(dock.side);
    const bankEnd = new Vector3(dock.x, dock.deckY - 0.55, dock.z).addScaledVector(xAxis, -(dock.reach + 1) / 2);
    place.makeBasis(xAxis, yAxis, zAxis).setPosition(bankEnd);
    jetty(dock, parts, place);
    if (dock.kind === 'dock') continue;
    // A building on the bank behind the jetty: the trading post's hut, or the harbour's long shed.
    const back = dock.kind === 'post' ? 4 : 7;
    const at = bankEnd.clone().addScaledVector(xAxis, -back);
    at.y = ground.height(at.x, at.z);
    const turn = new Matrix4().makeBasis(xAxis, yAxis, zAxis).setPosition(at);
    if (dock.kind === 'post') hut(parts, turn, 4, 2.6, 3.6, ROOF);
    else hut(parts, turn, 8, 3.4, 12, SHED_ROOF);
  }
  if (parts.length === 0) return { group, dispose() {} };
  const geometry = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  geometry.computeVertexNormals();
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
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
