// The music's check (dev/music.html, docs/PLAYTESTING.md): the score played by the game's own player into an
// OfflineAudioContext, the page's timer run every 0.1 s of the render by suspending it, and the samples read. Nobody
// needs to listen for the checks to pass, which is how the music is checked on a machine with no speakers; the
// buttons play the renders for whoever can. The smoke test opens this page and counts the passed checks.
import { Music, PLUCK_BASES, pluckOf } from '../src/audio/music.ts';
import { BAR, BEAT, SECTIONS, type Section, type Sting } from '../src/audio/score.ts';
import { noiseLoop, type Samples } from '../src/audio/synth.ts';

const RATE = 44100;
/** The rate the engine makes its sounds at (engine.ts). */
const SYNTH_RATE = 32000;
/** The page's timer and how far ahead it schedules (music.ts). */
const STEP = 0.1;
const AHEAD = 0.4;

type Change = (m: Music) => void;

interface Plan {
  name: string;
  seconds: number;
  light?: boolean;
  /** What the page asks for, and when (s into the render). */
  changes: [number, Change][];
}

interface Render {
  name: string;
  samples: Float32Array;
  music: Music;
  ms: number;
}

const plucks = PLUCK_BASES.map((_, k) => pluckOf(SYNTH_RATE, k));
const noise = noiseLoop(SYNTH_RATE, 4.5, 'white', 155);

async function render(plan: Plan): Promise<Render> {
  const t0 = performance.now();
  const ctx = new OfflineAudioContext(1, Math.ceil(plan.seconds * RATE), RATE);
  const music = new Music(ctx, ctx.destination, plan.light ?? false);
  const buffer = (s: Samples) => {
    const b = ctx.createBuffer(1, s.length, SYNTH_RATE);
    b.copyToChannel(s, 0);
    return b;
  };
  plucks.forEach((s, k) => music.setPluck(k, buffer(s)));
  music.setNoise(buffer(noise));
  const changes = [...plan.changes].sort((a, b) => a[0] - b[0]);
  let next = 0;
  const tick = () => {
    const now = ctx.currentTime;
    while (next < changes.length && changes[next][0] <= now + 1e-9) changes[next++][1](music);
    music.schedule(now + AHEAD);
  };
  tick();
  for (let t = STEP; t < plan.seconds - 0.05; t += STEP) {
    void ctx.suspend(t).then(() => {
      tick();
      void ctx.resume();
    });
  }
  const out = await ctx.startRendering();
  return { name: plan.name, samples: out.getChannelData(0), music, ms: performance.now() - t0 };
}

const at = (t: number) => Math.max(0, Math.round(t * RATE));
const db = (v: number) => 20 * Math.log10(Math.max(v, 1e-9));

function peak(x: Float32Array, from = 0, to = x.length): number {
  let m = 0;
  for (let i = from; i < Math.min(to, x.length); i++) m = Math.max(m, Math.abs(x[i]));
  return m;
}

function rms(x: Float32Array, from: number, to: number): number {
  let sum = 0;
  const a = at(from), b = Math.min(at(to), x.length);
  for (let i = a; i < b; i++) sum += x[i] * x[i];
  return Math.sqrt(sum / Math.max(1, b - a));
}

/** How bright: the RMS of the sample-to-sample change against the RMS, which grows with the sound's pitch and hiss. */
function bright(x: Float32Array, from: number, to: number): number {
  let sum = 0, diff = 0;
  const a = Math.max(1, at(from)), b = Math.min(at(to), x.length);
  for (let i = a; i < b; i++) {
    sum += x[i] * x[i];
    const d = x[i] - x[i - 1];
    diff += d * d;
  }
  return Math.sqrt(diff / Math.max(1e-12, sum));
}

/** The quietest bar's RMS (dBFS) over `bars` bars from `from`. */
function quietestBar(x: Float32Array, from: number, bars: number): number {
  let least = Infinity;
  for (let k = 0; k < bars; k++) least = Math.min(least, db(rms(x, from + k * BAR, from + (k + 1) * BAR)));
  return least;
}

function finite(x: Float32Array): boolean {
  for (const v of x) if (!Number.isFinite(v)) return false;
  return true;
}

interface Check {
  name: string;
  pass: boolean;
  detail: string;
}

const checks: Check[] = [];
const stats: string[][] = [];
const renders: Render[] = [];
const check = (name: string, pass: boolean, detail: string) => checks.push({ name, pass, detail });

function stat(r: Render, from: number, to: number, bars: number): void {
  const x = r.samples;
  stats.push([
    r.name, db(peak(x)).toFixed(1), db(rms(x, from, to)).toFixed(1), bars ? quietestBar(x, from, bars).toFixed(1) : '',
    bright(x, from, to).toFixed(3), String(r.music.notes), r.ms.toFixed(0),
  ]);
}

async function run(): Promise<void> {
  const four = 4 * BAR;
  // Every section on its own: four bars (a round), each heard, none clipped.
  const brightness = new Map<Section, number>();
  for (const section of SECTIONS) {
    const r = await render({ name: section, seconds: four + 1, changes: [[0, (m) => m.want(section)]] });
    renders.push(r);
    const x = r.samples, from = 0.05;
    const p = db(peak(x)), least = quietestBar(x, from, 4);
    check(`${section}: heard, never clipped`, finite(x) && p <= -1 && p >= -30, `peak ${p.toFixed(1)} dBFS`);
    check(`${section}: sounds in every bar`, least >= -45, `quietest bar ${least.toFixed(1)} dBFS RMS`);
    brightness.set(section, bright(x, from, from + four));
    stat(r, from, from + four, 4);
  }
  const b = (s: Section) => brightness.get(s)!;
  check('the busy section is the brightest, the night\'s the darkest', b('busy') > b('calm') && b('calm') > b('night'),
    `busy ${b('busy').toFixed(3)}, calm ${b('calm').toFixed(3)}, night ${b('night').toFixed(3)}`);

  // Calm, then rapids from the next bar's line.
  {
    const r = await render({ name: 'calm → busy', seconds: four + 1, changes: [[0, (m) => m.want('calm')], [1.5 * BAR, (m) => m.want('busy')]] });
    renders.push(r);
    const before = bright(r.samples, 0.05, 2 * BAR), after = bright(r.samples, 2 * BAR + 0.3, four);
    check('a change waits for the bar\'s line, then the busy round plays', after > before && r.music.playing === 'busy',
      `brightness ${before.toFixed(3)} → ${after.toFixed(3)}`);
    stat(r, 0.05, four, 4);
  }

  // Told to fall quiet: the bar playing ends, what rings fades, then nothing.
  {
    const r = await render({ name: 'calm → quiet', seconds: 2 * BAR + 5, changes: [[0, (m) => m.want('calm')], [1.5 * BAR, (m) => m.want(null)]] });
    renders.push(r);
    const playing = db(rms(r.samples, 0.05, 2 * BAR)), after = db(rms(r.samples, 2 * BAR + 3, 2 * BAR + 5));
    check('quiet when told: silent from 3 s after the bar\'s line', playing >= -40 && after <= -80, `${playing.toFixed(1)} dBFS playing, ${after.toFixed(1)} after`);
    stat(r, 0.05, 2 * BAR, 2);
  }

  // The stings, the way a run ends: the sting asked for and the music told to fall quiet after it.
  for (const [kind, beats] of [['harbour', 8], ['sunk', 6]] as [Sting, number][]) {
    const asked = 1.3 * BAR;
    const r = await render({
      name: `sting: ${kind}`, seconds: asked + AHEAD + (beats + 1) * BEAT + 5,
      changes: [[0, (m) => m.want('calm')], [asked, (m) => {
        m.sting(kind);
        m.want(null);
      }]],
    });
    renders.push(r);
    const s = r.music.stingAt, end = s + beats * BEAT;
    const onBeat = Math.abs((s - 0.05) / BEAT - Math.round((s - 0.05) / BEAT)) < 0.01;
    check(`${kind} sting: on a beat, within a beat of the lookahead`, s >= asked + AHEAD - 0.01 && s <= asked + AHEAD + BEAT + STEP && onBeat,
      `asked at ${asked.toFixed(2)} s, came in at ${s.toFixed(2)} s`);
    const heard = db(rms(r.samples, s, s + 2 * BEAT)), after = db(rms(r.samples, end + 3, end + 4.5));
    check(`${kind} sting: heard, then silence`, heard >= -35 && after <= -80, `${heard.toFixed(1)} dBFS in it, ${after.toFixed(1)} after`);
    stat(r, s, end, 0);
  }

  // The same score renders the same notes; the samples agree to well under anything audible (the browser's mixing
  // may differ in the last bits of a float between renders).
  {
    const r = await render({ name: 'calm again', seconds: four + 1, changes: [[0, (m) => m.want('calm')]] });
    const first = renders.find((x) => x.name === 'calm')!;
    let most = 0;
    for (let i = 0; i < first.samples.length; i++) most = Math.max(most, Math.abs(first.samples[i] - r.samples[i]));
    check('two renders match', most < 1e-5 && r.music.notes === first.music.notes, `largest difference ${db(most).toFixed(0)} dBFS, ${r.music.notes} notes each`);
  }

  // The phone tier's cap on voices: fewer notes, still a full round.
  {
    const r = await render({ name: 'busy, phone', seconds: four + 1, light: true, changes: [[0, (m) => m.want('busy')]] });
    renders.push(r);
    const full = renders.find((x) => x.name === 'busy')!.music.notes, least = quietestBar(r.samples, 0.05, 4);
    check('the phone\'s cap thins the notes, and every bar still sounds', r.music.notes <= full && least >= -45,
      `${r.music.notes} of ${full} notes, quietest bar ${least.toFixed(1)} dBFS`);
    stat(r, 0.05, four, 4);
  }
}

function show(): void {
  const table = document.getElementById('checks')!;
  table.innerHTML = '<tr><th>Check</th><th></th><th>What it read</th></tr>';
  for (const c of checks) {
    const tr = document.createElement('tr');
    tr.className = c.pass ? 'pass' : 'fail';
    tr.innerHTML = `<td>${c.pass ? 'pass' : 'FAIL'}</td><td>${c.name}</td><td>${c.detail}</td>`;
    table.appendChild(tr);
  }
  const t = document.getElementById('stats')!;
  t.innerHTML = '<tr><th>Render</th><th>Peak dBFS</th><th>RMS dBFS</th><th>Quietest bar</th><th>Brightness</th><th>Notes</th><th>ms</th></tr>';
  for (const row of stats) {
    const tr = document.createElement('tr');
    for (const v of row) {
      const td = document.createElement('td');
      td.textContent = v;
      tr.appendChild(td);
    }
    t.appendChild(tr);
  }
  const box = document.getElementById('renders')!;
  let ctx: AudioContext | null = null;
  let playing: AudioBufferSourceNode | null = null;
  for (const r of renders) {
    const button = document.createElement('button');
    button.textContent = `Play ${r.name}`;
    button.onclick = () => {
      ctx ??= new AudioContext();
      playing?.stop();
      const b = ctx.createBuffer(1, r.samples.length, RATE);
      b.copyToChannel(r.samples as Float32Array<ArrayBuffer>, 0);
      playing = ctx.createBufferSource();
      playing.buffer = b;
      playing.connect(ctx.destination);
      playing.start();
    };
    box.appendChild(button);
  }
  const failed = checks.filter((c) => !c.pass).length;
  document.getElementById('status')!.textContent = failed ? `${failed} of ${checks.length} checks failed.` : `All ${checks.length} checks pass.`;
}

declare global {
  interface Window {
    __music?: { done: boolean; checks: Check[]; stats: string[][] };
  }
}

window.__music = { done: false, checks, stats };
run().then(() => {
  show();
  window.__music!.done = true;
}, (e: unknown) => {
  document.getElementById('status')!.textContent = `The render failed: ${e instanceof Error ? e.message : String(e)}`;
  console.error(e);
});
