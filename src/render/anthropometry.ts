/**
 * Ultra people: who is out on the street, from population statistics instead of ad-hoc ranges.
 *
 * Pure and deterministic per person (render-only: the simulation never reads any of this).
 *
 * - Body and face measurements: a table of adult means and SDs by sex, with age effects, sampled as
 *   one correlated normal vector (Cholesky factor of a hand-set correlation matrix: overall size ->
 *   stature, arm length, shoulders; face width <-> jaw width <-> head breadth; body fat <-> neck, hips,
 *   jaw...). Every value is drawn in quantile space and squeezed into its 2nd-98th percentile (no
 *   extremes, and no pile-up at a bound). Face geometry comes only from this model: it is never tied to
 *   skin tone or to any ethnicity label; only sex and age shift the means.
 * - Stature, body fat (BMI), age mix and skin tones follow approximate Australian figures (ABS National
 *   Health Survey / Census style; the values are approximate, from memory of the published figures,
 *   not an exact reproduction of any ABS table).
 *
 * Face measurements (mm) follow the classic adult anthropometric norms (Farkas-style head and face
 * surveys and similar published tables); body ones the usual adult survey values, scaled to the
 * Australian stature means.
 */

export type Sex = 0 | 1;

// ---------------------------------------------------------------- the table

interface Row {
  /** Mean and SD [male, female] (mm unless noted). */
  m: [number, number];
  sd: [number, number];
  /** Mean shift at an age (years), mm; 0 at 40. */
  age?: (y: number, sex: Sex) => number;
}

const lin = (perYear: number) => (y: number) => perYear * (y - 40);
/** Piecewise-linear in age (pairs of [years, value]). */
function pw(pts: [number, number][]): (y: number) => number {
  return (y: number) => {
    if (y <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) {
      if (y <= pts[i][0]) {
        const t = (y - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]);
        return pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t;
      }
    }
    return pts[pts.length - 1][1];
  };
}

/**
 * Adult measurements. Stature: approximate ABS figures (men ~175.5 cm, SD ~7; women ~161.8 cm, SD
 * ~6.5; a little taller in young adults, shorter past 65). Head and face: typical adult norms.
 */
export const TABLE = {
  stature: { m: [1755, 1618], sd: [70, 65], age: pw([[18, 8], [30, 6], [40, 0], [55, -6], [65, -14], [75, -28], [80, -36]]) },
  /** Shoulder (biacromial) breadth. */
  biacromial: { m: [397, 357], sd: [19, 17] },
  /** Hip (bitrochanteric) breadth, at a healthy weight (body fat adds to it). */
  hip: { m: [352, 362], sd: [18, 20], age: lin(0.15) },
  /** Arm length, acromion to fingertip. */
  arm: { m: [774, 704], sd: [34, 31] },
  /** Leg length / stature (x1000). */
  legRatio: { m: [471, 466], sd: [13, 13] },
  /** Neck circumference (lean; body fat adds to it). */
  neck: { m: [382, 322], sd: [20, 16], age: lin(0.25) },
  /** Head length (glabella - opisthocranion) and breadth (eu - eu). */
  headL: { m: [196, 187], sd: [7, 6.5] },
  headB: { m: [154, 146], sd: [5.5, 5.2] },
  /** Face width at the cheekbones (bizygomatic) and at the jaw angles (bigonial). */
  zyg: { m: [139, 131], sd: [5.5, 5] },
  gon: { m: [106, 97], sd: [6.5, 6], age: lin(0.06) },
  /** Face height (nasion - gnathion) and lower face (subnasale - gnathion). */
  faceH: { m: [122, 112], sd: [6, 5.5], age: lin(0.06) },
  lowF: { m: [72, 65], sd: [5, 4.5], age: lin(0.03) },
  /** Forehead height (trichion - nasion): the hair line recedes with age. */
  forehead: { m: [62, 58], sd: [7, 6.5], age: (y, s) => (s ? 0.1 : 0.32) * (y - 40) },
  /** Nose: width (al - al), length (n - sn), protrusion (sn - prn); noses keep growing. */
  noseW: { m: [35, 31.5], sd: [2.8, 2.4], age: lin(0.06) },
  noseL: { m: [53, 49.5], sd: [3.6, 3.3], age: lin(0.08) },
  noseP: { m: [20, 18.5], sd: [2, 1.8], age: lin(0.03) },
  /** Mouth width (ch - ch), upper and lower vermilion heights: lips thin with age. */
  mouthW: { m: [53, 50], sd: [3.4, 3.1], age: lin(0.04) },
  lipU: { m: [8, 7.8], sd: [1.5, 1.4], age: lin(-0.045) },
  lipL: { m: [9.6, 9.8], sd: [1.6, 1.5], age: lin(-0.05) },
  /** Eye fissure width and height (the upper lid droops with age). */
  fissW: { m: [31, 30], sd: [1.6, 1.5] },
  fissH: { m: [10.4, 10.9], sd: [1.1, 1.1], age: lin(-0.03) },
  /** Intercanthal width (en - en) and interpupillary distance. */
  icd: { m: [33, 32], sd: [2.6, 2.4] },
  ipd: { m: [64, 61.7], sd: [3.5, 3.4] },
  /** Pupil to the brow (brows sag with age). */
  browEye: { m: [22, 24.5], sd: [2.4, 2.5], age: lin(-0.06) },
  /** Ear length, and the top of the ear above the pupil line (ears lengthen ~0.2 mm a year). */
  earL: { m: [63, 59], sd: [4, 3.8], age: lin(0.17) },
  earY: { m: [18, 17], sd: [4, 3.8] },
} satisfies Record<string, Row>;

export type Key = keyof typeof TABLE;
export const KEYS = Object.keys(TABLE) as Key[];
/** The correlated vector: the table's keys, then body fat (an underlying normal, see `bmiOf`). */
const VARS = [...KEYS, 'bmi'] as const;
type Var = (typeof VARS)[number];
const NV = VARS.length;
const vi = (k: Var) => VARS.indexOf(k);

/** Hand-set correlations (everything else 0). */
export const CORR: [Var, Var, number][] = [
  // overall size
  ['stature', 'arm', 0.68], ['arm', 'hip', 0.28], ['arm', 'neck', 0.2], ['arm', 'headL', 0.2], ['arm', 'faceH', 0.2], ['stature', 'biacromial', 0.45], ['stature', 'hip', 0.35], ['arm', 'biacromial', 0.4],
  ['biacromial', 'hip', 0.4], ['stature', 'headL', 0.3], ['stature', 'faceH', 0.3], ['stature', 'neck', 0.25],
  ['biacromial', 'neck', 0.4], ['stature', 'earL', 0.15],
  // head and face width
  ['headB', 'zyg', 0.6], ['zyg', 'gon', 0.55], ['headB', 'gon', 0.35], ['headL', 'headB', 0.1], ['neck', 'gon', 0.3],
  ['zyg', 'noseW', 0.25], ['zyg', 'mouthW', 0.25], ['noseW', 'mouthW', 0.3],
  // face height
  ['faceH', 'lowF', 0.65], ['faceH', 'noseL', 0.5], ['lowF', 'noseL', 0.12], ['noseL', 'noseP', 0.4], ['faceH', 'earL', 0.25], ['noseL', 'earL', 0.25],
  ['headL', 'faceH', 0.25], ['faceH', 'forehead', 0.15],
  // lips, eyes
  ['lipU', 'lipL', 0.6], ['ipd', 'icd', 0.7], ['ipd', 'fissW', 0.3], ['ipd', 'zyg', 0.35], ['ipd', 'headB', 0.25], ['fissW', 'fissH', 0.2],
  // body fat: neck, hips, jaw and face width (a heavier face and neck); no link to stature
  ['bmi', 'neck', 0.55], ['bmi', 'hip', 0.45], ['bmi', 'gon', 0.3], ['bmi', 'zyg', 0.2],
];

function corrMatrix(): number[][] {
  const R: number[][] = Array.from({ length: NV }, (_, i) => Array.from({ length: NV }, (_, j): number => (i === j ? 1 : 0)));
  for (const [a, b, r] of CORR) {
    R[vi(a)][vi(b)] = r;
    R[vi(b)][vi(a)] = r;
  }
  return R;
}

/** Lower-triangular Cholesky factor; null if the matrix isn't positive definite. */
export function cholesky(A: number[][]): number[][] | null {
  const n = A.length;
  const L = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++)
    for (let j = 0; j <= i; j++) {
      let s = A[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      if (i === j) {
        if (s <= 1e-9) return null;
        L[i][i] = Math.sqrt(s);
      } else L[i][j] = s / L[j][j];
    }
  return L;
}

/** The correlation matrix actually used (shrunk towards the identity only if it had to be). */
export const R_USED: number[][] = (() => {
  const R = corrMatrix();
  for (let lam = 0; lam < 1; lam += 0.02) {
    const S = R.map((row, i) => row.map((v, j) => (i === j ? 1 : v * (1 - lam))));
    if (cholesky(S)) return S;
  }
  return R.map((row, i) => row.map((_, j) => (i === j ? 1 : 0)));
})();
const L_CHOL = cholesky(R_USED)!;

// ---------------------------------------------------------------- normals and quantiles

function mix32(x: number): number {
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}
/** A stream of independent uniforms (0, 1) for one person and purpose. */
export function stream(face: number, salt: number): () => number {
  let s = mix32((face * 0x9e3779b1) ^ mix32(salt + 0x5bd1e995));
  return () => {
    s = mix32(s + 0x6d2b79f5);
    return (s + 0.5) / 4294967296;
  };
}
/** Box-Muller standard normals. */
function normals(rnd: () => number, n: number): number[] {
  const out: number[] = [];
  while (out.length < n) {
    const u = rnd(), v = rnd();
    const r = Math.sqrt(-2 * Math.log(u));
    out.push(r * Math.cos(2 * Math.PI * v), r * Math.sin(2 * Math.PI * v));
  }
  return out.slice(0, n);
}

/** Standard normal CDF (Abramowitz-Stegun 7.1.26 erf, |error| < 1.5e-7). */
export function Phi(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const e = 1 - (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t) * Math.exp(-x * x);
  return z >= 0 ? 0.5 * (1 + e) : 0.5 * (1 - e);
}
/** Inverse standard normal CDF (Acklam). */
export function PhiInv(p: number): number {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  if (p < pl) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - pl) {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const q = p - 0.5, r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/** Nobody outside the 2nd-98th percentile: quantiles are squeezed into [P_LO, P_HI] (no pile-up). */
export const P_LO = 0.02;
export const P_HI = 0.98;
export const squeezeQ = (u: number) => P_LO + (P_HI - P_LO) * u;
/** A standard normal squeezed into its 2nd-98th percentile (SD ~0.89, same shape inside). */
export const squeezeZ = (z: number) => PhiInv(squeezeQ(Phi(z)));
/** z at the bounds. */
export const Z_BOUND = PhiInv(P_HI);

// ---------------------------------------------------------------- age

/** Adults out in public (years, share): median ~38, few over 75. */
export const AGE_BANDS: [number, number, number][] = [
  [18, 25, 0.18], [25, 35, 0.26], [35, 45, 0.18], [45, 55, 0.14], [55, 65, 0.11], [65, 75, 0.08], [75, 81, 0.05],
];
/** Inverse CDF of the age mix. */
export function adultAge(u: number): number {
  let acc = 0;
  for (const [a, b, w] of AGE_BANDS) {
    if (u <= acc + w) return a + ((u - acc) / w) * (b - a);
    acc += w;
  }
  return 80.99;
}
/** The renderer's 0..1 age code (o[29]) <-> years. */
export const ageCode = (years: number) => Math.min(1, Math.max(0, (years - 18) / 63));
export const yearsOf = (code: number) => 18 + code * 63;

// ---------------------------------------------------------------- body fat

/**
 * BMI. The real ABS shares are roughly: ~1-2% underweight, ~33% healthy, ~35% overweight, ~31% obese
 * (men more often overweight, women more often a healthy weight when young; obesity peaks at 55-74).
 * For the game the mix is deliberately shifted towards healthier weights (about 2% underweight, 48%
 * healthy, 31% overweight, 19% obese overall), keeping the real directions: men a bit heavier, weight
 * rising with age. Both sexes: shifted log-normal (a longer upper tail), fitted so that after the
 * 2nd-98th percentile squeeze the shares come out on target.
 */
const BMI_P: [{ c: number; mu: number; sigma: number }, { c: number; mu: number; sigma: number }] = [
  { c: 5.4, mu: 3.0151, sigma: 0.2345 },
  { c: 15.1, mu: 2.1936, sigma: 0.585 },
];
/** Age effect on the body-fat normal (in SDs), before centring over the age mix. */
const bmiAgeRaw = pw([[18, -0.62], [25, -0.36], [35, -0.08], [45, 0.12], [55, 0.3], [65, 0.34], [75, 0.2], [81, 0.08]]);
const BMI_AGE_MEAN = (() => {
  let s = 0;
  for (const [a, b, w] of AGE_BANDS) for (let i = 0; i < 20; i++) s += bmiAgeRaw(a + ((i + 0.5) / 20) * (b - a)) * (w / 20);
  return s;
})();
export const bmiAgeShift = (years: number) => bmiAgeRaw(years) - BMI_AGE_MEAN;
/** BMI from the person's underlying body-fat normal. */
export function bmiOf(z: number, sex: Sex, years: number): number {
  // the person's own quantile, squeezed into the 2nd-98th percentile, of the distribution for their age
  const n = PhiInv(squeezeQ(Phi(z))) + bmiAgeShift(years);
  return BMI_P[sex].c + Math.exp(BMI_P[sex].mu + BMI_P[sex].sigma * n);
}
/** The BMI at a quantile of the (age-adjusted) distribution, before squeezing. */
export function bmiAtQuantile(q: number, sex: Sex, years: number): number {
  const n = PhiInv(q) + bmiAgeShift(years);
  return BMI_P[sex].c + Math.exp(BMI_P[sex].mu + BMI_P[sex].sigma * n);
}
export type BmiClass = 'under' | 'healthy' | 'over' | 'obese';
export const bmiClass = (b: number): BmiClass => (b < 18.5 ? 'under' : b < 25 ? 'healthy' : b < 30 ? 'over' : 'obese');

// ---------------------------------------------------------------- a person

export interface Person {
  sex: Sex;
  years: number;
  /** Measurements in mm (legRatio x1000), body fat applied where it shows (neck, hips, jaw). */
  meas: Record<Key, number>;
  /** The squeezed standard scores (before age and body fat effects). */
  z: Record<Var, number>;
  bmi: number;
  /** A muscular build (a minority of younger men): weight in the shoulders, not the belly. */
  muscular: boolean;
}

/** Mean of a measurement for a sex and age. */
export function meanOf(k: Key, sex: Sex, years: number): number {
  const r: Row = TABLE[k];
  return r.m[sex] + (r.age ? r.age(years, sex) : 0);
}

/** Sample a person: deterministic per (face, sex, years). */
export function samplePerson(face: number, sex: Sex, years: number): Person {
  const g = normals(stream(face, 0xa11), NV);
  const z = {} as Record<Var, number>;
  for (let i = 0; i < NV; i++) {
    let s = 0;
    for (let k = 0; k <= i; k++) s += L_CHOL[i][k] * g[k];
    // the body-fat normal is squeezed in bmiOf (after its age shift)
    z[VARS[i]] = VARS[i] === 'bmi' ? s : squeezeZ(s);
  }
  const bmi = bmiOf(z.bmi, sex, years);
  const meas = {} as Record<Key, number>;
  for (const k of KEYS) meas[k] = meanOf(k, sex, years) + TABLE[k].sd[sex] * z[k];
  // fat shows in the neck, the hips and the jaw (the correlated part is already in their z scores;
  // this is the bulk on top of the lean frame)
  const over = Math.max(0, bmi - 25);
  meas.neck += over * (sex ? 4.2 : 5.5);
  meas.hip += over * (sex ? 5.5 : 3.2);
  meas.gon += over * 0.6;
  const rm = stream(face, 0xb0d);
  const pm = sex ? (years < 35 ? 0.03 : 0.01) : years < 35 ? 0.1 : years < 50 ? 0.06 : 0.02;
  const muscular = rm() < pm;
  return { sex, years, meas, z, bmi, muscular };
}

// ---------------------------------------------------------------- skin tones

/**
 * Skin tone positions on the renderer's ramp (0 very fair .. 1 deep), as a continuous mixture that
 * approximates the Australian population (roughly 30% born overseas: England, India, China, New
 * Zealand, the Philippines, Vietnam, South Africa, Italy, Malaysia...; 3-4% Aboriginal and/or Torres
 * Strait Islander, whose skin ranges from fair to deep). Weights and spreads are approximate.
 */
export const SKIN_MIX: [number, number, number][] = [
  // [weight, mean, sd]
  [0.56, 0.09, 0.06],
  [0.09, 0.27, 0.07],
  [0.11, 0.19, 0.06],
  [0.07, 0.35, 0.07],
  [0.08, 0.52, 0.1],
  [0.035, 0.58, 0.16],
  [0.035, 0.8, 0.1],
];
const SKIN_W = SKIN_MIX.reduce((s, c) => s + c[0], 0);
export function skinCdf(u: number): number {
  let s = 0;
  for (const [w, m, sd] of SKIN_MIX) {
    // each component truncated to [0, 1]
    const lo = Phi((0 - m) / sd), hi = Phi((1 - m) / sd);
    s += (w / SKIN_W) * Math.min(1, Math.max(0, (Phi((u - m) / sd) - lo) / (hi - lo)));
  }
  return s;
}
/** Ramp position at a population quantile. */
export function skinAtQuantile(q: number): number {
  let lo = 0, hi = 1;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (skinCdf(m) < q) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}
/**
 * A person's tone from the sim's (six tones, chosen uniformly, light..dark rank 0..5) and their own
 * uniform draw: each sim tone owns a sixth of the population's quantiles, so lighter sim tones stay
 * lighter and the overall mix matches SKIN_MIX.
 */
export const skinFromSim = (rank: number, v: number) => skinAtQuantile(Math.min(0.999, Math.max(0.001, (rank + v) / 6)));

/** Natural hair colour index (0 black .. 4 light brown, 5 dark blond, 6 blond, 7 red) for a tone and a draw. */
export function hairColourFor(u: number, r: number): number {
  // fair skin: the whole range; medium and deeper: near-black to dark brown
  const fair = 1 - Math.min(1, Math.max(0, (u - 0.12) / 0.2));
  const p = fair
    ? [0.04, 0.14, 0.26, 0.2, 0.14, 0.1, 0.08, 0.04]
    : [0.45, 0.35, 0.15, 0.05, 0, 0, 0, 0];
  const q = [0.45, 0.35, 0.15, 0.05, 0, 0, 0, 0];
  let acc = 0;
  for (let i = 0; i < 8; i++) {
    acc += p[i] * fair + q[i] * (1 - fair);
    if (r < acc) return i;
  }
  return 2;
}
/** Chance of tightly coiled hair: rises across the deeper tones, never certain. */
export const coilyChance = (u: number) => 0.7 * Math.min(1, Math.max(0, (u - 0.55) / 0.3));

// ---------------------------------------------------------------- the mesh mapping

/**
 * The base head mesh measured (peopleMesh sculpt, mm, bind space; male / female). Guarded by
 * tests/anthropometry.test.ts, which measures the sculpt again.
 */
export const MESH = {
  headB: [160, 152.5], headL: [212, 197], zyg: [150, 143], gon: [124, 116],
  faceH: [123, 119.5], lowF: [71.5, 69], noseW: [38, 36], noseL: [51.5, 50.5], noseP: [21, 19.5],
  mouthW: [51, 48.7], lipU: [8.5, 8.1], lipL: [11, 10.5], ipd: [64, 61.1], browEye: [24, 23],
  earL: [62, 59], earY: [21, 20], forehead: [62, 70], neck: [380, 320],
} as const;

/** Face morphs passed to the shader (mesh-space deltas, mm, before the head bone's scale). */
export const FACE_PARAMS = ['ipd', 'zyg', 'gon', 'lowF', 'forehead', 'noseW', 'noseL', 'noseP', 'mouthW', 'lipU', 'lipL', 'fissW', 'fissH', 'browEye', 'earL', 'earY', 'fat'] as const;
export type FaceParam = (typeof FACE_PARAMS)[number];
/** Packed range of each morph (+-, mm; 'fat', 'fissW', 'fissH' are unitless). */
export const FACE_RANGE: Record<FaceParam, number> = {
  ipd: 12, zyg: 22, gon: 30, lowF: 14, forehead: 24, noseW: 10, noseL: 13, noseP: 7, mouthW: 14, lipU: 6, lipL: 7,
  fissW: 0.2, fissH: 0.35, browEye: 12, earL: 16, earY: 12, fat: 1,
};

export interface FaceShape {
  /** Head bone scale (x breadth, y face height, z length) and neck bone scale (x = z). */
  head: [number, number, number];
  neck: number;
  /** Each morph in its range, -1..1. */
  morph: Record<FaceParam, number>;
}

const cl = (x: number) => Math.max(-1, Math.min(1, x));
/** Turn measurements into the head and neck scales and the morphs. */
export function faceShape(p: Person): FaceShape {
  const s = p.sex, M = p.meas;
  const sx = M.headB / MESH.headB[s], sz = M.headL / MESH.headL[s], sy = M.faceH / MESH.faceH[s];
  // what the scaled mesh would measure, and the local delta that gets it to the target
  const dx = (k: keyof typeof MESH & Key) => (M[k] - MESH[k][s] * sx) / sx;
  const dy = (k: keyof typeof MESH & Key) => (M[k] - MESH[k][s] * sy) / sy;
  const dz = (k: keyof typeof MESH & Key) => (M[k] - MESH[k][s] * sz) / sz;
  const raw: Record<FaceParam, number> = {
    ipd: dx('ipd'), zyg: dx('zyg'), gon: dx('gon'), lowF: dy('lowF'), forehead: dy('forehead'),
    noseW: dx('noseW'), noseL: dy('noseL'), noseP: dz('noseP'), mouthW: dx('mouthW'), lipU: dy('lipU'), lipL: dy('lipL'),
    fissW: M.fissW / meanOf('fissW', s, 40) - 1, fissH: M.fissH / meanOf('fissH', s, 40) - 1,
    browEye: dy('browEye'), earL: dy('earL'), earY: dy('earY'),
    // soft tissue: a fuller face, jowls and a softer jaw line at a higher BMI (and a little with age)
    fat: Math.max(-0.4, Math.min(1, (p.bmi - 24) / 12)) * (p.muscular ? 0.4 : 1),
  };
  const morph = {} as Record<FaceParam, number>;
  for (const k of FACE_PARAMS) morph[k] = cl(raw[k] / FACE_RANGE[k]);
  return { head: [sx, sy, sz], neck: Math.sqrt(M.neck / MESH.neck[s]), morph };
}

// ---------------------------------------------------------------- packing into the outfit block

/**
 * The morphs ride in spare precision of the outfit floats the shader already reads: integer codes
 * (top, bottom, shoe, hair paint, uniform, eye bits, pattern bits) carry two 7-bit values in their
 * fraction (always < 0.5, so `int(x + 0.5)` still reads the code); sleeve, leg, beard, lip tint and
 * age (kept to 1/100) carry one 7-bit value each below their last digit. Only the copy that goes to
 * the GPU is packed.
 */
export const PAIR_SLOTS = [3, 7, 15, 19, 23, 27, 31];
export const ONE_SLOTS = [24, 25, 26, 28, 29];
const q7 = (v: number) => Math.round((cl(v) * 0.5 + 0.5) * 127);

export function packFace(o: Float32Array, morph: Record<FaceParam, number>): void {
  let i = 0;
  const next = () => (i < FACE_PARAMS.length ? q7(morph[FACE_PARAMS[i++]]) : 64);
  for (const s of PAIR_SLOTS) {
    const a = next(), b = next();
    o[s] = Math.round(o[s]) + (a * 128 + b) / 32768; // exact in a float32 for codes below 512
  }
  for (const s of ONE_SLOTS) {
    const a = next();
    o[s] = (Math.round(o[s] * 100) + (a + 0.5) / 256) / 100;
  }
}

/** Decode (the same arithmetic as the GLSL below, for tests). */
export function unpackFace(o: ArrayLike<number>): number[] {
  const out: number[] = [];
  for (const s of PAIR_SLOTS) {
    const f = o[s] - Math.floor(o[s]);
    const q = Math.floor(f * 32768);
    out.push((Math.floor(q / 128) / 127) * 2 - 1, ((q % 128) / 127) * 2 - 1);
  }
  for (const s of ONE_SLOTS) {
    const x = o[s] * 100;
    const q = Math.floor((x - Math.floor(x)) * 256);
    out.push((q / 127) * 2 - 1);
  }
  return out.slice(0, FACE_PARAMS.length);
}

/**
 * GLSL: `pplFace(o)` fills `float fm[17]` (mesh-space deltas in metres; fissW / fissH / fat unitless)
 * from the eight outfit texels.
 */
export const FACE_GLSL = /* glsl */ `
float fm[${FACE_PARAMS.length}];
${FACE_PARAMS.map((k, i) => `#define FM_${k} fm[${i}]`).join('\n')}
void pplFacePair(float v, int i) {
  float q = floor((v - floor(v)) * 32768.0);
  if (i < ${FACE_PARAMS.length}) fm[i] = floor(q / 128.0) / 127.0 * 2.0 - 1.0;
  if (i + 1 < ${FACE_PARAMS.length}) fm[i + 1] = mod(q, 128.0) / 127.0 * 2.0 - 1.0;
}
void pplFaceOne(float v, int i) {
  float x = v * 100.0;
  if (i < ${FACE_PARAMS.length}) fm[i] = floor((x - floor(x)) * 256.0) / 127.0 * 2.0 - 1.0;
}
void pplFace(vec4 o0, vec4 o1, vec4 o3, vec4 o4, vec4 o5, vec4 o6, vec4 o7) {
  pplFacePair(o0.a, 0); pplFacePair(o1.a, 2); pplFacePair(o3.a, 4); pplFacePair(o4.a, 6);
  pplFacePair(o5.a, 8); pplFacePair(o6.w, 10); pplFacePair(o7.w, 12);
  pplFaceOne(o6.x, 14); pplFaceOne(o6.y, 15); pplFaceOne(o6.z, 16); pplFaceOne(o7.x, 17); pplFaceOne(o7.y, 18);
${FACE_PARAMS.map((k, i) => `  fm[${i}] *= ${(k === 'fissW' || k === 'fissH' || k === 'fat' ? FACE_RANGE[k] : FACE_RANGE[k] / 1000).toFixed(5)};`).join('\n')}
}
`;
