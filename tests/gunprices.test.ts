import { describe, expect, it } from 'vitest';
import { WEAPONS } from '../src/player/player';
import { GUN_PRICE_CAP, PRICEY_GUNS, shopEntries } from '../src/systems/shop';
import { ARMOR_PRICE } from '../src/world/locations';

describe('gun store prices are believable', () => {
  it('no gun costs more than the cap unless it is on the (commented) allow-list', () => {
    for (const w of WEAPONS) {
      if (PRICEY_GUNS.has(w.id)) continue;
      expect(w.price, w.id).toBeLessThanOrEqual(GUN_PRICE_CAP);
    }
  });

  it('even the allow-listed ones stay sane, and dearer than the everyday guns', () => {
    const everyday = Math.max(...WEAPONS.filter((w) => !PRICEY_GUNS.has(w.id)).map((w) => w.price));
    for (const id of PRICEY_GUNS) {
      const w = WEAPONS.find((x) => x.id === id)!;
      expect(w, id).toBeTruthy();
      expect(w.price).toBeGreaterThan(everyday);
      expect(w.price).toBeLessThanOrEqual(30000);
    }
  });

  it('a pistol is cheaper than a rifle, a bat cheaper than a pistol, armour is a few hundred', () => {
    const p = (id: string) => WEAPONS.find((w) => w.id === id)!.price;
    expect(p('bat')).toBeLessThan(p('pistol'));
    expect(p('pistol')).toBeLessThan(p('rifle'));
    expect(p('pistol')).toBeLessThanOrEqual(800);
    expect(ARMOR_PRICE).toBeLessThanOrEqual(1000);
    const store = shopEntries('gunstore', 'Gun Store');
    expect(store.every((e) => e.price > 0)).toBe(true);
  });
});
