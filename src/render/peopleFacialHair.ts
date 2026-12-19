/**
 * Ultra / desktop High people: facial hair as geometry (pure, no three.js; built with the LOD0 body in
 * the people worker).
 *
 * Beards and moustaches, eyelashes and eyebrows are short locks grown on the face, like the head's
 * hair locks (peopleHair.ts) but part of the body mesh: they are skinned with the head (the jaw, the
 * neck under it), morphed with the face (peopleCloth.pplShape runs on them) and drawn by the body's own
 * program (no new program, no new draw). Every man's mesh carries the union of all beard styles; the
 * vertex shader keeps the locks of this person's style (peopleHead.pplBeardMask at the lock's root,
 * against a per-lock threshold, so the edges thin out) and shortens them to the style's length, and
 * collapses the rest to nothing. The brows the same against the person's brow shape (pplBrow).
 *
 * A lock is a ribbon of two vertices per ring baked at the SAME point (its centre line): the vertex
 * shader opens it to face the camera by the half-width in `aAO` (its sign = which side), so the shadow
 * and depth passes (which don't run that code) see nothing: facial hair casts no shadow.
 *
 * Per vertex: position = the centre line, normal = the skin's normal at the root, aAux = the root on
 * the skin (bind space), aLimb = t along the lock (0 root .. 1 tip), aAO = +-half-width (m), aPart =
 * FH_PART.beard / lash / brow.
 */

/** Body parts (peopleMesh.P continues: 10 eye, 11 skirt). */
export const FH_PART = { beard: 12, lash: 13, brow: 14 } as const;

export interface FacialHairMesh {
  pos: number[];
  nrm: number[];
  root: number[];
  t: number[];
  w: number[];
  part: number[];
  idx: number[];
}
export function newFacialHair(): FacialHairMesh {
  return { pos: [], nrm: [], root: [], t: [], w: [], part: [], idx: [] };
}

type Fn = (x: number, y: number, z: number) => number;

const sstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Face-sculpt coordinates of a bind-space point (peopleShader's `hp`). */
export function sculptOf(x: number, y: number, z: number, fem: number, eyeY: number, unwarp: (y: number, pivot: number) => number, out: number[]): void {
  const hs = 1 + (0.955 - 1) * fem;
  const pivot = 1.585 + (eyeY - 1.585) * hs;
  out[0] = x / hs;
  out[1] = (unwarp(y, pivot) - 1.585) / hs;
  out[2] = (z + 0.01) / hs;
}

/**
 * Beard coverage of a style at hp (TS twin of peopleHead.pplBeardMask: keep them in step; the test
 * compares them on a grid of points against a hand-evaluated copy).
 */
export function beardMask(hx: number, hy: number, hz: number, st: number): number {
  if (st === 0) return 0;
  const ax = Math.abs(hx);
  const lips = (1 - sstep(0.022, 0.03, ax)) * (1 - sstep(0.004, 0.009, Math.abs(hy + 0.0005)));
  const tache = sstep(0.002, 0.007, hy + Math.max(0, ax - 0.018) * 0.55) * (1 - sstep(0.024, 0.031, hy + Math.max(0, ax - 0.01) * 0.45))
    * (1 - sstep(0.027, 0.034, ax + Math.max(0, -hy) * 0.5)) * sstep(0.072, 0.086, hz);
  const chin = (1 - sstep(-0.009, -0.006, hy)) * sstep(-0.062, -0.05, hy) * (1 - sstep(0.026, 0.034, ax)) * sstep(0, 0.02, hz);
  let m = 0;
  if (st === 1 || st === 2 || st === 3) {
    const top = st === 3 ? 0.012 + (0.055 - 0.012) * sstep(0.03, 0.066, ax) : 0.02 + (0.07 - 0.02) * sstep(0.03, 0.062, ax);
    const cheek = 1 - sstep(-0.013, 0.009, hy - top);
    const neck = sstep(st === 2 ? -0.084 : -0.076, st === 2 ? -0.06 : -0.054, hy - hz * 0.25);
    const side = sstep(0.05, 0.062, ax) * (1 - sstep(0.07, 0.08, ax)) * sstep(-0.02, -0.006, hz) * (1 - sstep(0.05, 0.098, hy)) * sstep(-0.005, 0.02, hy);
    const behind = 1 - sstep(-0.016, -0.002, -hz - (ax - 0.06) * 0.6) * sstep(0.05, 0.066, ax);
    m = Math.max(cheek * neck * behind, side);
    m = Math.max(m, tache);
  } else if (st === 4) {
    m = Math.max(tache, chin);
    m = Math.max(m, (1 - sstep(0.026, 0.032, ax)) * sstep(-0.01, -0.004, hy) * (1 - sstep(0.004, 0.01, hy)) * sstep(0.02, 0.026, ax) * sstep(0.075, 0.088, hz));
  } else {
    m = tache;
  }
  return m * (1 - lips);
}

/** Where any style grows (the union the mesh carries). */
export function beardUnion(hx: number, hy: number, hz: number): number {
  return Math.max(beardMask(hx, hy, hz, 2), beardMask(hx, hy, hz, 3), beardMask(hx, hy, hz, 4), beardMask(hx, hy, hz, 5));
}

/** Longest a lock grows here (m): the shader shortens it per style and beard amount. */
export function beardLength(hx: number, hy: number, hz: number): number {
  const ax = Math.abs(hx);
  // the moustache over the lip, then the chin longest, cheeks and sideburns shorter, the neck short
  const tache = sstep(-0.004, 0.004, hy) * (1 - sstep(0.03, 0.036, ax)) * sstep(0.07, 0.085, hz);
  const chin = (1 - sstep(-0.02, 0.0, hy)) * (1 - sstep(0.02, 0.05, ax));
  const under = sstep(-0.045, -0.07, hy - hz * 0.25);
  const cheekUp = sstep(0.02, 0.06, hy);
  let l = 0.016 + 0.008 * chin - 0.005 * cheekUp - 0.004 * under;
  l = l * (1 - tache) + 0.012 * tache;
  return l;
}

/**
 * The way a beard hair grows at hp (mesh-space direction, any length; the caller lays it on the skin
 * and lifts it): the moustache down and out from the philtrum, the cheeks and sideburns down, the chin
 * down and forward, under the jaw back towards the neck.
 */
export function beardFlow(hx: number, hy: number, hz: number, ny: number, out: number[]): void {
  const ax = Math.abs(hx), s = hx >= 0 ? 1 : -1;
  const tache = sstep(-0.006, 0.004, hy) * (1 - sstep(0.03, 0.04, ax)) * sstep(0.065, 0.08, hz);
  const chin = (1 - sstep(-0.012, 0.0, hy)) * (1 - sstep(0.022, 0.045, ax));
  // the cheeks: down, a little forward low on the face (towards the jaw's corner)
  let dx = s * 0.12, dy = -1, dz = 0.12;
  // the chin: down and forward
  dx = dx * (1 - chin); dz = dz + 0.35 * chin;
  // the moustache: down and out over the lip
  dx = dx * (1 - tache) + s * (0.2 + 1.6 * sstep(0.0, 0.03, ax)) * tache;
  dz = dz * (1 - tache) + 0.25 * tache;
  // under the jaw (the skin faces down): back towards the neck
  const under = sstep(-0.35, -0.75, ny);
  dy = dy * (1 - under) - 0.3 * under;
  dz = dz * (1 - under) - 1.0 * under;
  out[0] = dx; out[1] = dy; out[2] = dz;
}

// ------------------------------------------------------------------ small helpers

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function norm(v: number[]): void {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  v[0] /= l; v[1] /= l; v[2] /= l;
}
function onPlane(d: number[], n: number[]): void {
  const k = d[0] * n[0] + d[1] * n[1] + d[2] * n[2];
  d[0] -= n[0] * k; d[1] -= n[1] * k; d[2] -= n[2] * k;
  norm(d);
}
function grad(f: Fn, x: number, y: number, z: number, out: number[]): void {
  const h = 0.0004;
  const a = f(x + h, y - h, z - h), b = f(x - h, y - h, z + h), c = f(x - h, y + h, z - h), d = f(x + h, y + h, z + h);
  out[0] = a - b - c + d; out[1] = -a - b + c + d; out[2] = -a + b - c + d;
  norm(out);
}

/** A point on the skin with its normal. */
export interface SkinPoint { p: number[]; n: number[] }

/**
 * Random points on the triangles of a surface (positions and vertex normals), `perM2` per square metre,
 * kept where `keep` says, then thinned to at least `spacing` apart (dart throwing on a hash grid).
 */
export function scatter(pos: number[], nrm: number[], idx: number[], perM2: number, spacing: number, keep: (x: number, y: number, z: number) => boolean, rand: () => number): SkinPoint[] {
  const cand: SkinPoint[] = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const cx = (pos[a] + pos[b] + pos[c]) / 3, cy = (pos[a + 1] + pos[b + 1] + pos[c + 1]) / 3, cz = (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3;
    if (!keep(cx, cy, cz)) continue;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const area = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    let k = area * perM2;
    while (k > 0) {
      if (k < 1 && rand() > k) break;
      k -= 1;
      let r1 = rand(), r2 = rand();
      if (r1 + r2 > 1) { r1 = 1 - r1; r2 = 1 - r2; }
      const w0 = 1 - r1 - r2;
      const p = [0, 1, 2].map((i) => pos[a + i] * w0 + pos[b + i] * r1 + pos[c + i] * r2);
      if (!keep(p[0], p[1], p[2])) continue;
      const n = [0, 1, 2].map((i) => nrm[a + i] * w0 + nrm[b + i] * r1 + nrm[c + i] * r2);
      norm(n);
      cand.push({ p, n });
    }
  }
  // shuffle, then dart throwing
  for (let i = cand.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const t = cand[i]; cand[i] = cand[j]; cand[j] = t;
  }
  const grid = new Map<string, number[]>();
  const out: SkinPoint[] = [];
  for (const s of cand) {
    const [x, y, z] = s.p;
    const ci = Math.floor(x / spacing), cj = Math.floor(y / spacing), ck = Math.floor(z / spacing);
    let clash = false;
    for (let a = -1; a <= 1 && !clash; a++)
      for (let b = -1; b <= 1 && !clash; b++)
        for (let c = -1; c <= 1 && !clash; c++) {
          const l = grid.get(`${ci + a},${cj + b},${ck + c}`);
          if (!l) continue;
          for (let q = 0; q < l.length; q += 3) if (Math.hypot(l[q] - x, l[q + 1] - y, l[q + 2] - z) < spacing) { clash = true; break; }
        }
    if (clash) continue;
    const key = `${ci},${cj},${ck}`;
    const l = grid.get(key);
    if (l) l.push(x, y, z);
    else grid.set(key, [x, y, z]);
    out.push(s);
  }
  return out;
}

/**
 * Lay one lock: a centre line from under the skin at the root out along `dir` (lifted off the skin by
 * `lift` radians), bending by `bend` (added to the direction each step, any length), kept at least
 * `clear` off the skin (sdf), `segs` segments over `len`; half-width `w` tapering to the tip.
 */
export function layLock(out: FacialHairMesh, part: number, root: SkinPoint, dir: number[], lift: number, bend: number[], len: number, segs: number, w: number, depth: number, clear: number, sdf: Fn | null): void {
  const n = root.n;
  const d = [dir[0], dir[1], dir[2]];
  onPlane(d, n);
  const cl = Math.cos(lift), sl = Math.sin(lift);
  d[0] = d[0] * cl + n[0] * sl; d[1] = d[1] * cl + n[1] * sl; d[2] = d[2] * cl + n[2] * sl;
  const P = [root.p[0] - n[0] * depth, root.p[1] - n[1] * depth, root.p[2] - n[2] * depth];
  const step = len / segs;
  const G = [0, 0, 0];
  const base = out.pos.length / 3;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    if (i > 0) {
      d[0] += bend[0]; d[1] += bend[1]; d[2] += bend[2];
      norm(d);
      P[0] += d[0] * step; P[1] += d[1] * step; P[2] += d[2] * step;
      if (sdf) {
        const e = sdf(P[0], P[1], P[2]);
        const want = clear * Math.min(1, t * 3);
        if (e < want) {
          grad(sdf, P[0], P[1], P[2], G);
          P[0] += G[0] * (want - e); P[1] += G[1] * (want - e); P[2] += G[2] * (want - e);
          // and the lock turns along the skin from here
          const k = d[0] * G[0] + d[1] * G[1] + d[2] * G[2];
          if (k < 0) { d[0] -= G[0] * k; d[1] -= G[1] * k; d[2] -= G[2] * k; norm(d); }
        }
      }
    }
    // tapers to a point; a little narrower at the root, where it comes out of the skin
    const hw = w * (0.7 + 0.3 * sstep(0, 0.2, t)) * Math.pow(Math.max(0, 1 - t), 0.6);
    for (const u of [-1, 1]) {
      out.pos.push(P[0], P[1], P[2]);
      out.nrm.push(n[0], n[1], n[2]);
      out.root.push(root.p[0], root.p[1], root.p[2]);
      out.t.push(t);
      out.w.push(u * Math.max(hw, 1e-6));
      out.part.push(part);
    }
    if (i < segs) {
      const l0 = base + i * 2, r0 = l0 + 1, l1 = l0 + 2, r1 = l0 + 3;
      out.idx.push(l0, r0, l1, r0, r1, l1);
    }
  }
}

export interface FaceFrame {
  /** 0 male, 1 female (the mesh is per sex). */
  fem: number;
  /** Bind space -> face-sculpt coordinates (hp). */
  sculpt: (x: number, y: number, z: number, out: number[]) => void;
  /** The head's signed distance (locks are kept off it). */
  sdf: Fn;
  /** Eyeball centres [left, right] and radius; the upper / lower lid edges (eyeball radii, u to the outer corner). */
  eyes: number[][];
  eyeR: number;
  lidUp: (u: number) => number;
  lidLo: (u: number) => number;
  lidHalf: number;
  /** The lid shell's outer radii (x, y, z) round each eyeball, and its centre's z offset. */
  lidR: number[];
  lidDz: number;
}

/** Spacing of the beard locks (m) and their half-width at the root. */
export const BEARD_SPACING = 0.0032;
export const BEARD_W = 0.00065;

/** The beard union over a head surface (men only). Returns the number of locks. */
export function growBeard(face: FaceFrame, pos: number[], nrm: number[], idx: number[], out: FacialHairMesh, seed = 0xbea4d): number {
  const rand = rng(seed);
  const hp = [0, 0, 0];
  const keep = (x: number, y: number, z: number) => {
    face.sculpt(x, y, z, hp);
    return beardUnion(hp[0], hp[1], hp[2]) > 0.03;
  };
  const pts = scatter(pos, nrm, idx, 2.6 / (BEARD_SPACING * BEARD_SPACING), BEARD_SPACING, keep, rand);
  const F = [0, 0, 0];
  for (const s of pts) {
    face.sculpt(s.p[0], s.p[1], s.p[2], hp);
    beardFlow(hp[0], hp[1], hp[2], s.n[1], F);
    // a little scatter in direction lock to lock: hair isn't combed
    F[0] += (rand() - 0.5) * 0.5; F[1] += (rand() - 0.5) * 0.3; F[2] += (rand() - 0.5) * 0.5;
    const len = beardLength(hp[0], hp[1], hp[2]) * (0.75 + 0.5 * rand());
    // beard hair leaves the skin at a shallow angle, then droops and lies along it (a few stray ones stand out)
    const lift = rand() < 0.08 ? 0.5 + 0.3 * rand() : 0.18 + 0.22 * rand();
    const droop = 0.22 + 0.14 * rand();
    layLock(out, FH_PART.beard, s, F, lift, [0, -droop, 0], len, 3, BEARD_W * (0.75 + 0.5 * rand()), 0.0008, 0.0012, face.sdf);
  }
  return pts.length;
}

/** Eyelashes along both lids' margins, both eyes. Returns the number of lashes. */
export function growLashes(face: FaceFrame, out: FacialHairMesh, seed = 0x1a5e5): number {
  const rand = rng(seed);
  let count = 0;
  const R = face.eyeR;
  const [ax, ay, az] = face.lidR;
  for (let e = 0; e < 2; e++) {
    const c = face.eyes[e];
    const s = c[0] > 0 ? 1 : -1;
    for (const upper of [true, false]) {
      const nL = upper ? (face.fem ? 92 : 64) : (face.fem ? 16 : 14);
      // lashes grow in clumps of a few whose tips lean together
      let clumpX = 0, clumpY = 0;
      for (let i = 0; i < nL; i++) {
        if (i % 3 === 0) { clumpX = (rand() - 0.5) * 0.22; clumpY = (rand() - 0.5) * 0.2; }
        // along the lid from the inner corner (k = -1) to the outer (k = 1); none in the very corners
        const k = upper ? -0.74 + 1.68 * ((i + 0.1 + 0.8 * rand()) / nL) : -0.55 + 1.4 * ((i + 0.3 + 0.4 * rand()) / nL);
        const u = k * face.lidHalf;
        const v = upper ? face.lidUp(u) : face.lidLo(u);
        const dx = u * R, dy = v * R;
        const q = 1 - (dx / ax) ** 2 - (dy / ay) ** 2;
        const x = c[0] + s * dx, y = c[1] + dy;
        const z = c[2] + face.lidDz + az * Math.sqrt(Math.max(0, q));
        // the root just behind the front edge of the lid margin
        const n = [s * (dx / (ax * ax)), dy / (ay * ay), Math.sqrt(Math.max(0.05, q)) / az];
        norm(n);
        const root: SkinPoint = { p: [x, y + (upper ? -0.0002 : 0.0003), z - 0.0004 + (rand() - 0.5) * 0.0003], n };
        // the upper lashes reach forward and curl up, longest past the middle, fanning out towards the outer
        // corner (short and sparse at the inner one); the lower ones short, fine, down and forward
        const mid = upper ? sstep(-1, 0.2, k) * (1 - 0.35 * sstep(0.75, 1.0, k)) : sstep(-0.8, 0.2, k) * (1 - 0.3 * sstep(0.7, 1, k));
        const len = upper ? (face.fem ? 0.0088 : 0.0062) * (0.45 + 0.55 * mid) * (0.7 + 0.45 * rand()) : (face.fem ? 0.0026 : 0.0022) * (0.6 + 0.4 * mid) * (0.7 + 0.5 * rand());
        const fan = 0.2 * k + 0.45 * sstep(0.3, 1, k) - 0.2 * sstep(-0.3, -0.8, k);
        const dir = upper ? [s * (fan + clumpX + 0.08 * (rand() - 0.5)), 0.45, 1] : [s * (0.2 * k + 0.1 * (rand() - 0.5)), -0.5, 1];
        const tp: SkinPoint = { p: root.p, n: [0, upper ? 1 : -1, 0] };
        // (laid from a frame whose "normal" is up / down: the lift tips it forward, the bend curls it)
        const curl = 0.26 + clumpY + 0.1 * rand();
        layLock(out, FH_PART.lash, tp, dir, upper ? 0.3 : 0.15, upper ? [0, curl, -0.06] : [0, -0.08, 0], len, upper ? 3 : 2, upper ? (face.fem ? 0.00019 : 0.00015) * (0.8 + 0.4 * rand()) : 0.00008, 0, 0, null);
        count++;
      }
    }
  }
  return count;
}

/** Brow region (hp): where any person's brow can be (peopleShader pplBrow, widest shapes). */
export function browRegion(hx: number, hy: number, hz: number): boolean {
  const qx = Math.abs(hx) - 0.033, qy = hy - 0.1065;
  return qx > -0.028 && qx < 0.031 && qy > -0.008 && qy < 0.0095 && hz > 0.045;
}

/** Brow hairs over the brow region. Returns the number of hairs. */
export function growBrows(face: FaceFrame, pos: number[], nrm: number[], idx: number[], out: FacialHairMesh, seed = 0xb40a5): number {
  const rand = rng(seed);
  const hp = [0, 0, 0];
  const keep = (x: number, y: number, z: number) => {
    face.sculpt(x, y, z, hp);
    return browRegion(hp[0], hp[1], hp[2]);
  };
  const spacing = 0.00125;
  const pts = scatter(pos, nrm, idx, 2.6 / (spacing * spacing), spacing, keep, rand);
  for (const s of pts) {
    face.sculpt(s.p[0], s.p[1], s.p[2], hp);
    const sx = hp[0] >= 0 ? 1 : -1;
    const qx = Math.abs(hp[0]) - 0.033;
    // inner hairs stand up, the body of the brow lies out along it, the tail out and down
    const bang = 1.2 + (-0.35 - 1.2) * sstep(-0.02, 0.012, qx) + (rand() - 0.5) * 0.35;
    const dir = [sx * Math.cos(bang), Math.sin(bang), 0];
    const len = (0.0036 + 0.003 * sstep(-0.026, -0.005, qx)) * (0.7 + 0.5 * rand());
    layLock(out, FH_PART.brow, s, dir, 0.12 + 0.14 * rand(), [0, 0, 0], len, 2, 0.0001 * (0.8 + 0.4 * rand()), 0.0003, 0.0003, face.sdf);
  }
  return pts.length;
}
