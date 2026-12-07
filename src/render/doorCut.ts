/**
 * Cutting a car's doors out of its body (pure geometry, no three.js, no DOM).
 *
 * A body is triangle soup (vehicleLoft.ts `Tris`). A door is a region of body space given as a few
 * scalar fields, all > 0 inside: the door's front and rear shut lines, its bottom edge, the arcs it
 * keeps clear of the wheel openings, the top of its window frame. `splitSoup` clips every triangle
 * against those fields (Sutherland-Hodgman, attributes interpolated along the edges), so the door's
 * skin is exactly the body's own surface: same outline, curvature, normals and paint data. The cut
 * pieces then go back into the body in an order that lets one draw range leave the door out.
 *
 * `DoorShape` is the outline of the door's lower panel in the side view (z, y): the region between
 * its shut lines, above its bottom edge and the arch arcs, up to the belt line. The renderer extrudes
 * it into the door's edges and inner card and the opening's jambs.
 */

/** Triangle soup with per-vertex attributes (the shape of vehicleLoft.ts `Tris`). */
export interface Soup {
  pos: number[];
  nrm: number[];
  uv: number[];
  win: number[];
  win2: number[];
}

/** A region test: > 0 inside. */
export type Field = (x: number, y: number, z: number) => number;

export function emptySoup(): Soup {
  return { pos: [], nrm: [], uv: [], win: [], win2: [] };
}

/** Vertices in a soup. */
export function soupCount(t: Soup): number {
  return t.pos.length / 3;
}

/** Append `b` to `a` (in place). */
export function appendSoup(a: Soup, b: Soup): void {
  for (const k of ['pos', 'nrm', 'uv', 'win', 'win2'] as const) {
    const src = b[k];
    const dst = a[k];
    for (let i = 0; i < src.length; i++) dst.push(src[i]);
  }
}

// A vertex as 10 numbers: position, normal, uv, win, win2.
type V = number[];

function vertexOf(t: Soup, i: number): V {
  return [t.pos[i * 3], t.pos[i * 3 + 1], t.pos[i * 3 + 2], t.nrm[i * 3], t.nrm[i * 3 + 1], t.nrm[i * 3 + 2], t.uv[i * 2] ?? 0, t.uv[i * 2 + 1] ?? 0, t.win[i] ?? -1, t.win2[i] ?? -1];
}

function lerpV(a: V, b: V, t: number): V {
  const o: V = new Array(10);
  for (let k = 0; k < 10; k++) o[k] = a[k] + (b[k] - a[k]) * t;
  const l = Math.hypot(o[3], o[4], o[5]) || 1;
  o[3] /= l;
  o[4] /= l;
  o[5] /= l;
  return o;
}

function pushV(t: Soup, v: V): void {
  t.pos.push(v[0], v[1], v[2]);
  t.nrm.push(v[3], v[4], v[5]);
  t.uv.push(v[6], v[7]);
  t.win.push(v[8]);
  t.win2.push(v[9]);
}

function area2(a: V, b: V, c: V): number {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
}

/** Fan a convex polygon into triangles (winding kept). */
function emitPoly(t: Soup, p: V[]): void {
  for (let i = 1; i + 1 < p.length; i++) {
    if (area2(p[0], p[i], p[i + 1]) < 1e-12) continue;
    pushV(t, p[0]);
    pushV(t, p[i]);
    pushV(t, p[i + 1]);
  }
}

/** Split a convex polygon by a field: [inside part, outside part] (either may be empty). */
function clip(p: V[], f: Field): [V[], V[]] {
  const n = p.length;
  const fv = p.map((v) => f(v[0], v[1], v[2]));
  const inside: V[] = [];
  const outside: V[] = [];
  for (let i = 0; i < n; i++) {
    const a = p[i];
    const b = p[(i + 1) % n];
    const fa = fv[i];
    const fb = fv[(i + 1) % n];
    if (fa > 0) inside.push(a);
    else outside.push(a);
    if (fa > 0 !== fb > 0) {
      const c = lerpV(a, b, fa / (fa - fb));
      inside.push(c);
      outside.push(c);
    }
  }
  return [inside.length >= 3 ? inside : [], outside.length >= 3 ? outside : []];
}

/**
 * Split a soup into the triangles inside the region (every field > 0) and the rest. Triangles
 * crossing the boundary are clipped along it; both sides share the new vertices, so the two
 * soups together cover exactly what `t` did (no cracks, no overlap).
 */
export function splitSoup(t: Soup, fields: Field[]): { inside: Soup; outside: Soup } {
  const inside = emptySoup();
  const outside = emptySoup();
  const n = soupCount(t);
  const fa = new Float64Array(fields.length * 3);
  for (let i = 0; i + 2 < n; i += 3) {
    // Quick tests at the corners: wholly out (all corners out on one field) or wholly in.
    let allIn = true;
    let out = false;
    for (let k = 0; k < fields.length && !out; k++) {
      let ins = 0;
      for (let j = 0; j < 3; j++) {
        const v = i + j;
        const f = fields[k](t.pos[v * 3], t.pos[v * 3 + 1], t.pos[v * 3 + 2]);
        fa[k * 3 + j] = f;
        if (f > 0) ins++;
      }
      if (ins === 0) out = true;
      else if (ins < 3) allIn = false;
    }
    const tri = [vertexOf(t, i), vertexOf(t, i + 1), vertexOf(t, i + 2)];
    if (out) {
      for (const v of tri) pushV(outside, v);
      continue;
    }
    if (allIn) {
      for (const v of tri) pushV(inside, v);
      continue;
    }
    let poly: V[] = tri;
    for (const f of fields) {
      const [a, b] = clip(poly, f);
      if (b.length) emitPoly(outside, b);
      poly = a;
      if (!poly.length) break;
    }
    if (poly.length) emitPoly(inside, poly);
  }
  return { inside, outside };
}

// ------------------------------------------------------------------ the door's side-view outline

/** A door's lower panel in side view: shut lines, bottom edge, arch arcs, belt. */
export interface DoorShape {
  /** Front (hinge) and rear shut lines, z0 > z1. */
  z0: number;
  z1: number;
  /** Bottom edge (the sill shut line). */
  yb: number;
  /** Belt line (top of the lower panel). */
  belt: number;
  /** Wheel openings it keeps clear of: [axle z, centre height, radius]. */
  arches: [number, number, number][];
}

/** Bottom of the door at station z: its bottom edge, or the arc round a wheel opening. */
export function doorBottom(s: DoorShape, z: number): number {
  let y = s.yb;
  for (const [az, ay, r] of s.arches) {
    const dz = z - az;
    if (Math.abs(dz) < r) y = Math.max(y, ay + Math.sqrt(r * r - dz * dz));
  }
  return Math.min(y, s.belt - 0.02);
}

/** Inside the door's lower panel (side view)? */
export function inDoor(s: DoorShape, z: number, y: number): boolean {
  return z > s.z1 && z < s.z0 && y < s.belt && y > doorBottom(s, z);
}

/**
 * The door's bottom edge as a polyline (rear to front): flat along the sill, round each wheel
 * opening's arc by angle (so steep parts of the arc get points too), a vertical step where an arc
 * starts above the bottom edge.
 */
export function doorBottomLine(s: DoorShape, step = 0.025): [number, number][] {
  const top = s.belt - 0.02;
  const reach = s.arches.map(([, ay, r]) => (ay + r > s.yb ? Math.sqrt(r * r - Math.max(0, s.yb - ay) ** 2) : -1));
  const breaks = [s.z1, s.z0];
  s.arches.forEach(([az], k) => {
    if (reach[k] > 0) breaks.push(az - reach[k], az + reach[k]);
  });
  const zs = breaks.filter((z) => z >= s.z1 && z <= s.z0).sort((a, b) => a - b);
  const pts: [number, number][] = [];
  const push = (z: number, y: number) => {
    const p: [number, number] = [z, Math.min(y, top)];
    const q = pts[pts.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-5) pts.push(p);
  };
  for (let i = 0; i + 1 < zs.length; i++) {
    const za = zs[i];
    const zb = zs[i + 1];
    if (zb - za < 1e-6) continue;
    const mid = (za + zb) / 2;
    const k = s.arches.findIndex(([az], j) => reach[j] > 0 && Math.abs(mid - az) < reach[j]);
    if (k < 0) {
      const n = Math.max(1, Math.ceil((zb - za) / step));
      for (let j = 0; j <= n; j++) push(za + ((zb - za) * j) / n, s.yb);
      continue;
    }
    const [az, ay, r] = s.arches[k];
    const ta = Math.acos(Math.max(-1, Math.min(1, (za - az) / r)));
    const tb = Math.acos(Math.max(-1, Math.min(1, (zb - az) / r)));
    const n = Math.max(2, Math.ceil((Math.abs(ta - tb) * r) / step));
    for (let j = 0; j <= n; j++) {
      const t = ta + ((tb - ta) * j) / n;
      push(az + r * Math.cos(t), Math.max(s.yb, ay + r * Math.sin(t)));
    }
  }
  return pts;
}

/** Stations along the door (rear to front) for its inner card: even steps plus the bottom line's points. */
export function doorStations(s: DoorShape, step = 0.025): number[] {
  const zs: number[] = [];
  for (let z = s.z1; z < s.z0; z += step) zs.push(z);
  zs.push(s.z0);
  for (const [z] of doorBottomLine(s, step)) zs.push(z);
  const out = zs.filter((z) => z >= s.z1 - 1e-9 && z <= s.z0 + 1e-9).sort((a, b) => a - b);
  return out.filter((z, i) => i === 0 || z - out[i - 1] > 0.004);
}

/**
 * The outline as a polyline in (z, y), walked rear-top -> rear-bottom -> along the bottom ->
 * front-bottom -> front-top (the open top at the belt is not included).
 */
export function doorOutline(s: DoorShape, step = 0.025): [number, number][] {
  const bottom = doorBottomLine(s, step);
  const pts: [number, number][] = [];
  const edge = (z: number, ya: number, yb: number) => {
    const n = Math.max(1, Math.ceil(Math.abs(yb - ya) / step));
    for (let i = 0; i < n; i++) pts.push([z, ya + ((yb - ya) * i) / n]);
  };
  edge(s.z1, s.belt, bottom[0][1]);
  pts.push(...bottom);
  const last = bottom[bottom.length - 1];
  edge(s.z0, last[1], s.belt);
  pts.push([s.z0, s.belt]);
  return pts.filter((p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 1e-5);
}
