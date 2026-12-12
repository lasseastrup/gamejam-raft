// npm run verify:bear: checks public/models/bear.glb against docs/BEAR.md and art/bear/clips.json, as three.js
// plays it (the same loader and mixer as the game).
//
//   npm run verify:bear                  every check, and a contact sheet per clip in tmp/bear/sheets/
//   npm run verify:bear -- --no-sheets   the numbers only (no browser)
//   npm run verify:bear -- --file tmp/bear/recipient.glb
//
// The checks: the file (one skinned mesh on the 18 bones, at most four weights, the helmet's alpha mask, one
// material, no textures, its size); the rest pose (soles on the ground, height, facing +z); every clip by name and
// length; soles on the ground and nothing under it in every clip that stands; the body facing ahead; and foot
// sliding: each locomotion clip played at the runtime's rate for its speed while the bear moves at that speed, the
// planted foot must stay put. Results go to tmp/bear/verify.json. Exits 1 on any failure.
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type AnimationClip, AnimationMixer, LoopOnce, type SkinnedMesh, Vector3 } from 'three';
import { BEAR_BONES, parseBear } from '../src/render/bear/model.ts';
import { type LocomotionPoint, locomotionPoints, otherGaits } from '../src/render/bear/tuning.ts';
import { args, ROOT } from './lib/args.ts';

interface ClipEntry {
  name: string;
  take?: string;
  from?: number;
  to?: number;
  loop?: boolean;
  climb?: boolean;
  contact?: 'feet' | 'air' | 'hang' | 'body';
  facing?: number;
  script?: string;
  duration?: number;
}

interface Manifest {
  fps: number;
  featherless: ClipEntry[];
  scripted: ClipEntry[];
}

interface Check {
  group: string;
  name: string;
  ok: boolean;
  detail: string;
}

const opts = args(process.argv.slice(2));
const OUT = join(ROOT, 'tmp', 'bear');
mkdirSync(OUT, { recursive: true });
const file = join(ROOT, opts.string('file', 'public/models/bear.glb'));
const manifest = JSON.parse(readFileSync(join(ROOT, 'art/bear/clips.json'), 'utf8')) as Manifest;
const entries = [...manifest.featherless, ...manifest.scripted];
const helmet = !opts.flag('no-helmet') && !file.includes('recipient');

const checks: Check[] = [];
const numbers: Record<string, unknown> = {};
function check(group: string, name: string, ok: boolean, detail = ''): void {
  checks.push({ group, name, ok, detail });
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${group}: ${name}${detail ? ` (${detail})` : ''}`);
}
const f2 = (n: number) => n.toFixed(2);
const f3 = (n: number) => n.toFixed(3);
const cm = (m: number) => `${(m * 100).toFixed(1)} cm`;
const deg = (r: number) => `${((r * 180) / Math.PI).toFixed(1)} deg`;

// ---- The file -------------------------------------------------------------------------------------------------

const bytes = readFileSync(file);
const model = await parseBear(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
const mesh: SkinnedMesh = model.mesh;
const geo = mesh.geometry;
console.log(`verify:bear ${file.slice(ROOT.length + 1)}`);
const size = statSync(file).size;
check('file', 'size well under 10 MB', size < 2 * 1024 * 1024, `${(size / 1024).toFixed(0)} KB`);
let skinned = 0;
model.scene.traverse((o) => {
  if ((o as SkinnedMesh).isSkinnedMesh) skinned++;
});
check('file', 'one skinned mesh named Bear', skinned === 1 && mesh.name === 'Bear', `${skinned}, ${mesh.name}`);
const boneNames = mesh.skeleton.bones.map((b) => b.name);
const missing = BEAR_BONES.filter((b) => !boneNames.includes(b));
const extra = boneNames.filter((b) => !(BEAR_BONES as readonly string[]).includes(b));
check('file', 'the 18 bones of the contract', missing.length === 0 && extra.length === 0 && boneNames.length === 18,
  missing.length || extra.length ? `missing ${missing.join(',')} extra ${extra.join(',')}` : '18');
const attrs = Object.keys(geo.attributes).sort();
check('file', 'position, normal, colour and skin; no UVs', ['color', 'normal', 'position', 'skinIndex', 'skinWeight'].every((a) => attrs.includes(a)) && !attrs.includes('uv'), attrs.join(','));
const weights = geo.attributes.skinWeight;
let worstSum = 0;
for (let i = 0; i < weights.count; i++) {
  const s = weights.getX(i) + weights.getY(i) + weights.getZ(i) + weights.getW(i);
  worstSum = Math.max(worstSum, Math.abs(s - 1));
}
check('file', 'at most four weights, normalised', weights.itemSize === 4 && worstSum < 0.01, `worst sum off by ${worstSum.toFixed(4)}`);
const color = geo.attributes.color;
let shell = 0;
let fuzzy = 0;
for (let i = 0; i < color.count; i++) {
  const a = color.itemSize === 4 ? color.getW(i) : 1;
  if (a < 0.01) shell++;
  else if (a < 0.99) fuzzy++;
}
check('file', helmet ? 'RGBA colours, the helmet shell masked by alpha 0' : 'RGBA colours, no helmet', color.itemSize === 4 && fuzzy === 0 && (helmet ? shell > 50 : shell === 0), `${shell} shell vertices, ${fuzzy} in between`);
const material = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
const textured = material.some((m) => Object.values(m).some((v) => v && typeof v === 'object' && 'isTexture' in v));
check('file', 'one material, no textures', material.length === 1 && !textured, `${material.length}`);
numbers.vertices = geo.attributes.position.count;
numbers.triangles = (geo.index ? geo.index.count : geo.attributes.position.count) / 3;

// ---- Posing ---------------------------------------------------------------------------------------------------

const mixer = new AnimationMixer(model.scene);
const v = new Vector3();
const bone = (name: string) => mesh.skeleton.getBoneByName(name)!;
// The rest pose is the nodes' own transforms, as loaded, before any clip plays.
const rest = mesh.skeleton.bones.map((b) => ({ b, p: b.position.clone(), q: b.quaternion.clone(), s: b.scale.clone() }));

function poseRest(): void {
  mixer.stopAllAction();
  for (const r of rest) {
    r.b.position.copy(r.p);
    r.b.quaternion.copy(r.q);
    r.b.scale.copy(r.s);
  }
  model.scene.updateMatrixWorld(true);
}

function poseClip(clip: AnimationClip, time: number): void {
  mixer.stopAllAction();
  const action = mixer.clipAction(clip);
  action.setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  action.time = Math.min(Math.max(time, 0), clip.duration);
  mixer.update(0);
  model.scene.updateMatrixWorld(true);
}

function vertex(i: number, out = v): Vector3 {
  return mesh.getVertexPosition(i, out).applyMatrix4(mesh.matrixWorld);
}

function boneAt(name: string, out = new Vector3()): Vector3 {
  return bone(name).getWorldPosition(out);
}

const vertexCount = geo.attributes.position.count;
const skinIndex = geo.attributes.skinIndex;
const footIndex = { L: boneNames.indexOf('Foot_L'), R: boneNames.indexOf('Foot_R') };

// ---- Rest -----------------------------------------------------------------------------------------------------

poseRest();
let lowest = Infinity;
let highest = -Infinity;
const ankleRest = { L: boneAt('Foot_L'), R: boneAt('Foot_R') };
const sole: Record<'L' | 'R', number[]> = { L: [], R: [] };
for (let i = 0; i < vertexCount; i++) {
  const p = vertex(i);
  lowest = Math.min(lowest, p.y);
  highest = Math.max(highest, p.y);
  // A sole vertex: low, and carried mostly by its foot.
  for (const s of ['L', 'R'] as const) {
    let w = 0;
    for (let k = 0; k < 4; k++) if (skinIndex.getComponent(i, k) === footIndex[s]) w += weights.getComponent(i, k);
    if (w > 0.5 && p.y < ankleRest[s].y * 0.6) sole[s].push(i);
  }
}
check('rest', 'soles on the ground', Math.abs(lowest) < 0.003, cm(lowest));
check('rest', 'height 1.55 to 1.70 m', highest > 1.55 && highest < 1.7, `${f3(highest)} m`);
// Facing: the face (the head's vertices, not the helmet's shell) lies ahead of the head's joint.
const headIndex = boneNames.indexOf('Head');
const face = new Vector3();
let faceCount = 0;
for (let i = 0; i < vertexCount; i++) {
  let w = 0;
  for (let k = 0; k < 4; k++) if (skinIndex.getComponent(i, k) === headIndex) w += weights.getComponent(i, k);
  if (w > 0.9 && color.getW(i) > 0.5) {
    face.add(vertex(i));
    faceCount++;
  }
}
face.divideScalar(Math.max(1, faceCount));
const headAt = boneAt('Head');
check('rest', 'faces +z (the face ahead of the head joint)', face.z - headAt.z > 0.03 && Math.abs(face.x - headAt.x) < 0.02,
  `face ${cm(face.z - headAt.z)} ahead, ${cm(face.x - headAt.x)} aside; ${sole.L.length}+${sole.R.length} sole vertices`);
numbers.height = highest;

// ---- Clips ----------------------------------------------------------------------------------------------------

const FPS = manifest.fps;
const names = entries.map((e) => e.name);
const glbNames = [...model.clips.keys()];
check('clips', 'every clip of the manifest, nothing else', names.every((n) => model.clips.has(n)) && glbNames.length === names.length,
  `${glbNames.length} in the file, ${names.length} in the manifest${names.filter((n) => !model.clips.has(n)).map((n) => `, missing ${n}`).join('')}`);
const wrongLength: string[] = [];
for (const e of entries) {
  const clip = model.clips.get(e.name);
  if (!clip) continue;
  const frames = e.script ? Math.round((e.duration ?? 0) * FPS) : (e.to ?? 0) - (e.from ?? 0);
  if (Math.abs(clip.duration - frames / FPS) > 1e-3) wrongLength.push(`${e.name} ${f3(clip.duration)} s, not ${f3(frames / FPS)}`);
}
check('clips', 'lengths as the manifest says', wrongLength.length === 0, wrongLength.join('; '));

/** Lowest sole vertex of each foot, lowest vertex of all, and the hips' facing (yaw from +z) at one pose. */
function measure(): { sole: Record<'L' | 'R', number>; lowest: number; yaw: number } {
  const out = { sole: { L: Infinity, R: Infinity }, lowest: Infinity, yaw: 0 };
  for (const s of ['L', 'R'] as const) for (const i of sole[s]) out.sole[s] = Math.min(out.sole[s], vertex(i).y);
  for (let i = 0; i < vertexCount; i += 1) out.lowest = Math.min(out.lowest, vertex(i).y);
  const l = boneAt('Thigh_L');
  const r = boneAt('Thigh_R');
  // Forward is the hips' left-to-right axis crossed with up: (l - r) x y.
  const dx = l.x - r.x;
  const dz = l.z - r.z;
  out.yaw = Math.atan2(-dz, dx);
  return out;
}

const clipNumbers: Record<string, unknown> = {};
const soleProblems: string[] = [];
const faceProblems: string[] = [];
for (const e of entries) {
  const clip = model.clips.get(e.name);
  if (!clip) continue;
  const contact = e.contact ?? 'feet';
  const frames = Math.round(clip.duration * FPS);
  let minSole = Infinity;
  let minAll = Infinity;
  let yawSum = 0;
  let yawMax = 0;
  for (let f = 0; f <= frames; f++) {
    poseClip(clip, f / FPS);
    const m = measure();
    minSole = Math.min(minSole, m.sole.L, m.sole.R);
    minAll = Math.min(minAll, m.lowest);
    yawSum += m.yaw;
    yawMax = Math.max(yawMax, Math.abs(m.yaw));
  }
  const yawMean = yawSum / (frames + 1);
  clipNumbers[e.name] = { contact, duration: clip.duration, minSole, minAll, yawMean, yawMax };
  if (contact === 'feet' && (Math.abs(minSole) > 0.012 || minAll < -0.015)) {
    soleProblems.push(`${e.name}: lowest sole ${cm(minSole)}, lowest of all ${cm(minAll)}`);
  }
  if (contact === 'body' && (minAll < -0.03 || minAll > 0.03)) soleProblems.push(`${e.name}: lowest point ${cm(minAll)}`);
  const facing = ((e.facing ?? 0) * Math.PI) / 180;
  const allowed = ((e.facing === undefined ? 12 : 6) * Math.PI) / 180;
  if (contact !== 'hang' && Math.abs(yawMean - facing) > allowed) faceProblems.push(`${e.name}: ${deg(yawMean)} on average`);
}
check('clips', 'soles on the ground and nothing under it (standing clips); lying clips rest on it', soleProblems.length === 0, soleProblems.join('; '));
check('clips', 'the body faces ahead (hips within 12 degrees of +z on average, or 6 of the clip\'s own turn)', faceProblems.length === 0, faceProblems.join('; '));
numbers.clips = clipNumbers;

// ---- Foot sliding -----------------------------------------------------------------------------------------------

/** Plays a gait at its rate while the bear moves at its speed, and measures how fast the planted feet slip over the
 * ground: the sole vertex touching the ground (the lowest, within 1 cm) must not move. A foot rolling from heel to
 * toe touches with a new vertex each moment, and that is no slip. Also the rate that would plant it exactly. */
function slide(point: LocomotionPoint) {
  const clip = model.clips.get(point.clip)!;
  const scale = point.rate * point.speed;
  const dt = 1 / 240;
  const seconds = (2 * clip.duration) / scale;
  const slips: number[] = [];
  const clipSpeeds: number[] = [];
  let slid = 0;
  let stances = 0;
  const planted: Record<'L' | 'R', boolean> = { L: false, R: false };
  let prev: Map<number, Vector3> | null = null;
  const contact: Record<'L' | 'R', number> = { L: -1, R: -1 };
  for (let t = 0; t <= seconds; t += dt) {
    poseClip(clip, (t * scale) % clip.duration);
    const now = new Map<number, Vector3>();
    for (const s of ['L', 'R'] as const) {
      for (const i of sole[s]) {
        const p = vertex(i, new Vector3());
        p.z += point.speed * t;
        now.set(i, p);
      }
      // The vertex that touched the ground a moment ago: where is it now?
      const was = contact[s];
      if (prev && was >= 0) {
        const a = prev.get(was)!;
        const b = now.get(was)!;
        const speed = Math.hypot(b.x - a.x, b.z - a.z) / dt;
        slips.push(speed);
        slid += speed * dt;
        clipSpeeds.push(-((b.z - a.z) / dt - point.speed) / scale);
      }
      let lowest = -1;
      for (const i of sole[s]) if (lowest < 0 || now.get(i)!.y < now.get(lowest)!.y) lowest = i;
      const down = now.get(lowest)!.y < 0.01;
      if (down && !planted[s]) stances++;
      planted[s] = down;
      contact[s] = down ? lowest : -1;
    }
    prev = now;
  }
  const median = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : NaN);
  return { slip: median(slips), perStep: slid / Math.max(1, stances), idealRate: 1 / median(clipSpeeds), rate: point.rate, speed: point.speed };
}

// The locomotion blend's points are held tight. The other gaits play under a load or in water, slowly, and the
// sneak's own creeping steps slide back as they land (in the source too), so they get more room.
const slides: Record<string, unknown> = {};
const gaits = [...locomotionPoints().map((p) => ({ p, tight: true })), ...otherGaits().map((p) => ({ p, tight: false }))];
for (const { p: point, tight } of gaits) {
  if (!model.clips.has(point.clip)) continue;
  const r = slide(point);
  slides[`${point.clip}@${point.speed}`] = r;
  const ok = tight ? r.slip <= 0.06 * point.speed + 0.03 && r.perStep < 0.05 : r.slip <= 0.1 * point.speed + 0.05 && r.perStep < 0.1;
  check('slide', `${point.clip} at ${point.speed} m/s (rate ${point.rate})${tight ? '' : ', a slow gait'}`, ok,
    `planted foot slips ${f2(r.slip)} m/s, ${cm(r.perStep)} a step; rate ${f3(r.idealRate)} would plant it`);
}
numbers.slide = slides;

// ---- Contact sheets ---------------------------------------------------------------------------------------------

if (!opts.flag('no-sheets')) {
  const { contactSheets } = await import('./lib/bear-sheets.ts');
  const made = await contactSheets(join(OUT, 'sheets'), names, opts.flag('headed'));
  check('sheets', 'a contact sheet per clip', made.length === names.length, `${made.length} in tmp/bear/sheets/`);
}

writeFileSync(join(OUT, 'verify.json'), `${JSON.stringify({ file: file.slice(ROOT.length + 1), checks, numbers }, null, 1)}\n`);
const failed = checks.filter((c) => !c.ok);
console.log(failed.length ? `verify:bear: ${failed.length} of ${checks.length} checks FAILED` : `verify:bear: all ${checks.length} checks pass`);
process.exit(failed.length ? 1 : 0);
