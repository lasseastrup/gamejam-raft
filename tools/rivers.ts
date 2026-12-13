// The generated rivers' features over a batch of seeds: lengths, how many have a fork or a waterfall, and how many of
// each feature a river has, in all and by stretch, and then the encounters a run meets there (sim/encounters). For the
// numbers in docs/GAME-DESIGN.md §5 and §7 after the river's or the encounters' rules change. Rivers only: no bots run
// (that is `npm run balance`).
//
//   node tools/rivers.ts                  seeds 1-300
//   node tools/rivers.ts --seeds 1-1000
import { placeEncounters } from '../src/sim/encounters/place.ts';
import { generateRiver } from '../src/sim/river/generate.ts';
import { STRETCHES } from '../src/sim/rules/river.ts';
import { args } from './lib/args.ts';

const o = args(process.argv.slice(2));
const seeds = o.range('seeds') ?? Array.from({ length: 300 }, (_, i) => i + 1);
const per = new Map<string, { all: number; by: number[] }>();
/** The encounters, counted apart so the river's own lines read as they always did. */
const met = new Map<string, { all: number; by: number[] }>();
const lengths: number[] = [], stretchLengths: number[] = [], islands: number[] = [];
let forked = 0, fell = 0;
const setPieces: number[] = [];
for (const seed of seeds) {
  const g = generateRiver(seed);
  const r = g.river;
  lengths.push(r.length);
  for (const st of g.stretches) stretchLengths.push(st.s1 - st.s0);
  const add = (kind: string, s?: number, into = per) => {
    const entry = into.get(kind) ?? { all: 0, by: new Array<number>(STRETCHES.count).fill(0) };
    into.set(kind, entry);
    entry.all++;
    const k = s === undefined ? -1 : g.stretches.findIndex((st) => s >= st.s0 && s < st.s1);
    if (k >= 0) entry.by[k]++;
  };
  for (const w of r.whirlpools) add('whirlpools', w.s);
  for (const b of r.bridges) add('bridges', b.s);
  for (const t of r.strainers) add('strainers', t.s);
  for (const f of r.falls) add('falls', f.s);
  for (const f of r.forks) {
    add('forks', f.head);
    islands.push(f.tail - f.head);
  }
  for (const _ of r.dams) add('dams');
  for (const d of g.driftwood) add('driftwood', d.s);
  for (const _ of r.boulders) add('boulders');
  if (r.forks.length > 0) forked++;
  if (r.falls.length > 0) fell++;
  // The encounters, on their own streams: counting them changes nothing above.
  const plan = placeEncounters(g);
  for (const c of plan.crates) add('crates', c.s, met);
  if (plan.rider) add('stranded otters', plan.rider.s, met);
  if (plan.thieves) add('thieving otters', plan.thieves.s, met);
  if (plan.toll) add('toll bridges', plan.toll.s, met);
  if (plan.trader) add('traders', plan.trader.s, met);
  if (plan.rival) add('rivals', undefined, met);
  setPieces.push([plan.rider, plan.thieves, plan.toll, plan.rival, plan.trader].filter((x) => x !== null).length);
}
const n = seeds.length;
const at = (list: number[], p: number) => {
  const sorted = [...list].sort((a, b) => a - b);
  return Math.round(sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0);
};
const mean = (list: number[]) => Math.round(list.reduce((a, b) => a + b, 0) / Math.max(1, list.length));
const share = (k: number) => `${k} (${Math.round((100 * k) / n)} %)`;
console.log(`${n} rivers: ${at(lengths, 0)}-${at(lengths, 1)} m long (median ${at(lengths, 0.5)}), stretches ${at(stretchLengths, 0)}-${at(stretchLengths, 1)} m (mean ${mean(stretchLengths)})`);
console.log(`with a fork ${share(forked)}, islands ${at(islands, 0)}-${at(islands, 1)} m; with a waterfall ${share(fell)}`);
for (const [kind, e] of [...per, ...met]) {
  const by = e.by.some((x) => x > 0) ? `; by stretch ${e.by.map((x) => (x / n).toFixed(2)).join(' ')}` : '';
  console.log(`${kind}: ${(e.all / n).toFixed(2)} a river${by}`);
}
const runs = (k: number) => `${k}: ${Math.round((100 * setPieces.filter((x) => x === k).length) / n)} %`;
console.log(`set pieces: ${(setPieces.reduce((a, b) => a + b, 0) / n).toFixed(2)} a run (${[0, 1, 2, 3, 4, 5].filter((k) => setPieces.includes(k)).map(runs).join(', ')})`);
