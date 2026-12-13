// The dev index: links into the game for every scenario, bot and quality tier, built from the sim's own lists so it
// never goes stale.
import { TIERS } from '../src/render/quality.ts';
import { BOTS } from '../src/sim/bots/index.ts';
import { SCENARIOS } from '../src/sim/scenarios/index.ts';

const root = document.getElementById('links')!;

function section(title: string, note: string, links: [string, string][]): void {
  const h = document.createElement('h2');
  h.textContent = title;
  const p = document.createElement('p');
  p.textContent = note;
  const ul = document.createElement('ul');
  for (const [label, query] of links) {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = `../${query}`;
    a.textContent = label;
    li.appendChild(a);
    ul.appendChild(li);
  }
  root.append(h, p, ul);
}

section('Rivers', 'Every seed generates its own river. The map draws one from above; the game plays it.', [
  ['river map', 'dev/river.html?seed=1'],
  ['seed 1', '?seed=1'],
  ['seed 2', '?seed=2'],
  ['seed 3', '?seed=3'],
]);
section('The bear', 'Its playground (keys, a debug menu with backquote, the animation viewer with V) and its spots.', [
  ['playground', 'dev/bear.html'],
  ['in the pool', 'dev/bear.html?spot=pool'],
  ['on the platform', 'dev/bear.html?spot=platform'],
  ['a contact sheet', 'dev/bear.html?view=sheet&clip=Run_Moderate_02'],
]);
section('Scenarios', 'Named starting situations (src/sim/scenarios), on seed 1.',
  Object.values(SCENARIOS).map((s) => [s.name, `?scenario=${s.name}&seed=1`]));
section('Bots', 'A bot plays the drift scenario while you watch.',
  BOTS.map((b) => [b, `?bot=${b}&seed=1`]));
section('Quality tiers', 'Force a tier instead of detecting it.',
  TIERS.map((t) => [t, `?quality=${t}&seed=1&debug`]));
section('The water lab', 'The river drawn by the game\'s renderer, with a slider for every look number, the times of day, the tiers and the water\'s debug views.', [
  ['water lab', 'dev/water.html'],
  ['water lab, phone tier', 'dev/water.html?quality=phone'],
  ['water lab, the narrows', 'dev/water.html?scenario=narrows&camera=fast'],
]);
section('The interface', 'Every HUD state (the hints, pause, the ends of a run, the title, Settings) without running the game, and the game\'s title screen.', [
  ['HUD states', 'dev/hud.html'],
  ['the title', '?title'],
]);
section('Sound', 'The music, rendered offline and checked by its samples, with buttons to hear each section and sting.', [
  ['the music', 'dev/music.html'],
]);
section('Looks and tools', 'The light at other times of day, touch controls on a desktop, the debug panel and the render timings.', [
  ['dawn', '?time=6.8&seed=1'],
  ['evening', '?time=18.5&seed=1'],
  ['touch', '?touch=1&seed=1'],
  ['debug panel', '?debug&seed=1'],
  ['render timings', '?debug=render&seed=1'],
  ['record a replay', '?record'],
]);
