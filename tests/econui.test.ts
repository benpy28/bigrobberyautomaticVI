import { describe, expect, it } from 'vitest';
import { NITRO_REFUND, Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { weaponIndex } from '../src/player/player';
import { generateOffer, rideRefusal } from '../src/systems/jobs';
import { STORE_ITEMS } from '../src/systems/shop';
import { isItemId, itemUseless } from '../src/systems/inventory';
import { SPECS } from '../src/vehicle/specs';
import { Rng } from '../src/core/rng';
import { daylightSight, NIGHT_SIGHT, visibility, waterRoughness } from '../src/world/weather';
import { heliCanSee, HELI_SIGHT } from '../src/ai/heli';
import { stepBoat } from '../src/vehicle/boat';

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

describe('respawn', () => {
  it('killed, you wake up in the hospital nearest where you fell', () => {
    const sim = quiet(3);
    const hospitals = sim.locations.filter((l) => l.kind === 'hospital');
    expect(hospitals.length).toBeGreaterThan(1);
    for (const h of hospitals) {
      sim.player.x = h.x + 30;
      sim.player.z = h.z + 10;
      sim.death = { kind: 'flatlined', timer: 0.01 };
      step(sim);
      step(sim);
      expect(sim.death).toBeNull();
      expect(Math.hypot(sim.player.x - h.x, sim.player.z - h.z)).toBeLessThan(3);
    }
  });
});

describe('store robbery', () => {
  it('with the clerk dead nobody hands over the till (the register can still be emptied by hand)', () => {
    const sim = new Simulation(2);
    const store = sim.locations.find((l) => l.kind === 'store')!;
    sim.player.x = store.x;
    sim.player.z = store.z;
    sim.player.weapon = weaponIndex('pistol');
    step(sim);
    const clerk = sim.peds.find((p) => p.fixed && Math.hypot(p.fixed.x - store.building.clerk!.x, p.fixed.z - store.building.clerk!.z) < 0.5)!;
    expect(clerk).toBeDefined();
    clerk.alive = false;
    clerk.health = 0;
    clerk.mode = 'dead';
    const before = sim.cash;
    run(sim, 4, { rob: true });
    expect(sim.stats.robberies).toBe(0);
    expect(sim.robbing).toBeNull();
    expect(sim.cash).toBe(before);
  });
});

describe('items that would do nothing are kept', () => {
  it('pure rule', () => {
    expect(itemUseless('medkit', true, false, false)).not.toBeNull();
    expect(itemUseless('medkit', false, true, true)).toBeNull();
    expect(itemUseless('sandwich', false, true, false)).not.toBeNull();
    expect(itemUseless('coffee', false, false, true)).not.toBeNull();
    expect(itemUseless('hotdog', true, false, false)).toBeNull();
    expect(itemUseless('hotdog', true, true, false)).not.toBeNull();
    expect(itemUseless('protein', true, true, true)).toBeNull(); // a buff always does something
  });

  it('a first aid kit at full health, a sandwich when full, a coffee wide awake: not used up', () => {
    const sim = quiet();
    sim.player.pack = [{ id: 'medkit', n: 1 }, { id: 'sandwich', n: 1 }, { id: 'coffee', n: 1 }];
    sim.player.health = 100;
    sim.player.hunger = 100;
    sim.player.energy = 100;
    for (let i = 0; i < 3; i++) expect(sim.inventoryOp({ op: 'use', pack: i })).toBe(false);
    expect(sim.player.pack.map((s) => s.n)).toEqual([1, 1, 1]);
    sim.player.health = 40;
    expect(sim.inventoryOp({ op: 'use', pack: 0 })).toBe(true);
    expect(sim.player.health).toBe(100);
  });
});

describe('no nitro', () => {
  it('the canister is not sold or carried; an old save holding some is refunded', () => {
    expect(STORE_ITEMS.some((i) => (i.id as string) === 'nitro')).toBe(false);
    expect(isItemId('nitro')).toBe(false);
    const a = new Simulation(3);
    const save = JSON.parse(JSON.stringify(a.exportSave()));
    save.pack = [{ id: 'nitro', n: 2 }, { id: 'sandwich', n: 1 }];
    const b = new Simulation(3);
    const cash = b.cash;
    b.importSave(save);
    expect(b.cash).toBe(save.cash + 2 * NITRO_REFUND);
    expect(cash).toBeGreaterThanOrEqual(0);
    expect(b.player.pack).toEqual([{ id: 'sandwich', n: 1 }]);
  });
});

describe('jobs and stars, passenger rules', () => {
  function accept(sim: Simulation, kind: 'rideshare' | 'courier' | 'smuggle') {
    sim.jobOffers = [generateOffer(99, kind, sim.city, new Rng(5), { x: sim.player.x, z: sim.player.z })];
    step(sim, { action: { type: 'acceptJob', index: 0 } });
    return sim.activeJob!;
  }
  function arrive(sim: Simulation, p: { x: number; z: number }) {
    const v = sim.playerVehicle;
    if (v) {
      v.x = p.x;
      v.z = p.z;
      v.vx = v.vz = 0;
    }
    sim.player.x = p.x;
    sim.player.z = p.z;
    for (let i = 0; i < 10; i++) step(sim, { handbrake: true });
  }

  it('a legal gig (courier, rideshare) fails the moment you have stars; smuggling carries on', () => {
    const sim = quiet();
    accept(sim, 'courier');
    sim.wanted.setMinimum(1);
    step(sim);
    expect(sim.activeJob).toBeNull();
    const s2 = quiet();
    accept(s2, 'smuggle');
    s2.wanted.setMinimum(1);
    step(s2);
    expect(s2.activeJob?.kind).toBe('smuggle');
  });

  it('a fare will not get on a bike, into a police car, a tank or a burning car', () => {
    expect(rideRefusal(SPECS.sedan, false, false)).toBeNull();
    expect(rideRefusal(SPECS.sedan, true, false)).not.toBeNull();
    expect(rideRefusal(SPECS.cruiser, false, true)).not.toBeNull();
    expect(rideRefusal(SPECS.tank, false, false)).not.toBeNull();
    const bike = Object.values(SPECS).find((s) => s.body === 'bike')!;
    expect(rideRefusal(bike, false, false)).not.toBeNull();
    // In the sim: a police car at the kerb gets no passenger.
    const sim = quiet();
    const job = accept(sim, 'rideshare');
    const car = sim.spawnVehicle('cruiser', job.pickup.x, job.pickup.z, 0);
    car.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: car.id, timer: 0, jacking: false };
    arrive(sim, job.pickup);
    expect(sim.activeJob?.stage).toBe('pickup');
  });

  it('the passenger waits a little while you are out of the car, not in another car', () => {
    const sim = quiet();
    const job = accept(sim, 'rideshare');
    const car = sim.spawnVehicle('sedan', job.pickup.x, job.pickup.z, 0);
    car.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: car.id, timer: 0, jacking: false };
    arrive(sim, job.pickup);
    expect(sim.activeJob?.stage).toBe('deliver');
    // Out of the car for a few seconds: still on.
    car.driver = 'none';
    sim.mode = { mode: 'onFoot', vehicleId: null, timer: 0, jacking: false };
    run(sim, 5);
    expect(sim.activeJob?.stage).toBe('deliver');
    // Back in: still on. In another car: over.
    const other = sim.spawnVehicle('sedan', sim.player.x + 6, sim.player.z, 0);
    other.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: other.id, timer: 0, jacking: false };
    step(sim);
    expect(sim.activeJob).toBeNull();
  });
});

describe('night and weather', () => {
  it('night takes a quarter off how far people see you; dusk eases; day is full', () => {
    expect(daylightSight(0.5)).toBe(1);
    expect(daylightSight(0)).toBe(NIGHT_SIGHT);
    expect(daylightSight(23 / 24)).toBe(NIGHT_SIGHT);
    const dusk = daylightSight(20 / 24);
    expect(dusk).toBeGreaterThan(NIGHT_SIGHT);
    expect(dusk).toBeLessThan(1);
    const sim = quiet();
    sim.clock = 0.5;
    const day = sim.streetSight();
    sim.clock = 0.0;
    expect(sim.streetSight()).toBeCloseTo(day * NIGHT_SIGHT, 5);
  });

  it('a witness 34 m off sees you by day, not at night (witness range 40 m)', () => {
    const sim = quiet();
    const civSees = (sim as unknown as { civSees(p: unknown, c: boolean): number }).civSees.bind(sim);
    const p = sim.spawnPed(sim.player.x + 34, sim.player.z);
    sim.clock = 0.5;
    const day = civSees(p, true);
    sim.clock = 0;
    const night = civSees(p, true);
    expect(day).toBeGreaterThan(0);
    expect(night).toBe(-1);
  });

  it('fog cuts the helicopter crew\'s range', () => {
    const sim = quiet();
    const h = { x: sim.player.x, y: sim.player.y + 150, z: sim.player.z } as Parameters<typeof heliCanSee>[0];
    const clear = heliCanSee(h, sim.city, sim.player.x, sim.player.y, sim.player.z, true, 0, false, 1);
    const fog = heliCanSee(h, sim.city, sim.player.x, sim.player.y, sim.player.z, true, 0, false, visibility({ kind: 'fog', intensity: 1, timer: 1, wetness: 0 }));
    expect(HELI_SIGHT * 0.6).toBeLessThan(150);
    expect(clear).toBe(true);
    expect(fog).toBe(false);
  });

  it('rain on the bay: a slower, rougher boat', () => {
    expect(waterRoughness({ kind: 'rain', intensity: 1, timer: 1, wetness: 1 })).toBe(1);
    expect(waterRoughness({ kind: 'clear', intensity: 0, timer: 1, wetness: 0 })).toBe(0);
    const sim = quiet();
    const boat = sim.vehicles.find((v) => v.spec.kind === 'speedboat' && sim.moored.has(v.id))!;
    const top = (rough: number) => {
      const b = { ...boat, x: boat.x + 40, vx: 0, vz: 0 };
      for (let i = 0; i < 60 * 20; i++) {
        stepBoat(b, { throttle: 1, steer: 0, handbrake: false, boost: false }, DT, sim.city, i * DT, rough);
        b.x = boat.x + 40;
        b.z = boat.z;
      }
      return Math.hypot(b.vx, b.vz);
    };
    expect(top(1)).toBeLessThan(top(0) * 0.9);
  });
});
