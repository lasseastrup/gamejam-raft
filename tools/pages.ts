// Every page the build serves, for the smoke test. Add a page here and in vite.config.ts.

export interface PageSpec {
  name: string;
  /** Relative to the site's root. */
  path: string;
  /** A game page: has window.__game, a canvas worth checking, and the game's checks. */
  game: boolean;
}

export const PAGES: PageSpec[] = [
  { name: 'game', path: '?seed=1&paused', game: true },
  { name: 'dev', path: 'dev/', game: false },
];
