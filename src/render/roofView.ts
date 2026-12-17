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
import { ESCAPE_GAP, escapeLook, escapeStepZ, escapeWorld, fireEscapes, ROOF_DECK } from '../world/roofs';
import { PARAPET_T, type RoofLayout } from '../world/roofProps';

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

/** Instances of one geometry, chunked on the map so off-screen chunks are culled. Flat arrays: no
 *  Matrix4 / Color objects per instance (there are tens of thousands of fire-escape parts). */
class Inst {
  private readonly mats: number[] = [];
  private readonly cols: number[] = [];
  private static readonly e = new THREE.Euler();
  private static readonly q = new THREE.Quaternion();
  private static readonly m = new THREE.Matrix4();
  private static readonly p = new THREE.Vector3();
  private static readonly sc = new THREE.Vector3();
  private static readonly c = new THREE.Color();
  /** ry turns about +y; rx / rz (applied first, in the turned frame) tilt it. */
  add(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, ry = 0, rx = 0, rz = 0): void {
    Inst.e.set(rx, ry, rz, 'YXZ');
    Inst.q.setFromEuler(Inst.e);
    Inst.m.compose(Inst.p.set(x, y, z), Inst.q, Inst.sc.set(sx, sy, sz));
    for (let k = 0; k < 16; k++) this.mats.push(Inst.m.elements[k]);
    Inst.c.setHex(color);
    this.cols.push(Inst.c.r, Inst.c.g, Inst.c.b);
  }
  get count(): number {
    return this.cols.length / 3;
  }
  build(geo: THREE.BufferGeometry, material: THREE.Material, cast: boolean, group: THREE.Group, cell = 180): void {
    const buckets = new Map<string, number[]>();
    for (let i = 0; i < this.count; i++) {
      const key = `${Math.floor(this.mats[i * 16 + 12] / cell)},${Math.floor(this.mats[i * 16 + 14] / cell)}`;
      let l = buckets.get(key);
      if (!l) buckets.set(key, (l = []));
      l.push(i);
    }
    for (const idx of buckets.values()) {
      const mesh = new THREE.InstancedMesh(geo, material, idx.length);
      const ma = mesh.instanceMatrix.array as Float32Array;
      const ca = new Float32Array(idx.length * 3);
      idx.forEach((i, n) => {
        for (let k = 0; k < 16; k++) ma[n * 16 + k] = this.mats[i * 16 + k];
        ca[n * 3] = this.cols[i * 3];
        ca[n * 3 + 1] = this.cols[i * 3 + 1];
        ca[n * 3 + 2] = this.cols[i * 3 + 2];
      });
      mesh.instanceColor = new THREE.InstancedBufferAttribute(ca, 3);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      group.add(mesh);
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Fire escape modules. Local frame: the ladder's line at x = 0, z = 0; +z out to the street, the
// building's wall face at z = -GAP; +x along the wall.

/** The ladder stands this far out from the wall face (roofs.ts puts its foot 0.45 m out). */
const GAP = ESCAPE_GAP;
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

/** Colours of painted steel, by building. */
const STEEL = [0x26282c, 0x1f2a24, 0x2e2622, 0x33363b, 0x1c1f24];
const GALV = 0x8d9194;
const SAFETY = 0xd9a514;
const RUST = [0x6e3f22, 0x5c3420, 0x7a4a2a, 0x4f3322];

/** The small parts' chunks, and how far from the camera they are drawn (rangeCull: plus the chunk's radius). */
const FINE_CELL = 90;
export const FINE_RANGE = 90;

/** One box, centred (the parts batches: every small piece is an instance of it). */
const UNIT_C = part(new THREE.BoxGeometry(1, 1, 1), 1);

/** Materials the fire escapes are drawn with: no programs of their own (see buildFireEscapes). */
export interface EscapeMaterials {
  /** Lamp lenses: lit at night (Ultra / High: nightGlow; Low: plain self-lit). */
  glow: THREE.Material;
}

/**
 * Fire escapes for every setting (`lite`: fewer slats, no balusters, rust or standoffs, for Low /
 * phones). Each is built to its `escapeLook` (roofs.ts): a landing at every floor, or switchback stair
 * flights between them, or a caged ladder; at the top the stringers run on up past the parapet and
 * bend over it (a gooseneck) down a short inner ladder onto a grating on the deck, with a safety gate
 * left open or a chain unhooked, side railings (solid: roofProps.ts `escapeArrival`) with a warning
 * plate, a wall lamp wired up over the parapet, a drainpipe, rust under the brackets, and on some a
 * hatch and a bit of roof life. Everything small is one instanced unit box (two batches: painted
 * steel, matt things), the lamp lenses a third: a few draws per map chunk.
 */
export function buildFireEscapes(city: City, lite: boolean, layouts: (RoofLayout | null)[], mats: EscapeMaterials): THREE.Group {
  const group = new THREE.Group();
  const ladder = new Inst();
  const landing = new Inst();
  const steel = new Inst(); // painted / galvanised metal pieces
  const matt = new Inst(); // wood, plastic, plants, pots, concrete
  // Small things (rust, bolts, stand-offs, the grating, chain links, conduit...): drawn near only, no shadow.
  const fine = new Inst();
  const fineMatt = new Inst();
  const lens = new Inst();
  for (const e of fireEscapes(city)) {
    const b = city.buildings[e.building];
    const L = escapeLook(e);
    const col = STEEL[e.building % STEEL.length];
    const f = e.facing;
    const W = (lx: number, lz: number): [number, number] => escapeWorld(e, lx, lz);
    /** A box in the escape's frame: centre (lx, ly above the roof deck, lz), size, turned by ry / tilted by rx, rz. */
    const P = (into: Inst, lx: number, ly: number, lz: number, w: number, h: number, d: number, c: number, ry = 0, rx = 0, rz = 0) => {
      const [x, z] = W(lx, lz);
      into.add(x, e.y1 + ly, z, w, h, d, c, f + ry, rx, rz);
    };
    const h = e.y1 - e.y0;
    const ph = layouts[e.building]?.parapet ?? 0.9;
    const rustCol = RUST[e.building % RUST.length];
    const rusty = L.rust > 0.35 && !lite;
    /** A rust run down the wall from (lx, ly): a broad head and a thin tail. */
    const streak = (lx: number, ly: number, len: number) => {
      if (!rusty) return;
      P(fine, lx, ly - 0.15, -GAP + 0.006, 0.13, 0.3, 0.008, rustCol);
      P(fine, lx + 0.01, ly - 0.3 - len / 2, -GAP + 0.005, 0.05, len, 0.008, rustCol);
    };

    // The ladder up to the deck, in one-metre modules (the last one squashed to fit), with stand-offs
    // to the wall every couple of metres.
    for (let y = 0; y < h - 0.01; y += 1) ladder.add(e.x, e.y0 + y, e.z, 1, Math.min(1, h - y), 1, col, f);
    if (!lite) {
      for (let y = 2.2; y < h - 0.6; y += 2.6) {
        for (const x of [-0.24, 0.24]) P(fine, x, y - h, -GAP / 2, 0.05, 0.05, GAP, col);
        streak(0.24 * (L.rust > 0.6 ? -1 : 1), y - h, 0.6 + L.rust * 1.4);
      }
    }

    // Down the wall: landings (balcony / switchback) or a cage.
    const floors: number[] = [];
    if (L.run !== 'cage') for (let fy = b.base + CEILING; fy < e.y1 - ROOF_DECK - 2.2; fy += 3.4) floors.push(fy);
    for (const fy of floors) {
      const [x, z] = W(0, 0);
      landing.add(x, fy, z, L.stretch, 1, 1, col, f);
      streak((LX0 + 0.15) * L.stretch, fy - 1.1 - e.y1, 0.5 + L.rust);
      streak((LX1 - 0.15) * L.stretch, fy - 1.1 - e.y1, 0.4 + L.rust * 1.6);
    }
    if (L.run === 'switchback') {
      // A stair flight from the far end of each landing up to the next, beside the ladder.
      const xb = LX1 * L.stretch - 0.2;
      const xt = 0.55;
      for (let n = 0; n + 1 < floors.length; n++) {
        const y0 = floors[n] - e.y1;
        const rise = floors[n + 1] - floors[n];
        const run = xb - xt;
        const len = Math.hypot(run, rise);
        const ang = Math.atan2(rise, -run); // the flight climbs towards -x
        const mx = (xb + xt) / 2;
        const my = y0 + rise / 2;
        for (const z of [-0.36, 0.26]) P(steel, mx, my, z, len, 0.16, 0.03, col, 0, 0, ang);
        const nT = 11;
        for (let k = 1; k <= nT; k++) {
          const t = k / (nT + 1);
          P(k % 2 ? steel : fine, xb - run * t, y0 + rise * t, -0.05, 0.2, 0.025, 0.6, col);
        }
        // handrail on the open side, a post at each end
        P(steel, mx, my + 0.9, 0.3, len, 0.04, 0.04, col, 0, 0, ang);
        P(steel, xb - 0.05, y0 + 0.45, 0.3, 0.04, 0.9, 0.04, col);
        P(steel, xt + 0.05, y0 + rise + 0.45, 0.3, 0.04, 0.9, 0.04, col);
      }
    }
    // The gooseneck's crown over the deck: a walk-through rises about a metre over the parapet.
    const top = Math.max(1.4, ph + 0.95);
    const rB = 0.3; // its bend radius
    const zin = -GAP - PARAPET_T - 0.45; // the short inner ladder down onto the roof
    if (L.run === 'cage') {
      // Hoops every ~0.85 m from head height to the top of the gooseneck's rise, straps up the outside.
      const yA = 2.3 - h;
      const yB = top - rB - 0.1;
      const hoop = 0.85;
      for (let y = yA, n = 0; y < yB; y += hoop, n++) {
        // every other hoop is drawn near only
        const into = n % 2 ? fine : steel;
        for (const sx of [-1, 1]) {
          P(into, sx * 0.37, y, 0.27, 0.012, 0.05, 0.5, col);
          P(into, sx * 0.3, y, 0.62, 0.012, 0.05, 0.24, col, sx * 0.6);
        }
        P(into, 0, y, 0.73, 0.4, 0.05, 0.012, col);
        // a stand-off to the wall at every other hoop
        if (!lite && Math.round((y - yA) / hoop) % 3 === 0) for (const sx of [-1, 1]) P(fine, sx * 0.24, y, -GAP / 2, 0.05, 0.05, GAP, col);
      }
      const straps: [number, number][] = lite ? [[-0.37, 0.3], [0.37, 0.3], [0, 0.73]] : [[-0.37, 0.3], [0.37, 0.3], [-0.26, 0.66], [0.26, 0.66], [0, 0.73]];
      for (const [x, z] of straps) P(steel, x, (yA + yB) / 2, z, 0.04, yB - yA, 0.008, col);
    }

    // The gooseneck: the stringers (with rungs) run on up past the deck, bend over the parapet and
    // come down a short inner ladder onto the roof.
    const rise = top - rB;
    for (let y = 0; y < rise - 0.01; y += 1) {
      const [xi, zi] = W(0, zin);
      ladder.add(e.x, e.y1 + y, e.z, 1, Math.min(1, rise - y), 1, col, f);
      ladder.add(xi, e.y1 + y, zi, 1, Math.min(1, rise - y), 1, col, f);
    }
    const seg = lite ? 2 : 4;
    for (const sx of [-0.24, 0.24]) {
      // the bends (quarter circles, a few straight pieces) and the bar between them
      for (const [zc, a0] of [[-rB, 0], [zin + rB, Math.PI / 2]] as [number, number][]) {
        for (let k = 0; k < seg; k++) {
          const am = a0 + ((k + 0.5) / seg) * (Math.PI / 2);
          const l = 2 * rB * Math.sin(Math.PI / 4 / seg) + 0.012;
          P(steel, sx, rise + rB * Math.sin(am), zc + rB * Math.cos(am), 0.05, l, 0.035, col, 0, -am);
        }
      }
      P(steel, sx, top, (zin - 0) / 2, 0.05, 0.035, -zin - 2 * rB + 0.01, col);
      // stays down onto the coping, and a clamp to the parapet's face
      P(steel, sx, (ph + top) / 2, -GAP - PARAPET_T / 2, 0.035, top - ph, 0.035, col);
      P(steel, sx, Math.max(0.15, ph - 0.3), -GAP / 2, 0.04, 0.04, GAP, col);
      // foot plates on the deck
      P(steel, sx, 0.01, zin, 0.12, 0.02, 0.12, GALV);
    }
    // cross ties across the crown
    for (const z of [-rB, zin + rB]) P(steel, 0, top, z, 0.48, 0.03, 0.03, col);

    // The safety gate (left swung open against the parapet) or a chain hanging off its hook.
    if (L.gate === 'gate') {
      const gx = 0.27;
      const gw = 0.46;
      P(steel, gx + gw / 2, 0.42, zin - 0.05, gw, 0.035, 0.035, SAFETY);
      P(steel, gx + gw / 2, 0.92, zin - 0.05, gw, 0.035, 0.035, SAFETY);
      for (const x of [gx + 0.02, gx + gw]) P(steel, x, 0.67, zin - 0.05, 0.035, 0.535, 0.035, SAFETY);
      if (!lite) P(fine, gx + gw / 2, 0.67, zin - 0.05, 0.03, Math.hypot(gw, 0.5), 0.02, SAFETY, 0, 0, Math.atan2(gw, 0.5));
      for (const y of [0.5, 0.85]) P(fine, 0.255, y, zin - 0.03, 0.05, 0.07, 0.05, 0x2a2b2d); // hinges
    } else {
      // a plastic safety chain, yellow and black links, hooked off and hanging from one rail
      const n = lite ? 3 : 7;
      for (let k = 0; k < n; k++) {
        const y = 0.9 - k * (lite ? 0.14 : 0.06);
        P(fine, 0.27, y, zin - 0.1, 0.03, 0.065, 0.012, k % 2 ? 0x1d1d1d : SAFETY, k % 2 ? Math.PI / 2 : 0);
      }
      P(fine, -0.27, 0.9, zin - 0.1, 0.04, 0.05, 0.04, GALV); // the hook it came off
    }

    // A grating to step onto: a frame, bearing bars, cross bars.
    const gz0 = -GAP - PARAPET_T - 0.06;
    const gz1 = escapeStepZ(e) - 0.5;
    const glen = gz0 - gz1;
    for (const x of [-0.55, 0.55]) P(fine, x, 0.035, (gz0 + gz1) / 2, 0.04, 0.07, glen, GALV);
    for (const z of [gz0, gz1]) P(fine, 0, 0.035, z, 1.14, 0.07, 0.04, GALV);
    const bars = lite ? 3 : 9;
    for (let k = 1; k < bars; k++) P(fine, -0.55 + (1.1 * k) / bars, 0.03, (gz0 + gz1) / 2, 0.012, 0.05, glen, GALV);
    if (!lite) for (let z = gz0 - 0.25; z > gz1 + 0.1; z -= 0.25) P(fine, 0, 0.055, z, 1.1, 0.012, 0.012, GALV);

    // A caged lamp on an arm off the outer stile just under the bend (lit at night, seen from the street
    // and the roof), its conduit down the stile, over the coping and down to a box on the deck.
    if (L.lamp) {
      const ly = rise - 0.4;
      P(steel, -0.36, ly + 0.1, 0, 0.22, 0.035, 0.035, 0x2b2d30); // arm
      P(steel, -0.5, ly, 0.02, 0.2, 0.2, 0.2, 0x2b2d30); // housing
      P(fine, -0.5, ly + 0.11, 0.02, 0.26, 0.03, 0.26, 0x2b2d30); // hood
      const [x, z] = W(-0.5, 0.02);
      lens.add(x, e.y1 + ly - 0.13, z, 0.16, 0.09, 0.16, 0xffe2b0, f);
      if (!lite) {
        for (const y of [-0.15, -0.11]) P(fine, -0.5, ly + y, 0.02, 0.19, 0.012, 0.19, 0x2b2d30); // cage bands
        P(fine, -0.29, (ly + ph) / 2, -0.04, 0.03, ly - ph, 0.03, 0x55585c);
        P(fine, -0.29, ph + 0.02, (-0.04 - GAP - PARAPET_T - 0.03) / 2, 0.03, 0.03, GAP + PARAPET_T, 0x55585c);
        P(fine, -0.29, ph / 2, -GAP - PARAPET_T - 0.03, 0.03, ph, 0.03, 0x55585c);
        P(fine, -0.29, 0.1, -GAP - PARAPET_T - 0.09, 0.16, 0.2, 0.1, 0x6a6e72);
      }
    }
    // A warning plate on the wall beside the top of the ladder.
    const plate = L.sign === 0 ? SAFETY : 0xe9e7e1;
    P(steel, 0.62, Math.min(-0.35, ph - 0.55), -GAP + 0.012, 0.3, 0.22, 0.012, plate);
    P(fine, 0.62, Math.min(-0.35, ph - 0.55) + 0.06, -GAP + 0.02, 0.26, 0.05, 0.006, L.sign === 0 ? 0x1b1b1b : 0xb3261e);
    streak(0.0, Math.max(-0.6, ph - 0.3), 0.8 + L.rust * 1.8);
    if (L.rust > 0.7) streak(-0.3, Math.max(-0.6, ph - 0.3), 0.5 + L.rust);

    // A drainpipe down the wall beside it: hopper head under a scupper through the parapet, collars, a shoe.
    if (L.pipe) {
      const px = -1.15 * Math.max(1, L.stretch * 0.95);
      const pc = L.rust > 0.5 ? 0x26282a : 0x5f6366;
      const pz = -GAP + 0.075;
      const yTop = -0.12;
      P(steel, px, (yTop - h + 0.25) / 2, pz, 0.09, yTop - (0.25 - h), 0.09, pc);
      P(steel, px, yTop + 0.06, pz + 0.02, 0.24, 0.22, 0.2, pc); // hopper head
      P(steel, px, 0.06, -GAP - PARAPET_T / 2, 0.14, 0.08, PARAPET_T + 0.04, 0x4a4d50); // scupper
      P(fine, px, 0.12 - h, pz + 0.08, 0.09, 0.3, 0.09, pc, 0, 0.6); // shoe
      if (!lite) for (let y = -h + 1.6; y < yTop - 0.4; y += 1.8) P(fine, px, y, pz - 0.02, 0.13, 0.04, 0.12, pc);
    }
  }

  // The bits at the tops that the simulation makes solid (roofProps.ts escapeArrival).
  for (const Lay of layouts) {
    if (!Lay) continue;
    const b = city.buildings[Lay.building];
    const col = STEEL[Lay.building % STEEL.length];
    for (const it of Lay.items) {
      const c = Math.cos(it.ry);
      const s = Math.sin(it.ry);
      /** A box in the item's frame (centre lx, ly over the deck, lz). */
      const Q = (into: Inst, lx: number, ly: number, lz: number, w: number, hh: number, d: number, cc: number, ry = 0, rx = 0, rz = 0) =>
        into.add(it.x + lx * c + lz * s, Lay.deck + ly, it.z - lx * s + lz * c, w, hh, d, cc, it.ry + ry, rx, rz);
      switch (it.kind) {
        case 'escrail': {
          const rc = (Lay.building >> 1) % 3 === 0 ? SAFETY : (Lay.building >> 1) % 3 === 1 ? GALV : col;
          for (const z of [-it.d / 2 + 0.03, 0, it.d / 2 - 0.03]) Q(steel, 0, it.h / 2, z, 0.045, it.h, 0.045, rc);
          Q(steel, 0, it.h, 0, 0.05, 0.045, it.d, rc);
          Q(steel, 0, it.h * 0.52, 0, 0.035, 0.035, it.d - 0.04, rc);
          if (!lite) Q(fine, 0, 0.06, 0, 0.012, 0.1, it.d - 0.06, rc);
          if (it.k !== 0) {
            // the warning plate, facing the lane
            const yel = (Lay.building * 7) % 5 < 3;
            Q(steel, it.k * 0.03, 0.72, 0, 0.012, 0.24, 0.34, yel ? SAFETY : 0xe9e7e1);
            Q(fine, it.k * 0.038, 0.79, 0, 0.005, 0.05, 0.3, yel ? 0x1b1b1b : 0xb3261e);
          }
          break;
        }
        case 'hatch': {
          Q(matt, 0, 0.17, 0, it.w, 0.34, it.d, 0x75736f); // curb
          Q(steel, 0, 0.38, 0, it.w + 0.06, 0.07, it.d + 0.06, b.district === 'harbor' ? 0x5d6a5a : GALV); // lid
          if (!lite) {
            Q(fine, 0, 0.44, it.d * 0.3, 0.3, 0.04, 0.04, 0x2a2b2d); // handle
            for (const x of [-0.3, 0.3]) Q(fine, x, 0.36, -it.d / 2 - 0.03, 0.12, 0.06, 0.04, 0x2a2b2d); // hinges
            Q(fine, 0, 0.46, 0, 0.5, 0.012, 0.012, 0x3a3c3e, 0.8); // a seam
          }
          break;
        }
        case 'chair': {
          const pc = [0x2f6b4a, 0x2c4f86, 0xd9d6cf, 0xb33a2e][Lay.building % 4];
          Q(matt, 0, 0.46, 0.02, 0.44, 0.035, 0.42, pc); // seat
          Q(matt, 0, 0.72, -0.22, 0.44, 0.3, 0.03, pc, 0, -0.18); // back
          // X legs on each side, the back legs up to the back rest
          for (const x of [-0.21, 0.21]) {
            Q(fine, x, 0.23, 0.02, 0.025, 0.56, 0.025, 0x9a9ea2, 0, 0.62);
            Q(fine, x, 0.23, 0.02, 0.025, 0.56, 0.025, 0x9a9ea2, 0, -0.62);
            Q(fine, x, 0.62, -0.18, 0.025, 0.42, 0.025, 0x9a9ea2, 0, -0.18);
          }
          break;
        }
        case 'crate': {
          const n = it.h > 0.8 ? 2 : 1;
          const ch = it.h / n;
          for (let k = 0; k < n; k++) {
            const tw = k ? 0.25 : 0;
            const wc = k ? 0x8c6a42 : 0xa27c4e;
            Q(matt, 0, ch * (k + 0.5), 0, it.w - 0.04, ch - 0.02, it.d - 0.04, wc, tw);
            if (!lite) for (const y of [0.15, 0.85]) Q(fineMatt, 0, ch * (k + y), 0, it.w, 0.08, it.d, 0x6e5233, tw); // bands
          }
          break;
        }
        case 'planter': {
          for (const x of [-0.25, 0.25]) {
            Q(matt, x, 0.18, 0, 0.36, 0.36, 0.36, 0x9c5a38); // pot
            Q(matt, x, 0.38, 0, 0.42, 0.06, 0.42, 0x8a4c2e); // rim
            const g = x < 0 ? 0x3d6b2f : 0x4f7a34;
            Q(matt, x, 0.52, 0, 0.36, 0.24, 0.36, g, 0.4);
            if (!lite) Q(fineMatt, x + 0.03, 0.66, -0.02, 0.24, 0.2, 0.24, x < 0 ? 0x4a7d38 : 0x5d8a3c, 1.1, 0.2);
          }
          break;
        }
        default:
          break;
      }
    }
  }
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.55, metalness: 0.45 });
  // Same program as `mat` (roughness / metalness are uniforms).
  const mattMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.9, metalness: 0 });
  ladder.build(ladderGeo(lite), mat, true, group);
  landing.build(landingGeo(lite), mat, true, group);
  steel.build(UNIT_C, mat, true, group);
  matt.build(UNIT_C, mattMat, true, group, 360);
  if (!lite) {
    const near = new THREE.Group();
    fine.build(UNIT_C, mat, false, near, FINE_CELL);
    fineMatt.build(UNIT_C, mattMat, false, near, FINE_CELL);
    for (const m of [...near.children]) {
      m.userData.range = FINE_RANGE;
      group.add(m);
    }
  }
  lens.build(UNIT_C, mats.glow, false, group, 360);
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
        case 'escrail':
        case 'hatch':
        case 'chair':
        case 'crate':
        case 'planter':
          break; // drawn with the fire escapes (buildFireEscapes)
        default:
          inst.add(it.x, y, it.z, it.w, it.h, it.d, it.kind === 'antenna' ? 0x8a8e92 : 0xc4c7c9, it.ry);
      }
    }
  }
  inst.build(UNIT, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }), true, group, 240);
  return group;
}
