// What every generated river must be, whatever its seed: the unit tests check these over a hundred seeds and
// `npm run balance` over a thousand (the M3a done line). Each check returns what is wrong, so a report can say which
// seed broke which rule.
import { hypot } from '../core/dmath.ts';
import { BIOME_TIERS, BIOMES } from '../rules/biomes.ts';
import {
  BOULDERS, BRIDGES, DAMS, DOCKS, DRIFTWOOD, FALLS, FOLLOWS, FORKS, RIVER, SEGMENTS, STRAINERS, STRETCHES, WHIRLPOOL_ABOVE, WHIRLPOOLS,
} from '../rules/river.ts';
import { emptySample, type Island } from './field.ts';
import { type GeneratedRiver, PIECE_REACH } from './generate.ts';
import { findLine, hasClearLine, passesStrainer, STARTER_CLEARANCE } from './lines.ts';

export function riverProblems(g: GeneratedRiver): string[] {
  const problems: string[] = [];
  const { river, segments } = g;
  const say = (what: string) => problems.push(`seed ${g.seed}: ${what}`);

  // The run: the post office's pool first, then each stretch from a glide on, every step in it one FOLLOWS allows,
  // with a landing after it, and the harbour after the last.
  if (segments[0].kind !== 'office') say(`starts with ${segments[0].kind}`);
  if (segments[segments.length - 1].kind !== 'harbour') say(`ends with ${segments[segments.length - 1].kind}`);
  if (g.stretches.length !== STRETCHES.count) say(`${g.stretches.length} stretches`);
  for (let i = 1; i < segments.length; i++) {
    const seg = segments[i], prev = segments[i - 1];
    if (seg.stretch < 0) {
      const want = i === segments.length - 1 ? 'harbour' : 'landing';
      if (seg.kind !== want || prev.stretch < 0) say(`${seg.kind} after ${prev.kind} at ${Math.round(seg.s)} m`);
    } else if (prev.stretch !== seg.stretch) {
      if (seg.kind !== 'glide') say(`stretch ${seg.stretch + 1} starts with ${seg.kind}`);
    } else if (!FOLLOWS[prev.kind].some(([kind]) => kind === seg.kind)) say(`${seg.kind} after ${prev.kind}`);
  }
  for (const st of g.stretches) {
    const length = st.s1 - st.s0;
    if (length < STRETCHES.length[0] * 0.95) say(`stretch ${st.index + 1} is ${Math.round(length)} m long`);
    const kinds = segments.filter((seg) => seg.stretch === st.index).map((seg) => seg.kind);
    const ramp = STRETCHES.ramp[Math.min(st.index, STRETCHES.ramp.length - 1)];
    for (const kind of kinds) if (ramp[kind] === 0) say(`a ${kind} in stretch ${st.index + 1}`);
  }
  if (Math.abs(g.harbour - segments[segments.length - 1].s) > 1e-9) say(`the harbour starts at ${Math.round(g.harbour)} m`);

  // The country: each stretch in a biome of its tier and all of it in that one, and the field's spans running in order
  // from 0 to the river's end, changing only in the middle of a landing. No beaver dam where beavers do not live.
  for (const st of g.stretches) {
    const tier = BIOME_TIERS[Math.min(st.index, BIOME_TIERS.length - 1)];
    if (BIOMES[st.biome].tier !== tier) say(`stretch ${st.index + 1} in ${st.biome}, not a tier ${tier} biome`);
    if (segments.some((seg) => seg.stretch === st.index && seg.biome !== st.biome)) say(`stretch ${st.index + 1} mixes biomes`);
  }
  const spans = river.biomes;
  if (spans.length === 0 || spans[0].s0 !== 0 || Math.abs(spans[spans.length - 1].s1 - river.length) > 1e-6) say('the biomes do not span the river');
  for (let k = 1; k < spans.length; k++) {
    if (Math.abs(spans[k].s0 - spans[k - 1].s1) > 1e-9) say(`a gap between biomes at ${Math.round(spans[k].s0)} m`);
    if (spans[k].id === spans[k - 1].id) say(`${spans[k].id} twice in a row`);
    const mid = (seg: (typeof segments)[number]) => seg.s + seg.length / 2;
    if (!segments.some((seg) => seg.kind === 'landing' && Math.abs(mid(seg) - spans[k].s0) < 1e-6)) say(`the biome changes at ${Math.round(spans[k].s0)} m, outside a landing`);
  }
  for (const m of river.dams) {
    const seg = segments.find((sg) => sg.fork && m.s > sg.s && m.s < sg.s + sg.length);
    if (seg && BIOMES[seg.biome].dams === 0) say(`a beaver dam in ${seg.biome} at ${Math.round(m.s)} m`);
  }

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
    // Mid-channel the water runs 35/32 of the section's mean speed (the profile in polyline.ts), unless a boulder is near
    // or a whirlpool turns it.
    river.sample(c.x, c.z, probe);
    const nearRock = river.boulders.some((b) => Math.abs(b.s - mid) < 12) || river.whirlpools.some((w) => hypot(w.x - c.x, w.z - c.z) < w.reach);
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
        const nearRock = river.boulders.some((b) => Math.abs(b.s - mid) < 12) || river.docks.some((k) => Math.abs(k.s - mid) < 30);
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
  // Docks: `perStretch` in each stretch's calm water, off the boulders and apart, a trading post at each landing and
  // the harbour's pier; each with a line past it and an eddy in its lee.
  for (const st of g.stretches) {
    const docks = river.docks.filter((k) => k.kind === 'dock' && k.stretch === st.index);
    if (docks.length !== DOCKS.perStretch) say(`${docks.length} docks in stretch ${st.index + 1}`);
    for (const k of docks) {
      const seg = segments.find((x) => k.s >= x.s && k.s < x.s + x.length);
      if (!seg || seg.stretch !== st.index || (seg.kind !== 'glide' && seg.kind !== 'bend' && seg.kind !== 'fork')) say(`a dock at ${Math.round(k.s)} m in a ${seg?.kind}`);
    }
  }
  for (const seg of segments) {
    const want = seg.kind === 'landing' ? 'post' : seg.kind === 'harbour' ? 'harbour' : null;
    const inside = river.docks.filter((k) => k.kind !== 'dock' && k.s >= seg.s && k.s < seg.s + seg.length);
    if (inside.length !== (want ? 1 : 0) || (want && inside[0].kind !== want)) say(`${inside.length} trading posts or piers in the ${seg.kind} at ${Math.round(seg.s)} m`);
  }
  for (let i = 0; i < river.docks.length; i++) {
    const k = river.docks[i];
    if (i > 0 && river.docks[i - 1].s > k.s) say('docks out of order');
    if (k.id !== i) say(`dock ${i} has id ${k.id}`);
    const tip = k.edge - k.reach;
    for (const b of river.boulders) {
      if (Math.abs(b.s - k.s) < DOCKS.clear + k.length && k.side * b.d > tip - DOCKS.clear - b.r) say(`a boulder at ${Math.round(b.s)} m crowds the dock at ${Math.round(k.s)} m`);
    }
    // From the middle of the water it leaves free (to the far bank, or to the island in a fork), 15 m above it (still
    // in its own segment), to as far below.
    river.island(k.s - 15, isle);
    const far = isle.half > 0 ? isle.d + k.side * isle.half : -k.side * k.edge;
    const past = findLine(river, { from: k.s - 15, d: (k.side * (k.edge - k.reach) + far) / 2, to: Math.min(river.length, k.s + 15), clearance: STARTER_CLEARANCE, maxSlope: 0.3 });
    if (!past.clear) say(`no clear line past the dock at ${Math.round(k.s)} m`);
    // In its lee by the bank the water runs at most half as fast as in the middle of the water it leaves free.
    const lee = k.s + k.length / 2 + k.reach, c = river.centre(lee);
    const dl = k.side * (k.edge - k.reach / 2);
    river.sample(c.x - c.tz * dl, c.z + c.tx * dl, probe);
    const slow = hypot(probe.flowX, probe.flowZ);
    river.island(lee, isle);
    const open = (k.side * (k.edge - k.reach - DOCKS.beside) + (isle.half > 0 ? isle.d + k.side * isle.half : -k.side * k.edge)) / 2;
    river.sample(c.x - c.tz * open, c.z + c.tx * open, probe);
    if (slow > 0.5 * hypot(probe.flowX, probe.flowZ)) say(`no eddy behind the dock at ${Math.round(k.s)} m`);
  }
  // Strainers: on the outside bank of a bend or either bank of rapids, leaving `way` m open past the crown, off the
  // boulders and the jetties, each with a line past it.
  for (let i = 0; i < river.strainers.length; i++) {
    const st = river.strainers[i];
    if (i > 0 && river.strainers[i - 1].s > st.s) say('strainers out of order');
    if (st.id !== i) say(`strainer ${i} has id ${st.id}`);
    const seg = segments.find((x) => st.s >= x.s && st.s < x.s + x.length);
    if (!seg || (seg.kind !== 'bend' && seg.kind !== 'rapids')) say(`a strainer at ${Math.round(st.s)} m in a ${seg?.kind}`);
    else if (seg.kind === 'bend' && st.side !== (seg.turn > 0 ? 1 : -1)) say(`the strainer at ${Math.round(st.s)} m is on the inside of its bend`);
    if (2 * st.edge - st.out < STRAINERS.way - 1e-6) say(`the strainer at ${Math.round(st.s)} m leaves ${(2 * st.edge - st.out).toFixed(1)} m open`);
    for (const b of river.boulders) {
      if (b.s > st.s0 - STRAINERS.clear - b.r && b.s < st.s1 + STRAINERS.clear + b.r && st.side * b.d > st.edge - st.out - STRAINERS.clear - b.r) {
        say(`a boulder at ${Math.round(b.s)} m crowds the strainer at ${Math.round(st.s)} m`);
      }
    }
    if (river.docks.some((k) => k.s > st.s0 - STRAINERS.spacing && k.s < st.s1 + STRAINERS.spacing)) say(`a jetty crowds the strainer at ${Math.round(st.s)} m`);
    if (!passesStrainer(river, st)) say(`no clear line past the strainer at ${Math.round(st.s)} m`);
  }
  // Low bridges: in a stretch's glide or narrows, clear of everything else, with no gap between piers (or a pier and
  // a bank) narrower than BRIDGES.narrowest, each pier among the boulders, the deck clear of the surface everywhere
  // across, and a line through.
  for (let i = 0; i < river.bridges.length; i++) {
    const br = river.bridges[i];
    const where = `the bridge at ${Math.round(br.s)} m`;
    if (i > 0 && river.bridges[i - 1].s > br.s) say('bridges out of order');
    if (br.id !== i) say(`bridge ${i} has id ${br.id}`);
    const seg = segments.find((x) => br.s >= x.s && br.s < x.s + x.length);
    if (!seg || !BRIDGES.segments.includes(seg.kind) || seg.stretch !== br.stretch) say(`${where} is in a ${seg?.kind}`);
    const edges = [-br.halfWidth, ...br.piers, br.halfWidth];
    for (let k = 1; k < edges.length; k++) {
      if (edges[k] - edges[k - 1] < BRIDGES.narrowest - 1e-6) say(`${where} leaves a ${(edges[k] - edges[k - 1]).toFixed(1)} m gap`);
    }
    for (const d of br.piers) {
      if (!river.boulders.some((b) => b.bridge === br.id && Math.abs(b.d - d) < 1e-6 && Math.abs(b.s - br.s) < 1e-6)) say(`${where} has a pier that is no boulder`);
    }
    if (river.boulders.some((b) => b.bridge === undefined && Math.abs(b.s - br.s) < BRIDGES.clear - 1e-6)) say(`a boulder crowds ${where}`);
    if (river.docks.some((k) => Math.abs(k.s - br.s) < BRIDGES.clear + k.length / 2 - 1e-6)) say(`a jetty crowds ${where}`);
    if (river.strainers.some((st) => br.s > st.s0 - BRIDGES.clear + 1e-6 && br.s < st.s1 + BRIDGES.clear - 1e-6)) say(`a strainer crowds ${where}`);
    const c = river.centre(br.s);
    let top = -Infinity;
    for (let d = -br.halfWidth; d <= br.halfWidth; d += 0.5) top = Math.max(top, river.sample(c.x - c.tz * d, c.z + c.tx * d, probe).surfaceY);
    if (br.under - top < BRIDGES.clearance[0] - 0.15) say(`${where} stands ${(br.under - top).toFixed(2)} m over the water`);
    if (!hasClearLine(river, br.s - 15, br.s + 15, STARTER_CLEARANCE, 0.3)) say(`no clear line under ${where}`);
  }
  // Whirlpools: in a glide or bend just below fast water, their cores in the channel, clear of everything else, turning
  // their side toward the centreline downstream, and a line past.
  for (let i = 0; i < river.whirlpools.length; i++) {
    const w = river.whirlpools[i];
    const where = `the whirlpool at ${Math.round(w.s)} m`;
    if (i > 0 && river.whirlpools[i - 1].s > w.s) say('whirlpools out of order');
    if (w.id !== i) say(`whirlpool ${i} has id ${w.id}`);
    const k = segments.findIndex((x) => w.s >= x.s && w.s < x.s + x.length);
    const seg = segments[k];
    if (!seg || (seg.kind !== 'glide' && seg.kind !== 'bend') || seg.stretch !== w.stretch || !WHIRLPOOL_ABOVE.includes(segments[k - 1]?.kind)) {
      say(`${where} is in a ${seg?.kind} below a ${segments[k - 1]?.kind}`);
    }
    if (Math.abs(w.d) + w.core > river.halfWidth(w.s)) say(`${where} has its core on the bank`);
    if (w.sense !== (w.d > 0 ? 1 : -1)) say(`${where} turns against the current beside it`);
    if (river.boulders.some((b) => hypot(b.s - w.s, b.d - w.d) < w.reach + b.r + WHIRLPOOLS.rocks - 1e-6)) say(`a boulder crowds ${where}`);
    if (river.docks.some((dk) => Math.abs(dk.s - w.s) < WHIRLPOOLS.clear + dk.length / 2 - 1e-6)) say(`a jetty crowds ${where}`);
    if (river.strainers.some((st) => w.s > st.s0 - WHIRLPOOLS.clear + 1e-6 && w.s < st.s1 + WHIRLPOOLS.clear - 1e-6)) say(`a strainer crowds ${where}`);
    if (river.bridges.some((b) => Math.abs(b.s - w.s) < WHIRLPOOLS.clear + w.reach - 1e-6)) say(`a bridge crowds ${where}`);
    if (!hasClearLine(river, Math.max(0, w.s - 20), Math.min(river.length, w.s + 20), STARTER_CLEARANCE, 0.3)) say(`no clear line past ${where}`);
  }
  // Beaver dams: across a fork's slow channel, between its island's head and tail, the pond behind letting through only
  // DAMS.seep of the river, and no jetty in it.
  for (let i = 0; i < river.dams.length; i++) {
    const m = river.dams[i];
    const where = `the dam at ${Math.round(m.s)} m`;
    if (i > 0 && river.dams[i - 1].s > m.s) say('dams out of order');
    if (m.id !== i) say(`dam ${i} has id ${m.id}`);
    const f = river.forks.find((x) => m.s > x.head && m.s < x.tail);
    const seg = segments.find((x) => x.fork && m.s > x.s && m.s < x.s + x.length);
    if (!f || !seg) {
      say(`${where} is in no fork`);
      continue;
    }
    if (m.side !== -f.fast) say(`${where} closes the fast channel`);
    const slow = m.side < 0 ? seg.fork!.left : seg.fork!.right;
    if (Math.abs(slow.share - DAMS.seep) > 1e-9) say(`${where} lets through ${slow.share.toFixed(2)} of the river`);
    if (river.docks.some((k) => k.s > f.s0 && k.s < f.s1 && k.side === m.side)) say(`a jetty in the pond behind ${where}`);
  }
  // Bends: three quarters of the way round, the water runs faster halfway out to the outside bank than halfway in.
  for (const seg of segments) {
    if (seg.kind !== 'bend') continue;
    const s = seg.s + 0.75 * seg.length, c = river.centre(s), half = river.halfWidth(s) / 2;
    const outside = seg.turn > 0 ? 1 : -1;
    river.sample(c.x - c.tz * outside * half, c.z + c.tx * outside * half, probe);
    const fast = hypot(probe.flowX, probe.flowZ);
    river.sample(c.x + c.tz * outside * half, c.z - c.tx * outside * half, probe);
    if (fast <= hypot(probe.flowX, probe.flowZ)) say(`the bend at ${Math.round(seg.s)} m runs no faster outside`);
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
    // A bridge's piers stand where the bridge does: its own check covers them.
    if (b.bridge === undefined && !fields.some((seg) => b.s >= seg.s && b.s <= seg.s + seg.length)) say(`a boulder at ${b.s.toFixed(0)} m outside any boulder field`);
    if (Math.abs(b.d) + b.r > river.halfWidth(b.s) - BOULDERS.bankClear + 1e-6) say(`a boulder at ${b.s.toFixed(0)} m touches the bank`);
    for (let m = k + 1; m < river.boulders.length && river.boulders[m].s < b.s + 6; m++) {
      const o = river.boulders[m];
      if (hypot(o.s - b.s, o.d - b.d) < b.r + o.r + BOULDERS.spacing - 1e-6) say(`boulders at ${b.s.toFixed(0)} m crowd`);
    }
  }
  for (const seg of fields) {
    // From above the field to its end: past it the channel may narrow into the next segment, where the banks guide.
    // The generator's line crosses at most 1.5 times its waypoints' slope (smoothstep), so allow that and a little more.
    if (!hasClearLine(river, seg.s - 10, seg.s + seg.length, STARTER_CLEARANCE, (1.6 * BOULDERS.lineCross) / seg.speed)) say(`no clear line through the ${seg.kind} at ${Math.round(seg.s)} m`);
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
