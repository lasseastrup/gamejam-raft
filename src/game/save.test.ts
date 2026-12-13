import { describe, expect, it } from 'vitest';
import { bindKey, bindPad, DEFAULT_KEYS, DEFAULT_PAD } from './bindings.ts';
import { defaultSave, type KeyValueStore, migrate, SAVE_KEY, SAVE_VERSION, SaveStore } from './save.ts';

/** localStorage as a map, optionally refusing to write (a private window, a full disk). */
function memory(refuse = false): KeyValueStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      if (refuse) throw new Error('QuotaExceededError');
      map.set(k, v);
    },
    removeItem: (k) => void map.delete(k),
  };
}

describe('the save', () => {
  it('starts from the defaults and keeps what is changed', () => {
    const storage = memory();
    const a = new SaveStore(storage);
    expect(a.data).toEqual(defaultSave());
    a.update((d) => {
      d.settings.volume.master = 0.3;
      d.settings.quality = 'phone';
      d.settings.muted = true;
    });
    expect(JSON.parse(storage.map.get(SAVE_KEY)!).version).toBe(SAVE_VERSION);
    const b = new SaveStore(storage);
    expect(b.data.settings.volume.master).toBe(0.3);
    expect(b.data.settings.quality).toBe('phone');
    expect(b.data.settings.muted).toBe(true);
  });

  it('turns anything unreadable into the defaults', () => {
    for (const junk of ['not json', '[]', '42', 'null', '{"settings": 7}']) {
      const storage = memory();
      storage.map.set(SAVE_KEY, junk);
      expect(new SaveStore(storage).data).toEqual(defaultSave());
    }
  });

  it('keeps the good parts of a damaged save and replaces the rest', () => {
    const d = migrate({
      version: 1,
      settings: {
        quality: 'ultra',
        volume: { master: 3, water: -1, effects: 'loud', ui: 0.25 },
        muted: 'yes',
        keys: { jump: ['KeyJ', ''], grab: ['<script>', ''], throw: 'KeyT', nonsense: ['KeyZ', ''] },
        pad: { jump: 3, grab: 99 },
      },
      records: { bestDistance: 812.4, runs: -3 },
      stamps: 12.7,
      unlocks: ['bigger-pile', 'bigger-pile', 5, ''],
    });
    expect(d.settings.quality).toBe('auto');
    const volume = defaultSave().settings.volume;
    expect(d.settings.volume).toEqual({ master: 1, water: 0, effects: volume.effects, ui: 0.25, music: volume.music });
    expect(d.settings.muted).toBe(false);
    expect(d.settings.keys.jump).toEqual(['KeyJ', '']);
    expect(d.settings.keys.grab).toEqual(DEFAULT_KEYS.grab);
    expect(d.settings.keys.throw).toEqual(DEFAULT_KEYS.throw);
    expect(d.settings.pad.jump).toBe(3);
    expect(d.settings.pad.grab).toBe(DEFAULT_PAD.grab);
    expect(d.records.bestDistance).toBeCloseTo(812.4);
    expect(d.records.runs).toBe(0);
    expect(d.stamps).toBe(12);
    expect(d.unlocks).toEqual(['bigger-pile']);
  });

  it('never leaves two pad actions on one button', () => {
    const d = migrate({ version: 1, settings: { pad: { jump: 2, grab: 2 } } });
    const buttons = Object.values(d.settings.pad);
    expect(new Set(buttons).size).toBe(buttons.length);
  });

  it('reads a save with no version, and one from a newer build as far as it can', () => {
    expect(migrate({ settings: { hints: false } }).settings.hints).toBe(false);
    expect(migrate({ settings: { shake: false, vibration: false } }).settings).toMatchObject({ shake: false, vibration: false });
    expect(migrate({ settings: { shake: 'no', volume: { music: 0.2 } } }).settings).toMatchObject({ shake: true, volume: { music: 0.2 } });
    const newer = migrate({ version: SAVE_VERSION + 5, settings: { muted: true }, stamps: 40, somethingNew: { a: 1 } });
    expect(newer.version).toBe(SAVE_VERSION);
    expect(newer.settings.muted).toBe(true);
    expect(newer.stamps).toBe(40);
  });

  it('exports and imports, and refuses what is not a save', () => {
    const a = new SaveStore(memory());
    a.update((d) => {
      d.records.bestDistance = 640;
      d.unlocks.push('helmet-red');
    });
    const text = a.exportText();
    const b = new SaveStore(memory());
    expect(b.importText(text)).toBe(true);
    expect(b.data.records.bestDistance).toBe(640);
    expect(b.data.unlocks).toEqual(['helmet-red']);
    expect(b.importText('{"hello": 1}')).toBe(false);
    expect(b.importText('}{')).toBe(false);
    expect(b.data.records.bestDistance).toBe(640);
  });

  it('records runs: the best distance only grows', () => {
    const s = new SaveStore(memory());
    expect(s.recordRun({ distance: 300, haul: 0, finished: false })).toBe(true);
    expect(s.recordRun({ distance: 200, haul: 10, finished: true })).toBe(false);
    expect(s.data.records).toEqual({ bestDistance: 300, bestHaul: 10, runs: 2, finished: 1 });
  });

  it('carries on when the browser will not keep it', () => {
    const s = new SaveStore(memory(true));
    expect(() => s.update((d) => (d.settings.muted = true))).not.toThrow();
    expect(s.save()).toBe(false);
    expect(s.data.settings.muted).toBe(true);
    expect(new SaveStore(null).data).toEqual(defaultSave());
  });
});

describe('rebinding', () => {
  it('moves a key off the action that had it', () => {
    const keys = bindKey(DEFAULT_KEYS, 'jump', 0, 'KeyE');
    expect(keys.jump[0]).toBe('KeyE');
    expect(keys.grab).toEqual(['', '']);
    expect(DEFAULT_KEYS.grab[0]).toBe('KeyE');
  });

  it('swaps pad buttons so every action keeps one', () => {
    const pad = bindPad(DEFAULT_PAD, 'jump', DEFAULT_PAD.grab);
    expect(pad.jump).toBe(DEFAULT_PAD.grab);
    expect(pad.grab).toBe(DEFAULT_PAD.jump);
  });
});
