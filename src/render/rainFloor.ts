/**
 * Where rain lands (pure: no Three.js, no DOM; tested in Node). The rain streaks and their splashes
 * (rain.ts on Low / High / Phone, fxHD.ts on Ultra) stop on what is drawn there: a roof, the water
 * (canals, the river and lakes sit 1.7 m under the street; the bay), a bridge deck, or the ground as
 * the terrain mesh draws it, shore shelf included. They used to take the street-level terrain over the
 * water too, and on Low / High a drop kept the roof height of where it started while the wind carried
 * it out over the street: splashes hung in the air over the canals and beside the buildings.
 */
import type { City } from '../world/city';

/** The drawn ground's height on land (terrainMesh.ts): the terrain, shelving down under the bay. */
export function shelfHeight(city: Pick<City, 'terrain' | 'coastX'>, x: number, z: number): number {
  const h = city.terrain(x, z);
  const cxs = city.coastX(z);
  return x > cxs - 6 ? Math.min(h, -Math.min(4, (x - (cxs - 6)) * 0.4)) : h;
}

/**
 * Height a raindrop falling at (x, z) stops at: a roof (-Infinity with `roofs` false: no splash up
 * there), the water's surface (not under a bridge: the deck is the street), else the drawn ground.
 */
export function rainFloor(city: Pick<City, 'terrain' | 'coastX' | 'roofAt' | 'waterLevelAt' | 'isBridge'>, x: number, z: number, roofs = true): number {
  const roof = city.roofAt(x, z);
  if (roof > -Infinity) return roofs ? roof : -Infinity;
  const wl = city.waterLevelAt(x, z);
  if (wl !== null && !city.isBridge(x, z)) return wl;
  return shelfHeight(city, x, z);
}

/**
 * Where to start a drop so that it lands at (x, z) after falling from height y: blown along by the
 * wind (m/s) at fall speed `fall` (m/s). Returns the start x, z offset (add it to the landing point).
 */
export function upwind(y: number, floor: number, windX: number, windZ: number, fall: number): { dx: number; dz: number } {
  const t = Math.max(0, y - floor) / fall;
  return { dx: -windX * t, dz: -windZ * t };
}
