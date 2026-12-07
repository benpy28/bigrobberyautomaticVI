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
import type { FootBox } from '../core/footCollision';
import { rolledBody } from './rollover';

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

/**
 * Height above v.y of the bottom of the side windows and windscreen (the drawn glass, Ultra model
 * vehicleHD.ts `d.belt`): a round that enters the body above this goes through glass. Cars use
 * the beltline; a bus is glazed from the driver's waist up (0.78 m above the floor line), vans
 * and lorry cabs from 0.4 of the body height. The beltline (0.55 H) stopped rounds aimed at a
 * bus driver's head as bodywork.
 */
export function glassLine(spec: Pick<VehicleSpec, 'body' | 'height' | 'kind'>): number {
  const lift = bodyLift(spec);
  switch (spec.body) {
    case 'bus': return lift + 0.78;
    case 'van': return lift + spec.height * (spec.kind === 'minivan' ? 0.42 : 0.4);
    case 'truck': return lift + spec.height * 0.4;
    case 'pickup': return lift + spec.height * 0.5;
    case 'super': return lift + spec.height * 0.44;
    case 'coupe': return lift + spec.height * 0.52;
    default: return beltLine(spec);
  }
}

/**
 * Where the cabin (glasshouse up to the roof) runs along the car, as [rear, front] metres
 * forward of the centre, or null when the whole body is roof-high (vans, buses, trucks,
 * the cable car) or there's no cabin (bikes, boats, the tank, the buggy).
 * Matches the Low/High models (vehicleModel.ts: cabOff, cabLen).
 */
export function cabinSpan(spec: Pick<VehicleSpec, 'body' | 'length'>): [number, number] | null {
  const L = spec.length;
  switch (spec.body) {
    case 'car': return [-0.31 * L, 0.19 * L];
    case 'limo': return [-0.39 * L, 0.27 * L];
    case 'hatch': return [-0.415 * L, 0.135 * L];
    case 'coupe': return [-0.27 * L, 0.15 * L];
    case 'super': return [-0.19 * L, 0.15 * L];
    case 'suv': return [-0.41 * L, 0.21 * L];
    case 'pickup': return [-0.05 * L, 0.3 * L];
    default: return null;
  }
}

/**
 * A vehicle as people on foot meet it (footCollision.ts): the body up to the beltline over
 * the whole footprint, plus the cabin up to the roof where there is one. So a bonnet or a
 * boot is vaultable, the roof is something to climb onto, and a van's side is a wall.
 * Appends to `out`.
 */
export function vehicleFootBoxes(
  v: { id: number; x: number; y: number; z: number; heading: number; tip?: number; spec: Pick<VehicleSpec, 'body' | 'height' | 'width' | 'length'> },
  out: FootBox[],
): void {
  const s = v.spec;
  const hw = s.width / 2;
  const hl = s.length / 2;
  if (v.tip) {
    // On its side or roof: one box where the body lies (rollover.ts rolledBody).
    const rb = rolledBody({ tip: v.tip, spec: s });
    const lx = Math.cos(v.heading);
    const lz = -Math.sin(v.heading);
    out.push({ x: v.x + lx * rb.off, z: v.z + lz * rb.off, heading: v.heading, hw: rb.hw, hl, y0: v.y, y1: v.y + rb.top, kind: 'vehicle', id: v.id });
    return;
  }
  const cab = cabinSpan(s);
  if (!cab) {
    out.push({ x: v.x, z: v.z, heading: v.heading, hw, hl, y0: v.y, y1: v.y + bodyTop(s), kind: 'vehicle', id: v.id });
    return;
  }
  out.push({ x: v.x, z: v.z, heading: v.heading, hw, hl, y0: v.y, y1: v.y + beltLine(s), kind: 'vehicle', id: v.id });
  const mid = (cab[0] + cab[1]) / 2;
  const fx = Math.sin(v.heading);
  const fz = Math.cos(v.heading);
  out.push({ x: v.x + fx * mid, z: v.z + fz * mid, heading: v.heading, hw, hl: (cab[1] - cab[0]) / 2, y0: v.y, y1: v.y + bodyTop(s), kind: 'vehicle', id: v.id });
}
