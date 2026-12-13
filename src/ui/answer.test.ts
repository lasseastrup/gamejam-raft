import { describe, expect, it } from 'vitest';
import { createBot } from '../sim/bots/index.ts';
import { ticksFor } from '../sim/core/time.ts';
import { BTN, CHOICE, NEUTRAL } from '../sim/input.ts';
import type { Contract } from '../sim/post/contracts.ts';
import type { Offers, PostSnapshot } from '../sim/post/post.ts';
import { CONTRACTS } from '../sim/rules/post.ts';
import { Sim } from '../sim/sim.ts';
import { verdict } from './answer.ts';

/** Presses `code` on the board as it was (`pressed`, or as it stands), and steps the tick that carries the pick. */
function press(sim: Sim, code: number, pressed: Offers | null = sim.snapshot().post.offers) {
  if (!pressed) throw new Error('no board open');
  const from = sim.events.all.length;
  sim.step({ ...NEUTRAL, choice: code });
  return verdict(code, pressed, sim.snapshot().post, sim.events.all.slice(from));
}

describe('what came of a pick on a board (ui/answer.ts)', () => {
  it('at the trader\'s raft: the coin for the swap once, and none for a second press', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'trader' });
    sim.step({ ...NEUTRAL, buttons: BTN.USE });
    sim.step(NEUTRAL);
    expect(sim.snapshot().post.board).toBe('trader');
    const pressed = sim.snapshot().post.offers!;
    expect(pressed.shop![0].swap).toBeDefined();
    expect(press(sim, CHOICE.SHOP + 0, pressed)).toEqual({ sound: 'coin' });
    expect(press(sim, CHOICE.SHOP + 0, pressed)).toBeNull();
    sim.dispose();
  });

  it('at the post office: a click for one taken, back for one put back, and the sim\'s reason for a refusal', async () => {
    const sim = await Sim.create({ seed: 3 });
    expect(sim.snapshot().post.board).toBe('contracts');
    expect(press(sim, CHOICE.CONTRACT + 0)).toEqual({ sound: 'select' });
    expect(press(sim, CHOICE.CONTRACT + 0)).toEqual({ sound: 'back' });
    for (const k of [0, 1, 2]) expect(press(sim, CHOICE.CONTRACT + k)).toEqual({ sound: 'select' });
    expect(press(sim, CHOICE.CONTRACT + 3)).toEqual({ refused: `Only ${CONTRACTS.take} from the post office` });
    // Pressed twice before the board redrew: the second press finds the first taken, and puts it back.
    const stale = sim.snapshot().post.offers!;
    expect(press(sim, CHOICE.CONTRACT + 2, stale)).toEqual({ sound: 'back' });
    expect(press(sim, CHOICE.CONTRACT + 2, stale)).toEqual({ sound: 'select' });
    // Done went first: a pick behind it finds the board shut, and comes to nothing.
    const open = sim.snapshot().post.offers!;
    sim.step({ ...NEUTRAL, choice: CHOICE.DONE });
    expect(press(sim, CHOICE.CONTRACT + 4, open)).toBeNull();
    sim.dispose();
  });

  it('at a landing: the coin only for a purchase the snapshot shows, one boon, and a taken contract says nothing', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'landing' });
    const bot = createBot('courier', 1);
    // The courier ties up at the trading post; from the moment its counter opens, the picks are the test's.
    for (let i = 0; i < ticksFor(150) && sim.snapshot().post.board !== 'landing'; i++) sim.step(bot.next(sim.observe()));
    expect(sim.snapshot().post.board).toBe('landing');
    const shop = sim.snapshot().post.offers!.shop!;
    let coins = 0;
    for (let i = 0; i < shop.length; i++) {
      const pressed = sim.snapshot().post.offers!;
      const v = press(sim, CHOICE.SHOP + i, pressed);
      const sold = sim.snapshot().post.offers!.shop![i].sold;
      expect(v).toEqual(sold ? { sound: 'coin' } : { refused: expect.any(String) });
      if (sold) {
        coins++;
        // Pressed again before the board redrew: bought already, so no second coin.
        expect(press(sim, CHOICE.SHOP + i, pressed)).toBeNull();
      }
    }
    expect(coins).toBeGreaterThan(0);
    expect(press(sim, CHOICE.BOON + 0)).toEqual({ sound: 'select' });
    expect(press(sim, CHOICE.BOON + 1)).toBeNull();
    const taken = press(sim, CHOICE.CONTRACT + 0);
    if (taken && 'sound' in taken) expect(press(sim, CHOICE.CONTRACT + 0)).toBeNull();
    else expect(taken).toEqual({ refused: expect.any(String) });
    sim.dispose();
  });

  it('reads the sim\'s reasons as lines, and finds one in the offer when the sim gives none', () => {
    const contract = (state: Contract['state']) => ({ id: 7, kind: 'parcel', state } as unknown as Contract);
    const landing = (take: number, coins: number): { offers: Offers; post: PostSnapshot } => {
      const offers: Offers = {
        board: 'landing', contracts: [contract('offered')], take, boons: null, boonPicked: null, race: null,
        shop: [{ piece: 'log', price: 8, sold: false }, { piece: 'barrel', price: 30, sold: false }],
      };
      return { offers, post: { offers, coins } as unknown as PostSnapshot };
    };
    const { offers, post } = landing(2, 23);
    const tooDear = { tick: 0, type: 'bought', piece: 'barrel', refused: 'not enough coins' };
    expect(verdict(CHOICE.SHOP + 1, offers, post, [tooDear])).toEqual({ refused: 'Not enough coins for the barrel' });
    expect(verdict(CHOICE.SHOP + 1, offers, post, [])).toEqual({ refused: 'Not enough coins for the barrel' });
    expect(verdict(CHOICE.SHOP + 0, offers, post, [{ tick: 0, type: 'bought', piece: 'log', refused: 'no room' }]))
      .toEqual({ refused: 'No room on the raft for the log' });
    expect(verdict(CHOICE.SHOP + 0, offers, post, [])).toEqual({ refused: 'No room on the raft for the log' });
    const noRoom = { tick: 0, type: 'contract', what: 'refused', id: 7, why: 'no room on the deck' };
    expect(verdict(CHOICE.CONTRACT + 0, offers, post, [noRoom])).toEqual({ refused: 'No room on the deck' });
    expect(verdict(CHOICE.CONTRACT + 0, offers, post, [])).toEqual({ refused: 'No room on the deck' });
    const full = landing(0, 23);
    expect(verdict(CHOICE.CONTRACT + 0, full.offers, full.post, [])).toEqual({ refused: 'The raft carries all it can' });
  });
});
