/**
 * Gunfire hitting an occupied car: where the round lands. Pure (no Three.js).
 *
 * The side of the car facing the shooter takes the hit. Most rounds go into
 * the bodywork (a hole, a little damage) and do nothing to whoever is inside.
 * Only a round through a window can reach you. Front hits can hole the radiator
 * and engine (less power); rear hits can puncture the fuel tank (a slow leak);
 * any wheel facing the shooter can burst. Bullets never set the car alight: the
 * same 16% health floor as everywhere else.
 */
import type { VehicleState } from './vehicle';
import { partsBullet } from './parts';

export type CarSide = 'front' | 'rear' | 'left' | 'right';
export type CarPart = 'body' | 'glass' | 'tyre' | 'engine' | 'tank';

/** Window bits in VehicleState.glass. */
export const GLASS_BIT: Record<CarSide, number> = { front: 1, rear: 2, left: 4, right: 8 };
/** Most bullet holes remembered per car (oldest dropped). */
export const MAX_HOLES = 48;
/** Health floor for gunfire (fires start at 15%). */
export const BULLET_FLOOR = 0.16;

export interface BulletHole {
  /** Local coordinates: x right(-)/left(+), y up from the ground, z forward. */
  x: number;
  y: number;
  z: number;
  side: CarSide;
  glass: boolean;
}

export interface CarHit {
  side: CarSide;
  part: CarPart;
  /** The round came through a window and reached the occupant. */
  throughToYou: boolean;
}

/** Which side of the car faces a shooter at (sx, sz). */
export function sideFacing(v: Pick<VehicleState, 'x' | 'z' | 'heading' | 'spec'>, sx: number, sz: number): CarSide {
  const dx = sx - v.x;
  const dz = sz - v.z;
  const s = Math.sin(v.heading);
  const c = Math.cos(v.heading);
  const along = dx * s + dz * c; // + ahead
  const across = -dx * c + dz * s; // + to the car's right
  // Compare against the car's proportions so a shot from the front quarter hits the front.
  if (Math.abs(along) / (v.spec.length / 2) > Math.abs(across) / (v.spec.width / 2)) return along > 0 ? 'front' : 'rear';
  return across > 0 ? 'right' : 'left';
}

/** Armour plate: small arms do nothing to a tank's crew, tyres or glass (it has none to speak of). */
export function smallArmsProof(spec: Pick<VehicleState['spec'], 'body'>): boolean {
  return spec.body === 'tank';
}

/** Bullet-resistant glass (armored van, SWAT truck): a round through it rarely reaches anyone inside. */
export function bulletResistant(spec: Pick<VehicleState['spec'], 'kind'>): boolean {
  return spec.kind === 'armored' || spec.kind === 'swat';
}

/**
 * A round hits the car from a shooter at (sx, sz). Mutates the car (holes,
 * glass, tyres, engine, tank, health) and says whether it reached you.
 */
export function bulletHitsCar(v: VehicleState, sx: number, sz: number, rand: () => number): CarHit {
  const side = sideFacing(v, sx, sz);
  const r = rand();
  // How much of each side is glass (side windows are big, the back window smaller).
  const glassShare = side === 'front' ? 0.25 : side === 'rear' ? 0.2 : 0.32;
  // Bikes, and boats' open decks: nothing between the shooter and the rider but air.
  const open = v.spec.body === 'bike' || v.spec.body === 'boat';
  let part: CarPart;
  if (smallArmsProof(v.spec)) part = 'body';
  else if (r < 0.1) part = 'tyre';
  else if (open || r < 0.1 + glassShare) part = 'glass';
  else if (side === 'front' && rand() < 0.4) part = 'engine';
  else if (side === 'rear' && rand() < 0.15) part = 'tank';
  else part = 'body';
  const along = (rand() * 2 - 1) * 0.8;
  return roundIntoCar(v, side, part, along, -1, 1, rand);
}

/**
 * Which part a round that strikes the car's `side` at `ly` metres above its base hits: glass above
 * the window line `glassY`, the radiator and engine below it on the front, the fuel tank low at the
 * back (now and then), otherwise bodywork. Tyres are judged by the caller (it knows the exact
 * point). A tank is all armour.
 */
export function carPartAt(v: VehicleState, side: CarSide, ly: number, glassY: number, rand: () => number): CarPart {
  if (smallArmsProof(v.spec)) return 'body';
  if (v.spec.body === 'bike') return 'glass';
  if (ly > glassY && v.spec.body !== 'boat' && v.spec.body !== 'cablecar') return 'glass';
  if (side === 'front' && v.spec.body !== 'super' && v.spec.body !== 'boat' && v.spec.body !== 'cablecar') return 'engine';
  if (side === 'rear' && ly < glassY * 0.8 && rand() < 0.3) return 'tank';
  return 'body';
}

/**
 * What a round that hit `part` on `side` does: holes, glass, the radiator and engine (less power),
 * the tank (a leak), mirrors and lamps (parts.ts). `scale` is the round's weight against a pistol
 * round (1). `ly` < 0 picks a height for the hole from the part. Never below the 16% floor.
 */
export function roundIntoCar(v: VehicleState, side: CarSide, part: CarPart, along: number, ly: number, scale: number, rand: () => number): CarHit {
  const L = v.spec.length / 2;
  const W = v.spec.width / 2;
  const H = v.spec.height;
  const open = v.spec.body === 'bike' || v.spec.body === 'boat';
  let through = false;
  const floor = v.spec.maxHealth * BULLET_FLOOR;
  const hurt = (amt: number) => {
    if (v.health > floor) v.health = Math.max(floor, v.health - amt * scale);
  };
  // Where on that side.
  const lx = side === 'left' ? W : side === 'right' ? -W : along * W;
  const lz = side === 'front' ? L : side === 'rear' ? -L : along * L;
  if (ly < 0) ly = part === 'glass' ? H * (0.62 + rand() * 0.25) : H * (0.25 + rand() * 0.3);

  switch (part) {
    case 'tyre': {
      const front = side === 'front' ? true : side === 'rear' ? false : rand() < 0.5;
      const left = side === 'left' ? true : side === 'right' ? false : rand() < 0.5;
      v.flats |= 1 << ((front ? 0 : 2) + (left ? 0 : 1));
      return { side, part, throughToYou: false };
    }
    case 'glass':
      // Bikes have no glass: the round finds you or misses.
      if (!open) v.glass |= GLASS_BIT[side];
      // Through the window: side windows and the windscreen put you right in line; the back seats
      // soak some up. Bullet-resistant glass stops most of them.
      through = open ? rand() < 0.6 : rand() < (side === 'rear' ? 0.5 : 0.75) * (bulletResistant(v.spec) ? 0.25 : 1);
      hurt(1);
      break;
    case 'engine':
      v.damage.front = Math.min(1, v.damage.front + 0.06 * Math.min(2, scale)); // radiator and block: less power
      hurt(7);
      break;
    case 'tank':
      v.leak = Math.min(3, v.leak + 1);
      hurt(3);
      break;
    default:
      if (smallArmsProof(v.spec)) {
        // Rounds spark off the plate.
        hurt(0.3);
        return { side, part, throughToYou: false };
      }
      v.damage[side] = Math.min(1, v.damage[side] + 0.012);
      // A mirror or a lamp can be shot off; panels only dent (parts.ts).
      partsBullet(v, side, along);
      hurt(2.5);
  }
  if (!open) {
    v.holes.push({ x: lx, y: ly, z: lz, side, glass: part === 'glass' });
    if (v.holes.length > MAX_HOLES) v.holes.shift();
  }
  return { side, part, throughToYou: through };
}
