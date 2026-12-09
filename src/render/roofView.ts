/**
 * Fire escapes (every setting) and, on Low / High, the roof dressing (Ultra draws its own, more
 * detailed, in buildingDetail.ts from the same layout).
 *
 * A fire escape is a painted steel ladder from the pavement to the roof, a landing at every floor
 * (slatted deck on a channel frame, railings with balusters, wall brackets under it, a hatch where
 * the ladder passes through) and a gooseneck at the top that carries the rails over the parapet and
 * down onto the roof deck, where the simulation puts you (roofs.ts). Instanced, a few modules.
 *
 * Roofs on Low / High: what roofProps.ts lays out (and the simulation makes solid) gets a plain box
 * of the right size and colour, the parapet a wall with a coping, so nothing up there is invisible.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { City } from '../world/city';
import { CEILING } from '../world/interiors';
import { fireEscapes, ROOF_DECK } from '../world/roofs';
import type { RoofLayout } from '../world/roofProps';

// ---------------------------------------------------------------------------------------------
// Geometry helpers (position, normal, color: a grey shade multiplying the instance colour).

function part(g: THREE.BufferGeometry, k: number): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  ng.deleteAttribute('uv');
  ng.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(ng.getAttribute('position').count * 3).fill(k), 3));
  return ng;
}
function box(w: number, h: number, d: number, x: number, y: number, z: number, k = 1, rx = 0, rz = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return part(g, k);
}
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts, false);
  if (!g) throw new Error('roofView: merge failed');
  g.computeBoundingSphere();
  return g;
}

/** Instances of one geometry, chunked on the map so off-screen chunks are culled. */
class Inst {
  private readonly mats: THREE.Matrix4[] = [];
  private readonly cols: THREE.Color[] = [];
  private static readonly e = new THREE.Euler();
  private static readonly q = new THREE.Quaternion();
  add(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, ry = 0): void {
    Inst.e.set(0, ry, 0);
    Inst.q.setFromEuler(Inst.e);
    this.mats.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), Inst.q, new THREE.Vector3(sx, sy, sz)));
    this.cols.push(new THREE.Color(color));
  }
  get count(): number {
    return this.mats.length;
  }
  build(geo: THREE.BufferGeometry, material: THREE.Material, cast: boolean, group: THREE.Group, cell = 180): void {
    const buckets = new Map<string, number[]>();
    const p = new THREE.Vector3();
    this.mats.forEach((m, i) => {
      p.setFromMatrixPosition(m);
      const key = `${Math.floor(p.x / cell)},${Math.floor(p.z / cell)}`;
      let l = buckets.get(key);
      if (!l) buckets.set(key, (l = []));
      l.push(i);
    });
    for (const idx of buckets.values()) {
      const mesh = new THREE.InstancedMesh(geo, material, idx.length);
      idx.forEach((i, n) => {
        mesh.setMatrixAt(n, this.mats[i]);
        mesh.setColorAt(n, this.cols[i]);
      });
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      group.add(mesh);
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Fire escape modules. Local frame: the ladder's line at x = 0, z = 0; +z out to the street, the
// building's wall face at z = -GAP; +x along the wall.

/** The ladder stands this far out from the wall face (roofs.ts puts its foot 0.45 m out). */
const GAP = 0.45;
/** Landing: along the wall from LX0 to LX1, out from the wall to LZ1. */
const LX0 = -0.75;
const LX1 = 2.15;
const LZ1 = 0.75;
const RAIL_H = 1.0;

/** One metre of ladder: two flat-bar stringers and four round rungs. */
function ladderGeo(lite: boolean): THREE.BufferGeometry {
  const parts = [box(0.06, 1, 0.025, -0.24, 0.5, 0), box(0.06, 1, 0.025, 0.24, 0.5, 0)];
  for (let k = 0; k < (lite ? 2 : 4); k++) parts.push(box(0.46, 0.028, 0.028, 0, 0.125 + k * (lite ? 0.5 : 0.25), 0, 0.8));
  return merge(parts);
}

/** A landing at floor level (y = 0 is its deck). */
function landingGeo(lite: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const W = LX1 - LX0;
  const cx = (LX0 + LX1) / 2;
  const z0 = -GAP;
  const D = LZ1 - z0;
  const cz = (z0 + LZ1) / 2;
  // Channel frame round the deck.
  parts.push(box(W, 0.12, 0.05, cx, -0.06, LZ1 - 0.025, 0.9), box(W, 0.12, 0.05, cx, -0.06, z0 + 0.03, 0.9));
  parts.push(box(0.05, 0.12, D, LX0 + 0.025, -0.06, cz, 0.9), box(0.05, 0.12, D, LX1 - 0.025, -0.06, cz, 0.9));
  // Deck: slats across, with the hatch the ladder comes up through (x -0.35..0.35, z -0.3..0.3) left open.
  const step = lite ? 0.3 : 0.1;
  for (let x = LX0 + 0.08; x < LX1 - 0.04; x += step) {
    if (x > -0.37 && x < 0.37) {
      // short slats either side of the hatch
      parts.push(box(lite ? 0.2 : 0.04, 0.025, LZ1 - 0.32, x, -0.012, (LZ1 + 0.32) / 2, 1));
      parts.push(box(lite ? 0.2 : 0.04, 0.025, -0.32 - z0, x, -0.012, (z0 - 0.32) / 2, 1));
    } else parts.push(box(lite ? 0.2 : 0.04, 0.025, D - 0.08, x, -0.012, cz, 1));
  }
  // Hatch trim.
  parts.push(box(0.74, 0.05, 0.04, 0, -0.03, 0.32, 0.8), box(0.74, 0.05, 0.04, 0, -0.03, -0.32, 0.8));
  // Railing: front and both ends (the wall side is open), posts, top and middle rails, toe board.
  const posts: [number, number][] = [[LX0, LZ1], [LX1, LZ1], [LX0, z0 + 0.05], [LX1, z0 + 0.05], [cx, LZ1]];
  for (const [x, z] of posts) parts.push(box(0.05, RAIL_H, 0.05, x, RAIL_H / 2, z, 0.85));
  parts.push(box(W + 0.05, 0.045, 0.05, cx, RAIL_H, LZ1, 0.9), box(W, 0.03, 0.03, cx, RAIL_H * 0.5, LZ1, 0.85), box(W, 0.1, 0.012, cx, 0.05, LZ1, 0.8));
  for (const x of [LX0, LX1]) {
    parts.push(box(0.05, 0.045, D, x, RAIL_H, cz, 0.9), box(0.03, 0.03, D, x, RAIL_H * 0.5, cz, 0.85));
  }
  if (!lite) {
    // balusters
    for (let x = LX0 + 0.12; x < LX1 - 0.06; x += 0.12) parts.push(box(0.016, RAIL_H - 0.12, 0.016, x, RAIL_H / 2, LZ1, 0.85));
    for (const x of [LX0, LX1]) for (let z = z0 + 0.15; z < LZ1 - 0.06; z += 0.12) parts.push(box(0.016, RAIL_H - 0.12, 0.016, x, RAIL_H / 2, z, 0.85));
    // brackets: a knee strut from the wall up to the front edge at each end, and the wall plates
    const len = Math.hypot(D, 0.9);
    const ang = Math.atan2(0.9, D);
    for (const x of [LX0 + 0.15, LX1 - 0.15]) {
      parts.push(box(0.05, 0.05, len, x, -0.55, cz, 0.75, -ang));
      parts.push(box(0.12, 0.3, 0.02, x, -0.95, z0 + 0.01, 0.7));
      parts.push(box(0.12, 0.25, 0.02, x, -0.12, z0 + 0.01, 0.7));
    }
  }
  return merge(parts);
}

/**
 * The top: the stringers run on up past the parapet, arch over it and come down onto the deck
 * inside (y = 0: the roof deck; the parapet's outer face is at z = -GAP, inside it at -GAP - 0.4).
 */
function gooseneckGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const top = 1.15;
  const zin = -GAP - 1.25;
  for (const x of [-0.24, 0.24]) {
    parts.push(box(0.06, top, 0.025, x, top / 2, 0));
    parts.push(box(0.025, 0.06, -zin + 0.03, x, top, zin / 2));
    parts.push(box(0.06, top, 0.025, x, top / 2, zin));
    // grab-handle loops at the top
    parts.push(box(0.03, 0.03, 0.03, x, top + 0.02, 0, 0.8));
  }
  for (let k = 0; k < 4; k++) parts.push(box(0.46, 0.028, 0.028, 0, 0.12 + k * 0.25, zin, 0.8));
  // a small platform where you step off, on the deck
  parts.push(box(0.8, 0.05, 0.6, 0, 0.025, zin - 0.35, 0.9));
  return merge(parts);
}

/** Colours of painted steel, by building. */
const STEEL = [0x26282c, 0x1f2a24, 0x2e2622, 0x33363b, 0x1c1f24];

/** Fire escapes for every setting (`lite`: fewer slats and no balusters, for Low / phones). */
export function buildFireEscapes(city: City, lite: boolean, layouts: (RoofLayout | null)[]): THREE.Group {
  const group = new THREE.Group();
  const ladder = new Inst();
  const landing = new Inst();
  const neck = new Inst();
  for (const e of fireEscapes(city)) {
    const b = city.buildings[e.building];
    const col = STEEL[e.building % STEEL.length];
    const c = Math.cos(e.facing);
    const s = Math.sin(e.facing);
    // Local (lx, lz) to world: +z = forward(facing), +x = local x turned by facing.
    const W = (lx: number, lz: number): [number, number] => [e.x + lx * c + lz * s, e.z - lx * s + lz * c];
    const h = e.y1 - e.y0;
    // The ladder, in one-metre modules (the last one squashed to fit) up to the deck.
    for (let y = 0; y < h - 0.01; y += 1) ladder.add(e.x, e.y0 + y, e.z, 1, Math.min(1, h - y), 1, col, e.facing);
    // A landing at every floor above the ground floor.
    for (let fy = b.base + CEILING; fy < e.y1 - ROOF_DECK - 2.2; fy += 3.4) {
      const [x, z] = W(0, 0);
      landing.add(x, fy, z, 1, 1, 1, col, e.facing);
    }
    // The gooseneck clears the parapet by a hand's breadth or more.
    const ph = layouts[e.building]?.parapet ?? 0.9;
    neck.add(e.x, e.y1, e.z, 1, Math.max(1, (ph + 0.3) / 1.15), 1, col, e.facing);
  }
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.55, metalness: 0.45 });
  ladder.build(ladderGeo(lite), mat, true, group);
  landing.build(landingGeo(lite), mat, true, group);
  neck.build(gooseneckGeo(), mat, true, group);
  return group;
}

// ---------------------------------------------------------------------------------------------
// Low / High roofs.

const UNIT = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);

/** Plain boxes for everything solid on the roofs (Low / High), parapets with a coping. */
export function buildRoofsLite(city: City, layouts: (RoofLayout | null)[]): THREE.Group {
  const group = new THREE.Group();
  const inst = new Inst();
  for (const L of layouts) {
    if (!L) continue;
    const b = city.buildings[L.building];
    const wall = new THREE.Color(b.color).multiplyScalar(0.82).getHex();
    for (const it of L.items) {
      if (!it.solid) continue;
      const y = L.deck + it.lift;
      switch (it.kind) {
        case 'parapet':
        case 'centre':
          inst.add(it.x, y - 0.05, it.z, it.w, it.h - 0.06, it.d, wall, it.ry);
          inst.add(it.x, y + it.h - 0.11, it.z, it.w + 0.04, 0.11, it.d + 0.1, 0xb9b4aa, it.ry);
          break;
        case 'tank':
          inst.add(it.x, y, it.z, it.w * 0.9, 2.3, it.d * 0.9, 0x4a4d50, it.ry);
          inst.add(it.x, y + 2.3, it.z, it.w * 1.1, it.h - 2.3, it.d * 1.1, 0x7a5d42, it.ry);
          break;
        case 'rail':
          inst.add(it.x, y, it.z, it.w, it.h, 0.05, 0x9a9fa4, it.ry);
          break;
        case 'crown':
        case 'extension':
          inst.add(it.x, y, it.z, it.w, it.h, it.d, 0x46505a, it.ry);
          break;
        case 'solar':
          inst.add(it.x, y, it.z, it.w, it.h, it.d, 0x34466e, it.ry);
          break;
        case 'bulkhead':
          inst.add(it.x, y, it.z, it.w, it.h, it.d, wall, it.ry);
          break;
        default:
          inst.add(it.x, y, it.z, it.w, it.h, it.d, it.kind === 'antenna' ? 0x8a8e92 : 0xc4c7c9, it.ry);
      }
    }
  }
  inst.build(UNIT, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }), true, group, 240);
  return group;
}
