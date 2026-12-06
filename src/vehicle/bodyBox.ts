/**
 * The vertical extent of a vehicle's body as it is drawn. Pure (no Three.js).
 *
 * `spec.height` is the height of the body shell itself; the models sit it on
 * the wheels, `bodyLift` above the ground (`wheelR * 0.75` in vehicleModel.ts /
 * vehicleHD.ts). Anything that has to agree with what the player sees (bullets,
 * the glass, seated people's heads, standing on a roof, vaulting a bonnet) uses
 * these, not `spec.height` alone, or a round aimed at a driver's head passes
 * clean over the gameplay box.
 */
import type { VehicleSpec } from './specs';

type BodySpec = Pick<VehicleSpec, 'body' | 'height'>;

/** Wheel radius the models use for this body style (the Ultra 7% rim upsize is cosmetic and ignored). */
export function wheelRadius(spec: Pick<VehicleSpec, 'body'>): number {
  const b = spec.body;
  return b === 'bus' || b === 'truck' ? 0.52 : b === 'bike' ? 0.34 : b === 'buggy' ? 0.45 : b === 'suv' || b === 'pickup' ? 0.42 : 0.36;
}

/** How far the body shell sits above the ground (0 for bodies that are not drawn on a wheel base). */
export function bodyLift(spec: Pick<VehicleSpec, 'body'>): number {
  const b = spec.body;
  if (b === 'bike' || b === 'boat' || b === 'tank' || b === 'cablecar') return 0;
  return wheelRadius(spec) * 0.75;
}

/** Height of the roof above the vehicle's base (v.y). */
export function bodyTop(spec: BodySpec): number {
  return bodyLift(spec) + spec.height;
}

/** Height of the beltline (bottom of the side glass) above v.y: below is bodywork, above is glass. */
export function beltLine(spec: BodySpec): number {
  return bodyLift(spec) + spec.height * 0.55;
}
