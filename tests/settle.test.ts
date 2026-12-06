import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { forward, right } from '../src/core/math';
import { isBoat } from '../src/vehicle/boat';

/**
 * Things put down at rest sit on the ground. Parked cars never step (they sleep until something
 * touches them), and createVehicle leaves y at 0: on seed 1, 49 of 64 parked cars on the hill
 * round (158, 30) sat at y = 0 with the ground 0.6-4.3 m above them, an ice-cream van at
 * (180.5, 11) right under it.
 */
describe('vehicles and people spawned at rest sit on the ground', () => {
  const sim = new Simulation(1);
  for (let i = 0; i < 30; i++) sim.step({ ...emptyInput(), cameraYaw: 0 }, 1 / 60);

  it('parked cars on the hill sit on it, tilted with the slope', () => {
    const near = sim.vehicles.filter((v) => v.alive && v.driver === 'none' && !isBoat(v) && Math.hypot(v.x - 158, v.z - 30) < 120);
    expect(near.length).toBeGreaterThan(20);
    let onHill = 0;
    let sloped = 0;
    for (const v of near) {
      const g = sim.city.groundHeight(v.x, v.z);
      if (g > 0.5) onHill++;
      expect(Math.abs(v.y - g), `${v.spec.kind} at (${v.x.toFixed(1)}, ${v.z.toFixed(1)})`).toBeLessThan(0.05);
      // Nose up or down and leaning with the ground, as a moving car is.
      const gr = sim.city.gradient(v.x, v.z);
      const f = forward(v.heading);
      const r = right(v.heading);
      expect(v.slopeF).toBeCloseTo(gr.gx * f.x + gr.gz * f.z, 3);
      expect(v.slopeR).toBeCloseTo(gr.gx * r.x + gr.gz * r.z, 3);
      if (Math.abs(v.slopeF) > 0.02 || Math.abs(v.slopeR) > 0.02) sloped++;
    }
    // (The test is about the hill: most of these are up on it, and some on a real slope.)
    expect(onHill).toBeGreaterThan(20);
    expect(sloped).toBeGreaterThan(0);
  });

  it('every land vehicle is on the ground and every boat on the water', () => {
    for (const v of sim.vehicles) {
      if (!v.alive || v.airborne) continue;
      if (isBoat(v)) {
        const w = sim.city.waterLevelAt(v.x, v.z);
        if (w !== null) expect(Math.abs(v.y - w), `${v.spec.kind} ${v.id}`).toBeLessThan(0.6);
        continue;
      }
      if (v.spec.kind === 'cablecar') continue;
      expect(v.y - sim.city.groundHeight(v.x, v.z), `${v.spec.kind} ${v.id} at (${v.x.toFixed(1)}, ${v.z.toFixed(1)})`).toBeGreaterThan(-0.05);
    }
  });

  it('nobody is left under the hill', () => {
    for (const p of sim.peds) {
      if (p.swimming) continue;
      expect(p.y - sim.city.groundHeight(p.x, p.z), `ped ${p.id} at (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`).toBeGreaterThan(-0.05);
    }
  });
});
