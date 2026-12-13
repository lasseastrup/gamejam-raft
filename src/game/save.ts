// The save (docs/ARCHITECTURE.md §7): settings now, and the records, stamps and unlocks that the run's meta
// progression fills in. One versioned JSON object in localStorage. Whatever is read passes through migrate(), which
// brings an old version up to this one and puts a default in place of anything missing or broken, so a damaged or
// hand-edited save never stops the game from starting. It exports and imports as text (the tests use that).
import type { QualityTier } from '../render/quality.ts';
import {
  ACTIONS, copyKeys, DEFAULT_KEYS, DEFAULT_PAD, type KeyBindings, PAD_ACTIONS, PAD_BINDABLE, type PadBindings,
} from './bindings.ts';

export const SAVE_VERSION = 1;
export const SAVE_KEY = 'rapid-post.save';

export type QualitySetting = 'auto' | QualityTier;
export const QUALITY_SETTINGS: readonly QualitySetting[] = ['auto', 'phone', 'medium', 'high'];

/** Each 0 to 1, on a slider; the sound turns them into gains. */
export interface Volumes {
  master: number;
  /** The river and the weather. */
  water: number;
  /** Everything that happens: splashes, knocks, the bear. */
  effects: number;
  /** Menu clicks. */
  ui: number;
  /** The music (src/audio/music.ts). */
  music: number;
}

export interface Settings {
  /** 'auto' picks the tier from the device (src/render/quality.ts); ?quality= still wins. */
  quality: QualitySetting;
  volume: Volumes;
  muted: boolean;
  keys: KeyBindings;
  pad: PadBindings;
  /** The line under the river strip that says what the controls do now. */
  hints: boolean;
  /** The camera's shake and the hit-stop (src/game/juice.ts); a system asking for reduced motion turns them off too. */
  shake: boolean;
  /** The rumble on knocks and catches: a gamepad's, or a phone's buzz (src/game/haptics.ts). */
  vibration: boolean;
}

export interface Records {
  /** m down the river: the farthest a run got. */
  bestDistance: number;
  /** The most a run earned (coins, from M4's contracts; 0 until they exist). */
  bestHaul: number;
  /** Runs played to an end, and those that reached the harbour. */
  runs: number;
  finished: number;
}

export interface SaveData {
  version: number;
  settings: Settings;
  records: Records;
  /** Earned by runs, spent at the post office (docs/GAME-DESIGN.md §7). */
  stamps: number;
  /** What the stamps bought, by name. */
  unlocks: string[];
}

export function defaultSave(): SaveData {
  return {
    version: SAVE_VERSION,
    settings: {
      quality: 'auto',
      volume: { master: 0.8, water: 0.8, effects: 0.9, ui: 0.7, music: 0.5 },
      muted: false,
      keys: copyKeys(DEFAULT_KEYS),
      pad: { ...DEFAULT_PAD },
      hints: true,
      shake: true,
      vibration: true,
    },
    records: { bestDistance: 0, bestHaul: 0, runs: 0, finished: 0 },
    stamps: 0,
    unlocks: [],
  };
}

type Loose = Record<string, unknown>;

const isObject = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, fallback: number, min: number, max: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
const code = (v: unknown): string | null => (typeof v === 'string' && v.length <= 32 && /^[A-Za-z0-9]*$/.test(v) ? v : null);

/**
 * Steps from each older version to the next, by the version they read. Version 1 is the first, so there are none
 * yet; when the shape changes, bump SAVE_VERSION and add the step from the old one here.
 */
const MIGRATIONS: Record<number, (data: Loose) => Loose> = {};

/** Any parsed JSON (or nothing) as this version's save, every field checked. */
export function migrate(raw: unknown): SaveData {
  const out = defaultSave();
  if (!isObject(raw)) return out;
  let data = raw;
  let version = typeof data.version === 'number' && Number.isInteger(data.version) ? data.version : 1;
  while (version < SAVE_VERSION) {
    const step = MIGRATIONS[version];
    if (step) data = step(data);
    version++;
  }
  // A save from a newer build is read as far as this one understands it.
  const s = isObject(data.settings) ? data.settings : {};
  const o = out.settings;
  if (typeof s.quality === 'string' && (QUALITY_SETTINGS as readonly string[]).includes(s.quality)) o.quality = s.quality as QualitySetting;
  const v = isObject(s.volume) ? s.volume : {};
  o.volume = {
    master: num(v.master, o.volume.master, 0, 1),
    water: num(v.water, o.volume.water, 0, 1),
    effects: num(v.effects, o.volume.effects, 0, 1),
    ui: num(v.ui, o.volume.ui, 0, 1),
    music: num(v.music, o.volume.music, 0, 1),
  };
  o.muted = bool(s.muted, o.muted);
  o.hints = bool(s.hints, o.hints);
  o.shake = bool(s.shake, o.shake);
  o.vibration = bool(s.vibration, o.vibration);
  if (isObject(s.keys)) {
    const keys = s.keys;
    for (const a of ACTIONS) {
      const pair = keys[a];
      if (!Array.isArray(pair) || pair.length !== 2) continue;
      const k0 = code(pair[0]), k1 = code(pair[1]);
      if (k0 !== null && k1 !== null) o.keys[a] = [k0, k1];
    }
  }
  if (isObject(s.pad)) {
    const pad = s.pad;
    const seen = new Set<number>();
    const next = { ...o.pad };
    for (const a of PAD_ACTIONS) {
      const b = pad[a];
      if (typeof b === 'number' && PAD_BINDABLE.includes(b) && !seen.has(b)) {
        next[a] = b;
        seen.add(b);
      }
    }
    // Two actions on one button would make one of them unreachable: keep the defaults then.
    if (new Set(PAD_ACTIONS.map((a) => next[a])).size === PAD_ACTIONS.length) o.pad = next;
  }
  const r = isObject(data.records) ? data.records : {};
  out.records = {
    bestDistance: num(r.bestDistance, 0, 0, 1e7),
    bestHaul: num(r.bestHaul, 0, 0, 1e9),
    runs: Math.floor(num(r.runs, 0, 0, 1e9)),
    finished: Math.floor(num(r.finished, 0, 0, 1e9)),
  };
  out.stamps = Math.floor(num(data.stamps, 0, 0, 1e9));
  if (Array.isArray(data.unlocks)) {
    out.unlocks = [...new Set(data.unlocks.filter((u): u is string => typeof u === 'string' && u.length > 0 && u.length <= 64))];
  }
  return out;
}

/** What a save is kept in: localStorage in the browser, a map in tests. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** localStorage if this browser lets the page use it (a private window may refuse, or throw on writing). */
export function browserStorage(): KeyValueStore | null {
  try {
    const s = globalThis.localStorage;
    if (!s) return null;
    const probe = `${SAVE_KEY}.probe`;
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    return null;
  }
}

/** A run's end, for the records. */
export interface RunResult {
  distance: number;
  haul: number;
  finished: boolean;
}

export class SaveStore {
  data: SaveData;
  readonly key: string;
  private readonly storage: KeyValueStore | null;
  private readonly listeners = new Set<(data: SaveData) => void>();

  constructor(storage: KeyValueStore | null, key = SAVE_KEY) {
    this.storage = storage;
    this.key = key;
    this.data = this.load();
  }

  /** Reads the save again (a fresh default if there is none or it cannot be read). */
  load(): SaveData {
    let raw: unknown = null;
    try {
      const text = this.storage?.getItem(this.key);
      raw = text ? JSON.parse(text) : null;
    } catch {
      raw = null;
    }
    this.data = migrate(raw);
    return this.data;
  }

  /** Writes it; false if the browser would not keep it (the game goes on either way). */
  save(): boolean {
    if (!this.storage) return false;
    try {
      this.storage.setItem(this.key, JSON.stringify(this.data));
      return true;
    } catch {
      return false;
    }
  }

  /** Changes the save, writes it and tells whoever listens. */
  update(change: (data: SaveData) => void): void {
    change(this.data);
    this.data = migrate(this.data);
    this.save();
    for (const l of this.listeners) l(this.data);
  }

  onChange(listener: (data: SaveData) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Counts a finished run; returns whether it set a new best distance. */
  recordRun(run: RunResult): boolean {
    const best = run.distance > this.data.records.bestDistance + 0.5;
    this.update((d) => {
      d.records.runs++;
      if (run.finished) d.records.finished++;
      d.records.bestDistance = Math.max(d.records.bestDistance, Math.round(run.distance));
      d.records.bestHaul = Math.max(d.records.bestHaul, run.haul);
    });
    return best;
  }

  exportText(): string {
    return JSON.stringify(this.data, null, 1);
  }

  /** Replaces the save with an exported one; false (and nothing changed) if the text is not a save. */
  importText(text: string): boolean {
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return false;
    }
    if (!isObject(raw) || typeof raw.version !== 'number') return false;
    this.update((d) => Object.assign(d, migrate(raw)));
    return true;
  }

  /** Back to a fresh save. */
  reset(): void {
    this.update((d) => Object.assign(d, defaultSave()));
  }
}
