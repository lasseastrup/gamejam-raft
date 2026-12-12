// A landing's boons (docs/GAME-DESIGN.md §7): three to pick one from, kept for the rest of the run. Pressing one is a
// pick the sim makes; once one is picked the others are shut.
import { CHOICE } from '../sim/input.ts';
import type { Offers } from '../sim/post/post.ts';
import { choiceRow, section } from './board.ts';

export function renderBoons(parent: HTMLElement, offers: Offers, choose: (code: number) => void): void {
  if (!offers.boons) return;
  const picked = offers.boonPicked;
  const box = section(parent, 'A boon', picked ? 'Kept for the rest of the run.' : 'Pick one of three, kept for the rest of the run.');
  offers.boons.forEach((b, i) => {
    const row = choiceRow(`boon:${i}`, b.name, b.line, picked === b.id ? '<em>yours</em>' : '', () => choose(CHOICE.BOON + i));
    if (picked !== null) {
      row.disabled = picked !== b.id;
      row.classList.add(picked === b.id ? 'chosen' : 'off');
    }
    box.append(row);
  });
}
