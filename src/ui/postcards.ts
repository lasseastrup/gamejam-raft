// Postcards between runs (docs/GAME-DESIGN.md §7). The sim says who wrote back after a run (RunSummary.postcards, by
// the rule POSTCARDS in sim/rules/post.ts); this banks their cards on the save, each the next in that bear's story
// (ui/stories.ts), and draws them: a card as it came, with its stamp and postmark, and the sealed ones still to come.
// The run's summary (ui/summary.ts) shows the new ones; the stamp book (ui/stampbook.ts) keeps the collection.
import type { SaveData, SaveStore } from '../game/save.ts';
import type { RunSummary } from '../sim/post/stamps.ts';
import { MOTIFS, postmarkSvg } from './art.ts';
import { STORIES, type Story, storyOf } from './stories.ts';

/** A card a run brought: whose, and which of their story (from 0). */
export interface EarnedCard {
  recipient: string;
  index: number;
}

/** How far one bear's story has got. */
export interface StoryProgress {
  story: Story;
  /** Cards come so far. */
  have: number;
  /** Cards still to come. */
  left: number;
}

/**
 * Banks the cards a run earned, on the player's own run: each name the sim gave moves that bear's story on by a card,
 * until it has all been told. A name with no story (none yet, or a newer build's) is passed over. Returns the cards in
 * the order they came.
 */
export function bankPostcards(save: SaveStore, run: Pick<RunSummary, 'postcards'>): EarnedCard[] {
  const have: Record<string, number> = { ...save.data.postcards };
  const cards: EarnedCard[] = [];
  for (const name of run.postcards) {
    const story = storyOf(name);
    const n = have[name] ?? 0;
    if (!story || n >= story.cards.length) continue;
    cards.push({ recipient: name, index: n });
    have[name] = n + 1;
  }
  if (cards.length) {
    save.update((d) => {
      for (const c of cards) d.postcards[c.recipient] = Math.max(d.postcards[c.recipient] ?? 0, c.index + 1);
    });
  }
  return cards;
}

/** Every bear's story, in RECIPIENTS' order, with how many of its cards have come. */
export function collection(data: SaveData): StoryProgress[] {
  return STORIES.map((story) => {
    const have = Math.min(story.cards.length, data.postcards[story.recipient] ?? 0);
    return { story, have, left: story.cards.length - have };
  });
}

/** How many cards have come, of all there are, and how many bears have written. */
export function postcardCount(data: SaveData): { have: number; all: number; bears: number } {
  let have = 0, all = 0, bears = 0;
  for (const p of collection(data)) {
    have += p.have;
    all += p.story.cards.length;
    if (p.have > 0) bears++;
  }
  return { have, all, bears };
}

/** A recipient's name at the start of a line ("the Hazel twins" heads a card as "The Hazel twins"). */
export function heading(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1);
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A bear's stamp: a perforated edge round their plant on their colour (style.css .pc-stamp); `blank` before a card. */
export function stampHtml(story: Story, blank = false): string {
  return `<span class="pc-stamp${blank ? ' blank' : ''}" style="--stamp:${story.stamp.colour}"><i><span>${MOTIFS[story.stamp.motif]}</span></i></span>`;
}

/**
 * The inside of one card as it came (style.css .postcard): who wrote it and from where, their stamp with the postmark
 * struck over it, the words, which card of the story it is, and how it is signed. In a bear's own story (`inStory`)
 * the head says only which card it is. Spans, so a button can hold it.
 */
export function postcardHtml(story: Story, index: number, inStory = false): string {
  const card = story.cards[index];
  const of = story.cards.length;
  const which = `Card ${index + 1} of ${of}`;
  const who = inStory ? `<b>${which}</b>` : `<b>${esc(heading(story.recipient))}</b><small>${esc(story.home)}</small>`;
  return `<span class="pc-top"><span class="pc-who">${who}</span>` +
    `<span class="pc-corner">${stampHtml(story)}<span class="pc-mark">${postmarkSvg(story.home, String(index + 1), `of ${of}`)}</span></span></span>` +
    `<span class="pc-text">${esc(card.text)}</span>` +
    `<span class="pc-foot">${inStory ? '' : `<small>${which}</small>`}<span class="pc-from">${esc(card.from)}</span></span>`;
}

/** A card still to come: its place in the story, sealed, and how it is earned. */
export function sealedHtml(story: Story, index: number): string {
  return `<span class="pc-seal">${stampHtml(story, true)}</span><span class="pc-sealed-text"><b>Card ${index + 1} of ${story.cards.length}</b>` +
    `<small>Still to come: a run that brings ${esc(story.recipient)} a package whole</small></span>`;
}

/** Pips for a story's cards: filled for those come. */
export function pipsHtml(have: number, of: number): string {
  let pips = '';
  for (let i = 0; i < of; i++) pips += `<i${i < have ? ' class="on"' : ''}></i>`;
  return `<span class="pc-pips" aria-label="${have} of ${of}">${pips}</span>`;
}
