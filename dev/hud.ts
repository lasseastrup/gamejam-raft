// Every HUD state on one page (docs/ARCHITECTURE.md §7): the run's HUD and its hints on each device, the pause card,
// the ends of a run, the title and each Settings tab, over a painted stand-in for the river, without running the
// game. ?state= picks one (the links at the bottom go through them), ?clean hides the links for a screenshot, ?seed=
// picks the river the strip shows. Built from the game's own classes, so it shows what the game shows.
import '../src/ui/style.css';
import { Input } from '../src/game/input.ts';
import { SaveStore } from '../src/game/save.ts';
import { TouchControls } from '../src/game/touch.ts';
import type { Observation } from '../src/sim/observe.ts';
import { generatedRiver } from '../src/sim/river/generate.ts';
import { Hud } from '../src/ui/hud.ts';
import { MenuNav } from '../src/ui/nav.ts';
import { keycap, SettingsScreen } from '../src/ui/settings.ts';
import { TitleScreen } from '../src/ui/title.ts';

const STATES: Record<string, string> = {
  hud: 'the run (keyboard)',
  'hud-tiller': 'at the tiller',
  'hud-pad': 'carrying (gamepad)',
  'hud-touch': 'touch',
  'hud-swim': 'swimming',
  pause: 'paused',
  'end-finished': 'arrived (a new best)',
  'end-sunk': 'sunk',
  'end-wrecked': 'wrecked',
  'end-timeout': 'out of time',
  title: 'the title',
  'settings-sound': 'settings: sound',
  'settings-graphics': 'settings: graphics',
  'settings-controls': 'settings: controls',
};

const q = new URLSearchParams(location.search);
const state = STATES[q.get('state') ?? ''] ? q.get('state')! : 'hud';
if (q.has('clean')) document.body.classList.add('clean');
const links = document.getElementById('states')!;
for (const [id, name] of Object.entries(STATES)) {
  const a = document.createElement('a');
  a.href = `?state=${id}`;
  a.textContent = name;
  if (id === state) a.className = 'on';
  links.append(a);
}

const ui = document.getElementById('ui')!;
const seed = Number(q.get('seed') ?? 7) >>> 0;
const river = generatedRiver(seed).river;
const input = new Input();
if (state === 'hud-touch') {
  input.touch = new TouchControls(ui);
  input.device = 'touch';
  document.body.classList.add('has-touch');
} else if (state === 'hud-pad') {
  input.device = 'gamepad';
}
document.body.classList.add(`input-${input.device}`);
const hud = new Hud(ui, false);
const nav = new MenuNav(input);
hud.nav = nav;
hud.device = input.device;
hud.glyph = (a) => keycap(input.device, a, input.keys, input.pad, null);
hud.endNote = () => ({ newBest: state === 'end-finished' });
const save = new SaveStore(null);
const settings = new SettingsScreen(ui, { save, nav, input, tiers: { active: 'high', auto: 'high', url: null }, installHelp: null });
const title = new TitleScreen(ui, nav, { play: () => {}, rolled: () => {}, settings: () => settings.openOn(), install: () => {} });

const outcome = state.startsWith('end-') ? state.slice(4) : null;
const length = generatedRiver(seed).harbour + 20;
const s = outcome === 'finished' ? length + 1 : outcome ? length * 0.42 : 214;
const bear = {
  steering: state === 'hud-tiller',
  canClimb: false,
  swimming: state === 'hud-swim',
  carry: state === 'hud-pad' ? 'parcel' : null,
  carrying: state === 'hud-pad',
  nearTiller: false,
};
const cargo = [
  { kind: 'parcel', where: 'aboard', condition: 1 },
  { kind: 'fragile', where: outcome === 'sunk' ? 'lost' : 'aboard', condition: outcome === 'wrecked' ? 0 : 0.8 },
  { kind: 'live', where: 'aboard', condition: 1 },
];
const obs = {
  tick: 1000, time: state === 'hud' || state === 'hud-touch' ? 6 : outcome === 'timeout' ? 900 : 252.4, seed,
  raft: { s, speed: outcome ? 0 : 2.4, cells: outcome === 'wrecked' ? 5 : 12, cellsLost: outcome === 'wrecked' ? 7 : 0 },
  bear, cargo, outcome, river,
  // The run's loop (sim/post): two of three contracts delivered, on the end cards.
  post: { contracts: [{ state: 'delivered' }, { state: 'delivered' }, { state: outcome === 'finished' ? 'delivered' : 'taken' }], moored: -1 },
} as unknown as Observation;
const run = { seed, scenario: 'drift', river };

if (state === 'title') title.show(seed, 'Best 812 m · 14 runs · 3 to the harbour');
else if (state.startsWith('settings-')) settings.openOn(state.slice(9) as 'sound' | 'graphics' | 'controls');
const tick = () => {
  hud.update(obs, run);
  hud.setPaused(state === 'pause' || state.startsWith('settings-'), outcome !== null);
  requestAnimationFrame(tick);
};
tick();
