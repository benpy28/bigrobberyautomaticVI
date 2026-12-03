/**
 * Street furniture a vehicle can knock over: lamp posts, street trees, bins,
 * hydrants, benches, café tables, stalls and so on. Pure (no Three.js).
 *
 * Hitting one never damages the vehicle; it just costs a bit of speed (more for
 * a lamp post or a tree than a bin). The prop tips over in the direction the
 * car was going and stays down until you're well away, then it's put back.
 */
import type { City, Prop } from './city';

/** Collision radius by kind (metres). */
export const PROP_RADIUS: Record<Prop['kind'], number> = {
  lamp: 0.25, palm: 0.4, hydrant: 0.25, bench: 1.1, bin: 0.35, newsbox: 0.35, mailbox: 0.35,
  planter: 0.7, bikerack: 0.9, cafe: 1.0, stall: 1.2, cart: 1.0,
};

/** Fraction of speed kept after hitting one. */
export const PROP_DRAG: Record<Prop['kind'], number> = {
  lamp: 0.9, palm: 0.85, hydrant: 0.95, bench: 0.93, bin: 0.97, newsbox: 0.97, mailbox: 0.96,
  planter: 0.92, bikerack: 0.95, cafe: 0.97, stall: 0.92, cart: 0.94,
};

/** Slower than this, a car just nudges it (and stops against nothing: props aren't walls). */
export const KNOCK_SPEED = 3;
/** Fallen props are tidied up once you're this far away and they've been down a while. */
export const RESET_DIST = 260;
export const RESET_AGE = 45;

export interface FallenProp {
  /** Simulation time it was hit. */
  t: number;
  /** Direction it falls (unit vector on the ground). */
  dx: number;
  dz: number;
}

export interface KnockVehicle {
  x: number;
  z: number;
  vx: number;
  vz: number;
  heading: number;
  spec: { length: number; width: number };
}

const CELL = 8;

export class StreetProps {
  /** prop index → how it fell. */
  readonly fallen = new Map<number, FallenProp>();
  private grid = new Map<number, number[]>();

  constructor(private readonly city: Pick<City, 'props'>) {
    city.props.forEach((p, i) => {
      const k = key(Math.floor(p.x / CELL), Math.floor(p.z / CELL));
      let list = this.grid.get(k);
      if (!list) this.grid.set(k, (list = []));
      list.push(i);
    });
  }

  /**
   * Knock over anything the vehicle is driving through. Returns the props hit
   * this step (the caller slows the car and plays a sound).
   */
  hit(v: KnockVehicle, time: number): number[] {
    const sp = Math.hypot(v.vx, v.vz);
    if (sp < KNOCK_SPEED) return [];
    const out: number[] = [];
    const reach = Math.max(v.spec.length, v.spec.width) / 2 + 1.5;
    const s = Math.sin(v.heading);
    const c = Math.cos(v.heading);
    const cx0 = Math.floor((v.x - reach) / CELL);
    const cx1 = Math.floor((v.x + reach) / CELL);
    const cz0 = Math.floor((v.z - reach) / CELL);
    const cz1 = Math.floor((v.z + reach) / CELL);
    for (let gx = cx0; gx <= cx1; gx++) {
      for (let gz = cz0; gz <= cz1; gz++) {
        const list = this.grid.get(key(gx, gz));
        if (!list) continue;
        for (const i of list) {
          if (this.fallen.has(i)) continue;
          const p = this.city.props[i];
          const r = PROP_RADIUS[p.kind];
          // Into the car's frame: forward = (sin h, cos h), right = (-cos h, sin h).
          const dx = p.x - v.x;
          const dz = p.z - v.z;
          const along = dx * s + dz * c;
          const across = -dx * c + dz * s;
          if (Math.abs(along) > v.spec.length / 2 + r || Math.abs(across) > v.spec.width / 2 + r) continue;
          // It falls the way the car was going, pushed a little off to the side it was struck on.
          let fx = v.vx / sp;
          let fz = v.vz / sp;
          const side = Math.sign(across) * 0.35;
          fx += -c * side;
          fz += s * side;
          const fl = Math.hypot(fx, fz) || 1;
          this.fallen.set(i, { t: time, dx: fx / fl, dz: fz / fl });
          out.push(i);
        }
      }
    }
    return out;
  }

  /** Put props back once nobody's around to see it. */
  tidy(px: number, pz: number, time: number): void {
    for (const [i, f] of this.fallen) {
      const p = this.city.props[i];
      if (time - f.t > RESET_AGE && Math.hypot(p.x - px, p.z - pz) > RESET_DIST) this.fallen.delete(i);
    }
  }
}

function key(x: number, z: number): number {
  return (x + 4096) * 8192 + (z + 4096);
}
