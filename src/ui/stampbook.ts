// The stamp book (docs/GAME-DESIGN.md §7), between runs, on two tabs. Stamps: what the stamps of every run add up to,
// and the post office's unlocks to spend them on (bought through ui/stamps.ts, so the save keeps them and the next run
// starts with them). Postcards: every bear on the river with the cards they have sent and the count still to come,
// and each one's story to read, card by card (ui/postcards.ts). Opened from the title and from a run's end card; works
// by keyboard, gamepad and touch through MenuNav like every screen (LB and RB switch tabs, or turn to the next bear).
import type { SaveStore } from '../game/save.ts';
import { STAMPS } from '../sim/rules/post.ts';
import { ICONS, unlockIcon } from './art.ts';
import { chip } from './board.ts';
import { formatMetres, iconButton } from './hud.ts';
import type { MenuNav, Screen } from './nav.ts';
import { collection, heading, pipsHtml, postcardCount, postcardHtml, sealedHtml, stampHtml } from './postcards.ts';
import { buyUnlock, unlockOffers } from './stamps.ts';
import { STORIES } from './stories.ts';
import { nextUnlockHtml, stampBadge } from './summary.ts';

export interface StampBookContext {
  save: SaveStore;
  nav: MenuNav;
  /** The stamp's thump when an unlock is bought; `back` when the stamps don't reach. */
  sound: (s: 'stamp' | 'back') => void;
}

export type StampBookPage = 'stamps' | 'postcards';

const PAGES: readonly { id: StampBookPage; name: string; icon: string }[] = [
  { id: 'stamps', name: 'Stamps', icon: ICONS.stamp },
  { id: 'postcards', name: 'Postcards', icon: ICONS.postcard },
];

export class StampBook {
  readonly screen: Screen;
  private readonly ctx: StampBookContext;
  private readonly root: HTMLDivElement;
  private readonly body: HTMLDivElement;
  private readonly tabButtons = new Map<StampBookPage, HTMLButtonElement>();
  private page: StampBookPage = 'stamps';
  /** The bear whose story is open on the Postcards tab, or null for the list of every bear. */
  private story: string | null = null;
  /** The story was opened from outside the book (a card on a run's end): back closes the book, not to the list. */
  private storyOnly = false;
  /** The control focused last, found again after a redraw. */
  private focusKey = '';
  private justBought = '';

  constructor(parent: HTMLElement, ctx: StampBookContext) {
    this.ctx = ctx;
    this.root = document.createElement('div');
    this.root.className = 'screen dim';
    this.root.hidden = true;
    const card = document.createElement('div');
    card.className = 'card run-card stamp-card screen-in';
    const head = document.createElement('div');
    head.className = 'settings-head run-head';
    const back = iconButton('btn icon', ICONS.back, 'Back', () => this.back());
    back.dataset.sound = 'back';
    const h = document.createElement('h1');
    h.textContent = 'Stamp book';
    head.append(back, h);
    const tabs = document.createElement('div');
    tabs.className = 'tabs';
    tabs.setAttribute('role', 'tablist');
    for (const p of PAGES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tab';
      b.setAttribute('role', 'tab');
      b.innerHTML = `${p.icon}<span>${p.name}</span>`;
      b.dataset.sound = 'toggle';
      b.addEventListener('click', () => this.turnTo(p.id));
      tabs.append(b);
      this.tabButtons.set(p.id, b);
    }
    this.body = document.createElement('div');
    this.body.className = 'run-body';
    this.body.setAttribute('role', 'tabpanel');
    card.append(head, tabs, this.body);
    this.root.append(card);
    this.root.addEventListener('focusin', (e) => {
      const key = (e.target as HTMLElement | null)?.dataset?.key;
      if (key) this.focusKey = key;
    });
    parent.append(this.root);
    this.screen = {
      root: this.root,
      back: () => this.back(),
      initial: () => this.remembered() ?? this.firstControl() ?? back,
      tab: (dir) => {
        if (this.story) {
          this.flip(dir);
          return;
        }
        const i = PAGES.findIndex((p) => p.id === this.page);
        this.turnTo(PAGES[(i + dir + PAGES.length) % PAGES.length].id);
        this.ctx.nav.focus(this.tabButtons.get(this.page) ?? null);
      },
    };
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  /** Opens the book on a tab; on Postcards, `story` opens that bear's cards straight away. */
  show(page: StampBookPage = 'stamps', story: string | null = null): void {
    this.focusKey = '';
    this.justBought = '';
    this.page = page;
    this.story = page === 'postcards' && story && STORIES.some((s) => s.recipient === story) ? story : null;
    this.storyOnly = this.story !== null;
    this.draw();
    this.root.hidden = false;
    this.ctx.nav.open(this.screen);
  }

  close(): void {
    if (this.root.hidden) return;
    this.root.hidden = true;
    this.ctx.nav.close(this.screen);
  }

  /** Esc, B or the back arrow: from a bear's story to the list of them (unless it was opened on its own), else out. */
  private back(): void {
    if (this.story && !this.storyOnly) {
      const was = this.story;
      this.story = null;
      this.draw();
      this.ctx.nav.focus(this.row(was));
      return;
    }
    this.close();
  }

  private turnTo(page: StampBookPage): void {
    if (page === this.page && !this.story) return;
    const was = this.story;
    this.page = page;
    this.story = null;
    this.storyOnly = false;
    this.focusKey = '';
    this.draw();
    // Back to the list from a story by its tab: that bear's row, where the list was left.
    if (was && page === 'postcards') this.ctx.nav.focus(this.row(was));
  }

  private openStory(name: string): void {
    this.story = name;
    this.focusKey = '';
    this.draw();
    this.ctx.nav.focus(this.firstControl());
  }

  /** LB and RB, or the buttons under a story: the bear before or after, round the river. */
  private flip(dir: -1 | 1): void {
    const i = STORIES.findIndex((s) => s.recipient === this.story);
    this.story = STORIES[(i + dir + STORIES.length) % STORIES.length].recipient;
    // A flip button pressed keeps the focus, so it can be pressed again; LB and RB start at the top of the story.
    const key = this.focusKey.startsWith('flip:') ? this.focusKey : '';
    this.draw();
    this.ctx.nav.focus(this.remembered(key) ?? this.firstControl());
  }

  private row(name: string): HTMLElement | null {
    return [...this.body.querySelectorAll<HTMLElement>('.pc-row')].find((r) => r.dataset.key === `bear:${name}`) ?? null;
  }

  private remembered(key = this.focusKey): HTMLElement | null {
    return key ? [...this.body.querySelectorAll<HTMLElement>('[data-key]')].find((el) => el.dataset.key === key) ?? null : null;
  }

  private firstControl(): HTMLElement | null {
    return this.body.querySelector<HTMLElement>('.run-row:not([aria-disabled]), .postcard[data-nav], .pc-flip') ??
      this.body.querySelector<HTMLElement>('.run-row') ?? this.tabButtons.get(this.page) ?? null;
  }

  private buy(id: string, row: HTMLElement): void {
    const offer = unlockOffers(this.ctx.save.data).find((u) => u.id === id);
    if (!offer || offer.owned) return;
    if (!offer.affordable || !buyUnlock(this.ctx.save, id)) {
      // Not enough stamps: a shake and a no, so the press is felt.
      row.classList.remove('nope');
      void row.offsetWidth;
      row.classList.add('nope');
      this.ctx.sound('back');
      return;
    }
    this.justBought = id;
    this.ctx.sound('stamp');
    this.draw(true);
    this.ctx.nav.focus(this.remembered(`unlock:${id}`));
  }

  /** Draws the open tab; a new view starts at its top, and a redraw of the same one (`keepScroll`) stays where it was. */
  private draw(keepScroll = false): void {
    for (const [id, b] of this.tabButtons) b.setAttribute('aria-selected', String(id === this.page));
    const scroll = this.body.scrollTop;
    this.body.replaceChildren();
    if (this.page === 'stamps') this.drawStamps();
    else if (this.story) this.drawStory(this.story);
    else this.drawBears();
    this.body.scrollTop = keepScroll ? scroll : 0;
    this.ctx.nav.refresh();
  }

  private drawStamps(): void {
    const data = this.ctx.save.data;
    const offers = unlockOffers(data);
    const r = data.records;
    this.body.innerHTML = `<div class="run-stamps stamp-hero"><div class="run-stamps-head">${stampBadge(String(data.stamps), true)}` +
      `<span><b>${data.stamps === 1 ? '1 stamp' : `${data.stamps} stamps`} to spend</b><small>Every run pays them, even a sunk one: ` +
      `${STAMPS.delivery} a delivery and ${STAMPS.basket} more in the basket, ${STAMPS.stretch} a stretch passed, ${STAMPS.harbour} at the harbour.</small></span></div>` +
      `<div class="run-next">${nextUnlockHtml(this.ctx.save)}</div></div><h2 class="subhead">${ICONS.stamp}Unlocks</h2>`;
    for (const u of offers) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'run-row';
      b.dataset.key = `unlock:${u.id}`;
      // The book plays the stamp itself once the unlock is bought, so the press makes no click of its own.
      b.dataset.sound = 'none';
      const right = u.owned ? chip('owned') : u.affordable ? `<span class="run-pay stamps">${u.cost}</span>` :
        `<span class="run-cost">${ICONS.lock}${u.cost}</span>`;
      b.innerHTML = `<span class="run-row-icon">${unlockIcon(u.id)}</span><span class="run-row-main"><b>${u.name}</b><small>${u.line}</small></span>` +
        `<span class="run-row-right">${right}</span>`;
      if (u.owned) b.classList.add('chosen');
      if (u.id === this.justBought) b.classList.add('stamped');
      // Rows that can't be bought stay focusable (not disabled), so a pad can scroll down to read them all.
      if (!u.affordable) {
        b.setAttribute('aria-disabled', 'true');
        if (!u.owned) b.classList.add('off');
      }
      b.addEventListener('click', () => this.buy(u.id, b));
      this.body.append(b);
    }
    const records = document.createElement('p');
    records.className = 'stamp-records';
    records.innerHTML = r.runs
      ? `${ICONS.trophy}<span>Best ${formatMetres(r.bestDistance)} · best haul ${r.bestHaul}¢ · ${r.runs} ${r.runs === 1 ? 'run' : 'runs'} · ${r.finished} to the harbour</span>`
      : `${ICONS.trophy}<span>No runs yet: the first one pays stamps too.</span>`;
    this.body.append(records);
  }

  /** Every bear on the river: their stamp, who they are, the cards that have come and the count still to come. */
  private drawBears(): void {
    const data = this.ctx.save.data;
    const n = postcardCount(data);
    const from = n.bears === 0 ? 'None yet. ' : `From ${n.bears} of ${STORIES.length} bears. `;
    this.body.innerHTML = `<div class="run-stamps stamp-hero pc-hero"><div class="run-stamps-head"><span class="pc-hero-pic">${ICONS.postcard}</span>` +
      `<span><b>${n.have} of ${n.all} postcards</b><small>${from}A bear writes back after a run that brings them a package whole: ` +
      'the next card of their story, one a run.</small></span></div></div>' +
      `<h2 class="subhead">${ICONS.letters}Along the river</h2>`;
    for (const p of collection(data)) {
      const s = p.story;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `run-row pc-row${p.have === 0 ? ' pc-none' : ''}${p.left === 0 ? ' chosen' : ''}`;
      b.dataset.key = `bear:${s.recipient}`;
      const right = p.left === 0 ? chip('every card') : `<small class="pc-left">${p.left} to come</small>`;
      b.innerHTML = `<span class="run-row-icon pc-row-stamp">${stampHtml(s, p.have === 0)}</span>` +
        `<span class="run-row-main"><b>${heading(s.recipient)}</b><small>${s.home} · ${s.about}</small></span>` +
        `<span class="run-row-right">${pipsHtml(p.have, s.cards.length)}${right}</span>`;
      b.addEventListener('click', () => this.openStory(s.recipient));
      this.body.append(b);
    }
  }

  /** One bear's story: who they are, their cards so far, the sealed ones still to come, the way to the next bear. */
  private drawStory(name: string): void {
    const p = collection(this.ctx.save.data).find((x) => x.story.recipient === name);
    if (!p) return;
    const s = p.story;
    const head = document.createElement('div');
    head.className = 'pc-story-head';
    head.innerHTML = `${stampHtml(s, p.have === 0)}<span><b>${heading(s.recipient)}</b><small>${s.home} · ${s.about}</small>` +
      `<small>${p.have === 0 ? 'No card yet' : `${p.have} of ${s.cards.length} cards`}${p.left ? ` · ${p.left} to come` : ' · every card'}</small></span>`;
    this.body.append(head);
    for (let i = 0; i < s.cards.length; i++) {
      const card = document.createElement('div');
      if (i < p.have) {
        card.className = 'postcard';
        card.innerHTML = postcardHtml(s, i, true);
        // Focusable, so a pad or the arrows step down the story (the body scrolls to each card); pressing does nothing.
        card.tabIndex = 0;
        card.dataset.nav = '';
        card.dataset.sound = 'none';
        card.dataset.key = `card:${i}`;
      } else {
        card.className = 'postcard sealed';
        card.innerHTML = sealedHtml(s, i);
      }
      this.body.append(card);
    }
    const i = STORIES.findIndex((x) => x.recipient === name);
    const prev = STORIES[(i + STORIES.length - 1) % STORIES.length], next = STORIES[(i + 1) % STORIES.length];
    const row = document.createElement('div');
    row.className = 'pc-flips';
    const flip = (dir: -1 | 1, who: string) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `btn small pc-flip ${dir < 0 ? 'prev' : 'next'}`;
      b.dataset.key = `flip:${dir}`;
      b.dataset.sound = 'toggle';
      b.innerHTML = dir < 0 ? `${ICONS.back}<span>${heading(who)}</span>` : `<span>${heading(who)}</span>${ICONS.back}`;
      b.addEventListener('click', () => this.flip(dir));
      return b;
    };
    row.append(flip(-1, prev.recipient), flip(1, next.recipient));
    this.body.append(row);
  }
}
