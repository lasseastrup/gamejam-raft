// What came of a pick on a run's board (docs/ARCHITECTURE.md §7), as the page tells the player: the sound for a pick
// that went through, or a line saying why the sim refused it. It is read from the tick that carried the pick: the
// sim's events of that tick, checked against the snapshot it left, so the coin rings only for a purchase made. The
// board (screens.ts) plays it; what is allowed stays the sim's to say.
import type { SimEvent } from '../sim/core/events.ts';
import { CHOICE } from '../sim/input.ts';
import type { Offers, PostSnapshot } from '../sim/post/post.ts';
import { CONTRACTS } from '../sim/rules/post.ts';

/** A pick that went through, with its sound; one the sim refused, with the line saying why; null: nothing to say. */
export type Verdict = { sound: 'select' | 'back' | 'coin' } | { refused: string } | null;

/**
 * What came of pick `code` (a CHOICE code), pressed on a board that offered `pressed`: `post` is the snapshot after the
 * tick that carried it, `said` that tick's events. Pressed twice before the board redrew, the second press finds the
 * first one's work done.
 */
export function verdict(code: number, pressed: Offers, post: PostSnapshot, said: readonly SimEvent[]): Verdict {
  const now = post.offers;
  // The board shut before the pick got there (Done went first): nothing came of it.
  if (!now || now.board !== pressed.board) return null;
  const i = code % CHOICE.SPAN, kind = code - i;
  if (kind === CHOICE.SHOP) {
    const item = now.shop?.[i];
    if (!item) return null;
    // A purchase logs `bought`; the trader's swap (sim/encounters), `traded`.
    const e = said.find((x) => x.type === 'bought' || x.type === 'traded');
    // Seen to have happened: the coin. Sold with no word this tick: an earlier press bought it.
    if (item.sold) return e && !e.refused ? { sound: 'coin' } : null;
    // Refused. The sim says why; had it not, the offer would: the price against the coins, or else the raft's room.
    const why = typeof e?.refused === 'string' ? e.refused : item.price > post.coins ? 'not enough coins' : 'no room';
    return {
      refused: why === 'not enough coins' ? `Not enough coins for the ${item.piece}`
        : why === 'no room' ? `No room on the raft for the ${item.piece}`
        : why === 'gone' ? `The battered ${item.piece} is gone from the raft` : sentence(why),
    };
  }
  if (kind === CHOICE.CONTRACT) {
    const c = now.contracts[i], before = pressed.contracts[i];
    if (!c || !before || c.id !== before.id) return null;
    const e = said.find((x) => x.type === 'contract' && x.id === c.id);
    if (e?.what === 'taken' && c.state === 'taken') return { sound: 'select' };
    if (e?.what === 'returned' && c.state === 'offered') return { sound: 'back' };
    // No word and nothing changed: a taken one pressed at a landing stays taken, as it should.
    if (c.state !== 'offered' || (!e && before.state !== 'offered')) return null;
    // Refused. The sim says why; had it not, the offer would, in the order the sim asks (sim/post/post.ts take()).
    const why = typeof e?.why === 'string' ? e.why
      : now.take > 0 ? 'no room on the deck' : now.board === 'contracts' ? `only ${CONTRACTS.take} from the post office` : 'carrying all it can';
    return { refused: why === 'carrying all it can' ? 'The raft carries all it can' : sentence(why) };
  }
  if (kind === CHOICE.BOON) {
    const b = now.boons?.[i];
    return b && now.boonPicked === b.id && said.some((x) => x.type === 'boon') ? { sound: 'select' } : null;
  }
  return null;
}

/** The sim's reason as a line on the board: 'no room on the deck' reads "No room on the deck". */
function sentence(why: string): string {
  return why.charAt(0).toUpperCase() + why.slice(1);
}
