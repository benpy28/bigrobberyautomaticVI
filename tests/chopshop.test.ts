import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { Rng } from '../src/core/rng';
import {
  carCondition, colourName, fillsOrder, handOverCheck, makeOrder, orderBase, orderPay, parseOrder, pickChopShops, STRIP_COOLDOWN, stripPay,
} from '../src/systems/chopShop';
import { SPECS } from '../src/vehicle/specs';
import type { VehicleState } from '../src/vehicle/vehicle';

const DT = 1 / 60;
const step = (sim: Simulation, f: Partial<InputFrame> = {}) => sim.step({ ...emptyInput(), ...f }, DT);

function freshSim(seed = 41) {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  return sim;
}

/** Put the player at the wheel of a car parked at a chop shop's door. */
function atDoor(sim: Simulation, v: VehicleState, shop = 0) {
  const sh = sim.chop.shops[shop];
  v.x = sh.x;
  v.z = sh.z;
  v.vx = v.vz = 0;
  v.y = sim.city.groundHeight(sh.x, sh.z);
  v.driver = 'player';
  sim.mode = { mode: 'driving', vehicleId: v.id, timer: 0, jacking: false };
  sim.player.x = v.x;
  sim.player.z = v.z;
  step(sim, { handbrake: true });
}

function holdE(sim: Simulation, s = 2) {
  for (let i = 0; i < 60 * s; i++) step(sim, { rob: true, handbrake: true });
}

describe('chop shop (pure)', () => {
  const sim = new Simulation(41);
  it('one or two garages in the docks, on a road, not a shop or a den', () => {
    const shops = pickChopShops(sim.city, new Set(sim.contracts.dens.map((d) => d.building)));
    expect(shops.length).toBeGreaterThanOrEqual(1);
    for (const s of shops) {
      expect(sim.city.buildings[s.building].district).toBe('harbor');
      expect(sim.city.locations.some((l) => l.building === sim.city.buildings[s.building])).toBe(false);
    }
  });

  it('colour names', () => {
    expect(colourName(0xffffff)).toBe('white');
    expect(colourName(0x0b0c10)).toBe('black');
    expect(colourName(0xc1121f)).toBe('red');
    expect(colourName(0x3a5a8c)).toBe('blue');
    expect(colourName(0x6f7b85)).toBe('grey');
    expect(colourName(0xfff04f)).toBe('yellow');
  });

  it('pay goes with the car and its state; hot plates pay half; a wreck still pays a little', () => {
    const fresh = orderPay('supercar', 1, false);
    expect(fresh).toBe(orderBase('supercar'));
    expect(orderPay('supercar', 1, true)).toBe(Math.round(fresh / 2 / 10) * 10);
    expect(orderPay('supercar', 0.5, false)).toBeLessThan(fresh * 0.5);
    expect(orderPay('supercar', 0, false)).toBeGreaterThan(0);
    expect(orderPay('luxury', 1, false)).toBeGreaterThan(orderPay('electric', 1, false) * 0.5);
    expect(stripPay('sedan', 1, false)).toBeLessThan(orderPay('sedan', 1, false) + 1000);
    expect(stripPay('sedan', 1, false)).toBeLessThan(1000);
    const v = { health: 50, spec: { maxHealth: 100 }, parts: SPECS.sedan.colors.map(() => 0) };
    expect(carCondition(v)).toBeCloseTo(0.35 + 0.3, 1);
  });

  it('what the door says: police cars never, nothing while wanted, strip jobs wait for the cooldown', () => {
    const o = makeOrder(new Rng(4), sim.curbSpotList(), { x: 0, z: 0 }, () => 'X')!;
    expect(o).not.toBeNull();
    expect(Math.hypot(o.x, o.z)).toBeGreaterThan(240);
    expect(fillsOrder(o, o.kind, o.paint)).toBe(true);
    expect(handOverCheck(o, o.kind, o.paint, 0, 0)).toBe('order');
    expect(handOverCheck(o, o.kind, o.paint, 1, 0)).toBe('wanted');
    expect(handOverCheck(o, 'cruiser', 0xffffff, 0, 0)).toBe('refused');
    expect(handOverCheck(o, 'microcar', 0xffbe0b, 0, 0)).toBe('strip');
    expect(handOverCheck(o, 'microcar', 0xffbe0b, 0, 30)).toBe('busy');
    expect(parseOrder(JSON.parse(JSON.stringify(o)))).toEqual(o);
    expect(parseOrder({ kind: 'nope' })).toBeNull();
  });
});

describe('chop shop in the game', () => {
  it('an order comes in, the car is parked out of sight near its kerb, delivered clean it pays in full', () => {
    const sim = freshSim();
    sim.chop.nextOrder = 0;
    for (let i = 0; i < 30; i++) step(sim);
    const o = sim.chop.order!;
    expect(o).not.toBeNull();
    expect(sim.objectiveLine()).toMatch(/Order: a /);
    expect(sim.jobMarker()).toBeNull(); // not until you've seen it
    // Go near it, looking away.
    sim.player.x = o.x + 120;
    sim.player.z = o.z;
    for (let i = 0; i < 60 && sim.chop.orderCar < 0; i++) step(sim, { cameraYaw: Math.PI / 2 });
    const car = sim.vehicleById(sim.chop.orderCar)!;
    expect(car).toBeDefined();
    expect(car.spec.kind).toBe(o.kind);
    expect(car.id).toBeGreaterThanOrEqual(3_000_000);
    // Far from you it stays put (no despawn).
    for (let i = 0; i < 120; i++) step(sim, { cameraYaw: Math.PI / 2 });
    expect(sim.vehicleById(car.id)).toBe(car);
    atDoor(sim, car);
    expect(sim.activityPrompt()).toMatch(/deliver/);
    const cash = sim.cash;
    holdE(sim);
    expect(sim.cash).toBe(cash + orderPay(o.kind, 1, false));
    expect(sim.chop.order).toBeNull();
    expect(sim.mode.mode).toBe('onFoot');
    expect(sim.vehicleById(car.id)).toBeNull();
  }, 60000);

  it('a hot car pays half; wanted, the door stays shut; police cars never', () => {
    const sim = freshSim();
    sim.chop.nextOrder = 0;
    for (let i = 0; i < 30; i++) step(sim);
    const o = sim.chop.order!;
    const car = sim.spawnVehicle(o.kind, 0, 0, 0, o.paint);
    sim.hotVehicles.add(car.id);
    atDoor(sim, car);
    // Wanted: refused.
    sim.wanted.setMinimum(1);
    const cash = sim.cash;
    holdE(sim);
    expect(sim.cash).toBe(cash);
    expect(sim.activityPrompt()).toMatch(/cops/);
    sim.wanted.clear();
    holdE(sim);
    expect(sim.cash).toBe(cash + orderPay(o.kind, 1, true));
    // A police car: no.
    const cop = sim.spawnVehicle('cruiser', 0, 0, 0);
    atDoor(sim, cop);
    const c2 = sim.cash;
    holdE(sim);
    expect(sim.cash).toBe(c2);
    expect(sim.mode.mode).toBe('driving');
  }, 60000);

  it('strips any car for a little, then the shop is full for a while', () => {
    const sim = freshSim();
    sim.chop.order = null;
    sim.chop.nextOrder = 1e9;
    const a = sim.spawnVehicle('sedan', 0, 0, 0, 0xeeeeee);
    atDoor(sim, a);
    const cash = sim.cash;
    holdE(sim);
    expect(sim.cash).toBe(cash + stripPay('sedan', 1, false));
    expect(sim.chop.strip[0]).toBeGreaterThan(STRIP_COOLDOWN - 5);
    const b = sim.spawnVehicle('sedan', 0, 0, 0, 0xeeeeee);
    atDoor(sim, b);
    holdE(sim);
    expect(sim.cash).toBe(cash + stripPay('sedan', 1, false));
    expect(sim.activityPrompt()).toMatch(/full/);
  }, 60000);

  it('the order and the cooldowns are saved', () => {
    const sim = freshSim();
    sim.chop.nextOrder = 0;
    for (let i = 0; i < 30; i++) step(sim);
    sim.chop.strip[0] = 123;
    const b = freshSim();
    b.importSave(JSON.parse(JSON.stringify(sim.exportSave())));
    expect(b.chop.order).toEqual(sim.chop.order);
    expect(b.chop.strip[0]).toBe(123);
    expect(b.contactRows().some((r) => r.tag === 'ORDER')).toBe(true);
  }, 60000);
});
