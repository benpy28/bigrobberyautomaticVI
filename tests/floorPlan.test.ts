import { beforeAll, describe, expect, it } from 'vitest';
import { City } from '../src/world/city';
import { cellNear, floodPlan, planFloor, planSpots, planStep, roomAt, roomReached, type FloorPlan } from '../src/world/floorPlan';
import type { InteriorKind } from '../src/world/interiors';
import { Rng } from '../src/core/rng';

// Ground-floor plans (src/world/floorPlan.ts): homes are a hall, a living room, a kitchen, bedrooms and a bathroom
// (big footprints: a shared lobby with the other flats' doors), shops a shop floor with back rooms behind a staff
// door. Every room must be reachable from the street door through doors at least 0.9 m wide.

const KINDS: InteriorKind[] = ['store', 'bank', 'gunstore', 'dealership', 'hospital', 'police', 'diner', 'club', 'office', 'apartment', 'warehouse', 'boutique'];

function checkPlan(plan: FloorPlan, W: number, D: number, tag: string): string[] {
  const bad: string[] = [];
  const r0 = plan.rooms[0];
  if (Math.abs(r0.d0) > 1e-6 || Math.abs(r0.u0 + r0.u1) > 1e-6) bad.push(`${tag}: the first room is not at the street door`);
  for (const r of plan.rooms) {
    if (r.u0 < -W / 2 - 1e-6 || r.u1 > W / 2 + 1e-6 || r.d0 < -1e-6 || r.d1 > D + 1e-6) bad.push(`${tag}: ${r.role} outside the footprint`);
    if (r.u1 - r.u0 < 1.2 || r.d1 - r.d0 < 1.2) bad.push(`${tag}: ${r.role} is a cupboard (${(r.u1 - r.u0).toFixed(2)} x ${(r.d1 - r.d0).toFixed(2)})`);
  }
  for (const d of plan.doors) if (!d.closed && d.w < 0.9 - 1e-6) bad.push(`${tag}: a door ${d.w.toFixed(2)} m wide`);
  const g = floodPlan(plan, []);
  plan.rooms.forEach((r, k) => {
    if (!roomReached(plan, g, k)) bad.push(`${tag}: ${r.role} can't be reached from the door`);
  });
  for (const p of planSpots(plan)) if (!cellNear(g, p.u, p.d, 0.9)) bad.push(`${tag}: spot in ${plan.rooms[p.room].role} out of reach`);
  // Walking it: the door-to-door steps lead into every room.
  for (let k = 0; k < plan.rooms.length; k++) {
    const r = plan.rooms[k];
    const tu = (r.u0 + r.u1) / 2;
    const td = (r.d0 + r.d1) / 2;
    if (roomAt(plan, tu, td) !== k) continue; // the middle is in a room carved out of it
    let u = 0;
    let d = 0.6;
    for (let n = 0; n < 16; n++) {
      const s = planStep(plan, u, d, tu, td);
      if (!s) break;
      u = s.u;
      d = s.d;
    }
    if (roomAt(plan, u, d) !== k) bad.push(`${tag}: walking to the ${r.role} ends in the ${plan.rooms[roomAt(plan, u, d)]?.role}`);
  }
  if (plan.bed) {
    const b = plan.bed;
    const br = plan.rooms[b.room];
    const side = b.face === 'left' || b.face === 'right';
    const hu = (side ? b.len : b.w) / 2;
    const hd = (side ? b.w : b.len) / 2;
    if (b.u - hu < br.u0 - 0.01 || b.u + hu > br.u1 + 0.01 || b.d - hd < br.d0 - 0.01 || b.d + hd > br.d1 + 0.01) bad.push(`${tag}: the bed is through a wall`);
    if (b.w < 1.4 || b.w > 1.8) bad.push(`${tag}: a ${b.w} m bed`);
    const gb = floodPlan(plan, [{ u0: b.u - hu, u1: b.u + hu, d0: b.d - hd, d1: b.d + hd }]);
    if (!plan.bedSide || !cellNear(gb, plan.bedSide.u, plan.bedSide.d, 0.45)) bad.push(`${tag}: can't get to the bed`);
  }
  return bad;
}

describe('floor plans', () => {
  let city: City;
  beforeAll(() => {
    city = new City(1);
  });

  it('every building: rooms reachable from the door, doors wide enough, the walls are solids', () => {
    const bad: string[] = [];
    let walls = 0;
    city.buildings.forEach((b, i) => {
      bad.push(...checkPlan(b.plan, b.frame.width, b.frame.depth, `${b.interior} #${i}`));
      walls += b.plan.walls.length;
    });
    expect(bad.slice(0, 12)).toEqual([]);
    const parts = city.solids.filter((s) => s.kind === 'partition').length;
    expect(parts).toBe(walls);
    expect(parts).toBeGreaterThan(10000);
  });

  it('homes have a hall or a lobby or a living room at the door, a bedroom, a bathroom and a kitchen', () => {
    let homes = 0;
    let withBath = 0;
    let withBed = 0;
    let withKitchen = 0;
    let lobbies = 0;
    for (const b of city.buildings) {
      if (b.interior !== 'apartment') continue;
      homes++;
      const roles = new Set(b.plan.rooms.map((r) => r.role));
      if (roles.has('bath')) withBath++;
      if (b.plan.bed) withBed++;
      if (roles.has('kitchen') || b.plan.rooms.some((r) => r.kitchenette)) withKitchen++;
      if (roles.has('lobby')) lobbies++;
      expect(b.plan.ceiling).toBe(3);
      expect(b.plan.home).not.toBeNull();
      expect(b.plan.safe).not.toBeNull();
    }
    expect(withBath / homes).toBeGreaterThan(0.95);
    expect(withBed / homes).toBeGreaterThan(0.95);
    expect(withKitchen / homes).toBeGreaterThan(0.99);
    expect(lobbies).toBeGreaterThan(100);
  });

  it('deep shops have back rooms behind a staff door; banks, halls and the club are one room', () => {
    let backs = 0;
    for (const b of city.buildings) {
      if (b.landmark !== undefined || b.interior === 'bank' || b.interior === 'hospital' || b.interior === 'police' || b.interior === 'dealership') {
        expect(b.plan.rooms.length).toBe(1);
        continue;
      }
      if (b.interior === 'apartment') continue;
      if (b.plan.rooms.length > 1) {
        backs++;
        expect(b.plan.staffDoor).not.toBeNull();
      }
    }
    expect(backs).toBeGreaterThan(500);
    if (city.club) expect(city.buildings[city.club.building].plan.rooms.length).toBe(1);
  });

  it('random footprints of every kind make sound plans', () => {
    const rng = new Rng(77);
    const bad: string[] = [];
    for (let n = 0; n < 1500; n++) {
      const kind = KINDS[n % KINDS.length];
      const W = rng.range(3.4, 60);
      const D = rng.range(3.4, 60);
      bad.push(...checkPlan(planFloor(kind, W, D, rng.int(0, 1e9)), W, D, `${kind} ${W.toFixed(1)}x${D.toFixed(1)}`));
    }
    expect(bad.slice(0, 12)).toEqual([]);
  });

  it('is deterministic', () => {
    expect(planFloor('apartment', 9.3, 14.1, 42)).toEqual(planFloor('apartment', 9.3, 14.1, 42));
    expect(planFloor('diner', 18, 22, 7)).toEqual(planFloor('diner', 18, 22, 7));
  });
});
