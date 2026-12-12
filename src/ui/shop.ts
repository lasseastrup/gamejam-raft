// A landing's shop (docs/GAME-DESIGN.md §2): its seeded stock of pieces and items at their prices. A piece bought is
// built into the raft where it does most good (sim/post/shop.ts bestSlot); pressing a row is a pick the sim makes.
import { CHOICE } from '../sim/input.ts';
import type { Offers } from '../sim/post/post.ts';
import { ICONS, pieceIcon } from './art.ts';
import { chip, choiceRow, section } from './board.ts';

const PIECE_NOTES: Record<string, string> = {
  log: 'a float cell: more buoyancy, more raft',
  barrel: 'a float cell that floats high',
  deck: 'planks: a better grip for packages',
  net: 'holds two packages fast',
  bumper: 'takes the knocks at an edge',
  lantern: 'light after dark (later)',
};

export function renderShop(parent: HTMLElement, offers: Offers, coins: number, choose: (code: number) => void): void {
  if (!offers.shop) return;
  const box = section(parent, 'Shop', `${coins} coins to spend. What you buy is built into the raft.`, ICONS.coin);
  offers.shop.forEach((item, i) => {
    const name = item.piece[0].toUpperCase() + item.piece.slice(1);
    const row = choiceRow(`shop:${i}`, name, PIECE_NOTES[item.piece] ?? '', item.sold ? chip('bought') : `<span class="run-pay">${item.price}¢</span>`,
      () => choose(CHOICE.SHOP + i), pieceIcon(item.piece));
    // Buying is paying.
    row.dataset.sound = 'coin';
    if (item.sold || item.price > coins) {
      row.classList.add('off');
      row.disabled = true;
    }
    if (item.sold) row.classList.add('chosen');
    box.append(row);
  });
}
