import { describe, expect, it } from 'vitest';
import { City } from '../src/world/city';
import { createTrafficBrain, laneGeometry, spawnPose, stepTraffic } from '../src/ai/traffic';
import { collisionCircles, createVehicle, stepVehicle, VehicleState } from '../src/vehicle/vehicle';
import { Rng } from '../src/core/rng';
import type { AiContext } from '../src/ai/context';
import { right } from '../src/core/math';

const city = new City(1337);
const DT = 1 / 60;

function ctxFor(vehicles: VehicleState[], time: number): AiContext {
  return {
    city, time, rng: new Rng(4), vehicles, peds: [],
    player: { x: 1e5, z: 1e5, vx: 0, vz: 0, heading: 0, vehicleId: null, onFoot: true, alive: true },
  };
}

const touching = (a: VehicleState, b: VehicleState) =>
  collisionCircles(a).some((p) => collisionCircles(b).some((q) => Math.hypot(p.x - q.x, p.z - q.z) < p.r + q.r));

/** A follower behind `blocker` on a long street edge; returns how it went. */
function drive(blocker: (v: VehicleState) => void, seconds: number, at = 0.5, timeFn?: (t: number) => number) {
  const green = lightFor('green');
  const time = timeFn ?? (() => green);
  const a = city.nodeAt[17][10];
  const b = city.nodeAt[17][11];
  const g = laneGeometry(city, a, b);
  const p1 = spawnPose(city, a, b, 0.12);
  const p2 = spawnPose(city, a, b, at);
  const follower = createVehicle(1, 'compact', p1.x, p1.z, p1.heading);
  follower.driver = 'npc';
  const other = createVehicle(2, 'sedan', p2.x, p2.z, p2.heading);
  blocker(other);
  const brain = createTrafficBrain(1, a, b);
  let passedAt = -1;
  let touched = false;
  let honks = 0;
  let maxLat = 0;
  const lr = right(Math.atan2(g.dx, g.dz));
  for (let i = 0; i < seconds / DT; i++) {
    const t = time(i * DT);
    stepVehicle(follower, stepTraffic(brain, follower, ctxFor([follower, other], t), DT), DT, city);
    stepVehicle(other, { throttle: 0, steer: 0, handbrake: true, boost: false }, DT, city);
    if (brain.honked) honks++;
    if (touching(follower, other)) touched = true;
    const fAlong = (follower.x - g.x0) * g.dx + (follower.z - g.z0) * g.dz;
    const oAlong = (other.x - g.x0) * g.dx + (other.z - g.z0) * g.dz;
    if (brain.from === a) maxLat = Math.max(maxLat, Math.abs((follower.x - g.x0) * lr.x + (follower.z - g.z0) * lr.z));
    if (passedAt < 0 && (fAlong > oAlong + 5 || brain.from !== a)) passedAt = i * DT;
  }
  const lat = (follower.x - g.x0) * lr.x + (follower.z - g.z0) * lr.z;
  return { passedAt, touched, honks, follower, brain, maxLat, endLat: lat, g, a };
}

/** A moment when the light for z-travel into the far junction is green (or red); the tests hold the clock there. */
function lightFor(want: 'green' | 'red'): number {
  const b = city.nodeAt[17][11];
  let t = 0;
  while ((city.lightState(b, 'z', t) === 'green') !== (want === 'green') || city.lightState(b, 'z', t) === 'amber') t += 0.25;
  return t;
}

describe('traffic going round a stationary obstacle', () => {
  it('a car behind a wreck honks once, then gets past within ~15 s without touching it, and returns to its lane', () => {
    const r = drive((o) => {
      o.alive = false;
      o.health = 0;
      o.driver = 'none';
    }, 24);
    expect(r.passedAt).toBeGreaterThan(0);
    expect(r.passedAt).toBeLessThan(15);
    expect(r.touched).toBe(false);
    expect(r.honks).toBeGreaterThanOrEqual(1);
    expect(r.honks).toBeLessThanOrEqual(2);
    // Back on the right-hand side of the road once past (lane discipline), or on to the next street.
    if (r.brain.from === r.a) expect(Math.abs(r.endLat)).toBeLessThan(1.2);
  });

  it('goes round an abandoned (parked, empty) car in the lane too', () => {
    const r = drive((o) => {
      o.driver = 'none';
    }, 24);
    expect(r.passedAt).toBeGreaterThan(0);
    expect(r.passedAt).toBeLessThan(15);
    expect(r.touched).toBe(false);
  });

  it('goes round an ambulance or fire engine stopped at a job (someone at the wheel, standing)', () => {
    const r = drive((o) => {
      o.driver = 'npc';
      o.standing = true;
    }, 24);
    expect(r.passedAt).toBeGreaterThan(0);
    expect(r.passedAt).toBeLessThan(15);
    expect(r.touched).toBe(false);
  });

  it('nobody overtakes a car that is just waiting at a red light', () => {
    const t0 = lightFor('red');
    // A car (an NPC, or the player sat in theirs) at the stop line on red.
    for (const driver of ['npc', 'player'] as const) {
      const a = city.nodeAt[17][10];
      const b = city.nodeAt[17][11];
      const g = laneGeometry(city, a, b);
      const at = (g.len - g.crossHalf - 2 - 3) / g.len;
      const r = drive((o) => {
        o.driver = driver;
      }, 20, at, () => t0);
      expect(r.passedAt, driver).toBe(-1);
      expect(r.brain.overtake ?? null, driver).toBeNull();
      expect(r.maxLat, driver).toBeLessThan(1.2);
    }
  });

  it('a car stuck in the queue behind traffic (an NPC car) waits rather than overtaking', () => {
    const t0 = lightFor('green');
    const r = drive((o) => {
      o.driver = 'npc';
    }, 20, 0.5, () => t0);
    expect(r.passedAt).toBe(-1);
    expect(r.maxLat).toBeLessThan(1.2);
  });
});
