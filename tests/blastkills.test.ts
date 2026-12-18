import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { GANG_HOSTILE } from '../src/world/gangs';
import { createHelicopter, type Helicopter } from '../src/ai/heli';
import { damage } from '../src/vehicle/vehicle';
import { ROOF_DECK } from '../src/world/roofs';

const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

function quiet(seed = 8) {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  for (const id of [...sim.traffic.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.traffic.clear();
  return sim;
}

type Priv = { onVehicleDestroyed(v: unknown): void; lastPlayerHit: Map<number, number> };

describe('deaths in blasts count', () => {
  it('a car you blew up: the people beside it and the driver in it are your killings, and bodies lie by the wreck', () => {
    const sim = quiet();
    let car = sim.spawnVehicle('sedan', sim.player.x + 25, sim.player.z, 0);
    // (No passenger: NPC cars with id % 3 === 0 carry one, which would make it four.)
    if (car.id % 3 === 0) {
      sim.vehicles = sim.vehicles.filter((v) => v !== car);
      car = sim.spawnVehicle('sedan', sim.player.x + 25, sim.player.z, 0);
    }
    car.driver = 'npc';
    const a = sim.spawnPed(car.x + 2, car.z, 'civ');
    const b = sim.spawnPed(car.x - 2, car.z + 1, 'civ');
    const kills = sim.stats.kills;
    const killed: number[] = [];
    sim.bus.on('pedKilled', (e) => killed.push(e.pedId));
    (sim as unknown as Priv).lastPlayerHit.set(car.id, sim.time);
    damage(car, 9999);
    (sim as unknown as Priv).onVehicleDestroyed(car);
    expect(a.alive).toBe(false);
    expect(b.alive).toBe(false);
    // Two people on the pavement and the driver.
    expect(sim.stats.kills - kills).toBe(3);
    expect(killed).toContain(a.id);
    expect(killed).toContain(b.id);
    const bodies = sim.peds.filter((p) => !p.alive);
    expect(bodies.length).toBe(3);
    for (const p of bodies) expect(Math.hypot(p.x - car.x, p.z - car.z)).toBeLessThan(4);
    expect(car.driver).toBe('none');
    // Nobody saw it: no stars, but the bodies are on file.
    expect(sim.wanted.stars).toBe(0);
    for (const p of bodies) expect(sim.bodies.has(p.id)).toBe(true);
  });

  it("a wreck that wasn't your doing kills nobody on your record", () => {
    const sim = quiet();
    const car = sim.spawnVehicle('sedan', sim.player.x + 25, sim.player.z, 0);
    car.driver = 'npc';
    sim.spawnPed(car.x + 2, car.z, 'civ');
    const kills = sim.stats.kills;
    damage(car, 9999);
    (sim as unknown as Priv).onVehicleDestroyed(car);
    expect(sim.stats.kills).toBe(kills);
    expect(sim.record.unsolved.pedKilled ?? 0).toBe(0);
  });

  it('blowing up a gang member angers the crew', () => {
    const sim = quiet();
    const g = sim.spawnPed(sim.player.x + 20, sim.player.z, 'civ');
    g.gang = 1;
    sim.explode(g.x, g.y + 0.5, g.z, 6, 200, true);
    expect(sim.gangHeat[1]).toBeGreaterThanOrEqual(GANG_HOSTILE);
  });

  it('running down a gang member angers the crew', () => {
    const sim = quiet();
    const car = sim.spawnVehicle('sedan', sim.player.x, sim.player.z, 0);
    car.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: car.id, timer: 0, jacking: false };
    const g = sim.spawnPed(car.x, car.z + 4, 'civ');
    g.gang = 0;
    g.mode = 'idle';
    g.timer = 99;
    car.vx = 0;
    car.vz = 12;
    run(sim, 0.6, { moveZ: 1 });
    expect(g.health).toBeLessThan(100);
    expect(sim.gangHeat[0]).toBeGreaterThanOrEqual(GANG_HOSTILE);
  });

  it('an officer killed by your car does not make you "dangerous" (no deadly force for it)', () => {
    const sim = quiet();
    const bike = sim.spawnVehicle('cruiser', sim.player.x + 10, sim.player.z, 0);
    bike.driver = 'police';
    (sim as unknown as Priv).lastPlayerHit.set(bike.id, sim.time);
    bike.jolt = 40;
    (sim as unknown as { killDriverInCrash(v: unknown): void }).killDriverInCrash(bike);
    expect(sim.record.unsolved.policeKilled ?? sim.record.known.policeKilled ?? 0).toBeGreaterThan(0);
    expect(sim.isDangerous()).toBe(false);
  });
});

describe('the helicopter coming down', () => {
  it('shot down, it falls onto the roof under it (not through it), blows up, and the crew is dead', () => {
    const sim = quiet();
    // Over a tall building.
    const b = sim.city.buildings.filter((q) => q.height > 15).sort((p, q) => q.height - p.height)[0];
    const cx = (b.box.minX + b.box.maxX) / 2;
    const cz = (b.box.minZ + b.box.maxZ) / 2;
    // It comes to rest on the roof deck people stand on (the drawn roof surface).
    const roof = b.base + b.height + ROOF_DECK;
    sim.heli = createHelicopter(cx, cz, roof + 40);
    sim.wanted.setMinimum(3);
    const before = sim.stats.kills;
    const booms = sim.explosions.length;
    (sim as unknown as { heliDown(h: Helicopter, by: boolean): void }).heliDown(sim.heli, true);
    const h = sim.heli;
    h.vx = h.vz = 0;
    run(sim, 4);
    expect(h.crashed).toBe(true);
    expect(h.y).toBeCloseTo(roof, 3);
    expect(sim.explosions.length + sim.counters.explosions).toBeGreaterThan(booms);
    expect(sim.stats.kills - before).toBeGreaterThanOrEqual(2);
  });
});
