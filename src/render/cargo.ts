// The packages, drawn as what they are, at the size the sim gives them: a bundle of letters tied with twine, a taped
// cardboard parcel, a crate of jam jars, a cast-iron stove or an anvil, a fish box packed with ice or a tray of honey
// pots, a slatted crate with its chickens' heads poking out. An express one is tied with a red ribbon and a yellow tag;
// a netted one has the net's cords pulled over it. Wet ones look dark, broken or ruined ones battered: the jars topple
// and spill, the rest go grey. Chickens loose on the deck are small white birds that peck, hop and flap.
//
// Every paint is a texel of two small palette textures (colour, and roughness and metalness), and a part's UVs point
// at its paint's texel, so a package is one mesh and one draw call however many paints it has, and all the loose
// chickens are two (bodies and wings), which keeps the phone's budget (docs/LOOK.md §7).
import {
  BoxGeometry, type BufferGeometry, Color, CylinderGeometry, DataTexture, Euler, Group, InstancedMesh, Matrix4, Mesh,
  MeshStandardMaterial, NearestFilter, Quaternion, RGBAFormat, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Rng } from '../sim/core/rng.ts';
import { LIVE } from '../sim/rules/cargo.ts';
import type { Snapshot } from '../sim/sim.ts';

type CargoSnapshot = Snapshot['cargo'][number];
type ChickenSnapshot = Snapshot['chickens'][number];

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
  steel: { color: [0.5, 0.51, 0.53], rough: 0.3, metal: 0.85 },
  brass: { color: [0.82, 0.62, 0.27], rough: 0.35, metal: 0.9 },
  fishbox: { color: [0.22, 0.45, 0.64], rough: 0.7, metal: 0 },
  ice: { color: [0.88, 0.94, 0.98], rough: 0.25, metal: 0 },
  fish: { color: [0.62, 0.68, 0.74], rough: 0.35, metal: 0.4 },
  pot: { color: [0.83, 0.52, 0.18], rough: 0.35, metal: 0 },
  honey: { color: [0.98, 0.72, 0.12], rough: 0.15, metal: 0 },
  cloth: { color: [0.84, 0.27, 0.22], rough: 0.95, metal: 0 },
  hay: { color: [0.88, 0.76, 0.43], rough: 0.95, metal: 0 },
  feather: { color: [0.97, 0.95, 0.9], rough: 0.95, metal: 0 },
  comb: { color: [0.86, 0.12, 0.1], rough: 0.7, metal: 0 },
  beak: { color: [0.95, 0.6, 0.15], rough: 0.6, metal: 0 },
  eye: { color: [0.04, 0.04, 0.05], rough: 0.25, metal: 0 },
  cord: { color: [0.3, 0.22, 0.13], rough: 0.95, metal: 0 },
  ribbon: { color: [0.9, 0.08, 0.16], rough: 0.45, metal: 0 },
  tag: { color: [0.99, 0.82, 0.2], rough: 0.7, metal: 0 },
} as const;
type Paint = keyof typeof PAINTS;
const PAINT_NAMES = Object.keys(PAINTS) as Paint[];
const PAINT_INDEX = Object.fromEntries(PAINT_NAMES.map((p, k) => [p, k])) as Record<Paint, number>;

/** Wet things look darker and glossier; broken ones greyer. */
const WET_SHADE = 0.68;
const WET_GLOSS = 0.6;
const GREY = new Color().setRGB(0.42, 0.4, 0.38, SRGBColorSpace);
const RUINED_GREY = 0.45;

/** Loose chickens: how often one on its feet pecks (rad/s of its cycle) and how far down; wing beats in the air. */
const PECK_RATE = 2.2;
const PECK = 0.55;
const FLAP_RATE = 28;
const WINGS_FOLDED = 0.12;
const WINGS_UP = 1.1;

interface Part {
  geometry: BufferGeometry;
  paint: Paint;
}

interface PackageLook {
  mesh: Mesh<BufferGeometry, MeshStandardMaterial>;
  /** What it was built as, and whether it is drawn wet. */
  key: string;
  wet: boolean;
}

const m4 = new Matrix4();
const v3 = new Vector3();
const at3 = new Vector3();
const q4 = new Quaternion();
const e3 = new Euler();
const s3 = new Vector3();
const UP = new Vector3(0, 1, 0);

/** Builds a shape from parts, each with its paint, and merges them into one geometry whose UVs pick the paints. */
class Parts {
  private readonly list: Part[] = [];

  place(g: BufferGeometry, paint: Paint, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): void {
    g.applyMatrix4(m4.compose(v3.set(x, y, z), q4.setFromEuler(e3.set(rx, ry, rz)), s3.set(sx, sy, sz)));
    this.list.push({ geometry: g, paint });
  }

  box(paint: Paint, bw: number, bh: number, bl: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void {
    this.place(new BoxGeometry(bw, bh, bl), paint, x, y, z, rx, ry, rz);
  }

  cylinder(paint: Paint, r: number, ch: number, x: number, y: number, z: number, rx = 0, rz = 0): void {
    this.place(new CylinderGeometry(r, r, ch, 12), paint, x, y, z, rx, 0, rz);
  }

  ball(paint: Paint, r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, segments = 12): void {
    this.place(new SphereGeometry(r, segments, Math.max(4, Math.round(segments * 0.67))), paint, x, y, z, 0, 0, 0, sx, sy, sz);
  }

  /** A cone from (x, y, z) along the unit direction (dx, dy, dz), `len` long, `r` round at its base and `tip` at its end. */
  spike(paint: Paint, r: number, tip: number, len: number, x: number, y: number, z: number, dx: number, dy: number, dz: number): void {
    const g = new CylinderGeometry(tip, r, len, 8);
    // The cylinder's axis is its y: turn that onto the direction, its middle half its length along.
    q4.setFromUnitVectors(UP, v3.set(dx, dy, dz));
    g.applyMatrix4(m4.compose(at3.set(x + (dx * len) / 2, y + (dy * len) / 2, z + (dz * len) / 2), q4, s3.set(1, 1, 1)));
    this.list.push({ geometry: g, paint });
  }

  /** A ring `r` round with a `tube` thick rim, standing in its xy plane before it is turned. */
  loop(paint: Paint, r: number, tube: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void {
    this.place(new TorusGeometry(r, tube, 6, 12), paint, x, y, z, rx, ry, rz);
  }

  /** Everything so far as one geometry: each part's UVs set to its paint's texel of the palettes. */
  merge(): BufferGeometry {
    for (const { geometry, paint } of this.list) {
      const uv = geometry.getAttribute('uv');
      const u = (PAINT_INDEX[paint] + 0.5) / PAINT_NAMES.length;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, u, 0.5);
    }
    const geometries = this.list.map((p) => p.geometry);
    const merged = mergeGeometries(geometries) ?? geometries[0];
    for (const g of geometries) if (g !== merged) g.dispose();
    return merged;
  }
}

/** A chicken's head at (x, y, z), facing yaw `a` (0 faces -z): comb, beak, wattle and two black eyes. */
function chickenHead(p: Parts, x: number, y: number, z: number, a: number): void {
  const fx = -Math.sin(a), fz = -Math.cos(a), rx = Math.cos(a), rz = -Math.sin(a);
  p.ball('feather', 0.048, x, y, z);
  p.box('comb', 0.012, 0.032, 0.05, x - fx * 0.004, y + 0.045, z - fz * 0.004, 0, a, 0);
  p.spike('beak', 0.014, 0.002, 0.036, x + fx * 0.04, y - 0.004, z + fz * 0.04, fx, 0, fz);
  p.ball('comb', 0.012, x + fx * 0.036, y - 0.03, z + fz * 0.036, 1, 1.4, 1, 6);
  for (const s of [-1, 1]) p.ball('eye', 0.008, x + fx * 0.03 + s * rx * 0.034, y + 0.012, z + fz * 0.03 + s * rz * 0.034, 1, 1, 1, 6);
}

/** Builds a package of `kind` and `size` [w, h, l] as one geometry, its middle at the origin, in its own frame. */
function packageGeometry(b: CargoSnapshot): BufferGeometry {
  const [w, h, l] = b.size;
  const whole = b.condition > 0;
  const p = new Parts();
  const rng = new Rng(b.id + 1, 'render:cargo');

  /** Express, on a box `bw, bh, bl` round (x, y, z): a red ribbon tied both ways over it, a bow on top, a yellow tag. */
  const ribbon = (bw: number, bh: number, bl: number, x: number, y: number, z: number) => {
    p.box('ribbon', bw + 0.014, bh + 0.014, 0.04, x, y, z);
    p.box('ribbon', 0.04, bh + 0.014, bl + 0.014, x, y, z);
    bow(x, y + bh / 2 + 0.007, z, false);
    p.box('tag', 0.08, 0.055, 0.006, x + bw * 0.24, y + bh * 0.08, z - bl / 2 - 0.012, 0, 0, 0.2);
  };
  /** Express, on an open or odd shape: a red ribbon round its sides at height y, the bow and the tag at its front. */
  const belt = (bw: number, bl: number, x: number, y: number, z: number) => {
    for (const s of [-1, 1]) {
      p.box('ribbon', bw + 0.014, 0.04, 0.007, x, y, z + s * (bl / 2 + 0.0035));
      p.box('ribbon', 0.007, 0.04, bl + 0.014, x + s * (bw / 2 + 0.0035), y, z);
    }
    bow(x, y, z - bl / 2 - 0.012, true);
    p.box('tag', 0.08, 0.055, 0.006, x + bw * 0.24, y - 0.03, z - bl / 2 - 0.014, 0, 0, 0.2);
  };
  /** Two loops and a knot: flat against a front face, or on a top leaning back so they show from behind and above. */
  const bow = (x: number, y: number, z: number, front: boolean) => {
    p.ball('ribbon', 0.018, x, y + (front ? 0 : 0.012), z, 1, 1, 1, 8);
    for (const s of [-1, 1]) p.loop('ribbon', 0.03, 0.009, x + s * 0.035, y + (front ? 0 : 0.03), z, front ? 0 : -0.8, 0, s * -0.4);
  };

  if (b.kind === 'letters') {
    // A stack of envelopes, a little askew, tied both ways with twine (express: with the ribbon instead).
    const n = 4, t = h / n;
    for (let k = 0; k < n; k++) {
      p.box(k % 2 ? 'airmail' : 'paper', w - rng.range(0, 0.02), t - 0.004, l - rng.range(0, 0.02),
        rng.range(-0.008, 0.008), -h / 2 + (k + 0.5) * t, rng.range(-0.008, 0.008), 0, rng.range(-0.04, 0.04), 0);
    }
    if (b.express) ribbon(w, h, l, 0, 0, 0);
    else {
      p.box('twine', w + 0.008, h + 0.006, 0.012, 0, 0, 0);
      p.box('twine', 0.012, h + 0.006, l + 0.008, 0, 0, 0);
    }
  } else if (b.kind === 'parcel') {
    // Brown card, taped over the top and down the ends, with an address label.
    p.box('kraft', w, h, l, 0, 0, 0);
    p.box('tape', w * 0.22, h + 0.004, l + 0.004, 0, 0, 0);
    p.box('label', w * 0.3, 0.004, l * 0.24, w * 0.24, h / 2 + 0.002, -l * 0.2, 0, rng.range(-0.1, 0.1), 0);
    if (b.express) ribbon(w, h, l, 0, 0, 0);
  } else if (b.kind === 'fragile') {
    // An open crate of jam jars with red lids; broken, they lie toppled in a spill of jam.
    const wall = 0.025, rim = h * 0.62;
    p.box('crate', w, 0.03, l, 0, -h / 2 + 0.015, 0);
    for (const s of [-1, 1]) {
      p.box('crate', wall, rim, l, s * (w / 2 - wall / 2), -h / 2 + rim / 2, 0);
      p.box('crate', w, rim, wall, 0, -h / 2 + rim / 2, s * (l / 2 - wall / 2));
    }
    p.box('slat', w + 0.004, 0.018, l + 0.004, 0, -h / 2 + rim * 0.5, 0);
    const r = Math.min(w, l) / 4 - 0.022, jar = h - 0.07;
    let k = 0;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const x = (sx * w) / 4, z = (sz * l) / 4;
        if (whole) {
          p.cylinder('jam', r, jar, x, -h / 2 + 0.03 + jar / 2, z);
          p.cylinder('lid', r * 1.06, 0.03, x, -h / 2 + 0.03 + jar + 0.015, z);
        } else if (k === 0 || k === 3) {
          // Two lie toppled across the crate, one in each row; the others are smashed.
          p.cylinder('jam', r, jar, sx * 0.03, -h / 2 + 0.03 + r, z, 0, Math.PI / 2);
        }
        k++;
      }
    }
    if (!whole) p.box('jam', w * 0.75, 0.006, l * 0.7, 0, -h / 2 + 0.033, 0);
    if (b.express) belt(w, l, 0, -h / 2 + rim * 0.8, 0);
  } else if (b.kind === 'heavy' && b.item === 1) {
    // A blacksmith's anvil: a broad foot, a narrow waist, a body with a bright steel face and a horn out to one end.
    const foot = h * 0.22, waist = h * 0.33, top = h - foot - waist, x0 = -w * 0.08;
    p.box('iron', w * 0.62, foot, l * 0.92, x0, -h / 2 + foot / 2, 0);
    p.box('iron', w * 0.46, foot * 0.5, l * 0.7, x0, -h / 2 + foot * 1.25, 0);
    p.box('iron', w * 0.34, waist, l * 0.5, x0, -h / 2 + foot + waist / 2, 0);
    p.box('iron', w * 0.66, top, l * 0.62, x0 - w * 0.02, h / 2 - top / 2, 0);
    p.box('steel', w * 0.66, 0.008, l * 0.62, x0 - w * 0.02, h / 2 + 0.003, 0);
    const end = x0 - w * 0.02 + w * 0.33;
    p.spike('iron', top * 0.45, 0.006, w / 2 - end + 0.01, end - 0.005, h / 2 - top * 0.42, 0, 0.994, 0.11, 0);
    if (b.express) belt(w * 0.34, l * 0.5, x0, -h / 2 + foot + waist / 2, 0);
  } else if (b.kind === 'heavy') {
    // A squat cast-iron stove on four feet, with a door, a brass knob and a stub of stovepipe.
    const foot = 0.04;
    p.box('iron', w, h - foot, l, 0, foot / 2, 0);
    p.box('iron', w + 0.02, 0.02, l + 0.02, 0, h / 2 - 0.01, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box('iron', 0.05, foot, 0.05, sx * (w / 2 - 0.04), -h / 2 + foot / 2, sz * (l / 2 - 0.04));
    p.box('door', w * 0.5, h * 0.45, 0.012, -w * 0.08, foot / 2, -l / 2 - 0.006);
    p.ball('brass', 0.014, w * 0.14, foot / 2, -l / 2 - 0.014);
    p.cylinder('iron', 0.042, 0.14, w * 0.26, h / 2 + 0.07, l * 0.12);
    if (b.express) ribbon(w, h - foot, l, 0, foot / 2, 0);
  } else if (b.kind === 'perishable' && b.item === 1) {
    // A shallow tray of two glazed honey pots, their necks tied over with red cloth, honey run down the front.
    p.box('crate', w, 0.025, l, 0, -h / 2 + 0.0125, 0);
    for (const s of [-1, 1]) {
      p.box('crate', 0.02, 0.06, l, s * (w / 2 - 0.01), -h / 2 + 0.03, 0);
      p.box('crate', w, 0.06, 0.02, 0, -h / 2 + 0.03, s * (l / 2 - 0.01));
    }
    const r = Math.min(w / 4, l / 2) - 0.012, base = -h / 2 + 0.025, belly = base + r * 0.92, neck = base + r * 1.84;
    for (const s of [-1, 1]) {
      const x = (s * w) / 4;
      p.ball('pot', r, x, belly, 0, 1, 0.92, 1);
      p.cylinder('pot', r * 0.62, 0.04, x, neck + 0.01, 0);
      p.cylinder('cord', r * 0.64, 0.012, x, neck + 0.02, 0);
      p.place(new CylinderGeometry(r * 0.66, r * 0.78, 0.032, 12), 'cloth', x, neck + 0.042, 0);
      p.ball('honey', 0.02, x + s * r * 0.3, belly + r * 0.45, -r * 0.86, 1, 1.9, 0.7, 8);
    }
    if (b.express) belt(w, l, 0, -h / 2 + 0.035, 0);
  } else if (b.kind === 'perishable') {
    // A blue fish box heaped with ice, tails and a head poking out.
    p.box('fishbox', w, h * 0.9, l, 0, -h * 0.05, 0);
    p.box('ice', w - 0.05, 0.04, l - 0.05, 0, h * 0.4, 0);
    for (const s of [-1, 1]) {
      p.box('fish', 0.012, 0.07, 0.06, s * w * 0.2, h / 2 + 0.03, s * l * 0.15, s * 0.35, 0, s * 0.2);
    }
    p.ball('fish', 0.035, -w * 0.05, h / 2 + 0.005, -l * 0.18, 1, 0.7, 1.7);
    if (b.express) belt(w, l, 0, -h * 0.05, 0);
  } else {
    // A slatted crate of chickens on a bed of hay, their heads poking up between the top slats, one for each bird
    // still in it. Once it has burst, its middle top slat lies knocked askew.
    const open = b.inside < LIVE.chickens;
    p.box('slat', w, 0.03, l, 0, -h / 2 + 0.015, 0);
    p.box('hay', w - 0.05, 0.035, l - 0.05, 0, -h / 2 + 0.045, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box('slat', 0.045, h, 0.045, sx * (w / 2 - 0.0225), 0, sz * (l / 2 - 0.0225));
    for (const y of [-h * 0.3, 0, h * 0.3]) {
      for (const s of [-1, 1]) {
        p.box('crate', w - 0.04, 0.07, 0.02, 0, y, s * (l / 2 - 0.012));
        p.box('crate', 0.02, 0.07, l - 0.04, s * (w / 2 - 0.012), y, 0);
      }
    }
    for (const s of [-1, 1]) {
      p.box('crate', w, 0.022, 0.07, 0, h / 2 - 0.011, s * l * 0.4);
      p.box('slat', 0.05, 0.026, l, s * (w / 2 - 0.04), h / 2 - 0.009, 0);
    }
    if (open) p.box('crate', w * 0.92, 0.022, 0.07, w * 0.1, h / 2 + 0.05, l * 0.1, 0.45, 0.4, 0.3);
    else p.box('crate', w, 0.022, 0.07, 0, h / 2 - 0.011, 0);
    const slots = [[-1, -1], [1, 1], [1, -1], [-1, 1]];
    for (let k = 0; k < Math.min(b.inside, slots.length); k++) {
      const [sx, sz] = slots[k];
      const x = sx * w * 0.24 + rng.range(-0.02, 0.02), z = sz * l * 0.2, a = rng.range(-Math.PI, Math.PI);
      p.ball('feather', 0.1, x, -h / 2 + 0.15, z, 1.1, 0.9, 1.25);
      p.cylinder('feather', 0.034, 0.12, x, h / 2 - 0.025, z);
      chickenHead(p, x, h / 2 + 0.045, z, a);
    }
    if (b.express) ribbon(w, h, l, 0, 0, 0);
  }
  if (b.netted) {
    // The net's cords pulled over it, two each way, down to the deck.
    for (const f of [-0.22, 0.22]) {
      p.box('cord', w + 0.014, h + 0.012, 0.016, 0, 0, f * l);
      p.box('cord', 0.016, h + 0.012, l + 0.014, f * w, 0, 0);
    }
  }
  return p.merge();
}

/** A loose chicken facing -z, its middle where its body's ball is (LIVE.radius round), its feet at the ball's bottom. */
function birdGeometry(): BufferGeometry {
  const p = new Parts();
  const r = LIVE.radius;
  p.ball('feather', 0.085, 0, -0.015, 0.01, 0.9, 0.85, 1.25);
  p.spike('feather', 0.045, 0.008, 0.085, 0, 0, 0.075, 0, 0.6, 0.8);
  p.cylinder('feather', 0.032, 0.07, 0, 0.05, -0.07);
  chickenHead(p, 0, 0.095, -0.085, 0);
  for (const s of [-1, 1]) {
    p.box('beak', 0.012, r - 0.075, 0.012, s * 0.03, -0.075 - (r - 0.075) / 2, 0.005);
    p.box('beak', 0.028, 0.006, 0.04, s * 0.03, -r + 0.003, -0.01);
  }
  return p.merge();
}

/** A wing, hanging from its shoulder at the origin; a flock turns it out about the bird's long axis to flap. */
function wingGeometry(): BufferGeometry {
  const p = new Parts();
  p.ball('feather', 0.06, 0, -0.03, 0.015, 0.28, 0.7, 1.25, 10);
  return p.merge();
}

/** m: where a wing's shoulder is on the bird. */
const SHOULDER = { x: 0.07, y: 0.03, z: 0 };

/** The paints as textures: colour (sRGB, plain or gone grey) and roughness (green) with metalness (blue). */
function paletteTexture(grey: number): DataTexture {
  const data = new Uint8Array(PAINT_NAMES.length * 4);
  const c = new Color();
  const rgb = { r: 0, g: 0, b: 0 };
  PAINT_NAMES.forEach((name, k) => {
    const p = PAINTS[name].color;
    c.setRGB(p[0], p[1], p[2], SRGBColorSpace).lerp(GREY, grey).getRGB(rgb, SRGBColorSpace);
    data.set([Math.round(rgb.r * 255), Math.round(rgb.g * 255), Math.round(rgb.b * 255), 255], k * 4);
  });
  return finish(new DataTexture(data, PAINT_NAMES.length, 1, RGBAFormat), true);
}

function surfaceTexture(): DataTexture {
  const data = new Uint8Array(PAINT_NAMES.length * 4);
  PAINT_NAMES.forEach((name, k) => {
    data.set([0, Math.round(PAINTS[name].rough * 255), Math.round(PAINTS[name].metal * 255), 255], k * 4);
  });
  return finish(new DataTexture(data, PAINT_NAMES.length, 1, RGBAFormat), false);
}

function finish(t: DataTexture, srgb: boolean): DataTexture {
  // One texel a paint, read at its middle: no blending between neighbours, no mipmaps.
  t.magFilter = t.minFilter = NearestFilter;
  t.generateMipmaps = false;
  if (srgb) t.colorSpace = SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/** Loose chickens: every bird's body in one instanced mesh and every wing in another, so the flock costs two draws. */
class Flock {
  readonly group = new Group();
  private readonly bird = birdGeometry();
  private readonly wing = wingGeometry();
  private readonly material: MeshStandardMaterial;
  private bodies: InstancedMesh | null = null;
  private wings: InstancedMesh | null = null;
  private readonly m = new Matrix4();
  private readonly t = new Matrix4();

  constructor(material: MeshStandardMaterial) {
    this.material = material;
    this.group.visible = false;
  }

  set(prev: readonly ChickenSnapshot[], next: readonly ChickenSnapshot[], alpha: number, time: number): void {
    const n = next.length;
    this.group.visible = n > 0;
    if (n === 0) return;
    if (!this.bodies || !this.wings || this.bodies.instanceMatrix.count < n) this.grow(Math.max(8, n * 2));
    const bodies = this.bodies as InstancedMesh, wings = this.wings as InstancedMesh;
    const r = LIVE.radius;
    for (let k = 0; k < n; k++) {
      const b = next[k];
      const a = prev.find((c) => c.id === b.id) ?? b;
      let turn = b.yaw - a.yaw;
      if (turn > Math.PI) turn -= 2 * Math.PI;
      if (turn < -Math.PI) turn += 2 * Math.PI;
      // On its feet a chicken pecks now and then, tipping forward about its feet; in the air it beats its wings.
      const peck = b.air ? 0 : PECK * Math.max(0, Math.sin(time * PECK_RATE + b.id * 1.7)) ** 8;
      const flap = b.air ? WINGS_UP * (0.55 + 0.45 * Math.sin(time * FLAP_RATE + b.id)) : WINGS_FOLDED;
      const m = this.m.makeRotationY(a.yaw + turn * alpha);
      m.setPosition(a.p[0] + (b.p[0] - a.p[0]) * alpha, a.p[1] + (b.p[1] - a.p[1]) * alpha, a.p[2] + (b.p[2] - a.p[2]) * alpha);
      m.multiply(this.t.makeTranslation(0, -r, 0)).multiply(this.t.makeRotationX(-peck)).multiply(this.t.makeTranslation(0, r, 0));
      bodies.setMatrixAt(k, m);
      for (const s of [0, 1]) {
        const side = s ? 1 : -1;
        m4.copy(m).multiply(this.t.makeTranslation(side * SHOULDER.x, SHOULDER.y, SHOULDER.z)).multiply(this.t.makeRotationZ(side * flap));
        wings.setMatrixAt(k * 2 + s, m4);
      }
    }
    bodies.count = n;
    wings.count = n * 2;
    bodies.instanceMatrix.needsUpdate = true;
    wings.instanceMatrix.needsUpdate = true;
  }

  private grow(capacity: number): void {
    this.release();
    this.bodies = this.instanced(this.bird, capacity);
    this.wings = this.instanced(this.wing, capacity * 2);
  }

  private instanced(geometry: BufferGeometry, capacity: number): InstancedMesh {
    const mesh = new InstancedMesh(geometry, this.material, capacity);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // The birds move every frame: bounds would need working out each time, and a few small birds cost nothing to draw.
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return mesh;
  }

  private release(): void {
    for (const mesh of [this.bodies, this.wings]) {
      if (!mesh) continue;
      this.group.remove(mesh);
      mesh.dispose();
    }
    this.bodies = this.wings = null;
  }

  dispose(): void {
    this.release();
    this.bird.dispose();
    this.wing.dispose();
  }
}

export class CargoView {
  /** Every package and loose chicken, placed in the world: add this to the scene. */
  readonly group = new Group();
  private readonly looks = new Map<number, PackageLook>();
  private readonly spin = new Quaternion();
  private readonly colours = [paletteTexture(0), paletteTexture(RUINED_GREY)];
  private readonly surface = surfaceTexture();
  /** Dry and wet, each whole and ruined: packages in the same state share their material. */
  private readonly materials: MeshStandardMaterial[];
  private readonly flock: Flock;

  constructor() {
    this.materials = [false, true].flatMap((wet) => this.colours.map((map) => {
      const material = new MeshStandardMaterial({
        map, roughnessMap: this.surface, metalnessMap: this.surface, roughness: wet ? WET_GLOSS : 1, metalness: 1,
      });
      if (wet) material.color.setScalar(WET_SHADE);
      return material;
    }));
    this.flock = new Flock(this.materials[0]);
    this.group.add(this.flock.group);
  }

  /** Places the packages between two ticks: each is built when it shows or changes, and let go once it is gone. */
  set(prev: readonly CargoSnapshot[], next: readonly CargoSnapshot[], alpha: number): void {
    const seen = new Set<number>();
    for (const b of next) {
      seen.add(b.id);
      const key = `${b.kind}|${b.item}|${b.netted}|${b.condition > 0}|${b.express}|${b.inside}`;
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
      look.mesh.position.set(a.p[0] + (b.p[0] - a.p[0]) * alpha, a.p[1] + (b.p[1] - a.p[1]) * alpha, a.p[2] + (b.p[2] - a.p[2]) * alpha);
      look.mesh.quaternion.fromArray(a.q).slerp(this.spin.fromArray(b.q), alpha);
    }
    for (const [id, look] of this.looks) if (!seen.has(id)) this.drop(id, look);
  }

  /** Places the loose chickens between two ticks; `time` (s of game time) drives their pecking and flapping. */
  setChickens(prev: readonly ChickenSnapshot[], next: readonly ChickenSnapshot[], alpha: number, time: number): void {
    this.flock.set(prev, next, alpha, time);
  }

  /** Puts a package elsewhere this frame (after set): in the bear's paws, where BearView draws them. */
  place(id: number, at: Vector3, q: Quaternion): void {
    const look = this.looks.get(id);
    if (!look) return;
    look.mesh.position.copy(at);
    look.mesh.quaternion.copy(q);
  }

  private build(b: CargoSnapshot, key: string): PackageLook {
    const mesh = new Mesh(packageGeometry(b), this.materials[0]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    const look = { mesh, key, wet: false };
    this.tint(look, b);
    return look;
  }

  /** Picks a package's material for how wet and how whole it is. */
  private tint(look: PackageLook, b: CargoSnapshot): void {
    look.wet = b.wet;
    // Broken jam jars show it in their shape; anything else ruined goes grey.
    const ruined = b.condition <= 0 && b.kind !== 'fragile';
    look.mesh.material = this.materials[(b.wet ? 2 : 0) + (ruined ? 1 : 0)];
  }

  private drop(id: number, look: PackageLook): void {
    this.group.remove(look.mesh);
    look.mesh.geometry.dispose();
    this.looks.delete(id);
  }

  dispose(): void {
    for (const [id, look] of this.looks) this.drop(id, look);
    this.flock.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of [...this.colours, this.surface]) t.dispose();
  }
}
