// The run's summary on the end card (docs/GAME-DESIGN.md §7): the river as a strip with its docks (ticked where
// something was delivered) and where the run ended, what was delivered and what it paid, what failed, the stamps the
// run earned by §7's rules with the next unlock and its progress bar, and the postcards the run brought. It reads the
// sim's RunSummary and the save; the unlocks are bought, and the postcards kept, in the stamp book (ui/stampbook.ts),
// which the card opens.
import type { SaveStore } from '../game/save.ts';
import type { RunSummary } from '../sim/post/stamps.ts';
import { BEAR, ICONS, kindIcon, MARKS } from './art.ts';
import { type EarnedCard, postcardHtml } from './postcards.ts';
import { unlockOffers } from './stamps.ts';
import { storyOf } from './stories.ts';

export interface SummaryOptions {
  /** The stamp book, from the button under the stamps. */
  openStamps?: () => void;
  /** The cards the run brought, banked on the save (ui/postcards.ts bankPostcards). */
  postcards?: readonly EarnedCard[];
  /** A bear's story in the stamp book, from their card. */
  openStory?: (recipient: string) => void;
}

/**
 * The summary block. On the player's own run (`save` given) it shows the stamps to spend and the next unlock, kept up
 * as the save changes, a button to the stamp book, and each postcard the run brought.
 */
export function summaryBlock(run: RunSummary, save: SaveStore | null, o: SummaryOptions = {}): HTMLDivElement {
  const box = document.createElement('div');
  box.className = 'run-summary';
  const cards = postcards(o.postcards ?? [], o.openStory ?? null);
  if (cards) box.append(cards);
  box.append(strip(run), deliveries(run));
  const tally = document.createElement('div');
  tally.className = 'run-stamps';
  const info = document.createElement('div');
  info.className = 'run-stamps-info';
  tally.append(info);
  const next = document.createElement('div');
  next.className = 'run-next';
  if (save) tally.append(next);
  const openStamps = o.openStamps;
  if (save && openStamps) {
    // Made once, so the focus can come back to it from the stamp book.
    const spend = document.createElement('button');
    spend.type = 'button';
    spend.className = 'btn small run-spend';
    spend.innerHTML = `${ICONS.stamp}<span>Spend stamps</span>`;
    spend.addEventListener('click', () => openStamps());
    tally.append(spend);
  }
  const draw = () => {
    info.innerHTML = stampsHtml(run, save);
    if (save) next.innerHTML = nextUnlockHtml(save);
  };
  draw();
  box.append(tally);
  if (save) {
    const off = save.onChange(() => {
      if (!box.isConnected) off();
      else draw();
    });
  }
  return box;
}

/**
 * The postcards the run brought, each as it came: a button to that bear's story in the stamp book where there is one
 * to open. They drop in after the stamps, one after another, each postmark landing with the stamp's thump (app.ts).
 */
function postcards(earned: readonly EarnedCard[], open: ((recipient: string) => void) | null): HTMLDivElement | null {
  const shown = earned.flatMap((c) => {
    const story = storyOf(c.recipient);
    return story && story.cards[c.index] ? [{ story, index: c.index }] : [];
  });
  if (!shown.length) return null;
  const box = document.createElement('div');
  box.className = 'run-postcards';
  box.innerHTML = `<h2 class="subhead">${ICONS.postcard}${shown.length === 1 ? 'A postcard for you' : `${shown.length} postcards for you`}</h2>`;
  shown.forEach(({ story, index }, i) => {
    const card = document.createElement(open ? 'button' : 'div');
    card.className = 'postcard';
    card.style.setProperty('--i', String(i));
    card.innerHTML = postcardHtml(story, index);
    if (card instanceof HTMLButtonElement && open) {
      card.type = 'button';
      card.title = 'Read the story so far';
      card.addEventListener('click', () => open(story.recipient));
    }
    box.append(card);
  });
  return box;
}

const MARK_OF: Record<string, keyof typeof MARKS> = { dock: 'dock', post: 'landing', harbour: 'harbour' };

/** The river from the post office to the harbour: its sections, its docks (ticked where something was delivered) and where the run ended. */
function strip(run: RunSummary): HTMLDivElement {
  const el = document.createElement('div');
  el.className = 'run-strip';
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', `Ended ${Math.round(run.distance)} m down a ${Math.round(run.finish)} m run`);
  const len = Math.max(1, run.finish);
  const pc = (s: number) => `${(Math.max(0, Math.min(1, s / len)) * 100).toFixed(2)}%`;
  const track = document.createElement('div');
  track.className = 'run-strip-track';
  for (const sec of run.strip.sections) {
    if (sec.s0 >= len) continue;
    const span = document.createElement('span');
    span.className = `run-strip-${sec.kind}`;
    span.style.left = pc(sec.s0);
    span.style.width = `calc(${pc(Math.min(sec.s1, len))} - ${pc(sec.s0)})`;
    track.append(span);
  }
  const travelled = document.createElement('span');
  travelled.className = 'run-strip-travelled';
  travelled.style.width = pc(run.strip.end);
  track.append(travelled);
  el.append(track);
  for (const d of run.strip.docks) {
    if (d.s > len + 1) continue;
    const span = document.createElement('span');
    span.className = `run-strip-dock${d.delivered ? ' done' : ''}`;
    span.style.left = pc(d.s);
    span.innerHTML = MARKS[MARK_OF[d.kind] ?? 'dock'] + (d.delivered ? `<i>${ICONS.check}</i>` : '');
    el.append(span);
  }
  const end = document.createElement('span');
  end.className = 'run-strip-end';
  end.style.left = pc(run.strip.end);
  end.innerHTML = BEAR;
  el.append(end);
  const labels = document.createElement('div');
  labels.className = 'run-strip-labels';
  labels.innerHTML = '<span>Post office</span><span>Harbour</span>';
  el.append(labels);
  return el;
}

const KINDS: Record<string, string> = { letters: 'Letters', parcel: 'A parcel', fragile: 'Something fragile' };

function deliveries(run: RunSummary): HTMLDivElement {
  const el = document.createElement('div');
  el.className = 'run-lines';
  const rows: string[] = [];
  for (const d of run.deliveries) {
    const cond = d.condition < 1 ? ` · ${Math.round(d.condition * 100)} % whole` : '';
    rows.push(`<div class="run-line">${kindIcon(d.kind)}<span class="run-line-main"><b>${KINDS[d.kind] ?? d.kind} to ${d.recipient}</b>` +
      `<small>${d.how === 'basket' ? 'in the basket' : 'on the dock'}${cond}</small></span><span class="run-pay">${d.paid}¢</span></div>`);
  }
  for (const f of run.failed) {
    rows.push(`<div class="run-line lost">${kindIcon(f.kind)}<span class="run-line-main"><b>${KINDS[f.kind] ?? f.kind} for ${f.recipient}</b>` +
      `<small>not delivered</small></span><span class="run-why">${f.why}</span></div>`);
  }
  if (run.undelivered > 0) {
    rows.push(`<div class="run-line lost">${ICONS.parcel}<span class="run-line-main"><b>${run.undelivered} still aboard</b><small>taken, never delivered</small></span></div>`);
  }
  if (!rows.length) rows.push(`<div class="run-line none">${ICONS.letters}<span class="run-line-main"><b>Nothing delivered</b><small>no contracts this run</small></span></div>`);
  el.innerHTML = `${rows.join('')}<p class="run-total">Paid <b>${run.pay}¢</b> · ${run.coins}¢ left · ${run.spent}¢ spent</p>`;
  return el;
}

/** The stamp lines' words for one (sim/post/stamps.ts names them for many). */
const ONE: Record<string, string> = {
  deliveries: 'delivery', 'basket throws': 'basket throw', 'otters given a lift': 'otter given a lift', 'stretches passed': 'stretch passed',
};

function stampsHtml(run: RunSummary, save: SaveStore | null): string {
  const lines = run.stamps.lines.filter((l) => l.stamps > 0)
    .map((l) => `<li>${l.what === 'reached the harbour' ? 'Reached the harbour' : `${l.count} ${l.count === 1 ? (ONE[l.what] ?? l.what) : l.what}`} <b>+${l.stamps}</b></li>`).join('');
  const now = save ? `${save.data.stamps} to spend` : 'stamps count on your own runs';
  return `<div class="run-stamps-head">${stampBadge(`+${run.stamps.total}`)}<span><b>Stamps</b><small>${now}</small></span></div>` +
    (lines ? `<ul>${lines}</ul>` : '');
}

/** A little perforated stamp with a number on it (style.css .stamp-badge). */
export function stampBadge(text: string, big = false): string {
  return `<span class="stamp-badge${big ? ' big' : ''}"><i><span>${text}</span></i></span>`;
}

/** The cheapest unlock not owned yet, and how far the stamps go toward it. */
export function nextUnlockHtml(save: SaveStore): string {
  const next = unlockOffers(save.data).find((u) => !u.owned);
  if (!next) return `<p class="run-next-text">${ICONS.check}Every unlock is yours</p>`;
  const have = Math.min(save.data.stamps, next.cost);
  const share = Math.round((have / next.cost) * 100);
  const words = next.affordable ? `<b>${next.name}</b> is yours for ${next.cost}` : `<b>${next.name}</b> at ${next.cost} · ${next.cost - save.data.stamps} more`;
  return `<p class="run-next-text">Next: ${words}</p><div class="bar${next.affordable ? ' full' : ''}"><i style="width:${share}%"></i></div>`;
}
