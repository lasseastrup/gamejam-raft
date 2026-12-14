// Drives a running `npm run session` (docs/PLAYTESTING.md §5). Prints each command's result as JSON.
//
//   npm run rp -- state                                  where everything is
//   npm run rp -- act --move 0,1 --ticks 50 --shot       hold the stick up the screen for 1 s, then a screenshot
//   npm run rp -- act --move 1,0 --ticks 150 --point     at the tiller, the stick points where to go, as the player's
//                                                        does in point-to-steer (without it, it works the oar as is)
//   npm run rp -- act --buttons jump,grab --ticks 5
//   npm run rp -- step 100 | advance 10                  ticks of the given input (none: a still stick, not the
//                                                        bot), or seconds with the run's own driver (its bot too)
//   npm run rp -- shot --name narrows --camera wide --time 18
//   npm run rp -- reset --seed 3 --scenario narrows --bot helmsman
//   npm run rp -- goto "?seed=4&quality=phone"           reload the page with other URL parameters
//   npm run rp -- tune exposure 0.14 | look | time 18.5 | camera top
//   npm run rp -- metrics | errors | hash | pause | resume | speed 4
//   npm run rp -- record --name mine | play tmp/session/mine.json
//   npm run rp -- build --op place --piece log --at 0,-1 --shot   the build screen's build, in one tick
//   npm run rp -- build --op take --piece bumper --at 2,0,right | plan
//   npm run rp -- eval "window.__game.state().raft"
//   npm run rp -- stop
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { args, ROOT } from './lib/args.ts';

const argv = process.argv.slice(2);
const [cmd, ...rest] = argv;
if (!cmd) {
  console.log('usage: npm run rp -- <command> [options]; see the top of tools/rp.ts');
  process.exit(1);
}
const file = join(ROOT, 'tmp', 'session.json');
if (!existsSync(file)) {
  console.error('no session running: start one with `npm run session` (in the background)');
  process.exit(1);
}
const { port } = JSON.parse(readFileSync(file, 'utf8')) as { port: number };

const o = args(rest);
const payload: Record<string, unknown> = {};
for (const key of ['move', 'buttons', 'ticks', 'name', 'camera', 'time', 'seed', 'scenario', 'bot', 'query', 'seconds', 'aim', 'mode', 'x', 'js', 'file', 'hours', 'op', 'piece', 'at']) {
  const v = o.optional(key);
  if (v !== undefined) payload[key] = v;
}
if (o.flag('shot')) payload.shot = true;
if (o.flag('point')) payload.point = true;
// Positional forms: `step 100`, `advance 10`, `tune key value`, `time 18`, `camera top`, `goto "?seed=2"`, `play f`.
const [p0, p1] = o.positional;
if (cmd === 'step' && p0) payload.n = p0;
if (cmd === 'advance' && p0) payload.seconds = p0;
if (cmd === 'tune') Object.assign(payload, { key: p0, value: p1 });
if (cmd === 'time' && p0) payload.hours = p0;
if (cmd === 'camera' && p0) payload.mode = p0;
if (cmd === 'goto' && p0) payload.query = p0;
if (cmd === 'play' && p0) payload.file = p0;
if (cmd === 'speed' && p0) payload.x = p0;
if (cmd === 'eval' && p0) payload.js = p0;

try {
  const res = await fetch(`http://127.0.0.1:${port}/`, { method: 'POST', body: JSON.stringify({ cmd, args: payload }) });
  const text = await res.text();
  console.log(JSON.stringify(JSON.parse(text), null, 1));
  if (!res.ok) process.exit(1);
} catch (e) {
  console.error(`could not reach the session on port ${port}: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
}
