/**
 * The shoreline of the bay: a curved, irregular coast instead of a straight
 * line. Pure: no Three.js, no DOM.
 *
 * The coast is a function of z: `coastX(z)` is where the sand meets the sea.
 * It is the old straight beach edge (`base`, the city's `beach.maxX`) plus an
 * offset made of a long, gentle curve, two coves, a broad headland in the north
 * (under the Palm Crest ridge) and a narrow rocky point in the south. Around
 * the pier and the marina the coast stays where it always was.
 *
 * The same numbers drive the GLSL version (`coastGLSL`) so the renderer's wet
 * sand and shallows follow the exact line the simulation uses.
 */

export interface CoastBump {
  /** Centre (world z). */
  z: number;
  /** Seaward offset in metres (negative = a cove cut into the beach). */
  amp: number;
  /** Gaussian width (m). */
  sigma: number;
  name: string;
}

export const COAST_BUMPS: CoastBump[] = [
  { z: 770, amp: 125, sigma: 72, name: 'Gull Head' },
  { z: -820, amp: 85, sigma: 34, name: 'Rook Point' },
  { z: 330, amp: -26, sigma: 44, name: 'Shell Cove' },
  { z: -245, amp: -24, sigma: 40, name: 'Driftwood Cove' },
  { z: 1060, amp: 60, sigma: 90, name: '' },
];

/** The stretch of coast that stays put (pier, moored boats, marina). */
const KEEP_Z = 55;
const KEEP_HALF = 115;
const KEEP_RAMP = 80;
const WAVE_AMP = 7;
const WAVE_K = 1 / 110;
const WAVE_PH = 0.6;

function keep(z: number): number {
  const t = (Math.abs(z - KEEP_Z) - KEEP_HALF) / KEEP_RAMP;
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

/** Seaward offset of the coast from the old straight edge at z. */
export function coastOffset(z: number): number {
  let o = WAVE_AMP * Math.sin(z * WAVE_K + WAVE_PH);
  for (const b of COAST_BUMPS) {
    const d = z - b.z;
    o += b.amp * Math.exp(-(d * d) / (2 * b.sigma * b.sigma));
  }
  return o * keep(z);
}

/** Where the sand meets the sea at z (`base` = the city's beach.maxX). */
export function coastX(z: number, base: number): number {
  return base + coastOffset(z);
}

/** The furthest the coast reaches out to sea between z0 and z1. */
export function coastMax(z0: number, z1: number, base: number): number {
  let m = -Infinity;
  for (let z = z0; z <= z1; z += 2) m = Math.max(m, coastX(z, base));
  return m;
}

/** The nearest the coast comes in between z0 and z1. */
export function coastMin(z0: number, z1: number, base: number): number {
  let m = Infinity;
  for (let z = z0; z <= z1; z += 2) m = Math.min(m, coastX(z, base));
  return m;
}

/**
 * GLSL: `float coastX(float z)` with the same shape, for the ground and water shaders.
 * `base` is the city's beach.maxX, as a number or a GLSL expression (e.g. a uniform).
 */
export function coastGLSL(base: number | string): string {
  const f = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n));
  const bumps = COAST_BUMPS.map((b) => `  { float d = z - ${f(b.z)}; o += ${f(b.amp)} * exp(-(d * d) / ${f(2 * b.sigma * b.sigma)}); }`).join('\n');
  return `
float coastX(float z) {
  float o = ${f(WAVE_AMP)} * sin(z * ${f(WAVE_K)} + ${f(WAVE_PH)});
${bumps}
  float t = clamp((abs(z - ${f(KEEP_Z)}) - ${f(KEEP_HALF)}) / ${f(KEEP_RAMP)}, 0.0, 1.0);
  return ${typeof base === 'number' ? f(base) : base} + o * t * t * (3.0 - 2.0 * t);
}
`;
}
