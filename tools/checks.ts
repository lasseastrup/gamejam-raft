// The repository's own rules, checked by reading the source (CLAUDE.md "Rules"). Fast and dependency-free.
//
//   npm run checks
//
// - src/sim is pure and deterministic: no three.js, DOM, timers, clocks or Math.random, no transcendental Math.*
//   (use src/sim/core/dmath.ts), and no imports from outside src/sim but its physics engine.
// - Imports name the .ts file: a relative import ends in .ts (or .json/.css), never .js or nothing.
// - The pages in vite.config.ts and tools/pages.ts agree.
// - The public repository holds no FBX, no file over 10 MB, and every file under public/ has a line in docs/ASSETS.md.
// Exits 1 on any violation, listing each as file:line.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { ROOT } from './lib/args.ts';

interface Violation {
  rule: string;
  where: string;
  what: string;
}

const violations: Violation[] = [];
const fail = (rule: string, where: string, what: string) => violations.push({ rule, where, what });
const rel = (p: string) => relative(ROOT, p).split(sep).join('/');
const SKIP_DIRS = new Set(['node_modules', 'tmp', 'dist', '.git', '.vite']);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

/** Blanks comments, keeping strings and line numbers. */
function stripComments(src: string): string {
  let out = '';
  for (let i = 0; i < src.length; i++) {
    const c = src[i], n = src[i + 1];
    if (c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && n === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) out += src[i++] === '\n' ? '\n' : ' ';
      i++;
    } else if (c === "'" || c === '"' || c === '`') {
      out += c;
      for (i++; i < src.length && src[i] !== c; i++) {
        if (src[i] === '\\') out += src[i++];
        out += src[i];
      }
      out += c;
    } else out += c;
  }
  return out;
}

/** Blanks string contents (after stripComments), so words inside strings are not mistaken for code. */
function stripStrings(code: string): string {
  return code.replace(/(['"`])(?:\\.|(?!\1)[^\\\n])*\1/g, (m) => m[0] + ' '.repeat(Math.max(0, m.length - 2)) + m[0]);
}

const lineOf = (text: string, index: number) => text.slice(0, index).split('\n').length;
const IMPORT = /(?:import|export)\s[^;]*?from\s*(['"])([^'"]+)\1|import\s*\(\s*(['"])([^'"]+)\3\s*\)|import\s+(['"])([^'"]+)\5/g;

function importsOf(code: string): { spec: string; line: number }[] {
  const found: { spec: string; line: number }[] = [];
  for (const m of code.matchAll(IMPORT)) found.push({ spec: m[2] ?? m[4] ?? m[6], line: lineOf(code, m.index ?? 0) });
  return found;
}

// ---- src/sim is pure ---------------------------------------------------------------------------------------------

const SIM = join(ROOT, 'src', 'sim');
const SIM_PACKAGES = new Set(['@dimforge/rapier3d-deterministic-compat']);
const BANNED: { re: RegExp; why: string }[] = [
  { re: /\bMath\.random\b/, why: 'Math.random: use the seeded Rng (src/sim/core/rng.ts)' },
  { re: /\b(?:Date\s*\.|new\s+Date\b|Date\s*\()/, why: 'Date: the sim has no clock but its tick' },
  { re: /\bperformance\s*\./, why: 'performance: the sim has no clock but its tick' },
  {
    re: /\bMath\.(?:sin|cos|tan|asin|acos|atan|atan2|sinh|cosh|tanh|asinh|acosh|atanh|exp|expm1|log|log1p|log2|log10|pow|cbrt|hypot)\b/,
    why: 'a transcendental Math function differs between engines: use src/sim/core/dmath.ts',
  },
  { re: /\b(?:window|document|navigator|localStorage|sessionStorage|location)\b/, why: 'the DOM: the sim runs in Node too' },
  { re: /\b(?:setTimeout|setInterval|requestAnimationFrame|queueMicrotask|fetch)\s*\(/, why: 'timers and I/O: the sim is stepped, never scheduled' },
];

for (const file of walk(SIM).filter((f) => f.endsWith('.ts'))) {
  const src = readFileSync(file, 'utf8');
  const code = stripComments(src);
  const test = file.endsWith('.test.ts');
  for (const { spec, line } of importsOf(code)) {
    if (spec.startsWith('.')) {
      const target = resolve(dirname(file), spec);
      if (!target.startsWith(SIM + sep)) fail('sim-pure', `${rel(file)}:${line}`, `imports ${spec}: the sim imports nothing outside src/sim`);
    } else if (!SIM_PACKAGES.has(spec) && !spec.startsWith('node:') && !(test && spec === 'vitest')) {
      fail('sim-pure', `${rel(file)}:${line}`, `imports ${spec}: the sim uses no packages but its physics engine`);
    }
  }
  // Tests may compare against Math and the like; the rules for code apply to the sim itself.
  if (test) continue;
  const bare = stripStrings(code);
  const lines = bare.split('\n');
  lines.forEach((text, i) => {
    for (const { re, why } of BANNED) {
      if (re.test(text)) fail('sim-pure', `${rel(file)}:${i + 1}`, `${text.trim().slice(0, 80)}: ${why}`);
    }
  });
}

// ---- Imports name the .ts file -----------------------------------------------------------------------------------

const SOURCES = [...walk(join(ROOT, 'src')), ...walk(join(ROOT, 'tools')), ...walk(join(ROOT, 'dev'))].filter((f) => /\.ts$/.test(f));
for (const top of ['vite.config.ts', 'vitest.config.ts']) if (existsSync(join(ROOT, top))) SOURCES.push(join(ROOT, top));
for (const file of SOURCES) {
  const code = stripComments(readFileSync(file, 'utf8'));
  for (const { spec, line } of importsOf(code)) {
    if (!spec.startsWith('.')) continue;
    if (/\.js$/.test(spec)) fail('ts-imports', `${rel(file)}:${line}`, `imports ${spec}: name the .ts file`);
    else if (!/\.(ts|json|css|html|glsl|wgsl)(\?.*)?$/.test(spec)) fail('ts-imports', `${rel(file)}:${line}`, `imports ${spec}: name the file with its extension`);
    else if (/\.ts$/.test(spec) && !existsSync(resolve(dirname(file), spec))) fail('ts-imports', `${rel(file)}:${line}`, `imports ${spec}, which does not exist`);
  }
}

// ---- The pages agree ---------------------------------------------------------------------------------------------

{
  const vite = stripComments(readFileSync(join(ROOT, 'vite.config.ts'), 'utf8'));
  const built = [...vite.matchAll(/root\(\s*'\.\/([^']+)'\s*\)/g)].map((m) => m[1].replace(/index\.html$/, ''));
  const tools = stripComments(readFileSync(join(ROOT, 'tools', 'pages.ts'), 'utf8'));
  const smoked = [...tools.matchAll(/path:\s*'([^']*)'/g)].map((m) => m[1].replace(/\?.*$/, '').replace(/index\.html$/, ''));
  for (const page of built) if (!smoked.includes(page)) fail('pages', 'tools/pages.ts', `the build has page "${page || 'index.html'}", the smoke test does not`);
  for (const page of smoked) if (!built.includes(page)) fail('pages', 'vite.config.ts', `the smoke test has page "${page || 'index.html'}", the build does not`);
  for (const page of built) if (!existsSync(join(ROOT, page, 'index.html')) && !existsSync(join(ROOT, page))) fail('pages', 'vite.config.ts', `page "${page}" does not exist`);
}

// ---- The public repository ---------------------------------------------------------------------------------------

const MAX_BYTES = 10 * 1024 * 1024;
for (const file of walk(ROOT)) {
  if (/\.fbx$/i.test(file)) fail('public-repo', rel(file), 'an FBX file: Featherless\'s FBX files never enter the repository (CLAUDE.md)');
  const size = statSync(file).size;
  if (size > MAX_BYTES) fail('public-repo', rel(file), `${(size / 1048576).toFixed(1)} MB: keep files under 10 MB`);
}
const PUBLIC = join(ROOT, 'public');
if (existsSync(PUBLIC)) {
  const assets = readFileSync(join(ROOT, 'docs', 'ASSETS.md'), 'utf8');
  for (const file of walk(PUBLIC)) {
    const name = rel(file).replace(/^public\//, '');
    if (!assets.includes(name)) fail('public-repo', rel(file), 'not listed in docs/ASSETS.md (every published asset needs its line)');
  }
}

// ---- Report ------------------------------------------------------------------------------------------------------

const rules = ['sim-pure', 'ts-imports', 'pages', 'public-repo'];
for (const rule of rules) {
  const mine = violations.filter((v) => v.rule === rule);
  console.log(`${mine.length ? 'FAIL' : 'ok  '} ${rule}${mine.length ? `: ${mine.length}` : ''}`);
  for (const v of mine.slice(0, 30)) console.log(`       ${v.where}  ${v.what}`);
  if (mine.length > 30) console.log(`       … and ${mine.length - 30} more`);
}
if (violations.length) process.exit(1);
