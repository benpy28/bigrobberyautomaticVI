/**
 * Ultra: modelled weapons and hand-held things (render-only, no simulation state).
 *
 * Every weapon is built procedurally at real scale in a "gun frame": +Z out of the muzzle, +Y up,
 * +X the gun's left side, origin at the centre of the shooting hand's fist on the grip. All the
 * parts of a weapon share one vertex-coloured PBR material whose shader adds the finish: worn
 * edges showing bare metal (from screen-space curvature), parkerized / blued / anodized steel,
 * polymer with stippled grips, wood grain, rubber, knurling, grip tape, lens glass with a coating,
 * brass, a glowing phone screen. Moving parts (pistol slide, shotgun pump, revolver cylinder,
 * minigun barrels) are separate meshes so the people renderer can animate them.
 *
 * Also: which weapon an NPC is shown holding (a read-only mapping from what the simulation
 * exposes), and the per-frame list of guns in hands that effects.ts uses to put muzzle flashes
 * and ejected cases on the real muzzle and ejection port.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { WeaponId } from '../player/player';

export type HeldId = Exclude<WeaponId, 'fists'>;

// ---------------------------------------------------------------- material kinds

const enum K {
  Steel = 0,
  Polymer = 1,
  Wood = 2,
  Rubber = 3,
  Glass = 4,
  Brass = 5,
  Screen = 6,
  Alu = 7,
  Tape = 8,
  Blade = 9,
  Paint = 10,
  Knurl = 11,
}

/** A surface finish: base colour, roughness, metalness, kind, kind parameter. */
interface Fin {
  c: number;
  r: number;
  m: number;
  k: K;
  t?: number;
}
const F = {
  blued: { c: 0x17181c, r: 0.32, m: 0.85, k: K.Steel },
  nitride: { c: 0x1d1e21, r: 0.42, m: 0.7, k: K.Steel },
  park: { c: 0x2b2c2e, r: 0.58, m: 0.55, k: K.Steel },
  parkDark: { c: 0x1e1f21, r: 0.6, m: 0.5, k: K.Steel },
  bare: { c: 0x8c8d90, r: 0.3, m: 1, k: K.Steel, t: 1 },
  stainless: { c: 0xa3a5a8, r: 0.27, m: 1, k: K.Steel, t: 1 },
  bore: { c: 0x050505, r: 0.6, m: 0.3, k: K.Rubber },
  poly: { c: 0x1d1d1f, r: 0.62, m: 0, k: K.Polymer },
  polyGrip: { c: 0x1d1d1f, r: 0.7, m: 0, k: K.Polymer, t: 1 },
  polyFde: { c: 0x7d6c50, r: 0.66, m: 0, k: K.Polymer },
  polyFdeGrip: { c: 0x7d6c50, r: 0.7, m: 0, k: K.Polymer, t: 1 },
  polyOd: { c: 0x3f4632, r: 0.66, m: 0, k: K.Polymer },
  walnut: { c: 0x5a3720, r: 0.42, m: 0, k: K.Wood, t: 2 },
  walnutY: { c: 0x5a3720, r: 0.4, m: 0, k: K.Wood, t: 1 },
  walnutCheck: { c: 0x4d2e1a, r: 0.55, m: 0, k: K.Wood, t: 3 },
  ash: { c: 0xc69c66, r: 0.36, m: 0, k: K.Wood, t: 1 },
  rubber: { c: 0x151516, r: 0.86, m: 0, k: K.Rubber },
  glass: { c: 0x0b1014, r: 0.15, m: 0, k: K.Glass },
  brass: { c: 0xb88f3e, r: 0.3, m: 1, k: K.Brass },
  copper: { c: 0xb8683c, r: 0.32, m: 1, k: K.Brass },
  shellRed: { c: 0x8e1d1a, r: 0.5, m: 0, k: K.Polymer },
  anod: { c: 0x1a1a1c, r: 0.45, m: 0.65, k: K.Alu },
  tape: { c: 0x161616, r: 0.8, m: 0, k: K.Tape },
  blade: { c: 0xb4b6b9, r: 0.2, m: 1, k: K.Blade },
  od: { c: 0x4b5334, r: 0.6, m: 0.15, k: K.Paint },
  odDark: { c: 0x343a26, r: 0.62, m: 0.15, k: K.Paint },
  earth: { c: 0x6a5d45, r: 0.62, m: 0.15, k: K.Paint },
  yellow: { c: 0xb59a2a, r: 0.55, m: 0.1, k: K.Paint },
  white: { c: 0xd8d8d2, r: 0.5, m: 0, k: K.Polymer },
  tritium: { c: 0x9cff6a, r: 0.4, m: 0, k: K.Screen, t: 0.25 },
  knurl: { c: 0x1d1e21, r: 0.5, m: 0.8, k: K.Knurl },
  screen: { c: 0x6fa8d8, r: 0.15, m: 0, k: K.Screen, t: 1 },
  phoneBack: { c: 0x2b2d31, r: 0.22, m: 0.1, k: K.Polymer },
  phoneFrame: { c: 0x6e7076, r: 0.28, m: 1, k: K.Alu },
  black: { c: 0x060607, r: 0.3, m: 0, k: K.Polymer },
} satisfies Record<string, Fin>;

// ---------------------------------------------------------------- geometry kit

type V3 = [number, number, number];

/** Collects finished parts (non-indexed, position / normal / color / aux) and merges them. */
class Kit {
  private parts: THREE.BufferGeometry[] = [];

  add(g: THREE.BufferGeometry, f: Fin, crease = 0): THREE.BufferGeometry {
    let n = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal') n.deleteAttribute(k);
    if (crease) n = toCreasedNormals(n, crease);
    if (!n.attributes.normal) n.computeVertexNormals();
    const cnt = n.attributes.position.count;
    const col = new Float32Array(cnt * 3);
    const aux = new Float32Array(cnt * 4);
    const c = new THREE.Color(f.c);
    for (let i = 0; i < cnt; i++) {
      col.set([c.r, c.g, c.b], i * 3);
      aux.set([f.r, f.m, f.k, f.t ?? 0], i * 4);
    }
    n.setAttribute('color', new THREE.BufferAttribute(col, 3));
    n.setAttribute('aux', new THREE.BufferAttribute(aux, 4));
    this.parts.push(n);
    return n;
  }

  /** Rounded box centred at (x, y, z); optional rotation (radians, XYZ). */
  box(w: number, h: number, d: number, x: number, y: number, z: number, f: Fin, r = 0.0015, rot?: V3): void {
    const rr = Math.min(r, w / 2.05, h / 2.05, d / 2.05);
    const g = rr > 0.0002 ? roundBox(w, h, d, rr) : new THREE.BoxGeometry(w, h, d);
    if (rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])));
    g.translate(x, y, z);
    this.add(g, f);
  }

  /** Cylinder along Z from z0 (radius r0) to z1 (radius r1), axis at (x, y). */
  cylZ(r0: number, r1: number, z0: number, z1: number, x: number, y: number, f: Fin, seg = 18, caps = true): void {
    const g = new THREE.CylinderGeometry(r1, r0, z1 - z0, seg, 1, !caps);
    g.rotateX(Math.PI / 2);
    g.translate(x, y, (z0 + z1) / 2);
    this.add(g, f, 0.7);
  }

  /** Cylinder along Y from y0 to y1, axis at (x, z). */
  cylY(r0: number, r1: number, y0: number, y1: number, x: number, z: number, f: Fin, seg = 18): void {
    const g = new THREE.CylinderGeometry(r1, r0, y1 - y0, seg);
    g.translate(x, (y0 + y1) / 2, z);
    this.add(g, f, 0.7);
  }

  /** Cylinder along X from x0 to x1, axis at (y, z). */
  cylX(r: number, x0: number, x1: number, y: number, z: number, f: Fin, seg = 14): void {
    const g = new THREE.CylinderGeometry(r, r, x1 - x0, seg);
    g.rotateZ(Math.PI / 2);
    g.translate((x0 + x1) / 2, y, z);
    this.add(g, f, 0.7);
  }

  /** Lathe around Z: profile points [radius, z]. */
  lathe(pts: [number, number][], x: number, y: number, f: Fin, seg = 20): void {
    const g = new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r, z)), seg);
    // lathe is around Y with the profile's y as height: turn Y into Z
    g.rotateX(Math.PI / 2);
    g.translate(x, y, 0);
    this.add(g, f, 0.9);
  }

  /** Side profile (points as [z, y]) extruded across X, centred on x. Holes optional. */
  prof(pts: [number, number][], width: number, x: number, f: Fin, bevel = 0.0012, holes: [number, number][][] = [], rotX = 0, seg = 3): void {
    const g = profile(pts, width, bevel, holes, seg);
    if (rotX) g.rotateX(rotX);
    g.translate(x, 0, 0);
    this.add(g, f, 0.6);
  }

  /** A tube along a curve. */
  tube(pts: V3[], r: number, f: Fin, seg = 24, radial = 8): void {
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), seg, r, radial, false);
    this.add(g, f, 0.9);
  }

  geo(g: THREE.BufferGeometry, f: Fin, crease = 0.6): void {
    this.add(g, f, crease);
  }

  build(): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts, false)!;
    g.computeBoundingSphere();
    return g;
  }
}

function roundBox(w: number, h: number, d: number, r: number): THREE.BufferGeometry {
  return new RoundedBoxGeometry(w, h, d, 2, r);
}

/** Extrude a [z, y] outline across X (width), centred on x = 0. */
function profile(pts: [number, number][], width: number, bevel: number, holes: [number, number][][], seg: number): THREE.BufferGeometry {
  let outer = pts.map(([z, y]) => new THREE.Vector2(z, y));
  if (THREE.ShapeUtils.isClockWise(outer)) outer = outer.reverse();
  const s = new THREE.Shape(outer);
  for (const h of holes) {
    let hp = h.map(([z, y]) => new THREE.Vector2(z, y));
    if (!THREE.ShapeUtils.isClockWise(hp)) hp = hp.reverse();
    s.holes.push(new THREE.Path(hp));
  }
  const depth = Math.max(1e-4, width - 2 * bevel);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.9, bevelOffset: -bevel * 0.9, bevelSegments: seg, curveSegments: 8 });
  g.translate(0, 0, -depth / 2);
  // shape x -> gun z, shape y -> gun y, extrusion -> gun -x
  g.rotateY(-Math.PI / 2);
  return g;
}

/** Smooth closed outline through control points (Catmull-Rom), as [z, y]. */
function smoothOutline(pts: [number, number][], n = 48): [number, number][] {
  const c = new THREE.CatmullRomCurve3(pts.map(([z, y]) => new THREE.Vector3(z, y, 0)), true, 'centripetal');
  return c.getSpacedPoints(n).slice(0, -1).map((p) => [p.x, p.y]);
}

/** Rotate [z, y] points about the origin (rake a grip back by `a` radians). */
function rake(pts: [number, number][], a: number): [number, number][] {
  const c = Math.cos(a), s = Math.sin(a);
  return pts.map(([z, y]) => [z * c + y * s, y * c - z * s]);
}

/** A rounded-rectangle [z, y] outline. */
function rrect(z0: number, y0: number, z1: number, y1: number, r: number, n = 4): [number, number][] {
  const out: [number, number][] = [];
  const corners: [number, number, number][] = [
    [z1 - r, y0 + r, -Math.PI / 2],
    [z1 - r, y1 - r, 0],
    [z0 + r, y1 - r, Math.PI / 2],
    [z0 + r, y0 + r, Math.PI],
  ];
  for (const [cz, cy, a0] of corners) for (let i = 0; i <= n; i++) {
    const a = a0 + (i / n) * (Math.PI / 2);
    out.push([cz + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return out;
}

// ---------------------------------------------------------------- shared bits

function triggerGuard(k: Kit, z0: number, z1: number, y0: number, y1: number, w: number, f: Fin, t = 0.0045): void {
  const outer = rrect(z0, y0, z1, y1, 0.009);
  const inner = rrect(z0 + t, y0 + t, z1 - t, y1 + 0.004, 0.006).reverse();
  k.prof(outer, w, 0, f, 0.0012, [inner]);
}

function trigger(k: Kit, z: number, y0: number, y1: number, f: Fin): void {
  const h = y1 - y0;
  k.prof(
    [
      [z + 0.003, y1],
      [z + 0.0035, y1 - h * 0.35],
      [z + 0.001, y0 + h * 0.12],
      [z - 0.004, y0],
      [z - 0.003, y0 + h * 0.25],
      [z - 0.0005, y1 - h * 0.4],
      [z - 0.002, y1],
    ],
    0.0065,
    0,
    f,
    0.001,
  );
}

/** Picatinny-style rail along Z on top of y. */
function rail(k: Kit, z0: number, z1: number, y: number, w: number, f: Fin, x = 0, side: 'top' | 'left' | 'right' | 'bottom' = 'top'): void {
  const len = z1 - z0;
  const rot: V3 | undefined = side === 'top' ? undefined : side === 'bottom' ? [0, 0, Math.PI] : [0, 0, side === 'left' ? -Math.PI / 2 : Math.PI / 2];
  const place = (bx: number, by: number, bz: number, ww: number, hh: number, dd: number) => {
    // local (across, up) -> gun frame for the rail's side
    let gx = bx, gy = by;
    if (side === 'bottom') { gx = -bx; gy = -by; }
    else if (side === 'left') { gx = by; gy = -bx; }
    else if (side === 'right') { gx = -by; gy = bx; }
    k.box(ww, hh, dd, x + gx, y + gy, bz, f, 0.0008, rot);
  };
  place(0, 0.0025, (z0 + z1) / 2, w * 0.62, 0.005, len);
  const n = Math.floor(len / 0.01);
  for (let i = 0; i < n; i++) {
    const z = z0 + 0.0035 + i * 0.01;
    place(0, 0.0065, z + 0.0025, w, 0.0035, 0.0052);
  }
}

/** A cartridge along +Z: case, bullet. */
function cartridge(k: Kit, x: number, y: number, z: number, r: number, len: number, bullet: Fin = F.copper, cs: Fin = F.brass): void {
  k.cylZ(r, r, z, z + len * 0.68, x, y, cs, 10);
  k.lathe(
    [
      [0, len * 0.68 + len * 0.32],
      [r * 0.35, len * 0.68 + len * 0.3],
      [r * 0.8, len * 0.68 + len * 0.16],
      [r * 0.92, len * 0.68],
      [0.0001, len * 0.68],
    ].map(([a, b]) => [a, b + z] as [number, number]),
    x,
    y,
    bullet,
    10,
  );
}

// ---------------------------------------------------------------- the weapons

export interface Support {
  /** Centre of the support hand's fist (gun frame). */
  c: V3;
  /** Its fingers and thumb directions (gun frame). */
  f: V3;
  t: V3;
}

export type HoldClass = 'pistol' | 'long' | 'heavy' | 'launcher' | 'bat' | 'knife';

export interface WeaponModel {
  id: HeldId;
  cls: HoldClass;
  body: THREE.BufferGeometry;
  /** Animated part and how it moves. */
  moving?: { geo: THREE.BufferGeometry; kind: 'slide' | 'pump' | 'cylinder' | 'barrels'; axis?: V3 };
  /** Grip rake (radians): how far the grip leans back from square to the bore. */
  rake: number;
  /** Height of the sight line above the grip (gun frame y). */
  sightY: number;
  /** Butt plate (gun frame z, negative) for shouldered weapons. */
  butt: number;
  support: Support | null;
  muzzle: V3;
  /** Ejection port and the kind of case thrown out (null: none). */
  eject: V3 | null;
  casing: 'pistol' | 'rifle' | 'shell' | 'big' | null;
}

function pistol(): WeaponModel {
  const k = new Kit();
  const rk = 0.3;
  // frame: dust cover, rail, grip with stippling and finger grooves
  k.box(0.022, 0.017, 0.105, 0, 0.034, 0.078, F.poly, 0.004);
  for (const z of [0.086, 0.1, 0.114]) k.box(0.019, 0.0035, 0.006, 0, 0.0245, z, F.poly, 0.0008);
  k.box(0.0225, 0.014, 0.075, 0, 0.037, -0.012, F.poly, 0.004);
  const grip = rake(
    smoothOutline([
      [0.021, 0.034],
      [0.024, 0.016],
      [0.02, 0.005],
      [0.024, -0.008],
      [0.02, -0.02],
      [0.024, -0.033],
      [0.022, -0.062],
      [0.0, -0.066],
      [-0.025, -0.064],
      [-0.027, -0.03],
      [-0.028, 0.005],
      [-0.031, 0.026],
      [-0.045, 0.036],
      [-0.033, 0.043],
      [0.0, 0.04],
    ]),
    rk,
  );
  k.prof(grip, 0.029, 0, F.polyGrip, 0.0045, [], 0, 3);
  // magazine floor plate
  const fp = new THREE.BoxGeometry(0.03, 0.007, 0.05);
  fp.translate(0, -0.069, -0.002);
  fp.rotateX(rk);
  k.geo(fp, F.poly);
  triggerGuard(k, 0.014, 0.07, 0.0, 0.031, 0.011, F.poly);
  trigger(k, 0.032, 0.006, 0.03, F.poly);
  // controls
  k.box(0.002, 0.005, 0.02, 0.0122, 0.041, 0.012, F.nitride, 0.0008);
  k.box(0.004, 0.008, 0.007, 0.0115, 0.027, 0.017, F.poly, 0.001);
  k.box(0.0018, 0.004, 0.009, 0.0121, 0.039, 0.04, F.nitride, 0.0006);
  const body = k.build();
  // slide (moves)
  const s = new Kit();
  s.box(0.0235, 0.03, 0.186, 0, 0.058, 0.045, F.nitride, 0.0035);
  for (let i = 0; i < 8; i++) s.box(0.0247, 0.021, 0.0012, 0, 0.056, -0.044 + i * 0.0034, F.parkDark, 0.0004);
  for (let i = 0; i < 4; i++) s.box(0.0247, 0.018, 0.0012, 0, 0.055, 0.112 + i * 0.0034, F.parkDark, 0.0004);
  // ejection port with the barrel hood showing through
  s.box(0.0012, 0.011, 0.042, -0.0117, 0.065, 0.03, F.black, 0.0004);
  s.box(0.012, 0.0014, 0.044, 0, 0.0731, 0.03, F.bare, 0.0005);
  // sights: front post, rear notch, dots
  s.box(0.0034, 0.0065, 0.0045, 0, 0.0762, 0.126, F.nitride, 0.0008);
  s.box(0.0018, 0.0018, 0.0006, 0, 0.0775, 0.1286, F.tritium, 0);
  for (const sx of [-1, 1]) {
    s.box(0.0072, 0.0068, 0.0085, sx * 0.0067, 0.0763, -0.037, F.nitride, 0.0009);
    s.box(0.0016, 0.0016, 0.0006, sx * 0.0058, 0.0775, -0.0414, F.tritium, 0);
  }
  // muzzle: barrel crown and bore
  s.cylZ(0.0062, 0.0062, 0.134, 0.1385, 0, 0.058, F.bare, 16);
  s.cylZ(0.0045, 0.0045, 0.135, 0.1392, 0, 0.058, F.bore, 12);
  return {
    id: 'pistol', cls: 'pistol', body, moving: { geo: s.build(), kind: 'slide' }, rake: rk, sightY: 0.078, butt: 0,
    support: { c: [0.014, -0.012, 0.022], f: [0, -0.7, 0.7], t: [0, 0.7, 0.7] },
    muzzle: [0, 0.058, 0.14], eject: [-0.013, 0.066, 0.03], casing: 'pistol',
  };
}

function revolver(): WeaponModel {
  const k = new Kit();
  const rk = 0.36;
  const by = 0.06;
  // barrel with full underlug and top rib
  k.cylZ(0.0088, 0.0088, 0.05, 0.215, 0, by, F.stainless, 20);
  k.box(0.0165, 0.017, 0.163, 0, by - 0.012, 0.133, F.stainless, 0.006);
  k.box(0.0105, 0.006, 0.165, 0, by + 0.009, 0.132, F.stainless, 0.002);
  k.prof([[0.2, by + 0.012], [0.213, by + 0.012], [0.213, by + 0.021], [0.205, by + 0.021]], 0.004, 0, F.stainless, 0.0006);
  k.box(0.0032, 0.003, 0.006, 0, by + 0.0215, 0.208, F.tritium, 0.0005);
  k.cylZ(0.0058, 0.0058, 0.2145, 0.2155, 0, by, F.bore, 12);
  // frame around the cylinder window
  k.box(0.02, 0.01, 0.07, 0, by + 0.019, 0.022, F.stainless, 0.003); // top strap
  k.box(0.022, 0.016, 0.065, 0, 0.028, 0.02, F.stainless, 0.003);
  k.box(0.0255, 0.052, 0.022, 0, 0.05, -0.012, F.stainless, 0.004); // recoil shield
  k.box(0.022, 0.05, 0.012, 0, 0.051, 0.055, F.stainless, 0.003);
  // rear sight and hammer
  k.box(0.012, 0.005, 0.014, 0, by + 0.026, -0.004, F.blued, 0.001);
  k.prof([[-0.024, 0.062], [-0.018, 0.066], [-0.022, 0.08], [-0.04, 0.09], [-0.043, 0.086], [-0.03, 0.074], [-0.032, 0.062]], 0.007, 0, F.stainless, 0.001);
  k.box(0.004, 0.007, 0.01, 0.0125, 0.052, -0.004, F.stainless, 0.0012); // latch
  triggerGuard(k, 0.0, 0.052, 0.002, 0.03, 0.0095, F.stainless, 0.004);
  trigger(k, 0.022, 0.006, 0.03, F.stainless);
  // wooden grip with finger grooves and a steel frame strap
  const grip = rake(
    smoothOutline([
      [0.012, 0.03],
      [0.019, 0.012],
      [0.015, 0.0],
      [0.02, -0.013],
      [0.016, -0.026],
      [0.021, -0.04],
      [0.017, -0.068],
      [-0.006, -0.074],
      [-0.03, -0.068],
      [-0.033, -0.02],
      [-0.036, 0.02],
      [-0.03, 0.04],
      [-0.01, 0.042],
    ]),
    rk,
  );
  k.prof(grip, 0.034, 0, F.walnutY, 0.007, [], 0, 3);
  const strap = rake([[-0.03, 0.03], [-0.026, 0.045], [-0.013, 0.05], [-0.014, 0.036]], rk);
  k.prof(strap, 0.02, 0, F.stainless, 0.002);
  const body = k.build();
  // cylinder (rotates about its own axis; built around the origin)
  const c = new Kit();
  const cr = 0.0215;
  c.cylZ(cr, cr, 0.004, 0.05, 0, 0, F.stainless, 36);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const ax = Math.sin(a) * 0.0142, ay = Math.cos(a) * 0.0142;
    c.cylZ(0.0058, 0.0058, 0.0495, 0.0504, ax, ay, F.bore, 12);
    c.cylZ(0.0062, 0.0062, 0.0034, 0.0042, ax, ay, F.brass, 12);
    const fa = a + Math.PI / 6;
    c.box(0.006, 0.0025, 0.03, Math.sin(fa) * (cr - 0.0006), Math.cos(fa) * (cr - 0.0006), 0.026, F.parkDark, 0.0012, [0, 0, -fa]);
  }
  c.cylZ(0.004, 0.004, 0.05, 0.056, 0, 0, F.stainless, 10);
  return {
    id: 'revolver', cls: 'pistol', body, moving: { geo: c.build(), kind: 'cylinder', axis: [0, by - 0.0142, 0] }, rake: rk, sightY: 0.088, butt: 0,
    support: { c: [0.015, -0.014, 0.02], f: [0, -0.7, 0.7], t: [0, 0.7, 0.7] },
    muzzle: [0, by, 0.216], eject: null, casing: null,
  };
}

function smg(): WeaponModel {
  const k = new Kit();
  const rk = 0.26;
  const by = 0.066;
  // receiver: upper and lower
  k.box(0.034, 0.038, 0.26, 0, by + 0.002, 0.06, F.park, 0.005);
  k.box(0.03, 0.024, 0.15, 0, 0.032, 0.035, F.poly, 0.004);
  rail(k, -0.06, 0.17, by + 0.021, 0.02, F.anod);
  // barrel shroud with holes, muzzle
  k.cylZ(0.0135, 0.0135, 0.19, 0.27, 0, by, F.park, 20);
  for (let i = 0; i < 5; i++) for (const a of [0.6, -0.6, 2.4, -2.4]) k.box(0.0001 + 0.004, 0.004, 0.009, Math.sin(a) * 0.0134, by + Math.cos(a) * 0.0134, 0.2 + i * 0.014, F.black, 0.0015, [0, 0, -a]);
  k.cylZ(0.009, 0.009, 0.27, 0.288, 0, by, F.blued, 14);
  k.cylZ(0.0045, 0.0045, 0.288, 0.2885, 0, by, F.bore, 10);
  // sights
  k.box(0.004, 0.012, 0.006, 0, by + 0.034, 0.16, F.park, 0.001);
  k.box(0.018, 0.012, 0.004, 0, by + 0.034, 0.168, F.park, 0.001);
  const ring = new THREE.TorusGeometry(0.006, 0.0018, 6, 16);
  ring.translate(0, by + 0.036, -0.04);
  k.geo(ring, F.park);
  k.box(0.016, 0.008, 0.012, 0, by + 0.027, -0.04, F.park, 0.001);
  // charging handle on the left, ejection port on the right
  k.cylX(0.004, 0.017, 0.03, by + 0.008, 0.12, F.blued);
  k.box(0.001, 0.014, 0.045, -0.0172, by + 0.003, 0.07, F.black, 0.0004);
  // magazine well and a straight stick magazine
  k.box(0.03, 0.04, 0.052, 0, 0.008, 0.085, F.poly, 0.004);
  k.box(0.024, 0.17, 0.036, 0, -0.085, 0.088, F.park, 0.003, [0.06, 0, 0]);
  k.box(0.027, 0.008, 0.04, 0, -0.17, 0.093, F.poly, 0.002, [0.06, 0, 0]);
  triggerGuard(k, 0.012, 0.06, 0.003, 0.03, 0.012, F.poly);
  trigger(k, 0.03, 0.007, 0.03, F.blued);
  const grip = rake(smoothOutline([[0.018, 0.03], [0.022, 0.0], [0.018, -0.02], [0.022, -0.04], [0.019, -0.075], [-0.024, -0.075], [-0.026, -0.03], [-0.028, 0.025], [-0.035, 0.034], [0.0, 0.036]]), rk);
  k.prof(grip, 0.03, 0, F.polyGrip, 0.005);
  k.box(0.006, 0.006, 0.012, 0.016, 0.034, -0.01, F.blued, 0.001, [0, 0, 0]); // selector
  // collapsed wire stock
  for (const sx of [-1, 1]) k.cylZ(0.0035, 0.0035, -0.2, -0.065, sx * 0.019, by - 0.004, F.blued, 8);
  k.prof([[-0.2, by + 0.025], [-0.194, by + 0.025], [-0.19, -0.03], [-0.202, -0.035], [-0.21, by + 0.02]], 0.05, 0, F.blued, 0.003);
  k.box(0.046, 0.09, 0.01, 0, by - 0.022, -0.207, F.rubber, 0.003);
  return {
    id: 'smg', cls: 'long', body: k.build(), rake: rk, sightY: by + 0.036, butt: -0.212,
    support: { c: [0.002, -0.03, 0.09], f: [-0.25, 0, 1], t: [0, 1, 0] },
    muzzle: [0, by, 0.29], eject: [-0.018, by + 0.004, 0.07], casing: 'pistol',
  };
}

function pumpShotgun(): WeaponModel {
  const k = new Kit();
  const rk = 0.5;
  const by = 0.075;
  // receiver
  k.box(0.033, 0.054, 0.19, 0, by - 0.014, 0.09, F.blued, 0.007);
  k.box(0.0012, 0.02, 0.062, -0.0166, by - 0.006, 0.115, F.black, 0.0005);
  k.box(0.0006, 0.012, 0.03, -0.0172, by - 0.006, 0.11, F.bare, 0.0003);
  k.box(0.02, 0.0012, 0.07, 0, by - 0.041, 0.12, F.black, 0.0004);
  // barrel with vent rib and bead, magazine tube, clamp
  k.cylZ(0.0118, 0.0118, 0.18, 0.66, 0, by, F.blued, 22);
  k.cylZ(0.0094, 0.0094, 0.6595, 0.661, 0, by, F.bore, 12);
  k.box(0.007, 0.003, 0.47, 0, by + 0.0135, 0.42, F.blued, 0.001);
  for (let i = 0; i < 22; i++) k.box(0.004, 0.004, 0.006, 0, by + 0.011, 0.195 + i * 0.021, F.blued, 0.0008);
  const bead = new THREE.SphereGeometry(0.0024, 10, 8);
  bead.translate(0, by + 0.017, 0.65);
  k.geo(bead, F.brass);
  k.cylZ(0.0105, 0.0105, 0.17, 0.6, 0, by - 0.024, F.blued, 18);
  k.cylZ(0.011, 0.0095, 0.6, 0.612, 0, by - 0.024, F.bare, 18);
  k.box(0.026, 0.05, 0.016, 0, by - 0.011, 0.585, F.blued, 0.005);
  // trigger group
  triggerGuard(k, 0.02, 0.085, 0.006, 0.036, 0.013, F.parkDark);
  trigger(k, 0.043, 0.01, 0.036, F.parkDark);
  k.cylX(0.003, -0.012, 0.012, 0.03, 0.09, F.blued, 8);
  // wooden stock with a semi pistol grip, recoil pad
  const stock = smoothOutline([
    [0.0, by + 0.012],
    [-0.08, by - 0.002],
    [-0.31, by - 0.006],
    [-0.322, by - 0.02],
    [-0.324, -0.085],
    [-0.31, -0.094],
    [-0.21, -0.068],
    [-0.11, -0.048],
    [-0.05, -0.045],
    [-0.022, -0.026],
    [-0.006, 0.006],
    [0.012, 0.03],
    [0.02, 0.044],
    [0.012, by - 0.006],
  ], 64);
  k.prof(stock, 0.038, 0, F.walnut, 0.009, [], 0, 3);
  // checkering on the grip
  const chk = rake([[-0.035, -0.032], [-0.008, 0.008], [0.004, 0.025], [-0.02, 0.03], [-0.045, -0.01]], 0);
  k.prof(chk, 0.0385, 0, F.walnutCheck, 0.002);
  k.box(0.038, 0.163, 0.02, 0, -0.012, -0.333, F.rubber, 0.005);
  const body = k.build();
  // pump (moves along the magazine tube)
  const p = new Kit();
  p.cylZ(0.0215, 0.0215, 0.26, 0.45, 0, by - 0.024, F.walnut, 24);
  for (let i = 0; i < 9; i++) p.cylZ(0.0222, 0.0222, 0.285 + i * 0.016, 0.292 + i * 0.016, 0, by - 0.024, F.walnut, 24, true);
  p.cylZ(0.019, 0.0215, 0.452, 0.458, 0, by - 0.024, F.walnut, 24);
  return {
    id: 'shotgun', cls: 'long', body, moving: { geo: p.build(), kind: 'pump' }, rake: rk, sightY: by + 0.017, butt: -0.343,
    support: { c: [0.002, by - 0.03, 0.31], f: [-1, 0.15, 0], t: [0, 0, 1] },
    muzzle: [0, by, 0.662], eject: [-0.018, by - 0.004, 0.11], casing: 'shell',
  };
}

function autoShotgun(): WeaponModel {
  const k = new Kit();
  const rk = 0.27;
  const by = 0.07;
  // receiver and a big rotary drum ahead of the trigger
  k.box(0.04, 0.06, 0.18, 0, by - 0.006, 0.02, F.park, 0.006);
  k.cylZ(0.082, 0.082, 0.07, 0.165, 0, by - 0.035, F.parkDark, 40);
  k.cylZ(0.084, 0.084, 0.075, 0.082, 0, by - 0.035, F.park, 40);
  k.cylZ(0.084, 0.084, 0.153, 0.16, 0, by - 0.035, F.park, 40);
  k.cylZ(0.018, 0.018, 0.165, 0.172, 0, by - 0.035, F.bare, 16);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    k.box(0.012, 0.003, 0.07, Math.sin(a) * 0.0822, by - 0.035 + Math.cos(a) * 0.0822, 0.118, F.park, 0.001, [0, 0, -a]);
  }
  // winding key on the drum face
  k.box(0.04, 0.008, 0.006, 0, by - 0.035, 0.176, F.bare, 0.002);
  // barrel in a perforated shroud, front grip
  k.cylZ(0.0125, 0.0125, 0.165, 0.5, 0, by, F.blued, 18);
  k.box(0.036, 0.036, 0.26, 0, by, 0.32, F.park, 0.006);
  for (let i = 0; i < 8; i++) for (const sx of [-1, 1]) k.cylX(0.0055, sx > 0 ? 0.0175 : -0.0182, sx > 0 ? 0.0182 : -0.0175, by, 0.215 + i * 0.03, F.black, 10);
  for (let i = 0; i < 8; i++) k.box(0.007, 0.0008, 0.012, 0, by + 0.0181, 0.215 + i * 0.03, F.black, 0.0003);
  k.cylZ(0.0098, 0.0098, 0.4995, 0.5005, 0, by, F.bore, 12);
  k.box(0.042, 0.03, 0.016, 0, by, 0.49, F.park, 0.004);
  const fg = smoothOutline([[0.018, 0.0], [0.016, -0.06], [0.012, -0.1], [-0.016, -0.1], [-0.02, -0.06], [-0.018, 0.0]]);
  k.prof(fg.map(([z, y]) => [z + 0.33, y + by - 0.016] as [number, number]), 0.03, 0, F.polyGrip, 0.006);
  rail(k, -0.06, 0.1, by + 0.024, 0.02, F.anod);
  // sights: a ghost ring and a post
  const gr = new THREE.TorusGeometry(0.0055, 0.002, 6, 16);
  gr.translate(0, by + 0.042, -0.03);
  k.geo(gr, F.blued);
  k.box(0.012, 0.012, 0.006, 0, by + 0.033, -0.03, F.blued, 0.001);
  k.box(0.003, 0.013, 0.005, 0, by + 0.024, 0.45, F.blued, 0.001);
  k.box(0.0012, 0.022, 0.05, -0.0202, by + 0.004, 0.03, F.black, 0.0004);
  triggerGuard(k, 0.008, 0.06, 0.0, 0.034, 0.014, F.poly);
  trigger(k, 0.028, 0.006, 0.034, F.blued);
  const grip = rake(smoothOutline([[0.018, 0.032], [0.022, 0.0], [0.018, -0.02], [0.022, -0.04], [0.019, -0.075], [-0.024, -0.075], [-0.026, -0.03], [-0.028, 0.025], [-0.035, 0.034], [0.0, 0.036]]), rk);
  k.prof(grip, 0.031, 0, F.polyGrip, 0.005);
  // folding skeleton stock (deployed)
  for (const sy of [by + 0.02, by - 0.04]) k.box(0.012, 0.012, 0.26, 0, sy, -0.2, F.blued, 0.004, [sy > by ? 0 : -0.05, 0, 0]);
  k.prof([[-0.32, by + 0.032], [-0.31, by + 0.032], [-0.31, -0.07], [-0.33, -0.08]], 0.03, 0, F.blued, 0.003);
  k.box(0.036, 0.14, 0.018, 0, by - 0.035, -0.33, F.rubber, 0.005);
  return {
    id: 'autoshotgun', cls: 'long', body: k.build(), rake: rk, sightY: by + 0.042, butt: -0.34,
    support: { c: [0.002, by - 0.06, 0.33], f: [-0.25, 0, 1], t: [0, 1, 0] },
    muzzle: [0, by, 0.502], eject: [-0.021, by + 0.006, 0.03], casing: 'shell',
  };
}

function rifle(): WeaponModel {
  const k = new Kit();
  const rk = 0.3;
  const by = 0.072;
  // lower receiver, flared magwell
  k.box(0.024, 0.036, 0.19, 0, 0.035, 0.058, F.anod, 0.003);
  k.prof([[0.065, 0.05], [0.14, 0.05], [0.142, 0.0], [0.135, -0.022], [0.07, -0.022], [0.06, 0.0]], 0.028, 0, F.anod, 0.002);
  // curved magazine
  const mag = smoothOutline([
    [0.075, -0.02],
    [0.134, -0.02],
    [0.142, -0.08],
    [0.158, -0.145],
    [0.178, -0.2],
    [0.18, -0.208],
    [0.117, -0.215],
    [0.112, -0.205],
    [0.094, -0.145],
    [0.08, -0.08],
  ], 40);
  k.prof(mag, 0.022, 0, F.polyFde, 0.0025);
  for (let i = 0; i < 5; i++) k.box(0.0225, 0.004, 0.045, 0, -0.07 - i * 0.022, 0.11 + i * 0.008, F.polyFde, 0.0012, [-0.15 - i * 0.03, 0, 0]);
  // upper receiver, rail, ejection port, forward assist, charging handle
  k.box(0.026, 0.034, 0.2, 0, by - 0.004, 0.06, F.anod, 0.004);
  rail(k, -0.04, 0.48, by + 0.013, 0.021, F.anod);
  k.box(0.0012, 0.014, 0.05, -0.0131, by - 0.002, 0.07, F.parkDark, 0.0004);
  k.box(0.004, 0.006, 0.012, -0.015, by + 0.007, 0.036, F.anod, 0.0015);
  k.cylX(0.0055, -0.024, -0.012, by + 0.004, 0.0, F.anod, 12);
  k.box(0.03, 0.008, 0.012, 0, by + 0.012, -0.045, F.anod, 0.002);
  // handguard with slots, gas block, barrel and a slotted flash hider
  k.cylZ(0.022, 0.022, 0.16, 0.47, 0, by, F.anod, 8);
  for (let i = 0; i < 6; i++)
    for (const a of [Math.PI / 2, -Math.PI / 2, Math.PI, Math.PI * 0.75, -Math.PI * 0.75]) k.box(0.0008 + 0.006, 0.0022, 0.03, Math.sin(a) * 0.0205, by + Math.cos(a) * 0.0205, 0.19 + i * 0.045, F.black, 0.0009, [0, 0, -a]);
  k.cylZ(0.0085, 0.0085, 0.47, 0.56, 0, by, F.park, 16);
  k.cylZ(0.0112, 0.0112, 0.56, 0.615, 0, by, F.park, 16);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.5;
    k.box(0.0018, 0.004, 0.035, Math.sin(a) * 0.011, by + Math.cos(a) * 0.011, 0.598, F.black, 0.0006, [0, 0, -a]);
  }
  k.cylZ(0.0045, 0.0045, 0.6148, 0.6155, 0, by, F.bore, 10);
  // buffer tube, adjustable stock, latch, pad
  k.cylZ(0.0155, 0.0155, -0.24, -0.03, 0, by - 0.002, F.anod, 16);
  k.prof(
    smoothOutline([[-0.15, by + 0.02], [-0.26, by + 0.028], [-0.272, by + 0.02], [-0.272, -0.03], [-0.262, -0.045], [-0.22, -0.02], [-0.17, by - 0.03], [-0.15, by - 0.024]]),
    0.042,
    0,
    F.polyFde,
    0.006,
  );
  k.box(0.042, 0.13, 0.016, 0, by - 0.015, -0.279, F.rubber, 0.004);
  // pistol grip, trigger guard, controls
  const grip = rake(smoothOutline([[0.02, 0.03], [0.022, 0.0], [0.02, -0.03], [0.023, -0.06], [0.018, -0.084], [-0.028, -0.08], [-0.03, -0.02], [-0.03, 0.02], [-0.038, 0.032], [0.0, 0.034]]), rk);
  k.prof(grip, 0.029, 0, F.polyFdeGrip, 0.005);
  triggerGuard(k, 0.022, 0.074, 0.006, 0.026, 0.012, F.anod);
  trigger(k, 0.04, 0.01, 0.03, F.parkDark);
  k.box(0.004, 0.012, 0.016, 0.014, 0.042, 0.012, F.anod, 0.001); // selector
  k.box(0.004, 0.006, 0.008, -0.013, 0.036, 0.09, F.anod, 0.001); // mag release
  k.box(0.0025, 0.016, 0.01, 0.0132, 0.04, 0.072, F.anod, 0.0008); // bolt catch
  // a compact reflex sight on the rail
  const sy = by + 0.048;
  k.box(0.024, 0.009, 0.05, 0, by + 0.024, 0.07, F.anod, 0.002);
  k.box(0.032, 0.036, 0.016, 0, sy, 0.05, F.anod, 0.005);
  for (const sx of [-1, 1]) k.box(0.004, 0.034, 0.034, sx * 0.0145, sy + 0.002, 0.075, F.anod, 0.0015);
  k.box(0.032, 0.004, 0.034, 0, sy + 0.019, 0.075, F.anod, 0.0015);
  k.box(0.025, 0.026, 0.0016, 0, sy + 0.002, 0.09, F.glass, 0.0005);
  k.box(0.008, 0.006, 0.008, -0.019, sy + 0.004, 0.055, F.anod, 0.0015);
  // folded back-up front sight
  k.box(0.012, 0.008, 0.03, 0, by + 0.02, 0.45, F.anod, 0.002);
  return {
    id: 'rifle', cls: 'long', body: k.build(), rake: rk, sightY: sy + 0.002, butt: -0.287,
    support: { c: [0.002, by - 0.008, 0.25], f: [-1, 0.15, 0], t: [0, 0, 1] },
    muzzle: [0, by, 0.617], eject: [-0.016, by - 0.002, 0.07], casing: 'rifle',
  };
}

function lmg(): WeaponModel {
  const k = new Kit();
  const rk = 0.3;
  const by = 0.082;
  // receiver box, feed cover, feed tray
  k.box(0.052, 0.078, 0.33, 0, 0.066, 0.08, F.park, 0.006);
  k.box(0.05, 0.026, 0.16, 0, 0.118, 0.06, F.park, 0.006);
  rail(k, -0.01, 0.13, 0.131, 0.021, F.park);
  k.box(0.02, 0.02, 0.024, 0, 0.148, 0.0, F.park, 0.002); // rear sight
  k.box(0.006, 0.02, 0.05, 0.027, 0.098, 0.07, F.parkDark, 0.002); // feed tray lip
  k.box(0.0012, 0.02, 0.06, -0.0262, 0.06, 0.09, F.black, 0.0004);
  k.cylX(0.006, -0.04, -0.026, 0.085, 0.13, F.park, 12); // charging handle
  // heavy barrel, perforated heat shield, carry handle, gas tube, folded bipod, flash hider
  k.cylZ(0.0135, 0.0135, 0.245, 0.72, 0, by, F.parkDark, 20);
  k.box(0.042, 0.028, 0.23, 0, by + 0.012, 0.37, F.park, 0.006);
  for (let i = 0; i < 9; i++) for (const sx of [-1, 0, 1]) {
    if (sx === 0) k.box(0.009, 0.0008, 0.012, 0, by + 0.0262, 0.27 + i * 0.024, F.black, 0.0003);
    else k.box(0.0008, 0.01, 0.012, sx * 0.0211, by + 0.014, 0.27 + i * 0.024, F.black, 0.0003);
  }
  k.tube([[0, 0.12, 0.28], [0, 0.165, 0.31], [0, 0.17, 0.36], [0, 0.165, 0.41], [0, by + 0.026, 0.44]], 0.0065, F.parkDark, 24, 8);
  k.cylZ(0.009, 0.009, 0.245, 0.57, 0, by - 0.03, F.park, 12);
  k.box(0.034, 0.04, 0.02, 0, by - 0.015, 0.58, F.park, 0.004);
  for (const sx of [-1, 1]) {
    k.cylZ(0.006, 0.005, 0.3, 0.57, sx * 0.012, by - 0.048, F.parkDark, 10);
    k.box(0.012, 0.004, 0.02, sx * 0.012, by - 0.052, 0.3, F.rubber, 0.0015);
  }
  k.lathe([[0.0001, 0.78], [0.012, 0.78], [0.016, 0.765], [0.013, 0.72], [0.0001, 0.72]], 0, by, F.parkDark, 16);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    k.box(0.0022, 0.005, 0.042, Math.sin(a) * 0.0145, by + Math.cos(a) * 0.0145, 0.757, F.black, 0.0006, [0, 0, -a]);
  }
  k.cylZ(0.005, 0.005, 0.7795, 0.7805, 0, by, F.bore, 10);
  // grip, trigger guard, stock
  const grip = rake(smoothOutline([[0.02, 0.03], [0.023, 0.0], [0.02, -0.03], [0.023, -0.06], [0.018, -0.086], [-0.028, -0.082], [-0.031, -0.02], [-0.031, 0.022], [-0.04, 0.032], [0.0, 0.034]]), rk);
  k.prof(grip, 0.031, 0, F.polyGrip, 0.005);
  triggerGuard(k, 0.024, 0.095, 0.004, 0.03, 0.016, F.poly, 0.005);
  trigger(k, 0.045, 0.01, 0.03, F.parkDark);
  k.prof(
    smoothOutline([[-0.08, 0.1], [-0.22, 0.1], [-0.33, 0.098], [-0.345, 0.09], [-0.345, -0.035], [-0.325, -0.042], [-0.24, -0.01], [-0.15, 0.022], [-0.08, 0.03]]),
    0.046,
    0,
    F.poly,
    0.008,
  );
  k.prof(rrect(-0.28, 0.01, -0.16, 0.065, 0.02).reverse(), 0.048, 0, F.parkDark, 0.002); // thumbhole shadow
  k.box(0.046, 0.14, 0.018, 0, 0.03, -0.354, F.rubber, 0.005);
  // ammunition box (soft pouch look) under the left of the receiver
  k.box(0.07, 0.11, 0.13, 0.03, -0.035, 0.115, F.polyOd, 0.012);
  k.box(0.072, 0.012, 0.134, 0.03, 0.017, 0.115, F.odDark, 0.004);
  k.box(0.072, 0.03, 0.004, 0.03, -0.035, 0.181, F.odDark, 0.0015);
  // the belt: rounds and links from the box up into the feed tray
  const belt: V3[] = [[0.05, 0.03, 0.11], [0.064, 0.055, 0.11], [0.06, 0.082, 0.105], [0.04, 0.1, 0.1], [0.026, 0.104, 0.098]];
  const curve = new THREE.CatmullRomCurve3(belt.map((p) => new THREE.Vector3(...p)));
  const n = 9;
  for (let i = 0; i < n; i++) {
    const p = curve.getPointAt(i / (n - 1));
    cartridge(k, p.x, p.y, p.z - 0.03, 0.0049, 0.07);
    k.box(0.014, 0.014, 0.012, p.x, p.y, p.z - 0.024, F.parkDark, 0.003);
  }
  return {
    id: 'lmg', cls: 'long', body: k.build(), rake: rk, sightY: 0.158, butt: -0.363,
    support: { c: [0.002, by - 0.012, 0.27], f: [-1, 0.15, 0], t: [0, 0, 1] },
    muzzle: [0, by, 0.782], eject: [-0.005, 0.03, 0.1], casing: 'rifle',
  };
}

function sniper(): WeaponModel {
  const k = new Kit();
  const rk = 0.22;
  const by = 0.085;
  // receiver / chassis
  k.box(0.052, 0.068, 0.36, 0, by - 0.008, 0.13, F.earth, 0.006);
  rail(k, -0.06, 0.32, by + 0.026, 0.026, F.earth);
  k.box(0.0012, 0.022, 0.09, -0.0266, by - 0.002, 0.07, F.black, 0.0004);
  // bolt handle
  k.cylX(0.004, -0.06, -0.026, by - 0.006, -0.02, F.bare, 10);
  const knob = new THREE.SphereGeometry(0.0095, 14, 10);
  knob.translate(-0.064, by - 0.012, -0.02);
  k.geo(knob, F.blued);
  // fluted heavy barrel and a big muzzle brake
  k.cylZ(0.0165, 0.0155, 0.31, 1.05, 0, by, F.parkDark, 24);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    k.box(0.004, 0.0015, 0.45, Math.sin(a) * 0.0158, by + Math.cos(a) * 0.0158, 0.6, F.black, 0.0006, [0, 0, -a]);
  }
  k.box(0.052, 0.042, 0.11, 0, by, 1.1, F.parkDark, 0.008);
  for (let i = 0; i < 3; i++) for (const sx of [-1, 1]) k.box(0.0012, 0.028, 0.018, sx * 0.0262, by, 1.068 + i * 0.03, F.black, 0.0004);
  k.cylZ(0.0075, 0.0075, 1.1545, 1.1555, 0, by, F.bore, 12);
  // magazine, grip, trigger guard
  k.box(0.042, 0.07, 0.15, 0, by - 0.075, 0.13, F.parkDark, 0.004);
  const grip = rake(smoothOutline([[0.02, 0.035], [0.024, 0.0], [0.02, -0.03], [0.024, -0.06], [0.019, -0.085], [-0.03, -0.082], [-0.032, -0.02], [-0.032, 0.022], [-0.04, 0.036], [0.0, 0.038]]), rk);
  k.prof(grip, 0.032, 0, F.polyGrip, 0.005);
  triggerGuard(k, 0.022, 0.075, 0.006, 0.042, 0.014, F.earth, 0.005);
  trigger(k, 0.04, 0.012, 0.042, F.parkDark);
  // forend under the barrel, folded bipod
  k.box(0.06, 0.05, 0.3, 0, by - 0.012, 0.44, F.earth, 0.01);
  for (const sx of [-1, 1]) k.cylZ(0.0065, 0.0055, 0.6, 0.92, sx * 0.016, by - 0.04, F.parkDark, 10);
  k.box(0.05, 0.02, 0.03, 0, by - 0.035, 0.6, F.parkDark, 0.004);
  // skeleton stock with cheek riser, monopod, pad
  k.prof(
    smoothOutline([[-0.05, by + 0.02], [-0.18, by + 0.04], [-0.35, by + 0.04], [-0.37, by + 0.02], [-0.37, -0.1], [-0.35, -0.11], [-0.3, -0.075], [-0.22, -0.02], [-0.12, 0.01], [-0.05, 0.0]]),
    0.044,
    0,
    F.earth,
    0.008,
    [smoothOutline([[-0.13, by - 0.02], [-0.3, by - 0.01], [-0.31, -0.04], [-0.23, -0.01], [-0.15, 0.03]])],
  );
  k.box(0.04, 0.03, 0.17, 0, by + 0.058, -0.26, F.earth, 0.008);
  k.cylY(0.007, 0.007, -0.12, -0.04, 0, -0.31, F.parkDark, 10);
  k.box(0.04, 0.008, 0.03, 0, -0.124, -0.31, F.rubber, 0.003);
  k.box(0.046, 0.16, 0.02, 0, -0.025, -0.38, F.rubber, 0.006);
  // the scope: rings, tube, bells, turrets, glass
  const sy = by + 0.085;
  for (const z of [0.02, 0.22]) {
    k.box(0.038, 0.03, 0.022, 0, by + 0.045, z, F.anod, 0.003);
    const ringG = new THREE.TorusGeometry(0.0195, 0.004, 8, 24);
    ringG.translate(0, sy, z);
    k.geo(ringG, F.anod);
  }
  k.cylZ(0.017, 0.017, -0.03, 0.27, 0, sy, F.anod, 28);
  k.cylZ(0.017, 0.029, 0.27, 0.33, 0, sy, F.anod, 28);
  k.cylZ(0.029, 0.029, 0.33, 0.39, 0, sy, F.anod, 28);
  k.cylZ(0.0295, 0.0295, 0.375, 0.39, 0, sy, F.knurl, 28);
  k.cylZ(0.0215, 0.017, -0.075, -0.03, 0, sy, F.anod, 28);
  k.cylZ(0.022, 0.022, -0.1, -0.075, 0, sy, F.knurl, 28);
  k.cylZ(0.0225, 0.0225, -0.108, -0.1, 0, sy, F.rubber, 28);
  k.cylZ(0.026, 0.026, 0.383, 0.3835, 0, sy, F.glass, 28);
  k.cylZ(0.019, 0.019, -0.104, -0.1035, 0, sy, F.glass, 24);
  k.cylY(0.015, 0.015, sy + 0.015, sy + 0.04, 0, 0.12, F.knurl, 24);
  k.cylY(0.016, 0.016, sy + 0.01, sy + 0.017, 0, 0.12, F.anod, 24);
  k.cylX(0.014, -0.042, -0.015, sy, 0.12, F.knurl, 24);
  k.cylX(0.016, 0.015, 0.04, sy, 0.12, F.knurl, 24);
  k.box(0.04, 0.03, 0.06, 0, sy, 0.12, F.anod, 0.008);
  return {
    id: 'sniper', cls: 'long', body: k.build(), rake: rk, sightY: sy, butt: -0.39,
    support: { c: [0.002, by - 0.022, 0.24], f: [-1, 0.15, 0], t: [0, 0, 1] },
    muzzle: [0, by, 1.157], eject: [-0.028, by, 0.07], casing: 'big',
  };
}

function launcher(): WeaponModel {
  const k = new Kit();
  const rk = 0.25;
  const ty = 0.115;
  const R = 0.044;
  // the tube with bands, venturi flare at the back, shoulder pad
  k.cylZ(R, R, -0.56, 0.5, 0, ty, F.od, 32);
  for (const z of [-0.45, -0.1, 0.3]) k.cylZ(R + 0.002, R + 0.002, z, z + 0.03, 0, ty, F.odDark, 32);
  k.lathe([[R, -0.56], [R + 0.004, -0.6], [R + 0.01, -0.64], [R + 0.006, -0.64], [R - 0.004, -0.6], [R - 0.004, -0.56]], 0, ty, F.odDark, 32);
  k.lathe([[R, 0.5], [R + 0.006, 0.505], [R + 0.006, 0.52], [R - 0.003, 0.52], [R - 0.003, 0.5]], 0, ty, F.odDark, 32);
  k.box(0.05, 0.03, 0.18, 0, ty - R - 0.01, -0.2, F.rubber, 0.01);
  // the rocket sitting in the front: body, ogive, nose, a yellow band
  k.cylZ(0.038, 0.038, 0.5, 0.6, 0, ty, F.odDark, 28);
  k.lathe([[0.038, 0.6], [0.036, 0.66], [0.028, 0.72], [0.016, 0.77], [0.008, 0.79], [0.0001, 0.795]], 0, ty, F.odDark, 28);
  k.cylZ(0.0385, 0.0385, 0.61, 0.625, 0, ty, F.yellow, 28);
  k.cylZ(0.008, 0.006, 0.79, 0.81, 0, ty, F.bare, 12);
  // pistol grip with trigger, front grip
  const grip = rake(smoothOutline([[0.02, 0.035], [0.022, 0.0], [0.02, -0.03], [0.023, -0.06], [0.018, -0.085], [-0.028, -0.082], [-0.03, -0.02], [-0.03, 0.025], [-0.034, 0.04], [0.0, 0.04]]), rk);
  k.prof(grip, 0.03, 0, F.polyOd, 0.005);
  k.box(0.034, 0.03, 0.12, 0, ty - R - 0.008, 0.02, F.odDark, 0.006);
  triggerGuard(k, 0.022, 0.08, 0.008, 0.06, 0.014, F.odDark, 0.005);
  trigger(k, 0.042, 0.02, 0.05, F.parkDark);
  const fg = smoothOutline([[0.018, 0.0], [0.016, -0.06], [0.012, -0.1], [-0.016, -0.1], [-0.02, -0.06], [-0.018, 0.0]]);
  k.prof(fg.map(([z, y]) => [z + 0.25, y + ty - R + 0.005] as [number, number]), 0.03, 0, F.polyOd, 0.006);
  // the optical sight on the left, with its bracket, eyecup and glass
  const ox = R + 0.03;
  const oy = ty + 0.02;
  k.box(0.03, 0.02, 0.06, R + 0.008, ty + 0.01, 0.05, F.odDark, 0.004);
  k.box(0.034, 0.05, 0.13, ox, oy, 0.05, F.odDark, 0.008);
  k.cylZ(0.016, 0.016, 0.115, 0.13, ox, oy + 0.004, F.odDark, 20);
  k.cylZ(0.013, 0.013, 0.1305, 0.131, ox, oy + 0.004, F.glass, 20);
  k.cylZ(0.016, 0.018, -0.055, -0.015, ox, oy + 0.004, F.rubber, 20);
  k.cylZ(0.011, 0.011, -0.0156, -0.015, ox, oy + 0.004, F.glass, 20);
  k.cylX(0.008, ox + 0.017, ox + 0.025, oy + 0.01, 0.06, F.knurl, 16);
  return {
    id: 'launcher', cls: 'launcher', body: k.build(), rake: rk, sightY: oy + 0.004, butt: -0.6,
    support: { c: [0.002, ty - R - 0.04, 0.25], f: [-0.25, 0, 1], t: [0, 1, 0] },
    muzzle: [0, ty, 0.52], eject: null, casing: null,
  };
}

function minigun(): WeaponModel {
  const k = new Kit();
  const rk = 0.2;
  const ay = 0.1;
  // housing and motor
  k.box(0.13, 0.13, 0.24, 0, ay, -0.01, F.parkDark, 0.018);
  k.cylZ(0.04, 0.04, -0.12, 0.08, -0.045, ay + 0.085, F.park, 24);
  k.cylZ(0.042, 0.042, -0.125, -0.115, -0.045, ay + 0.085, F.parkDark, 24);
  for (let i = 0; i < 8; i++) k.cylZ(0.0415, 0.0415, -0.1 + i * 0.022, -0.092 + i * 0.022, -0.045, ay + 0.085, F.parkDark, 24);
  // carry/handle on top, front handle for the support hand
  k.tube([[0.0, ay + 0.065, -0.08], [0.0, ay + 0.15, -0.05], [0.0, ay + 0.155, 0.12], [0.0, ay + 0.065, 0.16]], 0.009, F.rubber, 30, 10);
  // feed chute from the ammo can on the left
  k.box(0.09, 0.15, 0.2, 0.13, ay - 0.04, -0.02, F.polyOd, 0.01);
  k.box(0.092, 0.014, 0.204, 0.13, ay + 0.03, -0.02, F.odDark, 0.004);
  const chute: V3[] = [[0.13, ay + 0.04, 0.0], [0.12, ay + 0.1, 0.0], [0.08, ay + 0.09, 0.01], [0.062, ay + 0.03, 0.02]];
  for (let i = 0; i < 10; i++) {
    const t = i / 9;
    const p = new THREE.CatmullRomCurve3(chute.map((q) => new THREE.Vector3(...q))).getPointAt(t);
    k.box(0.03, 0.03, 0.05, p.x, p.y, p.z, F.parkDark, 0.004, [0, 0, t * 2.2]);
  }
  // rear grip, trigger
  const grip = rake(smoothOutline([[0.02, 0.035], [0.022, 0.0], [0.02, -0.03], [0.023, -0.06], [0.018, -0.085], [-0.028, -0.082], [-0.03, -0.02], [-0.03, 0.025], [-0.034, 0.04], [0.0, 0.04]]), rk);
  k.prof(grip, 0.032, 0, F.polyGrip, 0.005);
  triggerGuard(k, 0.022, 0.08, 0.006, 0.04, 0.016, F.parkDark, 0.005);
  trigger(k, 0.042, 0.012, 0.04, F.parkDark);
  // front bearing housing
  k.cylZ(0.052, 0.05, 0.11, 0.17, 0, ay, F.park, 32);
  const body = k.build();
  // the rotating barrel cluster (around its own axis)
  const b = new Kit();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const x = Math.sin(a) * 0.032, y = Math.cos(a) * 0.032;
    b.cylZ(0.0095, 0.0095, 0.17, 0.7, x, y, F.parkDark, 12);
    b.cylZ(0.006, 0.006, 0.6995, 0.7005, x, y, F.bore, 10);
  }
  b.cylZ(0.046, 0.046, 0.36, 0.38, 0, 0, F.park, 30);
  b.cylZ(0.047, 0.047, 0.62, 0.645, 0, 0, F.park, 30);
  b.cylZ(0.012, 0.012, 0.17, 0.62, 0, 0, F.parkDark, 12);
  return {
    id: 'minigun', cls: 'heavy', body, moving: { geo: b.build(), kind: 'barrels', axis: [0, ay, 0] }, rake: rk, sightY: ay + 0.16, butt: 0,
    support: { c: [0.0, ay + 0.152, 0.04], f: [1, 0, 0], t: [0, 0, 1] },
    muzzle: [0, ay, 0.702], eject: [-0.02, ay - 0.07, 0.05], casing: 'rifle',
  };
}

function bat(): WeaponModel {
  const k = new Kit();
  // along +Y: knob below the fist, handle, taper, barrel, cupped end
  k.lathe(
    [
      [0.0001, -0.072],
      [0.019, -0.07],
      [0.022, -0.064],
      [0.016, -0.055],
      [0.0125, -0.045],
      [0.0125, 0.12],
      [0.0145, 0.24],
      [0.022, 0.36],
      [0.03, 0.46],
      [0.033, 0.56],
      [0.0335, 0.74],
      [0.03, 0.765],
      [0.02, 0.772],
      [0.0001, 0.768],
    ].map(([r, y]) => [r, y]),
    0,
    0,
    F.ash,
    28,
  );
  // the lathe above is along Z; turn the whole bat to run along +Y
  const g = k.build();
  g.rotateX(-Math.PI / 2);
  const t = new Kit();
  t.geo(g, F.ash);
  // grip tape over the handle
  const tape = new THREE.CylinderGeometry(0.0139, 0.0135, 0.2, 28, 1, true);
  tape.translate(0, 0.055, 0);
  t.geo(tape, F.tape, 0.9);
  const ring = new THREE.CylinderGeometry(0.0143, 0.0143, 0.006, 28, 1, true);
  ring.translate(0, 0.155, 0);
  t.geo(ring, F.tape, 0.9);
  return { id: 'bat', cls: 'bat', body: rebake(t), rake: 0, sightY: 0, butt: 0, support: null, muzzle: [0, 0.77, 0], eject: null, casing: null };
}

/** Kit -> geometry, keeping per-part attributes (used when a part was pre-merged). */
function rebake(k: Kit): THREE.BufferGeometry {
  return k.build();
}

function knife(): WeaponModel {
  const k = new Kit();
  // handle along +Y through the fist: two textured scales, steel liners, a pivot, a clip
  const handle = smoothOutline([
    [0.011, -0.055],
    [0.012, -0.02],
    [0.0095, 0.0],
    [0.012, 0.025],
    [0.012, 0.052],
    [0.006, 0.06],
    [-0.009, 0.06],
    [-0.012, 0.03],
    [-0.0105, -0.02],
    [-0.012, -0.05],
    [-0.006, -0.06],
    [0.006, -0.06],
  ]);
  const h2 = handle.map(([z, y]) => [z, y] as [number, number]);
  for (const sx of [-1, 1]) k.prof(h2, 0.0045, sx * 0.0045, F.polyGrip, 0.0012);
  k.prof(handle.map(([z, y]) => [z * 0.97, y * 0.99] as [number, number]), 0.0052, 0, F.bare, 0.0004);
  k.cylX(0.0042, -0.0072, 0.0072, 0.051, 0.0, F.bare, 14);
  k.cylX(0.0018, -0.0071, 0.0071, -0.052, -0.006, F.bare, 10);
  k.box(0.0012, 0.07, 0.008, -0.0073, -0.02, -0.006, F.bare, 0.0005);
  // the blade: drop point, flat grind, thumb stud
  const blade: [number, number][] = [
    [-0.0075, 0.05],
    [-0.0085, 0.08],
    [-0.0075, 0.11],
    [-0.0035, 0.135],
    [0.0035, 0.152],
    [0.0055, 0.135],
    [0.0105, 0.1],
    [0.0115, 0.07],
    [0.0095, 0.052],
    [0.005, 0.046],
  ];
  k.prof(blade, 0.0028, 0, F.blade, 0.0006);
  k.prof(blade.map(([z, y]) => [z + 0.0006 + (z > 0 ? 0.0012 : 0), y] as [number, number]).filter((_, i) => i !== 0 && i !== 1), 0.0016, 0, F.bare, 0.0003);
  k.cylX(0.0018, -0.004, 0.004, 0.06, -0.006, F.blued, 10);
  return { id: 'knife', cls: 'knife', body: k.build(), rake: 0, sightY: 0, butt: 0, support: null, muzzle: [0, 0.15, 0], eject: null, casing: null };
}

/** A modern smartphone in the right hand's frame (fingers -Y, palm +X, thumb +Z): screen faces the palm side. */
export function phoneGeo(): THREE.BufferGeometry {
  const k = new Kit();
  const L = 0.147, W = 0.0715, T = 0.0079;
  const cy = -0.08, cz = 0.006, cx = 0.026;
  // body: an extruded rounded rectangle in the hand's YZ plane, thickness along X
  const out = rrect(-W / 2, -L / 2, W / 2, L / 2, 0.009, 6);
  const g = profile(out, T, 0.0022, [], 3);
  // profile() puts shape x on Z and shape y on Y, extruded along X: exactly what we want
  g.translate(cx, cy, cz);
  k.geo(g, F.phoneFrame, 0.9);
  // back glass and screen as thin inset slabs on both faces
  const back = profile(rrect(-W / 2 + 0.0015, -L / 2 + 0.0015, W / 2 - 0.0015, L / 2 - 0.0015, 0.0078, 6), 0.0008, 0.0002, [], 1);
  back.translate(cx - T / 2 - 0.0001, cy, cz);
  k.geo(back, F.phoneBack, 0.9);
  const bezel = profile(rrect(-W / 2 + 0.0012, -L / 2 + 0.0012, W / 2 - 0.0012, L / 2 - 0.0012, 0.008, 6), 0.0008, 0.0002, [], 1);
  bezel.translate(cx + T / 2 + 0.0001, cy, cz);
  k.geo(bezel, F.black, 0.9);
  const scr = profile(rrect(-W / 2 + 0.0028, -L / 2 + 0.003, W / 2 - 0.0028, L / 2 - 0.003, 0.0065, 6), 0.0004, 0, [], 1);
  scr.translate(cx + T / 2 + 0.0006, cy, cz);
  k.geo(scr, F.screen, 0.9);
  // camera bump with three lenses and a flash
  const bump = profile(rrect(-0.017, -0.017, 0.017, 0.017, 0.007, 4), 0.0016, 0.0006, [], 2);
  bump.translate(cx - T / 2 - 0.0008, cy - L / 2 + 0.024, cz + W / 2 - 0.022);
  k.geo(bump, F.phoneBack, 0.9);
  for (const [dy, dz] of [[-0.0075, -0.0075], [0.0075, -0.0075], [-0.0075, 0.0075]] as [number, number][]) {
    k.cylX(0.0058, cx - T / 2 - 0.0026, cx - T / 2 - 0.0014, cy - L / 2 + 0.024 + dy, cz + W / 2 - 0.022 + dz, F.knurl, 18);
    k.cylX(0.0038, cx - T / 2 - 0.0028, cx - T / 2 - 0.0024, cy - L / 2 + 0.024 + dy, cz + W / 2 - 0.022 + dz, F.glass, 18);
  }
  k.cylX(0.0018, cx - T / 2 - 0.0026, cx - T / 2 - 0.0016, cy - L / 2 + 0.024 + 0.0075, cz + W / 2 - 0.022 + 0.0075, F.white, 10);
  // side buttons
  k.box(0.0035, 0.022, 0.0014, cx, cy - L / 2 + 0.045, cz + W / 2 + 0.0004, F.phoneFrame, 0.0006);
  for (const o of [0.035, 0.055]) k.box(0.0035, 0.013, 0.0014, cx, cy - L / 2 + o, cz - W / 2 - 0.0004, F.phoneFrame, 0.0006);
  return k.build();
}

// ---------------------------------------------------------------- registry

let models: Map<HeldId, WeaponModel> | null = null;

/** All weapon models (built once, on first use). */
export function weaponModels(): Map<HeldId, WeaponModel> {
  if (!models) {
    models = new Map();
    for (const m of [pistol(), revolver(), smg(), pumpShotgun(), autoShotgun(), rifle(), lmg(), sniper(), launcher(), minigun(), bat(), knife()]) models.set(m.id, m);
  }
  return models;
}

/** The fist centre in the right hand's bone frame (palm side, down the fingers). */
export const FIST_R = new THREE.Vector3(0.03, -0.072, 0.004);
/** Same for the left hand (its palm faces the other way). */
export const FIST_L = new THREE.Vector3(-0.03, -0.072, 0.004);

/**
 * Gun frame -> right hand bone frame: the grip axis (raked) runs along the hand's thumb axis,
 * the bore along the fingers; the gun's origin sits in the fist.
 */
export function gunToHand(m: WeaponModel, out = new THREE.Matrix4()): THREE.Matrix4 {
  // columns: gun X -> hand X, gun Y -> hand Z, gun Z -> hand -Y
  const map = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1);
  const rk = new THREE.Matrix4().makeRotationX(-m.rake);
  return out.makeTranslation(FIST_R.x, FIST_R.y, FIST_R.z).multiply(map).multiply(rk);
}

// ---------------------------------------------------------------- shared material

const WEAPON_FRAG = /* glsl */ `
varying vec4 vAux;
varying vec3 vObj;
float wHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float wNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(wHash(i), wHash(i + vec3(1, 0, 0)), f.x), mix(wHash(i + vec3(0, 1, 0)), wHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(wHash(i + vec3(0, 0, 1)), wHash(i + vec3(1, 0, 1)), f.x), mix(wHash(i + vec3(0, 1, 1)), wHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
vec3 wBump(vec3 surfPos, vec3 n, float h, float faceDir) {
  vec3 sx = dFdx(surfPos); vec3 sy = dFdy(surfPos);
  vec3 r1 = cross(sy, n); vec3 r2 = cross(n, sx);
  float det = dot(sx, r1) * faceDir;
  vec2 dh = vec2(dFdx(h), dFdy(h));
  vec2 lim = 0.4 * vec2(length(sx), length(sy));
  dh = clamp(dh, -lim, lim);
  vec3 g = sign(det) * (dh.x * r1 + dh.y * r2);
  return normalize(abs(det) * n - g);
}
float wR = 0.5; float wM = 0.0; vec3 wE = vec3(0.0); float wH = 0.0;
`;

const WEAPON_SURFACE = /* glsl */ `
{
  vec3 wp = vObj;
  float kind = floor(vAux.z + 0.5);
  float prm = vAux.w;
  wR = vAux.x; wM = vAux.y;
  float pix = length(fwidth(wp));
  // fine detail fades out once it gets smaller than a pixel
  float fine = 1.0 - smoothstep(0.0004, 0.0016, pix);
  float curv = length(fwidth(normalize(vNormal))) / max(length(fwidth(vViewPosition)), 1e-6);
  float edge = smoothstep(140.0, 520.0, curv);
  float nm = wNoise(wp * 160.0) * 0.6 + wNoise(wp * 41.0) * 0.4;
  float nf = wNoise(wp * 900.0);
  float scuff = smoothstep(0.62, 0.8, wNoise(wp * vec3(60.0, 60.0, 9.0)));
  float wear = clamp(edge * smoothstep(0.3, 0.62, nm) + scuff * 0.12, 0.0, 1.0);
  vec3 col = diffuseColor.rgb;
  if (kind < 0.5) {
    // coated steel (blued, parkerized, nitride); prm = 1: already bare / stainless
    col *= 0.9 + 0.2 * nf * fine + 0.1 * (nm - 0.5);
    float w = mix(wear, wear * 0.4, prm);
    col = mix(col, vec3(0.58, 0.58, 0.6), w);
    wM = mix(wM, 1.0, w);
    wR = mix(wR * (0.85 + 0.3 * nm), 0.24, w);
    if (prm > 0.5) wR *= 0.85 + 0.35 * wNoise(wp * vec3(30.0, 30.0, 900.0));
  } else if (kind < 1.5) {
    // polymer; prm = 1: stippled grip panel
    wR *= 0.9 + 0.25 * nm;
    col *= 0.95 + 0.1 * nm;
    col = mix(col, col * 1.35 + 0.025, edge * 0.5);
    wR = mix(wR, wR * 0.65, edge * 0.7);
    if (prm > 0.5) {
      wH = (wNoise(wp * 1400.0) - 0.5) * 0.00035 * fine;
      wR = max(wR, 0.78);
    }
  } else if (kind < 2.5) {
    // wood: prm 1 = grain along Y, 2 = along Z, 3 = checkered (along Z)
    vec2 cs = prm < 1.5 ? wp.xz : wp.xy;
    float al = prm < 1.5 ? wp.y : wp.z;
    float warp = wNoise(vec3(al * 9.0, cs * 30.0)) * 2.0 + wNoise(vec3(al * 2.0, cs * 6.0)) * 4.0;
    float ring = fract(length(cs + vec2(0.03, -0.05)) * 260.0 + warp);
    float late = smoothstep(0.55, 0.95, ring);
    float pores = wNoise(vec3(cs * 2600.0, al * 40.0));
    col *= mix(1.08, 0.66, late) * (0.9 + 0.16 * pores * fine);
    col *= 0.92 + 0.16 * wNoise(wp * 23.0);
    wR *= 0.9 + 0.3 * late;
    // worn finish on the edges: lighter, duller
    col = mix(col, col * 1.25, edge * 0.35);
    wH = (late * 0.00012 + pores * 0.00008) * fine;
    if (prm > 2.5) {
      float d1 = fract((wp.z + wp.y) * 650.0);
      float d2 = fract((wp.z - wp.y) * 650.0);
      float pyr = min(min(d1, 1.0 - d1), min(d2, 1.0 - d2));
      wH += pyr * 0.0005 * fine;
      col *= 0.85 + 0.3 * pyr;
      wR = 0.62;
    }
  } else if (kind < 3.5) {
    // rubber
    wR = 0.86 + 0.1 * (nf - 0.5);
    col *= 0.92 + 0.14 * nm;
    wH = (nf - 0.5) * 0.0002 * fine;
  } else if (kind < 4.5) {
    // coated glass: a faint green-violet bloom at a glance
    float fr = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 3.0);
    wE = mix(vec3(0.02, 0.05, 0.03), vec3(0.05, 0.02, 0.06), nm) * (0.4 + fr * 2.0);
    wR = 0.15; wM = 0.0;
  } else if (kind < 5.5) {
    // brass / copper
    col *= 0.85 + 0.3 * nm;
    wR = 0.24 + 0.18 * nm;
  } else if (kind < 6.5) {
    // emissive: phone screen (a soft UI-ish gradient) or tritium dots
    vec3 glow = col * (0.6 + 0.4 * smoothstep(-0.15, 0.0, wp.y));
    if (prm > 0.5) glow *= 0.75 + 0.25 * step(0.5, fract(wp.y * 60.0)) * step(abs(wp.z - 0.006) , 0.028);
    wE = glow * mix(1.0, 2.2, prm);
    col *= 0.05;
    wR = 0.15; wM = 0.0;
  } else if (kind < 7.5) {
    // anodized aluminium: bright where worn
    col *= 0.92 + 0.15 * nm;
    col = mix(col, vec3(0.75, 0.76, 0.78), wear * 0.9);
    wM = mix(wM, 1.0, wear); wR = mix(wR, 0.28, wear);
  } else if (kind < 8.5) {
    // grip tape: overlapping spiral wraps
    float a = atan(wp.x, wp.z) / 6.2832;
    float band = fract(wp.y * 55.0 + a);
    wH = smoothstep(0.0, 0.12, band) * 0.0003 * fine + (nf - 0.5) * 0.00015 * fine;
    col *= 0.85 + 0.25 * smoothstep(0.0, 0.12, band) + 0.1 * nm;
    wR = 0.72 + 0.15 * nm;
  } else if (kind < 9.5) {
    // polished blade, brushed along its length
    col *= 0.9 + 0.12 * wNoise(vec3(wp.x * 80.0, wp.y * 2400.0, wp.z * 80.0));
    wR = 0.17 + 0.1 * wNoise(wp * vec3(40.0, 3000.0, 40.0)) + 0.06 * scuff;
    wM = 1.0;
  } else if (kind < 10.5) {
    // painted metal: chips to bare steel on the edges
    col *= 0.9 + 0.18 * nm;
    col = mix(col, vec3(0.5, 0.5, 0.52), wear);
    wM = mix(wM, 1.0, wear); wR = mix(wR, 0.3, wear);
  } else {
    // knurled metal
    float d1 = fract((wp.x + wp.y + wp.z) * 900.0);
    float d2 = fract((wp.x - wp.y + wp.z) * 900.0);
    wH = min(min(d1, 1.0 - d1), min(d2, 1.0 - d2)) * 0.0004 * fine;
    col = mix(col, vec3(0.45, 0.45, 0.47), wear * 0.7);
    wM = mix(wM, 1.0, wear * 0.7);
  }
  diffuseColor.rgb = col;
  wR = clamp(wR, 0.15, 1.0);
}
`;

let material: THREE.MeshStandardMaterial | null = null;

/** The one material every weapon and held object uses (vertex colour + aux attributes). */
export function weaponMaterial(): THREE.MeshStandardMaterial {
  if (material) return material;
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.5, metalness: 0.5, envMapIntensity: 1.0 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aux;\nvarying vec4 vAux;\nvarying vec3 vObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAux = aux;\nvObj = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${WEAPON_FRAG}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${WEAPON_SURFACE}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = wR;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = wM;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = wBump(-vViewPosition, normal, wH, faceDirection);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += wE;');
  };
  m.customProgramCacheKey = () => 'weaponsHD1';
  material = m;
  return m;
}

// ---------------------------------------------------------------- who holds what (read-only)

/**
 * The weapon an NPC is shown with. The simulation only says "armed" (a handgun) and the role;
 * the uniform (shirt colour, set by the simulation for SWAT and soldiers) picks the long gun.
 */
export function npcWeapon(role: 'civ' | 'cop', shirt: number, id: number, gang: boolean): HeldId {
  if (role === 'cop') return shirt === 0x1f2937 || shirt === 0x4b5320 ? 'rifle' : 'pistol';
  if (gang && id % 3 === 0) return 'smg';
  return id % 4 === 1 ? 'revolver' : 'pistol';
}

// ---------------------------------------------------------------- guns in hands this frame

export interface HeldGun {
  id: HeldId;
  /** Muzzle position and bore direction (world). */
  mx: number; my: number; mz: number;
  fx: number; fy: number; fz: number;
  /** Gun up and left (world). */
  ux: number; uy: number; uz: number;
  lx: number; ly: number; lz: number;
  /** Ejection port (world), when it throws cases. */
  ex: number; ey: number; ez: number;
}

/** Filled by the Ultra people renderer each frame: every visible gun in someone's hands. */
export const heldGuns: HeldGun[] = [];

// ---------------------------------------------------------------- gun store wall

/** The racks furnish() hangs on a gun store's back wall: colour and height pick what goes there. */
const RACKS: { color: number[]; y0: number; pick: HeldId[] }[] = [
  { color: [0x1b1b1f], y0: 2.2, pick: ['rifle', 'sniper', 'shotgun', 'lmg', 'autoshotgun'] },
  { color: [0x1b1b1f, 0x4b5320], y0: 1.8, pick: ['smg', 'shotgun', 'rifle', 'autoshotgun'] },
  { color: [0x2b2b30], y0: 1.35, pick: ['pistol', 'revolver'] },
];

interface WallCity {
  solids: readonly { box: { minX: number; maxX: number; minZ: number; maxZ: number }; minY: number; maxY: number; kind: string; building: number; color: number }[];
  buildings: readonly { box: { minX: number; maxX: number; minZ: number; maxZ: number }; interior: string; base: number }[];
}

/**
 * Ultra: the real models hung on every gun store's display wall, in front of the rack boards
 * (render-only; reads the furniture the city generated).
 */
export function gunWallDisplay(city: WallCity): THREE.Group {
  const group = new THREE.Group();
  // One group per store (the renderer shows only the stores near the camera: every gun model on every
  // wall in the city is ~2.4M triangles).
  const stores = new Map<number, Map<HeldId, THREE.Matrix4[]>>();
  const counters = new Map<number, number>();
  const up = new THREE.Vector3(0, 1, 0);
  for (const s of city.solids) {
    if (s.kind !== 'furniture' || s.building < 0) continue;
    const b = city.buildings[s.building];
    if (!b || b.interior !== 'gunstore') continue;
    const y0 = s.minY - b.base;
    const ri = RACKS.findIndex((r) => r.color.includes(s.color) && Math.abs(r.y0 - y0) < 0.02 && s.maxY - s.minY < 0.2);
    if (ri < 0) continue;
    const rack = RACKS[ri];
    const cx = (s.box.minX + s.box.maxX) / 2, cz = (s.box.minZ + s.box.maxZ) / 2;
    const alongX = s.box.maxX - s.box.minX > s.box.maxZ - s.box.minZ;
    // facing the room: from the wall towards the building's middle
    const bx = (b.box.minX + b.box.maxX) / 2, bz = (b.box.minZ + b.box.maxZ) / 2;
    const n = alongX ? new THREE.Vector3(0, 0, Math.sign(bz - cz) || 1) : new THREE.Vector3(Math.sign(bx - cx) || 1, 0, 0);
    const key = s.building * 4 + ri;
    const k = counters.get(key) ?? 0;
    counters.set(key, k + 1);
    const id = rack.pick[(k + s.building) % rack.pick.length];
    const m = weaponModels().get(id)!;
    m.body.computeBoundingBox();
    const c = m.body.boundingBox!.getCenter(new THREE.Vector3());
    // muzzle along the wall, the gun's left side to the room
    const t = new THREE.Vector3().crossVectors(n, up);
    const M = new THREE.Matrix4().makeBasis(n, up, t);
    const pos = new THREE.Vector3(cx, (s.minY + s.maxY) / 2 + 0.03, cz).addScaledVector(n, 0.07).sub(c.applyMatrix4(new THREE.Matrix4().extractRotation(M)));
    M.setPosition(pos);
    let placed = stores.get(s.building);
    if (!placed) stores.set(s.building, (placed = new Map()));
    if (!placed.has(id)) placed.set(id, []);
    placed.get(id)!.push(M);
  }
  for (const [bi, placed] of stores) {
    const store = new THREE.Group();
    const b = city.buildings[bi];
    store.userData.center = new THREE.Vector3((b.box.minX + b.box.maxX) / 2, b.base, (b.box.minZ + b.box.maxZ) / 2);
    for (const [id, ms] of placed) {
      const m = weaponModels().get(id)!;
      for (const geo of [m.body, m.moving?.geo]) {
        if (!geo) continue;
        const im = new THREE.InstancedMesh(geo, weaponMaterial(), ms.length);
        const ax = geo !== m.body && m.moving?.axis ? m.moving.axis : null;
        ms.forEach((M, i) => im.setMatrixAt(i, ax ? M.clone().multiply(new THREE.Matrix4().makeTranslation(ax[0], ax[1], ax[2])) : M));
        im.computeBoundingSphere();
        im.receiveShadow = true;
        store.add(im);
      }
    }
    group.add(store);
  }
  return group;
}
