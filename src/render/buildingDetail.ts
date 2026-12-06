/**
 * Ultra: architectural relief on every building, so the city stops reading as
 * plain boxes. Stepped cornices with dentils and brackets, string courses,
 * rusticated plinths, quoins, door cases, real shopfronts (glass with a
 * parallax-mapped shop behind it, lit at night), striped awnings, wrought-iron
 * and stacked balconies, window AC units, drainpipes, wall lanterns; on the
 * roofs parapets with copings, AC units with fan grilles, vents, stair
 * bulkheads, timber water tanks on legs, skylights, satellite dishes and guard
 * rails; tower fins, setback crowns, louvred plant rooms and lit masts.
 *
 * Render-only (reads the city, never changes it). Everything sits outside the
 * outer wall faces or on the roof, so nothing intrudes into a ground-floor room
 * or a doorway. Thousands of pieces are instanced into map chunks, and the
 * small pieces are hidden by camera distance.
 */
import { wallColor } from './wallColor';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Building, City } from '../world/city';
import { CEILING } from '../world/interiors';
import { fireEscapes } from '../world/roofs';

/** Window grid of the facade shader (first row above the ground floor, row pitch, bay width). */
const FLOOR0 = CEILING + 0.6;
const FLOOR_H = 3.4;
const BAY = 3.1;
/** The existing roof membrane sits this far above the building top. */
const ROOF_UP = 0.66;

// ---------------------------------------------------------------------------
// Deterministic per-building hash (renderer-only, but stable between runs).
function hash(i: number, k: number): number {
  const s = Math.sin(i * 127.1 + k * 311.7 + 17.3) * 43758.5453;
  return s - Math.floor(s);
}
const pick = <T,>(arr: T[], h: number): T => arr[Math.floor(h * arr.length) % arr.length];
const shade = (c: number, k: number): number => new THREE.Color(c).multiplyScalar(k).getHex();
const lum = (c: number): number => {
  const col = new THREE.Color(c);
  return col.r * 0.3 + col.g * 0.59 + col.b * 0.11;
};

// ---------------------------------------------------------------------------
// Geometry library. Every part gets position/normal/uv/color so parts merge.

function prep(g: THREE.BufferGeometry, shadeK = 1): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  if (!ng.getAttribute('uv')) ng.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((ng.getAttribute('position').count) * 2), 2));
  const n = ng.getAttribute('position').count;
  const col = new Float32Array(n * 3).fill(shadeK);
  ng.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  for (const k of Object.keys(ng.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) ng.deleteAttribute(k);
  return ng;
}
/** A box part: size, centre, grey shade (multiplies the instance colour). */
function bx(w: number, h: number, d: number, x: number, y: number, z: number, k = 1, ry = 0, rx = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return prep(g, k);
}
function cyl(r0: number, r1: number, h: number, x: number, y: number, z: number, k = 1, seg = 12, open = false): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r0, r1, h, seg, 1, open);
  g.translate(x, y, z);
  return prep(g, k);
}
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts, false);
  if (!g) throw new Error('buildingDetail: merge failed');
  g.computeBoundingSphere();
  return g;
}

/**
 * A moulding profile (points in (out, up)) extruded along local X from -0.5 to
 * 0.5, its back on the wall plane z = 0 and its bottom at y = 0.
 */
function profileGeometry(pts: [number, number][], k = 1): THREE.BufferGeometry {
  const shape = new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false, curveSegments: 3 });
  // (a, b, c) -> (0.5 - c, b, a): extrusion runs along X, the profile faces +Z.
  g.applyMatrix4(new THREE.Matrix4().set(0, 0, -1, 0.5, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1));
  return prep(g, k);
}

/** Classical cornice: frieze, bed mouldings, corona with drip, cyma; 0.68 tall, 0.58 out. */
function corniceGeo(): THREE.BufferGeometry {
  return merge([
    profileGeometry([
      [0, 0], [0.05, 0], [0.05, 0.1], [0.1, 0.13], [0.12, 0.2], [0.12, 0.26], [0.2, 0.29], [0.2, 0.34],
      [0.46, 0.39], [0.5, 0.41], [0.5, 0.55], [0.54, 0.56], [0.58, 0.6], [0.58, 0.64], [0, 0.68],
    ]),
  ]);
}
/** Plain projecting band with a weathered top (string course, sill band). */
function bandGeo(): THREE.BufferGeometry {
  return profileGeometry([[0, 0], [0.1, 0], [0.12, 0.03], [0.12, 0.08], [0.15, 0.1], [0.15, 0.17], [0.0, 0.22]]);
}
/** Fifteen dentils over 3 m, under the corona (y 0..0.12, out to 0.24). */
function dentilGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 15; i++) parts.push(bx(0.037, 0.12, 0.24, -0.5 + (i + 0.5) / 15, 0.06, 0.12, 1));
  // x is in units of the 2 m segment, so scale x by the segment length / 2.
  return merge(parts);
}
/** Scrolled console bracket, 0.16 wide, 0.42 tall, 0.44 deep. */
function bracketGeo(): THREE.BufferGeometry {
  const pts: [number, number][] = [[0, 0], [0.08, 0], [0.1, 0.05]];
  for (let i = 0; i <= 6; i++) {
    const a = (i / 6) * Math.PI * 0.5;
    pts.push([0.1 + 0.3 * Math.sin(a), 0.05 + 0.3 * (1 - Math.cos(a))]);
  }
  pts.push([0.44, 0.36], [0.44, 0.42], [0, 0.42]);
  const g = profileGeometry(pts);
  g.scale(0.16, 1, 1);
  return g;
}
/** Four console brackets spread over 2.4 m (scale x by segment length / 2.4). */
function bracketRowGeo(): THREE.BufferGeometry {
  return merge([-0.9, -0.3, 0.3, 0.9].map((x) => bracketGeo().translate(x, 0, 0)));
}
/** Stepped-gable copings for a canal house 1 m wide (scale x by the facade width), finial on top. */
function canalCopingGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 3; k++) {
    const hw = (0.92 - k * 0.28) / 2;
    const y = 0.9 + k * 1.6 + 0.86;
    for (const s of [-1, 1]) parts.push(bx(0.075, 0.12, 0.66, s * (hw - 0.02), y, 0, 1));
    if (k === 2) parts.push(bx(hw * 2 + 0.02, 0.14, 0.66, 0, y + 0.01, 0, 1));
    // Sandstone corner blocks at the foot of each step.
    for (const s of [-1, 1]) parts.push(bx(0.05, 0.5, 0.56, s * (hw - 0.025), y - 1.4, 0, 0.95));
  }
  parts.push(bx(0.045, 0.6, 0.3, 0, 0.9 + 3 * 1.6 + 0.3, 0.03, 1));
  return merge(parts);
}
/** One side of a roof parapet, 1 m long (scale x), 0.55 m tall wall with a coping. */
function parapetGeo(): THREE.BufferGeometry {
  return merge([bx(1, 0.6, 0.3, 0, 0.25, -0.15, 0.9), bx(1, 0.09, 0.46, 0, 0.59, -0.12, 1.07)]);
}
/** Base course 1 m long and 1 m deep below y = 0 (scale x, y), with a weathered cap on top. */
function plinthGeo(): THREE.BufferGeometry {
  return merge([bx(1, 1, 0.12, 0, -0.5, 0.06, 1), bx(1, 0.07, 0.18, 0, 0.0, 0.09, 1.12)]);
}
/** Triangular pediment, 1 m wide (x), 1 m tall, 1 m deep from z = -0.5 to 0.5 with a raking cornice lip. */
function pedimentGeo(): THREE.BufferGeometry {
  const tri = new THREE.Shape([new THREE.Vector2(-0.5, 0), new THREE.Vector2(0.5, 0), new THREE.Vector2(0, 1)]);
  const g = new THREE.ExtrudeGeometry(tri, { depth: 1, bevelEnabled: false });
  g.translate(0, 0, -0.5);
  const lip = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-0.56, -0.06), new THREE.Vector2(0.56, -0.06), new THREE.Vector2(0, 1.08)]), { depth: 0.12, bevelEnabled: false });
  lip.translate(0, 0, 0.45);
  return merge([prep(g, 1), prep(lip, 1.08)]);
}
/** Pilaster 1 unit tall (scale y by its height): shaft, moulded base and capital. */
function pilasterGeo(): THREE.BufferGeometry {
  return merge([bx(0.5, 1, 0.22, 0, 0.5, 0.11, 0.98), bx(0.64, 0.025, 0.3, 0, 0.0125, 0.15, 1.04), bx(0.68, 0.03, 0.32, 0, 0.985, 0.16, 1.06), bx(0.6, 0.015, 0.27, 0, 0.962, 0.135, 1.02)]);
}
/** Shop window base for a 1 m run (scale x): stall riser with a panel, a sill, the transom bar (y from the floor). */
function shopSegGeo(): THREE.BufferGeometry {
  return merge([bx(1, 1.5, 0.16, 0, -0.15, 0.08, 1), bx(1, 0.3, 0.03, 0, 0.3, 0.17, 0.85), bx(1.01, 0.06, 0.26, 0, 0.63, 0.13, 1.5), bx(1, 0.07, 0.1, 0, 2.42, 0.1, 1)]);
}
/** Quoin stones for one storey (3.4 m) at a corner: building at x<0, z<0. */
function quoinGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    const long = i % 2 === 0;
    const a = long ? 0.9 : 0.5;
    const c = long ? 0.5 : 0.9;
    const y = i * 0.68 + 0.34;
    parts.push(bx(a + 0.07, 0.6, c + 0.07, -a / 2 + 0.035, y, -c / 2 + 0.035, 0.96 + (i % 3) * 0.03));
  }
  return merge(parts);
}
/** Rusticated ground floor: five channelled courses over 4 m, 1 m long (scale x). */
function rusticGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [bx(1, 4, 0.05, 0, 2, 0.025, 0.8)];
  for (let i = 0; i < 5; i++) parts.push(bx(1, 0.72, 0.11, 0, i * 0.8 + 0.4, 0.055, 1));
  return merge(parts);
}
/** Balcony railing, 2.6 m wide x 1.0 m deep x 1.0 m tall, open to the wall (z = 0). */
function balconyRailGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const W = 2.6, D = 1.0, H = 1.0;
  parts.push(bx(W + 0.06, 0.05, 0.06, 0, H, D, 1), bx(W, 0.04, 0.04, 0, 0.12, D, 1));
  for (const s of [-1, 1]) {
    parts.push(bx(0.06, 0.05, D, s * W / 2, H, D / 2, 1), bx(0.04, 0.04, D, s * W / 2, 0.12, D / 2, 1));
    parts.push(bx(0.06, H, 0.06, s * W / 2, H / 2, D, 1));
    for (let z = 0.15; z < D - 0.05; z += 0.14) parts.push(bx(0.022, H - 0.1, 0.022, s * W / 2, H / 2, z, 1));
  }
  for (let x = -W / 2 + 0.14; x < W / 2 - 0.05; x += 0.13) parts.push(bx(0.022, H - 0.1, 0.022, x, H / 2, D, 1));
  return merge(parts);
}
/** Wrought-iron run, 1.3 m (front only), with a scrolled band near the top. */
function ironRunGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [bx(2.6, 0.05, 0.07, 0, 1.0, 0, 1), bx(2.6, 0.03, 0.03, 0, 0.1, 0, 1), bx(2.6, 0.025, 0.03, 0, 0.76, 0, 1), bx(2.6, 0.025, 0.03, 0, 0.92, 0, 1)];
  for (let i = 0; i < 20; i++) parts.push(bx(0.02, 0.9, 0.02, -1.3 + (i + 0.5) * 0.13, 0.55, 0, 1));
  for (let i = 0; i < 10; i++) parts.push(bx(0.09, 0.09, 0.018, -1.3 + (i + 0.5) * 0.26, 0.84, 0, 1, 0, 0).rotateZ(0).translate(0, 0, 0));
  return merge(parts);
}
/** Roof guard rail, 2 m. */
function roofRailGeo(): THREE.BufferGeometry {
  return merge([bx(0.05, 1.1, 0.05, -1, 0.55, 0), bx(2, 0.045, 0.045, 0, 1.08, 0), bx(2, 0.035, 0.035, 0, 0.55, 0)]);
}
/** Rooftop condenser: casing, fan disc and grille, side louvres. */
function acGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [bx(1.2, 0.85, 1.0, 0, 0.45, 0, 1), bx(1.26, 0.06, 1.06, 0, 0.9, 0, 0.9), bx(1.1, 0.06, 0.9, 0, 0.03, 0, 0.5)];
  parts.push(cyl(0.38, 0.38, 0.04, 0, 0.92, 0, 0.12, 16));
  parts.push(cyl(0.1, 0.1, 0.06, 0, 0.94, 0, 0.6, 8));
  const ring = new THREE.TorusGeometry(0.38, 0.025, 4, 18);
  ring.rotateX(Math.PI / 2);
  ring.translate(0, 0.95, 0);
  parts.push(prep(ring, 0.7));
  for (const a of [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4]) parts.push(bx(0.76, 0.015, 0.02, 0, 0.955, 0, 0.7, a));
  for (let i = 0; i < 6; i++) {
    const y = 0.18 + i * 0.11;
    for (const s of [-1, 1]) parts.push(bx(0.02, 0.04, 0.9, s * 0.605, y, 0, 0.35));
    parts.push(bx(1.1, 0.04, 0.02, 0, y, 0.505, 0.35));
  }
  return merge(parts);
}
/** Window air conditioner (sticks out of the wall along +z), with its bracket. */
function winAcGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [bx(0.66, 0.42, 0.52, 0, 0.21, 0.2, 1), bx(0.6, 0.34, 0.02, 0, 0.21, 0.465, 0.45)];
  for (let i = 0; i < 6; i++) parts.push(bx(0.58, 0.012, 0.02, 0, 0.08 + i * 0.05, 0.478, 0.3));
  parts.push(bx(0.04, 0.04, 0.5, -0.25, -0.03, 0.2, 0.4), bx(0.04, 0.04, 0.5, 0.25, -0.03, 0.2, 0.4));
  parts.push(bx(0.04, 0.4, 0.04, -0.25, -0.22, 0.02, 0.4, 0, -0.75), bx(0.04, 0.4, 0.04, 0.25, -0.22, 0.02, 0.4, 0, -0.75));
  return merge(parts);
}
/** Mushroom vent / soil stack. */
function ventGeo(): THREE.BufferGeometry {
  return merge([cyl(0.11, 0.11, 0.8, 0, 0.4, 0, 1, 10), cyl(0.2, 0.2, 0.06, 0, 0.86, 0, 0.9, 12), cyl(0.02, 0.22, 0.14, 0, 0.96, 0, 0.85, 12), cyl(0.16, 0.16, 0.08, 0, 0.04, 0, 0.6, 10)]);
}
/** Turbine ventilator. */
function turbineGeo(): THREE.BufferGeometry {
  const s = new THREE.SphereGeometry(0.3, 12, 8);
  s.scale(1, 0.85, 1);
  s.translate(0, 0.75, 0);
  return merge([cyl(0.16, 0.18, 0.5, 0, 0.25, 0, 0.7, 10), prep(s, 1), cyl(0.05, 0.05, 0.1, 0, 1.05, 0, 0.6, 6)]);
}
/** Timber water tank on a steel stand: tank, hoops, conical roof, finial, legs, braces, ladder. */
function tankGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const legH = 2.2;
  const r = 1.35;
  const tank = new THREE.CylinderGeometry(r, r * 1.04, 2.8, 18, 1);
  tank.translate(0, legH + 1.4 + 0.15, 0);
  parts.push(prep(tank, 1));
  for (const y of [0.35, 1.05, 1.75, 2.45]) {
    const hoop = new THREE.TorusGeometry(r * 1.02 + 0.01, 0.025, 4, 22);
    hoop.rotateX(Math.PI / 2);
    hoop.translate(0, legH + 0.15 + y, 0);
    parts.push(prep(hoop, 0.32));
  }
  parts.push(cyl(0.06, r * 1.12, 0.9, 0, legH + 2.95 + 0.45, 0, 0.62, 18));
  parts.push(cyl(0.05, 0.05, 0.3, 0, legH + 3.95, 0, 0.4, 6));
  parts.push(bx(r * 2.3, 0.15, r * 2.3, 0, legH + 0.08, 0, 0.35));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) parts.push(bx(0.14, legH, 0.14, sx * r * 0.78, legH / 2, sz * r * 0.78, 0.3));
    parts.push(bx(0.05, 0.05, r * 2.2, sx * r * 0.78, legH * 0.5, 0, 0.3, 0, 0.75));
    parts.push(bx(r * 2.2, 0.05, 0.05, 0, legH * 0.5, sx * r * 0.78, 0.3, 0, 0));
  }
  for (const s of [-1, 1]) parts.push(bx(0.04, 5.8, 0.04, s * 0.2, 2.9, r * 1.08, 0.3));
  for (let y = 0.3; y < 5.6; y += 0.35) parts.push(bx(0.4, 0.03, 0.03, 0, y, r * 1.08, 0.3));
  return merge(parts);
}
/** Satellite dish on a short mast (dish faces +z, tilted up). */
function dishGeo(): THREE.BufferGeometry {
  const dish = new THREE.SphereGeometry(0.55, 14, 6, 0, Math.PI * 2, 0, 0.62);
  dish.rotateX(Math.PI / 2 + 0.55);
  dish.scale(1, 1, 0.6);
  const back = dish.clone();
  back.scale(0.98, 0.98, 0.98);
  back.translate(0, 0, -0.02);
  // Flip the back shell's winding so both sides of the dish render with one-sided materials.
  const bi = back.toNonIndexed();
  const pos = bi.getAttribute('position');
  for (let i = 0; i < pos.count; i += 3) {
    for (let c = 0; c < 3; c++) {
      const t = pos.getComponent(i + 1, c);
      pos.setComponent(i + 1, c, pos.getComponent(i + 2, c));
      pos.setComponent(i + 2, c, t);
    }
  }
  bi.computeVertexNormals();
  dish.translate(0, 0.9, 0);
  bi.translate(0, 0.9, 0);
  return merge([prep(dish, 1), prep(bi, 0.9), cyl(0.04, 0.04, 0.9, 0, 0.45, 0, 0.5, 6), bx(0.03, 0.03, 0.55, 0, 1.05, 0.3, 0.5, 0, -0.5), bx(0.08, 0.08, 0.12, 0, 1.2, 0.56, 0.4), bx(0.4, 0.05, 0.4, 0, 0.03, 0, 0.5)]);
}
/** Glass hip of a skylight: square pyramid, base 1 x 1 at y = 0, apex at y = 1. */
function hipGeo(): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1);
  g.rotateY(Math.PI / 4);
  g.translate(0, 0.5, 0);
  return prep(g, 1);
}
/** Wall lantern: bracket, cage and cap (the glass is separate, lit at night). */
function lanternGeo(): THREE.BufferGeometry {
  return merge([
    bx(0.06, 0.06, 0.34, 0, 0.42, 0.17, 1), bx(0.14, 0.2, 0.04, 0, 0.32, 0.02, 1),
    cyl(0.02, 0.17, 0.12, 0, 0.36, 0.34, 1, 4), bx(0.2, 0.03, 0.2, 0, 0.0, 0.34, 1),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => bx(0.015, 0.3, 0.015, sx * 0.09, 0.15, 0.34 + sz * 0.09, 1))),
  ]);
}
/** Drainpipe hopper head and shoe. */
function hopperGeo(): THREE.BufferGeometry {
  return merge([bx(0.36, 0.3, 0.3, 0, 0, 0.15, 1), bx(0.42, 0.06, 0.36, 0, 0.16, 0.18, 1), cyl(0.07, 0.04, 0.2, 0, -0.25, 0.12, 1, 8)]);
}
/** Louvre panel for plant rooms: 2 m wide, 2.4 m tall, slats tilted. */
function louvreGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [bx(2, 2.4, 0.05, 0, 1.2, 0, 0.25), bx(0.08, 2.4, 0.16, -0.96, 1.2, 0.08, 1), bx(2, 0.08, 0.16, 0, 0.04, 0.08, 1), bx(2, 0.08, 0.16, 0, 2.36, 0.08, 1)];
  for (let y = 0.2; y < 2.3; y += 0.14) parts.push(bx(1.88, 0.02, 0.17, 0, y, 0.09, 0.85, 0, 0.7));
  return merge(parts);
}
/** Striped canvas awning, 1 m wide (scale x): slope out 1.2 m and down, scalloped valance. */
function awningGeo(): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[], ua: number, ub: number, va = 0, vb = 1) => {
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    uv.push(ua, va, ub, va, ub, vb, ua, va, ub, vb, ua, vb);
  };
  const N = 16;
  const out = 1.25;
  const drop = 0.62;
  for (let i = 0; i < N; i++) {
    const x0 = -0.5 + i / N;
    const x1 = -0.5 + (i + 1) / N;
    // Canvas slope (slightly sagging).
    const sag = 0.04;
    const mid = [0.5 * out, -0.5 * drop - sag];
    quad([x0, 0, 0], [x1, 0, 0], [x1, mid[1], mid[0]], [x0, mid[1], mid[0]], x0 + 0.5, x1 + 0.5);
    quad([x0, mid[1], mid[0]], [x1, mid[1], mid[0]], [x1, -drop, out], [x0, -drop, out], x0 + 0.5, x1 + 0.5);
    // Valance with scallops.
    const sc = (x: number) => -drop - 0.2 - 0.07 * Math.abs(Math.sin((x + 0.5) * Math.PI * 4));
    pos.push(x0, -drop, out, x1, -drop, out, x1, sc(x1), out, x0, -drop, out, x1, sc(x1), out, x0, sc(x0), out);
    uv.push(x0 + 0.5, 0, x1 + 0.5, 0, x1 + 0.5, 1, x0 + 0.5, 0, x1 + 0.5, 1, x0 + 0.5, 1);
  }
  // Side cheeks.
  for (const x of [-0.5, 0.5]) {
    pos.push(x, 0, 0, x, -drop, out, x, -drop - 0.22, out);
    uv.push(0, 0, 0, 0, 0, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  const p = prep(g, 1);
  p.computeBoundingSphere();
  return p;
}

// ---------------------------------------------------------------------------
// Materials (all Ultra-only). Ultra bakes the physical sky into scene.environment
// at full strength, so reflections need no boost (envK 1 everywhere: anything more
// turns metal trim and glass into white glare).

type Uniforms = { uNight: { value: number }; uTime: { value: number } };

function standard(name: string, params: THREE.MeshStandardMaterialParameters, u: Uniforms, envK: number, patch?: (s: THREE.WebGLProgramParametersWithUniforms) => void): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, ...params });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = u.uNight;
    shader.uniforms.uTime = u.uTime;
    shader.uniforms.uEnvK = { value: envK };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;\nuniform float uTime;\nuniform float uEnvK;')
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n#ifdef USE_ENVMAP\nradiance *= uEnvK;\n#endif');
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uNight;\nuniform float uTime;');
    patch?.(shader);
  };
  m.customProgramCacheKey = () => `bd-${name}`;
  return m;
}

const WORLD_VARYINGS_V = `
varying vec3 vBdW;
varying vec3 vBdN;`;
const WORLD_POS_V = `#include <worldpos_vertex>
{
  vec4 bdP = vec4(transformed, 1.0);
  vec3 bdN = objectNormal;
  #ifdef USE_INSTANCING
    bdP = instanceMatrix * bdP;
    bdN = mat3(instanceMatrix) * bdN;
  #endif
  vBdW = (modelMatrix * bdP).xyz;
  vBdN = normalize(mat3(modelMatrix) * bdN);
}`;

/** Shop window: dark glass that mirrors the street, with a shop behind it (interior mapping). */
function shopGlassMaterial(u: Uniforms, lobby = false): THREE.MeshStandardMaterial {
  return standard(lobby ? 'lobbyglass' : 'shopglass', { roughness: 0.14, metalness: 0.0 }, u, 1, (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLP;\nvarying vec3 vLC;\nflat varying vec3 vSc;\nvarying vec3 vON;\nflat varying float vSeed;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        {
          mat4 bdIm = modelMatrix;
          #ifdef USE_INSTANCING
            bdIm = modelMatrix * instanceMatrix;
          #endif
          vec3 sc = vec3(length(bdIm[0].xyz), length(bdIm[1].xyz), length(bdIm[2].xyz));
          vec3 camL = (inverse(bdIm) * vec4(cameraPosition, 1.0)).xyz;
          vLP = position * sc;
          vLC = camL * sc;
          vSc = sc;
          vON = normal;
          vSeed = fract(sin(dot(bdIm[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
        }`,
      );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLP;\nvarying vec3 vLC;\nflat varying vec3 vSc;\nvarying vec3 vON;\nflat varying float vSeed;')
      // Shop windows seen along the street mirror the buildings across it, not the bright sky.
      .replace('radiance *= uEnvK;', 'radiance *= uEnvK;\n{ vec3 bdR = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix); radiance *= mix(0.3, 1.0, smoothstep(0.05, 0.5, bdR.y)); }')
      .replace('#include <color_fragment>', '#include <color_fragment>\nvec3 bdTint = diffuseColor.rgb;\ndiffuseColor.rgb = vec3(0.012, 0.014, 0.016);')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (vON.z > 0.5) {
          vec3 bdE0 = totalEmissiveRadiance;
          ${lobby ? LOBBY_GLSL : SHOP_GLSL}
          // Fresnel: seen along the street the glass mostly reflects, so the lit room fades out.
          float bdCos = abs(normalize(vLP - vLC).z);
          float bdT = 1.0 - (0.04 + 0.96 * pow(1.0 - bdCos, 5.0));
          totalEmissiveRadiance = bdE0 + (totalEmissiveRadiance - bdE0) * bdT * mix(0.55, 1.0, smoothstep(0.08, 0.4, bdCos));
        }`,
      );
  });
}

/** Behind a shop window: a 4.2 m deep shop (shelves, a bar or clothes rails, a counter). */
const SHOP_GLSL = /* glsl */ `
          vec3 ro = vLP;
          vec3 rd = normalize(vLP - vLC);
          rd.z = min(rd.z, -0.02);
          float hx = vSc.x * 0.5 + 0.6;
          float yb = -vSc.y * 0.5 - 0.62;
          float yt = vSc.y * 0.5 + 0.9;
          float D = 4.2;
          float tx = ((rd.x > 0.0 ? hx : -hx) - ro.x) / (abs(rd.x) < 1e-4 ? 1e-4 : rd.x);
          float ty = ((rd.y > 0.0 ? yt : yb) - ro.y) / (abs(rd.y) < 1e-4 ? 1e-4 : rd.y);
          float tz = (-D - ro.z) / rd.z;
          float t = min(min(tx, ty), tz);
          // A counter / display table across the room at 1.5 m, 1 m tall.
          float tc = (-1.5 - ro.z) / rd.z;
          vec3 hc = ro + rd * tc;
          float kind = floor(vSeed * 3.0);
          float counter = step(tc, t) * step(hc.y - yb, 1.0) * step(abs(hc.x + (vSeed - 0.5) * vSc.x * 0.6), vSc.x * 0.3 + 0.4);
          vec3 h = ro + rd * t;
          // Walls in a shop are rarely white: painted, panelled or stacked with stock (varies by shop).
          vec3 wall = mix(mix(vec3(0.42, 0.4, 0.37), vec3(0.62, 0.58, 0.52), fract(vSeed * 17.0)), bdTint * 0.5, 0.35);
          vec3 col;
          if (counter > 0.5) {
            float top = smoothstep(0.9, 0.95, hc.y - yb);
            col = mix(vec3(0.32, 0.24, 0.18) * (0.8 + 0.2 * step(0.5, fract(hc.x * 1.7))), vec3(0.85), top);
            t = tc;
            h = hc;
          } else if (t == tz) {
            float yy = h.y - yb;
            if (kind == 0.0) {
              // Shelves of goods.
              float row = floor(yy / 0.42);
              float sh = fract(yy / 0.42);
              float item = floor(h.x / 0.19 + row * 0.37);
              float r = fract(sin(item * 12.9898 + row * 78.233 + vSeed * 91.7) * 43758.5453);
              vec3 goods = mix(vec3(0.55), vec3(r, fract(r * 7.13), fract(r * 3.71)), 0.55) * (0.7 + 0.5 * fract(r * 11.0));
              float shelf = step(0.25, yy) * step(yy, 2.35);
              float hasItem = step(0.1, sh) * step(sh, 0.45 + 0.45 * fract(r * 5.3)) * step(r, 0.85) * step(0.06, fract(h.x / 0.19));
              col = mix(wall * 0.8, goods, hasItem * shelf);
              col = mix(col, vec3(0.86), (1.0 - step(0.05, sh)) * shelf);
            } else if (kind == 1.0) {
              // Back bar with bottles and a lit menu board.
              float bar = step(yy, 1.05);
              float board = step(1.75, yy) * step(yy, 2.55) * step(abs(h.x), vSc.x * 0.35 + 0.4);
              float bottles = step(1.15, yy) * step(yy, 1.15 + 0.32 * fract(h.x * 9.7)) * step(0.4, fract(h.x * 6.0));
              col = mix(wall * 0.7, vec3(0.28, 0.2, 0.15), bar);
              col = mix(col, mix(vec3(0.3, 0.5, 0.35), vec3(0.6, 0.35, 0.2), step(0.5, fract(h.x * 2.3))), bottles);
              col = mix(col, vec3(1.6, 1.5, 1.3) * (0.7 + 0.3 * step(0.5, fract(yy * 9.0))), board);
            } else {
              // Boutique: clothes on a rail, framed pictures.
              float rail = step(1.0, yy) * step(yy, 1.0 + 0.8 * (0.6 + 0.4 * fract(sin(floor(h.x / 0.12) * 4.1) * 97.3)));
              float garm = step(0.18, fract(h.x / 0.12));
              vec3 cloth = mix(bdTint, vec3(fract(sin(floor(h.x / 0.12) * 7.7) * 53.1), 0.3, 0.35), 0.5);
              col = mix(wall, cloth * 0.8, rail * garm * step(abs(h.x), vSc.x * 0.5));
            }
          } else if (t == ty) {
            if (rd.y > 0.0) {
              // Ceiling with rows of downlights.
              vec2 c = fract(vec2(h.x / 1.1 + vSeed, (h.z + 0.4) / 1.3)) - 0.5;
              float spot = 1.0 - smoothstep(0.08, 0.13, length(c));
              col = wall * 0.7 + spot * vec3(1.4, 1.26, 1.08) * (1.0 + uNight * 2.5);
            } else {
              vec2 c = floor(vec2(h.x, h.z) / 0.6);
              col = mix(vec3(0.62, 0.6, 0.57), vec3(0.42, 0.4, 0.38), mod(c.x + c.y, 2.0)) * mix(vec3(1.0), bdTint, 0.3);
            }
          } else {
            // Side walls: shelving or panelling seen at an angle, darker than the lit back wall.
            float yy2 = h.y - yb;
            float sr = floor(yy2 / 0.42);
            float it = fract(sin(floor(h.z / 0.23) * 12.9898 + sr * 78.233 + vSeed * 31.0) * 43758.5453);
            vec3 stock = mix(vec3(0.5), vec3(it, fract(it * 7.13), fract(it * 3.71)), 0.5) * (0.5 + 0.5 * fract(it * 11.0));
            float shelfOn = step(0.25, yy2) * step(yy2, 2.2) * step(kind, 0.5);
            col = wall * 0.55 * (0.85 + 0.15 * step(0.5, fract(h.z * 0.8)));
            col = mix(col, stock * 0.7, shelfOn * step(0.12, fract(yy2 / 0.42)) * step(it, 0.8));
          }
          // Light from the ceiling: brighter up high and near the window.
          col *= exp(-t * 0.16) * (0.55 + 0.45 * smoothstep(yb, yt, h.y));
          // Pools of light from the downlights on the back wall and floor.
          col *= 0.75 + 0.45 * smoothstep(0.35, 0.0, abs(fract(h.x / 1.1 + vSeed) - 0.5));
          totalEmissiveRadiance += col * mix(vec3(1.0), bdTint, 0.6) * (0.07 + uNight * 0.42);`;

/**
 * Behind a tower's lobby glass: a deep, double-height lobby. Polished stone floor, dark stone walls
 * with a lit feature panel, a reception desk, a column, linear lights in a dark ceiling. By day it
 * reads darker than the street (the glass mostly mirrors it); at night it glows warm.
 */
const LOBBY_GLSL = /* glsl */ `
          vec3 ro = vLP;
          vec3 rd = normalize(vLP - vLC);
          rd.z = min(rd.z, -0.02);
          float hx = vSc.x * 0.5 + 2.5;
          float yb = -vSc.y * 0.5 - 0.2;
          float yt = vSc.y * 0.5 + 0.35;
          float D = 9.0;
          float tx = ((rd.x > 0.0 ? hx : -hx) - ro.x) / (abs(rd.x) < 1e-4 ? 1e-4 : rd.x);
          float ty = ((rd.y > 0.0 ? yt : yb) - ro.y) / (abs(rd.y) < 1e-4 ? 1e-4 : rd.y);
          float tz = (-D - ro.z) / rd.z;
          float t = min(min(tx, ty), tz);
          vec3 h = ro + rd * t;
          float seed2 = fract(vSeed * 7.31);
          vec3 stoneW = mix(vec3(0.16, 0.14, 0.12), vec3(0.42, 0.39, 0.35), seed2);
          vec3 col;
          float lit = 0.0;
          // Reception desk across part of the room, 5.5 m in; a round column 3 m in.
          float tdk = (-5.5 - ro.z) / rd.z;
          vec3 hd = ro + rd * tdk;
          float desk = step(tdk, t) * step(hd.y - yb, 1.1) * step(abs(hd.x - (vSeed - 0.5) * vSc.x * 0.4), 1.8);
          vec2 cc = vec2(ro.x - (seed2 - 0.5) * vSc.x * 0.5, ro.z + 3.0);
          vec2 cd = rd.xz;
          float qa = dot(cd, cd);
          float qb = dot(cc, cd);
          float qc = dot(cc, cc) - 0.16;
          float disc = qb * qb - qa * qc;
          float tcol = disc > 0.0 ? (-qb - sqrt(disc)) / qa : 1e9;
          if (tcol > 0.0 && tcol < t && (desk < 0.5 || tcol < tdk)) {
            vec3 hc = ro + rd * tcol;
            col = stoneW * 1.3 * (0.75 + 0.25 * normalize(cc + cd * tcol).x);
            t = tcol;
            h = hc;
          } else if (desk > 0.5) {
            float top = smoothstep(1.0, 1.06, hd.y - yb);
            col = mix(vec3(0.1, 0.075, 0.06), vec3(0.75, 0.72, 0.68), top);
            lit = (1.0 - smoothstep(0.0, 0.05, abs(hd.y - yb - 0.98))) * 0.6;
            t = tdk;
            h = hd;
          } else if (t == ty && rd.y > 0.0) {
            // Dark ceiling with long linear lights.
            float strip = (1.0 - smoothstep(0.04, 0.09, abs(fract(h.z / 2.4) - 0.5))) * step(abs(h.x), hx - 1.2);
            col = vec3(0.08);
            lit = strip * 1.2;
          } else if (t == ty) {
            // Polished stone floor: large tiles, a soft sheen of the lights.
            vec2 tc = floor(h.xz / 1.2);
            col = mix(vec3(0.5, 0.48, 0.45), vec3(0.42, 0.4, 0.38), mod(tc.x + tc.y, 2.0)) * mix(vec3(1.0), stoneW * 2.0, 0.3);
            col *= 0.85 + 0.15 * step(0.03, fract(h.x / 1.2)) * step(0.03, fract(h.z / 1.2));
            lit = 0.1 * (1.0 - smoothstep(0.1, 0.4, abs(fract(h.z / 2.4) - 0.5)));
          } else {
            // Stone walls, panel joints, a back-lit feature panel on the back wall.
            float u2 = t == tz ? h.x : h.z;
            float joint = step(0.97, fract(u2 / 1.5)) + step(0.98, fract((h.y - yb) / 1.25));
            col = stoneW * (0.9 + 0.2 * fract(sin(floor(u2 / 1.5) * 12.9) * 437.5)) * (1.0 - 0.4 * min(joint, 1.0));
            if (t == tz) {
              float panel = step(abs(h.x - (vSeed - 0.5) * vSc.x * 0.4), 2.4) * step(0.6, h.y - yb) * step(h.y - yb, yt - yb - 0.6);
              lit = panel * (0.35 + 0.15 * seed2);
              col = mix(col, vec3(0.9, 0.74, 0.52), panel);
            }
          }
          // Light from the ceiling: falls off with depth; the near part catches the daylight.
          float k = exp(-t * 0.06) * (0.55 + 0.45 * smoothstep(yb, yt, h.y));
          vec3 warm = vec3(1.0, 0.9, 0.76);
          totalEmissiveRadiance += (col * k * (0.04 + uNight * 0.33) + lit * warm * (0.1 + uNight * 0.65)) * mix(vec3(1.0), bdTint, 0.25);`;

/** Curtain wall for tower crowns: mullion grid, spandrels, lit offices at night. */
function curtainMaterial(u: Uniforms): THREE.MeshStandardMaterial {
  return standard('curtain', { roughness: 0.2, metalness: 0.6 }, u, 1, (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>' + WORLD_VARYINGS_V).replace('#include <worldpos_vertex>', WORLD_POS_V);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>' + WORLD_VARYINGS_V)
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (abs(vBdN.y) < 0.5) {
          float uu = abs(vBdN.x) > 0.5 ? vBdW.z : vBdW.x;
          vec2 cell = vec2(uu / 1.55, vBdW.y / 3.4);
          vec2 f = fract(cell);
          float mull = 1.0 - step(0.04, f.x) * step(f.x, 0.96);
          float spand = 1.0 - step(0.22, f.y);
          float glass = (1.0 - mull) * (1.0 - spand);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.57, 0.6), mull);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.6, spand);
          roughnessFactor = mix(0.45, 0.15, glass);
          float hh = fract(sin(dot(floor(vec2(uu / 6.2, cell.y)), vec2(12.9898, 78.233))) * 43758.5453);
          float on = step(0.45 - uNight * 0.2, hh);
          totalEmissiveRadiance += glass * on * mix(vec3(1.0, 0.85, 0.62), vec3(0.75, 0.9, 1.0), step(0.6, fract(hh * 7.0))) * uNight * 0.6;
        }`,
      );
  });
}

/** Lamps and signals: dim by day, glowing at night (instance colour = light colour). */
function nightGlowMaterial(u: Uniforms, blink = false): THREE.MeshStandardMaterial {
  return standard(blink ? 'blink' : 'nightglow', { roughness: 0.3 }, u, 4, (s) => {
    s.fragmentShader = s.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\nvec3 bdGlow = diffuseColor.rgb;\ndiffuseColor.rgb *= 0.35;')
      .replace(
        '#include <emissivemap_fragment>',
        blink
          ? '#include <emissivemap_fragment>\ntotalEmissiveRadiance += bdGlow * (0.8 + uNight * 5.0) * step(0.55, fract(uTime * 0.75));'
          : '#include <emissivemap_fragment>\ntotalEmissiveRadiance += bdGlow * (0.04 + uNight * 2.2);',
      );
  });
}

/** Canvas: stripes in world metres along the awning (instance colour + cream). */
function awningMaterial(u: Uniforms, striped: boolean): THREE.MeshStandardMaterial {
  return standard(striped ? 'awningS' : 'awning', { roughness: 0.88, side: THREE.DoubleSide }, u, 1, (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vStripe;\nvarying float vVal;')
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        float bdLen = 1.0;
        #ifdef USE_INSTANCING
          bdLen = length(instanceMatrix[0].xyz);
        #endif
        vStripe = uv.x * bdLen;
        vVal = position.y;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vStripe;\nvarying float vVal;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        ${striped ? 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.87, 0.78), step(0.5, fract(vStripe / 0.56)));' : ''}
        // Underside and folds darker; a faint weave.
        diffuseColor.rgb *= 0.92 + 0.08 * sin(vStripe * 260.0);
        diffuseColor.rgb *= gl_FrontFacing ? 1.0 : 0.7;`,
      );
  });
}

// ---------------------------------------------------------------------------
// Instanced batches, split into map chunks, small ones hidden by distance.

const CELL = 260;
/** Detail levels: how far away a batch is still drawn. */
const FAR = 2400;
/** Silhouette pieces on ordinary buildings: the fog has them by here. */
const WIDE = 1300;
const MID = 560;
const NEAR = 280;

class Batch {
  private data: number[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private c = new THREE.Color();
  constructor(
    readonly geo: THREE.BufferGeometry,
    readonly mat: THREE.Material,
    readonly cast: boolean,
    readonly range: number,
  ) {}
  /** Centre (or origin of the part), size scale, colour, yaw, then pitch. */
  add(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, ry = 0, rx = 0): void {
    this.data.push(x, y, z, sx, sy, sz, color, ry, rx);
  }
  get count(): number {
    return this.data.length / 9;
  }
  build(out: THREE.Group, chunks: Chunk[]): void {
    const buckets = new Map<string, number[]>();
    for (let i = 0; i < this.count; i++) {
      const key = `${Math.floor(this.data[i * 9] / CELL)},${Math.floor(this.data[i * 9 + 2] / CELL)}`;
      let l = buckets.get(key);
      if (!l) buckets.set(key, (l = []));
      l.push(i);
    }
    for (const [key, idx] of buckets) {
      const mesh = new THREE.InstancedMesh(this.geo, this.mat, idx.length);
      idx.forEach((i, n) => {
        const d = this.data;
        const o = i * 9;
        this.e.set(d[o + 8], d[o + 7], 0, 'YXZ');
        this.q.setFromEuler(this.e);
        this.m.compose(this.p.set(d[o], d[o + 1], d[o + 2]), this.q, this.s.set(d[o + 3], d[o + 4], d[o + 5]));
        mesh.setMatrixAt(n, this.m);
        mesh.setColorAt(n, this.c.setHex(d[o + 6]));
      });
      mesh.castShadow = this.cast;
      mesh.receiveShadow = true;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.matrixAutoUpdate = false;
      out.add(mesh);
      const [cx, cz] = key.split(',').map((v) => (Number(v) + 0.5) * CELL);
      chunks.push({ mesh, x: cx, z: cz, range: this.range + CELL * 0.75 });
    }
  }
}

interface Chunk {
  mesh: THREE.Object3D;
  x: number;
  z: number;
  range: number;
}

// ---------------------------------------------------------------------------
// Building faces.

interface Face {
  /** Centre of the outer wall face at floor level. */
  cx: number;
  cz: number;
  nx: number;
  nz: number;
  /** Along the face (local +x of a part rotated by ry). */
  tx: number;
  tz: number;
  ry: number;
  w: number;
  /** World axis the face runs along ('x' or 'z') and the sign of t on it. */
  alongX: boolean;
  tSign: number;
  /** Height above which the face can be seen (Infinity: hidden behind a neighbour). */
  open: number;
  street: boolean;
}

function facesOf(b: Building): Face[] {
  const { minX, maxX, minZ, maxZ } = b.box;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const mk = (side: 'x-' | 'x+' | 'z-' | 'z+'): Face => {
    const ry = side === 'z+' ? 0 : side === 'z-' ? Math.PI : side === 'x+' ? Math.PI / 2 : -Math.PI / 2;
    const nx = Math.sin(ry);
    const nz = Math.cos(ry);
    const tx = Math.cos(ry);
    const tz = -Math.sin(ry);
    const alongX = side[0] === 'z';
    return {
      cx: side === 'x-' ? minX : side === 'x+' ? maxX : cx,
      cz: side === 'z-' ? minZ : side === 'z+' ? maxZ : cz,
      nx: Math.round(nx),
      nz: Math.round(nz),
      tx: Math.round(tx),
      tz: Math.round(tz),
      ry,
      w: alongX ? maxX - minX : maxZ - minZ,
      alongX,
      tSign: alongX ? Math.round(tx) : Math.round(tz),
      open: b.base,
      street: b.door.side === side,
    };
  };
  return [mk('z+'), mk('x+'), mk('z-'), mk('x-')];
}

/** Mark faces hidden (or only partly visible) behind a neighbour less than 3 m away. */
function computeExposure(city: City, faces: Face[][]): void {
  const G = 40;
  const grid = new Map<string, number[]>();
  city.buildings.forEach((b, i) => {
    for (let gx = Math.floor(b.box.minX / G); gx <= Math.floor(b.box.maxX / G); gx++) {
      for (let gz = Math.floor(b.box.minZ / G); gz <= Math.floor(b.box.maxZ / G); gz++) {
        const k = `${gx},${gz}`;
        let l = grid.get(k);
        if (!l) grid.set(k, (l = []));
        l.push(i);
      }
    }
  });
  city.buildings.forEach((b, i) => {
    for (const f of faces[i]) {
      if (f.street) continue;
      const near = new Set<number>();
      const px = f.cx + f.nx * 1.5;
      const pz = f.cz + f.nz * 1.5;
      for (let gx = Math.floor((px - f.w) / G); gx <= Math.floor((px + f.w) / G); gx++) {
        for (let gz = Math.floor((pz - f.w) / G); gz <= Math.floor((pz + f.w) / G); gz++) for (const j of grid.get(`${gx},${gz}`) ?? []) near.add(j);
      }
      let cover = -Infinity;
      for (const j of near) {
        if (j === i) continue;
        const o = city.buildings[j];
        // Gap from this face out to the neighbour, and how much of the face it covers.
        let gap: number;
        let lo: number;
        let hi: number;
        if (f.alongX) {
          gap = f.nz > 0 ? o.box.minZ - b.box.maxZ : b.box.minZ - o.box.maxZ;
          lo = Math.max(b.box.minX, o.box.minX);
          hi = Math.min(b.box.maxX, o.box.maxX);
        } else {
          gap = f.nx > 0 ? o.box.minX - b.box.maxX : b.box.minX - o.box.maxX;
          lo = Math.max(b.box.minZ, o.box.minZ);
          hi = Math.min(b.box.maxZ, o.box.maxZ);
        }
        if (gap < -0.05 || gap > 3 || hi - lo < f.w * 0.45) continue;
        cover = Math.max(cover, o.base + o.height);
      }
      if (cover > -Infinity) f.open = cover >= b.base + b.height - 0.5 ? Infinity : cover;
    }
  });
}

// ---------------------------------------------------------------------------

const SHOP_KINDS = new Set(['store', 'diner', 'boutique', 'club', 'gunstore', 'bank', 'dealership']);
const SHOP_TINT: Record<string, number> = {
  store: 0xfff0d8, diner: 0xffc489, boutique: 0xffe2c4, club: 0xb46cff, gunstore: 0xffcf98, bank: 0xfff0cc,
  dealership: 0xe4efff, office: 0xe6efff, hospital: 0xe8fbff, police: 0xdfe8ff, apartment: 0xffd6a0, warehouse: 0xffe0b0,
};
const SHOP_PAINT = [0x1d3a2c, 0x1b2740, 0x121315, 0x4a2426, 0x2e4a4c, 0xd9d3c3, 0x5c4126, 0x3a3f46, 0x552a2e];
const AWNING = [0x7c1d1d, 0x1d5038, 0x1f3a6e, 0xc4581a, 0x2b2b2e, 0x8c6c1c, 0x5c2a5e, 0x9e2b2b];
const STONE = [0xd9d1bf, 0xcfc6b2, 0xe4ddcd, 0xbdb5a3];
const LAMP_WARM = 0xffc070;

/**
 * Build the Ultra building relief for the whole city.
 * `uNight` is the window uniform (0 day .. 1 night) shared with the facade shader.
 */
export function buildingDetail(city: City, uNight: { value: number }): THREE.Group {
  const group = new THREE.Group();
  group.name = 'buildingDetail';
  const u: Uniforms = { uNight, uTime: { value: 0 } };

  // Materials.
  const stoneMat = standard('stone', { roughness: 0.86, vertexColors: true }, u, 1);
  const paintMat = standard('paint', { roughness: 0.42, vertexColors: true }, u, 1);
  const metalMat = standard('metal', { roughness: 0.42, metalness: 0.65, vertexColors: true }, u, 1);
  const ironMat = standard('iron', { roughness: 0.55, metalness: 0.5, vertexColors: true }, u, 1);
  const glassMat = shopGlassMaterial(u);
  const darkGlass = standard('darkglass', { roughness: 0.15, metalness: 0.85, color: 0x2a3644 }, u, 1);
  const curtainMat = curtainMaterial(u);
  const lampMat = nightGlowMaterial(u);
  const blinkMat = nightGlowMaterial(u, true);
  const awnS = awningMaterial(u, true);
  const awnP = awningMaterial(u, false);

  // Geometry.
  const BOXG = prep(new THREE.BoxGeometry(1, 1, 1), 1);
  const CYLG = prep(new THREE.CylinderGeometry(1, 1, 1, 10), 1);
  const SPH = prep(new THREE.SphereGeometry(1, 10, 8), 1);
  const CONEG = prep(new THREE.ConeGeometry(1, 1, 12), 1);

  const batches: Batch[] = [];
  const B = (geo: THREE.BufferGeometry, mat: THREE.Material, cast: boolean, range: number): Batch => {
    const b = new Batch(geo, mat, cast, range);
    batches.push(b);
    return b;
  };
  const cornice = B(corniceGeo(), stoneMat, true, WIDE);
  const band = B(bandGeo(), stoneMat, false, MID);
  const dentils = B(dentilGeo(), stoneMat, false, NEAR);
  const brackets = B(bracketGeo(), stoneMat, false, NEAR);
  const bracketRow = B(bracketRowGeo(), stoneMat, false, NEAR);
  const quoins = B(quoinGeo(), stoneMat, false, MID);
  const plinth = B(plinthGeo(), stoneMat, false, MID);
  const roofPatch = B(BOXG, stoneMat, false, MID);
  const shopSeg = B(shopSegGeo(), paintMat, false, MID);
  const pilaster = B(pilasterGeo(), stoneMat, true, MID);
  const pediment = B(pedimentGeo(), stoneMat, true, WIDE);
  const canalCoping = B(canalCopingGeo(), stoneMat, false, MID);
  const parapet = B(parapetGeo(), stoneMat, true, WIDE);
  const parapetM = B(parapetGeo(), metalMat, true, FAR);
  const rustic = B(rusticGeo(), stoneMat, false, MID);
  const stone = B(BOXG, stoneMat, true, MID);
  const stoneFar = B(BOXG, stoneMat, true, WIDE);
  const paint = B(BOXG, paintMat, false, MID);
  const paintCornice = B(corniceGeo(), paintMat, false, MID);
  const metal = B(BOXG, metalMat, true, MID);
  const metalFar = B(BOXG, metalMat, true, FAR);
  const metalNear = B(BOXG, metalMat, false, NEAR);
  const glass = B(BOXG, glassMat, false, MID);
  const lobbyGlass = B(BOXG, shopGlassMaterial(u, true), false, MID);
  const rail = B(balconyRailGeo(), ironMat, false, NEAR);
  const iron = B(ironRunGeo(), ironMat, false, NEAR);
  const roofRail = B(roofRailGeo(), metalMat, false, NEAR);
  const ac = B(acGeo(), metalMat, false, NEAR + 60);
  const winAc = B(winAcGeo(), metalMat, false, NEAR);
  const vent = B(ventGeo(), metalMat, false, NEAR);
  const turbine = B(turbineGeo(), metalMat, false, NEAR);
  const tank = B(tankGeo(), stoneMat, true, MID);
  const dish = B(dishGeo(), metalMat, false, NEAR);
  const hip = B(hipGeo(), darkGlass, false, MID);
  const lantern = B(lanternGeo(), ironMat, false, NEAR);
  const lampGlow = B(BOXG, lampMat, false, MID);
  const pipe = B(CYLG, metalMat, false, NEAR);
  const hopper = B(hopperGeo(), metalMat, false, NEAR);
  const louvre = B(louvreGeo(), metalMat, true, FAR);
  const awnStriped = B(awningGeo(), awnS, true, MID);
  const awnPlain = B(awningGeo(), awnP, true, MID);
  const curtain = B(BOXG, curtainMat, true, FAR);
  const spire = B(CONEG, metalMat, true, FAR);
  const mast = B(CYLG, metalMat, false, FAR);
  const beacon = B(SPH, blinkMat, false, FAR);

  // Fire escapes: keep balconies, AC units and pipes clear of them.
  const escapes = new Map<number, { x: number; z: number }[]>();
  for (const e of fireEscapes(city)) {
    let l = escapes.get(e.building);
    if (!l) escapes.set(e.building, (l = []));
    l.push({ x: e.x, z: e.z });
  }

  const faces = city.buildings.map(facesOf);
  /** Buildings with a shop sign hanging 0.35 m off the wall over the door. */
  const signed = new Set(city.locations.map((l) => l.building));
  computeExposure(city, faces);

  city.buildings.forEach((b, i) => {
    const H = (k: number) => hash(i, k);
    const top = b.base + b.height;
    const bx0 = (b.box.minX + b.box.maxX) / 2;
    const bz0 = (b.box.minZ + b.box.maxZ) / 2;
    const bw = b.box.maxX - b.box.minX;
    const bd = b.box.maxZ - b.box.minZ;
    const style = b.style;
    const flatRoof = style !== 'victorian' && style !== 'pagoda' && style !== 'pyramid' && style !== 'canalhouse' && style !== 'mansion' && style !== 'warehouse' && style !== 'clocktower';
    const isShop = SHOP_KINDS.has(b.interior) && style !== 'mansion';
    const brickish = lum(b.color) < 0.45;
    const wc = wallColor(b, i);
    const stoneCol = brickish ? pick(STONE, H(1)) : shade(wc, 0.82 + H(1) * 0.1);
    const trimCol = style === 'canalhouse' ? 0xf1ede3 : style === 'victorian' ? pick([0xffffff, 0xf3e9d8, 0x3f4a5a, 0x7a2f3a], H(2)) : stoneCol;
    const esc = escapes.get(i) ?? [];

    /** World point on a face: u along it, height y, o out from the wall. */
    const P = (f: Face, uu: number, o: number): [number, number] => [f.cx + f.tx * uu + f.nx * o, f.cz + f.tz * uu + f.nz * o];
    const clearOfEscape = (f: Face, uu: number, r = 1.8): boolean =>
      esc.every((e) => Math.abs((e.x - f.cx) * f.tx + (e.z - f.cz) * f.tz - uu) > r || Math.abs((e.x - f.cx) * f.nx + (e.z - f.cz) * f.nz) > 3);
    /** Window bay centres along a face (the facade shader's world-aligned grid), as u. */
    const bays = (f: Face): number[] => {
      const a0 = f.alongX ? f.cx - f.w / 2 : f.cz - f.w / 2;
      const mid = f.alongX ? f.cx : f.cz;
      const out: number[] = [];
      for (let k = Math.ceil((a0 + 0.3) / BAY); (k + 1) * BAY <= a0 + f.w - 0.3; k++) out.push(((k + 0.5) * BAY - mid) * f.tSign);
      return out;
    };
    const rows = (from = 0): number[] => {
      const out: number[] = [];
      for (let y = FLOOR0 + from * FLOOR_H; y + FLOOR_H <= b.height - 0.2; y += FLOOR_H) out.push(y);
      return out;
    };
    const fs = faces[i];
    const street = fs.find((f) => f.street)!;
    const visible = (f: Face, y = b.base) => f.open <= y + 0.5;
    // Which of a face's ends meet another face that's in view (cornices return round those corners).
    const endOpen = (f: Face, s: number): boolean => {
      const other = fs.find((g) => g.nx === f.tx * s && g.nz === f.tz * s)!;
      return other.open < top - 1;
    };

    // ---- Cornice: a stepped profile right round the visible top (gables and hip roofs get an eave version).
    let cs = style === 'tower' ? 0 : style === 'mansion' ? 1.05 : style === 'terrace' ? 1.35 + H(3) * 0.4 : style === 'canalhouse' ? 0.6 : style === 'victorian' ? 1.0 : style === 'warehouse' ? 0.95 : 1.2 + H(3) * 0.45;
    {
      // Sit above the top row of windows (glass reaches 2.72 m into each 3.4 m storey).
      let last = -1;
      for (let y = FLOOR0; y + FLOOR_H <= b.height - 0.2; y += FLOOR_H) last = y;
      const free = last < 0 ? 1.2 : b.height - (last + 2.78);
      if (cs > 0 && style !== 'canalhouse' && style !== 'victorian') cs = Math.max(0.75, Math.min(cs, free / 0.66));
    }
    const corniceY = top - 0.66 * cs;
    if (cs > 0) {
      for (const f of fs) {
        if (f.open > top - 1) continue;
        if (style === 'canalhouse' && !f.street) continue;
        const e0 = endOpen(f, -1) ? 0.58 * cs : 0;
        const e1 = endOpen(f, 1) ? 0.58 * cs : 0;
        const len = f.w + e0 + e1;
        const [x, z] = P(f, (e1 - e0) / 2, 0);
        cornice.add(x, corniceY, z, len, cs, cs, style === 'warehouse' ? shade(wc, 0.85) : trimCol, f.ry);
        // Dentils / brackets under the corona on the street side and big open faces.
        if (style === 'canalhouse' || style === 'warehouse') continue;
        if (!f.street && f.open > b.base + 0.5) continue;
        const useBrackets = style === 'victorian' || style === 'mansion' || H(4) < 0.4;
        if (useBrackets) {
          // Rows of four consoles per 2.4 m (victorian: closer).
          const segs = Math.max(1, Math.round(f.w / (style === 'victorian' ? 2.4 : 3.6)));
          const sl = f.w / segs;
          for (let k = 0; k < segs; k++) {
            const [px, pz] = P(f, -f.w / 2 + (k + 0.5) * sl, 0);
            bracketRow.add(px, corniceY - 0.42 * cs * 0.9 + 0.36 * cs, pz, sl / 2.4, cs * 0.9, cs, trimCol, f.ry);
          }
        } else {
          const segs = Math.max(1, Math.round(f.w / 3));
          const sl = f.w / segs;
          for (let k = 0; k < segs; k++) {
            const [px, pz] = P(f, -f.w / 2 + (k + 0.5) * sl, 0);
            dentils.add(px, corniceY + 0.2 * cs, pz, sl, cs, cs, trimCol, f.ry);
          }
        }
      }
    }

    // ---- String course at the first floor, and a sill band under the top floor on taller blocks.
    if (style !== 'canalhouse' && style !== 'victorian' && style !== 'tower' && b.height > 7) {
      for (const f of fs) {
        if (!visible(f)) continue;
        const e0 = endOpen(f, -1) ? 0.15 : 0;
        const e1 = endOpen(f, 1) ? 0.15 : 0;
        const [x, z] = P(f, (e1 - e0) / 2, 0);
        band.add(x, b.base + CEILING - 0.1, z, f.w + e0 + e1, 1.15, 1, trimCol, f.ry);
        if (b.height > 13 && style !== 'warehouse' && H(5) < 0.6) band.add(x, b.base + FLOOR0 + FLOOR_H - 0.12, z, f.w + e0 + e1, 0.7, 0.8, trimCol, f.ry);
      }
    }

    // ---- Plinth on every visible face: a stone base course (split round the door), rustication on some.
    // (Towers: the facade shader draws a granite podium and the street front is a glass lobby.)
    const rusticated = (style === 'terrace' && H(6) < 0.45) || (style === 'mural' && H(6) < 0.25);
    const plinthCol = brickish ? shade(stoneCol, 0.85) : shade(wc, 0.62);
    for (const f of fs) {
      if (!visible(f)) continue;
      if (f.street && (isShop || style === 'tower')) continue; // the shopfront / lobby has its own base
      const segsU: [number, number][] = f.street ? [[-f.w / 2, -1.12], [1.12, f.w / 2]] : [[-f.w / 2, f.w / 2]];
      for (const [u0, u1] of segsU) {
        if (u1 - u0 < 0.2) continue;
        const [x, z] = P(f, (u0 + u1) / 2, 0);
        const y0 = b.groundMin - 0.4;
        const y1 = b.base + 0.75;
        plinth.add(x, y1, z, u1 - u0, y1 - y0, 1, plinthCol, f.ry);
        if (rusticated && b.height > 7) rustic.add(x, b.base + 0.1, z, u1 - u0, (CEILING - 0.3) / 4, 1, brickish ? 0xe8e1d0 : shade(wc, 1.05), f.ry);
      }
    }

    // ---- Quoins on the visible corners (stone-trimmed styles).
    const quoined = style === 'mansion' || (style === 'terrace' && H(7) < 0.35) || (style === 'mural' && H(7) < 0.3) || (style === 'waterfront' && H(7) < 0.3) || style === 'clocktower';
    if (quoined) {
      const corners: [number, number, number, Face, Face][] = [
        [b.box.maxX, b.box.maxZ, 0, fs[0], fs[1]],
        [b.box.maxX, b.box.minZ, Math.PI / 2, fs[1], fs[2]],
        [b.box.minX, b.box.minZ, Math.PI, fs[2], fs[3]],
        [b.box.minX, b.box.maxZ, -Math.PI / 2, fs[3], fs[0]],
      ];
      for (const [x, z, ry, fa, fb] of corners) {
        if (!(fa.street || fb.street || (visible(fa) && visible(fb)))) continue;
        const startY = rusticated ? b.base + CEILING : b.base;
        for (let y = startY; y + 1 < top - 0.7; y += FLOOR_H) {
          const sy = Math.min(1, (top - 0.7 - y) / FLOOR_H);
          quoins.add(x, y, z, 1, sy, 1, shade(trimCol, 1.02), ry);
        }
      }
    }

    const escOk = (ff: Face, uu: number) => clearOfEscape(ff, uu) && !(b.neon !== null && b.height > 14 && ff.street && Math.abs(uu) > ff.w / 2 - 2.4);
    // ---- Pilasters between window bays above the shop floor (giant order), with capitals.
    // They stand on the bay lines, between the window frames, so they never cross the glass.
    const pilastered = (style === 'terrace' && H(8) < 0.45) || (style === 'mural' && H(8) < 0.5) || (style === 'waterfront' && H(8) < 0.4) || style === 'mansion';
    if (pilastered && cs > 0 && b.height > 8) {
      const y0 = b.base + CEILING + 0.15;
      const y1 = corniceY;
      const every = style === 'mansion' ? 1 : 1 + Math.floor(H(9) * 2);
      for (const ff of fs) {
        if (!visible(ff)) continue;
        const a0 = ff.alongX ? ff.cx - ff.w / 2 : ff.cz - ff.w / 2;
        const mid = ff.alongX ? ff.cx : ff.cz;
        for (let k = Math.ceil((a0 + 0.6) / BAY); k * BAY <= a0 + ff.w - 0.6; k++) {
          if (k % every !== 0) continue;
          const uu = (k * BAY - mid) * ff.tSign;
          if (!escOk(ff, uu)) continue;
          const [x, z] = P(ff, uu, 0);
          pilaster.add(x, y0, z, 1, y1 - y0, 1, shade(trimCol, 0.98), ff.ry);
        }
      }
    }

    // ---- Corner boards and pilasters (Victorian timber trim, warehouse brick piers).
    if (style === 'victorian') {
      for (const s of [-1, 1]) {
        const [x, z] = P(street, s * (street.w / 2 - 0.12), 0.06);
        paint.add(x, (b.base + top) / 2, z, Math.abs(street.tx) * 0.26 + Math.abs(street.nx) * 0.12, b.height, Math.abs(street.tz) * 0.26 + Math.abs(street.nz) * 0.12, trimCol);
      }
      // Window hoods across the street front, one per floor.
      for (const y of rows()) {
        const [x, z] = P(street, 0, 0);
        paintCornice.add(x, b.base + y + FLOOR_H * 0.83, z, street.w - 0.6, 0.32, 0.32, trimCol, street.ry);
      }
    }
    if (style === 'warehouse') {
      for (const f of fs) {
        if (!visible(f)) continue;
        const n = Math.max(2, Math.round(f.w / 4.6));
        for (let k = 0; k <= n; k++) {
          const uu = -f.w / 2 + 0.3 + (k * (f.w - 0.6)) / n;
          if (f.street && Math.abs(uu) < 1.5) continue;
          const [x, z] = P(f, uu, 0.12);
          stoneFar.add(x, (b.groundMin + top - 0.3) / 2, z, Math.abs(f.tx) * 0.6 + Math.abs(f.nx) * 0.24, top - 0.3 - b.groundMin, Math.abs(f.tz) * 0.6 + Math.abs(f.nz) * 0.24, shade(wc, 0.7));
        }
      }
      // Loading canopy over the street door.
      const [x, z] = P(street, 0, 1.2);
      metal.add(x, b.base + 3.5, z, Math.abs(street.tx) * 4.6 + Math.abs(street.nx) * 2.4, 0.14, Math.abs(street.tz) * 4.6 + Math.abs(street.nz) * 2.4, 0x6c7178);
      for (const s of [-1, 1]) {
        const [tx2, tz2] = P(street, s * 2.1, 1.1);
        metalNear.add(tx2, b.base + 3.95, tz2, 0.05, 1.3, 0.05, 0x3a3d42, street.ry, 0.95);
      }
    }

    // ---- Street front: a shopfront for shops, a door case for houses.
    const f = street;
    const facadeW = f.w;
    if (isShop && style !== 'tower') {
      const paintCol = pick(SHOP_PAINT, H(10));
      const tint = SHOP_TINT[b.interior] ?? 0xfff0d8;
      // A projecting frame: deep pilasters at the ends and either side of the door, a
      // fascia board over them (shallower where a shop sign hangs), a cornice on top.
      // The glass sits well back in the reveal, so the whole front reads in shadow.
      const deep = signed.has(b) ? 0.26 : 0.5;
      for (const uu of [-(facadeW / 2 - 0.28), facadeW / 2 - 0.28, -1.17, 1.17]) {
        const end = Math.abs(uu) > 1.5;
        const pw = end ? 0.56 : 0.2;
        const [x, z] = P(f, uu, deep / 2);
        paint.add(x, (b.groundMin + b.base + 3.1) / 2, z, Math.abs(f.tx) * pw + Math.abs(f.nx) * deep, b.base + 3.1 - b.groundMin, Math.abs(f.tz) * pw + Math.abs(f.nz) * deep, paintCol);
        if (end) {
          const [cx2, cz2] = P(f, uu, deep);
          brackets.add(cx2, b.base + 2.6, cz2, 2.8, 1.2, 0.8, paintCol, f.ry);
          // Plinth block at the foot.
          const [bx3, bz3] = P(f, uu, deep / 2 + 0.03);
          stone.add(bx3, b.base + 0.2, bz3, Math.abs(f.tx) * (pw + 0.08) + Math.abs(f.nx) * (deep + 0.06), 0.4, Math.abs(f.tz) * (pw + 0.08) + Math.abs(f.nz) * (deep + 0.06), 0x9c968c);
        }
      }
      const [fx, fz] = P(f, 0, deep / 2);
      paint.add(fx, b.base + 3.4, fz, Math.abs(f.tx) * (facadeW - 0.1) + Math.abs(f.nx) * deep, 0.76, Math.abs(f.tz) * (facadeW - 0.1) + Math.abs(f.nz) * deep, paintCol);
      // Sign panel inset in the fascia (lit at night by a strip under the cornice).
      const [spx, spz] = P(f, 0, deep + 0.01);
      paint.add(spx, b.base + 3.4, spz, Math.abs(f.tx) * (facadeW * 0.62) + Math.abs(f.nx) * 0.03, 0.44, Math.abs(f.tz) * (facadeW * 0.62) + Math.abs(f.nz) * 0.03, shade(paintCol, lum(paintCol) > 0.5 ? 0.75 : 1.6));
      const [ccx, ccz] = P(f, 0, deep - 0.02);
      paintCornice.add(ccx, b.base + 3.76, ccz, facadeW + 0.25, 0.5, 0.55, paintCol, f.ry);
      if (H(65) < 0.45) {
        // Security shutter: a housing under the fascia and guide channels down the pilasters.
        const [shx, shz] = P(f, 0, deep + 0.12);
        metal.add(shx, b.base + 2.88, shz, Math.abs(f.tx) * (facadeW - 1.3) + Math.abs(f.nx) * 0.24, 0.3, Math.abs(f.tz) * (facadeW - 1.3) + Math.abs(f.nz) * 0.24, H(66) < 0.5 ? 0x8d9194 : 0x4a4d50);
        for (const uu of [-(facadeW / 2 - 0.62), facadeW / 2 - 0.62, -1.33, 1.33]) {
          const [gx3, gz3] = P(f, uu, deep + 0.03);
          metalNear.add(gx3, b.base + 1.4, gz3, 0.06, 2.8, 0.06, 0x6f7376);
        }
      }
      const [lsx, lsz] = P(f, 0, deep + 0.18);
      lampGlow.add(lsx, b.base + 3.78, lsz, Math.abs(f.tx) * (facadeW * 0.6) + Math.abs(f.nx) * 0.06, 0.04, Math.abs(f.tz) * (facadeW * 0.6) + Math.abs(f.nz) * 0.06, 0xfff0d0);
      // Glass either side of the door: stall riser, sill, panes split by mullions, a transom.
      const awnCol = pick(AWNING, H(11));
      const striped = H(12) < 0.6;
      for (const s of [-1, 1]) {
        const u0 = 1.27;
        const u1 = facadeW / 2 - 0.56;
        if (u1 - u0 < 0.7) continue;
        const um = (s * (u0 + u1)) / 2;
        const wseg = u1 - u0;
        const riserTop = b.base + 0.6;
        const [rx, rz] = P(f, um, 0);
        shopSeg.add(rx, b.base, rz, wseg, 1, 1, paintCol, f.ry);
        const gTop = b.base + 3.04;
        const [gx, gz] = P(f, um, 0.05);
        glass.add(gx, (riserTop + gTop) / 2 + 0.03, gz, wseg, gTop - riserTop - 0.06, 0.04, tint, f.ry);
        const panes = Math.max(1, Math.round(wseg / 1.5));
        for (let k = 0; k <= panes; k++) {
          const uu = s * (u0 + (k * wseg) / panes);
          const [mx, mz] = P(f, uu, 0.1);
          paint.add(mx, (riserTop + gTop) / 2, mz, Math.abs(f.tx) * 0.08 + Math.abs(f.nx) * 0.1, gTop - riserTop, Math.abs(f.tz) * 0.08 + Math.abs(f.nz) * 0.1, paintCol);
        }
        // Awning over this window (not over the door: there's one there already).
        if (b.interior !== 'club' && b.interior !== 'bank' && H(13) < 0.8 && wseg > 1.2) {
          const [ax, az] = P(f, um, deep);
          (striped ? awnStriped : awnPlain).add(ax, b.base + 3.02, az, wseg + 0.1, 0.95, 1.1, awnCol, f.ry);
        }
      }
    } else if (style === 'tower') {
      // Glass lobby across the whole street front, bronze frame, canopy over the entrance.
      const tint = b.interior === 'club' ? 0xd8c8ff : 0xfff4e6;
      const frameCol = H(52) < 0.5 ? 0x26282b : 0x3a332b;
      const gTop = CEILING - 0.3;
      for (const s of [-1, 1]) {
        const u0 = 1.25;
        // Long fronts: the lobby is the middle bay; shops take the rest (below).
        const u1 = facadeW / 2 > 13 ? 6.7 : facadeW / 2 - 0.4;
        const um = (s * (u0 + u1)) / 2;
        const wseg = u1 - u0;
        const [gx, gz] = P(f, um, 0.05);
        lobbyGlass.add(gx, b.base + gTop / 2, gz, wseg, gTop - 0.06, 0.04, tint, f.ry);
        const n = Math.max(1, Math.round(wseg / 1.55));
        for (let k = 0; k <= n; k++) {
          const [mx, mz] = P(f, s * (u0 + (k * wseg) / n), 0.1);
          metal.add(mx, b.base + gTop / 2, mz, Math.abs(f.tx) * 0.07 + Math.abs(f.nx) * 0.14, gTop, Math.abs(f.tz) * 0.07 + Math.abs(f.nz) * 0.14, frameCol);
        }
        // Base rail and a dark stone kick plate under the glass.
        const [kx, kz] = P(f, um, 0.09);
        metal.add(kx, b.base + 0.06, kz, Math.abs(f.tx) * wseg + Math.abs(f.nx) * 0.12, 0.14, Math.abs(f.tz) * wseg + Math.abs(f.nz) * 0.12, frameCol);
      }
      // Dark granite soffit band over the lobby, flush with the podium.
      const [bx2, bz2] = P(f, 0, 0.12);
      stone.add(bx2, b.base + gTop + 0.25, bz2, Math.abs(f.tx) * facadeW + Math.abs(f.nx) * 0.24, 0.5, Math.abs(f.tz) * facadeW + Math.abs(f.nz) * 0.24, 0x2b2a29);
      const [cx3, cz3] = P(f, 0, 1.9);
      metalFar.add(cx3, b.base + 3.55, cz3, Math.abs(f.tx) * 6.5 + Math.abs(f.nx) * 3.6, 0.22, Math.abs(f.tz) * 6.5 + Math.abs(f.nz) * 3.6, 0xb8bcc2);
      for (const s of [-1, 1]) {
        const [px, pz] = P(f, s * 3.0, 3.4);
        metal.add(px, b.base + 1.72, pz, 0.12, 3.45, 0.12, 0x8a8f96);
      }
      // The tower's other open faces get a retail podium at eye level: shop units between stone piers,
      // each with its own fascia and sign panel (no blank granite walls along the pavement).
      const runs: [Face, number, number][] = [];
      for (const ff of fs) {
        if (!visible(ff)) continue;
        if (!ff.street) runs.push([ff, -ff.w / 2, ff.w / 2]);
        else if (ff.w / 2 > 13) runs.push([ff, -ff.w / 2, -6.9], [ff, 6.9, ff.w / 2]);
      }
      for (const [ff, ua, ub] of runs) {
        const rw = ub - ua;
        if (rw < 6) continue;
        const nU = Math.max(1, Math.round((rw - 1.2) / 7.5));
        const uw = (rw - 1.2) / nU;
        const pierCol = pick([0x3a3836, 0x6d675e, 0x2c2e31], H(70));
        for (let k = 0; k <= nU; k++) {
          const [qx, qz] = P(ff, ua + 0.6 + k * uw, 0.1);
          stone.add(qx, b.base + gTop / 2, qz, Math.abs(ff.tx) * 0.6 + Math.abs(ff.nx) * 0.2, gTop + 0.02, Math.abs(ff.tz) * 0.6 + Math.abs(ff.nz) * 0.2, pierCol);
        }
        for (let k = 0; k < nU; k++) {
          const um = ua + 0.6 + (k + 0.5) * uw;
          const hk = hash(i * 31 + k, 71 + Math.round(ff.ry * 2) + Math.round(ua));
          const kind = ['store', 'diner', 'boutique', 'office', 'bank'][Math.floor(hk * 5)];
          const [gx, gz] = P(ff, um, 0.05);
          const riser = 0.45;
          const gh = gTop - 0.95;
          glass.add(gx, b.base + riser + gh / 2, gz, uw - 0.7, gh, 0.04, SHOP_TINT[kind] ?? 0xfff0d8, ff.ry);
          const [rx3, rz3] = P(ff, um, 0.08);
          stone.add(rx3, b.base + riser / 2, rz3, Math.abs(ff.tx) * (uw - 0.6) + Math.abs(ff.nx) * 0.12, riser, Math.abs(ff.tz) * (uw - 0.6) + Math.abs(ff.nz) * 0.12, 0x25272a);
          // Mullions.
          const nm = Math.max(1, Math.round((uw - 0.7) / 1.6));
          for (let m = 1; m < nm; m++) {
            const [mx, mz] = P(ff, um - (uw - 0.7) / 2 + (m * (uw - 0.7)) / nm, 0.09);
            metal.add(mx, b.base + riser + gh / 2, mz, Math.abs(ff.tx) * 0.06 + Math.abs(ff.nx) * 0.1, gh, Math.abs(ff.tz) * 0.06 + Math.abs(ff.nz) * 0.1, 0x2a2c2f);
          }
          // Fascia with a sign panel, lit by a strip at night.
          const fasc = pick(SHOP_PAINT, hash(i * 17 + k, 72));
          const [fx3, fz3] = P(ff, um, 0.14);
          paint.add(fx3, b.base + gTop - 0.25, fz3, Math.abs(ff.tx) * (uw - 0.62) + Math.abs(ff.nx) * 0.2, 0.5, Math.abs(ff.tz) * (uw - 0.62) + Math.abs(ff.nz) * 0.2, fasc);
          const [sx3, sz3] = P(ff, um, 0.25);
          paint.add(sx3, b.base + gTop - 0.25, sz3, Math.abs(ff.tx) * Math.min(uw * 0.55, 4) + Math.abs(ff.nx) * 0.03, 0.3, Math.abs(ff.tz) * Math.min(uw * 0.55, 4) + Math.abs(ff.nz) * 0.03, shade(fasc, lum(fasc) > 0.5 ? 0.7 : 1.9));
          const [lx3, lz3] = P(ff, um, 0.3);
          lampGlow.add(lx3, b.base + gTop - 0.52, lz3, Math.abs(ff.tx) * Math.min(uw * 0.55, 4) + Math.abs(ff.nx) * 0.04, 0.03, Math.abs(ff.tz) * Math.min(uw * 0.55, 4) + Math.abs(ff.nz) * 0.04, 0xfff0d0);
        }
      }
    } else if (style !== 'mansion' && style !== 'warehouse' && style !== 'pagoda' && style !== 'clocktower') {
      // Door case: pilasters, consoles and a hood over the door.
      const col = style === 'canalhouse' ? 0xf1ede3 : style === 'victorian' ? trimCol : brickish ? 0xece6d8 : shade(wc, 1.12);
      for (const s of [-1, 1]) {
        const [x, z] = P(f, s * 1.3, 0.08);
        stone.add(x, b.base + 1.5, z, Math.abs(f.tx) * 0.3 + Math.abs(f.nx) * 0.16, 3.0, Math.abs(f.tz) * 0.3 + Math.abs(f.nz) * 0.16, col);
        const [kx, kz] = P(f, s * 1.3, 0.12);
        brackets.add(kx, b.base + 2.75, kz, 1.6, 0.9, 0.75, col, f.ry);
      }
      const [hx, hz] = P(f, 0, 0.1);
      paintCornice.add(hx, b.base + 3.1, hz, 3.3, 0.55, 0.6, col, f.ry);
      // Fanlight / transom glow over the door.
      const [lx, lz] = P(f, 0, 0.04);
      lampGlow.add(lx, b.base + 2.92, lz, Math.abs(f.tx) * 1.5 + Math.abs(f.nx) * 0.03, 0.22, Math.abs(f.tz) * 1.5 + Math.abs(f.nz) * 0.03, 0xffd9a0);
      // Street life by the door: an entry-phone panel, a house-number plate, sometimes a mailbox or meter box.
      const side = H(60) < 0.5 ? -1 : 1;
      const [ix, iz] = P(f, side * 1.62, 0.03);
      metalNear.add(ix, b.base + 1.35, iz, Math.abs(f.tx) * 0.14 + Math.abs(f.nx) * 0.04, 0.26, Math.abs(f.tz) * 0.14 + Math.abs(f.nz) * 0.04, H(61) < 0.5 ? 0x9a9c9e : 0x2c2d2f);
      const [nx2, nz2] = P(f, side * 1.62, 0.02);
      paint.add(nx2, b.base + 1.9, nz2, Math.abs(f.tx) * 0.22 + Math.abs(f.nx) * 0.02, 0.16, Math.abs(f.tz) * 0.22 + Math.abs(f.nz) * 0.02, H(62) < 0.5 ? 0x1d2a44 : 0xe8e2d2);
      if (H(63) < 0.4) {
        const [mx2, mz2] = P(f, -side * 1.7, 0.08);
        metalNear.add(mx2, b.base + 0.55, mz2, Math.abs(f.tx) * 0.45 + Math.abs(f.nx) * 0.16, 0.7, Math.abs(f.tz) * 0.45 + Math.abs(f.nz) * 0.16, H(64) < 0.5 ? 0x6b6e70 : 0x3d4a3f);
      }
    }
    // Wall lanterns either side of the door (not where a door case or a lobby canopy is).
    if (style !== 'tower' && style !== 'pagoda') {
      const lu = isShop ? Math.min(facadeW / 2 - 0.25, 1.05) : style === 'mansion' ? 2.3 : 1.75;
      const ly = isShop ? b.base + 2.85 : b.base + 2.25;
      for (const s of isShop ? [] : [-1, 1]) {
        const [x, z] = P(f, s * lu, 0);
        lantern.add(x, ly, z, 1, 1, 1, 0x1a1a1c, f.ry);
        const [gx, gz] = P(f, s * lu, 0.34);
        lampGlow.add(gx, ly + 0.15, gz, 0.15, 0.26, 0.15, LAMP_WARM, f.ry);
      }
    }

    // ---- Balconies.
    if (style === 'terrace' && (b.interior === 'apartment' || b.interior === 'office' || H(20) < 0.3) && b.height > 9) {
      // Continuous wrought-iron balcony along the first floor (the piano nobile), on a stone slab.
      const y = b.base + FLOOR0 - 0.08;
      const w = f.w - 0.5;
      const [sx, sz] = P(f, 0, 0.42);
      stone.add(sx, y, sz, Math.abs(f.tx) * w + Math.abs(f.nx) * 0.84, 0.16, Math.abs(f.tz) * w + Math.abs(f.nz) * 0.84, stoneCol);
      const n = Math.max(1, Math.round(w / 2.6));
      for (let k = 0; k < n; k++) {
        const uu = -w / 2 + (k + 0.5) * (w / n);
        const [ix, iz] = P(f, uu, 0.82);
        iron.add(ix, y + 0.08, iz, w / n / 2.6, 1, 1, 0x141416, f.ry);
      }
      for (const s of [-1, 1]) {
        const [ex, ez] = P(f, s * (w / 2), 0.42);
        iron.add(ex, y + 0.08, ez, 0.31, 1, 1, 0x141416, f.ry + Math.PI / 2);
      }
      // Consoles under the slab.
      for (let k = 0; k <= n; k += Math.max(1, Math.floor(n / 3))) {
        const uu = -w / 2 + 0.2 + (k * (w - 0.4)) / n;
        const [kx, kz] = P(f, uu, 0);
        brackets.add(kx, y - 0.48, kz, 1.2, 1, 1.85, stoneCol, f.ry);
      }
    }
    const stacked = (style === 'waterfront' || style === 'mural' || (style === 'tower' && H(21) < 0.4)) && (b.interior === 'apartment' || b.interior === 'club' || b.interior === 'diner' || b.interior === 'boutique' || style === 'tower');
    if (stacked && b.height > 9) {
      const slabCol = style === 'tower' ? 0xcfd3d8 : shade(stoneCol, 1.05);
      for (const ff of fs) {
        if (!visible(ff) || (!ff.street && H(22) < 0.5)) continue;
        const bs = bays(ff);
        bs.forEach((uu, k) => {
          if ((k + Math.floor(H(23) * 2)) % 2 === 1 || !escOk(ff, uu)) return;
          for (const y of rows()) {
            if (style === 'tower' && y > 40) break;
            const [x, z] = P(ff, uu, 0.5);
            const yy = b.base + y - 0.05;
            stone.add(x, yy, z, Math.abs(ff.tx) * 2.7 + Math.abs(ff.nx) * 1.0, 0.15, Math.abs(ff.tz) * 2.7 + Math.abs(ff.nz) * 1.0, slabCol);
            const [rx, rz] = P(ff, uu, 0);
            rail.add(rx, yy + 0.075, rz, 1, 1, 1, style === 'tower' ? 0x9aa2ab : 0x202124, ff.ry);
          }
        });
      }
    }

    // ---- Window AC units and drainpipes.
    const acChance = style === 'mural' ? 0.2 : style === 'waterfront' ? 0.14 : style === 'warehouse' ? 0.12 : style === 'terrace' ? 0.03 : style === 'victorian' ? 0.05 : 0;
    if (acChance > 0) {
      let n = 0;
      for (const ff of fs) {
        if (!visible(ff)) continue;
        bays(ff).forEach((uu, k) => {
          if (!clearOfEscape(ff, uu)) return;
          rows().forEach((y, r) => {
            if (hash(i * 31 + k, r + (ff.ry * 10) | 0) > acChance || n > 10) return;
            n++;
            const [x, z] = P(ff, uu + (hash(i + k, r) - 0.5) * 0.6, 0.02);
            winAc.add(x, b.base + y + 0.7, z, 1, 1, 1, pick([0xe8e8e2, 0xd6d8da, 0xc9c4b6], hash(k, r)), ff.ry);
          });
        });
      }
    }
    if (b.height > 7 && style !== 'tower' && style !== 'pagoda' && style !== 'clocktower') {
      // Down the street front at one end (both for wide fronts), and on the open side walls.
      const pipeCol = H(30) < 0.5 ? 0x26282b : brickish ? 0x2a2c2e : shade(wc, 0.9);
      const ends: [Face, number][] = [];
      const s0 = H(31) < 0.5 ? -1 : 1;
      ends.push([f, s0 * (f.w / 2 - 0.22)]);
      if (f.w > 12) ends.push([f, -s0 * (f.w / 2 - 0.22)]);
      for (const ff of fs) if (!ff.street && visible(ff) && H(32 + ff.ry) < 0.5) ends.push([ff, (H(33) - 0.5) * (ff.w - 1)]);
      for (const [ff, uu] of ends) {
        if (!clearOfEscape(ff, uu, 1.2)) continue;
        if (ff.street && isShop) continue; // shop pilasters there
        const yTop = (style === 'victorian' || style === 'canalhouse' ? top : corniceY) - 0.25;
        const [x, z] = P(ff, uu, 0.16);
        pipe.add(x, (b.groundMin + yTop) / 2, z, 0.065, yTop - b.groundMin, 0.065, pipeCol);
        const [hx, hz] = P(ff, uu, 0);
        hopper.add(hx, yTop, hz, 1, 1, 1, pipeCol, ff.ry);
      }
    }

    // ---- Canal houses: copings on the stepped gable and a crowning finial.
    if (style === 'canalhouse') {
      const [gx, gz] = P(f, 0, 0.02);
      canalCoping.add(gx, top, gz, f.w, 1, 1, 0xf1ede3, f.ry);
    }

    // ---- Mansions: balustrade over the portico.
    if (style === 'mansion') {
      const [px, pz] = P(f, 0, 1.55);
      for (const s of [-1, 0, 1]) {
        const [rx, rz] = [px + f.tx * s * 1.3, pz + f.tz * s * 1.3];
        rail.add(rx - f.nx * 0.95, b.base + 4.65, rz - f.nz * 0.95, 0.5, 0.75, 0.95, 0xfffdf7, f.ry);
      }
    }

    // ---- Roofs: parapet coping, plant, tanks, bulkheads, skylights, dishes, rails.
    if (!flatRoof) return;
    const roofY = top + ROOF_UP;
    const tall = b.height > 30;
    // Parapet walls with a coping on top.
    {
      const ph = style === 'tower' ? 1.1 : 0.45 + H(160) * 0.9;
      const copeCol = style === 'tower' ? 0x8e949b : shade(trimCol, 0.95);
      for (const ff of fs) {
        const [x, z] = P(ff, 0, 0);
        (style === 'tower' ? parapetM : parapet).add(x, roofY - 0.05, z, ff.w + 0.1, ph / 0.55, 1, style === 'tower' ? copeCol : shade(wc, 0.95), ff.ry);
      }
      // Raised centrepiece on the street front: a blocking course with a panel, or a pediment.
      if (style !== 'tower' && f.w > 9 && H(161) < 0.45) {
        const pw = f.w * (0.3 + H(162) * 0.25);
        const rh = 1.1 + H(163) * 1.3;
        const [x, z] = P(f, 0, 0);
        parapet.add(x, roofY - 0.05, z, pw, (ph + rh) / 0.55, 1.3, shade(wc, 0.97), f.ry);
        const [px2, pz2] = P(f, 0, 0.08);
        stone.add(px2, roofY + ph + rh * 0.45, pz2, Math.abs(f.tx) * pw * 0.7 + Math.abs(f.nx) * 0.1, rh * 0.5, Math.abs(f.tz) * pw * 0.7 + Math.abs(f.nz) * 0.1, trimCol);
        if (H(164) < 0.5) {
          const [cx3, cz3] = P(f, 0, -0.2);
          pediment.add(cx3, roofY + ph + rh - 0.05, cz3, pw + 0.4, 0.5 + pw * 0.08, 0.5, trimCol, f.ry);
        }
      }
    }
    // Free spots on the roof (rejection sampling around things already there).
    const taken: [number, number, number][] = [];
    if (b.roof === 1) taken.push([bx0 + bw * 0.2, bz0, 2.2]);
    if (b.roof === 2) taken.push([bx0, bz0 + bd * 0.2, bw * 0.3 + 1.2]);
    if (b.roof === 3 || style === 'waterfront') taken.push([bx0, bz0, 1.4]);
    if (style === 'terrace') for (const s of [-1, 1]) taken.push([bx0 + f.tx * s * f.w * 0.3, bz0 + f.tz * s * f.w * 0.3, 1.2]);
    let seed = 40;
    const spot = (r: number): [number, number] | null => {
      for (let tries = 0; tries < 12; tries++) {
        const x = b.box.minX + 0.9 + r + H(seed++) * Math.max(0, bw - 1.8 - 2 * r);
        const z = b.box.minZ + 0.9 + r + H(seed++) * Math.max(0, bd - 1.8 - 2 * r);
        if (bw - 1.8 < 2 * r || bd - 1.8 < 2 * r) return null;
        if (taken.every(([tx, tz, tr]) => Math.hypot(tx - x, tz - z) > tr + r)) {
          taken.push([x, z, r]);
          return [x, z];
        }
      }
      return null;
    };

    // Rooftop extension set back from the street: glazed walls, a thin overhanging roof,
    // a terrace rail along the front. Breaks up the roofline of the mid-rise blocks.
    if (style !== 'tower' && b.height > 11 && bw > 9 && bd > 9 && H(170) < 0.25) {
      const back = 2.6;
      const w = (f.alongX ? bw : bd) - 2.2;
      const d2 = (f.alongX ? bd : bw) - back - 1.4;
      if (w > 5 && d2 > 4) {
        const ph2 = 3.1;
        // Centre: shifted back from the street face by half the setback.
        const [cx3, cz3] = P(f, 0, -(back + d2 / 2));
        const sx = f.alongX ? w : d2;
        const sz = f.alongX ? d2 : w;
        curtain.add(cx3, roofY + ph2 / 2, cz3, sx, ph2, sz, pick([0x46505a, 0x3c4a52, 0x58606a], H(171)));
        stoneFar.add(cx3, roofY + ph2 + 0.12, cz3, sx + 0.9, 0.24, sz + 0.9, 0xd8d6d0);
        const n = Math.floor(w / 2);
        for (let k = 0; k < n; k++) {
          const [rx2, rz2] = P(f, -w / 2 + 1 + k * 2 + (w - n * 2) / 2, -0.6);
          roofRail.add(rx2, roofY + 0.4, rz2, 1, 0.9, 1, 0x2a2c30, f.ry);
        }
        taken.push([cx3, cz3, Math.max(sx, sz) * 0.6]);
      }
    }

    // Tower crowns first (they take the middle of the roof).
    if (style === 'tower') {
      const kind = Math.floor(H(50) * 3);
      const glassCol = pick([0x3e5468, 0x4a5a52, 0x2f3c4c, 0x5a6470], H(51));
      // Vertical fins on the bay lines, full height above the lobby.
      // Not every tower has them; those that do vary in rhythm, depth and finish (slim, never white slabs).
      const finKind = H(55);
      const finEvery = finKind < 0.62 ? 1 : 2;
      const finW = 0.18 + H(56) * 0.14;
      const finD = 0.25 + H(57) * 0.2;
      const finCol = pick([0x5d6166, 0x3b3631, 0x8a8f94, 0x2a2d31, 0xa39a8c], H(58));
      for (const ff of finKind < 0.4 ? [] : fs) {
        if (!visible(ff)) continue;
        const a0 = ff.alongX ? ff.cx - ff.w / 2 : ff.cz - ff.w / 2;
        const mid = ff.alongX ? ff.cx : ff.cz;
        for (let k = Math.ceil((a0 + 0.2) / BAY); k * BAY <= a0 + ff.w - 0.2; k++) {
          if (k % finEvery !== 0) continue;
          const uu = (k * BAY - mid) * ff.tSign;
          const [x, z] = P(ff, uu, finD / 2);
          const y0 = b.base + CEILING + 0.3;
          metalFar.add(x, (y0 + top) / 2, z, Math.abs(ff.tx) * finW + Math.abs(ff.nx) * finD, top - y0, Math.abs(ff.tz) * finW + Math.abs(ff.nz) * finD, finCol);
        }
      }
      // A metal crown band round the top floor.
      for (const ff of fs) {
        const [x, z] = P(ff, 0, 0.2);
        metalFar.add(x, top - 0.9, z, Math.abs(ff.tx) * (ff.w + 0.8) + Math.abs(ff.nx) * 0.4, 1.8, Math.abs(ff.tz) * (ff.w + 0.8) + Math.abs(ff.nz) * 0.4, 0x8d939a);
      }
      let y = roofY;
      if (kind === 0) {
        // Stepped glass setbacks with metal bands.
        let w = bw * 0.82;
        let d = bd * 0.82;
        for (let t = 0; t < 3; t++) {
          const h = 5 + H(52 + t) * 6;
          curtain.add(bx0, y + h / 2, bz0, w, h, d, glassCol);
          metalFar.add(bx0, y + h + 0.25, bz0, w + 0.5, 0.5, d + 0.5, 0x9aa0a8);
          lampGlow.add(bx0, y + h - 0.12, bz0, w + 0.12, 0.14, d + 0.12, 0xdfe9ff);
          y += h + 0.5;
          w *= 0.74;
          d *= 0.74;
          if (w < 5 || d < 5) break;
        }
        spire.add(bx0, y + 9, bz0, 0.6, 18, 0.6, 0xc4c9cf);
        beacon.add(bx0, y + 18.3, bz0, 0.4, 0.4, 0.4, 0xff2020);
      } else if (kind === 1) {
        // Louvred plant room and a mast.
        const w = Math.max(6, bw * 0.55);
        const d = Math.max(6, bd * 0.55);
        const h = 5.5;
        metalFar.add(bx0, y + h / 2, bz0, w - 0.1, h, d - 0.1, 0x5c6268);
        metalFar.add(bx0, y + h + 0.2, bz0, w + 0.6, 0.4, d + 0.6, 0x9aa0a8);
        lampGlow.add(bx0, y + h - 0.15, bz0, w + 0.05, 0.12, d + 0.05, 0xffe2b0);
        for (const [len, half, ry] of [[w, d / 2, 0], [w, d / 2, Math.PI], [d, w / 2, Math.PI / 2], [d, w / 2, -Math.PI / 2]] as [number, number, number][]) {
          const n = Math.max(1, Math.floor(len / 2));
          for (let k = 0; k < n; k++) {
            const uu = -len / 2 + (k + 0.5) * (len / n);
            const x = bx0 + Math.sin(ry) * half + Math.cos(ry) * uu;
            const z = bz0 + Math.cos(ry) * half - Math.sin(ry) * uu;
            louvre.add(x, y + 1.4, z, len / n / 2, 1, 1, 0x9ca3aa, ry);
          }
        }
        mast.add(bx0 + w * 0.25, y + h + 8, bz0, 0.18, 16, 0.18, 0xd0d0d0);
        for (let k = 1; k < 4; k++) mast.add(bx0 + w * 0.25, y + h + k * 3.6, bz0, 0.9, 0.05, 0.05, 0xd0d0d0);
        beacon.add(bx0 + w * 0.25, y + h + 16.2, bz0, 0.35, 0.35, 0.35, 0xff2020);
        y += h;
      } else {
        // Lantern crown: open ring of tall fins round a glass top.
        const w = bw * 0.9;
        const d = bd * 0.9;
        const h = 9 + H(53) * 5;
        curtain.add(bx0, y + 2.5, bz0, w * 0.8, 5, d * 0.8, glassCol);
        for (const [len, ax, az, ry] of [[w, 0, d / 2, 0], [w, 0, -d / 2, Math.PI], [d, w / 2, 0, Math.PI / 2], [d, -w / 2, 0, -Math.PI / 2]] as [number, number, number, number][]) {
          const n = Math.max(2, Math.round(len / 1.6));
          for (let k = 0; k <= n; k++) {
            const uu = -len / 2 + (k * len) / n;
            const x = bx0 + ax + Math.cos(ry) * uu;
            const z = bz0 + az - Math.sin(ry) * uu;
            metalFar.add(x, y + h / 2, z, 0.2, h, 0.2, 0xb4b9bf);
          }
          metalFar.add(bx0 + ax, y + h + 0.2, bz0 + az, Math.abs(Math.cos(ry)) * len + 0.3, 0.4, Math.abs(Math.sin(ry)) * len + 0.3, 0xb4b9bf);
          // Uplights washing the fins at night.
          lampGlow.add(bx0 + ax * 0.97, y + 0.15, bz0 + az * 0.97, Math.abs(Math.cos(ry)) * len + 0.1, 0.12, Math.abs(Math.sin(ry)) * len + 0.1, 0xcfe4ff);
        }
        beacon.add(bx0, y + h + 0.8, bz0, 0.35, 0.35, 0.35, 0xff2020);
      }
      taken.push([bx0, bz0, Math.min(bw, bd) * 0.45]);
      // Aviation lights on the corners, a window-cleaning crane.
      for (const [cx2, cz2] of [[b.box.minX + 0.4, b.box.minZ + 0.4], [b.box.maxX - 0.4, b.box.maxZ - 0.4], [b.box.minX + 0.4, b.box.maxZ - 0.4], [b.box.maxX - 0.4, b.box.minZ + 0.4]]) {
        beacon.add(cx2, roofY + 1.35, cz2, 0.18, 0.18, 0.18, 0xff3020);
      }
      const bm = spot(1.6);
      if (bm) {
        metal.add(bm[0], roofY + 0.9, bm[1], 1.8, 1.8, 1.8, 0xd8dade);
        metal.add(bm[0], roofY + 2.2, bm[1] + 2.5, 0.3, 0.3, 6, 0xd8dade);
      }
    }

    const area = bw * bd;
    // Stair / lift bulkhead with a door.
    if ((tall || H(60) < 0.55) && style !== 'terrace' || (style === 'terrace' && H(60) < 0.15)) {
      const s = spot(1.8);
      if (s) {
        const w = 2.6 + H(61);
        const d = 2.2 + H(62) * 0.6;
        const h = 2.4 + (tall ? 1.2 : 0);
        const col = shade(wc, 0.92);
        const ry = H(63) < 0.5 ? 0 : Math.PI / 2;
        stoneFar.add(s[0], roofY + h / 2, s[1], w, h, d, col, ry);
        stone.add(s[0], roofY + h + 0.07, s[1], w + 0.3, 0.14, d + 0.3, 0x8a8a88, ry);
        const dx = Math.sin(ry) * (d / 2 + 0.02);
        const dz = Math.cos(ry) * (d / 2 + 0.02);
        paint.add(s[0] + dx, roofY + 1.05, s[1] + dz, 0.95, 2.05, 0.06, 0x3c3f44, ry);
        lampGlow.add(s[0] + dx * 1.04, roofY + 2.25, s[1] + dz * 1.04, 0.22, 0.12, 0.08, 0xfff1d0, ry);
      }
    }
    // Timber water tank on legs (New York style) on mid-rise blocks.
    if (b.height > 13 && style !== 'terrace' && style !== 'tower' && H(64) < 0.45) {
      const s = spot(1.8);
      if (s) tank.add(s[0], roofY, s[1], 1, 1, 1, pick([0x8a6a4a, 0x7a5d42, 0x9a7b58, 0x6b5a4a], H(65)), H(66) * 6.28);
    }
    // Membrane patches: the roof surface is never one even grey.
    const nPatch = style === 'terrace' ? 1 : 2 + Math.floor(area / 250);
    for (let k = 0; k < Math.min(7, nPatch); k++) {
      const pw = Math.min(bw - 1.4, 2 + H(200 + k) * bw * 0.5);
      const pd = Math.min(bd - 1.4, 2 + H(210 + k) * bd * 0.5);
      if (pw < 1 || pd < 1) break;
      const px = b.box.minX + 0.7 + pw / 2 + H(220 + k) * (bw - 1.4 - pw);
      const pz = b.box.minZ + 0.7 + pd / 2 + H(230 + k) * (bd - 1.4 - pd);
      roofPatch.add(px, roofY + 0.012 + k * 0.004, pz, pw, 0.02, pd, pick([0x4a4852, 0x55535a, 0x34333a, 0x5e5a54, 0x6b6c70], H(240 + k)));
    }
    // Air-handling unit on big roofs: a long cabinet with fans on top.
    if (area > 380 && style !== 'terrace') {
      const s = spot(3.2);
      if (s) {
        const ry = bw > bd ? 0 : Math.PI / 2;
        const col = pick([0xc9ccce, 0xb8bcbf, 0xd5d3cc], H(250));
        metal.add(s[0], roofY + 1.0, s[1], 5.6, 2.0, 2.3, col, ry);
        for (const o of [-1.6, 0, 1.6]) ac.add(s[0] + Math.cos(ry) * o, roofY + 1.9, s[1] - Math.sin(ry) * o, 1.3, 0.35, 1.6, col, ry);
        metalNear.add(s[0] - Math.sin(ry) * 1.6, roofY + 0.6, s[1] - Math.cos(ry) * 1.6, 0.6, 0.6, 0.9, 0x8a8e92, ry);
      }
    }
    // Condensers.
    const nAc = Math.min(14, Math.floor((style === 'terrace' ? (H(67) < 0.3 ? 1 : 0) : 1 + area / 90) * (0.6 + H(68))));
    for (let k = 0; k < nAc; k++) {
      const s = spot(0.85);
      if (!s) break;
      ac.add(s[0], roofY, s[1], 1, 1, 1, pick([0xd8d9d6, 0xc4c7c9, 0xb9bbb6], H(70 + k)), H(80 + k) < 0.5 ? 0 : Math.PI / 2);
      // Refrigerant pipe run back to the nearest parapet.
      if (H(90 + k) < 0.5) {
        const ex = Math.abs(s[0] - b.box.minX) < Math.abs(s[0] - b.box.maxX) ? b.box.minX + 0.4 : b.box.maxX - 0.4;
        metalNear.add((s[0] + ex) / 2, roofY + 0.12, s[1] + 0.3, Math.abs(ex - s[0]), 0.08, 0.08, 0x6a6e72);
      }
    }
    // Vents and turbines.
    const nV = style === 'terrace' ? 1 + Math.floor(H(100) * 2) : 2 + Math.floor(H(100) * 3);
    for (let k = 0; k < nV; k++) {
      const s = spot(0.3);
      if (!s) break;
      (H(101 + k) < 0.35 ? turbine : vent).add(s[0], roofY, s[1], 1, 0.8 + H(110 + k) * 0.8, 1, pick([0x9ea3a8, 0x7d8187, 0xb3b6b9], H(120 + k)));
    }
    // Skylights.
    if (area > 120 && H(130) < 0.5) {
      const s = spot(1.6);
      if (s) {
        const w = 2.2 + H(131) * 1.2;
        const d = 1.6 + H(132) * 1.4;
        metal.add(s[0], roofY + 0.2, s[1], w + 0.2, 0.4, d + 0.2, 0x7a7f85);
        hip.add(s[0], roofY + 0.4, s[1], w, 0.55, d, 0xffffff);
      }
    }
    // Satellite dish.
    if (H(140) < (style === 'terrace' ? 0.35 : 0.5)) {
      const s = spot(0.6);
      if (s) dish.add(s[0], roofY, s[1], 1, 1, 1, 0xe8e8e4, H(141) * 6.28);
    }
    // Guard rails along the roof edge on bigger roofs.
    if (area > 200 && style !== 'terrace' && H(150) < 0.5) {
      for (const ff of fs) {
        const n = Math.floor(ff.w / 2);
        for (let k = 0; k < n; k++) {
          const uu = -ff.w / 2 + 1 + k * 2 + (ff.w - n * 2) / 2;
          const [x, z] = P(ff, uu, -0.55);
          roofRail.add(x, roofY + (style === 'tower' ? 1.1 : 0.55), z, 1, 0.9, 1, 0xa8adb2, ff.ry);
        }
      }
    }
  });

  // Build every batch into chunked instanced meshes.
  const chunks: Chunk[] = [];
  for (const b of batches) if (b.count > 0) b.build(group, chunks);

  // Distance culling (one frame late, which nobody can see): a tiny always-drawn
  // mesh whose onBeforeRender hides chunks of small detail the camera is far from.
  const culler = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3)), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  culler.frustumCulled = false;
  culler.onBeforeRender = (_r, _s, camera) => {
    if (!(camera as THREE.PerspectiveCamera).isPerspectiveCamera) return;
    const p = camera.position;
    u.uTime.value = performance.now() / 1000;
    for (const c of chunks) {
      const dx = c.x - p.x;
      const dz = c.z - p.z;
      c.mesh.visible = dx * dx + dz * dz < c.range * c.range;
    }
  };
  group.add(culler);
  let total = 0;
  for (const b of batches) total += b.count;
  group.userData.instances = total;
  group.userData.meshes = chunks.length;
  return group;
}
