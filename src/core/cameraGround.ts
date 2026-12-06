/**
 * Keep the camera's near plane above the DRAWN ground (pure: no Three.js, no DOM).
 *
 * The ground mesh is a regular grid of vertex heights (`terrainMesh.ts`, 4 m cells), each cell split
 * into two triangles the way THREE.PlaneGeometry splits it (rotated flat: rows run along +z, the
 * diagonal goes from (x0, z1) to (x1, z0)). Between vertices the drawn surface is flat, so in a dip it
 * sits ABOVE the smooth analytic terrain: checking `groundHeight` at the camera point alone let the
 * near plane (whose corners hang below and to the sides of the camera) sink into a hillside.
 */

export interface GroundGrid {
  minX: number;
  minZ: number;
  /** Cell size along x / z (m). */
  cellX: number;
  cellZ: number;
  /** Cells along x / z (vertices: nx + 1 by nz + 1). */
  nx: number;
  nz: number;
  /** Vertex heights, row-major: index = ix + iz * (nx + 1). */
  heights: ArrayLike<number>;
}

/** Height of the drawn ground at (x, z): the grid triangle under the point. NaN off the grid. */
export function gridHeight(g: GroundGrid, x: number, z: number): number {
  const fx = (x - g.minX) / g.cellX;
  const fz = (z - g.minZ) / g.cellZ;
  if (!(fx >= 0 && fz >= 0 && fx <= g.nx && fz <= g.nz)) return NaN;
  const ix = Math.min(g.nx - 1, Math.floor(fx));
  const iz = Math.min(g.nz - 1, Math.floor(fz));
  const u = fx - ix;
  const v = fz - iz;
  const row = g.nx + 1;
  const h00 = g.heights[ix + iz * row];
  const h10 = g.heights[ix + 1 + iz * row];
  const h01 = g.heights[ix + (iz + 1) * row];
  const h11 = g.heights[ix + 1 + (iz + 1) * row];
  // Triangles (00, 01, 10) for u + v <= 1, and (01, 11, 10) beyond the diagonal.
  if (u + v <= 1) return h00 + (h10 - h00) * u + (h01 - h00) * v;
  return h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
}

export interface Vec3 { x: number; y: number; z: number }

export interface CameraFrame {
  pos: Vec3;
  /** Unit camera axes in world space: right, up, and forward (the way it looks). */
  right: Vec3;
  up: Vec3;
  forward: Vec3;
  near: number;
  /** Vertical field of view, radians. */
  fovY: number;
  aspect: number;
}

/**
 * The points that must stay above the ground: the camera, the four near-plane corners, the middle of
 * each near-plane edge and its centre. They all move with the camera, so lifting it lifts them all.
 */
export function nearPlanePoints(c: CameraFrame): Vec3[] {
  const hh = Math.tan(c.fovY / 2) * c.near;
  const hw = hh * c.aspect;
  const out: Vec3[] = [{ x: c.pos.x, y: c.pos.y, z: c.pos.z }];
  for (const [a, b] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
    out.push({
      x: c.pos.x + c.forward.x * c.near + c.right.x * hw * a + c.up.x * hh * b,
      y: c.pos.y + c.forward.y * c.near + c.right.y * hw * a + c.up.y * hh * b,
      z: c.pos.z + c.forward.z * c.near + c.right.z * hw * a + c.up.z * hh * b,
    });
  }
  return out;
}

/**
 * How far the camera must rise so every near-plane point is at least `margin` above the ground
 * (`ground(x, z)`; return NaN or -Infinity where there is nothing to check, e.g. inside a building).
 * 0 when it is already clear.
 */
export function groundLiftNeeded(c: CameraFrame, ground: (x: number, z: number) => number, margin = 0.25): number {
  let lift = 0;
  for (const p of nearPlanePoints(c)) {
    const h = ground(p.x, p.z);
    if (!(h > -Infinity)) continue;
    lift = Math.max(lift, h + margin - p.y);
  }
  return lift;
}

/**
 * Ease the lift: it rises fast towards `need` and settles back slowly, but never stays below
 * `need - margin` (that would put the near plane itself under the surface), so the frame never shows
 * the underside of the ground while the margin is eased in rather than snapped.
 */
export function easeLift(current: number, need: number, dt: number, margin = 0.25): number {
  const k = need > current ? 18 : 3;
  const next = current + (need - current) * (1 - Math.exp(-k * Math.max(0, dt)));
  return Math.max(0, need - margin, next);
}
