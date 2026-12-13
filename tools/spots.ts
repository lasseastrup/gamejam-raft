// A camera place for each biome's shot in shots/shots.json: the first seed that has the biome, over the longest glide
// or bend in its stretch, looking downstream from the left bank's side. Rivers move when the river's rules change, so
// rerun this then and copy the seeds and places into the biome shots (they play the drift scenario on that seed).
//
//   node tools/spots.ts
import { generateRiver } from '../src/sim/river/generate.ts';

const found = new Map<string, string>();
for (let seed = 1; seed <= 100 && found.size < 6; seed++) {
  const g = generateRiver(seed);
  const r = g.river;
  for (const st of g.stretches) {
    if (found.has(st.biome)) continue;
    const calm = g.segments.filter((seg) => seg.stretch === st.index && (seg.kind === 'glide' || seg.kind === 'bend'));
    const seg = calm.sort((a, b) => b.length - a.length)[0];
    if (!seg) continue;
    const s = seg.s + seg.length * 0.35;
    const hw = r.halfWidth(s);
    const point = (at: number, d: number, up: number) => {
      const c = r.centre(at);
      return [+(c.x - c.tz * d).toFixed(1), +(c.y + up).toFixed(1), +(c.z + c.tx * d).toFixed(1)];
    };
    const place = { pos: point(s - 16, hw * 0.35, 7), target: point(s + 22, -hw * 0.1, 0.5) };
    found.set(st.biome, `seed ${seed}, stretch ${st.index}, ${seg.kind} at ${Math.round(s)} m: "place": ${JSON.stringify(place)}`);
  }
}
for (const [biome, line] of found) console.log(`${biome}: ${line}`);
