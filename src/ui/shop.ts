// A landing's shop (docs/GAME-DESIGN.md §2): its seeded stock of pieces and items at their prices. A piece bought is
// built into the raft where it does most good (sim/post/shop.ts bestSlot); pressing a row is a pick the sim makes.
import { CHOICE } from '../sim/input.ts';
import type { Offers } from '../sim/post/post.ts';
import { ICONS, pieceIcon } from './art.ts';
import { chip, choiceRow, section } from './board.ts';

/** What each piece is for, in a few words (the shop's rows, the build screen's tray). */
export const PIECE_NOTES: Record<string, string> = {
  log: 'a float cell: more buoyancy, more raft',
  barrel: 'a float cell that floats high',
  deck: 'planks: a better grip for packages',
  iron: 'a float cell bound in iron: heavy, and hard to break',
  net: 'holds two packages fast',
  bumper: 'takes the knocks at an edge',
  lantern: 'lights the river after dark',
  mast: 'speed with the wind behind: strike it for low bridges',
  anchor: 'Use it to stop dead in slow water',
};

/** Names that are not just the piece's own, capitalised. */
const PIECE_NAMES: Record<string, string> = { iron: 'Iron-banded log', mast: 'Mast and sail' };

/** A piece's name as the menus show it ("Barrel", "Iron-banded log"). */
export function pieceName(piece: string): string {
  return PIECE_NAMES[piece] ?? piece[0].toUpperCase() + piece.slice(1);
}

export function renderShop(parent: HTMLElement, offers: Offers, coins: number, choose: (code: number) => void): void {
  if (!offers.shop) return;
  const box = section(parent, 'Shop', `${coins} coins to spend. What you buy is built into the raft.`, ICONS.coin);
  offers.shop.forEach((item, i) => {
    // The trader's swap makes the raft's most battered cell a fresh piece of its kind.
    const piece = pieceName(item.piece);
    const name = item.swap ? `Swap for a fresh ${piece.toLowerCase()}` : piece;
    const note = item.swap ? `your most battered ${piece.toLowerCase()}, at ${Math.round(item.swap.hp * 100)} %` : PIECE_NOTES[item.piece] ?? '';
    const row = choiceRow(`shop:${i}`, name, note, item.sold ? chip('bought') : `<span class="run-pay">${item.price}¢</span>`,
      () => choose(CHOICE.SHOP + i), pieceIcon(item.piece));
    // The coin rings once the purchase shows in the snapshot, not on the press: the sim may refuse it (screens.ts answer()).
    row.dataset.sound = 'none';
    if (item.sold) {
      row.classList.add('chosen', 'off');
      row.disabled = true;
    } else if (item.price > coins) {
      // Too dear: faded, but pressable, so the sim can say why.
      row.classList.add('off');
      row.setAttribute('aria-disabled', 'true');
    }
    box.append(row);
  });
}
