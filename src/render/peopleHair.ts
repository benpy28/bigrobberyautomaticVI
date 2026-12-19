/**
 * Ultra / desktop High people: hair locks (pure geometry, no three.js; built in the people worker).
 *
 * The hair is a thin inner shell (peopleMesh.buildHair: the volume, painted dark like the depth of the
 * hair) with locks laid over it: tapered ribbons grown from seed points on the shell along a flow field
 * per style (from the crown whorl, off a parting, combed back, pulled to a bun / ponytail, hanging under
 * gravity, coiled for curls, standing out of an afro). Each lock starts under the shell surface (its
 * root hidden: the next lock's root is covered by the one before, so it layers like shingles), rises
 * onto it, tapers to a point and lifts / separates towards the tip, so the outline breaks into clumps
 * and strands instead of the smooth edge of a helmet.
 *
 * A lock is a ribbon of two vertices per ring. The vertex shader (peopleShader makeHairMaterial) turns
 * each ring to face the camera round the lock's centre line (baked across it, cross(aHairT, normal) x the
 * half-width in `aLock.w`, so
 * the shadow pass, which doesn't run that code, sees a flat ribbon lying on the hair), so a lock always
 * shows its width: at the silhouette it stands up out of the hair instead of vanishing edge on. Opaque,
 * no alpha: MSAA (and Ultra's TAA) soften the thin tips, nothing to sort, no discard to shimmer.
 *
 * Per vertex: `aHairT` the strand direction (anisotropic highlight), `aLock` = (u across the lock -1 / 1,
 * t along it 0..1, the lock's seed + the style's shine x7, half-width; t < 0 marks the shell), `aAO`,
 * `aEdge` (1: no hair-line thinning).
 */
import type { HairStyle } from './peopleMesh';

type Fn = (x: number, y: number, z: number) => number;

export interface HairVolume {
  /** The hair volume (< 0 inside: the shell), after the cut. */
  env: Fn;
  /** After env(): > 0 where the surface there is a cut face (the hair line, the face...), not the hair's own surface. */
  cut: () => number;
  /** The scalp (head) SDF. */
  scalp: Fn;
}

export interface StrandMesh {
  pos: number[];
  nrm: number[];
  tan: number[];
  /** u across (-1 / 1), t along, seed + shine x7, half-width (m); the shell: shine, -1, 0, 0 */
  lock: number[];
  ao: number[];
  edge: number[];
  idx: number[];
}

export function newStrandMesh(): StrandMesh {
  return { pos: [], nrm: [], tan: [], lock: [], ao: [], edge: [], idx: [] };
}

type Flow = 'crown' | 'part' | 'centre' | 'back' | 'bun' | 'pony' | 'out' | 'rows' | 'horseshoe';
export interface LockStyle {
  flow: Flow;
  /** Seed spacing on the shell (m). */
  spacing: number;
  /** Lock length on top (m). */
  len: number;
  /** Root width (m). */
  width: number;
  /** Segment length (m). */
  seg: number;
  /** Root depth under the shell surface (m). */
  depth: number;
  /** Tip lift off the shell (m) and sideways separation (m). */
  lift: number;
  sep: number;
  /** Length factor over the ears and the nape (short back and sides). */
  sides: number;
  /** Helix radius and pitch (curls, braid twist). */
  curl?: [number, number];
  /** In-plane wave amplitude and wavelength. */
  wave?: [number, number];
  /** Below this height a lock hangs free (curtains, the ponytail), its tip up to `extra` lower. */
  hang?: number;
  extra?: number;
  /** Free-hanging ends curl in under (a bob). */
  tuck?: number;
  /** How strongly the flow turns down below the crown. */
  grav: number;
  /** Shine, 0 (matte: tight curls) .. 1 (slicked). */
  gloss: number;
}

/** Per style; null = no locks (the shell alone). */
export const LOCKS: Record<HairStyle, LockStyle | null> = {
  crop: { flow: 'crown', spacing: 0.0062, len: 0.026, width: 0.0055, seg: 0.0045, depth: 0.0018, lift: 0.0016, sep: 0.0016, sides: 0.42, grav: 1.2, gloss: 0.55 },
  side: { flow: 'part', spacing: 0.0062, len: 0.052, width: 0.0062, seg: 0.0055, depth: 0.002, lift: 0.0018, sep: 0.002, sides: 0.4, grav: 1.4, gloss: 0.6 },
  slick: { flow: 'back', spacing: 0.006, len: 0.075, width: 0.006, seg: 0.007, depth: 0.0016, lift: 0.0006, sep: 0.0008, sides: 0.55, grav: 1.0, gloss: 0.85 },
  fringe: { flow: 'horseshoe', spacing: 0.0058, len: 0.022, width: 0.005, seg: 0.0045, depth: 0.0014, lift: 0.0012, sep: 0.0014, sides: 0.8, grav: 1.6, gloss: 0.4 },
  curly: { flow: 'crown', spacing: 0.0068, len: 0.032, width: 0.0055, seg: 0.0024, depth: 0.0025, lift: 0.004, sep: 0.0015, sides: 0.55, curl: [0.003, 0.011], grav: 0.6, gloss: 0.3 },
  afro: { flow: 'out', spacing: 0.0072, len: 0.017, width: 0.0038, seg: 0.0019, depth: 0.0065, lift: 0, sep: 0.001, sides: 1, curl: [0.0024, 0.0068], grav: 0, gloss: 0.12 },
  long: { flow: 'centre', spacing: 0.0085, len: 0.32, width: 0.0085, seg: 0.0095, depth: 0.0024, lift: 0.0022, sep: 0.003, sides: 1, hang: 1.455, extra: 0.035, grav: 2.5, gloss: 0.7 },
  bob: { flow: 'centre', spacing: 0.0072, len: 0.17, width: 0.0075, seg: 0.0075, depth: 0.0022, lift: 0.0016, sep: 0.0022, sides: 1, hang: 1.585, extra: 0.016, tuck: 0.9, grav: 2.5, gloss: 0.7 },
  waves: { flow: 'centre', spacing: 0.0085, len: 0.26, width: 0.0078, seg: 0.0085, depth: 0.0024, lift: 0.0025, sep: 0.003, sides: 1, wave: [0.0045, 0.055], hang: 1.495, extra: 0.03, grav: 2.5, gloss: 0.5 },
  braids: { flow: 'centre', spacing: 0.009, len: 0.34, width: 0.006, seg: 0.01, depth: 0.0016, lift: 0.0008, sep: 0.001, sides: 1, curl: [0.0016, 0.03], hang: 1.405, extra: 0.03, grav: 2.5, gloss: 0.35 },
  bun: { flow: 'bun', spacing: 0.0068, len: 0.09, width: 0.0062, seg: 0.008, depth: 0.0016, lift: 0.0005, sep: 0.0008, sides: 1, grav: 0, gloss: 0.65 },
  pony: { flow: 'pony', spacing: 0.0068, len: 0.2, width: 0.0062, seg: 0.0095, depth: 0.0016, lift: 0.0008, sep: 0.0015, sides: 1, hang: 1.575, extra: 0.03, grav: 0, gloss: 0.65 },
  rows: { flow: 'rows', spacing: 0.0055, len: 0.05, width: 0.0046, seg: 0.004, depth: 0.0006, lift: 0, sep: 0, sides: 1, curl: [0.0011, 0.008], grav: 0, gloss: 0.35 },
};

/**
 * Under a hat the locks it covers are left out (they would poke through it): the instance colour's red
 * carries a cover code (r + 2 * code). 0 none, 1 a cap / police cap / hard hat (locks above `COVER_LINE[1]`),
 * 2 a beanie / helmet (above `COVER_LINE[2]`), 3 a hood up (every lock: the shell alone).
 */
export const COVER_LINE = [9, 1.712, 1.655] as const;
export function hairCover(hat: string | null, hood: boolean, hardhat: boolean): 0 | 1 | 2 | 3 {
  if (hood) return 3;
  if (hat === 'beanie' || hat === 'helmet') return 2;
  if (hat || hardhat) return 1;
  return 0;
}

// ------------------------------------------------------------------ small vector helpers (no allocation in loops)

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const sm = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Gradient of f at p (normalised), tetrahedral differences. */
function grad(f: Fn, x: number, y: number, z: number, out: number[]): void {
  const h = 0.0006;
  const a = f(x + h, y - h, z - h), b = f(x - h, y - h, z + h), c = f(x - h, y + h, z - h), d = f(x + h, y + h, z + h);
  let gx = a - b - c + d, gy = -a - b + c + d, gz = -a + b - c + d;
  const l = Math.hypot(gx, gy, gz) || 1;
  gx /= l; gy /= l; gz /= l;
  out[0] = gx; out[1] = gy; out[2] = gz;
}

const WHORL = [0.012, 1.805, -0.068];
const BUN = [0, 1.765, -0.105];
const TIE = [0, 1.715, -0.108];
const TAIL = [0, 1.55, -0.13];

/** The flow direction a lock wants at p (any length; projected onto the surface by the caller). */
function flowAt(st: LockStyle, p: number[], n: number[], out: number[]): void {
  const [x, y, z] = p;
  let dx = 0, dy = 0, dz = 0;
  // from the crown whorl outwards
  const rx = x - WHORL[0], ry = y - WHORL[1], rz = z - WHORL[2];
  const rl = Math.hypot(rx, ry, rz) || 1;
  switch (st.flow) {
    case 'crown':
    case 'horseshoe':
      dx = rx / rl; dy = ry / rl; dz = rz / rl;
      // combed a little forward and to one side over the top
      if (st.flow === 'crown') { dz += 0.35 * sm(-0.04, 0.03, z) * sm(1.72, 1.78, y); dx += 0.25 * sm(-0.06, 0.02, z) * sm(1.74, 1.79, y); }
      break;
    case 'part':
    case 'centre': {
      const x0 = st.flow === 'part' ? 0.028 - Math.max(0, -z) * 0.05 : 0.003;
      const s = x > x0 ? 1 : -1;
      // away from the parting, a little back; behind the crown, out from the whorl
      const back = sm(-0.03, -0.09, z);
      dx = s * (1 - back) + (rx / rl) * back;
      dy = (ry / rl) * back;
      dz = -0.3 * (1 - back) + (rz / rl) * back;
      // the big side of a side parting sweeps across the top
      if (st.flow === 'part' && s < 0) { dx *= 1.6; dz -= 0.15; }
      break;
    }
    case 'back':
      dx = x * 0.8; dy = 0; dz = -1;
      break;
    case 'bun': {
      const bx = x - BUN[0], by = y - BUN[1], bz = z - BUN[2];
      const bl = Math.hypot(bx, by, bz);
      if (bl < 0.042) {
        // wound round the bun (its axis points back)
        dx = -by; dy = bx; dz = 0;
        dx += -bx * 0.3; dy += -by * 0.3;
      } else {
        dx = -bx; dy = -by; dz = -bz;
      }
      break;
    }
    case 'pony': {
      const onTail = y < TIE[1] - 0.004 && tailDist(x, y, z) < 0.03;
      if (onTail) { dx = TAIL[0] - TIE[0]; dy = TAIL[1] - TIE[1]; dz = TAIL[2] - TIE[2]; }
      else { dx = TIE[0] - x; dy = TIE[1] - y; dz = TIE[2] - z; }
      break;
    }
    case 'rows':
      dx = 0; dy = 0; dz = -1;
      break;
    case 'out':
      dx = n[0]; dy = n[1]; dz = n[2];
      break;
  }
  // gravity: below the crown the hair falls
  if (st.grav > 0) {
    const l = Math.hypot(dx, dy, dz) || 1;
    dx /= l; dy /= l; dz /= l;
    const g = st.grav * sm(1.77, 1.68, y);
    dy -= g;
  }
  out[0] = dx; out[1] = dy; out[2] = dz;
}

function tangentTo(d: number[], n: number[]): void {
  const k = d[0] * n[0] + d[1] * n[1] + d[2] * n[2];
  d[0] -= n[0] * k; d[1] -= n[1] * k; d[2] -= n[2] * k;
  const l = Math.hypot(d[0], d[1], d[2]);
  if (l < 1e-6) { d[0] = 0; d[1] = -1; d[2] = 0; return; }
  d[0] /= l; d[1] /= l; d[2] /= l;
}

/**
 * The shell's strand direction at a vertex (the same flow as the locks): for the highlight on the
 * shell between the locks.
 */
export function shellFlow(style: HairStyle, p: number[], n: number[], out: number[]): void {
  const st = LOCKS[style];
  if (!st || st.flow === 'out') {
    // radial from the crown, falling below it
    const d = [p[0] - WHORL[0], p[1] - WHORL[1] - 0.0, p[2] - WHORL[2]];
    const l = Math.hypot(d[0], d[1], d[2]) || 1;
    out[0] = d[0] / l; out[1] = d[1] / l - sm(1.66, 1.56, p[1]) * 2; out[2] = d[2] / l;
  } else flowAt(st, p, n, out);
  tangentTo(out, n);
}

// scratch
const P = [0, 0, 0], N = [0, 0, 0], D = [0, 0, 0], F = [0, 0, 0], G = [0, 0, 0];

/**
 * Grow the locks for a style over the shell (seed candidates = the shell's vertices, with normals) and
 * append them to `out`. lod 0 = near (all of them), 1 = mid (fewer, wider, coarser: the same outline).
 */
export function growLocks(style: HairStyle, vol: HairVolume, seedPos: number[], seedNrm: number[], lod: 0 | 1, out: StrandMesh): number {
  const st0 = LOCKS[style];
  if (!st0) return 0;
  const st: LockStyle = lod === 0 ? st0 : { ...st0, spacing: st0.spacing * 1.9, width: st0.width * 1.75, seg: st0.seg * 2.2, curl: st0.curl ? [st0.curl[0] * 1.2, st0.curl[1] * 1.6] : undefined };
  const rand = rng(0x5eed + style.length * 977 + style.charCodeAt(0) * 31 + lod * 7);
  // candidate seeds in a random order, thinned to a minimum spacing on a hash grid
  const nv = seedPos.length / 3;
  const order = Array.from({ length: nv }, (_, i) => i);
  for (let i = nv - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const t = order[i]; order[i] = order[j]; order[j] = t;
  }
  const cell = st.spacing;
  const grid = new Map<number, number[]>();
  const key = (i: number, j: number, k: number) => (i * 73856093) ^ (j * 19349663) ^ (k * 83492791);
  let locks = 0;
  for (const v of order) {
    const x = seedPos[v * 3], y = seedPos[v * 3 + 1], z = seedPos[v * 3 + 2];
    const nx = seedNrm[v * 3], ny = seedNrm[v * 3 + 1], nz = seedNrm[v * 3 + 2];
    // only on the outside of the hair: not the cut through the head, not the underside of a curtain
    if (ny < -0.55) continue;
    if (vol.scalp(x, y, z) < 0.0006) continue;
    vol.env(x, y, z);
    if (vol.cut() > -0.0005 && st.flow !== 'out') continue;
    // cornrows: locks only along the ridges (peopleMesh's rows: 13 round the head)
    if (style === 'rows' && Math.pow(Math.abs(Math.cos(Math.atan2(x, y - 1.62) * 13)), 3) < 0.55) continue;
    // the horseshoe thins out towards its top edge
    if (style === 'fringe' && rand() > sm(0.002, 0.02, y > 1.7 ? 1.712 + Math.max(0, -z - 0.02) * 0.6 - Math.max(0, -z - 0.08) * 1.2 - y : 1)) continue;
    const ci = Math.floor(x / cell), cj = Math.floor(y / cell), ck = Math.floor(z / cell);
    let clash = false;
    for (let a = -1; a <= 1 && !clash; a++)
      for (let b = -1; b <= 1 && !clash; b++)
        for (let c = -1; c <= 1 && !clash; c++) {
          const l = grid.get(key(ci + a, cj + b, ck + c));
          if (!l) continue;
          for (let q = 0; q < l.length; q += 3) if (Math.hypot(l[q] - x, l[q + 1] - y, l[q + 2] - z) < cell) { clash = true; break; }
        }
    if (clash) continue;
    const kk = key(ci, cj, ck);
    const l = grid.get(kk);
    if (l) l.push(x, y, z);
    else grid.set(kk, [x, y, z]);
    if (traceLock(st, vol, x, y, z, nx, ny, nz, rand, out)) locks++;
  }
  return locks;
}

const cx: number[] = [], cy: number[] = [], cz: number[] = [], nn: number[] = [], arcs: number[] = [];

function traceLock(st: LockStyle, vol: HairVolume, x: number, y: number, z: number, nx: number, ny: number, nz: number, rand: () => number, out: StrandMesh): boolean {
  P[0] = x; P[1] = y; P[2] = z;
  N[0] = nx; N[1] = ny; N[2] = nz;
  grad(vol.env, x, y, z, N);
  // length: shorter over the ears and the nape on short cuts
  const sideF = st.sides < 1 ? st.sides + (1 - st.sides) * sm(1.69, 1.75, y) * sm(-0.11, -0.05, z + Math.abs(x) * 0.3 - 0.0) : 1;
  const sideF2 = st.sides < 1 ? Math.max(sideF, st.sides + (1 - st.sides) * sm(1.71, 1.77, y)) : 1;
  let L = st.len * sideF2 * (0.7 + 0.5 * rand());
  const w0 = st.width * (0.75 + 0.5 * rand()) * (0.75 + 0.25 * sideF2);
  const seed = rand();
  const sepS = (rand() - 0.5) * 2 * st.sep;
  const liftS = st.lift * (0.5 + rand());
  const phase0 = rand() * Math.PI * 2;
  const extra = st.extra ? st.extra * (0.3 + 0.7 * rand()) : 0;
  // a few fly-aways: thin, lifted further
  const fly = st.flow !== 'out' && st.flow !== 'rows' && rand() < 0.05;
  const wFly = fly ? 0.45 : 1;
  const lFly = fly ? 2.5 : 1;
  if (st.flow === 'out') L *= 0.75 + 0.5 * rand();
  // the centre line, on (or out of) the shell
  cx.length = cy.length = cz.length = nn.length = 0;
  flowAt(st, P, N, D);
  tangentTo(D, N);
  let free = st.flow === 'out';
  if (free) { D[0] = N[0] + (rand() - 0.5) * 0.6; D[1] = N[1] + (rand() - 0.5) * 0.6; D[2] = N[2] + (rand() - 0.5) * 0.6; norm(D); }
  const step = st.seg;
  const hang = st.hang;
  const onTail = st.flow === 'pony' && y < TIE[1] - 0.004 && tailDist(x, y, z) < 0.03;
  const cap = (hang !== undefined && st.flow === 'centre') || onTail ? Math.max(L, 0.6) : L;
  const onBun = st.flow === 'bun' && Math.hypot(x - BUN[0], y - BUN[1], z - BUN[2]) < 0.042;
  const maxSteps = Math.ceil(cap / step) + 2;
  let arc = 0;
  arcs.length = 0;
  for (let i = 0; ; i++) {
    cx.push(P[0]); cy.push(P[1]); cz.push(P[2]);
    nn.push(N[0], N[1], N[2]);
    arcs.push(arc);
    if (i >= maxSteps || arc >= cap) break;
    if (hang !== undefined && free && P[1] < hang - extra) break;
    if (st.flow === 'pony' && !onTail && Math.hypot(P[0] - TIE[0], P[1] - TIE[1], P[2] - TIE[2]) < 0.024) break;
    if (st.flow === 'bun' && !onBun && Math.hypot(P[0] - BUN[0], P[1] - BUN[1], P[2] - BUN[2]) < 0.047) break;
    P[0] += D[0] * step; P[1] += D[1] * step; P[2] += D[2] * step;
    arc += step;
    if (!free && hang !== undefined && P[1] < hang && (st.flow !== 'pony' || onTail)) free = true;
    if (!free) {
      // back onto the shell
      for (let it = 0; it < 2; it++) {
        const e = vol.env(P[0], P[1], P[2]);
        grad(vol.env, P[0], P[1], P[2], G);
        P[0] -= G[0] * e; P[1] -= G[1] * e; P[2] -= G[2] * e;
      }
      N[0] = G[0]; N[1] = G[1]; N[2] = G[2];
      vol.env(P[0], P[1], P[2]);
      // over the hair line (onto the face, the neck): the lock ends here
      if (vol.cut() > 0) {
        cx.push(P[0]); cy.push(P[1]); cz.push(P[2]); nn.push(N[0], N[1], N[2]); arcs.push(arc);
        break;
      }
      flowAt(st, P, N, F);
      tangentTo(F, N);
      const k = 0.45;
      D[0] = D[0] * (1 - k) + F[0] * k; D[1] = D[1] * (1 - k) + F[1] * k; D[2] = D[2] * (1 - k) + F[2] * k;
      tangentTo(D, N);
    } else if (st.flow !== 'out') {
      // hanging: falls, the ends of a bob curl in under
      D[1] -= 0.35;
      if (st.tuck && hang !== undefined) {
        const hx = -P[0], hz = -0.02 - P[2];
        const hl = Math.hypot(hx, hz) || 1;
        const tk = st.tuck * sm(0, 1, (hang - P[1]) / Math.max(0.005, extra));
        D[0] += (hx / hl) * tk * 0.5; D[2] += (hz / hl) * tk * 0.5;
      }
      norm(D);
      // keep the normal across the lock
      tangentTo(N, D);
    }
  }
  const n = cx.length;
  if (n < 3) return false;
  // lay the ribbon: offsets (depth, lift, curl, wave, separation) in the lock's frame
  const base = out.pos.length / 3;
  const T = [0, 0, 0], Bv = [0, 0, 0], Nv = [0, 0, 0];
  const qx: number[] = [], qy: number[] = [], qz: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    tAt(i, n, T);
    Nv[0] = nn[i * 3]; Nv[1] = nn[i * 3 + 1]; Nv[2] = nn[i * 3 + 2];
    tangentTo(Nv, T);
    if (Math.hypot(Nv[0], Nv[1], Nv[2]) < 0.5) { Nv[0] = 0; Nv[1] = 1; Nv[2] = 0; }
    cross(T, Nv, Bv);
    const rise = Math.min(0.3 * arcs[n - 1], 0.018);
    let off = -st.depth + (st.depth + 0.0005) * sm(0, rise, arcs[i]) + liftS * lFly * t * t;
    if (st.flow === 'out') off = -st.depth;
    let side = sepS * t * t * (fly ? 3 : 1);
    if (st.wave) side += st.wave[0] * Math.sin(((cy[i] * 1.0) / st.wave[1]) * Math.PI * 2 + phase0 * 0.15) * sm(1.72, 1.64, cy[i]);
    let ox = Nv[0] * off + Bv[0] * side, oy = Nv[1] * off + Bv[1] * side, oz = Nv[2] * off + Bv[2] * side;
    if (st.curl) {
      const ph = phase0 + ((t * (n - 1) * st.seg) / st.curl[1]) * Math.PI * 2;
      const r = st.curl[0] * sm(0, 0.15, t);
      ox += (Nv[0] * Math.cos(ph) + Bv[0] * Math.sin(ph)) * r;
      oy += (Nv[1] * Math.cos(ph) + Bv[1] * Math.sin(ph)) * r;
      oz += (Nv[2] * Math.cos(ph) + Bv[2] * Math.sin(ph)) * r;
    }
    let px = cx[i] + ox, py = cy[i] + oy, pz = cz[i] + oz;
    // never into the scalp
    const sd = vol.scalp(px, py, pz);
    if (sd < 0.0004) {
      grad(vol.scalp, px, py, pz, G);
      px += G[0] * (0.0004 - sd); py += G[1] * (0.0004 - sd); pz += G[2] * (0.0004 - sd);
    }
    qx.push(px); qy.push(py); qz.push(pz);
  }
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    // the tangent of the laid curve (curls: the coil's own direction)
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    T[0] = qx[b] - qx[a]; T[1] = qy[b] - qy[a]; T[2] = qz[b] - qz[a];
    norm(T);
    Nv[0] = nn[i * 3]; Nv[1] = nn[i * 3 + 1]; Nv[2] = nn[i * 3 + 2];
    tangentTo(Nv, T);
    if (Math.hypot(Nv[0], Nv[1], Nv[2]) < 0.5) { Nv[0] = 0; Nv[1] = 1; Nv[2] = 0; }
    cross(T, Nv, Bv);
    // tapers to a point; a little narrower at the root
    const w = w0 * wFly * (0.65 + 0.35 * sm(0, 0.12, t)) * Math.pow(Math.max(0, 1 - t), 0.7) * 0.5;
    // darker at the root (in the hair) and on locks lying deeper
    const ao = (0.55 + 0.45 * sm(0.0, 0.4, t)) * (0.82 + 0.18 * seedTone(seed));
    for (const u of [-1, 1]) {
      out.pos.push(qx[i] + Bv[0] * w * u, qy[i] + Bv[1] * w * u, qz[i] + Bv[2] * w * u);
      out.nrm.push(Nv[0], Nv[1], Nv[2]);
      out.tan.push(T[0], T[1], T[2]);
      out.lock.push(u, t, seed + Math.round(st.gloss * 7), w);
      out.ao.push(ao);
      out.edge.push(1);
    }
    if (i < n - 1) {
      const l0 = base + i * 2, r0 = l0 + 1, l1 = l0 + 2, r1 = l0 + 3;
      out.idx.push(l0, r0, l1, r0, r1, l1);
    }
  }
  return true;
}

/** Distance from the ponytail's axis. */
function tailDist(x: number, y: number, z: number): number {
  const ax = TAIL[0] - TIE[0], ay = TAIL[1] - TIE[1], az = TAIL[2] - TIE[2];
  const l2 = ax * ax + ay * ay + az * az;
  const k = Math.max(0, Math.min(1, ((x - TIE[0]) * ax + (y - TIE[1]) * ay + (z - TIE[2]) * az) / l2));
  return Math.hypot(x - TIE[0] - ax * k, y - TIE[1] - ay * k, z - TIE[2] - az * k);
}

function seedTone(s: number): number {
  return (s * 7.31) % 1;
}
function tAt(i: number, n: number, T: number[]): void {
  const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
  T[0] = cx[b] - cx[a]; T[1] = cy[b] - cy[a]; T[2] = cz[b] - cz[a];
  norm(T);
}
function norm(v: number[]): void {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  v[0] /= l; v[1] /= l; v[2] /= l;
}
function cross(a: number[], b: number[], o: number[]): void {
  o[0] = a[1] * b[2] - a[2] * b[1];
  o[1] = a[2] * b[0] - a[0] * b[2];
  o[2] = a[0] * b[1] - a[1] * b[0];
}
