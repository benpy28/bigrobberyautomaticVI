/**
 * Street crews and their turf. Pure: no Three.js, no DOM.
 *
 * Two original crews each hold a few blocks of their home district. Members
 * hang out on their corners, don't talk to the police, and turn on you if you
 * walk their streets with a gun out, hang around too long, mouth off or hurt
 * one of them.
 */
import type { Block, City, DistrictId } from './city';

export interface Gang {
  id: number;
  name: string;
  /** Shirt colour (their colours). */
  color: number;
  district: DistrictId;
}

export const GANGS: Gang[] = [
  { id: 0, name: 'Rust Crew', color: 0xd97706, district: 'harbor' },
  { id: 1, name: 'Verde 24', color: 0x15803d, district: 'coral' },
];

/** Gang heat at which members come for you. */
export const GANG_HOSTILE = 30;
/** Members kept on each corner while you're around. */
export const CREW_SIZE = 4;

export interface Turf {
  gang: number;
  block: Block;
  /** Where they hang out: a sidewalk corner of the block. */
  spot: { x: number; z: number };
}

/** Up to three blocks per crew, the same for a given city. */
export function turfOf(city: City): Turf[] {
  const out: Turf[] = [];
  for (const g of GANGS) {
    const blocks = city.blocks.filter((b) => b.district === g.district && !b.park);
    // Spread out: take every other block in a stable order.
    blocks.sort((a, b) => a.bx - b.bx || a.bz - b.bz);
    const picked = blocks.filter((_b, i) => i % 2 === (g.id % 2)).slice(0, 3);
    for (const b of picked.length ? picked : blocks.slice(0, 3)) {
      const corner = (b.bx + b.bz + g.id) % 4;
      const x = corner & 1 ? b.box.maxX - 2.5 : b.box.minX + 2.5;
      const z = corner & 2 ? b.box.maxZ - 2.5 : b.box.minZ + 2.5;
      out.push({ gang: g.id, block: b, spot: { x, z } });
    }
  }
  return out;
}

/** Which crew's turf a point is on (-1 if none). */
export function turfAt(turf: Turf[], x: number, z: number): number {
  for (const t of turf) {
    const b = t.block.box;
    if (x >= b.minX - 4 && x <= b.maxX + 4 && z >= b.minZ - 4 && z <= b.maxZ + 4) return t.gang;
  }
  return -1;
}
