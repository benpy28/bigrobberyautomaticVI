/**
 * Fire hurts (pure). The fires the sim has are burning vehicles: a car that's going up on its
 * fuse (`v.burning`, ~7 s) and a wreck after it has gone up, which burns on for `WRECK_FLAMES` s
 * (the renderer's flames fade over the same time). Anyone on foot inside or touching the flames
 * (on the roof or bonnet, or within `FIRE_REACH` of the body) burns:
 *   - `BURN_DPS` x heat x exposure health a second: full flames kill a healthy person (100) in
 *     ~5 s, a couple of seconds is a serious injury, a brush hurts a little;
 *   - stepping out leaves a lingering burn for `AFTERBURN` s, fading from `AFTERBURN_DPS`;
 *   - sitting in a car that's on fire hurts too (`cabinBurn`), slowly enough to get out.
 * People keep `FIRE_AVOID` m off the flames (`fireDistance`).
 */
import { forward } from '../core/math';
import { rolledBody } from './rollover';
import type { VehicleState } from './vehicle';

export const FIRE_REACH = 1;
/** The flames stand this far above the top of the body. */
export const FIRE_ABOVE = 1.6;
export const BURN_DPS = 20;
export const AFTERBURN = 1.5;
export const AFTERBURN_DPS = 6;
/** Inside a car that's burning, at its worst (just before it goes up). */
export const CABIN_DPS = 9;
export const FIRE_AVOID = 3;
/** How long a wreck burns after it went up (fxHD.ts fades its flames over 28 s). */
export const WRECK_FLAMES = 28;
/** A car's fuse: it goes up 7 s after it starts burning (vehicle.ts). */
const FUSE = 7;

export interface FireSource {
  id: number;
  x: number;
  z: number;
  /** Bottom and top of the flames. */
  y0: number;
  y1: number;
  /** Forward axis (sin h, cos h) and half sizes of the burning body. */
  fx: number;
  fz: number;
  hl: number;
  hw: number;
  /** 0..1 how fierce. */
  heat: number;
  /** The player's doing (their car, or one they wrecked or set going). */
  byPlayer: boolean;
}

export function newFireSource(): FireSource {
  return { id: -1, x: 0, z: 0, y0: 0, y1: 0, fx: 0, fz: 1, hl: 0, hw: 0, heat: 0, byPlayer: false };
}

/** How fierce a vehicle's fire is now (0 = not burning). `wreckedFor`: seconds since it went up. */
export function vehicleHeat(v: Pick<VehicleState, 'alive' | 'burning'>, wreckedFor: number | undefined): number {
  if (v.alive) return v.burning > 0 ? 0.6 + 0.4 * Math.min(1, v.burning / FUSE) : 0;
  if (wreckedFor === undefined || wreckedFor >= WRECK_FLAMES) return 0;
  return 1 - wreckedFor / WRECK_FLAMES;
}

/** Fill `out` with a vehicle's fire; false if it isn't burning. */
export function vehicleFire(v: VehicleState, wreckedFor: number | undefined, byPlayer: boolean, out: FireSource): boolean {
  const heat = vehicleHeat(v, wreckedFor);
  if (heat <= 0) return false;
  const f = forward(v.heading);
  const rb = rolledBody(v);
  out.id = v.id;
  // The body lies offset to the left(h) side when it's rolled over (rollover.ts).
  out.x = v.x + f.z * rb.off;
  out.z = v.z - f.x * rb.off;
  out.y0 = v.y - 0.5;
  out.y1 = v.y + rb.top + FIRE_ABOVE;
  out.fx = f.x;
  out.fz = f.z;
  out.hl = v.spec.length / 2;
  out.hw = rb.hw;
  out.heat = heat;
  out.byPlayer = byPlayer;
  return true;
}

/** Horizontal distance from (x, z) to the burning body (0 inside it); Infinity above / below the flames. */
export function fireDistance(s: FireSource, x: number, y: number, z: number): number {
  if (y < s.y0 || y > s.y1) return Infinity;
  const dx = x - s.x;
  const dz = z - s.z;
  const u = Math.abs(dx * s.fx + dz * s.fz) - s.hl;
  const w = Math.abs(dx * s.fz - dz * s.fx) - s.hw;
  const eu = u > 0 ? u : 0;
  const ew = w > 0 ? w : 0;
  return Math.sqrt(eu * eu + ew * ew);
}

/** 0..1: how much of you is in the flames (1 on or inside the body, fading out to FIRE_REACH). */
export function fireExposure(s: FireSource, x: number, y: number, z: number): number {
  const d = fireDistance(s, x, y, z);
  return d >= FIRE_REACH ? 0 : 1 - d / FIRE_REACH;
}

/** Health lost per second standing at `exposure` in a fire of `heat`. */
export function burnRate(heat: number, exposure: number): number {
  return BURN_DPS * heat * exposure;
}

/** The lingering burn: `left` seconds of it left (counts down from AFTERBURN). */
export function afterburnRate(left: number): number {
  return left > 0 ? AFTERBURN_DPS * Math.min(1, left / AFTERBURN) : 0;
}

/** Health lost per second sitting in a car that's burning (alive, on its fuse). */
export function cabinBurn(v: Pick<VehicleState, 'alive' | 'burning'>): number {
  return v.alive && v.burning > 0 ? CABIN_DPS * Math.min(1, v.burning / FUSE) : 0;
}
