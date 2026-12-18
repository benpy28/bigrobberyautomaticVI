import { describe, expect, it } from 'vitest';
import { bodyTooClose, cameraClearDistance, easePull, nearPlaneRadius, withCameraExtras, type CamSolid, type SolidQuery } from '../src/core/cameraClear';
import { City } from '../src/world/city';

const wall = (minX: number, maxX: number, minZ: number, maxZ: number, kind = 'wall', maxY = 12): CamSolid => ({
  box: { minX, maxX, minZ, maxZ }, minY: 0, maxY, kind, collide: true,
});

describe('camera collision (cameraClearDistance)', () => {
  it('in an open street the camera is left where it wants to be', () => {
    const solids = [wall(20, 40, -10, 10)]; // a building well off to the side
    const d = cameraClearDistance(solids, { x: 0, y: 1.6, z: 0 }, { x: 0, y: 3, z: -6 }, 0.35);
    expect(d).toBeCloseTo(Math.hypot(1.4, 6), 6);
  });

  it('in an alley, a camera that would sit behind a 0.6 m wall is pulled in front of it, near plane included', () => {
    // Player in an alley running along z, 3 m wide; the camera swings out sideways through the west wall.
    const solids = [wall(-2.1, -1.5, -30, 30), wall(1.5, 2.1, -30, 30)];
    const from = { x: 0, y: 1.6, z: 0 };
    const to = { x: -4.4, y: 2.2, z: -0.6 };
    const r = 0.35;
    const d = cameraClearDistance(solids, from, to, r);
    const len = Math.hypot(4.4, 0.6, 0.6);
    const cx = from.x + ((to.x - from.x) / len) * d;
    expect(d).toBeLessThan(len);
    expect(cx).toBeGreaterThan(-1.5 + r - 0.03); // the near-plane sphere stays on the alley side of the wall
  });

  it('a wanted spot inside a wall pulls the camera in front of it', () => {
    const solids = [wall(-0.3, 0.3, -5, -3)];
    const d = cameraClearDistance(solids, { x: 0, y: 1.6, z: 0 }, { x: 0, y: 1.6, z: -4 }, 0.3);
    expect(d).toBeLessThanOrEqual(3 - 0.3 + 1e-6);
    expect(d).toBeGreaterThan(2.5);
  });

  it('checks the sides too: a ray that just misses a corner still keeps the frame clear of it', () => {
    // The wall's corner is 0.2 m off the centre line: a bare ray misses, the camera's frame would not.
    const solids = [wall(0.2, 3, -5, -4.4)];
    const d = cameraClearDistance(solids, { x: 0, y: 1.6, z: 0 }, { x: 0, y: 1.6, z: -8 }, 0.3);
    expect(d).toBeLessThan(4.4);
    expect(cameraClearDistance(solids, { x: 0, y: 1.6, z: 0 }, { x: 0, y: 1.6, z: -8 }, 0)).toBeCloseTo(8, 6);
  });

  it('standing with your back to a wall the camera can still swing away from it', () => {
    const solids = [wall(-0.6, 0, -10, 10)];
    // Target 0.15 m from the wall, camera behind and to the +x side: away from the wall.
    const d = cameraClearDistance(solids, { x: 0.15, y: 1.6, z: 0 }, { x: 3, y: 2, z: -3 }, 0.35);
    expect(d).toBeCloseTo(Math.hypot(2.85, 0.4, 3), 6);
  });

  it('ignores invisible doorway blockers and indoor furniture', () => {
    const solids = [wall(-1, 1, -3, -2.6, 'doorway', 2), wall(-1, 1, -2, -1.6, 'furniture', 1.9)];
    expect(cameraClearDistance(solids, { x: 0, y: 1.6, z: 0 }, { x: 0, y: 1.6, z: -5 }, 0.3)).toBeCloseTo(5, 6);
  });

  it('works with the city grid: from inside an alley the camera never ends up inside a building', () => {
    const city = new City(1337);
    let checked = 0;
    for (const b of city.buildings.slice(0, 120)) {
      // Stand just outside the wall the door is in and look back through the building.
      const d = b.door;
      const fx = Math.sin(d.facing);
      const fz = Math.cos(d.facing);
      for (const side of [-1, 1]) {
        // Beside the door (not through it), 1.2 m out from the wall.
        const from = { x: d.x + fx * 1.2 + fz * side * 3, y: city.groundHeight(d.x, d.z) + 1.6, z: d.z + fz * 1.2 - fx * side * 3 };
        const to = { x: from.x - fx * 4 + fz * side * 2, y: from.y + 1, z: from.z - fz * 4 - fx * side * 2 };
        const len = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
        const t = cameraClearDistance(city.grid, from, to, 0.35);
        const cx = from.x + ((to.x - from.x) / len) * t;
        const cz = from.z + ((to.z - from.z) / len) * t;
        expect(city.buildingAt(cx, cz)).toBe(-1);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('the probe covers the near plane at every graphics setting', () => {
    for (const [fov, aspect] of [[70, 16 / 9], [90, 21 / 9], [100, 2.39]]) {
      const r = nearPlaneRadius(0.1, fov, aspect);
      const halfH = 0.1 * Math.tan((fov * Math.PI) / 360);
      expect(r).toBeGreaterThan(Math.hypot(0.1, halfH, halfH * aspect));
      expect(r).toBeLessThan(0.6);
    }
  });

  it('the arm pulls in at once and lets out gently, the same at any frame rate', () => {
    expect(easePull(0, 3, 1 / 60)).toBe(3);
    // Easing out over half a second: same result at 30, 60 or 144 fps.
    const run = (fps: number) => {
      let p = 3;
      for (let i = 0; i < fps / 2; i++) p = easePull(p, 0, 1 / fps);
      return p;
    };
    expect(run(60)).toBeGreaterThan(0.3);
    expect(run(60)).toBeLessThan(1.5);
    expect(Math.abs(run(30) - run(144))).toBeLessThan(1e-6);
  });
});

describe('player hidden with the camera at their head (bodyTooClose)', () => {
  const foot = { x: 0, y: 0, z: 0 };
  it('never at the normal arm lengths', () => {
    // 4.4 m behind the shoulder, 2.2 m aiming, 0.8 m with a scope (shoulder 0.7 m right)
    for (const back of [4.4, 2.2, 0.8]) expect(bodyTooClose({ x: 0.7, y: 1.75, z: -back }, foot, false)).toBe(false);
  });
  it('pulled in to the head it hides, and shows again only once clear (no flicker)', () => {
    expect(bodyTooClose({ x: 0.2, y: 1.7, z: -0.1 }, foot, false)).toBe(true);
    expect(bodyTooClose({ x: 0.3, y: 1.7, z: -0.5 }, foot, true)).toBe(true);
    expect(bodyTooClose({ x: 0.3, y: 1.7, z: -0.5 }, foot, false)).toBe(false);
    expect(bodyTooClose({ x: 0.3, y: 1.7, z: -0.8 }, foot, true)).toBe(false);
  });
  it('a camera right above the head counts as at the body', () => {
    expect(bodyTooClose({ x: 0, y: 2.2, z: 0 }, foot, false)).toBe(true);
  });
});

describe('camera extras (withCameraExtras: relief only the camera keeps clear of)', () => {
  const list = (items: CamSolid[]): SolidQuery => ({ forEachIn: (_a, _b, _c, _d, fn) => items.forEach(fn) });
  it('a shopfront standing 0.55 m off the wall keeps the camera that much further out', () => {
    // The building's wall face at x = 0 (the box behind it), its shopfront 0.55 m proud of it.
    const building = [wall(-10, 0, -20, 20)];
    const front = wall(0, 0.55, -8, 8, 'relief', 4.1);
    const from = { x: 2.5, y: 1.6, z: 0 };
    const to = { x: -1.5, y: 2.2, z: -0.6 }; // the arm swings back into the wall
    const r = 0.35;
    const plain = cameraClearDistance(list(building), from, to, r);
    const withFront = cameraClearDistance(withCameraExtras(list(building), [front]), from, to, r);
    const len = Math.hypot(4, 0.6, 0.6);
    const xAt = (d: number) => from.x + ((to.x - from.x) / len) * d;
    expect(xAt(plain)).toBeLessThan(0.55 + r - 0.05); // without it the near plane reaches into the pilasters
    expect(xAt(withFront)).toBeGreaterThan(0.55 + r - 0.03);
  });
  it('visits each extra once, only near the query, and none when there are none', () => {
    const base = list([]);
    expect(withCameraExtras(base, [])).toBe(base);
    const extras = [wall(0, 40, 0, 1, 'relief'), wall(100, 101, 100, 101, 'relief')];
    const q = withCameraExtras(base, extras);
    const seen: CamSolid[] = [];
    q.forEachIn(-5, -5, 50, 5, (s) => seen.push(s));
    expect(seen).toEqual([extras[0]]);
    seen.length = 0;
    q.forEachIn(95, 95, 105, 105, (s) => seen.push(s));
    expect(seen).toEqual([extras[1]]);
  });
});
