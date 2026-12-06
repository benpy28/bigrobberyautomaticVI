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

/**
 * Split the triangles of an indexed mesh that reach into a room (rooms must not overlap); the parts
 * inside are pushed down to the room's `below`. Triangles clear of every room keep their vertices.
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
  const pos: number[] = [];
  const nor: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  const vertexCount = P.length / 3;
  const addV = (v: V): number => {
    pos.push(v[0], v[1], v[2]);
    nor.push(v[3], v[4], v[5]);
    uvs.push(v[6], v[7]);
    return vertexCount + pos.length / 3 - 1;
  };
  const emit = (poly: V[]) => {
    if (poly.length < 3 || area(poly) < 1e-6) return;
    const ids = poly.map(addV);
    for (let k = 1; k + 1 < ids.length; k++) idx.push(ids[0], ids[k], ids[k + 1]);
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
      idx.push(a, b, c);
      continue;
    }
    // Peel each room off the polygon: what's outside goes on to the next room, what's inside is lowered.
    let outside: V[][] = [[vert(a), vert(b), vert(c)]];
    for (const ri of near) {
      const r = rooms[ri];
      const next: V[][] = [];
      for (const poly of outside) {
        const [left, rest0] = split(poly, 0, r.minX);
        const [rest1, right] = split(rest0, 0, r.maxX);
        const [front, rest2] = split(rest1, 2, r.minZ);
        const [inside, back] = split(rest2, 2, r.maxZ);
        for (const o of [left, right, front, back]) if (o.length) next.push(o);
        if (inside.length) {
          // (Copies: a vertex on the wall line is shared with the piece outside.)
          emit(inside.map((v) => [v[0], Math.min(v[1], r.below), ...v.slice(2)]));
        }
      }
      outside = next;
    }
    for (const o of outside) emit(o);
  }
  const position = new Float32Array(P.length + pos.length);
  position.set(P);
  position.set(pos, P.length);
  const normal = new Float32Array(N.length + nor.length);
  normal.set(N);
  normal.set(nor, N.length);
  const uv = new Float32Array(UV.length + uvs.length);
  uv.set(UV);
  uv.set(uvs, UV.length);
  return { position, normal, uv, index: Uint32Array.from(idx) };
}
