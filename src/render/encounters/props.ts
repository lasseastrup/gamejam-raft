// The encounters' fixed things and craft (sim/encounters), each one merged geometry in vertex colours in its own
// frame (facing -z, y up): the stranded otter's rock, the otter family's log, the toll keeper's booth, the trader's
// raft with its awning and goods, the treasure crate, and the rival courier's raft and oar.
import { type BufferGeometry, CylinderGeometry, TorusGeometry } from 'three';
import { CRATES } from '../../sim/rules/encounters.ts';
import { Parts, type Rgb } from './shapes.ts';

const STONE: Rgb = [0.55, 0.53, 0.49];
const MOSS: Rgb = [0.36, 0.45, 0.2];
const BARK: Rgb = [0.36, 0.26, 0.17];
const HEART: Rgb = [0.78, 0.64, 0.43];
const WOOD: Rgb = [0.6, 0.42, 0.25];
const DARK_WOOD: Rgb = [0.36, 0.24, 0.14];
const LOG: Rgb = [0.42, 0.29, 0.17];
const PLANK: Rgb = [0.66, 0.49, 0.3];
const CREAM: Rgb = [0.94, 0.89, 0.76];
const ROOF: Rgb = [0.7, 0.24, 0.17];
const GOLD: Rgb = [0.98, 0.76, 0.26];
const STRIPE: Rgb = [0.86, 0.3, 0.2];
const CANVAS: Rgb = [0.95, 0.9, 0.78];
const ROPE: Rgb = [0.8, 0.7, 0.5];
const IRON: Rgb = [0.18, 0.18, 0.2];
const BRASS: Rgb = [0.86, 0.66, 0.3];
const BARREL: Rgb = [0.5, 0.3, 0.16];
const KRAFT: Rgb = [0.62, 0.45, 0.27];
const TAPE: Rgb = [0.82, 0.7, 0.48];
const RED: Rgb = [0.86, 0.17, 0.14];
const LAMP: Rgb = [1, 0.86, 0.5];
const FISH: Rgb = [0.66, 0.72, 0.78];
const BASKET: Rgb = [0.74, 0.58, 0.34];

/** The stranded otter's rock at the water's edge: its flat, mossy top 0.35 m over the water (Rider.rock). */
export function riderRock(seed: number): BufferGeometry {
  const p = new Parts();
  p.rock(STONE, 0.78, 0.62, seed, { y: 0.06 });
  p.ball(MOSS, 0.36, 0.05, 0.3, { x: 0.12, y: 0.34, z: 0.15 }, 1, 0.1);
  p.rock(STONE, 0.3, 0.7, seed + 1, { x: 0.75, y: -0.08, z: 0.3 });
  p.rock(STONE, 0.22, 0.8, seed + 2, { x: -0.6, y: -0.1, z: 0.55 });
  return p.merge()!;
}

/**
 * The otter family's log, lying along the bank half in the water, its top 0.2 m over it (Thieves.bank) where the
 * family sit; the frame faces the river, so the bank is toward +z.
 */
export function familyLog(): BufferGeometry {
  const p = new Parts();
  const r = 0.27, length = 3.1;
  p.rod(BARK, r * 0.92, r, length, { y: 0.2 - r, z: 0.17, rz: Math.PI / 2 }, 12, 0.25);
  for (const s of [-1, 1]) {
    p.rod(HEART, r * 0.86 * (s < 0 ? 1 : 0.92), r * 0.86 * (s < 0 ? 1 : 0.92), 0.02, { x: s * (length / 2 + 0.005), y: 0.2 - r, z: 0.17, rz: Math.PI / 2 }, 12, 0);
  }
  // A broken branch stub and a tuft of moss.
  p.rod(BARK, 0.05, 0.08, 0.45, { x: -0.6, y: 0.3, z: 0.32, rx: -0.9, rz: 0.3 }, 7);
  p.ball(MOSS, 0.3, 0.06, 0.16, { x: 0.8, y: 0.2, z: 0.24 }, 1, 0.1);
  // Their catch: a fish on the log's bank end.
  p.ball(FISH, 0.05, 0.04, 0.16, { x: 1.2, y: 0.22, z: 0.3, ry: 0.6 });
  p.rock(STONE, 0.26, 0.6, 5, { x: -1.7, y: -0.05, z: 0.45 });
  return p.merge()!;
}

/**
 * The toll keeper's booth on the bank, open toward the river (-z), the keeper standing in it behind the counter at
 * the frame's middle: a plank back wall, low side walls (so the keeper shows from up and down the river), corner
 * posts, a red gabled roof, a counter with coins on it, a sign with a gold coin and a lantern.
 */
export function tollBooth(): BufferGeometry {
  const p = new Parts();
  const w = 1.9, d = 1.6, h = 2.1, sill = 1.0;
  // A plank floor on short legs, its top at the frame's y 0, so it stands level on a sloping bank.
  p.box(DARK_WOOD, w + 0.2, 0.1, d + 0.2, { y: -0.05 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box(DARK_WOOD, 0.12, 0.8, 0.12, { x: sx * w / 2, y: -0.45, z: sz * d / 2 });
  // The back wall in vertical boards; the sides up to the sill; posts at the corners; cream trim.
  for (let k = 0; k < 8; k++) {
    const x = -w / 2 + (k + 0.5) * (w / 8);
    p.box(k % 2 ? WOOD : PLANK, w / 8 - 0.01, h, 0.06, { x, y: h / 2, z: d / 2 - 0.03 });
  }
  for (const s of [-1, 1]) {
    for (let k = 0; k < 6; k++) {
      const z = -d / 2 + (k + 0.5) * (d / 6);
      p.box(k % 2 ? PLANK : WOOD, 0.06, sill, d / 6 - 0.01, { x: s * (w / 2 - 0.03), y: sill / 2, z });
    }
    p.box(CREAM, 0.12, 0.07, d + 0.06, { x: s * (w / 2 - 0.03), y: sill, z: 0 });
    for (const sz of [-1, 1]) p.box(CREAM, 0.1, h, 0.1, { x: s * (w / 2 - 0.05), y: h / 2, z: sz * (d / 2 - 0.05) });
    p.box(CREAM, 0.1, 0.1, d + 0.1, { x: s * (w / 2 - 0.03), y: h, z: 0 });
  }
  p.box(CREAM, w + 0.1, 0.1, 0.1, { y: h, z: d / 2 - 0.03 });
  p.box(CREAM, w + 0.1, 0.1, 0.1, { y: h, z: -d / 2 + 0.05 });
  // The counter across the open front, at a bear's belly, a stack of coins on it.
  p.box(PLANK, w - 0.1, 0.07, 0.36, { y: 0.88, z: -d / 2 + 0.12 });
  p.box(WOOD, w - 0.12, 0.85, 0.05, { y: 0.43, z: -d / 2 + 0.03 });
  for (let k = 0; k < 4; k++) p.rod(GOLD, 0.05, 0.05, 0.018, { x: 0.55 + (k % 2) * 0.012, y: 0.93 + k * 0.019, z: -d / 2 + 0.12 }, 12, 0);
  // A gabled roof, overhanging all round.
  const half = d / 2 + 0.3, slope = 0.55, ridge = h + 0.05 + half * Math.tan(slope);
  for (const s of [-1, 1]) {
    p.box(ROOF, w + 0.5, 0.07, half / Math.cos(slope) + 0.05, { y: ridge - (half / 2) * Math.tan(slope), z: (s * half) / 2, rx: s * slope }, 0.2);
  }
  p.box(DARK_WOOD, w + 0.55, 0.08, 0.08, { y: ridge + 0.03 });
  // The sign over the front: a cream board with a gold coin on it.
  p.box(CREAM, 1.0, 0.56, 0.06, { y: ridge + 0.34, z: -0.05 });
  p.box(STRIPE, 1.08, 0.06, 0.07, { y: ridge + 0.6, z: -0.05 });
  p.box(STRIPE, 1.08, 0.06, 0.07, { y: ridge + 0.08, z: -0.05 });
  p.rod(GOLD, 0.19, 0.19, 0.04, { y: ridge + 0.34, z: -0.1, rx: Math.PI / 2 }, 16, 0);
  p.rod(DARK_WOOD, 0.08, 0.08, 0.045, { y: ridge + 0.34, z: -0.11, rx: Math.PI / 2 }, 4, 0);
  // A lantern on a post by the front.
  p.rod(DARK_WOOD, 0.05, 0.06, 2.3, { x: w / 2 + 0.4, y: 0.95, z: -d / 2 });
  p.box(DARK_WOOD, 0.45, 0.05, 0.05, { x: w / 2 + 0.22, y: 2.08, z: -d / 2 });
  p.box(LAMP, 0.14, 0.2, 0.14, { x: w / 2 + 0.06, y: 1.9, z: -d / 2 }, 0);
  p.box(DARK_WOOD, 0.18, 0.04, 0.18, { x: w / 2 + 0.06, y: 2.02, z: -d / 2 });
  return p.merge()!;
}

/**
 * The toll bridge's dressing, in the bridge's frame (render/bridges.ts: x across the river, y up from the deck's
 * underside, z upstream): a sign on the upstream rail over the channel's middle with a gold coin, and bunting along
 * the rail, so the bridge reads as a toll bridge from the river.
 */
export function tollSign(halfWidth: number, thick: number, wide: number): BufferGeometry {
  const p = new Parts();
  const z = wide / 2 + 0.03, mid = thick + 0.6;
  p.box(CREAM, 1.3, 0.62, 0.05, { y: mid, z });
  for (const s of [-1, 1]) {
    p.box(STRIPE, 1.38, 0.06, 0.06, { y: mid + s * 0.31, z });
    p.box(STRIPE, 0.06, 0.62, 0.06, { x: s * 0.66, y: mid, z });
  }
  p.rod(GOLD, 0.21, 0.21, 0.04, { y: mid, z: z + 0.04, rx: Math.PI / 2 }, 18, 0);
  p.rod(DARK_WOOD, 0.085, 0.085, 0.045, { y: mid, z: z + 0.05, rx: Math.PI / 2 }, 4, 0);
  // Pennants along the rail, red, cream and gold in turn, from bank to bank.
  const colors = [STRIPE, CREAM, GOLD];
  for (let x = -halfWidth + 0.4, k = 0; x < halfWidth - 0.3; x += 0.62, k++) {
    if (Math.abs(x) < 0.75) continue;
    const g = new CylinderGeometry(0.13, 0, 0.26, 4);
    p.add(g, colors[k % 3], { x, y: thick + 0.83, z: z - 0.02 }, [1, 1, 0.12], 0);
  }
  return p.merge()!;
}

/**
 * The trader's raft, anchored, in its frame: -z down the river, the bank on +x when `side` is 1 (-x when -1). Logs
 * under a plank deck whose top is `deck` m over the water, a striped awning over the goods on the bank half, the
 * mooring post at the downstream corner on the river's side (where sim/encounters puts the stall's post), a lantern
 * and the anchor's rope.
 */
export function traderRaft(side: 1 | -1, half: readonly [number, number], deck: number): BufferGeometry {
  const p = new Parts();
  const [hx, hz] = half;
  const r = 0.21;
  const logs = Math.round((2 * hx) / (2 * r));
  for (let k = 0; k < logs; k++) {
    const x = -hx + r + (k * (2 * hx - 2 * r)) / (logs - 1);
    p.rod(LOG, r * 0.95, r, 2 * hz + 0.1 * ((k * 7) % 3), { x, y: deck - 0.06 - r, rx: Math.PI / 2 }, 10, 0.25);
  }
  // Planks across, a little apart.
  for (let z = -hz + 0.13, k = 0; z < hz; z += 0.27, k++) p.box(k % 3 ? PLANK : WOOD, 2 * hx - 0.08, 0.06, 0.24, { y: deck - 0.03, z });
  const bank = side;
  // The awning over the bank half, sloping to the bank, in stripes.
  const inner = -bank * 0.1, outer = bank * (hx - 0.05);
  for (const z of [-hz + 0.2, hz - 0.2]) {
    p.rod(DARK_WOOD, 0.05, 0.05, 2.0, { x: inner, y: deck + 1.0, z });
    p.rod(DARK_WOOD, 0.05, 0.05, 1.6, { x: outer, y: deck + 0.8, z });
  }
  const span = Math.abs(outer - inner), slope = Math.atan2(0.4, span);
  const stripes = 8;
  for (let k = 0; k < stripes; k++) {
    const z = -hz + 0.05 + (k + 0.5) * ((2 * hz - 0.1) / stripes);
    p.box(k % 2 ? CANVAS : STRIPE, span / Math.cos(slope) + 0.3, 0.03, (2 * hz - 0.1) / stripes, { x: (inner + outer) / 2, y: deck + 1.82, z, rz: bank * -slope }, 0.04);
  }
  // A scalloped valance along the awning's front edge.
  for (let k = 0; k < stripes; k++) {
    const z = -hz + 0.05 + (k + 0.5) * ((2 * hz - 0.1) / stripes);
    p.box(k % 2 ? STRIPE : CANVAS, 0.03, 0.18, (2 * hz - 0.1) / stripes, { x: inner - bank * 0.13, y: deck + 1.95, z }, 0.04);
  }
  // The goods: barrels, a stack of logs, a coil of net, a crate with deck planks leaning on it, a basket of fish.
  const gx = (f: number) => bank * f;
  for (const [x, z] of [[gx(0.95), -1.25], [gx(1.05), -0.62]]) {
    p.rod(BARREL, 0.24, 0.24, 0.6, { x, y: deck + 0.3, z }, 12);
    for (const y of [0.1, 0.5]) p.ring(IRON, 0.245, 0.015, { x, y: deck + y, z, rx: Math.PI / 2 });
    p.rod(DARK_WOOD, 0.2, 0.2, 0.02, { x, y: deck + 0.6, z }, 12);
  }
  for (const [x, y] of [[-0.13, 0.12], [0.13, 0.12], [0, 0.33]]) {
    p.rod(LOG, 0.12, 0.12, 1.3, { x: gx(0.95) + x, y: deck + y, z: 0.75, rx: Math.PI / 2 }, 9, 0.2);
    p.rod(HEART, 0.1, 0.1, 1.31, { x: gx(0.95) + x, y: deck + y, z: 0.75, rx: Math.PI / 2 }, 9, 0);
  }
  p.ring(ROPE, 0.2, 0.06, { x: gx(0.35), y: deck + 0.06, z: 1.45, rx: Math.PI / 2 });
  p.ring(ROPE, 0.12, 0.05, { x: gx(0.35), y: deck + 0.14, z: 1.45, rx: Math.PI / 2 });
  p.box(WOOD, 0.5, 0.42, 0.5, { x: gx(0.38), y: deck + 0.21, z: -1.45, ry: 0.2 });
  p.box(PLANK, 0.9, 0.05, 0.3, { x: gx(0.5), y: deck + 0.4, z: -1.1, rx: 0.9, ry: 0.15 });
  p.rod(BASKET, 0.22, 0.17, 0.22, { x: gx(0.3), y: deck + 0.11, z: -0.45 }, 12);
  for (let k = 0; k < 3; k++) p.ball(FISH, 0.045, 0.035, 0.15, { x: gx(0.3) + (k - 1) * 0.07, y: deck + 0.24, z: -0.45, ry: k * 0.9 });
  // The mooring post on the river's side, downstream, and a lantern on a pole at the upstream corner.
  p.rod(DARK_WOOD, 0.08, 0.09, 0.9, { x: -bank * (hx - 0.1), y: deck + 0.45, z: -(hz - 0.3) }, 8);
  p.ring(ROPE, 0.1, 0.035, { x: -bank * (hx - 0.1), y: deck + 0.7, z: -(hz - 0.3), rx: Math.PI / 2 });
  p.rod(DARK_WOOD, 0.04, 0.05, 1.9, { x: -bank * (hx - 0.12), y: deck + 0.95, z: hz - 0.15 }, 6);
  p.box(LAMP, 0.15, 0.22, 0.15, { x: -bank * (hx - 0.12), y: deck + 1.75, z: hz - 0.15 }, 0);
  p.box(DARK_WOOD, 0.2, 0.04, 0.2, { x: -bank * (hx - 0.12), y: deck + 1.88, z: hz - 0.15 });
  // The anchor's rope, off the bow into the water.
  p.rod(ROPE, 0.025, 0.025, 1.6, { x: 0, y: deck - 0.56, z: -hz - 0.58, rx: 0.8 }, 5);
  return p.merge()!;
}

/**
 * The treasure crate's two parts, a sea chest the size of the sim's box: its wood (a plank body and a domed lid), and
 * its iron bands with brass corners and lock, which shine.
 */
export function crateGeometries(): { wood: BufferGeometry; metal: BufferGeometry } {
  const [w, h, l] = CRATES.size;
  const body = h * 0.66, r = l / 2, dome = h - body, squash = dome / r;
  const seam = -h / 2 + body;
  const wood = new Parts();
  wood.box(WOOD, w, body, l, { y: -h / 2 + body / 2 }, 0.15);
  for (const y of [-h / 2 + body / 3, -h / 2 + (2 * body) / 3]) wood.box(DARK_WOOD, w + 0.006, 0.012, l + 0.006, { y }, 0);
  // The lid: half a cylinder along x, its round side up, squashed to the box's height.
  wood.add(new CylinderGeometry(r, r, w, 16, 1, false, 0, Math.PI), PLANK, { y: seam, rz: Math.PI / 2 }, [squash, 1, 1], 0.2);
  wood.box(DARK_WOOD, w + 0.01, 0.02, l + 0.01, { y: seam }, 0);
  const metal = new Parts();
  for (const x of [-w * 0.3, w * 0.3]) {
    metal.box(IRON, 0.055, 0.014, l + 0.03, { x, y: -h / 2 - 0.006 });
    for (const s of [-1, 1]) metal.box(IRON, 0.055, body + 0.01, 0.014, { x, y: -h / 2 + body / 2, z: s * (l / 2 + 0.006) });
    metal.add(new TorusGeometry(r + 0.006, 0.01, 5, 14, Math.PI), IRON, { x, y: seam, ry: Math.PI / 2 }, [1, squash, 1], 0.05);
  }
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      metal.box(BRASS, 0.07, 0.07, 0.07, { x: sx * (w / 2 - 0.02), y: -h / 2 + 0.02, z: sz * (l / 2 - 0.02) });
      metal.box(BRASS, 0.07, 0.05, 0.07, { x: sx * (w / 2 - 0.02), y: seam - 0.02, z: sz * (l / 2 - 0.02) });
    }
  }
  metal.box(BRASS, 0.1, 0.11, 0.025, { y: seam - 0.02, z: -l / 2 - 0.015 });
  metal.box(IRON, 0.03, 0.04, 0.03, { y: seam - 0.03, z: -l / 2 - 0.03 });
  metal.ring(BRASS, 0.032, 0.009, { y: seam + 0.035, z: -l / 2 - 0.03 }, Math.PI);
  return { wood: wood.merge()!, metal: metal.merge()! };
}

/** The rival courier's small raft: logs, two cross beams, its netted parcels, a mailbag and a red pennant. */
export function rivalRaft(size: readonly [number, number], deck: number): BufferGeometry {
  const p = new Parts();
  const [w, l] = size;
  const r = 0.2;
  const logs = Math.round(w / (2 * r));
  for (let k = 0; k < logs; k++) {
    const x = -w / 2 + r + (k * (w - 2 * r)) / (logs - 1);
    p.rod(LOG, r * 0.95, r, l + 0.08 * ((k * 5) % 3), { x, y: deck - r, rx: Math.PI / 2 }, 10, 0.25);
  }
  for (const z of [-l / 2 + 0.35, l / 2 - 0.35]) p.box(DARK_WOOD, w + 0.1, 0.07, 0.14, { y: deck + 0.02, z });
  // Two parcels under a net at the bow, a red mailbag beside them.
  p.box(KRAFT, 0.45, 0.3, 0.38, { x: -0.3, y: deck + 0.15, z: -0.75, ry: 0.1 });
  p.box(TAPE, 0.1, 0.305, 0.385, { x: -0.3, y: deck + 0.15, z: -0.75, ry: 0.1 });
  p.box(KRAFT, 0.36, 0.24, 0.3, { x: -0.25, y: deck + 0.42, z: -0.78, ry: -0.2 });
  for (const f of [-0.12, 0.12]) p.box(ROPE, 0.5, 0.012, 0.012, { x: -0.3, y: deck + 0.55, z: -0.76 + f, ry: 0.1 }, 0);
  p.ball(RED, 0.2, 0.18, 0.15, { x: 0.3, y: deck + 0.17, z: -0.9 });
  p.box(CREAM, 0.12, 0.08, 0.02, { x: 0.3, y: deck + 0.22, z: -1.05 }, 0);
  // A banner on a pole at the bow corner, square to the raft so it shows from behind and ahead: red, with a cream
  // envelope on it, the rival courier's colours.
  const px = -w / 2 + 0.2, pz = -l / 2 + 0.2;
  p.rod(DARK_WOOD, 0.03, 0.035, 1.9, { x: px, y: deck + 0.95, z: pz }, 6);
  p.box(DARK_WOOD, 0.7, 0.035, 0.035, { x: px + 0.32, y: deck + 1.82, z: pz });
  p.box(RED, 0.6, 0.5, 0.02, { x: px + 0.34, y: deck + 1.55, z: pz }, 0);
  for (const s of [-1, 1]) p.box(CREAM, 0.34, 0.22, 0.008, { x: px + 0.34, y: deck + 1.53, z: pz + s * 0.012 }, 0);
  for (const s of [-1, 1]) {
    for (const t of [-1, 1]) p.box(RED, 0.2, 0.02, 0.01, { x: px + 0.34 + t * 0.085, y: deck + 1.58, z: pz + s * 0.017, rz: t * -0.55 }, 0);
  }
  // The oar's post on the stern edge.
  p.rod(DARK_WOOD, 0.045, 0.06, RIVAL_POST, { x: RIVAL_OAR.x, y: deck + RIVAL_POST / 2, z: RIVAL_OAR.z }, 8);
  return p.merge()!;
}

/** m: the rival's oar post, where on its raft it stands, and the oar's pivot height over the deck. */
export const RIVAL_POST = 0.78;
export const RIVAL_OAR = { x: 0.1, z: 1.4, pivot: 0.72, inboard: 0.95, reach: 1.7, depth: 0.5 } as const;

/** The rival's oar about its pivot: the shaft runs along +z from the paws' end to the blade. */
export function rivalOar(deck: number): { geometry: BufferGeometry; length: number; pitch: number } {
  const drop = RIVAL_OAR.pivot + deck + RIVAL_OAR.depth;
  const length = Math.sqrt(drop * drop + RIVAL_OAR.reach * RIVAL_OAR.reach);
  const p = new Parts();
  const shaft = RIVAL_OAR.inboard + length - 0.4;
  p.rod(DARK_WOOD, 0.04, 0.045, shaft, { z: -RIVAL_OAR.inboard + shaft / 2, rx: Math.PI / 2 }, 8);
  p.box(DARK_WOOD, 0.035, 0.32, 0.8, { z: length });
  return { geometry: p.merge()!, length, pitch: Math.atan2(drop, RIVAL_OAR.reach) };
}
