// The music's score (docs/LOOK.md §6): light acoustic music written in code, like every other sound in the game. A
// few sections, each a four-bar round of chords in D major with its own picking, bass, tune and soft pad, and two
// short stings. Pure: the notes of any bar of any section come out the same every time, so the tests read it in Node
// and music.ts only plays it.

/** Calm (the post office, a landing, the glides), busy (rapids), night (calm after dusk), and the title's. */
export type Section = 'calm' | 'busy' | 'night' | 'title';
export const SECTIONS: readonly Section[] = ['calm', 'busy', 'night', 'title'];
/** Reaching the harbour, and the raft lost. */
export type Sting = 'harbour' | 'sunk';
export const STINGS: readonly Sting[] = ['harbour', 'sunk'];

/** Plucked strings (the picking), a low string (the bass), the tune on top, a soft shaker. */
export type Voice = 'pluck' | 'bass' | 'melody' | 'shaker';

export interface Note {
  /** Beats from the bar's start. */
  beat: number;
  voice: Voice;
  /** MIDI note number (60 is middle C); the shaker's is unused. */
  midi: number;
  /** 0 to 1. */
  vel: number;
  /** Beats it rings before it is damped. */
  len: number;
}

export interface Bar {
  notes: Note[];
  /** Beats it lasts (a sting's own length). */
  beats: number;
  /** The pad's notes for the bar, how loud (0 to 1) and how bright (Hz, its low-pass). */
  pad: number[];
  padLevel: number;
  padCutoff: number;
}

/** Beats a minute and a bar: an easy walking pace. */
export const TEMPO = 92;
export const BEATS = 4;
export const BEAT = 60 / TEMPO;
export const BAR = BEATS * BEAT;

interface Chord {
  bass: number;
  arp: readonly number[];
  pad: readonly number[];
}

/** The chords, voiced for a guitar's middle (the picking) with a low root (the bass) and a close pad. */
const CHORDS: Record<string, Chord> = {
  D: { bass: 38, arp: [50, 57, 62, 66, 69], pad: [62, 66, 69] },
  Dadd9: { bass: 38, arp: [50, 57, 64, 66, 69], pad: [62, 64, 69] },
  A: { bass: 45, arp: [52, 57, 61, 64, 69], pad: [61, 64, 69] },
  Asus: { bass: 45, arp: [52, 57, 62, 64, 69], pad: [62, 64, 69] },
  Bm: { bass: 47, arp: [54, 59, 62, 66, 71], pad: [62, 66, 71] },
  G: { bass: 43, arp: [55, 59, 62, 67, 71], pad: [59, 62, 67] },
  Gmaj7: { bass: 43, arp: [55, 62, 66, 67, 71], pad: [59, 62, 66] },
  Em: { bass: 40, arp: [52, 59, 64, 67, 71], pad: [59, 64, 67] },
};

/** D major's pentatonic from D5 up: what the tunes are made of (it sits well over every chord here). */
const PENTA = [74, 76, 78, 81, 83, 86];

/** Short phrases for the tune: [beat, step up the pentatonic, beats long]. */
const PHRASES: readonly (readonly [number, number, number])[][] = [
  [[0, 2, 1], [1, 3, 1], [2, 4, 2]],
  [[0, 4, 1.5], [1.5, 3, 0.5], [2, 2, 2]],
  [[0.5, 1, 0.5], [1, 2, 1], [2, 0, 2]],
  [[0, 0, 1], [1, 2, 0.5], [1.5, 3, 0.5], [2, 2, 2]],
  [[0, 3, 2], [2, 1, 1], [3, 0, 1]],
  [[1, 2, 0.5], [1.5, 1, 0.5], [2, 0, 1], [3, 1, 1]],
];

interface SectionSpec {
  /** One a bar, round and round. */
  chords: readonly string[];
  /** Picks in a bar: 8 (eighths) or 16 (sixteenths); each pattern's steps index the chord's picking notes (null: rest). */
  steps: number;
  picks: readonly (readonly (number | null)[])[];
  /** Each step's weight, and the picking's loudness. */
  accents: readonly number[];
  vel: number;
  /** Beats the bass plays on. */
  bass: readonly number[];
  shaker: boolean;
  /** A phrase of tune every this many bars (0: none), moved this many octaves. */
  tune: number;
  tuneOctave: number;
  pad: number;
  cutoff: number;
}

const SPECS: Record<Section, SectionSpec> = {
  calm: {
    chords: ['D', 'A', 'Bm', 'G'], steps: 8,
    picks: [[0, 2, 3, 2, 1, 2, 3, 4], [0, 3, 2, 3, 1, 4, 3, 2], [0, null, 2, 3, 4, 3, 2, null]],
    accents: [1, 0.6, 0.75, 0.55, 0.85, 0.55, 0.7, 0.5], vel: 0.8,
    bass: [0], shaker: false, tune: 2, tuneOctave: 0, pad: 1, cutoff: 1100,
  },
  busy: {
    chords: ['Bm', 'G', 'D', 'A'], steps: 16,
    picks: [[0, 2, 3, 4, 1, 2, 3, 4, 0, 2, 3, 4, 1, 3, 4, 3], [0, 3, 4, 3, 1, 3, 4, 3, 0, 2, 4, 2, 1, 2, 3, 4]],
    accents: [1, 0.5, 0.7, 0.5, 0.9, 0.5, 0.7, 0.5, 1, 0.5, 0.7, 0.5, 0.9, 0.5, 0.7, 0.55], vel: 0.68,
    bass: [0, 2, 3.5], shaker: true, tune: 4, tuneOctave: 0, pad: 0.75, cutoff: 1700,
  },
  night: {
    chords: ['Dadd9', 'Bm', 'Gmaj7', 'Asus'], steps: 8,
    picks: [[0, null, null, 2, null, 3, null, null], [0, null, 2, null, null, 4, null, 3]],
    accents: [1, 0.5, 0.6, 0.7, 0.5, 0.6, 0.5, 0.5], vel: 0.55,
    bass: [0], shaker: false, tune: 4, tuneOctave: -1, pad: 0.9, cutoff: 650,
  },
  title: {
    chords: ['D', 'Bm', 'G', 'A'], steps: 8,
    picks: [[0, null, 2, null, 3, null, 2, null], [0, null, 3, null, 4, null, 2, null]],
    accents: [1, 0.5, 0.7, 0.5, 0.8, 0.5, 0.7, 0.5], vel: 0.62,
    bass: [0], shaker: false, tune: 2, tuneOctave: 0, pad: 1, cutoff: 900,
  },
};

/** A bar's number scrambled (Knuth's multiplier): which pattern and phrase it gets, the same every time. */
function pick(bar: number, salt: number, count: number): number {
  return (Math.imul(bar * 31 + salt, 2654435761) >>> 0) % count;
}

/** Bar `bar` (from 0) of a section. */
export function barOf(section: Section, bar: number): Bar {
  const s = SPECS[section];
  const chord = CHORDS[s.chords[bar % s.chords.length]];
  const notes: Note[] = [];
  // The first bar of each round picks the first pattern, so the round always opens the same way.
  const pattern = s.picks[bar % s.chords.length === 0 ? 0 : pick(bar, 1, s.picks.length)];
  const step = BEATS / s.steps;
  for (let k = 0; k < s.steps; k++) {
    const i = pattern[k];
    if (i === null) continue;
    notes.push({ beat: k * step, voice: 'pluck', midi: chord.arp[i], vel: s.vel * s.accents[k], len: s.steps === 16 ? 1.5 : 2.5 });
  }
  for (const b of s.bass) notes.push({ beat: b, voice: 'bass', midi: chord.bass, vel: b === 0 ? 0.9 : 0.6, len: b === 0 ? 3 : 1 });
  if (s.shaker) {
    for (let k = 0; k < 8; k++) notes.push({ beat: k * 0.5, voice: 'shaker', midi: 0, vel: k % 2 ? 0.9 : 0.45, len: 0.25 });
  }
  if (s.tune > 0 && bar % s.tune === s.tune - 1) {
    for (const [beat, up, len] of PHRASES[pick(bar, 2, PHRASES.length)]) {
      notes.push({ beat, voice: 'melody', midi: PENTA[up] + 12 * s.tuneOctave, vel: 0.75, len });
    }
  }
  notes.sort((a, b) => a.beat - b.beat);
  return { notes, beats: BEATS, pad: [...chord.pad], padLevel: s.pad, padCutoff: s.cutoff };
}

/** A sting: the harbour's bright strum and rising tune, or the sinking's falling minor line. */
export function stingOf(kind: Sting): Bar {
  const notes: Note[] = [];
  // A strum: the strings a twentieth of a beat apart, low to high, all damped together.
  const strum = (beat: number, midis: number[], vel: number, len: number) =>
    midis.forEach((m, k) => notes.push({ beat: beat + k * 0.05, voice: 'pluck', midi: m, vel, len: len - k * 0.05 }));
  if (kind === 'harbour') {
    strum(0, [50, 57, 62, 66, 69, 74], 0.85, 3);
    notes.push({ beat: 0, voice: 'bass', midi: 38, vel: 1, len: 4 });
    [[1, 76], [1.5, 78], [2, 81], [3, 83]].forEach(([beat, midi]) => notes.push({ beat, voice: 'melody', midi, vel: 0.8, len: 1 }));
    strum(4, [50, 57, 62, 66, 69, 74, 78], 0.8, 4);
    notes.push({ beat: 4, voice: 'melody', midi: 86, vel: 0.75, len: 4 });
    notes.push({ beat: 4, voice: 'bass', midi: 38, vel: 0.9, len: 4 });
    notes.sort((a, b) => a.beat - b.beat);
    return { notes, beats: 8, pad: [62, 66, 69], padLevel: 1, padCutoff: 1400 };
  }
  strum(0, [47, 54, 59, 62], 0.6, 3);
  notes.push({ beat: 0, voice: 'bass', midi: 35, vel: 0.85, len: 6 });
  [[1, 66, 0.5], [1.5, 64, 0.5], [2, 62, 1], [3, 59, 3]].forEach(([beat, midi, len]) => notes.push({ beat, voice: 'melody', midi, vel: 0.65, len }));
  notes.sort((a, b) => a.beat - b.beat);
  return { notes, beats: 6, pad: [59, 62, 66], padLevel: 0.8, padCutoff: 520 };
}

/** A MIDI note's frequency (Hz). */
export function hz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}
