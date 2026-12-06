/**
 * Bodies don't pass through each other (pure: no Three.js, no DOM).
 *
 * - People are pushed out of every vehicle's collision circles each step (parked and slow cars
 *   included). This is only the contact: being hit by a moving car (damage, knockdown) is the
 *   simulation's run-over path.
 * - People keep a little apart from each other: a soft push along the line between them, and
 *   someone walking into another person steps to their right so two people meeting head-on
 *   pass instead of stalling.
 *
 * Both use a uniform grid (spatial hash) so ~100 people and ~100 cars cost a few thousand
 * cheap distance checks a step.
 */
import { collisionCircles, type VehicleState } from '../vehicle/vehicle';

export interface Body {
  x: number;
  z: number;
  y: number;
  vx: number;
  vz: number;
}

const VCELL = 8;
const PCELL = 2;

function key(cx: number, cz: number): number {
  return (cx + 4096) * 8192 + (cz + 4096);
}

interface Circle {
  x: number;
  z: number;
  r: number;
  y: number;
  boat: boolean;
}

/** Vehicles' collision circles bucketed by an 8 m grid (rebuilt each step). */
export class VehicleGrid {
  private cells = new Map<number, Circle[]>();
  private pool: Circle[][] = [];

  build(vehicles: readonly VehicleState[], skip?: (v: VehicleState) => boolean): void {
    for (const list of this.cells.values()) {
      list.length = 0;
      this.pool.push(list);
    }
    this.cells.clear();
    for (const v of vehicles) {
      if (skip?.(v)) continue;
      for (const c of collisionCircles(v)) {
        const k = key(Math.floor(c.x / VCELL), Math.floor(c.z / VCELL));
        let list = this.cells.get(k);
        if (!list) {
          list = this.pool.pop() ?? [];
          this.cells.set(k, list);
        }
        list.push({ x: c.x, z: c.z, r: c.r, y: v.y, boat: v.spec.body === 'boat' });
      }
    }
  }

  /**
   * Push a person of radius r out of any vehicle they overlap (and take away their speed into
   * it). Boats only push swimmers (someone on the quay or the beach can step aboard a moored
   * boat whose hull reaches under the shore). Returns true if they were touching one.
   */
  pushOut(b: Body, r: number, swimming = false): boolean {
    let touched = false;
    const cx = Math.floor(b.x / VCELL);
    const cz = Math.floor(b.z / VCELL);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const list = this.cells.get(key(cx + i, cz + j));
        if (!list) continue;
        for (const c of list) {
          if (c.boat && !swimming) continue;
          // Up on a bridge over a boat, or down in the water under a car on the bridge.
          if (Math.abs(b.y - c.y) > 1.6) continue;
          const dx = b.x - c.x;
          const dz = b.z - c.z;
          const min = c.r + r;
          const d2 = dx * dx + dz * dz;
          if (d2 >= min * min) continue;
          const d = Math.sqrt(d2);
          const nx = d > 1e-6 ? dx / d : 1;
          const nz = d > 1e-6 ? dz / d : 0;
          b.x = c.x + nx * min;
          b.z = c.z + nz * min;
          const vn = b.vx * nx + b.vz * nz;
          if (vn < 0) {
            b.vx -= vn * nx;
            b.vz -= vn * nz;
          }
          touched = true;
        }
      }
    }
    return touched;
  }
}

/**
 * Soft separation between people. `weight` per body: 0 = doesn't budge (a clerk at the counter),
 * 1 = an ordinary person. Returns the number of pairs checked (for cost tests).
 */
export class CrowdGrid {
  private head = new Map<number, number>();
  private next: number[] = [];

  separate(bodies: readonly Body[], radius: readonly number[], weight: readonly number[], dt: number): number {
    this.head.clear();
    this.next.length = bodies.length;
    for (let i = 0; i < bodies.length; i++) {
      const k = key(Math.floor(bodies[i].x / PCELL), Math.floor(bodies[i].z / PCELL));
      this.next[i] = this.head.get(k) ?? -1;
      this.head.set(k, i);
    }
    const k = Math.min(1, dt * 12);
    let checks = 0;
    for (let a = 0; a < bodies.length; a++) {
      const A = bodies[a];
      const cx = Math.floor(A.x / PCELL);
      const cz = Math.floor(A.z / PCELL);
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          for (let b = this.head.get(key(cx + i, cz + j)) ?? -1; b >= 0; b = this.next[b]) {
            if (b <= a) continue;
            checks++;
            const B = bodies[b];
            if (Math.abs(A.y - B.y) > 1.2) continue;
            const dx = B.x - A.x;
            const dz = B.z - A.z;
            const min = radius[a] + radius[b];
            const d2 = dx * dx + dz * dz;
            if (d2 >= min * min) continue;
            const wa = weight[a];
            const wb = weight[b];
            if (wa + wb === 0) continue;
            const d = Math.sqrt(d2);
            const nx = d > 1e-6 ? dx / d : (a % 2 ? 1 : -1);
            const nz = d > 1e-6 ? dz / d : 0;
            const push = (min - d) * k;
            const sa = wa / (wa + wb);
            const sb = wb / (wa + wb);
            A.x -= nx * push * sa;
            A.z -= nz * push * sa;
            B.x += nx * push * sb;
            B.z += nz * push * sb;
            // Walking into someone: step to your right (head-on, both do, so they pass).
            sidestep(A, nx, nz, push * sa);
            sidestep(B, -nx, -nz, push * sb);
          }
        }
      }
    }
    return checks;
  }
}

function sidestep(p: Body, tx: number, tz: number, amount: number): void {
  const sp = Math.hypot(p.vx, p.vz);
  if (sp < 0.3 || amount <= 0) return;
  // Only if they're heading into the other person.
  if ((p.vx * tx + p.vz * tz) / sp < 0.3) return;
  // right(h) for forward (fx, fz) is (-fz, fx).
  p.x += (-p.vz / sp) * amount;
  p.z += (p.vx / sp) * amount;
}
