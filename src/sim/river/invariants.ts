// What every generated river must be, whatever its seed: the unit tests check these over a hundred seeds and
// `npm run balance` over a thousand (the M3a done line). Each check returns what is wrong, so a report can say which
// seed broke which rule.
import { hypot } from '../core/dmath.ts';
import { BOULDERS, DRIFTWOOD, FALLS, FOLLOWS, FORKS, RIVER, SEGMENTS } from '../rules/river.ts';
import { emptySample, type Island } from './field.ts';
import { type GeneratedRiver, PIECE_REACH } from './generate.ts';
import { findLine } from './lines.ts';

/** The starter raft's half width (m), with a margin: every boulder field must have a line this clear. */
const STARTER_CLEARANCE = 1.5 + 0.4;

export function riverProblems(g: GeneratedRiver): string[] {
  const problems: string[] = [];
  const { river, segments } = g;
  const say = (what: string) => problems.push(`seed ${g.seed}: ${what}`);

  // The chain: a glide first, a landing last, and every step one FOLLOWS allows.
  if (segments[0].kind !== 'glide') say(`starts with ${segments[0].kind}`);
  if (segments[segments.length - 1].kind !== 'landing') say(`ends with ${segments[segments.length - 1].kind}`);
  for (let i = 1; i < segments.length - 1; i++) {
    const allowed = FOLLOWS[segments[i - 1].kind].some(([kind]) => kind === segments[i].kind);
    if (!allowed) say(`${segments[i].kind} after ${segments[i - 1].kind}`);
  }
  if (river.length < RIVER.length * 0.95 || river.length > RIVER.length + 200) say(`${Math.round(river.length)} m long`);

  // Each segment carries the run's discharge at a depth within bounds, and the field runs at its speed.
  const probe = emptySample();
  for (const seg of segments) {
    const rule = SEGMENTS[seg.kind];
    if (seg.width < rule.width[0] - 1e-9 || seg.width > rule.width[1] + 1e-9) say(`${seg.kind} ${seg.width.toFixed(1)} m wide`);
    if (seg.depth < RIVER.depth[0] - 1e-9 || seg.depth > RIVER.depth[1] + 1e-9) say(`${seg.kind} ${seg.depth.toFixed(2)} m deep`);
    const q = (2 / 3) * seg.width * seg.depth * seg.speed;
    if (Math.abs(q / g.discharge - 1) > 1e-6) say(`${seg.kind} carries ${q.toFixed(1)} of ${g.discharge.toFixed(1)} m³/s`);
    if (seg.length < 2 * RIVER.blend + 10) continue;
    // A fork's channels run their own speeds (checked below).
    if (seg.fork) continue;
    // A waterfall's speed is its approach's, above the brink; the lip and the pool run as their sections say.
    const mid = seg.fall ? seg.s + RIVER.blend + 2 : seg.s + seg.length / 2;
    const c = river.centre(mid);
    // Mid-channel the water runs 35/32 of the section's mean speed (the profile in polyline.ts), unless a boulder is near.
    river.sample(c.x, c.z, probe);
    const nearRock = river.boulders.some((b) => Math.abs(b.s - mid) < 12);
    const speed = hypot(probe.flowX, probe.flowZ) / (35 / 32);
    if (!nearRock && Math.abs(speed / seg.speed - 1) > 0.12) say(`${seg.kind} at ${Math.round(mid)} m runs ${speed.toFixed(2)} m/s, not ${seg.speed.toFixed(2)}`);
  }

  // Waterfalls: one in each falls segment, dropping as far as the rules allow, into a pool deep enough to land in.
  for (const seg of segments) {
    const inside = river.falls.filter((f) => f.s >= seg.s && f.s < seg.s + seg.length);
    if (inside.length !== (seg.kind === 'falls' ? 1 : 0)) say(`${inside.length} waterfalls in the ${seg.kind} at ${Math.round(seg.s)} m`);
    for (const f of inside) {
      const drop = f.drop + FALLS.drawdown;
      if (drop < FALLS.drop[0] - 1e-6 || drop > FALLS.drop[1] + 1e-6) say(`a ${drop.toFixed(2)} m waterfall at ${Math.round(f.s)} m`);
      const c = river.centre(f.s + FALLS.poolDeepen + 1);
      river.sample(c.x, c.z, probe);
      if (probe.depth < FALLS.poolDepth[0] - 0.05) say(`the pool below the waterfall at ${Math.round(f.s)} m is ${probe.depth.toFixed(1)} m deep`);
    }
  }
  // Forks: one in each fork segment, with an island between its channels, each channel carrying its share at its speed.
  const isle: Island = { d: 0, half: 0 };
  for (const seg of segments) {
    const inside = river.forks.filter((f) => f.s0 >= seg.s && f.s1 <= seg.s + seg.length);
    if (inside.length !== (seg.kind === 'fork' ? 1 : 0)) say(`${inside.length} forks in the ${seg.kind} at ${Math.round(seg.s)} m`);
    for (const f of inside) {
      const mid = (f.head + f.tail) / 2;
      river.island(mid, isle);
      if (Math.abs(isle.half - f.half) > 1e-6) say(`the island at ${Math.round(mid)} m is ${(2 * isle.half).toFixed(1)} m wide, not ${(2 * f.half).toFixed(1)}`);
      const share = seg.fork!.left.share + seg.fork!.right.share;
      if (Math.abs(share - 1) > 1e-9) say(`a fork's channels carry ${share.toFixed(3)} of the river`);
      // Mid-channel on either side the water runs the channel's own speed.
      const c = river.centre(mid);
      for (const side of [-1, 1] as const) {
        const ch = side < 0 ? seg.fork!.left : seg.fork!.right;
        const d = isle.d + side * (isle.half + ch.width / 2);
        river.sample(c.x - c.tz * d, c.z + c.tx * d, probe);
        const nearRock = river.boulders.some((b) => Math.abs(b.s - mid) < 12);
        const want = (ch.share * g.discharge) / ((2 / 3) * ch.width * ch.depth);
        const speed = hypot(probe.flowX, probe.flowZ) / (35 / 32);
        if (!nearRock && Math.abs(speed / want - 1) > 0.12) say(`a fork's channel at ${Math.round(mid)} m runs ${speed.toFixed(2)} m/s, not ${want.toFixed(2)}`);
      }
      const fast = f.fast < 0 ? seg.fork!.left : seg.fork!.right;
      const slow = f.fast < 0 ? seg.fork!.right : seg.fork!.left;
      const speedOf = (ch: typeof fast) => (ch.share * g.discharge) / ((2 / 3) * ch.width * ch.depth);
      if (speedOf(fast) <= speedOf(slow)) say(`a fork's fast channel at ${Math.round(mid)} m runs no faster than its slow one`);
      if (2 * f.half < FORKS.island[0] - 1e-6 || 2 * f.half > FORKS.island[1] + 1e-6) say(`a ${(2 * f.half).toFixed(1)} m island`);
    }
  }
  // The centreline: evenly spaced, never heading back upstream, and never so close to itself that banks overlap.
  const { x, z, step } = river.points();
  for (let i = 1; i < x.length; i++) {
    const d = hypot(x[i] - x[i - 1], z[i] - z[i - 1]);
    if (d < 0.95 * step || d > 1.05 * step) {
      say(`centreline step ${d.toFixed(2)} m at ${i * step} m`);
      break;
    }
  }
  for (let s = 0; s <= river.length; s += 5) {
    if (Math.abs(river.heading(s)) > RIVER.maxHeading + 0.12) {
      say(`heads ${river.heading(s).toFixed(2)} rad at ${s} m`);
      break;
    }
  }
  overlap: for (let i = 0; i < x.length; i += 4) {
    for (let j = i + 80; j < x.length; j += 4) {
      const gap = hypot(x[j] - x[i], z[j] - z[i]) - river.halfWidth(i * step) - river.halfWidth(j * step);
      if (gap < 10) {
        say(`banks at ${i * step} m and ${j * step} m are ${gap.toFixed(1)} m apart`);
        break overlap;
      }
    }
  }

  // Boulders: in order, in fields that have them, off the banks, apart, and with a line through every field.
  const fields = segments.filter((seg) => SEGMENTS[seg.kind].boulders > 0 || seg.fork);
  for (let k = 0; k < river.boulders.length; k++) {
    const b = river.boulders[k];
    if (k > 0 && b.s < river.boulders[k - 1].s) say('boulders out of order');
    if (!fields.some((seg) => b.s >= seg.s && b.s <= seg.s + seg.length)) say(`a boulder at ${b.s.toFixed(0)} m outside any boulder field`);
    if (Math.abs(b.d) + b.r > river.halfWidth(b.s) - BOULDERS.bankClear + 1e-6) say(`a boulder at ${b.s.toFixed(0)} m touches the bank`);
    for (let m = k + 1; m < river.boulders.length && river.boulders[m].s < b.s + 6; m++) {
      const o = river.boulders[m];
      if (hypot(o.s - b.s, o.d - b.d) < b.r + o.r + BOULDERS.spacing - 1e-6) say(`boulders at ${b.s.toFixed(0)} m crowd`);
    }
  }
  for (const seg of fields) {
    // From above the field to its end: past it the channel may narrow into the next segment, where the banks guide.
    if (!hasLine(g, seg.s - 10, seg.s + seg.length, seg.speed)) say(`no clear line through the ${seg.kind} at ${Math.round(seg.s)} m`);
  }

  // Driftwood: in order, in calm segments that may hold it, clear of the start, the banks, boulders and each other.
  const drift = g.driftwood;
  for (let k = 0; k < drift.length; k++) {
    const d = drift[k];
    const where = `driftwood at ${d.s.toFixed(0)} m`;
    if (k > 0 && d.s < drift[k - 1].s) say('driftwood out of order');
    const seg = segments.find((sg) => d.s >= sg.s && d.s <= sg.s + sg.length);
    if (!seg || DRIFTWOOD.most[seg.kind] === 0) say(`${where} in ${seg?.kind ?? 'no segment'}`);
    if (d.s < DRIFTWOOD.startClear - 1e-6) say(`${where}, too near the start`);
    if (Math.abs(d.d) > river.halfWidth(d.s) - DRIFTWOOD.bankClear + 1e-6) say(`${where} by the bank`);
    if (d.hp < DRIFTWOOD.hp[0] || d.hp > DRIFTWOOD.hp[1]) say(`${where} with ${d.hp.toFixed(2)} of its HP`);
    for (const b of river.boulders) {
      if (hypot(b.s - d.s, b.d - d.d) < b.r + DRIFTWOOD.boulderClear + PIECE_REACH - 1e-6) say(`${where} on a boulder`);
    }
    for (let m = k + 1; m < drift.length && drift[m].s < d.s + DRIFTWOOD.spacing; m++) {
      if (hypot(drift[m].s - d.s, drift[m].d - d.d) < DRIFTWOOD.spacing - 1e-6) say(`${where} crowds the next`);
    }
  }
  return problems;
}

/** Whether a starter raft has a clear line from somewhere across the top of a stretch to its bottom. */
function hasLine(g: GeneratedRiver, from: number, to: number, speed: number): boolean {
  const hw = g.river.halfWidth(Math.max(0, from));
  // The generator's line crosses at most 1.5 times its waypoints' slope (smoothstep), so allow that and a little more.
  const maxSlope = (1.6 * BOULDERS.lineCross) / speed;
  for (let d = -hw + STARTER_CLEARANCE; d <= hw - STARTER_CLEARANCE; d += 0.5) {
    if (findLine(g.river, { from, d, to, clearance: STARTER_CLEARANCE, maxSlope }).clear) return true;
  }
  return false;
}
