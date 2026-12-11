import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, type InputFrame } from '../src/core/input';
import { garageRefusal, garageSpaces, homePremium, loadCars, pickGarage, saveCars, type OwnedCar } from '../src/systems/garage';
import { SPECS } from '../src/vehicle/specs';
import type { ShopEntry } from '../src/systems/shop';

const DT = 1 / 60;
const step = (sim: Simulation, f: Partial<InputFrame> = {}) => sim.step({ ...emptyInput(), ...f }, DT);
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) step(sim, f);
};

function quiet(seed = 41) {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  return sim;
}

/** Buy the first home listed (cash enough), returning its building. */
function buyHome(sim: Simulation, which = 0): number {
  const l = sim.homeListings()[which];
  sim.bank = 10_000_000;
  step(sim, { action: { type: 'service', id: `buyHome:${l.building}` } });
  expect(sim.homes.has(l.building)).toBe(true);
  return l.building;
}

function buyCar(sim: Simulation, kind = 'sedan') {
  const l = sim.locations.find((x) => x.kind === 'dealership')!;
  sim.cash = 1_000_000;
  const entry: ShopEntry = { id: `car:${kind}`, label: SPECS[kind as 'sedan'].label, price: 2500, detail: '' };
  (sim as unknown as { buy(e: ShopEntry, l: unknown): void }).buy(entry, l);
  return l;
}

describe('garage (pure)', () => {
  it('pricier homes hold more cars', () => {
    expect(garageSpaces(homePremium('docks'))).toBe(1);
    expect(garageSpaces(homePremium('strip'))).toBe(2);
    expect(garageSpaces(homePremium('heights'))).toBe(2);
    expect(garageSpaces(homePremium('downtown'))).toBe(3);
  });

  it('a new car goes to the nearest home with a space, else the lot', () => {
    const homes = [{ building: 5, spaces: 1, x: 100, z: 0 }, { building: 9, spaces: 2, x: 400, z: 0 }];
    const car = (garage: number): OwnedCar => ({ kind: 'sedan', color: 0, garage, health: 1, fuel: 1, vehicleId: -1 });
    expect(pickGarage([], homes, { x: 0, z: 0 }, 77)).toBe(5);
    expect(pickGarage([car(5)], homes, { x: 0, z: 0 }, 77)).toBe(9);
    expect(pickGarage([car(5), car(9), car(9)], homes, { x: 0, z: 0 }, 77)).toBe(77);
  });

  it('only ordinary road cars go in a garage', () => {
    expect(garageRefusal(SPECS.sedan, false, false)).toBeNull();
    expect(garageRefusal(SPECS.sedan, false, true)).toMatch(/stolen/);
    expect(garageRefusal(SPECS.cruiser, true, false)).toMatch(/police/);
    expect(garageRefusal(SPECS.tank, false, false)).not.toBeNull();
    expect(garageRefusal(SPECS.bus, false, false)).not.toBeNull();
  });

  it('save round trip, junk dropped', () => {
    const cars: OwnedCar[] = [{ kind: 'sports', color: 0xff2fa8, garage: 3, health: 0.5, fuel: 0.25, vehicleId: 12 }];
    const back = loadCars(JSON.parse(JSON.stringify([...saveCars(cars), { kind: 'spaceship', garage: 1 }, { kind: 'sedan', garage: 99999 }])), (k) => k in SPECS, 100);
    expect(back).toEqual([{ ...cars[0], vehicleId: -1 }]);
  });
});

describe('cars you own', () => {
  it('a bought car lives in your home garage: gone from the world it is back there, and it is put at its space as you come by', () => {
    const sim = quiet();
    const home = buyHome(sim);
    buyCar(sim);
    expect(sim.ownedCars.length).toBe(1);
    const c = sim.ownedCars[0];
    expect(c.garage).toBe(home);
    // Left behind and gone from the world: back in its garage.
    sim.removeVehicle(c.vehicleId);
    run(sim, 0.6);
    expect(c.vehicleId).toBe(-1);
    // Walk up to your space: it's there.
    const sp = sim.garageSpots(home)[0];
    sim.player.x = sp.x + 5;
    sim.player.z = sp.z;
    run(sim, 1);
    const v = sim.vehicleById(c.vehicleId)!;
    expect(v).toBeTruthy();
    expect(v.spec.kind).toBe('sedan');
    expect(Math.hypot(v.x - sp.x, v.z - sp.z)).toBeLessThan(1);
    expect(sim.keyed.has(v.id)).toBe(true);
  });

  it('wrecked, it is written off', () => {
    const sim = quiet();
    buyHome(sim);
    buyCar(sim);
    const v = sim.vehicleById(sim.ownedCars[0].vehicleId)!;
    v.alive = false;
    run(sim, 0.6);
    expect(sim.ownedCars.length).toBe(0);
  });

  it('a car you drive up to your home kerb can be kept (hold E); a police car cannot', () => {
    const sim = quiet();
    const home = buyHome(sim);
    const sp = sim.garageSpots(home)[0];
    const car = sim.spawnVehicle('hatch', sp.x, sp.z, sp.heading);
    car.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: car.id, timer: 0, jacking: false };
    sim.player.x = sp.x;
    sim.player.z = sp.z;
    step(sim, { handbrake: true });
    expect(sim.nearService?.kind).toBe('garage');
    run(sim, 1.5, { rob: true, handbrake: true });
    expect(sim.ownedCars.map((c) => c.vehicleId)).toEqual([car.id]);
    const s2 = quiet();
    const h2 = buyHome(s2);
    const sp2 = s2.garageSpots(h2)[0];
    const cop = s2.spawnVehicle('cruiser', sp2.x, sp2.z, sp2.heading);
    cop.driver = 'player';
    s2.mode = { mode: 'driving', vehicleId: cop.id, timer: 0, jacking: false };
    s2.player.x = sp2.x;
    s2.player.z = sp2.z;
    run(s2, 1.5, { rob: true, handbrake: true });
    expect(s2.ownedCars.length).toBe(0);
  });

  it('the kerb spaces of your garage are kept free of the street parking', () => {
    const sim = quiet();
    const home = buyHome(sim);
    const sp = sim.garageSpots(home).filter((x) => x.si >= 0);
    const sp0 = sim.garageSpots(home)[0];
    sim.player.x = sp0.x + 30;
    sim.player.z = sp0.z;
    run(sim, 3);
    for (const s of sp) expect(sim.vehicles.some((v) => sim.parked.has(v.id) && Math.hypot(v.x - s.x, v.z - s.z) < 2)).toBe(false);
  });
});

describe('saves', () => {
  it('not while wanted, dead or holding hot money', () => {
    const sim = quiet();
    expect(sim.canSave()).toBe(true);
    sim.wanted.setMinimum(1);
    expect(sim.canSave()).toBe(false);
    sim.wanted.clear();
    sim.addHotCash(500, 'test');
    expect(sim.canSave()).toBe(false);
  });

  it('keeps where you were, your cars and your home; another city ignores the position', () => {
    const a = quiet();
    const home = buyHome(a);
    buyCar(a, 'sports');
    const n = a.city.peds.nodes[Math.floor(a.city.peds.nodes.length / 3)];
    a.player.x = n.x;
    a.player.z = n.z;
    a.player.y = a.city.groundHeight(n.x, n.z);
    const save = JSON.parse(JSON.stringify(a.exportSave()));
    const b = quiet();
    b.importSave(save);
    expect(b.player.x).toBeCloseTo(n.x, 3);
    expect(b.player.z).toBeCloseTo(n.z, 3);
    expect(b.homes.has(home)).toBe(true);
    expect(b.ownedCars.map((c) => [c.kind, c.garage, c.vehicleId])).toEqual([['sports', home, -1]]);
    const other = new Simulation(7);
    const x0 = other.player.x;
    other.importSave(save);
    expect(other.player.x).toBe(x0);
  });

  it('a save in a car puts you on the pavement nearest it; asleep at home wakes you at your bed', () => {
    const a = quiet();
    const car = a.spawnVehicle('sedan', a.player.x + 4, a.player.z, 0);
    car.driver = 'player';
    a.mode = { mode: 'driving', vehicleId: car.id, timer: 0, jacking: false };
    const pos = a.exportSave().pos!;
    const n = a.city.peds.nodes[a.city.peds.nearest(a.px, a.pz)];
    expect([pos.x, pos.z]).toEqual([n.x, n.z]);
    // Sleep in your own bed: the save wakes you there.
    const s = quiet();
    const home = buyHome(s);
    const bed = s.bedOf(home);
    s.mode = { mode: 'onFoot', vehicleId: null, timer: 0, jacking: false };
    s.player.x = bed.x;
    s.player.z = bed.z;
    s.player.y = s.city.buildings[home].base;
    run(s, 1.5, { rob: true });
    const p2 = s.exportSave().pos!;
    expect(p2.bed).toBe(home);
    expect(Math.hypot(p2.x - bed.x, p2.z - bed.z)).toBeLessThan(0.01);
  });
});

describe('sleeping moves the world on', () => {
  it('8 hours: the weather, the tills, the heists and the chop shops move on with the clock', () => {
    const s = quiet();
    const home = buyHome(s);
    const bed = s.bedOf(home);
    s.player.x = bed.x;
    s.player.z = bed.z;
    s.player.y = s.city.buildings[home].base;
    const store = s.locations.find((l) => l.kind === 'store')!;
    store.cooldown = 200;
    const t = s.heists.targets[0];
    s.heists.again.set(t.kind, s.time + 200);
    s.chop.nextOrder = 250;
    s.player.buffs.disguise = 100;
    const time0 = s.time;
    const clock0 = s.clock;
    run(s, 1.5, { rob: true });
    expect(s.time - time0).toBeGreaterThan(300);
    expect((s.clock - clock0 + 1) % 1).toBeCloseTo(8 / 24, 1);
    expect(store.cooldown).toBe(0);
    expect(s.heists.ready(t.kind)).toBe(true);
    expect(s.chop.nextOrder).toBeLessThan(5);
    expect(s.player.buffs.disguise).toBe(0);
  });
});
