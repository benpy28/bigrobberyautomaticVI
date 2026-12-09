/**
 * Every kind of vehicle: the driver you can see through the glass can be shot, and dies.
 * (Bus drivers were immortal: the sim's glass started above their drawn head, so every round
 * aimed at them was stopped as bodywork; vans and lorries had their drivers in the wrong place.)
 * Also: the sim's seats are where the Ultra model draws the seated figures (vehicleHD.ts).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { SPECS, type VehicleKind } from '../src/vehicle/specs';
import { weaponIndex, WEAPONS, type WeaponId, ensureCarried } from '../src/player/player';
import { frontSeats, seatWorld, SEATED_CHEST, SEATED_HEAD } from '../src/ai/drivers';
import { glassLine } from '../src/vehicle/bodyBox';
import type { VehicleState } from '../src/vehicle/vehicle';

const DT = 1 / 60;

/** Kinds with a driver behind glass or in the open (not boats, the tank's armour or the cable car). */
const KINDS = (Object.keys(SPECS) as VehicleKind[]).filter((k) => !['boat', 'tank', 'cablecar'].includes(SPECS[k].body));

function quiet(): Simulation {
  const sim = new Simulation(12);
  sim.peds = [];
  sim.police.clear();
  sim.traffic.clear();
  sim.vehicles = [];
  return sim;
}

/** A vehicle stopped on a core street pointing north (heading 0), an NPC at the wheel. */
function parked(sim: Simulation, kind: VehicleKind, police = false): VehicleState {
  const road = sim.city.roadsX[20];
  const z = sim.city.roadsZ[11].c + 25;
  const car = sim.spawnVehicle(kind, road.c - road.lane, z, 0);
  car.vx = car.vz = 0;
  car.driver = police ? 'police' : 'npc';
  return car;
}

/** Where the driver's head or chest is (bikes: the rider sits up on top). */
function driverPoint(car: VehicleState, part: 'head' | 'chest') {
  if (car.spec.body === 'bike') return { x: car.x, y: car.y + (part === 'head' ? 2.0 : 1.5), z: car.z };
  const s = frontSeats(car.spec)[0];
  const p = seatWorld(car, s);
  return { x: p.x, y: car.y + (part === 'head' ? s.head : s.y), z: p.z };
}

/** Fire through the player's own aim path from `d` m away in direction (ux, uz) from the driver. */
function shoot(sim: Simulation, car: VehicleState, ux: number, uz: number, d: number, part: 'head' | 'chest', weapon: WeaponId, n: number) {
  sim.player.weapon = weaponIndex(weapon);
  ensureCarried(sim.player, weaponIndex(weapon));
  const hits: string[] = [];
  const off = sim.bus.on('pedHit', (e) => hits.push(e.part));
  let shots = 0;
  const l = Math.hypot(ux, uz);
  for (let i = 0; i < 60 * 3 * n && shots < n && car.driver !== 'none'; i++) {
    const tgt = driverPoint(car, part);
    sim.player.x = tgt.x + (ux / l) * d;
    sim.player.z = tgt.z + (uz / l) * d;
    sim.player.vx = sim.player.vz = 0;
    car.vx = car.vz = 0;
    const yaw = Math.atan2(tgt.x - sim.player.x, tgt.z - sim.player.z);
    const pitch = Math.atan2(tgt.y - (sim.player.y + 1.45), Math.hypot(tgt.x - sim.player.x, tgt.z - sim.player.z));
    const fire = i % 50 === 25;
    if (fire) shots++;
    sim.step({ ...emptyInput(), cameraYaw: yaw, aimYaw: yaw, aimPitch: pitch, aim: true, fire, firePressed: fire }, DT);
  }
  off?.();
  return { shots, hits };
}

/** A round straight from (ox, oy, oz) at the driver (the hit path itself, from anywhere: a balcony, a crouch). */
function shotFrom(sim: Simulation, car: VehicleState, ox: number, oy: number, oz: number, part: 'head' | 'chest', weapon: WeaponId): void {
  const tgt = driverPoint(car, part);
  const dx = tgt.x - ox;
  const dy = tgt.y - oy;
  const dz = tgt.z - oz;
  const l = Math.hypot(dx, dy, dz);
  (sim as unknown as { hitscan(s: object): void }).hitscan({ weapon: WEAPONS[weaponIndex(weapon)], ox, oy, oz, dx: dx / l, dy: dy / l, dz: dz / l });
}

describe('shooting the driver of every kind of vehicle', () => {
  // Heading 0: the driver's side (left) is +X, the front is +Z.
  const angles: [string, number, number, number][] = [
    ['through the driver window', 1, 0, 8],
    ['through the windscreen', 0.25, 1, 9],
    ['from the front quarter', 1, 1, 10],
  ];
  for (const kind of KINDS) {
    it(`${kind}: a pistol to the head kills the driver from every side; the glass breaks`, () => {
      for (const [name, ux, uz, d] of angles) {
        const sim = quiet();
        const car = parked(sim, kind);
        const { shots, hits } = shoot(sim, car, ux, uz, d, 'head', 'pistol', 6);
        expect(hits.length, `${kind} ${name}: hit`).toBeGreaterThan(0);
        expect(car.deadDriver, `${kind} ${name}: dead after ${shots}`).toBe('civ');
        if (car.spec.body !== 'bike' && car.spec.body !== 'buggy') expect(car.glass, `${kind} ${name}: glass`).not.toBe(0);
      }
    });

    it(`${kind}: an SMG burst at the driver's head through the side window lands`, () => {
      const sim = quiet();
      const car = parked(sim, kind);
      const { shots, hits } = shoot(sim, car, 1, 0.1, 7, 'head', 'smg', 6);
      // The SMG sprays a little: most of the burst lands.
      expect(hits.length, `${hits.length} of ${shots}`).toBeGreaterThanOrEqual(Math.min(shots, 1));
      expect(car.occupantHealth < 100 || car.driver === 'none').toBe(true);
    });

    it(`${kind}: from up on a balcony and from a crouch, rounds reach the driver`, () => {
      for (const [label, ux, uz, oy, d] of [['balcony', 1, 0, 5, 9], ['crouch', 1, 0.1, 0.9, 6], ['balcony front', 0.3, 1, 6, 10]] as const) {
        const sim = quiet();
        const car = parked(sim, kind);
        const tgt = driverPoint(car, 'head');
        const l = Math.hypot(ux, uz);
        for (let n = 0; n < 6 && !car.deadDriver; n++) shotFrom(sim, car, tgt.x + (ux / l) * d, car.y + oy, tgt.z + (uz / l) * d, 'head', 'pistol');
        expect(car.deadDriver, `${kind} ${label}`).toBe('civ');
      }
    });
  }

  it('a bus driver and a police crew die at the wheel', () => {
    const sim = quiet();
    const bus = parked(sim, 'bus');
    shoot(sim, bus, 1, 0, 8, 'head', 'pistol', 3);
    expect(bus.deadDriver).toBe('civ');
    for (const k of ['cruiser', 'interceptor', 'swat'] as VehicleKind[]) {
      const s2 = quiet();
      const cop = parked(s2, k, true);
      shoot(s2, cop, 1, 0, 8, 'head', 'pistol', 6);
      expect(cop.deadDriver, k).toBe('cop');
    }
  });

  it('a round into the bus side below the glass is bodywork, not the driver', () => {
    const sim = quiet();
    const bus = parked(sim, 'bus');
    const tgt = driverPoint(bus, 'chest');
    // Aimed level at 0.5 m below the bottom of the glass.
    const y = bus.y + glassLine(bus.spec) - 0.5;
    (sim as unknown as { hitscan(s: object): void }).hitscan({ weapon: WEAPONS[weaponIndex('pistol')], ox: tgt.x + 8, oy: y, oz: tgt.z, dx: -1, dy: 0, dz: 0 });
    expect(bus.occupantHealth).toBe(100);
    expect(bus.health).toBeLessThan(bus.spec.maxHealth);
  });
});

describe('seats are where the Ultra model draws the seated figures', () => {
  let bodyHD: typeof import('../src/render/vehicleHD').bodyHD;
  let hasBodyHD: typeof import('../src/render/vehicleHD').hasBodyHD;
  beforeAll(async () => {
    const g = globalThis as unknown as { document?: unknown };
    if (!g.document) {
      const noop: ProxyHandler<object> = {
        get: (_t, k) => (k === 'data' ? new Uint8ClampedArray(4) : k === 'width' ? 1 : () => new Proxy({}, noop)),
        set: () => true,
      };
      g.document = { createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => new Proxy({}, noop) }) };
    }
    ({ bodyHD, hasBodyHD } = await import('../src/render/vehicleHD'));
  });

  it('every kind with a detailed body', () => {
    let n = 0;
    for (const spec of Object.values(SPECS)) {
      if (!hasBodyHD(spec)) continue;
      const b = spec.body;
      const big = b === 'bus' || b === 'truck' || b === 'van';
      const wheelR = (b === 'bus' || b === 'truck' ? 0.52 : b === 'suv' || b === 'pickup' ? 0.42 : 0.36) * (big ? 1 : 1.07);
      const seat = bodyHD(new THREE.Group(), new THREE.Group(), spec, 0x336699, wheelR).seat;
      const [driver] = frontSeats(spec);
      expect(driver.lf, `${spec.kind} forward`).toBeCloseTo(seat.z, 1);
      expect(-driver.lr, `${spec.kind} side`).toBeCloseTo(seat.x, 1);
      expect(driver.y, `${spec.kind} chest`).toBeCloseTo(seat.y + SEATED_CHEST * seat.scale, 1);
      expect(driver.head, `${spec.kind} head`).toBeCloseTo(seat.y + SEATED_HEAD * seat.scale, 1);
      // The head shows through the glass.
      expect(driver.head, `${spec.kind} head above the glass line`).toBeGreaterThan(glassLine(spec) + 0.1);
      n++;
    }
    expect(n).toBeGreaterThan(30);
  });
});
