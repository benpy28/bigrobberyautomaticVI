/**
 * Ultra: high-detail procedural vehicle parts. A car body is a bevelled, extruded
 * side profile with real wheel arches, a sloped nose and boot; the glasshouse is
 * extruded too and pinched in towards the roof (tumblehome), framed by A/B/C
 * pillars. Then the small stuff: door shut-lines and handles, mirrors, grille
 * slats, lamp units, number plates, exhaust, wipers, aerial, a dashboard,
 * steering wheel and seats you can see through the glass, and multi-spoke rims
 * with brake discs. All original shapes; nothing here touches the simulation.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { VehicleSpec } from '../vehicle/specs';
import { CHROME, CYL, DARK, GLASS, mat, RIM, TIRE } from './materials';

/** Materials that should mirror the sky (paint clear-coat, chrome, rims, glass). */
const reflective = new Set<THREE.MeshStandardMaterial>([CHROME, RIM, GLASS]);
let envTex: THREE.Texture | null = null;

/** Ultra: hand every reflective vehicle material the baked sky map. */
export function setVehicleEnv(tex: THREE.Texture): void {
  const first = !envTex;
  envTex = tex;
  for (const m of reflective) {
    m.envMap = tex;
    if (first) m.needsUpdate = true;
  }
}

const paintCache = new Map<number, THREE.MeshPhysicalMaterial>();
/** Clear-coated metallic paint. */
export function paintHD(color: number): THREE.MeshPhysicalMaterial {
  let m = paintCache.get(color);
  if (!m) {
    m = new THREE.MeshPhysicalMaterial({ color, metalness: 0.35, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.06, envMap: envTex, envMapIntensity: 0.9 });
    paintCache.set(color, m);
    reflective.add(m);
  }
  return m;
}

const roundCache = new Map<string, THREE.BufferGeometry>();

/** A unit box with rounded edges that look right once scaled to (w, h, l). */
export function roundedUnit(w: number, h: number, l: number): THREE.BufferGeometry {
  const k = `${w.toFixed(2)}|${h.toFixed(2)}|${l.toFixed(2)}`;
  let g = roundCache.get(k);
  if (!g) {
    const r = Math.max(0.004, Math.min(0.07, Math.min(w, h, l) * 0.3));
    g = new RoundedBoxGeometry(Math.max(w, 0.01), Math.max(h, 0.01), Math.max(l, 0.01), 2, r);
    g.scale(1 / Math.max(w, 0.01), 1 / Math.max(h, 0.01), 1 / Math.max(l, 0.01));
    roundCache.set(k, g);
  }
  return g;
}

/** Drop-in for materials.box() with rounded edges (same position/scale convention). */
export function roundBox(parent: THREE.Object3D, m: THREE.Material, x: number, y: number, z: number, w: number, h: number, l: number, cast = true): THREE.Mesh {
  const mesh = new THREE.Mesh(roundedUnit(w, h, l), m);
  mesh.position.set(x, y, z);
  mesh.scale.set(w, h, l);
  mesh.castShadow = cast;
  parent.add(mesh);
  return mesh;
}

const shellCache = new Map<string, { lower: THREE.BufferGeometry; glass: THREE.BufferGeometry; roof: THREE.BufferGeometry; zfb: number; zrb: number; zft: number; zrt: number; roofY: number }>();

const BS = 0.06; // bevel size: the outline is inset by this much so the bevel brings it back out
const BT = 0.07; // bevel thickness (rounding across the width)

function extrudeAcross(shape: THREE.Shape, width: number, curveSegments = 14): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.05, width - 2 * BT), bevelEnabled: true, bevelThickness: BT, bevelSize: BS, bevelSegments: 4, curveSegments });
  // Shape x -> world z (forward), extrusion -> world x, centred.
  g.rotateY(-Math.PI / 2);
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  g.translate(-(bb.min.x + bb.max.x) / 2, 0, 0);
  g.computeVertexNormals();
  return g;
}

/** Pinch the sides in towards the top (glasshouse tumblehome). */
function tumblehome(g: THREE.BufferGeometry, y0: number, y1: number, k: number): void {
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const t = Math.min(1, Math.max(0, (pos.getY(i) - y0) / (y1 - y0)));
    pos.setX(i, pos.getX(i) * (1 - k * t));
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
}

export interface ShellDims {
  base: number;
  bh: number;
  ch: number;
  cabLen: number;
  cabOff: number;
  wheelR: number;
}

/** Windscreen and rear-window rake for a body style (metres back per metre up). */
function rakes(spec: VehicleSpec): [number, number] {
  switch (spec.body) {
    case 'super': return [1.5, 1.4];
    case 'coupe': return [1.15, 1.2];
    case 'hatch': return [0.95, 0.3];
    case 'suv': return [0.6, 0.18];
    case 'limo': return [0.8, 0.6];
    default: return [0.95, 0.7];
  }
}

function shellGeometry(spec: VehicleSpec, d: ShellDims) {
  const key = `${spec.kind}|${spec.body}`;
  const hit = shellCache.get(key);
  if (hit) return hit;
  const L = spec.length;
  const H = spec.height;
  const W = spec.width;
  const { base, bh, ch, cabLen, cabOff, wheelR } = d;
  const y0 = base - 0.04 + BS;
  const yb = base + bh - BS;
  const zF = L / 2 - BS;
  const zR = -L / 2 + BS;
  const ar = wheelR + 0.08 + BS;
  const axF = spec.wheelBase / 2;
  const axR = -spec.wheelBase / 2;
  const noseH = base + bh * (spec.body === 'super' ? 0.45 : 0.55);
  const [rf, rr] = rakes(spec);
  // Glasshouse footprint on the beltline.
  const zfb = Math.min(zF - 0.5, cabOff + cabLen / 2 + 0.25);
  const zrb = Math.max(zR + 0.12, cabOff - cabLen / 2 - (spec.body === 'hatch' || spec.body === 'suv' ? 0.2 : 0));
  const roofY = base + H - 0.035;
  let zft = zfb - ch * rf;
  let zrt = zrb + ch * rr;
  if (zft - zrt < 0.5) {
    const m = (zft + zrt) / 2;
    zft = m + 0.25;
    zrt = m - 0.25;
  }

  // Lower body, side view.
  const s = new THREE.Shape();
  s.moveTo(zR + 0.2, y0);
  s.lineTo(axR - ar, y0);
  s.lineTo(axR - ar, wheelR);
  s.absarc(axR, wheelR, ar, Math.PI, 0, true);
  s.lineTo(axR + ar, y0);
  s.lineTo(axF - ar, y0);
  s.lineTo(axF - ar, wheelR);
  s.absarc(axF, wheelR, ar, Math.PI, 0, true);
  s.lineTo(axF + ar, y0);
  s.lineTo(zF - 0.22, y0);
  s.quadraticCurveTo(zF, y0, zF, y0 + 0.2);
  s.lineTo(zF, noseH);
  // Nose rolls back into a gently rising bonnet.
  s.quadraticCurveTo(zF - 0.02, yb - 0.04, zF - 0.32, yb - 0.07);
  s.quadraticCurveTo((zF + zfb) / 2, yb - 0.01, zfb, yb);
  s.lineTo(zrb, yb);
  // Boot deck, then a rounded tail.
  s.quadraticCurveTo(zR + 0.08, yb + 0.02, zR + 0.03, yb - 0.14);
  s.lineTo(zR, y0 + 0.24);
  s.quadraticCurveTo(zR, y0, zR + 0.2, y0);
  const lower = extrudeAcross(s, W);
  lower.scale(1, 1, 1 / L); // unit length: the mesh is scaled to L (crash damage shortens it)

  // Glasshouse.
  const g = new THREE.Shape();
  const gy = yb - 0.03;
  g.moveTo(zrb, gy);
  g.lineTo(zfb, gy);
  g.lineTo(zft + 0.1, roofY - 0.05);
  g.quadraticCurveTo(zft, roofY, zft - 0.18, roofY);
  g.lineTo(zrt + 0.18, roofY);
  g.quadraticCurveTo(zrt, roofY, zrt - 0.06, roofY - 0.06);
  g.lineTo(zrb, gy);
  const glass = extrudeAcross(g, W * 0.9, 10);
  tumblehome(glass, gy, roofY, 0.17);

  // Roof skin over the top of the glass.
  const r = new THREE.Shape();
  r.moveTo(zrt + 0.02, roofY - 0.06);
  r.lineTo(zft - 0.02, roofY - 0.06);
  r.quadraticCurveTo(zft - 0.08, roofY + 0.03, zft - 0.22, roofY + 0.035);
  r.lineTo(zrt + 0.2, roofY + 0.035);
  r.quadraticCurveTo(zrt + 0.06, roofY + 0.03, zrt + 0.02, roofY - 0.06);
  const roof = extrudeAcross(r, W * 0.9 * (1 - 0.17) + 0.04, 8);

  const out = { lower, glass, roof, zfb, zrb, zft, zrt, roofY };
  shellCache.set(key, out);
  return out;
}

/** Thin bar from (y0,z0) to (y1,z1) at side x: a window pillar. */
function pillar(parent: THREE.Object3D, m: THREE.Material, x: number, y0: number, z0: number, y1: number, z1: number, t: number): THREE.Mesh {
  const len = Math.hypot(y1 - y0, z1 - z0);
  const mesh = new THREE.Mesh(roundedUnit(t, len, t * 1.2), m);
  mesh.scale.set(t, len, t * 1.2);
  mesh.position.set(x, (y0 + y1) / 2, (z0 + z1) / 2);
  mesh.rotation.x = Math.atan2(z1 - z0, y1 - y0);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

export interface ShellOut {
  /** Meshes painted in the body colour (go black when burnt). */
  paint: THREE.Mesh[];
  brake: THREE.Mesh[];
}

/** Build the detailed car body into `body`. */
export function carShellHD(body: THREE.Group, spec: VehicleSpec, paintMat: THREE.Material, headlight: THREE.Material, brakeOff: THREE.Material, d: ShellDims, seat: { x: number; y: number; z: number }): ShellOut {
  const L = spec.length;
  const W = spec.width;
  const { base, bh, wheelR } = d;
  const sh = shellGeometry(spec, d);
  const paint: THREE.Mesh[] = [];
  const brake: THREE.Mesh[] = [];
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, cast = true) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    body.add(mesh);
    return mesh;
  };
  const lower = add(sh.lower, paintMat);
  lower.scale.z = L;
  paint.push(lower);
  add(sh.glass, GLASS, false);
  paint.push(add(sh.roof, paintMat));

  const yb = base + bh;
  const trim = spec.kind === 'luxury' || spec.kind === 'classic' || spec.kind === 'limo' ? CHROME : DARK;
  const halfW = W / 2;
  const gx = (W * 0.9) / 2; // glass half-width at the beltline
  const topX = gx * (1 - 0.17);
  // Pillars: A (along the windscreen), B (between the doors), C (along the rear glass).
  for (const sx of [-1, 1]) {
    paint.push(pillar(body, paintMat, sx * (gx + topX) / 2, yb - 0.02, sh.zfb, sh.roofY, sh.zft - 0.06, 0.08));
    paint.push(pillar(body, paintMat, sx * (gx + topX) / 2, yb - 0.02, sh.zrb + 0.04, sh.roofY, sh.zrt + 0.06, spec.body === 'hatch' || spec.body === 'suv' ? 0.16 : 0.1));
    if (spec.body !== 'coupe' && spec.body !== 'super') {
      const zb = (sh.zft + sh.zrt) / 2 + 0.1;
      paint.push(pillar(body, DARK, sx * (gx + topX) / 2, yb - 0.02, zb, sh.roofY - 0.02, zb, 0.07));
    }
    // Window sill trim.
    const tr = new THREE.Mesh(roundedUnit(0.03, 0.035, sh.zfb - sh.zrb), trim);
    tr.scale.set(0.03, 0.035, sh.zfb - sh.zrb);
    tr.position.set(sx * (gx + 0.005), yb + 0.005, (sh.zfb + sh.zrb) / 2);
    body.add(tr);
  }

  // Doors: shut-lines and handles.
  const doorZ = spec.body === 'coupe' || spec.body === 'super' ? [sh.zfb - 0.05, sh.zrb + 0.15] : spec.body === 'hatch' ? [sh.zfb - 0.05, (sh.zfb + sh.zrb) / 2, sh.zrb + 0.25] : [sh.zfb - 0.05, (sh.zft + sh.zrt) / 2 + 0.1, sh.zrb + 0.15];
  const seam = mat(0x0b0b0d, { rough: 0.9 });
  for (const sx of [-1, 1]) {
    for (const z of doorZ) {
      const m = new THREE.Mesh(roundedUnit(0.006, bh * 0.62, 0.012), seam);
      m.scale.set(0.006, bh * 0.62, 0.012);
      m.position.set(sx * (halfW + 0.002), base + bh * 0.58, z);
      body.add(m);
    }
    for (let k = 0; k < doorZ.length - 1; k++) {
      const z = doorZ[k + 1] + 0.18;
      roundBox(body, trim === CHROME ? CHROME : mat(0x2a2c30, { rough: 0.4, metal: 0.5 }), sx * (halfW + 0.012), yb - 0.11, z, 0.025, 0.035, 0.16, false);
    }
    // Black sill between the arches.
    roundBox(body, DARK, sx * (halfW - 0.03), base + 0.06, 0, 0.06, 0.1, spec.wheelBase - 2 * (wheelR + 0.1), false);
    // Mirror on a stalk.
    roundBox(body, DARK, sx * (halfW + 0.05), yb + 0.03, sh.zfb - 0.18, 0.1, 0.04, 0.06, false);
    paint.push(roundBox(body, paintMat, sx * (halfW + 0.12), yb + 0.08, sh.zfb - 0.2, 0.15, 0.12, 0.1));
  }

  // Front: grille with slats, lamp units, intake, plate.
  const zF = L / 2;
  const grilleW = spec.body === 'super' ? W * 0.62 : W * 0.48;
  const gy = base + bh * (spec.body === 'super' ? 0.32 : 0.45);
  roundBox(body, mat(0x0c0d10, { rough: 0.5 }), 0, gy, zF - 0.02, grilleW, bh * 0.26, 0.06, false);
  for (let k = -1; k <= 1; k++) roundBox(body, spec.kind === 'luxury' || spec.kind === 'classic' ? CHROME : mat(0x2c2f35, { metal: 0.6, rough: 0.35 }), 0, gy + k * bh * 0.075, zF + 0.012, grilleW * 0.94, 0.018, 0.02, false);
  roundBox(body, mat(0x0c0d10), 0, base + 0.12, zF - 0.06, W * 0.7, 0.08, 0.06, false);
  const ly = base + bh * 0.72;
  for (const sx of [-1, 1]) {
    // Headlamp: chrome reflector bowl with a lens in front and a running-light strip.
    const lx = sx * (halfW - 0.3);
    const unit = new THREE.Group();
    unit.position.set(lx, ly, zF - 0.14);
    unit.rotation.x = -0.45;
    roundBox(unit, CHROME, 0, 0, 0, 0.46, 0.15, 0.2, false);
    roundBox(unit, mat(0x9aa0a8, { metal: 0.9, rough: 0.2 }), 0, 0, 0.02, 0.4, 0.11, 0.2, false);
    body.add(unit);
    // The lens itself must be a direct child (crash damage switches it off).
    roundBox(body, headlight, lx, ly - 0.005, zF - 0.1, 0.36, 0.08, 0.12, false);
    roundBox(body, mat(0xdff3ff, { emissive: 0xbfe6ff, ei: 0.8 }), lx - sx * 0.05, ly - 0.09, zF - 0.06, 0.3, 0.018, 0.04, false);
    // Tail lamp (a brake light) plus a reversing lamp.
    const tx = sx * (halfW - 0.26);
    brake.push(roundBox(body, brakeOff, tx, ly, -L / 2 + 0.04, 0.46, 0.13, 0.08, false));
    roundBox(body, mat(0xe8e8e8, { rough: 0.2 }), tx - sx * 0.3, ly, -L / 2 + 0.035, 0.12, 0.1, 0.07, false);
  }
  // Plates.
  const plate = mat(0xf2f0e6, { rough: 0.5 });
  const plateText = mat(0x1d2a4a);
  for (const end of [1, -1]) {
    const z = end * (L / 2 + 0.005);
    roundBox(body, plate, 0, base + 0.28, z, 0.52, 0.12, 0.02, false);
    roundBox(body, plateText, 0, base + 0.28, z + end * 0.011, 0.38, 0.045, 0.005, false);
  }
  // Exhaust.
  const ex = new THREE.Mesh(CYL, CHROME);
  ex.rotation.x = Math.PI / 2;
  ex.scale.set(0.045, 0.2, 0.045);
  ex.position.set(-W * 0.3, base + 0.06, -L / 2 - 0.02);
  body.add(ex);
  // Wipers and aerial.
  for (const sx of [-0.25, 0.25]) {
    const w = new THREE.Mesh(roundedUnit(0.5, 0.015, 0.02), DARK);
    w.scale.set(0.5, 0.015, 0.02);
    w.position.set(sx * W, yb + 0.03, sh.zfb - 0.06);
    w.rotation.z = sx > 0 ? 0.12 : -0.12;
    body.add(w);
  }
  const aerial = new THREE.Mesh(CYL, DARK);
  aerial.scale.set(0.008, 0.35, 0.008);
  aerial.position.set(-W * 0.22, sh.roofY + 0.2, sh.zrt + 0.15);
  aerial.rotation.x = -0.3;
  body.add(aerial);

  // Interior, seen through the glass: dashboard, steering wheel, seats.
  const trimIn = mat(0x17181b, { rough: 0.85 });
  roundBox(body, trimIn, 0, yb + 0.04, sh.zfb - 0.22, W * 0.82, 0.16, 0.34, false);
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.022, 8, 24), mat(0x101012, { rough: 0.5 }));
  wheel.position.set(seat.x, seat.y + 0.5, Math.min(sh.zfb - 0.4, seat.z + 0.42));
  wheel.rotation.x = -0.45;
  body.add(wheel);
  const seatMat = mat(0x24262b, { rough: 0.95 });
  for (const sx of [seat.x, -seat.x]) {
    roundBox(body, seatMat, sx, seat.y + 0.32, seat.z - 0.2, 0.44, 0.62, 0.12, false);
    roundBox(body, seatMat, sx, seat.y + 0.7, seat.z - 0.22, 0.24, 0.16, 0.1, false); // head rest
  }
  if (sh.zrt < seat.z - 0.7) roundBox(body, seatMat, 0, seat.y + 0.3, seat.z - 0.95, W * 0.72, 0.55, 0.14, false); // rear bench
  return { paint, brake };
}

// ---------------------------------------------------------------- wheels

const TIRE_HD = (() => {
  const pts = [
    [0.62, -0.5], [0.86, -0.5], [0.96, -0.44], [1, -0.3], [1, 0.3], [0.96, 0.44], [0.86, 0.5], [0.62, 0.5],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  return new THREE.LatheGeometry(pts, 36).rotateZ(Math.PI / 2);
})();
const DISC = new THREE.CylinderGeometry(1, 1, 1, 32).rotateZ(Math.PI / 2);
const RIM_DARK = new THREE.MeshStandardMaterial({ color: 0x1a1b1e, roughness: 0.6, metalness: 0.5 });
const BRAKE_DISC = new THREE.MeshStandardMaterial({ color: 0x6d6f73, roughness: 0.45, metalness: 0.8 });
const CALIPER = new THREE.MeshStandardMaterial({ color: 0xb3202a, roughness: 0.4, metalness: 0.3 });

/**
 * A wheel in unit size (radius 1, width 1) facing +x; the caller scales it to
 * (width * side, radius, radius). Five (or more) spokes so you can see it turn.
 */
export function wheelHD(spec: VehicleSpec, chrome: boolean): THREE.Group {
  const g = new THREE.Group();
  const tire = new THREE.Mesh(TIRE_HD, TIRE);
  tire.castShadow = true;
  g.add(tire);
  const face = chrome ? CHROME : RIM;
  const back = new THREE.Mesh(DISC, RIM_DARK);
  back.scale.set(0.7, 0.62, 0.62);
  back.position.x = 0.05;
  g.add(back);
  const lip = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.035, 6, 32).rotateY(Math.PI / 2), face);
  lip.position.x = 0.36;
  g.add(lip);
  const spokes = spec.body === 'truck' || spec.body === 'bus' ? 8 : spec.kind === 'sports' || spec.kind === 'supercar' || spec.kind === 'interceptor' ? 10 : 5;
  for (let k = 0; k < spokes; k++) {
    const s = new THREE.Mesh(roundedUnit(0.06, 0.52, 0.12), face);
    s.scale.set(0.06, 0.52, spokes > 5 ? 0.07 : 0.13);
    const a = (k / spokes) * Math.PI * 2;
    s.rotation.x = a;
    s.position.set(0.36, Math.cos(a) * 0.3, Math.sin(a) * 0.3);
    g.add(s);
  }
  const hub = new THREE.Mesh(DISC, face);
  hub.scale.set(0.1, 0.15, 0.15);
  hub.position.x = 0.38;
  g.add(hub);
  if (spec.body !== 'truck' && spec.body !== 'bus') {
    const disc = new THREE.Mesh(DISC, BRAKE_DISC);
    disc.scale.set(0.08, 0.5, 0.5);
    disc.position.x = 0.12;
    g.add(disc);
    const cal = new THREE.Mesh(roundedUnit(0.2, 0.25, 0.18), spec.kind === 'sports' || spec.kind === 'supercar' ? CALIPER : DARK);
    cal.scale.set(0.2, 0.25, 0.18);
    cal.position.set(0.18, 0.38, 0);
    g.add(cal);
  }
  return g;
}

// ---------------------------------------------------------------- seated people

const BALL = new THREE.SphereGeometry(0.5, 16, 12);
const CAP = new THREE.CapsuleGeometry(0.25, 0.5, 4, 10).scale(2, 1, 2);
const HAIR_CAP = new THREE.SphereGeometry(0.5, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);

/** A seated person: rounded torso, oval head with hair, arms out to the wheel. */
export function seatedHD(shirt: THREE.MeshStandardMaterial, skin: THREE.Material, hair: THREE.Material, k: number): THREE.Group {
  const g = new THREE.Group();
  const torso = new THREE.Mesh(roundedUnit(0.42, 0.52, 0.26), shirt);
  torso.scale.set(0.42 * k, 0.52 * k, 0.26 * k);
  torso.position.set(0, 0.26 * k, 0);
  g.add(torso);
  const neck = new THREE.Mesh(CYL, skin);
  neck.scale.set(0.055 * k, 0.1 * k, 0.055 * k);
  neck.position.set(0, 0.55 * k, 0.01);
  g.add(neck);
  const head = new THREE.Mesh(BALL, skin);
  head.scale.set(0.22 * k, 0.27 * k, 0.24 * k);
  head.position.set(0, 0.7 * k, 0.02);
  g.add(head);
  const hairM = new THREE.Mesh(HAIR_CAP, hair);
  hairM.scale.set(0.235 * k, 0.26 * k, 0.255 * k);
  hairM.position.set(0, 0.73 * k, 0.0);
  g.add(hairM);
  for (const ax of [-1, 1]) {
    const up = new THREE.Mesh(CAP, shirt);
    up.scale.set(0.11 * k, 0.3 * k, 0.11 * k);
    up.position.set(ax * 0.24 * k, 0.36 * k, 0.08 * k);
    up.rotation.x = -0.6;
    g.add(up);
    const fo = new THREE.Mesh(CAP, skin);
    fo.scale.set(0.09 * k, 0.3 * k, 0.09 * k);
    fo.position.set(ax * 0.2 * k, 0.34 * k, 0.32 * k);
    fo.rotation.x = -1.35;
    g.add(fo);
  }
  return g;
}
