import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { Body, CrowdGrid, VehicleGrid } from '../src/ai/crowd';
import { PED_RADIUS } from '../src/ai/peds';
import { PLAYER_RADIUS } from '../src/player/player';
import { Rng } from '../src/core/rng';

const DT = 1 / 60;

function quiet() {
  const sim = new Simulation(41);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  sim.vehicles = sim.vehicles.filter((v) => Math.hypot(v.x - sim.player.x, v.z - sim.player.z) > 40);
  return sim;
}

describe('bodies in contact', () => {
  it("the player can't walk through a parked car (and isn't hurt by it)", () => {
    const sim = quiet();
    const p = sim.player;
    const car = sim.spawnVehicle('sedan', p.x - 5, p.z, 0);
    car.driver = 'none';
    // (Walking into an empty car pushes it along: pushcar.test.ts. Measure against where it is now.)
    let worst = Infinity;
    for (let i = 0; i < 180; i++) {
      sim.step({ ...emptyInput(), moveZ: 1, cameraYaw: -Math.PI / 2 }, DT);
      worst = Math.min(worst, p.x - (car.x + car.spec.width / 2 + PLAYER_RADIUS));
    }
    expect(worst).toBeGreaterThan(-0.1);
    expect(p.health).toBe(100);
    expect(p.down).toBe(0);
  });

  it('a slow car nudges a person aside instead of driving through them (no damage)', () => {
    const sim = quiet();
    const p = sim.spawnPed(sim.player.x - 8, sim.player.z + 6);
    p.mode = 'idle';
    p.timer = 99;
    const car = sim.spawnVehicle('sedan', p.x, p.z - 5, 0);
    car.driver = 'none';
    car.vz = 1.5;
    let inside = 0;
    for (let i = 0; i < 180; i++) {
      car.vz = 1.5;
      car.vx = 0;
      sim.step(emptyInput(), DT);
      if (Math.hypot(p.x - car.x, p.z - car.z) < car.spec.width / 2) inside++;
    }
    expect(inside).toBe(0);
    expect(p.alive).toBe(true);
    expect(p.health).toBe(p.maxHealth ?? p.health);
  });

  it('two people walking into each other separate and get past', () => {
    const grid = new CrowdGrid();
    const a: Body = { x: 0, z: 0, y: 0, vx: 0, vz: 1.4 };
    const b: Body = { x: 0.02, z: 10, y: 0, vx: 0, vz: -1.4 };
    let closest = Infinity;
    for (let i = 0; i < 60 * 12; i++) {
      // Each walks towards their goal.
      const ga = { x: 0, z: 20 };
      const gb = { x: 0, z: -10 };
      for (const [p, g] of [[a, ga], [b, gb]] as const) {
        const dx = g.x - p.x;
        const dz = g.z - p.z;
        const d = Math.hypot(dx, dz) || 1;
        p.vx = (dx / d) * 1.4;
        p.vz = (dz / d) * 1.4;
        p.x += p.vx * DT;
        p.z += p.vz * DT;
      }
      grid.separate([a, b], [PED_RADIUS, PED_RADIUS], [1, 1], DT);
      closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z));
    }
    expect(closest).toBeGreaterThan(PED_RADIUS * 2 * 0.75);
    expect(a.z).toBeGreaterThan(15);
    expect(b.z).toBeLessThan(-5);
  });

  it('stays cheap with a hundred people and a hundred cars', async () => {
    const rng = new Rng(3);
    const sim = new Simulation(41);
    const bodies: Body[] = [];
    for (let i = 0; i < 100; i++) bodies.push({ x: rng.range(-60, 60), z: rng.range(-60, 60), y: 0, vx: rng.range(-1, 1), vz: rng.range(-1, 1) });
    const cars = sim.vehicles.slice(0, 100);
    const vg = new VehicleGrid();
    const cg = new CrowdGrid();
    let checks = 0;
    const t0 = performance.now();
    for (let s = 0; s < 600; s++) {
      vg.build(cars);
      for (const b of bodies) vg.pushOut(b, PED_RADIUS);
      checks += cg.separate(bodies, bodies.map(() => PED_RADIUS), bodies.map(() => 1), DT);
    }
    const ms = (performance.now() - t0) / 600;
    // A grid, not all pairs (4950 a step).
    expect(checks / 600).toBeLessThan(400);
    expect(ms).toBeLessThan(2); // generous: a loaded test machine
  });

  it('a standing car keeps its boxes between steps, and a car that moves takes them along', () => {
    const sim = new Simulation(41);
    const car = sim.vehicles.find((v) => v.spec.body === 'car')!;
    const vg = new VehicleGrid();
    const boxes = () => {
      const out: { x: number; z: number }[] = [];
      vg.forEachBox(car.x, car.z, 6, (b) => {
        if (b.id === car.id && !out.some((o) => o.x === b.x && o.z === b.z)) out.push(b);
      });
      return out;
    };
    vg.build([car]);
    const first = boxes();
    expect(first.length).toBeGreaterThan(0);
    // Standing still (a parked car): the very same box objects, nothing rebuilt.
    vg.build([car]);
    const again = boxes();
    expect(again.length).toBe(first.length);
    again.forEach((b, i) => expect(b).toBe(first[i]));
    // It moves 5 m: a person standing where it now is gets pushed out, one where it was doesn't.
    const ox = car.x;
    const oz = car.z;
    car.x += 5 * Math.sin(car.heading);
    car.z += 5 * Math.cos(car.heading);
    vg.build([car]);
    const here: Body = { x: car.x + 0.2, z: car.z, y: car.y, vx: 0, vz: 0 };
    expect(vg.pushOut(here, PED_RADIUS)).toBe(true);
    const there: Body = { x: ox, z: oz, y: car.y, vx: 0, vz: 0 };
    expect(vg.pushOut(there, PED_RADIUS)).toBe(false);
    // Gone from the list: gone from the grid.
    vg.build([]);
    expect(boxes().length).toBe(0);
  });
});
