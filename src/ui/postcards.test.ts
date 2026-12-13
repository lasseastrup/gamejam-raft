import { describe, expect, it } from 'vitest';
import { migrate, SaveStore } from '../game/save.ts';
import { postcardsFor } from '../sim/post/stamps.ts';
import { RECIPIENTS } from '../sim/rules/post.ts';
import { MOTIFS } from './art.ts';
import { bankPostcards, collection, postcardCount } from './postcards.ts';
import { STORIES, storyOf } from './stories.ts';

const sentences = (text: string) => (text.match(/[.!?]["')]*(\s|$)/g) ?? []).length;

describe('the recipients\' stories', () => {
  it('tell one story for each recipient a contract can name, in their order', () => {
    expect(STORIES.map((s) => s.recipient)).toEqual([...RECIPIENTS]);
    for (const name of RECIPIENTS) expect(storyOf(name)?.recipient).toBe(name);
    expect(storyOf('Nobody at all')).toBeUndefined();
  });

  it('run to three to five cards each, of two or three short sentences, signed', () => {
    let cards = 0;
    const texts = new Set<string>();
    for (const s of STORIES) {
      expect(s.cards.length).toBeGreaterThanOrEqual(3);
      expect(s.cards.length).toBeLessThanOrEqual(5);
      expect(s.home.length).toBeGreaterThan(0);
      expect(s.about.length).toBeGreaterThan(0);
      expect(Object.keys(MOTIFS)).toContain(s.stamp.motif);
      expect(s.stamp.colour).toMatch(/^#[0-9a-f]{6}$/);
      for (const c of s.cards) {
        expect(sentences(c.text)).toBeGreaterThanOrEqual(2);
        expect(sentences(c.text)).toBeLessThanOrEqual(3);
        // Short enough to read at a glance on a phone's end card.
        expect(c.text.length).toBeLessThanOrEqual(200);
        expect(c.from.length).toBeGreaterThan(0);
        expect(c.from.length).toBeLessThanOrEqual(40);
        texts.add(c.text);
        cards++;
      }
    }
    // About sixty in all, and no card twice.
    expect(cards).toBeGreaterThanOrEqual(50);
    expect(cards).toBeLessThanOrEqual(80);
    expect(texts.size).toBe(cards);
  });
});

describe('banking postcards', () => {
  it('moves each named bear\'s story on by a card, in the order the run brought them', () => {
    const save = new SaveStore(null);
    expect(bankPostcards(save, { postcards: ['Granny Bramble', 'Old Burdock'] })).toEqual([
      { recipient: 'Granny Bramble', index: 0 },
      { recipient: 'Old Burdock', index: 0 },
    ]);
    expect(bankPostcards(save, { postcards: ['Granny Bramble'] })).toEqual([{ recipient: 'Granny Bramble', index: 1 }]);
    expect(save.data.postcards).toEqual({ 'Granny Bramble': 2, 'Old Burdock': 1 });
    // A run that earned none changes nothing.
    expect(bankPostcards(save, { postcards: [] })).toEqual([]);
    expect(save.data.postcards).toEqual({ 'Granny Bramble': 2, 'Old Burdock': 1 });
  });

  it('stops when a story is told, and passes over a name with no story', () => {
    const save = new SaveStore(null);
    const sage = storyOf('Cousin Sage')!;
    for (let i = 0; i < sage.cards.length; i++) expect(bankPostcards(save, { postcards: ['Cousin Sage'] })).toHaveLength(1);
    expect(bankPostcards(save, { postcards: ['Cousin Sage', 'Nobody at all', 'Mr Fennel'] })).toEqual([{ recipient: 'Mr Fennel', index: 0 }]);
    expect(save.data.postcards['Cousin Sage']).toBe(sage.cards.length);
    expect(save.data.postcards['Nobody at all']).toBeUndefined();
  });

  it('takes two cards from one bear in a run if the rule ever allows it', () => {
    const save = new SaveStore(null);
    expect(bankPostcards(save, { postcards: ['Mrs Heather', 'Mrs Heather'] }).map((c) => c.index)).toEqual([0, 1]);
  });

  it('follows the sim\'s rule: whole deliveries, one card a bear a run', () => {
    const save = new SaveStore(null);
    const delivery = (recipient: string, condition: number) => ({ contract: 0, kind: 'parcel', recipient, how: 'dock' as const, condition, paid: 10, s: 0 });
    const run = { deliveries: [delivery('Doctor Willow', 1), delivery('Doctor Willow', 1), delivery('Uncle Nettle', 0.5)] };
    expect(bankPostcards(save, { postcards: postcardsFor(run) })).toEqual([{ recipient: 'Doctor Willow', index: 0 }]);
  });

  it('keeps a save\'s cards for a story longer than this build tells, and counts only what it tells', () => {
    // An older build, or a hand-edited save, may say more cards came than the story has: the count stops at its end.
    const data = migrate({ version: 2, postcards: { 'Widow Thistle': 9, 'Granny Bramble': 2, 'Somebody new': 3 } });
    const widow = collection(data).find((p) => p.story.recipient === 'Widow Thistle')!;
    expect(widow.have).toBe(widow.story.cards.length);
    expect(widow.left).toBe(0);
    const all = STORIES.reduce((n, s) => n + s.cards.length, 0);
    expect(postcardCount(data)).toEqual({ have: widow.story.cards.length + 2, all, bears: 2 });
  });
});
