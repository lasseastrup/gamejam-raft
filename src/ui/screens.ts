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
      // Going back is Done: the board closes (at the post office, the raft is built and launched next).
      back: () => this.onChoose(CHOICE.DONE),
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
    const title = document.createElement('h1');
    title.textContent = offers.board === 'contracts' ? 'The post office' : 'The trading post';
    this.card.append(title);
    const choose = (code: number) => this.onChoose(code);
    renderBoons(this.card, offers, choose);
    renderShop(this.card, offers, post.coins, choose);
    renderContracts(this.card, offers, obs.post.docks, obs.raft.s, choose);
    const done = document.createElement('button');
    done.type = 'button';
    done.className = 'btn primary run-done';
    done.dataset.key = 'done';
    done.dataset.sound = 'start';
    done.innerHTML = `<span>${offers.board === 'contracts' ? 'Done: to the raft' : 'Done: back on the river'}</span>`;
    done.addEventListener('click', () => this.onChoose(CHOICE.DONE));
    this.card.append(done);
    this.screen.root.hidden = false;
    if (!wasOpen) this.nav.open(this.screen);
    else this.nav.refresh();
  }

  private updateLedger(post: PostSnapshot, obs: Observation): void {
    const h = Math.floor(post.hour), m = Math.floor((post.hour - h) * 60);
    const clock = `${String(h % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    const owed = post.contracts.filter((c) => c.state === 'taken');
    const lines = owed.slice(0, 5).map((c) => {
      const dock = obs.post.docks[c.dock];
      const ahead = dock ? Math.round(dock.s - obs.raft.s) : 0;
      return `<li>${c.kind} · ${c.recipient}<small>${ahead > 0 ? `${ahead} m` : 'passed'}</small></li>`;
    });
    const late = post.hour >= CLOCK.dark ? ' dark' : post.hour >= CLOCK.dusk ? ' dusk' : '';
    const text = `<div class="run-ledger-top"><span class="run-clock${late}">${clock}</span><span class="run-coins">${post.coins}¢</span>` +
      `${post.moored >= 0 ? '<span class="run-tied">tied up</span>' : ''}</div>${lines.length ? `<ul>${lines.join('')}</ul>` : ''}`;
    if (text !== this.ledgerText) this.ledger.innerHTML = this.ledgerText = text;
  }
}
