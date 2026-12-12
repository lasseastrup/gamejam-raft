// Filmstrips of the bear (docs/PLAYTESTING.md §7): every move and state of dev/bear.html's playground, 8 frames
// 100 ms apart round each moment worth seeing (a take-off, a landing, a catch), for judging motion and animation.
//
//   npm run filmstrip                      # every film
//   npm run filmstrip -- --only jump,dive  # some
//   --headed                               # watch it
//
// Writes tmp/filmstrips/filmstrip-<film>-<n>.png and index.html, which shows them all with what each film is.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { args, ROOT } from './lib/args.ts';
import { DESKTOP, launchBrowser, openPage } from './lib/browser.ts';
import { serve } from './lib/server.ts';

const a = args(process.argv.slice(2));
const out = join(ROOT, a.string('out', 'tmp/filmstrips'));
const only = a.optional('only')?.split(',').map((s) => s.trim());

const started = Date.now();
if (!only) rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
// Refilming some: their old strips go, so a moment that no longer happens leaves no stale picture.
for (const file of only ? readdirSync(out) : []) {
  if (only!.some((name) => file.startsWith(`filmstrip-${name}-`))) rmSync(join(out, file));
}
const server = await serve();
const launched = await launchBrowser({ headed: a.flag('headed') });
const made: { film: string; about: string; label: string; file: string }[] = [];
let failed = false;
try {
  const { page, problems, close } = await openPage(launched.browser, `${server.url}dev/bear.html?paused`, DESKTOP);
  await page.waitForFunction(() => window.__bear?.ready === true, undefined, { timeout: 90000 });
  const films = await page.evaluate(() => window.__bear!.films());
  for (const f of films) {
    if (only && !only.includes(f.name)) continue;
    const { strips, missed } = await page.evaluate((name) => window.__bear!.film(name), f.name);
    if (!strips.length) {
      console.log(`  --   ${f.name}: none of its moments happened`);
      failed = true;
      continue;
    }
    if (missed.length) console.log(`  --   ${f.name}: never happened: ${missed.join(', ')}`);
    strips.forEach((s, i) => {
      const file = `filmstrip-${f.name}-${i + 1}.png`;
      writeFileSync(join(out, file), Buffer.from(s.png.slice(s.png.indexOf(',') + 1), 'base64'));
      made.push({ film: f.name, about: f.about, label: s.label, file });
    });
    console.log(`  ok   ${f.name}: ${strips.map((s) => s.label).join(', ')}`);
  }
  if (problems.length) {
    console.log(`the page complained:\n  ${problems.join('\n  ')}`);
    failed = true;
  }
  await close();
} finally {
  await launched.browser.close();
  await server.close();
}
const rows = made.map((m) => `<h3>${m.film} · ${m.label}</h3><p>${m.about}</p><img src="${m.file}" alt="${m.film}">`).join('\n');
writeFileSync(join(out, 'index.html'), `<!DOCTYPE html><meta charset="utf-8"><title>Bear filmstrips</title>
<style>body{font:14px system-ui,sans-serif;background:#f4f1ea;color:#10262a;margin:20px}img{max-width:100%;display:block}h3{margin:22px 0 2px}p{margin:0 0 6px;color:#4a5a57}</style>
<h1>Bear filmstrips</h1>${rows}`);
console.log(`filmstrip: ${made.length} strips in ${out} (${((Date.now() - started) / 1000).toFixed(0)} s)`);
if (failed) process.exit(1);
