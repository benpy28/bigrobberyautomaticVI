/**
 * Kerbs: the pavement is a step up from the road (city.raisedAt). Each wheel that goes up or
 * down the step this frame gives the body a kick (a quick bounce for sports cars, a dull thud
 * for trucks), the occupants a small jolt (well under any injury threshold) and, for the
 * player, a little speed loss and, at real speed, a chance of bursting the tyre. AI cars only
 * get the visual kick: their routing clips kerbs at corners and must not be slowed or hurt.
 *
 * Pure: no Three.js, no Math.random (bursts come from a hash of the position).
 */
import type { City } from '../world/city';
import { offroadAbility } from '../world/surface';
import { forward, right } from '../core/math';
import type { VehicleState } from './vehicle';
import { rollKick } from './rollover';

/** Height of the kerb step (m), as city.ts CURB_HEIGHT. */
export const KERB_HEIGHT = 0.18;
/** Above this speed (m/s, ~65 km/h) hitting a kerb can burst the tyre (player only). */
export const KERB_BURST_SPEED = 18;
/** The biggest jolt a kerb can give (m/s): car injuries start at 6, rider injuries at 4. */
export const KERB_MAX_JOLT = 3.2;

/** How springy the suspension is: sports cars bounce, trucks thud. */
export function suspension(v: VehicleState): { w: number; zeta: number; stiff: number } {
  const s = v.spec;
  const heavy = s.mass >= 4500;
  const low = s.height < 1.3;
  if (s.body === 'tank') return { w: 0, zeta: 1, stiff: 0 };
  if (heavy) return { w: 7, zeta: 0.9, stiff: 0.45 };
  if (s.body === 'bike') return { w: 16, zeta: 0.5, stiff: 0.8 };
  if (low || s.body === 'super') return { w: 15, zeta: 0.22, stiff: 1.4 };
  if (s.body === 'van' || s.body === 'suv' || s.body === 'pickup') return { w: 9, zeta: 0.45, stiff: 0.8 };
  return { w: 11, zeta: 0.35, stiff: 1 };
}

function hash(x: number, z: number, id: number): number {
  let h = (Math.floor(x * 7.3) * 374761393 + Math.floor(z * 7.3) * 668265263 + id * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Wheel bits as in VehicleState.flats: 1 front-left, 2 front-right, 4 rear-left, 8 rear-right. */
export function wheelsRaised(v: VehicleState, city: Pick<City, 'raisedAt'>): number {
  const s = v.spec;
  const f = forward(v.heading);
  const r = right(v.heading);
  const hl = s.wheelBase / 2;
  const hw = s.body === 'bike' ? 0 : s.width / 2 - 0.2;
  let mask = 0;
  for (let i = 0; i < 4; i++) {
    const along = i < 2 ? hl : -hl;
    const side = i % 2 === 0 ? -hw : hw;
    if (city.raisedAt(v.x + f.x * along + r.x * side, v.z + f.z * along + r.z * side)) mask |= 1 << i;
  }
  return mask;
}

/**
 * Check the wheels against the kerb and apply what crossing it does. Call once per step after the
 * car has moved (stepVehicle does). Then `springKerb` animates the body.
 */
export function kerbStep(v: VehicleState, city: Pick<City, 'raisedAt'>): void {
  const s = v.spec;
  // (Test stubs of the city may have no kerbs at all.)
  if (!city.raisedAt || v.airborne || s.body === 'boat' || s.body === 'cablecar' || s.body === 'tank') {
    v.kerbs = -1;
    return;
  }
  const mask = wheelsRaised(v, city);
  const was = v.kerbs;
  v.kerbs = mask;
  if (was < 0 || was === mask) return;
  const changed = was ^ mask;
  const sp = Math.hypot(v.vx, v.vz);
  if (sp < 0.3) return;
  const sus = suspension(v);
  const ability = offroadAbility(s);
  // Lifted off-roaders soak kerbs up.
  const soak = 1 - 0.5 * ability;
  const hit = Math.min(1.6, 0.35 + sp * 0.06) * soak;
  let pitch = 0;
  let roll = 0;
  let mounts = 0;
  for (let i = 0; i < 4; i++) {
    if (!(changed & (1 << i))) continue;
    const up = (mask & (1 << i)) !== 0;
    if (up) mounts++;
    const front = i < 2;
    const left = i % 2 === 0;
    // A wheel going up lifts its corner (dropping off does the opposite, less sharply).
    const dir = up ? 1 : -0.6;
    // Positive pitch = nose down; positive roll = left side up.
    pitch += (front ? -1 : 1) * dir;
    roll += (left ? 1 : -1) * dir;
  }
  const k = 0.45 * hit * Math.max(0.3, sus.stiff) * (KERB_HEIGHT / 0.18);
  v.kerbPitchV += pitch * k * (2.2 / Math.max(1.5, s.wheelBase));
  v.kerbRollV += roll * k * (1.6 / Math.max(1, s.width));
  v.kerbHit = hit * Math.max(1, mounts);
  v.kerbSeq++;
  if (v.driver !== 'player') return;
  // The occupants feel it: a sharp tap in a sports car, a thud in a truck. Never an injury.
  const jolt = Math.min(KERB_MAX_JOLT, (0.25 + sp * 0.07) * (0.6 + 0.4 * sus.stiff) * soak);
  if (jolt > v.jolt) {
    v.jolt = jolt;
    v.joltZone = v.joltZone ?? 'front';
  }
  if (mounts === 0) return;
  // Sliding sideways into the kerb trips the car: tall ones can go over (rollover.ts).
  const r = right(v.heading);
  const lat = v.vx * r.x + v.vz * r.z;
  const lead = lat > 0 ? 0b1010 : 0b0101;
  if (Math.abs(lat) > 5 && changed & mask & lead) rollKick(v, lat * 0.6);
  // Going up the step costs speed (low cars more, off-roaders hardly any).
  const keep = 1 - Math.min(0.06, 0.012 * mounts * (s.height < 1.3 ? 1.5 : 1) * soak * Math.min(1, sp / 10));
  v.vx *= keep;
  v.vz *= keep;
  // Smash into it fast enough and a tyre can go.
  if (sp > KERB_BURST_SPEED && s.body !== 'bike') {
    const p = Math.min(0.35, (sp - KERB_BURST_SPEED) * 0.025) * soak;
    for (let i = 0; i < 4; i++) {
      if (!(changed & mask & (1 << i))) continue;
      if (hash(v.x, v.z, v.id * 4 + i) < p) v.flats |= 1 << i;
    }
  }
}

/** The body bounce after a kerb (a damped spring on top of the usual pitch / roll). */
export function springKerb(v: VehicleState, dt: number): void {
  const { w, zeta } = suspension(v);
  if (w === 0) {
    v.kerbPitch = v.kerbRoll = v.kerbPitchV = v.kerbRollV = 0;
    return;
  }
  const k = w * w;
  const c = 2 * zeta * w;
  v.kerbPitchV += (-k * v.kerbPitch - c * v.kerbPitchV) * dt;
  v.kerbRollV += (-k * v.kerbRoll - c * v.kerbRollV) * dt;
  v.kerbPitch += v.kerbPitchV * dt;
  v.kerbRoll += v.kerbRollV * dt;
  // Stay within what a real suspension allows.
  v.kerbPitch = Math.max(-0.12, Math.min(0.12, v.kerbPitch));
  v.kerbRoll = Math.max(-0.12, Math.min(0.12, v.kerbRoll));
  if (Math.abs(v.kerbPitch) + Math.abs(v.kerbPitchV) + Math.abs(v.kerbRoll) + Math.abs(v.kerbRollV) < 1e-4) {
    v.kerbPitch = v.kerbRoll = v.kerbPitchV = v.kerbRollV = 0;
  }
}
