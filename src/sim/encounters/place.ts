// Where a run's encounters are (docs/GAME-DESIGN.md §7): a pass after the river generator, drawn from the seed on its
// own streams, so every river keeps its segments, docks, driftwood and hazards exactly as they were. A run meets
// ENCOUNTERS.count set pieces of different kinds, each in calm water (never in narrows, rapids or a waterfall's run-out),
// in stretches drawn with later ones a little more likely, and finds crates adrift in a few stretches. Every number is
// in rules/encounters.ts.
import { hypot, PI } from '../core/dmath.ts';
import { Rng } from '../core/rng.ts';
import { CRATES, ENCOUNTERS, RIDER, RIVAL, type SetPieceKind, THIEVES, TOLL, TRADER } from '../rules/encounters.ts';
import type { BuildPiece } from '../rules/pieces.ts';
import { SHOP } from '../rules/post.ts';
import { DOCKS, type SegmentKind } from '../rules/river.ts';
import type { Island, RiverField } from '../river/field.ts';
import { type Driftwood, type GeneratedRiver, luckyDriftwood, type Segment } from '../river/generate.ts';

/** A treasure crate adrift: where it lies, which way, and the coins inside. */
export interface CrateSpot {
  s: number;
  d: number;
  x: number;
  z: number;
  yaw: number;
  coins: number;
}

/** A set piece's place at the water's edge: along the river, its bank (-1 left, 1 right), and across (d) and in the world. */
export interface BankSpot {
  stretch: number;
  s: number;
  side: -1 | 1;
  d: number;
  x: number;
  z: number;
}

export interface RiderPlan extends BankSpot {
  fare: number;
}

export interface TollPlan {
  stretch: number;
  /** The bridge's place in the river's bridges, and its s. */
  bridge: number;
  s: number;
  price: number;
  /** The keeper's booth: its bank, and where it stands. */
  side: -1 | 1;
  x: number;
  z: number;
}

export interface RivalPlan {
  /** Where it sets off: -1 with the raft from the post office, else from landing `from`'s trading post. */
  from: number;
  /** Its share of the water's speed, and s it waits at each landing (by landing). */
  pace: number;
  waits: number[];
}

export interface TraderPlan extends BankSpot {
  /** What it sells besides the swap: pieces at its price. */
  goods: { piece: BuildPiece; price: number }[];
}

export interface EncounterPlan {
  crates: CrateSpot[];
  rider: RiderPlan | null;
  thieves: BankSpot | null;
  toll: TollPlan | null;
  rival: RivalPlan | null;
  trader: TraderPlan | null;
}

export function emptyPlan(): EncounterPlan {
  return { crates: [], rider: null, thieves: null, toll: null, rival: null, trader: null };
}

const FAST: readonly SegmentKind[] = ['rocks', 'rapids', 'narrows', 'falls'];
const KINDS: readonly SetPieceKind[] = ['rider', 'thieves', 'toll', 'rival', 'trader'];
/** m between the places along a span that a set piece is tried at. */
const STEP = 4;

const isle: Island = { d: 0, half: 0 };

/** The run's encounters on a generated river. */
export function placeEncounters(g: GeneratedRiver): EncounterPlan {
  const rng = new Rng(g.seed, 'encounters');
  const plan = emptyPlan();
  const count = rng.int(ENCOUNTERS.count[0], ENCOUNTERS.count[1] + 1);
  const left = [...KINDS];
  /** s of each set piece placed so far, kept apart. */
  const taken: number[] = [];
  // Everything adrift the river lays (Lucky Current's too), which nothing may be set down on.
  const drift = [...g.driftwood, ...luckyDriftwood(g)];
  for (let n = 0; n < count && left.length > 0;) {
    // A kind by weight; one that finds no room anywhere is dropped and another drawn in its place.
    const total = left.reduce((sum, k) => sum + ENCOUNTERS.weight[k], 0);
    let roll = rng.range(0, total);
    let k = 0;
    while (k < left.length - 1 && roll >= ENCOUNTERS.weight[left[k]]) roll -= ENCOUNTERS.weight[left[k++]];
    const kind = left.splice(k, 1)[0];
    if (place(kind, g, plan, taken, drift)) n++;
  }
  plan.crates = crates(new Rng(g.seed, 'encounters:crates'), g, plan, [], drift);
  return plan;
}

/** Lucky Current's crates: the same rules drawn again on their own stream, every other one kept, none where one lies. */
export function luckyCrates(g: GeneratedRiver, plan: EncounterPlan): CrateSpot[] {
  const drift = [...g.driftwood, ...luckyDriftwood(g)];
  return crates(new Rng(g.seed, 'encounters:lucky'), g, plan, plan.crates, drift).filter((_, k) => k % 2 === 0);
}

function place(kind: SetPieceKind, g: GeneratedRiver, plan: EncounterPlan, taken: number[], drift: readonly Driftwood[]): boolean {
  const rng = new Rng(g.seed, `encounters:${kind}`);
  const river = g.river;
  if (kind === 'rival') {
    const landings = g.stretches.length - 1;
    const from = landings > 0 && rng.next() >= RIVAL.fromOffice ? rng.int(0, landings) : -1;
    const pace = rng.range(RIVAL.pace[0], RIVAL.pace[1]);
    const waits = Array.from({ length: Math.max(0, landings) }, () => rng.range(RIVAL.wait[0], RIVAL.wait[1]));
    plan.rival = { from, pace, waits };
    return true;
  }
  if (kind === 'toll') {
    const bridges = river.bridges.filter((br) => {
      const seg = segmentAt(g.segments, br.s);
      return seg !== null && seg.kind === 'glide' && seg.stretch >= 0 && calmAt(g.segments, br.s) && apart(taken, br.s);
    });
    const br = pickByStretch(rng, bridges, (b) => b.stretch);
    if (!br) return false;
    const side: -1 | 1 = rng.next() < 0.5 ? -1 : 1;
    const s = br.s - TOLL.upstream;
    const c = river.centre(s);
    const d = side * (river.halfWidth(s) + TOLL.fromBank);
    plan.toll = { stretch: br.stretch, bridge: br.id, s: br.s, price: rng.int(TOLL.price[0], TOLL.price[1] + 1), side, x: c.x - c.tz * d, z: c.z + c.tx * d };
    taken.push(br.s);
    return true;
  }
  const spots: BankSpot[] = [];
  for (const sp of calmSpans(g.segments)) {
    const seg = sp.seg;
    if (kind === 'rider' && seg.kind !== 'glide') continue;
    if (kind === 'thieves' && seg.kind !== 'glide' && seg.biome !== 'marsh') continue;
    if (kind === 'trader' && (seg.kind !== 'glide' || !TRADER.stretches.includes(seg.stretch))) continue;
    if (kind === 'thieves' && seg.speed > THIEVES.maxFlow) continue;
    for (let s = sp.from; s <= sp.to; s += STEP) {
      if (!apart(taken, s) || !clearOf(river, s)) continue;
      for (const side of [-1, 1] as const) {
        const hw = river.halfWidth(s);
        const fromBank = kind === 'rider' ? RIDER.fromBank : kind === 'thieves' ? THIEVES.fromBank : TRADER.fromBank;
        const d = side * (hw - fromBank);
        if (kind === 'trader' && !traderFits(drift, s, d, hw)) continue;
        if (river.boulders.some((b) => near(b.s, b.d, s, d, b.r + ENCOUNTERS.boulderClear))) continue;
        const c = river.centre(s);
        spots.push({ stretch: seg.stretch, s, side, d, x: c.x - c.tz * d, z: c.z + c.tx * d });
      }
    }
  }
  const spot = pickByStretch(rng, spots, (sp) => sp.stretch);
  if (!spot) return false;
  taken.push(spot.s);
  if (kind === 'rider') plan.rider = { ...spot, fare: rng.int(RIDER.fare[0], RIDER.fare[1] + 1) };
  else if (kind === 'thieves') plan.thieves = spot;
  else plan.trader = { ...spot, goods: goods(rng) };
  return true;
}

/** The trader's wares: a piece or two from its pool, each at its share of a shop's price. */
function goods(rng: Rng): { piece: BuildPiece; price: number }[] {
  const n = rng.int(TRADER.goods[0], TRADER.goods[1] + 1);
  return rng.shuffle([...TRADER.pool]).slice(0, n).map((piece) => ({
    piece, price: Math.max(1, Math.round((SHOP.prices[piece] ?? 8) * TRADER.discount)),
  }));
}

/** Room for the trader's raft: wide open water past it, and nothing adrift where it anchors. */
function traderFits(drift: readonly Driftwood[], s: number, d: number, hw: number): boolean {
  if (2 * hw - TRADER.fromBank - TRADER.half[0] < 14) return false;
  const reach = hypot(TRADER.half[0], TRADER.half[1]) + TRADER.spacing;
  return !drift.some((w) => near(w.s, w.d, s, d, reach));
}

/** Crates through the calm water of each stretch that rolls one: off the banks, clear of everything else. */
function crates(rng: Rng, g: GeneratedRiver, plan: EncounterPlan, others: readonly CrateSpot[], drift: readonly Driftwood[]): CrateSpot[] {
  const river = g.river;
  const out: CrateSpot[] = [];
  const spans = calmSpans(g.segments);
  for (const st of g.stretches) {
    const roll = rng.next();
    const mine = spans.filter((sp) => sp.seg.stretch === st.index);
    // Each stretch draws its tries whether it gets a crate or not, so one stretch's crate never moves another's.
    const tries = Array.from({ length: 12 }, () => ({ k: rng.next(), t: rng.next(), across: rng.range(-1, 1), yaw: rng.range(0, 2 * PI) }));
    const coins = rng.int(CRATES.coins[0], CRATES.coins[1] + 1);
    if (roll >= CRATES.chance[Math.min(st.index, CRATES.chance.length - 1)] || mine.length === 0) continue;
    for (const tr of tries) {
      const sp = mine[Math.min(mine.length - 1, Math.floor(tr.k * mine.length))];
      const s = sp.from + tr.t * (sp.to - sp.from);
      const room = river.halfWidth(s) - CRATES.bankClear;
      if (room <= 0) continue;
      const d = tr.across * room;
      if (!crateFits(river, s, d, plan, drift, [...others, ...out])) continue;
      const c = river.centre(s);
      out.push({ s, d, x: c.x - c.tz * d, z: c.z + c.tx * d, yaw: tr.yaw, coins });
      break;
    }
  }
  return out.sort((a, b) => a.s - b.s);
}

function crateFits(river: RiverField, s: number, d: number, plan: EncounterPlan, drift: readonly Driftwood[], crates: readonly CrateSpot[]): boolean {
  river.island(s, isle);
  if (isle.half > 0 && Math.abs(d - isle.d) < isle.half + CRATES.bankClear) return false;
  if (river.boulders.some((b) => near(b.s, b.d, s, d, b.r + CRATES.boulderClear))) return false;
  // Not against a jetty or in its eddy, where it would never float free; nor in a fallen tree's boughs.
  if (river.docks.some((k) => Math.abs(k.s - s) < k.length / 2 + CRATES.spacing && k.side * d > k.edge - k.reach - CRATES.bankClear - DOCKS.beside)) return false;
  if (river.strainers.some((st) => s > st.s0 - CRATES.spacing && s < st.s1 + CRATES.spacing && st.side * d > st.edge - st.out - CRATES.bankClear)) return false;
  if (river.whirlpools.some((w) => near(w.s, w.d, s, d, w.reach + CRATES.spacing))) return false;
  if (drift.some((w) => near(w.s, w.d, s, d, CRATES.spacing)) || crates.some((c) => near(c.s, c.d, s, d, CRATES.spacing))) return false;
  const t = plan.trader;
  return !t || !near(t.s, t.d, s, d, hypot(TRADER.half[0], TRADER.half[1]) + CRATES.spacing);
}

/** The calm segments' stretches where a set piece or a crate may be: clear of their ends and of fast water's run-out. */
function calmSpans(segments: readonly Segment[]): { seg: Segment; from: number; to: number }[] {
  const out: { seg: Segment; from: number; to: number }[] = [];
  for (let k = 0; k < segments.length; k++) {
    const seg = segments[k];
    if (seg.stretch < 0 || !ENCOUNTERS.calm.includes(seg.kind)) continue;
    const above = segments[k - 1];
    const from = seg.s + ENCOUNTERS.endClear + (above && FAST.includes(above.kind) ? ENCOUNTERS.runOut : 0);
    const to = seg.s + seg.length - ENCOUNTERS.endClear;
    if (to > from) out.push({ seg, from, to });
  }
  return out;
}

/** Whether s is calm water: in a calm segment and below any fast water's run-out. */
function calmAt(segments: readonly Segment[], s: number): boolean {
  return calmSpans(segments).some((sp) => s >= sp.from && s <= sp.to);
}

/** Whether s keeps ENCOUNTERS.clear m from every jetty, fallen tree, bridge, whirlpool and waterfall. */
function clearOf(river: RiverField, s: number): boolean {
  const c = ENCOUNTERS.clear;
  if (river.docks.some((k) => Math.abs(k.s - s) < k.length / 2 + c)) return false;
  if (river.strainers.some((st) => s > st.s0 - c && s < st.s1 + c)) return false;
  if (river.bridges.some((br) => Math.abs(br.s - s) < c)) return false;
  if (river.whirlpools.some((w) => Math.abs(w.s - s) < w.reach + c)) return false;
  return !river.falls.some((f) => Math.abs(f.s - s) < c);
}

function apart(taken: readonly number[], s: number): boolean {
  return taken.every((t) => Math.abs(t - s) >= ENCOUNTERS.spacing);
}

/** One of `list`: its stretch drawn by ENCOUNTERS.stretch's weights among those that have one, then one of that stretch's. */
function pickByStretch<T>(rng: Rng, list: readonly T[], stretchOf: (t: T) => number): T | null {
  const roll = rng.next(), pick = rng.next();
  if (list.length === 0) return null;
  const stretches = [...new Set(list.map(stretchOf))].sort((a, b) => a - b);
  const weight = (k: number) => ENCOUNTERS.stretch[Math.min(k, ENCOUNTERS.stretch.length - 1)];
  const total = stretches.reduce((sum, k) => sum + weight(k), 0);
  let r = roll * total;
  let chosen = stretches[stretches.length - 1];
  for (const k of stretches) {
    if (r < weight(k)) {
      chosen = k;
      break;
    }
    r -= weight(k);
  }
  const mine = list.filter((t) => stretchOf(t) === chosen);
  return mine[Math.min(mine.length - 1, Math.floor(pick * mine.length))];
}

function segmentAt(segments: readonly Segment[], s: number): Segment | null {
  for (const seg of segments) if (s >= seg.s && s < seg.s + seg.length) return seg;
  return null;
}

function near(s0: number, d0: number, s1: number, d1: number, gap: number): boolean {
  const ds = s1 - s0, dd = d1 - d0;
  return ds * ds + dd * dd < gap * gap;
}

/**
 * A scenario's own encounters (scenarios/index.ts), in place of the river's: each set `ahead` m down the river from
 * where the raft starts, on bank `side` (0: the bank nearer the raft's start), `out` m from its edge if given; a crate
 * `d` m across from where the raft starts; the toll on the river's bridge `bridge`.
 */
export interface EncounterSetup {
  crates?: readonly { ahead: number; d: number; coins?: number }[];
  rider?: { ahead: number; side: -1 | 0 | 1; out?: number; fare?: number };
  thieves?: { ahead: number; side: -1 | 0 | 1; out?: number };
  toll?: { bridge: number; side: -1 | 1; price?: number };
  /** -1: it sets off beside the raft; else from that landing's trading post. */
  rival?: { from: number; pace?: number; wait?: number };
  trader?: { ahead: number; side: -1 | 0 | 1 };
}

/** A scenario's encounters placed on its river, from the raft's start (m along it and across). */
export function setupPlan(river: RiverField, start: { s: number; d: number }, setup: EncounterSetup): EncounterPlan {
  const plan = emptyPlan();
  const s0 = start.s;
  const bank = (ahead: number, given: -1 | 0 | 1, fromBank: number): BankSpot => {
    const s = s0 + ahead;
    const side: -1 | 1 = given !== 0 ? given : start.d < 0 ? -1 : 1;
    const d = side * (river.halfWidth(s) - fromBank);
    const c = river.centre(s);
    return { stretch: 0, s, side, d, x: c.x - c.tz * d, z: c.z + c.tx * d };
  };
  plan.crates = (setup.crates ?? []).map((cr, k) => {
    const s = s0 + cr.ahead, d = start.d + cr.d;
    const c = river.centre(s);
    return { s, d, x: c.x - c.tz * d, z: c.z + c.tx * d, yaw: 0.4 * k, coins: cr.coins ?? 10 };
  }).sort((a, b) => a.s - b.s);
  if (setup.rider) plan.rider = { ...bank(setup.rider.ahead, setup.rider.side, setup.rider.out ?? RIDER.fromBank), fare: setup.rider.fare ?? 10 };
  if (setup.thieves) plan.thieves = bank(setup.thieves.ahead, setup.thieves.side, setup.thieves.out ?? THIEVES.fromBank);
  if (setup.trader) {
    plan.trader = {
      ...bank(setup.trader.ahead, setup.trader.side, TRADER.fromBank),
      goods: (['log', 'net'] as const).map((piece) => ({ piece, price: Math.max(1, Math.round((SHOP.prices[piece] ?? 8) * TRADER.discount)) })),
    };
  }
  const br = setup.toll ? river.bridges[setup.toll.bridge] : undefined;
  if (setup.toll && br) {
    const s = br.s - TOLL.upstream;
    const c = river.centre(s);
    const d = setup.toll.side * (river.halfWidth(s) + TOLL.fromBank);
    plan.toll = { stretch: br.stretch, bridge: br.id, s: br.s, price: setup.toll.price ?? 6, side: setup.toll.side, x: c.x - c.tz * d, z: c.z + c.tx * d };
  }
  if (setup.rival) {
    const wait = setup.rival.wait ?? RIVAL.wait[0];
    plan.rival = { from: setup.rival.from, pace: setup.rival.pace ?? 1, waits: [wait, wait, wait, wait] };
  }
  return plan;
}
