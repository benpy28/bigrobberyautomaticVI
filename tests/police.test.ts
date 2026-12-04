import { describe, expect, it } from 'vitest';
import { City } from '../src/world/city';
import { createVehicle, stepVehicle, speed } from '../src/vehicle/vehicle';
import { createPoliceUnit, PoliceIntel, stepCopOnFoot, stepPoliceUnit } from '../src/ai/police';
import { spawnPose } from '../src/ai/traffic';
import type { AiContext } from '../src/ai/context';
import type { PedState } from '../src/ai/peds';
import { Rng } from '../src/core/rng';
import { cornerSpeed, corridorClear } from '../src/ai/navigation';

const city = new City(1337);
const DT = 1 / 60;

function ctxFor(vehicles: ReturnType<typeof createVehicle>[], px: number, pz: number, onFoot = true, peds: PedState[] = []): AiContext {
  return {
    city, time: 0, rng: new Rng(3), vehicles, peds,
    player: { x: px, z: pz, vx: 0, vz: 0, heading: 0, vehicleId: null, onFoot, alive: true },
  };
}

const intel = (stars: number, x: number, z: number, liveFix = true): PoliceIntel => ({
  stars, liveFix, knownX: x, knownZ: z, playerSpeed: 0, playerVx: 0, playerVz: 0, playerHeading: 0,
});

/** Drive a lone cruiser from one corner of the city to a target; report wall hits and arrival. */
function chase(fromI: number, fromJ: number, toI: number, toJ: number, stars: number, seconds = 60) {
  // Indices are within the original 8x8 core (roads 16.. and 8..).
  fromI += 16;
  fromJ += 8;
  toI += 16;
  toJ += 8;
  const a = city.nodeAt[fromI][fromJ];
  const b = city.traffic.neighbours(a)[0];
  const pose = spawnPose(city, a, b, 0.3);
  const v = createVehicle(1, stars >= 3 ? 'interceptor' : 'cruiser', pose.x, pose.z, pose.heading);
  v.driver = 'police';
  const u = createPoliceUnit(1, 'pursue', a, b, 1);
  const target = city.traffic.nodes[city.nodeAt[toI][toJ]];
  // Player stands on the sidewalk corner next to the target intersection.
  const wb = city.bounds;
  const tx = Math.min(wb.maxX - 3, Math.max(wb.minX + 3, target.x + 9));
  const tz = Math.min(wb.maxZ - 3, Math.max(wb.minZ + 3, target.z + 9));
  let wallHits = 0;
  let maxImpact = 0;
  let arrivedAt = -1;
  for (let i = 0; i < seconds * 60; i++) {
    const act = stepPoliceUnit(u, v, ctxFor([v], tx, tz), intel(stars, tx, tz), DT);
    stepVehicle(v, act.input, DT, city);
    if (v.impact > 2) wallHits++;
    maxImpact = Math.max(maxImpact, v.impact);
    if (arrivedAt < 0 && Math.hypot(v.x - tx, v.z - tz) < 25) arrivedAt = i * DT;
  }
  return { v, wallHits, maxImpact, arrivedAt };
}

describe('police driving', () => {
  it('corner speeds are slower for tighter turns', () => {
    expect(cornerSpeed(0.05, 16)).toBe(Infinity);
    expect(cornerSpeed(Math.PI / 2, 16)).toBeGreaterThan(cornerSpeed(Math.PI * 0.9, 16));
    expect(cornerSpeed(Math.PI / 2, 16)).toBeGreaterThan(8);
    expect(cornerSpeed(Math.PI / 2, 16)).toBeLessThan(16);
  });

  it('corridor check refuses paths through buildings', () => {
    const b = city.buildings.find((q) => q.door.side === 'x-')!;
    const z = b.door.z + 3;
    expect(corridorClear(city, b.box.minX - 20, z, b.box.maxX + 20, z, 1.2)).toBe(false);
  });

  for (const [name, args] of [
    ['across downtown at 1 star', [0, 0, 7, 6, 1]],
    ['corner to corner at 3 stars', [8, 0, 1, 8, 3]],
    ['around the block at 5 stars', [4, 4, 5, 2, 5]],
  ] as const) {
    it(`pursuit ${name}: reaches the player without crashing into buildings`, () => {
      const r = chase(...(args as unknown as [number, number, number, number, number]), 90);
      expect(r.arrivedAt).toBeGreaterThan(0);
      expect(r.arrivedAt).toBeLessThan(85);
      expect(r.maxImpact).toBeLessThan(6); // no real crash
      expect(r.v.health).toBeGreaterThan(r.v.spec.maxHealth * 0.9);
    });
  }

  it('12 random pursuits: no building crashes and every car arrives', () => {
    const rng = new Rng(77);
    const failures: string[] = [];
    for (let k = 0; k < 12; k++) {
      const args = [rng.int(0, 8), rng.int(0, 8), rng.int(0, 8), rng.int(0, 8), rng.int(1, 6)] as const;
      if (args[0] === args[2] && args[1] === args[3]) continue;
      const r = chase(...args, 90);
      if (r.maxImpact >= 6 || r.arrivedAt < 0) failures.push(`${args.join(',')}: impact ${r.maxImpact.toFixed(1)} arrived ${r.arrivedAt.toFixed(1)}`);
    }
    expect(failures).toEqual([]);
  }, 60000);

  it('stops short of a player on foot instead of running them over (1 star)', () => {
    const r = chase(3, 3, 3, 5, 1, 40);
    const target = city.traffic.nodes[city.nodeAt[19][13]];
    const d = Math.hypot(r.v.x - (target.x + 9), r.v.z - (target.z + 9));
    expect(speed(r.v)).toBeLessThan(2);
    expect(d).toBeGreaterThan(2.5);
  });

  it('cops on foot path through the door to reach a player inside a building', () => {
    const b = city.buildings.find((q) => q.interior === 'office' && q.district === 'downtown' && q.frame.width >= 12 && q.frame.depth >= 14)!;
    const f = b.frame;
    const inside = { x: f.ox + f.ix * f.depth * 0.6, z: f.oz + f.iz * f.depth * 0.6 };
    const door = b.door;
    // Start the cop around the side of the building, out of sight of the door.
    const startX = (b.box.minX + b.box.maxX) / 2 - Math.sin(door.facing) * ((b.box.maxX - b.box.minX) / 2 + 3) + Math.cos(door.facing) * 0;
    const startZ = (b.box.minZ + b.box.maxZ) / 2 - Math.cos(door.facing) * ((b.box.maxZ - b.box.minZ) / 2 + 3);
    const cop: PedState = {
      id: 1, role: 'cop', x: startX, z: startZ, y: 0, vx: 0, vz: 0, heading: 0, from: 0, to: 0, mode: 'cop', timer: 0,
      threatX: 0, threatZ: 0, health: 90, alive: true, deadTime: 0, shirt: 0, pants: 0, skin: 0, phase: 0, walkSpeed: 1.4,
      fireCooldown: 1, muzzle: 0, wallet: 0, fixed: null, mugged: 0, brave: false, attackCd: 0, armed: false, fightTarget: -1,
    };
    let reached = false;
    for (let i = 0; i < 60 * 75 && !reached; i++) {
      stepCopOnFoot(cop, ctxFor([], inside.x, inside.z, true, [cop]), intel(1, inside.x, inside.z), false, DT);
      if (Math.hypot(cop.x - inside.x, cop.z - inside.z) < 2) reached = true;
    }
    expect(reached).toBe(true);
  });
});
