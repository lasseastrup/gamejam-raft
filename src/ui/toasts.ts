// Short notes under the HUD's hint for what the run's encounters did (docs/GAME-DESIGN.md §7): a treasure crate's
// coins, a toll, an otter coming aboard and paying its fare, a theft, the race's legs. They come from the run's event
// log, read by how many it holds (it only grows in a run), and each stays a few seconds of run time; while a board is
// open (the run's clock may run on at a counter) they wait, so a fare paid as the raft ties up is still news when the
// board closes. Plain DOM; it never touches the sim.
import type { SimEvent } from '../sim/core/events.ts';
import { DT } from '../sim/core/time.ts';
import { ITEMS, type PackageKind } from '../sim/rules/cargo.ts';

export type NoteTone = 'good' | 'bad' | 'plain';

/** Seconds of run time a note stays up. */
const SHOW_S = 3.5;
/** Seconds it takes to fade at the end. */
const FADE_S = 0.4;
/** Notes up at once: a new one pushes the oldest out. */
const MOST = 3;

/** A package as a theft's note names it: these by their kind, the rest as their contract does ("the fish"). */
const STOLEN: Record<string, string> = { letters: 'a bundle of letters', parcel: 'a parcel' };

function stolen(kind: string, item: number): string {
  const name = STOLEN[kind] ?? ITEMS[kind as PackageKind]?.[item];
  if (!name) return 'a package';
  return STOLEN[kind] ? name : `the ${name.replace(/^(a|an) /, '')}`;
}

/** The note for one of the run's events, or null for one that needs none. */
export function noteFor(e: SimEvent): { text: string; tone: NoteTone } | null {
  const where = e.landing === -1 ? 'harbour' : 'landing';
  switch (e.type) {
    case 'crate':
      return { text: `Treasure crate: +${e.coins} coins`, tone: 'good' };
    case 'toll':
      return e.paid === e.price
        ? { text: `Toll bridge: ${e.price} coins`, tone: 'plain' }
        : { text: `Toll bridge: ${e.paid} of ${e.price} coins, all there was`, tone: 'plain' };
    case 'otter':
      if (e.what === 'aboard') return { text: `An otter hops aboard: ${e.fare} coins at the next landing`, tone: 'plain' };
      if (e.what === 'paid') return { text: `The otter pays its fare: +${e.coins} coins and a stamp`, tone: 'good' };
      if (e.what === 'left') return { text: 'The otter swims off unpaid', tone: 'bad' };
      return null;
    case 'otters':
      if (e.what === 'coming') return { text: 'An otter is after the parcels!', tone: 'bad' };
      if (e.what === 'stole') return { text: `Otters stole ${stolen(String(e.kind), Number(e.item ?? 0))}`, tone: 'bad' };
      if (e.what === 'scared') return { text: 'Scared the otter off', tone: 'good' };
      return null;
    case 'race':
      if (e.what === 'start') return { text: 'A rival courier is racing you', tone: 'plain' };
      // A leg won comes with its bonus (raceBonus).
      if (e.winner === 'rival') return { text: `The rival got to the ${where} first`, tone: 'bad' };
      return null;
    case 'raceBonus':
      return { text: `Beat the rival to the ${where}: +${e.coins} coins`, tone: 'good' };
  }
  return null;
}

interface Note {
  el: HTMLDivElement;
  /** Run seconds it has left. */
  left: number;
}

/** The notes' column in the HUD. */
export class Toasts {
  readonly root: HTMLDivElement;
  private log: { readonly all: readonly SimEvent[] } | null = null;
  private seen = 0;
  private time = 0;
  private readonly up: Note[] = [];

  constructor() {
    this.root = document.createElement('div');
    this.root.className = 'hud-toasts';
    this.root.setAttribute('role', 'status');
    this.root.setAttribute('aria-live', 'polite');
  }

  /** Each frame: the run's event log, its clock (s) and whether a board is open over it. */
  update(log: { readonly all: readonly SimEvent[] }, time: number, waiting: boolean): void {
    if (log !== this.log || log.all.length < this.seen || time < this.time) {
      // A new run, or a first look at one (a tool stepping before any frame): only what is still fresh is news.
      this.log = log;
      this.clear();
      this.seen = log.all.length;
      while (this.seen > 0 && log.all[this.seen - 1].tick * DT > time - SHOW_S) this.seen--;
      this.time = time;
    }
    const dt = waiting ? 0 : Math.max(0, time - this.time);
    this.time = time;
    for (const n of this.up) n.left -= dt;
    for (; this.seen < log.all.length; this.seen++) {
      const e = log.all[this.seen];
      const note = noteFor(e);
      // Timed from the event, so many ticks between two frames (a tool stepping) show what is still fresh.
      const left = SHOW_S - (waiting ? 0 : Math.max(0, time - e.tick * DT));
      if (note && left > 0) this.show(note.text, note.tone, left);
    }
    // The newest few stay, each till its time is up.
    const keep = this.up.filter((n, i) => n.left > 0 && i >= this.up.length - MOST);
    for (const n of this.up) {
      if (!keep.includes(n)) n.el.remove();
      else if (n.left < FADE_S) n.el.classList.add('out');
    }
    this.up.splice(0, this.up.length, ...keep);
  }

  private show(text: string, tone: NoteTone, left: number): void {
    const el = document.createElement('div');
    el.className = `hud-toast ${tone}`;
    el.textContent = text;
    this.root.append(el);
    this.up.push({ el, left });
  }

  private clear(): void {
    for (const n of this.up) n.el.remove();
    this.up.length = 0;
  }
}
