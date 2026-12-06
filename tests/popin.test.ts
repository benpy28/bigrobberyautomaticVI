import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { forward } from '../src/core/math';

const DT = 1 / 60;

/** The real lens (with a little margin): 16:9 at a ~60 degree vertical field of view. */
const HALF_FOV = 0.85;

describe('no pop-in', () => {
  it('over a long drive, no traffic car spawns or despawns in plain view of the camera within 200 m', () => {
    const sim = new Simulation(7);
    const city = sim.city;
    // A long avenue through the middle of the map: travel north along its pavement at 15 m/s.
    const road = city.roadsX.find((r, i) => r.avenue && i > 6)!;
    const x = road.c + road.width / 2 + 1.2;
    let z = city.roadsZ[3].c;
    const yaw = 0; // camera looks along +Z, the way we're going
    const seen = (px: number, pz: number, py: number) => {
      const f = forward(yaw);
      const cx = sim.player.x - f.x * 5;
      const cz = sim.player.z - f.z * 5;
      const cy = sim.player.y + 2.6;
      const dx = px - cx;
      const dz = pz - cz;
      const d = Math.hypot(dx, dz);
      if (d > 200) return false;
      if ((dx * f.x + dz * f.z) / d < Math.cos(HALF_FOV)) return false;
      return sim.clearShot(cx, cy, cz, px, py + 1, pz);
    };
    let spawns = 0;
    let despawns = 0;
    const bad: string[] = [];
    let last = new Map<number, { x: number; y: number; z: number }>();
    for (let i = 0; i < 60 * 50; i++) {
      z += 15 * DT;
      sim.player.x = x;
      sim.player.z = z;
      sim.player.y = city.groundHeight(x, z);
      sim.player.vx = 0;
      sim.player.vz = 15;
      sim.step({ ...emptyInput(), cameraYaw: yaw }, DT);
      const now = new Map<number, { x: number; y: number; z: number }>();
      for (const id of sim.traffic.keys()) {
        const v = sim.vehicleById(id);
        if (v) now.set(id, { x: v.x, y: v.y, z: v.z });
      }
      if (i > 0) {
        for (const [id, p] of now) {
          if (last.has(id)) continue;
          spawns++;
          if (seen(p.x, p.z, p.y)) bad.push(`spawned ${id} at ${Math.round(Math.hypot(p.x - x, p.z - z))} m`);
        }
        for (const [id, p] of last) {
          if (now.has(id) || sim.vehicleById(id)) continue;
          despawns++;
          if (seen(p.x, p.z, p.y)) bad.push(`despawned ${id} at ${Math.round(Math.hypot(p.x - x, p.z - z))} m`);
        }
      }
      last = now;
    }
    expect(spawns).toBeGreaterThan(5);
    expect(despawns).toBeGreaterThan(5);
    expect(bad).toEqual([]);
  }, 600_000);
});
