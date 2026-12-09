/**
 * An undamaged car driven hands-off down a straight road goes straight, even where the road
 * runs across a hillside. (The hillside's side slope used to push it into a steady turn
 * downhill: at 250 km/h on keyboard steering that put the car into the kerb.)
 */
import { describe, expect, it } from 'vitest';
import { City } from '../src/world/city';
import { createVehicle, settleVehicle, sideSlope, steerTowards, stepVehicle, type VehicleState } from '../src/vehicle/vehicle';
import { wrapAngle } from '../src/core/math';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';

const DT = 1 / 60;

interface Stretch { x: number; z: number; heading: number; cross: number }

/** Lane starts on straight roads that run across a hillside (cross slope over 4%), with 300 m of open road ahead. */
function hillsideStretches(city: City): Stretch[] {
  const out: Stretch[] = [];
  for (const axis of ['x', 'z'] as const) {
    const roads = axis === 'x' ? city.roadsX : city.roadsZ;
    for (const R of roads) {
      for (const dir of [1, -1]) {
        const lane = R.avenue ? 5 : 2;
        const heading = axis === 'x' ? (dir > 0 ? 0 : Math.PI) : (dir > 0 ? Math.PI / 2 : -Math.PI / 2);
        const fx = Math.sin(heading);
        const fz = Math.cos(heading);
        for (let s = -1000; s < 1000; s += 60) {
          const x = axis === 'x' ? R.c - lane * dir : s;
          const z = axis === 'x' ? s : R.c + lane * dir;
          let open = true;
          for (let d = 0; d <= 300 && open; d += 10) open = city.isOnRoad(x + fx * d, z + fz * d);
          if (!open) continue;
          const g = city.gradient(x + fx * 100, z + fz * 100);
          const cross = Math.abs(axis === 'x' ? g.gx : g.gz);
          if (cross > 0.04) out.push({ x, z, heading, cross });
        }
      }
    }
  }
  return out;
}

/** Drive hands-off at `sp` for `seconds`; the worst heading change (rad) and sideways drift (m). */
function handsOff(v: VehicleState, city: City, sp: number, seconds: number): { turn: number; drift: number } {
  const h0 = v.heading;
  const fx = Math.sin(h0);
  const fz = Math.cos(h0);
  const x0 = v.x;
  const z0 = v.z;
  v.vx = fx * sp;
  v.vz = fz * sp;
  let turn = 0;
  let drift = 0;
  const B = city.bounds;
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    // Stop at the map edge: it is soft (mapedge.test.ts) and turns you along it, which isn't the camber.
    if (v.x < B.minX + 4 || v.x > B.maxX - 4 || v.z < B.minZ + 4 || v.z > B.maxZ - 4) break;
    stepVehicle(v, { throttle: 1, steer: 0, handbrake: false, boost: false }, DT, city);
    turn = Math.max(turn, Math.abs(wrapAngle(v.heading - h0)));
    drift = Math.max(drift, Math.abs((v.x - x0) * fz - (v.z - z0) * fx));
    if (!city.isOnRoad(v.x, v.z)) break;
  }
  return { turn, drift };
}

describe('hands-off at speed on a hillside road', () => {
  const city = new City(1337);
  const stretches = hillsideStretches(city);

  it('finds plenty of roads across hillsides', () => {
    expect(stretches.length).toBeGreaterThan(20);
    expect(Math.max(...stretches.map((s) => s.cross))).toBeGreaterThan(0.08);
  });

  for (const [kind, sp] of [['supercar', 70], ['sports', 55], ['sedan', 40]] as const) {
    it(`a ${kind} at ${Math.round(sp * 3.6)} km/h goes straight`, () => {
      let worstTurn = 0;
      let worstDrift = 0;
      for (const s of stretches) {
        const v = createVehicle(1, kind, s.x, s.z, s.heading);
        v.driver = 'player';
        settleVehicle(v, city);
        const r = handsOff(v, city, sp, 300 / sp);
        worstTurn = Math.max(worstTurn, r.turn);
        worstDrift = Math.max(worstDrift, r.drift);
      }
      // Under 0.6 of a degree, centimetres over 300 m (it was 5-11 degrees, into the kerb).
      expect(worstTurn).toBeLessThan(0.01);
      expect(worstDrift).toBeLessThan(0.3);
    }, 120000);
  }

  it('off the road a hillside still pushes the car downhill (and AI drivers steer against it themselves)', () => {
    const v = createVehicle(1, 'sedan', 0, 0, 0);
    v.driver = 'player';
    v.slopeR = 0.1;
    v.surface = 'grass';
    expect(sideSlope(v)).toBe(0.1);
    v.surface = 'asphalt';
    expect(sideSlope(v)).toBe(0);
    v.driver = 'npc';
    expect(sideSlope(v)).toBe(0.1);
  });

  it('police cars handle the camber like the car they chase (no push on paved ground, so no slope hold)', () => {
    const v = createVehicle(1, 'cruiser', 0, 0, 0);
    v.driver = 'police';
    v.slopeR = 0.1;
    v.surface = 'asphalt';
    expect(sideSlope(v)).toBe(0);
    // Target dead ahead: nothing to steer against.
    expect(Math.abs(steerTowards(v, 0, 100, 30).steer)).toBeLessThan(1e-9);
    v.surface = 'grass';
    expect(sideSlope(v)).toBe(0.1);
    expect(Math.abs(steerTowards(v, 0, 100, 30).steer)).toBeGreaterThan(0.01);
    // Ambient traffic keeps the slope and its hold.
    v.driver = 'npc';
    v.surface = 'asphalt';
    expect(sideSlope(v)).toBe(0.1);
    expect(Math.abs(steerTowards(v, 0, 100, 30).steer)).toBeGreaterThan(0.01);
  });

  for (const kind of ['cruiser', 'interceptor'] as const) {
    it(`a ${kind} hands-off at 160 km/h goes straight across the hillsides`, () => {
      let worstTurn = 0;
      let worstDrift = 0;
      for (const s of stretches) {
        const v = createVehicle(1, kind, s.x, s.z, s.heading);
        v.driver = 'police';
        settleVehicle(v, city);
        const r = handsOff(v, city, 45, 300 / 45);
        worstTurn = Math.max(worstTurn, r.turn);
        worstDrift = Math.max(worstDrift, r.drift);
      }
      expect(worstTurn).toBeLessThan(0.01);
      expect(worstDrift).toBeLessThan(0.3);
    }, 120000);
  }

  it('the player in a full Simulation holds the lane at 250 km/h on the steepest stretch', () => {
    const sim = new Simulation(1337);
    const s = stretches.reduce((a, b) => (b.cross > a.cross ? b : a));
    // Nothing else on the road: this is about the car alone.
    sim.populate = () => {};
    sim.peds = [];
    for (const id of [...sim.police.keys()]) sim.police.delete(id);
    sim.vehicles = [];
    sim.traffic.clear();
    const car = sim.spawnVehicle('supercar', s.x, s.z, s.heading);
    car.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: car.id, timer: 0, jacking: false };
    sim.lastVehicleId = car.id;
    sim.player.x = car.x;
    sim.player.z = car.z;
    car.vx = Math.sin(s.heading) * 70;
    car.vz = Math.cos(s.heading) * 70;
    const fx = Math.sin(s.heading);
    const fz = Math.cos(s.heading);
    let drift = 0;
    for (let i = 0; i < Math.round(280 / 70 / DT); i++) {
      sim.vehicles = sim.vehicles.filter((v) => v.id === car.id);
      sim.step({ ...emptyInput(), moveZ: 1, cameraYaw: s.heading }, DT);
      drift = Math.max(drift, Math.abs((car.x - s.x) * fz - (car.z - s.z) * fx));
    }
    expect(car.health).toBe(car.spec.maxHealth);
    expect(Math.abs(wrapAngle(car.heading - s.heading))).toBeLessThan(0.01);
    expect(drift).toBeLessThan(0.3);
  }, 120000);
});
