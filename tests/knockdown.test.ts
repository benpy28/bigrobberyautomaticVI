import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { City } from '../src/world/city';
import { createVehicle, stepVehicle, speed, type VehicleState } from '../src/vehicle/vehicle';
import type { VehicleKind } from '../src/vehicle/specs';
import { RESET_AGE, StreetProps, type StreetItem } from '../src/world/knockdown';

const DT = 1 / 60;
const KMH60 = 60 / 3.6;
const city = new City(1337);

/** Drive a vehicle straight (+z, coasting) at an item from 8 m back, with only the street furniture to hit. */
function ram(kind: VehicleKind, item: (p: StreetItem) => boolean, v0: number, sp = new StreetProps(city)) {
  const i = sp.items.findIndex(item);
  expect(i).toBeGreaterThanOrEqual(0);
  const p = sp.items[i];
  // Only that one item: anything else nearby is cleared out of the way.
  sp.items.forEach((q, j) => {
    if (j !== i && Math.hypot(q.x - p.x, q.z - p.z) < 20) sp.fallen.set(j, { t: -99, dx: 0, dz: 1, how: 'tip', speed: 0, rx: q.x, rz: q.z });
  });
  const v = createVehicle(1, kind, p.x, p.z - 8, 0);
  v.vz = v0;
  let jolt = 0;
  let t = 0;
  let after = v0;
  let hitAt = -1;
  for (let k = 0; k < 120; k++) {
    stepVehicle(v, { throttle: 0, steer: 0, handbrake: false, boost: false }, DT, null);
    t += DT;
    const hits = sp.collide(v, t);
    jolt = Math.max(jolt, v.jolt);
    if (hits.some((h) => h.index === i) && hitAt < 0) hitAt = k;
    if (hitAt >= 0 && k === hitAt + 2) after = speed(v);
  }
  return { v, sp, i, p, jolt, after, fallen: sp.fallen.get(i) };
}

const healthLost = (v: VehicleState) => v.spec.maxHealth - v.health;

describe('street furniture: rooted things are walls', () => {
  it('a car at 60 km/h into a traffic-light pole stops hard, is damaged and the jolt would hurt', () => {
    const r = ram('sedan', (p) => p.kind === 'signal', KMH60);
    expect(r.fallen).toBeUndefined(); // the pole is still standing
    expect(r.after).toBeLessThan(4); // stopped (a little bounce back at most)
    expect(healthLost(r.v)).toBeGreaterThan(20);
    expect(r.jolt).toBeGreaterThan(14); // over CRASH_HURT_JOLT: the driver is hurt, like hitting a wall
    expect(r.v.z).toBeLessThan(r.p.z); // never drove through it
  });

  it('a mature tree and an avenue lamp stop a car too; a bike crashes off them', () => {
    expect(ram('sedan', (p) => p.kind === 'palm' && p.cls === 'rooted', KMH60).after).toBeLessThan(4);
    expect(ram('sedan', (p) => p.kind === 'lamp' && p.cls === 'rooted', KMH60).after).toBeLessThan(4);
    const bike = ram('bike', (p) => p.kind === 'palm' && p.cls === 'rooted', KMH60);
    expect(bike.after).toBeLessThan(4);
    expect(bike.jolt).toBeGreaterThan(9); // throws the rider off
  });

  it('a bus at speed snaps an avenue lamp, losing a lot of speed and taking some damage', () => {
    const r = ram('bus', (p) => p.kind === 'lamp' && p.cls === 'rooted', 20);
    expect(r.fallen?.how).toBe('snap');
    expect(r.after).toBeLessThan(20 * 0.75);
    expect(r.after).toBeGreaterThan(20 * 0.4);
    expect(healthLost(r.v)).toBeGreaterThan(5);
    // ...but not a signal pole, and not at walking pace.
    expect(ram('bus', (p) => p.kind === 'signal', 20).fallen).toBeUndefined();
    expect(ram('bus', (p) => p.kind === 'lamp' && p.cls === 'rooted', 6).fallen).toBeUndefined();
  });

  it('a tank flattens a mature tree and barely notices', () => {
    const r = ram('tank', (p) => p.kind === 'palm' && p.cls === 'rooted', 10);
    expect(r.fallen?.how).toBe('flat');
    expect(r.after).toBeGreaterThan(9);
    expect(healthLost(r.v)).toBe(0);
  });
});

describe('street furniture: thin poles and breakaway things', () => {
  it('a thin side-street lamp bends and goes down above ~40 km/h, with a big loss of speed', () => {
    const r = ram('sedan', (p) => p.kind === 'lamp' && p.cls === 'pole', KMH60);
    expect(r.fallen?.how).toBe('bend');
    expect(r.after).toBeLessThan(KMH60 * 0.75);
    expect(r.after).toBeGreaterThan(KMH60 * 0.4);
    expect(healthLost(r.v)).toBeGreaterThan(5);
    expect(r.fallen!.dz).toBeGreaterThan(0.8); // falls the way the car was going
  });

  it('...but at low speed it stops you', () => {
    const r = ram('sedan', (p) => p.kind === 'lamp' && p.cls === 'pole', 7);
    expect(r.fallen).toBeUndefined();
    expect(r.after).toBeLessThan(2);
  });

  it('a bin at 60 km/h barely slows the car and is thrown ahead of it', () => {
    const sp = new StreetProps({ props: [{ kind: 'bin', x: 0, z: 0, rot: 0 }] });
    const r = ram('sedan', () => true, KMH60, sp);
    expect(r.after).toBeGreaterThan(KMH60 * 0.95);
    expect(healthLost(r.v)).toBe(0);
    expect(r.fallen?.how).toBe('thrown');
    expect(r.fallen!.rz).toBeGreaterThan(5); // flies on down the street, away from the car
    expect(r.fallen!.speed).toBeGreaterThan(KMH60);
  });

  it('a hydrant or a bench is a real thump: more speed lost and a little damage', () => {
    for (const kind of ['hydrant', 'bench'] as const) {
      const sp = new StreetProps({ props: [{ kind, x: 0, z: 0, rot: 0 }] });
      const r = ram('sedan', () => true, KMH60, sp);
      expect(r.after, kind).toBeLessThan(KMH60 * 0.93);
      expect(r.after, kind).toBeGreaterThan(KMH60 * 0.6);
      expect(healthLost(r.v), kind).toBeGreaterThan(2);
      expect(healthLost(r.v), kind).toBeLessThan(25);
    }
  });

  it('things thrown never end up inside a building', () => {
    const sp = new StreetProps(city);
    const bins = sp.items.map((p, i) => ({ p, i })).filter((q) => q.p.kind === 'bin').slice(0, 60);
    for (const { p, i } of bins) {
      // Hit it towards the nearest building wall (the kerb side faces the road; try all four ways).
      for (const [vx, vz] of [[20, 0], [-20, 0], [0, 20], [0, -20]]) {
        sp.fallen.delete(i);
        const v = createVehicle(1, 'sedan', p.x - Math.sign(vx) * 2, p.z - Math.sign(vz) * 2, Math.atan2(vx, vz));
        v.vx = vx;
        v.vz = vz;
        sp.collide(v, 0);
        const f = sp.fallen.get(i);
        if (!f) continue;
        expect(city.buildingAt(f.rx, f.rz)).toBe(-1);
      }
    }
  });

  it('walking or creeping past knocks nothing over', () => {
    const sp = new StreetProps({ props: [{ kind: 'bin', x: 0, z: 0, rot: 0 }] });
    expect(sp.hit({ x: 0, z: 0, vx: 1, vz: 0, heading: 0, spec: { length: 4, width: 2 } }, 0)).toEqual([]);
    expect(sp.hit({ x: 0, z: 0, vx: 0, vz: 10, heading: 0, spec: { length: 4, width: 2 } }, 0)).toEqual([0]);
    // Already down: not hit twice.
    expect(sp.hit({ x: 0, z: 0, vx: 0, vz: 10, heading: 0, spec: { length: 4, width: 2 } }, 0)).toEqual([]);
  });

  it('only things actually under the car are hit', () => {
    const sp = new StreetProps({ props: [{ kind: 'lamp', x: 3, z: 0, rot: 0 }] });
    const v = createVehicle(1, 'sedan', 0, 0, 0);
    v.vz = 15;
    expect(sp.collide(v, 0)).toEqual([]);
  });

  it('fallen props are stood back up once you are far away', () => {
    const sp = new StreetProps({ props: [{ kind: 'lamp', x: 0, z: 0, rot: 0 }] });
    sp.hit({ x: 0, z: 0, vx: 0, vz: 15, heading: 0, spec: { length: 4.5, width: 2 } }, 0);
    sp.tidy(10, 0, RESET_AGE + 1);
    expect(sp.fallen.size).toBe(1); // you're still right there
    sp.tidy(500, 0, RESET_AGE + 1);
    expect(sp.fallen.size).toBe(0);
  });
});

describe('street furniture: people and AI', () => {
  it('people on foot are pushed out of poles and trees, not bins', () => {
    const sp = new StreetProps({ props: [{ kind: 'lamp', x: 0, z: 0, rot: 0 }, { kind: 'bin', x: 10, z: 0, rot: 0 }] });
    const q = sp.pushOut(0.2, 0, 0.42);
    expect(Math.hypot(q.x, q.z)).toBeCloseTo(0.42 + sp.items[0].r, 5);
    expect(sp.pushOut(10.1, 0, 0.42)).toEqual({ x: 10.1, z: 0 });
  });

  it('AI shortcuts see standing poles in the way, and not fallen ones', () => {
    const sp = new StreetProps({ props: [{ kind: 'palm', x: 0, z: 5, rot: 1 }] });
    expect(sp.items[0].cls).toBe('rooted');
    expect(sp.blocksPath(0, 0, 0, 10, 1.3)).toBe(true);
    expect(sp.blocksPath(3, 0, 3, 10, 1.3)).toBe(false);
    sp.fallen.set(0, { t: 0, dx: 0, dz: 1, how: 'flat', speed: 0, rx: 0, rz: 5 });
    expect(sp.blocksPath(0, 0, 0, 10, 1.3)).toBe(false);
  });

  it('AI drivers keep the forgiving contact: no pole crashes for police or traffic', () => {
    const sp = new StreetProps(city);
    const i = sp.items.findIndex((p) => p.kind === 'signal');
    const p = sp.items[i];
    const v = createVehicle(1, 'cruiser', p.x, p.z - 1.5, 0);
    v.driver = 'police';
    v.vz = KMH60;
    sp.collide(v, 0);
    expect(v.impact).toBe(0);
    expect(v.health).toBe(v.spec.maxHealth);
    expect(speed(v)).toBeCloseTo(KMH60, 6); // signal poles: passed as before
  });

  it('in the full simulation a car driven into a signal pole is stopped and damaged', () => {
    const sim = new Simulation(5);
    sim.peds = [];
    for (const id of [...sim.traffic.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
    sim.traffic.clear();
    const i = sim.streetProps.items.findIndex((p) => p.kind === 'signal' && Math.hypot(p.x - sim.px, p.z - sim.pz) < 300);
    const pole = sim.streetProps.items[i];
    const car = sim.spawnVehicle('sedan', pole.x, pole.z - 5, 0);
    car.driver = 'none';
    sim.player.x = pole.x + 6;
    sim.player.z = pole.z - 4;
    const hp = car.health;
    let jolt = 0;
    for (let k = 0; k < 60; k++) {
      if (k < 1) {
        car.vx = 0;
        car.vz = 22;
        car.heading = 0;
        car.x = pole.x;
      }
      sim.step(emptyInput(), DT);
      jolt = Math.max(jolt, car.jolt);
    }
    expect(sim.streetProps.fallen.has(i)).toBe(false);
    expect(car.health).toBeLessThan(hp - 20);
    expect(jolt).toBeGreaterThan(14);
    expect(car.z).toBeLessThan(pole.z);
  });
});
