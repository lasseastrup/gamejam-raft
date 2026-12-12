// The river map: any seed's generated river drawn from above, so an agent or the owner can see what a seed builds
// without playing it (`npm run dev`, then /dev/river.html?seed=7). It reads the same RiverField the sim does.
import { BIOMES } from '../src/sim/rules/biomes.ts';
import { SEGMENTS, type SegmentKind } from '../src/sim/rules/river.ts';
import { emptySample } from '../src/sim/river/field.ts';
import { generatedRiver, type GeneratedRiver } from '../src/sim/river/generate.ts';
import { findLine } from '../src/sim/river/lines.ts';

const COLOURS: Record<SegmentKind, string> = {
  glide: '#5aa9c9', bend: '#7fc4a0', rocks: '#e0a458', rapids: '#e2655a', narrows: '#b07cd8', falls: '#bff3ff', fork: '#ff9ad5', landing: '#f2d16b', office: '#f7a35c', harbour: '#9ad0ff',
};
/** px kept right of the river for the segments' names. */
const LABEL_ROOM = 64;
const canvas = document.getElementById('map') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const input = document.getElementById('seed') as HTMLInputElement;

function show(seed: number): void {
  input.value = String(seed);
  history.replaceState(null, '', `?seed=${seed}`);
  (document.getElementById('play') as HTMLAnchorElement).href = `../?seed=${seed}`;
  const g = generatedRiver(seed);
  draw(g);
  describe(g);
}

function draw(g: GeneratedRiver): void {
  const { river } = g;
  const { x, z } = river.points();
  // Fit the river and its banks; the start at the top, so the map is the world turned half a turn.
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < x.length; i++) {
    const hw = river.halfWidth(i) + 8;
    minX = Math.min(minX, x[i] - hw); maxX = Math.max(maxX, x[i] + hw);
    minZ = Math.min(minZ, z[i] - hw); maxZ = Math.max(maxZ, z[i] + hw);
  }
  // At least 1.4 px a metre, so boulders show; taller than the window scrolls. Room on the right for the names.
  const k = Math.max(1.4, (window.innerHeight - 36) / (maxZ - minZ));
  const height = Math.round((maxZ - minZ) * k);
  const width = Math.round((maxX - minX) * k) + LABEL_ROOM;
  canvas.height = Math.round(height * devicePixelRatio);
  canvas.width = Math.round(width * devicePixelRatio);
  canvas.style.height = `${height}px`;
  canvas.style.width = `${width}px`;
  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  const px = (wx: number) => (maxX - wx) * k;
  const py = (wz: number) => (maxZ - wz) * k;
  ctx.fillStyle = '#1a3a2c';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // The water, cell by cell along and across, coloured by speed: deep blue still, white past 5 m/s.
  const probe = emptySample();
  const ds = 2, dd = 1;
  for (let s = 0; s < river.length; s += ds) {
    const c = river.centre(s);
    const hw = river.halfWidth(s);
    for (let d = -hw; d < hw; d += dd) {
      const wx = c.x - c.tz * (d + dd / 2), wz = c.z + c.tx * (d + dd / 2);
      river.sample(wx, wz, probe, probe.segment);
      if (!probe.inChannel) {
        // An island.
        ctx.fillStyle = '#2f5a3e';
        ctx.fillRect(px(wx) - (dd * k) / 2 - 0.5, py(wz) - (ds * k) / 2 - 0.5, dd * k + 1, ds * k + 1);
        continue;
      }
      const v = Math.hypot(probe.flowX, probe.flowZ);
      const t = Math.min(1, v / 5);
      ctx.fillStyle = `rgb(${Math.round(30 + 215 * t * t)}, ${Math.round(80 + 165 * t)}, ${Math.round(140 + 105 * t)})`;
      ctx.fillRect(px(wx) - (dd * k) / 2 - 0.5, py(wz) - (ds * k) / 2 - 0.5, dd * k + 1, ds * k + 1);
    }
  }

  // Segment edges and names, at the left bank.
  ctx.font = '11px system-ui, sans-serif';
  for (const seg of g.segments) {
    const c = river.centre(seg.s);
    const hw = river.halfWidth(seg.s);
    ctx.strokeStyle = COLOURS[seg.kind];
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px(c.x + c.tz * (hw + 4)), py(c.z - c.tx * (hw + 4)));
    ctx.lineTo(px(c.x - c.tz * (hw + 4)), py(c.z + c.tx * (hw + 4)));
    ctx.stroke();
    const m = river.centre(seg.s + seg.length / 2);
    const mhw = river.halfWidth(seg.s + seg.length / 2);
    ctx.fillStyle = COLOURS[seg.kind];
    ctx.fillText(seg.kind, px(m.x + m.tz * (mhw + 6)) + 2, py(m.z - m.tx * (mhw + 6)));
  }

  // The line a starter raft can take through each boulder field.
  ctx.strokeStyle = 'rgba(255, 236, 160, 0.85)';
  ctx.setLineDash([4, 3]);
  ctx.lineWidth = 1.5;
  for (const seg of g.segments) {
    if (SEGMENTS[seg.kind].boulders <= 0 && !seg.fork) continue;
    const from = seg.s - 10, to = seg.s + seg.length + 10;
    const line = findLine(river, { from, d: 0, to, clearance: 1.9, maxSlope: 0.6 });
    ctx.beginPath();
    for (let i = 0; i < line.s.length; i++) {
      const c = river.centre(line.s[i]);
      const wx = c.x - c.tz * line.d[i], wz = c.z + c.tx * line.d[i];
      if (i === 0) ctx.moveTo(px(wx), py(wz));
      else ctx.lineTo(px(wx), py(wz));
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Waterfalls: the lip as a white bar across the channel, with the curtain's height.
  for (const f of river.falls) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(px(f.x + f.tz * f.halfWidth), py(f.z - f.tx * f.halfWidth));
    ctx.lineTo(px(f.x - f.tz * f.halfWidth), py(f.z + f.tx * f.halfWidth));
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`${f.drop.toFixed(1)} m`, px(f.x - f.tz * (f.halfWidth + 2)) + 2, py(f.z + f.tx * (f.halfWidth + 2)));
  }

  // Biomes: a tick across the valley where each begins (at a landing), and its name out on the bank.
  for (const span of river.biomes) {
    const c = river.centre(span.s0 + 1), out = river.halfWidth(span.s0 + 1) + 40;
    ctx.strokeStyle = '#f5f0c0';
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(px(c.x + c.tz * out), py(c.z - c.tx * out));
    ctx.lineTo(px(c.x - c.tz * out), py(c.z + c.tx * out));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#f5f0c0';
    ctx.fillText(BIOMES[span.id].name, px(c.x - c.tz * out) + 3, py(c.z + c.tx * out) + 12);
  }

  // Jetties: docks, trading posts and the harbour's pier as timber footprints, each named by kind and stretch.
  for (const d of river.docks) {
    const corner = (across: number, along: number) => [px(d.x - d.tz * across + d.tx * along), py(d.z + d.tx * across + d.tz * along)];
    const half = (d.reach + 1) / 2;
    ctx.fillStyle = d.kind === 'dock' ? '#c98d4e' : d.kind === 'post' ? '#e8b04a' : '#f0d27a';
    ctx.strokeStyle = '#3d2a14';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const [i, [a, b]] of [[-half, -d.length / 2], [half, -d.length / 2], [half, d.length / 2], [-half, d.length / 2]].entries()) {
      const [x, y] = corner(a, b);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffe6b0';
    const label = d.kind === 'dock' ? `dock ${d.stretch + 1}` : d.kind === 'post' ? 'trading post' : 'harbour';
    ctx.fillText(label, px(d.x - d.tz * d.side * (d.reach + 4)) + 2, py(d.z + d.tx * d.side * (d.reach + 4)));
  }

  // Fallen trees: the trunk out from its bank and the boughs off it, as the sim's capsules lie.
  for (const st of river.strainers) {
    ctx.strokeStyle = '#2f5a2a';
    ctx.lineCap = 'round';
    for (const b of st.boughs) {
      ctx.lineWidth = Math.max(1.5, b.radius * 2 * k);
      ctx.beginPath();
      ctx.moveTo(px(b.x0), py(b.z0));
      ctx.lineTo(px(b.x1), py(b.z1));
      ctx.stroke();
    }
    ctx.strokeStyle = '#5a3d22';
    ctx.lineWidth = Math.max(3, st.radius * 2 * k);
    ctx.beginPath();
    ctx.moveTo(px(st.rootX), py(st.rootZ));
    ctx.lineTo(px(st.tipX), py(st.tipZ));
    ctx.stroke();
    ctx.lineCap = 'butt';
    ctx.fillStyle = '#d8f0c8';
    ctx.fillText(`tree ${st.out.toFixed(0)} m`, px(st.tipX) + 3, py(st.tipZ) - 3);
  }

  // Low bridges: the deck from bank to bank, its piers on it.
  for (const br of river.bridges) {
    const half = br.halfWidth + br.abutment;
    ctx.strokeStyle = '#8a6a44';
    ctx.lineWidth = Math.max(3, br.wide * k);
    ctx.beginPath();
    ctx.moveTo(px(br.x + br.tz * half), py(br.z - br.tx * half));
    ctx.lineTo(px(br.x - br.tz * half), py(br.z + br.tx * half));
    ctx.stroke();
    ctx.fillStyle = '#3a2a1a';
    for (const d of br.piers) {
      ctx.beginPath();
      ctx.arc(px(br.x - br.tz * d), py(br.z + br.tx * d), Math.max(2, br.pierRadius * k), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#ffe6b0';
    ctx.fillText(`bridge ${(br.under - river.centre(br.s).y).toFixed(1)} m`, px(br.x + br.tz * (half + 2)) + 3, py(br.z - br.tx * (half + 2)));
  }

  // Beaver dams: across the channel they close.
  for (const m of river.dams) {
    const half = m.half + 0.8;
    ctx.strokeStyle = '#6b4a2a';
    ctx.lineWidth = Math.max(3, m.thick * k);
    ctx.beginPath();
    ctx.moveTo(px(m.x + m.tz * half), py(m.z - m.tx * half));
    ctx.lineTo(px(m.x - m.tz * half), py(m.z + m.tx * half));
    ctx.stroke();
    ctx.fillStyle = '#e8d2b0';
    ctx.fillText('beaver dam', px(m.x - m.tz * (half + 2)) + 3, py(m.z + m.tx * (half + 2)));
  }

  // Whirlpools: the core and, dashed, the reach.
  for (const w of river.whirlpools) {
    ctx.strokeStyle = '#9fe3ff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(px(w.x), py(w.z), Math.max(3, w.core * k), 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.arc(px(w.x), py(w.z), Math.max(5, w.reach * k), 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#d8f4ff';
    ctx.fillText(`whirlpool ${w.speed.toFixed(1)} m/s`, px(w.x) + Math.max(5, w.reach * k) + 3, py(w.z) + 3);
  }

  // Boulders (a bridge's piers are on it).
  for (const b of river.boulders) {
    if (b.bridge !== undefined) continue;
    ctx.fillStyle = '#4a4540';
    ctx.strokeStyle = '#1b1814';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(px(b.x), py(b.z), Math.max(1.5, b.r * k), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Driftwood, as pale wood squares turned the way each piece lies.
  for (const d of g.driftwood) {
    const size = Math.max(3, k);
    ctx.save();
    ctx.translate(px(d.x), py(d.z));
    ctx.rotate(-d.yaw);
    ctx.fillStyle = d.piece === 'barrel' ? '#b98a52' : d.piece === 'deck' ? '#e2c48e' : '#d6a868';
    ctx.strokeStyle = '#5a3d1c';
    ctx.lineWidth = 1;
    ctx.fillRect(-size / 2, -size / 2, size, size);
    ctx.strokeRect(-size / 2, -size / 2, size, size);
    ctx.restore();
  }
}

function describe(g: GeneratedRiver): void {
  const fastest = Math.max(...g.segments.map((s) => s.speed));
  document.getElementById('stats')!.textContent =
    `${Math.round(g.river.length)} m, ${g.segments.length} segments, ${g.discharge.toFixed(0)} m³/s, ` +
    `${g.river.boulders.length} boulders, ${g.driftwood.length} pieces of driftwood, fastest ${fastest.toFixed(1)} m/s`;
  document.getElementById('legend')!.innerHTML = (Object.keys(COLOURS) as SegmentKind[])
    .map((kind) => `<span><span class="swatch" style="background:${COLOURS[kind]}"></span>${kind}</span>`).join('');
  const extra = (s: GeneratedRiver['segments'][number]) => (s.stretch >= 0 ? ` · ${s.stretch + 1}` : '') +
    (s.fall ? ` (${s.fall.drop.toFixed(1)} m drop)` : s.fork ? ` (fast on the ${s.fork.fast < 0 ? 'left' : 'right'})` : '');
  const rows = g.segments.map((s) => `<tr><td><span class="swatch" style="background:${COLOURS[s.kind]}"></span>${s.kind}${extra(s)}</td>` +
    `<td>${Math.round(s.s)}</td><td>${Math.round(s.length)}</td><td>${s.width.toFixed(1)}</td><td>${s.depth.toFixed(1)}</td>` +
    `<td>${s.speed.toFixed(1)}</td><td>${(s.turn * 180 / Math.PI).toFixed(0)}°</td></tr>`).join('');
  document.getElementById('segments')!.innerHTML =
    '<tr><th>Segment</th><th>at m</th><th>m</th><th>wide</th><th>deep</th><th>m/s</th><th>turns</th></tr>' + rows;
}

const start = Number(new URLSearchParams(location.search).get('seed') ?? 1);
show(Number.isFinite(start) ? start >>> 0 : 1);
document.getElementById('prev')!.addEventListener('click', () => show(Math.max(0, Number(input.value) - 1)));
document.getElementById('next')!.addEventListener('click', () => show(Number(input.value) + 1));
input.addEventListener('change', () => show(Number(input.value) >>> 0));
window.addEventListener('resize', () => show(Number(input.value) >>> 0));
