import { describe, expect, it } from 'vitest';
import { pedRunOverDamage, Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { weaponIndex } from '../src/player/player';
import { strikeDamage, strikeKnocksDown, strikePath, StreetProps } from '../src/world/knockdown';
import type { City } from '../src/world/city';

const DT = 1 / 60;

function empty(seed = 12): Simulation {
  const sim = new Simulation(seed);
  sim.peds = [];
  sim.vehicles = [];
  sim.police.clear();
  sim.traffic.clear();
  return sim;
}

function street(sim: Simulation) {
  const road = sim.city.roadsX[20];
  return { x: road.c, z: sim.city.roadsZ[11].c + 25 };
}

function spy(sim: Simulation): string[] {
  const crimes: string[] = [];
  const orig = sim.crime.bind(sim);
  sim.crime = (c, ...rest) => {
    crimes.push(c);
    orig(c, ...rest);
  };
  return crimes;
}

describe('people knocked off their feet', () => {
  it('a car at 30 km/h floors someone who survives; they lie there, then get up and run', () => {
    const sim = empty();
    const s = street(sim);
    sim.player.x = s.x + 40;
    sim.player.z = s.z;
    const p = sim.spawnPed(s.x, s.z);
    p.health = 400;
    p.mode = 'walk';
    const car = sim.spawnVehicle('sedan', s.x, s.z - 2.6, 0);
    car.y = sim.city.groundHeight(car.x, car.z);
    car.vz = 8.5;
    car.driver = 'npc';
    sim.step(emptyInput(), DT);
    car.vx = car.vz = 0;
    expect(p.alive).toBe(true);
    expect(p.down ?? 0).toBeGreaterThan(1);
    // While down they don't walk off (only slide to a stop).
    const x0 = p.x;
    const z0 = p.z;
    for (let i = 0; i < 40; i++) sim.step(emptyInput(), DT);
    expect(p.down ?? 0).toBeGreaterThan(0);
    const slid = Math.hypot(p.x - x0, p.z - z0);
    for (let i = 0; i < 20; i++) sim.step(emptyInput(), DT);
    expect(Math.hypot(p.x - x0, p.z - z0) - slid).toBeLessThan(0.6);
    // Up again within a few seconds, and away.
    for (let i = 0; i < 60 * 5 && (p.down ?? 0) > 0; i++) sim.step(emptyInput(), DT);
    expect(p.down ?? 0).toBe(0);
    expect(p.mode).toBe('flee');
  });

  it('someone left badly hurt stays down', () => {
    const sim = empty();
    const s = street(sim);
    const p = sim.spawnPed(s.x, s.z);
    p.health = 70;
    p.maxHealth = 100;
    const car = sim.spawnVehicle('sedan', s.x, s.z - 2.6, 0);
    car.y = sim.city.groundHeight(car.x, car.z);
    car.vz = 7.5; // 45 damage: 25 left of 100
    sim.step(emptyInput(), DT);
    expect(p.alive).toBe(true);
    expect(p.down ?? 0).toBeGreaterThan(15);
  });

  it('a bat swing sends someone flying and floors them', () => {
    const sim = empty();
    const s = street(sim);
    sim.player.x = s.x;
    sim.player.z = s.z;
    sim.player.heading = 0;
    sim.player.owned[weaponIndex('bat')] = sim.player.carried[weaponIndex('bat')] = true;
    sim.player.weapon = weaponIndex('bat');
    const p = sim.spawnPed(s.x, s.z + 1.5);
    p.health = 300;
    p.brave = false;
    p.armed = false;
    sim.step({ ...emptyInput(), cameraYaw: 0, aimYaw: 0, fire: true, firePressed: true }, DT);
    expect(p.health).toBeLessThan(300);
    expect(p.down ?? 0).toBeGreaterThan(1);
    expect(p.vz).toBeGreaterThan(4);
  });
});

describe('a slow nudge with a car is not a killing', () => {
  it('hits once a second, a bruise at walking pace, one charge per incident', () => {
    expect(pedRunOverDamage(2)).toBe(3);
    expect(pedRunOverDamage(10)).toBe(60);
    const sim = empty();
    const s = street(sim);
    const p = sim.spawnPed(s.x, s.z);
    p.mode = 'cower';
    p.timer = 99;
    const car = sim.spawnVehicle('sedan', s.x, s.z - 2.7, 0);
    car.y = sim.city.groundHeight(car.x, car.z);
    sim.mode = { mode: 'driving', vehicleId: car.id, timer: 0, jacking: false };
    car.driver = 'player';
    sim.player.x = car.x;
    sim.player.z = car.z;
    const crimes = spy(sim);
    const h0 = p.health;
    // Creep into them at ~3 m/s for two seconds (pushing them along).
    for (let i = 0; i < 120; i++) {
      car.vx = 0;
      car.vz = 3;
      sim.step(emptyInput(), DT);
    }
    expect(p.alive).toBe(true);
    expect(h0 - p.health).toBeLessThan(15);
    expect(crimes.filter((c) => c === 'pedHit').length).toBe(1);
  });
});

describe('thrown furniture and falling poles hurt people', () => {
  it('damage by mass and speed; heavy things knock you down', () => {
    expect(strikeDamage(20, 2)).toBe(0);
    expect(strikeDamage(20, 10)).toBeLessThan(6);
    expect(strikeDamage(150, 10)).toBeGreaterThan(25);
    expect(strikeKnocksDown(150, 8)).toBe(true);
    expect(strikeKnocksDown(20, 8)).toBe(false);
    const sp = new StreetProps({ props: [{ kind: 'lamp', x: 0, z: 0, rot: 0 }] } as unknown as City);
    const path = strikePath(sp.items[0], { t: 0, dx: 1, dz: 0, how: 'bend', speed: 0, rx: 0, rz: 0 });
    expect(path).not.toBeNull();
    expect(path!.bx).toBeGreaterThan(4);
  });

  it('a bench you sent flying with your car hurts the person it hits (your crime); a blast-thrown one that is not yours is nobody\'s', () => {
    const sim = empty();
    const s = street(sim);
    const p = sim.spawnPed(s.x + 5, s.z);
    p.health = 200;
    const crimes = spy(sim);
    sim.strikeAlong(s.x, s.z, s.x + 10, s.z, 1.3, 150, 10, 'car');
    expect(p.health).toBeLessThan(200);
    expect(p.down ?? 0).toBeGreaterThan(0);
    expect(crimes).toContain('pedHit');
    const q = sim.spawnPed(s.x + 5, s.z + 0.5);
    const hq = q.health;
    const n = crimes.length;
    sim.strikeAlong(s.x, s.z, s.x + 10, s.z, 1.3, 20, 9, null);
    expect(q.health).toBeLessThan(hq);
    expect(crimes.length).toBe(n);
  });

  it('a car part flying off in a crash hurts someone in its way', () => {
    const sim = empty();
    const s = street(sim);
    sim.player.x = s.x - 20;
    sim.player.z = s.z;
    const p = sim.spawnPed(s.x + 1, s.z);
    p.y = sim.city.groundHeight(p.x, p.z);
    const h0 = p.health;
    const car = sim.spawnVehicle('sedan', s.x - 10, s.z, Math.PI / 2);
    car.shed.push(0);
    sim.debris.collect(car);
    const d = sim.debris.list[0];
    d.x = s.x;
    d.z = s.z;
    d.y = p.y + 0.5;
    d.vx = 16;
    d.vz = 0;
    d.vy = 0;
    sim.step(emptyInput(), DT);
    sim.step(emptyInput(), DT);
    expect(p.health).toBeLessThan(h0);
  });
});
