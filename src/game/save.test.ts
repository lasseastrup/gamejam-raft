import { describe, expect, it } from 'vitest';
import { bindKey, bindPad, DEFAULT_KEYS, DEFAULT_PAD } from './bindings.ts';
import { DAILY_DAYS, defaultSave, type KeyValueStore, migrate, SAVE_KEY, SAVE_VERSION, SaveStore } from './save.ts';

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

  it('keeps how the stick works the tiller: point to steer unless classic was chosen, from saves before the choice too', () => {
    expect(defaultSave().settings.tiller).toBe('point');
    const storage = memory();
    new SaveStore(storage).update((d) => {
      d.settings.tiller = 'classic';
    });
    expect(new SaveStore(storage).data.settings.tiller).toBe('classic');
    expect(migrate({ version: SAVE_VERSION, settings: { tiller: 'sideways' } }).settings.tiller).toBe('point');
    expect(migrate({ version: 1, settings: { muted: true } }).settings.tiller).toBe('point');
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

  it('brings a version 1 save up to this one: everything kept, no postcards and no daily river yet', () => {
    expect(SAVE_VERSION).toBe(2);
    const v1 = {
      version: 1,
      settings: { muted: true, volume: { master: 0.4 }, quality: 'phone' },
      records: { bestDistance: 920, bestHaul: 38, runs: 9, finished: 2 },
      stamps: 17,
      unlocks: ['purse', 'board'],
      // Never in a real version 1 save: the step starts the new fields afresh whatever is there.
      postcards: { 'Granny Bramble': 3 },
    };
    const storage = memory();
    storage.map.set(SAVE_KEY, JSON.stringify(v1));
    const d = new SaveStore(storage).data;
    expect(d.version).toBe(SAVE_VERSION);
    expect(d.settings.muted).toBe(true);
    expect(d.settings.volume.master).toBe(0.4);
    expect(d.settings.quality).toBe('phone');
    expect(d.records).toEqual(v1.records);
    expect(d.stamps).toBe(17);
    expect(d.unlocks).toEqual(['purse', 'board']);
    expect(d.postcards).toEqual({});
    expect(d.daily).toEqual([]);
  });

  it('keeps postcards and the days\' rivers through a round trip', () => {
    const storage = memory();
    const a = new SaveStore(storage);
    a.update((d) => {
      d.postcards['Granny Bramble'] = 2;
      d.postcards['Old Burdock'] = 1;
    });
    a.recordDaily('2026-12-13', 571629496, { distance: 812.4, haul: 30, finished: false });
    const b = new SaveStore(storage);
    expect(b.data).toEqual(a.data);
    expect(b.data.postcards).toEqual({ 'Granny Bramble': 2, 'Old Burdock': 1 });
    expect(b.data.daily).toEqual([{ date: '2026-12-13', seed: 571629496, distance: 812, haul: 30, runs: 1 }]);
    const c = new SaveStore(memory());
    expect(c.importText(b.exportText())).toBe(true);
    expect(c.data).toEqual(b.data);
  });

  it('drops damaged postcards and days', () => {
    const d = migrate({
      version: 2,
      postcards: { 'Granny Bramble': 2.8, 'Old Burdock': -1, '': 3, 'Mr Fennel': 'lots', 'Doctor Willow': 999 },
      daily: [
        { date: '2026-12-13', seed: 5, distance: 300, haul: 12, runs: 2 },
        { date: 'yesterday', seed: 6, distance: 100 },
        { date: '2026-12-12', seed: 7, distance: -40, haul: 'x', runs: 1.5 },
        'nonsense',
      ],
    });
    expect(d.postcards['Granny Bramble']).toBe(2);
    expect(d.postcards['Doctor Willow']).toBeLessThanOrEqual(12);
    expect(Object.keys(d.postcards).sort()).toEqual(['Doctor Willow', 'Granny Bramble']);
    expect(d.daily.map((x) => x.date)).toEqual(['2026-12-12', '2026-12-13']);
    expect(d.daily[0]).toEqual({ date: '2026-12-12', seed: 7, distance: 0, haul: 0, runs: 1 });
    expect(migrate({ version: 2, postcards: [1, 2], daily: { a: 1 } })).toMatchObject({ postcards: {}, daily: [] });
  });

  it('keeps the best on each day\'s river, and only the last few days', () => {
    const s = new SaveStore(memory());
    expect(s.daily('2026-12-13')).toBeNull();
    // The first run of the day sets the mark; it is not a better one.
    expect(s.recordDaily('2026-12-13', 42, { distance: 600, haul: 20, finished: false })).toBe(false);
    expect(s.recordDaily('2026-12-13', 42, { distance: 500, haul: 35, finished: false })).toBe(false);
    expect(s.recordDaily('2026-12-13', 42, { distance: 1240.4, haul: 10, finished: true })).toBe(true);
    expect(s.daily('2026-12-13')).toEqual({ date: '2026-12-13', seed: 42, distance: 1240, haul: 35, runs: 3 });
    // The day's runs count toward the records as any run does, but only through recordRun.
    expect(s.data.records.runs).toBe(0);
    for (let day = 1; day <= DAILY_DAYS + 3; day++) {
      s.recordDaily(`2027-01-${String(day).padStart(2, '0')}`, day, { distance: day * 10, haul: 0, finished: false });
    }
    expect(s.data.daily).toHaveLength(DAILY_DAYS);
    expect(s.data.daily[0].date).toBe(`2027-01-${String(4).padStart(2, '0')}`);
    expect(s.data.daily.at(-1)!.date).toBe('2027-01-10');
    expect(s.daily('2026-12-13')).toBeNull();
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
