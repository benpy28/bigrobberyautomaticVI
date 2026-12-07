import { describe, expect, it } from 'vitest';
import { doorBottom, doorOutline, emptySoup, inDoor, soupCount, splitSoup, type DoorShape, type Field, type Soup } from '../src/render/doorCut';

/** A flat side panel at x = 1 over z in [-2, 2], y in [0, 1.2], as a grid of triangles. */
function panel(step: number): Soup {
  const t = emptySoup();
  const push = (y: number, z: number) => {
    t.pos.push(1, y, z);
    t.nrm.push(1, 0, 0);
    t.uv.push(z, y);
    t.win.push(-1);
    t.win2.push(-1);
  };
  for (let z = -2; z < 2 - 1e-9; z += step) {
    for (let y = 0; y < 1.2 - 1e-9; y += step) {
      push(y, z), push(y, z + step), push(y + step, z + step);
      push(y, z), push(y + step, z + step), push(y + step, z);
    }
  }
  return t;
}

function area(t: Soup): number {
  let a = 0;
  const p = t.pos;
  for (let i = 0; i < p.length; i += 9) {
    const ux = p[i + 3] - p[i], uy = p[i + 4] - p[i + 1], uz = p[i + 5] - p[i + 2];
    const vx = p[i + 6] - p[i], vy = p[i + 7] - p[i + 1], vz = p[i + 8] - p[i + 2];
    a += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
  }
  return a;
}

// A sedan-like front door: shut lines at z 0.9 / -0.3, bottom 0.3, belt 1.0, the front wheel's arch at z 1.3.
const shape: DoorShape = { z0: 0.9, z1: -0.3, yb: 0.3, belt: 1.0, arches: [[1.3, 0.35, 0.5]] };
const fields: Field[] = [
  (_x, _y, z) => shape.z0 - z,
  (_x, _y, z) => z - shape.z1,
  (_x, y) => y - shape.yb,
  (_x, y) => shape.belt - y,
  (_x, y, z) => Math.hypot(z - 1.3, y - 0.35) - 0.5,
];

/** The region's area by fine sampling. */
function regionArea(): number {
  let n = 0;
  const h = 0.002;
  for (let z = shape.z1; z < shape.z0; z += h) for (let y = shape.yb; y < shape.belt; y += h) if (inDoor(shape, z + h / 2, y + h / 2)) n++;
  return n * h * h;
}

describe('cutting a door out of a body', () => {
  it('splits the soup without losing or doubling any surface', () => {
    const t = panel(0.07);
    const { inside, outside } = splitSoup(t, fields);
    expect(soupCount(inside) % 3).toBe(0);
    expect(soupCount(outside) % 3).toBe(0);
    expect(area(inside) + area(outside)).toBeCloseTo(area(t), 6);
  });

  it('the door piece is the door region (shut lines, bottom edge, the arc round the arch)', () => {
    const { inside } = splitSoup(panel(0.05), fields);
    // Chords of the arc: within a fraction of a percent of the exact shape.
    expect(Math.abs(area(inside) - regionArea()) / regionArea()).toBeLessThan(0.01);
    // Every vertex of the door piece is in (or on the edge of) the region.
    for (let i = 0; i < inside.pos.length; i += 3) {
      const y = inside.pos[i + 1];
      const z = inside.pos[i + 2];
      expect(z).toBeGreaterThanOrEqual(shape.z1 - 1e-9);
      expect(z).toBeLessThanOrEqual(shape.z0 + 1e-9);
      expect(y).toBeGreaterThanOrEqual(shape.yb - 1e-9);
      expect(Math.hypot(z - 1.3, y - 0.35)).toBeGreaterThanOrEqual(0.5 - 0.002);
    }
  });

  it('keeps attributes interpolated along the cut (normals unit length)', () => {
    const { inside } = splitSoup(panel(0.09), fields);
    for (let i = 0; i < inside.nrm.length; i += 3) expect(Math.hypot(inside.nrm[i], inside.nrm[i + 1], inside.nrm[i + 2])).toBeCloseTo(1, 6);
    for (let i = 0; i < inside.uv.length; i += 2) {
      // uv was (z, y): still matches the position after clipping.
      expect(inside.uv[i]).toBeCloseTo(inside.pos[(i / 2) * 3 + 2], 6);
      expect(inside.uv[i + 1]).toBeCloseTo(inside.pos[(i / 2) * 3 + 1], 6);
    }
  });

  it('the door bottom follows the arc near the wheel and the sill elsewhere', () => {
    expect(doorBottom(shape, 0)).toBe(0.3);
    // In front of z = 0.8 the arch's arc (r 0.5 round z 1.3) lifts the bottom edge.
    expect(doorBottom(shape, 0.85)).toBeGreaterThan(0.5);
    expect(inDoor(shape, 0.88, 0.4)).toBe(false);
    expect(inDoor(shape, 0.5, 0.4)).toBe(true);
  });

  it('outlines the panel: down the rear edge, along the bottom and the arc, up the front edge', () => {
    const ol = doorOutline(shape);
    expect(ol[0]).toEqual([shape.z1, shape.belt]);
    expect(ol[ol.length - 1]).toEqual([shape.z0, shape.belt]);
    for (let i = 1; i < ol.length; i++) {
      // Steps are short and the walk goes forward (never back along z).
      expect(Math.hypot(ol[i][0] - ol[i - 1][0], ol[i][1] - ol[i - 1][1])).toBeLessThan(0.06);
      expect(ol[i][0]).toBeGreaterThanOrEqual(ol[i - 1][0] - 1e-9);
    }
    // On the region's boundary: the bottom edge, the arc, or a shut line.
    for (const [z, y] of ol) {
      const onArc = Math.abs(Math.hypot(z - 1.3, y - 0.35) - 0.5) < 1e-6;
      const onEdge = Math.abs(z - shape.z0) < 1e-9 || Math.abs(z - shape.z1) < 1e-9 || Math.abs(y - shape.yb) < 1e-9;
      expect(onArc || onEdge).toBe(true);
    }
  });
});
