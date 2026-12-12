// The packages, drawn as what they are, at the size the sim gives them: a bundle of letters tied with twine, a taped
// cardboard parcel, a crate of jam jars, a cast-iron stove, a fish box packed with ice, a coop of chickens. A netted one
// has the net's cords pulled over it. Wet ones look dark, broken or ruined ones battered: the jars topple and spill,
// the rest go grey. Each package's parts are merged into one mesh per paint, so a package costs a few draw calls.
import {
  BoxGeometry, type BufferGeometry, Color, CylinderGeometry, Euler, Group, Matrix4, Mesh, MeshStandardMaterial, Quaternion,
  SphereGeometry, SRGBColorSpace, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Rng } from '../sim/core/rng.ts';
import type { Snapshot } from '../sim/sim.ts';

type CargoSnapshot = Snapshot['cargo'][number];

/** What the packages are made of: a colour as it looks (sRGB), how rough, how metallic. */
const PAINTS = {
  paper: { color: [0.93, 0.89, 0.8], rough: 0.9, metal: 0 },
  airmail: { color: [0.78, 0.85, 0.93], rough: 0.9, metal: 0 },
  twine: { color: [0.66, 0.5, 0.3], rough: 0.95, metal: 0 },
  kraft: { color: [0.6, 0.43, 0.26], rough: 0.85, metal: 0 },
  tape: { color: [0.8, 0.68, 0.47], rough: 0.45, metal: 0 },
  label: { color: [0.96, 0.95, 0.92], rough: 0.8, metal: 0 },
  crate: { color: [0.78, 0.63, 0.42], rough: 0.8, metal: 0 },
  slat: { color: [0.45, 0.33, 0.2], rough: 0.85, metal: 0 },
  jam: { color: [0.55, 0.05, 0.1], rough: 0.2, metal: 0 },
  lid: { color: [0.86, 0.2, 0.17], rough: 0.5, metal: 0 },
  iron: { color: [0.13, 0.13, 0.14], rough: 0.55, metal: 0.6 },
  door: { color: [0.22, 0.21, 0.21], rough: 0.5, metal: 0.6 },
  brass: { color: [0.82, 0.62, 0.27], rough: 0.35, metal: 0.9 },
  fishbox: { color: [0.22, 0.45, 0.64], rough: 0.7, metal: 0 },
  ice: { color: [0.88, 0.94, 0.98], rough: 0.25, metal: 0 },
  fish: { color: [0.62, 0.68, 0.74], rough: 0.35, metal: 0.4 },
  wicker: { color: [0.74, 0.58, 0.34], rough: 0.9, metal: 0 },
  feather: { color: [0.97, 0.95, 0.9], rough: 0.95, metal: 0 },
  comb: { color: [0.86, 0.12, 0.1], rough: 0.7, metal: 0 },
  beak: { color: [0.95, 0.6, 0.15], rough: 0.6, metal: 0 },
  cord: { color: [0.3, 0.22, 0.13], rough: 0.95, metal: 0 },
} as const;
type Paint = keyof typeof PAINTS;

/** Wet things look darker and glossier; broken ones greyer. */
const WET_SHADE = 0.68;
const WET_GLOSS = 0.6;
const GREY = new Color().setRGB(0.42, 0.4, 0.38, SRGBColorSpace);
const RUINED_GREY = 0.45;

interface Part {
  geometry: BufferGeometry;
  paint: Paint;
}

interface PackageLook {
  group: Group;
  meshes: Mesh<BufferGeometry, MeshStandardMaterial>[];
  /** What it was built as, and how it is tinted. */
  key: string;
  wet: boolean;
}

const m4 = new Matrix4();
const v3 = new Vector3();
const q4 = new Quaternion();
const e3 = new Euler();
const s3 = new Vector3();

/** Builds the parts of a package of `kind` and `size` [w, h, l], its middle at the origin, in its own frame. */
function partsOf(kind: string, size: readonly number[], id: number, netted: boolean, whole: boolean): Part[] {
  const [w, h, l] = size;
  const parts: Part[] = [];
  const rng = new Rng(id + 1, 'render:cargo');
  const place = (g: BufferGeometry, paint: Paint, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    g.applyMatrix4(m4.compose(v3.set(x, y, z), q4.setFromEuler(e3.set(rx, ry, rz)), s3.set(sx, sy, sz)));
    parts.push({ geometry: g, paint });
  };
  const box = (paint: Paint, bw: number, bh: number, bl: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
    place(new BoxGeometry(bw, bh, bl), paint, x, y, z, rx, ry, rz);
  const cylinder = (paint: Paint, r: number, ch: number, x: number, y: number, z: number, rx = 0, rz = 0) =>
    place(new CylinderGeometry(r, r, ch, 12), paint, x, y, z, rx, 0, rz);
  const ball = (paint: Paint, r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) =>
    place(new SphereGeometry(r, 12, 8), paint, x, y, z, 0, 0, 0, sx, sy, sz);

  if (kind === 'letters') {
    // A stack of envelopes, a little askew, tied both ways with twine.
    const n = 4, t = h / n;
    for (let k = 0; k < n; k++) {
      box(k % 2 ? 'airmail' : 'paper', w - rng.range(0, 0.02), t - 0.004, l - rng.range(0, 0.02),
        rng.range(-0.008, 0.008), -h / 2 + (k + 0.5) * t, rng.range(-0.008, 0.008), 0, rng.range(-0.04, 0.04), 0);
    }
    box('twine', w + 0.008, h + 0.006, 0.012, 0, 0, 0);
    box('twine', 0.012, h + 0.006, l + 0.008, 0, 0, 0);
  } else if (kind === 'parcel') {
    // Brown card, taped over the top and down the ends, with an address label.
    box('kraft', w, h, l, 0, 0, 0);
    box('tape', w * 0.22, h + 0.004, l + 0.004, 0, 0, 0);
    box('label', w * 0.3, 0.004, l * 0.24, w * 0.24, h / 2 + 0.002, -l * 0.2, 0, rng.range(-0.1, 0.1), 0);
  } else if (kind === 'fragile') {
    // An open crate of jam jars with red lids; broken, they lie toppled in a spill of jam.
    const wall = 0.025, rim = h * 0.62;
    box('crate', w, 0.03, l, 0, -h / 2 + 0.015, 0);
    for (const s of [-1, 1]) {
      box('crate', wall, rim, l, s * (w / 2 - wall / 2), -h / 2 + rim / 2, 0);
      box('crate', w, rim, wall, 0, -h / 2 + rim / 2, s * (l / 2 - wall / 2));
    }
    box('slat', w + 0.004, 0.018, l + 0.004, 0, -h / 2 + rim * 0.5, 0);
    const r = Math.min(w, l) / 4 - 0.022, jar = h - 0.07;
    let k = 0;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const x = (sx * w) / 4, z = (sz * l) / 4;
        if (whole) {
          cylinder('jam', r, jar, x, -h / 2 + 0.03 + jar / 2, z);
          cylinder('lid', r * 1.06, 0.03, x, -h / 2 + 0.03 + jar + 0.015, z);
        } else if (k === 0 || k === 3) {
          // Two lie toppled across the crate, one in each row; the others are smashed.
          cylinder('jam', r, jar, sx * 0.03, -h / 2 + 0.03 + r, z, 0, Math.PI / 2);
        }
        k++;
      }
    }
    if (!whole) box('jam', w * 0.75, 0.006, l * 0.7, 0, -h / 2 + 0.033, 0);
  } else if (kind === 'heavy') {
    // A squat cast-iron stove on four feet, with a door, a brass knob and a stub of stovepipe.
    const foot = 0.04;
    box('iron', w, h - foot, l, 0, foot / 2, 0);
    box('iron', w + 0.02, 0.02, l + 0.02, 0, h / 2 - 0.01, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box('iron', 0.05, foot, 0.05, sx * (w / 2 - 0.04), -h / 2 + foot / 2, sz * (l / 2 - 0.04));
    box('door', w * 0.5, h * 0.45, 0.012, -w * 0.08, foot / 2, -l / 2 - 0.006);
    ball('brass', 0.014, w * 0.14, foot / 2, -l / 2 - 0.014);
    cylinder('iron', 0.042, 0.14, w * 0.26, h / 2 + 0.07, l * 0.12);
  } else if (kind === 'perishable') {
    // A blue fish box heaped with ice, tails and a head poking out.
    box('fishbox', w, h * 0.9, l, 0, -h * 0.05, 0);
    box('ice', w - 0.05, 0.04, l - 0.05, 0, h * 0.4, 0);
    for (const s of [-1, 1]) {
      box('fish', 0.012, 0.07, 0.06, s * w * 0.2, h / 2 + 0.03, s * l * 0.15, s * 0.35, 0, s * 0.2);
    }
    ball('fish', 0.035, -w * 0.05, h / 2 + 0.005, -l * 0.18, 1, 0.7, 1.7);
  } else {
    // A coop: a floor, a roof and a ring of bars, with two hens inside.
    box('wicker', w, 0.04, l, 0, -h / 2 + 0.02, 0);
    box('wicker', w + 0.02, 0.04, l + 0.02, 0, h / 2 - 0.02, 0);
    const bar = h - 0.08;
    const nx = Math.max(2, Math.round(w / 0.09)), nz = Math.max(2, Math.round(l / 0.09));
    for (let k = 0; k <= nx; k++) {
      const x = -w / 2 + 0.01 + (k * (w - 0.02)) / nx;
      for (const s of [-1, 1]) box('wicker', 0.018, bar, 0.018, x, 0, s * (l / 2 - 0.01));
    }
    for (let k = 1; k < nz; k++) {
      const z = -l / 2 + 0.01 + (k * (l - 0.02)) / nz;
      for (const s of [-1, 1]) box('wicker', 0.018, bar, 0.018, s * (w / 2 - 0.01), 0, z);
    }
    for (const s of [-1, 1]) {
      const x = s * w * 0.2, z = s * l * 0.06, floor = -h / 2 + 0.04;
      ball('feather', 0.1, x, floor + 0.09, z, 1.25, 1, 1);
      ball('feather', 0.05, x + s * 0.09, floor + 0.2, z);
      box('comb', 0.014, 0.035, 0.04, x + s * 0.09, floor + 0.25, z);
      box('beak', 0.03, 0.014, 0.02, x + s * 0.14, floor + 0.2, z);
    }
  }
  if (netted) {
    // The net's cords pulled over it, two each way, down to the deck.
    for (const f of [-0.22, 0.22]) {
      box('cord', w + 0.014, h + 0.012, 0.016, 0, 0, f * l);
      box('cord', 0.016, h + 0.012, l + 0.014, f * w, 0, 0);
    }
  }
  return parts;
}

export class CargoView {
  /** Every package, placed in the world: add this to the scene. */
  readonly group = new Group();
  private readonly looks = new Map<number, PackageLook>();
  private readonly spin = new Quaternion();

  /** Places the packages between two ticks: each is built when it shows or changes, and let go once it is gone. */
  set(prev: readonly CargoSnapshot[], next: readonly CargoSnapshot[], alpha: number): void {
    const seen = new Set<number>();
    for (const b of next) {
      seen.add(b.id);
      const key = `${b.kind}|${b.netted}|${b.condition > 0}`;
      let look = this.looks.get(b.id);
      if (look && look.key !== key) {
        this.drop(b.id, look);
        look = undefined;
      }
      if (!look) {
        look = this.build(b, key);
        this.looks.set(b.id, look);
      }
      if (look.wet !== b.wet) this.tint(look, b);
      const a = prev.find((p) => p.id === b.id) ?? b;
      look.group.position.set(a.p[0] + (b.p[0] - a.p[0]) * alpha, a.p[1] + (b.p[1] - a.p[1]) * alpha, a.p[2] + (b.p[2] - a.p[2]) * alpha);
      look.group.quaternion.fromArray(a.q).slerp(this.spin.fromArray(b.q), alpha);
    }
    for (const [id, look] of this.looks) if (!seen.has(id)) this.drop(id, look);
  }

  /** Puts a package elsewhere this frame (after set): in the bear's paws, where BearView draws them. */
  place(id: number, at: Vector3, q: Quaternion): void {
    const look = this.looks.get(id);
    if (!look) return;
    look.group.position.copy(at);
    look.group.quaternion.copy(q);
  }

  private build(b: CargoSnapshot, key: string): PackageLook {
    const group = new Group();
    const byPaint = new Map<Paint, BufferGeometry[]>();
    for (const part of partsOf(b.kind, b.size, b.id, b.netted, b.condition > 0)) {
      let list = byPaint.get(part.paint);
      if (!list) byPaint.set(part.paint, (list = []));
      list.push(part.geometry);
    }
    const meshes: Mesh<BufferGeometry, MeshStandardMaterial>[] = [];
    for (const [paint, list] of byPaint) {
      const geometry = mergeGeometries(list) ?? list[0];
      for (const g of list) if (g !== geometry) g.dispose();
      const p = PAINTS[paint];
      const material = new MeshStandardMaterial({ color: new Color(), roughness: p.rough, metalness: p.metal });
      material.userData.paint = paint;
      const mesh = new Mesh(geometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      meshes.push(mesh);
    }
    this.group.add(group);
    const look = { group, meshes, key, wet: false };
    this.tint(look, b);
    return look;
  }

  /** Colours a package's paints for how wet and how whole it is. */
  private tint(look: PackageLook, b: CargoSnapshot): void {
    look.wet = b.wet;
    // Broken jam jars show it in their shape; anything else ruined goes grey.
    const grey = b.condition > 0 || b.kind === 'fragile' ? 0 : RUINED_GREY;
    for (const mesh of look.meshes) {
      const p = PAINTS[mesh.material.userData.paint as Paint];
      mesh.material.color.setRGB(p.color[0], p.color[1], p.color[2], SRGBColorSpace).lerp(GREY, grey);
      mesh.material.roughness = p.rough;
      if (b.wet) {
        mesh.material.color.multiplyScalar(WET_SHADE);
        mesh.material.roughness = p.rough * WET_GLOSS;
      }
    }
  }

  private drop(id: number, look: PackageLook): void {
    this.group.remove(look.group);
    for (const mesh of look.meshes) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.looks.delete(id);
  }

  dispose(): void {
    for (const [id, look] of this.looks) this.drop(id, look);
  }
}
