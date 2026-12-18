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
import { hdDetail } from './presetLook';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Building, City } from '../world/city';
import type { CamSolid } from '../core/cameraClear';
import { CEILING } from '../world/interiors';
import { fireEscapes } from '../world/roofs';
import { roofHash, roofLayouts } from '../world/roofProps';
import { facadeTime, gH, windowAt, windowLayout } from './facade';
import { AD_CELLS, AD_COLS, AD_ROWS, SIGN_ASPECT, SIGN_COLS, SIGN_KIND, SIGN_ROWS, SIGN_TO_LET, adAtlas, signAtlas } from './signAtlas';

/** Window grid of the facade shader (first row above the ground floor, row pitch, bay width). */
const FLOOR0 = CEILING + 0.6;
const FLOOR_H = 3.4;
const BAY = 3.1;

// ---------------------------------------------------------------------------
// Deterministic per-building hash (stable between runs; the roof layout uses the same one).
const hash = roofHash;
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
/** Loading-bay roller door's curtain, 1 m wide (scale x), `ROLLER_H` tall: interlocking slats, a heavy bottom rail. */
export const ROLLER_H = 4.2;
function rollerGeo(): THREE.BufferGeometry {
  const pts: [number, number][] = [[0, 0], [0.075, 0], [0.075, 0.14]];
  const pitch = 0.08;
  for (let y = 0.14; y + pitch <= ROLLER_H + 1e-6; y += pitch) pts.push([0.04, y + 0.004], [0.055, y + 0.018], [0.055, y + 0.062], [0.04, y + 0.076]);
  pts.push([0.04, ROLLER_H], [0, ROLLER_H]);
  const g = profileGeometry(pts, 1);
  // Grime: the slats darken towards the pavement (splash-back, fork-lift scuffs), the bottom rail most.
  const pos = g.getAttribute('position');
  const col = g.getAttribute('color');
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    let k = y < 0.14 ? 0.42 : 0.62 + 0.38 * Math.min(1, Math.max(0, (y - 0.14) / 1.1)) ** 0.7;
    if (y >= 0.14) {
      // The joints between slats hold dirt (so the ribbing still reads when a slat is under a pixel), and the
      // slats differ a little in tone: some replaced, some faded, a few dented darker ones.
      const slat = Math.floor((y - 0.14) / pitch);
      const h = Math.abs(Math.sin(slat * 12.9898 + 4.1) * 43758.5453) % 1;
      if (pos.getZ(i) < 0.045) k *= 0.55;
      k *= h < 0.06 ? 0.72 : h > 0.94 ? 1.08 : 0.9 + 0.1 * Math.abs(Math.sin(slat * 0.37));
    }
    col.setXYZ(i, k, k, k);
  }
  return g;
}
/** Steel bollard (1 m, scale 1) guarding a loading door: domed cap, two bands of black tape (instance colour = paint). */
function bollardGeo(): THREE.BufferGeometry {
  return merge([
    cyl(0.11, 0.11, 0.55, 0, 0.275, 0, 1, 12),
    cyl(0.112, 0.112, 0.1, 0, 0.6, 0, 0.1, 12),
    cyl(0.11, 0.11, 0.1, 0, 0.7, 0, 1, 12),
    cyl(0.112, 0.112, 0.1, 0, 0.8, 0, 0.1, 12),
    cyl(0.11, 0.11, 0.1, 0, 0.9, 0, 1, 12),
    prep(new THREE.SphereGeometry(0.11, 12, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.95, 0), 1),
    cyl(0.16, 0.16, 0.03, 0, 0.015, 0, 0.55, 12),
  ]);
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

// ---- Lived-in clutter: balcony furniture, plants, bikes, laundry, wall gadgets, roof antennas.

/** Like prep(), but with a fixed vertex colour (multi-coloured parts under a white instance colour). */
function prepC(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const ng = prep(g, 1);
  const c = new THREE.Color(hex);
  const a = ng.getAttribute('color');
  for (let i = 0; i < a.count; i++) a.setXYZ(i, c.r, c.g, c.b);
  return ng;
}
/** Plastic or folding chair facing +z, seat at 0.45 m. */
function chairGeo(): THREE.BufferGeometry {
  const parts = [bx(0.44, 0.04, 0.42, 0, 0.45, 0), bx(0.44, 0.42, 0.04, 0, 0.68, -0.21, 1, 0, -0.12)];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(bx(0.03, 0.45, 0.03, sx * 0.19, 0.225, sz * 0.18, 0.9));
  return merge(parts);
}
/** Little round bistro table. */
function tableGeo(): THREE.BufferGeometry {
  return merge([cyl(0.3, 0.3, 0.03, 0, 0.72, 0, 1, 14), cyl(0.025, 0.025, 0.72, 0, 0.36, 0, 0.8, 6), cyl(0.18, 0.2, 0.03, 0, 0.015, 0, 0.8, 10)]);
}
/** Flower pot (terracotta, plastic). */
function potGeo(): THREE.BufferGeometry {
  return merge([cyl(0.16, 0.12, 0.3, 0, 0.15, 0, 1, 10), cyl(0.17, 0.17, 0.04, 0, 0.29, 0, 1.05, 10)]);
}
/** A bushy plant: a few lumpy leaf balls (sits on a pot or a window box). */
function foliageGeo(seed: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const n = 5 + (seed % 3);
  for (let k = 0; k < n; k++) {
    const g = new THREE.IcosahedronGeometry(0.12 + hash(seed, k) * 0.12, 0);
    g.scale(1, 0.8 + hash(seed, k + 9) * 0.6, 1);
    g.translate((hash(seed, k + 20) - 0.5) * 0.3, 0.32 + hash(seed, k + 30) * 0.32, (hash(seed, k + 40) - 0.5) * 0.24);
    parts.push(prep(g, 0.75 + hash(seed, k + 50) * 0.4));
  }
  return merge(parts);
}
/** Bicycle standing along x (1.7 m long). */
function bikeGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const x of [-0.52, 0.52]) {
    const t = new THREE.TorusGeometry(0.33, 0.022, 4, 18);
    t.translate(x, 0.35, 0);
    parts.push(prep(t, 0.25));
    parts.push(bx(0.04, 0.04, 0.06, x, 0.35, 0, 0.5));
  }
  parts.push(bx(0.62, 0.035, 0.035, 0.0, 0.62, 0, 1, 0, 0), bx(0.6, 0.035, 0.035, -0.22, 0.48, 0, 1).rotateZ(0.0));
  const down = bx(0.75, 0.035, 0.035, 0, 0, 0, 1);
  down.rotateZ(0.62);
  down.translate(-0.02, 0.5, 0);
  parts.push(down);
  const seatT = bx(0.04, 0.42, 0.035, 0, 0, 0, 1);
  seatT.rotateZ(0.25);
  seatT.translate(-0.2, 0.62, 0);
  parts.push(seatT, bx(0.22, 0.05, 0.1, -0.26, 0.84, 0, 0.2));
  const fork = bx(0.04, 0.5, 0.035, 0, 0, 0, 1);
  fork.rotateZ(-0.3);
  fork.translate(0.42, 0.62, 0);
  parts.push(fork, bx(0.04, 0.04, 0.5, 0.36, 0.9, 0, 0.2));
  return merge(parts);
}
/** Garden parasol: base, pole, eight-sided canopy (open) or a furled one. */
function parasolGeo(open: boolean): THREE.BufferGeometry {
  const parts = [cyl(0.22, 0.25, 0.08, 0, 0.04, 0, 0.6, 10), cyl(0.02, 0.02, 2.15, 0, 1.08, 0, 0.6, 6)];
  if (open) {
    const c = new THREE.ConeGeometry(1.05, 0.38, 8, 1, false);
    c.translate(0, 2.05, 0);
    parts.push(prep(c, 1));
  } else {
    const c = new THREE.ConeGeometry(0.11, 1.1, 8, 1, false);
    c.rotateX(Math.PI);
    c.translate(0, 1.55, 0);
    parts.push(prep(c, 1));
  }
  return merge(parts);
}
/** Plastic crate / storage box with a rim. */
function crateGeo(): THREE.BufferGeometry {
  return merge([bx(0.5, 0.3, 0.36, 0, 0.15, 0), bx(0.53, 0.03, 0.39, 0, 0.3, 0, 0.85)]);
}
const CLOTHES = [0xf2f0ea, 0xe8e4da, 0x2b4a7a, 0x9c2a2a, 0x1b1c1f, 0xd8b23a, 0xd88aa0, 0x7b8085, 0x3e6aa0, 0x4f7a3a, 0xe07a3a, 0xb9c8d8];
/** A washing line about 2.4 m long (along x, at y = 0) with clothes pegged on it; vertex-coloured. */
function laundryGeo(seed: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [prepC(new THREE.BoxGeometry(2.4, 0.01, 0.01), 0x5a5a58)];
  let x = -1.1;
  let k = 0;
  while (x < 1.0) {
    const kind = Math.floor(hash(seed, k) * 4);
    const w = kind === 0 ? 0.35 + hash(seed, k + 50) * 0.25 : kind === 1 ? 0.45 : kind === 2 ? 0.32 : 0.6 + hash(seed, k + 60) * 0.3;
    if (x + w > 1.15) break;
    const col = CLOTHES[Math.floor(hash(seed, k + 70) * CLOTHES.length)];
    const sway = (hash(seed, k + 80) - 0.5) * 0.25;
    const cx = x + w / 2;
    const piece: THREE.BufferGeometry[] = [];
    if (kind === 0) piece.push(new THREE.BoxGeometry(w, 0.5 + hash(seed, k + 90) * 0.3, 0.006).translate(0, -0.3, 0)); // towel
    else if (kind === 1) {
      piece.push(new THREE.BoxGeometry(w * 0.62, 0.62, 0.006).translate(0, -0.33, 0)); // t-shirt
      piece.push(new THREE.BoxGeometry(w, 0.16, 0.006).translate(0, -0.1, 0));
    } else if (kind === 2) {
      for (const s2 of [-1, 1]) piece.push(new THREE.BoxGeometry(w * 0.44, 0.78, 0.006).translate(s2 * w * 0.26, -0.4, 0)); // trousers
      piece.push(new THREE.BoxGeometry(w, 0.14, 0.006).translate(0, -0.07, 0));
    } else piece.push(new THREE.BoxGeometry(w, 0.9 + hash(seed, k + 95) * 0.35, 0.006).translate(0, -0.5, 0)); // sheet
    for (const g of piece) {
      g.rotateX(sway);
      g.translate(cx, 0, 0);
      parts.push(prepC(g, col));
    }
    parts.push(prepC(new THREE.BoxGeometry(0.02, 0.05, 0.02).translate(x + 0.04, -0.01, 0), 0xc9b48a));
    x += w + 0.04 + hash(seed, k + 99) * 0.12;
    k++;
  }
  return merge(parts);
}
/** Pavement A-board (two hinged panels), 0.6 wide, 0.9 tall. */
function aBoardGeo(): THREE.BufferGeometry {
  return merge([
    bx(0.6, 0.92, 0.03, 0, 0.44, 0.12, 0.7, 0, 0.26), bx(0.6, 0.92, 0.03, 0, 0.44, -0.12, 0.7, 0, -0.26),
    bx(0.5, 0.62, 0.035, 0, 0.5, 0.115, 1, 0, 0.26), bx(0.5, 0.62, 0.035, 0, 0.5, -0.115, 1, 0, -0.26),
  ]);
}
/** TV aerial: mast, boom and director elements (a second smaller one lower down). */
function antennaGeo(): THREE.BufferGeometry {
  const parts = [cyl(0.025, 0.025, 3.3, 0, 1.65, 0, 1, 6), bx(0.34, 0.05, 0.34, 0, 0.025, 0, 0.7), bx(1.7, 0.025, 0.025, 0.45, 3.05, 0)];
  for (let k = 0; k < 8; k++) parts.push(bx(0.02, 0.02, 0.56 - k * 0.04, -0.3 + k * 0.21, 3.05, 0));
  parts.push(bx(0.9, 0.02, 0.02, 0.25, 2.35, 0, 1, Math.PI / 2));
  for (let k = 0; k < 5; k++) parts.push(bx(0.34, 0.018, 0.018, 0, 2.35, -0.15 + k * 0.17, 1));
  return merge(parts);
}
/** Wall-mounted alarm sounder (lid with a lens bump). */
function alarmGeo(): THREE.BufferGeometry {
  return merge([bx(0.3, 0.38, 0.08, 0, 0, 0.04), bx(0.26, 0.34, 0.03, 0, 0, 0.095, 1.08), bx(0.12, 0.05, 0.04, 0, 0.12, 0.12, 0.6)]);
}
/** CCTV camera on a wall bracket, looking down along +z. */
function cctvGeo(): THREE.BufferGeometry {
  return merge([bx(0.1, 0.14, 0.03, 0, 0, 0.015, 0.9), bx(0.05, 0.05, 0.22, 0, 0, 0.12, 0.9), bx(0.13, 0.12, 0.32, 0, -0.06, 0.32, 1, 0, 0.35), bx(0.15, 0.02, 0.36, 0, 0.01, 0.33, 0.8, 0, 0.35)]);
}
/** Window box (trough), 1 m long (scale x), sitting on y = 0 and out along +z. */
function troughGeo(): THREE.BufferGeometry {
  return merge([bx(1, 0.18, 0.2, 0, 0.09, 0.12), bx(0.06, 0.06, 0.12, -0.35, -0.06, 0.06, 0.6), bx(0.06, 0.06, 0.12, 0.35, -0.06, 0.06, 0.6)]);
}

// ---------------------------------------------------------------------------
// Materials (all Ultra-only). Ultra bakes the physical sky into scene.environment
// at full strength, so reflections need no boost (envK 1 everywhere: anything more
// turns metal trim and glass into white glare).

type Uniforms = { uNight: { value: number }; uTime: { value: number } };

/**
 * `name` keys the program, so materials that share a patch must share it: plain ones (no patch) are all
 * 'plain' and the weathered ones all 'weather' (their amounts are uniforms), which is one program each
 * instead of one per name.
 */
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
  const key = patch ? name : 'plain';
  m.customProgramCacheKey = () => `bd-${key}`;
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

/**
 * Weathering for the relief (cornices, bands, plinths, quoins, pilasters, shopfront paint, metalwork): nothing on
 * a real street is evenly coloured. World-space blotches, rain streaks, dirt settling on ledges, darker
 * undersides, fine grain up close, and (k.y) rust bleeding through paint on metal. k.x = how dirty.
 */
function weathering(k: [number, number]): (s: THREE.WebGLProgramParametersWithUniforms) => void {
  // Amounts as a uniform: every weathered material shares one program.
  const amount = { value: new THREE.Vector2(k[0], k[1]) };
  return (s) => {
    s.uniforms.uBdWeather = amount;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>' + WORLD_VARYINGS_V).replace('#include <worldpos_vertex>', WORLD_POS_V);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>' + WORLD_VARYINGS_V + BD_NOISE + '\nuniform vec2 uBdWeather;').replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      {
        vec3 wp = vBdW;
        float wh = wp.x + wp.z;
        float fade = 1.0 - smoothstep(25.0, 90.0, length(wp - cameraPosition));
        float blot = bdFbm(vec2(wh, wp.y) * 0.32 + floor(wp.y / 40.0));
        diffuseColor.rgb *= mix(1.0, 0.8 + 0.36 * blot, uBdWeather.x);
        // Rain streaks running down from every ledge.
        float st = bdN(vec2(wh * 3.1, wp.y * 0.18)) * bdN(vec2(wh * 0.7, 3.0));
        diffuseColor.rgb *= 1.0 - uBdWeather.x * 0.28 * smoothstep(0.3, 0.6, st);
        // Dirt settles on top faces; undersides stay in soot.
        diffuseColor.rgb *= mix(1.0, mix(0.78, 0.95, bdN(wp.xz * 2.0)), uBdWeather.x * smoothstep(0.5, 0.9, vBdN.y));
        diffuseColor.rgb *= 1.0 - uBdWeather.x * 0.18 * smoothstep(0.5, 0.9, -vBdN.y);
        // Fine grain and chips up close.
        diffuseColor.rgb *= mix(1.0, 0.9 + 0.2 * bdN(vec2(wh, wp.y) * 9.0), fade);
        // Rust bleeding through.
        float rust = uBdWeather.y * smoothstep(0.62, 0.85, bdFbm(vec2(wh, wp.y) * 1.3 + 7.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.22, 0.1, 0.05), rust * 0.75);
      }`,
    );
  };
}
const BD_NOISE = `
float bdH(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float bdN(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(bdH(i), bdH(i + vec2(1.0, 0.0)), f.x), mix(bdH(i + vec2(0.0, 1.0)), bdH(i + vec2(1.0, 1.0)), f.x), f.y); }
float bdFbm(vec2 p) { return bdN(p) * 0.5 + bdN(p * 2.03 + 11.0) * 0.3 + bdN(p * 4.1 + 5.0) * 0.2; }`;

/**
 * What is behind a shop window (`aShop`, per instance): the room drawn in the glass shader and the window dressing.
 * 0 shelves (corner shop), 1 cafe / diner, 2 boutique, 3 bar (a club off the Strip), 4 office / bank, 5 gun shop,
 * 6 car showroom, 7 an empty unit (whitewashed, "to let"), 8 a club on the Strip (blacked out, a neon sign). The
 * fraction is the unit's own seed (curtain, blind, colours: both windows of a shop agree). The instance colour is
 * the room's light colour.
 */
export const SHOP_GLASS_KIND: Record<string, number> = { store: 0, diner: 1, boutique: 2, club: 3, office: 4, bank: 4, gunstore: 5, dealership: 6, vacant: 7, stripclub: 8 };
const shopGlassCode = (kind: string, seed: number): number => (SHOP_GLASS_KIND[kind] ?? 0) + Math.min(seed, 0.998);

const GLASS_V = '\nvarying vec3 vLP;\nvarying vec3 vLC;\nflat varying vec3 vSc;\nvarying vec3 vON;\nflat varying float vSeed;\nflat varying float vShop;';

/** Shop window: real glass that mirrors the street, with a shop behind it (interior mapping) and its window dressing. */
function shopGlassMaterial(u: Uniforms, lobby = false): THREE.MeshStandardMaterial {
  return standard(lobby ? 'lobbyglass' : 'shopglass', { roughness: 0.12, metalness: 0.0 }, u, 1, (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>' + GLASS_V + (lobby ? '' : '\nattribute float aShop;'))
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
          vShop = ${lobby ? '-1.0' : 'aShop'};
        }`,
      );
    s.fragmentShader = s.fragmentShader
      // After standard()'s uniforms: the functions read uNight.
      .replace('uniform float uEnvK;', 'uniform float uEnvK;' + GLASS_V + GLASS_REFLECT_GLSL + (lobby ? '' : SHELF_GLSL + SHOP_ROOM_GLSL))
      // The glass mirrors the street: the buildings across it, the pavement, the sky over their roofs.
      .replace('radiance *= uEnvK;', 'radiance *= uEnvK;\nradiance = bdStreetReflect(radiance);')
      // Clear float glass: near-black body with the faint green of its edge.
      .replace('#include <color_fragment>', '#include <color_fragment>\nvec3 bdTint = diffuseColor.rgb;\ndiffuseColor.rgb = vec3(0.010, 0.013, 0.012);')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (vON.z > 0.5) {
          vec3 bdE0 = totalEmissiveRadiance;
          vec4 bdDecal = vec4(0.0);
          vec3 bdGlow = vec3(0.0);
          ${lobby ? LOBBY_GLSL : 'totalEmissiveRadiance += bdShopRoom(vLP, normalize(vLP - vLC), floor(vShop), fract(vShop), bdTint, vSc, vSeed, bdDecal, bdGlow);'}
          // Fresnel: seen along the street the glass mostly reflects, so the lit room fades out.
          float bdCos = abs(normalize(vLP - vLC).z);
          float bdT = 1.0 - (0.04 + 0.96 * pow(1.0 - bdCos, 5.0));
          totalEmissiveRadiance = bdE0 + (totalEmissiveRadiance - bdE0) * bdT * mix(0.55, 1.0, smoothstep(0.08, 0.4, bdCos));
          // Paper, vinyl, whitewash and curtains on the inside of the glass (or just behind it): lit from outside, they
          // hide the room; the glass in front still mirrors the street.
          diffuseColor.rgb = mix(diffuseColor.rgb, bdDecal.rgb * 0.9, bdDecal.a);
          totalEmissiveRadiance = bdE0 + (totalEmissiveRadiance - bdE0) * (1.0 - bdDecal.a) + bdGlow;
        }`,
      );
  });
}

/**
 * The street in the glass: a pane mirrors the buildings across the street (their facades and windows, lit at
 * night), the pavement and road below and the sky over the roofline, so the reflection changes across the pane and
 * as you walk past instead of one smear of the sky map. Each pane sits a hair out of true, so the image breaks at
 * the mullions. All in the glass's own frame (z = out of the glass).
 */
const GLASS_REFLECT_GLSL = /* glsl */ `
vec3 bdStreetReflect(vec3 rad) {
  if (vON.z < 0.5) return rad;
  vec3 rdl = normalize(vLP - vLC);
  vec3 rr = vec3(rdl.x, rdl.y, -rdl.z);
  float panes = max(1.0, floor(vSc.x / 1.5 + 0.5));
  float pi = floor((vLP.x / vSc.x + 0.5) * panes);
  rr.xy += (vec2(fract(sin(pi * 12.97 + vSeed * 71.0) * 437.5), fract(sin(pi * 7.31 + vSeed * 33.0) * 917.1)) - 0.5) * 0.03;
  rr.z = max(rr.z, 0.03);
  rr = normalize(rr);
  float yG = -vSc.y * 0.5 - 0.62;
  float dst = 16.0 + 10.0 * fract(vSeed * 5.3);
  float tf = (dst - vLP.z) / rr.z;
  float tg = rr.y < 0.0 ? (yG - vLP.y) / rr.y : 1e9;
  if (tg < tf) {
    // The pavement and road between: dull, a little brighter towards the kerb.
    vec3 gp = vLP + rr * tg;
    return rad * mix(0.36, 0.5, smoothstep(2.0, 8.0, gp.z));
  }
  vec3 hp = vLP + rr * tf;
  float hx = hp.x + vSeed * 40.0;
  float seg = floor(hx / 11.0);
  float hs = fract(sin(seg * 91.7 + vSeed * 13.0) * 4375.5);
  float hy = hp.y - yG;
  float bh = 9.0 + 24.0 * hs;
  float aa = fwidth(hx) + fwidth(hy);
  if (hy > bh + aa) return rad;
  vec2 cl = vec2(fract(hx / 2.9), fract(hy / 3.3));
  float win = step(0.22, cl.x) * step(cl.x, 0.78) * step(0.28, cl.y) * step(cl.y, 0.84) * step(3.5, hy);
  float fine = 1.0 - smoothstep(0.4, 1.2, aa);
  win = mix(0.33 * step(3.5, hy), win, fine);
  float lit = step(0.55, fract(sin(floor(hx / 2.9) * 17.3 + floor(hy / 3.3) * 5.1 + seg) * 1937.1));
  vec3 facade = rad * mix(0.5 + 0.3 * hs, 0.26, win) + vec3(1.0, 0.8, 0.55) * win * lit * uNight * 0.35;
  return mix(facade, rad, smoothstep(bh - aa, bh + aa, hy));
}`;

/** One shelf of stock in a shop window's room: `u` along the shelf (m), `sh` 0..1 up one 0.42 m shelf. */
const SHELF_GLSL = /* glsl */ `
vec3 bdShelf(float u, float sh, float row, float seed, vec3 wall) {
  float rw = 0.065 + 0.07 * fract(sin(row * 3.7 + seed * 13.0) * 437.5);
  float q = u / rw + row * 0.37;
  float r = fract(sin(floor(q) * 12.9898 + row * 78.233 + seed * 91.7) * 43758.5453);
  float ix = fract(q);
  float ht = 0.4 + 0.42 * fract(r * 5.3);
  float pk = step(0.1, sh) * step(sh, 0.1 + ht) * step(r, 0.9) * step(0.07, ix) * step(ix, 0.95);
  vec3 hue = mix(vec3(0.52, 0.48, 0.43), vec3(r, fract(r * 7.13), fract(r * 3.71)), 0.42);
  // Packs are lit from the ceiling: brighter tops, a label band, darker at the sides.
  float sy = (sh - 0.1) / max(ht, 0.01);
  vec3 goods = hue * (0.65 + 0.3 * sy) * (1.0 - 0.25 * smoothstep(0.3, 0.5, abs(ix - 0.51)));
  goods = mix(goods, vec3(0.85, 0.83, 0.78), step(abs(sy - 0.45), 0.12) * step(0.5, fract(r * 9.1)) * 0.7);
  vec3 c = mix(wall * 0.3, goods, pk);
  c = mix(c, vec3(0.8, 0.79, 0.76), 1.0 - step(0.045, sh));
  float fw = fwidth(q);
  return mix(c, mix(wall * 0.3, vec3(0.42, 0.4, 0.36), 0.55), smoothstep(0.25, 0.7, fw));
}`;

/**
 * Behind a shop window (glass frame: x along, y up, z out; the floor 0.62 m under the glass): a room by kind
 * (stocked shelves, a bar with stools and cafe tables, clothes rails and mannequins in the window, desks and
 * screens, a gun wall behind bars, a showroom with a car), lit from a ceiling of downlights, darker in the reveal by
 * the frame; then what hangs on the glass (posters, signwriting, a cafe curtain, a blind, a club's blacked-out vinyl
 * with a neon sign, an empty unit's whitewash and letting bill) into decal (diffuse on the glass) and glow.
 */
const SHOP_ROOM_GLSL = /* glsl */ `
float bdH1(float n) { return fract(sin(n) * 43758.5453); }
float bdBoxT(vec3 ro, vec3 ird, vec3 lo, vec3 hi) {
  vec3 t0 = (lo - ro) * ird;
  vec3 t1 = (hi - ro) * ird;
  vec3 tn = min(t0, t1);
  vec3 tq = max(t0, t1);
  float a = max(max(tn.x, tn.y), tn.z);
  float b = min(min(tq.x, tq.y), tq.z);
  return b > max(a, 0.0) ? a : 1e9;
}
float bdRect(vec2 p, vec2 c, vec2 hs) { vec2 d = abs(p - c) - hs; return step(max(d.x, d.y), 0.0); }
vec3 bdShopRoom(vec3 ro, vec3 rd, float kind, float unit, vec3 tint, vec3 sc, float seed, inout vec4 decal, inout vec3 glow) {
  rd.z = min(rd.z, -0.02);
  vec3 ird = 1.0 / vec3(abs(rd.x) < 1e-4 ? 1e-4 : rd.x, abs(rd.y) < 1e-4 ? 1e-4 : rd.y, rd.z);
  // The unit's own choices (both windows agree); \`seed\` (this pane's) only places things.
  float s2 = fract(unit * 17.0 + 0.13);
  float s3 = fract(unit * 31.0 + 0.41);
  float s4 = fract(unit * 57.0 + 0.77);
  // A club on the Strip is blacked out; a bar has a cafe curtain (a diner sometimes too).
  bool blackout = kind == 8.0;
  if (blackout) kind = 3.0;
  bool barRoom = kind == 1.0 || kind == 3.0;
  float yb = -sc.y * 0.5 - 0.62;
  float yt = sc.y * 0.5 + 0.9;
  float D = kind == 6.0 ? 7.5 : kind == 4.0 ? 5.5 : 4.2;
  float hx = sc.x * 0.5 + (kind == 6.0 ? 2.0 : 0.6);
  float tx = ((rd.x > 0.0 ? hx : -hx) - ro.x) * ird.x;
  float ty = ((rd.y > 0.0 ? yt : yb) - ro.y) * ird.y;
  float tz = (-D - ro.z) * ird.z;
  float t = min(min(tx, ty), tz);
  vec3 h = ro + rd * t;
  vec3 wall = mix(mix(vec3(0.44, 0.41, 0.38), vec3(0.68, 0.64, 0.57), s2), tint * 0.6, 0.3);
  if (barRoom) wall = mix(vec3(0.3, 0.2, 0.13), vec3(0.45, 0.33, 0.22), s2);
  if (kind == 6.0) wall = vec3(0.82, 0.82, 0.8);
  vec3 col;
  float yy = h.y - yb;
  if (t == tz) {
    if (kind == 0.0) {
      float row = floor(yy / 0.42);
      col = mix(wall * 0.8, bdShelf(h.x, fract(yy / 0.42), row, seed, wall), step(0.25, yy) * step(yy, 2.35));
    } else if (barRoom) {
      // Back bar: a mirror strip, bottles on two shelves, a lit board over it.
      float bottles = step(1.2, yy) * step(yy, 1.2 + 0.3 * fract(h.x * 9.7)) * step(0.4, fract(h.x * 6.0));
      float bottles2 = step(1.75, yy) * step(yy, 1.75 + 0.28 * fract(h.x * 7.3)) * step(0.45, fract(h.x * 5.0 + 0.3));
      float mirror = step(1.15, yy) * step(yy, 2.1);
      col = mix(wall * 0.7, vec3(0.22, 0.24, 0.26), mirror);
      col = mix(col, mix(vec3(0.3, 0.5, 0.32), vec3(0.62, 0.36, 0.18), step(0.5, fract(h.x * 2.3))), max(bottles, bottles2));
      float board = step(2.25, yy) * step(yy, 2.8) * step(abs(h.x), sc.x * 0.3 + 0.4);
      col = mix(col, vec3(1.2, 1.1, 0.9) * (0.75 + 0.25 * step(0.5, fract(yy * 9.0))), board * step(kind, 1.5));
    } else if (kind == 2.0) {
      float rail = step(1.0, yy) * step(yy, 1.0 + 0.8 * (0.6 + 0.4 * fract(sin(floor(h.x / 0.12) * 4.1) * 97.3)));
      float garm = step(0.18, fract(h.x / 0.12));
      vec3 cloth = mix(tint, vec3(fract(sin(floor(h.x / 0.12) * 7.7) * 53.1), 0.3, 0.35), 0.5);
      col = mix(wall, cloth * 0.8, rail * garm * step(abs(h.x), sc.x * 0.5));
    } else if (kind == 4.0) {
      // Office / bank hall: a pale wall, a row of framed prints, a door to the back.
      col = wall * 1.1;
      col = mix(col, vec3(0.25, 0.3, 0.34), bdRect(vec2(fract(h.x / 2.6 + s2), yy), vec2(0.5, 1.75), vec2(0.15, 0.25)));
      col = mix(col, vec3(0.35, 0.27, 0.2), bdRect(vec2(h.x, yy), vec2((s4 - 0.5) * sc.x, 1.05), vec2(0.45, 1.05)));
    } else if (kind == 5.0) {
      // Gun wall: pegboard with long guns racked in rows.
      col = vec3(0.55, 0.46, 0.34) * (0.85 + 0.15 * step(0.3, length(fract(vec2(h.x, yy) / 0.05) - 0.5)));
      float gr = fract(yy / 0.36);
      float gx = fract(h.x / 1.25 + floor(yy / 0.36) * 0.37);
      float gun = step(0.9, yy) * step(yy, 2.4) * step(gx, 0.82) * (step(abs(gr - 0.5), 0.035) + step(gx, 0.24) * step(abs(gr - 0.45), 0.09));
      col = mix(col, vec3(0.06, 0.06, 0.07), min(gun, 1.0));
    } else {
      // Showroom: a bright wall with the maker's panel.
      col = mix(wall, tint * 0.35, bdRect(vec2(h.x, yy), vec2(0.0, 2.2), vec2(1.6, 0.4)));
    }
  } else if (t == ty) {
    if (rd.y > 0.0) {
      vec2 c = fract(vec2(h.x / 1.1 + seed, (h.z + 0.4) / 1.3)) - 0.5;
      float spot = 1.0 - smoothstep(0.08, 0.13, length(c));
      vec3 lamp = blackout ? mix(vec3(1.2, 0.25, 0.8), vec3(0.3, 0.4, 1.3), step(0.5, fract(h.x / 2.2))) : vec3(1.4, 1.26, 1.08);
      col = wall * (blackout ? 0.25 : 0.7) + spot * lamp * (1.0 + uNight * 2.5);
    } else {
      vec2 c = floor(vec2(h.x, h.z) / (kind == 6.0 ? 1.0 : 0.6));
      vec3 fa = barRoom ? vec3(0.36, 0.24, 0.15) : kind == 6.0 ? vec3(0.78, 0.78, 0.76) : vec3(0.62, 0.6, 0.57);
      col = mix(fa, fa * 0.75, mod(c.x + c.y, 2.0) * (barRoom ? 0.3 : 1.0));
      if (barRoom) col *= 0.85 + 0.15 * step(0.5, fract(h.x / 0.18));
    }
  } else {
    float sr = floor(yy / 0.42);
    col = wall * 0.6 * (0.85 + 0.15 * step(0.5, fract(h.z * 0.8)));
    col = mix(col, bdShelf(h.z, fract(yy / 0.42), sr + 7.0, seed + 0.31, wall) * 0.75, step(0.25, yy) * step(yy, 2.2) * step(kind, 0.5));
  }

  // Things standing in the room, nearest wins.
  float to;
  vec3 ho;
  if (kind == 0.0 || kind == 2.0 || kind == 5.0) {
    // The counter, with the till.
    to = (-1.6 - ro.z) * ird.z;
    ho = ro + rd * to;
    float cx = (seed - 0.5) * sc.x * 0.6;
    if (to < t && ho.y - yb < 1.0 && abs(ho.x + cx) < sc.x * 0.3 + 0.4) {
      t = to; h = ho;
      float top = smoothstep(0.9, 0.95, ho.y - yb);
      col = mix(vec3(0.32, 0.24, 0.18) * (0.8 + 0.2 * step(0.5, fract(ho.x * 1.7))), vec3(0.85), top);
      if (kind == 5.0) col = mix(col, vec3(0.55, 0.6, 0.62), step(0.55, ho.y - yb) * (1.0 - top));
    }
  }
  if (barRoom) {
    // The bar across the room, stools in front of it.
    to = (-2.5 - ro.z) * ird.z;
    ho = ro + rd * to;
    if (to < t && ho.y - yb < 1.1 && abs(ho.x) < sc.x * 0.5) {
      t = to; h = ho;
      col = mix(vec3(0.24, 0.15, 0.09), vec3(0.5, 0.36, 0.2), smoothstep(1.0, 1.06, ho.y - yb));
    }
    to = (-2.0 - ro.z) * ird.z;
    ho = ro + rd * to;
    float sx = fract(ho.x / 0.8) - 0.5;
    if (to < t && ((ho.y - yb < 0.75 && abs(sx) < 0.025) || (abs(ho.y - yb - 0.75) < 0.04 && abs(sx) < 0.19))) {
      t = to; h = ho; col = vec3(0.1, 0.09, 0.08);
    }
    if (kind == 1.0) {
      // Cafe tables by the window, chairs behind them.
      to = (-0.95 - ro.z) * ird.z;
      ho = ro + rd * to;
      float tq = fract(ho.x / 1.7 + s2) - 0.5;
      float ty2 = ho.y - yb;
      if (to < t && ((abs(ty2 - 0.74) < 0.025 && abs(tq) < 0.36) || (ty2 < 0.74 && abs(tq) < 0.03))) {
        t = to; h = ho; col = mix(vec3(0.85, 0.83, 0.8), vec3(0.2, 0.2, 0.2), step(ty2, 0.72));
      }
      to = (-1.3 - ro.z) * ird.z;
      ho = ro + rd * to;
      tq = fract(ho.x / 1.7 + s2 + 0.27) - 0.5;
      ty2 = ho.y - yb;
      if (to < t && ty2 < 0.95 && abs(tq) < 0.2 && (ty2 > 0.45 || abs(abs(tq) - 0.18) < 0.02)) {
        t = to; h = ho; col = vec3(0.3, 0.2, 0.12);
      }
    }
  }
  if (kind == 4.0) {
    // Two rows of desks with screens on them.
    for (int r = 0; r < 2; r++) {
      float zd = r == 0 ? -1.9 : -3.7;
      to = (zd - ro.z) * ird.z;
      ho = ro + rd * to;
      float dq = fract(ho.x / 2.6 + s2 + float(r) * 0.4);
      float dy = ho.y - yb;
      if (to < t && dq < 0.78 && dy < 0.76) {
        t = to; h = ho; col = mix(vec3(0.3, 0.31, 0.32), vec3(0.78, 0.76, 0.72), step(0.72, dy));
      }
      to = (zd - 0.25 - ro.z) * ird.z;
      ho = ro + rd * to;
      dq = fract(ho.x / 1.3 + s2 * 2.0 + float(r) * 0.8);
      dy = ho.y - yb;
      if (to < t && dq > 0.3 && dq < 0.72 && dy > 0.8 && dy < 1.22) {
        t = to; h = ho;
        col = mix(vec3(0.04), vec3(0.35, 0.5, 0.62) * (1.0 + uNight), step(0.33, dq) * step(dq, 0.69) * step(0.84, dy) * step(dy, 1.18));
      }
    }
  }
  if (kind == 6.0) {
    // A car on the showroom floor.
    float cx = (seed - 0.5) * sc.x * 0.4;
    float tb = bdBoxT(ro, ird, vec3(cx - 2.25, yb + 0.25, -4.8), vec3(cx + 2.25, yb + 1.02, -3.0));
    float tcb = bdBoxT(ro, ird, vec3(cx - 1.2, yb + 1.02, -4.6), vec3(cx + 0.95, yb + 1.45, -3.2));
    vec3 paintC = s3 < 0.25 ? vec3(0.55, 0.05, 0.04) : s3 < 0.5 ? vec3(0.7, 0.72, 0.74) : s3 < 0.75 ? vec3(0.05, 0.06, 0.07) : vec3(0.08, 0.18, 0.45);
    if (tcb < t && tcb < tb) {
      t = tcb; h = ro + rd * tcb; col = mix(vec3(0.05, 0.06, 0.07), paintC, step(h.y - yb, 1.07));
    } else if (tb < t) {
      t = tb; h = ro + rd * tb;
      float wy = h.y - yb;
      float wheel = step(wy, 0.62) * (step(abs(h.x - cx - 1.45), 0.36) + step(abs(h.x - cx + 1.45), 0.36));
      col = paintC * (0.7 + 0.5 * smoothstep(0.85, 1.0, wy));
      col = mix(col, vec3(0.03), min(wheel, 1.0));
    } else if (t == ty && rd.y < 0.0 && abs(h.x - cx) < 2.4 && h.z < -2.9 && h.z > -4.9) {
      col *= 0.45;
    }
  }
  if (kind == 2.0) {
    // Mannequins on the window bed.
    to = (-0.55 - ro.z) * ird.z;
    ho = ro + rd * to;
    float mi = floor((ho.x + s2 * 3.0) / 1.6);
    float m = fract((ho.x + s2 * 3.0) / 1.6) * 1.6 - 0.8;
    float my = ho.y - yb;
    float on = step(bdH1(mi * 7.1 + seed * 9.0), 0.75);
    float body = bdRect(vec2(m, my), vec2(0.0, 1.8), vec2(0.17, 0.27)) + bdRect(vec2(abs(m), my), vec2(0.075, 1.1), vec2(0.05, 0.48))
      + step(length(vec2(m, my - 2.27) * vec2(1.0, 0.85)), 0.11) + bdRect(vec2(abs(m), my), vec2(0.21, 1.72), vec2(0.035, 0.28));
    if (to < t && on * min(body, 1.0) > 0.5) {
      t = to; h = ho;
      vec3 cloth = vec3(bdH1(mi * 3.3 + seed), bdH1(mi * 5.7 + seed), bdH1(mi * 9.1 + seed)) * 0.6 + 0.1;
      col = (my > 2.15 || (my < 0.7)) ? vec3(0.85, 0.84, 0.82) : cloth;
    }
  }
  if (kind == 0.0) {
    // A window display: stacked stock on the window bed.
    to = (-0.45 - ro.z) * ird.z;
    ho = ro + rd * to;
    float ci = floor(ho.x / 0.3);
    float cq = fract(ho.x / 0.3);
    float r = bdH1(ci * 12.9 + seed * 77.0);
    float sy = ho.y - yb - 0.62;
    if (to < t && sy > 0.0 && sy < 0.12 + 0.5 * r && cq > 0.06 && cq < 0.94 && r < 0.7) {
      t = to; h = ho;
      col = vec3(r, fract(r * 7.13), fract(r * 3.71)) * 0.55 + 0.2;
      col *= 0.75 + 0.25 * smoothstep(0.0, 0.3, sy);
    }
  }
  if (kind == 5.0 && s3 < 0.6) {
    // Security bars just behind the glass.
    to = (-0.09 - ro.z) * ird.z;
    ho = ro + rd * to;
    float bq = fract(ho.x / 0.13);
    if (bq < 0.12 * (1.0 + smoothstep(0.3, 1.0, fwidth(ho.x / 0.13)))) { t = to; h = ho; col = vec3(0.07, 0.07, 0.08); }
  }

  // Light: downlights from the ceiling, falling off into the room and in the reveal by the frame.
  col *= exp(-t * 0.12) * (0.62 + 0.38 * smoothstep(yb, yt, h.y));
  col *= 0.78 + 0.4 * smoothstep(0.35, 0.0, abs(fract(h.x / 1.1 + seed) - 0.5));
  float panes = max(1.0, floor(sc.x / 1.5 + 0.5));
  float pw = sc.x / panes;
  float ex = abs(fract((ro.x + sc.x * 0.5) / pw + 0.5) - 0.5) * pw;
  float ey = min(ro.y + sc.y * 0.5, sc.y * 0.5 - ro.y);
  col *= 0.62 + 0.38 * smoothstep(0.0, 0.3, min(ex, ey));
  vec3 lightC = mix(vec3(1.0), tint, 0.5);
  if (blackout) lightC = vec3(1.0, 0.55, 0.85);
  vec3 room = col * lightC * mix(0.2, 0.55, uNight) * vec3(0.9, 1.0, 0.95);

  // ---- On the glass.
  vec2 g = ro.xy;
  float gx0 = -sc.x * 0.5;
  float gyTop = sc.y * 0.5;
  float gyBot = -sc.y * 0.5;
  if (kind == 7.0) {
    // Empty unit: whitewashed from inside in swirling brush strokes (thinner in places, missing the corners by the
    // frame), a letting bill in the middle.
    float sw = sin(length(g - vec2(0.3, -0.4)) * 11.0 + sin(g.x * 2.3) * 1.7 + sin(g.y * 3.1 + g.x) * 0.8) * 0.5 + 0.5;
    float hair = 0.5 + 0.5 * sin(g.x * 37.0 + g.y * 23.0 + sw * 4.0);
    hair = mix(hair, 0.5, smoothstep(0.3, 0.9, fwidth(g.x * 6.0)));
    float edge = min(sc.x * 0.5 - abs(g.x), sc.y * 0.5 - abs(g.y));
    float cover = (0.66 + 0.24 * sw + 0.08 * hair) * smoothstep(0.0, 0.18, edge);
    decal = vec4(vec3(0.74, 0.73, 0.68) * (0.86 + 0.1 * sw + 0.04 * hair), cover);
    vec2 pc = vec2((s2 - 0.5) * max(sc.x - 1.2, 0.0) * 0.6, 0.15);
    if (bdRect(g, pc, vec2(0.33, 0.24)) > 0.5) {
      vec2 q = g - pc;
      float band = step(0.13, q.y);
      float text = step(abs(fract(q.y / 0.07) - 0.5), 0.18) * step(abs(q.x), 0.25) * step(q.y, 0.07) * step(-0.18, q.y);
      decal = vec4(mix(mix(vec3(0.92, 0.91, 0.88), vec3(0.75, 0.1, 0.08), band), vec3(0.12), text * 0.8), 1.0);
      decal.rgb = mix(decal.rgb, vec3(0.92), step(abs(q.y - 0.18), 0.025) * step(abs(q.x), 0.2) * step(0.4, fract(q.x * 14.0)) * band);
    }
    return room * 0.15;
  }
  if (blackout) {
    // Blacked-out vinyl to above head height, a gold rule round it, a neon sign in the window.
    float vy = gyTop - 0.45;
    float vin = step(g.y, vy);
    float rule = vin * (1.0 - step(0.04, abs(g.y - (vy - 0.1)))) * step(abs(g.x), sc.x * 0.5 - 0.15);
    rule = max(rule, vin * step(abs(abs(g.x) - (sc.x * 0.5 - 0.15)), 0.012) * step(gyBot + 0.15, g.y) * step(g.y, vy - 0.1));
    decal = vec4(mix(vec3(0.03, 0.028, 0.035), vec3(0.6, 0.48, 0.2), rule), vin);
    // A cocktail glass in pink neon tube.
    vec2 nc = g - vec2((s2 - 0.5) * max(sc.x - 1.4, 0.0) * 0.7, gyBot + sc.y * 0.55);
    float tube = 0.018;
    float vee = step(0.0, nc.y) * step(nc.y, 0.32) * step(abs(abs(nc.x) - nc.y * 0.8), tube * 1.4);
    float rim = step(abs(nc.y - 0.32), tube) * step(abs(nc.x), 0.26);
    float stem = step(abs(nc.x), tube) * step(-0.28, nc.y) * step(nc.y, 0.0);
    float foot = step(abs(nc.y + 0.28), tube) * step(abs(nc.x), 0.14);
    float neon = min(vee + rim + stem + foot, 1.0);
    float halo = exp(-length(nc - vec2(0.0, 0.05)) * 5.0);
    glow = vec3(1.0, 0.22, 0.62) * (neon * (0.9 + 2.2 * uNight) + halo * (0.05 + 0.25 * uNight));
    return room;
  }
  bool curtain = kind == 3.0 || (kind == 1.0 && s3 < 0.4);
  if (curtain) {
    // A cafe curtain on a brass rod across the lower panes.
    float rod = gyBot + 0.8;
    float pleat = 0.82 + 0.18 * sin(g.x * 40.0);
    pleat = mix(pleat, 0.9, smoothstep(0.3, 1.0, fwidth(g.x * 40.0 / 6.283)));
    vec3 cloth = s4 < 0.65 ? vec3(0.84, 0.8, 0.68) : s4 < 0.85 ? vec3(0.22, 0.32, 0.2) : vec3(0.5, 0.2, 0.1);
    float cov = step(g.y, rod) * step(gyBot + 0.02, g.y);
    decal = vec4(cloth * pleat, cov * 0.92);
    float brass = step(abs(g.y - rod), 0.012);
    decal = mix(decal, vec4(0.62, 0.48, 0.22, 1.0), brass);
    // The light inside comes through the cloth a little at night.
    glow = cloth * cov * uNight * 0.06 * lightC;
  }
  if (kind == 4.0 || (kind <= 2.0 && s4 > 0.72 && !curtain)) {
    // A roller blind part way down from the head.
    float drop = sc.y * (0.12 + 0.3 * s2);
    vec3 fab = s3 < 0.33 ? vec3(0.78, 0.75, 0.68) : s3 < 0.66 ? vec3(0.5, 0.52, 0.53) : vec3(0.22, 0.3, 0.26);
    float bl = step(gyTop - drop, g.y);
    float bar = step(abs(g.y - (gyTop - drop)), 0.015);
    decal = mix(decal, vec4(mix(fab * (0.92 + 0.08 * step(0.5, fract(g.y / 0.4))), vec3(0.3), bar), 0.95), max(bl, bar));
    glow += fab * bl * uNight * 0.05;
  }
  if (kind == 4.0) {
    // Frosted band at eye level with a dotted edge (manifestation).
    float fy = g.y - (gyBot - 0.62);
    float band = step(1.05, fy) * step(fy, 1.45);
    float dots = step(length(fract(vec2(g.x, fy) / 0.06) - 0.5), 0.3) * (step(abs(fy - 1.0), 0.03) + step(abs(fy - 1.5), 0.03));
    decal = mix(decal, vec4(0.85, 0.87, 0.86, 0.55), max(band, min(dots, 1.0) * 0.8));
  }
  if (kind == 0.0 || kind == 5.0) {
    // Offer posters stuck to the glass.
    for (int k = 0; k < 2; k++) {
      float fk = float(k);
      float ph = bdH1(seed * 31.0 + fk * 7.0);
      vec2 pc = vec2(gx0 + 0.5 + ph * max(sc.x - 1.0, 0.0), gyTop - 0.75 - 0.5 * bdH1(seed * 13.0 + fk));
      if (bdRect(g, pc, vec2(0.28, 0.38)) > 0.5 && bdH1(seed * 5.0 + fk * 3.0) < 0.8) {
        vec2 q = g - pc;
        vec3 pcol = ph < 0.33 ? vec3(0.8, 0.12, 0.08) : ph < 0.66 ? vec3(0.95, 0.78, 0.12) : vec3(0.1, 0.3, 0.6);
        float big = step(0.05, q.y) * step(q.y, 0.26) * step(abs(q.x), 0.22);
        float lines = step(abs(fract(q.y / 0.06) - 0.5), 0.2) * step(q.y, -0.05) * step(-0.3, q.y) * step(abs(q.x), 0.2);
        decal = vec4(mix(mix(pcol, vec3(0.95), big * 0.85), vec3(0.1), lines * 0.6), 1.0);
      }
    }
  }
  if (kind == 0.0 || kind == 1.0 || kind == 2.0) {
    // Signwriting across the top of the glass: the name in gold or white letters, a line of smaller ones under it.
    vec2 q = g - vec2((s4 - 0.5) * max(sc.x - 2.4, 0.0) * 0.5, gyTop - 0.3);
    float w = min(sc.x * 0.4, 1.8);
    float ch = floor(q.x / 0.13);
    float letters = step(abs(q.y), 0.08) * step(abs(q.x), w * 0.5) * step(0.22, fract(q.x / 0.13)) * step(fract(q.x / 0.13), 0.8)
      * step(0.12, bdH1(ch * 3.1 + seed)) * (step(abs(q.y), 0.02) + step(0.06, abs(q.y)) + step(0.5, bdH1(ch * 9.7 + seed)));
    float small = step(abs(q.y + 0.17), 0.025) * step(abs(q.x), w * 0.35) * step(0.35, fract(q.x / 0.06));
    float aaf = 1.0 - smoothstep(0.3, 0.9, fwidth(q.x / 0.13));
    vec3 ink = s2 < 0.5 ? vec3(0.78, 0.6, 0.25) : vec3(0.92, 0.92, 0.9);
    decal = mix(decal, vec4(ink, 1.0), min(min(letters, 1.0) + small, 1.0) * aaf * step(s3, 0.8));
  }
  return room;
}`;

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

/**
 * Curtain wall for tower crowns: mullion grid, spandrels, lit offices at night. Everything is box-filtered
 * by the pixel footprint: from far off a crown is a fine scatter of lit offices averaging to the glow of
 * the facade below it (each office 3.1 m, the facade's bay; a floor busy, half lit or dark), never the
 * old 6.2 m blocks at full brightness that clumped into white patches under TAA and bloom.
 */
function curtainMaterial(u: Uniforms): THREE.MeshStandardMaterial {
  return standard('curtain', { roughness: 0.2, metalness: 0.6 }, u, 1, (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>' + WORLD_VARYINGS_V).replace('#include <worldpos_vertex>', WORLD_POS_V);
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>${WORLD_VARYINGS_V}
        // Periodic pulse: the share of [x - w/2, x + w/2] inside [a, b] of each unit cell.
        float cwInt(float x, float a, float b) { return floor(x) * (b - a) + clamp(fract(x), a, b) - a; }
        float cwPulse(float x, float a, float b, float w) { return (cwInt(x + 0.5 * w, a, b) - cwInt(x - 0.5 * w, a, b)) / w; }
        float cwH(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (abs(vBdN.y) < 0.5) {
          float uu = abs(vBdN.x) > 0.5 ? vBdW.z : vBdW.x;
          vec2 cell = vec2(uu / 1.55, vBdW.y / 3.4);
          vec2 fw = clamp(fwidth(cell), vec2(1e-4), vec2(8.0));
          float gx = cwPulse(cell.x, 0.04, 0.96, fw.x);
          float gy = cwPulse(cell.y, 0.22, 1.0, fw.y);
          float glass = gx * gy;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.57, 0.6), 1.0 - gx);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.6, (1.0 - gy) * gx);
          roughnessFactor = mix(0.45, 0.15, glass);
          // Offices: two bays each; a floor's occupancy by 23 m zone (busy, half, a few, dark).
          float fl = floor(cell.y);
          float of = floor(uu / 3.1);
          float zh = cwH(vec2(fl * 1.7, floor(uu / 23.0)) + 3.1);
          float pLit = (zh < 0.22 ? 0.04 : zh < 0.55 ? 0.3 : zh < 0.82 ? 0.55 : 0.85) * mix(0.7, 1.0, uNight);
          float hh = cwH(vec2(of, fl));
          float on = step(hh, pLit) * (0.55 + 0.9 * cwH(vec2(of * 3.7, fl + 11.0)));
          vec3 tone = mix(vec3(1.0, 0.82, 0.58), vec3(0.78, 0.9, 1.0), step(0.6, cwH(vec2(of, fl * 5.3))));
          // Averages: across a floor once the offices are under ~2 px, then over the floors too.
          vec3 toneAvg = vec3(0.91, 0.85, 0.75);
          vec3 cellL = mix(tone * on, toneAvg * pLit, smoothstep(0.25, 0.7, fw.x * 1.55 / 3.1));
          vec3 lvl = mix(cellL, toneAvg * 0.44 * mix(0.7, 1.0, uNight), smoothstep(0.35, 0.9, fw.y));
          totalEmissiveRadiance += glass * lvl * uNight * 0.24;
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

/** Fascia lettering from the sign atlas over the instance colour (the board); some letters lit at night. */
function signMaterial(u: Uniforms, tex: THREE.Texture | null): THREE.MeshStandardMaterial {
  return standard('sign', { roughness: 0.55 }, u, 1, (s) => {
    s.uniforms.uAtlas = { value: tex };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aCell;\nvarying vec2 vSignUv;\nflat varying float vCell;')
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        {
          vec2 sgSc = vec2(1.0);
          #ifdef USE_INSTANCING
            sgSc = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
          #endif
          float sgTh = min(sgSc.y * 0.9, sgSc.x * 0.94 / ${SIGN_ASPECT.toFixed(4)});
          vSignUv = vec2((uv.x - 0.5) * sgSc.x / (sgTh * ${SIGN_ASPECT.toFixed(4)}) + 0.5, (uv.y - 0.5) * sgSc.y / sgTh + 0.5);
          vCell = aCell;
        }`,
      );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uAtlas;\nvarying vec2 vSignUv;\nflat varying float vCell;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float sgA = 0.0;
        vec3 sgBg = diffuseColor.rgb;
        {
          vec2 sgCell = vec2(mod(vCell, ${SIGN_COLS}.0), ${SIGN_ROWS}.0 - 1.0 - floor(vCell / ${SIGN_COLS}.0));
          vec2 sgUv = (sgCell + clamp(vSignUv, vec2(0.002, 0.015), vec2(0.998, 0.985))) / vec2(${SIGN_COLS}.0, ${SIGN_ROWS}.0);
          float sgIn = step(0.0, vSignUv.x) * step(vSignUv.x, 1.0) * step(0.0, vSignUv.y) * step(vSignUv.y, 1.0);
          sgA = texture(uAtlas, sgUv).a * sgIn;
        }
        float sgL = dot(sgBg, vec3(0.3, 0.59, 0.11));
        float sgH = fract(vCell * 0.618);
        vec3 sgInk = sgL > 0.22 ? (sgH < 0.6 ? vec3(0.02) : vec3(0.3, 0.03, 0.02)) : (sgH < 0.4 ? vec3(0.85, 0.82, 0.72) : sgH < 0.75 ? vec3(0.72, 0.5, 0.16) : vec3(0.9));
        diffuseColor.rgb = mix(sgBg, sgInk, sgA * 0.95);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * uNight * 0.3 + (fract(vCell * 0.37) < 0.3 ? sgInk * sgA * uNight * 1.4 : vec3(0.0));`,
      );
  });
}

/** Rooftop billboard poster: a cell of the ad atlas, floodlit at night. */
function adMaterial(u: Uniforms, tex: THREE.Texture | null): THREE.MeshStandardMaterial {
  return standard('ad', { roughness: 0.7, map: tex ?? undefined }, u, 1, (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aCell;')
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        #ifdef USE_MAP
          vMapUv = (vec2(mod(aCell, ${AD_COLS}.0), ${AD_ROWS}.0 - 1.0 - floor(aCell / ${AD_COLS}.0)) + clamp(uv, 0.003, 0.997)) / vec2(${AD_COLS}.0, ${AD_ROWS}.0);
        #endif`,
      );
    s.fragmentShader = s.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      totalEmissiveRadiance += diffuseColor.rgb * uNight * 0.55;`,
    );
  });
}

/** Roller shutter pulled down over a shop window after dark (discarded by day), tagged and grimy. */
function shutterMaterial(u: Uniforms): THREE.MeshStandardMaterial {
  return standard('shutter', { roughness: 0.6, metalness: 0.35 }, u, 1, (s) => {
    const V = '\nvarying vec2 vSh;\nflat varying float vShS;';
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>' + V).replace(
      '#include <worldpos_vertex>',
      `#include <worldpos_vertex>
      {
        mat4 shM = modelMatrix;
        #ifdef USE_INSTANCING
          shM = modelMatrix * instanceMatrix;
        #endif
        vSh = position.xy * vec2(length(shM[0].xyz), length(shM[1].xyz));
        vShS = fract(sin(dot(shM[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
      }`,
    );
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>' + V).replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      if (uNight < 0.35 + 0.5 * vShS) discard;
      {
        float rib = fract(vSh.y / 0.085);
        diffuseColor.rgb *= 0.72 + 0.4 * smoothstep(0.0, 0.45, rib) * smoothstep(1.0, 0.55, rib);
        // Tags and a throw-up sprayed across the slats; grime splashed up from the pavement.
        vec2 q = vSh + vec2(vShS * 7.0, 0.0);
        float y1 = 0.15 + 0.3 * sin(q.x * 3.1 + vShS * 20.0) * sin(q.x * 1.27 + vShS * 5.0) + 0.12 * sin(q.x * 9.0 + vShS * 3.0);
        float tag = (1.0 - smoothstep(0.035, 0.06, abs(vSh.y - y1))) * step(fract(q.x / 2.2), 0.7);
        float blob = 1.0 - smoothstep(0.0, 0.04, length(max(abs(vec2(fract(q.x / 0.9) - 0.5, (vSh.y + 0.35) * 0.9)) - vec2(0.28, 0.32), 0.0)) - 0.12);
        float bon = step(0.45, vShS) * step(vSh.y, 0.2);
        vec3 tagC = vShS < 0.3 ? vec3(0.02) : vShS < 0.6 ? vec3(0.55, 0.08, 0.3) : vec3(0.05, 0.12, 0.4);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.7, 0.72, 0.74), blob * bon * 0.9);
        diffuseColor.rgb = mix(diffuseColor.rgb, tagC, tag * 0.9);
        diffuseColor.rgb *= 1.0 - 0.35 * smoothstep(-0.6, -1.2, vSh.y);
      }`,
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
const WIDE = 900;
const MID = 330;
const NEAR = 140;
/**
 * Chunk size by range: pieces drawn out to the fog are in view from many chunks at once (one draw
 * each), so those batches get bigger chunks; the near ones keep small chunks for the distance cull.
 */
export const cellFor = (range: number): number => (range >= FAR ? CELL * 4 : range >= WIDE ? CELL * 2 : CELL);

class Batch {
  private data: number[] = [];
  /** Optional extra per-instance float (sign / poster cell). */
  private ex: number[] = [];
  exName = '';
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
  add(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, ry = 0, rx = 0, ex = 0): void {
    this.data.push(x, y, z, sx, sy, sz, color, ry, rx);
    this.ex.push(ex);
  }
  get count(): number {
    return this.data.length / 9;
  }
  build(out: THREE.Group, chunks: Chunk[]): void {
    const buckets = new Map<string, number[]>();
    const cell = cellFor(this.range);
    for (let i = 0; i < this.count; i++) {
      const key = `${Math.floor(this.data[i * 9] / cell)},${Math.floor(this.data[i * 9 + 2] / cell)}`;
      let l = buckets.get(key);
      if (!l) buckets.set(key, (l = []));
      l.push(i);
    }
    for (const [key, idx] of buckets) {
      let geo = this.geo;
      if (this.exName) {
        geo = this.geo.clone();
        geo.setAttribute(this.exName, new THREE.InstancedBufferAttribute(Float32Array.from(idx.map((i) => this.ex[i])), 1));
      }
      const mesh = new THREE.InstancedMesh(geo, this.mat, idx.length);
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
      const [cx, cz] = key.split(',').map((v) => (Number(v) + 0.5) * cell);
      chunks.push({ mesh, x: cx, z: cz, range: this.range, half: cell / 2 });
    }
  }
}

interface Chunk {
  mesh: THREE.Object3D;
  x: number;
  z: number;
  range: number;
  /** Half the chunk's size. */
  half: number;
}

// ---------------------------------------------------------------------------
// Building faces.

/**
 * A warehouse's loading bay on its street face (where landmarks.ts' Low box sits): `u` along the face from the
 * street door, `w` the opening's width (height `ROLLER_H`).
 */
function loadingBay(b: Building, street: Face): { u: number; w: number } {
  const h = b.door.facing;
  // right(h) = (-cos h, sin h): a quarter of the facade to the door's right.
  const ru = -Math.cos(h) * street.tx + Math.sin(h) * street.tz;
  return { u: ru * street.w * 0.25, w: Math.min(5, street.w * 0.35) };
}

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
  store: 0xfff0d8, diner: 0xffc489, boutique: 0xffe2c4, club: 0xffc08a, gunstore: 0xffcf98, bank: 0xfff0cc,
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
  const stoneMat = standard('weather', { roughness: 0.86, vertexColors: true }, u, 1, weathering([1, 0]));
  const paintMat = standard('weather', { roughness: 0.42, vertexColors: true }, u, 1, weathering([0.6, 0]));
  const metalMat = standard('weather', { roughness: 0.42, metalness: 0.65, vertexColors: true }, u, 1, weathering([0.5, 0.1]));
  const ironMat = standard('weather', { roughness: 0.55, metalness: 0.5, vertexColors: true }, u, 1, weathering([0.4, 0.5]));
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
  glass.exName = 'aShop';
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
  const roller = B(rollerGeo(), metalMat, true, MID);
  const rollerRust = B(rollerGeo(), ironMat, true, MID);
  const bollard = B(bollardGeo(), paintMat, false, NEAR);
  const awnStriped = B(awningGeo(), awnS, true, MID);
  const awnPlain = B(awningGeo(), awnP, true, MID);
  const curtain = B(BOXG, curtainMat, true, FAR);
  const spire = B(CONEG, metalMat, true, FAR);
  const mast = B(CYLG, metalMat, false, FAR);
  const beacon = B(SPH, blinkMat, false, FAR);
  // Lived-in detail (small: near range only).
  const foliageMat = standard('foliage', { roughness: 0.82, vertexColors: true }, u, 1);
  const clothMat = standard('cloth', { roughness: 0.9, vertexColors: true }, u, 1);
  const plasticMat = standard('plastic', { roughness: 0.5, vertexColors: true }, u, 1);
  const chair = B(chairGeo(), plasticMat, false, NEAR);
  const table = B(tableGeo(), ironMat, false, NEAR);
  const pot = B(potGeo(), stoneMat, false, NEAR);
  const foliage = [0, 1, 2].map((k) => B(foliageGeo(k * 7 + 3), foliageMat, false, NEAR));
  const flowers = B(prep(new THREE.IcosahedronGeometry(1, 0), 1), plasticMat, false, NEAR);
  const bike = B(bikeGeo(), ironMat, false, NEAR);
  const parasolOpen = B(parasolGeo(true), awnP, true, NEAR);
  const parasolShut = B(parasolGeo(false), awnP, false, NEAR);
  const crate = B(crateGeo(), plasticMat, false, NEAR);
  const laundry = [0, 1, 2, 3, 4].map((k) => B(laundryGeo(k * 13 + 5), clothMat, false, NEAR));
  const trough = B(troughGeo(), paintMat, false, NEAR);
  const aBoard = B(aBoardGeo(), paintMat, false, NEAR);
  const antenna = B(antennaGeo(), metalMat, false, MID);
  const alarm = B(alarmGeo(), plasticMat, false, NEAR);
  const cctv = B(cctvGeo(), plasticMat, false, NEAR);
  const wallDish = B(dishGeo(), metalMat, false, NEAR);
  const solar = B(BOXG, darkGlass, false, MID);
  const shutter = B(BOXG, shutterMaterial(u), false, MID);
  const signB = B(prep(new THREE.PlaneGeometry(1, 1), 1), signMaterial(u, signAtlas()), false, MID);
  signB.exName = 'aCell';
  const adB = B(prep(new THREE.PlaneGeometry(1, 1), 1), adMaterial(u, adAtlas()), false, WIDE);
  adB.exName = 'aCell';
  const blinkSmall = B(SPH, blinkMat, false, NEAR);

  // Fire escapes: keep balconies, AC units and pipes clear of them.
  const escapes = new Map<number, { x: number; z: number }[]>();
  for (const e of fireEscapes(city)) {
    let l = escapes.get(e.building);
    if (!l) escapes.set(e.building, (l = []));
    l.push({ x: e.x, z: e.z });
  }

  const faces = city.buildings.map(facesOf);
  /** Relief standing well off a wall that the camera keeps clear of (renderer: cameraClear withCameraExtras). */
  const camRelief: CamSolid[] = [];
  const reliefBox = (f: Face, u0: number, u1: number, o: number, y0: number, y1: number): void => {
    const xs = [f.cx + f.tx * u0, f.cx + f.tx * u1, f.cx + f.tx * u0 + f.nx * o, f.cx + f.tx * u1 + f.nx * o];
    const zs = [f.cz + f.tz * u0, f.cz + f.tz * u1, f.cz + f.tz * u0 + f.nz * o, f.cz + f.tz * u1 + f.nz * o];
    camRelief.push({ box: { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) }, minY: y0, maxY: y1, kind: 'relief', collide: true });
  };
  /** What stands on each flat roof: the simulation's layout (roofProps.ts), so it is all solid. */
  const roofs = roofLayouts(city);
  /** Buildings with a shop sign hanging 0.35 m off the wall over the door. */
  // (The Strip's club has its own big sign: stripClubView.ts.)
  const signed = new Set([...city.locations.map((l) => l.building), ...(city.club ? [city.buildings[city.club.building]] : [])]);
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
    const dist = b.district;
    const grit = dist === 'palmcrest' ? 0 : dist === 'downtown' || dist === 'heights' || dist === 'canals' ? 1 : dist === 'harbor' || dist === 'coral' ? 3 : 2;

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
    /** A warehouse's loading bay on the street face (not where a shopfront has taken the ground floor). */
    const bay = style === 'warehouse' && !isShop ? loadingBay(b, street) : null;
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
      let segsU: [number, number][] = f.street ? [[-f.w / 2, -1.12], [1.12, f.w / 2]] : [[-f.w / 2, f.w / 2]];
      if (f.street && bay) {
        // Round the loading door too.
        const a = bay.u - bay.w / 2 - 0.2;
        const c = bay.u + bay.w / 2 + 0.2;
        segsU = segsU.flatMap(([u0, u1]): [number, number][] => [[u0, Math.min(u1, a)], [Math.max(u0, c), u1]]).filter(([u0, u1]) => u1 > u0);
      }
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
    /** Bays (face:index) that carry a balcony: window clutter keeps off them. */
    const balconyBays = new Set<string>();
    const faceIdx = (ff: Face): number => (ff.alongX ? (ff.nz > 0 ? 3 : 2) : ff.nx > 0 ? 1 : 0);
    const bayOf = (ff: Face, uu: number): number => Math.round(((ff.alongX ? ff.cx : ff.cz) + uu * ff.tSign) / BAY - 0.5);
    /**
     * What people keep on a balcony: chairs and a table, a row of pots, a bike against the wall, a parasol, boxes,
     * a clothes airer... (uc: centre along the face, yTop: the slab top, depth out from the wall).
     */
    const dressBalcony = (ff: Face, uc: number, yTop: number, width: number, depth: number, seed: number, homey: number, classy: boolean): void => {
      const hb = (k: number) => hash(seed, k);
      if (hb(0) > homey) return;
      const kinds = classy ? [0, 1, 6, 1] : [0, 1, 2, 3, 4, 5, 6, 2, 4];
      const kind = kinds[Math.floor(hb(1) * kinds.length)];
      const half = Math.max(0.2, width / 2 - 0.45);
      const at = (du: number, o: number): [number, number] => P(ff, uc + Math.max(-half, Math.min(half, du)), o);
      const chairCol = pick([0xe9e7e0, 0x2a2b2d, 0x3d5a3d, 0x8a5a32, 0xb8bcc0, 0x6a2a24], hb(2));
      const potCol = pick([0x9a4a2a, 0xa85a36, 0x3a3b3d, 0xd8d4c8, 0x5a6a4a], hb(3));
      const green = () => pick([0x3a5a2a, 0x2e4a24, 0x4a6a30, 0x556b2f, 0x34502e], hb(40 + Math.floor(hb(41) * 9)));
      const plant = (du: number, o: number, k: number, sc = 1) => {
        const [x, z] = at(du, o);
        pot.add(x, yTop, z, sc, sc, sc, potCol);
        foliage[k % 3].add(x, yTop + 0.2 * sc, z, sc * (0.8 + hb(60 + k) * 0.5), sc * (0.7 + hb(70 + k) * 0.8), sc * (0.8 + hb(80 + k) * 0.5), green(), hb(90 + k) * 6.28);
        if (hb(100 + k) < 0.35) flowers.add(x + (hb(110 + k) - 0.5) * 0.2, yTop + 0.55 * sc + hb(120 + k) * 0.2, z, 0.06, 0.06, 0.06, pick([0xc8303a, 0xe8c840, 0xf0f0ea, 0xd070b0, 0x8050b0], hb(130 + k)));
      };
      const du0 = (hb(4) - 0.5) * half * 1.6;
      switch (kind) {
        case 0: {
          const [tx, tz] = at(du0, depth * 0.5);
          table.add(tx, yTop, tz, 0.75, 1, 0.75, pick([0x2a2b2d, 0xe8e6e0, 0x3d5a3d], hb(5)));
          for (const s2 of [-1, 1]) {
            if (hb(6 + s2) < 0.3) continue;
            const [cx, cz] = at(du0 + s2 * 0.55, depth * 0.5);
            chair.add(cx, yTop, cz, 1, 1, 1, chairCol, ff.ry - s2 * Math.PI / 2 + (hb(8 + s2) - 0.5) * 0.7);
          }
          break;
        }
        case 1: {
          const n = 2 + Math.floor(hb(10) * 3);
          for (let k = 0; k < n; k++) plant(-half + (k + 0.5) * ((2 * half) / n) + (hb(11 + k) - 0.5) * 0.2, depth * (0.62 + hb(20 + k) * 0.2), k, 0.75 + hb(30 + k) * 0.6);
          break;
        }
        case 2: {
          const [bx2, bz2] = at(du0 * 0.3, 0.22);
          bike.add(bx2, yTop, bz2, 1, 1, 1, pick([0x1b1c1f, 0x8a1e1e, 0x2a4a7a, 0xd8d4c8, 0x3a5a3a], hb(12)), ff.ry + (hb(13) - 0.5) * 0.12);
          if (hb(14) < 0.6) plant(half, depth * 0.75, 1, 0.8);
          break;
        }
        case 3: {
          const [px, pz] = at(du0, depth * 0.5);
          (hb(15) < 0.6 ? parasolOpen : parasolShut).add(px, yTop, pz, 0.55, 0.9, 0.55, pick([0xd8d0b8, 0x9e2b2b, 0x1f3a6e, 0x2b5a3a, 0xc4581a], hb(16)));
          const [cx, cz] = at(du0 + 0.6, depth * 0.45);
          chair.add(cx, yTop, cz, 1, 1, 1, chairCol, ff.ry + (hb(17) - 0.5) * 1.2);
          break;
        }
        case 4: {
          // Clutter: crates and boxes piled up, a mop bucket.
          const n = 1 + Math.floor(hb(18) * 3);
          for (let k = 0; k < n; k++) {
            const [cx, cz] = at(du0 + (k - n / 2) * 0.5, 0.3 + hb(19 + k) * 0.3);
            crate.add(cx, yTop + (k === 2 ? 0.3 : 0), cz, 0.8 + hb(25 + k) * 0.5, 0.8 + hb(26 + k) * 0.8, 0.8 + hb(27 + k) * 0.4, pick([0x2a5a9a, 0x8a8e92, 0xc8b88a, 0x3a3b3d, 0xa8442a], hb(28 + k)), ff.ry + (hb(29 + k) - 0.5) * 0.4);
          }
          if (hb(35) < 0.5) plant(-du0, depth * 0.7, 2, 0.9);
          break;
        }
        case 5: {
          // A clothes airer with the washing on it.
          const [lx, lz] = at(du0 * 0.5, depth * 0.5);
          laundry[Math.floor(hb(36) * laundry.length)].add(lx, yTop + 1.05, lz, 0.5, 0.75, 1, 0xffffff, ff.ry);
          metalNear.add(lx, yTop + 0.52, lz, Math.abs(ff.tx) * 1.2 + Math.abs(ff.nx) * 0.5, 0.02, Math.abs(ff.tz) * 1.2 + Math.abs(ff.nz) * 0.5, 0xd8dade);
          break;
        }
        default: {
          const [cx, cz] = at(du0, depth * 0.55);
          chair.add(cx, yTop, cz, 1, 1, 1, chairCol, ff.ry + (hb(37) - 0.5) * 0.8);
          plant(du0 + 0.7, depth * 0.7, 0, 1.0);
          if (hb(38) < 0.5) plant(du0 - 0.7, depth * 0.7, 1, 0.7);
        }
      }
    };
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
      // The loading bay beside the street door (landmarks.ts puts it there on Low): a roller door in guide
      // channels under its barrel housing, a steel threshold, a control box and two taped bollards.
      if (bay) {
        const { u: uD, w: dW } = bay;
        const rusty = grit >= 2 && H(80) < 0.6;
        const dCol = pick([0x8a9096, 0x9aa0a4, 0x4a6684, 0x55705a, 0x74443a, 0xcfc6ae, 0x6b7177], H(81));
        const [cx, cz] = P(street, uD, 0.06);
        (rusty ? rollerRust : roller).add(cx, b.base, cz, dW, 1, 1, dCol, street.ry);
        const chan = shade(dCol, 0.7);
        for (const s of [-1, 1]) {
          const [gx, gz] = P(street, uD + s * (dW / 2 + 0.07), 0.09);
          metal.add(gx, b.base + (ROLLER_H + 0.3) / 2, gz, 0.15, ROLLER_H + 0.3, 0.18, chan, street.ry);
          const [ex, ez] = P(street, uD + s * (dW / 2 + 0.25), 0.29);
          metal.add(ex, b.base + ROLLER_H + 0.33, ez, 0.04, 0.62, 0.58, chan, street.ry);
          const [qx, qz] = P(street, uD + s * (dW / 2 + 0.35), 0.55);
          bollard.add(qx, b.base, qz, 1, 1, 1, H(82) < 0.7 ? 0xd9b21f : 0x9a9c9e, street.ry);
        }
        // Barrel housing, its drip flashing, and the steel threshold plate.
        reliefBox(street, uD - dW / 2 - 0.3, uD + dW / 2 + 0.3, 0.6, b.base + ROLLER_H, b.base + ROLLER_H + 0.7);
        const [hx, hz] = P(street, uD, 0.29);
        metal.add(hx, b.base + ROLLER_H + 0.33, hz, dW + 0.46, 0.6, 0.56, shade(dCol, 0.9), street.ry);
        const [fx2, fz2] = P(street, uD, 0.33);
        metal.add(fx2, b.base + ROLLER_H + 0.66, fz2, dW + 0.6, 0.05, 0.66, 0x6f7376, street.ry);
        const [tx2, tz2] = P(street, uD, 0.2);
        metal.add(tx2, b.base + 0.015, tz2, dW + 0.3, 0.03, 0.4, 0x55585c, street.ry);
        // Push-button station on the side away from the street door, with its conduit up to the housing.
        const side = uD > 0 ? 1 : -1;
        const [kx, kz] = P(street, uD + side * (dW / 2 + 0.45), 0.07);
        metalNear.add(kx, b.base + 1.45, kz, 0.24, 0.34, 0.12, H(83) < 0.5 ? 0x9a9c9e : 0xd9b21f, street.ry);
        const [cx3, cz3] = P(street, uD + side * (dW / 2 + 0.45), 0.03);
        metalNear.add(cx3, b.base + 1.62 + (ROLLER_H - 1.62 + 0.3) / 2, cz3, 0.035, ROLLER_H - 1.62 + 0.3, 0.035, 0x7a7d80, street.ry);
      }
      for (const f of fs) {
        if (!visible(f)) continue;
        const n = Math.max(2, Math.round(f.w / 4.6));
        for (let k = 0; k <= n; k++) {
          const uu = -f.w / 2 + 0.3 + (k * (f.w - 0.6)) / n;
          if (f.street && Math.abs(uu) < 1.5) continue;
          if (f.street && bay && Math.abs(uu - bay.u) < bay.w / 2 + 0.55) continue;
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
      // The camera stays out of the frame (pilasters, fascia, cornice, a hanging sign), either side of the door.
      reliefBox(f, -facadeW / 2, -1.07, 0.56, b.groundMin - 0.5, b.base + 4.1);
      reliefBox(f, 1.07, facadeW / 2, 0.56, b.groundMin - 0.5, b.base + 4.1);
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
      const boardCol = shade(paintCol, lum(paintCol) > 0.5 ? 0.75 : 1.6);
      paint.add(spx, b.base + 3.4, spz, Math.abs(f.tx) * (facadeW * 0.62) + Math.abs(f.nx) * 0.03, 0.44, Math.abs(f.tz) * (facadeW * 0.62) + Math.abs(f.nz) * 0.03, boardCol);
      // The shop's own name on the board (real shops in the game have their own signs; these are the others).
      const signKind = b.interior === 'diner' ? 'food' : b.interior === 'store' ? 'store' : b.interior === 'boutique' ? 'boutique' : b.interior === 'club' ? 'club' : '';
      if (signKind && !signed.has(b)) {
        const [k0, kn] = SIGN_KIND[signKind];
        const [snx, snz] = P(f, 0, deep + 0.03);
        signB.add(snx, b.base + 3.4, snz, facadeW * 0.62 - 0.06, 0.42, 1, boardCol, f.ry, 0, k0 + Math.floor(H(14) * kn));
      }
      // Security kit: a CCTV camera at the corner, an alarm box above the fascia.
      if (H(17) < 0.35 || b.interior === 'bank' || b.interior === 'gunstore') {
        const s2 = H(18) < 0.5 ? -1 : 1;
        const [cx, cz] = P(f, s2 * (facadeW / 2 - 0.3), deep);
        cctv.add(cx, b.base + 2.75, cz, 1, 1, 1, H(19) < 0.6 ? 0xe8e8e4 : 0x2a2b2d, f.ry + s2 * 0.5);
      }
      if (H(20) < 0.55 && grit > 0) {
        const s2 = H(21) < 0.5 ? -1 : 1;
        const [ax, az] = P(f, s2 * (facadeW / 2 - 0.85), 0);
        alarm.add(ax, b.base + 4.62, az, 1, 1, 1, pick([0xc8342a, 0xe0c030, 0x2a56a8, 0xeeeeea], H(22)), f.ry);
        const [lx2, lz2] = P(f, s2 * (facadeW / 2 - 0.85), 0.13);
        blinkSmall.add(lx2, b.base + 4.74, lz2, 0.025, 0.025, 0.025, H(22) < 0.5 ? 0x3060ff : 0xff3020);
      }
      // A pavement board out front of some cafes and shops.
      if ((b.interior === 'diner' || b.interior === 'store' || b.interior === 'boutique') && H(23) < 0.4 && facadeW / 2 > 2.4) {
        const s2 = H(24) < 0.5 ? -1 : 1;
        const [ax, az] = P(f, s2 * (1.75 + H(25) * (facadeW / 2 - 2.4)), deep + 0.45);
        aBoard.add(ax, b.base, az, 1, 1, 1, pick([0x1c1d1f, 0x2d3b2e, 0xe9e4d8, 0x7a1e1e, 0x5a3a22], H(26)), f.ry + Math.PI / 2 + (H(27) - 0.5) * 0.5);
      }
      const [ccx, ccz] = P(f, 0, deep - 0.02);
      paintCornice.add(ccx, b.base + 3.76, ccz, facadeW + 0.25, 0.5, 0.55, paintCol, f.ry);
      const shuttered = H(65) < 0.45;
      if (shuttered) {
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
        glass.add(gx, (riserTop + gTop) / 2 + 0.03, gz, wseg, gTop - riserTop - 0.06, 0.04, tint, f.ry, 0, shopGlassCode(b.interior === 'club' && dist === 'strip' ? 'stripclub' : b.interior, H(90)));
        const panes = Math.max(1, Math.round(wseg / 1.5));
        for (let k = 0; k <= panes; k++) {
          const uu = s * (u0 + (k * wseg) / panes);
          const [mx, mz] = P(f, uu, 0.1);
          paint.add(mx, (riserTop + gTop) / 2, mz, Math.abs(f.tx) * 0.08 + Math.abs(f.nx) * 0.1, gTop - riserTop, Math.abs(f.tz) * 0.08 + Math.abs(f.nz) * 0.1, paintCol);
        }
        // Shops that aren't open all night pull their shutters down after dark.
        if (shuttered && !signed.has(b)) {
          const [shx, shz] = P(f, um, deep + 0.06);
          shutter.add(shx, b.base + 1.4, shz, wseg + 0.08, 2.8, 0.03, H(66) < 0.5 ? 0x8d9194 : 0x5a5d60, f.ry);
        }
        // Awning over this window (not over the door: there's one there already). Each one has sagged,
        // faded and been set at its own pitch over the years; some are wound in.
        if (b.interior !== 'club' && b.interior !== 'bank' && H(13) < 0.8 && wseg > 1.2) {
          const ha = (k: number) => hash(i * 7 + s, 14 + k);
          const [ax, az] = P(f, um, deep);
          if (ha(0) < 0.18) {
            const [rx2, rz2] = P(f, um, deep + 0.08);
            metalNear.add(rx2, b.base + 3.0, rz2, Math.abs(f.tx) * (wseg + 0.1) + Math.abs(f.nx) * 0.16, 0.14, Math.abs(f.tz) * (wseg + 0.1) + Math.abs(f.nz) * 0.16, shade(awnCol, 0.8));
          } else {
            const faded = new THREE.Color(awnCol).lerp(new THREE.Color(0xb0aca4), ha(1) * 0.4).getHex();
            (striped ? awnStriped : awnPlain).add(ax, b.base + 3.02, az, wseg + 0.1, 0.8 + ha(2) * 0.35, 0.85 + ha(3) * 0.35, faded, f.ry, (ha(4) - 0.5) * 0.14);
          }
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
          // Some units stand empty (whitewashed glass, a letting board), some pull a shutter down at night.
          const vacant = hash(i * 31 + k, 73) < 0.13;
          glass.add(gx, b.base + riser + gh / 2, gz, uw - 0.7, gh, 0.04, vacant ? 0xe8e8e8 : SHOP_TINT[kind] ?? 0xfff0d8, ff.ry, 0, shopGlassCode(vacant ? 'vacant' : kind, hash(i * 31 + k, 76)));
          if (!vacant && hash(i * 31 + k, 74) < 0.3) {
            const [shx, shz] = P(ff, um, 0.17);
            shutter.add(shx, b.base + riser + gh / 2, shz, uw - 0.68, gh, 0.03, 0x7d8184, ff.ry);
          }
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
          const bCol = vacant ? 0xe6e4de : shade(fasc, lum(fasc) > 0.5 ? 0.7 : 1.9);
          paint.add(sx3, b.base + gTop - 0.25, sz3, Math.abs(ff.tx) * Math.min(uw * 0.55, 4) + Math.abs(ff.nx) * 0.03, 0.3, Math.abs(ff.tz) * Math.min(uw * 0.55, 4) + Math.abs(ff.nz) * 0.03, bCol);
          const sk = kind === 'diner' ? 'food' : kind === 'boutique' ? 'boutique' : kind === 'store' ? 'store' : '';
          if (vacant || sk) {
            const [k0, kn] = SIGN_KIND[sk || 'store'];
            const [tx3, tz3] = P(ff, um, 0.27);
            signB.add(tx3, b.base + gTop - 0.25, tz3, Math.min(uw * 0.55, 4) - 0.05, 0.29, 1, bCol, ff.ry, 0, vacant ? SIGN_TO_LET : k0 + Math.floor(hash(i * 17 + k, 75) * kn));
          }
          const [lx3, lz3] = P(ff, um, 0.3);
          if (!vacant) lampGlow.add(lx3, b.base + gTop - 0.52, lz3, Math.abs(ff.tx) * Math.min(uw * 0.55, 4) + Math.abs(ff.nx) * 0.04, 0.03, Math.abs(ff.tz) * Math.min(uw * 0.55, 4) + Math.abs(ff.nz) * 0.04, 0xfff0d0);
        }
      }
    } else if (style !== 'mansion' && style !== 'warehouse' && style !== 'pagoda' && style !== 'clocktower') {
      // Door case: pilasters, consoles and a hood over the door.
      // Terraces: area railings either side of the steps, returned to the wall (landmarks.ts' flat black panels on Low).
      if (style === 'terrace') {
        for (const s of [-1, 1]) {
          const [rx, rz] = P(f, s * 1.8, 0);
          rail.add(rx, b.base, rz, 1.8 / 2.6, 1, 1.2, 0x17181a, f.ry);
        }
      }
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
      if (grit > 0 && H(67) < 0.3 && f.w / 2 > 2.9) {
        const [ax, az] = P(f, side * 2.35, 0);
        alarm.add(ax, b.base + 3.55, az, 1, 1, 1, pick([0xc8342a, 0xe0c030, 0x2a56a8, 0xeeeeea], H(68)), f.ry);
      }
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
        dressBalcony(f, uu, y + 0.08, w / n, 0.8, i * 53 + k, 0.45, true);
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
    // (Not on the Strip's club: its big sign hangs across the first floor, stripClubView.ts.)
    if (stacked && b.height > 9 && city.club?.building !== i) {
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
            dressBalcony(ff, uu, yy + 0.075, 2.6, 1.0, i * 977 + k * 31 + Math.round(y * 10), style === 'tower' ? 0.45 : grit === 0 ? 0.55 : 0.8, style === 'tower' || grit === 0);
          }
          balconyBays.add(`${faceIdx(ff)}:${bayOf(ff, uu)}`);
        });
      }
    }

    // ---- Lived-in windows: flower boxes, window AC units, satellite dishes and washing lines, scattered
    // irregularly; each sits on the sill or beside the frame of the window the facade shader draws there.
    {
      const WL = windowLayout(b, i);
      const front = faceIdx(street);
      const nR = Math.floor((b.height - CEILING - 0.6 - 0.75 - WL.sill - WL.winH) / FLOOR_H) + 1;
      const towerish = WL.cls === 4 || WL.cls === 5;
      const pFlower = towerish ? 0 : dist === 'canals' ? 0.12 : dist === 'westgate' ? 0.08 : dist === 'heights' ? 0.07 : dist === 'palmcrest' ? 0.05 : 0.03;
      const pAc = towerish ? 0 : style === 'mural' || style === 'pagoda' ? 0.1 : style === 'waterfront' ? 0.08 : style === 'warehouse' ? 0.05 : style === 'victorian' ? 0.04 : style === 'terrace' ? 0.025 : 0.012;
      const pDish = towerish || pilastered ? 0 : [0, 0.012, 0.03, 0.045][grit];
      const pLine = towerish ? 0 : dist === 'coral' || dist === 'lantern' ? 0.05 : dist === 'strip' || dist === 'harbor' ? 0.02 : dist === 'palmcrest' || dist === 'downtown' ? 0 : 0.006;
      let nAc = 0;
      for (const ff of fs) {
        if (ff.open === Infinity) continue;
        const fi = faceIdx(ff);
        const side = Math.floor(fi / 2) !== Math.floor(front / 2);
        if (side && (WL.cls === 7 || (WL.cls < 1.5 && gH(WL.sd, 9) < 0.45))) continue; // the shader leaves this wall blank
        const a0 = ff.alongX ? ff.cx - ff.w / 2 : ff.cz - ff.w / 2;
        const mid = ff.alongX ? ff.cx : ff.cz;
        for (let ci = Math.ceil((a0 + 0.3) / BAY); (ci + 1) * BAY <= a0 + ff.w - 0.3; ci++) {
          if (!clearOfEscape(ff, ((ci + 0.5) * BAY - mid) * ff.tSign) || balconyBays.has(`${fi}:${ci}`)) continue;
          for (let r = 0; r < nR; r++) {
            const yRow = b.base + FLOOR0 + r * FLOOR_H;
            if (!visible(ff, yRow)) continue;
            const w = windowAt(WL, ci, r, fi);
            const uu = (w.c - mid) * ff.tSign;
            const y0 = yRow + w.sill;
            const h = hash(w.id * 1000 + i * 0.37, 7);
            const h2 = hash(w.id * 1000 + i * 0.37, 8);
            if (h < pFlower) {
              const tw = WL.winW * (0.8 + h2 * 0.15);
              const [x, z] = P(ff, uu, 0);
              trough.add(x, y0 + 0.005, z, tw, 1, 1, pick([0x3a4a3a, 0x8a4a2a, 0xe8e4da, 0x2a2b2d, 0x7a5a3a, 0x5a6a7a], h2), ff.ry);
              const n = Math.max(2, Math.round(tw / 0.3));
              for (let k = 0; k < n; k++) {
                const [fx, fz] = P(ff, uu - tw / 2 + (k + 0.5) * (tw / n), 0.12);
                const hk = hash(w.id * 100 + k, 9);
                foliage[k % 3].add(fx, y0 + 0.02, fz, 0.55 + hk * 0.3, 0.45 + hk * 0.5, 0.55, pick([0x3a5a2a, 0x2e4a24, 0x4a6a30, 0x556b2f], hk), hk * 6.28);
                if (hash(w.id * 100 + k, 10) < 0.55) {
                  flowers.add(fx + (hk - 0.5) * 0.12, y0 + 0.24 + hk * 0.12, fz + 0.04, 0.045, 0.045, 0.045, pick([0xc8303a, 0xe8c840, 0xf0f0ea, 0xd070b0, 0x8050b0, 0xe07030], h2 * 0.7 + hk * 0.3));
                }
              }
            } else if (h < pFlower + pAc && nAc < 12) {
              nAc++;
              const [x, z] = P(ff, uu + (h2 - 0.5) * Math.max(0, WL.winW - 0.75), 0.02);
              winAc.add(x, y0 + 0.02, z, 1, 1, 1, pick([0xe8e8e2, 0xd6d8da, 0xc9c4b6, 0xb8b4a8], h2), ff.ry);
            } else if (h < pFlower + pAc + pDish) {
              const sd2 = h2 < 0.5 ? -1 : 1;
              const [x, z] = P(ff, uu + sd2 * (WL.winW / 2 + 0.42), 0.12);
              wallDish.add(x, y0 + 0.45, z, 0.5, 0.5, 0.5, pick([0xe8e8e4, 0xd0d2d4, 0x9a9ea2], h2), ff.ry + sd2 * 0.45 + (h2 - 0.5) * 0.5);
              const [bx2, bz2] = P(ff, uu + sd2 * (WL.winW / 2 + 0.42), 0.06);
              metalNear.add(bx2, y0 + 0.47, bz2, Math.abs(ff.tx) * 0.04 + Math.abs(ff.nx) * 0.12, 0.25, Math.abs(ff.tz) * 0.04 + Math.abs(ff.nz) * 0.12, 0x6a6e72);
            } else if (h < pFlower + pAc + pDish + pLine) {
              const span = WL.winW + 0.6;
              const yl = y0 + WL.winH - 0.12;
              const [x, z] = P(ff, uu, 0.45);
              laundry[Math.floor(h2 * laundry.length)].add(x, yl, z, span / 2.4, 0.9 + h2 * 0.2, 1, 0xffffff, ff.ry);
              for (const s2 of [-1, 1]) {
                const [ax, az] = P(ff, uu + s2 * span / 2, 0.23);
                metalNear.add(ax, yl, az, Math.abs(ff.tx) * 0.025 + Math.abs(ff.nx) * 0.46, 0.025, Math.abs(ff.tz) * 0.025 + Math.abs(ff.nz) * 0.46, 0x5a5c5e);
              }
            }
          }
        }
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

    // ---- Roofs: parapet coping, plant, tanks, bulkheads, skylights, dishes, rails. The layout is the
    // simulation's (roofProps.ts): everything drawn here is solid to someone walking on the roof.
    const L = roofs[i];
    if (!flatRoof || !L) return;
    const roofY = L.deck;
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
      // Aviation lights on the corners, a window-cleaning crane.
      for (const [cx2, cz2] of [[b.box.minX + 0.4, b.box.minZ + 0.4], [b.box.maxX - 0.4, b.box.maxZ - 0.4], [b.box.minX + 0.4, b.box.maxZ - 0.4], [b.box.maxX - 0.4, b.box.minZ + 0.4]]) {
        beacon.add(cx2, roofY + 1.35, cz2, 0.18, 0.18, 0.18, 0xff3020);
      }
    }

    const area = bw * bd;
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
    for (const it of L.items) {
      const k = it.k;
      switch (it.kind) {
        case 'extension': {
          // Glazed walls, a thin overhanging roof slab, a terrace rail along the front.
          const ph2 = 3.1;
          curtain.add(it.x, roofY + ph2 / 2, it.z, it.w, ph2, it.d, pick([0x46505a, 0x3c4a52, 0x58606a], H(171)));
          stoneFar.add(it.x, roofY + ph2 + 0.12, it.z, it.w + 0.9, 0.24, it.d + 0.9, 0xd8d6d0);
          // mullions every 1.5 m round the glass
          for (const [len, ax, az, ry] of [[it.w, 0, it.d / 2, 0], [it.w, 0, -it.d / 2, Math.PI], [it.d, it.w / 2, 0, Math.PI / 2], [it.d, -it.w / 2, 0, -Math.PI / 2]] as [number, number, number, number][]) {
            const n = Math.max(1, Math.round(len / 1.5));
            for (let q = 0; q <= n; q++) {
              const uu = -len / 2 + (q * len) / n;
              metal.add(it.x + ax + Math.cos(ry) * uu, roofY + ph2 / 2, it.z + az - Math.sin(ry) * uu, 0.07, ph2, 0.07, 0x2e3236);
            }
          }
          break;
        }
        case 'bmu':
          // Window-cleaning cradle crane: base, mast, jib.
          metal.add(it.x, roofY + 0.9, it.z, 1.8, 1.8, 1.8, 0xd8dade);
          metal.add(it.x, roofY + 2.2, it.z + 2.5, 0.3, 0.3, 6, 0xd8dade);
          break;
        case 'bulkhead': {
          const h = it.h - 0.14;
          const col = shade(wc, 0.92);
          const ry = it.ry;
          stoneFar.add(it.x, roofY + h / 2, it.z, it.w, h, it.d, col, ry);
          stone.add(it.x, roofY + h + 0.07, it.z, it.w + 0.3, 0.14, it.d + 0.3, 0x8a8a88, ry);
          // a kerb of membrane turned up round its foot
          stone.add(it.x, roofY + 0.12, it.z, it.w + 0.12, 0.24, it.d + 0.12, 0x45434a, ry);
          const dx = Math.sin(ry) * (it.d / 2 + 0.02);
          const dz = Math.cos(ry) * (it.d / 2 + 0.02);
          paint.add(it.x + dx, roofY + 1.05, it.z + dz, 0.95, 2.05, 0.06, 0x3c3f44, ry);
          // door frame, a step, the lamp over it, a vent cowl on the roof
          paint.add(it.x + dx * 1.01, roofY + 1.08, it.z + dz * 1.01, 1.12, 2.16, 0.04, 0x55585c, ry);
          stone.add(it.x + dx * 1.18, roofY + 0.08, it.z + dz * 1.18, 1.2, 0.16, 0.45, 0x8a8a88, ry);
          lampGlow.add(it.x + dx * 1.04, roofY + 2.25, it.z + dz * 1.04, 0.22, 0.12, 0.08, 0xfff1d0, ry);
          vent.add(it.x - dx * 0.4, roofY + h + 0.14, it.z - dz * 0.4, 1, 0.6, 1, 0x9ea3a8);
          break;
        }
        case 'tank':
          tank.add(it.x, roofY, it.z, 1, 1, 1, pick([0x8a6a4a, 0x7a5d42, 0x9a7b58, 0x6b5a4a], H(65)), it.ry);
          // steel dunnage beams the legs stand on
          for (const s of [-1, 1]) metal.add(it.x + Math.cos(it.ry) * s * 1.05, roofY + 0.09, it.z - Math.sin(it.ry) * s * 1.05, 0.2, 0.18, 2.9, 0x4a4d50, it.ry);
          break;
        case 'ahu': {
          // Air-handling unit: a long cabinet on a plinth, louvred intake end, access doors, fan
          // housings on top and a big duct turning down into the roof.
          const ry = it.ry;
          const col = pick([0xc9ccce, 0xb8bcbf, 0xd5d3cc], H(250));
          const c = Math.cos(ry);
          const sn = Math.sin(ry);
          stone.add(it.x, roofY + 0.1, it.z, 5.8, 0.2, 2.5, 0x6d6b68, ry);
          metal.add(it.x, roofY + 1.08, it.z, 5.6, 1.76, 2.3, col, ry);
          // panel seams and door handles along both long sides
          for (const side of [-1, 1]) {
            for (const o of [-2.1, -0.7, 0.7, 2.1]) {
              metalNear.add(it.x + c * o + sn * side * 1.16, roofY + 1.08, it.z - sn * o + c * side * 1.16, 0.03, 1.6, 0.02, shade(col, 0.7), ry);
              metalNear.add(it.x + c * (o + 0.5) + sn * side * 1.17, roofY + 1.1, it.z - sn * (o + 0.5) + c * side * 1.17, 0.05, 0.16, 0.04, 0x303336, ry);
            }
          }
          // intake louvres on one end
          louvre.add(it.x + c * 2.81, roofY + 0.25, it.z - sn * 2.81, 1.05, 0.62, 1, 0x9ca3aa, ry + Math.PI / 2);
          for (const o of [-1.6, 0, 1.6]) ac.add(it.x + c * o, roofY + 1.96, it.z - sn * o, 1.3, 0.35, 1.6, col, ry);
          // supply duct out of the other end and down through a curb
          metal.add(it.x - c * 3.3, roofY + 1.3, it.z + sn * 3.3, 1.1, 0.9, 1.0, shade(col, 0.95), ry);
          metal.add(it.x - c * 3.75, roofY + 0.65, it.z + sn * 3.75, 0.9, 1.3, 1.0, shade(col, 0.95), ry);
          stone.add(it.x - c * 3.75, roofY + 0.15, it.z + sn * 3.75, 1.2, 0.3, 1.3, 0x45434a, ry);
          break;
        }
        case 'condenser': {
          const ry = it.ry;
          // on two steel rails, a pipe pair running off to the parapet on stands
          ac.add(it.x, roofY + 0.1, it.z, 1, 1, 1, pick([0xd8d9d6, 0xc4c7c9, 0xb9bbb6], H(70 + k)), ry);
          for (const s of [-0.38, 0.38]) metalNear.add(it.x + Math.cos(ry) * s, roofY + 0.05, it.z - Math.sin(ry) * s, 0.09, 0.1, 1.2, 0x4a4d50, ry);
          if (H(90 + k) < 0.5) {
            const ex = Math.abs(it.x - b.box.minX) < Math.abs(it.x - b.box.maxX) ? b.box.minX + 0.5 : b.box.maxX - 0.5;
            const len = Math.abs(ex - it.x);
            metalNear.add((it.x + ex) / 2, roofY + 0.2, it.z + 0.3, len, 0.07, 0.07, 0x6a6e72);
            metalNear.add((it.x + ex) / 2, roofY + 0.2, it.z + 0.42, len, 0.045, 0.045, 0x2b2d30);
            for (let q = 1; q < len / 1.8; q++) metalNear.add(Math.min(it.x, ex) + q * 1.8, roofY + 0.08, it.z + 0.36, 0.16, 0.16, 0.3, 0x3a3c40);
          }
          break;
        }
        case 'vent':
        case 'turbine': {
          const sy = 0.8 + H(110 + k) * 0.8;
          (it.kind === 'turbine' ? turbine : vent).add(it.x, roofY, it.z, 1, sy, 1, pick([0x9ea3a8, 0x7d8187, 0xb3b6b9], H(120 + k)));
          // flashing collar where it goes through the membrane
          stone.add(it.x, roofY + 0.04, it.z, 0.5, 0.08, 0.5, 0x3e3d44);
          break;
        }
        case 'skylight': {
          const w = it.w - 0.2;
          const d = it.d - 0.2;
          metal.add(it.x, roofY + 0.2, it.z, w + 0.2, 0.4, d + 0.2, 0x7a7f85);
          hip.add(it.x, roofY + 0.4, it.z, w, 0.55, d, 0xffffff);
          break;
        }
        case 'dish':
          dish.add(it.x, roofY, it.z, 1, 1, 1, 0xe8e8e4, it.ry);
          break;
        case 'antenna':
          if (k >= 0) antenna.add(it.x, roofY, it.z, 1, 0.75 + H(302 + k) * 0.6, 1, pick([0x9a9ea3, 0x7d8187, 0xb3b6b9], H(305 + k)), it.ry);
          break;
        case 'solar': {
          const nP = k;
          for (let q = 0; q < nP; q++) solar.add(it.x + (q - (nP - 1) / 2) * 1.06, roofY + 0.55, it.z, 1.02, 0.04, 1.66, 0x5a74b0, 0, 0.42);
          for (const dz of [-0.62, 0.62]) metalNear.add(it.x, roofY + 0.55 - dz * 0.45, it.z + dz, nP * 1.06, 0.05, 0.05, 0x9a9ea3);
          for (let q = 0; q <= nP; q += 2) {
            const x = it.x + (q - nP / 2) * 1.06;
            metalNear.add(x, roofY + 0.14, it.z - 0.62, 0.05, 0.3, 0.05, 0x8a8e92);
            metalNear.add(x, roofY + 0.42, it.z + 0.62, 0.05, 0.86, 0.05, 0x8a8e92);
          }
          break;
        }
        case 'rail': {
          // Guard rail on the deck inside the parapet: posts every 2 m.
          const ff = fs[it.face];
          const n = Math.max(1, Math.floor(it.w / 2));
          const along = (it.x - ff.cx) * ff.tx + (it.z - ff.cz) * ff.tz;
          const out = (it.x - ff.cx) * ff.nx + (it.z - ff.cz) * ff.nz;
          for (let q = 0; q < n; q++) {
            const uu = along - it.w / 2 + 1 + q * 2 + (it.w - n * 2) / 2;
            const [x, z] = P(ff, uu, out);
            roofRail.add(x, roofY, z, 1, 1, 1, 0xa8adb2, ff.ry);
          }
          break;
        }
        default:
          break;
      }
    }
    // A billboard over the street on a few mid-rise roofs: poster, steel frame, catwalk and floodlights.
    if (L.items.some((it) => it.kind === 'billboard')) {
      const bw2 = Math.min(12, f.w - 2);
      const bh2 = bw2 / 2;
      const off = (H(321) - 0.5) * (f.w - bw2 - 1);
      const [cx3, cz3] = P(f, off, -2.2);
      const yb = roofY + 2.4;
      adB.add(cx3 + f.nx * 0.08, yb + bh2 / 2, cz3 + f.nz * 0.08, bw2, bh2, 1, 0xffffff, f.ry, 0, Math.floor(H(322) * AD_CELLS));
      // The back: a thin galvanised panel on a frame of uprights and stringers (inside the sim's box:
      // roofProps.ts). It was one solid dark plate: from above, over a junction, it read as a grey slab.
      metalFar.add(cx3 - f.nx * 0.08, yb + bh2 / 2, cz3 - f.nz * 0.08, bw2 + 0.3, bh2 + 0.3, 0.12, 0x80858c, f.ry);
      const nUp = Math.max(3, Math.round(bw2 / 2) + 1);
      for (let k = 0; k < nUp; k++) {
        const [ux, uz] = P(f, off + (k / (nUp - 1) - 0.5) * bw2, -2.36);
        metalFar.add(ux, yb + bh2 / 2, uz, 0.12, bh2 + 0.2, 0.2, 0x6c7178, f.ry);
      }
      for (const hy of [0.22, 0.78]) {
        const [sx2, sz2] = P(f, off, -2.36);
        metalFar.add(sx2, yb + bh2 * hy, sz2, bw2, 0.14, 0.22, 0x6c7178, f.ry);
      }
      for (const s2 of [-0.4, 0, 0.4]) {
        const [lx, lz] = P(f, off + s2 * bw2, -2.6);
        metalFar.add(lx, roofY + (yb + bh2 * 0.6 - roofY) / 2, lz, 0.22, yb + bh2 * 0.6 - roofY, 0.22, 0x4a4d52);
        const [fx, fz] = P(f, off + s2 * bw2, -0.9);
        lampGlow.add(fx, yb - 0.05, fz, 0.35, 0.14, 0.35, 0xfff4e0);
        metalNear.add((fx + cx3 + f.tx * s2 * bw2) / 2, yb - 0.1, (fz + cz3 + f.tz * s2 * bw2) / 2, Math.abs(f.tx) * 0.05 + Math.abs(f.nx) * 1.3, 0.05, Math.abs(f.tz) * 0.05 + Math.abs(f.nz) * 1.3, 0x4a4d52);
      }
      const [wx, wz] = P(f, off, -1.6);
      metal.add(wx, yb - 0.15, wz, Math.abs(f.tx) * bw2 + Math.abs(f.nx) * 0.8, 0.06, Math.abs(f.tz) * bw2 + Math.abs(f.nz) * 0.8, 0x5a5d62);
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
    facadeTime.value = u.uTime.value;
    // (desktop High draws the small pieces over a shorter range: presetLook.ts hdDetail)
    const k = hdDetail.range;
    for (const c of chunks) {
      const dx = Math.max(0, Math.abs(c.x - p.x) - c.half);
      const dz = Math.max(0, Math.abs(c.z - p.z) - c.half);
      const r = c.range >= FAR ? c.range : c.range * k;
      c.mesh.visible = dx * dx + dz * dz < r * r;
    }
  };
  group.add(culler);
  let total = 0;
  for (const b of batches) total += b.count;
  group.userData.instances = total;
  group.userData.meshes = chunks.length;
  group.userData.camRelief = camRelief;
  return group;
}
