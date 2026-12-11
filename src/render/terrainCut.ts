/**
 * Cutting the ground mesh round building rooms (pure, no Three.js, so it can be tested in Node).
 *
 * A building's floor is the street level at its front door, and on a hillside the ground climbs
 * behind it. The terrain is a 4 m grid, so lowering only the grid vertices that fall inside a room
 * left the triangles between a vertex inside and one outside the walls sloping up through the
 * floor (on a steep lot, over most of the room). Here every triangle that reaches into a room is
 * split along the room's walls: the pieces inside are lowered under the floor, the pieces outside
 * keep the exact terrain surface (they lie in the original triangle's plane, so nothing moves
 * outside and no gap opens against the walls).
 */

export interface Room {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** The ground inside is kept at or below this height. */
  below: number;
}

export interface CutMesh {
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  index: Uint32Array;
}

/** A vertex while splitting: x, y, z, nx, ny, nz, u, v. */
type V = number[];

function lerpV(a: V, b: V, t: number): V {
  const o = new Array<number>(8);
  for (let k = 0; k < 8; k++) o[k] = a[k] + (b[k] - a[k]) * t;
  return o;
}

/** Split a convex polygon by the line coord(axis) = c: [part below c, part above c]. */
function split(poly: V[], axis: 0 | 2, c: number): [V[], V[]] {
  const lo: V[] = [];
  const hi: V[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = a[axis] - c;
    const db = b[axis] - c;
    if (da <= 0) lo.push(a);
    if (da >= 0) hi.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const p = lerpV(a, b, da / (da - db));
      p[axis] = c;
      lo.push(p);
      hi.push(p);
    }
  }
  return [lo.length >= 3 ? lo : [], hi.length >= 3 ? hi : []];
}

/** Polygon area in xz (to drop slivers). */
function area(poly: V[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    s += a[0] * b[2] - b[0] * a[2];
  }
  return Math.abs(s) / 2;
}

/** A Float32Array / Uint32Array that grows by doubling (no JS number arrays: those cost 8+ bytes a value). */
class Grow<T extends Float32Array | Uint32Array> {
  n = 0;
  constructor(public a: T) {}
  push3(x: number, y: number, z: number): void {
    if (this.n + 3 > this.a.length) this.grow();
    this.a[this.n++] = x;
    this.a[this.n++] = y;
    this.a[this.n++] = z;
  }
  push2(x: number, y: number): void {
    if (this.n + 2 > this.a.length) this.grow();
    this.a[this.n++] = x;
    this.a[this.n++] = y;
  }
  private grow(): void {
    const b = new (this.a.constructor as new (n: number) => T)(Math.max(64, this.a.length * 2));
    b.set(this.a);
    this.a = b;
  }
  /** The filled part, in an array of exactly that size. */
  done(): T {
    return this.n === this.a.length ? this.a : (this.a.slice(0, this.n) as T);
  }
}

/** Dedupe key for a new vertex: x and z to the millimetre (within +-8 km), as one exact integer. */
const QOFF = 1 << 23;
function vkey(x: number, z: number): number {
  return (Math.round(x * 1000) + QOFF) * (1 << 24) + (Math.round(z * 1000) + QOFF);
}

/**
 * Split the triangles of an indexed mesh that reach into a room (rooms must not overlap); the parts
 * inside are pushed down to the room's `below`. Triangles clear of every room keep their vertices.
 *
 * Memory (this runs while the city is built, on phones too): the output is written straight into
 * growing typed arrays, and the pieces share vertices: an original grid vertex a piece keeps is reused
 * as it is, and new vertices (split points on the walls, lowered copies inside a room) are merged by
 * position (same x, z to the millimetre and the same height), so the six triangles round a lowered
 * grid vertex share one copy instead of six. Same surface as splitting every triangle on its own.
 */
export function cutRooms(mesh: CutMesh, rooms: readonly Room[]): CutMesh {
  const { position: P, normal: N, uv: UV, index: I } = mesh;
  // Rooms in a coarse grid for lookup.
  const CELL = 32;
  const grid = new Map<number, number[]>();
  const key = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);
  rooms.forEach((r, i) => {
    for (let cx = Math.floor(r.minX / CELL); cx <= Math.floor(r.maxX / CELL); cx++) {
      for (let cz = Math.floor(r.minZ / CELL); cz <= Math.floor(r.maxZ / CELL); cz++) {
        const k = key(cx, cz);
        let l = grid.get(k);
        if (!l) grid.set(k, (l = []));
        l.push(i);
      }
    }
  });
  const vertexCount = P.length / 3;
  const extra = Math.max(64, Math.ceil(vertexCount * 0.25));
  const pos = new Grow(new Float32Array(P.length + extra * 3));
  pos.a.set(P);
  pos.n = P.length;
  const nor = new Grow(new Float32Array(N.length + extra * 3));
  nor.a.set(N);
  nor.n = N.length;
  const uvs = new Grow(new Float32Array(UV.length + extra * 2));
  uvs.a.set(UV);
  uvs.n = UV.length;
  const idx = new Grow(new Uint32Array(Math.ceil(I.length * 1.2) + 64));
  // New vertices by position: first index, then a chain through `next` for other heights at the same x, z.
  const first = new Map<number, number>();
  let next = new Int32Array(extra);
  const newVertex = (v: V, y: number): number => {
    const k = vkey(v[0], v[2]);
    const f = first.get(k);
    for (let i = f ?? -1; i >= 0; i = next[i - vertexCount]) if (Math.abs(pos.a[i * 3 + 1] - y) < 1e-4) return i;
    const id = pos.n / 3;
    pos.push3(v[0], y, v[2]);
    nor.push3(v[3], v[4], v[5]);
    uvs.push2(v[6], v[7]);
    const slot = id - vertexCount;
    if (slot >= next.length) {
      const b = new Int32Array(next.length * 2);
      b.set(next);
      next = b;
    }
    next[slot] = f ?? -1;
    first.set(k, id);
    return id;
  };
  // The triangle being cut: its corners (as `vert` made them) and their indices.
  const corner: V[] = [[], [], []];
  const cornerId = [0, 0, 0];
  const ids: number[] = [];
  const vertexId = (v: V, below: number): number => {
    const y = Math.min(v[1], below);
    for (let k = 0; k < 3; k++) {
      const c = corner[k];
      if (v === c || (v[0] === c[0] && v[2] === c[2] && v[1] === c[1])) {
        if (y === c[1]) return cornerId[k];
        break;
      }
    }
    return newVertex(v, y);
  };
  const emit = (poly: V[], below = Infinity) => {
    if (poly.length < 3 || area(poly) < 1e-6) return;
    ids.length = 0;
    for (const v of poly) ids.push(vertexId(v, below));
    for (let k = 1; k + 1 < ids.length; k++) idx.push3(ids[0], ids[k], ids[k + 1]);
  };
  const vert = (i: number): V => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2], N[i * 3], N[i * 3 + 1], N[i * 3 + 2], UV[i * 2], UV[i * 2 + 1]];
  const near: number[] = [];
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t];
    const b = I[t + 1];
    const c = I[t + 2];
    const x0 = Math.min(P[a * 3], P[b * 3], P[c * 3]);
    const x1 = Math.max(P[a * 3], P[b * 3], P[c * 3]);
    const z0 = Math.min(P[a * 3 + 2], P[b * 3 + 2], P[c * 3 + 2]);
    const z1 = Math.max(P[a * 3 + 2], P[b * 3 + 2], P[c * 3 + 2]);
    near.length = 0;
    for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
      for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
        const l = grid.get(key(cx, cz));
        if (!l) continue;
        for (const ri of l) {
          const r = rooms[ri];
          if (r.maxX <= x0 || r.minX >= x1 || r.maxZ <= z0 || r.minZ >= z1 || near.includes(ri)) continue;
          near.push(ri);
        }
      }
    }
    if (!near.length) {
      idx.push3(a, b, c);
      continue;
    }
    corner[0] = vert(a);
    corner[1] = vert(b);
    corner[2] = vert(c);
    cornerId[0] = a;
    cornerId[1] = b;
    cornerId[2] = c;
    // Peel each room off the polygon: what's outside goes on to the next room, what's inside is lowered.
    let outside: V[][] = [[corner[0], corner[1], corner[2]]];
    for (const ri of near) {
      const r = rooms[ri];
      const nextOut: V[][] = [];
      for (const poly of outside) {
        const [left, rest0] = split(poly, 0, r.minX);
        const [rest1, right] = split(rest0, 0, r.maxX);
        const [front, rest2] = split(rest1, 2, r.minZ);
        const [inside, back] = split(rest2, 2, r.maxZ);
        for (const o of [left, right, front, back]) if (o.length) nextOut.push(o);
        if (inside.length) emit(inside, r.below);
      }
      outside = nextOut;
    }
    for (const o of outside) emit(o);
  }
  return { position: pos.done(), normal: nor.done(), uv: uvs.done(), index: idx.done() };
}
