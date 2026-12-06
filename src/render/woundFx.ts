/**
 * Gunshot wounds as the renderer shows them (pure: no Three.js, no DOM; render-only state that the
 * sim never reads). Every hit on a person (the sim's `pedHit`) becomes:
 *
 * - a wound in one of a handful of slots per person (the oldest is reused), stuck to the body part
 *   that was hit, on the side that faced the shooter: a dark hole with a stain that soaks outwards;
 * - a flinch that reads at a distance and grows as the person weakens;
 * - a brief dark-red spray along the shot with a few droplets landing; and, once they're dead, a
 *   pool that spreads slowly under the body.
 */

import { B } from './peopleMesh';

export type HitPart = 'head' | 'torso' | 'arm' | 'leg';

/** Wound slots per person (the oldest wound is reused after that). */
export const WOUND_SLOTS = 6;

export interface Wound {
  part: HitPart;
  /** Limb hit (arms, legs): +1 the left one, -1 the right one. */
  side: number;
  /** Where round the body / limb, from the front (0) towards the left (+pi/2), radians. */
  ang: number;
  /** Along the limb / up the trunk, 0..1. */
  u: number;
  /** Renderer time it happened (s). */
  t: number;
}

export interface WoundSet {
  /** Wounds so far (slots used: min(n, WOUND_SLOTS)). */
  n: number;
  w: Wound[];
  /** The latest hit: renderer time, part, direction the round travelled (world, unit) and how hurt (0 fit .. 1 near death). */
  lastT: number;
  lastPart: HitPart;
  lastDX: number;
  lastDZ: number;
  sev: number;
  /** Small per-person state for the jitter of new wounds. */
  r: number;
}

export function newWoundSet(seed: number): WoundSet {
  const w: Wound[] = [];
  for (let i = 0; i < WOUND_SLOTS; i++) w.push({ part: 'torso', side: 1, ang: 0, u: 0.5, t: -1 });
  return { n: 0, w, lastT: -99, lastPart: 'torso', lastDX: 0, lastDZ: 1, sev: 0, r: (Math.floor(seed * 2654435761) >>> 0) || 1 };
}

function rnd(s: { r: number }): number {
  let x = s.r | 0 || 1;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  s.r = x >>> 0;
  return s.r / 4294967296;
}

/**
 * Record a hit. (dx, dz): the direction the round travelled (world); heading: the person's heading
 * then; health / maxHealth after the hit. Returns the wound written (its slot is reused later).
 */
export function addWound(s: WoundSet, part: HitPart, dx: number, dz: number, heading: number, health: number, maxHealth: number, time: number): Wound {
  const l = Math.sqrt(dx * dx + dz * dz) || 1;
  dx /= l;
  dz /= l;
  // where the round came in from, in body axes (ex: to the left, ez: in front)
  const fx = Math.sin(heading), fz = Math.cos(heading);
  const ez = -(dx * fx + dz * fz);
  const ex = -(dx * fz - dz * fx);
  const w = s.w[s.n % WOUND_SLOTS];
  s.n++;
  w.part = part;
  w.t = time;
  w.ang = Math.atan2(ex, ez) + (rnd(s) - 0.5) * 0.6;
  // an arm or leg on the shooter's side; from straight in front or behind, either one
  w.side = Math.abs(ex) > 0.3 ? Math.sign(ex) : rnd(s) < 0.5 ? 1 : -1;
  w.u = part === 'torso' ? 0.2 + rnd(s) * 0.65 : 0.1 + rnd(s) * 0.8;
  s.lastT = time;
  s.lastPart = part;
  s.lastDX = dx;
  s.lastDZ = dz;
  s.sev = maxHealth > 0 ? clamp(1 - health / maxHealth, 0, 1) : 0;
  return w;
}

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

/**
 * Where a wound sits on the rig: out = [bone, x, y, z, nx, ny, nz], the point (m, in the bone's rest
 * frame: x left, y up, z forward) on the surface of the body part and the outward normal there.
 */
export function woundSpot(w: Wound, out: Float64Array): Float64Array {
  const sa = Math.sin(w.ang), ca = Math.cos(w.ang);
  let bone: number, x = 0, y = 0, z = 0, ny = 0;
  switch (w.part) {
    case 'head': {
      bone = B.head;
      const up = 0.25 + w.u * 0.5; // never the face's very centre
      const r = 0.092;
      x = sa * r * Math.cos(up * 0.6);
      z = 0.012 + ca * r * Math.cos(up * 0.6);
      y = 0.085 + r * Math.sin(up * 0.6) * 0.6;
      ny = 0.3;
      break;
    }
    case 'arm': {
      const upper = w.u < 0.55;
      bone = upper ? (w.side > 0 ? B.shL : B.shR) : (w.side > 0 ? B.elL : B.elR);
      const r = upper ? 0.047 : 0.04;
      const k = upper ? w.u / 0.55 : (w.u - 0.55) / 0.45;
      y = upper ? -0.06 - k * 0.18 : -0.04 - k * 0.17;
      x = sa * r;
      z = ca * r;
      break;
    }
    case 'leg': {
      const thigh = w.u < 0.55;
      bone = thigh ? (w.side > 0 ? B.hipL : B.hipR) : (w.side > 0 ? B.kneeL : B.kneeR);
      const r = thigh ? 0.072 : 0.052;
      const k = thigh ? w.u / 0.55 : (w.u - 0.55) / 0.45;
      y = thigh ? -0.08 - k * 0.27 : -0.06 - k * 0.26;
      x = sa * r;
      z = ca * r;
      break;
    }
    default: {
      // the trunk: the belly / lower back on the spine, the ribs on the chest
      const chest = w.u > 0.5;
      bone = chest ? B.chest : B.spine;
      const rx = chest ? 0.15 : 0.135, rz = chest ? 0.115 : 0.105;
      y = chest ? (w.u - 0.5) * 0.36 : (w.u - 0.1) * 0.35 - 0.06;
      x = sa * rx;
      z = -0.01 + ca * rz;
    }
  }
  const nl = Math.sqrt(sa * sa + ca * ca + ny * ny);
  out[0] = bone;
  out[1] = x;
  out[2] = y;
  out[3] = z;
  out[4] = sa / nl;
  out[5] = ny / nl;
  out[6] = ca / nl;
  return out;
}

/** Stain radius (m): it soaks outwards over a few seconds, wider on the trunk. */
export function stainRadius(w: Wound, age: number): number {
  const big = w.part === 'torso' ? 1 : w.part === 'leg' ? 0.5 : 0.3; // never wider than the limb
  return (0.022 + 0.05 * big * (1 - Math.exp(-Math.max(0, age) / 3))) * (age < 0 ? 0 : 1);
}

/**
 * The flinch for a hit: per part, how strongly (1 = a fit person's flinch). Weaker people flinch
 * further and longer (up to ~1.8x), so each round on someone already hurt reads as worse.
 */
export function hitGain(sev: number): number {
  return 1 + 0.8 * clamp(sev, 0, 1);
}

/** Blood pool radius under a body (m), `t` seconds after death: spreads fast, then slowly, to ~0.9 m. */
export function poolRadius(t: number, size = 1): number {
  if (t <= 0) return 0;
  return size * (0.12 + 0.78 * (1 - Math.exp(-t / 14))) * Math.min(1, t / 1.5);
}

/**
 * Spray droplets for a hit: `n` velocities (vx, vy, vz into out, m/s), out of the exit side along
 * the shot with some spread, a few back out of the entry wound. `r` is 0..1 random numbers.
 */
export function sprayVelocities(n: number, dx: number, dz: number, strength: number, r: () => number, out: Float32Array): Float32Array {
  const l = Math.sqrt(dx * dx + dz * dz) || 1;
  dx /= l;
  dz /= l;
  for (let i = 0; i < n; i++) {
    const back = i % 4 === 3 ? -0.35 : 1; // some blow back towards the shooter
    const sp = (1.2 + r() * 2.6) * strength * back;
    const side = (r() - 0.5) * 1.4;
    out[i * 3] = dx * sp - dz * side;
    out[i * 3 + 1] = 0.1 + r() * 0.9;
    out[i * 3 + 2] = dz * sp + dx * side;
  }
  return out;
}
