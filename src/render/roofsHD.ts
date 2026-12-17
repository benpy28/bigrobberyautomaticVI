/**
 * Ultra / desktop High: pitched roofs built as roofs, not as one instanced prism or a four-sided cone.
 *
 * Every pitched roof is merged into a few chunked meshes (`RoofChunks`, one draw per 540 m cell) with ONE
 * material (`roofCoverMaterial`): what a face is made of rides in a vertex attribute (`aCov`: u / v in metres
 * on the slope, the covering kind, a per-building seed), its colour in the vertex colour. So clay pan tiles,
 * slate, asphalt shingle, standing-seam and corrugated metal, glazing and the plain trim (fascia, barge
 * boards, gutters, gable walls, chimneys) are one program and one draw per chunk.
 *
 * The geometry (`RoofKit`, pure maths, `tests/roofsHD.test.ts`): slopes are slabs with real thickness that
 * run past the walls as eaves (soffit underneath), with a fascia board and a gutter along each eave, barge
 * boards on the verges, a ridge / hip cap along every ridge and hip, the gable triangles closed in the wall's
 * own colour, and chimneys where the style has them. Hip roofs (villas), flared two-tier hips with turned-up
 * corners (the lantern district), pyramid spires with eaves, ridge-and-furrow factory roofs with roof glazing (warehouses), stone
 * pediments and barrel vaults (the fort's hangars) all come from the same few parts.
 *
 * Nothing here is walkable: the simulation's roofs are the flat decks of `roofProps.flatRoofStyle` buildings,
 * and none of these styles has a fire escape (`roofs.ts`).
 */
import * as THREE from 'three';
import type { City } from '../world/city';
import { roofHash } from '../world/roofProps';
import { wallColor } from './wallColor';

export type V3 = [number, number, number];

/** What a face is covered with (`aCov.z`; the shader switches on it). */
export const COVER = {
  plain: 0,
  clay: 1,
  slate: 2,
  shingle: 3,
  seam: 4,
  corrugated: 5,
  glazed: 6,
  glass: 7,
  /** Gable walls: brick courses / painted weatherboard, to sit with the facade below. */
  brick: 8,
  clapboard: 9,
} as const;
export type Cover = (typeof COVER)[keyof typeof COVER];


/** A growable typed array (the city's roofs are ~1.2M corners: JS number arrays cost twice the memory). */
class Grow<T extends Float32Array | Uint8Array> {
  n = 0;
  constructor(public a: T, private make: (n: number) => T) {}
  push3(x: number, y: number, z: number): void {
    if (this.n + 4 > this.a.length) this.grow();
    const a = this.a;
    a[this.n++] = x;
    a[this.n++] = y;
    a[this.n++] = z;
  }
  push4(x: number, y: number, z: number, w: number): void {
    if (this.n + 4 > this.a.length) this.grow();
    const a = this.a;
    a[this.n++] = x;
    a[this.n++] = y;
    a[this.n++] = z;
    a[this.n++] = w;
  }
  private grow(): void {
    const b = this.make(this.a.length * 2);
    b.set(this.a);
    this.a = b;
  }
  view(): T {
    return this.a.subarray(0, this.n) as T;
  }
  /** A trimmed copy (what goes to the GPU). */
  take(): T {
    return this.a.slice(0, this.n) as T;
  }
}

/**
 * Collects flat-shaded triangles in a local frame (origin, yaw: local x -> world (cos, -sin), local z ->
 * world (sin, cos), as `Object3D.rotation.y`). Faces are wound to face away from a given inside point, so
 * every part is a convex piece described by its corners.
 */
export class RoofKit {
  private P = new Grow(new Float32Array(768), (n) => new Float32Array(n));
  private N = new Grow(new Float32Array(768), (n) => new Float32Array(n));
  private C = new Grow(new Uint8Array(768), (n) => new Uint8Array(n));
  private V = new Grow(new Float32Array(1024), (n) => new Float32Array(n));
  /** Corners (x, y, z), their face normals, colours (sRGB bytes) and covering (u, v, kind, seed). */
  get pos(): Float32Array {
    return this.P.view();
  }
  get nor(): Float32Array {
    return this.N.view();
  }
  get col(): Uint8Array {
    return this.C.view();
  }
  get cov(): Float32Array {
    return this.V.view();
  }
  private ox = 0;
  private oy = 0;
  private oz = 0;
  private cs = 1;
  private sn = 0;
  /** Per-building weathering seed (0..1). */
  seed = 0;

  get triangles(): number {
    return this.P.n / 9;
  }

  /** Trimmed copies of the corners, colours and covering, and the kit emptied. */
  take(): { pos: Float32Array; col: Uint8Array; cov: Float32Array } {
    const out = { pos: this.P.take(), col: this.C.take(), cov: this.V.take() };
    this.P = new Grow(new Float32Array(3), (n) => new Float32Array(n));
    this.N = new Grow(new Float32Array(3), (n) => new Float32Array(n));
    this.C = new Grow(new Uint8Array(3), (n) => new Uint8Array(n));
    this.V = new Grow(new Float32Array(4), (n) => new Float32Array(n));
    return out;
  }

  frame(x: number, y: number, z: number, yaw: number): this {
    this.ox = x;
    this.oy = y;
    this.oz = z;
    this.cs = Math.cos(yaw);
    this.sn = Math.sin(yaw);
    return this;
  }

  /** Local -> world. */
  w(p: V3): V3 {
    return [this.ox + p[0] * this.cs + p[2] * this.sn, this.oy + p[1], this.oz - p[0] * this.sn + p[2] * this.cs];
  }

  /** A local direction (x, z) in world space. */
  dir(x: number, z: number): [number, number] {
    return [x * this.cs + z * this.sn, -x * this.sn + z * this.cs];
  }

  /**
   * A flat polygon (3 or 4 local corners, in order round it) facing away from `inside` (local), in `color`,
   * covered with `cover`. Covered faces get slope coordinates: u along the face's horizontal line (or
   * `along`, a local direction, where the face is flat), v up the slope from its lowest corner.
   */
  face(pts: V3[], inside: V3, color: number, cover: Cover = COVER.plain, along?: [number, number]): void {
    const W = pts.map((p) => this.w(p));
    const I = this.w(inside);
    // Normal from the polygon's corners (Newell), turned away from the inside point.
    let nx = 0;
    let ny = 0;
    let nz = 0;
    for (let i = 0; i < W.length; i++) {
      const a = W[i];
      const b = W[(i + 1) % W.length];
      nx += (a[1] - b[1]) * (a[2] + b[2]);
      ny += (a[2] - b[2]) * (a[0] + b[0]);
      nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-7) return; // degenerate (a hip end's apex, a zero-width ridge)
    nx /= len;
    ny /= len;
    nz /= len;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const p of W) {
      cx += p[0] / W.length;
      cy += p[1] / W.length;
      cz += p[2] / W.length;
    }
    if ((cx - I[0]) * nx + (cy - I[1]) * ny + (cz - I[2]) * nz < 0) {
      W.reverse();
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    // Slope frame: u along the horizontal of the face, v up it.
    let ax = -nz;
    let az = nx;
    let al = Math.hypot(ax, az);
    if (al < 0.05) {
      const d = along ? this.dir(along[0], along[1]) : this.dir(1, 0);
      ax = d[0];
      az = d[1];
      al = Math.hypot(ax, az);
    }
    ax /= al;
    az /= al;
    // v direction = n x along (in the face), pointing up the slope.
    let vx = ny * az;
    let vy = nz * ax - nx * az;
    let vz = -ny * ax;
    const vl = Math.hypot(vx, vy, vz) || 1;
    vx /= vl;
    vy /= vl;
    vz /= vl;
    if (vy < 0 || (Math.abs(vy) < 1e-6 && vx + vz < 0)) {
      vx = -vx;
      vy = -vy;
      vz = -vz;
    }
    let v0 = Infinity;
    for (const p of W) v0 = Math.min(v0, p[0] * vx + p[1] * vy + p[2] * vz);
    // colours as sRGB bytes (normalized; three's vertex colours are linear, so the material converts: roofCover)
    const cr = (color >> 16) & 255;
    const cg = (color >> 8) & 255;
    const cb = color & 255;
    const emit = (p: V3): void => {
      this.P.push3(p[0], p[1], p[2]);
      this.N.push3(nx, ny, nz);
      this.C.push3(cr, cg, cb);
      this.V.push4(p[0] * ax + p[2] * az, p[0] * vx + p[1] * vy + p[2] * vz - v0, cover, this.seed);
    };
    for (let i = 1; i + 1 < W.length; i++) {
      // skip a sliver (two corners of a quad on top of each other)
      const a = W[0];
      const b = W[i];
      const c = W[i + 1];
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2];
      if (Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) < 1e-6) continue;
      emit(a);
      emit(b);
      emit(c);
    }
  }

  /**
   * A convex hexahedron: `p` = 4 bottom corners then the 4 top corners above them, in the same order.
   * `faces` picks colour / cover per face (0 bottom, 1 top, 2..5 the sides from edge 0-1 round); `skip`
   * leaves faces out (a bitmask by the same numbers) where nothing can see them.
   */
  hex(p: V3[], color: number, faces?: (i: number) => [number, Cover] | null, skip = 0, along?: [number, number]): void {
    const c: V3 = [0, 0, 0];
    for (const q of p) {
      c[0] += q[0] / 8;
      c[1] += q[1] / 8;
      c[2] += q[2] / 8;
    }
    const F: number[][] = [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
    for (let i = 0; i < 6; i++) {
      if (skip & (1 << i)) continue;
      const look = faces?.(i);
      if (look === null) continue;
      const [fc, cv] = look ?? [color, COVER.plain];
      this.face(F[i].map((k) => p[k]), c, fc, cv, along);
    }
  }

  /** An axis-aligned (local) box from its centre and size. `skip` as in hex (1 = no bottom). */
  box(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, skip = 1, cover: Cover = COVER.plain): void {
    const a = sx / 2, b = sy / 2, d = sz / 2;
    this.hex(
      [[x - a, y - b, z - d], [x + a, y - b, z - d], [x + a, y - b, z + d], [x - a, y - b, z + d],
        [x - a, y + b, z - d], [x + a, y + b, z - d], [x + a, y + b, z + d], [x - a, y + b, z + d]],
      color,
      cover ? (i) => (i === 1 ? [color, cover] : [color, COVER.plain]) : undefined,
      skip,
    );
  }

  /**
   * A cap along a ridge or hip from a to b (local): a rounded-off ridge tile run, `w` each side, `h` proud.
   * The section turns with the segment so it sits on a hip as on a ridge.
   */
  cap(a: V3, b: V3, w: number, h: number, color: number): void {
    let sx = b[2] - a[2];
    let sz = -(b[0] - a[0]);
    let sl = Math.hypot(sx, sz);
    if (sl < 1e-6) {
      sx = 1;
      sz = 0;
      sl = 1;
    }
    sx /= sl;
    sz /= sl;
    const sec = (p: V3): V3[] => [
      [p[0] - sx * w, p[1] - w * 1.4, p[2] - sz * w],
      [p[0] + sx * w, p[1] - w * 1.4, p[2] + sz * w],
      [p[0] + sx * w * 0.45, p[1] + h, p[2] + sz * w * 0.45],
      [p[0] - sx * w * 0.45, p[1] + h, p[2] - sz * w * 0.45],
    ];
    const A = sec(a);
    const B = sec(b);
    // bottom: A0 A1 B1 B0; top: A3 A2 B2 B3 (the same order, lifted)
    this.hex([A[0], A[1], B[1], B[0], A[3], A[2], B[2], B[3]], color, undefined, 1);
  }

  /** A board / beam between a and b (local), its section `w` wide (horizontal, across) and `h` deep (down). */
  board(a: V3, b: V3, w: number, h: number, color: number, skip = 0): void {
    let sx = b[2] - a[2];
    let sz = -(b[0] - a[0]);
    let sl = Math.hypot(sx, sz);
    if (sl < 1e-6) {
      sx = 1;
      sz = 0;
      sl = 1;
    }
    sx = (sx / sl) * (w / 2);
    sz = (sz / sl) * (w / 2);
    this.hex(
      [[a[0] - sx, a[1] - h, a[2] - sz], [a[0] + sx, a[1] - h, a[2] + sz], [b[0] + sx, b[1] - h, b[2] + sz], [b[0] - sx, b[1] - h, b[2] - sz],
        [a[0] - sx, a[1], a[2] - sz], [a[0] + sx, a[1], a[2] + sz], [b[0] + sx, b[1], b[2] + sz], [b[0] - sx, b[1], b[2] - sz]],
      color, undefined, skip,
    );
  }

  /**
   * A slope as a slab: its top face `top` (4 local corners in order), `t` thick (straight down), covered
   * with `cover`, the underside (soffit) in `under`, the cut edges in `edge`. `skipEdges` leaves edge faces
   * out (bit k = the edge from corner k to k+1) where the slab meets another (a ridge, a hip).
   */
  slab(top: V3[], t: number, cover: Cover, coverCol: number, under: number, edge: number, skipEdges = 0, along?: [number, number]): void {
    const bot = top.map((p) => [p[0], p[1] - t, p[2]] as V3);
    this.hex([...bot, ...top], edge, (i) => (i === 0 ? [under, COVER.plain] : i === 1 ? [coverCol, cover] : [edge, COVER.plain]), skipEdges << 2, along);
  }
}

export interface RoofLook {
  cover: Cover;
  coverCol: number;
  /** Fascia, barge boards, soffit. */
  trim: number;
  /** Gable walls (the building's own colour). */
  wall: number;
  /** Ridge / hip caps. */
  capCol: number;
  gutter: number;
}

export interface GableOpts {
  /** Overhang past the side walls (eaves) and past each gable end (z- / z+ verges). */
  eave: number;
  verge0: number;
  verge1: number;
  /** Close the gable triangle in the wall colour at z- / z+. */
  close0: boolean;
  close1: boolean;
  thick?: number;
  /** Barge boards on the verges (z- / z+). */
  barge0?: boolean;
  barge1?: boolean;
  gutters?: boolean;
  /** Where the ground is (local y) for downpipes at the gutter ends; none if undefined. */
  pipesTo?: number;
}

/**
 * A gable roof in the current frame: walls `W` across (x) by `L` along the ridge (z), the wall tops at
 * y = 0, the ridge `rise` above them. The slopes run on past the walls (eaves) at the same pitch.
 */
export function gableRoof(k: RoofKit, W: number, L: number, rise: number, look: RoofLook, o: GableOpts): void {
  const A = W / 2;
  const tan = rise / A;
  const t = o.thick ?? 0.22;
  const xe = A + o.eave;
  const ye = -o.eave * tan;
  const z0 = -L / 2 - o.verge0;
  const z1 = L / 2 + o.verge1;
  const along: [number, number] = [0, 1];
  for (const s of [-1, 1]) {
    // top corners: eave z0, ridge z0, ridge z1, eave z1 (edge 1 = the ridge: shared with the other slab)
    k.slab([[s * xe, ye, z0], [0, rise, z0], [0, rise, z1], [s * xe, ye, z1]], t, look.cover, look.coverCol, look.trim, look.trim, 0b0010, along);
    // Fascia: a board along the eave, its top under the slab's edge.
    const fx = s * (xe + 0.025);
    k.board([fx, ye - t * 0.3, z0], [fx, ye - t * 0.3, z1], 0.05, 0.26, look.trim, 1);
    if (o.gutters !== false) {
      // Gutter hung off the fascia: a trough (box) and its lip.
      const gx = s * (xe + 0.12);
      k.board([gx, ye - t * 0.3 - 0.06, z0 + 0.02], [gx, ye - t * 0.3 - 0.06, z1 - 0.02], 0.15, 0.13, look.gutter, 0);
      if (o.pipesTo !== undefined) {
        // Downpipes at both ends, back to the wall and down it.
        for (const zz of [-L / 2 + 0.25, L / 2 - 0.25]) {
          k.box(s * (xe + 0.12), ye - t * 0.3 - 0.3, zz, 0.08, 0.3, 0.08, look.gutter, 1);
          k.box(s * (A + 0.08 + (xe + 0.04 - A) / 2), ye - t * 0.3 - 0.46, zz, xe + 0.12 - A, 0.07, 0.07, look.gutter, 0);
          k.box(s * (A + 0.08), (ye - 0.5 + o.pipesTo) / 2, zz, 0.08, ye - 0.5 - o.pipesTo, 0.08, look.gutter, 0);
        }
      }
    }
  }
  // Ridge cap.
  k.cap([0, rise, z0 - 0.02], [0, rise, z1 + 0.02], 0.17, 0.09, look.capCol);
  // Gable walls and barge boards.
  for (const [z, close, barge] of [[-L / 2, o.close0, o.barge0 ?? true], [L / 2, o.close1, o.barge1 ?? true]] as const) {
    const zs = Math.sign(z);
    if (close) {
      // the triangle in the wall's own colour, a hair inside the wall plane, up to under the slabs
      const zz = z - zs * 0.01;
      k.face([[-A, -0.02, zz], [A, -0.02, zz], [0, rise - t * 1.1, zz]], [0, rise * 0.3, zz - zs], look.wall);
    }
    if (barge) {
      const zv = zs > 0 ? z1 + 0.03 : z0 - 0.03;
      for (const s of [-1, 1]) k.board([s * (xe + 0.02), ye + 0.03, zv], [0, rise + 0.05, zv], 0.06, 0.3, look.trim);
    }
  }
}

export interface HipRing {
  /** Half sizes across (x) and along (z), height. */
  a: number;
  b: number;
  y: number;
  /** Corners lifted by this much (a flared roof's turned-up corners). */
  kick?: number;
}

/**
 * A hipped roof lofted through rectangles from the eaves up (`rings`, the last one the ridge: one of its
 * half sizes 0, or both for a pyramid). Each side between two rings is a slab; hips and the ridge get caps,
 * the eaves a fascia all round (and gutters unless flared).
 */
export function hipRoof(k: RoofKit, rings: HipRing[], look: RoofLook, opts: { thick?: number; gutters?: boolean; capW?: number; pipesTo?: number; wallA?: number; wallB?: number } = {}): void {
  const t = opts.thick ?? 0.22;
  const corner = (r: HipRing, c: number): V3 => {
    const sx = c === 0 || c === 3 ? -1 : 1;
    const sz = c < 2 ? -1 : 1;
    return [sx * r.a, r.y + (r.kick ?? 0), sz * r.b];
  };
  for (let i = 0; i + 1 < rings.length; i++) {
    const lo = rings[i];
    const hi = rings[i + 1];
    for (let c = 0; c < 4; c++) {
      const n = (c + 1) % 4;
      // top: lo c, lo n, hi n, hi c (edges: 0 eave, 1 hip, 2 upper, 3 hip)
      k.slab([corner(lo, c), corner(lo, n), corner(hi, n), corner(hi, c)], t, look.cover, look.coverCol, look.trim, look.trim, i === 0 ? 0b1110 : 0b1111);
      // hip cap up this corner
      k.cap(corner(lo, c), corner(hi, c), opts.capW ?? 0.15, 0.08, look.capCol);
    }
  }
  const top = rings[rings.length - 1];
  if (top.a > 0.01 || top.b > 0.01) k.cap(corner(top, 0), corner(top, top.a > top.b ? 1 : 3), opts.capW ?? 0.15, 0.08, look.capCol);
  const e = rings[0];
  for (let c = 0; c < 4; c++) {
    const a = corner(e, c);
    const b = corner(e, (c + 1) % 4);
    const push = (p: V3, d: number): V3 => [p[0] * (1 + d / Math.max(0.1, e.a)) , p[1] - t * 0.3, p[2] * (1 + d / Math.max(0.1, e.b))];
    k.board(push(a, 0.025), push(b, 0.025), 0.05, 0.24, look.trim, 1);
    if (opts.gutters !== false && !e.kick) {
      const ga = push(a, 0.12);
      const gb = push(b, 0.12);
      ga[1] -= 0.06;
      gb[1] -= 0.06;
      k.board(ga, gb, 0.15, 0.13, look.gutter, 0);
    }
  }
  if (opts.pipesTo !== undefined && opts.wallA !== undefined && opts.wallB !== undefined) {
    // Two downpipes at opposite corners, from the gutter back to the wall and down it.
    for (const s of [-1, 1]) {
      const px = s * (opts.wallA + 0.08);
      const pz = s * (opts.wallB - 0.3);
      const y0 = e.y - t * 0.3 - 0.2;
      k.box(px, (y0 + opts.pipesTo) / 2, pz, 0.08, y0 - opts.pipesTo, 0.08, look.gutter, 0);
      k.box((px + s * (e.a + 0.12)) / 2, y0, pz, Math.abs(e.a + 0.12 - opts.wallA - 0.08), 0.07, 0.07, look.gutter, 0);
    }
  }
}

/** A brick chimney stack standing up through a roof from y0 to y1 (local), with a capping and pots. */
export function chimney(k: RoofKit, x: number, z: number, y0: number, y1: number, sx: number, sz: number, brick: number, pots: number): void {
  k.box(x, (y0 + y1) / 2, z, sx, y1 - y0, sz, brick, 1);
  k.box(x, y1 + 0.06, z, sx + 0.14, 0.12, sz + 0.14, 0x8f8b84, 0);
  for (let i = 0; i < pots; i++) {
    const px = x + (pots === 1 ? 0 : (i / (pots - 1) - 0.5) * (sx - 0.3));
    k.box(px, y1 + 0.32, z, 0.2, 0.42, 0.2, i % 2 ? 0x9c5a3c : 0xa8653f, 0);
    k.box(px, y1 + 0.55, z, 0.24, 0.05, 0.24, 0x8a4f35, 0);
  }
}

/**
 * A barrel vault over a W x L plan (z = length), `rise` high at the crown, `segs` facets, the ends closed
 * in the wall colour, a fascia along both eaves.
 */
export function barrelRoof(k: RoofKit, W: number, L: number, rise: number, segs: number, look: RoofLook, over = 0.3): void {
  const A = W / 2 + over;
  // circle through (-A, 0), (A, 0), (0, rise): centre (0, c), radius r
  const c = (rise * rise - A * A) / (2 * rise);
  const r = rise - c;
  const a0 = Math.atan2(-c, A);
  const pts: [number, number][] = [];
  for (let i = 0; i <= segs; i++) {
    const a = a0 + ((Math.PI - 2 * a0) * i) / segs;
    pts.push([r * Math.cos(a), c + r * Math.sin(a)]);
  }
  const z0 = -L / 2 - over;
  const z1 = L / 2 + over;
  for (let i = 0; i < segs; i++) {
    const [xa, ya] = pts[i];
    const [xb, yb] = pts[i + 1];
    k.slab([[xa, ya, z0], [xb, yb, z0], [xb, yb, z1], [xa, ya, z1]], 0.15, look.cover, look.coverCol, look.trim, look.trim, 0b1010, [0, 1]);
  }
  for (const z of [-L / 2, L / 2]) {
    const zs = Math.sign(z);
    for (let i = 0; i < segs; i++) {
      const [xa, ya] = pts[i];
      const [xb, yb] = pts[i + 1];
      const fa = Math.min(1, W / 2 / A);
      k.face([[xa * fa, Math.max(0, ya - 0.15), z - zs * 0.01], [xb * fa, Math.max(0, yb - 0.15), z - zs * 0.01], [0, 0, z - zs * 0.01]], [0, rise / 3, z - zs], look.wall);
    }
    // the end arch's edge trim
    for (let i = 0; i < segs; i++) k.board([pts[i][0], pts[i][1] + 0.02, z + zs * (over + 0.02)], [pts[i + 1][0], pts[i + 1][1] + 0.02, z + zs * (over + 0.02)], 0.06, 0.22, look.trim);
  }
}

/** Per-cell kits, merged into one mesh each (`build`). */
export class RoofChunks {
  private kits = new Map<string, RoofKit>();
  constructor(readonly cell = 540) {}
  at(x: number, z: number): RoofKit {
    const key = `${Math.floor(x / this.cell)},${Math.floor(z / this.cell)}`;
    let k = this.kits.get(key);
    if (!k) {
      k = new RoofKit();
      this.kits.set(key, k);
    }
    return k;
  }
  get triangles(): number {
    let n = 0;
    for (const k of this.kits.values()) n += k.triangles;
    return n;
  }
  build(material: THREE.Material): THREE.Group {
    const g = new THREE.Group();
    for (const k of this.kits.values()) {
      if (k.triangles === 0) continue;
      const geo = new THREE.BufferGeometry();
      // no normals: the faces are flat and the material shades them flat (flatShading)
      const t = k.take();
      geo.setAttribute('position', new THREE.BufferAttribute(t.pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(t.col, 3, true));
      geo.setAttribute('aCov', new THREE.BufferAttribute(t.cov, 4));
      geo.computeBoundingSphere();
      geo.computeBoundingBox();
      const m = new THREE.Mesh(geo, material);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    }
    return g;
  }
}

/**
 * The covering: clay pan tiles, slate, asphalt shingle, standing seam, corrugated sheet, glazed tiles and
 * glass from the face's slope coordinates (relief by a height bump, per-piece tone, eave dirt, rain streaks,
 * moss on tiles and slate, rust on old sheet); plain faces (type 0) are just their vertex colour. Detail
 * fades out by screen size, so distant roofs are their average colour, not shimmer.
 */
export function roofCoverMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, vertexColors: true, flatShading: true });
  m.name = 'roofCover';
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aCov;\nvarying vec4 vCov;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCov = aCov;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec4 vCov;
        float rH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float rN(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(rH(i), rH(i + vec2(1.0, 0.0)), f.x), mix(rH(i + vec2(0.0, 1.0)), rH(i + vec2(1.0, 1.0)), f.x), f.y);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float rT = floor(vCov.z + 0.5);
        vec2 rUV = vCov.xy;
        float rSeed = vCov.w;
        vec2 rFw = fwidth(rUV) + 1e-5;
        float rDet = 1.0 - smoothstep(0.02, 0.08, max(rFw.x, rFw.y));
        float rHgt = 0.0;
        float rRough = 0.82;
        float rMetal = 0.0;
        // the vertex colours are sRGB bytes: to linear (the colour factor is white)
        diffuseColor.rgb = pow(diffuseColor.rgb, vec3(2.2));
        if (rT > 0.5) {
          vec3 c = diffuseColor.rgb;
          float wet = 0.0;
          if (rT == 1.0 || rT == 6.0) {
            // Pan tiles: a wave across each 0.26 m tile, courses of 0.33 m, each tile its own firing.
            float row = floor(rUV.y / 0.33);
            float fy = fract(rUV.y / 0.33);
            float cu = rUV.x / 0.26;
            float col = floor(cu);
            float wave = 0.5 + 0.5 * cos(6.2832 * cu);
            float tone = rH(vec2(col, row) + rSeed * 13.0);
            c *= 0.8 + 0.38 * tone;
            c *= mix(0.9, mix(0.66, 1.08, wave) * mix(0.72, 1.0, smoothstep(0.0, 0.22, fy)), rDet);
            rHgt = 0.045 * wave + 0.025 * fy;
            rRough = rT == 6.0 ? 0.36 + 0.1 * tone : 0.74 + 0.1 * tone;
            wet = rT == 6.0 ? 0.0 : 1.0;
          } else if (rT == 2.0) {
            // Slate: 0.23 m courses, 0.3 m slates staggered by half, dark joints, each slate its own grey.
            float row = floor(rUV.y / 0.23);
            float fy = fract(rUV.y / 0.23);
            float cu = rUV.x / 0.3 + 0.5 * mod(row, 2.0) + 0.2 * rH(vec2(row, rSeed));
            float col = floor(cu);
            float fu = fract(cu);
            float jw = 0.03 + rFw.x / 0.3;
            float joint = smoothstep(0.0, jw, fu) * smoothstep(0.0, jw, 1.0 - fu);
            float tone = rH(vec2(col, row) + rSeed * 7.0);
            c *= 0.8 + 0.34 * tone;
            c *= mix(0.92, mix(0.5, 1.0, joint) * mix(0.62, 1.0, smoothstep(0.0, 0.16, fy)), rDet);
            rHgt = 0.012 * fy;
            rRough = 0.5 + 0.18 * tone;
            wet = 1.0;
          } else if (rT == 3.0) {
            // Asphalt shingle: 0.2 m courses, three-tab strips, granules, a shadow line under each course.
            float row = floor(rUV.y / 0.2);
            float fy = fract(rUV.y / 0.2);
            float cu = rUV.x / 0.33 + rH(vec2(row, 3.0 + rSeed)) ;
            float col = floor(cu);
            float fu = fract(cu);
            float slot = smoothstep(0.0, 0.02 + rFw.x / 0.33, fu) * smoothstep(0.0, 0.02 + rFw.x / 0.33, 1.0 - fu);
            float tone = rH(vec2(col, row) + rSeed * 3.0);
            float grain = rN(rUV * 60.0);
            c *= 0.84 + 0.24 * tone;
            c *= mix(0.95, mix(0.55, 1.0, max(slot, step(0.55, fy))) * mix(0.6, 1.0, smoothstep(0.0, 0.14, fy)) * (0.88 + 0.24 * grain), rDet);
            rHgt = 0.008 * fy;
            rRough = 0.9;
          } else if (rT == 4.0) {
            // Standing seam: 0.48 m pans, a raised seam down each joint, a faint oil-can ripple.
            float fu = fract(rUV.x / 0.48);
            float seam = 1.0 - smoothstep(0.012, 0.012 + rFw.x, min(fu, 1.0 - fu) * 0.48);
            c *= mix(1.0, mix(1.0, 1.18, seam) * (0.94 + 0.1 * rN(vec2(rUV.x / 0.48, rUV.y * 0.3))), rDet);
            rHgt = 0.025 * seam;
            rRough = 0.42;
            rMetal = 0.55;
          } else if (rT == 5.0) {
            // Corrugated sheet: 0.13 m pitch waves, overlapping sheets every 2.4 m down the slope.
            float wave = 0.5 + 0.5 * sin(6.2832 * rUV.x / 0.13);
            float lap = smoothstep(0.0, 0.06 + rFw.y, fract(rUV.y / 2.4));
            c *= mix(0.95, mix(0.8, 1.1, wave) * mix(0.75, 1.0, lap), rDet);
            rHgt = 0.018 * wave;
            rRough = 0.5;
            rMetal = 0.45;
          } else if (rT == 8.0) {
            // Brick: 0.075 m courses, stretcher bond, mortar joints, each brick its own shade.
            float row = floor(rUV.y / 0.075);
            float fy = fract(rUV.y / 0.075);
            float cu = rUV.x / 0.22 + 0.5 * mod(row, 2.0);
            float fu = fract(cu);
            float mort = min(smoothstep(0.0, 0.1 + rFw.y / 0.075, fy) * smoothstep(0.0, 0.1 + rFw.y / 0.075, 1.0 - fy), smoothstep(0.0, 0.04 + rFw.x / 0.22, fu) * smoothstep(0.0, 0.04 + rFw.x / 0.22, 1.0 - fu));
            float tone = rH(vec2(floor(cu), row) + rSeed * 5.0);
            c *= mix(1.0, 0.82 + 0.3 * tone, rDet);
            c = mix(c, vec3(0.55, 0.53, 0.5) * 0.8, (1.0 - mort) * rDet * 0.75);
            rHgt = 0.004 * mort;
            rRough = 0.9;
          } else if (rT == 9.0) {
            // Weatherboard: 0.18 m boards, each lapping the one below (a shadow line under its edge).
            float fy = fract(rUV.y / 0.18);
            c *= mix(1.0, mix(0.68, 1.0, smoothstep(0.0, 0.16, fy)), rDet);
            rHgt = 0.01 * fy;
            rRough = 0.7;
          } else if (rT == 7.0) {
            // Glazing: 1.2 m panes, glazing bars, a little grime.
            float fu = fract(rUV.x / 1.2);
            float bar = 1.0 - smoothstep(0.02, 0.02 + rFw.x / 1.2, min(fu, 1.0 - fu));
            c = mix(c, vec3(0.06, 0.065, 0.07), bar);
            rRough = mix(0.16, 0.6, bar);
            rMetal = mix(0.1, 0.4, bar);
          }
          // Weathering: dirt at the eaves, rain streaks down the slope, moss on old tiles and slate,
          // rust on old sheet; how much is the building's own (seed).
          float age = fract(rSeed * 7.31) * step(rT, 7.5);
          float eave = 1.0 - smoothstep(0.0, 1.4, rUV.y);
          float streak = rN(vec2(rUV.x * 1.6, rUV.y * 0.1 + rSeed * 50.0));
          float blotch = rN(rUV * 0.45 + rSeed * 91.0);
          c *= 1.0 - (0.16 + 0.14 * age) * eave - 0.14 * age * smoothstep(0.5, 0.85, streak) - 0.05 * (blotch - 0.5);
          if (wet > 0.5) {
            float moss = smoothstep(0.7, 0.95, rN(rUV * 1.3 + rSeed * 17.0) + 0.2 * eave) * smoothstep(0.4, 1.0, age);
            c = mix(c, c * vec3(0.55, 0.68, 0.38), moss * 0.6);
            rRough = mix(rRough, 0.95, moss);
          }
          if (rT == 4.0 || rT == 5.0) {
            float rust = smoothstep(0.7, 1.0, rN(vec2(rUV.x * 2.5, rUV.y * 0.4) + rSeed * 23.0) + 0.25 * eave) * smoothstep(0.3, 1.0, age);
            c = mix(c, vec3(0.32, 0.15, 0.07), rust * 0.45);
            rMetal *= 1.0 - rust;
            rRough = mix(rRough, 0.9, rust);
          }
          diffuseColor.rgb = c;
        }`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (rT > 0.5) roughnessFactor = rRough;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nif (rT > 0.5) metalnessFactor = rMetal;')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        if (rT > 0.5 && rDet > 0.0) {
          float bh = rHgt * rDet;
          vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
          float bx = dFdx(bh), by = dFdy(bh);
          vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
          float det = dot(dpx, r1);
          vec3 grad = sign(det) * (bx * r1 + by * r2);
          normal = normalize(abs(det) * normal - grad);
        }`,
      );
  };
  m.customProgramCacheKey = () => 'roofCover';
  return m;
}

// ---------------------------------------------------------------------------------------------------
// The city's pitched roofs, by building style.

const pick = <T>(a: readonly T[], h: number): T => a[Math.min(a.length - 1, Math.floor(h * a.length))];
const shadeHex = (c: number, k: number): number => {
  const r = Math.min(255, Math.round(((c >> 16) & 255) * k));
  const g = Math.min(255, Math.round(((c >> 8) & 255) * k));
  const b = Math.min(255, Math.round((c & 255) * k));
  return (r << 16) | (g << 8) | b;
};

const SHINGLE = [0x4a4744, 0x5b4a3f, 0x3e4347, 0x5e5650, 0x44403d, 0x6a5444] as const;
const SLATE = [0x3d4045, 0x34373b, 0x474a50, 0x3a3d44] as const;
const PANTILE = [0x8a3e28, 0x7c3a27, 0x94492e, 0x6e3423] as const;
const TERRACOTTA = [0xb5562f, 0xc0643a, 0xa94f2c, 0xc77a4a, 0xb8603c] as const;
const VICTORIAN_TRIM = [0xf2eee4, 0xe8e2d2, 0x2f3d4a, 0x7a2a2a, 0x2e4a3a] as const;
const SHEET = [0x8a9096, 0x7d8590, 0x6f7a74, 0x8c8a82] as const;

/** What the builder needs of a building (structural, so tests can pass plain objects). */
export interface RoofSite {
  style: string;
  box: { minX: number; minZ: number; maxX: number; maxZ: number };
  base: number;
  height: number;
  groundMin: number;
  door: { x: number; z: number; facing: number; side: string };
}

/** Does `buildingRoof` draw a roof for this style (and the flat parapet cap should go)? */
export function hdRoofStyle(style: string): boolean {
  return style === 'victorian' || style === 'canalhouse' || style === 'mansion' || style === 'pagoda' || style === 'warehouse' || style === 'clocktower';
}

/** Hipped-roof height at local (x, z) for walls 2A x 2B and ridge height `rise` (for chimneys). */
export function hipHeight(A: number, B: number, rise: number, x: number, z: number): number {
  const tan = rise / Math.min(A, B);
  return Math.min(rise, tan * Math.min(A - Math.abs(x), B - Math.abs(z)));
}

/**
 * One building's roof into `k` (`hash(k)` a stable 0..1 per building and key, `wall` its drawn wall colour).
 * The frame: on the wall tops, local z out of the front door, local x along the front.
 */
export function buildingRoof(k: RoofKit, b: RoofSite, wall: number, hash: (key: number) => number): void {
  const d = b.door;
  const bx = (b.box.minX + b.box.maxX) / 2;
  const bz = (b.box.minZ + b.box.maxZ) / 2;
  const bw = b.box.maxX - b.box.minX;
  const bd = b.box.maxZ - b.box.minZ;
  const across = d.side === 'x-' || d.side === 'x+';
  const W = across ? bd : bw;
  const L = across ? bw : bd;
  const top = b.base + b.height;
  k.seed = hash(1);
  k.frame(bx, top, bz, d.facing);
  const ground = b.groundMin - top;
  switch (b.style) {
    case 'victorian': {
      // Steep front gable over the street, asphalt shingles, painted barge boards, an attic window.
      const rise = Math.min(5, W * 0.5);
      const trim = pick(VICTORIAN_TRIM, hash(2));
      const look: RoofLook = { cover: COVER.shingle, coverCol: pick(SHINGLE, hash(3)), trim, wall, capCol: 0x3a3634, gutter: trim };
      gableRoof(k, W, L, rise, look, { eave: 0.45, verge0: 0.3, verge1: 0.45, close0: true, close1: true });
      // the gable triangles are weatherboarded like the walls below
      for (const zs of [-1, 1]) {
        const zz = zs * (L / 2 + 0.005);
        k.face([[-W / 2 + 0.05, 0, zz], [W / 2 - 0.05, 0, zz], [0, rise - 0.3, zz]], [0, rise * 0.3, 0], wall, COVER.clapboard);
      }
      // attic window in the front gable: a painted frame, glass, a sill
      const wy = rise * 0.32;
      if (rise * (1 - 0.6 / (W / 2)) - 0.3 > wy + 0.75) {
        k.box(0, wy, L / 2 + 0.06, 0.95, 1.2, 0.12, trim, 0);
        k.box(0, wy + 0.02, L / 2 + 0.1, 0.7, 0.92, 0.06, 0x1d2328, 0, COVER.glass);
        k.box(0, wy - 0.64, L / 2 + 0.12, 1.15, 0.08, 0.2, trim, 0);
      }
      const cx = (hash(4) < 0.5 ? -1 : 1) * W * 0.24;
      chimney(k, cx, -L * 0.22, rise * 0.3, rise * (1 - Math.abs(cx) / (W / 2)) + 1.1, 0.75, 0.6, pick([0x7d4535, 0x8a4b3a, 0x6e3e33], hash(5)), 2);
      break;
    }
    case 'canalhouse': {
      // Ridge back from the stepped gable at the street, slate or pantiles, a plain brick back gable.
      const rise = Math.min(4.4, W * 0.72);
      const tiles = hash(2) < 0.35;
      const look: RoofLook = {
        cover: tiles ? (hash(6) < 0.3 ? COVER.glazed : COVER.clay) : COVER.slate,
        coverCol: tiles ? (hash(6) < 0.3 ? 0x26282b : pick(PANTILE, hash(3))) : pick(SLATE, hash(3)),
        trim: hash(7) < 0.5 ? 0x2b2f2c : 0xe9e5da,
        wall,
        capCol: tiles ? 0x5e2c1f : 0x2c2e31,
        gutter: 0x2a2c2e,
      };
      // the front end stops inside the stepped gable (its copings and finial are buildingDetail's)
      gableRoof(k, W, L, rise, look, { eave: 0.2, verge0: 0.25, verge1: -0.3, close0: true, close1: false, barge1: false });
      k.face([[-W / 2 + 0.05, 0, -L / 2 - 0.005], [W / 2 - 0.05, 0, -L / 2 - 0.005], [0, rise - 0.3, -L / 2 - 0.005]], [0, rise * 0.3, 0], wall, COVER.brick);
      // a chimney stack on the ridge at the back
      chimney(k, 0, -L / 2 + 1.4, rise - 1, rise + 0.9, 0.9, 0.55, shadeHex(wall, 0.9), hash(9) < 0.5 ? 1 : 2);
      break;
    }
    case 'mansion': {
      // A terracotta hip roof on deep eaves, cream fascia and soffits, gutters and downpipes, a chimney.
      const A = W / 2;
      const B = L / 2;
      const rise = Math.min(3.2, Math.min(A, B) * 0.55);
      const tan = rise / Math.min(A, B);
      const e = 0.75;
      const cc = pick(TERRACOTTA, hash(3));
      const look: RoofLook = { cover: COVER.clay, coverCol: cc, trim: 0xf1ece0, wall, capCol: shadeHex(cc, 0.85), gutter: hash(4) < 0.5 ? 0xe6e0d3 : 0x6f4f35 };
      hipRoof(k, [{ a: A + e, b: B + e, y: -e * tan }, { a: Math.max(0, A - B), b: Math.max(0, B - A), y: rise }], look, { pipesTo: ground, wallA: A, wallB: B });
      const cx = (hash(5) < 0.5 ? -1 : 1) * A * 0.45;
      const cz = B * 0.25;
      chimney(k, cx, cz, 0, hipHeight(A, B, rise, cx, cz) + 1.0, 0.8, 0.8, shadeHex(wall, 0.97), 1);
      break;
    }
    case 'pagoda': {
      // Two flared tiers of glazed tiles with turned-up corners, a drum between, a finial.
      const A = W / 2;
      const B = L / 2;
      const s = Math.max(A, B);
      const look: RoofLook = { cover: COVER.glazed, coverCol: 0x2e6b3a, trim: 0x8e1d1a, wall, capCol: 0xb9952f, gutter: 0x8e1d1a };
      hipRoof(k, [
        { a: A + 1.5, b: B + 1.5, y: -0.6, kick: 0.6 },
        { a: A * 0.78, b: B * 0.78, y: 0.9 },
        { a: A * 0.48, b: B * 0.48, y: 2.7 },
      ], look, { gutters: false, capW: 0.2 });
      // the drum: red walls round the top of the lower tier, a carved band
      k.box(0, 2.6 + 0.9, 0, A * 0.96, 1.8, B * 0.96, 0xa3221f, 1);
      k.box(0, 4.45, 0, A * 0.96 + 0.2, 0.25, B * 0.96 + 0.2, 0xb9952f, 0);
      const up: RoofLook = { ...look, coverCol: 0xa3221f, capCol: 0xd1ad3c, trim: 0x2e6b3a };
      const t = Math.min(A, B) * 0.48 * 0.6;
      hipRoof(k, [
        { a: A * 0.48 + 1.1, b: B * 0.48 + 1.1, y: 4.2, kick: 0.45 },
        { a: A * 0.48 * 0.7, b: B * 0.48 * 0.7, y: 5.2 },
        { a: Math.max(0, A * 0.48 * 0.7 - t), b: Math.max(0, B * 0.48 * 0.7 - t), y: 5.2 + Math.min(3, s * 0.3) },
      ], up, { gutters: false, capW: 0.18 });
      const ty = 5.2 + Math.min(3, s * 0.3);
      k.box(0, ty + 0.7, 0, 0.16, 1.4, 0.16, 0xd1ad3c, 1);
      k.box(0, ty + 0.5, 0, 0.45, 0.3, 0.45, 0xd1ad3c, 0);
      break;
    }
    case 'warehouse': {
      // Ridge-and-furrow factory roof (the same three bays as landmarks.ts draws on Low): corrugated or
      // standing-seam sheet, ridge caps, gable ends clad, a valley gutter between bays, and a strip of roof
      // glazing on each back slope; inside cityMesh's parapet.
      const bay = (L - 0.4) / 3;
      const rise = Math.min(2.2, bay * 0.6);
      const len = W - 0.3;
      const sc = pick(SHEET, hash(3));
      const look: RoofLook = { cover: hash(4) < 0.5 ? COVER.corrugated : COVER.seam, coverCol: sc, trim: 0x55595d, wall: sc, capCol: shadeHex(sc, 0.8), gutter: 0x4a4e52 };
      const fx = Math.sin(d.facing);
      const fz = Math.cos(d.facing);
      for (let i = 0; i < 3; i++) {
        const t = (i - 1) * bay;
        // local +x = away from the street, local z along the front
        k.frame(bx - fx * t, top, bz - fz * t, d.facing + Math.PI / 2);
        gableRoof(k, bay, len, rise, look, { eave: 0.06, verge0: 0.08, verge1: 0.08, close0: true, close1: true, gutters: false, thick: 0.12 });
        for (const zs of [-1, 1]) {
          const zz = zs * (len / 2 + 0.005);
          k.face([[-bay / 2 + 0.05, 0, zz], [bay / 2 - 0.05, 0, zz], [0, rise - 0.15, zz]], [0, rise * 0.3, 0], sc, COVER.corrugated, [1, 0]);
        }
        // roof glazing on the back slope: panes lying on the sheet, a frame round them
        const x0 = bay * 0.1;
        const x1 = bay * 0.4;
        const yAt = (x: number) => rise * (1 - x / (bay / 2)) + 0.04;
        const z0 = -len / 2 + 0.6;
        const z1 = len / 2 - 0.6;
        k.face([[x0, yAt(x0), z0], [x1, yAt(x1), z0], [x1, yAt(x1), z1], [x0, yAt(x0), z1]], [bay / 4, -1, 0], 0x2f3a42, COVER.glass, [0, 1]);
        for (const x of [x0, x1]) k.board([x, yAt(x) + 0.05, z0], [x, yAt(x) + 0.05, z1], 0.08, 0.09, 0x3a3e42, 1);
        // valley gutter on the back eave (the last bay's runs along the parapet)
        k.board([bay / 2 + 0.02, -0.02, -len / 2], [bay / 2 + 0.02, -0.02, len / 2], 0.3, 0.12, look.gutter, 0);
      }
      break;
    }
    case 'clocktower': {
      // The spire on the clock stage (landmarks.ts: an 18 m shaft, 0.7 of the plan): slate, eaves, a finial.
      const s = Math.min(W, L) * 0.7;
      k.frame(bx, top + 18, bz, 0);
      k.box(0, -0.2, 0, s + 0.7, 0.4, s + 0.7, 0xcfc4a8, 1);
      const look: RoofLook = { cover: COVER.slate, coverCol: 0x3b4a5a, trim: 0xcfc4a8, wall, capCol: 0x8a7a4a, gutter: 0x8a7a4a };
      hipRoof(k, [{ a: s / 2 + 0.45, b: s / 2 + 0.45, y: 0 }, { a: s * 0.33, b: s * 0.33, y: 1.4 }, { a: 0, b: 0, y: 14 }], look, { gutters: false, capW: 0.12 });
      k.box(0, 14.9, 0, 0.12, 1.8, 0.12, 0xb9952f, 1);
      k.box(0, 15.2, 0, 0.36, 0.36, 0.36, 0xd1ad3c, 0);
      break;
    }
  }
}

/** Pediments over the civic porticos (City Hall, the law courts): low stone gables with raking cornices. */
export function pediment(k: RoofKit, x: number, y: number, z: number, yaw: number, W: number, L: number, rise: number, stone: number): void {
  k.seed = 0.1;
  k.frame(x, y, z, yaw);
  const look: RoofLook = { cover: COVER.plain, coverCol: stone, trim: shadeHex(stone, 0.96), wall: shadeHex(stone, 0.9), capCol: stone, gutter: stone };
  gableRoof(k, W, L, rise, look, { eave: 0.35, verge0: 0, verge1: 0.35, close0: false, close1: true, barge0: false, gutters: false, thick: 0.35 });
  // the raking cornice: a deeper moulding up both front rakes and along the base
  const zf = L / 2 + 0.15;
  const tan = rise / (W / 2);
  for (const s of [-1, 1]) k.board([s * (W / 2 + 0.35), -0.35 * tan + 0.05, zf + 0.25], [0, rise + 0.08, zf + 0.25], 0.5, 0.5, shadeHex(stone, 1.02));
  k.box(0, -0.2, zf + 0.1, W + 0.8, 0.4, 0.7, shadeHex(stone, 1.02), 0);
}

/** The fort's barracks (low corrugated gables) and hangars (barrel vaults). */
export function fortRoof(k: RoofKit, kind: string, x: number, y: number, z: number, w: number, d: number, wall: number, seed: number): void {
  k.seed = seed;
  const along = w >= d;
  const W = along ? d : w;
  const L = along ? w : d;
  k.frame(x, y, z, along ? Math.PI / 2 : 0);
  if (kind === 'barracks') {
    const look: RoofLook = { cover: COVER.corrugated, coverCol: 0x5d6250, trim: 0x44483a, wall, capCol: 0x4a4e40, gutter: 0x3d4036 };
    gableRoof(k, W, L, W * 0.2, look, { eave: 0.45, verge0: 0.3, verge1: 0.3, close0: true, close1: true });
  } else if (kind === 'hangar') {
    const look: RoofLook = { cover: COVER.corrugated, coverCol: 0x6b7060, trim: 0x4a4d40, wall, capCol: 0x55594a, gutter: 0x4a4d40 };
    barrelRoof(k, W, L, W * 0.26, 10, look);
  }
}

/**
 * Every pitched roof in the city (Ultra / desktop High), the civic pediments and the fort's barracks and
 * hangars: chunked meshes, one material.
 */
export function buildRoofsHD(city: City): THREE.Group {
  const chunks = new RoofChunks();
  city.buildings.forEach((b, i) => {
    const d = b.door;
    const fx = Math.sin(d.facing);
    const fz = Math.cos(d.facing);
    const across = d.side === 'x-' || d.side === 'x+';
    const fw = across ? b.box.maxZ - b.box.minZ : b.box.maxX - b.box.minX;
    const k = chunks.at((b.box.minX + b.box.maxX) / 2, (b.box.minZ + b.box.maxZ) / 2);
    const hash = (key: number): number => roofHash(i, 400 + key);
    if (hdRoofStyle(b.style)) buildingRoof(k, b, wallColor(b, i), hash);
    else if (b.style === 'cityhall') {
      const ph = Math.min(13, b.height - 3);
      const pw = Math.min(30, fw * 0.4);
      pediment(k, d.x + fx * 3.2, b.base + 0.6 + ph + 1, d.z + fz * 3.2, d.facing, pw + 1, 4.6, 3.2, 0xf1ead8);
    } else if (b.style === 'courthouse') {
      const ph = Math.min(11, b.height - 3);
      pediment(k, d.x + fx * 3.4, b.base + 0.8 + ph + 1.4, d.z + fz * 3.4, d.facing, fw * 0.45, 5, 3, 0xf1ead8);
    }
  });
  if (city.base) {
    for (const [n, s] of city.base.structures.entries()) {
      if (s.kind !== 'barracks' && s.kind !== 'hangar') continue;
      const x = (s.box.minX + s.box.maxX) / 2;
      const z = (s.box.minZ + s.box.maxZ) / 2;
      fortRoof(chunks.at(x, z), s.kind, x, city.terrain(x, z) + s.h, z, s.box.maxX - s.box.minX, s.box.maxZ - s.box.minZ, s.color, roofHash(n, 77));
    }
  }
  const g = chunks.build(roofCoverMaterial());
  g.name = 'roofsHD';
  return g;
}
