import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { createVehicle, crashDamage, damage, stepVehicle } from '../src/vehicle/vehicle';
import { City } from '../src/world/city';
import { createPoliceUnit, FOLLOW_GAP, PoliceIntel, stepCopOnFoot, stepPoliceUnit } from '../src/ai/police';
import type { AiContext } from '../src/ai/context';
import type { PedState } from '../src/ai/peds';
import { Rng } from '../src/core/rng';
import type { Report } from '../src/systems/detection';
import { carriedCount, weaponIndex } from '../src/player/player';

const DT = 1 / 60;

/** Player driving north up a long avenue (no traffic, no people), a patrol car behind. */
function avenueChase(stars: number, gap = 25) {
  const sim = new Simulation(31);
  sim.peds = [];
  sim.vehicles = [];
  sim.police.clear();
  sim.traffic.clear();
  const road = sim.city.roadsX[22];
  const z = sim.city.roadsZ[4].c + 10;
  const car = sim.spawnVehicle('sedan', road.c - 4, z, 0);
  car.driver = 'player';
  sim.mode = { mode: 'driving', vehicleId: car.id, timer: 0, jacking: false };
  sim.player.x = car.x;
  sim.player.z = car.z;
  const cop = sim.spawnVehicle('cruiser', road.c - 4, z - gap, 0);
  cop.driver = 'police';
  const u = createPoliceUnit(cop.id, 'pursue', 0, 1, 1);
  sim.police.set(cop.id, u);
  sim.wanted.setMinimum(stars);
  sim.liveFix = true;
  sim.anonymous = false;
  return { sim, car, cop, u };
}

describe('crashes', () => {
  it('a crash never blows a car up on the spot: it burns first, then goes up', () => {
    const city = new City(3);
    const v = createVehicle(1, 'sedan', 0, 0, 0);
    crashDamage(v, 9999);
    expect(v.alive).toBe(true);
    expect(v.health).toBeGreaterThan(0);
    let t = 0;
    while (v.alive && t < 20) {
      stepVehicle(v, { throttle: 0, steer: 0, handbrake: true, boost: false }, DT, city);
      t += DT;
    }
    expect(v.alive).toBe(false);
    expect(t).toBeGreaterThan(5); // seconds to get out
    // Explosives still destroy at once.
    const w = createVehicle(2, 'sedan', 0, 0, 0);
    damage(w, 9999);
    expect(w.alive).toBe(false);
  });
});

describe('proportionate force', () => {
  const city = new City(1337);
  const cop = (): PedState => ({
    id: 1, role: 'cop', x: 0, z: 0, y: 0, vx: 0, vz: 0, heading: 0, from: 0, to: 0, mode: 'cop', timer: 0,
    threatX: 0, threatZ: 0, health: 90, alive: true, deadTime: 0, shirt: 0, pants: 0, skin: 0, phase: 0, walkSpeed: 1.4,
    fireCooldown: 0, muzzle: 0, wallet: 0, fixed: null, mugged: 0, brave: false, attackCd: 0, armed: false, fightTarget: -1,
  });
  const intel = (stars: number, dangerous: boolean): PoliceIntel => ({
    stars, liveFix: true, knownX: 0, knownZ: 20, playerSpeed: 10, playerVx: 0, playerVz: 10, playerHeading: 0, lethalFrom: 2, dangerous,
  });
  const shots = (stars: number, dangerous: boolean) => {
    const p = cop();
    const b = city.traffic.nodes[100];
    p.x = b.x;
    p.z = b.z;
    const ctx: AiContext = {
      city, time: 0, rng: new Rng(1), vehicles: [], peds: [p],
      player: { x: b.x, z: b.z + 15, vx: 0, vz: 10, heading: 0, vehicleId: 9, onFoot: false, alive: true },
    };
    let n = 0;
    for (let i = 0; i < 60 * 5; i++) if (stepCopOnFoot(p, ctx, intel(stars, dangerous), true, DT).shoot > 0) n++;
    return n;
  };

  it('officers do not shoot at an unarmed driver at 1-2 stars', () => {
    expect(shots(1, false)).toBe(0);
    expect(shots(2, false)).toBe(0);
  });

  it('they do once the suspect is dangerous, or at 3 stars', () => {
    expect(shots(2, true)).toBeGreaterThan(0);
    expect(shots(3, true)).toBeGreaterThan(0);
  });

  it('the simulation only calls a suspect dangerous with a gun out, recent shooting or a killing', () => {
    const { sim } = avenueChase(2);
    expect(sim.isDangerous()).toBe(false);
    sim.violentAt = sim.time;
    expect(sim.isDangerous()).toBe(true);
    sim.violentAt = sim.time - 200;
    expect(sim.isDangerous()).toBe(false);
    sim.wanted.setMinimum(3);
    expect(sim.isDangerous()).toBe(true);
  });
});

describe('getting out and back in', () => {
  it('officers stay in the car while the suspect is pulling away, and get out once they really stop', () => {
    const { sim, car, u } = avenueChase(1, 12);
    car.vz = 2; // creeping off
    for (let i = 0; i < 60; i++) sim.step(emptyInput(), DT);
    expect(u.crewOut).toBe(false);
    car.vx = car.vz = 0;
    for (let i = 0; i < 60 * 5; i++) sim.step({ ...emptyInput(), handbrake: true }, DT);
    expect(u.crewOut).toBe(true);
  });

  it('when the suspect drives off, the crew runs back, gets in and carries on the chase', () => {
    const { sim, car, cop, u } = avenueChase(1, 12);
    const crimes: string[] = [];
    sim.bus.on('crime', (e) => crimes.push(e.crime));
    car.vx = car.vz = 0;
    // Wait for them to get out, then go before they reach the door.
    for (let i = 0; i < 60 * 5 && !u.crewOut; i++) sim.step({ ...emptyInput(), handbrake: true }, DT);
    expect(u.crewOut).toBe(true);
    const crew = sim.peds.filter((p) => sim.copCar.get(p.id) === cop.id);
    expect(crew.length).toBe(2);
    // Floor it.
    let back = -1;
    for (let i = 0; i < 60 * 10; i++) {
      // Pull away up the avenue, holding about 14 m/s.
      sim.step({ ...emptyInput(), moveZ: Math.hypot(car.vx, car.vz) < 14 ? 1 : 0 }, DT);
      if (back < 0 && !u.crewOut) back = i * DT;
    }
    expect(crimes).toEqual([]); // driving off past the officers hurt nobody
    expect(back).toBeGreaterThan(0);
    expect(back).toBeLessThan(8);
    expect(sim.peds.some((p) => crew.includes(p))).toBe(false); // they're in the car, not left standing
    expect(Math.hypot(cop.vx, cop.vz)).toBeGreaterThan(5); // and after you
  });

  it('when the chase is over, nobody is left standing in the street', () => {
    const { sim, car, cop, u } = avenueChase(1, 12);
    car.vx = car.vz = 0;
    for (let i = 0; i < 60 * 5 && !u.crewOut; i++) sim.step({ ...emptyInput(), handbrake: true }, DT);
    expect(u.crewOut).toBe(true);
    sim.wanted.clear();
    for (let i = 0; i < 60 * 8; i++) sim.step(emptyInput(), DT);
    expect(u.crewOut).toBe(false);
    expect(sim.peds.filter((p) => p.role === 'cop' && p.alive).length).toBe(0);
    expect(u.mode).toBe('leave');
    expect(cop.alive).toBe(true);
  });
});

describe('following distance', () => {
  it('below 3 stars the patrol shadows your car instead of tailgating it', () => {
    const { sim, car, cop } = avenueChase(1, 30);
    let minGap = Infinity;
    for (let i = 0; i < 60 * 12; i++) {
      // Cruise at 15 m/s, braking hard now and then.
      car.vz = i % 240 < 200 ? 15 : Math.max(0, car.vz - 0.4);
      car.vx = 0;
      sim.step(emptyInput(), DT);
      if (i > 60 * 3) minGap = Math.min(minGap, Math.hypot(cop.x - car.x, cop.z - car.z));
    }
    expect(minGap).toBeGreaterThan(FOLLOW_GAP * 0.45);
    expect(minGap).toBeLessThan(40); // still on you
    expect(sim.wanted.stars).toBe(1); // and nobody rammed anybody
  });

  it('pursuers never use nitro', () => {
    const city = new City(1337);
    const a = city.nodeAt[0][0];
    const n = city.traffic.nodes[a];
    const v = createVehicle(1, 'interceptor', n.x, n.z, 0);
    const u = createPoliceUnit(1, 'pursue', a, city.traffic.neighbours(a)[0], 1);
    const ctx: AiContext = {
      city, time: 0, rng: new Rng(3), vehicles: [v], peds: [],
      player: { x: n.x + 300, z: n.z, vx: 30, vz: 0, heading: Math.PI / 2, vehicleId: 9, onFoot: false, alive: true },
    };
    for (let i = 0; i < 300; i++) {
      const act = stepPoliceUnit(u, v, ctx, { stars: 4, liveFix: true, knownX: n.x + 300, knownZ: n.z, playerSpeed: 30, playerVx: 30, playerVz: 0, playerHeading: Math.PI / 2 }, DT);
      expect(act.input.boost).toBe(false);
      stepVehicle(v, act.input, DT, city);
    }
  });
});

describe('reports', () => {
  it('a caller who saw you leave says which way you went: the search moves ahead of you', () => {
    const { sim, car } = avenueChase(0);
    sim.police.clear();
    sim.wanted.setMinimum(2);
    sim.liveFix = false;
    // Lost sight a while ago at the start of the avenue.
    for (let i = 0; i < 60; i++) {
      car.vz = 20;
      sim.step(emptyInput(), DT);
    }
    const x = car.x;
    const z = car.z;
    const report: Report = { source: 'witness', incidents: [{ id: 999, crime: 'carjack', x, z, time: sim.time, reported: true }], x, z, described: true };
    (sim as unknown as { applyReport(r: Report): void }).applyReport(report);
    for (let i = 0; i < 60 * 4; i++) {
      car.vz = 20;
      sim.step(emptyInput(), DT);
    }
    const c = sim.searchCentre();
    expect(c.z - z).toBeGreaterThan(40); // pushed north, the way you were heading
  });

  it('a heard-only call gives no direction', () => {
    const { sim, car } = avenueChase(0);
    sim.police.clear();
    sim.wanted.setMinimum(1);
    sim.liveFix = false;
    for (let i = 0; i < 60; i++) {
      car.vz = 20;
      sim.step(emptyInput(), DT);
    }
    const x = car.x;
    const z = car.z;
    (sim as unknown as { applyReport(r: Report): void }).applyReport({ source: 'witness', incidents: [{ id: 998, crime: 'gunfire', x, z, time: sim.time, reported: true }], x, z, described: false });
    for (let i = 0; i < 60 * 4; i++) {
      car.vz = 20;
      sim.step(emptyInput(), DT);
    }
    expect(Math.abs(sim.searchCentre().z - z)).toBeLessThan(5);
  });
});

describe('your sidearm', () => {
  it('you start with a pistol (holstered)', () => {
    const sim = new Simulation(4);
    expect(sim.player.slots.filter((g) => g === weaponIndex('pistol')).length).toBe(1);
    expect(sim.player.weapon).toBe(0);
  });

  it('after an arrest that took every gun, or loading such a save, you still have a pistol', () => {
    const sim = new Simulation(4);
    const save = sim.exportSave();
    // An old-format save (no slots / locker) that owns nothing but fists.
    save.owned = save.owned.map((_o, i) => i === 0);
    save.carried = save.carried!.map((_o, i) => i === 0);
    delete save.slots;
    delete save.locker;
    const fresh = new Simulation(4);
    fresh.importSave(save);
    expect(carriedCount(fresh.player)).toBe(1);
    // Arrested with it on you: confiscated, then the spare comes out again.
    fresh.death = { kind: 'cuffed', timer: 0.01 };
    fresh.step(emptyInput(), DT);
    expect(fresh.death).toBeNull();
    expect(carriedCount(fresh.player)).toBe(1);
  });
});
