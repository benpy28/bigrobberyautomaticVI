import { describe, expect, it } from 'vitest';
import {
  FootBox, FootWorld, findVault, moveFoot, pushOutOfBox, STEP_UP, stepVault, supportAt, VAULT_MAX, VAULT_MIN, vaultDuration,
} from '../src/core/footCollision';
import { vehicleFootBoxes, bodyTop, beltLine } from '../src/vehicle/bodyBox';
import { SPECS } from '../src/vehicle/specs';

const R = 0.42;

function world(boxes: FootBox[]): FootWorld {
  return {
    boxes: (_x, _z, _r, fn) => boxes.forEach(fn),
    ground: () => 0,
  };
}

const wall = (x: number, z: number, hw: number, hl: number, h: number, heading = 0): FootBox => ({ x, z, heading, hw, hl, y0: 0, y1: h, kind: 'solid', id: 1 });

function sedan(x: number, z: number, heading = 0) {
  const out: FootBox[] = [];
  vehicleFootBoxes({ id: 7, x, y: 0, z, heading, spec: SPECS.sedan }, out);
  return out;
}

describe('foot collision', () => {
  it('a body is pushed out of a box along its nearest face, keeping the speed along it', () => {
    const p = { x: 0.9, z: 0.3, y: 0, vx: -3, vz: 2, };
    const n = pushOutOfBox(p, R, wall(0, 0, 1, 2, 2));
    expect(n).not.toBeNull();
    // heading 0: the box's width runs along x (right = -x); its face is at |x| = 1.
    expect(p.x).toBeCloseTo(1 + R, 5);
    expect(p.vx).toBeCloseTo(0, 5);
    expect(p.vz).toBe(2);
  });

  it('slides along an angled car instead of sticking', () => {
    const w = world(sedan(0, 0, 0.5));
    const p = { x: -3, z: -4, y: 0, vx: 0, vz: 0 };
    // Walk at the car's side at a slant for 3 s: it must keep moving, never get inside.
    let travelled = 0;
    for (let i = 0; i < 180; i++) {
      const before = { x: p.x, z: p.z };
      p.vx = 2.5;
      p.vz = 3;
      moveFoot(p, R, p.vx / 60, p.vz / 60, w);
      travelled += Math.hypot(p.x - before.x, p.z - before.z);
      for (const b of sedan(0, 0, 0.5)) {
        const dx = p.x - b.x, dz = p.z - b.z;
        const lf = dx * Math.sin(b.heading) + dz * Math.cos(b.heading);
        const lr = -dx * Math.cos(b.heading) + dz * Math.sin(b.heading);
        expect(Math.abs(lr) < b.hw && Math.abs(lf) < b.hl).toBe(false);
      }
    }
    expect(travelled).toBeGreaterThan(5);
  });

  it('no tunnelling: a body thrown at 40 m/s into a car stops at its side', () => {
    const w = world(sedan(0, 0, 0));
    const p = { x: 3, z: 0, y: 0, vx: -40, vz: 0 };
    moveFoot(p, R, -40 / 60 * 3, 0, w); // three steps' worth in one go
    expect(p.x).toBeGreaterThan(SPECS.sedan.width / 2 + R - 0.01);
  });

  it('steps up kerbs and low ledges, but not walls', () => {
    const w = world([wall(0, 0, 1, 1, STEP_UP - 0.05), wall(5, 0, 1, 1, 0.6)]);
    expect(supportAt(w, 0, 0, 0)).toBeCloseTo(STEP_UP - 0.05);
    const p = { x: -2, z: 0, y: 0, vx: 3, vz: 0 };
    moveFoot(p, R, 1.5, 0, w);
    expect(p.x).toBeCloseTo(-0.5, 5); // walked onto the step
    const q = { x: 3, z: 0, y: 0, vx: 3, vz: 0 };
    moveFoot(q, R, 1.5, 0, w);
    expect(q.x).toBeLessThan(4 - R + 0.01); // blocked by the 0.6 m wall
  });

  it('stands on a car roof once up there', () => {
    const w = world(sedan(0, 0, 0));
    const top = bodyTop(SPECS.sedan);
    const cabin = sedan(0, 0, 0)[1];
    expect(supportAt(w, cabin.x, cabin.z, top)).toBeCloseTo(top);
    // On the bonnet, in front of the windscreen.
    expect(supportAt(w, 0, SPECS.sedan.length / 2 - 0.3, beltLine(SPECS.sedan))).toBeCloseTo(beltLine(SPECS.sedan));
    expect(supportAt(w, 0, 0, 0)).toBe(0);
  });
});

describe('vaulting', () => {
  it('vault heights: a bench to a chest-high wall', () => {
    expect(VAULT_MIN).toBeGreaterThanOrEqual(0.45);
    expect(VAULT_MAX).toBeLessThanOrEqual(1.35);
    expect(vaultDuration(0.5)).toBeGreaterThanOrEqual(0.45);
    expect(vaultDuration(1.3)).toBeLessThanOrEqual(0.7);
  });

  it('over a car bonnet from the side, landing clear on the far side', () => {
    const boxes = sedan(0, 0, 0);
    const w = world(boxes);
    const z = SPECS.sedan.length / 2 - 0.5; // across the bonnet
    const v = findVault(w, 1.4, z, 0, -1, 0, R, false)!;
    expect(v).not.toBeNull();
    expect(v.kind).toBe('vault');
    expect(v.toX).toBeLessThan(-SPECS.sedan.width / 2 - R);
    expect(v.topY).toBeCloseTo(beltLine(SPECS.sedan));
    const p = { x: 1.4, z, y: 0, vx: 0, vz: 0 };
    let steps = 0;
    let minClear = Infinity;
    while (!stepVault(p, v, 1 / 60)) {
      steps++;
      if (Math.abs(p.x) < SPECS.sedan.width / 2 - 0.2) minClear = Math.min(minClear, p.y - v.topY);
    }
    expect(steps / 60).toBeLessThan(1);
    expect(minClear).toBeGreaterThan(-0.35); // over the top, not through the car
    expect(p.x).toBeCloseTo(v.toX);
  });

  it('across the cabin a car is too high to vault: jumping climbs onto the roof', () => {
    const w = world(sedan(0, 0, 0));
    expect(findVault(w, 1.4, -0.3, 0, -1, 0, R, false)).toBeNull();
    const c = findVault(w, 1.4, -0.3, 0, -1, 0, R, true)!;
    expect(c.kind).toBe('climb');
    expect(c.toY).toBeCloseTo(bodyTop(SPECS.sedan));
  });

  it('a 2 m wall blocks; no room on the far side blocks; nothing ahead is nothing', () => {
    expect(findVault(world([wall(0, 0, 0.3, 5, 2)]), 1, 0, 0, -1, 0, R, true)).toBeNull();
    // A low wall right against a tall one.
    const crowded = world([wall(0, 0, 0.3, 5, 1), wall(-0.8, 0, 0.3, 5, 3)]);
    expect(findVault(crowded, 1, 0, 0, -1, 0, R, false)).toBeNull();
    expect(findVault(world([wall(0, 0, 0.3, 5, 1)]), 1, 0, 0, -1, 0, R, false)?.kind).toBe('vault');
    expect(findVault(world([wall(0, 0, 0.3, 5, 1)]), 4, 0, 0, -1, 0, R, false)).toBeNull();
  });

  it('a van side is a wall', () => {
    const out: FootBox[] = [];
    vehicleFootBoxes({ id: 3, x: 0, y: 0, z: 0, heading: 0, spec: SPECS.van }, out);
    expect(findVault(world(out), 1.6, 0, 0, -1, 0, R, true)).toBeNull();
  });
});
