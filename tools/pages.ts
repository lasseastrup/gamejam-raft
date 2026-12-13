// Every page the build serves, for the smoke test. Add a page here and in vite.config.ts.

export interface PageSpec {
  name: string;
  /** Relative to the site's root. */
  path: string;
  /** A game page: has window.__game, a canvas worth checking, and the game's checks. */
  game: boolean;
  /** Any other page: what shows it has drawn, at least `count` elements matching `selector`. */
  expect?: { what: string; selector: string; count: number };
  /** The water lab: also run its water parity check (window.__lab.parity()). */
  parity?: boolean;
}

export const PAGES: PageSpec[] = [
  { name: 'game', path: '?seed=1&paused', game: true },
  // A player's address: the title waits over the river (any of ?seed, ?scenario, ?bot, ?paused... skips it).
  { name: 'title', path: '', game: false, expect: { what: 'waits on the title with Play and Today\'s river', selector: 'body.on-title .title .btn.primary, body.on-title .title .btn.daily', count: 2 } },
  { name: 'dev', path: 'dev/', game: false, expect: { what: 'renders its links', selector: 'a', count: 5 } },
  { name: 'river', path: 'dev/river.html?seed=1', game: false, expect: { what: 'lists its segments', selector: '#segments tr', count: 6 } },
  { name: 'bear', path: 'dev/bear.html', game: false, expect: { what: 'runs the bear and lists its tunables', selector: '#menu .row', count: 20 } },
  { name: 'water', path: 'dev/water.html?paused', game: false, expect: { what: 'builds its sliders', selector: 'label.slider', count: 20 }, parity: true },
  { name: 'hud', path: 'dev/hud.html?state=end-finished', game: false, expect: { what: 'lists the HUD states', selector: '#states a', count: 10 } },
  // The music rendered offline and its samples read (dev/music.ts): every check passes.
  { name: 'music', path: 'dev/music.html', game: false, expect: { what: 'renders the music and passes its checks', selector: '#checks tr.pass', count: 17 } },
];
