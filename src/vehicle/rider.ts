/**
 * Motorbike riders in crashes (pure). A rider has no cage, belt or airbag:
 * the change of speed in a hit goes straight into the body, and anything but a
 * gentle knock throws them off the bike.
 *
 * Rough scale (change of speed in the hit): under ~20 km/h a few scrapes;
 * ~40 km/h thrown off and badly hurt; ~70 km/h into something solid is
 * usually fatal. Riders never get the car occupants' injury cap.
 */
import type { VehicleSpec } from './specs';

/** Change of speed (m/s) above which a rider comes off the bike (~25 km/h). */
export const RIDER_THROWN_JOLT = 7;
/** Change of speed (m/s) below which a rider is not hurt at all. */
export const RIDER_HURT_JOLT = 4;

export function isBike(spec: VehicleSpec): boolean {
  return spec.body === 'bike';
}

/**
 * Damage (on the player's 0-100 health scale) to a rider from a crash with this
 * change of speed: ~1 at 15 km/h, ~45 at 40 km/h, ~100 at 70 km/h, uncapped.
 */
export function riderCrashHurt(jolt: number): number {
  return Math.max(0, (jolt - RIDER_HURT_JOLT) * 6.5);
}

/** Does a hit this hard throw the rider off? */
export function riderThrown(jolt: number): boolean {
  return jolt > RIDER_THROWN_JOLT;
}

/**
 * Damage to an NPC rider (on a pedestrian's health scale, 60 for a civilian):
 * the same as being hit by a car at that speed on foot.
 */
export function npcRiderHurt(jolt: number): number {
  return jolt * 6;
}

/** Getting out above this speed (m/s, ~18 km/h) is bailing out: you hit the road and tumble. */
export const BAIL_SPEED = 5;

/**
 * Damage (player's 0-100 scale) from jumping out of a moving vehicle at `speed` m/s. The rider
 * scale, a bit gentler (you chose to jump and could brace for it): ~5 at 25 km/h, ~45 at
 * 60 km/h, ~55 at the 65 km/h most you can open the door at.
 */
export function bailHurt(speed: number): number {
  return speed <= BAIL_SPEED ? 0 : (speed - BAIL_SPEED) * 3.9;
}

/** Seconds you lie there after bailing at this speed. */
export function bailDownTime(speed: number): number {
  return speed <= BAIL_SPEED ? 0 : Math.min(3, 1 + (speed - BAIL_SPEED) * 0.12);
}
