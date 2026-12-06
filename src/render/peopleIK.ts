/**
 * Ultra people: two-bone limb IK in 3D (pure maths, no Three.js).
 *
 * A hip (or shoulder) at H, a target for the ankle (wrist) at T, segment lengths a and b, and a pole
 * the knee points towards. The solution is a pure hinge: both bones share the hinge axis X (the
 * normal of the hip-knee-ankle plane), each bone's local -Y runs along it, Z = X x Y. Out of reach,
 * the limb straightens towards the target (the caller lowers the pelvis so that never happens for
 * a planted foot).
 *
 * Matrices are 3x3, column-major (columns X, Y, Z), the same layout as THREE.Matrix3.elements.
 */

/** sqrt(a² + b² + c²). */
function len3(a: number, b: number, c: number): number {
  return Math.sqrt(a * a + b * b + c * c);
}

export interface LimbSolution {
  /** Knee / elbow position. */
  knee: Float64Array;
  /** World rotation of the upper and lower bone (column-major 3x3). */
  upper: Float64Array;
  lower: Float64Array;
  /** Flexion at the middle joint (0 = straight), radians. */
  flex: number;
  /** How far the target was out of reach (0 when reachable). */
  short: number;
}

export function newLimb(): LimbSolution {
  return { knee: new Float64Array(3), upper: new Float64Array(9), lower: new Float64Array(9), flex: 0, short: 0 };
}

const t = new Float64Array(3);
const p = new Float64Array(3);
const y = new Float64Array(3);
const x = new Float64Array(3);
const z = new Float64Array(3);
const f0 = new Float64Array(9);
const fd = new Float64Array(9);
const uu = new Float64Array(3);
const nu = new Float64Array(3);
const ww = new Float64Array(3);
const nw = new Float64Array(3);
const zz = new Float64Array(3);
const ax0 = new Float64Array([1, 0, 0]);
const az0 = new Float64Array([0, 0, 1]);

function norm(v: Float64Array): number {
  const l = len3(v[0], v[1], v[2]);
  if (l > 1e-12) {
    v[0] /= l;
    v[1] /= l;
    v[2] /= l;
  }
  return l;
}
function cross(a: ArrayLike<number>, b: ArrayLike<number>, o: Float64Array): Float64Array {
  const x0 = a[1] * b[2] - a[2] * b[1], y0 = a[2] * b[0] - a[0] * b[2], z0 = a[0] * b[1] - a[1] * b[0];
  o[0] = x0;
  o[1] = y0;
  o[2] = z0;
  return o;
}

/** Frame with -Y along `dir` and Z towards `hint` (orthogonalised), columns X, Y, Z into `o`. */
export function frameFrom(dir: ArrayLike<number>, hint: ArrayLike<number>, o: Float64Array): Float64Array {
  y[0] = -dir[0];
  y[1] = -dir[1];
  y[2] = -dir[2];
  norm(y);
  // X = Y x hint  (then Z = X x Y points along hint's part perpendicular to Y)
  cross(y, hint, x);
  if (norm(x) < 1e-6) {
    // hint along the bone: any perpendicular will do
    cross(y, Math.abs(y[0]) < 0.9 ? ax0 : az0, x);
    norm(x);
  }
  cross(x, y, z);
  o[0] = x[0]; o[1] = x[1]; o[2] = x[2];
  o[3] = y[0]; o[4] = y[1]; o[5] = y[2];
  o[6] = z[0]; o[7] = z[1]; o[8] = z[2];
  return o;
}

/** o = a * b^T (3x3, column-major). */
function mulT(a: Float64Array, b: Float64Array, o: Float64Array): void {
  for (let c = 0; c < 3; c++)
    for (let r = 0; r < 3; r++) {
      let s = 0;
      for (let k = 0; k < 3; k++) s += a[k * 3 + r] * b[k * 3 + c];
      o[c * 3 + r] = s;
    }
}

const REST_HINT = [0, 0, 1];

/**
 * Solve a limb. `restUp` / `restLo` are the bones' directions in the rest pose (unit vectors in the
 * same frame as the result, e.g. [0,-1,0] for a limb hanging straight down); the result rotates the
 * rest pose so the joint lands where it should.
 */
export function solveLimb(H: ArrayLike<number>, T: ArrayLike<number>, pole: ArrayLike<number>, a: number, b: number, restUp: ArrayLike<number>, restLo: ArrayLike<number>, out: LimbSolution): LimbSolution {
  t[0] = T[0] - H[0];
  t[1] = T[1] - H[1];
  t[2] = T[2] - H[2];
  let d = norm(t);
  if (d < 1e-6) {
    t[0] = 0; t[1] = -1; t[2] = 0;
  }
  const lo = Math.abs(a - b) + 1e-4, hi = a + b - 1e-5;
  out.short = Math.max(0, d - hi);
  d = Math.min(hi, Math.max(lo, d));
  // pole direction, perpendicular to the hip-target line
  const pd = pole[0] * t[0] + pole[1] * t[1] + pole[2] * t[2];
  p[0] = pole[0] - t[0] * pd;
  p[1] = pole[1] - t[1] * pd;
  p[2] = pole[2] - t[2] * pd;
  if (norm(p) < 1e-6) {
    cross(t, ax0, p);
    norm(p);
  }
  const cosA = Math.min(1, Math.max(-1, (a * a + d * d - b * b) / (2 * a * d)));
  const sinA = Math.sqrt(1 - cosA * cosA);
  const K = out.knee;
  K[0] = H[0] + a * (cosA * t[0] + sinA * p[0]);
  K[1] = H[1] + a * (cosA * t[1] + sinA * p[1]);
  K[2] = H[2] + a * (cosA * t[2] + sinA * p[2]);
  const cosB = Math.min(1, Math.max(-1, (a * a + b * b - d * d) / (2 * a * b)));
  out.flex = Math.PI - Math.acos(cosB);
  // both bones: Z towards the pole (the knee's front), X the common hinge axis
  const ux = (K[0] - H[0]) / a, uy = (K[1] - H[1]) / a, uz = (K[2] - H[2]) / a;
  const ex = H[0] + t[0] * d, ey = H[1] + t[1] * d, ez = H[2] + t[2] * d;
  const wx = (ex - K[0]) / b, wy = (ey - K[1]) / b, wz = (ez - K[2]) / b;
  uu[0] = ux; uu[1] = uy; uu[2] = uz;
  nu[0] = -ux; nu[1] = -uy; nu[2] = -uz;
  ww[0] = wx; ww[1] = wy; ww[2] = wz;
  nw[0] = -wx; nw[1] = -wy; nw[2] = -wz;
  // hinge axis from the bend; a straight limb uses the pole (X = Y x pole, Y = -u)
  cross(uu, ww, x);
  if (norm(x) <= 1e-4) {
    cross(nu, p, x);
    norm(x);
  }
  const hx = x[0], hy = x[1], hz = x[2];
  // Z = X x Y for each bone (frameFrom rebuilds X from it)
  x[0] = hx; x[1] = hy; x[2] = hz;
  cross(x, nu, zz);
  frameFrom(uu, zz, fd);
  frameFrom(restUp, REST_HINT, f0);
  mulT(fd, f0, out.upper);
  x[0] = hx; x[1] = hy; x[2] = hz;
  cross(x, nw, zz);
  frameFrom(ww, zz, fd);
  frameFrom(restLo, REST_HINT, f0);
  mulT(fd, f0, out.lower);
  return out;
}

/** Apply a column-major 3x3 to a vector. */
export function apply3(m: ArrayLike<number>, v: ArrayLike<number>, o: Float64Array): Float64Array {
  const x0 = m[0] * v[0] + m[3] * v[1] + m[6] * v[2];
  const y0 = m[1] * v[0] + m[4] * v[1] + m[7] * v[2];
  const z0 = m[2] * v[0] + m[5] * v[1] + m[8] * v[2];
  o[0] = x0;
  o[1] = y0;
  o[2] = z0;
  return o;
}
