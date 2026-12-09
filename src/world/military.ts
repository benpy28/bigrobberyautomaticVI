/**
 * Fort Bayview: a fenced army base over the four by two blocks in the city's south-west corner
 * (FORT_BLOCKS; the streets between them are closed, like a superblock's). Pure: no Three.js, no DOM.
 *
 * The layout (yard coordinates: metres from the yard's south-west corner; south is the main gate):
 *  - west: three rows of barracks, with the wire down in the west fence behind the middle row;
 *  - the middle: the headquarters, the flagpole and the parade ground with its reviewing stand;
 *  - south: the fuel depot, the firing range (firing-line shelter, targets, a berm), the main gate;
 *  - east: the motor pool (tanks and lorries, the workshop), two hangars, the helipad with the army
 *    helicopters, a container stack, the rear gate onto the avenue;
 *  - internal roads: the spine from the main gate to the parade ground, the cross road to the rear gate.
 *
 * Guarded but breachable (the guards' behaviour is src/ai/army.ts):
 *  - six towers (a 3 m box, the guard on top at TOWER_TOP): the four corners and two mid-fence ones;
 *    the two by the main gate watch the street outside, the others the yard;
 *  - posted guards at both gates, the tanks, the helipad, the fuel depot and the headquarters door;
 *    four patrols: two walk the inside of the fence (one each way), two walk loops round the middle
 *    and the east side;
 *  - containers and sandbag walls (cover: they block sight and rounds);
 *  - floodlights (at night the guards see far less, except in their pools of light);
 *  - the gap in the west fence behind the middle row of barracks: the barracks hide it from the yard,
 *    the corner tower above it looks the other way, and only the fence patrols pass it.
 */
import type { AABB } from '../core/math';
import type { Block } from './city';
import type { SurfaceKind } from './surface';

export type GuardRole = 'tower' | 'gate' | 'tanks' | 'helipad' | 'post' | 'patrol';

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

export type StructureKind = 'tower' | 'barracks' | 'container' | 'sandbags' | 'hq' | 'hangar' | 'workshop' | 'fueltank' | 'berm' | 'target' | 'shelter' | 'stand';

export interface BaseStructure {
  box: AABB;
  /** Height above the ground. */
  h: number;
  kind: StructureKind;
  color: number;
  /** Which side the doors face (hangars, the HQ, the workshop): 0 = +z, as headings. */
  facing?: number;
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

/** What the ground is laid as inside the wire (the rest of the yard is mown grass). */
export type BaseGroundKind = 'road' | 'apron' | 'parade' | 'range' | 'pad';

export interface MilitaryBase {
  /** The corner block (south-west). */
  block: Block;
  /** The blocks the base covers, and the whole area (block edges, the closed streets between). */
  blocks: { bx0: number; bz0: number; bx1: number; bz1: number };
  area: AABB;
  /** Inside of the fence. */
  yard: AABB;
  /** The main gate: a gap in the south fence. */
  gate: { x: number; z: number };
  /** The rear gate: a gap in the east fence, onto the avenue. */
  rearGate: { x: number; z: number };
  fences: AABB[];
  /** Guard booth just inside the main gate. */
  booth: { x: number; z: number };
  /** Where tanks are parked (the motor pool), and the army lorries beside them. */
  tankSpots: { x: number; z: number; heading: number }[];
  truckSpots: { x: number; z: number; heading: number }[];
  /** Soldiers' posts (the gate pair and the tanks; kept for older callers: see `guards`). */
  posts: { x: number; z: number }[];
  /** The helipad, and where the army helicopters sit on it. */
  helipad: { x: number; z: number; r: number };
  heliSpots: { x: number; z: number; heading: number }[];
  /** The garrison: towers, posts and patrols (army.ts). */
  guards: GuardSlot[];
  /** Patrol routes: loops of waypoints. */
  patrols: { x: number; z: number }[][];
  /** Towers, barracks, HQ, hangars, containers, sandbags... (solids: city.ts adds them). */
  structures: BaseStructure[];
  /** Reinforcements come out here when the alarm goes. */
  barracksDoor: { x: number; z: number };
  floodlights: Floodlight[];
  /** The gap where the wire is down (west fence). */
  breach: { x: number; z: number };
  /** Roads, aprons, the parade ground, the range, the helipad (drawn; surfaces). */
  ground: { box: AABB; kind: BaseGroundKind }[];
  /** The flagpole in front of the HQ. */
  flag: { x: number; z: number };
}

/** The blocks Fort Bayview covers (the south-west corner, between the city edge and two avenues). */
export const FORT_BLOCKS = { bx0: 0, bz0: 0, bx1: 3, bz1: 1 };
export const FENCE_HEIGHT = 3;
const FENCE_T = 0.3;
const GATE_W = 9;
const REAR_GATE_W = 7;
/** Tower guards stand this high (the tower's top). */
export const TOWER_TOP = 6;
/** Width of the gap in the west fence. */
const BREACH_W = 1.4;

const OLIVE = 0x5d6150;

/** Fort Bayview over FORT_BLOCKS (null if the city has no such blocks). */
export function planBase(blocks: Block[]): MilitaryBase | null {
  const F = FORT_BLOCKS;
  const mine = blocks.filter((b) => b.bx >= F.bx0 && b.bx <= F.bx1 && b.bz >= F.bz0 && b.bz <= F.bz1);
  if (!mine.length) return null;
  const block = mine.reduce((a, b) => (b.bx < a.bx || (b.bx === a.bx && b.bz < a.bz) ? b : a));
  const area: AABB = {
    minX: Math.min(...mine.map((b) => b.box.minX)),
    maxX: Math.max(...mine.map((b) => b.box.maxX)),
    minZ: Math.min(...mine.map((b) => b.box.minZ)),
    maxZ: Math.max(...mine.map((b) => b.box.maxZ)),
  };
  const inset = 6; // inside the sidewalk
  const yard: AABB = { minX: area.minX + inset, maxX: area.maxX - inset, minZ: area.minZ + inset, maxZ: area.maxZ - inset };
  const W = yard.maxX - yard.minX;
  const D = yard.maxZ - yard.minZ;
  // Yard coordinates -> world.
  const X = (u: number) => yard.minX + u;
  const Z = (v: number) => yard.minZ + v;
  const box = (u0: number, v0: number, u1: number, v1: number): AABB => ({ minX: X(u0), maxX: X(u1), minZ: Z(v0), maxZ: Z(v1) });
  const pt = (u: number, v: number) => ({ x: X(u), z: Z(v) });
  const cu = W / 2;
  const cx = X(cu);
  // The plan is laid out for a yard of about 290 x 122 m; it stretches a little with the blocks.
  const su = W / 290;
  const sv = D / 122;
  const U = (u: number) => u * su;
  const V = (v: number) => v * sv;
  // Rows of barracks (west); the breach is behind the middle row.
  const rowsV = [V(60), V(76), V(92)];
  const bv = rowsV[1] + 4.5;
  const rv = V(44); // the rear gate, at the end of the cross road
  const fences: AABB[] = [
    { minX: yard.minX, maxX: yard.maxX, minZ: yard.maxZ - FENCE_T, maxZ: yard.maxZ }, // north
    { minX: yard.minX, maxX: yard.minX + FENCE_T, minZ: Z(bv + BREACH_W / 2), maxZ: yard.maxZ }, // west, north of the gap
    { minX: yard.maxX - FENCE_T, maxX: yard.maxX, minZ: Z(rv + REAR_GATE_W / 2), maxZ: yard.maxZ }, // east, north of the rear gate
    { minX: yard.maxX - FENCE_T, maxX: yard.maxX, minZ: yard.minZ, maxZ: Z(rv - REAR_GATE_W / 2) }, // east, south of the rear gate
    { minX: yard.minX, maxX: cx - GATE_W / 2, minZ: yard.minZ, maxZ: yard.minZ + FENCE_T }, // south, left of the gate
    { minX: cx + GATE_W / 2, maxX: yard.maxX, minZ: yard.minZ, maxZ: yard.minZ + FENCE_T }, // south, right of the gate
    { minX: yard.minX, maxX: yard.minX + FENCE_T, minZ: yard.minZ, maxZ: Z(bv - BREACH_W / 2) }, // west, south of the gap
  ];
  // Headings: forward(h) = (sin h, cos h): towards -x,-z = -3pi/4; +x,-z = 3pi/4; -z = pi.
  // Towers: the four corners (the two by the gate watch the street outside, the back two the yard)
  // and two mid-fence ones (south: the street; north: across the parade ground).
  const towers = [
    { u: 3, v: 3, facing: (-3 * Math.PI) / 4, pu: 1, pv: 1 },
    { u: W - 3, v: 3, facing: (3 * Math.PI) / 4, pu: -1, pv: 1 },
    { u: 3, v: D - 3, facing: (3 * Math.PI) / 4, pu: 1, pv: -1 },
    { u: W - 3, v: D - 3, facing: (-3 * Math.PI) / 4, pu: -1, pv: -1 },
    { u: cu, v: D - 3, facing: Math.PI, pu: 0, pv: -1.4 },
    { u: U(72), v: 3, facing: Math.PI, pu: 0, pv: 1.4 },
  ];
  const structures: BaseStructure[] = towers.map((t) => ({ box: box(t.u - 1.5, t.v - 1.5, t.u + 1.5, t.v + 1.5), h: TOWER_TOP, kind: 'tower' as const, color: OLIVE }));
  const add = (kind: StructureKind, u0: number, v0: number, u1: number, v1: number, h: number, color: number, facing?: number) =>
    structures.push({ box: box(u0, v0, u1, v1), h, kind, color, ...(facing !== undefined ? { facing } : {}) });
  // Barracks: two to a row, doors on their long south side.
  for (const v of rowsV) for (const [u0, u1] of [[U(14), U(46)], [U(54), U(86)]]) add('barracks', u0, v, u1, v + 9, 4.5, 0x6b705c, Math.PI);
  // Headquarters, door onto the spine road; the flag out front.
  add('hq', U(100), V(52), U(132), V(76), 8, 0x7a7764, Math.PI / 2);
  // Reviewing stand at the back of the parade ground.
  add('stand', cu - 9, V(108), cu + 9, V(111), 1.2, 0x6b6a58);
  // Hangars (doors south, onto the cross road) and the motor pool's workshop.
  add('hangar', U(160), V(54), U(186), V(84), 9, 0x6f735f, 0);
  add('hangar', U(190), V(54), U(216), V(84), 9, 0x6f735f, 0);
  add('workshop', U(256), V(10), U(282), V(32), 6.5, 0x666a58, -Math.PI / 2);
  // Fuel depot: three tanks behind a low bund wall.
  for (const u of [U(27), U(40), U(53)]) add('fueltank', u - 4, V(18), u + 4, V(18) + 8, 6, 0xb9b8a6);
  add('sandbags', U(20), V(32), U(60), V(32.8), 1, 0x8c8c80);
  // Firing range: the firing-line shelter, targets, the berm behind them.
  add('shelter', U(66), V(12), U(70), V(32), 2.8, 0x5f604e);
  for (const v of [V(14), V(19), V(24), V(29)]) add('target', U(120), v, U(120.3), v + 1.2, 1.8, 0xd9d2b8);
  add('berm', U(128), V(10), U(134), V(34), 3.5, 0x6d6249);
  // Containers: the stack yard (some two high) and a few for cover round the yard.
  const stack = [[U(226), V(54)], [U(240), V(54)], [U(226), V(60)], [U(240), V(60)], [U(226), V(68)], [U(244), V(68)]] as const;
  const colors = [0x8a4b2a, 0x2f5d62, 0x6d6a3c, 0x5b3b5e, 0x8a4b2a, 0x2f5d62];
  stack.forEach(([u, v], k) => add('container', u, v, u + 12, v + 2.5, k % 3 === 1 ? 5.2 : 2.6, colors[k]));
  add('container', U(150), V(28), U(152.5), V(34), 2.6, 0x6d6a3c);
  add('container', U(92), V(40) - 6, U(94.5), V(40), 2.6, 0x2f5d62);
  // Sandbag positions: either side of the main gate, at the rear gate, by the HQ, the motor pool.
  add('sandbags', cu - 11, 9, cu - 6.5, 9.8, 1.4, 0x9c8f6a);
  add('sandbags', cu + 6.5, 9, cu + 11, 9.8, 1.4, 0x9c8f6a);
  add('sandbags', W - 9.8, rv + 6, W - 9, rv + 11, 1.4, 0x9c8f6a);
  add('sandbags', W - 9.8, rv - 11, W - 9, rv - 6, 1.4, 0x9c8f6a);
  add('sandbags', U(136), V(78), U(140), V(78.8), 1.4, 0x9c8f6a);
  add('sandbags', U(170), V(38), U(178), V(38.8), 1.4, 0x9c8f6a);
  // The ground: roads, aprons, the parade ground, the range, the helipad.
  const ground: { box: AABB; kind: BaseGroundKind }[] = [
    { box: box(cu - 4, 0, cu + 4, V(92)), kind: 'road' }, // the spine, main gate to the parade ground
    { box: box(6, rv - 4, W, rv + 4), kind: 'road' }, // the cross road to the rear gate
    { box: box(U(156), V(8), W - 4, V(38)), kind: 'apron' }, // motor pool
    { box: box(U(158), V(48), U(218), V(54)), kind: 'apron' }, // in front of the hangars
    { box: box(U(18), V(8), U(62), V(36)), kind: 'apron' }, // fuel depot
    { box: box(U(132), V(56), cu - 4, V(72)), kind: 'apron' }, // HQ forecourt
    { box: box(U(100), V(92), U(186), V(116)), kind: 'parade' },
    { box: box(U(64), V(8), U(136), V(36)), kind: 'range' },
    { box: box(U(10), V(52), U(90), V(104)), kind: 'apron' }, // barracks lines
  ];
  const helipad = { x: X(W - 40 * su), z: Z(V(92)), r: 15 };
  ground.push({ box: { minX: helipad.x - helipad.r, maxX: helipad.x + helipad.r, minZ: helipad.z - helipad.r, maxZ: helipad.z + helipad.r }, kind: 'pad' });
  // Patrols: two walk a loop just inside the fence (clear of the towers in the corners), one each
  // way; one round the HQ and the parade ground, one round the containers and the helipad.
  const loop = [pt(3.5, 7), pt(3.5, D - 6.5), pt(W - 3.5, D - 6.5), pt(W - 3.5, 7)];
  const patrols = [
    loop,
    [loop[2], loop[1], loop[0], loop[3]],
    [pt(U(96), V(50)), pt(U(96), V(88)), pt(U(154), V(88)), pt(U(154), V(50))],
    [pt(U(220), V(44)), pt(W - 12, V(44)), pt(W - 12, V(110)), pt(U(220), V(110))],
  ];
  const tankSpots = [U(170), U(184), U(198)].map((u) => ({ x: X(u), z: Z(V(24)), heading: 0 }));
  const truckSpots = [U(214), U(226), U(238)].map((u) => ({ x: X(u), z: Z(V(23)), heading: 0 }));
  const guards: GuardSlot[] = [
    ...towers.map((t) => ({ role: 'tower' as const, x: X(t.u), z: Z(t.v), facing: t.facing, up: TOWER_TOP, route: -1 })),
    { role: 'gate', x: cx - GATE_W / 2 - 1.5, z: yard.minZ + 1.5, facing: Math.PI, up: 0, route: -1 },
    { role: 'gate', x: cx + GATE_W / 2 + 1.5, z: yard.minZ + 1.5, facing: Math.PI, up: 0, route: -1 },
    { role: 'gate', x: yard.maxX - 1.5, z: Z(rv - REAR_GATE_W / 2 - 1.5), facing: Math.PI / 2, up: 0, route: -1 },
    { role: 'gate', x: yard.maxX - 1.5, z: Z(rv + REAR_GATE_W / 2 + 1.5), facing: Math.PI / 2, up: 0, route: -1 },
    { role: 'tanks', x: X(U(184)), z: Z(V(40)), facing: Math.PI, up: 0, route: -1 },
    // Looks east across the helipad.
    { role: 'helipad', x: helipad.x - 22, z: Z(V(104)), facing: Math.PI / 2, up: 0, route: -1 },
    { role: 'post', x: X(U(40)), z: Z(V(38)), facing: Math.PI, up: 0, route: -1 },
    { role: 'post', x: X(U(134)), z: Z(V(64)), facing: Math.PI / 2, up: 0, route: -1 },
    ...patrols.map((r, k) => ({ role: 'patrol' as const, x: r[0].x, z: r[0].z, facing: 0, up: 0, route: k })),
  ];
  const floodlights: Floodlight[] = [
    // Towers light the yard below them.
    ...towers.map((t) => ({ x: X(t.u), z: Z(t.v), h: TOWER_TOP + 2, lx: X(t.u + t.pu * 9), lz: Z(t.v + t.pv * 9), r: 17 })),
    { x: cx, z: yard.minZ + 0.6, h: 7, lx: cx, lz: yard.minZ + 3, r: 14 },
    { x: yard.maxX - 0.6, z: Z(rv + 6), h: 7, lx: yard.maxX - 4, lz: Z(rv), r: 12 },
    { x: X(U(184)), z: Z(V(40)), h: 8, lx: X(U(196)), lz: Z(V(24)), r: 20 },
    { x: helipad.x - 18, z: helipad.z + 16, h: 8, lx: helipad.x, lz: helipad.z, r: 18 },
    { x: cx + 12, z: Z(V(90)), h: 8, lx: cx, lz: Z(V(104)), r: 18 },
    { x: X(U(40)), z: Z(V(37)), h: 7, lx: X(U(40)), lz: Z(V(26)), r: 14 },
  ];
  const doorRow = rowsV[1];
  return {
    block,
    blocks: { ...F },
    area,
    yard,
    gate: { x: cx, z: yard.minZ },
    rearGate: { x: yard.maxX, z: Z(rv) },
    fences,
    booth: { x: cx + GATE_W / 2 + 2, z: yard.minZ + 2.5 },
    tankSpots,
    truckSpots,
    posts: [
      { x: cx - GATE_W / 2 - 1.5, z: yard.minZ + 1.5 },
      { x: cx + GATE_W / 2 + 1.5, z: yard.minZ + 1.5 },
      { x: X(U(184)), z: Z(V(40)) },
    ],
    helipad,
    // Two helicopters side by side, rotors clear of each other and anything standing.
    heliSpots: [
      { x: helipad.x - 7.5, z: helipad.z, heading: Math.PI },
      { x: helipad.x + 7.5, z: helipad.z, heading: Math.PI },
    ],
    guards,
    patrols,
    structures,
    // The east end of the middle row's east barracks (the one nearest the yard).
    barracksDoor: { x: X(U(86) + 0.8), z: Z(doorRow + 4.5) },
    floodlights,
    breach: { x: yard.minX, z: Z(bv) },
    ground,
    flag: { x: X(U(138)), z: Z(V(84)) },
  };
}

/**
 * A fence run cut into pieces of at most `max` m: each piece is a solid (and a drawn panel) at the
 * ground height of its own middle, so the wire follows the slope.
 */
export function fencePieces(f: AABB, max = 24): AABB[] {
  const alongX = f.maxX - f.minX >= f.maxZ - f.minZ;
  const len = alongX ? f.maxX - f.minX : f.maxZ - f.minZ;
  const n = Math.max(1, Math.ceil(len / max));
  const out: AABB[] = [];
  for (let k = 0; k < n; k++) {
    const a = (len * k) / n;
    const b = (len * (k + 1)) / n;
    out.push(alongX ? { ...f, minX: f.minX + a, maxX: f.minX + b } : { ...f, minZ: f.minZ + a, maxZ: f.minZ + b });
  }
  return out;
}

/** How far (x, z) is from the yard (0 inside the wire). */
export function fortDistance(b: MilitaryBase, x: number, z: number): number {
  const y = b.yard;
  const dx = Math.max(y.minX - x, 0, x - y.maxX);
  const dz = Math.max(y.minZ - z, 0, z - y.maxZ);
  return Math.sqrt(dx * dx + dz * dz);
}

export function insideBase(b: MilitaryBase | null, x: number, z: number): boolean {
  return !!b && x > b.yard.minX && x < b.yard.maxX && z > b.yard.minZ && z < b.yard.maxZ;
}

/** The ground at (x, z) inside the base's area (outside the yard: the pavement round it). */
export function baseGround(b: MilitaryBase, x: number, z: number): SurfaceKind {
  if (!insideBase(b, x, z)) return 'concrete';
  // (Later entries are drawn over earlier ones: the helipad last.)
  for (let i = b.ground.length - 1; i >= 0; i--) {
    const g = b.ground[i];
    const k = g.box;
    if (x < k.minX || x > k.maxX || z < k.minZ || z > k.maxZ) continue;
    if (g.kind === 'pad') {
      if (Math.hypot(x - b.helipad.x, z - b.helipad.z) > b.helipad.r) continue;
      return 'concrete';
    }
    return g.kind === 'road' || g.kind === 'parade' ? 'asphalt' : g.kind === 'range' ? 'dirt' : 'concrete';
  }
  return 'grass';
}
