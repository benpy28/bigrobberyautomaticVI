import { describe, expect, it } from 'vitest';
import { seatBodyKey, Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { hurtPed } from '../src/ai/peds';

const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

function quiet(seed = 8) {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  return sim;
}

/** A parked car with its driver shot dead in the seat, nobody watching. */
function seatKill(sim: Simulation) {
  const car = sim.spawnVehicle('sedan', sim.player.x + 4, sim.player.z, 0);
  car.driver = 'npc';
  (sim as unknown as { hitOccupant(v: unknown, a: number): void }).hitOccupant(car, 999);
  return car;
}

describe('bodies in cars, dead officers, crews', () => {
  it('a driver killed in their seat is a body someone can find', () => {
    const sim = quiet();
    const car = seatKill(sim);
    expect(car.deadDriver).toBe('civ');
    expect(sim.wanted.stars).toBe(0);
    const rec = sim.bodies.get(seatBodyKey(car.id));
    expect(rec?.found).toBe(false);
    sim.player.x += 60;
    run(sim, 3.5);
    sim.peds = [];
    // A passer-by walks up to the car and looks in.
    const p = sim.spawnPed(car.x + 4, car.z, 'civ');
    p.mode = 'walk';
    p.heading = -Math.PI / 2;
    run(sim, 10);
    expect(sim.bodies.get(seatBodyKey(car.id))?.found).toBe(true);
    expect(sim.investigation).not.toBeNull();
  });

  it('dragging the body out keeps it on file', () => {
    const sim = quiet();
    const car = seatKill(sim);
    (sim as unknown as { pullOutBody(v: unknown): void }).pullOutBody(car);
    expect(sim.bodies.has(seatBodyKey(car.id))).toBe(false);
    const body = sim.peds.find((p) => !p.alive)!;
    expect(sim.bodies.get(body.id)?.found).toBe(false);
  });

  it('an unwitnessed dead officer stays where they fell at 0 stars', () => {
    const sim = quiet();
    const cop = sim.spawnPed(sim.player.x + 3, sim.player.z, 'cop');
    hurtPed(cop, 999);
    sim.crime('policeKilled', cop.x, cop.z, { victims: [cop.id] });
    expect(sim.wanted.stars).toBe(0);
    // Walk away and look elsewhere.
    sim.player.x += 80;
    run(sim, 3);
    expect(sim.peds.includes(cop)).toBe(true);
    expect(sim.bodies.get(cop.id)?.found).toBe(false);
  });

  it('gang members never phone in a body they find', () => {
    const sim = quiet();
    const victim = sim.spawnPed(sim.player.x + 2, sim.player.z, 'civ');
    hurtPed(victim, 999);
    sim.crime('pedKilled', victim.x, victim.z, { victims: [victim.id] });
    sim.player.x += 60;
    run(sim, 3.5);
    sim.peds = sim.peds.filter((p) => p === victim);
    const g = sim.spawnPed(victim.x + 6, victim.z, 'civ');
    g.gang = 0;
    g.mode = 'walk';
    run(sim, 10);
    expect(sim.bodies.get(victim.id)?.found).toBe(false);
    expect(sim.investigation).toBeNull();
  });
});
