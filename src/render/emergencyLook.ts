/**
 * Pure maths for how the emergency vehicles, the hoses, sinking cars and the tank's gun look
 * (renderer and audio only; no Three.js, no DOM, nothing here feeds back into the simulation).
 *
 *  - Light bars: a double-flash pattern per side ("A A . B B ."), each car on its own phase (by id) so
 *    a street full of them doesn't blink in step. Police: red / blue; the fire engine and the
 *    ambulance: red / white, a little slower.
 *  - Siren tones: police wail, ambulance hi-lo, fire engine slow wail (all original timings).
 *  - Hose: the line from the pump panel to the firefighter's hands, lying on the ground in between
 *    with a gentle S (a fire hose never lies straight).
 *  - Water jet: the launch velocity that carries a drop from the nozzle onto the fire (low arc).
 *  - Tank gun recoil: the barrel slams back and runs out again.
 */

export type SirenKind = 'police' | 'fire' | 'medic';

/** Which light bar a vehicle kind carries. */
export function sirenKind(kind: string): SirenKind {
  return kind === 'firetruck' ? 'fire' : kind === 'ambulance' ? 'medic' : 'police';
}

/** The fire engine's crew cab, as a share of its length (vehicleHD.ts builds the pump panel right behind it). */
export const FIRE_CAB_SHARE = 0.38;
/** Height of the pump panel's discharges above the ground (where the hose lines leave the engine). */
export const FIRE_PUMP_Y = 1.05;

/**
 * Where a hose leaves the fire engine, in its body space: `f` metres forward of its centre (the middle
 * of the pump panel, just behind the cab), `y` up, `half` out from the centre line to the panel. The
 * detailed engine (`crewCab`: vehicleHD.ts) has its panel behind the crew cab; the plain one (Low /
 * Phone) behind its short cab. Writes into `out`.
 */
export function firePump(length: number, width: number, crewCab: boolean, out: { f: number; y: number; half: number }): { f: number; y: number; half: number } {
  out.f = crewCab ? length / 2 - length * FIRE_CAB_SHARE - 0.55 : length / 2 - length * 0.25 - 0.4;
  out.y = FIRE_PUMP_Y;
  out.half = width / 2 + (crewCab ? 0.12 : 0.06);
  return out;
}

/** Seconds per full cycle (both sides) by kind. */
export const SIREN_CYCLE: Record<SirenKind, number> = { police: 0.5, fire: 0.66, medic: 0.6 };

/** Each flash lasts this share of a sixth of the cycle (the rest of the sixth is dark). */
const FLASH_DUTY = 0.72;

/**
 * Flash levels of the two sides (0 dark .. 1 full) at time `t` (s) for the vehicle `id`: side A (red)
 * flashes twice, then side B twice, with a short dark gap between the pairs. `out` is filled and returned.
 */
export function sirenFlash(t: number, id: number, kind: SirenKind, out: { a: number; b: number } = { a: 0, b: 0 }): { a: number; b: number } {
  const cyc = SIREN_CYCLE[kind];
  // A per-vehicle phase from its id (golden-ratio spread): neighbours never blink together.
  const ph = ((id * 0.6180339887) % 1 + 1) % 1;
  const u = ((t / cyc + ph) % 1 + 1) % 1;
  const slot = Math.floor(u * 6);
  const inSlot = u * 6 - slot;
  const lit = inSlot < FLASH_DUTY ? 1 : 0;
  out.a = slot === 0 || slot === 1 ? lit : 0;
  out.b = slot === 3 || slot === 4 ? lit : 0;
  return out;
}

/** The siren's pitch (Hz) at time `t` for a kind: police wail, ambulance hi-lo, fire engine slow wail. */
export function sirenTone(kind: SirenKind, t: number): number {
  if (kind === 'medic') return Math.floor(t / 0.55) % 2 === 0 ? 960 : 770;
  if (kind === 'fire') {
    // A slow rise and fall (a motor siren winding up and down).
    const u = (t / 3.2) % 1;
    const s = u < 0.6 ? u / 0.6 : 1 - (u - 0.6) / 0.4;
    return 420 + 560 * s * s * (3 - 2 * s);
  }
  return 650 + Math.sin(t * Math.PI * 1.4) * 250;
}

/**
 * The hose from the pump panel (a) to the nozzle in the firefighter's hands (b): `n` points into `out`
 * (x, y, z each). It drops from the panel to the ground, lies along it with a gentle S sideways, and
 * rises to the hands over the last stretch. `groundA` / `groundB`: the ground height at each end (the
 * lying part blends between them). Returns the hose's length along the points.
 */
export function hosePoints(
  ax: number, ay: number, az: number, bx: number, by: number, bz: number,
  groundA: number, groundB: number, n: number, out: Float32Array, lie = 0.06,
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz) || 1e-6;
  // Sideways (right of the run) for the S.
  const sx = dz / len;
  const sz = -dx / len;
  const wiggle = Math.min(0.9, len * 0.12);
  let total = 0;
  let px = 0, py = 0, pz = 0;
  for (let i = 0; i < n; i++) {
    const t = n > 1 ? i / (n - 1) : 0;
    const g = groundA + (groundB - groundA) * t + lie;
    // Off the panel: down to the ground within the first ~15%; up to the hands over the last ~25%.
    const drop = smooth(Math.min(1, t / 0.15));
    const rise = smooth(Math.max(0, (t - 0.75) / 0.25));
    const y = ay + (g - ay) * drop;
    const yy = y + (by - g) * rise;
    const s = Math.sin(t * Math.PI * 2) * wiggle * (1 - rise) * drop;
    const x = ax + dx * t + sx * s;
    const z = az + dz * t + sz * s;
    out[i * 3] = x;
    out[i * 3 + 1] = yy;
    out[i * 3 + 2] = z;
    if (i > 0) total += Math.hypot(x - px, yy - py, z - pz);
    px = x;
    py = yy;
    pz = z;
  }
  return total;
}

function smooth(x: number): number {
  return x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
}

/** Gravity the water jet falls under (m/s^2). */
export const JET_G = 9.8;

/**
 * Launch velocity for a drop leaving (ox, oy, oz) at `speed` m/s to land on (tx, ty, tz), on the low
 * arc. Out of reach: aimed at 45 degrees (the best it can do). Into `out` [vx, vy, vz]; returns the
 * flight time to the target (s).
 */
export function jetVelocity(ox: number, oy: number, oz: number, tx: number, ty: number, tz: number, speed: number, out: Float32Array | number[]): number {
  const dx = tx - ox;
  const dz = tz - oz;
  const d = Math.hypot(dx, dz) || 1e-6;
  const h = ty - oy;
  const v2 = speed * speed;
  const disc = v2 * v2 - JET_G * (JET_G * d * d + 2 * h * v2);
  const ang = disc >= 0 ? Math.atan((v2 - Math.sqrt(disc)) / (JET_G * d)) : Math.PI / 4;
  const c = Math.cos(ang);
  out[0] = (dx / d) * speed * c;
  out[1] = speed * Math.sin(ang);
  out[2] = (dz / d) * speed * c;
  return d / Math.max(1e-6, speed * c);
}

/** How far back the tank's barrel slides when it fires (m). */
export const RECOIL_BACK = 0.42;
/** Seconds the barrel takes to slam back, and to run out again. */
export const RECOIL_IN = 0.045;
export const RECOIL_OUT = 0.7;

/** The barrel's slide back (m, >= 0) `t` seconds after a shot (negative or long after: 0). */
export function recoilOffset(t: number): number {
  if (t < 0) return 0;
  if (t < RECOIL_IN) return RECOIL_BACK * smooth(t / RECOIL_IN);
  const u = (t - RECOIL_IN) / RECOIL_OUT;
  if (u >= 1) return 0;
  // Runs out with a damped ease (fast at first, settling in).
  return RECOIL_BACK * (1 - u) * (1 - u) * (1 + 2 * u);
}

/** The muzzle flash's size 0..1 `t` seconds after a shot (gone after ~0.12 s). */
export function muzzleFlash(t: number): number {
  if (t < 0 || t > 0.12) return 0;
  return t < 0.02 ? t / 0.02 : 1 - (t - 0.02) / 0.1;
}

/** A ripple ring's radius (m) and opacity `t` seconds after it was made, over `life` seconds. */
export function ripple(t: number, life: number, r0: number, grow: number, out: { r: number; a: number } = { r: 0, a: 0 }): { r: number; a: number } {
  const u = Math.max(0, Math.min(1, t / life));
  out.r = r0 + grow * (1 - (1 - u) * (1 - u));
  out.a = u >= 1 ? 0 : (1 - u) * (1 - u);
  return out;
}
