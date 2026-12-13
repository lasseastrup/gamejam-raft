// The run's boards over the moving scene (docs/GAME-DESIGN.md §2): the post office's contract board, and at a
// landing's trading post the boon, the shop and new contracts. One screen, opened through MenuNav while the sim has a
// board open and the player is the one picking, so keyboard, gamepad and touch all work it; it shows what the
// snapshot offers and hands back choice codes (sim/input.ts CHOICE) for the page to send in the next InputFrame. The
// sim keeps running meanwhile (the clock runs at a landing); the page holds the bear still (game.ts). A press is
// answered once the sim has had it (answer()): its sound says what came of it, and a pick the sim refused shakes its
// row and says why on the board. A landing's counter also gives the next stretch's forecast (ui/weather.ts). Also
// the ledger in the corner: the clock, the coins, the run's stamps and what is owed where (its coins and stamp count
// as the page's rewards land in them: src/ui/rewards.ts).
import type { EventLog } from '../sim/core/events.ts';
import { CHOICE } from '../sim/input.ts';
import type { Observation } from '../sim/observe.ts';
import type { Offers, PostSnapshot } from '../sim/post/post.ts';
import { CLOCK } from '../sim/rules/post.ts';
import { verdict } from './answer.ts';
import { ICONS, kindIcon } from './art.ts';
import { renderContracts } from './board.ts';
import { renderBoons } from './boons.ts';
import { iconButton } from './hud.ts';
import type { MenuNav, NavSound, Screen } from './nav.ts';
import { underWay } from './packages.ts';
import { renderShop } from './shop.ts';
import { stampBadge } from './summary.ts';
import { forecastText } from './weather.ts';

/** How long the board says why a pick was refused (ms). */
const SAY_MS = 3500;

/** A press on a row, waiting for the sim to have it: its code, and what the board offered when it was pressed. */
interface Waiting {
  code: number;
  offers: Offers;
}

export class RunScreens {
  /** A pick for the sim (a CHOICE code). */
  onChoose: (code: number) => void = () => {};
  /** The sound for what came of a press: the coin for a purchase, a click, back, or back for a no. */
  onSound: (sound: NavSound) => void = () => {};
  readonly screen: Screen;
  private readonly nav: MenuNav;
  private readonly card: HTMLDivElement;
  private readonly ledger: HTMLDivElement;
  /** The ledger's parts, each changed only when what it shows does (the coins and the stamp keep their animations). */
  private readonly ledgerClock: HTMLSpanElement;
  private readonly ledgerCoins: HTMLSpanElement;
  private readonly ledgerStamp: HTMLSpanElement;
  private readonly ledgerRest: HTMLSpanElement;
  private readonly ledgerList: HTMLUListElement;
  /** Coins on their way to the ledger and not counted in it yet, and the stamps it shows (src/ui/rewards.ts). */
  coinsAway = 0;
  stamps = 0;
  /** Why the last pick was refused, over the foot for a few seconds; kept across redraws. */
  private readonly sayLine: HTMLDivElement;
  private sayUntil = 0;
  /** What is drawn, so the board is rebuilt only when what it offers changes. */
  private drawn = '';
  private ledgerText = '';
  /** The board's clock: it runs while a landing's counter is open, so it is kept up between redraws. */
  private clockChip: HTMLElement | null = null;
  /** The row focused last, found again after a redraw. */
  private focusKey = '';
  /** What the board shows now, for the presses made on it. */
  private shown: Offers | null = null;
  /** Presses sent and not yet had by the sim, in the order they go (one a tick: game.ts). */
  private readonly waiting: Waiting[] = [];
  /** The run's events, and how far answer() has read them. */
  private log: EventLog | null = null;
  private heard = 0;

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
    this.sayLine = document.createElement('div');
    this.sayLine.className = 'run-say';
    this.sayLine.setAttribute('role', 'status');
    this.sayLine.hidden = true;
    this.screen = {
      root,
      // Going back is Done: the board closes (at the post office, the raft is built and launched next). Start and Esc
      // pause instead, as on the river: the clock runs on at a landing's counter. So does the head's pause button.
      back: () => this.onChoose(CHOICE.DONE),
      startPauses: true,
      initial: () => (this.focusKey ? this.card.querySelector<HTMLElement>(`[data-key="${this.focusKey}"]:not(:disabled)`) : null) ??
        this.card.querySelector<HTMLElement>('.run-row:not(:disabled):not([aria-disabled])') ?? this.card.querySelector<HTMLElement>('.run-done'),
    };
    this.ledger = document.createElement('div');
    this.ledger.className = 'run-ledger';
    this.ledger.setAttribute('aria-live', 'off');
    const top = document.createElement('div');
    top.className = 'run-ledger-top';
    this.ledgerClock = document.createElement('span');
    this.ledgerCoins = document.createElement('span');
    this.ledgerCoins.className = 'run-coins';
    this.ledgerStamp = document.createElement('span');
    this.ledgerStamp.className = 'run-stamp';
    this.ledgerStamp.hidden = true;
    this.ledgerRest = document.createElement('span');
    this.ledgerRest.className = 'run-ledger-rest';
    top.append(this.ledgerClock, this.ledgerCoins, this.ledgerStamp, this.ledgerRest);
    this.ledgerList = document.createElement('ul');
    this.ledgerList.hidden = true;
    this.ledger.append(top, this.ledgerList);
    parent.append(this.ledger, root);
  }

  /** Each frame. `picking`: the player picks (not a bot or a replay, and no other menu is up). */
  update(post: PostSnapshot, obs: Observation, picking: boolean): void {
    this.updateLedger(post, obs);
    if (this.sayUntil && performance.now() >= this.sayUntil) this.hush();
    const offers = picking && post.board ? post.offers : null;
    // A landing's forecast for the next stretch: the plan's, so it changes only as the dusk storm comes due.
    const ahead = offers?.board === 'landing' ? forecastText(obs.weather?.ahead ?? null) : null;
    const key = offers ? JSON.stringify([offers, post.coins, ahead]) : '';
    if (key === this.drawn) return;
    const wasOpen = this.drawn !== '';
    this.drawn = key;
    if (!offers) {
      this.screen.root.hidden = true;
      this.nav.close(this.screen);
      this.focusKey = '';
      this.shown = null;
      this.waiting.length = 0;
      this.hush();
      return;
    }
    this.shown = offers;
    this.card.replaceChildren();
    // A head with what the board is, the clock and the coins, and a pause a finger can reach; a body that scrolls on
    // its own; Done always in reach.
    const landing = offers.board === 'landing';
    // The trader's raft (sim/encounters): a swap and a few pieces, nothing else.
    const trader = offers.board === 'trader';
    this.card.classList.toggle('wide', landing);
    const head = document.createElement('div');
    head.className = 'run-head';
    head.innerHTML = `<span class="run-head-icon">${landing || trader ? ICONS.shop : ICONS.office}</span>` +
      `<div><h1>${landing ? 'The trading post' : trader ? "The trader's raft" : 'The post office'}</h1><p class="run-sub">` +
      `<span class="run-chip">${ICONS.clock}<span class="run-chip-clock">${clockText(post.hour)}</span></span>` +
      `<span class="run-chip coins">${ICONS.coin}${post.coins}</span></p></div>`;
    // The HUD's pause button is under the screen: this one pauses the same way Start and Esc do here (the pause card
    // opens over the board, Resume comes back to it). The keys and the pad have Esc and Start, so the focus skips it.
    const pause = iconButton('btn icon run-pause', ICONS.pause, 'Pause', () => this.nav.pause());
    pause.tabIndex = -1;
    head.append(pause);
    this.clockChip = head.querySelector('.run-chip-clock');
    const body = document.createElement('div');
    body.className = 'run-body';
    const choose = (code: number) => this.press(code);
    if (landing) {
      // Two columns where there is room (style.css): what to buy and pick, then what to carry.
      body.classList.add('cols');
      const buy = document.createElement('div'), carry = document.createElement('div');
      buy.className = carry.className = 'run-col';
      renderBoons(buy, offers, choose);
      renderShop(buy, offers, post.coins, choose);
      renderContracts(carry, offers, obs.post.docks, obs.raft.s, choose);
      body.append(buy, carry);
    } else if (trader) {
      renderShop(body, offers, post.coins, choose);
    } else {
      renderContracts(body, offers, obs.post.docks, obs.raft.s, choose);
    }
    const foot = document.createElement('div');
    foot.className = 'run-foot';
    this.card.append(head);
    // Under the head, the card's whole width: on a phone the title's column is too narrow for it.
    if (ahead) {
      const forecast = document.createElement('p');
      forecast.className = 'run-forecast';
      forecast.innerHTML = `${ICONS.cloud}<span><b>Next stretch:</b> ${ahead}</span>`;
      this.card.append(forecast);
    }
    this.card.append(body, foot);
    const done = document.createElement('button');
    done.type = 'button';
    done.className = 'btn primary run-done';
    done.dataset.key = 'done';
    done.dataset.sound = 'start';
    done.innerHTML = `<span>${offers.board === 'contracts' ? 'Done: to the raft' : 'Done: back on the river'}</span>`;
    done.addEventListener('click', () => this.onChoose(CHOICE.DONE));
    foot.append(this.sayLine, done);
    this.screen.root.hidden = false;
    if (!wasOpen) this.nav.open(this.screen);
    else this.nav.refresh();
  }

  /**
   * After every tick of the run (the app, through Game.onTick): the pick that tick sent (Game.sentChoice), the
   * snapshot it left and the sim's events. A press waiting on that pick hears what came of it: the coin once the
   * snapshot shows the thing bought, a click for a contract taken or a boon picked, back for one put back, and for a
   * pick the sim refused a no, a shake and the sim's reason on the board.
   */
  answer(sent: number, post: PostSnapshot, log: EventLog): void {
    if (log !== this.log) {
      // A new run. (Presses on the last run's board went when it closed, as the page built this one.)
      this.log = log;
      this.heard = 0;
    }
    const from = this.heard;
    this.heard = log.all.length;
    if (sent === CHOICE.NONE || sent === CHOICE.DONE) return;
    const at = this.waiting.findIndex((w) => w.code === sent);
    if (at < 0) return;
    // Picks go in the order they were pressed, so any waiting ahead of this one went without a word.
    const w = this.waiting.splice(0, at + 1)[at];
    const v = verdict(w.code, w.offers, post, log.all.slice(from));
    if (v && 'sound' in v) this.through(v.sound);
    else if (v) this.refuse(w.code, v.refused);
  }

  /** A press on a row: the pick goes to the sim, and the board waits to hear what came of it. */
  private press(code: number): void {
    if (this.shown) this.waiting.push({ code, offers: this.shown });
    this.onChoose(code);
  }

  /** A pick that went through: its sound, and the last no comes down. */
  private through(sound: NavSound): void {
    this.onSound(sound);
    this.hush();
  }

  /** A pick the sim refused: the no, its row shakes, and the board says why for a few seconds. */
  private refuse(code: number, text: string): void {
    this.onSound('back');
    const row = this.card.querySelector<HTMLElement>(`[data-key="${rowKey(code)}"]`);
    if (row) {
      row.classList.remove('nope');
      void row.offsetWidth;
      row.classList.add('nope');
    }
    this.sayLine.innerHTML = ICONS.alert;
    const span = document.createElement('span');
    span.textContent = text;
    this.sayLine.append(span);
    this.sayLine.hidden = false;
    // In again from the start, so a second no in a row shows too.
    this.sayLine.classList.remove('run-say-in');
    void this.sayLine.offsetWidth;
    this.sayLine.classList.add('run-say-in');
    this.sayUntil = performance.now() + SAY_MS;
  }

  private hush(): void {
    this.sayLine.hidden = true;
    this.sayUntil = 0;
  }

  private updateLedger(post: PostSnapshot, obs: Observation): void {
    const clock = clockText(post.hour);
    if (this.clockChip && this.clockChip.textContent !== clock) this.clockChip.textContent = clock;
    const owed = post.contracts.filter((c) => c.state === 'taken');
    const lines = owed.slice(0, 5).map((c) => {
      const dock = obs.post.docks[c.dock];
      const ahead = dock ? Math.round(dock.s - obs.raft.s) : 0;
      const more = underWay(c, obs.raft.s);
      return `<li${ahead > 0 ? '' : ' class="passed"'}>${kindIcon(c.kind)}<span class="who">${c.recipient}</span><small>${ahead > 0 ? `${ahead} m` : 'passed'}${more ? ` · ${more}` : ''}</small></li>`;
    });
    const late = post.hour >= CLOCK.dark ? ' dark' : post.hour >= CLOCK.dusk ? ' dusk' : '';
    // Where there is no room for the list (a phone), one line instead: how many to deliver and how far the next one is.
    // (A no-break space keeps the metres with their number where the line wraps, as on a phone on its side.)
    const ahead = owed.map((c) => (obs.post.docks[c.dock]?.s ?? 0) - obs.raft.s).filter((d) => d > 0);
    const short = owed.length
      ? `<span class="run-ledger-next">${ICONS.parcel}${owed.length} to deliver${ahead.length ? ` · ${Math.round(Math.min(...ahead))}\u00a0m` : ''}</span>` : '';
    set(this.ledgerClock, `${ICONS.clock}${clock}`, `run-clock${late}`);
    set(this.ledgerCoins, `${ICONS.coin}<b>${Math.max(0, post.coins - this.coinsAway)}</b>`);
    this.ledgerStamp.hidden = this.stamps <= 0;
    set(this.ledgerStamp, stampBadge(String(this.stamps)));
    set(this.ledgerRest, `${post.moored >= 0 ? '<span class="run-tied">tied up</span>' : ''}${short}`);
    const list = lines.join('');
    this.ledgerList.hidden = !list;
    if (list !== this.ledgerText) this.ledgerList.innerHTML = this.ledgerText = list;
  }

  /** The ledger's coin count and its stamp, for the rewards flying to them (src/ui/rewards.ts). */
  get ledgerTargets(): { coins: HTMLElement; stamp: HTMLElement } {
    return { coins: this.ledgerCoins, stamp: this.ledgerStamp };
  }
}

/** The markup each of the ledger's parts was last given. */
const shownHtml = new WeakMap<HTMLElement, string>();

/** Sets an element's markup (and class) only when it changes, so what animates on it is left alone. */
function set(el: HTMLElement, html: string, className?: string): void {
  if (shownHtml.get(el) !== html) {
    el.innerHTML = html;
    shownHtml.set(el, html);
  }
  if (className !== undefined && el.className !== className) el.className = className;
}

/** The row a pick came from (board.ts, shop.ts and boons.ts key their rows so). */
function rowKey(code: number): string {
  const i = code % CHOICE.SPAN, kind = code - i;
  return `${kind === CHOICE.SHOP ? 'shop' : kind === CHOICE.BOON ? 'boon' : 'contract'}:${i}`;
}

/** The run's clock as a watch shows it (hours past midnight wrap). */
function clockText(hour: number): string {
  const h = Math.floor(hour), m = Math.floor((hour - h) * 60);
  return `${String(h % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
