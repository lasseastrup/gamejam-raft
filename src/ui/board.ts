// The contracts on a board (docs/GAME-DESIGN.md §6): at the post office the five on offer, of which the bear takes
// three (and may put one back before the launch); at a landing the three new ones. Each row says what it is, who it
// is for, how far down the river, and what it pays; pressing it is a pick the sim makes (sim/input.ts CHOICE).
import { CHOICE } from '../sim/input.ts';
import type { Contract } from '../sim/post/contracts.ts';
import type { DockView, Offers } from '../sim/post/post.ts';
import { DELIVERY } from '../sim/rules/post.ts';
import { ICONS, kindIcon } from './art.ts';

const KIND_NAMES: Record<string, string> = { letters: 'Letters', parcel: 'Parcel', fragile: 'Fragile' };
const KIND_NOTES: Record<string, string> = {
  letters: 'ruined if wet',
  parcel: 'floats if dropped',
  fragile: 'breaks on a hard knock',
};

/** One pickable row: a button with a key, so the focus finds it again after the board redraws. `icon`: an SVG. */
export function choiceRow(key: string, main: string, sub: string, right: string, onPick: () => void, icon = ''): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'run-row';
  b.dataset.key = key;
  b.innerHTML = `${icon ? `<span class="run-row-icon">${icon}</span>` : ''}` +
    `<span class="run-row-main"><b>${main}</b><small>${sub}</small></span><span class="run-row-right">${right}</span>`;
  b.addEventListener('click', onPick);
  return b;
}

/** A row's state as a small chip ('taken', 'bought'...), with a tick (only the tick on a phone, style.css). */
export function chip(text: string): string {
  return `<em title="${text}">${ICONS.check}<span>${text}</span></em>`;
}

export function section(parent: HTMLElement, title: string, note: string, icon = ''): HTMLDivElement {
  const box = document.createElement('div');
  box.className = 'run-section';
  const h = document.createElement('h2');
  h.innerHTML = icon;
  h.append(title);
  box.append(h);
  if (note) {
    const p = document.createElement('p');
    p.className = 'run-note';
    p.textContent = note;
    box.append(p);
  }
  parent.append(box);
  return box;
}

/** The board's contracts, from the raft at `raftS` m along the river. */
export function renderContracts(parent: HTMLElement, offers: Offers, docks: readonly DockView[], raftS: number, choose: (code: number) => void): void {
  const office = offers.board === 'contracts';
  const taken = offers.contracts.filter((c) => c.state === 'taken').length;
  const note = offers.take > 0
    ? `Take ${offers.take} more.${office && taken ? ' Press one taken to put it back.' : ''} A throw into the basket pays ×${DELIVERY.basket}.`
    : office && taken ? 'That is all the raft takes from here. Press one taken to put it back.' : 'The raft carries all it can.';
  const box = section(parent, office ? 'Contracts' : 'New contracts', note, ICONS.board);
  offers.contracts.forEach((c: Contract, i: number) => {
    const dock = docks[c.dock];
    const far = dock ? Math.max(0, Math.round(dock.s - raftS)) : 0;
    const where = dock?.kind === 'harbour' ? 'at the harbour' : `${far} m down, ${dock && dock.side < 0 ? 'left' : 'right'} bank`;
    const state = c.state === 'taken' ? chip('taken') : c.state === 'offered' ? '' : chip(c.state);
    const row = choiceRow(`contract:${i}`, `${KIND_NAMES[c.kind] ?? c.kind} for ${c.recipient}`, `${where} · ${KIND_NOTES[c.kind] ?? ''}`,
      `${state}<span class="run-pay">${c.pay}¢</span>`, () => choose(CHOICE.CONTRACT + i), kindIcon(c.kind));
    // The board sounds what came of a press once the sim has had it (screens.ts answer()): a click for one taken, back
    // for one put back, a no for a refusal. At the post office pressing a taken one puts it back; at a landing it stays
    // (and the press says nothing).
    row.dataset.sound = 'none';
    if (c.state === 'taken') row.classList.add('chosen');
    const pickable = c.state === 'offered' ? offers.take > 0 : office && c.state === 'taken';
    if (!pickable) row.classList.add('off');
    // One the raft can't take now stays pressable, faded, so the sim can say why; a delivered or failed one can't be.
    if (c.state === 'offered' && !pickable) row.setAttribute('aria-disabled', 'true');
    else if (c.state !== 'offered' && c.state !== 'taken') row.disabled = true;
    box.append(row);
  });
}
