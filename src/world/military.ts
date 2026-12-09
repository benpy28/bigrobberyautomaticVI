/**
 * Fort Bayview: a fenced military compound on one of the city's parks, with a
 * guard post at the gate and tanks parked inside. Pure: no Three.js, no DOM.
 */
import type { AABB } from '../core/math';
import type { Block } from './city';

export interface MilitaryBase {
  block: Block;
  /** Inside of the fence. */
  yard: AABB;
  /** Gap in the south fence. */
  gate: { x: number; z: number };
  fences: AABB[];
  /** Guard booth just inside the gate. */
  booth: { x: number; z: number };
  /** Where tanks are parked (heading faces the gate). */
  tankSpots: { x: number; z: number; heading: number }[];
  /** Soldiers' posts. */
  posts: { x: number; z: number }[];
  /** The helipad at the back of the yard, and where the army helicopters sit on it. */
  helipad: { x: number; z: number; r: number };
  heliSpots: { x: number; z: number; heading: number }[];
}

export const FENCE_HEIGHT = 3;
const FENCE_T = 0.3;
const GATE_W = 9;

/** The south-west corner block, as far from the beach as the city goes. */
export function planBase(blocks: Block[]): MilitaryBase | null {
  if (!blocks.length) return null;
  const block = blocks.reduce((a, b) => (b.bx < a.bx || (b.bx === a.bx && b.bz < a.bz) ? b : a));
  const inset = 6; // inside the sidewalk
  const yard: AABB = { minX: block.box.minX + inset, maxX: block.box.maxX - inset, minZ: block.box.minZ + inset, maxZ: block.box.maxZ - inset };
  const cx = (yard.minX + yard.maxX) / 2;
  const fences: AABB[] = [
    { minX: yard.minX, maxX: yard.maxX, minZ: yard.maxZ - FENCE_T, maxZ: yard.maxZ }, // north
    { minX: yard.minX, maxX: yard.minX + FENCE_T, minZ: yard.minZ, maxZ: yard.maxZ }, // west
    { minX: yard.maxX - FENCE_T, maxX: yard.maxX, minZ: yard.minZ, maxZ: yard.maxZ }, // east
    { minX: yard.minX, maxX: cx - GATE_W / 2, minZ: yard.minZ, maxZ: yard.minZ + FENCE_T }, // south, left of the gate
    { minX: cx + GATE_W / 2, maxX: yard.maxX, minZ: yard.minZ, maxZ: yard.minZ + FENCE_T }, // south, right of the gate
  ];
  const cz = (yard.minZ + yard.maxZ) / 2;
  return {
    block,
    yard,
    gate: { x: cx, z: yard.minZ },
    fences,
    booth: { x: cx + GATE_W / 2 + 2, z: yard.minZ + 2.5 },
    tankSpots: [
      { x: cx - 7, z: cz + 4, heading: Math.PI },
      { x: cx + 7, z: cz + 4, heading: Math.PI },
    ],
    posts: [
      { x: cx - GATE_W / 2 - 1.5, z: yard.minZ + 1.5 },
      { x: cx + GATE_W / 2 + 1.5, z: yard.minZ + 1.5 },
      { x: cx, z: cz - 4 },
    ],
    // Back of the yard, behind the tanks: two helicopters side by side, rotors clear of each other and the fence.
    helipad: { x: cx, z: yard.maxZ - 12, r: 15 },
    heliSpots: [
      { x: cx - 7.5, z: yard.maxZ - 12, heading: Math.PI },
      { x: cx + 7.5, z: yard.maxZ - 12, heading: Math.PI },
    ],
  };
}

export function insideBase(b: MilitaryBase | null, x: number, z: number): boolean {
  return !!b && x > b.yard.minX && x < b.yard.maxX && z > b.yard.minZ && z < b.yard.maxZ;
}
