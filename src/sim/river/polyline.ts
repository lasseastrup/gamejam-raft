// A river built from a centreline through control points and profiles of width and depth along it. The generator
// makes these from a seed (generate.ts); the sample river is one written by hand (sample.ts).
//
// The flow follows from conservation of discharge: the same water passes every cross-section, so where the river is
// narrow or shallow it runs fast, and where it is wide and deep it runs slow, without a speed set per stretch. Around
// a boulder the water parts as potential flow round a cylinder, and idles in a wake behind it. At a waterfall the
// surface draws down into the lip and drops to the plunge pool, which boils white and slack below it. Where it runs
// fast it stands in waves (waves.ts). At a fork an island parts it into two channels, each carrying its share. Ahead
// of a jetty it turns out round the tip, and in its lee it slows into an eddy. Round a bend it runs faster and deeper
// on the outside and sets toward the outside bank, and its surface banks up toward the outside, which is what turns
// the water (and what floats on it) round the bend. Through a fallen tree's boughs (a strainer) it churns white. A low
// bridge's piers part it as boulders do (they are among the boulders). Round a whirlpool's eye it turns and draws in,
// over a surface hollowed toward the eye. A beaver dam across a fork's slow channel holds that channel back to a still
// pond: the fork's shares already send the river down the other.
import { atan2, cos, exp, PI, sin } from '../core/dmath.ts';
import { GRAVITY } from '../rules/world.ts';
import { BENDS, BOULDERS, BRIDGES, DAMS, DOCKS, FALLS, STRAINERS, WAVES } from '../rules/river.ts';
import type {
  BiomeSpan, Boulder, Bridge, CentrePoint, Dam, Dock, Fall, Fork, Island, RiverField, RiverSample, Strainer, StrainerBough,
  Whirlpool,
} from './field.ts';
import { standingWaveSlope } from './waves.ts';

/** A value along the river: piecewise linear between keys at s (m), eased with smoothstep. */
export type Profile = readonly (readonly [number, number])[];

export interface RiverSpec {
  name: string;
  /** Control points of the centreline (x, z), in order downstream. */
  points: readonly (readonly [number, number])[];
  /** Full channel width (m) along s. */
  width: Profile;
  /** Deepest depth (m), mid-channel, along s. */
  depth: Profile;
  /** m³/s through every cross-section. */
  discharge: number;
  /** m of surface drop per m along the river. */
  slope: number;
  /** The surface's height (m) at s = 0. */
  surfaceY: number;
  /** In the channel, in order along the river. */
  boulders?: readonly Boulder[];
  /** Waterfalls: where each lip is (m along the river) and how far the river drops there (m), in order. */
  falls?: readonly { s: number; drop: number }[];
  /** Forks, in order: there `width` is the two channels' water together, and the island adds its own. */
  forks?: readonly ForkSpec[];
  /** Jetties, in order: where along the river, which bank, how far out and how long; the field places them. */
  docks?: readonly DockSpec[];
  /** Fallen trees, in order along the river; the field places them. */
  strainers?: readonly StrainerSpec[];
  /** Low bridges, in order along the river; the field places them. Their piers must be among `boulders`. */
  bridges?: readonly BridgeSpec[];
  /** Whirlpools, in order along the river; the field places their eyes. */
  whirlpools?: readonly WhirlpoolSpec[];
  /** The biomes, in order from 0 (the last runs to the river's end). Without them the river is all pine gorge. */
  biomes?: readonly BiomeSpan[];
}

/** A whirlpool as Whirlpool has it, but for its eye's place in the world, which the field works out. */
export type WhirlpoolSpec = Omit<Whirlpool, 'id' | 'x' | 'z'>;

export interface BridgeSpec {
  stretch: number;
  /** m along the river of its middle. */
  s: number;
  /** m across the river (right of downstream positive) of each pier, in order, and their radius. */
  piers: readonly number[];
  pierRadius: number;
  /** m from the surface up to the deck's underside. */
  clearance: number;
}

export interface DockSpec {
  kind: Dock['kind'];
  stretch: number;
  s: number;
  side: -1 | 1;
  reach: number;
  length: number;
}

export interface StrainerSpec {
  /**
   * m along the river of its root, the bank it fell from, how far out its trunk reaches from the water's edge (m), how
   * far it leans downstream from straight across (rad), and how thick its trunk is (m).
   */
  s: number;
  side: -1 | 1;
  reach: number;
  lean: number;
  radius: number;
  /**
   * Its boughs: where along the trunk (0 root, 1 tip), which way off it (1 downstream, -1 upstream), how long (m), how
   * far off the trunk's line (rad), how steeply up (rad; negative dips into the water) and how thick (m).
   */
  boughs: readonly { t: number; way: -1 | 1; length: number; spread: number; rise: number; radius: number }[];
}

/**
 * A strainer in the world, where its spec says on the bank as the river has it at its root (centre `c`, half width
 * `edge`): the trunk from `STRAINERS.rooted` m into the bank out past the water's edge, leaning downstream, and its
 * boughs off it. The generator uses it too, to see how far a crown reaches before it lets a tree fall.
 */
export function placeStrainer(st: StrainerSpec, c: CentrePoint, edge: number, id: number): Strainer {
  // Across (d, right of downstream) and along the river, to world: right of downstream is (-tz, tx).
  const wx = (a: number, l: number) => c.x - c.tz * a + c.tx * l;
  const wz = (a: number, l: number) => c.z + c.tx * a + c.tz * l;
  // The trunk's direction in (across, along): out from its bank, leaning downstream.
  const da = -st.side * cos(st.lean), dl = sin(st.lean);
  const rootA = st.side * (edge + STRAINERS.rooted);
  const length = (st.reach + STRAINERS.rooted) / cos(st.lean);
  const y = c.y + STRAINERS.float;
  let out = st.reach, l0 = Math.min(0, dl * length), l1 = Math.max(0, dl * length);
  const boughs: StrainerBough[] = st.boughs.map((b) => {
    const fa = rootA + da * length * b.t, fl = dl * length * b.t;
    // Turned off the trunk's line downstream (way 1) or upstream. Downstream is +along, so on the right bank, where the
    // trunk points to -d, that is clockwise in (across, along), and on the left bank anticlockwise.
    const turn = -st.side * b.way * b.spread;
    const ha = da * cos(turn) - dl * sin(turn), hl = da * sin(turn) + dl * cos(turn);
    const flat = b.length * cos(b.rise);
    const ea = fa + ha * flat, el = fl + hl * flat;
    out = Math.max(out, edge - st.side * ea);
    l0 = Math.min(l0, el);
    l1 = Math.max(l1, el);
    return { x0: wx(fa, fl), y0: y, z0: wz(fa, fl), x1: wx(ea, el), y1: y + b.length * sin(b.rise), z1: wz(ea, el), radius: b.radius };
  });
  const tipA = rootA + da * length, tipL = dl * length;
  return {
    id, s: st.s, side: st.side, edge, reach: st.reach, out, s0: st.s + l0 - st.radius, s1: st.s + l1 + st.radius,
    rootX: wx(rootA, 0), rootZ: wz(rootA, 0), tipX: wx(tipA, tipL), tipZ: wz(tipA, tipL), y, radius: st.radius, boughs,
  };
}

/** One channel of a fork: its full width and deepest depth (m), and its share of the discharge. */
export interface ForkChannel {
  width: number;
  depth: number;
  share: number;
}

export interface ForkSpec {
  /** m along the river where it starts to part and where it has rejoined; it parts and rejoins over `ramp` m. */
  s0: number;
  s1: number;
  ramp: number;
  /** m, the island's half width at its widest. */
  island: number;
  /** The channels left and right of the island, facing downstream, and which of them runs fast. */
  left: ForkChannel;
  right: ForkChannel;
  fast: -1 | 1;
  /** m along the river where a beaver dam closes its slow channel, if one does (between the island's head and tail). */
  dam?: number;
}

/** 0 where a fork's river runs as one channel, 1 where it runs as two. */
function parting(f: ForkSpec, s: number): number {
  if (s <= f.s0 || s >= f.s1) return 0;
  const t = Math.min(1, (s - f.s0) / f.ramp, (f.s1 - s) / f.ramp);
  return t * t * (3 - 2 * t);
}

/** m, a fork's island's half width at s: a lens between the end of the parting and the start of the rejoining. */
function islandHalf(f: ForkSpec, s: number): number {
  const head = f.s0 + f.ramp, tail = f.s1 - f.ramp;
  if (s <= head || s >= tail) return 0;
  const t = (2 * (s - head)) / (tail - head) - 1;
  return f.island * (1 - t * t);
}

/** How fast the island widens along the river at s (m across per m along; negative past its middle). */
function islandSlope(f: ForkSpec, s: number): number {
  const head = f.s0 + f.ramp, tail = f.s1 - f.ramp;
  if (s <= head || s >= tail) return 0;
  const t = (2 * (s - head)) / (tail - head) - 1;
  return (f.island * -2 * t * 2) / (tail - head);
}

/**
 * A beaver dam holds its channel back to a pond, so the river goes the other way: from DAMS.lead m above where it
 * starts to part down to the island's head, the water on the dam's side of the spine turns across toward the open
 * channel at DAMS.turn of its speed, easing in over the first 10 m, all but the slack along the dam's bank. Returns
 * that flow across the river (m/s, right of downstream positive) at (s, d), for water running `speed`.
 */
function damTurn(f: ForkSpec, s: number, d: number, hw: number, speed: number): number {
  if (f.dam === undefined || s <= f.s0 - DAMS.lead || s >= f.s0 + f.ramp) return 0;
  const side = f.fast < 0 ? 1 : -1, mid = spine(f);
  const into = side * (d - mid), bank = hw - side * mid;
  if (into <= 0 || into >= bank) return 0;
  const t = into / bank, lead = Math.min(1, (s - (f.s0 - DAMS.lead)) / 10);
  const ease = t < 1 - DAMS.slack ? 1 : smooth((1 - t) / DAMS.slack);
  return -side * DAMS.turn * speed * ease * lead;
}

/** m across the river of a fork's island's spine: the left channel's width less the right's, halved. */
function spine(f: ForkSpec): number {
  return (f.left.width - f.right.width) / 2;
}

/** A fork's water at a point, from forkWater. */
const forkWater = { depth: 0, speed: 0, cross: 0 };

/** Scratch for a standing wave's rise and slopes. */
const wave = { rise: 0, along: 0, across: 0 };

/** Spacing (m) of the dense centreline. */
const STEP = 1;
/** Segments searched either side of a hint. */
const WINDOW = 24;
/** Points either side over which the curvature that banks the surface is measured. */
const CURVE_SPAN = 3;
/** m along the river within which a boulder can change the flow at a point. */
const BOULDER_REACH = 14;

function profileAt(profile: Profile, s: number): number {
  if (s <= profile[0][0]) return profile[0][1];
  for (let i = 1; i < profile.length; i++) {
    const [s1, v1] = profile[i];
    if (s <= s1) {
      const [s0, v0] = profile[i - 1];
      const t = (s - s0) / (s1 - s0);
      const e = t * t * (3 - 2 * t);
      return v0 + (v1 - v0) * e;
    }
  }
  return profile[profile.length - 1][1];
}

/** Catmull-Rom through the control points, sampled densely, then resampled at an even STEP along its length. */
function buildCentreline(points: RiverSpec['points']): { x: number[]; z: number[] } {
  const raw: [number, number][] = [];
  const p = (i: number) => points[Math.max(0, Math.min(points.length - 1, i))];
  for (let i = 0; i < points.length - 1; i++) {
    const [x0, z0] = p(i - 1), [x1, z1] = p(i), [x2, z2] = p(i + 1), [x3, z3] = p(i + 2);
    const n = 64;
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      raw.push([
        0.5 * (2 * x1 + (-x0 + x2) * t + (2 * x0 - 5 * x1 + 4 * x2 - x3) * t2 + (-x0 + 3 * x1 - 3 * x2 + x3) * t3),
        0.5 * (2 * z1 + (-z0 + z2) * t + (2 * z0 - 5 * z1 + 4 * z2 - z3) * t2 + (-z0 + 3 * z1 - 3 * z2 + z3) * t3),
      ]);
    }
  }
  raw.push([points[points.length - 1][0], points[points.length - 1][1]]);
  // Resample evenly by arc length.
  const x: number[] = [raw[0][0]];
  const z: number[] = [raw[0][1]];
  let carried = 0;
  for (let i = 1; i < raw.length; i++) {
    let [ax, az] = raw[i - 1];
    const [bx, bz] = raw[i];
    let seg = Math.sqrt((bx - ax) * (bx - ax) + (bz - az) * (bz - az));
    while (carried + seg >= STEP) {
      const t = (STEP - carried) / seg;
      ax += (bx - ax) * t;
      az += (bz - az) * t;
      x.push(ax);
      z.push(az);
      seg = Math.sqrt((bx - ax) * (bx - ax) + (bz - az) * (bz - az));
      carried = 0;
    }
    carried += seg;
  }
  return { x, z };
}

export class PolylineRiver implements RiverField {
  readonly name: string;
  readonly length: number;
  readonly boulders: readonly Boulder[];
  readonly falls: readonly Fall[];
  readonly forks: readonly Fork[];
  readonly docks: readonly Dock[];
  readonly strainers: readonly Strainer[];
  readonly bridges: readonly Bridge[];
  readonly whirlpools: readonly Whirlpool[];
  readonly dams: readonly Dam[];
  readonly biomes: readonly BiomeSpan[];
  // What eddy() last found: the share of its speed the water keeps, and the outward flow it adds, as a share of that
  // speed. Fields rather than a returned pair, as sample() runs thousands of times a tick.
  private eddySlow = 1;
  private eddyTurn = 0;
  /** What it was made from, so a test can make the same river with a part left out. */
  readonly spec: RiverSpec;
  private readonly drops: readonly { s: number; drop: number }[];
  private readonly forkSpecs: readonly ForkSpec[];
  /** The dense centreline: point i is at s = i * STEP. */
  private readonly px: Float64Array;
  private readonly pz: Float64Array;
  private readonly tx: Float64Array;
  private readonly tz: Float64Array;
  private readonly halfW: Float64Array;
  private readonly maxDepth: Float64Array;
  private readonly meanSpeed: Float64Array;
  /**
   * Per point: how sharply the river has bent over the last `BENDS.trail` widths, from -1 (fully, to the left) to 1
   * (fully, to the right): the water takes that long to follow a bend.
   */
  private readonly bend: Float64Array;
  /** Per point: the centreline's curvature (1/m, positive turning right), over a few metres either side. */
  private readonly curve: Float64Array;
  /** Per point: the standing waves' height (m), phase (rad) and the phase's rate (rad/m). */
  private readonly waveAmp: Float64Array;
  private readonly wavePhase: Float64Array;
  private readonly waveRate: Float64Array;

  constructor(spec: RiverSpec) {
    this.spec = spec;
    this.name = spec.name;
    this.boulders = spec.boulders ?? [];
    this.drops = spec.falls ?? [];
    this.forkSpecs = spec.forks ?? [];
    this.forks = this.forkSpecs.map((f) => ({ s0: f.s0, head: f.s0 + f.ramp, tail: f.s1 - f.ramp, s1: f.s1, d: spine(f), half: f.island, fast: f.fast }));
    const { x, z } = buildCentreline(spec.points);
    const n = x.length;
    this.px = Float64Array.from(x);
    this.pz = Float64Array.from(z);
    this.tx = new Float64Array(n);
    this.tz = new Float64Array(n);
    this.halfW = new Float64Array(n);
    this.maxDepth = new Float64Array(n);
    this.meanSpeed = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      const dx = x[b] - x[a], dz = z[b] - z[a];
      const len = Math.sqrt(dx * dx + dz * dz) || 1;
      this.tx[i] = dx / len;
      this.tz[i] = dz / len;
      const s = i * STEP;
      const w = profileAt(spec.width, s);
      const d = profileAt(spec.depth, s);
      let island = 0;
      for (const f of this.forkSpecs) island = Math.max(island, islandHalf(f, s));
      this.halfW[i] = w / 2 + island;
      this.maxDepth[i] = d;
      // A parabolic bed holds 2/3 of width × depth; the discharge through it sets the mean speed.
      this.meanSpeed[i] = spec.discharge / ((2 / 3) * w * d);
    }
    this.length = (n - 1) * STEP;
    this.bend = new Float64Array(n);
    this.curve = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - CURVE_SPAN), b = Math.min(n - 1, i + CURVE_SPAN);
      if (b > a) {
        const cross = this.tx[a] * this.tz[b] - this.tz[a] * this.tx[b];
        const dot = this.tx[a] * this.tx[b] + this.tz[a] * this.tz[b];
        this.curve[i] = atan2(cross, dot) / ((b - a) * STEP);
      }
    }
    for (let i = 0; i < n; i++) {
      const back = Math.max(0, i - Math.max(4, Math.round((BENDS.trail * 2 * this.halfW[i]) / STEP)));
      if (back === i) continue;
      // The turn from there to here, positive to the right (the tangents' cross product), over the metres between.
      const cross = this.tx[back] * this.tz[i] - this.tz[back] * this.tx[i];
      const dot = this.tx[back] * this.tx[i] + this.tz[back] * this.tz[i];
      const sharp = ((atan2(cross, dot) / ((i - back) * STEP)) * this.halfW[i]) / BENDS.full;
      this.bend[i] = sharp < -1 ? -1 : sharp > 1 ? 1 : sharp;
    }
    this.waveAmp = new Float64Array(n);
    this.wavePhase = new Float64Array(n);
    this.waveRate = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const v = this.meanSpeed[i];
      const t = Math.max(0, Math.min(1, (v - WAVES.from) / (WAVES.full - WAVES.from)));
      const s = i * STEP;
      // Too disturbed over a waterfall's tongue and in its boil; a fork's channels run their own speeds.
      const calm = this.drops.some((f) => s > f.s - FALLS.brink - 4 && s < f.s + FALLS.boil) ||
        this.forkSpecs.some((f) => s > f.s0 && s < f.s1);
      this.waveAmp[i] = calm ? 0 : WAVES.height * t * t * (3 - 2 * t);
      const slow = Math.max(v, WAVES.slowest);
      this.waveRate[i] = GRAVITY / (slow * slow);
      if (i > 0) this.wavePhase[i] = this.wavePhase[i - 1] + (STEP * (this.waveRate[i - 1] + this.waveRate[i])) / 2;
    }
    this.falls = this.drops.map((f) => {
      const c = this.centre(f.s);
      const i = this.index(f.s);
      // Just above the lip, drawn down, and the pool below it.
      const top = this.surfaceAt(f.s - 1e-9), bottom = this.surfaceAt(f.s);
      return { s: f.s, x: c.x, z: c.z, tx: c.tx, tz: c.tz, halfWidth: this.halfW[i], top, bottom, drop: top - bottom, speed: this.meanSpeed[i] };
    });
    this.docks = (spec.docks ?? []).map((d, id) => this.placeDock(d, id));
    this.strainers = (spec.strainers ?? []).map((st, id) => placeStrainer(st, this.centre(st.s), this.halfWidth(st.s), id));
    this.bridges = (spec.bridges ?? []).map((b, id) => {
      const c = this.centre(b.s);
      return {
        id, s: b.s, stretch: b.stretch, x: c.x, z: c.z, tx: c.tx, tz: c.tz, halfWidth: this.halfWidth(b.s), abutment: BRIDGES.abutment,
        under: c.y + b.clearance, thick: BRIDGES.thick, wide: BRIDGES.wide, piers: b.piers, pierRadius: b.pierRadius,
      };
    });
    this.whirlpools = (spec.whirlpools ?? []).map((w, id) => {
      const c = this.centre(w.s);
      return { ...w, id, x: c.x - c.tz * w.d, z: c.z + c.tx * w.d };
    });
    const biomes = spec.biomes ?? [{ id: 'pine', s0: 0, s1: this.length }];
    this.biomes = biomes.map((b, k) => (k === biomes.length - 1 ? { ...b, s1: this.length } : b));
    this.dams = this.forkSpecs.filter((f) => f.dam !== undefined).map((f, id) => {
      const s = f.dam!, side: -1 | 1 = f.fast < 0 ? 1 : -1;
      const ch = side < 0 ? f.left : f.right;
      const d = spine(f) + side * (islandHalf(f, s) + ch.width / 2);
      const c = this.centre(s);
      return {
        id, s, d, half: ch.width / 2, side, head: f.s0 + f.ramp, x: c.x - c.tz * d, y: c.y, z: c.z + c.tx * d, tx: c.tx, tz: c.tz,
        depth: ch.depth, height: DAMS.height, thick: DAMS.thick,
      };
    });
  }

  /** A jetty where its spec says, on the bank as the field has it there. */
  private placeDock(d: DockSpec, id: number): Dock {
    const c = this.centre(d.s);
    const edge = this.halfWidth(d.s);
    // Across the river (right of downstream is (-tz, tx)) and along it, to world.
    const at = (across: number, along: number) => ({ x: c.x - c.tz * across + c.tx * along, z: c.z + c.tx * across + c.tz * along });
    const mid = at(d.side * (edge + 1 - (d.reach + 1) / 2), 0);
    const post = at(d.side * (edge - d.reach + 0.3), d.length / 2 - 0.3);
    const basket = at(d.side * (edge - 0.9), 0);
    return {
      id, kind: d.kind, stretch: d.stretch, s: d.s, side: d.side, reach: d.reach, length: d.length, edge,
      x: mid.x, z: mid.z, tx: c.tx, tz: c.tz, deckY: c.y + DOCKS.deck,
      postX: post.x, postZ: post.z, basketX: basket.x, basketZ: basket.z,
    };
  }

  /**
   * How the jetties move the water at (s, d): `eddySlow`, the share of its speed it keeps (still beside a jetty and in
   * its lee, easing back upstream of it, out toward the channel and downstream), and `eddyTurn`, how fast it turns
   * out ahead of one, as a share of its speed (positive toward +d).
   */
  private eddy(s: number, d: number): void {
    let k = 1, turn = 0;
    for (const dock of this.docks) {
      const along = s - (dock.s + dock.length / 2);
      const lee = DOCKS.lee * dock.reach, ahead = DOCKS.approach * dock.reach;
      if (along < -dock.length - ahead || along > lee) continue;
      const out = dock.edge - dock.side * d;
      if (out > dock.reach + DOCKS.beside) continue;
      const a = along < -dock.length ? smooth((along + dock.length + dock.reach) / dock.reach) : along > lee / 2 ? 1 - smooth((along - lee / 2) / (lee / 2)) : 1;
      const b = out <= dock.reach ? 1 : 1 - smooth((out - dock.reach) / DOCKS.beside);
      k = Math.min(k, 1 - (1 - DOCKS.slack) * a * b);
      // Ahead of its face the water turns out toward the channel to pass the tip: fully by half a reach out.
      if (along < -dock.length) turn -= dock.side * DOCKS.turn * b * smooth((along + dock.length + ahead) / (ahead - dock.reach / 2));
    }
    this.eddySlow = k;
    this.eddyTurn = turn;
  }

  /** How white the water runs through a fallen tree at (x, z): churned along its trunk, where its boughs comb the water. */
  private churn(x: number, z: number, s: number): number {
    let t = 0;
    for (const st of this.strainers) {
      if (s < st.s0 - STRAINERS.churn || s > st.s1 + STRAINERS.churn) continue;
      const ex = st.tipX - st.rootX, ez = st.tipZ - st.rootZ;
      let k = ((x - st.rootX) * ex + (z - st.rootZ) * ez) / (ex * ex + ez * ez);
      k = k < 0 ? 0 : k > 1 ? 1 : k;
      const qx = st.rootX + ex * k - x, qz = st.rootZ + ez * k - z;
      t = Math.max(t, 0.8 * (1 - Math.sqrt(qx * qx + qz * qz) / STRAINERS.churn));
    }
    return t;
  }

  /**
   * The surface's height at s: falling at the profile's slope, drawing down over the brink above each lip, and the
   * whole drop lower below it.
   */
  private surfaceAt(s: number): number {
    let y = this.spec.surfaceY - this.spec.slope * s;
    for (const f of this.drops) {
      if (s >= f.s) y -= f.drop;
      else if (s > f.s - FALLS.brink) {
        const t = (s - (f.s - FALLS.brink)) / FALLS.brink;
        y -= FALLS.drawdown * t * t;
      }
    }
    return y;
  }

  /** How much more the surface falls per metre at s than the profile's slope: only over a brink. */
  private brinkSlope(s: number): number {
    let k = 0;
    for (const f of this.drops) {
      if (s < f.s && s > f.s - FALLS.brink) k -= (2 * FALLS.drawdown * (s - (f.s - FALLS.brink))) / (FALLS.brink * FALLS.brink);
    }
    return k;
  }

  private index(s: number): number {
    return Math.max(0, Math.min(this.px.length - 1, Math.round(s / STEP)));
  }

  halfWidth(s: number): number {
    // Between points, as sample() does: round an island's head the width changes by a fifth of a metre a metre.
    const sc = Math.max(0, Math.min(this.length, s));
    const i = Math.min(this.px.length - 2, Math.floor(sc / STEP));
    const t = (sc - i * STEP) / STEP;
    return this.halfW[i] + (this.halfW[i + 1] - this.halfW[i]) * t;
  }

  island(s: number, out: Island): Island {
    out.d = 0;
    out.half = 0;
    for (const f of this.forkSpecs) {
      const half = islandHalf(f, s);
      if (half > 0) {
        out.d = spine(f);
        out.half = half;
      }
    }
    return out;
  }

  /**
   * The water at (s, d) in a fork, into `forkWater`: the one channel it parts from blends into the two channels'
   * own sections, each carrying its share of the discharge, and round the island each channel shifts outward as the
   * island widens, its water with it. False on the island itself.
   */
  private forkWater(f: ForkSpec, s: number, d: number, u: number, depthMax: number, vMean: number, hw: number): boolean {
    const k = parting(f, s), half = islandHalf(f, s), mid = spine(f);
    if (half > 0 && Math.abs(d - mid) < half) return false;
    let depth = 0, speed = 0;
    if (k < 1) {
      const u2 = u * u;
      depth = depthMax * (1 - u2) * (1 - k);
      speed = vMean * (35 / 32) * (1 - u2 * u2) * (1 - k);
    }
    const left = d < mid;
    const ch = left ? f.left : f.right;
    const chHalf = ch.width / 2;
    const uc = (d - (left ? mid - half - chHalf : mid + half + chHalf)) / chHalf;
    if (uc > -1 && uc < 1) {
      const uc2 = uc * uc;
      depth += k * ch.depth * (1 - uc2);
      speed += k * ((ch.share * this.spec.discharge) / ((2 / 3) * ch.width * ch.depth)) * (35 / 32) * (1 - uc2 * uc2);
    }
    forkWater.depth = depth;
    forkWater.speed = speed;
    forkWater.cross = (left ? -1 : 1) * islandSlope(f, s) * speed + damTurn(f, s, d, hw, speed);
    return true;
  }

  centre(s: number, out: CentrePoint = { x: 0, y: 0, z: 0, tx: 0, tz: -1 }): CentrePoint {
    const sc = Math.max(0, Math.min(this.length, s));
    const i = Math.min(this.px.length - 2, Math.floor(sc / STEP));
    const t = (sc - i * STEP) / STEP;
    out.x = this.px[i] + (this.px[i + 1] - this.px[i]) * t;
    out.z = this.pz[i] + (this.pz[i + 1] - this.pz[i]) * t;
    out.y = this.surfaceAt(sc);
    out.tx = this.tx[i] + (this.tx[i + 1] - this.tx[i]) * t;
    out.tz = this.tz[i] + (this.tz[i + 1] - this.tz[i]) * t;
    const len = Math.sqrt(out.tx * out.tx + out.tz * out.tz) || 1;
    out.tx /= len;
    out.tz /= len;
    return out;
  }

  heading(s: number): number {
    const i = this.index(s);
    return atan2(-this.tx[i], -this.tz[i]);
  }

  sample(x: number, z: number, out: RiverSample, hint = -1): RiverSample {
    const n = this.px.length;
    let lo = 0, hi = n - 2;
    if (hint >= 0) {
      lo = Math.max(0, hint - WINDOW);
      hi = Math.min(n - 2, hint + WINDOW);
    }
    let best = -1, bestD2 = Infinity, bestT = 0;
    for (let pass = 0; pass < 2 && best < 0; pass++) {
      for (let i = lo; i <= hi; i++) {
        const ax = this.px[i], az = this.pz[i];
        const ex = this.px[i + 1] - ax, ez = this.pz[i + 1] - az;
        const len2 = ex * ex + ez * ez;
        let t = ((x - ax) * ex + (z - az) * ez) / len2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = ax + ex * t - x, qz = az + ez * t - z;
        const d2 = qx * qx + qz * qz;
        if (d2 < bestD2) {
          bestD2 = d2;
          best = i;
          bestT = t;
        }
      }
      // A hint that left the point outside its window (the best is at the window's edge) gets a full search.
      if (hint >= 0 && (best === lo && lo > 0 || best === hi && hi < n - 2)) {
        best = -1;
        bestD2 = Infinity;
        lo = 0;
        hi = n - 2;
      }
    }
    const i = best;
    const ax = this.px[i], az = this.pz[i];
    const ex = this.px[i + 1] - ax, ez = this.pz[i + 1] - az;
    const len = Math.sqrt(ex * ex + ez * ez);
    const ux = ex / len, uz = ez / len;
    // Right of the downstream direction: (-uz, ux).
    const d = (x - ax) * -uz + (z - az) * ux;
    const s = Math.max(0, Math.min(this.length, (i + bestT) * STEP));
    const hw = this.halfW[i] + (this.halfW[i + 1] - this.halfW[i]) * bestT;
    const depthMax = this.maxDepth[i] + (this.maxDepth[i + 1] - this.maxDepth[i]) * bestT;
    // Round a bend the surface banks up toward the outside, by the water's speed squared times the curvature over g
    // per m across: the slope that turns the water round the bend, and turns what floats on it too (the bank's foot
    // rises with it).
    const vSection = this.meanSpeed[i] + (this.meanSpeed[i + 1] - this.meanSpeed[i]) * bestT;
    const tilt = -(this.curve[i] + (this.curve[i + 1] - this.curve[i]) * bestT) * vSection * vSection / GRAVITY;
    const surfaceY = (this.drops.length > 0 ? this.surfaceAt(s) : this.spec.surfaceY - this.spec.slope * s) + tilt * Math.max(-hw, Math.min(hw, d));
    const u = d / hw;
    out.s = s;
    out.d = d;
    out.halfWidth = hw;
    out.surfaceY = surfaceY;
    // The surface falls along the river at the profile's slope, and faster over a brink.
    const fall = this.drops.length > 0 ? this.spec.slope - this.brinkSlope(s) : this.spec.slope;
    out.slopeX = -fall * ux - tilt * uz;
    out.slopeZ = -fall * uz + tilt * ux;
    out.segment = i;
    const amp = this.waveAmp[i] + (this.waveAmp[i + 1] - this.waveAmp[i]) * bestT;
    out.waveAmp = amp;
    out.wavePhase = this.wavePhase[i] + (this.wavePhase[i + 1] - this.wavePhase[i]) * bestT;
    let fork: ForkSpec | null = null, dammed: ForkSpec | null = null;
    for (const f of this.forkSpecs) {
      if (s > f.s0 && s < f.s1) fork = f;
      else if (f.dam !== undefined && s > f.s0 - DAMS.lead && s <= f.s0) dammed = f;
    }
    if (u > -1 && u < 1) {
      const u2 = u * u;
      const vMean = vSection;
      // Fast across most of the channel, slowing toward the banks as (1 - u⁴). Over the parabolic bed, speed times
      // depth integrates to 32/35 of the mean speed times the area, so this factor makes the section carry exactly
      // the discharge.
      let v = vMean * (35 / 32) * (1 - u2 * u2);
      let depth = depthMax * (1 - u2), cross = 0;
      if (fork) {
        if (!this.forkWater(fork, s, d, u, depthMax, vMean, hw)) {
          // On the island: dry land rising from its edges like a bank.
          const inside = islandHalf(fork, s) - Math.abs(d - spine(fork));
          out.inChannel = false;
          out.depth = 0;
          out.groundY = surfaceY + Math.min(3, inside * 0.55);
          out.flowX = 0;
          out.flowZ = 0;
          out.turbulence = 0;
          return out;
        }
        v = forkWater.speed;
        depth = forkWater.depth;
        cross = forkWater.cross;
      } else {
        const bend = this.bend[i] + (this.bend[i + 1] - this.bend[i]) * bestT;
        if (bend !== 0) {
          // Round a bend the water runs faster and deeper toward the outside bank and slower over the shallows inside,
          // and its surface sets toward the outside. Both skews are odd across the channel, so the section still
          // carries (very nearly) its discharge. A bend to the right has its outside at negative u.
          v *= 1 - BENDS.skew * bend * u;
          depth *= 1 - BENDS.scour * bend * u;
          cross = -BENDS.drift * bend * vMean * (1 - u2 * u2);
        }
        // Above a dammed fork the water already leans toward the open channel.
        if (dammed) cross += damTurn(dammed, s, d, hw, v);
      }
      out.inChannel = true;
      out.depth = depth;
      out.groundY = surfaceY - out.depth;
      if (amp > 0) {
        // The waves stand on the mean surface: the bed stays where it is, and their faces tilt the surface.
        standingWaveSlope(amp, out.wavePhase, u, wave);
        const rate = this.waveRate[i] + (this.waveRate[i + 1] - this.waveRate[i]) * bestT;
        const along = wave.along * rate, across = wave.across / hw;
        out.surfaceY += wave.rise;
        out.slopeX += along * ux - across * uz;
        out.slopeZ += along * uz + across * ux;
      }
      if (this.docks.length > 0) {
        // Round a jetty: the water ahead of it turns out at a share of its free speed, and slows into its lee.
        this.eddy(s, d);
        cross = cross * this.eddySlow + this.eddyTurn * v;
        v *= this.eddySlow;
      }
      out.flowX = ux * v - uz * cross;
      out.flowZ = uz * v + ux * cross;
      let turb = (v - 2.6) / 2.4;
      if (this.whirlpools.length > 0) turb = Math.max(turb, this.swirl(x, z, out));
      if (this.boulders.length > 0) turb = Math.max(turb, this.partAroundBoulders(x, z, s, ux, uz, v, out));
      if (this.strainers.length > 0) turb = Math.max(turb, this.churn(x, z, s));
      for (const f of this.drops) {
        const below = s - f.s;
        if (below >= 0 && below < FALLS.boil) {
          // The fall's water plunges deep, so at its foot the surface churns white and barely moves on.
          const t = below / FALLS.boil;
          const k = FALLS.slack + (1 - FALLS.slack) * t;
          out.flowX *= k;
          out.flowZ *= k;
          turb = Math.max(turb, 1 - t);
        } else if (below < 0 && below > -FALLS.brink) {
          // The tongue sliding over the lip runs fast but glassy.
          turb = Math.min(turb, 0.15);
        }
      }
      out.turbulence = turb < 0 ? 0 : turb > 1 ? 1 : turb;
    } else {
      out.inChannel = false;
      out.depth = 0;
      // The bank rises away from the water's edge, to about 3 m.
      const beyond = Math.abs(d) - hw;
      out.groundY = surfaceY + Math.min(3, beyond * 0.55);
      out.flowX = 0;
      out.flowZ = 0;
      out.turbulence = 0;
    }
    return out;
  }

  /**
   * Turns the water at (x, z) round any whirlpool it is in: as a solid inside the core, slowing as 1/r beyond and
   * fading out toward its reach, and drawn in a little toward the eye, in the slack beside the current (the river's own
   * flow stilled toward the eye), over a surface hollowed toward the eye as the turning water's would be (a Rankine
   * vortex's). Returns how churned the water is there: white round the core's
   * edge, where it turns fastest.
   */
  private swirl(x: number, z: number, out: RiverSample): number {
    let churn = 0;
    for (const w of this.whirlpools) {
      const px = x - w.x, pz = z - w.z;
      const r2 = px * px + pz * pz;
      if (r2 >= w.reach * w.reach) continue;
      const r = Math.sqrt(r2), half = w.reach / 2, rc2 = w.core * w.core;
      // Full strength out to half its reach, then easing to nothing at its reach.
      let fade = 1, dFade = 0;
      if (r > half) {
        const t = (r - half) / half;
        fade = 1 - t * t * (3 - 2 * t);
        dFade = (-6 * t * (1 - t)) / half;
      }
      const inside = r < w.core;
      const turn = (inside ? (w.speed * r) / w.core : (w.speed * w.core) / r) * fade;
      const hollow = inside ? -w.dip * (1 - r2 / (2 * rc2)) : (-w.dip * rc2) / (2 * r2);
      const dHollow = inside ? (w.dip * r) / rc2 : (w.dip * rc2) / (r2 * r);
      const rise = hollow * fade;
      out.surfaceY += rise;
      out.depth = Math.max(0, out.depth + rise);
      const still = 1 - w.hold * fade;
      out.flowX *= still;
      out.flowZ *= still;
      if (r > 1e-6) {
        const k = turn / r, g = (dHollow * fade + hollow * dFade) / r;
        out.flowX += k * (w.sense * -pz - w.pull * px);
        out.flowZ += k * (w.sense * px - w.pull * pz);
        out.slopeX += g * px;
        out.slopeZ += g * pz;
      }
      const ring = 1 - Math.abs(r - w.core) / w.core;
      if (ring > 0) churn = Math.max(churn, ring * ring * (3 - 2 * ring) * 0.75 * Math.min(1, w.speed / 2));
    }
    return churn;
  }

  /**
   * Bends the flow at (x, z) round the boulders near s: each adds its change to a uniform stream of speed v along
   * (ux, uz), as potential flow round a cylinder, slowed in its lee. Returns how churned the water is there.
   */
  private partAroundBoulders(x: number, z: number, s: number, ux: number, uz: number, v: number, out: RiverSample): number {
    const list = this.boulders;
    let lo = 0, hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].s < s - BOULDER_REACH) lo = mid + 1;
      else hi = mid;
    }
    let churn = 0;
    for (let k = lo; k < list.length && list[k].s < s + BOULDER_REACH; k++) {
      const b = list[k];
      const px = x - b.x, pz = z - b.z;
      const a = px * ux + pz * uz;
      const c = -px * uz + pz * ux;
      const r2 = a * a + c * c, rr = b.r * b.r;
      const inWake = a > 0 && a < BOULDERS.wakeLength * b.r && c * c < 9 * rr;
      if (r2 > 36 * rr && !inWake) continue;
      if (r2 <= rr) {
        out.flowX = 0;
        out.flowZ = 0;
        return 1;
      }
      const q = rr / (r2 * r2);
      let along = v * (1 - q * (a * a - c * c));
      let across = -v * 2 * q * a * c;
      if (a > 0) {
        const wake = BOULDERS.wakeStrength * exp(-(c * c) / (rr * (1 + a / (2 * b.r)))) * exp((-3 * a) / (BOULDERS.wakeLength * b.r));
        along *= 1 - wake;
        across *= 1 - wake;
      }
      out.flowX += (along - v) * ux - across * uz;
      out.flowZ += (along - v) * uz + across * ux;
      // White water piles up against the boulder's face and churns down its sides.
      churn = Math.max(churn, (v / 3) * (rr / r2) * 2);
    }
    return churn;
  }

  /** The dense centreline, for the renderer and tests. */
  points(): { x: Float64Array; z: Float64Array; step: number } {
    return { x: this.px, z: this.pz, step: STEP };
  }
}

/** Half a turn, for tests that compare headings. */
export const HALF_TURN = PI;

/** 0 below 0, 1 above 1, easing between. */
function smooth(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}
