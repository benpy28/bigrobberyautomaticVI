/**
 * Ultra people: procedural human bodies, sculpted as signed distance fields and polygonised once at
 * start-up (surface nets), then skinned to a 23-bone skeleton.
 *
 * The body is a smooth blend of anatomical volumes (pelvis, ribcage, pecs, deltoids, biceps, calves,
 * kneecaps...), so joints are one continuous skin instead of capsules poking out of each other. Each
 * volume belongs to a bone; skin weights come from how close a vertex is to the volumes of each bone
 * (restricted to that bone's neighbours), so the skin bends smoothly at knees, elbows and hips.
 * Detail where it matters: the head (jaw, cheekbones, brow ridge, nose with nostrils, lips, ears,
 * eye sockets) and the hands (palm, four fingers, thumb) are polygonised on finer grids than the body
 * and overlap it slightly at the neck and wrists. Eyeballs are separate spheres; the eyelids are painted
 * on them by the shader. Ambient occlusion is baked into the vertices from the field.
 *
 * Coordinates: metres, feet at y = 0, facing +Z, +X is the person's left. The animation skeleton is
 * an "I-pose" (arms hanging straight down, palms in, thumbs forward); the mesh is built in an A-pose
 * (arms out, legs slightly apart) so armpits and thighs are modelled cleanly.
 *
 * Pure geometry (no rendering state); three is only used for BufferGeometry.
 */
import * as THREE from 'three';
import { growLocks, newStrandMesh, shellFlow, LOCKS } from './peopleHair';
import type { HairVolume } from './peopleHair';
import { growBeard, growBrows, growLashes, newFacialHair } from './peopleFacialHair';
import type { FaceFrame } from './peopleFacialHair';

// ---------------------------------------------------------------- skeleton

export const B = {
  pelvis: 0, spine: 1, chest: 2, neck: 3, head: 4,
  shL: 5, elL: 6, wrL: 7, knL: 8, fiL: 9,
  shR: 10, elR: 11, wrR: 12, knR: 13, fiR: 14,
  hipL: 15, kneeL: 16, ankL: 17, toeL: 18,
  hipR: 19, kneeR: 20, ankR: 21, toeR: 22,
} as const;
export const NBONES = 23;
/** Matrices per instance in the bone texture: 23 bones + 2 slots (8 texels) of outfit data. */
export const STRIDE = 25;
export const PARENT = [-1, 0, 1, 2, 3, 2, 5, 6, 7, 8, 2, 10, 11, 12, 13, 0, 15, 16, 17, 0, 19, 20, 21];

/** Body parts (shader classes). */
export const P = { head: 0, neck: 1, torso: 2, pelvis: 3, uarm: 4, farm: 5, hand: 6, thigh: 7, shin: 8, foot: 9, eye: 10, skirt: 11 } as const;

export interface BodyType {
  sex: 0 | 1;
  /** I-pose joint positions. */
  joints: Float32Array;
  /** A-pose: arm and leg spread (radians). */
  armA: number;
  legA: number;
  /** Bind matrices (A-pose world frame of each bone) and their inverses. */
  bind: THREE.Matrix4[];
  bindInv: THREE.Matrix4[];
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Joint layout for a male (f = 0) or female (f = 1) body. */
export function makeBodyType(sex: 0 | 1): BodyType {
  const f = sex;
  const shX = lerp(0.178, 0.158, f);
  const shY = lerp(1.43, 1.415, f);
  const hipX = lerp(0.088, 0.093, f);
  const j: number[][] = [];
  j[B.pelvis] = [0, 0.97, 0];
  j[B.spine] = [0, 1.07, -0.01];
  j[B.chest] = [0, 1.27, -0.015];
  j[B.neck] = [0, 1.47, -0.03];
  j[B.head] = [0, 1.585, -0.01];
  const upper = lerp(0.3, 0.285, f);
  const fore = lerp(0.255, 0.24, f);
  const palm = lerp(0.085, 0.078, f);
  for (const s of [1, -1]) {
    const o = s > 0 ? 0 : 5;
    j[B.shL + o] = [s * shX, shY, -0.035];
    j[B.elL + o] = [s * shX, shY - upper, -0.045];
    j[B.wrL + o] = [s * shX, shY - upper - fore, -0.03];
    j[B.knL + o] = [s * shX, shY - upper - fore - palm, -0.02];
    j[B.fiL + o] = [s * shX, shY - upper - fore - palm - 0.045, -0.02];
    const l = s > 0 ? 0 : 4;
    j[B.hipL + l] = [s * hipX, 0.92, 0];
    j[B.kneeL + l] = [s * (hipX + 0.004), 0.495, 0.005];
    j[B.ankL + l] = [s * (hipX + 0.004), 0.075, -0.02];
    j[B.toeL + l] = [s * (hipX + 0.004), 0.015, lerp(0.125, 0.115, f)];
  }
  const joints = new Float32Array(NBONES * 3);
  j.forEach((p, i) => joints.set(p, i * 3));
  const bt: BodyType = { sex, joints, armA: 0.36, legA: 0.075, bind: [], bindInv: [] };
  for (let b = 0; b < NBONES; b++) {
    const { root, angle } = chainOf(bt, b);
    const p = new THREE.Vector3(joints[b * 3], joints[b * 3 + 1], joints[b * 3 + 2]);
    // A-pose: rotate the limb chain about its root joint.
    const r = new THREE.Matrix4().makeRotationZ(angle);
    const q = p.clone().sub(root).applyMatrix4(r).add(root);
    const m = new THREE.Matrix4().makeTranslation(q.x, q.y, q.z).multiply(r);
    bt.bind.push(m);
    bt.bindInv.push(m.clone().invert());
  }
  return bt;
}

/** The limb chain a bone belongs to: its root joint and A-pose angle (0 for the torso and head). */
function chainOf(bt: BodyType, b: number): { root: THREE.Vector3; angle: number } {
  const J = (i: number) => new THREE.Vector3(bt.joints[i * 3], bt.joints[i * 3 + 1], bt.joints[i * 3 + 2]);
  if (b >= B.shL && b <= B.fiL) return { root: J(B.shL), angle: bt.armA };
  if (b >= B.shR && b <= B.fiR) return { root: J(B.shR), angle: -bt.armA };
  if (b >= B.hipL && b <= B.toeL) return { root: J(B.hipL), angle: bt.legA };
  if (b >= B.hipR && b <= B.toeR) return { root: J(B.hipR), angle: -bt.legA };
  return { root: new THREE.Vector3(), angle: 0 };
}

// ---------------------------------------------------------------- SDF primitives (no allocation)

function smin(a: number, b: number, k: number): number {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
function smax(a: number, b: number, k: number): number {
  return -smin(-a, -b, k);
}
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

type SDF = ((x: number, y: number, z: number) => number) & { b?: number[] };

/** Attach a bounding sphere (centre, radius) to an SDF (for culling far-away volumes). */
function bound(f: SDF, cx: number, cy: number, cz: number, r: number): SDF {
  f.b = [cx, cy, cz, r];
  return f;
}
/** The same bounds as `src` (wrapped SDFs that only change the surface by millimetres). */
function sameB(f: SDF, src: SDF, pad = 0.005): SDF {
  if (src.b) f.b = [src.b[0], src.b[1], src.b[2], src.b[3] + pad];
  return f;
}

function ellipsoid(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number): SDF {
  return bound((x, y, z) => {
    const px = (x - cx) / rx, py = (y - cy) / ry, pz = (z - cz) / rz;
    const k0 = Math.sqrt(px * px + py * py + pz * pz);
    const qx = px / rx, qy = py / ry, qz = pz / rz;
    const k1 = Math.sqrt(qx * qx + qy * qy + qz * qz);
    return k1 < 1e-9 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
  }, cx, cy, cz, Math.max(rx, ry, rz));
}

/** Round cone between a (radius ra) and b (radius rb) (iq). */
function cone(ax: number, ay: number, az: number, ra: number, bx: number, by: number, bz: number, rb: number): SDF {
  const bax = bx - ax, bay = by - ay, baz = bz - az;
  const l2 = bax * bax + bay * bay + baz * baz;
  const rr = ra - rb;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  return bound((x, y, z) => {
    const pax = x - ax, pay = y - ay, paz = z - az;
    const yy = pax * bax + pay * bay + paz * baz;
    const z0 = yy - l2;
    const cx = pax * l2 - bax * yy, cy = pay * l2 - bay * yy, cz = paz * l2 - baz * yy;
    const x2 = cx * cx + cy * cy + cz * cz;
    const y2 = yy * yy * l2;
    const z2 = z0 * z0 * l2;
    const k = Math.sign(rr) * rr * rr * x2;
    if (Math.sign(z0) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - rb;
    if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - ra;
    return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - ra;
  }, (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, Math.sqrt(l2) / 2 + Math.max(ra, rb));
}

function capsule(ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number): SDF {
  return cone(ax, ay, az, r, bx, by, bz, r);
}

/** Rounded box, rotated by `rx` about X around its centre. */
function rbox(cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, r: number, rx = 0): SDF {
  const c = Math.cos(rx), s = Math.sin(rx);
  return bound((x, y, z) => {
    let py = y - cy, pz = z - cz;
    const ty = c * py + s * pz;
    pz = -s * py + c * pz;
    py = ty;
    const qx = Math.abs(x - cx) - hx, qy = Math.abs(py) - hy, qz = Math.abs(pz) - hz;
    const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
    return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0) - r;
  }, cx, cy, cz, Math.hypot(hx, hy, hz) + r);
}

/** Ellipsoid rotated about the Z axis and then the Y axis (for ears, collar points...). */
function ellipsoidR(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, angZ: number, angY = 0): SDF {
  const e = ellipsoid(0, 0, 0, rx, ry, rz);
  const cz1 = Math.cos(-angZ), sz1 = Math.sin(-angZ), cy1 = Math.cos(-angY), sy1 = Math.sin(-angY);
  return bound((x, y, z) => {
    let px = x - cx, py = y - cy, pz = z - cz;
    // undo Y then Z rotation
    const tx = cy1 * px + sy1 * pz;
    pz = -sy1 * px + cy1 * pz;
    px = tx;
    const ux = cz1 * px - sz1 * py;
    py = sz1 * px + cz1 * py;
    px = ux;
    return e(px, py, pz);
  }, cx, cy, cz, Math.max(rx, ry, rz));
}

// ---------------------------------------------------------------- body description

/** Pupil height of the base male head (bind space); the female head is this scaled by 0.955 about 1.585. */
export const EYE_Y = 1.6665;
/** How much the face below the eye line is compressed (sculpt -> mesh). */
export const FACE_K = 0.85;
/** The nose is sculpted this much higher (sculpt metres) than it first was: n-sn and sn-sto in adult ratio. */
export const NOSE_UP = 0.0138;
const FACE_E = 0.012;
/** Mesh height -> sculpt height below the eye line (C1-smooth at the pivot). */
export function faceUnwarp(y: number, pivot: number): number {
  const s = pivot - y;
  if (s <= 0) return y;
  const g = 1 / FACE_K - 1;
  return y - g * (s > FACE_E ? s - FACE_E / 2 : (s * s) / (2 * FACE_E));
}
/** Sculpt height -> mesh height (inverse of faceUnwarp, by bisection-free Newton steps). */
export function faceWarpY(ys: number, pivot: number): number {
  let y = ys;
  for (let i = 0; i < 8; i++) {
    const s = pivot - y;
    const d = s <= 0 ? 1 : 1 + (1 / FACE_K - 1) * Math.min(1, s / FACE_E);
    y -= (faceUnwarp(y, pivot) - ys) / d;
  }
  return y;
}
/** GLSL twin of faceUnwarp (shaders paint and morph the face in sculpt coordinates). */
export const UNWARP_GLSL = /* glsl */ `
float pplUnwarp(float y, float pivot) {
  float s = pivot - y;
  if (s <= 0.0) return y;
  float g = ${(1 / FACE_K - 1).toFixed(6)};
  return y - g * (s > ${FACE_E.toFixed(4)} ? s - ${(FACE_E / 2).toFixed(4)} : s * s / ${(2 * FACE_E).toFixed(4)});
}
`;
/** A head volume sculpted in face-sculpt space, evaluated in mesh space. */
function faceWarp(d: SDF, pivot: number): SDF {
  const w: SDF = (x, y, z) => d(x, faceUnwarp(y, pivot), z) * FACE_K;
  if (d.b) w.b = [d.b[0], faceWarpY(d.b[1], pivot), d.b[2], d.b[3]];
  return w;
}
/**
 * The face turns away at the sides: the front of the head is bent back round a vertical axis (z pushed
 * back by FACE_BEND * x^2), so the cheekbones, temples and brow fall away from the nose instead of
 * standing in one flat plane like a mask. Only the front (z > 0) bends; the ears and cranium stay put.
 */
export const FACE_BEND = 4.5;
const bendW = (z: number) => smooth01(z / 0.05);
function faceBend(d: SDF): SDF {
  const w: SDF = (x, y, z) => d(x, y, z + FACE_BEND * x * x * bendW(z));
  if (d.b) {
    const m = FACE_BEND * (Math.abs(d.b[0]) + d.b[3]) ** 2 * 0.5;
    w.b = [d.b[0], d.b[1], d.b[2] - m, d.b[3] + m + 0.002];
  }
  return w;
}

/** Region a volume is polygonised in (near LOD builds them separately at different resolutions). */
const enum R {
  body = 0,
  head = 1,
  hand = 2,
}

interface Prim {
  d: SDF;
  bone: number;
  /** Second bone blended in along y (for the neck: neck -> head). */
  bone2?: number;
  y0?: number;
  y1?: number;
  part: number;
  /** Smooth-union radius into its chain. */
  k: number;
  region: R;
  /** Subtract (carve) instead of add. */
  carve?: boolean;
  /** Only in detail regions: the bit of forearm/neck the hand/head mesh overlaps. */
  stub?: boolean;
  /** 0: only in the detailed head (lids, nostrils, ear folds: millimetre detail a coarse grid tears
   *  into holes); 1: only in the coarse levels (their simpler stand-in). */
  lod?: 0 | 1;
  /** Bounding sphere (filled in by finishSpec). */
  b: number[];
}

interface Chain {
  /** Root joint and A-pose angle: points are rotated back into the I-pose to evaluate. */
  rx: number;
  ry: number;
  angle: number;
  /** Smooth union with the torso. */
  k: number;
  prims: Prim[];
  /** Limb coordinate: 0 at the root joint, 1 at the wrist/ankle (I-pose y). */
  y0: number;
  y1: number;
  limb: boolean;
  ca: number;
  sa: number;
  b: number[];
  /**
   * Limb chains: the bone line in I-pose coordinates, as [y, x, z] joint points from the root down
   * (shoulder, elbow, wrist / hip, knee, ankle). Each vertex stores its offset from this line (aAux),
   * so clothes can hang from it (a sleeve or trouser leg as a tube, not paint on the muscle).
   */
  axis?: number[][];
}

export interface BodySpec {
  bt: BodyType;
  torso: Chain;
  chains: Chain[];
}

/**
 * The eyelids' opening on an eyeball (signed, in eyeball radii; < 0 open): u across (+ = outer corner),
 * v up, both / EYE_R from the eyeball's centre. The sculpted lids are cut along it and the shader paints
 * the lid margin and lash line along the same curve (peopleHead.ts HEAD_GLSL, generated from LID).
 * The opening is ~29 mm wide (the globe is drawn wider than tall, EYE_SX, so the corners wrap round it
 * as the real fissure does), ~10.5 mm high, the outer corner a little higher than the inner one, the
 * upper lid's peak inside the pupil line and the lower lid's lowest point outside it.
 */
export const LID = { half: 1.17, up: 0.405, upF: 0.03, lo: 0.44, tilt: 0.055, mid: -0.03 } as const;
export function lidUp(u: number, fem: number): number {
  const k = u / LID.half;
  const w = Math.max(0, 1 - k * k);
  return (LID.up + LID.upF * fem) * Math.pow(w, 0.55) * (1 - 0.12 * k) + LID.mid + LID.tilt * k;
}
export function lidLo(u: number): number {
  const k = u / LID.half;
  const w = Math.max(0, 1 - k * k);
  return -LID.lo * Math.pow(w, 0.75) * (1 + 0.1 * k) + LID.mid + LID.tilt * k;
}
export function lidOpening(u: number, v: number, fem: number): number {
  return Math.max(v - lidUp(u, fem), lidLo(u) - v, Math.abs(u / LID.half) - 1) * 0.7;
}

/** Sculpt a body (I-pose coordinates). f = 0 male, 1 female. */
export function bodySpec(bt: BodyType): BodySpec {
  const f = bt.sex;
  const J = (b: number) => [bt.joints[b * 3], bt.joints[b * 3 + 1], bt.joints[b * 3 + 2]];
  const torso: Prim[] = [];
  const T = (d: SDF, bone: number, part: number, k: number, region = R.body, extra: Partial<Prim> = {}) => torso.push({ d, bone, part, k, region, b: [], ...extra });

  // --- torso
  const wHip = lerp(0.162, 0.178, f);
  T(ellipsoid(0, 0.955, -0.005, wHip, 0.11, lerp(0.105, 0.11, f)), B.pelvis, P.pelvis, 0);
  for (const s of [1, -1]) T(ellipsoid(s * 0.068, 0.9, lerp(-0.048, -0.056, f), lerp(0.085, 0.092, f), lerp(0.098, 0.105, f), lerp(0.072, 0.08, f)), B.pelvis, P.pelvis, 0.05);
  // lower abdomen + waist
  T(ellipsoid(0, 1.075, 0.003, lerp(0.15, 0.123, f), 0.12, lerp(0.096, 0.088, f)), B.spine, P.torso, 0.08); // men: a straighter waist
  // ribcage
  T(ellipsoid(0, 1.255, -0.01, lerp(0.172, 0.142, f), 0.175, lerp(0.112, 0.1, f)), B.chest, P.torso, 0.08); // men: a broader ribcage
  // upper back / lats
  T(ellipsoid(0, 1.3, -0.045, lerp(0.182, 0.148, f), 0.13, 0.08), B.chest, P.torso, 0.06);
  // chest: men get flat pectoral planes a few millimetres proud of the ribcage (wide, thin, blended
  // in softly: never rounded); women a modest bust
  for (const s of [1, -1]) {
    if (f) T(ellipsoid(s * 0.058, 1.285, 0.058, 0.06, 0.055, 0.049), B.chest, P.torso, 0.045);
    else T(ellipsoid(s * 0.064, 1.33, 0.058, 0.088, 0.075, 0.046), B.chest, P.torso, 0.05);
  }
  // men: the upper chest stays full up to the collarbones (a flat plane, not a mound that falls away above)
  if (!f) T(capsule(-0.11, 1.397, 0.04, 0.11, 1.397, 0.04, 0.03), B.chest, P.torso, 0.05);
  // shoulder girdle and trapezius
  const sh = J(B.shL);
  T(capsule(-sh[0] + 0.04, sh[1] - 0.03, -0.045, sh[0] - 0.04, sh[1] - 0.03, -0.045, lerp(0.046, 0.04, f)), B.chest, P.torso, 0.06);
  T(cone(0, 1.43, -0.06, lerp(0.058, 0.05, f), 0, 1.34, -0.065, 0.09), B.chest, P.torso, 0.06);
  // trapezius: from the base of the neck down to the shoulder
  for (const s of [1, -1]) T(cone(s * 0.025, 1.44, -0.05, 0.03, s * (sh[0] - 0.04), sh[1] - 0.012, -0.045, 0.026), B.chest, P.torso, 0.05);
  // ...and up the back of the neck: the trapezius rises well above the collar, so the neck reads short from the side and back
  for (const s of [1, -1]) T(cone(s * 0.022, lerp(1.53, 1.51, f), -0.062, 0.022, s * lerp(0.085, 0.075, f), 1.455, -0.052, 0.026), B.chest, P.torso, 0.04, R.body, { bone2: B.neck, y0: 1.47, y1: 1.53 });
  // armpits: a hollow under each shoulder between the front (pectoral) and back (lat) folds, so the
  // arm reads as a limb hung from the shoulder rather than a fin fused down the side of the ribcage
  for (const s of [1, -1]) T(ellipsoid(s * (sh[0] + 0.004), sh[1] - 0.125, -0.032, 0.024, 0.05, 0.022), B.chest, P.torso, 0.022, R.body, { carve: true });
  // the top of the chest (manubrium) sits high round the base of the neck, so the neck is ~9-10 cm from
  // chin to notch, not 11-12
  T(ellipsoid(0, lerp(1.43, 1.42, f), lerp(0.006, 0.0, f), lerp(0.075, 0.065, f), 0.035, lerp(0.045, 0.04, f)), B.chest, P.torso, 0.03);
  // collarbones: a low ridge from the notch at the top of the breastbone out to the shoulder, with the
  // little dip (jugular notch) between their inner ends (men; on women it read as a dark hole)
  for (const s of [1, -1]) T(capsule(s * 0.024, lerp(1.442, 1.432, f), lerp(0.04, 0.026, f), s * lerp(0.15, 0.135, f), lerp(1.458, 1.443, f), lerp(-0.01, -0.012, f), 0.0065), B.chest, P.torso, 0.014);
  if (!f) T(ellipsoid(0, 1.458, 0.047, 0.008, 0.006, 0.005), B.chest, P.torso, 0.008, R.body, { carve: true });
  // neck (body version: a hair thinner at the top, where the head mesh overlaps it)
  const neckR0 = lerp(0.062, 0.052, f), neckR1 = lerp(0.055, 0.047, f);
  // (a little narrower than deep, so from the front it reads narrower than the jaw)
  const neckRound = cone(0, 1.39, -0.035, neckR0, 0, 1.6, -0.005, neckR1);
  const neckBody = sameB((x, y, z) => neckRound(x / 0.88, y, z) * 0.88, neckRound);
  T(sameB((x, y, z) => neckBody(x, y, z) + 0.002 * clamp01((y - 1.49) / 0.02), neckBody), B.neck, P.neck, 0.04, R.body, { bone2: B.head, y0: 1.52, y1: 1.6 });
  // sternocleidomastoids: the two cords from behind the ears down to the notch (a soft V on the neck)
  for (const s of [1, -1]) {
    const r = lerp(0.008, 0.0065, f);
    T(capsule(s * 0.05, 1.572, -0.03, s * lerp(0.039, 0.033, f), 1.5, 0.006, r), B.neck, P.neck, 0.02, R.body, { bone2: B.head, y0: 1.52, y1: 1.6 });
    T(capsule(s * lerp(0.039, 0.033, f), 1.5, 0.006, s * 0.016, lerp(1.44, 1.432, f), lerp(0.034, 0.024, f), r), B.neck, P.neck, 0.02, R.body, { bone2: B.head, y0: 1.52, y1: 1.6 });
  }
  // --- head (own region)
  // The face below the eye line is sculpted on a stretched grid and compressed into place (FACE_K):
  // adult proportions (pupil to chin ~0.48 of the head's height, nose, philtrum and chin in the
  // measured ratios), while the volumes below keep the numbers they were modelled with.
  const pivot = 1.585 + (EYE_Y - 1.585) * lerp(1, 0.955, f);
  const H = (d: SDF, part: number = P.head, k = 0.02, carve = false, warp = part === P.head, lod?: 0 | 1) => T(warp ? faceBend(faceWarp(d, pivot)) : d, B.head, part, k, R.head, { carve, lod });
  const N = 0 as const; // (near detail only)
  T(sameB((x, y, z) => neckBody(x, y, z) - 0.001, neckBody), B.neck, P.neck, 0, R.head, { bone2: B.head, y0: 1.52, y1: 1.6 });
  if (!f) H(ellipsoid(0, 1.522, 0.038, 0.008, 0.013, 0.009), P.neck, 0.02); // Adam's apple
  const hs = lerp(1, 0.955, f); // head size
  const hy = 1.585;
  const hz = -0.01;
  const E = (cx: number, cy: number, cz: number, rx: number, ry: number, rz: number) => ellipsoid(cx * hs, hy + (cy - hy) * hs, hz + (cz - hz) * hs, rx * hs, ry * hs, rz * hs);
  const S = (v: number) => v * hs;
  const Y = (y: number) => hy + (y - hy) * hs;
  const Z = (z: number) => hz + (z - hz) * hs;
  // (a = 1 on the left side: faces are never quite symmetric)
  const FH = { y: 1.733, z: 0.022 }, CK = { x: 0.034, y: 1.632, z: 0.059 };
  // ---- the skull
  H(E(0, 1.696, -0.013, 0.077, 0.087, 0.096), P.head, 0); // cranium (eyes near half the head's height)
  H(E(0, 1.662, -0.058, 0.058, 0.048, 0.054), P.head, 0.03, false, false); // occiput: the back of the skull stands out behind the neck
  H(E(0, 1.638, 0.026, 0.057, 0.064, 0.064), P.head, 0.03); // midface
  // forehead: upright and full, rising from the brow with only a soft step (a forehead falling back
  // behind a ridge left the eyes under a ledge, in shadow)
  H(E(0, FH.y, FH.z, 0.067, 0.052, 0.066), P.head, 0.035);
  // frontal eminences: the forehead is two soft domes, not one cylinder
  for (const s of [1, -1]) H(E(s * 0.027, 1.739, FH.z + 0.028, 0.029, 0.028, 0.031), P.head, 0.035);
  // temples: filled out behind the end of the brow (a hollow there reads as a skull)
  for (const s of [1, -1]) H(E(s * 0.052, 1.703, 0.034, 0.017, 0.03, 0.026), P.head, 0.028);
  H(E(0, 1.594, 0.022, lerp(0.042, 0.039, f), 0.043, 0.058), P.head, 0.032); // jaw
  for (const s of [1, -1]) {
    const a = s > 0 ? 1 : 0;
    // mandible: angle and the line down to the chin (men square, women fine)
    H(E(s * lerp(0.034, 0.03, f), 1.586, -0.01, lerp(0.013, 0.011, f), 0.03, 0.024), P.head, lerp(0.018, 0.028, f));
    H(capsule(S(s * lerp(0.043, 0.037, f)), Y(1.566), Z(-0.012), S(s * lerp(0.019, 0.013, f)), Y(1.552), Z(0.066), S(lerp(0.011, 0.0085, f))), P.head, lerp(0.016, 0.022, f));
    // cheekbone, and the zygomatic arch running back from it towards the ear (the widest part of the face)
    H(E(s * 0.045, 1.654 + a * 0.0008, 0.044, 0.02, lerp(0.0135, 0.015, f), 0.022), P.head, 0.024);
    H(capsule(S(s * 0.05), Y(1.651), Z(0.036), S(s * 0.061), Y(1.649), Z(0.004), S(0.0075)), P.head, 0.018);
    // the malar mound: the cheek's fat over the bone, just under the eye and out from the nose (the
    // apple of the cheek, level with the cornea: the eye sits on it, not down a well)
    H(E(s * CK.x, CK.y, CK.z, 0.023, 0.021, 0.02), P.head, 0.032);
    // the cheek's fat pad, full from the cheekbone down to the jaw: lean faces are lean, not hollow
    H(E(s * (0.035 + a * 0.0006), 1.602, 0.046, 0.022, 0.029, 0.026), P.head, 0.03);
    // where the cheek meets the upper lip: a soft roll from the wing of the nose round the mouth (the
    // nasolabial fold is a change of slope, not a crease)
    H(E(s * 0.028, 1.603, 0.073, 0.013, 0.021, 0.013), P.head, 0.024);
  }
  H(E(0, 1.565, 0.026, 0.036, 0.016, 0.04), P.head, 0.028); // under the jaw (the neck stays clear of it)
  // chin: a rounded boss in front of the jaw line (squarer on men: two mental tubercles), a soft groove
  // above it under the lower lip
  H(E(0.0006, lerp(1.5515, 1.5555, f), 0.086, lerp(0.022, 0.017, f), lerp(0.0175, 0.016, f), 0.0195), P.head, lerp(0.02, 0.026, f));
  if (!f) for (const s of [1, -1]) H(E(s * 0.011, 1.548, 0.0855, 0.011, 0.0105, 0.014), P.head, 0.016);
  H(E(0, 1.5655, 0.0895, 0.019, 0.011, 0.011), P.head, 0.012); // the skin under the lower lip, down to the groove
  H(capsule(S(-0.011), Y(1.5635), Z(0.1035), S(0.011), Y(1.5635), Z(0.1035), S(0.003)), P.head, 0.01, true);
  const browZ = Z(lerp(0.086, 0.084, f));
  // brow ridge: a soft roll on men, barely there on women, highest over the inner half of each eye,
  // with the glabella between
  for (const s of [1, -1]) H(capsule(S(s * 0.004), Y(1.692), browZ, S(s * 0.047), Y(1.6935), Z(lerp(0.07, 0.069, f)), S(lerp(0.0095, 0.0068, f))), P.head, 0.022);
  H(E(0, 1.69, lerp(0.088, 0.086, f), 0.012, 0.01, 0.008), P.head, 0.018); // glabella
  // the nasion: the dip between the brow and the bridge of the nose (the brows' blends filled it in: a
  // straight Greek-statue line from forehead to tip)
  H(E(0, 1.6775, lerp(0.1095, 0.1065, f), 0.011, 0.0075, 0.0085), P.head, 0.01, true);
  // eye sockets: a shallow hollow between the brow, the nose and the cheek; the lids are built round the
  // eyeballs below (a socket carved right through them left a dark slot round a marble)
  const ec = eyeCentres(bt);
  const lid = (c: number[]) => ellipsoid(c[0], c[1], c[2] + 0.0005, EYE_R * EYE_SX + 0.0024, EYE_R + 0.0024, EYE_R + 0.0022);
  for (const s of [1, -1]) {
    const c = ec[s > 0 ? 0 : 1];
    const sock = faceBend(faceWarp(E(s * 0.032, 1.6685, 0.0905 + EYE_FWD, 0.021, 0.0135, 0.0105), pivot));
    const l = lid(c);
    T(bound((x, y, z) => smax(sock(x, y, z), 0.0018 - l(x, y, z), 0.003), c[0], c[1], c[2] + 0.02, 0.04), B.head, P.head, 0.013, R.head, { carve: true, lod: 0 });
    H(E(s * 0.032, 1.6665, 0.0905 + EYE_FWD, 0.0185, 0.0122, 0.0112), P.head, 0.015, true, true, 1);
  }
  for (const s of [1, -1]) {
    // the lids: a skin shell over the front of the eyeball, opened in an almond (EYE_GLSL paints the
    // same opening on the eyeball: lash line, lid margin)
    const c = ec[s > 0 ? 0 : 1];
    const l = lid(c);
    T(bound((x, y, z) => smax(l(x, y, z), c[2] - 0.004 - z, 0.003), c[0], c[1], c[2], EYE_R * EYE_SX + 0.004), B.head, P.head, 0.0035, R.head, { lod: 0 });
    T(bound((x, y, z) => {
      const u = ((x - c[0]) * s) / EYE_R, v = (y - c[1]) / EYE_R;
      return Math.max(lidOpening(u, v, bt.sex) * EYE_R, c[2] - z + 0.002, z - c[2] - 0.03);
    }, c[0], c[1], c[2] + 0.012, 0.034), B.head, P.head, 0.0026, R.head, { carve: true, lod: 0 });
  }
  // nose: a narrow bony bridge between the eyes, widening to the cartilage; a tip of two domes; wings
  // with a crease round them; nostrils underneath (not holes in the front of the tip)
  H(cone(0, Y(1.686), Z(0.082), S(lerp(0.0076, 0.007, f)), 0, Y(1.637 + NOSE_UP), Z(0.113), S(lerp(0.0094, 0.0086, f))), P.head, 0.014);
  for (const s of [1, -1]) H(E(s * 0.0042, 1.622 + NOSE_UP, 0.1155, lerp(0.0088, 0.0082, f), 0.0098, 0.0095), P.head, 0.007);
  for (const s of [1, -1]) {
    H(E(s * 0.0104, 1.6165 + NOSE_UP, 0.1012, 0.0062, 0.0074, 0.0092), P.head, 0.009);
    H(capsule(S(s * 0.0186), Y(1.627 + NOSE_UP), Z(0.0965), S(s * 0.0176), Y(1.611 + NOSE_UP), Z(0.0965), S(0.0011)), P.head, 0.007, true, true, N);
    H(E(s * 0.0058, 1.6118 + NOSE_UP, 0.1068, 0.0026, 0.0019, 0.004), P.head, 0.003, true, true, N); // (in the nose's underside)
  }
  // muzzle (the curve of the teeth under the lips)
  H(E(0, 1.597, 0.075, 0.034, 0.035, 0.03), P.head, 0.022);
  // upper lip: the white lip down from the nose (the philtrum between two ridges), then the vermilion:
  // a body thinning out to the corners, a tubercle in the middle under the cupid's bow
  H(E(0, 1.5915, 0.0995, 0.0255, lerp(0.0074, 0.0084, f), 0.0112), P.head, 0.008);
  H(E(0, 1.589, 0.1045, 0.0078, lerp(0.005, 0.0055, f), 0.0068), P.head, 0.006);
  for (const s of [1, -1]) {
    H(capsule(S(s * 0.0042), Y(1.609), Z(0.1015), S(s * 0.0058), Y(1.5965), Z(0.1062), S(0.002)), P.head, 0.004, false, true, N);
  }
  // lower lip: two full lobes, rounder than the upper lip and a touch behind it
  // (its top tucked in under the upper lip: no lit ledge along the mouth)
  for (const s of [1, -1]) H(E(s * 0.0075, 1.5785, 0.0962, 0.0138, lerp(0.0082, 0.009, f), 0.0122), P.head, 0.009);
  // ears: the shell set at an angle to the head, a rolled rim (helix) from above the tragus over the top
  // and down the back to the lobe, the bowl (concha) carved in front of the antihelix, a tragus
  for (const s of [1, -1]) {
    const ey = s > 0 ? 0.0015 : 0;
    // (not compressed with the face: an ear keeps its length, it only rides up with the cheek)
    const X = (lx: number, lz: number) => S(s * (0.0735 + lx + Math.max(0, -lz) * 0.14));
    H(ellipsoidR(S(s * 0.0738), Y(1.6545 + ey), Z(-0.007), S(0.0085), S(0.031), S(0.0172), s * 0.14, s * 0.13), P.head, 0.012, false, false);
    // the helix: one rolled rim along a curve (a hard union of segments: no beads at the joints)
    const pts: number[][] = [];
    for (let i = 0; i <= 24; i++) {
      const th = lerp(1.05, 4.6, i / 24);
      const lz = Math.cos(th) * 0.0165 - 0.007, ly = Math.sin(th) * (th > 3.6 ? 0.0305 : 0.0285);
      pts.push([X(0.0062, lz + 0.007), Y(1.6545 + ey + ly), Z(lz), S(lerp(0.0031, 0.0026, Math.abs(Math.sin(th))) + (i > 20 ? (i - 20) * 0.0007 : 0))]);
    }
    H(bound((x, y, z) => {
      let d = 1;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
        const t = clamp01(((x - a[0]) * bx + (y - a[1]) * by + (z - a[2]) * bz) / (bx * bx + by * by + bz * bz));
        const dx = x - a[0] - bx * t, dy = y - a[1] - by * t, dz = z - a[2] - bz * t;
        d = Math.min(d, Math.sqrt(dx * dx + dy * dy + dz * dz) - lerp(a[3], b[3], t));
      }
      return d;
    }, X(0.006, 0), Y(1.6545 + ey), Z(-0.007), S(0.04)), P.head, 0.004, false, false, N);
    H(ellipsoidR(S(s * 0.0805), Y(1.6505 + ey), Z(-0.0035), S(0.0055), S(0.0125), S(0.0085), s * 0.14, s * 0.12), P.head, 0.004, true, false, N); // concha
    H(ellipsoidR(S(s * 0.0812), Y(1.6655 + ey), Z(-0.0105), S(0.0045), S(0.0085), S(0.0055), s * 0.14, s * 0.12), P.head, 0.003, true, false, N); // upper hollows
    H(ellipsoidR(S(s * 0.0795), Y(1.6585 + ey), Z(-0.004), S(0.0055), S(0.022), S(0.0115), s * 0.14, s * 0.12), P.head, 0.004, true, false, 1);
    H(ellipsoid(S(s * 0.0772), Y(1.6495 + ey), Z(0.0085), S(0.0042), S(0.0055), S(0.0038)), P.head, 0.004, false, false, N); // tragus
  }

  // --- arms
  const chains: Chain[] = [];
  for (const s of [1, -1]) {
    const o = s > 0 ? 0 : 5;
    const [sx, sy, sz] = J(B.shL + o);
    const [ex, ey, ez] = J(B.elL + o);
    const [wx, wy, wz] = J(B.wrL + o);
    const [kx, ky] = J(B.knL + o);
    const [, fy] = J(B.fiL + o);
    const prims: Prim[] = [];
    const A = (d: SDF, bone: number, part: number, k: number, region = R.body, extra: Partial<Prim> = {}) => prims.push({ d, bone, part, k, region, b: [], ...extra });
    const r0 = lerp(0.048, 0.04, f), r1 = lerp(0.038, 0.032, f);
    A(ellipsoid(sx + s * 0.008, sy - 0.05, sz, lerp(0.049, 0.043, f), lerp(0.074, 0.066, f), lerp(0.053, 0.047, f)), B.shL + o, P.uarm, 0); // deltoid (a cap, not a ball)
    A(cone(sx, sy - 0.02, sz, r0, ex, ey, ez, r1), B.shL + o, P.uarm, 0.03);
    A(ellipsoid(sx - s * 0.003, sy - 0.16, sz + 0.018, lerp(0.04, 0.032, f), 0.085, lerp(0.042, 0.035, f)), B.shL + o, P.uarm, 0.03); // biceps
    A(ellipsoid(sx, ey - 0.005, ez - 0.006, lerp(0.037, 0.031, f), 0.035, lerp(0.037, 0.032, f)), B.elL + o, P.farm, 0.03); // elbow
    const fr0 = lerp(0.041, 0.035, f), fr1 = lerp(0.027, 0.024, f);
    const foreBody = cone(ex, ey - 0.01, ez, fr0, wx, wy + 0.025, wz, fr1);
    A(sameB((x, y, z) => foreBody(x, y, z) + 0.002 * clamp01((wy + 0.03 - y) / 0.015), foreBody), B.elL + o, P.farm, 0.03);
    A(ellipsoid(sx, ey - 0.07, ez + 0.006, lerp(0.043, 0.036, f), 0.075, lerp(0.04, 0.035, f)), B.elL + o, P.farm, 0.04); // forearm muscles
    // --- hand (own region; palm faces the body, thumb forward)
    const hsz = lerp(1, 0.92, f);
    const Hd = (d: SDF, bone: number, k: number, extra: Partial<Prim> = {}) => A(d, bone, P.hand, k, R.hand, extra);
    Hd(sameB((x, y, z) => foreBody(x, y, z) - 0.001, foreBody), B.elL + o, 0, { stub: true });
    Hd(ellipsoid(wx, wy + 0.012, wz, 0.02 * hsz, 0.03, 0.027 * hsz), B.wrL + o, 0.015); // wrist
    Hd(rbox(wx + s * 0.002, (wy + ky) / 2, wz + 0.004, 0.006 * hsz, (wy - ky) / 2 - 0.006, 0.031 * hsz, 0.011 * hsz), B.wrL + o, 0.018);
    Hd(ellipsoid(wx - s * 0.008, wy - 0.035, wz + 0.024 * hsz, 0.014 * hsz, 0.03, 0.019 * hsz), B.wrL + o, 0.012); // thenar
    // fingers: index (front, +z) .. pinky
    const fl = [0.072, 0.08, 0.076, 0.06];
    const fz = [0.026, 0.009, -0.008, -0.024];
    const frr = [0.0092, 0.0095, 0.009, 0.008];
    for (let i = 0; i < 4; i++) {
      const z0 = wz + fz[i] * hsz;
      const y0 = ky + (i === 0 || i === 3 ? 0.006 : 0);
      const L = fl[i] * hsz;
      const yMid = y0 - L * 0.48;
      Hd(capsule(kx, y0 + 0.012, z0, kx, yMid, z0, frr[i] * hsz), B.knL + o, 0.006);
      Hd(cone(kx, yMid, z0, frr[i] * hsz, kx - s * 0.002, y0 - L + 0.008, z0, frr[i] * 0.85 * hsz), B.fiL + o, 0.004);
      void fy;
    }
    // thumb
    Hd(cone(wx - s * 0.004, wy - 0.022, wz + 0.03 * hsz, 0.0125 * hsz, wx - s * 0.008, wy - 0.06, wz + 0.05 * hsz, 0.0105 * hsz), B.wrL + o, 0.01);
    Hd(cone(wx - s * 0.008, wy - 0.06, wz + 0.05 * hsz, 0.0105 * hsz, wx - s * 0.011, wy - 0.093, wz + 0.058 * hsz, 0.0088 * hsz), B.wrL + o, 0.005);
    chains.push({ rx: sx, ry: sy, angle: s * bt.armA, k: 0.036, prims, y0: sy, y1: wy, limb: true, ca: 1, sa: 0, b: [], axis: [[sy, sx, sz], [ey, ex, ez], [wy, wx, wz]] });
  }

  // --- legs
  for (const s of [1, -1]) {
    const o = s > 0 ? 0 : 4;
    const [hx, hyy, hzz] = J(B.hipL + o);
    const [kx, ky, kz] = J(B.kneeL + o);
    const [ax, ay, az] = J(B.ankL + o);
    const [, , tz] = J(B.toeL + o);
    const prims: Prim[] = [];
    const L = (d: SDF, bone: number, part: number, k: number) => prims.push({ d, bone, part, k, region: R.body, b: [] });
    L(cone(hx, hyy + 0.01, hzz, lerp(0.088, 0.092, f), kx, ky + 0.03, kz, lerp(0.055, 0.052, f)), B.hipL + o, P.thigh, 0);
    L(ellipsoid(hx + s * 0.01, 0.74, 0.03, lerp(0.07, 0.068, f), 0.15, lerp(0.06, 0.058, f)), B.hipL + o, P.thigh, 0.05); // quads
    L(ellipsoid(hx + s * 0.025, 0.86, -0.01, lerp(0.068, 0.078, f), 0.1, 0.08), B.hipL + o, P.thigh, 0.05); // outer hip
    L(ellipsoid(kx, ky, kz + 0.008, 0.05, 0.05, 0.05), B.kneeL + o, P.shin, 0.04); // knee
    L(ellipsoid(kx, ky + 0.012, kz + 0.04, 0.034, 0.04, 0.025), B.kneeL + o, P.shin, 0.02); // kneecap
    L(cone(kx, ky - 0.02, kz, lerp(0.05, 0.047, f), ax, ay + 0.04, az, lerp(0.032, 0.029, f)), B.kneeL + o, P.shin, 0.03);
    L(ellipsoid(kx + s * 0.004, 0.355, -0.033, lerp(0.05, 0.046, f), 0.11, lerp(0.05, 0.046, f)), B.kneeL + o, P.shin, 0.05); // calf
    L(ellipsoid(ax, ay + 0.01, az, 0.032, 0.03, 0.035), B.ankL + o, P.foot, 0.03); // ankle
    // shoe: heel, body, toe box, sole (front half bends at the ball of the foot)
    const fs = lerp(1, 0.9, f);
    L(ellipsoid(ax, 0.05, az - 0.03 * fs, 0.039 * fs, 0.045, 0.045 * fs), B.ankL + o, P.foot, 0.03);
    L(rbox(ax, 0.047, az + 0.062 * fs, 0.029 * fs, 0.021, 0.068 * fs, 0.017), B.ankL + o, P.foot, 0.035);
    L(ellipsoid(ax, 0.037, tz - 0.014, 0.041 * fs, 0.027, 0.06 * fs), B.toeL + o, P.foot, 0.035);
    L(rbox(ax, 0.011, az + 0.03 * fs, 0.039 * fs, 0.007, 0.078 * fs, 0.007), B.ankL + o, P.foot, 0.012);
    L(rbox(ax, 0.011, tz - 0.016, 0.041 * fs, 0.007, 0.06 * fs, 0.007), B.toeL + o, P.foot, 0.012);
    chains.push({ rx: hx, ry: hyy, angle: s * bt.legA, k: 0.05, prims, y0: hyy, y1: ay, limb: true, ca: 1, sa: 0, b: [], axis: [[hyy, hx, hzz], [ky, kx, kz], [ay, ax, az]] });
  }
  return finishSpec({ bt, torso: { rx: 0, ry: 0, angle: 0, k: 0, prims: torso, y0: 0, y1: 1, limb: false, ca: 1, sa: 0, b: [] }, chains });
}

// ---------------------------------------------------------------- field evaluation

interface Filter {
  regions: number; // bit mask of R
  stubs: boolean;
}
const ALL: Filter = { regions: 7, stubs: false };

function chainLocal(c: Chain, x: number, y: number, z: number, out: number[]): void {
  if (c.angle === 0) {
    out[0] = x; out[1] = y; out[2] = z;
    return;
  }
  const px = x - c.rx, py = y - c.ry;
  out[0] = c.ca * px - c.sa * py + c.rx;
  out[1] = c.sa * px + c.ca * py + c.ry;
  out[2] = z;
}

const BIG = 1e3;
const tmp3 = [0, 0, 0];

/** Lower bound of a volume's distance (its bounding sphere). */
function lowB(b: number[], x: number, y: number, z: number): number {
  const dx = x - b[0], dy = y - b[1], dz = z - b[2];
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - b[3];
}

const use = (p: Prim, flt: Filter) => (flt.regions & (1 << p.region)) !== 0 && !(p.stub && !flt.stubs) && (p.lod === undefined || (p.lod === 0) === flt.stubs);

function chainField(c: Chain, x: number, y: number, z: number, flt: Filter, cap: number): number {
  chainLocal(c, x, y, z, tmp3);
  const lx = tmp3[0], ly = tmp3[1], lz = tmp3[2];
  // the whole chain is too far away to matter
  if (lowB(c.b, lx, ly, lz) > cap) return BIG;
  let d = BIG;
  // Additive volumes first, then carvings. Volumes further than the blend radius can't change the result.
  for (const p of c.prims) {
    if (p.carve || !use(p, flt)) continue;
    if (d < BIG && lowB(p.b, lx, ly, lz) >= d + p.k) continue;
    d = d >= BIG ? p.d(lx, ly, lz) : smin(d, p.d(lx, ly, lz), p.k);
  }
  if (d >= BIG) return BIG;
  for (const p of c.prims) {
    if (!p.carve || !use(p, flt)) continue;
    if (lowB(p.b, lx, ly, lz) >= p.k - d) continue;
    d = smax(d, -p.d(lx, ly, lz), p.k);
  }
  return d;
}

export function field(spec: BodySpec, x: number, y: number, z: number, flt: Filter = ALL): number {
  const t = chainField(spec.torso, x, y, z, flt, BIG);
  let d = t;
  for (const c of spec.chains) {
    const cd = chainField(c, x, y, z, flt, t >= BIG ? d : Math.min(d, t + c.k));
    if (cd >= BIG) continue;
    d = Math.min(d, t >= BIG ? cd : smin(t, cd, c.k));
  }
  return d;
}

/** Bounding spheres of the prims (from their SDFs) and chains; call once per spec. */
function finishSpec(spec: BodySpec): BodySpec {
  for (const c of [spec.torso, ...spec.chains]) {
    c.ca = Math.cos(-c.angle);
    c.sa = Math.sin(-c.angle);
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const p of c.prims) {
      if (!p.d.b) throw new Error('peopleMesh: volume without bounds');
      p.b = p.d.b;
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], p.b[k] - p.b[3]);
        hi[k] = Math.max(hi[k], p.b[k] + p.b[3]);
      }
    }
    if (!c.prims.length) (lo = [0, 0, 0]), (hi = [0, 0, 0]);
    c.b = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2];
  }
  return spec;
}

// ---------------------------------------------------------------- surface nets

export interface RawMesh {
  pos: number[];
  nrm: number[];
  idx: number[];
}

/**
 * Polygonise f < 0 inside [min, max] with cell size h (surface nets: one vertex per cell that the
 * surface crosses, projected onto the surface; normals from the field gradient). Narrow band: the
 * field is only evaluated exactly near the surface (a coarse pass finds it).
 */
export function surfaceNets(f: SDF, min: number[], max: number[], h: number, normalF: SDF = f): RawMesh {
  const nx = Math.ceil((max[0] - min[0]) / h) + 1;
  const ny = Math.ceil((max[1] - min[1]) / h) + 1;
  const nz = Math.ceil((max[2] - min[2]) / h) + 1;
  const C = 4;
  const cx = Math.ceil((nx - 1) / C) + 1, cy = Math.ceil((ny - 1) / C) + 1, cz = Math.ceil((nz - 1) / C) + 1;
  const coarse = new Float32Array(cx * cy * cz);
  for (let k = 0; k < cz; k++)
    for (let j = 0; j < cy; j++)
      for (let i = 0; i < cx; i++) coarse[i + cx * (j + cy * k)] = f(min[0] + i * C * h, min[1] + j * C * h, min[2] + k * C * h);
  const band = C * h * 1.3;
  const F = new Float32Array(nx * ny * nz);
  for (let k = 0; k < nz; k++) {
    const ck = Math.min(cz - 1, Math.round(k / C));
    const z = min[2] + k * h;
    for (let j = 0; j < ny; j++) {
      const cj = Math.min(cy - 1, Math.round(j / C));
      const y = min[1] + j * h;
      for (let i = 0; i < nx; i++) {
        const ci = Math.min(cx - 1, Math.round(i / C));
        const c = coarse[ci + cx * (cj + cy * ck)];
        F[i + nx * (j + ny * k)] = Math.abs(c) > band ? c : f(min[0] + i * h, y, z);
      }
    }
  }
  const vid = new Int32Array(nx * ny * nz).fill(-1);
  const pos: number[] = [];
  const nrm: number[] = [];
  const at = (i: number, j: number, k: number) => F[i + nx * (j + ny * k)];
  const corner = [0, 0, 0, 0, 0, 0, 0, 0];
  const E = 0.0004;
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let inside = 0;
        for (let c = 0; c < 8; c++) {
          const v = at(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1));
          corner[c] = v;
          if (v < 0) inside++;
        }
        if (inside === 0 || inside === 8) continue;
        // Average of the edge crossings.
        let sx = 0, sy = 0, sz = 0, n = 0;
        for (let c = 0; c < 8; c++)
          for (const bit of [1, 2, 4]) {
            if (c & bit) continue;
            const a = corner[c], b = corner[c | bit];
            if (a < 0 === b < 0) continue;
            const t = a / (a - b);
            const ox = (c & 1) + (bit === 1 ? t : 0);
            const oy = ((c >> 1) & 1) + (bit === 2 ? t : 0);
            const oz = ((c >> 2) & 1) + (bit === 4 ? t : 0);
            sx += ox; sy += oy; sz += oz; n++;
          }
        let px = min[0] + (i + sx / n) * h, py = min[1] + (j + sy / n) * h, pz = min[2] + (k + sz / n) * h;
        // Project onto the surface (one Newton step, kept inside the cell's neighbourhood).
        {
          const d = f(px, py, pz);
          const gx = (f(px + E, py, pz) - d) / E;
          const gy = (f(px, py + E, pz) - d) / E;
          const gz = (f(px, py, pz + E) - d) / E;
          const g2 = gx * gx + gy * gy + gz * gz;
          if (g2 > 1e-8) {
            let st = d / g2;
            const step = Math.abs(st) * Math.sqrt(g2);
            if (step > h * 0.7) st *= (h * 0.7) / step;
            px -= gx * st; py -= gy * st; pz -= gz * st;
          }
        }
        const n0 = normalF(px, py, pz);
        const gx = normalF(px + E, py, pz) - n0;
        const gy = normalF(px, py + E, pz) - n0;
        const gz = normalF(px, py, pz + E) - n0;
        const gl = Math.hypot(gx, gy, gz) || 1;
        vid[i + nx * (j + ny * k)] = pos.length / 3;
        pos.push(px, py, pz);
        nrm.push(gx / gl, gy / gl, gz / gl);
      }
  const idx: number[] = [];
  const V = (i: number, j: number, k: number) => vid[i + nx * (j + ny * k)];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) [b, d] = [d, b];
    // split along the shorter diagonal
    const dac = dist2(pos, a, c), dbd = dist2(pos, b, d);
    if (dac < dbd) idx.push(a, b, c, a, c, d);
    else idx.push(a, b, d, b, c, d);
  };
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const v0 = at(i, j, k) < 0;
        if (i < nx - 1 && v0 !== at(i + 1, j, k) < 0) quad(V(i, j - 1, k - 1), V(i, j, k - 1), V(i, j, k), V(i, j - 1, k), !v0);
        if (j < ny - 1 && v0 !== at(i, j + 1, k) < 0) quad(V(i - 1, j, k - 1), V(i - 1, j, k), V(i, j, k), V(i, j, k - 1), !v0);
        if (k < nz - 1 && v0 !== at(i, j, k + 1) < 0) quad(V(i - 1, j - 1, k), V(i, j - 1, k), V(i, j, k), V(i - 1, j, k), !v0);
      }
  // Make every triangle face along the field gradient.
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2];
    const vx = pos[c * 3] - pos[a * 3], vy = pos[c * 3 + 1] - pos[a * 3 + 1], vz = pos[c * 3 + 2] - pos[a * 3 + 2];
    const nx2 = uy * vz - uz * vy, ny2 = uz * vx - ux * vz, nz2 = ux * vy - uy * vx;
    const s = nx2 * (nrm[a * 3] + nrm[b * 3] + nrm[c * 3]) + ny2 * (nrm[a * 3 + 1] + nrm[b * 3 + 1] + nrm[c * 3 + 1]) + nz2 * (nrm[a * 3 + 2] + nrm[b * 3 + 2] + nrm[c * 3 + 2]);
    if (s < 0) {
      idx[t + 1] = c;
      idx[t + 2] = b;
    }
  }
  return { pos, nrm, idx };
}

function dist2(p: number[], a: number, b: number): number {
  const dx = p[a * 3] - p[b * 3], dy = p[a * 3 + 1] - p[b * 3 + 1], dz = p[a * 3 + 2] - p[b * 3 + 2];
  return dx * dx + dy * dy + dz * dz;
}

// ---------------------------------------------------------------- skinning + attributes

interface Baked {
  pos: number[];
  nrm: number[];
  idx: number[];
  skinI: number[];
  skinW: number[];
  part: number[];
  limb: number[];
  ao: number[];
  aux: number[];
}

function newBaked(): Baked {
  return { pos: [], nrm: [], idx: [], skinI: [], skinW: [], part: [], limb: [], ao: [], aux: [] };
}

/** Neighbouring bones a vertex of `b` may also be weighted to. */
function neighbours(b: number): number[] {
  const out = [b];
  if (PARENT[b] >= 0) out.push(PARENT[b]);
  for (let i = 0; i < NBONES; i++) if (PARENT[i] === b) out.push(i);
  return out;
}
const NEIGH = Array.from({ length: NBONES }, (_, b) => neighbours(b));

/** Skin weights, part and limb coordinate for a vertex of the given filter. */
const wts = new Float32Array(NBONES);
const cand: { p: Prim; d: number; ly: number }[] = Array.from({ length: 256 }, () => ({ p: null as unknown as Prim, d: 0, ly: 0 }));
function bakeVertex(spec: BodySpec, x: number, y: number, z: number, flt: Filter, out: Baked): void {
  // Closest additive volume decides the part and the primary bone.
  let best = BIG;
  let bestP: Prim | null = null;
  let bestC: Chain = spec.torso;
  let n = 0;
  for (const c of [spec.torso, ...spec.chains]) {
    chainLocal(c, x, y, z, tmp3);
    const lx = tmp3[0], ly = tmp3[1], lz = tmp3[2];
    if (lowB(c.b, lx, ly, lz) > best + 0.1) continue;
    for (const p of c.prims) {
      if (p.carve || !use(p, flt)) continue;
      if (lowB(p.b, lx, ly, lz) > best + 0.1) continue;
      const d = p.d(lx, ly, lz);
      const e = cand[n++];
      e.p = p; e.d = d; e.ly = ly;
      if (d < best) {
        best = d;
        bestP = p;
        bestC = c;
      }
    }
  }
  const prim = bestP!;
  const allowed = NEIGH[prim.bone];
  wts.fill(0);
  const sigma = prim.region === R.hand ? 0.008 : 0.02;
  for (let i = 0; i < n; i++) {
    const { p, d, ly } = cand[i];
    if (!allowed.includes(p.bone)) continue;
    const wt = Math.exp(-Math.max(0, d - best) / sigma);
    if (p.bone2 !== undefined) {
      const s = clamp01((ly - p.y0!) / (p.y1! - p.y0!));
      const sm = s * s * (3 - 2 * s);
      wts[p.bone] = Math.max(wts[p.bone], wt * (1 - sm));
      wts[p.bone2] = Math.max(wts[p.bone2], wt * sm);
    } else wts[p.bone] = Math.max(wts[p.bone], wt);
  }
  // Top four.
  const top = [-1, -1, -1, -1];
  for (let b = 0; b < NBONES; b++) {
    if (wts[b] <= 0) continue;
    for (let k = 0; k < 4; k++) {
      if (top[k] < 0 || wts[b] > wts[top[k]]) {
        for (let m = 3; m > k; m--) top[m] = top[m - 1];
        top[k] = b;
        break;
      }
    }
  }
  let sum = 0;
  for (const b of top) if (b >= 0) sum += wts[b];
  for (const b of top) {
    out.skinI.push(b >= 0 ? b : 0);
    out.skinW.push(b >= 0 ? wts[b] / sum : 0);
  }
  out.part.push(prim.part);
  let limb = 0;
  if (bestC.limb) {
    chainLocal(bestC, x, y, z, tmp3);
    limb = (bestC.y0 - tmp3[1]) / (bestC.y0 - bestC.y1);
    // offset from the bone line (I-pose x, z), for clothes hung as tubes round the limb (peopleCloth)
    const ax = bestC.axis;
    if (ax) {
      const ly = tmp3[1];
      let i = 0;
      while (i < ax.length - 2 && ly < ax[i + 1][0]) i++;
      const a = ax[i], b = ax[i + 1];
      const u = clamp01((a[0] - ly) / (a[0] - b[0]));
      out.aux.push(tmp3[0] - lerp(a[1], b[1], u), tmp3[2] - lerp(a[2], b[2], u), 1);
    } else out.aux.push(0, 0, 0);
  } else out.aux.push(0, 0, 0);
  out.limb.push(limb);
}

/** Baked ambient occlusion from the full body field (iq's SDF AO). */
function bakeAO(spec: BodySpec, x: number, y: number, z: number, nx: number, ny: number, nz: number): number {
  let occ = 0;
  let sca = 1;
  for (let i = 1; i <= 4; i++) {
    const hh = 0.004 + 0.016 * i;
    const d = field(spec, x + nx * hh, y + ny * hh, z + nz * hh);
    occ += (hh - Math.min(hh, d)) * sca;
    sca *= 0.75;
  }
  // Floor contact for the shoes.
  const fl = Math.max(0, 1 - y / 0.06) * Math.max(0, -ny) * 0.4;
  return clamp01(1 - occ * 8 - fl) * 0.85 + 0.15;
}

function appendRaw(spec: BodySpec, raw: RawMesh, flt: Filter, out: Baked): void {
  const base = out.pos.length / 3;
  for (let v = 0; v < raw.pos.length / 3; v++) {
    const x = raw.pos[v * 3], y = raw.pos[v * 3 + 1], z = raw.pos[v * 3 + 2];
    const nx = raw.nrm[v * 3], ny = raw.nrm[v * 3 + 1], nz = raw.nrm[v * 3 + 2];
    out.pos.push(x, y, z);
    out.nrm.push(nx, ny, nz);
    bakeVertex(spec, x, y, z, flt, out);
    out.ao.push(bakeAO(spec, x, y, z, nx, ny, nz));
  }
  for (const i of raw.idx) out.idx.push(base + i);
}

/** Head grid (m), and the face / ears' finer grid inside the boxes below (bind space: min xyz, max xyz). */
export const HEAD_GRID = 0.0045;
export const HEAD_FINE_GRID = 0.0023;
export const HEAD_FINE: number[][] = [
  [-0.058, 1.535, 0.04, 0.058, 1.722, 0.15],
  [0.058, 1.612, -0.036, 0.1, 1.7, 0.022],
  [-0.1, 1.612, -0.036, -0.058, 1.7, 0.022],
];
/** Keep the triangles whose centre passes `keep` (and only the vertices they use). */
function cropRaw(raw: RawMesh, keep: (x: number, y: number, z: number) => boolean): RawMesh {
  const map = new Int32Array(raw.pos.length / 3).fill(-1);
  const pos: number[] = [], nrm: number[] = [], idx: number[] = [];
  const P = raw.pos;
  for (let t = 0; t < raw.idx.length; t += 3) {
    const a = raw.idx[t], b = raw.idx[t + 1], c = raw.idx[t + 2];
    if (!keep((P[a * 3] + P[b * 3] + P[c * 3]) / 3, (P[a * 3 + 1] + P[b * 3 + 1] + P[c * 3 + 1]) / 3, (P[a * 3 + 2] + P[b * 3 + 2] + P[c * 3 + 2]) / 3)) continue;
    for (const v of [a, b, c]) {
      if (map[v] < 0) {
        map[v] = pos.length / 3;
        pos.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
        nrm.push(raw.nrm[v * 3], raw.nrm[v * 3 + 1], raw.nrm[v * 3 + 2]);
      }
      idx.push(map[v]);
    }
  }
  return { pos, nrm, idx };
}

/** Eyeball centres (bind space) for a body. */
export function eyeCentres(bt: BodyType): number[][] {
  const hs = lerp(1, 0.955, bt.sex);
  const y = 1.585 + (1.6665 - 1.585) * hs;
  // (back with the face's bend at the eye; EYE_FWD: the cornea ~2 cm behind the nasion, level with the
  // cheek below it, not down a well)
  const z = -0.01 + (0.0775 + EYE_FWD) * hs - FACE_BEND * (0.032 * hs) ** 2;
  return [[0.032 * hs, y, z], [-0.032 * hs, y, z]];
}
export const EYE_R = 0.0122;
/** The globe is drawn this much wider than tall (the white the lids show reaches round to the corners). */
export const EYE_SX = 1.2;
/** How far the eyes (and their sockets) sit in front of where they were first sculpted (sculpt m). */
export const EYE_FWD = 0.007;

function appendEyes(bt: BodyType, segs: number, out: Baked): void {
  for (const [cx, cy, cz] of eyeCentres(bt)) {
    const g = new THREE.SphereGeometry(EYE_R, segs, Math.max(6, Math.round(segs * 0.75)));
    g.rotateX(Math.PI / 2); // poles front/back
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const base = out.pos.length / 3;
    const side = cx > 0 ? 1 : -1;
    for (let v = 0; v < p.count; v++) {
      out.pos.push(p.getX(v) * EYE_SX + cx, p.getY(v) + cy, p.getZ(v) + cz);
      const nx = n.getX(v) / EYE_SX, ny = n.getY(v), nz = n.getZ(v), nl = Math.hypot(nx, ny, nz);
      out.nrm.push(nx / nl, ny / nl, nz / nl);
      out.skinI.push(B.head, 0, 0, 0);
      out.skinW.push(1, 0, 0, 0);
      out.part.push(P.eye);
      out.limb.push(0);
      out.ao.push(1);
      // eyeball-local direction; x mirrored so +x is always towards the outer corner
      out.aux.push(((p.getX(v) * EYE_SX) / EYE_R) * side, p.getY(v) / EYE_R, p.getZ(v) / EYE_R);
    }
    const ix = g.getIndex()!;
    for (let i = 0; i < ix.count; i++) out.idx.push(base + ix.getX(i));
    g.dispose();
  }
}

/** Locks of facial hair grown on the head just built (peopleFacialHair.ts): lashes and brows, and the beard on men. */
export const FACIAL_HAIR = { beard: 0, lash: 0, brow: 0, tris: 0 };
function appendFacialHair(spec: BodySpec, out: Baked, i0: number, i1: number, sdf: SDF): void {
  const bt = spec.bt;
  const fem = bt.sex;
  const hs = lerp(1, 0.955, fem);
  const pivot = 1.585 + (EYE_Y - 1.585) * hs;
  const face: FaceFrame = {
    fem,
    sculpt: (x, y, z, o) => {
      o[0] = x / hs;
      o[1] = (faceUnwarp(y, pivot) - 1.585) / hs;
      o[2] = (z + 0.01) / hs;
    },
    sdf,
    eyes: eyeCentres(bt),
    eyeR: EYE_R,
    lidUp: (u) => lidUp(u, fem),
    lidLo,
    lidHalf: LID.half,
    lidR: [EYE_R * EYE_SX + 0.0024, EYE_R + 0.0024, EYE_R + 0.0022],
    lidDz: 0.0005,
  };
  // the head's surface (triangles of the head and neck parts just appended), as plain arrays
  const map = new Map<number, number>();
  const pos: number[] = [], nrm: number[] = [], idx: number[] = [];
  for (let t = i0; t < i1; t += 3) {
    const tri = [out.idx[t], out.idx[t + 1], out.idx[t + 2]];
    if (tri.some((v) => out.part[v] !== P.head && out.part[v] !== P.neck)) continue;
    for (const v of tri) {
      let m = map.get(v);
      if (m === undefined) {
        m = pos.length / 3;
        map.set(v, m);
        pos.push(out.pos[v * 3], out.pos[v * 3 + 1], out.pos[v * 3 + 2]);
        nrm.push(out.nrm[v * 3], out.nrm[v * 3 + 1], out.nrm[v * 3 + 2]);
      }
      idx.push(m);
    }
  }
  const fhm = newFacialHair();
  FACIAL_HAIR.lash = growLashes(face, fhm);
  FACIAL_HAIR.brow = growBrows(face, pos, nrm, idx, fhm);
  FACIAL_HAIR.beard = fem ? 0 : growBeard(face, pos, nrm, idx, fhm);
  FACIAL_HAIR.tris = fhm.idx.length / 3;
  // skinned like the skin at the root (a beard under the jaw follows the neck a little)
  const tmp = newBaked();
  const base = out.pos.length / 3;
  let lastRoot = '';
  let sk: number[] = [], sw: number[] = [];
  const nv = fhm.pos.length / 3;
  for (let v = 0; v < nv; v++) {
    const rx = fhm.root[v * 3], ry = fhm.root[v * 3 + 1], rz = fhm.root[v * 3 + 2];
    const key = rx + ',' + ry + ',' + rz;
    if (key !== lastRoot) {
      lastRoot = key;
      tmp.skinI.length = tmp.skinW.length = tmp.part.length = tmp.limb.length = tmp.aux.length = 0;
      bakeVertex(spec, rx, ry, rz, { regions: 1 << R.head, stubs: true }, tmp);
      sk = tmp.skinI.slice(0, 4);
      sw = tmp.skinW.slice(0, 4);
    }
    out.pos.push(fhm.pos[v * 3], fhm.pos[v * 3 + 1], fhm.pos[v * 3 + 2]);
    out.nrm.push(fhm.nrm[v * 3], fhm.nrm[v * 3 + 1], fhm.nrm[v * 3 + 2]);
    out.skinI.push(...sk);
    out.skinW.push(...sw);
    out.part.push(fhm.part[v]);
    out.limb.push(fhm.t[v]);
    out.ao.push(fhm.w[v]);
    out.aux.push(rx, ry, rz);
  }
  for (const i of fhm.idx) out.idx.push(base + i);
}

function toGeometry(b: Baked): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nrm, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(b.skinI, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(b.skinW, 4));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(b.part, 1));
  g.setAttribute('aLimb', new THREE.Float32BufferAttribute(b.limb, 1));
  g.setAttribute('aAO', new THREE.Float32BufferAttribute(b.ao, 1));
  g.setAttribute('aAux', new THREE.Float32BufferAttribute(b.aux, 3));
  const n = b.pos.length / 3;
  g.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(b.idx, 1) : new THREE.Uint16BufferAttribute(b.idx, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.2);
  return g;
}

export type Lod = 0 | 1 | 2;

/**
 * Body geometry. LOD 0: body 1 cm, head 3.5 mm, hands 3 mm (separate overlapping meshes);
 * LOD 1: one mesh at 1.5 cm + eyeballs; LOD 2: 3.5 cm, no eyes.
 */
export function buildBody(spec: BodySpec, lod: Lod): THREE.BufferGeometry {
  const out = newBaked();
  const bt = spec.bt;
  const lo = [-0.5, -0.02, -0.2];
  const hi = [0.5, 1.84, 0.22];
  if (lod === 0) {
    const fb: Filter = { regions: 1 << R.body, stubs: false };
    appendRaw(spec, surfaceNets((x, y, z) => Math.max(field(spec, x, y, z, fb), y - 1.62), lo, hi, 0.012, (x, y, z) => field(spec, x, y, z, fb)), fb, out);
    const fh: Filter = { regions: 1 << R.head, stubs: true };
    const clipY = 1.478;
    const fHead: SDF = (x, y, z) => field(spec, x, y, z, fh);
    const fClip: SDF = (x, y, z) => Math.max(fHead(x, y, z), clipY - y);
    // The face and the ears on a finer grid than the rest of the head (lids, lips, nostrils and the
    // ear's rim are a few millimetres across): two open meshes cut by triangle, overlapping by a few
    // millimetres where they meet (both lie on the same surface, painted the same: no seam, no cap).
    const inFine = (x: number, y: number, z: number, m: number) => HEAD_FINE.some((b) => x > b[0] - m && x < b[3] + m && y > b[1] - m && y < b[4] + m && z > b[2] - m && z < b[5] + m);
    const headI0 = out.idx.length;
    appendRaw(spec, cropRaw(surfaceNets(fClip, [-0.11, 1.46, -0.13], [0.11, 1.82, 0.15], HEAD_GRID, fHead), (x, y, z) => !inFine(x, y, z, -0.003)), fh, out);
    for (const b of HEAD_FINE) {
      const m = 0.004;
      appendRaw(spec, cropRaw(surfaceNets(fClip, [b[0] - m, b[1] - m, b[2] - m], [b[3] + m, b[4] + m, b[5] + m], HEAD_FINE_GRID, fHead), (x, y, z) => inFine(x, y, z, 0.003)), fh, out);
    }
    appendFacialHair(spec, out, headI0, out.idx.length, fHead);
    const fd: Filter = { regions: 1 << R.hand, stubs: true };
    for (const c of spec.chains.slice(0, 2)) {
      // clip the hand mesh a little above the wrist, across the forearm
      const wy = c.y1 + 0.045;
      const clip = (x: number, y: number, z: number) => {
        chainLocal(c, x, y, z, tmp3);
        return Math.max(field(spec, x, y, z, fd), tmp3[1] - wy);
      };
      // bounding box of the hand in bind space
      const ca = Math.cos(c.angle), sa = Math.sin(c.angle);
      const pts = [[c.rx - 0.07, c.y1 + 0.06], [c.rx + 0.07, c.y1 + 0.06], [c.rx - 0.07, c.y1 - 0.16], [c.rx + 0.07, c.y1 - 0.16]].map(([px, py]) => {
        const dx = px - c.rx, dy = py - c.ry;
        return [ca * dx - sa * dy + c.rx, sa * dx + ca * dy + c.ry];
      });
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      appendRaw(spec, surfaceNets(clip, [Math.min(...xs) - 0.01, Math.min(...ys) - 0.01, -0.11], [Math.max(...xs) + 0.01, Math.max(...ys) + 0.01, 0.1], 0.0035, (x, y, z) => field(spec, x, y, z, fd)), fd, out);
    }
    appendEyes(bt, 16, out);
  } else {
    const h = lod === 1 ? 0.016 : 0.035;
    appendRaw(spec, surfaceNets((x, y, z) => field(spec, x, y, z), lo, hi, h), ALL, out);
    if (lod === 1) appendEyes(bt, 10, out);
  }
  return toGeometry(out);
}

/**
 * A skirt (A-line, waist to knee) as an open, double-sided shell. Skinned to the pelvis at the top and
 * increasingly to the thigh on each side towards the hem, so it swings with the legs.
 */
/** Skirt shell: waist height and length in bind space (the body under it is always clothed). */
export const SKIRT_TOP = 1.005;
export const SKIRT_LEN = 0.46;
/** The skirt's radii at a fraction t (0 waist .. 1 hem) of its length. */
export function skirtRadii(t: number): [number, number] {
  const rx = lerp(0.142, 0.19, Math.pow(t, 0.8)) + (t < 0.35 ? Math.sin((t / 0.35) * Math.PI * 0.5) * 0.03 : 0.03);
  const rz = lerp(0.112, 0.15, Math.pow(t, 0.8)) + (t < 0.35 ? Math.sin((t / 0.35) * Math.PI * 0.5) * 0.008 : 0.008);
  return [rx, rz];
}

/** Back panel drop of the skirt (it hangs over the seat). */
export function skirtBack(t: number): number {
  return 0.025 * Math.min(1, t * 3);
}

const skirtFits = new WeakMap<BodyType, Float32Array>();
const FIT_N = 48;
/**
 * The skirt's radii fitted to a body: each ring is pushed out until it clears the hips and thighs
 * under it (sampled from the coarse body, with a margin for the detailed sculpt and the fold
 * troughs), and below its widest point it never narrows again (cloth hangs, it doesn't cling).
 */
export function skirtShape(bt: BodyType): (t: number) => [number, number] {
  let fit = skirtFits.get(bt);
  if (!fit) {
    fit = new Float32Array(FIT_N + 1).fill(1);
    const g = buildBody(bodySpec(bt), 2);
    const pos = g.getAttribute('position');
    const part = g.getAttribute('aPart');
    for (let i = 0; i < pos.count; i++) {
      const pt = Math.round(part.getX(i));
      if (pt !== P.torso && pt !== P.pelvis && pt !== P.thigh) continue;
      const y = pos.getY(i);
      for (let k = 0; k <= FIT_N; k++) {
        const t = k / FIT_N;
        if (Math.abs(y - (SKIRT_TOP - t * SKIRT_LEN)) > 0.03) continue;
        const [rx, rz] = skirtRadii(t);
        const zc = pos.getZ(i) + 0.01;
        const e = Math.hypot(pos.getX(i) / rx, zc / (zc < 0 ? rz + skirtBack(t) : rz));
        fit[k] = Math.max(fit[k], e * 1.07 / (1 - 0.035 * t));
      }
    }
    g.dispose();
    // hang straight down from the widest ring
    let wide = 0;
    for (let k = 0; k <= FIT_N; k++) {
      const [rx] = skirtRadii(k / FIT_N);
      wide = Math.max(wide, rx * fit[k]);
      fit[k] = Math.max(fit[k], wide / rx);
    }
    skirtFits.set(bt, fit);
  }
  const f = fit;
  return (t: number) => {
    const u = Math.min(FIT_N, Math.max(0, t * FIT_N));
    const k = Math.min(FIT_N - 1, Math.floor(u));
    const s = lerp(f[k], f[k + 1], u - k);
    const [rx, rz] = skirtRadii(t);
    return [rx * s, rz * s];
  };
}

export function buildSkirt(bt: BodyType, lod: Lod, length = SKIRT_LEN): THREE.BufferGeometry {
  const out = newBaked();
  const seg = lod === 0 ? 48 : 20;
  const rows = lod === 0 ? 14 : 6;
  const top = SKIRT_TOP;
  const shape = skirtShape(bt);
  for (let r = 0; r <= rows; r++) {
    const t = r / rows;
    const y = top - t * length;
    const [rx, rz] = shape(t);
    for (let s = 0; s <= seg; s++) {
      const a = (s / seg) * Math.PI * 2;
      // soft folds towards the hem
      const fold = 1 + Math.sin(a * 9) * 0.035 * t;
      const x = Math.sin(a) * rx * fold;
      const z = Math.cos(a) * rz * fold - 0.01 - (t < 0.4 ? 0 : 0) + (Math.cos(a) < 0 ? -skirtBack(t) : 0);
      out.pos.push(x, y, z);
      const nx = Math.sin(a) / rx, nz = Math.cos(a) / rz;
      const nl = Math.hypot(nx, nz, 0.25);
      out.nrm.push(nx / nl, 0.25 / nl, nz / nl);
      const side = clamp01(0.5 + x / 0.08);
      const legW = clamp01((t - 0.05) / 0.9) * 0.85;
      out.skinI.push(B.pelvis, B.hipL, B.hipR, 0);
      out.skinW.push(1 - legW, legW * side, legW * (1 - side), 0);
      out.part.push(P.skirt);
      out.limb.push(t);
      out.ao.push(lerp(0.75, 1, t));
      out.aux.push(0, 0, 0);
    }
  }
  for (let r = 0; r < rows; r++)
    for (let s = 0; s < seg; s++) {
      const a = r * (seg + 1) + s;
      const b = a + seg + 1;
      out.idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  void bt;
  return toGeometry(out);
}

// ---------------------------------------------------------------- hair, hats (rigid, head space)

/**
 * Hair line height (bind space) around the head: low at the nape, a little lower on the sides; never a
 * clean curve (a few uneven waves along it) and, on men, a touch of recession at the temples. The body
 * shader paints the same line (peopleShader HAIRLINE: the scalp under the hair, the fine hairs below it).
 */
export function hairline(x: number, z: number, female: number): number {
  const a = Math.abs(Math.atan2(x, z + 0.01)); // 0 front .. PI back
  const front = lerp(1.737, 1.742, female);
  const side = lerp(1.69, 1.675, female);
  const back = 1.605;
  const base = a < 1.3 ? lerp(front, side, smooth01((a - 0.55) / 0.75)) : lerp(side, back, smooth01((a - 1.75) / 0.9));
  const s = Math.atan2(x, z + 0.01);
  const jag = 0.0021 * Math.sin(s * 9 + 1.3) + 0.0013 * Math.sin(s * 23 + 0.4) + 0.0007 * Math.sin(s * 53 + 2.0);
  const temples = (1 - female) * 0.006 * Math.exp(-((Math.abs(x) - 0.045) ** 2) / 0.0002) * smooth01(z / 0.04);
  return base + jag + temples;
}
function smooth01(t: number): number {
  const s = clamp01(t);
  return s * s * (3 - 2 * s);
}

export type HairStyle = 'crop' | 'side' | 'curly' | 'afro' | 'long' | 'bob' | 'bun' | 'pony' | 'waves' | 'slick' | 'fringe' | 'braids' | 'rows';

function hash3(x: number, y: number, z: number): number {
  let h = Math.imul(Math.floor(x) | 0, 374761393) + Math.imul(Math.floor(y) | 0, 668265263) + Math.imul(Math.floor(z) | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x: number, y: number, z: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
  let r = 0;
  for (let c = 0; c < 8; c++) {
    const dx = c & 1, dy = (c >> 1) & 1, dz = (c >> 2) & 1;
    r += hash3(ix + dx, iy + dy, iz + dz) * (dx ? ux : 1 - ux) * (dy ? uy : 1 - uy) * (dz ? uz : 1 - uz);
  }
  return r;
}

/**
 * Hair: a thin shell over the scalp shaped per style (the volume, the dark depth of the hair) with locks
 * grown over it (peopleHair.growLocks; `locks` 0 = near, 1 = mid, -1 = none).
 */
export function buildHair(spec: BodySpec, style: HairStyle, detail = 0.004, locks: -1 | 0 | 1 = -1): THREE.BufferGeometry {
  const fem = spec.bt.sex;
  const fh: Filter = { regions: 1 << R.head, stubs: false };
  const head = (x: number, y: number, z: number) => field(spec, x, y, z, fh);
  // (thinner than the hair: the locks lie over it)
  const thick0 = { crop: 0.007, side: 0.011, curly: 0.02, afro: 0.05, long: 0.012, bob: 0.014, bun: 0.009, pony: 0.009, waves: 0.016, slick: 0.01, fringe: 0.006, braids: 0.01, rows: 0.0055 }[style];
  const thick = LOCKS[style] && locks >= 0 ? Math.max(0.0035, thick0 - (style === 'afro' ? 0.006 : style === 'curly' ? 0.006 : 0.0025)) : thick0;
  // the hair volume and the cut (below the hair line, the face...); f = both together
  let lastCut = 0;
  let lastD = 0;
  const f = (x: number, y: number, z: number): number => {
    const hl = hairline(x, z, fem);
    // taper to nothing at the hair line
    const above = y - hl;
    // (a long taper: a short one left a ledge over the forehead, the bowl-cut look)
    let t = thick * smooth01((above + 0.004) / 0.055);
    // short back and sides: a crop (and the top-heavy cuts) fade to a few millimetres over the ears and
    // the nape, so the head isn't a helmet of even thickness
    if (style === 'crop' || style === 'side' || style === 'slick' || style === 'curly') {
      const top = smooth01((y - 1.715 + Math.max(0, -z - 0.04) * 0.25) / 0.035);
      t *= lerp(style === 'curly' ? 0.45 : 0.3, 1, top);
    }
    let d = head(x, y, z) - t - 0.0015;
    const rise = locks >= 0 ? 0.025 * (1 - smooth01((above - 0.002) / 0.03)) : 0;
    if (style === 'side') {
      // the parting: a shallow groove on one side of the top, from the hair line back to the crown
      const px = x - 0.028 - Math.max(0, -z) * 0.05;
      d += 0.0022 * Math.exp(-(px * px) / 0.000012) * smooth01((y - 1.74) / 0.02) * smooth01((z + 0.07) / 0.04);
    }
    if (style === 'side') {
      // volume on top, swept to one side
      // (it rises from the hair line instead of overhanging it: the overhang was a dark wall over the forehead)
      d = smin(d, ellipsoid(0.012, 1.765, 0.02, 0.07, 0.03, 0.075)(x, y, z) + rise, 0.04);
    }
    if (style === 'slick') {
      // combed straight back: volume over the top, flat at the sides
      d = smin(d, ellipsoid(0, 1.77, -0.01, 0.068, 0.028, 0.09)(x, y, z) + rise, 0.035);
      d += Math.abs(Math.sin(x * 260)) * 0.0012;
    }
    if (style === 'rows') {
      // cornrows: ridges running from the hair line to the nape
      const a = Math.atan2(x, y - 1.62);
      d -= (Math.pow(Math.abs(Math.cos(a * 13)), 3) - 0.5) * 0.004;
    }
    // curls as lumps the size of a curl (~1-1.5 cm), with only a little finer break-up: a fine noise
    // read as a sponge
    // (with locks: the coils and tufts break the surface up; the shell keeps a clean overall shape)
    const lk = locks >= 0 ? 0.35 : 1;
    if (style === 'curly' || style === 'afro' || style === 'waves') {
      const a = (style === 'afro' ? 0.011 : style === 'curly' ? 0.008 : 0.005) * lk;
      d += (vnoise(x * 85, y * 85, z * 85) - 0.5) * a + (vnoise(x * 210 + 7, y * 210, z * 210) - 0.5) * a * 0.25 * lk;
    }
    if (style === 'afro') d = smin(d, ellipsoid(0, 1.72, -0.02, 0.12, 0.11, 0.125)(x, y, z) + (vnoise(x * 70, y * 70, z * 70) - 0.5) * 0.014 * (locks >= 0 ? 0.45 : 1), 0.03);
    // cut away below the hairline (the face, ears and neck)
    let cut = hl - y;
    if (style === 'fringe') {
      // thinning on top: only a horseshoe round the sides and the back is left
      const crownY = 1.712 + Math.max(0, -z - 0.02) * 0.6 - Math.max(0, -z - 0.08) * 1.2;
      cut = Math.max(cut, y - crownY - (vnoise(x * 70, y * 70, z * 70) - 0.5) * 0.012);
    }
    if (style === 'long' || style === 'bob' || style === 'waves' || style === 'braids') {
      // a curtain falling behind the ears to the shoulders / jaw
      const bottom = style === 'long' ? 1.43 : style === 'braids' ? 1.38 : style === 'waves' ? 1.47 : 1.56;
      const yy = Math.min(Math.max(y, bottom + 0.02), 1.68);
      const flare = (1.68 - yy) * (style === 'bob' ? 0.12 : 0.2);
      let curtain = ellipsoid(0, 1.68, -0.018, 0.088 + flare, 0.1, 0.104 + flare * 0.6)(x, 1.68, z) - (style === 'waves' ? (vnoise(x * 90, y * 50, z * 90) - 0.5) * 0.02 : 0);
      // box braids: the curtain is a row of ropes, each a twist of three strands
      if (style === 'braids') curtain += Math.pow(Math.abs(Math.sin(Math.atan2(x, z + 0.018) * 15 + Math.sin(y * 260) * 0.35)), 0.7) * 0.007 - 0.002;
      const shape = smax(curtain, Math.max(bottom - y, y - 1.7), 0.01);
      // keep the face and the front of the neck clear
      const face = z - lerp(0.02, -0.005, smooth01((1.66 - y) / 0.08)) - Math.abs(x) * 0.25;
      const hang = smax(shape, face, 0.012);
      d = smin(d, hang, 0.02);
      cut = smin(cut, hang, 0.01);
      cut = Math.max(cut, -0.5);
    }
    if (style === 'bun') d = smin(d, ellipsoid(0, 1.765, -0.105, 0.038, 0.034, 0.034)(x, y, z), 0.02);
    if (style === 'pony') {
      d = smin(d, ellipsoid(0, 1.715, -0.108, 0.022, 0.02, 0.02)(x, y, z), 0.015);
      d = smin(d, cone(0, 1.71, -0.115, 0.022, 0, 1.55, -0.13, 0.012)(x, y, z) + (vnoise(x * 120, y * 40, z * 120) - 0.5) * 0.006, 0.02);
      cut = Math.min(cut, cone(0, 1.73, -0.11, 0.03, 0, 1.53, -0.13, 0.02)(x, y, z));
    }
    lastCut = cut;
    lastD = d;
    return smax(d, cut, 0.0025);
  };
  // (a long curtain's shell is under its locks: a coarser grid will do)
  const h = locks === 0 && (style === 'long' || style === 'waves' || style === 'braids') ? Math.max(detail, 0.006) : detail;
  const raw = surfaceNets(f, [-0.18, 1.38, -0.2], [0.18, 1.9, 0.16], h);
  const out = newStrandMesh();
  const curtain = style === 'long' || style === 'bob' || style === 'waves' || style === 'braids';
  const nv = raw.pos.length / 3;
  const scalpD = new Float32Array(nv);
  const p3 = [0, 0, 0], n3 = [0, 0, 0], t3 = [0, 0, 0];
  for (let v = 0; v < nv; v++) {
    const x = raw.pos[v * 3], y = raw.pos[v * 3 + 1], z = raw.pos[v * 3 + 2];
    f(x, y, z);
    const hd = head(x, y, z);
    scalpD[v] = hd;
    // how far inside the cut each vertex is: the shader thins the hair out over the last ~1.5 cm, strand
    // by strand, so the hair line is soft instead of the hard edge of a cap
    // (only the hair line on the scalp: the inside of a curtain of hair along the face stays whole)
    // (a curtain of hair meets the scalp along the temples: only the forehead edge thins out there)
    out.edge.push(hd < thick + 0.006 && y > hairline(x, z, fem) - 0.02 && (!curtain || z > 0.03) ? -lastCut : 1);
    // darker near the scalp and underneath (not at the hair line: that left a dark rim along the edge)
    const depth = clamp01(Math.max(hd / Math.max(0.004, thick), 1 - smooth01(-lastCut / 0.01)));
    p3[0] = x; p3[1] = y; p3[2] = z;
    n3[0] = raw.nrm[v * 3]; n3[1] = raw.nrm[v * 3 + 1]; n3[2] = raw.nrm[v * 3 + 2];
    if (locks >= 0 && lastCut - lastD > 0.001 && hd > -0.002 && hd < thick + 0.004) {
      // the edge of the hair at the hair line (the cut, facing down): lit as the hair rising off the
      // scalp under it, not as a dark ledge
      const e = 0.0006;
      const gx = head(x + e, y, z) - head(x - e, y, z), gy = head(x, y + e, z) - head(x, y - e, z), gz = head(x, y, z + e) - head(x, y, z - e);
      const gl = Math.hypot(gx, gy, gz) || 1;
      const k = 1 - smooth01((hd - 0.0005) / (thick + 0.003));
      n3[0] = lerp(n3[0], gx / gl, k); n3[1] = lerp(n3[1], gy / gl, k); n3[2] = lerp(n3[2], gz / gl, k);
      const nl = Math.hypot(n3[0], n3[1], n3[2]) || 1;
      n3[0] /= nl; n3[1] /= nl; n3[2] /= nl;
    }
    out.ao.push(lerp(0.55, 1, depth) * (n3[1] < -0.3 ? 0.8 : 1));
    shellFlow(style, p3, n3, t3);
    out.pos.push(x, y, z);
    out.nrm.push(n3[0], n3[1], n3[2]);
    out.tan.push(t3[0], t3[1], t3[2]);
    out.lock.push(LOCKS[style]?.gloss ?? 0.6, -1, 0, 0);
  }
  // the cut through the head is never seen: leave it out
  for (let i = 0; i < raw.idx.length; i += 3) {
    const a = raw.idx[i], b = raw.idx[i + 1], c = raw.idx[i + 2];
    if (scalpD[a] < -0.003 && scalpD[b] < -0.003 && scalpD[c] < -0.003) continue;
    out.idx.push(a, b, c);
  }
  if (locks >= 0) {
    // (on a cut face the cut is the surface and the hair volume lies well inside it)
    const vol: HairVolume = { env: f, cut: () => lastCut - lastD - 0.001, scalp: head };
    growLocks(style, vol, raw.pos, raw.nrm, locks as 0 | 1, out);
  }
  const g = new THREE.BufferGeometry();
  // (directions in bytes: the locks multiplied the vertices ~4x)
  const i8 = (a: number[]) => Int8Array.from(a, (v) => Math.round(Math.max(-1, Math.min(1, v)) * 127));
  g.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
  g.setAttribute('normal', new THREE.Int8BufferAttribute(i8(out.nrm), 3, true));
  g.setAttribute('aHairT', new THREE.Int8BufferAttribute(i8(out.tan), 3, true));
  g.setAttribute('aLock', new THREE.Float32BufferAttribute(out.lock, 4));
  g.setAttribute('aAO', new THREE.Float32BufferAttribute(out.ao, 1));
  g.setAttribute('aEdge', new THREE.Float32BufferAttribute(out.edge, 1));
  g.setIndex(out.idx);
  return g;
}

export type HatKind = 'police' | 'beanie' | 'helmet' | 'cap';
/** Head gear built like hats (peopleGear). */
export type HeadGear = HatKind | 'hood' | 'hardhat' | 'phones';

/** Hats, in bind head space (sized over the male head). */
export function buildHat(kind: HeadGear): THREE.BufferGeometry {
  const yTop = 1.79;
  let f: SDF;
  if (kind === 'police') {
    const crown = (x: number, y: number, z: number) => {
      const r = 0.104 + (y - 1.72) * 0.18;
      const e = Math.hypot(x / 1.0, (z + 0.01) / 1.12) - r;
      return smax(e, Math.max(1.735 - y, y - (yTop + 0.015)), 0.006);
    };
    const band = (x: number, y: number, z: number) => smax(Math.hypot(x, (z + 0.01) / 1.1) - 0.1, Math.abs(y - 1.75) - 0.018, 0.003);
    const visor = rbox(0, 1.738, 0.115, 0.075, 0.003, 0.04, 0.003, 0.35);
    f = (x, y, z) => {
      const shell = smax(Math.min(crown(x, y, z), band(x, y, z)), -(Math.hypot(x, (z + 0.01) / 1.1) - 0.088 + Math.max(0, 1.76 - y)), 0.002);
      return Math.min(shell, smax(visor(x, y, z), -(Math.hypot(x, (z + 0.01) / 1.1) - 0.095), 0.002));
    };
  } else if (kind === 'beanie') {
    const dome = ellipsoid(0, 1.705, -0.012, 0.087, 0.105, 0.108);
    const inner = ellipsoid(0, 1.705, -0.012, 0.079, 0.097, 0.1);
    f = (x, y, z) => smax(smax(dome(x, y, z), -inner(x, y, z), 0.003), 1.672 - y + (z > 0 ? 0 : -0.012 * Math.min(1, -z * 12)), 0.004);
  } else if (kind === 'helmet') {
    const dome = ellipsoid(0, 1.71, -0.015, 0.1, 0.112, 0.122);
    const inner = ellipsoid(0, 1.71, -0.015, 0.088, 0.1, 0.11);
    f = (x, y, z) => smax(smax(dome(x, y, z), -inner(x, y, z), 0.004), 1.665 - y + (z > 0.03 ? (z - 0.03) * 0.9 : 0), 0.006);
  } else if (kind === 'hood') {
    // a hood up: a soft shell round the head, open at the face, falling to the shoulders behind
    const outer = ellipsoid(0, 1.69, -0.03, 0.112, 0.128, 0.138);
    const inner = ellipsoid(0, 1.69, -0.03, 0.098, 0.114, 0.124);
    const drape = cone(0, 1.62, -0.055, 0.1, 0, 1.44, -0.085, 0.15);
    const drapeIn = cone(0, 1.62, -0.055, 0.087, 0, 1.43, -0.085, 0.138);
    f = (x, y, z) => {
      let d = smin(outer(x, y, z), drape(x, y, z), 0.04);
      d = smax(d, -smin(inner(x, y, z), drapeIn(x, y, z), 0.04), 0.004);
      // the face opening, with a rolled edge
      const open = Math.max(-z + 0.005, Math.hypot(x / 0.079, (y - 1.628) / 0.112) - 1) * 0.08;
      d = smax(d, -open, 0.008);
      d = smax(d, 1.42 - y, 0.01);
      d -= vnoise(x * 60, y * 60, z * 60) * 0.004;
      return d;
    };
  } else if (kind === 'hardhat') {
    const dome = ellipsoid(0, 1.725, -0.012, 0.108, 0.092, 0.128);
    const inner = ellipsoid(0, 1.725, -0.012, 0.098, 0.082, 0.118);
    const brim = ellipsoid(0, 1.728, 0.004, 0.132, 0.0055, 0.158);
    const ridge = rbox(0, 1.81, -0.01, 0.012, 0.012, 0.1, 0.008);
    f = (x, y, z) => {
      const shell = smax(Math.min(dome(x, y, z), ridge(x, y, z)), -inner(x, y, z), 0.002);
      return smax(Math.min(smax(shell, 1.726 - y, 0.002), brim(x, y, z)), -(inner(x, y, z) + 0.004), 0.002);
    };
  } else if (kind === 'phones') {
    // over-ear headphones: a band over the crown and two cups
    f = (x, y, z) => {
      const r = (Math.hypot(x / 0.097, (y - 1.66) / 0.132) - 1) * 0.1;
      let band = Math.hypot(r, (z + 0.008) * 0.6) - 0.0065;
      band = smax(band, 1.665 - y, 0.004);
      let d = band;
      for (const s of [1, -1]) {
        d = smin(d, ellipsoid(s * 0.089, 1.652, -0.006, 0.017, 0.038, 0.033)(x, y, z), 0.008);
        d = Math.min(d, ellipsoid(s * 0.079, 1.652, -0.006, 0.009, 0.032, 0.028)(x, y, z));
      }
      return d;
    };
  } else {
    const dome = ellipsoid(0, 1.715, -0.012, 0.088, 0.088, 0.104);
    const inner = ellipsoid(0, 1.715, -0.012, 0.08, 0.08, 0.096);
    const peak = rbox(0, 1.728, 0.118, 0.072, 0.0035, 0.05, 0.003, 0.12);
    f = (x, y, z) => Math.min(smax(smax(dome(x, y, z), -inner(x, y, z), 0.003), 1.722 - y, 0.003), smax(peak(x, y, z), -inner(x, y, z), 0.002));
  }
  const raw = kind === 'hood' ? surfaceNets(f, [-0.19, 1.4, -0.25], [0.19, 1.85, 0.14], 0.0055) : surfaceNets(f, [-0.15, 1.58, -0.18], [0.15, 1.85, 0.2], 0.004);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(raw.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(raw.nrm, 3));
  g.setIndex(raw.idx);
  return g;
}

// ---------------------------------------------------------------- worker messages

export type PeopleJob = { kind: 'body'; sex: 0 | 1; lod: Lod } | { kind: 'hair'; sex: 0 | 1; style: HairStyle; detail: number; slot: 0 | 1 };
export interface PackedGeometry {
  attrs: Record<string, { array: Float32Array | Uint16Array | Int8Array; itemSize: number; normalized?: boolean }>;
  index: Uint16Array | Uint32Array;
}
export function unpack(p: PackedGeometry): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(p.attrs)) g.setAttribute(name, new THREE.BufferAttribute(a.array, a.itemSize, a.normalized ?? false));
  g.setIndex(new THREE.BufferAttribute(p.index, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.2);
  return g;
}
