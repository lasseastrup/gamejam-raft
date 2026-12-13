// Everything an agent runs before calling work done (CLAUDE.md "Definition of done"), in order, stopping at nothing:
// every step runs, so one report shows every failure.
//
//   npm run check                  typecheck, checks, tests, a quick balance run, build, smoke on the build
//   npm run check -- --software    smoke with SwiftShader (what CI has)
//   npm run check -- --no-smoke    skip the browser (when there is none); say so when you report
//   npm run check -- --workers 2   the quick balance on that many worker threads (a machine busy with other runs)
//
// Exits 1 if any step fails. The output of a failed step is printed again at the end.
import { spawn } from 'node:child_process';
import { args, ROOT } from './lib/args.ts';

const opts = args(process.argv.slice(2));
const workers = opts.optional('workers');
const node = process.execPath;
const bin = (pkg: string, path: string) => `${ROOT}/node_modules/${pkg}/${path}`;

interface Step {
  name: string;
  cmd: string[];
}

const steps: Step[] = [
  { name: 'typecheck', cmd: [node, bin('typescript', 'bin/tsc'), '--noEmit'] },
  { name: 'typecheck src/sim (no DOM)', cmd: [node, bin('typescript', 'bin/tsc'), '--noEmit', '-p', 'src/sim/tsconfig.json'] },
  { name: 'checks', cmd: [node, 'tools/checks.ts'] },
  { name: 'tests', cmd: [node, bin('vitest', 'vitest.mjs'), 'run'] },
  // River invariants over 200 seeds, and the helmsman (twice: determinism), idle and chaos bots on generated rivers.
  { name: 'balance (quick)', cmd: [node, 'tools/balance.ts', '--quick', ...(workers ? ['--workers', workers] : [])] },
  { name: 'build', cmd: [node, bin('vite', 'bin/vite.js'), 'build', '--logLevel', 'warn'] },
];
if (!opts.flag('no-smoke')) {
  steps.push({ name: 'smoke (the build)', cmd: [node, 'tools/smoke.ts', '--dist', ...(opts.flag('software') ? ['--software'] : [])] });
}

interface Result {
  name: string;
  ok: boolean;
  seconds: number;
  output: string;
}

function run(step: Step): Promise<Result> {
  const started = performance.now();
  return new Promise((done) => {
    const child = spawn(step.cmd[0], step.cmd.slice(1), { cwd: ROOT, env: { ...process.env, NO_COLOR: '1' } });
    let output = '';
    const take = (chunk: Buffer) => {
      const text = chunk.toString();
      output += text;
      process.stdout.write(text.replace(/^(?=.)/gm, '  '));
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    child.on('error', (e) => {
      output += String(e);
      done({ name: step.name, ok: false, seconds: (performance.now() - started) / 1000, output });
    });
    child.on('close', (code) => done({ name: step.name, ok: code === 0, seconds: (performance.now() - started) / 1000, output }));
  });
}

const results: Result[] = [];
for (const step of steps) {
  console.log(`\n▶ ${step.name}`);
  const r = await run(step);
  results.push(r);
  console.log(`${r.ok ? '✓' : '✗'} ${step.name} (${r.seconds.toFixed(1)} s)`);
}

const failed = results.filter((r) => !r.ok);
console.log('\n' + '─'.repeat(60));
for (const r of results) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name.padEnd(40)} ${r.seconds.toFixed(1).padStart(6)} s`);
if (opts.flag('no-smoke')) console.log('NOTE smoke skipped (--no-smoke): the browser was not checked');
const total = results.reduce((s, r) => s + r.seconds, 0);
if (failed.length) {
  for (const r of failed) console.log(`\n── ${r.name} ──\n${r.output.trim().split('\n').slice(-40).join('\n')}`);
  console.log(`\ncheck FAILED: ${failed.map((r) => r.name).join(', ')} (${total.toFixed(0)} s)`);
  process.exit(1);
}
console.log(`\ncheck passed (${total.toFixed(0)} s)`);
