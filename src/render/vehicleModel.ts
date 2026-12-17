/**
 * Procedural low-poly vehicle models. Each body style gets its own
 * silhouette; colours, lights and trim come from the spec.
 */
import * as THREE from 'three';
import type { VehicleSpec } from '../vehicle/specs';
import { drawnSeat } from '../ai/drivers';
import { glassLine } from '../vehicle/bodyBox';
import { BOX, box as plainBox, CHROME, CYL, DARK, glow, GLASS, mat, RIM, TIRE, WHEEL } from './materials';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { softGlow } from './vehicleTex';
import { buildSpecialHD, hasSpecialHD } from './vehicleSpecialHD';
import { bodyHD, crackedHD, hasBodyHD, paintHD, RimDesign, roundBox, seatedHD, wheelHD } from './vehicleHD';
import { BodyCut, DoorRig, type DoorMaker } from './doorRig';

/** Ultra detail for the model being built (set per buildVehicle call). */
let HD = false;
const box: typeof plainBox = (...a) => (HD ? roundBox(...a) : plainBox(...a));

export interface VehicleModel {
  root: THREE.Group;
  /** Pitch/roll pivot for body tilt. */
  body: THREE.Group;
  paint: THREE.Mesh[];
  wheels: THREE.Group[];
  frontWheels: THREE.Group[];
  brake: THREE.Mesh[];
  sirenRed: THREE.Mesh[];
  sirenBlue: THREE.Mesh[];
  rider: THREE.Group | null;
  /** Tank turret (rotates to aim). */
  turret?: THREE.Group;
  /** Tank gun in the turret (elevates, recoils; `userData.muzzle`: the muzzle's local z). */
  gun?: THREE.Object3D;
  /** Seated driver and front passenger (hidden when the seat is empty). */
  occupants: { group: THREE.Group; shirt: THREE.MeshStandardMaterial }[];
  underglow: THREE.Mesh | null;
  /** Ultra lofted bodies: put a bullet hole on the drawn surface (false: nothing there, don't draw it). */
  placeHole?: (hole: THREE.Mesh, h: { x: number; y: number; z: number; side: 'front' | 'rear' | 'left' | 'right'; glass: boolean }, targets: THREE.Mesh[]) => boolean;
  /** Shattered-glass material for this model's panes (HD bodies; the renderer falls back to its own). */
  cracked?: THREE.Material;
  /** The front doors on their hinges, left (the driver's) and right: drawn only while open (doorRig.ts). */
  door?: DoorRig;
  doorR?: DoorRig;
  color: number;
  wheelRadius: number;
}

const BRAKE_OFF = mat(0x5a0a10, { emissive: 0x400008, ei: 1 });
const BRAKE_ON = glow(0xff2030);
export { BRAKE_OFF, BRAKE_ON };

/** A soft additive pool of light under the car (never a flat bright sheet). */
function softUnderglow(root: THREE.Group, W: number, L: number, color: number): THREE.Mesh {
  const g = new THREE.Mesh(
    new THREE.PlaneGeometry(W * 1.6, L * 1.15).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color, alphaMap: softGlow(), transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, toneMapped: false, depthWrite: false }),
  );
  g.position.y = 0.04;
  root.add(g);
  return g;
}

// ------------------------------------------------------------------ High / Low merged dressing

/** A box: centre x, y, z; size w, h, l; optional yaw / pitch (rad). */
type BoxSpec = [number, number, number, number, number, number, number?, number?];
const _mm = new THREE.Matrix4();
const _mq = new THREE.Quaternion();
const _me = new THREE.Euler();
const _mp = new THREE.Vector3();
const _ms = new THREE.Vector3();

/**
 * Boxes merged into one mesh: High / Low build the emergency vehicles' detail (lockers, shutter slats,
 * the ladder, the light bars) from dozens of boxes, one draw per material instead of one per box.
 */
function mergedBoxes(parent: THREE.Object3D, m: THREE.Material, list: BoxSpec[], cast = true, geo: THREE.BufferGeometry = BOX): THREE.Mesh | null {
  if (!list.length) return null;
  const parts = list.map(([x, y, z, w, h, l, ry = 0, rx = 0]) => {
    _mm.compose(_mp.set(x, y, z), _mq.setFromEuler(_me.set(rx, ry, 0, 'YXZ')), _ms.set(w, h, l));
    return geo.clone().applyMatrix4(_mm);
  });
  const g = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!g) return null;
  const mesh = new THREE.Mesh(g, m);
  mesh.castShadow = cast;
  parent.add(mesh);
  return mesh;
}

/** Collects dressing boxes per material, then merges each list (mergedBoxes). */
class Dressing {
  private lists = new Map<THREE.Material, BoxSpec[]>();
  add(m: THREE.Material, ...b: BoxSpec): void {
    let l = this.lists.get(m);
    if (!l) this.lists.set(m, (l = []));
    l.push(b);
  }
  emit(parent: THREE.Object3D, cast = true): void {
    for (const [m, l] of this.lists) mergedBoxes(parent, m, l, cast && !(m as THREE.Material).transparent);
    this.lists.clear();
  }
}

/** Side lettering for the emergency vehicles (High / Low): one canvas per design, shared. */
const sideDecals = new Map<string, THREE.MeshStandardMaterial>();
function sideDecal(key: 'fire' | 'medic'): THREE.MeshStandardMaterial {
  let m = sideDecals.get(key);
  if (m) return m;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 192;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, c.width, c.height);
  if (key === 'fire') {
    g.font = 'bold 92px "Arial Black", Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 10;
    g.strokeStyle = '#7a0a10';
    g.strokeText('BAYVIEW FIRE', 512, 70);
    g.fillStyle = '#f7d046';
    g.fillText('BAYVIEW FIRE', 512, 70);
    g.font = 'bold 46px Arial, sans-serif';
    g.fillStyle = '#ffffff';
    g.fillText('ENGINE 7  ·  HARBOR DIVISION', 512, 152);
  } else {
    // A blue / yellow chequer band, the service's name over it.
    const sq = 32;
    for (let x = 0, i = 0; x < c.width; x += sq, i++) for (let r = 0; r < 2; r++) {
      g.fillStyle = (i + r) % 2 ? '#1e40af' : '#facc15';
      g.fillRect(x, 128 + r * sq, sq, sq);
    }
    g.font = 'bold 84px "Arial Black", Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#c81e1e';
    g.fillText('BAYVIEW RESCUE', 512, 58);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  m = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  sideDecals.set(key, m);
  return m;
}

/** The decal on both sides of a body: one mesh (two planes merged). */
function sideDecalPair(parent: THREE.Object3D, key: 'fire' | 'medic', halfW: number, y: number, z: number, w: number, h: number): void {
  const parts = [1, -1].map((sx) => {
    const p = new THREE.PlaneGeometry(w, h);
    p.rotateY((sx * Math.PI) / 2);
    p.translate(sx * halfW, y, z);
    return p;
  });
  const g = mergeGeometries(parts, false)!;
  const m = new THREE.Mesh(g, sideDecal(key));
  m.renderOrder = 1;
  parent.add(m);
}

const SIREN_DARK_R = mat(0x550000);
const SIREN_DARK_W = mat(0x5a5a5a);
const FIRE_ALU = mat(0xb9bec4, { metal: 0.85, rough: 0.35 });
const FIRE_SLAT = mat(0x868c93, { metal: 0.8, rough: 0.45 });
const FIRE_WHITE = mat(0xf2f2ee, { rough: 0.5 });
const FIRE_YELLOW = mat(0xe8c21c, { rough: 0.6 });
const FIRE_HOSE = mat(0xd9b84a, { rough: 0.85 });

/**
 * High / Low fire engine (Bayview Fire, an original livery): a red pumper body with roller-shutter
 * lockers either side, the pump panel behind the cab, a ladder on the roof rack, a hose bed and reel,
 * a light bar on the cab and flashers front and back (red one side, white the other). Static detail is
 * merged per material (Dressing): ~12 draws for the whole truck.
 */
function fireEngineBody(body: THREE.Group, P: (x: number, y: number, z: number, w: number, h: number, l: number) => THREE.Mesh, spec: VehicleSpec, base: number, cabL: number, wheelR: number, sirenRed: THREE.Mesh[], sirenBlue: THREE.Mesh[]): void {
  const L = spec.length;
  const W = spec.width;
  const H = spec.height;
  const D = new Dressing();
  const zb0 = L / 2 - cabL - 0.04;
  const zb1 = -L / 2 + 0.05;
  const y0 = base + 0.3;
  const y1 = base + H * 0.76;
  const yArch = wheelR * 2 + 0.1;
  const rearArch = -spec.wheelBase / 2 + 0.2 + wheelR + 0.12;
  // Body: the upper block full length, the skirt down low only ahead of the rear wheels.
  P(0, (yArch + y1) / 2, (zb0 + zb1) / 2, W, y1 - yArch, zb0 - zb1);
  P(0, (y0 + yArch) / 2, (zb0 + rearArch) / 2, W, yArch - y0, zb0 - rearArch);
  // White cab roof, chrome front bumper, a dark grille.
  const cabTop = base + H * 0.84;
  D.add(FIRE_WHITE, 0, cabTop + 0.015, L / 2 - cabL / 2, W * 0.98, 0.03, cabL * 0.98);
  D.add(CHROME, 0, base + 0.22, L / 2 + 0.08, W * 1.02, 0.26, 0.18);
  D.add(DARK, 0, base + 0.75, L / 2 + 0.005, W * 0.6, 0.5, 0.02);
  for (let i = 0; i < 5; i++) D.add(CHROME, 0, base + 0.55 + i * 0.1, L / 2 + 0.012, W * 0.58, 0.025, 0.02);
  // Mirrors on arms.
  for (const sx of [-1, 1]) {
    D.add(DARK, sx * (W / 2 + 0.16), base + H * 0.66, L / 2 - 0.25, 0.3, 0.04, 0.04);
    D.add(DARK, sx * (W / 2 + 0.3), base + H * 0.58, L / 2 - 0.24, 0.06, 0.45, 0.14);
  }
  // White band along the lower sides (cab and body ahead of the rear wheels), a yellow line under it.
  for (const sx of [-1, 1]) {
    D.add(FIRE_WHITE, sx * (W / 2 + 0.006), base + 0.48, (L / 2 + rearArch) / 2, 0.012, 0.13, L / 2 - rearArch);
    D.add(FIRE_YELLOW, sx * (W / 2 + 0.006), base + 0.38, (L / 2 + rearArch) / 2, 0.012, 0.04, L / 2 - rearArch);
  }
  // Lockers: roller shutters (alu with slats and a lift bar); the pump panel first, behind the cab.
  const lockTop = y1 - 0.55;
  const lockers: [number, number, number][] = [[zb0 - 0.72, rearArch + 0.04, y0 + 0.12], [rearArch - 0.05, zb1 + 0.12, yArch + 0.06]];
  for (const sx of [-1, 1]) {
    const x = sx * (W / 2 + 0.008);
    // Pump panel: chrome, gauges, valve handles.
    const pz0 = zb0 - 0.04;
    const pz1 = zb0 - 0.66;
    D.add(CHROME, x, (y0 + 0.12 + lockTop) / 2, (pz0 + pz1) / 2, 0.016, lockTop - y0 - 0.12, pz0 - pz1);
    for (let i = 0; i < 3; i++) D.add(FIRE_WHITE, x + sx * 0.012, lockTop - 0.25, pz0 - 0.12 - i * 0.18, 0.01, 0.11, 0.11);
    for (let i = 0; i < 3; i++) D.add(i === 1 ? FIRE_YELLOW : SIREN_DARK_R, x + sx * 0.05, y0 + 0.5, pz0 - 0.14 - i * 0.17, 0.08, 0.06, 0.06);
    for (const [za, zbb, ya] of lockers) {
      const n = Math.max(1, Math.round((za - zbb) / 1.15));
      const step = (za - zbb) / n;
      for (let k = 0; k < n; k++) {
        const z0 = za - k * step - 0.03;
        const z1 = za - (k + 1) * step + 0.03;
        const zc = (z0 + z1) / 2;
        const lz = z0 - z1;
        D.add(FIRE_ALU, x, (ya + lockTop) / 2, zc, 0.016, lockTop - ya, lz);
        for (let y = ya + 0.08; y < lockTop - 0.04; y += 0.1) D.add(FIRE_SLAT, x + sx * 0.01, y, zc, 0.008, 0.014, lz * 0.98);
        D.add(DARK, x + sx * 0.02, ya + 0.06, zc, 0.03, 0.04, lz * 0.8);
      }
    }
    // Chrome rub rail over the lockers.
    D.add(CHROME, sx * (W / 2 + 0.012), lockTop + 0.04, (zb0 + zb1) / 2, 0.02, 0.05, zb0 - zb1);
  }
  // Roof: a ladder on its rack, the hose bed at the back, the reel behind the cab.
  const ry = y1 + 0.3;
  const lz0 = zb0 - 0.35;
  const lz1 = -L / 2 - 0.25;
  for (const sx of [-1, 1]) {
    D.add(FIRE_ALU, sx * 0.42, ry, (lz0 + lz1) / 2, 0.05, 0.09, lz0 - lz1);
    for (const z of [lz0 - 0.2, (lz0 + lz1) / 2, lz1 + 0.6]) D.add(DARK, sx * 0.42, (y1 + ry) / 2, z, 0.06, ry - y1, 0.06);
  }
  for (let z = lz0 - 0.1; z > lz1; z -= 0.3) D.add(FIRE_ALU, 0, ry, z, 0.84, 0.035, 0.035);
  D.add(DARK, 0, y1 + 0.1, (lz1 + 1.6 + -L / 2) / 2, W * 0.8, 0.2, 1.6);
  for (let i = 0; i < 6; i++) D.add(FIRE_HOSE, -W * 0.3 + i * W * 0.12, y1 + 0.22, -L / 2 + 0.85, W * 0.1, 0.06, 1.4);
  mergedBoxes(body, SIREN_DARK_R, [[0, y1 + 0.32, zb0 - 0.28, 0.33, W * 0.7, 0.33, Math.PI / 2, Math.PI / 2]], true, CYL);
  mergedBoxes(body, DARK, [[0, y1 + 0.32, zb0 - 0.28, 0.1, W * 0.78, 0.1, Math.PI / 2, Math.PI / 2]], false, CYL);
  // Rear: a chrome step and a dark tailboard.
  D.add(CHROME, 0, base + 0.28, -L / 2 - 0.1, W * 0.96, 0.06, 0.3);
  D.add(DARK, 0, (y0 + y1) / 2, -L / 2 + 0.03, W * 0.7, y1 - y0 - 0.3, 0.02);
  // Light bar on the cab, flashers in the grille and on the back corners.
  D.add(DARK, 0, cabTop + 0.06, L / 2 - 0.45, W * 0.86, 0.06, 0.3);
  const red: BoxSpec[] = [];
  const white: BoxSpec[] = [];
  for (const x of [0.18, 0.5, 0.82]) {
    red.push([x * W * 0.5, cabTop + 0.15, L / 2 - 0.45, W * 0.13, 0.13, 0.26]);
    white.push([-x * W * 0.5, cabTop + 0.15, L / 2 - 0.45, W * 0.13, 0.13, 0.26]);
  }
  red.push([0.55, base + 1.05, L / 2 + 0.02, 0.22, 0.08, 0.03], [W / 2 - 0.1, y1 + 0.1, -L / 2 + 0.08, 0.16, 0.18, 0.16]);
  white.push([-0.55, base + 1.05, L / 2 + 0.02, 0.22, 0.08, 0.03], [-(W / 2 - 0.1), y1 + 0.1, -L / 2 + 0.08, 0.16, 0.18, 0.16]);
  sirenRed.push(mergedBoxes(body, SIREN_DARK_R, red, false)!);
  sirenBlue.push(mergedBoxes(body, SIREN_DARK_W, white, false)!);
  D.emit(body);
  // Lettering on the band over the lockers.
  sideDecalPair(body, 'fire', W / 2 + 0.014, (lockTop + y1) / 2 + 0.03, (zb0 + zb1) / 2, Math.min(3.4, zb0 - zb1 - 0.6), 0.5);
}

/** High / Low ambulance: a light bar and back-corner beacons, the red band and the chequered lettering. */
function ambulanceDressing(body: THREE.Group, W: number, L: number, H: number, base: number, zt: number, sz0: number, sz1: number, sirenRed: THREE.Mesh[], sirenBlue: THREE.Mesh[]): void {
  const D = new Dressing();
  const top = base + H;
  for (const sx of [-1, 1]) D.add(mat(0xd62828), sx * (W / 2 + 0.006), base + H * 0.82, (sz0 + sz1) / 2, 0.012, 0.14, sz1 - sz0);
  D.add(DARK, 0, top + 0.03, zt - 0.32, W * 0.82, 0.05, 0.28);
  D.emit(body, false);
  const red: BoxSpec[] = [];
  const white: BoxSpec[] = [];
  for (const x of [0.15, 0.45, 0.75]) {
    red.push([x * W * 0.45, top + 0.11, zt - 0.32, W * 0.12, 0.11, 0.24]);
    white.push([-x * W * 0.45, top + 0.11, zt - 0.32, W * 0.12, 0.11, 0.24]);
  }
  red.push([W / 2 - 0.1, top + 0.06, -L / 2 + 0.12, 0.14, 0.12, 0.14], [0.5, base + 0.75, L / 2 + 0.005, 0.2, 0.07, 0.02]);
  white.push([-(W / 2 - 0.1), top + 0.06, -L / 2 + 0.12, 0.14, 0.12, 0.14], [-0.5, base + 0.75, L / 2 + 0.005, 0.2, 0.07, 0.02]);
  sirenRed.push(mergedBoxes(body, SIREN_DARK_R, red, false)!);
  sirenBlue.push(mergedBoxes(body, SIREN_DARK_W, white, false)!);
  const w = sz1 - sz0;
  sideDecalPair(body, 'medic', W / 2 + 0.012, base + H * 0.36, (sz0 + sz1) / 2, w, w * (192 / 1024));
}

// ------------------------------------------------------------------ High / Low front doors

/** Where a box body's front doors are (left side; the right mirrors it). */
interface BoxDoor {
  /** Front (hinge) and rear edges. */
  z0: number;
  z1: number;
  /** Bottom edge, belt line, top of the door (top of its window frame). */
  yb: number;
  belt: number;
  top: number;
  /** The body side's half-width, and the window's (cabins are narrower than the body). */
  x: number;
  winX: number;
  /** A cabin glass box whose side over the door goes with it. */
  glass?: THREE.Mesh;
  /** Side panes (left, right) the door's window replaces at the front. */
  panes?: THREE.Mesh[];
}

const OPENING = mat(0x0b0b0c, { rough: 0.95 });
const DOOR_CARD = mat(0x3d3e42, { rough: 0.85 });
const SILL = mat(0x8a8d92, { rough: 0.4, metal: 0.6 });
const SEAT_SIDE = mat(0x34353a, { rough: 0.9 });

/**
 * A unit box (the cabin glass) without the side pane between u1 and u0 (z, unit coordinates) on the
 * left (mask bit 1, +x) and/or right (bit 2) face: the door's window has swung out with it.
 */
const paneCache = new Map<string, THREE.BufferGeometry>();
function cutPane(u1: number, u0: number, mask: number): THREE.BufferGeometry {
  const key = `${u1.toFixed(3)}|${u0.toFixed(3)}|${mask}`;
  let g = paneCache.get(key);
  if (g) return g;
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  // A rectangle on one face: corners a, b, c, d (counter-clockwise seen from outside), normal n.
  const quad = (a: number[], b: number[], c: number[], d: number[], n: number[]) => {
    for (const p of [a, b, c, a, c, d]) {
      pos.push(p[0], p[1], p[2]);
      nrm.push(n[0], n[1], n[2]);
      uv.push(p[2] + 0.5, p[1] + 0.5);
    }
  };
  const h = 0.5;
  const side = (sx: number, za: number, zb: number) => {
    // A strip of the x = sx * h face from za to zb (za < zb).
    if (zb - za < 1e-4) return;
    if (sx > 0) quad([h, -h, zb], [h, -h, za], [h, h, za], [h, h, zb], [1, 0, 0]);
    else quad([-h, -h, za], [-h, -h, zb], [-h, h, zb], [-h, h, za], [-1, 0, 0]);
  };
  for (const sx of [1, -1]) {
    if (mask & (sx > 0 ? 1 : 2)) {
      side(sx, -h, Math.max(-h, Math.min(h, u1)));
      side(sx, Math.max(-h, Math.min(h, u0)), h);
    } else side(sx, -h, h);
  }
  quad([-h, h, h], [h, h, h], [h, h, -h], [-h, h, -h], [0, 1, 0]);
  quad([-h, -h, -h], [h, -h, -h], [h, -h, h], [-h, -h, h], [0, -1, 0]);
  quad([-h, -h, h], [h, -h, h], [h, h, h], [-h, h, h], [0, 0, 1]);
  quad([h, -h, -h], [-h, -h, -h], [-h, h, -h], [h, h, -h], [0, 0, -1]);
  g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeBoundingSphere();
  paneCache.set(key, g);
  return g;
}

/** A unit box cut off at z = u (unit coordinates): the part behind it. */
function truncPane(u: number): THREE.BufferGeometry {
  const key = `t|${u.toFixed(3)}`;
  let g = paneCache.get(key);
  if (!g) {
    const z1 = Math.max(-0.5, Math.min(0.5, u));
    g = new THREE.BoxGeometry(1, 1, Math.max(0.001, z1 + 0.5)).translate(0, 0, (z1 - 0.5) / 2);
    paneCache.set(key, g);
  }
  return g;
}

/**
 * A unit wedge (x, y, z in -0.5..0.5): the triangle (z -0.5, y -0.5), (z 0.5, y -0.5), (z -0.5, y 0.5)
 * across x. Scaled, it is a van's raked windscreen with its two little quarter lights.
 */
let wedgeGeo: THREE.BufferGeometry | null = null;
function wedge(): THREE.BufferGeometry {
  if (wedgeGeo) return wedgeGeo;
  const h = 0.5;
  const pos: number[] = [];
  const nrm: number[] = [];
  const tri = (a: number[], b: number[], c: number[], n: number[]) => {
    for (const p of [a, b, c]) {
      pos.push(p[0], p[1], p[2]);
      nrm.push(n[0], n[1], n[2]);
    }
  };
  const s = Math.SQRT1_2;
  // The sloped face (outward normal up and forward).
  tri([-h, -h, h], [h, -h, h], [h, h, -h], [0, s, s]);
  tri([-h, -h, h], [h, h, -h], [-h, h, -h], [0, s, s]);
  // The two side triangles.
  tri([h, -h, -h], [h, h, -h], [h, -h, h], [1, 0, 0]);
  tri([-h, -h, -h], [-h, -h, h], [-h, h, -h], [-1, 0, 0]);
  wedgeGeo = new THREE.BufferGeometry();
  wedgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  wedgeGeo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  wedgeGeo.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0.5), 2));
  wedgeGeo.computeBoundingSphere();
  return wedgeGeo;
}

const boxDoorGeos = new Map<string, THREE.BufferGeometry>();

/** High / Low: a front door cut from the box body: the panel, its window and frame, the inner card; the opening. */
class DoorMakerBox implements DoorMaker {
  constructor(
    private readonly b: BoxDoor,
    private readonly sx: 1 | -1,
    /** The body's paint mesh (the door follows its material). */
    private readonly paint: THREE.Mesh,
  ) {}

  make(rig: DoorRig): void {
    const { z0, z1, yb, belt, top, x, winX } = this.b;
    const sx = this.sx;
    const len = z0 - z1;
    const zc = (z0 + z1) / 2;
    const pm = this.paint.material as THREE.Material;
    // Boxes gathered per material and merged: one draw per material (cached per door shape).
    const key = `${sx}|${z0}|${z1}|${yb}|${belt}|${top}|${x}|${winX}`;
    const door = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const open = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const add = (to: Map<THREE.Material, THREE.BufferGeometry[]>, m: THREE.Material, cx: number, cy: number, cz: number, w: number, h: number, l: number) => {
      const list = to.get(m) ?? [];
      to.set(m, list);
      list.push(BOX.clone().scale(w, h, l).translate(sx * cx, cy, cz));
    };
    const piece = (m: THREE.Material, cx: number, cy: number, cz: number, w: number, h: number, l: number) => add(door, m, cx, cy, cz, w, h, l);
    // The panel, a hair proud of the side it was cut from, and the inner card with an armrest.
    piece(pm, x - 0.03, (yb + belt) / 2, zc, 0.064, belt - yb, len - 0.012);
    piece(DOOR_CARD, x - 0.064, (yb + belt) / 2, zc, 0.006, belt - yb - 0.04, len - 0.05);
    piece(DARK, x - 0.09, belt - Math.min(0.2, (belt - yb) * 0.4), zc - len * 0.08, 0.05, 0.05, len * 0.5);
    piece(DARK, x + 0.012, belt - 0.07, z1 + Math.min(0.2, len * 0.25), 0.02, 0.03, 0.14);
    if (top > belt + 0.1) {
      // The window: the glass in a dark frame, set in to the cabin's side, on a painted sill.
      const gz0 = z0 - 0.04;
      const gz1 = z1 + 0.04;
      const wx = Math.min(winX, x - 0.01);
      piece(pm, (x + wx) / 2 - 0.01, belt + 0.012, zc, x - wx + 0.03, 0.028, len - 0.012);
      piece(GLASS, wx, (belt + top) / 2, (gz0 + gz1) / 2, 0.02, top - belt - 0.02, gz0 - gz1);
      piece(DARK, wx, top + 0.01, (gz0 + gz1) / 2, 0.035, 0.035, gz0 - gz1 + 0.07);
      piece(DARK, wx, (belt + top) / 2, gz1 - 0.017, 0.035, top - belt, 0.035);
      piece(DARK, wx, (belt + top) / 2, gz0 + 0.017, 0.035, top - belt, 0.035);
    } else if (top > belt) piece(pm, x - 0.03, (belt + top) / 2, zc, 0.064, top - belt, len - 0.012);
    // The opening: dark, a scuff plate on the sill, the seat's side, painted shut faces.
    const hole = (m: THREE.Material, cx: number, cy: number, cz: number, w: number, h: number, l: number) => add(open, m, cx, cy, cz, w, h, l);
    const ht = Math.max(belt, top) - yb;
    hole(OPENING, x + 0.003, yb + ht / 2, zc, 0.006, ht, len - 0.01);
    hole(SILL, x + 0.007, yb + 0.02, zc, 0.006, 0.035, len - 0.06);
    hole(SEAT_SIDE, x + 0.007, yb + (belt - yb) * 0.6, z1 + len * 0.42, 0.004, (belt - yb) * 0.32, Math.min(0.55, len * 0.6));
    hole(pm, x + 0.008, yb + ht / 2, z0 - 0.018, 0.01, ht, 0.03);
    hole(pm, x + 0.008, yb + ht / 2, z1 + 0.018, 0.01, ht, 0.03);
    // The paint follows the body's material (dents, burns); the rest are shared materials.
    let k = 0;
    for (const [to, put] of [[door, (mm: THREE.Mesh, f?: THREE.Mesh) => rig.addPiece(mm, f)], [open, (mm: THREE.Mesh, f?: THREE.Mesh) => rig.addOpening(mm, f)]] as const) {
      for (const [m, list] of to) {
        const gk = `${key}|${k++}`;
        let g = boxDoorGeos.get(gk);
        if (!g) {
          g = mergeGeometries(list, false)!;
          boxDoorGeos.set(gk, g);
        }
        for (const l of list) l.dispose();
        const mesh = new THREE.Mesh(g, m);
        const painted = m === pm;
        mesh.castShadow = painted && to === door;
        put(mesh, painted ? this.paint : undefined);
      }
    }
  }
}

export function buildVehicle(spec: VehicleSpec, color: number, detail = false): VehicleModel {
  // Ultra: motorbikes, boats, the buggy, the cable car and the tank have their own models.
  if (detail && hasSpecialHD(spec)) return buildSpecialHD(spec, color);
  HD = detail;
  // Ultra: tail lamps glow a little (running lights) so they read at night through the grade.
  if (HD) (BRAKE_OFF as THREE.MeshStandardMaterial).emissive?.setHex(0x7a0010);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const L = spec.length;
  const W = spec.width;
  const H = spec.height;
  const paintMat = HD ? paintHD(color) : mat(color, { rough: 0.35, metal: 0.45 });
  const paint: THREE.Mesh[] = [];
  const P = (x: number, y: number, z: number, w: number, h: number, l: number) => {
    const m = box(body, paintMat, x, y, z, w, h, l);
    paint.push(m);
    return m;
  };
  // Ultra cars get bigger wheels (modern rim/tyre sizes): the visual radius only, the sim is unchanged.
  const hdCar = HD && hasBodyHD(spec) && spec.body !== 'bus' && spec.body !== 'truck' && spec.body !== 'van';
  const wheelR = (spec.body === 'bus' || spec.body === 'truck' ? 0.52 : spec.body === 'bike' ? 0.34 : spec.body === 'buggy' ? 0.45 : spec.body === 'suv' || spec.body === 'pickup' ? 0.42 : 0.36) * (hdCar ? 1.07 : 1);
  const base = wheelR * 0.75;
  const brake: THREE.Mesh[] = [];
  const sirenRed: THREE.Mesh[] = [];
  const sirenBlue: THREE.Mesh[] = [];
  let rider: THREE.Group | null = null;
  let turretGroup: THREE.Group | undefined;
  let gunGroup: THREE.Group | undefined;
  // Seats: [x, y, z] of the driver (left, +x) and passenger, filled in per body below.
  let seat: { x: number; y: number; z: number; scale: number } | null = null;
  let underglow: THREE.Mesh | null = null;
  const headlight = glow(0xfff6d8);

  const lights = (y: number, zFront: number, zRear: number, w: number) => {
    box(body, headlight, -w / 2 + 0.25, y, zFront, 0.34, 0.14, 0.06, false);
    box(body, headlight, w / 2 - 0.25, y, zFront, 0.34, 0.14, 0.06, false);
    brake.push(box(body, BRAKE_OFF, -w / 2 + 0.22, y, zRear, 0.38, 0.14, 0.06, false));
    brake.push(box(body, BRAKE_OFF, w / 2 - 0.22, y, zRear, 0.38, 0.14, 0.06, false));
  };

  let axlesHD: number[] | null = null;
  let placeHole: VehicleModel['placeHole'];
  let cracked: THREE.Material | undefined;
  let door: DoorRig | undefined;
  let doorR: DoorRig | undefined;
  /** High / Low: where the front doors are cut from the box body. */
  let boxDoor: BoxDoor | null = null;
  let rimHD: RimDesign | undefined;
  let rimDust = 0;
  if (HD && hasBodyHD(spec)) {
    // Ultra: lofted body with real lamps, glass, trim and interior (vehicleHD.ts).
    const out = bodyHD(body, root, spec, color, wheelR);
    paint.push(...out.paint);
    brake.push(...out.brake);
    sirenRed.push(...out.sirenRed);
    sirenBlue.push(...out.sirenBlue);
    seat = out.seat;
    axlesHD = out.axles;
    rimHD = out.rim;
    rimDust = out.rimDust;
    placeHole = out.placeHole;
    [door, doorR] = out.doors;
    cracked = crackedHD();
    // Only the lowrider has neons: a faint soft pool, the rest just sit on their contact shadow.
    if (spec.kind === 'lowrider') underglow = softUnderglow(root, W, L, color);
  } else switch (spec.body) {
    case 'car':
    case 'limo':
    case 'hatch':
    case 'coupe':
    case 'super':
    case 'suv': {
      // The beltline is where the sim's glass starts (bodyBox.ts glassLine).
      const low = spec.body === 'super' ? 0.44 : spec.body === 'coupe' ? 0.52 : 0.55;
      const bh = H * low;
      const cabLen = spec.body === 'limo' ? L * 0.66 : spec.body === 'hatch' ? L * 0.55 : spec.body === 'super' ? L * 0.34 : spec.body === 'coupe' ? L * 0.42 : spec.body === 'suv' ? L * 0.62 : L * 0.5;
      const cabOff = spec.body === 'hatch' ? -L * 0.14 : spec.body === 'super' ? -L * 0.02 : spec.body === 'suv' ? -L * 0.1 : -L * 0.06;
      const ch = H - bh;
      seat = { x: W * 0.2, y: base + bh - 0.12, z: cabOff + cabLen * 0.08, scale: Math.min(1, ch / 0.62) };
      {
        P(0, base + bh / 2, 0, W, bh, L);
        // Bumpers.
        box(body, DARK, 0, base + 0.18, L / 2 + 0.03, W * 0.96, 0.22, 0.12);
        box(body, DARK, 0, base + 0.18, -L / 2 - 0.03, W * 0.96, 0.22, 0.12);
        const cabGlass = box(body, GLASS, 0, base + bh + ch * 0.45, cabOff, W * 0.86, ch * 0.9, cabLen);
        P(0, base + bh + ch * 0.93, cabOff, W * 0.84, ch * 0.14, cabLen * 0.92);
        // Front doors: from the cabin's front to the B-pillar (two-door bodies: most of the cabin).
        const two = spec.body === 'coupe' || spec.body === 'super';
        const z0 = cabOff + cabLen / 2 - 0.04;
        const open = spec.kind === 'convertible';
        boxDoor = {
          z0, z1: Math.max(two ? cabOff - cabLen / 2 + 0.12 : cabOff + cabLen * 0.02, z0 - (two ? 1.5 : 1.25)),
          yb: base + 0.08, belt: base + bh, x: W / 2, top: open ? base + bh : base + bh + ch * 0.84, winX: W * 0.43, glass: open ? undefined : cabGlass,
        };
        // Hood line + grille.
        box(body, DARK, 0, base + bh * 0.55, L / 2 + 0.01, W * 0.5, bh * 0.35, 0.04, false);
        lights(base + bh * 0.72, L / 2 + 0.02, -L / 2 - 0.02, W);
      }
      if (spec.body === 'super' || spec.kind === 'sports' || spec.kind === 'interceptor') {
        // Rear wing.
        box(body, DARK, 0, base + bh + 0.32, -L / 2 + 0.25, W * 0.92, 0.06, 0.4);
        box(body, DARK, -W * 0.35, base + bh + 0.15, -L / 2 + 0.25, 0.06, 0.3, 0.2);
        box(body, DARK, W * 0.35, base + bh + 0.15, -L / 2 + 0.25, 0.06, 0.3, 0.2);
      }
      if (spec.kind === 'muscle') {
        P(0, base + bh + 0.06, L * 0.22, W * 0.35, 0.14, L * 0.28); // hood scoop
        box(body, glow(0xffffff), -0.25, base + bh + 0.005, L * 0.15, 0.18, 0.01, L * 0.6, false); // racing stripes
        box(body, glow(0xffffff), 0.25, base + bh + 0.005, L * 0.15, 0.18, 0.01, L * 0.6, false);
      }
      if (spec.kind === 'lowrider') {
        box(body, CHROME, 0, base + 0.1, 0, W + 0.04, 0.06, L * 0.9, false);
      }
      if (spec.kind === 'taxi') {
        box(body, glow(0xfff3a0), 0, H + base + 0.12, cabOff, 0.7, 0.24, 0.3, false);
        box(body, mat(0x111111), 0, base + bh * 0.6, 0, W + 0.02, 0.18, L * 0.5, false); // checker stripe
      }
      if (spec.kind === 'cruiser' || spec.kind === 'swat') {
        if (spec.kind === 'cruiser') {
          box(body, mat(0x111111, { rough: 0.4 }), 0, base + bh * 0.5, 0, W + 0.02, bh * 0.55, L * 0.45, false); // doors
          box(body, mat(0x111111, { rough: 0.4 }), 0, base + bh + 0.01, L * 0.3, W * 0.9, 0.02, L * 0.3, false); // hood
        }
        const y = H + base + 0.1;
        box(body, DARK, 0, y - 0.05, cabOff, W * 0.8, 0.08, 0.3, false);
        sirenRed.push(box(body, mat(0x550000), -W * 0.22, y + 0.05, cabOff, W * 0.36, 0.14, 0.26, false));
        sirenBlue.push(box(body, mat(0x000055), W * 0.22, y + 0.05, cabOff, W * 0.36, 0.14, 0.26, false));
      }
      if (spec.kind === 'interceptor') {
        sirenRed.push(box(body, mat(0x550000), -0.3, base + bh * 0.6, L / 2 + 0.04, 0.3, 0.1, 0.04, false));
        sirenBlue.push(box(body, mat(0x000055), 0.3, base + bh * 0.6, L / 2 + 0.04, 0.3, 0.1, 0.04, false));
        sirenRed.push(box(body, mat(0x550000), -0.35, base + bh + ch * 0.8, cabOff + cabLen / 2 - 0.1, 0.3, 0.06, 0.06, false));
        sirenBlue.push(box(body, mat(0x000055), 0.35, base + bh + ch * 0.8, cabOff + cabLen / 2 - 0.1, 0.3, 0.06, 0.06, false));
      }
      if (spec.kind === 'swat' || spec.kind === 'guard') {
        box(body, DARK, 0, base + bh * 0.5, L / 2 + 0.2, W * 0.9, bh * 0.8, 0.25); // push bar
      }
      if (spec.kind === 'guard') {
        // Roof rack, spare wheel, and red/blue lights in the grille only.
        box(body, DARK, 0, H + base + 0.08, 0, W * 0.85, 0.06, L * 0.55, false);
        box(body, DARK, 0, base + bh * 0.9, -L / 2 - 0.12, 0.7, 0.7, 0.2);
        sirenRed.push(box(body, mat(0x550000), -0.35, base + bh * 0.55, L / 2 + 0.33, 0.25, 0.1, 0.04, false));
        sirenBlue.push(box(body, mat(0x000055), 0.35, base + bh * 0.55, L / 2 + 0.33, 0.25, 0.1, 0.04, false));
      }
      if (spec.kind === 'convertible') {
        // Top down: no roof, just a windscreen frame.
        body.children.filter((c) => (c as THREE.Mesh).material === GLASS || paint.includes(c as THREE.Mesh)).forEach((c) => {
          if (c.position.y > base + bh + 0.05 && c !== body.children[0]) c.visible = false;
        });
        box(body, GLASS, 0, base + bh + 0.22, cabOff + cabLen / 2, W * 0.86, 0.42, 0.05, false);
      }
      if (spec.kind === 'classic') {
        box(body, CHROME, 0, base + bh * 0.35, L / 2 + 0.06, W + 0.04, 0.12, 0.1, false); // chrome bumpers
        box(body, CHROME, 0, base + bh * 0.35, -L / 2 - 0.06, W + 0.04, 0.12, 0.1, false);
        for (const s of [-1, 1]) box(body, paintMat, s * (W / 2 - 0.12), base + bh + 0.12, -L * 0.42, 0.08, 0.3, L * 0.18); // tail fins
      }
      if (spec.kind === 'hotrod') box(body, CHROME, 0, base + bh + 0.25, L * 0.32, 0.5, 0.4, 0.6); // engine poking out
      if (spec.kind === 'rally') {
        box(body, DARK, 0, base + bh + ch + 0.06, cabOff, W * 0.7, 0.05, 0.4, false); // roof scoop
        box(body, mat(0xffffff), 0, base + bh * 0.7, 0, W + 0.02, 0.18, L * 0.6, false); // livery stripe
      }
      if (spec.kind === 'luxury') box(body, CHROME, 0, base + bh * 0.6, L / 2 + 0.03, W * 0.4, bh * 0.5, 0.05, false); // grille
      if (spec.kind === 'offroad') {
        box(body, DARK, 0, base + bh * 0.4, L / 2 + 0.18, W * 0.95, bh * 0.6, 0.15); // bull bar
        box(body, DARK, 0, H + base + 0.1, cabOff, W * 0.8, 0.08, cabLen * 0.8, false); // roof rack
      }
      if (spec.kind === 'sports' || spec.kind === 'supercar' || spec.kind === 'lowrider') {
        if (spec.kind === 'lowrider') underglow = softUnderglow(root, W, L, color);
      }
      break;
    }
    case 'pickup': {
      const bh = H * 0.5;
      P(0, base + bh / 2, 0, W, bh, L);
      box(body, DARK, 0, base + 0.2, L / 2 + 0.04, W, 0.26, 0.14);
      // The cab is where the sim has it (bodyBox.ts cabinSpan: -0.05 L .. 0.3 L), its roof clear of the
      // driver's head (a few cm over the spec height, like the Ultra cab).
      const cabLen = L * 0.35;
      const cabZ = L * 0.125;
      seat = { x: W * 0.2, y: base + bh - 0.1, z: cabZ, scale: 1 };
      const gTop = base + H - 0.02;
      const cabGlass = box(body, GLASS, 0, (base + bh + gTop) / 2, cabZ, W * 0.9, gTop - base - bh, cabLen);
      P(0, base + H + 0.02, cabZ, W * 0.9, 0.1, cabLen);
      boxDoor = { z0: cabZ + cabLen / 2 - 0.04, z1: cabZ - cabLen / 2 + 0.1, yb: base + 0.08, belt: base + bh, x: W / 2, top: base + bh + (gTop - base - bh) * 0.93, winX: W * 0.45, glass: cabGlass };
      // Bed walls, from the back of the cab to the tailgate.
      const bed0 = cabZ - cabLen / 2 - 0.02;
      const bed1 = -L / 2;
      const bedZ = (bed0 + bed1) / 2;
      const bedL = bed0 - bed1;
      P(-W / 2 + 0.06, base + bh + 0.25, bedZ, 0.12, 0.5, bedL);
      P(W / 2 - 0.06, base + bh + 0.25, bedZ, 0.12, 0.5, bedL);
      P(0, base + bh + 0.25, -L / 2 + 0.06, W, 0.5, 0.12);
      box(body, DARK, 0, base + bh + 0.02, bedZ, W - 0.3, 0.04, bedL - 0.1, false);
      if (spec.kind === 'towtruck') {
        box(body, DARK, 0, base + bh + 0.9, -L * 0.32, 0.18, 1.6, 0.18); // boom
        box(body, DARK, 0, base + bh + 1.6, -L * 0.42, 0.14, 0.14, 0.9);
        box(body, mat(0xffb703), 0, base + H + 0.13, cabZ, W * 0.6, 0.12, 0.25, false); // amber bar
      }
      lights(base + bh * 0.75, L / 2 + 0.02, -L / 2 - 0.02, W);
      break;
    }
    case 'van': {
      seat = { x: W * 0.22, y: base + H * 0.42, z: L / 2 - 0.75, scale: 1 };
      // The driver sits where the sim says (drivers.ts DRAWN_SEAT), the glass starts at its glassLine.
      // Like the Ultra van: a short bonnet, a raked windscreen just ahead of the driver's head.
      const sz = drawnSeat(spec.kind)?.z ?? seat.z;
      const g0 = glassLine(spec);
      const g1 = base + H * 0.93;
      const zfb = Math.min(L / 2 - 0.6, sz + 1.1);
      const zt = zfb - (g1 - g0) * 0.5;
      // Below the glass line the full length; above it the box stops at the windscreen's top.
      P(0, (base + g0) / 2, -0.03, W, g0 - base, L - 0.06);
      P(0, (g0 + base + H) / 2, (zt - L / 2) / 2, W, base + H - g0, zt + L / 2);
      const ws = new THREE.Mesh(wedge(), GLASS);
      ws.position.set(0, (g0 + g1) / 2, (zt + zfb) / 2);
      ws.scale.set(W * 0.96, g1 - g0, zfb - zt);
      body.add(ws);
      // Side windows from behind the seat to the windscreen; the front doors cut from them over the seat.
      const dz0 = Math.min(zt - 0.03, sz + 0.85);
      const dz1 = dz0 - 1.3;
      const pz1 = dz1 - 0.8;
      const pz0 = zt - 0.02;
      const panes = [1, -1].map((sx) => box(body, GLASS, sx * (W / 2 + 0.005), (g0 + g1) / 2, (pz0 + pz1) / 2, 0.02, g1 - g0, pz0 - pz1));
      boxDoor = { z0: dz0, z1: dz1, yb: base + 0.1, belt: g0, x: W / 2, top: g1, winX: W / 2 - 0.01, panes };
      // Side stripes along the back, clear of the windows.
      const sz0 = -L / 2 + 0.3;
      const sz1 = Math.max(sz0 + 0.5, pz1 - 0.08);
      if (spec.kind === 'ambulance') ambulanceDressing(body, W, L, H, base, zt, sz0, sz1, sirenRed, sirenBlue);
      else {
        box(body, glow(0xff5fb8), W / 2 + 0.01, base + H * 0.3, (sz0 + sz1) / 2, 0.01, 0.3, sz1 - sz0, false);
        box(body, glow(0xff5fb8), -W / 2 - 0.01, base + H * 0.3, (sz0 + sz1) / 2, 0.01, 0.3, sz1 - sz0, false);
      }
      if (spec.kind === 'icecream') {
        box(body, mat(0xf4a261), 0, base + H + 0.25, 0, 0.35, 0.5, 0.35); // cone
        box(body, mat(0xffc8dd), 0, base + H + 0.6, 0, 0.5, 0.35, 0.5); // scoop
        box(body, mat(0xffc8dd), W / 2 + 0.02, base + H * 0.55, (sz0 + sz1) / 2, 0.01, 0.6, Math.min(L * 0.45, sz1 - sz0), false); // serving hatch
      }
      lights(base + 0.6, L / 2 - 0.04, -L / 2 - 0.02, W);
      break;
    }
    case 'bus': {
      seat = { x: W * 0.28, y: base + H * 0.32, z: L / 2 - 1.0, scale: 1 };
      P(0, base + H / 2, 0, W, H, L);
      // Glazed from the driver's waist up (bodyBox.ts glassLine: 0.78 m above the floor line).
      const g0 = glassLine(spec);
      const g1 = base + H * 0.8;
      for (const s of [-1, 1]) box(body, GLASS, s * (W / 2 + 0.01), (g0 + g1) / 2, 0, 0.02, g1 - g0, L * 0.85);
      box(body, GLASS, 0, (g0 + base + H * 0.86) / 2, L / 2 + 0.01, W * 0.9, base + H * 0.86 - g0, 0.02);
      box(body, glow(0xfff04f), 0, base + H - 0.25, L / 2 + 0.02, W * 0.7, 0.3, 0.02, false);
      box(body, mat(0xffffff), 0, base + 0.45, 0, W + 0.03, 0.25, L, false);
      lights(base + 0.6, L / 2 + 0.02, -L / 2 - 0.02, W);
      break;
    }
    case 'truck': {
      const cabL = spec.kind === 'armored' ? L * 0.3 : L * 0.25;
      seat = { x: W * 0.22, y: base + H * 0.4, z: L / 2 - cabL * 0.45, scale: 1 };
      P(0, base + H * 0.42, L / 2 - cabL / 2, W, H * 0.84, cabL);
      // Windscreen and cab side windows from the sim's glass line (bodyBox.ts glassLine: 0.4 H).
      const g0 = glassLine(spec);
      const g1 = base + H * 0.81;
      box(body, GLASS, 0, (g0 + g1) / 2, L / 2 + 0.01, W * 0.9, g1 - g0, 0.04);
      const dz0 = L / 2 - 0.3;
      const dz1 = L / 2 - cabL + 0.15;
      const panes = [1, -1].map((sx) => box(body, GLASS, sx * (W / 2 + 0.005), (g0 + g1) / 2, (dz0 + dz1) / 2, 0.02, g1 - g0, dz0 - dz1 - 0.1));
      boxDoor = { z0: dz0, z1: dz1, yb: wheelR * 2 + 0.06, belt: g0, x: W / 2, top: g1, winX: W / 2, panes };
      if (spec.kind === 'firetruck') {
        fireEngineBody(body, P, spec, base, cabL, wheelR, sirenRed, sirenBlue);
        lights(base + 0.55, L / 2 + 0.02, -L / 2 - 0.02, W);
        break;
      }
      const cargoMat = spec.kind === 'armored' ? mat(0x8a96a3, { metal: 0.7, rough: 0.35 }) : mat(0xf2f2f2);
      box(body, cargoMat, 0, base + H / 2 + 0.05, -cabL / 2, W, H, L - cabL - 0.1);
      if (spec.kind === 'armored') {
        box(body, glow(0x2ef2a0), 0, base + H * 0.8, -cabL / 2, W + 0.02, 0.18, (L - cabL) * 0.9, false);
        box(body, DARK, 0, base + H * 0.5, -L / 2 + 0.02, W * 0.8, H * 0.8, 0.06);
      } else {
        box(body, glow(0x18f0ff), W / 2 + 0.01, base + H * 0.6, -cabL / 2, 0.01, 0.5, (L - cabL) * 0.8, false);
        box(body, glow(0x18f0ff), -W / 2 - 0.01, base + H * 0.6, -cabL / 2, 0.01, 0.5, (L - cabL) * 0.8, false);
      }
      lights(base + 0.6, L / 2 + 0.02, -L / 2 - 0.02, W);
      break;
    }
    case 'bike': {
      P(0, base + 0.45, 0, 0.3, 0.35, L * 0.55);
      P(0, base + 0.7, L * 0.15, 0.36, 0.25, 0.6); // tank
      box(body, DARK, 0, base + 0.72, -L * 0.18, 0.3, 0.1, 0.6); // seat
      box(body, CHROME, 0, base + 0.95, L * 0.33, 0.7, 0.05, 0.05); // bars
      box(body, CHROME, 0, base + 0.55, L * 0.38, 0.06, 0.6, 0.06); // fork
      box(body, headlight, 0, base + 0.85, L / 2 - 0.05, 0.18, 0.14, 0.05, false);
      brake.push(box(body, BRAKE_OFF, 0, base + 0.7, -L / 2 + 0.05, 0.2, 0.08, 0.04, false));
      rider = new THREE.Group();
      const skin = mat(0xe0ac69);
      box(rider, mat(0x111111), 0, base + 1.25, -0.05, 0.42, 0.6, 0.3); // jacket
      box(rider, mat(0xff2fa8, { rough: 0.2 }), 0, base + 1.75, 0, 0.32, 0.32, 0.34); // helmet
      box(rider, skin, 0, base + 1.1, 0.35, 0.5, 0.1, 0.1);
      box(rider, mat(0x1f2937), -0.16, base + 0.8, 0.05, 0.14, 0.14, 0.6);
      box(rider, mat(0x1f2937), 0.16, base + 0.8, 0.05, 0.14, 0.14, 0.6);
      rider.rotation.x = 0.25;
      body.add(rider);
      break;
    }
    case 'cablecar': {
      // Red lower body, cream upper with open sides, slatted roof and running boards.
      P(0, base + 0.7, 0, W, 1.0, L);
      const cream = mat(0xf3e9d2);
      box(body, cream, 0, base + 2.0, 0, W * 0.96, 1.6, L * 0.62);
      box(body, GLASS, 0, base + 2.15, 0, W * 0.98, 0.9, L * 0.58, false);
      for (const sgn of [-1, 1]) {
        box(body, mat(0x6b4a2b), sgn * (W / 2 + 0.25), base + 0.35, 0, 0.5, 0.08, L * 0.9); // running boards
        for (let k = 0; k < 4; k++) box(body, mat(0x6b4a2b), sgn * (W / 2 - 0.05), base + 2.0, -L * 0.42 + k * 0.28 + (sgn > 0 ? L * 0.62 : 0) * 0, 0.08, 1.6, 0.08);
      }
      for (const end of [-1, 1]) box(body, mat(0x6b4a2b), 0, base + 2.0, end * (L / 2 - 0.6), W * 0.9, 1.6, 0.1); // end bulkheads
      box(body, mat(0x2b2b2b), 0, base + 2.95, 0, W * 1.05, 0.2, L * 1.02); // roof
      box(body, glow(0xfff2c0), 0, base + 3.2, L / 2 - 0.4, 0.5, 0.3, 0.3, false); // headlamp
      box(body, glow(0xfff2c0), 0, base + 3.2, -L / 2 + 0.4, 0.5, 0.3, 0.3, false);
      // A few passengers hanging on the outside, as one does.
      for (const [sx, sz, c] of [[1, 1.6, 0x1e6091], [1, -0.8, 0xe9c46a], [-1, 0.6, 0x2a9d8f]] as const) {
        box(body, mat(c), sx * (W / 2 + 0.3), base + 1.5, sz, 0.4, 1.2, 0.35);
        box(body, mat(0xe0ac69), sx * (W / 2 + 0.3), base + 2.3, sz, 0.3, 0.32, 0.3);
      }
      break;
    }
    case 'boat': {
      if (spec.kind === 'jetski') {
        // A jet ski: low hull, a saddle and handlebars; the rider sits on top.
        P(0, 0.25, -0.1, W, 0.5, L * 0.85);
        const nose = new THREE.Mesh(new THREE.ConeGeometry(W * 0.5, L * 0.35, 4), paintMat);
        nose.rotation.set(Math.PI / 2, Math.PI / 4, 0);
        nose.position.set(0, 0.25, L * 0.42);
        body.add(nose);
        box(body, DARK, 0, 0.62, -0.25, 0.45, 0.25, L * 0.45); // saddle
        box(body, DARK, 0, 0.85, L * 0.18, 0.7, 0.06, 0.06, false); // bars
        box(body, mat(0xffffff), 0, 0.52, L * 0.25, W * 0.7, 0.05, 0.5, false);
        seat = { x: 0, y: 0.55, z: -0.15, scale: 1 };
        break;
      }
      // Hull: a deep box with a tapered bow, a deck, a windscreen and an outboard.
      const hullMat = paintMat;
      const hull = new THREE.Mesh(BOX, hullMat);
      hull.scale.set(W, H * 0.55, L * 0.72);
      hull.position.set(0, H * 0.18, -L * 0.1);
      hull.castShadow = true;
      body.add(hull);
      paint.push(hull);
      const bow = new THREE.Mesh(new THREE.ConeGeometry(W * 0.55, L * 0.32, 4), hullMat);
      bow.rotation.set(Math.PI / 2, Math.PI / 4, 0);
      bow.scale.set(1, 1, 0.55);
      bow.position.set(0, H * 0.22, L * 0.38);
      body.add(bow);
      box(body, mat(0xf3efe6, { rough: 0.6 }), 0, H * 0.47, -L * 0.1, W * 0.92, 0.06, L * 0.68, false); // deck
      box(body, GLASS, 0, H * 0.7, L * 0.05, W * 0.8, H * 0.35, 0.08, false); // windscreen
      if (spec.kind === 'fishingboat') {
        box(body, mat(0xf3efe6), 0, H * 0.85, -L * 0.05, W * 0.7, H * 0.7, L * 0.25); // wheelhouse
        box(body, DARK, 0, H * 1.5, -L * 0.3, 0.08, H * 1.2, 0.08, false); // mast
      }
      if (spec.kind === 'policeboat') {
        sirenRed.push(box(body, mat(0x550000), -0.3, H * 1.0, 0, 0.4, 0.14, 0.2, false));
        sirenBlue.push(box(body, mat(0x000055), 0.3, H * 1.0, 0, 0.4, 0.14, 0.2, false));
        box(body, mat(0xffffff), 0, H * 0.32, -L * 0.1, W + 0.02, 0.16, L * 0.6, false); // stripe
      }
      box(body, DARK, 0, H * 0.35, -L * 0.47, 0.45, H * 0.6, 0.35); // outboard motor
      seat = { x: W * 0.18, y: H * 0.47, z: -L * 0.05, scale: 1 };
      lights(H * 0.5, L * 0.5, -L * 0.46, W * 0.6);
      break;
    }
    case 'tank': {
      // Tracks, a sloped hull, and a turret with a long gun.
      const trackMat = mat(0x22231f, { rough: 0.9 });
      for (const s of [-1, 1]) {
        box(body, trackMat, s * (W / 2 - 0.35), 0.55, 0, 0.7, 1.1, L);
        for (let k = -2; k <= 2; k++) box(body, mat(0x3a3b35), s * (W / 2 + 0.01), 0.5, k * L * 0.18, 0.04, 0.55, 0.55, false); // road wheels
      }
      P(0, 1.25, 0, W - 1.2, 0.8, L * 0.95);
      P(0, 1.45, L * 0.47, W - 1.3, 0.4, 0.5);
      turretGroup = new THREE.Group();
      turretGroup.position.set(0, 1.65, -L * 0.05);
      const t = new THREE.Mesh(BOX, paintMat);
      t.scale.set(W * 0.6, 0.75, L * 0.42);
      t.position.y = 0.38;
      t.castShadow = true;
      turretGroup.add(t);
      paint.push(t);
      // The gun on its trunnion (elevates and recoils: the renderer moves `gunGroup`).
      gunGroup = new THREE.Group();
      gunGroup.position.set(0, 0.42, L * 0.17);
      gunGroup.userData.muzzle = L * 0.62;
      turretGroup.add(gunGroup);
      const gun = new THREE.Mesh(BOX, mat(0x2f3129, { metal: 0.4 }));
      gun.scale.set(0.2, 0.2, L * 0.62);
      gun.position.set(0, 0, L * 0.31);
      gunGroup.add(gun);
      const mantlet = new THREE.Mesh(BOX, paintMat);
      mantlet.scale.set(0.7, 0.45, 0.3);
      mantlet.position.set(0, 0, L * 0.04);
      gunGroup.add(mantlet);
      const hatch = new THREE.Mesh(BOX, mat(0x3b4220));
      hatch.scale.set(0.6, 0.12, 0.6);
      hatch.position.set(0.4, 0.82, -0.3);
      turretGroup.add(hatch);
      body.add(turretGroup);
      lights(1.3, L / 2, -L / 2, W - 1.4);
      break;
    }
    case 'buggy': {
      P(0, base + 0.25, 0, W * 0.8, 0.2, L * 0.9);
      const tube = mat(color, { rough: 0.3, metal: 0.7 });
      for (const sx of [-1, 1]) {
        box(body, tube, sx * W * 0.38, base + 0.85, -0.2, 0.08, 1.1, 0.08);
        box(body, tube, sx * W * 0.38, base + 0.85, 0.6, 0.08, 1.1, 0.08);
        box(body, tube, sx * W * 0.38, base + 1.38, 0.2, 0.08, 0.08, 0.9);
      }
      box(body, tube, 0, base + 1.38, -0.2, W * 0.8, 0.08, 0.08);
      box(body, tube, 0, base + 1.38, 0.6, W * 0.8, 0.08, 0.08);
      box(body, DARK, 0, base + 0.55, -0.1, 0.5, 0.5, 0.5); // seat
      seat = { x: 0, y: base + 0.8, z: -0.1, scale: 1 };
      box(body, mat(0x555555, { metal: 0.6 }), 0, base + 0.6, -L * 0.38, W * 0.6, 0.5, 0.5); // engine
      lights(base + 0.5, L / 2, -L / 2, W * 0.8);
      break;
    }
  }

  // High / Low (and Ultra's box bodies): seat people where the sim has them (drivers.ts DRAWN_SEAT,
  // measured from the Ultra model), so what you aim at is what the rounds hit.
  if (seat && !(HD && hasBodyHD(spec))) seat = drawnSeat(spec.kind) ?? seat;
  // Seated people: torso, head and arms, in a shirt colour set by the renderer.
  const occupants: { group: THREE.Group; shirt: THREE.MeshStandardMaterial }[] = [];
  if (seat && spec.body !== 'bike' && spec.body !== 'cablecar') {
    const skin = mat(0xd9a57a, { rough: 0.8 });
    const places = spec.body === 'buggy' ? [seat.x] : [seat.x, -seat.x];
    for (const sx of places) {
      const shirt = new THREE.MeshStandardMaterial({ color: 0x5a8cff, roughness: 0.8 });
      const k = seat.scale;
      if (HD) {
        const g = seatedHD(shirt, skin, mat([0x1b1b1b, 0x3b2314, 0x6b4423, 0xd9b26f][occupants.length % 4], { rough: 0.9 }), k);
        g.position.set(sx, seat.y, seat.z);
        g.visible = false;
        body.add(g);
        occupants.push({ group: g, shirt });
        continue;
      }
      const g = new THREE.Group();
      const torso = new THREE.Mesh(BOX, shirt);
      // Chest 0.26 x scale above the seat, head 0.7 (drivers.ts SEATED_CHEST / SEATED_HEAD).
      torso.scale.set(0.42 * k, 0.54 * k, 0.26 * k);
      torso.position.set(0, 0.27 * k, 0);
      g.add(torso);
      const head = new THREE.Mesh(BOX, skin);
      head.scale.set(0.22 * k, 0.24 * k, 0.22 * k);
      head.position.set(0, 0.7 * k, 0.02);
      g.add(head);
      for (const ax of [-1, 1]) {
        const arm = new THREE.Mesh(BOX, shirt);
        arm.scale.set(0.1 * k, 0.1 * k, 0.4 * k);
        arm.position.set(ax * 0.2 * k, 0.32 * k, 0.22 * k); // hands on the wheel
        g.add(arm);
      }
      g.position.set(sx, seat.y, seat.z);
      g.visible = false;
      body.add(g);
      occupants.push({ group: g, shirt });
    }
  }

  // Wheels.
  const wheels: THREE.Group[] = [];
  const frontWheels: THREE.Group[] = [];
  const axles = axlesHD ? [...axlesHD] : spec.body === 'bike' ? [spec.wheelBase / 2, -spec.wheelBase / 2] : spec.body === 'bus' || spec.body === 'truck' || spec.kind === 'limo' ? [spec.wheelBase / 2, -spec.wheelBase / 2 + 0.2, -spec.wheelBase / 2 - 1.1] : [spec.wheelBase / 2, -spec.wheelBase / 2];
  const sides = spec.body === 'bike' ? [0] : [-1, 1];
  const tireW = spec.body === 'bike' ? 0.16 : spec.body === 'buggy' ? 0.42 : HD && (spec.body === 'bus' || spec.body === 'truck') ? 0.32 : HD && (spec.kind === 'supercar' || spec.kind === 'sports' || spec.kind === 'gt' || spec.kind === 'muscle') ? 0.32 : hdCar ? 0.29 : 0.28;
  if (spec.body === 'boat' || spec.body === 'tank') axles.length = 0;
  axles.forEach((z, ai) => {
    for (const sdx of sides) {
      const g = new THREE.Group();
      g.position.set(sdx * (W / 2 - (spec.body === 'buggy' ? -0.1 : axlesHD ? tireW / 2 + 0.008 : 0.12)), wheelR, z);
      if (HD) {
        // Heavies (lorries, the bus) run twin tyres on the back axles.
        const dual = ai > 0 && (spec.body === 'truck' || spec.body === 'bus');
        const w = wheelHD(spec, spec.kind === 'lowrider' || spec.kind === 'limo' || spec.kind === 'classic' || spec.kind === 'firetruck', rimHD, rimDust, dual);
        w.scale.set(tireW * (sdx || 1), wheelR, wheelR);
        g.add(w);
      } else {
        const t = new THREE.Mesh(WHEEL, TIRE);
        t.scale.set(tireW, wheelR, wheelR);
        t.castShadow = true;
        g.add(t);
        const r = new THREE.Mesh(WHEEL, spec.kind === 'lowrider' || spec.kind === 'limo' ? CHROME : RIM);
        r.scale.set(tireW + 0.02, wheelR * 0.6, wheelR * 0.6);
        g.add(r);
      }
      root.add(g);
      wheels.push(g);
      if (ai === 0) frontWheels.push(g);
    }
  });

  if (boxDoor && paint.length) {
    const bd: BoxDoor = boxDoor;
    const cut = new BodyCut();
    if (bd.glass) {
      const g = bd.glass;
      // The cabin glass loses the pane over an open door (unit box, z across its length).
      const u0 = (bd.z0 - g.position.z) / g.scale.z;
      const u1 = (bd.z1 - g.position.z) / g.scale.z;
      cut.meshes.push({ mesh: g, geo: [g.geometry, cutPane(u1, u0, 1), cutPane(u1, u0, 2), cutPane(u1, u0, 3)] });
    }
    for (const [i, pane] of (bd.panes ?? []).entries()) {
      // A van's side window ends where the door's starts.
      const short = truncPane((bd.z1 - pane.position.z) / pane.scale.z);
      cut.meshes.push({ mesh: pane, geo: i === 0 ? [pane.geometry, short, pane.geometry, short] : [pane.geometry, pane.geometry, short, short] });
    }
    door = new DoorRig(body, cut, 1, new THREE.Vector3(bd.x - 0.03, (bd.yb + bd.belt) / 2, bd.z0), 0, { z0: bd.z0, z1: bd.z1, y0: bd.yb, y1: bd.top }, new DoorMakerBox(bd, 1, paint[0]));
    doorR = new DoorRig(body, cut, -1, new THREE.Vector3(-(bd.x - 0.03), (bd.yb + bd.belt) / 2, bd.z0), 0, { z0: bd.z0, z1: bd.z1, y0: bd.yb, y1: bd.top }, new DoorMakerBox(bd, -1, paint[0]));
  }

  return { root, body, paint, wheels, frontWheels, brake, sirenRed, sirenBlue, rider, occupants, turret: turretGroup, gun: gunGroup, underglow, placeHole, cracked, door, doorR, color, wheelRadius: wheelR };
}
