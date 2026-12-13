// The run's summary on the end card (docs/GAME-DESIGN.md §7): what was delivered and what it paid, what failed, the
// river as a strip with where the run ended, the stamps it earned by §7's rules, and the unlocks to spend stamps on
// before going again. It reads the sim's RunSummary and the save; buying goes through ui/stamps.ts.
import type { SaveStore } from '../game/save.ts';
import type { RunSummary } from '../sim/post/stamps.ts';
import { buyUnlock, unlockOffers } from './stamps.ts';

/** The summary block: rebuilt in place when an unlock is bought. `bought` tells the page (a sound, say). */
export function summaryBlock(run: RunSummary, save: SaveStore | null, bought: (id: string) => void = () => {}): HTMLDivElement {
  const box = document.createElement('div');
  box.className = 'run-summary';
  const draw = () => {
    box.replaceChildren();
    box.append(strip(run), deliveries(run), stamps(run, save));
    if (save) box.append(unlocks(save, (id) => {
      if (buyUnlock(save, id)) {
        bought(id);
        draw();
      }
    }));
  };
  draw();
  return box;
}

/** The river from the post office to the harbour: its sections, its docks (gold where something was delivered) and where the run ended. */
function strip(run: RunSummary): HTMLDivElement {
  const el = document.createElement('div');
  el.className = 'run-strip';
  el.setAttribute('aria-label', `Ended ${Math.round(run.distance)} m down a ${Math.round(run.finish)} m run`);
  const len = Math.max(1, run.finish);
  const pc = (s: number) => `${(Math.max(0, Math.min(1, s / len)) * 100).toFixed(2)}%`;
  for (const sec of run.strip.sections) {
    if (sec.s0 >= len) continue;
    const span = document.createElement('span');
    span.className = `run-strip-${sec.kind}`;
    span.style.left = pc(sec.s0);
    span.style.width = `calc(${pc(Math.min(sec.s1, len))} - ${pc(sec.s0)})`;
    el.append(span);
  }
  for (const d of run.strip.docks) {
    const span = document.createElement('span');
    span.className = `run-strip-dock${d.delivered ? ' done' : ''}${d.kind === 'post' ? ' post' : ''}`;
    span.style.left = pc(d.s);
    el.append(span);
  }
  const end = document.createElement('span');
  end.className = 'run-strip-end';
  end.style.left = pc(run.strip.end);
  el.append(end);
  return el;
}

function deliveries(run: RunSummary): HTMLDivElement {
  const el = document.createElement('div');
  el.className = 'run-lines';
  const rows: string[] = [];
  for (const d of run.deliveries) {
    const cond = d.condition < 1 ? ` · ${Math.round(d.condition * 100)} %` : '';
    rows.push(`<tr><td>${d.kind} to ${d.recipient}<small>${d.how === 'basket' ? 'in the basket' : 'on the dock'}${cond}</small></td><td>${d.paid}¢</td></tr>`);
  }
  for (const f of run.failed) rows.push(`<tr class="lost"><td>${f.kind} for ${f.recipient}<small>${f.why}</small></td><td>–</td></tr>`);
  if (!rows.length) rows.push('<tr><td>Nothing delivered</td><td></td></tr>');
  el.innerHTML = `<table>${rows.join('')}</table><p class="run-total">Paid <b>${run.pay}¢</b> · ${run.coins}¢ left · ${run.spent}¢ spent</p>`;
  return el;
}

/** The stamp lines' words for one (sim/post/stamps.ts names them for many). */
const ONE: Record<string, string> = {
  deliveries: 'delivery', 'basket throws': 'basket throw', 'otters given a lift': 'otter given a lift', 'stretches passed': 'stretch passed',
};

function stamps(run: RunSummary, save: SaveStore | null): HTMLDivElement {
  const el = document.createElement('div');
  el.className = 'run-stamps';
  const lines = run.stamps.lines.filter((l) => l.stamps > 0)
    .map((l) => `<li>${l.what === 'reached the harbour' ? 'Reached the harbour' : `${l.count} ${l.count === 1 ? (ONE[l.what] ?? l.what) : l.what}`} <b>+${l.stamps}</b></li>`).join('');
  const now = save ? ` · ${save.data.stamps} to spend` : '';
  el.innerHTML = `<h2>Stamps <b>+${run.stamps.total}</b><small>${now}</small></h2>${lines ? `<ul>${lines}</ul>` : ''}`;
  return el;
}

function unlocks(save: SaveStore, buy: (id: string) => void): HTMLDivElement {
  const el = document.createElement('div');
  el.className = 'run-unlocks';
  const h = document.createElement('h2');
  h.textContent = 'Unlocks';
  el.append(h);
  for (const u of unlockOffers(save.data)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'run-row';
    b.dataset.key = `unlock:${u.id}`;
    b.innerHTML = `<span class="run-row-main"><b>${u.name}</b><small>${u.line}</small></span>` +
      `<span class="run-row-right">${u.owned ? '<em>owned</em>' : `<span class="run-pay">${u.cost} stamps</span>`}</span>`;
    if (u.owned) b.classList.add('chosen');
    if (!u.affordable) {
      b.disabled = true;
      if (!u.owned) b.classList.add('off');
    }
    b.addEventListener('click', () => buy(u.id));
    el.append(b);
  }
  return el;
}
