// The title screen (docs/LOOK.md §9): the game's stamp over the river the next run will float down, Play, the
// river's number (type one, or roll the dice for another), Today's river (the day's seed, with the best run on it so
// far: game/daily.ts), the stamp book and Settings side by side, and Install where the browser offers it. The world
// behind it is the real run at its first tick, the water moving and the sim paused until Play.
import { MAX_SEED } from '../game/daily.ts';
import { BEAR, ICONS } from './art.ts';
import { formatMetres, iconButton, textButton } from './hud.ts';
import type { MenuNav, Screen } from './nav.ts';

export interface TitleActions {
  play(seed: number): void;
  /** A run on today's river (game/daily.ts). */
  daily(): void;
  /** A new river number was rolled: the world behind may follow it. */
  rolled(seed: number): void;
  settings(): void;
  /** The stamp book: the stamps and the unlocks they buy. */
  stamps(): void;
  install(): void;
}

export function randomSeed(): number {
  return 1 + Math.floor(Math.random() * MAX_SEED);
}

export class TitleScreen {
  readonly screen: Screen;
  private readonly nav: MenuNav;
  private readonly actions: TitleActions;
  private readonly seedInput: HTMLInputElement;
  private readonly installButton: HTMLButtonElement;
  private readonly records: HTMLParagraphElement;
  private readonly playButton: HTMLButtonElement;
  private readonly stampCount: HTMLSpanElement;
  private readonly dailyBest: HTMLElement;
  private readonly dailyButton: HTMLButtonElement;
  /** The last number the dice or the game put in the field. */
  private rolledSeed = -1;

  constructor(parent: HTMLElement, nav: MenuNav, actions: TitleActions) {
    this.nav = nav;
    this.actions = actions;
    const root = document.createElement('div');
    root.className = 'screen title';
    root.hidden = true;
    const wrap = document.createElement('div');
    wrap.className = 'title-wrap screen-in';
    // Two groups: the stamp up top, the menu below, with the raft left in view between them (or beside, on its side).
    const top = document.createElement('div');
    top.className = 'title-top';
    top.innerHTML =
      `<div class="stamp" role="img" aria-label="Rapid Post"><div class="stamp-pic">${BEAR}` +
      '<div class="stamp-text"><span>Rapid</span><span>Post</span></div></div><span class="stamp-value">1¢</span></div>' +
      '<p class="tagline">A bear, a raft and a river full of parcels.</p>';
    const bottom = document.createElement('div');
    bottom.className = 'title-bottom';
    const menu = document.createElement('div');
    menu.className = 'menu';
    this.playButton = textButton('btn primary big', ICONS.play, 'Play', () => this.actions.play(this.seed()));
    this.playButton.dataset.sound = 'start';
    const row = document.createElement('div');
    row.className = 'seed-row';
    const label = document.createElement('label');
    label.textContent = 'River No.';
    label.htmlFor = 'title-seed';
    this.seedInput = document.createElement('input');
    this.seedInput.id = 'title-seed';
    this.seedInput.className = 'seed';
    this.seedInput.inputMode = 'numeric';
    this.seedInput.autocomplete = 'off';
    this.seedInput.maxLength = 9;
    this.seedInput.setAttribute('aria-label', 'River number');
    this.seedInput.addEventListener('input', () => {
      const digits = this.seedInput.value.replace(/\D/g, '').slice(0, 9);
      if (digits !== this.seedInput.value) this.seedInput.value = digits;
    });
    const dice = iconButton('btn icon', ICONS.dice, 'Roll another river', () => this.roll());
    dice.dataset.sound = 'toggle';
    row.append(label, this.seedInput, dice);
    // The day's river, with the best run on it so far in a tag on the button (nothing before the first).
    this.dailyButton = textButton('btn daily', ICONS.calendar, 'Today\'s river', () => this.actions.daily());
    this.dailyButton.dataset.sound = 'start';
    this.dailyBest = document.createElement('small');
    this.dailyButton.append(this.dailyBest);
    this.installButton = textButton('btn', ICONS.screen, 'Install', () => this.actions.install());
    this.installButton.hidden = true;
    // The stamp book and Settings share a row, so the menu keeps its height on a phone on its side.
    const pair = document.createElement('div');
    pair.className = 'menu-pair';
    const stamps = textButton('btn', ICONS.stamp, 'Stamps', () => this.actions.stamps());
    this.stampCount = document.createElement('span');
    this.stampCount.className = 'count';
    stamps.append(this.stampCount);
    pair.append(stamps, textButton('btn', ICONS.gear, 'Settings', () => this.actions.settings()));
    menu.append(this.playButton, row, this.dailyButton, pair, this.installButton);
    this.records = document.createElement('p');
    this.records.className = 'records';
    bottom.append(menu, this.records);
    wrap.append(top, bottom);
    root.append(wrap);
    parent.append(root);
    this.screen = { root, back: null, initial: () => this.playButton };
  }

  get open(): boolean {
    return this.nav.isOpen(this.screen);
  }

  /** Opens the title with the next river's number: `chosen` if the player (or the address) picked it. */
  show(seed: number, records: string, chosen = false): void {
    this.setSeed(seed);
    this.rolledSeed = chosen ? -1 : seed;
    this.records.textContent = records;
    this.screen.root.hidden = false;
    document.body.classList.add('on-title');
    this.nav.open(this.screen);
  }

  hide(): void {
    this.screen.root.hidden = true;
    document.body.classList.remove('on-title');
    this.nav.close(this.screen);
  }

  /** The best run on today's river so far, in metres, or null before the first ends. */
  setDaily(best: number | null): void {
    this.dailyBest.textContent = best === null ? '' : `best ${formatMetres(best)}`;
    this.dailyButton.setAttribute('aria-label', best === null ? 'Today\'s river: a new one every day' : `Today's river: best ${formatMetres(best)}`);
  }

  /** The stamps to spend, on the stamp book's button (none shown at nought). */
  setStamps(n: number): void {
    this.stampCount.textContent = n > 0 ? String(n) : '';
  }

  setSeed(seed: number): void {
    this.seedInput.value = String(seed);
  }

  /** The river number typed, or a new one if the field is empty. */
  seed(): number {
    const n = Number(this.seedInput.value);
    if (!Number.isFinite(n) || n <= 0) {
      const seed = randomSeed();
      this.setSeed(seed);
      this.rolledSeed = seed;
      return seed;
    }
    return Math.min(MAX_SEED, Math.floor(n));
  }

  /** Whether the field holds a number someone typed, rather than one the dice or the game gave. */
  get chosen(): boolean {
    return this.seed() !== this.rolledSeed;
  }

  markRolled(seed: number): void {
    this.rolledSeed = seed;
  }

  private roll(): void {
    const seed = randomSeed();
    this.setSeed(seed);
    this.rolledSeed = seed;
    this.actions.rolled(seed);
  }

  setInstallable(can: boolean): void {
    this.installButton.hidden = !can;
    this.nav.refresh();
  }
}
