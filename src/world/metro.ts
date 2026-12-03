/**
 * The underground: one metro line with a station in each district. Pure.
 *
 * You take the stairs down at an entrance on the sidewalk, ride to the next
 * station and come up there. Underground, nobody on the street can see you.
 */
import type { City, DistrictId } from './city';

export interface MetroStation {
  id: number;
  name: string;
  /** Top of the stairs, on the sidewalk. */
  x: number;
  z: number;
  district: DistrictId;
}

export const METRO_FARE = 3;
/** Train speed (m/s) and time spent at platforms. */
export const METRO_SPEED = 22;
export const METRO_DWELL = 5;

const NAMES: Record<DistrictId, string> = {
  strip: 'Wharf',
  downtown: 'Market & Main',
  heights: 'Nob Heights',
  harbor: 'Dogpatch',
  coral: 'Mission Flats',
  lantern: 'Lantern Row',
  canals: 'Canal Ring',
  westgate: 'Westgate',
  palmcrest: 'Palm Crest',
};

/** One station per district, at a sidewalk corner of a central block; in line order. */
export function metroStations(city: City): MetroStation[] {
  const out: MetroStation[] = [];
  const order: DistrictId[] = ['strip', 'lantern', 'downtown', 'heights', 'coral', 'harbor', 'westgate', 'canals', 'palmcrest'];
  for (const d of order) {
    const blocks = city.blocks.filter((b) => b.district === d && !b.park);
    if (!blocks.length) continue;
    const cx = blocks.reduce((s, b) => s + (b.box.minX + b.box.maxX) / 2, 0) / blocks.length;
    const cz = blocks.reduce((s, b) => s + (b.box.minZ + b.box.maxZ) / 2, 0) / blocks.length;
    const b = blocks.reduce((best, q) => (Math.hypot((q.box.minX + q.box.maxX) / 2 - cx, (q.box.minZ + q.box.maxZ) / 2 - cz) < Math.hypot((best.box.minX + best.box.maxX) / 2 - cx, (best.box.minZ + best.box.maxZ) / 2 - cz) ? q : best));
    out.push({ id: out.length, name: NAMES[d], x: b.box.maxX - 2.2, z: b.box.minZ + 2.2, district: d });
  }
  return out;
}
