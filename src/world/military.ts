/**
 * Fort Bayview: a fenced military compound on one of the city's parks, with a
 * guard post at the gate and tanks parked inside. Pure: no Three.js, no DOM.
 *
 * Guarded but breachable (the guards' behaviour is src/ai/army.ts):
 *  - four corner towers (a 3 m box, the guard on top at TOWER_TOP): the two by the gate watch the
 *    street outside, the two at the back watch the yard;
 *  - posted guards at the gate, the tanks and the helipad, two patrols walking the inside of the fence;
 *  - the barracks (reinforcements come out of its door), shipping containers and sandbag walls
 *    (cover: they block sight and rounds);
 *  - floodlights (at night the guards see far less, except in their pools of light);
 *  - a gap in the west fence where the wire is down, behind the barracks: the barracks hides it from the
 *    far tower, the near one looks the other way.
 * Everything is laid out in yard coordinates (metres from the yard's south-west corner), so a
 * different block size keeps the same plan.
 */
import type { AABB } from '../core/math';
import type { Block } from './city';

export type GuardRole = 'tower' | 'gate' | 'tanks' | 'helipad' | 'patrol';

/** A garrison slot: where a soldier stands (or the start of a patrol route) and which way they watch. */
export interface GuardSlot {
  role: GuardRole;
  x: number;
  z: number;
  /** Heading they watch (0 = +z, positive turns left, as everywhere). */
  facing: number;
  /** Standing height above the ground (tower guards: TOWER_TOP). */
  up: number;
  /** Patrols: index into `patrols`. */
  route: number;
}

export interface BaseStructure {
  box: AABB;
  /** Height above the ground. */
  h: number;
  kind: 'tower' | 'barracks' | 'container' | 'sandbags';
  color: number;
}

export interface Floodlight {
  /** The mast. */
  x: number;
  z: number;
  h: number;
  /** Centre and radius of the pool of light on the ground. */
  lx: number;
  lz: number;
  r: number;
}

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
  /** Soldiers' posts (the gate pair and the tanks; kept for older callers: see `guards`). */
  posts: { x: number; z: number }[];
  /** The helipad at the back of the yard, and where the army helicopters sit on it. */
  helipad: { x: number; z: number; r: number };
  heliSpots: { x: number; z: number; heading: number }[];
  /** The garrison: towers, posts and patrols (army.ts). */
  guards: GuardSlot[];
  /** Patrol routes: loops of waypoints along the inside of the fence. */
  patrols: { x: number; z: number }[][];
  /** Towers, the barracks, containers and sandbags (solids: city.ts adds them). */
  structures: BaseStructure[];
  /** Reinforcements come out here when the alarm goes. */
  barracksDoor: { x: number; z: number };
  floodlights: Floodlight[];
  /** The gap where the wire is down (west fence). */
  breach: { x: number; z: number };
}

export const FENCE_HEIGHT = 3;
const FENCE_T = 0.3;
const GATE_W = 9;
/** Tower guards stand this high (the tower's top). */
export const TOWER_TOP = 6;
/** Width of the gap in the west fence. */
const BREACH_W = 1.4;

/** The south-west corner block, as far from the beach as the city goes. */
export function planBase(blocks: Block[]): MilitaryBase | null {
  if (!blocks.length) return null;
  const block = blocks.reduce((a, b) => (b.bx < a.bx || (b.bx === a.bx && b.bz < a.bz) ? b : a));
  const inset = 6; // inside the sidewalk
  const yard: AABB = { minX: block.box.minX + inset, maxX: block.box.maxX - inset, minZ: block.box.minZ + inset, maxZ: block.box.maxZ - inset };
  const W = yard.maxX - yard.minX;
  const D = yard.maxZ - yard.minZ;
  // Yard coordinates -> world.
  const X = (u: number) => yard.minX + u;
  const Z = (v: number) => yard.minZ + v;
  const box = (u0: number, v0: number, u1: number, v1: number): AABB => ({ minX: X(u0), maxX: X(u1), minZ: Z(v0), maxZ: Z(v1) });
  const cx = (yard.minX + yard.maxX) / 2;
  const cu = W / 2;
  // The breach: behind the barracks, on the west side.
  const bv = Math.min(D - 14, Math.max(20, D * 0.67));
  const fences: AABB[] = [
    { minX: yard.minX, maxX: yard.maxX, minZ: yard.maxZ - FENCE_T, maxZ: yard.maxZ }, // north
    { minX: yard.minX, maxX: yard.minX + FENCE_T, minZ: Z(bv + BREACH_W / 2), maxZ: yard.maxZ }, // west, north of the gap
    { minX: yard.maxX - FENCE_T, maxX: yard.maxX, minZ: yard.minZ, maxZ: yard.maxZ }, // east
    { minX: yard.minX, maxX: cx - GATE_W / 2, minZ: yard.minZ, maxZ: yard.minZ + FENCE_T }, // south, left of the gate
    { minX: cx + GATE_W / 2, maxX: yard.maxX, minZ: yard.minZ, maxZ: yard.minZ + FENCE_T }, // south, right of the gate
    { minX: yard.minX, maxX: yard.minX + FENCE_T, minZ: yard.minZ, maxZ: Z(bv - BREACH_W / 2) }, // west, south of the gap
  ];
  const cz = (yard.minZ + yard.maxZ) / 2;
  const cv = D / 2;
  // Headings: forward(h) = (sin h, cos h): towards -x,-z = -3pi/4; +x,-z = 3pi/4.
  const towers = [
    { u: 3, v: 3, facing: (-3 * Math.PI) / 4 }, // gate side: the street outside
    { u: W - 3, v: 3, facing: (3 * Math.PI) / 4 },
    { u: 3, v: D - 3, facing: (3 * Math.PI) / 4 }, // back: across the yard
    { u: W - 3, v: D - 3, facing: (-3 * Math.PI) / 4 },
  ];
  const structures: BaseStructure[] = towers.map((t) => ({ box: box(t.u - 1.5, t.v - 1.5, t.u + 1.5, t.v + 1.5), h: TOWER_TOP, kind: 'tower' as const, color: 0x5d6150 }));
  // The barracks: the west side, north of the middle, door facing the yard.
  const bu0 = 6;
  const bu1 = 14;
  const bv0 = bv - 5;
  const bv1 = bv + 5;
  structures.push({ box: box(bu0, bv0, bu1, bv1), h: 4.5, kind: 'barracks', color: 0x6b705c });
  // Shipping containers and sandbag walls: cover.
  structures.push({ box: box(W - 14, 12, W - 11.5, 18), h: 2.6, kind: 'container', color: 0x8a4b2a });
  structures.push({ box: box(W - 11, cv + 4, W - 4.5, cv + 6.5), h: 2.6, kind: 'container', color: 0x2f5d62 });
  structures.push({ box: box(10, 12, 16, 14.5), h: 2.6, kind: 'container', color: 0x6d6a3c });
  structures.push({ box: box(cu - 11, 9, cu - 6.5, 9.8), h: 1.4, kind: 'sandbags', color: 0x9c8f6a });
  structures.push({ box: box(cu + 6.5, 9, cu + 11, 9.8), h: 1.4, kind: 'sandbags', color: 0x9c8f6a });
  structures.push({ box: box(cu - 4, cv - 6.5, cu + 4, cv - 5.7), h: 1.4, kind: 'sandbags', color: 0x9c8f6a });
  // Patrols walk a loop just inside the fence (clear of the towers in the corners), one each way.
  const loop = [
    { x: X(3.5), z: Z(7) },
    { x: X(3.5), z: Z(D - 6.5) },
    { x: X(W - 3.5), z: Z(D - 6.5) },
    { x: X(W - 3.5), z: Z(7) },
  ];
  const patrols = [loop, [loop[2], loop[1], loop[0], loop[3]]];
  const guards: GuardSlot[] = [
    ...towers.map((t) => ({ role: 'tower' as const, x: X(t.u), z: Z(t.v), facing: t.facing, up: TOWER_TOP, route: -1 })),
    { role: 'gate', x: cx - GATE_W / 2 - 1.5, z: yard.minZ + 1.5, facing: Math.PI, up: 0, route: -1 },
    { role: 'gate', x: cx + GATE_W / 2 + 1.5, z: yard.minZ + 1.5, facing: Math.PI, up: 0, route: -1 },
    { role: 'tanks', x: cx, z: Z(cv - 4.5), facing: Math.PI, up: 0, route: -1 },
    { role: 'helipad', x: cx, z: Z(D - 4.5), facing: Math.PI / 2, up: 0, route: -1 },
    { role: 'patrol', x: patrols[0][0].x, z: patrols[0][0].z, facing: 0, up: 0, route: 0 },
    { role: 'patrol', x: patrols[1][0].x, z: patrols[1][0].z, facing: 0, up: 0, route: 1 },
  ];
  const floodlights: Floodlight[] = [
    ...towers.map((t) => {
      // Towers light the yard below them.
      const f = { x: X(t.u), z: Z(t.v) };
      const du = t.u < cu ? 1 : -1;
      const dv = t.v < cv ? 1 : -1;
      return { x: f.x, z: f.z, h: TOWER_TOP + 2, lx: f.x + du * 9, lz: f.z + dv * 9, r: 17 };
    }),
    { x: cx, z: yard.minZ + 0.6, h: 7, lx: cx, lz: yard.minZ + 3, r: 14 },
    { x: cx + 8, z: Z(cv - 2), h: 7, lx: cx, lz: cz, r: 14 },
    { x: cx, z: Z(D - 1), h: 7, lx: cx, lz: Z(D - 10), r: 14 },
  ];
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
    guards,
    patrols,
    structures,
    barracksDoor: { x: X(bu1 + 0.8), z: Z(bv) },
    floodlights,
    breach: { x: yard.minX, z: Z(bv) },
  };
}

export function insideBase(b: MilitaryBase | null, x: number, z: number): boolean {
  return !!b && x > b.yard.minX && x < b.yard.maxX && z > b.yard.minZ && z < b.yard.maxZ;
}
