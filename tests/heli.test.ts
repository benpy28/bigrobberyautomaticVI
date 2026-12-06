import { describe, expect, it } from 'vitest';
import { City } from '../src/world/city';
import { Rng } from '../src/core/rng';
import type { AiContext } from '../src/ai/context';
import type { PoliceIntel } from '../src/ai/police';
import { createHelicopter, HELI_CRUISE_Y, Helicopter, skyLineClear, stepHelicopter } from '../src/ai/heli';

/**
 * The police helicopter has to see you to track you: a 3D sight line from the
 * helicopter against every building box, plus cover from above.
 */
const city = new City(1337);
const DT = 1 / 60;

interface Pos { x: number; z: number; vx?: number; vz?: number; y?: number }

function run(h: Helicopter, path: (t: number) => Pos, seconds: number, opts: { liveFix?: boolean; stars?: number; onFoot?: boolean } = {}) {
  const rng = new Rng(5);
  let sees = 0;
  let throughWalls = 0;
  let firstSee = -1;
  let lostAt = -1;
  for (let i = 0; i < seconds * 60; i++) {
    const t = i * DT;
    const p = path(t);
    const py = p.y ?? city.groundHeight(p.x, p.z);
    const ctx: AiContext = {
      city, time: t, rng, vehicles: [], peds: [],
      player: { x: p.x, z: p.z, vx: p.vx ?? 0, vz: p.vz ?? 0, heading: 0, vehicleId: null, onFoot: opts.onFoot ?? true, alive: true },
    };
    const intel: PoliceIntel = {
      stars: opts.stars ?? 3, liveFix: opts.liveFix ?? false, knownX: p.x, knownZ: p.z, playerSpeed: Math.hypot(p.vx ?? 0, p.vz ?? 0),
      playerVx: p.vx ?? 0, playerVz: p.vz ?? 0, playerHeading: 0, playerY: py,
    };
    stepHelicopter(h, ctx, intel, DT);
    if (h.seesPlayer) {
      sees += DT;
      if (firstSee < 0) firstSee = t;
      if (!skyLineClear(city, h.x, h.y - 1.5, h.z, p.x, py + 1.2, p.z)) throughWalls++;
    } else if (firstSee >= 0 && lostAt < 0) lostAt = t;
  }
  return { sees, throughWalls, firstSee, lostAt };
}

/** A helicopter already tracking you, its light right on you. */
function tracking(x: number, z: number): Helicopter {
  const h = createHelicopter(x - 30, z - 30, HELI_CRUISE_Y);
  h.track = 'track';
  h.lightX = h.estX = h.lastX = x;
  h.lightZ = h.estZ = h.lastZ = z;
  h.lastSeenAt = 0;
  return h;
}

/** Two tall buildings side by side with a ~7 m gap: the middle of the gap. */
function findAlley(): { x: number; z: number } {
  const bs = city.buildings;
  for (let i = 0; i < bs.length; i++) {
    for (let j = i + 1; j < bs.length; j++) {
      const a = bs[i].box;
      const b = bs[j].box;
      if (bs[i].height < 18 || bs[j].height < 18) continue;
      const ovZ = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
      const gapX = Math.max(b.minX - a.maxX, a.minX - b.maxX);
      if (ovZ > 30 && gapX > 4 && gapX < 9) {
        return { x: a.maxX < b.minX ? (a.maxX + b.minX) / 2 : (b.maxX + a.minX) / 2, z: (Math.max(a.minZ, b.minZ) + Math.min(a.maxZ, b.maxZ)) / 2 };
      }
    }
  }
  throw new Error('no alley');
}

/** Open sand in the middle of the beach. */
const beach = { x: (city.beach.minX + city.beach.maxX) / 2 - 8, z: 40 };

describe('police helicopter', () => {
  it('loses you inside a building at once, and never sees you there', () => {
    const b = city.buildings.find((q) => q.height > 12 && q.box.maxX - q.box.minX > 14 && q.box.maxZ - q.box.minZ > 14)!;
    const x = (b.box.minX + b.box.maxX) / 2;
    const z = (b.box.minZ + b.box.maxZ) / 2;
    expect(city.buildingAt(x, z)).toBeGreaterThanOrEqual(0);
    const h = tracking(x, z);
    const r = run(h, () => ({ x, z, y: b.base }), 40, { liveFix: false });
    expect(r.sees).toBe(0);
    expect(h.track).toBe('search');
    // Even with the radio talking the light straight onto the building.
    const h2 = tracking(x, z);
    expect(run(h2, () => ({ x, z, y: b.base }), 30, { liveFix: true }).sees).toBe(0);
  });

  it('down a narrow alley between tall buildings it mostly loses you, and never sees through walls', () => {
    const a = findAlley();
    const h = tracking(a.x, a.z);
    const r = run(h, () => ({ x: a.x, z: a.z }), 60, { liveFix: false });
    expect(r.throughWalls).toBe(0);
    expect(r.sees / 60).toBeLessThan(0.25);
    expect(r.lostAt).toBeLessThan(10);
  });

  it('in the open it re-acquires you after a short dwell, and keeps you', () => {
    const h = createHelicopter(beach.x - 60, beach.z - 60, HELI_CRUISE_Y);
    h.lastX = beach.x + 25;
    h.lastZ = beach.z;
    h.lastSeenAt = 0;
    const r = run(h, () => ({ x: beach.x, z: beach.z }), 60, { liveFix: false });
    expect(r.firstSee).toBeGreaterThan(0.7); // needs a dwell with the light on you
    expect(r.firstSee).toBeLessThan(25);
    expect(r.sees).toBeGreaterThan(60 - r.firstSee - 3);
    expect(r.throughWalls).toBe(0);
  });

  it('with the radio guiding it, it picks you up in the open quickly', () => {
    const h = createHelicopter(beach.x - 80, beach.z + 40, HELI_CRUISE_Y);
    const r = run(h, () => ({ x: beach.x, z: beach.z }), 20, { liveFix: true });
    expect(r.firstSee).toBeGreaterThan(0);
    expect(r.firstSee).toBeLessThan(8);
  });

  it('tracks a car driving along the open beach, but the light lags and wobbles', () => {
    const h = tracking(beach.x, -300);
    let maxErr = 0;
    const path = (t: number) => ({ x: beach.x, z: -300 + t * 18, vz: 18 });
    const rng = new Rng(1);
    let seen = 0;
    for (let i = 0; i < 30 * 60; i++) {
      const t = i * DT;
      const p = path(t);
      const ctx: AiContext = { city, time: t, rng, vehicles: [], peds: [], player: { x: p.x, z: p.z, vx: 0, vz: 18, heading: 0, vehicleId: 1, onFoot: false, alive: true } };
      stepHelicopter(h, ctx, { stars: 3, liveFix: false, knownX: p.x, knownZ: p.z, playerSpeed: 18, playerVx: 0, playerVz: 18, playerHeading: 0, playerY: city.groundHeight(p.x, p.z) }, DT);
      if (h.seesPlayer) seen++;
      if (t > 3) maxErr = Math.max(maxErr, Math.hypot(h.lightX - p.x, h.lightZ - p.z));
    }
    expect(seen / (30 * 60)).toBeGreaterThan(0.8);
    expect(maxErr).toBeGreaterThan(1.5); // not pinned to you
    // It never hovers straight over you.
    expect(Math.hypot(h.x - beach.x, h.z - (-300 + 30 * 18))).toBeGreaterThan(10);
  });

  it('flies with limits: it cannot keep up with a fast car forever', () => {
    const h = tracking(beach.x, -600);
    let maxV = 0;
    const rng = new Rng(2);
    for (let i = 0; i < 40 * 60; i++) {
      const t = i * DT;
      const z = -600 + t * 55;
      const ctx: AiContext = { city, time: t, rng, vehicles: [], peds: [], player: { x: beach.x, z, vx: 0, vz: 55, heading: 0, vehicleId: 1, onFoot: false, alive: true } };
      stepHelicopter(h, ctx, { stars: 3, liveFix: false, knownX: beach.x, knownZ: z, playerSpeed: 55, playerVx: 0, playerVz: 55, playerHeading: 0 }, DT);
      maxV = Math.max(maxV, Math.hypot(h.vx, h.vz));
    }
    expect(maxV).toBeLessThan(36);
    expect(h.track).not.toBe('track');
  });

  it('cannot see you underground', () => {
    const h = tracking(beach.x, beach.z);
    const rng = new Rng(3);
    for (let i = 0; i < 300; i++) {
      const ctx: AiContext = { city, time: i * DT, rng, vehicles: [], peds: [], player: { x: beach.x, z: beach.z, vx: 0, vz: 0, heading: 0, vehicleId: null, onFoot: true, alive: true } };
      stepHelicopter(h, ctx, { stars: 3, liveFix: false, knownX: beach.x, knownZ: beach.z, playerSpeed: 0, playerVx: 0, playerVz: 0, playerHeading: 0, hidden: true }, DT);
      expect(h.seesPlayer).toBe(false);
    }
  });
});
