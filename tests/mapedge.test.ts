import { describe, expect, it } from 'vitest';
import { emptyInput } from '../src/core/input';
import { Simulation } from '../src/game/simulation';
import { createVehicle, speed, stepVehicle } from '../src/vehicle/vehicle';
import type { VehicleKind } from '../src/vehicle/specs';
import { City } from '../src/world/city';

/**
 * The map edge (city.clampToBounds) is invisible: grass and the edge road run on past it, and the coast
 * clamp for land vehicles sits CAR_SEA_REACH out in the bay (they drive in and sink). It used to be a wall hit every sub-step (a bike nudging it was
 * thrown off and hurt); now it is a soft boundary at any speed.
 */

const DT = 1 / 60;
type Edge = 'west' | 'north' | 'south' | 'coast';
const EDGES: Edge[] = ['west', 'north', 'south', 'coast'];

/** On a vehicle `gap` m from the edge, nose at it (or `angle` off square), moving at `kmh`. */
function atEdge(edge: Edge, kmh: number, kind: VehicleKind = 'bike', gap = 1.2, angle = 0) {
  const sim = new Simulation(21);
  sim.peds = [];
  const b = sim.city.bounds;
  let x = -900;
  let z = 300;
  let heading = 0;
  const r = 0.5;
  if (edge === 'west') { x = b.minX + r + gap; heading = -Math.PI / 2; }
  if (edge === 'north') { z = b.maxZ - r - gap; heading = 0; }
  if (edge === 'south') { z = b.minZ + r + gap; heading = Math.PI; }
  if (edge === 'coast') { z = 120; x = sim.city.coastX(z) - r - gap; heading = Math.PI / 2; }
  heading += angle;
  for (const v of [...sim.vehicles]) if (Math.hypot(v.x - x, v.z - z) < 60) v.x += 1e4;
  const v = sim.spawnVehicle(kind, x, z, heading);
  v.driver = 'player';
  sim.mode = { mode: 'driving', vehicleId: v.id, timer: 0, jacking: false };
  sim.player.x = v.x;
  sim.player.z = v.z;
  const s = kmh / 3.6;
  v.vx = Math.sin(heading) * s;
  v.vz = Math.cos(heading) * s;
  return { sim, v };
}

/** Keep pushing at the edge at `kmh` (speed held while short of it), then full throttle against it. */
function pushInto(sim: Simulation, v: ReturnType<typeof atEdge>['v'], kmh: number) {
  const s = kmh / 3.6;
  const h0 = v.health;
  let maxJolt = 0;
  for (let i = 0; i < 180 && !sim.death; i++) {
    const sp = speed(v);
    if (sp > 0.05 && sp < s) {
      v.vx *= s / sp;
      v.vz *= s / sp;
    }
    sim.step({ ...emptyInput(), moveZ: 0.2 }, DT);
    maxJolt = Math.max(maxJolt, v.jolt);
  }
  return { damage: h0 - v.health, maxJolt };
}

describe('the map edge', () => {
  for (const edge of EDGES) {
    for (const kmh of [4, 15]) {
      it(`a bike pushing into the ${edge} edge at ${kmh} km/h: no damage, no hurt, you stay on`, () => {
        const { sim, v } = atEdge(edge, kmh);
        const r = pushInto(sim, v, kmh);
        expect(sim.death).toBeNull();
        // (The coast edge is out in the shallows, where a bike crawling through water can go over:
        // BIKE_SAND_SAFE. That is the surf, not the edge, and it doesn't hurt.)
        if (edge !== 'coast') expect(sim.mode.mode).toBe('driving');
        expect(sim.player.health).toBeGreaterThanOrEqual(edge === 'coast' ? 95 : 100); // a topple in the surf: 3 hp
        expect(r.damage).toBe(0);
        // Then sat against it at full throttle: still nothing.
        for (let i = 0; i < 120; i++) sim.step({ ...emptyInput(), moveZ: 1 }, DT);
        expect(sim.death).toBeNull();
        if (edge !== 'coast') expect(sim.mode.mode).toBe('driving');
        expect(sim.player.health).toBeGreaterThanOrEqual(edge === 'coast' ? 95 : 100);
      });
    }
    it(`a bike into the ${edge} edge at 30 km/h: still no damage, no hurt`, () => {
      const { sim, v } = atEdge(edge, 30);
      const r = pushInto(sim, v, 30);
      expect(sim.death).toBeNull();
      expect(r.damage).toBe(0);
      // (At the coast it rides on into the bay and sinks: you swim, unhurt.)
      expect(sim.player.health).toBeGreaterThanOrEqual(edge === 'coast' ? 95 : 100);
    });
    it(`a car into the ${edge} edge at 20 km/h: no damage`, () => {
      const { sim, v } = atEdge(edge, 20, 'sedan');
      const r = pushInto(sim, v, 20);
      expect(sim.death).toBeNull();
      expect(r.damage).toBe(0);
      expect(sim.player.health).toBe(100);
    });
  }

  it('at a slant you slide along it and turn with it', () => {
    const { sim, v } = atEdge('west', 15, 'bike', 1.2, 0.5);
    const z0 = v.z;
    for (let i = 0; i < 120; i++) sim.step({ ...emptyInput(), moveZ: 1 }, DT);
    expect(sim.player.health).toBe(100);
    expect(speed(v)).toBeGreaterThan(3); // still going, along the edge
    expect(Math.abs(v.z - z0)).toBeGreaterThan(5);
    expect(Math.abs(Math.sin(v.heading))).toBeLessThan(0.5); // nose turned along it (west edge: heading ~0 or pi)
  });

  it('it is never a wall, however fast (pure)', () => {
    const city = new City(21);
    const b = city.bounds;
    const hit = (ms: number) => {
      const v = createVehicle(1, 'sedan', b.minX + 2.5, 300, -Math.PI / 2);
      v.vx = -ms;
      const h0 = v.health;
      for (let i = 0; i < 30; i++) stepVehicle(v, { throttle: 0, steer: 0, handbrake: false, boost: false }, DT, city);
      return h0 - v.health;
    };
    expect(hit(5)).toBe(0);
    expect(hit(14)).toBe(0);
    expect(hit(25)).toBe(0);
  });

  it('on foot you just stop at it', () => {
    const sim = new Simulation(21);
    sim.peds = [];
    sim.player.x = sim.city.bounds.minX + 2;
    sim.player.z = 300;
    for (let i = 0; i < 180; i++) sim.step({ ...emptyInput(), moveZ: 1, sprint: true, cameraYaw: -Math.PI / 2 }, DT);
    expect(sim.player.health).toBe(100);
    expect(sim.player.x).toBeGreaterThanOrEqual(sim.city.bounds.minX);
  });
});
