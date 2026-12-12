// The run's boards over the moving scene (docs/GAME-DESIGN.md §2): the post office's contract board, and at a
// landing's trading post the boon, the shop and new contracts. One screen, opened through MenuNav while the sim has a
// board open and the player is the one picking, so keyboard, gamepad and touch all work it; it shows what the
// snapshot offers and hands back choice codes (sim/input.ts CHOICE) for the page to send in the next InputFrame. The
// sim keeps running meanwhile (the clock runs at a landing); the page holds the bear still (game.ts). Also the ledger
// in the corner: the clock, the coins and what is owed where.
import { CHOICE } from '../sim/input.ts';
import type { Observation } from '../sim/observe.ts';
import type { PostSnapshot } from '../sim/post/post.ts';
import { CLOCK } from '../sim/rules/post.ts';
import { ICONS, kindIcon } from './art.ts';
import { renderContracts } from './board.ts';
import { renderBoons } from './boons.ts';
import type { MenuNav, Screen } from './nav.ts';
import { renderShop } from './shop.ts';

export class RunScreens {
  /** A pick for the sim (a CHOICE code). */
  onChoose: (code: number) => void = () => {};
  readonly screen: Screen;
  private readonly nav: MenuNav;
  private readonly card: HTMLDivElement;
  private readonly ledger: HTMLDivElement;
  /** What is drawn, so the board is rebuilt only when what it offers changes. */
  private drawn = '';
  private ledgerText = '';
  /** The board's clock: it runs while a landing's counter is open, so it is kept up between redraws. */
  private clockChip: HTMLElement | null = null;
  /** The row focused last, found again after a redraw. */
  private focusKey = '';

  constructor(parent: HTMLElement, nav: MenuNav) {
    this.nav = nav;
    const root = document.createElement('div');
    root.className = 'screen dim run-board';
    root.hidden = true;
    this.card = document.createElement('div');
    this.card.className = 'card run-card screen-in';
    root.append(this.card);
    root.addEventListener('focusin', (e) => {
      const key = (e.target as HTMLElement | null)?.dataset?.key;
      if (key) this.focusKey = key;
    });
    this.screen = {
      root,
      // Going back is Done: the board closes (at the post office, the raft is built and launched next). Start and Esc
      // pause instead, as on the river: the clock runs on at a landing's counter.
      back: () => this.onChoose(CHOICE.DONE),
      startPauses: true,
      initial: () => (this.focusKey ? this.card.querySelector<HTMLElement>(`[data-key="${this.focusKey}"]:not(:disabled)`) : null) ??
        this.card.querySelector<HTMLElement>('.run-row:not(:disabled)') ?? this.card.querySelector<HTMLElement>('.btn'),
    };
    this.ledger = document.createElement('div');
    this.ledger.className = 'run-ledger';
    this.ledger.setAttribute('aria-live', 'off');
    parent.append(this.ledger, root);
  }

  /** Each frame. `picking`: the player picks (not a bot or a replay, and no other menu is up). */
  update(post: PostSnapshot, obs: Observation, picking: boolean): void {
    this.updateLedger(post, obs);
    const offers = picking && post.board ? post.offers : null;
    const key = offers ? JSON.stringify([offers, post.coins]) : '';
    if (key === this.drawn) return;
    const wasOpen = this.drawn !== '';
    this.drawn = key;
    if (!offers) {
      this.screen.root.hidden = true;
      this.nav.close(this.screen);
      this.focusKey = '';
      return;
    }
    this.card.replaceChildren();
    // A head with what the board is, the clock and the coins; a body that scrolls on its own; Done always in reach.
    const landing = offers.board === 'landing';
    this.card.classList.toggle('wide', landing);
    const head = document.createElement('div');
    head.className = 'run-head';
    head.innerHTML = `<span class="run-head-icon">${landing ? ICONS.shop : ICONS.office}</span>` +
      `<div><h1>${landing ? 'The trading post' : 'The post office'}</h1><p class="run-sub">` +
      `<span class="run-chip">${ICONS.clock}<span class="run-chip-clock">${clockText(post.hour)}</span></span>` +
      `<span class="run-chip coins">${ICONS.coin}${post.coins}</span></p></div>`;
    this.clockChip = head.querySelector('.run-chip-clock');
    const body = document.createElement('div');
    body.className = 'run-body';
    const choose = (code: number) => this.onChoose(code);
    if (landing) {
      // Two columns where there is room (style.css): what to buy and pick, then what to carry.
      body.classList.add('cols');
      const buy = document.createElement('div'), carry = document.createElement('div');
      buy.className = carry.className = 'run-col';
      renderBoons(buy, offers, choose);
      renderShop(buy, offers, post.coins, choose);
      renderContracts(carry, offers, obs.post.docks, obs.raft.s, choose);
      body.append(buy, carry);
    } else {
      renderContracts(body, offers, obs.post.docks, obs.raft.s, choose);
    }
    const foot = document.createElement('div');
    foot.className = 'run-foot';
    this.card.append(head, body, foot);
    const done = document.createElement('button');
    done.type = 'button';
    done.className = 'btn primary run-done';
    done.dataset.key = 'done';
    done.dataset.sound = 'start';
    done.innerHTML = `<span>${offers.board === 'contracts' ? 'Done: to the raft' : 'Done: back on the river'}</span>`;
    done.addEventListener('click', () => this.onChoose(CHOICE.DONE));
    foot.append(done);
    this.screen.root.hidden = false;
    if (!wasOpen) this.nav.open(this.screen);
    else this.nav.refresh();
  }

  private updateLedger(post: PostSnapshot, obs: Observation): void {
    const clock = clockText(post.hour);
    if (this.clockChip && this.clockChip.textContent !== clock) this.clockChip.textContent = clock;
    const owed = post.contracts.filter((c) => c.state === 'taken');
    const lines = owed.slice(0, 5).map((c) => {
      const dock = obs.post.docks[c.dock];
      const ahead = dock ? Math.round(dock.s - obs.raft.s) : 0;
      return `<li${ahead > 0 ? '' : ' class="passed"'}>${kindIcon(c.kind)}<span class="who">${c.recipient}</span><small>${ahead > 0 ? `${ahead} m` : 'passed'}</small></li>`;
    });
    const late = post.hour >= CLOCK.dark ? ' dark' : post.hour >= CLOCK.dusk ? ' dusk' : '';
    // Where there is no room for the list (a phone), one line instead: how many to deliver and how far the next one is.
    const ahead = owed.map((c) => (obs.post.docks[c.dock]?.s ?? 0) - obs.raft.s).filter((d) => d > 0);
    const short = owed.length
      ? `<span class="run-ledger-next">${ICONS.parcel}${owed.length} to deliver${ahead.length ? ` · ${Math.round(Math.min(...ahead))} m` : ''}</span>` : '';
    const text = `<div class="run-ledger-top"><span class="run-clock${late}">${ICONS.clock}${clock}</span><span class="run-coins">${ICONS.coin}${post.coins}</span>` +
      `${post.moored >= 0 ? '<span class="run-tied">tied up</span>' : ''}${short}</div>${lines.length ? `<ul>${lines.join('')}</ul>` : ''}`;
    if (text !== this.ledgerText) this.ledger.innerHTML = this.ledgerText = text;
  }
}

/** The run's clock as a watch shows it (hours past midnight wrap). */
function clockText(hour: number): string {
  const h = Math.floor(hour), m = Math.floor((hour - h) * 60);
  return `${String(h % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
