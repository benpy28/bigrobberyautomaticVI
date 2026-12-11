import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, type InputFrame } from '../src/core/input';
import { DEFAULT_OUTFIT, OUTFITS, outfitById } from '../src/systems/outfits';
import { GUIDE_BY_ID } from '../src/systems/guide';

const DT = 1 / 60;
const step = (sim: Simulation, f: Partial<InputFrame> = {}) => sim.step({ ...emptyInput(), ...f }, DT);

describe('outfits', () => {
  it('a set of distinct looks, the default first', () => {
    expect(OUTFITS[0].id).toBe(DEFAULT_OUTFIT);
    expect(new Set(OUTFITS.map((o) => o.shirt)).size).toBe(OUTFITS.length);
    expect(outfitById('nope').id).toBe(DEFAULT_OUTFIT);
  });

  it('boutiques are clothes shops; adding them moves nothing else (dens, chop shops, heists)', () => {
    const a = new Simulation(3);
    const shops = a.locations.filter((l) => l.kind === 'boutique');
    expect(shops.length).toBeGreaterThan(2);
    const heistB = new Set(a.heists.targets.map((t) => t.building));
    for (const l of shops) expect(heistB.has(a.city.buildings.indexOf(l.building))).toBe(false);
    expect(GUIDE_BY_ID.get('boutique')!.where!(a).length).toBe(shops.length);
  });

  it('buy one at the counter: worn, saved, and the description the police kept no longer fits', () => {
    const sim = new Simulation(3);
    const l = sim.locations.find((x) => x.kind === 'boutique')!;
    sim.player.x = l.x;
    sim.player.z = l.z;
    sim.player.y = l.building.base;
    sim.cash = 5000;
    for (let i = 0; i < 5; i++) step(sim);
    expect(sim.nearLocation).toBe(l);
    step(sim, { talk: true });
    const entries = sim.shopPageEntries().entries;
    const k = entries.findIndex((e) => e.id === 'outfit:charcoal');
    expect(k).toBeGreaterThanOrEqual(0);
    (sim as unknown as { description: unknown }).description = { until: sim.time + 200, stars: 1 };
    step(sim, { digit: k });
    expect(sim.outfit).toBe('charcoal');
    expect(sim.cash).toBe(5000 - outfitById('charcoal').price);
    expect((sim as unknown as { description: unknown }).description).toBeNull();
    // Saved.
    const b = new Simulation(3);
    b.importSave(JSON.parse(JSON.stringify(sim.exportSave())));
    expect(b.outfit).toBe('charcoal');
  });
});
