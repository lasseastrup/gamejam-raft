// The stamp book (docs/GAME-DESIGN.md §7): what the stamps of every run add up to, and the post office's unlocks to
// spend them on, between runs. Opened from the title and from a run's postcard; works by keyboard, gamepad and touch
// through MenuNav like every screen. Buying goes through ui/stamps.ts, so the save keeps what was bought and the
// next run starts with it.
import type { SaveStore } from '../game/save.ts';
import { STAMPS } from '../sim/rules/post.ts';
import { ICONS, unlockIcon } from './art.ts';
import { chip } from './board.ts';
import { iconButton } from './hud.ts';
import type { MenuNav, Screen } from './nav.ts';
import { buyUnlock, unlockOffers } from './stamps.ts';
import { nextUnlockHtml, stampBadge } from './summary.ts';

export interface StampBookContext {
  save: SaveStore;
  nav: MenuNav;
  /** The stamp's thump when an unlock is bought; `back` when the stamps don't reach. */
  sound: (s: 'stamp' | 'back') => void;
}

export class StampBook {
  readonly screen: Screen;
  private readonly ctx: StampBookContext;
  private readonly root: HTMLDivElement;
  private readonly body: HTMLDivElement;
  /** The unlock row focused last, found again after a redraw. */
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
    const back = iconButton('btn icon', ICONS.back, 'Back', () => this.close());
    back.dataset.sound = 'back';
    const h = document.createElement('h1');
    h.textContent = 'Stamps';
    head.append(back, h);
    this.body = document.createElement('div');
    this.body.className = 'run-body';
    card.append(head, this.body);
    this.root.append(card);
    this.root.addEventListener('focusin', (e) => {
      const key = (e.target as HTMLElement | null)?.dataset?.key;
      if (key) this.focusKey = key;
    });
    parent.append(this.root);
    this.screen = {
      root: this.root,
      back: () => this.close(),
      initial: () => (this.focusKey ? this.body.querySelector<HTMLElement>(`[data-key="${this.focusKey}"]`) : null) ??
        this.body.querySelector<HTMLElement>('.run-row:not([aria-disabled])') ?? this.body.querySelector<HTMLElement>('.run-row') ?? back,
    };
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  show(): void {
    this.focusKey = '';
    this.justBought = '';
    this.draw();
    this.root.hidden = false;
    this.ctx.nav.open(this.screen);
  }

  close(): void {
    if (this.root.hidden) return;
    this.root.hidden = true;
    this.ctx.nav.close(this.screen);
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
    this.draw();
    this.ctx.nav.focus(this.body.querySelector<HTMLElement>(`[data-key="unlock:${id}"]`));
  }

  private draw(): void {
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
      ? `${ICONS.trophy}<span>Best ${Math.round(r.bestDistance)} m · best haul ${r.bestHaul}¢ · ${r.runs} ${r.runs === 1 ? 'run' : 'runs'} · ${r.finished} to the harbour</span>`
      : `${ICONS.trophy}<span>No runs yet: the first one pays stamps too.</span>`;
    this.body.append(records);
  }
}
