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
 */
export function cutRooms(mesh: CutMesh, rooms: readonly Room[]): CutMesh {
  return cutGround(mesh, rooms, []);
}

/** Cut water out of the ground along its exact outlines (see cutGround). */
export function cutWater(mesh: CutMesh, waters: readonly WaterCut[]): CutMesh {
  return cutGround(mesh, [], waters);
}

/** A body of water to cut out of the ground: its exact outline (islands as holes) and how low its bed is. */
export interface WaterCut {
  /** Outer ring, then the islands (x, z points, either winding). */
  rings: readonly (readonly { x: number; z: number }[])[];
  /** The ground inside the outline is kept at or below this height (the channel / lake bed). */
  below: number;
  /**
   * A natural shore (lakes and ponds: no quay wall): the ground mesh is pinned to this height (the
   * waterline) along the outline, on both sides, so the bank runs into the water with no step. The
   * terrain itself falls to the water there (lakeShore.ts); without it the outline is a step down to
   * the bed, hidden behind a quay wall.
   */
  shore?: number;
  /**
   * Natural shores: lines across the bank and the shallows (offsets of the outline) the ground is also
   * split along, each new point there lifted to `height` (the real terrain), so the 4 m grid follows
   * the bank's profile instead of cutting straight across it.
   */
  contours?: readonly (readonly { x: number; z: number }[])[];
  height?: (x: number, z: number) => number;
}

/** Even-odd test over every ring (outer + islands): inside the water. */
function inRings(rings: WaterCut['rings'], x: number, z: number): boolean {
  let inside = false;
  for (const poly of rings) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i];
      const b = poly[j];
      if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
    }
  }
  return inside;
}

/** Split a convex polygon by the line through (ax, az) with normal (nx, nz): [negative side, positive side]. */
function splitLine(poly: V[], ax: number, az: number, nx: number, nz: number): [V[], V[]] {
  const lo: V[] = [];
  const hi: V[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    let da = (a[0] - ax) * nx + (a[2] - az) * nz;
    let db = (b[0] - ax) * nx + (b[2] - az) * nz;
    // (a corner within a micron of the line is on it: no sliver pieces)
    if (Math.abs(da) < 1e-6) da = 0;
    if (Math.abs(db) < 1e-6) db = 0;
    if (da <= 0) lo.push(a);
    if (da >= 0) hi.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const p = lerpV(a, b, da / (da - db));
      lo.push(p);
      hi.push(p);
    }
  }
  return [lo.length >= 3 ? lo : [], hi.length >= 3 ? hi : []];
}

/**
 * Cut the ground under building rooms and under the water, in one pass.
 *
 * Rooms (must not overlap): every triangle reaching into one is split along its walls and the pieces
 * inside are pushed down to its `below`.
 *
 * Water: lowering only the grid vertices inside it (as the ground used to) left every 4 m triangle that
 * crossed an outline sloping from the bed up to the bank: the land beside a quay or a lake shore sank
 * by up to the bed's depth within a cell of the water, so the bank sat below the water's surface (the
 * water's edge hung in the air, hidden only where a quay wall happened to cover it) and the bushes,
 * trees and street furniture placed on the real terrain there floated. Now a triangle an outline crosses
 * is split along every outline segment that crosses it (each final piece is then wholly in or out of the
 * water): the pieces in the water are lowered to its bed, the pieces outside keep the triangle's own
 * un-lowered surface, so the bank is the terrain right up to the water's edge. The step at the edge is
 * behind the quay wall the renderer stands on the outline. The input holds the un-lowered terrain.
 *
 * Memory (this runs while the city is built, on phones too): one pass, written straight into growing
 * typed arrays, and the pieces share vertices: an original grid vertex a piece keeps is reused as it is
 * (one in the water is lowered in place), and new vertices (split points, lowered copies inside a room)
 * are merged by position (same x, z to the millimetre and the same height), so the six triangles round
 * a lowered grid vertex share one copy instead of six. Same surface as splitting every triangle on its own.
 */
export function cutGround(mesh: CutMesh, rooms: readonly Room[], waters: readonly WaterCut[]): CutMesh {
  const { position: P, normal: N, uv: UV, index: I } = mesh;
  const key = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);
  // Rooms in a coarse grid for lookup.
  const CELL = 32;
  const grid = new Map<number, number[]>();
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
  // Water outline segments in a finer grid: water index, ax, az, bx, bz each.
  const WCELL = 8;
  const segs: number[] = [];
  const segGrid = new Map<number, number[]>();
  const boxes = waters.map(() => ({ minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity }));
  // (a contour's segments are stored with -(water + 1): they only split, they bound nothing)
  waters.forEach((w, wi) => {
    const bx = boxes[wi];
    const lines = w.contours ? [...w.rings.map((r) => ({ r, c: false })), ...w.contours.map((r) => ({ r, c: true }))] : w.rings.map((r) => ({ r, c: false }));
    for (const { r: ring, c: contour } of lines) {
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i];
        const b = ring[(i + 1) % ring.length];
        if (!contour) {
          bx.minX = Math.min(bx.minX, a.x);
          bx.maxX = Math.max(bx.maxX, a.x);
          bx.minZ = Math.min(bx.minZ, a.z);
          bx.maxZ = Math.max(bx.maxZ, a.z);
        }
        if (Math.hypot(b.x - a.x, b.z - a.z) < 1e-6) continue;
        const s = segs.length / 5;
        segs.push(contour ? -(wi + 1) : wi, a.x, a.z, b.x, b.z);
        for (let cx = Math.floor(Math.min(a.x, b.x) / WCELL); cx <= Math.floor(Math.max(a.x, b.x) / WCELL); cx++) {
          for (let cz = Math.floor(Math.min(a.z, b.z) / WCELL); cz <= Math.floor(Math.max(a.z, b.z) / WCELL); cz++) {
            const k = key(cx, cz);
            let l = segGrid.get(k);
            if (!l) segGrid.set(k, (l = []));
            l.push(s);
          }
        }
      }
    }
  });
  // Water boxes in a coarse grid, for point tests.
  const BCELL = 64;
  const boxGrid = new Map<number, number[]>();
  boxes.forEach((b, wi) => {
    for (let cx = Math.floor(b.minX / BCELL); cx <= Math.floor(b.maxX / BCELL); cx++) {
      for (let cz = Math.floor(b.minZ / BCELL); cz <= Math.floor(b.maxZ / BCELL); cz++) {
        const k = key(cx, cz);
        let l = boxGrid.get(k);
        if (!l) boxGrid.set(k, (l = []));
        l.push(wi);
      }
    }
  });
  const waterOf = (x: number, z: number): number => {
    const l = boxGrid.get(key(Math.floor(x / BCELL), Math.floor(z / BCELL)));
    if (l) for (const wi of l) {
      const b = boxes[wi];
      if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ && inRings(waters[wi].rings, x, z)) return wi;
    }
    return -1;
  };
  const hasShore = waters.some((w) => w.shore !== undefined);
  const vertexCount = P.length / 3;
  const extra = Math.max(64, Math.ceil(vertexCount * 0.25));
  const pos = new Grow(new Float32Array(P.length + extra * 3));
  pos.a.set(P);
  pos.n = P.length;
  // A grid vertex in the water is lowered to its bed in place.
  if (waters.length) {
    for (let i = 0; i < vertexCount; i++) {
      const wi = waterOf(P[i * 3], P[i * 3 + 2]);
      if (wi >= 0) pos.a[i * 3 + 1] = Math.min(P[i * 3 + 1], waters[wi].below);
    }
  }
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
  // The triangle being cut: its corners (as `vert` made them, un-lowered) and their indices.
  /** The natural-shore water whose lines cut the current triangle (-1: none). */
  let natural = -1;
  const corner: V[] = [[], [], []];
  const cornerId = [0, 0, 0];
  const ids: number[] = [];
  // Is a split point on the outline of a water with a natural shore (one of the segments cutting this triangle)?
  const shoreAt = (v: V): number | null => {
    // (on an outline and a contour at once: the waterline)
    let contour: number | null = null;
    for (const sIdx of nearSeg) {
      const o = sIdx * 5;
      const code = segs[o];
      const w = waters[code >= 0 ? code : -code - 1];
      if (w.shore === undefined) continue;
      const ax = segs[o + 1];
      const az = segs[o + 2];
      const ex = segs[o + 3] - ax;
      const ez = segs[o + 4] - az;
      const l2 = ex * ex + ez * ez;
      const t = Math.max(0, Math.min(1, ((v[0] - ax) * ex + (v[2] - az) * ez) / l2));
      const dx = v[0] - (ax + ex * t);
      const dz = v[2] - (az + ez * t);
      if (dx * dx + dz * dz < 1e-8) {
        if (code >= 0) return w.shore;
        if (w.height) contour = w.height(v[0], v[2]);
      }
    }
    return contour;
  };
  // Which of the triangle's own edges (shared with the next triangle) is a point on (-1: inside)?
  const edgeOf = (v: V): number => {
    for (let k = 0; k < 3; k++) {
      const a = corner[k];
      const b = corner[(k + 1) % 3];
      const ex = b[0] - a[0];
      const ez = b[2] - a[2];
      if (Math.abs(ex * (v[2] - a[2]) - ez * (v[0] - a[0])) < 1e-6 * Math.hypot(ex, ez)) return k;
    }
    return -1;
  };
  // A point on edge k that no shore line pins: between the points along that edge both triangles have
  // (its corners as drawn, and where shore lines really cross it, at their pinned heights), in a straight
  // line, which is what the next triangle draws there if it isn't split at this point.
  const alongEdge = (v: V, k: number): number => {
    const a = corner[k];
    const b = corner[(k + 1) % 3];
    const ex = b[0] - a[0];
    const ez = b[2] - a[2];
    const l2 = ex * ex + ez * ez;
    const t = ((v[0] - a[0]) * ex + (v[2] - a[2]) * ez) / l2;
    let t0 = 0;
    let y0 = pos.a[cornerId[k] * 3 + 1];
    let t1 = 1;
    let y1 = pos.a[cornerId[(k + 1) % 3] * 3 + 1];
    for (const sIdx of nearSeg) {
      const o = sIdx * 5;
      const code = segs[o];
      const w = waters[code >= 0 ? code : -code - 1];
      if (w.shore === undefined) continue;
      const sx = segs[o + 1];
      const sz = segs[o + 2];
      const dx = segs[o + 3] - sx;
      const dz = segs[o + 4] - sz;
      const den = ex * dz - ez * dx;
      const take = (u: number) => {
        if (u <= 0 || u >= 1) return;
        const px = a[0] + ex * u;
        const pz = a[2] + ez * u;
        const py = shoreAt([px, 0, pz]);
        if (py === null) return;
        if (u <= t && u > t0) {
          t0 = u;
          y0 = py;
        } else if (u >= t && u < t1) {
          t1 = u;
          y1 = py;
        }
      };
      if (Math.abs(den) < 1e-9 * Math.sqrt(l2 * (dx * dx + dz * dz))) {
        // A shore line lying along the edge: its ends on it are shared points.
        if (Math.abs(ex * (sz - a[2]) - ez * (sx - a[0])) > 1e-6 * Math.sqrt(l2)) continue;
        take(((sx - a[0]) * ex + (sz - a[2]) * ez) / l2);
        take(((sx + dx - a[0]) * ex + (sz + dz - a[2]) * ez) / l2);
        continue;
      }
      const u = ((sx - a[0]) * dz - (sz - a[2]) * dx) / den; // along the edge
      const r = ((sx - a[0]) * ez - (sz - a[2]) * ex) / den; // along the shore line
      if (r < -1e-9 || r > 1 + 1e-9) continue;
      take(u);
    }
    return t1 - t0 > 1e-9 ? y0 + ((y1 - y0) * (t - t0)) / (t1 - t0) : y0;
  };
  // Near a natural shore: a point on its outline sits at the waterline and one on a contour on the terrain
  // (the next triangle splits there too); another point inside the triangle takes the real ground (the
  // bank, or the bed in the water), never through the waterline; one on the triangle's edge stays in line
  // with the points both triangles share along that edge, so no crack opens.
  const vertexId = (v: V, below: number): number => {
    let y = Math.min(v[1], below);
    if (natural >= 0) {
      const pin = shoreAt(v);
      if (pin !== null) y = pin;
      else {
        const k = edgeOf(v);
        if (k >= 0) y = alongEdge(v, k);
        else {
          const w = waters[natural];
          const h = w.height ? w.height(v[0], v[2]) : y;
          y = waterOf(v[0], v[2]) === natural ? Math.min(h, w.shore!) : Math.max(h, w.shore!);
        }
      }
    }
    for (let k = 0; k < 3; k++) {
      const c = corner[k];
      if (v === c || (v[0] === c[0] && v[2] === c[2])) {
        // (the corner as it is in the output: lowered in place if it is in the water)
        if (Math.abs(pos.a[cornerId[k] * 3 + 1] - y) < 1e-6) return cornerId[k];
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
  // Which water cells hold any outline, as a dense mask over the mesh (most triangles are far from the
  // water: one typed-array read each instead of map lookups).
  let gx0 = Infinity;
  let gz0 = Infinity;
  let gx1 = -Infinity;
  let gz1 = -Infinity;
  if (waters.length) {
    for (let i = 0; i < vertexCount; i++) {
      gx0 = Math.min(gx0, P[i * 3]);
      gx1 = Math.max(gx1, P[i * 3]);
      gz0 = Math.min(gz0, P[i * 3 + 2]);
      gz1 = Math.max(gz1, P[i * 3 + 2]);
    }
  }
  const mx0 = waters.length ? Math.floor(gx0 / WCELL) : 0;
  const mz0 = waters.length ? Math.floor(gz0 / WCELL) : 0;
  const mw = waters.length ? Math.floor(gx1 / WCELL) - mx0 + 1 : 0;
  const mh = waters.length ? Math.floor(gz1 / WCELL) - mz0 + 1 : 0;
  const mask = new Uint8Array(mw * mh);
  for (let cx = 0; cx < mw; cx++) for (let cz = 0; cz < mh; cz++) if (segGrid.has(key(cx + mx0, cz + mz0))) mask[cx + cz * mw] = 1;
  const near: number[] = [];
  const nearSeg: number[] = [];
  let stamp = 0;
  const seen = new Uint32Array(segs.length / 5);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t];
    const b = I[t + 1];
    const c = I[t + 2];
    const x0 = Math.min(P[a * 3], P[b * 3], P[c * 3]);
    const x1 = Math.max(P[a * 3], P[b * 3], P[c * 3]);
    const z0 = Math.min(P[a * 3 + 2], P[b * 3 + 2], P[c * 3 + 2]);
    const z1 = Math.max(P[a * 3 + 2], P[b * 3 + 2], P[c * 3 + 2]);
    near.length = 0;
    if (rooms.length) {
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
    }
    // Water outline segments whose line passes between the corners.
    nearSeg.length = 0;
    if (mw) {
      let any = 0;
      for (let cx = Math.floor(x0 / WCELL) - mx0; cx <= Math.floor(x1 / WCELL) - mx0 && !any; cx++) {
        for (let cz = Math.floor(z0 / WCELL) - mz0; cz <= Math.floor(z1 / WCELL) - mz0; cz++) any |= mask[cx + cz * mw];
      }
      if (any) {
        stamp++;
        for (let cx = Math.floor(x0 / WCELL); cx <= Math.floor(x1 / WCELL); cx++) {
          for (let cz = Math.floor(z0 / WCELL); cz <= Math.floor(z1 / WCELL); cz++) {
            const l = segGrid.get(key(cx, cz));
            if (!l) continue;
            for (const s of l) {
              if (seen[s] === stamp) continue;
              seen[s] = stamp;
              const o = s * 5;
              if (Math.max(segs[o + 1], segs[o + 3]) < x0 || Math.min(segs[o + 1], segs[o + 3]) > x1 || Math.max(segs[o + 2], segs[o + 4]) < z0 || Math.min(segs[o + 2], segs[o + 4]) > z1) continue;
              const ex = segs[o + 3] - segs[o + 1];
              const ez = segs[o + 4] - segs[o + 2];
              const sa = (P[a * 3] - segs[o + 1]) * ez - (P[a * 3 + 2] - segs[o + 2]) * ex;
              const sb = (P[b * 3] - segs[o + 1]) * ez - (P[b * 3 + 2] - segs[o + 2]) * ex;
              const sc = (P[c * 3] - segs[o + 1]) * ez - (P[c * 3 + 2] - segs[o + 2]) * ex;
              if ((sa > 0 && sb > 0 && sc > 0) || (sa < 0 && sb < 0 && sc < 0)) continue;
              nearSeg.push(s);
            }
          }
        }
      }
    }
    natural = -1;
    if (hasShore) {
      for (const sIdx of nearSeg) {
        const code = segs[sIdx * 5];
        const wi = code >= 0 ? code : -code - 1;
        if (waters[wi].shore !== undefined) {
          natural = wi;
          break;
        }
      }
    }
    if (!near.length && !nearSeg.length) {
      // Clear of the rooms, and no outline crosses it: wholly dry or wholly in one water (lowered in place).
      idx.push3(a, b, c);
      continue;
    }
    corner[0] = vert(a);
    corner[1] = vert(b);
    corner[2] = vert(c);
    cornerId[0] = a;
    cornerId[1] = b;
    cornerId[2] = c;
    let outside: V[][] = [[corner[0], corner[1], corner[2]]];
    if (nearSeg.length) {
      for (const s of nearSeg) {
        const o = s * 5;
        const ax = segs[o + 1];
        const az = segs[o + 2];
        const len = Math.hypot(segs[o + 3] - ax, segs[o + 4] - az);
        const nx = -(segs[o + 4] - az) / len;
        const nz = (segs[o + 3] - ax) / len;
        const cutDone: V[][] = [];
        for (const p of outside) {
          const [lo, hi] = splitLine(p, ax, az, nx, nz);
          if (lo.length) cutDone.push(lo);
          if (hi.length) cutDone.push(hi);
        }
        outside = cutDone;
      }
      // No outline crosses a piece now: each is wholly in one water (lowered to its bed) or dry.
      const dry: V[][] = [];
      for (const p of outside) {
        let sx = 0;
        let sz = 0;
        for (const v of p) {
          sx += v[0];
          sz += v[2];
        }
        const wi = waterOf(sx / p.length, sz / p.length);
        if (wi >= 0) emit(p, waters[wi].below);
        else dry.push(p);
      }
      outside = dry;
    }
    // Peel each room off the polygons: what's outside goes on to the next room, what's inside is lowered.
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
