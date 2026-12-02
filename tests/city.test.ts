import { describe, expect, it } from 'vitest';
import { City } from '../src/world/city';

describe('procedural city', () => {
  const city = new City(1337);

  it('is deterministic for a seed', () => {
    const again = new City(1337);
    expect(again.buildings).toEqual(city.buildings);
    expect(again.props).toEqual(city.props);
    expect(new City(99).buildings).not.toEqual(city.buildings);
    expect(city.pickupSpawns.filter((p) => p.kind === 'collectible')).toHaveLength(30);
  });

  it('never places a building on a road', () => {
    for (const b of city.buildings) {
      for (const [x, z] of [[b.box.minX, b.box.minZ], [b.box.maxX, b.box.maxZ], [(b.box.minX + b.box.maxX) / 2, (b.box.minZ + b.box.maxZ) / 2]]) {
        expect(city.isOnRoad(x, z)).toBe(false);
      }
    }
  });

  it('has every district and a beach', () => {
    const ds = new Set(city.blocks.map((b) => b.district));
    expect([...ds].sort()).toEqual(['coral', 'downtown', 'harbor', 'heights', 'lantern', 'strip']);
    expect(city.beach.maxX).toBeGreaterThan(city.beach.minX);
  });

  it('places robbable and shoppable locations with CCTV', () => {
    const { locations, cameras } = city;
    const kinds = locations.map((l) => l.kind);
    expect(kinds.filter((k) => k === 'bank')).toHaveLength(1);
    expect(kinds.filter((k) => k === 'store').length).toBeGreaterThanOrEqual(5);
    for (const k of ['gunstore', 'dealership', 'hospital', 'police'] as const) expect(kinds).toContain(k);
    for (const l of locations.filter((q) => q.kind === 'store' || q.kind === 'bank')) expect(l.cameras.length).toBeGreaterThan(0);
    // Markers are reachable (not inside any collidable solid) and cameras can see their marker.
    for (const l of locations) {
      city.forEachSolidNear(l.x, l.z, 0.01, 0.2, 1.8, (s) => {
        const inside = l.x > s.box.minX && l.x < s.box.maxX && l.z > s.box.minZ && l.z < s.box.maxZ;
        expect(inside).toBe(false);
      });
      for (const id of l.cameras) {
        const c = cameras[id];
        const ang = Math.atan2(l.x - c.x, l.z - c.z);
        let d = Math.abs(ang - c.heading) % (Math.PI * 2);
        if (d > Math.PI) d = Math.PI * 2 - d;
        expect(d).toBeLessThan(c.fov / 2);
      }
    }
  });

  it('line of sight is blocked by building walls but not through an open door', () => {
    const b = city.buildings.find((q) => q.door.side === 'x-')!;
    const z = b.door.z + 3;
    expect(city.lineOfSight(b.box.minX - 5, z, b.box.maxX + 5, z)).toBe(false);
    expect(city.lineOfSight(b.box.minX - 5, z, b.box.minX - 1, z)).toBe(true);
    // Through the doorway into the room.
    expect(city.lineOfSight(b.box.minX - 5, b.door.z, b.box.minX + 2, b.door.z)).toBe(true);
  });

  it('every building is hollow with a door a person can walk through', () => {
    for (const b of city.buildings) {
      const f = b.frame;
      // Walk from 2 m outside the door to 1.5 m inside, checking for blocking solids at body height.
      for (let t = -2; t <= 1.5; t += 0.25) {
        const x = b.door.x + Math.sin(b.door.facing) * -t;
        const z = b.door.z + Math.cos(b.door.facing) * -t;
        let blocked = false;
        city.forEachSolidNear(x, z, 0.3, 0.3, 1.8, (s) => {
          if (x > s.box.minX - 0.3 && x < s.box.maxX + 0.3 && z > s.box.minZ - 0.3 && z < s.box.maxZ + 0.3 && s.kind !== 'furniture') blocked = true;
        });
        expect(blocked).toBe(false);
      }
      expect(f.width).toBeGreaterThan(1);
      expect(city.buildingAt(b.door.x - Math.sin(b.door.facing) * 2, b.door.z - Math.cos(b.door.facing) * 2)).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('cable cars', () => {
  it('run on their rails up and down the hill, stopping at corners', async () => {
    const { Simulation } = await import('../src/game/simulation');
    const { emptyInput } = await import('../src/core/input');
    const sim = new Simulation(5);
    const ids = [...sim.cableCars.keys()];
    expect(ids.length).toBe(2);
    const v = sim.vehicleById(ids[0])!;
    const x0 = v.x;
    const z0 = v.z;
    let stopped = 0;
    let maxY = v.y;
    for (let i = 0; i < 60 * 90; i++) {
      sim.step(emptyInput(), 1 / 60);
      if (Math.abs(v.vz) < 0.01) stopped++;
      maxY = Math.max(maxY, v.y);
    }
    expect(Math.abs(v.x - x0)).toBeLessThan(0.01); // on the rails
    expect(Math.abs(v.z - z0)).toBeGreaterThan(100); // travelled
    expect(stopped).toBeGreaterThan(60 * 7); // made stops
    expect(maxY).toBeGreaterThan(10); // climbed the hill
  }, 60000);
});
