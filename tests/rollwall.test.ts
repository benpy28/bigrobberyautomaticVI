/**
 * A car that has rolled lies beside where it went over (rollover.ts rollPose), so that is where it
 * has to collide. The collision circles used to stay on the old spot: a car that went over towards
 * a shop front slid on until it lay half inside the wall.
 */
import { describe, expect, it } from 'vitest';
import { createVehicle, destroy, stepVehicle, type VehicleState } from '../src/vehicle/vehicle';
import { rolledBody } from '../src/vehicle/rollover';
import type { VehicleKind } from '../src/vehicle/specs';
import type { City } from '../src/world/city';
import type { AABB } from '../src/core/math';
import { vehicleFootBoxes } from '../src/vehicle/bodyBox';
import type { FootBox } from '../src/core/footCollision';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';

const DT = 1 / 60;
const coast = { throttle: 0, steer: 0, handbrake: false, boost: false };

/** Flat ground with one wall. */
function walled(wall: AABB): City {
  return {
    grip: 1,
    wetness: 0,
    surfaceKind: () => 'asphalt',
    raisedAt: () => false,
    gradient: () => ({ gx: 0, gz: 0 }),
    groundHeight: () => 0,
    surfaceAt: () => 0,
    clampToBounds: (x: number, z: number) => ({ x, z, hitX: false, hitZ: false }),
    forEachSolidNear: (x: number, z: number, r: number, _y0: number, _y1: number, cb: (b: { box: AABB }) => void) => {
      if (x + r > wall.minX && x - r < wall.maxX && z + r > wall.minZ && z - r < wall.maxZ) cb({ box: wall });
    },
  } as unknown as City;
}

/** How far the drawn body (rolledBody footprint, as a box: its corners stick out of the round-ended collision shape by up to ~0.25 m) reaches into the wall, metres. */
function intoWall(v: VehicleState, wall: AABB): number {
  const rb = rolledBody(v);
  const lx = Math.cos(v.heading);
  const lz = -Math.sin(v.heading);
  const cx = v.x + lx * rb.off;
  const cz = v.z + lz * rb.off;
  const fx = Math.sin(v.heading);
  const fz = Math.cos(v.heading);
  // Footprint half-extents along world X and Z.
  const ex = Math.abs(lx) * rb.hw + Math.abs(fx) * (v.spec.length / 2);
  const ez = Math.abs(lz) * rb.hw + Math.abs(fz) * (v.spec.length / 2);
  const ox = Math.min(cx + ex, wall.maxX) - Math.max(cx - ex, wall.minX);
  const oz = Math.min(cz + ez, wall.maxZ) - Math.max(cz - ez, wall.minZ);
  return ox > 0 && oz > 0 ? Math.min(ox, oz) : 0;
}

/** A car at the origin heading `h`, a wall `gap` m off its left side, sliding at `sp` m/s towards it. */
function setup(kind: VehicleKind, h: number, gap: number, sp: number): { v: VehicleState; wall: AABB; city: City } {
  const v = createVehicle(1, kind, 0, 0, h);
  const lx = Math.round(Math.cos(h));
  const lz = Math.round(-Math.sin(h));
  const d = v.spec.width / 2 + gap;
  // A 1 m thick, 60 m long wall parallel to the car.
  const wall: AABB = lx !== 0
    ? { minX: lx > 0 ? d : -d - 1, maxX: lx > 0 ? d + 1 : -d, minZ: -30, maxZ: 30 }
    : { minX: -30, maxX: 30, minZ: lz > 0 ? d : -d - 1, maxZ: lz > 0 ? d + 1 : -d };
  v.vx = lx * sp + Math.sin(h) * 6;
  v.vz = lz * sp + Math.cos(h) * 6;
  return { v, wall, city: walled(wall) };
}

describe('a car on its side or roof collides where it lies', () => {
  const kinds: VehicleKind[] = ['suv', 'sedan', 'van', 'pickup', 'bus', 'compact'];
  const headings = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
  for (const kind of kinds) {
    it(`${kind}: on its side or roof, sliding into a wall, it stops at the wall`, () => {
      for (const h of headings) {
        for (const tip of [-Math.PI / 2, -Math.PI]) {
          // Rolled towards the wall (tip < 0 rolls to the left), the wall a little beyond where it lies.
          const { v, wall, city } = setup(kind, h, Math.abs(tip) > 2 ? 3 : 1, 9);
          v.tip = tip;
          v.overturned = true;
          let worst = 0;
          for (let i = 0; i < 4 * 60; i++) {
            stepVehicle(v, coast, DT, city);
            worst = Math.max(worst, intoWall(v, wall));
          }
          expect(worst, `${kind} heading ${h.toFixed(2)} tip ${tip.toFixed(2)}`).toBeLessThan(0.3);
        }
      }
    });

    it(`${kind}: going over right beside a wall, it ends up against it, not in it`, () => {
      for (const h of headings) {
        const { v, wall, city } = setup(kind, h, 0.3, 4);
        v.tipRate = -6; // a hard kick over to the left, towards the wall
        let worst = 0;
        for (let i = 0; i < 4 * 60; i++) {
          stepVehicle(v, coast, DT, city);
          worst = Math.max(worst, intoWall(v, wall));
        }
        expect(v.tip, `${kind} went over`).not.toBe(0);
        expect(worst, `${kind} heading ${h.toFixed(2)}`).toBeLessThan(0.3);
      }
    });
  }

  it('a burning wreck rolling on at speed stops at the wall', () => {
    for (const h of headings) {
      const { v, wall, city } = setup('sedan', h, 2, 30);
      destroy(v);
      let worst = 0;
      for (let i = 0; i < 2 * 60; i++) {
        stepVehicle(v, coast, DT, city);
        worst = Math.max(worst, intoWall(v, wall));
      }
      expect(worst).toBeLessThan(0.3);
    }
  });

  it('people meet an overturned car where it lies', () => {
    const v = createVehicle(7, 'suv', 0, 0, 0);
    v.tip = -Math.PI / 2;
    const boxes: FootBox[] = [];
    vehicleFootBoxes(v, boxes);
    expect(boxes.length).toBe(1);
    const rb = rolledBody(v);
    // Heading 0: the left is +X. It lies to the left of its old spot, as wide as it is tall.
    expect(boxes[0].x).toBeCloseTo(rb.off, 5);
    expect(rb.off).toBeGreaterThan(v.spec.width / 2);
    expect(boxes[0].hw).toBeCloseTo(v.spec.height / 2, 5);
    expect(boxes[0].y1).toBeCloseTo(v.spec.width, 5);
  });

  it('the player hears "On its side" once', () => {
    const sim = new Simulation(5);
    const car = sim.spawnVehicle('suv', sim.player.x + 4, sim.player.z, 0);
    car.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: car.id, timer: 0, jacking: false };
    sim.lastVehicleId = car.id;
    const said: string[] = [];
    sim.bus.on('notify', (e) => said.push(e.text));
    car.tipRate = -5;
    for (let i = 0; i < 3 * 60; i++) sim.step(emptyInput(), DT);
    expect(car.overturned).toBe(true);
    expect(said.filter((t) => t.includes('crawl out')).length).toBe(1);
  });
});
