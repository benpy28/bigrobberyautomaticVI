/**
 * Third-person camera collision, pure (no Three.js) so it can be tested in Node.
 *
 * The camera is treated as a sphere swept from the target (the player's head, the
 * car) to where it wants to be: every solid's box is grown by the sphere's radius and
 * a single ray is cast against the grown boxes. That is the same as casting a bundle
 * of rays offset up to `radius` in every direction (the frustum corners included), so
 * with a radius a little larger than the near plane's corner distance, the near plane
 * can never poke through a 0.6 m wall, and a camera whose wanted spot is inside a
 * solid (or within `radius` of one) is pulled in in front of it.
 */
import { rayVsBox3, type AABB } from './math';

export interface CamSolid {
  box: AABB;
  minY: number;
  maxY: number;
  kind?: string;
  collide?: boolean;
}

export interface SolidQuery {
  forEachIn(minX: number, minZ: number, maxX: number, maxZ: number, fn: (s: CamSolid) => void): void;
}

export interface V3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Solids the camera ignores: invisible car-blockers in doorways, small furniture indoors, and thin
 * posts (lamp posts, signal poles, trees), which would yank the camera in for a frame as you pass.
 */
function ignored(s: CamSolid): boolean {
  if (s.collide === false || s.kind === 'doorway' || s.kind === 'furniture') return true;
  return s.box.maxX - s.box.minX < 0.9 && s.box.maxZ - s.box.minZ < 0.9;
}

/** Distance from a point to a box (0 inside). */
function distToBox(p: V3, s: CamSolid): number {
  const dx = Math.max(s.box.minX - p.x, 0, p.x - s.box.maxX);
  const dy = Math.max(s.minY - p.y, 0, p.y - s.maxY);
  const dz = Math.max(s.box.minZ - p.z, 0, p.z - s.box.maxZ);
  return Math.hypot(dx, dy, dz);
}

/**
 * How far (m) the camera can go from `from` towards `to` with a sphere of `radius`
 * staying clear of every solid. Returns the full distance when nothing is in the way.
 * A solid the target itself is already closer than `radius` to (standing with your
 * back to a wall) only stops the camera from getting any closer to it than the target is.
 */
export function cameraClearDistance(solids: readonly CamSolid[] | SolidQuery, from: V3, to: V3, radius = 0.3): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return 0;
  const ux = dx / len;
  const uy = dy / len;
  const uz = dz / len;
  let best = len;
  const visit = (s: CamSolid) => {
    if (ignored(s)) return;
    const d0 = distToBox(from, s);
    if (d0 < 1e-6) return; // the target is inside it: nothing sensible to do
    const r = Math.min(radius, d0 * 0.9);
    const t = rayVsBox3(
      from.x, from.y, from.z, ux, uy, uz,
      s.box.minX - r, s.minY - r, s.box.minZ - r, s.box.maxX + r, s.maxY + r, s.box.maxZ + r,
      best,
    );
    if (t >= 0 && t < best) best = t;
  };
  const pad = radius + 0.5;
  if (Array.isArray(solids)) (solids as readonly CamSolid[]).forEach(visit);
  else (solids as SolidQuery).forEachIn(Math.min(from.x, to.x) - pad, Math.min(from.z, to.z) - pad, Math.max(from.x, to.x) + pad, Math.max(from.z, to.z) + pad, visit);
  // Stop a hair short of the grown box so rounding never leaves the sphere touching.
  return Math.max(0, best - (best < len ? 0.02 : 0));
}

/**
 * Radius of the camera probe for a perspective camera: the distance from the eye to a
 * corner of the near plane, plus a margin. Anything closer than this to a wall can
 * show through it at the edges of the frame.
 */
export function nearPlaneRadius(near: number, fovDeg: number, aspect: number, margin = 0.12): number {
  const halfH = near * Math.tan((fovDeg * Math.PI) / 360);
  const halfW = halfH * aspect;
  return Math.max(0.3, Math.hypot(near, halfH, halfW) + margin);
}

/**
 * The spring arm's collision pull-in, eased: when something comes between target and
 * camera the arm shortens at once (never a frame looking through a wall); when it
 * clears, the arm lets back out gently. `pull` is how much shorter than wanted the arm
 * is (m); frame-rate independent (1 - exp(-rate dt)).
 */
export function easePull(pull: number, wantedPull: number, dt: number, outRate = 3): number {
  if (wantedPull >= pull) return wantedPull;
  return pull + (wantedPull - pull) * (1 - Math.exp(-outRate * dt));
}

/** The player is hidden once the camera comes within this of their body's axis (m)... */
export const BODY_HIDE_IN = 0.55;
/** ...and shown again once it is this far out (a gap, so it never flickers at the edge). */
export const BODY_SHOW_OUT = 0.7;

/**
 * Is the camera so close to the player that their body would fill the frame (a wall or a small room
 * pulled the arm in to their head)? Like any third-person game, the model is then left out and you see
 * past it from where their eyes are. Distance from the eye to the body's axis, a segment from the knees
 * to the top of the head (`foot` = where they stand); `wasHidden` gives the hysteresis. At the normal arm
 * length (4.4 m, 2.2 m aiming, 0.8 m behind the shoulder with a scope) it never comes near.
 */
export function bodyTooClose(eye: V3, foot: V3, wasHidden: boolean): boolean {
  const y = Math.min(Math.max(eye.y, foot.y + 0.5), foot.y + 1.75);
  const d = Math.hypot(eye.x - foot.x, eye.y - y, eye.z - foot.z);
  return d < (wasHidden ? BODY_SHOW_OUT : BODY_HIDE_IN);
}

/**
 * The camera's world: the simulation's solids plus `extra` boxes only the camera keeps clear of (Ultra / High:
 * the modelled relief that stands off a wall, e.g. a shopfront's pilasters and fascia 0.5 m proud of the
 * building's box; pressed against the wall, the near plane sat inside them and a 6 cm shutter channel filled
 * the frame). The extras go in their own 16 m buckets; nothing changes for the simulation.
 */
export function withCameraExtras(base: SolidQuery, extra: readonly CamSolid[]): SolidQuery {
  if (extra.length === 0) return base;
  const C = 16;
  const cells = new Map<number, number[]>();
  const key = (cx: number, cz: number) => (cx + 4096) * 8192 + (cz + 4096);
  extra.forEach((s, i) => {
    for (let cx = Math.floor(s.box.minX / C); cx <= Math.floor(s.box.maxX / C); cx++)
      for (let cz = Math.floor(s.box.minZ / C); cz <= Math.floor(s.box.maxZ / C); cz++) {
        const k = key(cx, cz);
        const l = cells.get(k);
        if (l) l.push(i);
        else cells.set(k, [i]);
      }
  });
  const stamp = new Uint32Array(extra.length);
  let q = 0;
  return {
    forEachIn(minX, minZ, maxX, maxZ, fn) {
      base.forEachIn(minX, minZ, maxX, maxZ, fn);
      q++;
      for (let cx = Math.floor(minX / C); cx <= Math.floor(maxX / C); cx++)
        for (let cz = Math.floor(minZ / C); cz <= Math.floor(maxZ / C); cz++) {
          const l = cells.get(key(cx, cz));
          if (!l) continue;
          for (const i of l) {
            if (stamp[i] === q) continue;
            stamp[i] = q;
            fn(extra[i]);
          }
        }
    },
  };
}
