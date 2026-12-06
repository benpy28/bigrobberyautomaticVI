/**
 * What the ground is made of, and what that does to tyres and feet. Pure (no Three.js).
 *
 * `City.surfaceKind(x, z)` says what is underfoot (asphalt on the open roads, concrete or
 * brick paving on the pavements, lawns and gravel paths in the parks, sand on the beach,
 * mud once the rain has soaked the grass and dirt). `surfaceFor` turns that into tyre
 * numbers for one vehicle:
 *  - grip: peak tyre friction relative to dry asphalt (and how much a sliding tyre keeps:
 *    loose surfaces lose less once you're sideways, so dirt is drift-friendly);
 *  - roll / soft: rolling resistance (x g) and a speed-proportional drag from the wheels
 *    sinking in and ploughing (sand eats your top speed);
 *  - bump / wander: ride roughness (a deterministic vertical jitter) and steering noise
 *    (the car squirms in sand), from a seeded value noise of the position, never Math.random.
 * Off-road vehicles (`offroadAbility`) shrug off most of the penalty on loose ground; low
 * sports cars suffer more than a family car.
 */
import type { VehicleSpec } from '../vehicle/specs';

export type SurfaceKind = 'asphalt' | 'concrete' | 'cobbles' | 'metal' | 'grass' | 'dirt' | 'mud' | 'sand' | 'water';

export interface Surface {
  /** Peak tyre grip relative to dry asphalt. */
  grip: number;
  /** Share of the peak a tyre keeps once it's sliding well past the peak. */
  slide: number;
  /** Extra rolling resistance (fraction of g). */
  roll: number;
  /** Speed-proportional drag (1/s): wheels sinking in. */
  soft: number;
  /** Vertical jitter amplitude (m) at speed. */
  bump: number;
  /** Steering noise: yaw-rate disturbance (rad/s per second) at speed. */
  wander: number;
  /** Loose ground: off-road vehicles cope better, wheels throw it up and leave ruts. */
  loose: boolean;
}

export const SURFACES: Record<SurfaceKind, Surface> = {
  asphalt: { grip: 1, slide: 0.8, roll: 0, soft: 0, bump: 0, wander: 0, loose: false },
  concrete: { grip: 0.97, slide: 0.8, roll: 0.004, soft: 0, bump: 0.004, wander: 0, loose: false },
  cobbles: { grip: 0.9, slide: 0.8, roll: 0.012, soft: 0, bump: 0.014, wander: 0.04, loose: false },
  metal: { grip: 0.93, slide: 0.78, roll: 0.004, soft: 0, bump: 0.006, wander: 0, loose: false },
  grass: { grip: 0.66, slide: 0.9, roll: 0.05, soft: 0.02, bump: 0.02, wander: 0.08, loose: true },
  dirt: { grip: 0.72, slide: 0.95, roll: 0.03, soft: 0.01, bump: 0.025, wander: 0.1, loose: true },
  mud: { grip: 0.45, slide: 0.95, roll: 0.09, soft: 0.05, bump: 0.02, wander: 0.18, loose: true },
  sand: { grip: 0.6, slide: 0.93, roll: 0.06, soft: 0.06, bump: 0.018, wander: 0.3, loose: true },
  water: { grip: 0.5, slide: 0.9, roll: 0.18, soft: 0.22, bump: 0.01, wander: 0.15, loose: true },
};

/** Rain turns gravel and dirt to mud quickly; lawns only once they're soaked. */
export function wetSurface(kind: SurfaceKind, wetness: number): SurfaceKind {
  if (kind === 'dirt' && wetness > 0.3) return 'mud';
  if (kind === 'grass' && wetness > 0.75) return 'mud';
  return kind;
}

/** Paved ground (no dust, no ruts). */
export function isPaved(kind: SurfaceKind): boolean {
  return !SURFACES[kind].loose;
}

/**
 * How well a vehicle copes off the road: 1 = built for it (big tyres, ground clearance,
 * 4x4), 0 = a low sports car on wide slicks. Boats never use the tyre model.
 */
export function offroadAbility(spec: Pick<VehicleSpec, 'kind'>): number {
  switch (spec.kind) {
    case 'offroad':
    case 'buggy':
    case 'tank':
      return 1;
    case 'guard':
      return 0.9;
    case 'rally':
      return 0.8;
    case 'pickup':
    case 'swat':
      return 0.75;
    case 'suv':
      return 0.7;
    case 'towtruck':
      return 0.6;
    case 'armored':
      return 0.55;
    case 'crossover':
      return 0.45;
    case 'truck':
    case 'boxtruck':
    case 'garbage':
    case 'ambulance':
      return 0.35;
    case 'van':
    case 'minivan':
    case 'bike':
      return 0.3;
    case 'bus':
    case 'icecream':
      return 0.2;
    case 'chopper':
      return 0.15;
    case 'scooter':
    case 'microcar':
      return 0.1;
    case 'sports':
    case 'supercar':
    case 'gt':
    case 'roadster':
    case 'lowrider':
    case 'limo':
    case 'hotrod':
      return 0;
    default:
      return 0.25;
  }
}

/** Tyre numbers for one vehicle on one surface. */
export interface SurfaceGrip {
  kind: SurfaceKind;
  /** Multiplier on the tyre's peak friction. */
  mu: number;
  slide: number;
  roll: number;
  soft: number;
  bump: number;
  wander: number;
}

const _grip: SurfaceGrip = { kind: 'asphalt', mu: 1, slide: 0.8, roll: 0, soft: 0, bump: 0, wander: 0 };

/**
 * Tyre numbers for `spec` on `kind`. `rainGrip` is the weather's grip on paved roads
 * (`City.grip`), `wetness` the soaked-ness 0..1. Returns a shared object (copy it to keep it).
 */
export function surfaceFor(kind: SurfaceKind, spec: Pick<VehicleSpec, 'kind'>, wetness: number, rainGrip: number): SurfaceGrip {
  const S = SURFACES[kind];
  const g = _grip;
  g.kind = kind;
  g.slide = S.slide;
  g.bump = S.bump;
  if (S.loose) {
    // A purpose-built 4x4 feels a third of it; a sports car on slicks a bit more than a family car.
    const p = 1.35 - offroadAbility(spec);
    g.mu = 1 - (1 - S.grip) * Math.min(1.2, p);
    g.roll = S.roll * p;
    g.soft = S.soft * p * p;
    g.wander = S.wander * Math.max(0.4, p);
  } else {
    g.mu = S.grip;
    g.roll = S.roll;
    g.soft = S.soft;
    g.wander = S.wander;
  }
  if (!S.loose) {
    // Wet roads (City.grip); polished setts and steel plates are worse again.
    g.mu *= rainGrip * (kind === 'cobbles' || kind === 'metal' ? 1 - 0.12 * wetness : 1);
  } else if (kind === 'grass') {
    // Wet grass is like ice compared with dry.
    g.mu *= 1 - 0.4 * wetness;
  } else if (kind === 'sand') {
    // Damp sand packs firmer.
    g.soft *= 1 - 0.3 * wetness;
  }
  return g;
}

/** Deterministic hash of an integer lattice point (0..1). */
function hash2(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth 2D value noise (-1..1), deterministic: bumps and squirm from the position, never Math.random. */
export function surfaceNoise(x: number, z: number, seed = 0): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return (a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz) * 2 - 1;
}

/** On foot: walking speed and sprint speed multipliers. Sand is hard going. */
export function footSpeed(kind: SurfaceKind): { walk: number; sprint: number } {
  switch (kind) {
    case 'sand':
      return { walk: 0.8, sprint: 0.72 };
    case 'mud':
      return { walk: 0.85, sprint: 0.8 };
    case 'water':
      return { walk: 0.6, sprint: 0.55 };
    case 'grass':
    case 'dirt':
      return { walk: 1, sprint: 0.96 };
    default:
      return { walk: 1, sprint: 1 };
  }
}

/** Seconds of flat-out sprinting on soft ground before you're down to a jog (sand, mud, water). */
export const SOFT_SPRINT = 6;

/** Ground that tires your legs out quickly when you sprint. */
export function isSoftFooting(kind: SurfaceKind): boolean {
  return kind === 'sand' || kind === 'mud' || kind === 'water';
}
