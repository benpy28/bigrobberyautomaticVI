import { describe, expect, it } from 'vitest';
import { emptyInput, InputFrame } from '../src/core/input';
import { Rng } from '../src/core/rng';
import { Simulation } from '../src/game/simulation';
import { biteDelay, CATCH_TABLE, CATCHES, CatchId, catchOdds, pickBait, rollCatch, sellPrice, WaterKind } from '../src/systems/fishing';
import { pawnStock, shopEntries, ShopEntry } from '../src/systems/shop';
import type { GameLocation } from '../src/world/locations';
import { bagOf, countOf, migrateItems } from '../src/systems/inventory';

/** Gear and catches go in the backpack (inventory.ts). */
const kit = (sim: Simulation, d: { rod?: boolean; worms?: number; bag?: Record<string, number> }) => {
  sim.player.pack = migrateItems(d);
};
const bag = (sim: Simulation) => bagOf(sim.player.pack);

const DT = 1 / 60;

function tally(water: WaterKind, hour: number, bait: 'worms' | 'lures' | null, n = 6000, seed = 3) {
  const rng = new Rng(seed);
  const out = new Map<CatchId, number>();
  for (let i = 0; i < n; i++) {
    const id = rollCatch(rng.next(), water, hour, bait);
    out.set(id, (out.get(id) ?? 0) + 1);
  }
  const share = (pred: (id: CatchId) => boolean) => [...out].filter(([id]) => pred(id)).reduce((a, [, c]) => a + c, 0) / n;
  return { out, share };
}

describe('catch tables (seeded)', () => {
  it('each water has its own fish: tuna only in the bay, carp only in lakes, roach only in canals', () => {
    const sea = tally('sea', 12, 'lures');
    const lake = tally('lake', 12, 'worms');
    const canal = tally('canal', 12, 'worms');
    expect(sea.out.has('mackerel')).toBe(true);
    expect(sea.out.has('carp') || sea.out.has('roach') || sea.out.has('trout')).toBe(false);
    expect(lake.out.has('carp')).toBe(true);
    expect(lake.out.has('mackerel') || lake.out.has('tuna')).toBe(false);
    expect(canal.out.has('roach')).toBe(true);
    for (const w of Object.keys(CATCH_TABLE) as WaterKind[]) {
      const t = tally(w, 12, 'worms');
      // Common fish dominate, something rare turns up, valuables are rare, and junk happens.
      expect(t.share((id) => CATCHES[id].kind === 'fish')).toBeGreaterThan(0.6);
      expect(t.share((id) => CATCHES[id].kind === 'valuable')).toBeLessThan(0.03);
      expect(t.share((id) => CATCHES[id].kind === 'junk')).toBeGreaterThan(0.03);
    }
  });

  it('no bait mostly brings up junk; the right bait helps', () => {
    const bare = tally('river', 12, null);
    expect(bare.share((id) => CATCHES[id].kind === 'junk')).toBeGreaterThan(0.4);
    const lures = catchOdds('river', 12, 'lures').get('pike')!;
    const worms = catchOdds('river', 12, 'worms').get('pike')!;
    expect(lures).toBeGreaterThan(worms * 2);
    expect(pickBait('sea', 3, 3)).toBe('lures');
    expect(pickBait('lake', 3, 3)).toBe('worms');
    expect(pickBait('lake', 0, 2)).toBe('lures');
    expect(pickBait('lake', 0, 0)).toBe(null);
  });

  it('eels come out at night', () => {
    expect(catchOdds('canal', 2, 'worms').get('eel')!).toBeGreaterThan(catchOdds('canal', 13, 'worms').get('eel')! * 2);
  });

  it('a valuable turns up eventually, the same way for the same seed', () => {
    const a = tally('canal', 12, 'worms', 6000, 9);
    const b = tally('canal', 12, 'worms', 6000, 9);
    expect([...a.out]).toEqual([...b.out]);
    expect(a.share((id) => CATCHES[id].kind === 'valuable')).toBeGreaterThan(0);
  });

  it('bites come sooner with bait', () => {
    expect(biteDelay(0.5, 'worms')).toBeLessThan(biteDelay(0.5, null));
    expect(biteDelay(0, 'worms')).toBeGreaterThan(2);
  });
});

describe('shops', () => {
  it('bait & tackle sells a rod and bait; pawn shops stock used stuff that changes day to day', () => {
    const t = shopEntries('tackle', 'The Tackle Box');
    expect(t.some((e) => e.id === 'tool:rod')).toBe(true);
    expect(t.some((e) => e.id.startsWith('bait:'))).toBe(true);
    const a = pawnStock(10, 0);
    expect(a.length).toBe(6);
    expect(pawnStock(10, 0)).toEqual(a);
    let differs = false;
    for (let d = 1; d < 6; d++) if (JSON.stringify(pawnStock(10, d)) !== JSON.stringify(a)) differs = true;
    expect(differs).toBe(true);
    // Used guns are cheaper than new ones.
    const sim = new Simulation(3);
    const gun = shopEntries('gunstore', 'Bullseye Arms');
    for (let d = 0; d < 10; d++) {
      for (const e of pawnStock(3, d)) {
        const g = gun.find((x) => x.id === e.id);
        if (g) expect(e.price).toBeLessThan(g.price);
      }
    }
    expect(sim.locations.filter((l) => l.kind === 'tackle').length).toBeGreaterThanOrEqual(3);
    expect(sim.locations.filter((l) => l.kind === 'pawn').length).toBeGreaterThanOrEqual(3);
    expect(sim.locations.filter((l) => l.kind === 'fishmarket').length).toBe(1);
  });
});

type Priv = { buy(e: ShopEntry, l: GameLocation): void; sellEntries(b: 'pawn' | 'fishmonger'): ShopEntry[] };

describe('fishing in the simulation', () => {
  /** Stand on dry ground right at the edge of a canal, facing the water. */
  function atTheWater(sim: Simulation) {
    for (const w of sim.city.water) {
      if (w.kind !== 'canal') continue;
      const cx = (w.box.minX + w.box.maxX) / 2;
      const cz = (w.box.minZ + w.box.maxZ) / 2;
      if (!sim.city.waterAt(cx, cz) || sim.city.isBridge(cx, cz)) continue;
      // Walk north out of the water until dry, then a step further.
      for (let z = cz; z < cz + 40; z += 0.5) {
        if (sim.city.waterLevelAt(cx, z) === null) {
          const y = sim.city.groundHeight(cx, z + 1.2);
          sim.player.x = cx;
          sim.player.z = z + 1.2;
          sim.player.y = y;
          sim.player.heading = Math.PI; // facing -z: the water
          return true;
        }
      }
    }
    return false;
  }

  function hold(sim: Simulation, secs: number, extra: Partial<InputFrame> = {}) {
    for (let i = 0; i < secs * 60; i++) {
      sim.player.heading = Math.PI;
      sim.step({ ...emptyInput(), cameraYaw: Math.PI, ...extra }, DT);
    }
  }

  it('cast, wait for a bite, strike: the catch goes in your bag and uses a worm', () => {
    const sim = new Simulation(4);
    sim.peds = [];
    expect(atTheWater(sim)).toBe(true);
    kit(sim, { rod: true, worms: 5 });
    expect(sim.fishableWater()).toBe('canal');
    hold(sim, 1, { rob: true });
    expect(sim.fishing?.phase).toBe('wait');
    let t = 0;
    while (sim.fishing?.phase === 'wait' && t++ < 60 * 30) hold(sim, 1 / 60);
    expect(sim.fishing?.phase).toBe('bite');
    sim.step({ ...emptyInput(), rob: true }, DT);
    expect(sim.fishing).toBe(null);
    const total = Object.values(bag(sim)).reduce((a, b) => a + b, 0);
    expect(total).toBe(1);
    expect(countOf(sim.player.pack, 'worms')).toBe(4);
  });

  it('miss the bite and it gets away', () => {
    const sim = new Simulation(4);
    sim.peds = [];
    atTheWater(sim);
    kit(sim, { rod: true, worms: 5 });
    hold(sim, 1, { rob: true });
    let t = 0;
    while (sim.fishing && t++ < 60 * 40) hold(sim, 1 / 60);
    expect(sim.fishing).toBe(null);
    expect(Object.keys(bag(sim)).length).toBe(0);
  });
});

describe('selling and eating', () => {
  it('the fish market pays full price for fish; a pawn shop pays less but takes valuables and junk', () => {
    expect(sellPrice('seabass', 'fishmonger')).toBeGreaterThan(sellPrice('seabass', 'pawn'));
    expect(sellPrice('gold_ring', 'fishmonger')).toBe(0);
    expect(sellPrice('gold_ring', 'pawn')).toBeGreaterThan(300);
    const sim = new Simulation(6);
    const p = sim as unknown as Priv;
    kit(sim, { bag: { seabass: 2, gold_ring: 1, boot: 1 } });
    const pawn = sim.locations.find((l) => l.kind === 'pawn')!;
    // Be there (the added shops' clerks are only in while you're near).
    const goTo = (l: { x: number; z: number }) => {
      sim.player.x = l.x;
      sim.player.z = l.z;
      sim.step(emptyInput(), 1 / 60);
    };
    goTo(pawn);
    const rows = p.sellEntries('pawn');
    expect(rows.length).toBe(3);
    const cash0 = sim.cash;
    for (const r of rows) p.buy(r, pawn);
    expect(sim.cash).toBe(cash0 + sellPrice('seabass', 'pawn') * 2 + sellPrice('gold_ring', 'pawn'));
    expect(Object.keys(bag(sim)).length).toBe(0);
    // The fish market only wants the fish.
    kit(sim, { bag: { seabass: 2, gold_ring: 1 } });
    const fm = p.sellEntries('fishmonger');
    expect(fm.map((e) => e.id)).toEqual(['sell:seabass']);
    const market = sim.locations.find((l) => l.kind === 'fishmarket')!;
    goTo(market);
    p.buy(fm[0], market);
    expect(bag(sim)).toEqual({ gold_ring: 1 });
  });

  it('eating a fish fills you up; you cannot eat a boot', () => {
    const sim = new Simulation(6);
    kit(sim, { bag: { trout: 2, boot: 1 } });
    sim.player.hunger = 20;
    expect(sim.eat('trout')).toBe(true);
    expect(sim.player.hunger).toBe(20 + CATCHES.trout.food);
    expect(bag(sim).trout).toBe(1);
    expect(sim.eat('boot')).toBe(false);
    expect(bag(sim).boot).toBe(1);
    // Through a phone / UI action (the old Bag app's eat action still works).
    sim.step({ ...emptyInput(), action: { type: 'service', id: 'eat:trout' } }, DT);
    expect(bag(sim).trout).toBeUndefined();
  });

  it('rod, bait and the bag are saved', () => {
    const sim = new Simulation(6);
    kit(sim, { rod: true, worms: 7, bag: { pike: 1 } });
    const s = JSON.parse(JSON.stringify(sim.exportSave()));
    const b = new Simulation(6);
    b.importSave(s);
    expect(countOf(b.player.pack, 'rod')).toBe(1);
    expect(countOf(b.player.pack, 'worms')).toBe(7);
    expect(bag(b)).toEqual({ pike: 1 });
  });
});
