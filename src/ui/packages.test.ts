// What the screens say of packages: their names from the sim's ITEMS, express and perishable worth.
import { describe, expect, it } from 'vitest';
import { ITEMS, type PackageKind } from '../sim/rules/cargo.ts';
import { arrivedNote, packageName, packageNote, payHtml, underWay } from './packages.ts';

describe('package words', () => {
  it('names every kind and item as its contract does, capitalised', () => {
    expect(packageName('heavy', 0)).toBe('A stove');
    expect(packageName('heavy', 1)).toBe('An anvil');
    expect(packageName('perishable', 1)).toBe('Honey');
    expect(packageName('live')).toBe('Chickens');
    for (const kind of Object.keys(ITEMS) as PackageKind[]) {
      for (let k = 0; k < ITEMS[kind].length; k++) expect(packageName(kind, k)).toMatch(/^[A-Z]/);
      expect(packageNote({ kind, express: false }).length).toBeGreaterThan(0);
    }
  });

  it('says an express one is due before the next landing, and how far it has left under way', () => {
    expect(packageNote({ kind: 'parcel', express: true })).toMatch(/^express/);
    expect(underWay({ kind: 'parcel', worth: 23, express: true, due: 500 }, 160)).toBe('due in 340\u00a0m');
    expect(underWay({ kind: 'parcel', worth: 23, express: true, due: 500 }, 520)).toBe('late');
    expect(underWay({ kind: 'letters', worth: 8, express: false, due: -1 }, 100)).toBe('');
  });

  it('shows a perishable\'s worth now, its full pay struck through once it is less', () => {
    expect(payHtml({ pay: 25, worth: 25 })).toBe('25¢');
    expect(payHtml({ pay: 25, worth: 19 })).toBe('<s>25¢</s> 19¢');
    expect(underWay({ kind: 'perishable', worth: 19, express: false, due: -1 }, 0)).toBe('19¢');
  });

  it('says how a delivery arrived: whole says nothing, a crate how many chickens were in it', () => {
    expect(arrivedNote('parcel', 1)).toBe('');
    expect(arrivedNote('parcel', 0.8)).toBe('80 % whole');
    expect(arrivedNote('live', 0.75)).toBe('3 of 4 chickens');
  });
});
