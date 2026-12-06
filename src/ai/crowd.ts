/**
 * Bodies don't pass through each other (pure: no Three.js, no DOM).
 *
 * - People are pushed out of every vehicle each step (parked and slow cars included). A vehicle
 *   is the same oriented boxes the player's foot collision uses (`vehicleFootBoxes`: the body to
 *   the beltline plus the cabin to the roof), so someone standing on a bonnet or a roof stays
 *   there. This is only the contact: being hit by a moving car (damage, knockdown) is the
 *   simulation's run-over path.
 * - People keep a little apart from each other: a soft push along the line between them, and
 *   someone walking into another person steps to their right so two people meeting head-on
 *   pass instead of stalling.
 *
 * Both use a uniform grid (spatial hash) so ~100 people and ~100 cars cost a few thousand
 * cheap distance checks a step.
 */
import type { VehicleState } from '../vehicle/vehicle';
import { vehicleFootBoxes } from '../vehicle/bodyBox';
import { blocks, type FootBox, pushOutOfBox } from '../core/footCollision';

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

interface Entry {
  box: FootBox;
  boat: boolean;
  /** Bounding radius of the box on the ground plane. */
  rad: number;
}

/** A vehicle's boxes as of its last pose: reused while it stands still (the kerbs are lined with parked cars). */
interface Cached {
  x: number;
  y: number;
  z: number;
  heading: number;
  stamp: number;
  entries: Entry[];
}

/** Vehicles' foot-collision boxes bucketed by an 8 m grid (rebuilt each step). */
export class VehicleGrid {
  private cells = new Map<number, Entry[]>();
  private pool: Entry[][] = [];
  private boxes: FootBox[] = [];
  private cache = new Map<VehicleState, Cached>();
  private stamp = 0;

  build(vehicles: readonly VehicleState[], skip?: (v: VehicleState) => boolean): void {
    for (const list of this.cells.values()) {
      list.length = 0;
      this.pool.push(list);
    }
    this.cells.clear();
    const boxes = this.boxes;
    const stamp = ++this.stamp;
    for (const v of vehicles) {
      if (skip?.(v)) continue;
      let c = this.cache.get(v);
      if (!c || c.x !== v.x || c.y !== v.y || c.z !== v.z || c.heading !== v.heading) {
        // Moved (or new): work its boxes out again, keeping the entry objects.
        boxes.length = 0;
        vehicleFootBoxes(v, boxes);
        if (!c) this.cache.set(v, (c = { x: 0, y: 0, z: 0, heading: 0, stamp, entries: [] }));
        c.x = v.x;
        c.y = v.y;
        c.z = v.z;
        c.heading = v.heading;
        const boat = v.spec.body === 'boat';
        c.entries.length = Math.min(c.entries.length, boxes.length);
        for (let i = 0; i < boxes.length; i++) {
          const b = boxes[i];
          const e = c.entries[i] ?? (c.entries[i] = { box: b, boat, rad: 0 });
          e.box = b;
          e.boat = boat;
          e.rad = Math.hypot(b.hw, b.hl);
        }
      }
      c.stamp = stamp;
      for (const e of c.entries) {
        const b = e.box;
        const rad = e.rad;
        // A box goes in every cell its bounding circle touches.
        const cx0 = Math.floor((b.x - rad) / VCELL);
        const cx1 = Math.floor((b.x + rad) / VCELL);
        const cz0 = Math.floor((b.z - rad) / VCELL);
        const cz1 = Math.floor((b.z + rad) / VCELL);
        for (let cx = cx0; cx <= cx1; cx++) {
          for (let cz = cz0; cz <= cz1; cz++) {
            const k = key(cx, cz);
            let list = this.cells.get(k);
            if (!list) {
              list = this.pool.pop() ?? [];
              this.cells.set(k, list);
            }
            list.push(e);
          }
        }
      }
    }
    // Forget vehicles that have gone (or were skipped this step).
    for (const [v, c] of this.cache) if (c.stamp !== stamp) this.cache.delete(v);
  }

  /**
   * Vehicle boxes within r of (x, z); boats only if `boats`. A box near a cell edge can come
   * up twice: every caller (push-out, support, vault probe) is fine with that.
   */
  forEachBox(x: number, z: number, r: number, fn: (b: FootBox) => void, boats = false): void {
    const cx0 = Math.floor((x - r) / VCELL);
    const cx1 = Math.floor((x + r) / VCELL);
    const cz0 = Math.floor((z - r) / VCELL);
    const cz1 = Math.floor((z + r) / VCELL);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const list = this.cells.get(key(cx, cz));
        if (!list) continue;
        for (const e of list) {
          if (e.boat && !boats) continue;
          const dx = x - e.box.x;
          const dz = z - e.box.z;
          const m = r + e.rad;
          if (dx * dx + dz * dz <= m * m) fn(e.box);
        }
      }
    }
  }

  /**
   * Push a person of radius r out of any vehicle they overlap (and take away their speed into
   * it). Boats only push swimmers (someone on the quay or the beach can step aboard a moored
   * boat whose hull reaches under the shore). Someone standing on a roof or a bonnet stays up
   * there. Returns true if they were touching one.
   */
  pushOut(b: Body, r: number, swimming = false): boolean {
    let touched = false;
    this.forEachBox(b.x, b.z, r, (box) => {
      // Up on a bridge over a vehicle, or down in the water under a car on the bridge.
      if (b.y < box.y0 - 1.6 || !blocks(box, b.y)) return;
      if (pushOutOfBox(b, r, box)) touched = true;
    }, swimming);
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
