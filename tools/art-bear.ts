// npm run art:bear: builds the bear (docs/BEAR.md §3). Headless Blender runs art/bear/build_bear.py on the sources,
// read where they live and never copied here; gltf-transform then compresses the result into public/models/bear.glb.
// The climbs' root paths go to src/sim/rules/climbs.json. Then run npm run verify:bear.
//
//   npm run art:bear                       the game's bear
//   npm run art:bear -- --no-helmet --out tmp/bear/recipient.glb   the same bear without its helmet
//
// Where the sources are (environment variables, with this machine's defaults):
//   FEATHERLESS_DIR  Featherless's Unity project, for the Sasquatch's rig and clips (read only)
//   BEAR_FBX         Triband-gamejam's art/bear/src/BearGeneric.fbx, the bear itself
//   BLENDER          Blender 5.1's executable
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, resample } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { args, ROOT } from './lib/args.ts';

const opts = args(process.argv.slice(2));
const FEATHERLESS = process.env.FEATHERLESS_DIR ?? 'C:/Code/Triband/flamingo-featherless';
const SASQUATCH = join(FEATHERLESS, 'Assets/Art/Models/Characters/Humanoid/Sasquatch');
const sources = {
  bear: process.env.BEAR_FBX ?? 'C:/Code/Triband/Triband-gamejam/art/bear/src/BearGeneric.fbx',
  rig: join(SASQUATCH, 'Sasquatch_Rig.fbx'),
  anims: join(SASQUATCH, 'Animations/Sasquatch_Animations.fbx'),
};
const blender = process.env.BLENDER ?? 'C:/Program Files/Blender Foundation/Blender 5.1/blender.exe';
const helmet = !opts.flag('no-helmet');
const out = resolve(ROOT, opts.string('out', helmet ? 'public/models/bear.glb' : 'tmp/bear/recipient.glb'));
const raw = join(ROOT, 'tmp', 'bear', helmet ? 'bear-raw.glb' : 'recipient-raw.glb');
const report = join(ROOT, 'tmp', 'bear', 'build-report.json');

for (const [name, path] of Object.entries({ ...sources, blender })) {
  if (!existsSync(path)) {
    console.error(`art:bear: ${name} not found at ${path} (see the top of tools/art-bear.ts)`);
    process.exit(1);
  }
}
mkdirSync(dirname(raw), { recursive: true });
mkdirSync(dirname(out), { recursive: true });

const started = performance.now();
rmSync(raw, { force: true });
const run = spawnSync(blender, [
  // --python-exit-code: a Python error fails the run (Blender exits 0 otherwise).
  '--background', '--factory-startup', '--python-exit-code', '1', '--python', join(ROOT, 'art/bear/build_bear.py'), '--',
  '--bear', sources.bear, '--rig', sources.rig, '--anims', sources.anims,
  '--clips', join(ROOT, 'art/bear/clips.json'), '--out', raw, '--report', report,
  // Only the game's bear writes the climbs: the recipient shares them.
  ...(helmet ? ['--climbs', join(ROOT, 'src/sim/rules/climbs.json')] : ['--no-helmet']),
], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
for (const line of `${run.stdout}\n${run.stderr}`.split('\n')) {
  if (line.startsWith('[bear]') || /Error|Traceback|  File "/.test(line)) console.log(line);
}
if (run.status !== 0 || !existsSync(raw)) {
  console.error(`art:bear: Blender failed (exit ${run.status})`);
  process.exit(1);
}

// Compression: keys that linear interpolation already gives are dropped (within 1e-4: a hundredth of a degree, a
// tenth of a millimetre), then meshopt's lossless coding of quantised data. three.js decodes it with the
// MeshoptDecoder it ships.
await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.encoder': MeshoptEncoder,
  'meshopt.decoder': MeshoptDecoder,
});
const doc = await io.read(raw);
await doc.transform(dedup(), resample({ tolerance: 1e-4 }), prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
await io.write(out, doc);

const bytes = readFileSync(out);
const kb = (n: number) => `${(n / 1024).toFixed(0)} KB`;
console.log(`art:bear: ${out.slice(ROOT.length + 1)} ${kb(bytes.length)} (raw ${kb(statSync(raw).size)}), sha256 ${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}, ${((performance.now() - started) / 1000).toFixed(0)} s`);
if (bytes.length > 10 * 1024 * 1024) {
  console.error('art:bear: over 10 MB, the public repo\'s limit');
  process.exit(1);
}
