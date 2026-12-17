/**
 * Ultra: detailed procedural models for everything that isn't a car: motorbikes (sport bike,
 * scooter, chopper), boats (jet ski, speedboat, fishing boat, police RIB), the dune buggy, the
 * cable car, the tank and the police helicopter.
 *
 * Shapes are lofted from cross-sections (fairings, tanks, hulls, fuselage), lathed (tyres, rims,
 * cylinders, gun barrels) or swept along curves (frames, exhausts, roll cages). Static parts are
 * merged per material, so a whole model is a handful of draw calls; each kind is built once per
 * colour and cloned. Surfaces get object-space weathering in the shader (road grime, rust streaks,
 * camouflage, hull paint lines, liveries). Every design and every piece of lettering is original.
 *
 * Render-only: nothing here reads or writes simulation state. The renderer animates these models
 * through the usual VehicleModel hooks (wheels spin, `frontWheels` steer, `rider`, `turret`,
 * brake/siren meshes, occupants).
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { VehicleSpec } from '../vehicle/specs';
import { glow } from './materials';
import type { VehicleModel } from './vehicleModel';

type V3 = THREE.Vector3;
const v3 = (x: number, y: number, z: number): V3 => new THREE.Vector3(x, y, z);

// ------------------------------------------------------------------ geometry helpers

/** Compose a transform: position, Euler (YXZ) rotation, scale. */
function T(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): THREE.Matrix4 {
  return new THREE.Matrix4().compose(v3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), v3(sx, sy, sz));
}

/** Collects geometry per material and merges it into one mesh per material. */
class Parts {
  private map = new Map<THREE.Material, THREE.BufferGeometry[]>();
  add(m: THREE.Material, g: THREE.BufferGeometry, mtx?: THREE.Matrix4): this {
    const c = g.index ? g.toNonIndexed() : g.clone();
    for (const k of Object.keys(c.attributes)) if (k !== 'position' && k !== 'normal') c.deleteAttribute(k);
    if (!c.attributes.normal) c.computeVertexNormals();
    if (mtx) c.applyMatrix4(mtx);
    c.clearGroups();
    let list = this.map.get(m);
    if (!list) this.map.set(m, (list = []));
    list.push(c);
    return this;
  }
  /** Merge into meshes under `parent`; returns the mesh for each material. */
  emit(parent: THREE.Object3D, cast = true): Map<THREE.Material, THREE.Mesh> {
    const out = new Map<THREE.Material, THREE.Mesh>();
    for (const [m, list] of this.map) {
      const g = mergeGeometries(list, false);
      if (!g) continue;
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = cast && !(m as THREE.Material).transparent;
      mesh.receiveShadow = true;
      parent.add(mesh);
      out.set(m, mesh);
    }
    this.map.clear();
    return out;
  }
}

/** A rounded box (w, h, l), centred. */
const rboxCache = new Map<string, THREE.BufferGeometry>();
function rbox(w: number, h: number, l: number, r = Math.min(0.04, Math.min(w, h, l) * 0.25)): THREE.BufferGeometry {
  const k = `${w.toFixed(3)}|${h.toFixed(3)}|${l.toFixed(3)}|${r.toFixed(3)}`;
  let g = rboxCache.get(k);
  if (!g) {
    const rr = Math.min(r, Math.min(w, h, l) / 2 - 0.0005);
    g = rr <= 0.002 ? new THREE.BoxGeometry(w, h, l) : new RoundedBoxGeometry(w, h, l, 2, rr);
    rboxCache.set(k, g);
  }
  // A copy: callers translate/rotate it in place.
  return g.clone();
}

/** Cylinder from a to b. */
function rod(a: V3, b: V3, r: number, seg = 10, r2 = r): THREE.BufferGeometry {
  const d = b.clone().sub(a);
  const len = d.length();
  const g = new THREE.CylinderGeometry(r2, r, len, seg, 1);
  g.translate(0, len / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(v3(0, 1, 0), d.normalize());
  g.applyQuaternion(q);
  g.translate(a.x, a.y, a.z);
  return g;
}

/** A tube swept along a smooth curve through the points. */
function tube(pts: V3[], r: number, seg = 0, radial = 8, closed = false, tension = 0.5): THREE.BufferGeometry {
  const c = new THREE.CatmullRomCurve3(pts, closed, 'catmullrom', tension);
  return new THREE.TubeGeometry(c, seg || Math.max(6, pts.length * 8), r, radial, closed);
}

/** A tube with sharp-ish bends: straight runs joined by small fillets (frames, roll cages, rails). */
function bentTube(pts: V3[], r: number, bend = 0.08, radial = 8): THREE.BufferGeometry {
  const out: V3[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const a = pts[i - 1].clone().sub(p);
    const b = pts[i + 1].clone().sub(p);
    const ka = Math.min(bend, a.length() * 0.4);
    const kb = Math.min(bend, b.length() * 0.4);
    out.push(p.clone().addScaledVector(a.normalize(), ka), p.clone(), p.clone().addScaledVector(b.normalize(), kb));
  }
  out.push(pts[pts.length - 1]);
  const path = new THREE.CurvePath<V3>();
  for (let i = 0; i < out.length - 1; i++) {
    // Fillet corners as quadratic curves through the corner point.
    if (i % 3 === 1 && i + 2 < out.length && out.length > 2) {
      path.add(new THREE.QuadraticBezierCurve3(out[i], out[i + 1], out[i + 2]));
      i++;
    } else path.add(new THREE.LineCurve3(out[i], out[i + 1]));
  }
  const n = Math.max(8, pts.length * 10);
  return new THREE.TubeGeometry(path as unknown as THREE.Curve<V3>, n, r, radial, false);
}

/** Lathe around +X (profile is [radius, x] pairs): wheels, discs, drums. */
function latheX(profile: [number, number][], seg = 28): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(profile.map(([r, x]) => new THREE.Vector2(Math.max(0.0005, r), x)), seg);
  g.rotateZ(-Math.PI / 2);
  return g;
}

/** Lathe around +Z (barrels, outboard legs, fuselage parts). */
function latheZ(profile: [number, number][], seg = 24): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(Math.max(0.0005, r), z)), seg);
  g.rotateX(Math.PI / 2);
  return g;
}

/** Lathe around +Y. */
function latheY(profile: [number, number][], seg = 24): THREE.BufferGeometry {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(0.0005, r), y)), seg);
}

/** A superellipse cross-section ring at z (angle decreasing, so a loft along +z faces out). */
function sring(z: number, cy: number, w: number, hT: number, hB = hT, e = 2.4, n = 24, cx = 0): V3[] {
  const out: V3[] = [];
  for (let j = 0; j < n; j++) {
    const a = (-2 * Math.PI * j) / n;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const px = cx + w * Math.sign(c) * Math.pow(Math.abs(c), 2 / e);
    const py = cy + (s > 0 ? hT : hB) * Math.sign(s) * Math.pow(Math.abs(s), 2 / e);
    out.push(v3(px, py, z));
  }
  return out;
}

/** Smooth stations: Catmull-Rom interpolation of section parameters along z. */
function stations<T extends number[]>(keys: T[], steps: number): T[] {
  const out: T[] = [];
  for (let i = 0; i < keys.length - 1; i++) {
    const p0 = keys[Math.max(0, i - 1)], p1 = keys[i], p2 = keys[i + 1], p3 = keys[Math.min(keys.length - 1, i + 2)];
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const t2 = t * t, t3 = t2 * t;
      out.push(p1.map((_, k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)) as T);
    }
  }
  out.push(keys[keys.length - 1]);
  return out;
}

/**
 * Loft through rings of equal point count. Closed rings get caps (triangulated in their own plane);
 * the winding is checked against the ring centroids so the surface always faces out.
 */
function loft(rings: V3[][], closed = true, caps = closed): THREE.BufferGeometry {
  const n = rings[0].length;
  const m = closed ? n : n - 1;
  const pos: number[] = [];
  const idx: number[] = [];
  for (const r of rings) for (const p of r) pos.push(p.x, p.y, p.z);
  for (let i = 0; i < rings.length - 1; i++)
    for (let j = 0; j < m; j++) {
      const a = i * n + j, b = (i + 1) * n + j, c = i * n + ((j + 1) % n), d = (i + 1) * n + ((j + 1) % n);
      idx.push(a, b, c, c, b, d);
    }
  if (closed) {
    // Orientation: sum of (face normal . (p - centroid)) over a middle ring.
    const mi = Math.floor((rings.length - 1) / 2);
    const cen = rings[mi].reduce((s, p) => s.add(p), v3(0, 0, 0)).multiplyScalar(1 / n);
    let sum = 0;
    for (let j = 0; j < n; j++) {
      const a = rings[mi][j], b = rings[mi + 1][j], c = rings[mi][(j + 1) % n];
      const nrm = b.clone().sub(a).cross(c.clone().sub(a));
      sum += nrm.dot(a.clone().sub(cen));
    }
    if (sum < 0) for (let k = 0; k < idx.length; k += 3) [idx[k + 1], idx[k + 2]] = [idx[k + 2], idx[k + 1]];
  }
  if (caps) {
    for (const [ri, nb] of [[0, 1], [rings.length - 1, rings.length - 2]] as const) {
      const ring = rings[ri];
      const cen = ring.reduce((s, p) => s.add(p), v3(0, 0, 0)).multiplyScalar(1 / n);
      const nbc = rings[nb].reduce((s, p) => s.add(p), v3(0, 0, 0)).multiplyScalar(1 / n);
      const out = cen.clone().sub(nbc).normalize();
      // Project into the cap plane and triangulate.
      const ax = Math.abs(out.x) > 0.9 ? v3(0, 1, 0) : v3(1, 0, 0);
      const u = ax.clone().sub(out.clone().multiplyScalar(ax.dot(out))).normalize();
      const w = out.clone().cross(u);
      const flat = ring.map((p) => new THREE.Vector2(p.clone().sub(cen).dot(u), p.clone().sub(cen).dot(w)));
      const base = pos.length / 3;
      for (const p of ring) pos.push(p.x, p.y, p.z);
      let tris: number[][];
      try {
        tris = THREE.ShapeUtils.triangulateShape(flat, []);
      } catch {
        tris = [];
      }
      if (!tris.length) for (let j = 1; j < n - 1; j++) tris.push([0, j, j + 1]);
      for (const t of tris) {
        const a = ring[t[0]], b = ring[t[1]], c = ring[t[2]];
        const nrm = b.clone().sub(a).cross(c.clone().sub(a));
        if (nrm.dot(out) >= 0) idx.push(base + t[0], base + t[1], base + t[2]);
        else idx.push(base + t[0], base + t[2], base + t[1]);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  // Caps share no vertices with the sides, so normals stay crisp at the edges.
  g.computeVertexNormals();
  return g;
}

/** Loft a body from key sections [z, cy, w, hT, hB] (smoothly interpolated). */
function body(keys: number[][], steps = 4, e = 2.4, n = 28, cx = 0): THREE.BufferGeometry {
  const st = stations(keys, steps);
  return loft(st.map(([z, cy, w, hT, hB, ee]) => sring(z, cy, Math.max(0.004, w), Math.max(0.003, hT), Math.max(0.003, hB ?? hT), ee ?? e, n, cx)));
}

/** A prism with a sloped side wall: bottom outline at y0, top outline at y1 (both in x/z, same count). */
function prism(bottom: [number, number][], y0: number, top: [number, number][], y1: number): THREE.BufferGeometry {
  const rings = [bottom.map(([x, z]) => v3(x, y0, z)), top.map(([x, z]) => v3(x, y1, z))];
  // Build sides with the generic loft (it orients itself), caps by triangulation.
  return loft(rings, true, true);
}

/** Extrude a side profile (z, y) through x from -w/2 to w/2. */
function sideExtrude(profile: [number, number][], w: number, bevel = 0.03): THREE.BufferGeometry {
  const s = new THREE.Shape(profile.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: w - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 4 });
  g.translate(0, 0, -(w - bevel * 2) / 2);
  // Shape x -> z, shape y -> y, depth -> x.
  g.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1));
  // That matrix swaps x and z (a reflection), so flip the winding back.
  const idx = g.index;
  if (idx) {
    const a = idx.array as Uint32Array;
    for (let k = 0; k < a.length; k += 3) [a[k + 1], a[k + 2]] = [a[k + 2], a[k + 1]];
  } else {
    const p = g.attributes.position.array as Float32Array;
    for (let k = 0; k < p.length; k += 9) for (let c = 0; c < 3; c++) [p[k + 3 + c], p[k + 6 + c]] = [p[k + 6 + c], p[k + 3 + c]];
  }
  g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------------ materials

const NOISE = /* glsl */ `
float sh_h(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float sh_n(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(sh_h(i), sh_h(i + vec3(1, 0, 0)), f.x), mix(sh_h(i + vec3(0, 1, 0)), sh_h(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(sh_h(i + vec3(0, 0, 1)), sh_h(i + vec3(1, 0, 1)), f.x), mix(sh_h(i + vec3(0, 1, 1)), sh_h(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float sh_f(vec3 p) { return sh_n(p) * 0.5 + sh_n(p * 2.03) * 0.25 + sh_n(p * 4.07) * 0.125 + sh_n(p * 8.13) * 0.0625; }
`;

/**
 * Object-space surface shader: `color` runs after the base colour is known (diffuseColor, vOP =
 * object position, vON = object normal) and may set sRough / sMetal (added to roughness/metalness).
 */
function surface<M extends THREE.MeshStandardMaterial>(m: M, key: string, color: string, uniforms: Record<string, THREE.IUniform> = {}, decl = '', look = ''): M {
  // `look` (clear-coated paint only): instanced (a batch of far copies, carBatch.ts) the colour, metalness,
  // roughness, clear coat and grime come per instance (PAINT_LOOK), as the car paint's do.
  const inst = look !== '';
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vOP;\nvarying vec3 vON;' + (inst ? LOOK_VERT : ''))
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOP = position;\nvON = objectNormal;' + (inst ? LOOK_VERT_MAIN : ''));
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vOP;\nvarying vec3 vON;\n' + (inst ? LOOK_FRAG : '') + decl + NOISE)
      .replace('#include <color_fragment>', '#include <color_fragment>\nfloat sRough = 0.0;\nfloat sMetal = 0.0;\n' + (inst ? look : '') + color)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + (inst ? 'if ( pInst ) roughnessFactor = vPkD.y;\n' : '') + 'roughnessFactor = clamp(roughnessFactor + sRough, 0.12, 1.0);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + (inst ? 'if ( pInst ) metalnessFactor = vPkD.x;\n' : '') + 'metalnessFactor = clamp(metalnessFactor + sMetal, 0.0, 1.0);');
    if (inst) s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_fragment>', LOOK_CLEARCOAT);
  };
  m.customProgramCacheKey = () => 'shd-' + key;
  return m;
}

/** Per-instance look (carBatch.ts `PAINT_LOOK`): A = colour, -; B = grime (as uGrime); D = metalness, roughness, clear coat, its roughness. */
const LOOK_VERT = `
varying vec4 vPkA;
varying vec4 vPkB;
varying vec4 vPkD;
#ifdef USE_INSTANCING
attribute vec4 iPaintA;
attribute vec4 iPaintB;
attribute vec4 iPaintD;
#endif
`;
const LOOK_VERT_MAIN = `
#ifdef USE_INSTANCING
vPkA = iPaintA;
vPkB = iPaintB;
vPkD = iPaintD;
#else
vPkA = vec4( 0.0 );
vPkB = vec4( 0.0 );
vPkD = vec4( -1.0 );
#endif
`;
const LOOK_FRAG = `
varying vec4 vPkA;
varying vec4 vPkB;
varying vec4 vPkD;
`;
const LOOK_CLEARCOAT = `#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
if ( pInst ) {
  material.clearcoat = saturate( vPkD.z );
  material.clearcoatRoughness = min( max( vPkD.w, 0.045 ) + geometryRoughness, 1.0 );
}
#endif
`;
/** The grime look of an instanced paint: colour and grime per instance (`kGrime` in place of `uGrime`). */
const PAINT_LOOK_GRIME = `
bool pInst = vPkD.x >= 0.0;
if ( pInst ) diffuseColor.rgb = vPkA.rgb;
vec4 kGrime = pInst ? vPkB : uGrime;
`;

/** Road/sea grime: darker and rougher low down and in blotches. */
const GRIME = (amount: number, yLow: number, yHigh: number, scale = 3.0) => `
{
  float gN = sh_f(vOP * ${scale.toFixed(2)});
  float gL = smoothstep(${yHigh.toFixed(2)}, ${yLow.toFixed(2)}, vOP.y);
  float g = ${amount.toFixed(3)} * (0.35 * gN + gL * (0.4 + 0.6 * gN));
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.55, 0.5, 0.44), clamp(g, 0.0, 1.0));
  sRough += g * 0.35;
}`;

/**
 * The same grime with its amount, height band and scale in a uniform (`uGrime`): every grimy plain or
 * painted material shares one program (it was one per amount / band: a dozen near-identical programs).
 */
const GRIME_DECL = 'uniform vec4 uGrime;\n';
const GRIME_U = `
{
  float gN = sh_f(vOP * uGrime.w);
  float gL = smoothstep(uGrime.z, uGrime.y, vOP.y);
  float g = uGrime.x * (0.35 * gN + gL * (0.4 + 0.6 * gN));
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.55, 0.5, 0.44), clamp(g, 0.0, 1.0));
  sRough += g * 0.35;
}`;
const grimeU = (amount: number, yLow: number, yHigh: number, scale = 3.0): Record<string, THREE.IUniform> => ({ uGrime: { value: new THREE.Vector4(amount, yLow, yHigh, scale) } });

const matCache = new Map<string, THREE.Material>();

/**
 * Recolouring: while a kind's first model is built, every material that depends on the vehicle's
 * colour is noted with how to make it for another colour. Later colours of that kind clone the first
 * model (geometry shared) and swap those materials instead of sculpting the whole model again (a
 * motorbike or a boat took 100+ ms on the main thread: a hitch whenever a new colour drove into view).
 */
let recolor: Map<THREE.Material, (c: number) => THREE.Material> | null = null;
function tint<M extends THREE.Material>(m: M, make: (c: number) => THREE.Material): M {
  recolor?.set(m, make);
  return m;
}
function cached<M extends THREE.Material>(key: string, make: () => M): M {
  let m = matCache.get(key) as M | undefined;
  if (!m) matCache.set(key, (m = make()));
  return m;
}

/** Plain PBR, optionally with grime. */
function pbr(color: number, rough: number, metal = 0, grime = 0, lo = 0.1, hi = 0.6, side: THREE.Side = THREE.FrontSide): THREE.MeshStandardMaterial {
  return cached(`pbr|${color}|${rough}|${metal}|${grime}|${lo}|${hi}|${side}`, () => {
    const m = new THREE.MeshStandardMaterial({ color, roughness: Math.max(0.12, rough), metalness: metal, side });
    return grime > 0 ? surface(m, 'grime', GRIME_U, grimeU(grime, lo, hi), GRIME_DECL) : m;
  });
}

/** Clear-coated paint (bike tanks, buggy cage, boat graphics). */
function paint(color: number, grime = 0.25, metal = 0.25, side: THREE.Side = THREE.FrontSide): THREE.MeshPhysicalMaterial {
  return cached(`paint|${color}|${grime}|${metal}|${side}`, () => {
    const m = surface(new THREE.MeshPhysicalMaterial({ color, roughness: 0.32, metalness: metal, clearcoat: 1, clearcoatRoughness: 0.14, side }), 'paintGrime', GRIME_U.replaceAll('uGrime', 'kGrime'), grimeU(grime, 0.15, 0.7, 4), GRIME_DECL, PAINT_LOOK_GRIME);
    // Far copies (carBatch.ts): every colour, metalness and grime of it shares a batch, the look per instance
    // (slots as the car paint's: A.w unused, B = uGrime, C unused).
    m.userData.paintLook = [0, grime, 0.15, 0.7, 4, 0, 0, 0, 0, 0];
    m.userData.batchFamily = `shd-paintGrime|${side}`;
    return m;
  });
}

const CHROME = () => pbr(0xe8e8e8, 0.13, 1);
const ALLOY = () => pbr(0xb8bdc2, 0.32, 1);
const STEEL = () => pbr(0x8a8d90, 0.42, 0.9, 0.3);
const BLACK = () => pbr(0x141516, 0.5, 0.2);
const SATIN = () => pbr(0x222326, 0.38, 0.6);
const RUBBER = () => pbr(0x121212, 0.86, 0, 0.4, 0.0, 0.3);
const LEATHER = () => cached('leather', () => surface(new THREE.MeshStandardMaterial({ color: 0x17120f, roughness: 0.55 }), 'leather', `{ float l = sh_f(vOP * 60.0); diffuseColor.rgb *= 0.85 + 0.3 * l; sRough += (l - 0.5) * 0.2; }`));
const GLASS_D = () => cached('glassd', () => new THREE.MeshStandardMaterial({ color: 0x182028, roughness: 0.12, metalness: 0.2, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }));
const SMOKE = () => cached('smoke', () => new THREE.MeshStandardMaterial({ color: 0x1a1f26, roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false }));
const HEAD = () => glow(0xfff6d8);
const TAIL = () => glow(0x7a0010);
const AMBER = () => cached('amber', () => new THREE.MeshStandardMaterial({ color: 0xff8a1a, roughness: 0.25, emissive: 0x4a1a00 }));

// ------------------------------------------------------------------ people

const SKIN = () => pbr(0xc68a62, 0.6);
interface Pose {
  pelvis: V3;
  chest: V3;
  head: V3;
  hips: [V3, V3];
  knees: [V3, V3];
  feet: [V3, V3];
  shoulders: [V3, V3];
  elbows: [V3, V3];
  hands: [V3, V3];
}

/** Mirror a left-side point (+x) to the right. */
const mx = (p: V3): V3 => v3(-p.x, p.y, p.z);
function pose(p: { pelvis: V3; chest: V3; head: V3; hip: V3; knee: V3; foot: V3; shoulder: V3; elbow: V3; hand: V3 }): Pose {
  return { pelvis: p.pelvis, chest: p.chest, head: p.head, hips: [p.hip, mx(p.hip)], knees: [p.knee, mx(p.knee)], feet: [p.foot, mx(p.foot)], shoulders: [p.shoulder, mx(p.shoulder)], elbows: [p.elbow, mx(p.elbow)], hands: [p.hand, mx(p.hand)] };
}

/** Capsule from a to b, radius r (optionally flattened in one axis). */
function limb(a: V3, b: V3, r: number, flat = 1): THREE.BufferGeometry {
  const d = b.clone().sub(a);
  const len = Math.max(0.01, d.length());
  const g = new THREE.CapsuleGeometry(r, len, 4, 10);
  g.scale(1, 1, flat);
  const q = new THREE.Quaternion().setFromUnitVectors(v3(0, 1, 0), d.normalize());
  g.applyQuaternion(q);
  const c = a.clone().add(b).multiplyScalar(0.5);
  g.translate(c.x, c.y, c.z);
  return g;
}

interface Outfit {
  top: THREE.Material;
  legs: THREE.Material;
  shoes: THREE.Material;
  head: 'helmet' | 'hair' | 'cap';
  helmet?: THREE.Material;
  gloves?: THREE.Material;
  vest?: THREE.Material;
}

/** A person posed in a vehicle, merged into a few meshes. */
function figure(pz: Pose, o: Outfit, parts: Parts): void {
  const skin = SKIN();
  // Torso: a tapered loft from pelvis to chest.
  const up = pz.chest.clone().sub(pz.pelvis);
  const len = up.length();
  const torso = body([[0, 0, 0.17, 0.1, 0.1], [len * 0.35, 0, 0.16, 0.095, 0.095], [len * 0.8, 0, 0.19, 0.11, 0.11], [len, 0, 0.16, 0.09, 0.09]], 3, 2.2, 18);
  // body() lofts along z; turn z into the spine direction (y and z swapped: hT/hB is the depth).
  torso.applyMatrix4(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
  const spine = up.clone().normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(v3(0, 1, 0), spine);
  // Keep the chest facing forward: after aligning the spine, the torso's front is rotated fwd.
  torso.applyQuaternion(q);
  torso.translate(pz.pelvis.x, pz.pelvis.y, pz.pelvis.z);
  parts.add(o.top, torso);
  if (o.vest) parts.add(o.vest, body([[0, 0, 0.19, 0.12, 0.12], [len * 0.9, 0, 0.2, 0.125, 0.125]], 2, 2.2, 16).applyMatrix4(new THREE.Matrix4().makeRotationX(-Math.PI / 2)).applyQuaternion(q).translate(pz.pelvis.x, pz.pelvis.y + 0.02, pz.pelvis.z));
  // Hips/seat.
  parts.add(o.legs, limb(pz.hips[0], pz.hips[1], 0.12, 0.9));
  for (let s = 0; s < 2; s++) {
    parts.add(o.legs, limb(pz.hips[s], pz.knees[s], 0.085));
    parts.add(o.legs, limb(pz.knees[s], pz.feet[s].clone().add(v3(0, 0.06, 0)), 0.065));
    // Shoe: a rounded block pointing forward from the ankle.
    const f = pz.feet[s];
    parts.add(o.shoes, new THREE.CapsuleGeometry(0.05, 0.14, 3, 8), T(f.x, f.y + 0.02, f.z + 0.06, Math.PI / 2, 0, 0, 1, 1, 0.9));
    parts.add(o.top, limb(pz.shoulders[s], pz.elbows[s], 0.058));
    parts.add(o.top, limb(pz.elbows[s], pz.hands[s], 0.048));
    const h = pz.hands[s];
    parts.add(o.gloves ?? skin, new THREE.SphereGeometry(0.048, 10, 8), T(h.x, h.y, h.z, 0, 0, 0, 1, 0.8, 1.25));
  }
  // Neck and head.
  const hd = pz.head;
  parts.add(skin, limb(pz.chest.clone().add(v3(0, 0.02, 0)), hd.clone().add(v3(0, -0.08, -0.01)), 0.05));
  parts.add(skin, new THREE.SphereGeometry(0.105, 16, 12), T(hd.x, hd.y, hd.z, 0, 0, 0, 0.95, 1.12, 1.05));
  if (o.head === 'helmet') {
    const hm = o.helmet ?? pbr(0x202020, 0.2, 0.2);
    parts.add(hm, new THREE.SphereGeometry(0.15, 20, 14), T(hd.x, hd.y + 0.025, hd.z - 0.01, 0, 0, 0, 0.98, 1.02, 1.12));
    // Visor: a darker shell over the front.
    parts.add(pbr(0x0b0e13, 0.12, 0.6), new THREE.SphereGeometry(0.153, 16, 10, Math.PI / 2 - 0.9, 1.8, 1.15, 0.55), T(hd.x, hd.y + 0.025, hd.z, 0, 0, 0, 1, 1.02, 1.13));
    parts.add(hm, new THREE.SphereGeometry(0.152, 14, 8, Math.PI / 2 - 0.8, 1.6, 1.85, 0.55), T(hd.x, hd.y + 0.025, hd.z, 0, 0, 0, 1, 1.02, 1.13));
  } else {
    const hair = pbr(0x24170f, 0.7);
    parts.add(hair, new THREE.SphereGeometry(0.112, 14, 10, 0, Math.PI * 2, 0, 1.75), T(hd.x, hd.y + 0.02, hd.z - 0.01, 0.25, 0, 0, 0.98, 1.08, 1.08));
    if (o.head === 'cap') {
      const cap = o.helmet ?? pbr(0x1b2a44, 0.7);
      parts.add(cap, new THREE.SphereGeometry(0.118, 14, 8, 0, Math.PI * 2, 0, 1.4), T(hd.x, hd.y + 0.04, hd.z, 0, 0, 0, 1, 0.9, 1.05));
      parts.add(cap, new THREE.CylinderGeometry(0.09, 0.09, 0.012, 14, 1, false, -Math.PI / 2, Math.PI), T(hd.x, hd.y + 0.045, hd.z + 0.06, 0.15, 0, 0, 1, 1, 1.1));
    }
  }
}

/** A seated person for the renderer's occupant hook (shirt recoloured per vehicle); hands at `hand` (relative, +x side). */
function seated(shirt: THREE.MeshStandardMaterial, at: V3, hand: V3): THREE.Group {
  const g = new THREE.Group();
  const parts = new Parts();
  const P = pose({
    pelvis: v3(0, 0.08, -0.05), chest: v3(0, 0.52, -0.1), head: v3(0, 0.74, -0.06),
    hip: v3(0.1, 0.05, 0.0), knee: v3(0.12, 0.1, 0.42), foot: v3(0.12, -0.32, 0.55),
    shoulder: v3(0.19, 0.44, -0.08), elbow: v3(0.24, 0.25, 0.1), hand: v3(Math.max(0.12, Math.abs(hand.x)), hand.y, hand.z),
  });
  figure(P, { top: shirt, legs: pbr(0x2a3140, 0.75), shoes: pbr(0x1a1a1a, 0.5), head: 'hair' }, parts);
  parts.emit(g);
  g.traverse((o) => {
    const mm = o as THREE.Mesh;
    if (mm.isMesh && mm.material === shirt) mm.userData.shirt = true;
  });
  g.position.copy(at);
  return g;
}

// ------------------------------------------------------------------ wheels

/** A tyre lathe profile: round (bike) or square-shouldered (car/buggy) with tread blocks. */
function tyre(r: number, w: number, round: number, rimR: number, knobs = 0): THREE.BufferGeometry {
  const prof: [number, number][] = [];
  const hw = w / 2;
  prof.push([rimR * 0.98, -hw * 0.7]);
  prof.push([rimR + (r - rimR) * 0.35, -hw * 0.98]);
  for (let i = 0; i <= 10; i++) {
    const t = -1 + (2 * i) / 10;
    const a = (t * Math.PI) / 2;
    // Blend between a round crown and a flat one.
    const rr = r - (r - rimR) * 0.45 * (1 - Math.cos(a)) * round - (1 - round) * Math.pow(Math.abs(t), 6) * (r - rimR) * 0.3;
    prof.push([rr, t * hw * (round ? 0.92 : 1.0)]);
  }
  prof.push([rimR + (r - rimR) * 0.35, hw * 0.98]);
  prof.push([rimR * 0.98, hw * 0.7]);
  const g = latheX(prof, 40);
  if (!knobs) return g;
  // Knobbly tread: blocks around the crown.
  const parts: THREE.BufferGeometry[] = [g.toNonIndexed()];
  for (let i = 0; i < knobs; i++) {
    const a = (i / knobs) * Math.PI * 2;
    for (const side of [-1, 1]) {
      const kb = new THREE.BoxGeometry(w * 0.36, 0.035, 0.06);
      kb.translate(side * w * 0.2 + (i % 2 ? 0.02 : -0.02) * side, r + 0.012, 0);
      kb.rotateX(a + side * 0.04);
      parts.push(kb.toNonIndexed());
    }
  }
  for (const p of parts) for (const k of Object.keys(p.attributes)) if (k !== 'position' && k !== 'normal') p.deleteAttribute(k);
  return mergeGeometries(parts, false) ?? g;
}

type RimKind = 'tri' | 'five' | 'wire' | 'disc' | 'beadlock' | 'steel';

/** A rim with its spokes/face, around +X, centred. */
function rim(rimR: number, w: number, kind: RimKind, parts: Parts, metal: THREE.Material, side = 0): void {
  const hw = w / 2;
  parts.add(metal, latheX([[rimR * 0.9, -hw], [rimR, -hw * 0.95], [rimR * 0.96, -hw * 0.6], [rimR * 0.93, 0], [rimR * 0.96, hw * 0.6], [rimR, hw * 0.95], [rimR * 0.9, hw]], 32));
  // Inner barrel (so you can't see through).
  parts.add(pbr(0x2a2b2d, 0.5, 0.6), latheX([[rimR * 0.9, hw], [rimR * 0.9, -hw]], 24));
  const hubW = Math.max(0.08, w * 0.7);
  parts.add(metal, latheX([[0.001, -hubW / 2], [0.05, -hubW / 2], [0.06, -hubW * 0.3], [0.055, 0], [0.06, hubW * 0.3], [0.05, hubW / 2], [0.001, hubW / 2]], 16));
  const off = side * hw * 0.3;
  if (kind === 'tri' || kind === 'five') {
    const n = kind === 'tri' ? 3 : 5;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      for (const split of kind === 'tri' ? [-0.12, 0.12] : [0]) {
        const g = rbox(0.022, rimR * 0.9, kind === 'tri' ? 0.028 : 0.045, 0.008);
        g.translate(off, rimR * 0.48, 0);
        g.rotateX(a + split);
        parts.add(metal, g);
      }
    }
  } else if (kind === 'wire') {
    const n = 36;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const sx = i % 2 ? 1 : -1;
      const hubP = v3(sx * hubW * 0.42, Math.cos(a) * 0.05, Math.sin(a) * 0.05);
      const a2 = a + sx * 0.35;
      const rimP = v3(sx * hw * 0.15, Math.cos(a2) * rimR * 0.92, Math.sin(a2) * rimR * 0.92);
      parts.add(CHROME(), rod(hubP, rimP, 0.0035, 4));
    }
  } else if (kind === 'disc') {
    parts.add(metal, latheX([[0.06, -hw * 0.35], [rimR * 0.9, -hw * 0.2], [rimR * 0.9, hw * 0.2], [0.06, hw * 0.35]], 32));
  } else if (kind === 'beadlock') {
    // Black wheel: a deep dish face with round holes faked by darker inset discs, and a bolt ring.
    parts.add(metal, latheX([[0.06, hw * 0.35], [rimR * 0.85, hw * 0.55], [rimR * 0.9, hw * 0.9]], 24));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const g = new THREE.CylinderGeometry(rimR * 0.18, rimR * 0.18, 0.01, 14).rotateZ(Math.PI / 2);
      g.translate(hw * 0.46, Math.cos(a) * rimR * 0.5, Math.sin(a) * rimR * 0.5);
      parts.add(pbr(0x050505, 0.6), g);
    }
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const g = new THREE.CylinderGeometry(0.012, 0.012, 0.03, 6).rotateZ(Math.PI / 2);
      g.translate(hw * 0.95, Math.cos(a) * rimR * 0.96, Math.sin(a) * rimR * 0.96);
      parts.add(ALLOY(), g);
    }
    parts.add(ALLOY(), latheX([[rimR * 0.9, hw * 0.92], [rimR * 1.02, hw * 0.92], [rimR * 1.02, hw * 1.0], [rimR * 0.9, hw * 1.0]], 32));
  } else {
    // Pressed steel with vent slots.
    parts.add(metal, latheX([[0.05, hw * 0.3], [rimR * 0.6, hw * 0.4], [rimR * 0.75, hw * 0.2], [rimR * 0.9, hw * 0.5]], 28));
    for (let i = 0; i < 8; i++) {
      const g = rbox(0.01, 0.05, 0.03, 0.005);
      g.translate(hw * 0.36, rimR * 0.67, 0);
      g.rotateX((i / 8) * Math.PI * 2);
      parts.add(pbr(0x080808, 0.6), g);
    }
  }
}

/** A brake disc (spins with the wheel), at x offset. */
function disc(r: number, x: number, parts: Parts, drilled = true): void {
  parts.add(STEEL(), latheX([[r * 0.62, x - 0.003], [r, x - 0.003], [r, x + 0.003], [r * 0.62, x + 0.003]], 36));
  parts.add(ALLOY(), latheX([[0.05, x - 0.004], [r * 0.64, x - 0.004], [r * 0.64, x + 0.004], [0.05, x + 0.004]], 18));
  if (drilled)
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const g = new THREE.CylinderGeometry(0.006, 0.006, 0.008, 6).rotateZ(Math.PI / 2);
      g.translate(x, Math.cos(a) * r * 0.82, Math.sin(a) * r * 0.82);
      parts.add(pbr(0x0a0a0a, 0.6), g);
    }
}

/** A complete spinning wheel group: tyre + rim (+ discs/sprocket via extra). */
function wheel(r: number, w: number, round: number, kind: RimKind, metal: THREE.Material, extra?: (p: Parts) => void, knobs = 0, rimFrac = 0.66): THREE.Group {
  const spin = new THREE.Group();
  const parts = new Parts();
  const rimR = r * rimFrac;
  parts.add(RUBBER(), tyre(r, w, round, rimR, knobs));
  rim(rimR, w * 0.9, kind, parts, metal);
  extra?.(parts);
  parts.emit(spin);
  return spin;
}

// ------------------------------------------------------------------ model assembly

interface Built {
  root: THREE.Group;
  body: THREE.Group;
  chassis: THREE.Group;
  wheels: THREE.Group[];
  frontWheels: THREE.Group[];
  rider: THREE.Group | null;
  turret?: THREE.Group;
  gun?: THREE.Group;
  wheelRadius: number;
  /** Tank track loops by mesh name (kept out of userData, which clone() deep-copies as JSON). */
  tracks?: Map<string, TrackData>;
}

function shell(): Built {
  const root = new THREE.Group();
  const b = new THREE.Group();
  const chassis = new THREE.Group();
  chassis.name = 'chassis';
  b.add(chassis);
  root.add(b);
  return { root, body: b, chassis, wheels: [], frontWheels: [], rider: null, wheelRadius: 0.36 };
}

/** A wheel hub at p holding a spinning group (so the renderer's per-child spin works). */
function hub(parent: THREE.Object3D, p: V3, spin: THREE.Group): THREE.Group {
  const g = new THREE.Group();
  g.position.copy(p);
  g.add(spin);
  parent.add(g);
  return g;
}

/** A small marker the renderer spins with the wheels (used to drive track links / props). */
function spinMarker(): THREE.Group {
  return new THREE.Group();
}

// ------------------------------------------------------------------ motorbikes

interface BikeGeo {
  rake: number;
  /** Head pivot (y, z). */
  head: [number, number];
  forkLen: number;
  offset: number;
  rF: number;
  rR: number;
  wF: number;
  wR: number;
  zR: number;
}

function bikeFront(b: Built, g: BikeGeo, parent: THREE.Group, build: (steer: THREE.Group, axle: V3) => void, front: THREE.Group): void {
  const rake = new THREE.Group();
  rake.position.set(0, g.head[0], g.head[1]);
  rake.rotation.x = -g.rake;
  parent.add(rake);
  const steer = new THREE.Group();
  rake.add(steer);
  const axle = v3(0, -g.forkLen, g.offset);
  build(steer, axle);
  b.wheels.push(hub(steer, axle, front));
  b.frontWheels.push(steer);
}

function buildSportBike(color: number): Built {
  const b = shell();
  const P = new Parts();
  const pnt = tint(paint(color, 0.15, 0.3), (c) => paint(c, 0.15, 0.3));
  const blk = BLACK();
  const g: BikeGeo = { rake: 0.42, head: [0.93, 0.46], forkLen: 0.68, offset: 0.035, rF: 0.31, rR: 0.315, wF: 0.12, wR: 0.19, zR: -0.75 };
  // --- bodywork
  // Upper fairing / nose.
  P.add(pnt, body([[0.4, 0.86, 0.25, 0.24, 0.3], [0.55, 0.89, 0.23, 0.21, 0.25], [0.7, 0.91, 0.17, 0.16, 0.17], [0.82, 0.9, 0.1, 0.09, 0.09], [0.92, 0.88, 0.025, 0.03, 0.035]], 4, 2.6));
  // Side panels (lower fairing): slabs bulging out beside the engine, cut away at the back.
  for (const sx of [-1, 1]) {
    const rings: V3[][] = [];
    for (const [z, cy, h, x] of [[0.48, 0.66, 0.24, 0.23], [0.36, 0.6, 0.28, 0.235], [0.18, 0.6, 0.26, 0.235], [0.04, 0.64, 0.18, 0.22], [-0.08, 0.7, 0.08, 0.18]]) rings.push(sring(z, cy, 0.018, h, h, 3, 12, sx * x));
    P.add(pnt, loft(stations(rings.map((r) => r.flatMap((p) => [p.x, p.y, p.z])), 3).map((f) => Array.from({ length: f.length / 3 }, (_, i) => v3(f[i * 3], f[i * 3 + 1], f[i * 3 + 2])))));
  }
  // Belly pan.
  P.add(blk, body([[0.38, 0.3, 0.2, 0.06, 0.05], [0.1, 0.24, 0.2, 0.07, 0.05], [-0.15, 0.3, 0.14, 0.05, 0.04]], 3));
  // Fuel tank.
  P.add(pnt, body([[0.46, 0.98, 0.12, 0.06, 0.08], [0.38, 1.0, 0.2, 0.1, 0.12], [0.2, 1.02, 0.23, 0.12, 0.14], [0.02, 0.99, 0.2, 0.1, 0.12], [-0.1, 0.93, 0.14, 0.05, 0.1]], 4));
  // Seat and tail.
  P.add(LEATHER(), body([[-0.08, 0.88, 0.13, 0.05, 0.03], [-0.25, 0.9, 0.13, 0.05, 0.03], [-0.42, 0.92, 0.11, 0.045, 0.03], [-0.5, 0.95, 0.08, 0.03, 0.03]], 3));
  P.add(pnt, body([[-0.12, 0.8, 0.16, 0.06, 0.1], [-0.4, 0.86, 0.14, 0.07, 0.1], [-0.68, 0.96, 0.1, 0.06, 0.07], [-0.88, 1.01, 0.05, 0.035, 0.04]], 4));
  // Windscreen: a smoked curved shield on the nose.
  {
    const prof: V3[][] = [];
    for (let i = 0; i <= 5; i++) {
      const t = i / 5;
      const z = 0.74 - t * 0.2, y = 1.08 + t * 0.15, w = 0.17 - t * 0.04;
      const row: V3[] = [];
      for (let j = 0; j <= 10; j++) {
        const u = -1 + (2 * j) / 10;
        row.push(v3(u * w, y - Math.pow(Math.abs(u), 2) * 0.05, z - Math.pow(Math.abs(u), 2) * 0.06));
      }
      prof.push(row);
    }
    P.add(SMOKE(), loft(prof, false));
  }
  // Headlights: twin slits on the nose, and tail light.
  for (const sx of [-1, 1]) P.add(HEAD(), rbox(0.09, 0.035, 0.03, 0.01), T(sx * 0.075, 0.92, 0.875, 0, sx * 0.5, sx * 0.15));
  P.add(blk, rbox(0.06, 0.04, 0.03, 0.01), T(0, 0.98, 0.89));
  // Mirrors on stalks.
  for (const sx of [-1, 1]) {
    P.add(blk, rod(v3(sx * 0.2, 1.06, 0.62), v3(sx * 0.3, 1.12, 0.6), 0.008, 6));
    P.add(pnt, body([[0.56, 1.13, 0.06, 0.035, 0.03], [0.62, 1.13, 0.065, 0.04, 0.035], [0.64, 1.13, 0.04, 0.025, 0.02]], 2, 2.5, 14, sx * 0.33));
    P.add(AMBER(), rbox(0.05, 0.012, 0.012, 0.004), T(sx * 0.33, 1.12, 0.645));
  }
  // --- engine, frame, exhaust
  P.add(SATIN(), rbox(0.42, 0.34, 0.36, 0.04), T(0, 0.48, 0.12, 0.25));
  P.add(SATIN(), rbox(0.36, 0.14, 0.26, 0.03), T(0, 0.69, 0.2, 0.35)); // cylinder head
  for (let i = 0; i < 6; i++) P.add(ALLOY(), rbox(0.38, 0.008, 0.22, 0.003), T(0, 0.6 + i * 0.018, 0.18, 0.35)); // fins
  P.add(ALLOY(), latheX([[0.001, 0], [0.09, 0], [0.095, 0.02], [0.001, 0.025]], 20), T(0.21, 0.42, 0.05)); // clutch cover
  P.add(pbr(0x1b1c1e, 0.65, 0.4), rbox(0.42, 0.34, 0.05, 0.01), T(0, 0.66, 0.42, -0.3)); // radiator
  for (let i = 0; i < 10; i++) P.add(pbr(0x34363a, 0.6, 0.5), rbox(0.4, 0.004, 0.04), T(0, 0.52 + i * 0.03, 0.44 - i * 0.009, -0.3));
  // Twin-spar frame (brushed alloy) from steering head to swingarm pivot.
  for (const sx of [-1, 1]) P.add(ALLOY(), tube([v3(sx * 0.06, 0.95, 0.45), v3(sx * 0.2, 0.88, 0.25), v3(sx * 0.19, 0.72, -0.05), v3(sx * 0.14, 0.5, -0.16)], 0.03, 20, 8));
  // Swingarm.
  for (const sx of [-1, 1]) P.add(ALLOY(), body([[-0.14, 0.48, 0.035, 0.05, 0.05], [-0.45, 0.4, 0.03, 0.045, 0.045], [-0.76, 0.32, 0.025, 0.03, 0.03]], 2, 3, 12, sx * 0.12));
  P.add(ALLOY(), rod(v3(-0.13, 0.46, -0.3), v3(0.13, 0.46, -0.3), 0.03, 10));
  // Rear shock (spring) under the seat.
  P.add(pbr(0xc8a020, 0.35, 0.6), tube(Array.from({ length: 40 }, (_, i) => v3(Math.cos(i * 0.9) * 0.035, 0.5 + i * 0.006, -0.16 + Math.sin(i * 0.9) * 0.035 - i * 0.002), ), 0.006, 120, 5));
  // Chain and sprockets (left side, +x).
  {
    const cx = 0.11;
    const front = v3(cx, 0.42, -0.08), rear = v3(cx, g.rR, g.zR);
    const pts: V3[] = [];
    for (let i = 0; i <= 12; i++) {
      const a = Math.PI / 2 + (i / 12) * Math.PI;
      pts.push(v3(cx, front.y + Math.sin(a) * 0.075, front.z - Math.cos(a) * 0.075));
    }
    for (let i = 0; i <= 12; i++) {
      const a = -Math.PI / 2 + (i / 12) * Math.PI;
      pts.push(v3(cx, rear.y + Math.sin(a) * 0.11, rear.z - Math.cos(a) * 0.11));
    }
    P.add(pbr(0x3a3530, 0.5, 0.8), tube(pts, 0.009, 80, 5, true, 0.1));
    P.add(blk, latheX([[0.001, -0.01], [0.075, -0.01], [0.075, 0.01], [0.001, 0.01]], 16), T(cx, front.y, front.z));
  }
  // Exhaust: four headers sweeping under the engine into a stubby muffler (right side, -x).
  const ti = pbr(0x9a8f86, 0.3, 1, 0.3, 0.2, 0.5);
  for (let i = 0; i < 4; i++) {
    const x = -0.12 + i * 0.08;
    P.add(ti, tube([v3(x, 0.62, 0.32), v3(x * 0.9, 0.48, 0.42), v3(x * 0.6, 0.26, 0.34), v3(x * 0.3, 0.2, 0.1), v3(-0.05, 0.22, -0.08)], 0.018, 30, 7));
  }
  P.add(ti, tube([v3(-0.05, 0.22, -0.08), v3(-0.14, 0.28, -0.3), v3(-0.19, 0.42, -0.5)], 0.03, 16, 8));
  P.add(pbr(0x2a2a2c, 0.35, 0.9), body([[-0.45, 0.4, 0.06, 0.06, 0.06, 2], [-0.55, 0.45, 0.07, 0.07, 0.07, 2], [-0.72, 0.53, 0.065, 0.065, 0.065, 2], [-0.76, 0.55, 0.05, 0.05, 0.05, 2]], 3, 2, 20, -0.2));
  P.add(pbr(0x050505, 0.8), latheZ([[0.001, 0], [0.03, 0]], 12), T(-0.2, 0.555, -0.765));
  // Footpegs and rearsets.
  for (const sx of [-1, 1]) {
    P.add(ALLOY(), rod(v3(sx * 0.12, 0.47, -0.16), v3(sx * 0.2, 0.45, -0.18), 0.012, 6));
    P.add(ALLOY(), rbox(0.02, 0.12, 0.05, 0.008), T(sx * 0.15, 0.52, -0.2, 0.4));
  }
  // Number plate hanger + tail lamp.
  P.add(blk, rbox(0.03, 0.03, 0.28, 0.01), T(0, 0.82, -0.98, -0.6));
  P.add(pbr(0xe8e6df, 0.4), rbox(0.2, 0.14, 0.006, 0.004), T(0, 0.73, -1.08, -0.25));
  for (const sx of [-1, 1]) P.add(AMBER(), rbox(0.04, 0.02, 0.05, 0.008), T(sx * 0.1, 0.84, -1.0));
  const brake = new THREE.Mesh(rbox(0.1, 0.03, 0.03, 0.01), TAIL());
  brake.position.set(0, 1.0, -0.905);
  brake.userData.brake = true;
  b.chassis.add(brake);
  // Rear wheel with disc (right) and sprocket (left).
  const rearW = wheel(g.rR, g.wR, 1, 'tri', pbr(0x111214, 0.3, 0.7), (p) => {
    disc(0.11, -0.07, p, false);
    p.add(ALLOY(), latheX([[0.03, 0.095], [0.1, 0.095], [0.1, 0.105], [0.03, 0.105]], 30));
  });
  b.wheels.push(hub(b.chassis, v3(0, g.rR, g.zR), rearW));
  // Front: fork, clamps, bars, fender and twin discs.
  const frontW = wheel(g.rF, g.wF, 1, 'tri', pbr(0x111214, 0.3, 0.7), (p) => {
    disc(0.16, 0.075, p);
    disc(0.16, -0.075, p);
  });
  bikeFront(b, g, b.chassis, (s, axle) => {
    const S = new Parts();
    for (const sx of [-1, 1]) {
      S.add(pbr(0xc89b2c, 0.28, 1), rod(v3(sx * 0.1, 0.08, axle.z), v3(sx * 0.1, -0.32, axle.z), 0.032, 14)); // gold fork tubes
      S.add(blk, rod(v3(sx * 0.1, -0.3, axle.z), v3(sx * 0.1, axle.y - 0.02, axle.z), 0.038, 14));
      S.add(pbr(0xb0262a, 0.35, 0.4), rbox(0.05, 0.12, 0.06, 0.01), T(sx * 0.1, axle.y + 0.07, axle.z - 0.09, 0.3)); // radial calipers
      // Clip-on bars, grips and levers.
      S.add(ALLOY(), rod(v3(sx * 0.1, 0.03, axle.z), v3(sx * 0.3, -0.0, axle.z + 0.06), 0.012, 8));
      S.add(blk, rod(v3(sx * 0.22, 0.0, axle.z + 0.04), v3(sx * 0.33, -0.01, axle.z + 0.07), 0.018, 10));
      S.add(ALLOY(), rod(v3(sx * 0.15, 0.03, axle.z + 0.08), v3(sx * 0.31, 0.02, axle.z + 0.14), 0.006, 5));
    }
    S.add(ALLOY(), rbox(0.3, 0.04, 0.09, 0.015), T(0, 0.08, axle.z - 0.01));
    S.add(ALLOY(), rbox(0.3, 0.05, 0.09, 0.015), T(0, -0.14, axle.z - 0.01));
    // Front fender: a shell arcing over the tyre.
    const rings: V3[][] = [];
    for (let i = 0; i <= 10; i++) {
      const a = -0.5 + (i / 10) * 1.9;
      const rr = g.rF + 0.04;
      rings.push(sring(0, 0, 0.075, 0.008, 0.008, 4, 12).map((p) => v3(p.x, axle.y + Math.cos(a) * (rr + p.y), axle.z + Math.sin(a) * (rr + p.y))));
    }
    S.add(pnt, loft(rings));
    S.emit(s);
  }, frontW);
  // Rider: tucked in on the tank.
  {
    const rider = new THREE.Group();
    const R = new Parts();
    figure(
      pose({ pelvis: v3(0, 0.98, -0.25), chest: v3(0, 1.3, 0.08), head: v3(0, 1.43, 0.24), hip: v3(0.12, 0.97, -0.2), knee: v3(0.2, 0.86, 0.16), foot: v3(0.17, 0.44, -0.2), shoulder: v3(0.19, 1.27, 0.06), elbow: v3(0.27, 1.07, 0.24), hand: v3(0.3, 0.92, 0.48) }),
      { top: pbr(0x1a1b1f, 0.45), legs: pbr(0x1a1b1f, 0.45), shoes: pbr(0x0d0d0d, 0.4), head: 'helmet', helmet: tint(paint(color === 0x111111 ? 0xc8102e : 0x15161a, 0.05, 0.1), (c) => paint(c === 0x111111 ? 0xc8102e : 0x15161a, 0.05, 0.1)), gloves: pbr(0x111111, 0.5) },
      R,
    );
    R.emit(rider);
    b.chassis.add(rider);
    b.rider = rider;
  }
  P.emit(b.chassis);
  tagPaint(b.chassis, pnt);
  b.wheelRadius = g.rR;
  return b;
}

function tagPaint(o: THREE.Object3D, ...mats: THREE.Material[]): void {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.isMesh && mats.includes(m.material as THREE.Material)) m.userData.paint = true;
  });
}

function buildScooter(color: number): Built {
  const b = shell();
  const P = new Parts();
  const pnt = tint(paint(color, 0.15, 0.15), (c) => paint(c, 0.15, 0.15));
  const pntD = tint(paint(color, 0.15, 0.15, THREE.DoubleSide), (c) => paint(c, 0.15, 0.15, THREE.DoubleSide));
  const blk = BLACK();
  const g: BikeGeo = { rake: 0.45, head: [0.93, 0.36], forkLen: 0.72, offset: 0.06, rF: 0.26, rR: 0.26, wF: 0.11, wR: 0.12, zR: -0.6 };
  // Rear bodywork: a full rounded cowl over the engine and rear wheel.
  P.add(pnt, body([[0.02, 0.5, 0.12, 0.1, 0.18], [-0.12, 0.55, 0.2, 0.16, 0.22], [-0.38, 0.6, 0.23, 0.18, 0.22], [-0.62, 0.63, 0.2, 0.15, 0.18], [-0.8, 0.64, 0.1, 0.1, 0.1], [-0.85, 0.64, 0.02, 0.03, 0.03]], 4, 2.2));
  // Floorboard with rubber mat and alloy edges.
  P.add(pnt, body([[0.42, 0.24, 0.17, 0.04, 0.05, 4], [0.1, 0.22, 0.18, 0.04, 0.06, 4], [-0.05, 0.25, 0.16, 0.06, 0.06, 4]], 2, 4));
  P.add(pbr(0x1a1a1a, 0.85), rbox(0.3, 0.012, 0.42, 0.005), T(0, 0.265, 0.18));
  for (let i = 0; i < 6; i++) P.add(pbr(0x2a2a2a, 0.8), rbox(0.28, 0.006, 0.012), T(0, 0.274, 0.0 + i * 0.07));
  for (const sx of [-1, 1]) P.add(ALLOY(), rbox(0.015, 0.02, 0.48, 0.006), T(sx * 0.16, 0.27, 0.17));
  // Leg shield: a curved panel from the floor to the headset.
  {
    const prof: V3[][] = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      const y = 0.22 + t * 0.66, z = 0.43 + t * 0.06 - t * t * 0.08, w = 0.2 - t * t * 0.08;
      const row: V3[] = [];
      for (let j = 0; j <= 12; j++) {
        const u = -1 + (2 * j) / 12;
        row.push(v3(u * w, y, z - u * u * 0.1));
      }
      prof.push(row);
    }
    P.add(pntD, loft(prof, false));
  }
  // Seat with piping, rear rack and grab rail.
  P.add(LEATHER(), body([[-0.02, 0.8, 0.12, 0.05, 0.03], [-0.25, 0.83, 0.15, 0.06, 0.03], [-0.55, 0.85, 0.14, 0.055, 0.03], [-0.68, 0.84, 0.08, 0.04, 0.03]], 3));
  P.add(CHROME(), bentTube([v3(0.15, 0.84, -0.55), v3(0.14, 0.86, -0.86), v3(-0.14, 0.86, -0.86), v3(-0.15, 0.84, -0.55)], 0.011, 0.05));
  for (let i = 0; i < 3; i++) P.add(CHROME(), rod(v3(-0.13, 0.86, -0.68 - i * 0.06), v3(0.13, 0.86, -0.68 - i * 0.06), 0.006, 5));
  // Engine/CVT case (left) and muffler (right), around the rear wheel.
  P.add(ALLOY(), body([[-0.15, 0.33, 0.04, 0.1, 0.08], [-0.45, 0.3, 0.045, 0.1, 0.09], [-0.62, 0.27, 0.04, 0.06, 0.06]], 3, 2.6, 16, 0.12));
  P.add(SATIN(), body([[-0.35, 0.3, 0.05, 0.05, 0.05, 2], [-0.5, 0.32, 0.06, 0.06, 0.06, 2], [-0.78, 0.36, 0.05, 0.05, 0.05, 2]], 3, 2, 16, -0.15));
  P.add(CHROME(), latheZ([[0.001, 0], [0.04, 0], [0.04, 0.03], [0.001, 0.03]], 14), T(-0.15, 0.36, -0.8));
  // Tail lamp and indicators.
  const brake = new THREE.Mesh(rbox(0.11, 0.05, 0.03, 0.012), TAIL());
  brake.position.set(0, 0.68, -0.85);
  brake.userData.brake = true;
  b.chassis.add(brake);
  for (const sx of [-1, 1]) P.add(AMBER(), rbox(0.04, 0.025, 0.025, 0.008), T(sx * 0.12, 0.7, -0.82));
  P.add(pbr(0xe8e6df, 0.4), rbox(0.16, 0.1, 0.006, 0.004), T(0, 0.52, -0.87, -0.2));
  // Kickstand side.
  P.add(STEEL(), rod(v3(0.1, 0.2, -0.15), v3(0.2, 0.02, -0.2), 0.012, 6));
  const rearW = wheel(g.rR, g.wR, 0.8, 'five', pbr(0x2a2b2e, 0.35, 0.7), (p) => p.add(STEEL(), latheX([[0.06, -0.05], [0.12, -0.05], [0.12, 0.05], [0.06, 0.05]], 24)), 0, 0.62);
  b.wheels.push(hub(b.chassis, v3(0, g.rR, g.zR), rearW));
  const frontW = wheel(g.rF, g.wF, 0.8, 'five', pbr(0x2a2b2e, 0.35, 0.7), (p) => disc(0.11, -0.05, p, true), 0, 0.62);
  bikeFront(b, g, b.chassis, (s, axle) => {
    const S = new Parts();
    // Single fork leg with a short link, and a full front mudguard.
    S.add(SATIN(), rod(v3(0.07, 0.0, axle.z - 0.05), v3(0.07, axle.y + 0.08, axle.z - 0.05), 0.03, 12));
    S.add(SATIN(), rod(v3(-0.07, 0.0, axle.z - 0.05), v3(-0.07, axle.y + 0.08, axle.z - 0.05), 0.03, 12));
    S.add(pbr(0xb0262a, 0.35, 0.4), rbox(0.04, 0.08, 0.05, 0.01), T(-0.08, axle.y + 0.06, axle.z - 0.08));
    const rings: V3[][] = [];
    for (let i = 0; i <= 10; i++) {
      const a = -0.7 + (i / 10) * 2.2;
      const rr = g.rF + 0.035;
      rings.push(sring(0, 0, 0.09, 0.01, 0.01, 4, 12).map((p) => v3(p.x, axle.y + Math.cos(a) * (rr + p.y), axle.z + Math.sin(a) * (rr + p.y))));
    }
    S.add(pnt, loft(rings));
    // Headset: handlebar cover in body colour, round headlight, mirrors on stalks.
    S.add(pnt, body([[-0.04, 0.12, 0.3, 0.05, 0.06], [0.06, 0.12, 0.33, 0.06, 0.07], [0.16, 0.1, 0.12, 0.08, 0.08], [0.2, 0.1, 0.09, 0.07, 0.07]], 3, 2.6));
    S.add(CHROME(), latheZ([[0.001, 0.19], [0.075, 0.19], [0.08, 0.21], [0.075, 0.22]], 24));
    S.add(HEAD(), latheZ([[0.001, 0.222], [0.068, 0.222], [0.06, 0.232], [0.001, 0.236]], 24));
    for (const sx of [-1, 1]) {
      S.add(blk, rod(v3(sx * 0.28, 0.12, 0.05), v3(sx * 0.4, 0.11, 0.06), 0.017, 10));
      S.add(CHROME(), rod(v3(sx * 0.22, 0.17, 0.04), v3(sx * 0.27, 0.42, 0.0), 0.006, 5));
      S.add(CHROME(), latheZ([[0.001, 0], [0.055, 0], [0.056, 0.015], [0.001, 0.02]], 18), T(sx * 0.27, 0.45, 0.0, 0.2));
      S.add(ALLOY(), rod(v3(sx * 0.22, 0.14, 0.12), v3(sx * 0.38, 0.12, 0.15), 0.006, 5));
      S.add(AMBER(), rbox(0.05, 0.03, 0.03, 0.01), T(sx * 0.27, 0.1, 0.12));
    }
    S.emit(s);
    tagPaint(s, pnt);
  }, frontW);
  // Rider sitting upright, feet on the floorboard.
  {
    const rider = new THREE.Group();
    const R = new Parts();
    figure(
      pose({ pelvis: v3(0, 0.9, -0.2), chest: v3(0, 1.38, -0.15), head: v3(0, 1.6, -0.1), hip: v3(0.12, 0.88, -0.14), knee: v3(0.17, 0.82, 0.22), foot: v3(0.13, 0.3, 0.2), shoulder: v3(0.19, 1.34, -0.14), elbow: v3(0.27, 1.12, 0.06), hand: v3(0.34, 1.05, 0.34) }),
      { top: pbr(0x6b5a3a, 0.75), legs: pbr(0x2b3550, 0.75), shoes: pbr(0x3a2618, 0.6), head: 'helmet', helmet: paint(0x9fb7c0, 0.05, 0.1) },
      R,
    );
    R.emit(rider);
    b.chassis.add(rider);
    b.rider = rider;
  }
  P.emit(b.chassis);
  tagPaint(b.chassis, pnt, pntD);
  b.wheelRadius = g.rR;
  return b;
}

function buildChopper(color: number): Built {
  const b = shell();
  const P = new Parts();
  const pnt = tint(paint(color, 0.15, 0.4), (c) => paint(c, 0.15, 0.4));
  const blk = pbr(0x0e0e0f, 0.35, 0.3, 0.2);
  const g: BikeGeo = { rake: 0.62, head: [1.0, 0.56], forkLen: 0.83, offset: 0.04, rF: 0.34, rR: 0.33, wF: 0.09, wR: 0.24, zR: -0.9 };
  // Frame: black tubes, backbone, down tubes, lower rails and seat stays.
  for (const sx of [-1, 1]) {
    P.add(blk, bentTube([v3(sx * 0.03, 1.02, 0.52), v3(sx * 0.1, 0.25, 0.32), v3(sx * 0.11, 0.17, 0.0), v3(sx * 0.12, 0.2, -0.45), v3(sx * 0.12, g.rR, g.zR)], 0.019, 0.1));
    P.add(blk, bentTube([v3(0, 0.98, 0.45), v3(0, 0.82, -0.15), v3(sx * 0.1, 0.72, -0.35), v3(sx * 0.12, g.rR + 0.02, g.zR + 0.02)], 0.019, 0.1));
  }
  // V-twin: crankcase, two finned cylinders at 45 degrees, rocker boxes, primary cover, air cleaner.
  P.add(ALLOY(), body([[0.25, 0.32, 0.12, 0.12, 0.1], [0.05, 0.3, 0.14, 0.15, 0.12], [-0.18, 0.32, 0.12, 0.12, 0.1]], 3, 2.4));
  for (const [ang, z] of [[0.45, 0.12], [-0.45, -0.05]] as const) {
    const prof: [number, number][] = [[0.001, 0]];
    for (let i = 0; i < 11; i++) prof.push([0.075, i * 0.025], [0.11, i * 0.025 + 0.006], [0.11, i * 0.025 + 0.012], [0.075, i * 0.025 + 0.018]);
    prof.push([0.07, 0.28], [0.001, 0.28]);
    P.add(pbr(0x2b2c2e, 0.45, 0.6), latheY(prof, 20), T(0, 0.42, z, ang));
    P.add(CHROME(), rbox(0.2, 0.08, 0.16, 0.03), T(0, 0.42 + Math.cos(ang) * 0.32, z + Math.sin(ang) * 0.32, ang));
  }
  P.add(CHROME(), body([[0.1, 0.27, 0.02, 0.1, 0.1, 2], [-0.12, 0.27, 0.03, 0.12, 0.12, 2], [-0.4, 0.27, 0.02, 0.09, 0.09, 2]], 3, 2.2, 20, 0.16));
  P.add(CHROME(), latheX([[0.001, 0], [0.11, 0], [0.12, 0.03], [0.1, 0.05], [0.001, 0.055]], 28), T(-0.17, 0.62, 0.03));
  // Teardrop tank on the backbone with a chrome cap and pinstripe.
  P.add(pnt, body([[0.55, 0.98, 0.07, 0.05, 0.06], [0.45, 1.0, 0.13, 0.09, 0.07], [0.25, 1.01, 0.15, 0.1, 0.07], [0.05, 0.96, 0.11, 0.07, 0.06], [-0.05, 0.92, 0.04, 0.03, 0.03]], 4));
  P.add(CHROME(), latheY([[0.001, 0], [0.03, 0], [0.03, 0.015], [0.001, 0.02]], 16), T(0, 1.1, 0.33));
  // Low solo seat, sissy bar, oil tank, bobbed rear fender.
  P.add(LEATHER(), body([[0.0, 0.72, 0.1, 0.04, 0.03], [-0.2, 0.7, 0.16, 0.06, 0.03], [-0.38, 0.75, 0.15, 0.08, 0.03], [-0.44, 0.8, 0.1, 0.05, 0.03]], 3));
  P.add(CHROME(), bentTube([v3(0.1, 0.7, -0.7), v3(0.1, 1.35, -0.78), v3(-0.1, 1.35, -0.78), v3(-0.1, 0.7, -0.7)], 0.012, 0.09));
  P.add(blk, body([[-0.18, 0.47, 0.11, 0.1, 0.1, 2], [-0.36, 0.47, 0.11, 0.1, 0.1, 2]], 2, 2, 18));
  {
    const rings: V3[][] = [];
    for (let i = 0; i <= 10; i++) {
      const a = -0.6 + (i / 10) * 1.7;
      const rr = g.rR + 0.05;
      rings.push(sring(0, 0, 0.15, 0.008, 0.008, 4, 12).map((p) => v3(p.x, g.rR + Math.cos(a) * (rr + p.y), g.zR - Math.sin(a) * (rr + p.y))));
    }
    P.add(pnt, loft(rings));
  }
  // Drag pipes: two straight chrome pipes on the right.
  P.add(CHROME(), bentTube([v3(-0.04, 0.62, 0.3), v3(-0.14, 0.45, 0.32), v3(-0.18, 0.4, 0.1), v3(-0.18, 0.4, -1.05)], 0.024, 0.1));
  P.add(CHROME(), bentTube([v3(-0.04, 0.6, -0.25), v3(-0.18, 0.52, -0.3), v3(-0.2, 0.52, -1.0)], 0.024, 0.08));
  // Forward controls and pegs.
  for (const sx of [-1, 1]) P.add(CHROME(), rod(v3(sx * 0.1, 0.38, 0.5), v3(sx * 0.26, 0.38, 0.52), 0.014, 8));
  // Tail light on the fender, side-mount plate.
  const brake = new THREE.Mesh(rbox(0.08, 0.03, 0.03, 0.012), TAIL());
  brake.position.set(0, 0.72, -1.17);
  brake.rotation.x = -0.5;
  brake.userData.brake = true;
  b.chassis.add(brake);
  P.add(pbr(0xe8e6df, 0.4), rbox(0.006, 0.1, 0.15, 0.003), T(0.2, 0.42, -0.95));
  const rearW = wheel(g.rR, g.wR, 0.75, 'disc', CHROME(), (p) => disc(0.13, -0.08, p, false), 0, 0.7);
  b.wheels.push(hub(b.chassis, v3(0, g.rR, g.zR), rearW));
  const frontW = wheel(g.rF, g.wF, 1, 'wire', CHROME(), undefined, 0, 0.78);
  bikeFront(b, g, b.chassis, (s, axle) => {
    const S = new Parts();
    for (const sx of [-1, 1]) {
      S.add(CHROME(), rod(v3(sx * 0.09, 0.1, axle.z), v3(sx * 0.09, axle.y, axle.z), 0.024, 12));
      // Ape hangers: up, back and out to the grips.
      S.add(CHROME(), bentTube([v3(sx * 0.05, 0.1, axle.z), v3(sx * 0.12, 0.48, axle.z - 0.02), v3(sx * 0.36, 0.5, axle.z - 0.12), v3(sx * 0.38, 0.42, axle.z - 0.2)], 0.014, 0.06));
      S.add(blk, rod(v3(sx * 0.3, 0.46, axle.z - 0.15), v3(sx * 0.4, 0.42, axle.z - 0.22), 0.018, 10));
    }
    S.add(CHROME(), rbox(0.24, 0.04, 0.08, 0.015), T(0, 0.1, axle.z));
    S.add(CHROME(), rbox(0.24, 0.04, 0.08, 0.015), T(0, -0.12, axle.z));
    // Round headlight bucket.
    S.add(CHROME(), latheZ([[0.001, -0.08], [0.06, -0.06], [0.085, 0.0], [0.09, 0.03]], 24), T(0, -0.05, axle.z + 0.12));
    S.add(HEAD(), latheZ([[0.001, 0.045], [0.08, 0.03]], 24), T(0, -0.05, axle.z + 0.12));
    S.emit(s);
  }, frontW);
  {
    const rider = new THREE.Group();
    const R = new Parts();
    figure(
      pose({ pelvis: v3(0, 0.8, -0.32), chest: v3(0, 1.3, -0.38), head: v3(0, 1.52, -0.33), hip: v3(0.12, 0.78, -0.27), knee: v3(0.22, 0.9, 0.18), foot: v3(0.24, 0.37, 0.53), shoulder: v3(0.2, 1.27, -0.37), elbow: v3(0.32, 1.25, -0.1), hand: v3(0.38, 1.36, 0.17) }),
      { top: pbr(0x2a1d14, 0.55), legs: pbr(0x23314a, 0.8), shoes: pbr(0x140e0a, 0.5), head: 'helmet', helmet: pbr(0x101010, 0.6, 0.1), gloves: pbr(0x1a120c, 0.6) },
      R,
    );
    R.emit(rider);
    b.chassis.add(rider);
    b.rider = rider;
  }
  P.emit(b.chassis);
  tagPaint(b.chassis, pnt);
  b.wheelRadius = g.rR;
  return b;
}

// ------------------------------------------------------------------ boats

/**
 * Hull keys: [z, B (half beam), keel y, sheer y, deadrise (tan), floor y, gunwale width, round bilge 0/1].
 * Returns the outer shell (with transom), the deck (with a sunken cockpit where gunwale width > 0)
 * and the sheer lines.
 */
function hull(keys: number[][], steps = 4): { shell: THREE.BufferGeometry; deck: THREE.BufferGeometry; sheer: [V3[], V3[]] } {
  // Shape (B, keel, sheer) on a spline; the cockpit (floor, gunwale) linearly so it doesn't ring.
  const sp = stations(keys.map((k) => [k[0], k[1], k[2], k[3], k[4], k[7] ?? 0]), steps);
  const lin: number[][] = [];
  for (let i = 0; i < keys.length - 1; i++)
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      lin.push([keys[i][5] + (keys[i + 1][5] - keys[i][5]) * t, keys[i][6] + (keys[i + 1][6] - keys[i][6]) * t]);
    }
  lin.push([keys[keys.length - 1][5], keys[keys.length - 1][6]]);
  const shellRings: V3[][] = [];
  const deckRings: V3[][] = [];
  const sheerL: V3[] = [];
  const sheerR: V3[] = [];
  sp.forEach(([z, B0, keel, sheer, dead, round], i) => {
    const B = Math.max(0.006, B0);
    const [floor, gw0] = lin[i];
    // Half profile from the sheer down to the keel (x >= 0).
    const half: [number, number][] = [];
    if (round > 0.5) {
      const yb = keel + (sheer - keel) * 0.35;
      half.push([B, sheer], [B * 0.995, sheer - (sheer - yb) * 0.5]);
      for (let k = 0; k <= 7; k++) {
        const a = (k / 7) * (Math.PI / 2);
        half.push([B * Math.pow(Math.cos(a), 0.7) * (1 - (0.02 * k) / 7), yb - (yb - keel) * Math.pow(Math.sin(a), 1.4)]);
      }
      half[half.length - 1] = [0, keel];
    } else {
      const xc = B * 0.9;
      const yc = Math.min(sheer - 0.05, keel + xc * dead);
      half.push([B, sheer], [B * 0.985, sheer - (sheer - yc) * 0.4], [B * 0.96, sheer - (sheer - yc) * 0.78], [B * 0.945, yc + 0.02], [xc, yc]);
      for (const f of [0.75, 0.5, 0.25, 0.08]) half.push([xc * f, keel + xc * f * dead * (0.92 + 0.08 * f)]);
      half.push([0, keel]);
    }
    const ring: V3[] = [];
    for (const [x, y] of half) ring.push(v3(x, y, z));
    for (let k = half.length - 2; k >= 0; k--) ring.push(v3(-half[k][0], half[k][1], z));
    shellRings.push(ring);
    // Deck from port... the -x sheer over the centre to the +x sheer.
    const gw = Math.min(gw0, B * 0.45);
    const crown = 0.04 * B;
    const sunk = gw > 0.005;
    const fl = sunk ? floor : Math.max(floor, sheer);
    const gi = B - Math.max(gw, 0.004);
    const d: [number, number][] = [[-B, sheer], [-gi, sheer + 0.006], [-gi + 0.004, sunk ? fl : sheer + 0.006], [-gi * 0.5, fl + crown * 0.7], [0, fl + crown]];
    const deck: V3[] = d.map(([x, y]) => v3(x, y, z));
    for (let k = d.length - 2; k >= 0; k--) deck.push(v3(-d[k][0], d[k][1], z));
    deckRings.push(deck);
    sheerL.push(v3(B, sheer, z));
    sheerR.push(v3(-B, sheer, z));
  });
  const shell = loft(shellRings, false);
  // Transom: the stern outline (shell + deck), triangulated, facing aft.
  const stern = [...shellRings[0], ...deckRings[0].slice(1, -1)];
  const flat = stern.map((p) => new THREE.Vector2(p.x, p.y));
  let tris: number[][] = [];
  try {
    tris = THREE.ShapeUtils.triangulateShape(flat, []);
  } catch {
    tris = [];
  }
  const pos: number[] = [];
  for (const t of tris) {
    const [a, b, c] = t.map((k) => stern[k]);
    const nz = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    for (const p of nz < 0 ? [a, b, c] : [a, c, b]) pos.push(p.x, p.y, p.z);
  }
  const tr = new THREE.BufferGeometry();
  tr.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  tr.computeVertexNormals();
  const sh = shell.toNonIndexed();
  const merged = pos.length ? mergeGeometries([sh, tr], false) ?? sh : sh;
  return { shell: merged, deck: loft(deckRings, false), sheer: [sheerL, sheerR] };
}

interface HullOpts {
  wl?: number;
  bootW?: number;
  /** Graphic stripe: [y at z0, slope, half width, z0, z1]. */
  stripeY?: [number, number, number, number, number];
  rust?: number;
  clear?: boolean;
}

/** Hull paint: antifouling below the waterline, boot stripe, topsides, graphics, scum, rust. */
function hullPaint(key: string, top: number, bottom: number, boot: number, stripe: number | null, opts: HullOpts = {}): THREE.MeshPhysicalMaterial {
  return cached('hull|' + key, () => {
    const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0, clearcoat: opts.clear === false ? 0 : 0.7, clearcoatRoughness: 0.18, side: THREE.DoubleSide });
    m.name = 'hull|' + key;
    const c = (n: number) => new THREE.Color(n);
    const u: Record<string, THREE.IUniform> = { uTop: { value: c(top) }, uBot: { value: c(bottom) }, uBoot: { value: c(boot) }, uStr: { value: c(stripe ?? top) } };
    const decl = 'uniform vec3 uTop, uBot, uBoot, uStr;\n';
    const wl = (opts.wl ?? 0.02).toFixed(3);
    const bw = (opts.bootW ?? 0.07).toFixed(3);
    const [s0, s1, sw, z0, z1] = opts.stripeY ?? [0, 0, 0, 0, 0];
    const code = `
    {
      vec3 c = uTop;
      float wl = ${wl};
      float aa = fwidth(vOP.y) * 1.5 + 0.002;
      float above = smoothstep(wl - aa, wl + aa, vOP.y);
      c = mix(uBot, c, above);
      c = mix(c, uBoot, above * (1.0 - smoothstep(wl + ${bw} - aa, wl + ${bw} + aa, vOP.y)));
      ${stripe !== null ? `
      float sy = ${s0.toFixed(3)} + (vOP.z - ${z0.toFixed(3)}) * ${s1.toFixed(4)};
      float zin = smoothstep(${z0.toFixed(2)}, ${(z0 + 0.3).toFixed(2)}, vOP.z) * (1.0 - smoothstep(${(z1 - 0.3).toFixed(2)}, ${z1.toFixed(2)}, vOP.z));
      float sm = (1.0 - smoothstep(${sw.toFixed(3)} - aa, ${sw.toFixed(3)} + aa, abs(vOP.y - sy))) * zin;
      float sm2 = (1.0 - smoothstep(0.012 - aa, 0.012 + aa, abs(vOP.y - sy + ${(sw * 2.6).toFixed(3)}))) * zin * step(vOP.z, ${(z1 - 0.6).toFixed(2)});
      c = mix(c, uStr, max(sm, sm2) * step(abs(vON.y), 0.85));` : ''}
      float n = sh_f(vOP * vec3(3.0, 6.0, 1.5));
      float scum = smoothstep(wl + 0.18, wl, vOP.y) * smoothstep(wl - 0.1, wl, vOP.y);
      c = mix(c, c * vec3(0.62, 0.6, 0.5), scum * (0.4 + 0.6 * n));
      ${opts.rust ? `
      float st = sh_f(vec3(vOP.z * 9.0, vOP.y * 0.35, vOP.x * 9.0));
      float streak = smoothstep(0.6, 0.8, st) * step(wl + 0.1, vOP.y) * ${opts.rust.toFixed(2)};
      c = mix(c, vec3(0.32, 0.17, 0.08), streak * (0.5 + 0.5 * n));
      sRough += streak * 0.4;` : ''}
      c *= 0.92 + 0.12 * n;
      sRough += (1.0 - above) * 0.45;
      diffuseColor.rgb = c;
    }`;
    // One program per hull design: the colours are uniforms, so a new colour must not compile a new shader.
    return surface(m, 'hull' + key.replace(/\d+$/, ''), code, u, decl);
  });
}

/** Non-skid deck (a fine grain) or teak planking. */
function deckMat(color: number, teak = false): THREE.MeshStandardMaterial {
  return cached(`deck|${color}|${teak}`, () =>
    surface(
      new THREE.MeshStandardMaterial({ color, roughness: teak ? 0.7 : 0.75, side: THREE.DoubleSide }),
      'deck' + teak,
      teak
        ? `{ float pl = fract(vOP.x * 9.0); float seam = smoothstep(0.0, 0.06, pl) * smoothstep(1.0, 0.94, pl); float gr = sh_f(vec3(vOP.x * 40.0, vOP.y * 5.0, vOP.z * 3.0)); diffuseColor.rgb *= mix(0.3, 1.0, seam) * (0.8 + 0.35 * gr); }`
        : `{ float g = sh_n(vOP * 140.0); diffuseColor.rgb *= 0.88 + 0.18 * g; float d = sh_f(vOP * 2.0); diffuseColor.rgb *= 0.9 + 0.12 * d; }`,
    ),
  );
}

/** Canvas lettering on a transparent background. */
function letters(text: string, color: string, w = 1024, h = 128, font = 'bold 92px Arial, Helvetica, sans-serif'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = color;
  g.fillText(text, w / 2, h / 2 + 4, w - 16);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Side lettering projected onto a material: [z0, z1, y0, y1] box on both sides, readable from each. */
function sideText(tex: THREE.Texture, box: [number, number, number, number], minN = 0.3): { code: string; u: Record<string, THREE.IUniform>; decl: string } {
  const [z0, z1, y0, y1] = box;
  return {
    u: { uText: { value: tex } },
    decl: 'uniform sampler2D uText;\n',
    code: `
    if (abs(vON.x) > ${minN.toFixed(2)}) {
      float tu = (vOP.z - ${z0.toFixed(3)}) / ${(z1 - z0).toFixed(3)};
      if (vON.x > 0.0) tu = 1.0 - tu;
      float tv = (vOP.y - ${y0.toFixed(3)}) / ${(y1 - y0).toFixed(3)};
      if (tu > 0.0 && tu < 1.0 && tv > 0.0 && tv < 1.0) { vec4 tt = texture2D(uText, vec2(tu, tv)); diffuseColor.rgb = mix(diffuseColor.rgb, tt.rgb, tt.a); }
    }`,
  };
}

/** A propeller around local x (the renderer's wheel spin turns it). */
function propeller(r: number, blades = 3): THREE.Group {
  const g = new THREE.Group();
  const P = new Parts();
  const m = pbr(0xb08d57, 0.3, 1);
  P.add(m, latheX([[0.001, -0.06], [0.04, -0.05], [0.045, 0.05], [0.001, 0.08]], 14));
  for (let i = 0; i < blades; i++) {
    const bl = new THREE.SphereGeometry(1, 12, 6);
    bl.scale(0.012, r * 0.5, r * 0.28);
    bl.translate(0, r * 0.5, 0);
    bl.rotateY(0.5);
    bl.rotateX((i / blades) * Math.PI * 2);
    P.add(m, bl);
  }
  P.emit(g);
  return g;
}

function propHub(parent: THREE.Object3D, p: V3, r: number, b: Built, blades = 3): void {
  const h = new THREE.Group();
  h.position.copy(p);
  h.rotation.y = Math.PI / 2; // local x along the boat
  h.add(propeller(r, blades));
  parent.add(h);
  b.wheels.push(h);
}

function navLights(P: Parts, port: V3, star: V3): void {
  P.add(glow(0xff2a20), new THREE.SphereGeometry(0.035, 8, 6), T(port.x, port.y, port.z));
  P.add(glow(0x20ff60), new THREE.SphereGeometry(0.035, 8, 6), T(star.x, star.y, star.z));
}

/** Seated driver (and passenger) for the renderer's occupant hook. */
function addOccupants(b: Built, seats: V3[], wheelAt: V3): void {
  seats.forEach((s, i) => {
    const shirt = new THREE.MeshStandardMaterial({ color: 0x5a8cff, roughness: 0.8 });
    const hands = i === 0 ? v3(0.17, wheelAt.y - s.y, wheelAt.z - s.z) : v3(0.2, 0.22, 0.25);
    const g = seated(shirt, s, hands);
    g.name = 'occ' + i;
    g.visible = false;
    b.chassis.add(g);
  });
}

function buildJetSki(color: number): Built {
  const b = shell();
  const P = new Parts();
  const pnt = tint(paint(color, 0.1, 0.1), (c) => paint(c, 0.1, 0.1));
  const H = hull(
    [
      [-1.55, 0.55, -0.16, 0.24, 0.3, 0.3, 0.14],
      [-1.0, 0.6, -0.19, 0.25, 0.32, 0.3, 0.14],
      [0.2, 0.6, -0.19, 0.27, 0.36, 0.3, 0.14],
      [0.85, 0.5, -0.12, 0.3, 0.4, 0.3, 0.0],
      [1.35, 0.27, 0.0, 0.32, 0.5, 0.33, 0],
      [1.6, 0.015, 0.18, 0.33, 0.5, 0.33, 0],
    ],
    5,
  );
  const jetHull = (c: number) => hullPaint('jet' + c, 0xf2f2f0, 0x2a2d31, 0x2a2d31, c, { wl: -0.02, bootW: 0.0, stripeY: [0.1, 0.03, 0.03, -1.5, 1.3] });
  P.add(tint(jetHull(color), jetHull), H.shell);
  P.add(deckMat(0x3a3d42), H.deck);
  // Upper body: tunnel, hood and nose in the main colour.
  P.add(pnt, body([[-1.5, 0.36, 0.2, 0.1, 0.06], [-0.9, 0.42, 0.22, 0.14, 0.12], [-0.1, 0.46, 0.25, 0.17, 0.16], [0.35, 0.52, 0.4, 0.26, 0.22], [0.85, 0.5, 0.42, 0.21, 0.2], [1.3, 0.42, 0.24, 0.11, 0.1], [1.55, 0.37, 0.03, 0.03, 0.03]], 4, 2.6));
  P.add(pbr(0x1b1d20, 0.45, 0.1), body([[0.55, 0.69, 0.18, 0.06, 0.06], [0.85, 0.66, 0.24, 0.06, 0.08], [1.15, 0.58, 0.2, 0.04, 0.05]], 3));
  // Two-tone saddle.
  P.add(LEATHER(), body([[-1.35, 0.6, 0.15, 0.05, 0.03], [-0.8, 0.66, 0.19, 0.07, 0.04], [-0.15, 0.69, 0.19, 0.07, 0.04], [0.05, 0.7, 0.14, 0.05, 0.04]], 3));
  P.add(pbr(0x6b7078, 0.6), body([[-1.33, 0.57, 0.16, 0.025, 0.02], [-0.8, 0.62, 0.2, 0.025, 0.02], [-0.15, 0.65, 0.2, 0.025, 0.02]], 3));
  // Grab handle, reboarding step, jet nozzle, sponsons, mirrors.
  P.add(BLACK(), bentTube([v3(0.15, 0.6, -1.32), v3(0.15, 0.68, -1.45), v3(-0.15, 0.68, -1.45), v3(-0.15, 0.6, -1.32)], 0.016, 0.04));
  P.add(BLACK(), rbox(0.3, 0.03, 0.14, 0.01), T(0, 0.08, -1.62));
  P.add(SATIN(), latheZ([[0.07, -1.62], [0.075, -1.56], [0.06, -1.5]], 16), T(0, -0.02, 0));
  for (const sx of [-1, 1]) {
    P.add(BLACK(), rbox(0.05, 0.05, 0.6, 0.02), T(sx * 0.56, 0.03, -1.1));
    P.add(BLACK(), rod(v3(sx * 0.32, 0.72, 0.62), v3(sx * 0.42, 0.82, 0.58), 0.008, 5));
    P.add(BLACK(), rbox(0.12, 0.06, 0.03, 0.012), T(sx * 0.44, 0.84, 0.58));
  }
  navLights(P, v3(0.2, 0.52, 1.35), v3(-0.2, 0.52, 1.35));
  // Steering: a raked column with the bar pod.
  const rake = new THREE.Group();
  rake.position.set(0, 0.68, 0.25);
  rake.rotation.x = -0.5;
  b.chassis.add(rake);
  const steer = new THREE.Group();
  rake.add(steer);
  {
    const S = new Parts();
    S.add(pnt, body([[-0.08, 0.17, 0.1, 0.06, 0.05], [0.06, 0.2, 0.13, 0.07, 0.06], [0.14, 0.2, 0.08, 0.05, 0.05]], 3));
    S.add(pbr(0x111213, 0.3, 0.2), rbox(0.12, 0.05, 0.08, 0.015), T(0, 0.28, 0.05, -0.4));
    for (const sx of [-1, 1]) {
      S.add(ALLOY(), rod(v3(0, 0.22, 0.0), v3(sx * 0.32, 0.25, -0.03), 0.013, 8));
      S.add(BLACK(), rod(v3(sx * 0.24, 0.25, -0.025), v3(sx * 0.36, 0.25, -0.035), 0.019, 10));
    }
    S.emit(steer);
    tagPaint(steer, pnt);
  }
  b.frontWheels.push(steer);
  // Rider in a life vest.
  {
    const rider = new THREE.Group();
    const R = new Parts();
    figure(
      pose({ pelvis: v3(0, 0.83, -0.5), chest: v3(0, 1.3, -0.33), head: v3(0, 1.52, -0.25), hip: v3(0.12, 0.8, -0.45), knee: v3(0.26, 0.76, -0.08), foot: v3(0.4, 0.33, -0.35), shoulder: v3(0.19, 1.27, -0.33), elbow: v3(0.28, 1.08, -0.12), hand: v3(0.31, 0.98, 0.12) }),
      { top: pbr(0x2b2e33, 0.6), legs: pbr(0x1d2a3a, 0.6), shoes: pbr(0x222222, 0.6), head: 'hair', vest: pbr(0xff6a13, 0.55) },
      R,
    );
    R.emit(rider);
    b.chassis.add(rider);
    b.rider = rider;
  }
  P.emit(b.chassis);
  tagPaint(b.chassis, pnt);
  return b;
}

function buildSpeedboat(color: number): Built {
  const b = shell();
  const P = new Parts();
  const white = 0xf3f1ea;
  const accentOf = (c: number) => (c === 0xffffff ? 0x1d3557 : c);
  const accent = accentOf(color);
  const H = hull(
    [
      [-3.5, 1.12, -0.3, 0.72, 0.36, 0.28, 0.2],
      [-2.6, 1.18, -0.32, 0.73, 0.36, 0.28, 0.2],
      [-0.5, 1.2, -0.32, 0.76, 0.37, 0.28, 0.22],
      [0.88, 1.13, -0.27, 0.8, 0.4, 0.28, 0.22],
      [0.94, 1.12, -0.26, 0.8, 0.4, 0.84, 0.0],
      [2.0, 0.92, -0.13, 0.86, 0.48, 0.9, 0],
      [2.9, 0.56, 0.06, 0.9, 0.6, 0.93, 0],
      [3.5, 0.015, 0.62, 0.93, 0.7, 0.94, 0],
    ],
    4,
  );
  const speedHull = (c: number) => hullPaint('speed' + c, white, 0x1d2126, accentOf(c), accentOf(c), { wl: 0.03, bootW: 0.06, stripeY: [0.5, 0.045, 0.04, -3.3, 2.9] });
  const hp = tint(speedHull(color), speedHull);
  P.add(hp, H.shell);
  P.add(deckMat(0xe9e6de), H.deck);
  // Rub rail along the sheer.
  for (const side of H.sheer) P.add(pbr(0x2a2c2f, 0.4, 0.3), tube(side.map((p) => v3(p.x * 1.004, p.y - 0.015, p.z)), 0.022, 60, 6));
  // Swim platform (teak), ladder, outdrive leg and the propeller.
  P.add(deckMat(0x8a5a32, true), rbox(2.0, 0.05, 0.42, 0.02), T(0, 0.14, -3.7));
  P.add(SATIN(), body([[-3.9, -0.28, 0.05, 0.05, 0.05], [-3.75, -0.1, 0.09, 0.18, 0.1], [-3.55, 0.05, 0.11, 0.12, 0.1]], 2, 2.2, 16));
  P.add(CHROME(), rod(v3(0.55, 0.16, -3.85), v3(0.55, -0.25, -3.88), 0.012));
  P.add(CHROME(), rod(v3(0.42, 0.16, -3.85), v3(0.42, -0.25, -3.88), 0.012));
  propHub(b.chassis, v3(0, -0.27, -3.98), 0.17, b);
  // Windscreen: wrap-around smoked glass on a chrome frame.
  {
    const rows: V3[][] = [];
    for (let i = 0; i <= 4; i++) {
      const t = i / 4;
      const row: V3[] = [];
      for (let j = 0; j <= 16; j++) {
        const u = -1 + (2 * j) / 16;
        row.push(v3(u * (1.02 - t * 0.12), 0.8 + t * 0.44, 1.0 - 0.5 * u * u - t * 0.24));
      }
      rows.push(row);
    }
    P.add(SMOKE(), loft(rows, false));
    P.add(CHROME(), tube(rows[4], 0.014, 40, 6));
    for (const j of [0, 16]) P.add(CHROME(), rod(rows[0][j], rows[4][j], 0.012, 6));
  }
  // Helm (starboard, -x) and passenger consoles; steering wheel; throttle.
  const gel = pbr(white, 0.3, 0, 0.12, 0.0, 0.4);
  P.add(gel, rbox(0.7, 0.55, 0.5, 0.06), T(-0.58, 0.55, 0.62));
  P.add(gel, rbox(0.66, 0.45, 0.5, 0.06), T(0.58, 0.5, 0.62));
  P.add(pbr(0x18191b, 0.45), rbox(0.62, 0.05, 0.36, 0.02), T(-0.58, 0.85, 0.55, -0.45));
  for (const gx of [-0.72, -0.58, -0.44]) P.add(pbr(0xe8edf2, 0.15, 0.2), latheZ([[0.001, 0], [0.035, 0], [0.04, 0.01]], 14), T(gx, 0.88, 0.62, -0.45));
  P.add(SATIN(), new THREE.TorusGeometry(0.17, 0.014, 8, 28), T(-0.58, 0.95, 0.33, -0.45));
  P.add(SATIN(), rod(v3(-0.58, 0.95, 0.33), v3(-0.58, 0.85, 0.47), 0.02, 8));
  P.add(CHROME(), rod(v3(-0.25, 0.84, 0.45), v3(-0.23, 0.98, 0.38), 0.01, 6));
  P.add(BLACK(), new THREE.SphereGeometry(0.025, 8, 6), T(-0.23, 0.99, 0.38));
  P.add(CHROME(), bentTube([v3(0.35, 0.78, 0.4), v3(0.35, 0.82, 0.35), v3(0.8, 0.82, 0.35), v3(0.8, 0.78, 0.4)], 0.012, 0.03));
  // Seats: two buckets on pedestals, the rear bench and a sunpad over the engine.
  const vinyl = pbr(0xeeebe4, 0.55);
  const piping = tint(pbr(accent, 0.5), (c) => pbr(accentOf(c), 0.5));
  for (const sx of [-1, 1]) {
    P.add(STEEL(), rod(v3(sx * 0.55, 0.28, -0.3), v3(sx * 0.55, 0.45, -0.3), 0.04, 10));
    P.add(vinyl, rbox(0.5, 0.12, 0.5, 0.05), T(sx * 0.55, 0.52, -0.3));
    P.add(vinyl, rbox(0.5, 0.55, 0.13, 0.05), T(sx * 0.55, 0.82, -0.57, 0.18));
    P.add(piping, rbox(0.51, 0.02, 0.51, 0.006), T(sx * 0.55, 0.585, -0.3));
  }
  P.add(vinyl, rbox(1.85, 0.16, 0.55, 0.06), T(0, 0.43, -2.35));
  P.add(vinyl, rbox(1.85, 0.42, 0.16, 0.06), T(0, 0.72, -2.67, 0.15));
  P.add(piping, rbox(1.86, 0.025, 0.56, 0.006), T(0, 0.51, -2.35));
  P.add(vinyl, rbox(1.8, 0.12, 0.72, 0.06), T(0, 0.81, -3.12));
  // Bow rail, cleats, nav lights and the stern light pole.
  for (const sx of [-1, 1]) {
    const rail: V3[] = [];
    for (const z of [1.3, 1.9, 2.5, 3.05]) {
      const k = Math.max(0.05, 1 - Math.pow((z + 0.3) / 3.8, 3));
      rail.push(v3(sx * 1.08 * k * 0.92, 1.18 + (z - 1.3) * 0.02, z));
    }
    rail.push(v3(sx * 0.12, 1.24, 3.38));
    P.add(CHROME(), tube(rail, 0.014, 40, 6));
    for (const p of rail.slice(0, 4)) P.add(CHROME(), rod(v3(p.x, 0.88, p.z), p, 0.01, 6));
    P.add(CHROME(), rbox(0.04, 0.03, 0.18, 0.01), T(sx * 0.95, 0.76, -2.9));
  }
  navLights(P, v3(0.06, 0.96, 3.42), v3(-0.06, 0.96, 3.42));
  P.add(CHROME(), rod(v3(0.9, 0.73, -3.3), v3(0.9, 1.55, -3.3), 0.012, 6));
  P.add(glow(0xfff4dc), new THREE.SphereGeometry(0.03, 8, 6), T(0.9, 1.57, -3.3));
  P.emit(b.chassis);
  tagPaint(b.chassis, hp);
  addOccupants(b, [v3(-0.55, 0.53, -0.32), v3(0.55, 0.53, -0.32)], v3(-0.58, 0.95, 0.33));
  return b;
}

function buildFishingBoat(color: number): Built {
  const b = shell();
  const P = new Parts();
  const H = hull(
    [
      [-4.5, 1.35, -0.42, 1.05, 0.2, 0.55, 0.12, 1],
      [-3.5, 1.52, -0.62, 1.0, 0.2, 0.55, 0.12, 1],
      [-1.0, 1.6, -0.72, 1.0, 0.2, 0.55, 0.12, 1],
      [1.5, 1.55, -0.72, 1.12, 0.2, 0.55, 0.12, 1],
      [3.2, 1.15, -0.6, 1.38, 0.3, 0.6, 0.12, 1],
      [4.2, 0.5, -0.2, 1.6, 0.5, 0.65, 0.1, 0.5],
      [4.6, 0.02, 0.5, 1.7, 0.6, 0.7, 0.02, 0],
    ],
    4,
  );
  const fishHull = (c: number) => hullPaint('fish' + c, c, 0x7a1e16, 0x161616, 0xf0ede4, { wl: 0.0, bootW: 0.1, stripeY: [0.86, 0.035, 0.06, -4.6, 4.7], rust: 0.8, clear: false });
  const hp = tint(fishHull(color), fishHull);
  P.add(hp, H.shell);
  P.add(deckMat(0x6d6a62), H.deck);
  // Wooden cap rail on the bulwark, rubbing strake, tyre fenders.
  const wood = deckMat(0x6b4a2b, true);
  for (const side of H.sheer) {
    P.add(wood, tube(side.map((p) => v3(p.x, p.y + 0.02, p.z)), 0.05, 60, 6));
    P.add(wood, tube(side.slice(0, -2).map((p) => v3(p.x * 1.025, 0.5 + (p.y - 1.0) * 0.3, p.z)), 0.045, 60, 6));
  }
  for (const sx of [-1, 1]) for (const z of [-2.2, 0.0, 2.0]) P.add(RUBBER(), new THREE.TorusGeometry(0.17, 0.07, 8, 16), T(sx * 1.66, 0.62, z, 0, Math.PI / 2, 0.12 * sx));
  // Wheelhouse: forward-raked windows, roof with overhang, doors, life ring.
  const white = pbr(0xefede6, 0.55, 0, 0.5, 0.6, 2.0);
  const front = 2.75;
  P.add(white, prism([[1.0, front], [-1.0, front], [-1.0, 0.5], [1.0, 0.5]], 0.55, [[0.95, front + 0.22], [-0.95, front + 0.22], [-0.95, 0.55], [0.95, 0.55]], 2.55));
  P.add(white, rbox(2.2, 0.1, 2.6, 0.04), T(0, 2.6, 1.68));
  const glass = pbr(0x10161c, 0.12, 0.5);
  for (const gx of [-0.62, 0, 0.62]) P.add(glass, rbox(0.55, 0.55, 0.03, 0.03), T(gx, 2.08, front + 0.17, -0.11));
  for (const sx of [-1, 1]) {
    for (const z of [1.25, 2.15]) P.add(glass, rbox(0.03, 0.45, 0.65, 0.03), T(sx * 0.985, 2.05, z));
    P.add(pbr(0x8b2a1a, 0.6), rbox(0.03, 1.5, 0.55, 0.02), T(sx * 1.0, 1.35, 0.78));
  }
  P.add(pbr(0xff5a1f, 0.55), new THREE.TorusGeometry(0.28, 0.07, 10, 24), T(0, 1.7, 0.47));
  // Mast, crosstree, boom, radar, lights, antennas, searchlight.
  const mastM = pbr(0xdedbd2, 0.5, 0.3, 0.4, 3, 5);
  P.add(mastM, rod(v3(0, 2.65, 1.2), v3(0, 5.4, 1.2), 0.06, 10, 0.04));
  P.add(mastM, rod(v3(-0.7, 4.5, 1.2), v3(0.7, 4.5, 1.2), 0.03, 6));
  P.add(mastM, rod(v3(0, 4.0, 1.2), v3(0, 3.2, -1.6), 0.04, 6));
  P.add(pbr(0xe8e8e8, 0.4), rbox(0.22, 0.12, 0.22, 0.03), T(0, 2.75, 2.3));
  P.add(pbr(0x2a2a2a, 0.5), rbox(1.2, 0.08, 0.12, 0.03), T(0, 2.88, 2.3));
  P.add(glow(0xfff4dc), new THREE.SphereGeometry(0.05, 8, 6), T(0, 5.45, 1.2));
  navLights(P, v3(1.06, 2.5, 2.2), v3(-1.06, 2.5, 2.2));
  for (const sx of [-1, 1]) P.add(pbr(0x111111, 0.5), rod(v3(sx * 0.8, 2.65, 0.8), v3(sx * 0.8, 4.6, 0.8), 0.008, 4));
  P.add(STEEL(), latheZ([[0.001, 0], [0.1, 0.02], [0.12, 0.2], [0.001, 0.2]], 14), T(0.5, 2.82, 2.55));
  // Aft deck: gantry, net drum, fish boxes, buoys.
  const gantry = pbr(0xe26a1c, 0.55, 0.4, 0.9, 1.0, 4.0);
  for (const sx of [-1, 1]) P.add(gantry, rod(v3(sx * 1.15, 1.0, -4.25), v3(sx * 0.9, 3.7, -4.0), 0.08, 8));
  P.add(gantry, rod(v3(-1.0, 3.7, -4.0), v3(1.0, 3.7, -4.0), 0.09, 8));
  P.add(STEEL(), rod(v3(0, 3.6, -4.0), v3(0, 2.6, -4.3), 0.015, 4));
  P.add(gantry, latheX([[0.001, -0.85], [0.78, -0.85], [0.78, -0.8], [0.3, -0.78], [0.3, 0.78], [0.78, 0.8], [0.78, 0.85], [0.001, 0.85]], 28), T(0, 1.3, -2.8));
  const net = cached('net', () =>
    surface(new THREE.MeshStandardMaterial({ color: 0x3b5a3a, roughness: 0.95 }), 'net', `{ float a = sh_n(vOP * 30.0); float m = abs(sin(vOP.x * 90.0) * sin(atan(vOP.y - 1.3, vOP.z + 2.8) * 70.0)); diffuseColor.rgb *= (0.55 + 0.6 * a) * (0.6 + 0.5 * m); }`),
  );
  P.add(net, latheX([[0.3, -0.78], [0.62, -0.75], [0.66, -0.4], [0.68, 0], [0.66, 0.4], [0.62, 0.75], [0.3, 0.78]], 32), T(0, 1.3, -2.8));
  const crate = pbr(0x2468a8, 0.6, 0, 0.6, 0.5, 1.2);
  for (let i = 0; i < 4; i++) P.add(crate, rbox(0.7, 0.28, 0.45, 0.03), T(0.85, 0.7 + i * 0.29, -1.2 + (i % 2) * 0.03));
  P.add(crate, rbox(0.7, 0.28, 0.45, 0.03), T(0.85, 0.7, -0.7));
  const buoy = pbr(0xff6a13, 0.45);
  for (const [x, y, z] of [[-1.0, 0.75, -1.2], [-0.75, 0.75, -1.5], [-1.0, 0.75, -1.75], [0.95, 3.2, -4.0]]) P.add(buoy, new THREE.SphereGeometry(0.2, 14, 10), T(x, y, z));
  P.emit(b.chassis);
  tagPaint(b.chassis, hp);
  addOccupants(b, [v3(-0.45, 1.0, 1.9)], v3(-0.45, 1.6, 2.4));
  return b;
}

function buildPoliceBoat(color: number): Built {
  const b = shell();
  const P = new Parts();
  const H = hull(
    [
      [-4.0, 1.0, -0.28, 0.42, 0.4, 0.36, 0.04],
      [-2.0, 1.02, -0.32, 0.44, 0.42, 0.36, 0.04],
      [0.5, 1.0, -0.28, 0.48, 0.45, 0.38, 0.04],
      [2.2, 0.78, -0.12, 0.56, 0.55, 0.45, 0.04],
      [3.2, 0.4, 0.12, 0.66, 0.7, 0.6, 0.02],
      [3.75, 0.015, 0.55, 0.74, 0.8, 0.74, 0],
    ],
    4,
  );
  const hp = hullPaint('police' + color, color, 0x15181c, 0xf2f2f2, null, { wl: 0.02, bootW: 0.05 });
  P.add(hp, H.shell);
  P.add(deckMat(0x4a4f55), H.deck);
  // Inflatable collar round the sides and bow, with POLICE lettering and a reflective band.
  const collarPts: V3[] = [];
  for (let i = 0; i <= 32; i++) {
    const t = i / 32;
    const a = t * Math.PI;
    const zz = Math.min(3.45, -3.95 + Math.sin(a) * 7.4);
    const w = zz > 2.0 ? 1.12 * Math.sqrt(Math.max(0.0, 1 - Math.pow((zz - 2.0) / 1.6, 2))) : 1.12;
    collarPts.push(v3((t < 0.5 ? -1 : 1) * w, 0.66 + Math.max(0, zz - 1.5) * 0.12, zz));
  }
  const st = sideText(letters('POLICE', '#ffffff', 1024, 160, 'bold 120px Arial, Helvetica, sans-serif'), [-3.4, -0.2, 0.55, 0.85]);
  const collarM = cached('collar', () =>
    surface(new THREE.MeshStandardMaterial({ color: 0x3a3e44, roughness: 0.62 }), 'collar', `{
      float band = 1.0 - smoothstep(0.016, 0.024, abs(vOP.y - 0.47));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.78, 0.1), band);
      ${st.code}
      float n = sh_f(vOP * 4.0); diffuseColor.rgb *= 0.9 + 0.15 * n;
    }`, st.u, st.decl),
  );
  P.add(collarM, tube(collarPts, 0.27, 140, 14, false, 0.5));
  for (const sx of [-1, 1]) P.add(collarM, new THREE.SphereGeometry(0.27, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), T(sx * 1.12, 0.66, -3.95, -Math.PI / 2));
  // Console with windscreen, wheel and screen; jockey seats behind it.
  const grey = pbr(0xd9dcdf, 0.45, 0.1, 0.25, 0.3, 1.2);
  P.add(grey, rbox(0.95, 0.85, 0.75, 0.06), T(0, 0.8, 0.35));
  P.add(SMOKE(), rbox(0.95, 0.4, 0.02, 0.01), T(0, 1.4, 0.68, -0.35));
  P.add(pbr(0x151618, 0.4), rbox(0.85, 0.05, 0.4, 0.02), T(0, 1.24, 0.42, -0.3));
  P.add(glow(0x2a4a6a), rbox(0.4, 0.22, 0.02, 0.01), T(0.15, 1.31, 0.6, -0.3));
  P.add(SATIN(), new THREE.TorusGeometry(0.16, 0.013, 8, 24), T(-0.25, 1.32, 0.1, -0.5));
  const seatM = pbr(0x16181b, 0.6);
  for (const sx of [-1, 1]) {
    P.add(seatM, rbox(0.45, 0.6, 0.45, 0.06), T(sx * 0.28, 0.7, -0.75));
    P.add(seatM, rbox(0.45, 0.4, 0.12, 0.05), T(sx * 0.28, 1.15, -1.0, 0.12));
  }
  // T-top: aluminium frame, hard top, light bar, radar dome, antennas, searchlight.
  const alu = pbr(0xc9ced3, 0.3, 1);
  for (const [x, z] of [[0.55, 0.65], [-0.55, 0.65], [0.55, -1.0], [-0.55, -1.0]]) P.add(alu, bentTube([v3(x, 0.4, z), v3(x * 1.05, 1.6, z), v3(x * 1.1, 2.2, z * 0.92)], 0.03, 0.15));
  P.add(pbr(0xf1f1ee, 0.4), rbox(1.6, 0.08, 2.1, 0.04), T(0, 2.25, -0.15));
  const red = new THREE.Mesh(rbox(0.55, 0.11, 0.24, 0.04), pbr(0x550000, 0.3));
  red.position.set(0.32, 2.36, 0.65);
  red.userData.sirenR = true;
  const blue = new THREE.Mesh(rbox(0.55, 0.11, 0.24, 0.04), pbr(0x000055, 0.3));
  blue.position.set(-0.32, 2.36, 0.65);
  blue.userData.sirenB = true;
  b.chassis.add(red, blue);
  P.add(BLACK(), rbox(1.25, 0.04, 0.28, 0.02), T(0, 2.3, 0.65));
  P.add(pbr(0xf4f4f2, 0.35), latheY([[0.3, 0], [0.3, 0.12], [0.22, 0.2], [0.001, 0.22]], 24), T(0, 2.29, -0.5));
  for (const sx of [-1, 1]) P.add(pbr(0xf4f4f2, 0.4), rod(v3(sx * 0.7, 2.29, -1.0), v3(sx * 0.72, 3.9, -1.05), 0.012, 6, 0.006));
  P.add(STEEL(), latheZ([[0.001, 0], [0.1, 0.02], [0.12, 0.22], [0.001, 0.22]], 14), T(0, 2.45, 0.2));
  P.add(HEAD(), latheZ([[0.001, 0.225], [0.11, 0.222]], 14), T(0, 2.45, 0.2));
  navLights(P, v3(0.15, 0.95, 3.6), v3(-0.15, 0.95, 3.6));
  // Twin outboards.
  const cowl = pbr(0xe9eaec, 0.3, 0.1, 0.2, 0.2, 1.2);
  for (const sx of [-1, 1]) {
    const x = sx * 0.42;
    P.add(cowl, body([[-4.7, 1.0, 0.18, 0.28, 0.25], [-4.45, 1.05, 0.22, 0.3, 0.3], [-4.15, 1.0, 0.2, 0.25, 0.3]], 3, 2.4, 20, x));
    P.add(BLACK(), body([[-4.6, 0.62, 0.12, 0.12, 0.1], [-4.35, 0.6, 0.13, 0.12, 0.1], [-4.15, 0.6, 0.11, 0.1, 0.1]], 2, 2.4, 16, x));
    P.add(BLACK(), body([[-4.55, 0.2, 0.06, 0.25, 0.35], [-4.4, 0.2, 0.06, 0.28, 0.35], [-4.25, 0.2, 0.05, 0.25, 0.35]], 2, 2.2, 12, x));
    P.add(BLACK(), rbox(0.3, 0.03, 0.4, 0.01), T(x, -0.08, -4.42));
    propHub(b.chassis, v3(x, -0.14, -4.62), 0.16, b);
  }
  P.emit(b.chassis);
  tagPaint(b.chassis, hp);
  addOccupants(b, [v3(-0.28, 1.0, -0.72), v3(0.28, 1.0, -0.72)], v3(-0.25, 1.32, 0.1));
  return b;
}

// ------------------------------------------------------------------ dune buggy

function buildBuggy(color: number): Built {
  const b = shell();
  const P = new Parts();
  const cage = tint(paint(color, 0.45, 0.2), (c) => paint(c, 0.45, 0.2));
  const r = 0.45;
  const t = 0.028;
  for (const sx of [-1, 1]) {
    const X = (x: number, y: number, z: number) => v3(sx * x, y, z);
    // Lower rails, front hoop/roof, nose and rear frame.
    P.add(cage, bentTube([X(0.25, 0.5, 1.62), X(0.3, 0.44, 1.35), X(0.46, 0.38, 0.6), X(0.5, 0.38, -0.5), X(0.42, 0.45, -1.35), X(0.3, 0.6, -1.62)], t, 0.1));
    P.add(cage, bentTube([X(0.48, 0.38, 0.55), X(0.46, 0.75, 0.48), X(0.42, 1.32, 0.12), X(0.48, 1.4, -0.42), X(0.5, 0.38, -0.5)], t, 0.12));
    P.add(cage, bentTube([X(0.46, 0.75, 0.48), X(0.3, 0.68, 1.4), X(0.25, 0.5, 1.62)], t, 0.1));
    P.add(cage, bentTube([X(0.48, 1.4, -0.42), X(0.36, 0.98, -1.25), X(0.3, 0.6, -1.62)], t, 0.1));
    P.add(cage, rod(X(0.47, 0.72, 0.5), X(0.52, 0.72, -0.48), t));
    P.add(cage, rod(X(0.52, 0.72, -0.48), X(0.38, 0.62, -1.3), t * 0.9));
    // Suspension: A-arms at the front, a trailing arm at the back, coilovers.
    P.add(STEEL(), rod(X(0.3, 0.42, 1.0), X(0.74, r - 0.06, 1.15), 0.02));
    P.add(STEEL(), rod(X(0.3, 0.42, 1.3), X(0.74, r - 0.06, 1.15), 0.02));
    P.add(STEEL(), rod(X(0.32, 0.62, 1.05), X(0.72, r + 0.1, 1.15), 0.018));
    P.add(STEEL(), rod(X(0.32, 0.62, 1.3), X(0.72, r + 0.1, 1.15), 0.018));
    P.add(STEEL(), rod(X(0.46, 0.42, -0.35), X(0.76, r, -1.15), 0.03));
    for (const [top, bot] of [[X(0.36, 0.98, 0.95), X(0.66, r - 0.02, 1.1)], [X(0.46, 1.12, -0.62), X(0.72, r + 0.05, -1.02)]] as const) {
      const mid = top.clone().lerp(bot, 0.45);
      P.add(SATIN(), rod(top, mid, 0.03, 10));
      P.add(ALLOY(), rod(mid.clone().lerp(top, 0.1), bot, 0.018, 8));
      const dir = bot.clone().sub(top);
      const ax = dir.clone().normalize();
      const p1 = ax.clone().cross(v3(1, 0, 0)).normalize();
      const p2 = ax.clone().cross(p1).normalize();
      const pts: V3[] = [];
      for (let i = 0; i <= 60; i++) {
        const f = 0.2 + (i / 60) * 0.65;
        const a = i * 0.75;
        pts.push(top.clone().addScaledVector(dir, f).addScaledVector(p1, Math.cos(a) * 0.05).addScaledVector(p2, Math.sin(a) * 0.05));
      }
      P.add(pbr(0xd22a1e, 0.35, 0.5), tube(pts, 0.008, 180, 5));
    }
  }
  for (const [y, z] of [[1.32, 0.12], [1.4, -0.42], [0.38, -0.5], [0.44, 1.35], [0.6, -1.62], [0.98, -1.25]]) P.add(cage, rod(v3(-0.5, y, z), v3(0.5, y, z), t * 0.9));
  P.add(cage, rod(v3(-0.5, 0.4, -0.5), v3(0.48, 1.4, -0.42), t * 0.9));
  // Floor pan and the fibreglass nose.
  P.add(ALLOY(), rbox(0.95, 0.02, 2.1, 0.008), T(0, 0.37, 0.0));
  const nose = tint(paint(color, 0.35, 0.1), (c) => paint(c, 0.35, 0.1));
  P.add(nose, body([[0.5, 0.62, 0.42, 0.12, 0.18], [1.0, 0.64, 0.34, 0.12, 0.18], [1.45, 0.6, 0.26, 0.08, 0.12], [1.6, 0.58, 0.18, 0.04, 0.08]], 3, 2.8));
  // Seats with harnesses; steering wheel.
  const seatM = pbr(0x151515, 0.55);
  for (const sx of [-1, 1]) {
    P.add(seatM, rbox(0.42, 0.1, 0.45, 0.04), T(sx * 0.26, 0.48, -0.2));
    P.add(seatM, rbox(0.42, 0.65, 0.1, 0.04), T(sx * 0.26, 0.8, -0.44, 0.22));
    for (const bx of [-1, 1]) P.add(seatM, rbox(0.06, 0.45, 0.25, 0.02), T(sx * 0.26 + bx * 0.21, 0.72, -0.36, 0.22));
    for (const hx of [-0.08, 0.08]) P.add(pbr(0xc81d25, 0.7), rbox(0.05, 0.6, 0.012, 0.004), T(sx * 0.26 + hx, 0.88, -0.37, 0.25));
  }
  P.add(SATIN(), new THREE.TorusGeometry(0.15, 0.016, 8, 24), T(0.26, 0.93, 0.22, -0.55));
  P.add(SATIN(), rod(v3(0.26, 0.93, 0.22), v3(0.2, 0.62, 0.95), 0.02, 8));
  // Engine at the back: crankcase, finned cylinders, fan shroud, air filter and exhaust.
  P.add(ALLOY(), rbox(0.5, 0.3, 0.42, 0.05), T(0, 0.62, -1.2));
  {
    const prof: [number, number][] = [[0.001, 0]];
    for (let i = 0; i < 8; i++) prof.push([0.06, i * 0.02], [0.09, i * 0.02 + 0.005], [0.09, i * 0.02 + 0.01], [0.06, i * 0.02 + 0.015]);
    prof.push([0.06, 0.16], [0.001, 0.16]);
    const cyl = latheY(prof, 16);
    for (const sx of [-1, 1]) for (const z of [-1.08, -1.3]) P.add(pbr(0x2b2c2e, 0.45, 0.6), cyl, T(sx * 0.24, 0.6, z, 0, 0, (-sx * Math.PI) / 2));
  }
  P.add(BLACK(), latheY([[0.001, 0], [0.2, 0], [0.2, 0.18], [0.001, 0.2]], 24), T(0, 0.78, -1.18));
  P.add(pbr(0xc81d25, 0.6), latheZ([[0.001, 0], [0.08, 0.02], [0.1, 0.2], [0.07, 0.24], [0.001, 0.24]], 18), T(0.25, 0.95, -1.1, 0.3, 0.6));
  P.add(CHROME(), tube([v3(-0.2, 0.5, -1.2), v3(-0.25, 0.48, -1.45), v3(-0.18, 0.7, -1.7)], 0.03, 16, 8));
  P.add(pbr(0x5a5650, 0.35, 0.9, 0.5, 0.4, 1.0), latheZ([[0.001, -0.1], [0.06, -0.1], [0.1, 0.25], [0.09, 0.26], [0.001, 0.26]], 18), T(-0.16, 0.76, -1.72, -0.5));
  // Fuel cell, lamps, whip flag.
  P.add(BLACK(), rbox(0.6, 0.3, 0.25, 0.04), T(0, 0.62, -0.72));
  for (const lx of [-0.36, -0.12, 0.12, 0.36]) {
    P.add(BLACK(), latheZ([[0.001, -0.06], [0.065, -0.03], [0.075, 0.03]], 18), T(lx, 1.45, 0.14));
    P.add(HEAD(), latheZ([[0.001, 0.035], [0.068, 0.032]], 18), T(lx, 1.45, 0.14));
  }
  for (const sx of [-1, 1]) P.add(HEAD(), latheZ([[0.001, 0.0], [0.05, 0.0]], 16), T(sx * 0.2, 0.66, 1.61));
  for (const sx of [-1, 1]) {
    const m = new THREE.Mesh(rbox(0.08, 0.08, 0.03, 0.015), TAIL());
    m.position.set(sx * 0.32, 0.66, -1.64);
    m.userData.brake = true;
    b.chassis.add(m);
  }
  P.add(pbr(0x111111, 0.5), rod(v3(-0.4, 0.98, -1.3), v3(-0.42, 2.55, -1.36), 0.006, 4));
  {
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute([-0.42, 2.55, -1.36, -0.42, 2.33, -1.36, -0.42, 2.44, -1.75], 3));
    fg.computeVertexNormals();
    P.add(pbr(0xff6a13, 0.7, 0, 0, 0.1, 0.6, THREE.DoubleSide), fg);
  }
  // Wheels: knobbly tyres on black beadlock rims; the rears are wider. Order: front then rear, -x then +x.
  const rimM = pbr(0x18191b, 0.4, 0.6);
  for (const [z, w, isFront] of [[1.15, 0.28, true], [-1.15, 0.4, false]] as const) {
    for (const sx of [-1, 1]) {
      const spin = wheel(r, w, 0.15, 'beadlock', rimM, undefined, 22, 0.6);
      if (sx > 0) spin.scale.x = -1;
      const h = hub(b.root, v3(sx * (0.83 + (isFront ? 0 : 0.04)), r, z), spin);
      b.wheels.push(h);
      if (isFront) b.frontWheels.push(h);
    }
  }
  // The driver: it's open, so whoever is at the wheel shows.
  {
    const rider = new THREE.Group();
    const R = new Parts();
    figure(
      pose({ pelvis: v3(0, 0.6, -0.25), chest: v3(0, 1.06, -0.38), head: v3(0, 1.28, -0.33), hip: v3(0.11, 0.58, -0.2), knee: v3(0.12, 0.72, 0.3), foot: v3(0.1, 0.44, 0.75), shoulder: v3(0.19, 1.02, -0.37), elbow: v3(0.22, 0.82, -0.1), hand: v3(0.14, 0.95, 0.2) }),
      { top: pbr(0x8a3b2a, 0.8), legs: pbr(0x6a6152, 0.85), shoes: pbr(0x3a2a1a, 0.6), head: 'cap', helmet: pbr(0x23364f, 0.7) },
      R,
    );
    R.emit(rider);
    rider.position.x = 0.26;
    b.chassis.add(rider);
    b.rider = rider;
  }
  P.emit(b.chassis);
  tagPaint(b.chassis, cage, nose);
  b.wheelRadius = r;
  return b;
}

// ------------------------------------------------------------------ cable car

/** Forwards everything added to another Parts with a transform applied (posing whole figures). */
class XParts extends Parts {
  constructor(private readonly base: THREE.Matrix4, private readonly target: Parts) {
    super();
  }
  override add(m: THREE.Material, g: THREE.BufferGeometry, mtx?: THREE.Matrix4): this {
    this.target.add(m, g, mtx ? this.base.clone().multiply(mtx) : this.base);
    return this;
  }
}

/** Varnished timber: grain along one axis. */
function woodMat(color: number, along: 'x' | 'y' | 'z' = 'z'): THREE.MeshStandardMaterial {
  return cached(`wood|${color}|${along}`, () => {
    // The grain direction is a uniform scale: one program for every direction.
    const sc = new THREE.Vector3(along === 'x' ? 2 : 40, along === 'y' ? 2 : 40, along === 'z' ? 2 : 40);
    return surface(new THREE.MeshStandardMaterial({ color, roughness: 0.42 }), 'wood', `{ vec3 q = vOP * uWoodScale; float g = sh_f(q); float ring = sin(g * 18.0) * 0.5 + 0.5; diffuseColor.rgb *= 0.72 + 0.22 * ring + 0.15 * sh_n(q * 3.0); sRough += (1.0 - ring) * 0.15; }`, { uWoodScale: { value: sc } }, 'uniform vec3 uWoodScale;\n');
  });
}

/** The cable car's crew and riders are drawn by the detailed people rig (renderer: seatedPeople.ts). */
let hdRiders = false;
export function setHdRiders(on: boolean): void {
  hdRiders = on;
}

function buildCableCar(color: number): Built {
  const b = shell();
  const P = new Parts();
  const cream = pbr(0xefe3c4, 0.45, 0, 0.35, 0.6, 1.4);
  const brass = pbr(0xb8924f, 0.28, 1);
  const wood = woodMat(0x7a4a26, 'z');
  const woodY = woodMat(0x6e4122, 'y');
  // Lower body in the line's colour with gold lining, the car number and the line's name.
  const name = letters('CITY CABLE RAILWAY', '#d8b25a', 1024, 96, 'bold 70px Georgia, "Times New Roman", serif');
  const st = sideText(name, [-1.75, 1.75, 0.82, 1.06], 0.5);
  const lowerM = cached('ccLower|' + color, () =>
    surface(new THREE.MeshPhysicalMaterial({ color, roughness: 0.38, clearcoat: 0.8, clearcoatRoughness: 0.2 }), 'ccLower', `{
      if (abs(vON.x) > 0.5) {
        float aa = fwidth(vOP.y) * 1.2 + 0.001;
        float hl = (1.0 - smoothstep(0.006 - aa, 0.006 + aa, abs(vOP.y - 0.72))) + (1.0 - smoothstep(0.006 - aa, 0.006 + aa, abs(vOP.y - 1.12)));
        float pz = abs(fract((vOP.z + 4.0) / 0.95) - 0.5);
        float vl = (1.0 - smoothstep(0.004, 0.009, abs(pz - 0.46))) * step(0.72, vOP.y) * step(vOP.y, 1.12) * step(2.0, abs(vOP.z));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.85, 0.66, 0.3), clamp(hl + vl, 0.0, 1.0));
        ${st.code}
      }
      ${GRIME(0.5, 0.6, 0.85, 3)}
    }`, st.u, st.decl),
  );
  P.add(lowerM, body([[-4.1, 0.9, 0.95, 0.3, 0.3, 5], [-3.95, 0.9, 1.2, 0.3, 0.3, 7], [-2, 0.9, 1.22, 0.3, 0.3, 7], [2, 0.9, 1.22, 0.3, 0.3, 7], [3.95, 0.9, 1.2, 0.3, 0.3, 7], [4.1, 0.9, 0.95, 0.3, 0.3, 5]], 4, 6, 32));
  P.add(cream, body([[-4.05, 1.21, 1.0, 0.025, 0.025, 6], [-3.9, 1.21, 1.26, 0.025, 0.025, 8], [3.9, 1.21, 1.26, 0.025, 0.025, 8], [4.05, 1.21, 1.0, 0.025, 0.025, 6]], 3, 8, 32));
  // Undercarriage: trucks, a dark sill and the running boards.
  const iron = pbr(0x25262a, 0.6, 0.6, 0.5, 0.1, 0.6);
  for (const z of [-2.5, 2.5]) P.add(iron, rbox(1.7, 0.28, 1.3, 0.04), T(0, 0.48, z));
  P.add(iron, rbox(2.2, 0.1, 7.6, 0.03), T(0, 0.58, 0));
  for (const sx of [-1, 1])
    for (const zs of [-1, 1]) {
      P.add(woodY, rbox(0.32, 0.05, 1.9, 0.01), T(sx * 1.4, 0.72, zs * 2.95));
      for (const z of [2.2, 3.7]) P.add(iron, rod(v3(sx * 1.15, 0.65, zs * z), v3(sx * 1.4, 0.7, zs * z), 0.025, 6));
    }
  // Cabin: wood panels, cream posts, glazing, letter board, end bulkheads with doors.
  for (const sx of [-1, 1]) {
    P.add(wood, rbox(0.06, 0.32, 3.9, 0.01), T(sx * 1.2, 1.38, 0));
    for (let k = 0; k <= 5; k++) P.add(cream, rbox(0.09, 0.95, 0.1, 0.015), T(sx * 1.2, 2.0, -1.95 + k * 0.78));
    P.add(GLASS_D(), rbox(0.02, 0.85, 3.85, 0.005), T(sx * 1.17, 1.98, 0));
    P.add(cream, rbox(0.08, 0.06, 3.95, 0.01), T(sx * 1.2, 1.55, 0));
    P.add(pbr(0x8d6b2f, 0.4, 0.2), rbox(0.08, 0.1, 3.95, 0.01), T(sx * 1.2, 2.47, 0));
  }
  const board = letters('MARKET  ·  HARBOR  ·  HILL', '#5a1410', 1024, 96, 'bold 64px Georgia, "Times New Roman", serif');
  const bst = sideText(board, [-1.9, 1.9, 2.53, 2.71], 0.5);
  const boardM = cached('ccBoard', () => surface(new THREE.MeshStandardMaterial({ color: 0xefe3c4, roughness: 0.5 }), 'ccBoard', `{ ${bst.code} }`, bst.u, bst.decl));
  for (const sx of [-1, 1]) P.add(boardM, rbox(0.06, 0.2, 3.95, 0.01), T(sx * 1.21, 2.62, 0));
  for (const zs of [-1, 1]) {
    P.add(wood, rbox(2.38, 1.5, 0.06, 0.01), T(0, 1.95, zs * 1.97));
    P.add(GLASS_D(), rbox(0.7, 0.8, 0.07, 0.005), T(0, 2.05, zs * 1.97));
    P.add(cream, rbox(0.8, 1.1, 0.04, 0.01), T(0, 1.85, zs * 2.0));
  }
  // Interior: longitudinal benches inside the cabin, a dark floor.
  for (const sx of [-1, 1]) P.add(wood, rbox(0.45, 0.06, 3.7, 0.01), T(sx * 0.9, 1.65, 0));
  P.add(woodY, rbox(2.3, 0.04, 8.0, 0.01), T(0, 1.22, 0));
  // Open ends: raised outward-facing benches on risers, backrests, brass grab poles.
  const riser = paint(color, 0.4, 0.05);
  for (const zs of [-1, 1])
    for (const sx of [-1, 1]) {
      P.add(riser, rbox(0.44, 0.32, 1.85, 0.02), T(sx * 1.0, 1.37, zs * 2.98));
      P.add(wood, rbox(0.46, 0.05, 1.85, 0.01), T(sx * 1.02, 1.55, zs * 2.98));
      P.add(woodY, rbox(0.05, 0.55, 1.85, 0.01), T(sx * 0.77, 1.85, zs * 2.98));
      for (const z of [2.1, 2.98, 3.88]) P.add(brass, rod(v3(sx * 1.22, 1.55, zs * z), v3(sx * 1.22, 2.72, zs * z), 0.022, 10));
      P.add(brass, rod(v3(sx * 1.22, 2.45, zs * 2.05), v3(sx * 1.22, 2.45, zs * 3.95), 0.015, 8));
    }
  // Roof: a low arch with cream eaves, the clerestory over the cabin, and destination boards.
  const roofM = pbr(0x3a3936, 0.78, 0, 0.4, 2.7, 3.2);
  P.add(roofM, body([[-4.18, 2.79, 1.0, 0.1, 0.03, 3], [-4.02, 2.8, 1.33, 0.18, 0.03, 3], [4.02, 2.8, 1.33, 0.18, 0.03, 3], [4.18, 2.79, 1.0, 0.1, 0.03, 3]], 3, 3, 40));
  P.add(cream, body([[-4.15, 2.78, 1.0, 0.035, 0.035, 6], [-4.0, 2.78, 1.345, 0.035, 0.035, 8], [4.0, 2.78, 1.345, 0.035, 0.035, 8], [4.15, 2.78, 1.0, 0.035, 0.035, 6]], 3, 8, 32));
  P.add(cream, rbox(1.1, 0.2, 3.7, 0.03), T(0, 3.03, 0));
  P.add(pbr(0x1a1e22, 0.15, 0.4), rbox(1.12, 0.09, 3.5, 0.01), T(0, 3.04, 0));
  P.add(roofM, rbox(1.26, 0.05, 3.9, 0.02), T(0, 3.15, 0));
  for (const zs of [-1, 1]) {
    // Headlamp under the roof end, a bell up front, and the grip and brake levers.
    P.add(CHROME(), latheZ([[0.001, -0.14], [0.12, -0.1], [0.16, 0.0], [0.17, 0.03]], 24), T(0, 2.52, zs * 4.12, 0, zs > 0 ? 0 : Math.PI));
    P.add(HEAD(), latheZ([[0.001, 0.05], [0.155, 0.03]], 24), T(0, 2.52, zs * 4.12, 0, zs > 0 ? 0 : Math.PI));
    P.add(brass, latheY([[0.001, 0.0], [0.11, 0.0], [0.1, 0.03], [0.07, 0.12], [0.05, 0.18], [0.001, 0.2]], 18), T(0.45, 2.55, zs * 3.7));
    P.add(STEEL(), rod(v3(0, 1.22, zs * 3.05), v3(0, 1.85, zs * 3.35), 0.03, 8));
    P.add(woodY, rod(v3(0, 1.85, zs * 3.35), v3(0, 2.0, zs * 3.42), 0.035, 10));
    for (const lx of [-0.35, 0.35]) P.add(STEEL(), rod(v3(lx, 1.22, zs * 3.3), v3(lx, 1.6, zs * 3.45), 0.02, 6));
    P.add(glow(0xff6020), new THREE.SphereGeometry(0.05, 8, 6), T(0.9, 1.0, zs * 4.08));
    P.add(glow(0xff6020), new THREE.SphereGeometry(0.05, 8, 6), T(-0.9, 1.0, zs * 4.08));
  }
  // Destination boards (textured, so separate meshes).
  const dest = letters('HARBOR & HILL', '#f4ecd4', 512, 96, 'bold 58px Arial, Helvetica, sans-serif');
  const destM = cached('ccDest', () => new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.5, emissive: 0xffffff, emissiveMap: dest, emissiveIntensity: 0.35, map: dest }));
  for (const zs of [-1, 1]) {
    const back = new THREE.Mesh(rbox(1.1, 0.24, 0.05, 0.01), pbr(0x101010, 0.5));
    back.position.set(0, 3.0, zs * 3.92);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.19), destM);
    sign.position.set(0, 3.0, zs * 3.95);
    sign.rotation.y = zs > 0 ? 0 : Math.PI;
    b.chassis.add(back, sign);
  }
  // People: a gripman at the front lever and riders on the outside benches (baked figures only when
  // the detailed people rig isn't drawing them: seatedPeople.ts).
  if (!hdRiders) {
  const outfits: Outfit[] = [
    { top: pbr(0x1f3a5f, 0.8), legs: pbr(0x23262b, 0.8), shoes: pbr(0x111111, 0.5), head: 'cap', helmet: pbr(0x1f3a5f, 0.7) },
    { top: pbr(0xc9a227, 0.8), legs: pbr(0x3b4a62, 0.8), shoes: pbr(0xe8e2d8, 0.6), head: 'hair' },
    { top: pbr(0x8e3b46, 0.8), legs: pbr(0x2c2c2c, 0.8), shoes: pbr(0x2a1a10, 0.6), head: 'hair' },
    { top: pbr(0x3f7d5c, 0.8), legs: pbr(0x8a7a62, 0.8), shoes: pbr(0x1a1a1a, 0.6), head: 'cap', helmet: pbr(0xb03a2e, 0.7) },
    { top: pbr(0xe6e1d6, 0.8), legs: pbr(0x2b3a55, 0.8), shoes: pbr(0x5a3a22, 0.6), head: 'hair' },
  ];
  figure(
    pose({ pelvis: v3(0, 2.15, 3.12), chest: v3(0, 2.65, 3.16), head: v3(0, 2.88, 3.2), hip: v3(0.11, 2.12, 3.12), knee: v3(0.12, 1.68, 3.2), foot: v3(0.13, 1.24, 3.1), shoulder: v3(0.2, 2.6, 3.15), elbow: v3(0.25, 2.35, 3.3), hand: v3(0.06, 2.0, 3.4) }),
    outfits[0],
    P,
  );
  const seatsAt: [number, number, number][] = [[-1, 2.6, 1], [1, 3.4, 2], [1, 2.3, 3], [-1, -2.7, 4], [1, -3.3, 1], [-1, -3.5, 2]];
  for (const [sx, z, oi] of seatsAt) {
    const m = new THREE.Matrix4().compose(v3(sx * 1.22, 0, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, sx * (Math.PI / 2), 0)), v3(1, 1, 1));
    figure(
      pose({ pelvis: v3(0, 1.66, -0.15), chest: v3(0, 2.12, -0.22), head: v3(0, 2.34, -0.18), hip: v3(0.1, 1.64, -0.1), knee: v3(0.11, 1.63, 0.3), foot: v3(0.1, 1.15, 0.36), shoulder: v3(0.19, 2.06, -0.2), elbow: v3(0.24, 1.86, -0.04), hand: v3(0.17, 1.72, 0.18) }),
      outfits[oi % outfits.length],
      new XParts(m, P),
    );
  }
  }
  // Wheels: flanged steel, mostly hidden in the trucks. Order: front then rear, -x then +x.
  for (const z of [2.5, -2.5])
    for (const sx of [-1, 1]) {
      const spin = new THREE.Group();
      const W = new Parts();
      W.add(STEEL(), latheX([[0.001, -0.06], [0.3, -0.06], [0.32, -0.04], [0.32, 0.04], [0.36, 0.05], [0.36, 0.065], [0.001, 0.065]], 24));
      W.emit(spin);
      b.wheels.push(hub(b.root, v3(sx * 0.72, 0.32, z), spin));
    }
  P.emit(b.chassis);
  tagPaint(b.chassis, lowerM, riser);
  b.wheelRadius = 0.32;
  return b;
}

// ------------------------------------------------------------------ tank

/** Three-tone woodland camouflage (object space), with dust low down and chipped edges. */
function camo(base: number): THREE.MeshStandardMaterial {
  return cached('camo|' + base, () => {
    const m = new THREE.MeshStandardMaterial({ color: base, roughness: 0.72, metalness: 0.15 });
    return surface(m, 'camo', `{
      vec3 g = diffuseColor.rgb;
      vec3 brown = vec3(0.21, 0.15, 0.09);
      vec3 black = vec3(0.035, 0.038, 0.035);
      vec3 q = vOP * 0.6 + vec3(3.1, 0.0, 7.7);
      float n1 = sh_f(q + vec3(0.0, sh_n(q * 2.0) * 0.6, 0.0));
      float n2 = sh_f(q * 1.1 + 19.3);
      float aa = 0.025;
      vec3 c = mix(g, brown, smoothstep(0.55 - aa, 0.55 + aa, n1));
      c = mix(c, black, smoothstep(0.6 - aa, 0.6 + aa, n2));
      float dust = smoothstep(1.2, 0.2, vOP.y) * (0.5 + 0.5 * sh_f(vOP * 3.0));
      c = mix(c, vec3(0.42, 0.37, 0.29), dust * 0.55);
      float fine = sh_f(vOP * 22.0);
      c *= 0.86 + 0.22 * fine;
      diffuseColor.rgb = c;
      sRough += dust * 0.15 - fine * 0.05;
    }`);
  });
}

/** Belt loop around circles (z, y, r) in the side plane: convex hull, resampled evenly. */
function beltPath(circles: [number, number, number][], n: number): { z: Float32Array; y: Float32Array; len: number } {
  const pts: [number, number][] = [];
  for (const [cz, cy, r] of circles) for (let i = 0; i < 64; i++) pts.push([cz + Math.cos((i / 64) * Math.PI * 2) * r, cy + Math.sin((i / 64) * Math.PI * 2) * r]);
  // Monotone chain hull (counter-clockwise in z/y).
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: [number, number][] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  const hull = lower.slice(0, -1).concat(upper.slice(0, -1));
  const cum = [0];
  for (let i = 1; i <= hull.length; i++) {
    const a = hull[i - 1], b = hull[i % hull.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const len = cum[cum.length - 1];
  const z = new Float32Array(n), y = new Float32Array(n);
  let k = 0;
  for (let i = 0; i < n; i++) {
    const s = (i / n) * len;
    while (cum[k + 1] < s) k++;
    const a = hull[k], b = hull[(k + 1) % hull.length];
    const t = (s - cum[k]) / Math.max(1e-6, cum[k + 1] - cum[k]);
    z[i] = a[0] + (b[0] - a[0]) * t;
    y[i] = a[1] + (b[1] - a[1]) * t;
  }
  return { z, y, len };
}

interface TrackData {
  z: Float32Array;
  y: Float32Array;
  len: number;
  count: number;
  x: number;
}

/** Track links that creep round the belt as the tank moves (driven by the wheel-spin marker). */
function animateTrack(links: THREE.InstancedMesh, marker: THREE.Object3D, d: TrackData): void {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const N = d.z.length;
  let last = NaN;
  const update = () => {
    const dist = marker.rotation.x * 0.35;
    if (dist === last) return;
    last = dist;
    const pitch = d.len / d.count;
    for (let i = 0; i < d.count; i++) {
      let s = (i * pitch - dist) % d.len;
      if (s < 0) s += d.len;
      const f = (s / d.len) * N;
      const i0 = Math.floor(f) % N, i1 = (i0 + 1) % N;
      const t = f - Math.floor(f);
      const z = d.z[i0] + (d.z[i1] - d.z[i0]) * t;
      const y = d.y[i0] + (d.y[i1] - d.y[i0]) * t;
      const i2 = (i0 + 2) % N;
      const dz = d.z[i2] - d.z[i0], dy = d.y[i2] - d.y[i0];
      e.set(-Math.atan2(dy, dz), 0, 0);
      q.setFromEuler(e);
      m.compose(p.set(d.x, y, z), q, one);
      links.setMatrixAt(i, m);
    }
    links.instanceMatrix.needsUpdate = true;
  };
  update();
  links.onBeforeRender = update;
}

function buildTank(color: number): Built {
  const b = shell();
  const P = new Parts();
  const cm = camo(color);
  const dark = pbr(0x2b2d26, 0.7, 0.4, 0.6, 0.2, 1.2);
  // Lower hull between the tracks, upper hull over them (sponsons), long low glacis.
  P.add(cm, sideExtrude([[-3.45, 0.45], [3.25, 0.45], [3.68, 0.92], [3.68, 1.02], [-3.6, 1.02], [-3.6, 0.7]], 2.1, 0.04));
  P.add(cm, sideExtrude([[-3.65, 1.0], [3.66, 1.0], [2.1, 1.42], [-3.62, 1.42]], 3.36, 0.03));
  // Side skirts: segmented armour panels, the front ones thicker.
  for (const sx of [-1, 1]) {
    for (let k = 0; k < 6; k++) {
      const z0 = -3.25 + k * 1.0, z1 = z0 + 0.98;
      P.add(cm, rbox(0.06, 0.5, z1 - z0, 0.02), T(sx * 1.71, 0.8, (z0 + z1) / 2));
    }
    P.add(cm, sideExtrude([[2.75, 0.5], [3.55, 0.6], [3.6, 1.06], [2.75, 1.06]], 0.14, 0.02).translate(sx * 1.74, 0, 0));
    P.add(RUBBER(), rbox(0.02, 0.08, 6.0, 0.005), T(sx * 1.71, 0.52, -0.25));
    // Tow cable along the sponson edge, storage bins at the back.
    P.add(STEEL(), tube([v3(sx * 1.55, 1.45, -3.0), v3(sx * 1.6, 1.46, -1.0), v3(sx * 1.6, 1.46, 1.0), v3(sx * 1.45, 1.42, 1.9)], 0.025, 30, 6));
    P.add(cm, rbox(0.5, 0.35, 1.2, 0.04), T(sx * 1.35, 1.6, -2.6));
    P.add(dark, rbox(0.12, 0.08, 0.3, 0.02), T(sx * 1.2, 0.85, 3.62)); // tow hook
    // Headlights with brush guards, tail lights.
    P.add(dark, rbox(0.22, 0.16, 0.18, 0.03), T(sx * 1.3, 1.18, 2.9));
    P.add(HEAD(), rbox(0.16, 0.1, 0.02, 0.01), T(sx * 1.3, 1.18, 3.0));
    P.add(STEEL(), bentTube([v3(sx * 1.17, 1.06, 2.82), v3(sx * 1.15, 1.32, 3.08), v3(sx * 1.45, 1.32, 3.08), v3(sx * 1.43, 1.06, 2.82)], 0.012, 0.04));
    const tl = new THREE.Mesh(rbox(0.14, 0.08, 0.03, 0.01), TAIL());
    tl.position.set(sx * 1.3, 1.3, -3.66);
    tl.userData.brake = true;
    b.chassis.add(tl);
  }
  // Engine deck grilles and the exhaust louvres at the back.
  for (let i = 0; i < 14; i++) P.add(pbr(0x1b1c18, 0.7, 0.4), rbox(1.8, 0.03, 0.05, 0.01), T(0, 1.43, -3.3 + i * 0.11));
  for (const sx of [-1, 1]) P.add(dark, rbox(0.85, 0.06, 1.6, 0.02), T(sx * 0.55, 1.44, -1.2));
  for (let i = 0; i < 6; i++) P.add(pbr(0x111210, 0.8, 0.3), rbox(2.4, 0.04, 0.03, 0.01), T(0, 1.05 + i * 0.06, -3.63));
  // Driver's hatch with periscopes.
  P.add(dark, latheY([[0.001, 0], [0.34, 0], [0.34, 0.05], [0.3, 0.07], [0.001, 0.08]], 20), T(-0.4, 1.36, 2.35, 0.27));
  for (const px of [-0.6, -0.4, -0.2]) P.add(pbr(0x1a2a2a, 0.12, 0.6), rbox(0.14, 0.06, 0.05, 0.01), T(px, 1.5, 2.58, 0.27));
  // Running gear on each side: road wheels, idler, sprocket, return rollers, and the moving track.
  const rw = new THREE.Group();
  {
    const W = new Parts();
    const rim = pbr(0x3a3d31, 0.65, 0.4, 0.6, -0.4, 0.4);
    for (const dx of [-0.17, 0.17]) {
      W.add(RUBBER(), latheX([[0.3, dx - 0.12], [0.36, dx - 0.11], [0.36, dx + 0.11], [0.3, dx + 0.12]], 28));
      W.add(rim, latheX([[0.05, dx - 0.1], [0.3, dx - 0.11], [0.3, dx + 0.11], [0.12, dx + 0.06], [0.08, dx + 0.1]], 28));
    }
    W.add(dark, latheX([[0.001, 0.26], [0.09, 0.26], [0.09, 0.3], [0.001, 0.3]], 12));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      W.add(STEEL(), new THREE.CylinderGeometry(0.012, 0.012, 0.03, 6).rotateZ(Math.PI / 2), T(0.29, Math.cos(a) * 0.065, Math.sin(a) * 0.065));
    }
    W.emit(rw);
  }
  const sprocket = new THREE.Group();
  {
    const W = new Parts();
    const prof: [number, number][] = [];
    for (const dx of [-0.16, 0.16]) prof.push([0.06, dx - 0.04]);
    W.add(dark, latheX([[0.06, -0.2], [0.26, -0.2], [0.26, 0.2], [0.06, 0.2]], 24));
    for (const dx of [-0.16, 0.16])
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        W.add(dark, rbox(0.06, 0.1, 0.1, 0.015), T(dx, Math.cos(a) * 0.3, Math.sin(a) * 0.3, a));
      }
    W.add(dark, latheX([[0.001, 0.2], [0.12, 0.2], [0.1, 0.28], [0.001, 0.28]], 16));
    W.emit(sprocket);
  }
  const idler = new THREE.Group();
  {
    const W = new Parts();
    for (const dx of [-0.17, 0.17]) W.add(pbr(0x3a3d31, 0.6, 0.4, 0.5, -0.4, 0.4), latheX([[0.05, dx - 0.11], [0.29, dx - 0.12], [0.3, dx + 0.12], [0.08, dx + 0.1]], 24));
    W.emit(idler);
  }
  const roadZ = [2.15, 1.3, 0.45, -0.4, -1.25, -2.1];
  const linkGeo = (() => {
    const parts: THREE.BufferGeometry[] = [];
    const add = (g: THREE.BufferGeometry, m: THREE.Matrix4) => {
      const c = g.index ? g.toNonIndexed() : g.clone();
      for (const k of Object.keys(c.attributes)) if (k !== 'position' && k !== 'normal') c.deleteAttribute(k);
      c.applyMatrix4(m);
      parts.push(c);
    };
    add(new THREE.BoxGeometry(0.62, 0.05, 0.14), T(0, 0, 0));
    add(new THREE.BoxGeometry(0.6, 0.035, 0.035), T(0, -0.035, 0.0));
    for (const dx of [-0.05, 0.05]) add(new THREE.BoxGeometry(0.035, 0.09, 0.07), T(dx, 0.06, 0));
    for (const dx of [-0.21, 0.21]) add(new THREE.BoxGeometry(0.18, 0.025, 0.1), T(dx, 0.035, 0));
    return mergeGeometries(parts, false)!;
  })();
  const linkMat = pbr(0x2e2b26, 0.62, 0.7, 0.7, -0.2, 0.6);
  // Spare links hung on the glacis (bolted in two rows) and a bar across them.
  for (const sx of [-1, 1]) for (const k of [0, 1, 2]) {
    const z = 2.55 + k * 0.17;
    P.add(linkMat, linkGeo, T(sx * 0.55, 1.42 - (z - 2.1) * 0.256 + 0.04, z, 0.25));
  }
  P.add(dark, rbox(1.9, 0.04, 0.05, 0.01), T(0, 1.42 - (2.72 - 2.1) * 0.256 + 0.1, 2.72, 0.25));
  const loop = beltPath([[3.0, 0.62, 0.34], [roadZ[0], 0.44, 0.4], [roadZ[5], 0.44, 0.4], [-2.95, 0.62, 0.37], [0.0, 0.9, 0.06]], 600);
  const count = Math.round(loop.len / 0.155);
  for (const sx of [-1, 1]) {
    const run = new THREE.Group();
    run.name = 'run' + sx;
    const xw = sx * 1.4;
    for (const z of roadZ) {
      const w = rw.clone();
      w.position.set(xw, 0.44, z);
      if (sx < 0) w.scale.x = -1;
      run.add(w);
    }
    const s = sprocket.clone();
    s.position.set(xw, 0.62, -2.95);
    if (sx < 0) s.scale.x = -1;
    const i = idler.clone();
    i.position.set(xw, 0.62, 3.0);
    const marker = spinMarker();
    marker.name = 'mk' + sx;
    run.add(s, i, marker);
    b.chassis.add(run);
    b.wheels.push(run);
    const links = new THREE.InstancedMesh(linkGeo, linkMat, count);
    links.name = 'track' + sx;
    links.castShadow = true;
    links.receiveShadow = true;
    links.frustumCulled = false;
    (b.tracks ??= new Map()).set(links.name, { z: loop.z, y: loop.y, len: loop.len, count, x: xw });
    b.chassis.add(links);
    for (const z of [1.7, -0.0, -1.7]) P.add(dark, latheX([[0.001, -0.18], [0.09, -0.18], [0.09, 0.18], [0.001, 0.18]], 14), T(xw, 0.92, z));
  }
  // Turret: sloped composite armour with wedge cheeks, bustle, sights, hatches, MG, smoke launchers.
  const tur = new THREE.Group();
  tur.position.set(0, 1.42, -0.15);
  b.chassis.add(tur);
  b.turret = tur;
  const TP = new Parts();
  const outline: [number, number][] = [[0.42, 1.15], [0.42, 1.95], [1.55, 0.8], [1.68, 0.3], [1.62, -1.3], [1.35, -2.35], [-1.35, -2.35], [-1.62, -1.3], [-1.68, 0.3], [-1.55, 0.8], [-0.42, 1.95], [-0.42, 1.15]];
  TP.add(cm, prism(outline, 0.0, outline.map(([x, z]) => [x * 0.9, z * 0.94 - 0.06] as [number, number]), 0.82));
  // Add-on armour tiles on the wedge cheeks (bolted, a hand's gap between them), and a lip round the base.
  for (const sx of [-1, 1]) {
    const ax = 0.42, az = 1.95, bx = 1.55, bz = 0.8;
    const len = Math.hypot(bx - ax, bz - az);
    const nx = (az - bz) / len, nz = (bx - ax) / len;
    // (the tile's long side along the face: local x -> (cos ry, 0, -sin ry))
    const ry = Math.atan2(-(bz - az) / len, (sx * (bx - ax)) / len);
    for (const t of [0.18, 0.5, 0.82]) {
      const x = sx * (ax + (bx - ax) * t + nx * 0.05);
      const z = az + (bz - az) * t + nz * 0.05;
      TP.add(cm, rbox(len * 0.3, 0.58, 0.07, 0.025), T(x, 0.38, z, 0, ry));
      for (const dy of [-0.2, 0.2]) TP.add(dark, latheY([[0.001, 0], [0.022, 0], [0.018, 0.02], [0.001, 0.022]], 6), T(x + sx * nx * 0.04, 0.38 + dy, z + nz * 0.04, 0, 0, sx * -Math.PI / 2));
    }
    // Stowage baskets along the turret sides: two rails on uprights, a box, a rolled net.
    const xb = sx * 1.8;
    for (const y of [0.22, 0.58]) TP.add(dark, bentTube([v3(sx * 1.66, y, 0.15), v3(xb, y, 0.05), v3(xb, y, -1.75), v3(sx * 1.5, y, -2.0)], 0.018, 0.08, 6));
    for (const z of [0.0, -0.9, -1.75]) TP.add(dark, rod(v3(xb, 0.1, z), v3(xb, 0.6, z), 0.016, 6));
    TP.add(pbr(0x3e4a2c, 0.55, 0.2), rbox(0.14, 0.32, 0.6, 0.03), T(sx * 1.72, 0.32, -0.45));
    TP.add(pbr(0x5a5640, 0.85), latheZ([[0.001, 0], [0.12, 0], [0.13, 0.08], [0.13, 0.62], [0.12, 0.7], [0.001, 0.7]], 12), T(sx * 1.7, 0.36, -1.65));
  }
  TP.add(dark, latheY([[1.2, 0], [1.24, 0.02], [1.24, 0.08], [1.18, 0.1]], 40), T(0, -0.04, 0));
  TP.add(dark, latheY([[1.15, -0.06], [1.15, 0.02], [0.001, 0.02]], 32));
  // The gun on its trunnions (a group of its own: it elevates with your aim and recoils when it fires).
  // Fixed gun shield in the turret face; the mantlet, coaxial MG port and barrel move.
  TP.add(cm, prism([[-0.5, 1.05], [0.5, 1.05], [0.46, 1.2], [-0.46, 1.2]], 0.12, [[-0.44, 1.05], [0.44, 1.05], [0.4, 1.17], [-0.4, 1.17]], 0.78));
  const gun = new THREE.Group();
  gun.name = 'gun';
  gun.position.set(0, 0.45, 1.3);
  gun.userData.muzzle = 5.02;
  tur.add(gun);
  const GP = new Parts();
  GP.add(cm, body([[-0.08, 0, 0.36, 0.3, 0.28, 3.2], [0.05, 0, 0.4, 0.33, 0.31, 3.2], [0.22, 0, 0.36, 0.29, 0.27, 3.0], [0.3, 0, 0.22, 0.2, 0.19, 2.6]], 3, 3, 28));
  for (const [x, y] of [[-0.3, 0.2], [0.3, 0.2], [-0.3, -0.2], [0.3, -0.2], [0, 0.27]]) GP.add(dark, latheZ([[0.001, 0], [0.028, 0], [0.024, 0.03], [0.001, 0.035]], 8), T(x, y, 0.26));
  GP.add(pbr(0x050505, 0.8), latheZ([[0.04, 0], [0.04, 0.05]], 10), T(0.24, -0.08, 0.27));
  // Barrel: thermal sleeve with clamp bands, the fume extractor's swell, muzzle brake with side ports.
  const prof: [number, number][] = [[0.001, 0], [0.17, 0], [0.17, 0.3], [0.125, 0.36], [0.12, 1.2], [0.13, 1.22], [0.13, 1.28], [0.12, 1.3], [0.118, 1.85], [0.14, 1.9], [0.165, 1.98], [0.17, 2.55], [0.15, 2.66], [0.125, 2.72], [0.11, 3.4], [0.118, 3.42], [0.118, 3.47], [0.108, 3.49], [0.1, 4.3], [0.001, 4.3]];
  GP.add(cm, latheZ(prof, 28), T(0, 0, 0.3));
  for (const z of [0.9, 2.25, 3.9]) GP.add(dark, latheZ([[0.128, 0], [0.128, 0.05]], 24), T(0, 0, 0.3 + z));
  GP.add(dark, latheZ([[0.001, 0], [0.13, 0], [0.15, 0.04], [0.15, 0.38], [0.13, 0.42], [0.001, 0.42]], 20), T(0, 0, 4.6));
  for (const sx of [-1, 1]) for (const z of [4.72, 4.88]) GP.add(pbr(0x050505, 0.8), rbox(0.02, 0.12, 0.1, 0.005), T(sx * 0.15, 0, z));
  GP.add(dark, rbox(0.08, 0.06, 0.12, 0.01), T(0, 0.15, 4.4));
  GP.emit(gun);
  // Gunner's sight (front right) and commander's panoramic sight (left).
  TP.add(cm, rbox(0.45, 0.4, 0.6, 0.05), T(-0.95, 0.98, 0.85));
  TP.add(pbr(0x0b1418, 0.12, 0.6), rbox(0.32, 0.2, 0.02, 0.01), T(-0.95, 1.02, 1.16));
  TP.add(cm, latheY([[0.001, 0], [0.16, 0], [0.16, 0.3], [0.001, 0.3]], 16), T(0.7, 0.8, -0.25));
  TP.add(dark, rbox(0.32, 0.25, 0.32, 0.05), T(0.7, 1.22, -0.25));
  TP.add(pbr(0x0b1418, 0.12, 0.6), rbox(0.22, 0.12, 0.02, 0.01), T(0.7, 1.24, -0.08));
  // Commander's cupola with periscopes, loader's hatch with a machine gun.
  TP.add(cm, latheY([[0.001, 0], [0.45, 0], [0.45, 0.18], [0.4, 0.22], [0.001, 0.22]], 24), T(-0.65, 0.8, -0.7));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    TP.add(pbr(0x0f1a1c, 0.15, 0.5), rbox(0.12, 0.08, 0.04, 0.01), T(-0.65 + Math.sin(a) * 0.43, 0.92, -0.7 + Math.cos(a) * 0.43, 0, a));
  }
  TP.add(dark, latheY([[0.001, 0], [0.36, 0], [0.34, 0.06], [0.001, 0.08]], 20), T(-0.65, 1.02, -0.7));
  TP.add(dark, latheY([[0.001, 0], [0.34, 0], [0.32, 0.06], [0.001, 0.07]], 20), T(0.6, 0.81, -1.05));
  TP.add(dark, rod(v3(0.6, 0.85, -0.75), v3(0.6, 1.15, -0.72), 0.03, 8));
  TP.add(pbr(0x1c1d1b, 0.5, 0.6), rbox(0.1, 0.12, 0.45, 0.02), T(0.6, 1.2, -0.6));
  TP.add(pbr(0x1c1d1b, 0.5, 0.6), rod(v3(0.6, 1.21, -0.38), v3(0.6, 1.21, 0.4), 0.014, 8));
  TP.add(cm, rbox(0.14, 0.12, 0.2, 0.02), T(0.48, 1.16, -0.62));
  // Smoke grenade dischargers.
  for (const sx of [-1, 1])
    for (let i = 0; i < 4; i++) {
      const a = v3(sx * 1.45, 0.6 + i * 0.0, 0.55 - i * 0.16);
      TP.add(dark, latheY([[0.001, 0], [0.05, 0], [0.05, 0.26], [0.04, 0.27], [0.001, 0.27]], 10), T(a.x, a.y, a.z, 0, 0, -sx * 0.55));
    }
  // Bustle rack with a tarp roll, boxes and jerry cans; antennas; wind sensor.
  const rack = pbr(0x3b3f2e, 0.6, 0.5, 0.5, 0, 1);
  for (const y of [0.25, 0.65]) TP.add(rack, bentTube([v3(1.3, y, -2.3), v3(1.3, y, -2.85), v3(-1.3, y, -2.85), v3(-1.3, y, -2.3)], 0.022, 0.06));
  for (const x of [-1.3, -0.65, 0, 0.65, 1.3]) TP.add(rack, rod(v3(x, 0.2, -2.85), v3(x, 0.7, -2.85), 0.02, 6));
  TP.add(pbr(0x5a5640, 0.85), latheX([[0.001, -1.0], [0.2, -1.0], [0.22, -0.9], [0.22, 0.9], [0.2, 1.0], [0.001, 1.0]], 18), T(0, 0.6, -2.62));
  for (const x of [-1.05, 1.05]) TP.add(pbr(0x3e4a2c, 0.55, 0.2), rbox(0.18, 0.38, 0.3, 0.03), T(x, 0.45, -2.62));
  for (const sx of [-1, 1]) TP.add(pbr(0x111111, 0.5), rod(v3(sx * 0.95, 0.82, -1.95), v3(sx * 0.97, 3.0, -2.05), 0.008, 4, 0.004));
  TP.add(dark, rod(v3(-0.2, 0.82, -1.7), v3(-0.2, 1.2, -1.7), 0.015, 6));
  TP.add(dark, latheY([[0.001, 0], [0.06, 0], [0.06, 0.06], [0.001, 0.08]], 10), T(-0.2, 1.2, -1.7));
  TP.emit(tur);
  P.emit(b.chassis);
  tagPaint(b.chassis, cm);
  b.wheelRadius = 0.36;
  b.gun = gun;
  return b;
}

// ------------------------------------------------------------------ helicopter

/** Police helicopter for Ultra. `rotor` spins via the renderer; the tail fan and searchlight follow. */
export function buildHeliHD(target?: THREE.Object3D): { root: THREE.Group; rotor: THREE.Mesh; tail: THREE.Mesh } {
  const root = new THREE.Group();
  const P = new Parts();
  const tex = letters('POLICE', '#ffffff', 1024, 192, 'bold 150px Arial, Helvetica, sans-serif');
  const st = sideText(tex, [-1.35, 0.25, -0.62, -0.18], 0.35);
  const st2 = sideText(tex, [-5.6, -3.4, 0.28, 0.66], 0.35);
  const fus = cached('heliFus', () =>
    surface(new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.34, metalness: 0.1, clearcoat: 0.7, clearcoatRoughness: 0.2 }), 'heliFus', `{
      // Two-tone: navy belly, white top, a yellow pinstripe between; glazing reads as dark glass.
      float aa = fwidth(vOP.y) * 1.2 + 0.002;
      float split = -0.1 + max(0.0, -vOP.z - 1.6) * 0.17;
      vec3 navy = vec3(0.035, 0.06, 0.14);
      vec3 c = mix(navy, vec3(0.93, 0.93, 0.9), smoothstep(split - aa, split + aa, vOP.y));
      c = mix(c, vec3(0.95, 0.72, 0.08), 1.0 - smoothstep(0.018 - aa, 0.018 + aa, abs(vOP.y - split - 0.05)));
      diffuseColor.rgb = c;
      ${st.code}
      ${st2.code}
      float win = 0.0;
      // Windscreen and chin windows, split by a centre post.
      win = max(win, step(1.62, vOP.z) * step(-0.3, vOP.y) * step(0.035, abs(vOP.x)));
      win = max(win, step(1.95, vOP.z) * step(vOP.y, -0.3) * step(abs(vOP.x), 0.42) * step(0.05, abs(vOP.x)));
      // Door windows and rear cabin windows.
      float side = step(0.45, abs(vOP.x)) * step(-0.12, vOP.y) * step(vOP.y, 0.58);
      win = max(win, side * step(0.18, vOP.z) * step(vOP.z, 1.5) * step(0.06, abs(vOP.z - 0.86)));
      win = max(win, side * step(-1.0, vOP.z) * step(vOP.z, 0.02));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.016, 0.022), win);
      sRough -= win * 0.25;
      // Panel lines.
      float pl = (1.0 - smoothstep(0.0, 0.008, abs(vOP.z - 0.16))) + (1.0 - smoothstep(0.0, 0.008, abs(vOP.z + 1.02)));
      diffuseColor.rgb *= 1.0 - pl * 0.5 * (1.0 - win);
      ${GRIME(0.25, -0.8, -0.2, 3)}
    }`, { ...st.u }, st.decl),
  );
  // Fuselage: nose, cabin and the taper into the tail boom.
  P.add(fus, body([[2.62, -0.15, 0.06, 0.06, 0.06], [2.45, -0.12, 0.42, 0.42, 0.34], [2.15, -0.06, 0.66, 0.66, 0.55], [1.5, 0.04, 0.8, 0.8, 0.68], [0.5, 0.08, 0.82, 0.84, 0.72], [-0.5, 0.1, 0.8, 0.85, 0.72], [-1.3, 0.16, 0.7, 0.8, 0.6], [-2.0, 0.3, 0.45, 0.6, 0.36], [-2.6, 0.42, 0.25, 0.32, 0.2]], 5, 2.3, 36));
  P.add(fus, body([[-2.7, 0.44, 0.24, 0.3, 0.2], [-4.0, 0.5, 0.17, 0.2, 0.15], [-5.6, 0.55, 0.13, 0.15, 0.12], [-6.2, 0.58, 0.12, 0.14, 0.11]], 3, 2.3, 24));
  // Engine cowling and exhausts, intakes.
  P.add(fus, body([[0.7, 0.92, 0.25, 0.1, 0.1], [0.3, 0.98, 0.5, 0.22, 0.15], [-0.9, 1.0, 0.52, 0.25, 0.18], [-1.7, 0.95, 0.35, 0.18, 0.15], [-2.1, 0.85, 0.15, 0.1, 0.1]], 3, 2.6, 28));
  for (const sx of [-1, 1]) {
    P.add(pbr(0x0e0f10, 0.5, 0.3), rbox(0.04, 0.16, 0.4, 0.02), T(sx * 0.5, 1.0, 0.1));
    P.add(pbr(0x2a2523, 0.45, 0.8, 0.8, 0.9, 1.3), latheZ([[0.11, 0], [0.12, -0.3], [0.1, -0.32]], 14), T(sx * 0.3, 1.05, -1.55, 0.25, sx * 0.3));
  }
  // Mast and hub fairing.
  P.add(SATIN(), latheY([[0.12, 0], [0.09, 0.3], [0.08, 0.4]], 16), T(0, 1.15, -0.2));
  // Skids with cross tubes and steps.
  const skid = pbr(0x1a1b1d, 0.45, 0.6);
  for (const sx of [-1, 1]) {
    P.add(skid, tube([v3(sx * 1.05, -1.45, -1.35), v3(sx * 1.05, -1.47, 0.5), v3(sx * 1.05, -1.42, 1.5), v3(sx * 1.05, -1.2, 1.85)], 0.04, 40, 8));
    for (const z of [0.95, -0.75]) P.add(skid, tube([v3(sx * 1.05, -1.45, z), v3(sx * 0.85, -1.0, z), v3(sx * 0.45, -0.62, z)], 0.045, 16, 8));
    P.add(skid, rbox(0.25, 0.03, 0.35, 0.01), T(sx * 0.95, -1.1, 0.95));
  }
  // Searchlight (gimballed, aimed at the beam's target) and the camera ball under the nose.
  P.add(SATIN(), new THREE.SphereGeometry(0.16, 16, 12), T(0.25, -0.78, 2.05));
  P.add(pbr(0x0c1014, 0.12, 0.5), new THREE.SphereGeometry(0.1, 12, 8, 0, Math.PI * 2, 0, 0.9), T(0.25, -0.78, 2.17, Math.PI / 2));
  const lamp = new THREE.Group();
  lamp.position.set(-0.42, -0.86, 1.45);
  {
    const L = new Parts();
    L.add(SATIN(), latheZ([[0.001, -0.2], [0.14, -0.18], [0.16, 0.0], [0.17, 0.12]], 20));
    L.add(glow(0xf2f8ff), latheZ([[0.001, 0.1], [0.16, 0.09]], 20));
    L.emit(lamp);
  }
  root.add(lamp);
  P.add(SATIN(), rod(v3(-0.42, -0.62, 1.45), v3(-0.42, -0.74, 1.45), 0.04, 8));
  // Tail: horizontal stabiliser with end plates, a ducted fan in the fin.
  P.add(fus, rbox(2.2, 0.05, 0.42, 0.02), T(0, 0.55, -5.4));
  for (const sx of [-1, 1]) P.add(fus, sideExtrude([[-5.25, 0.35], [-5.25, 0.8], [-5.6, 0.85], [-5.65, 0.4]], 0.04, 0.01).translate(sx * 1.1, 0, 0));
  {
    const s = new THREE.Shape([new THREE.Vector2(-5.95, 0.35), new THREE.Vector2(-6.85, 0.3), new THREE.Vector2(-7.15, 1.4), new THREE.Vector2(-7.05, 1.95), new THREE.Vector2(-6.7, 1.95), new THREE.Vector2(-6.15, 0.75)]);
    const hole = new THREE.Path();
    hole.absarc(-6.55, 0.78, 0.36, 0, Math.PI * 2, true);
    s.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.22, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 1, curveSegments: 20 });
    g.translate(0, 0, -0.11);
    g.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1));
    const ia = g.index;
    if (ia) {
      const a = ia.array as Uint32Array;
      for (let k = 0; k < a.length; k += 3) [a[k + 1], a[k + 2]] = [a[k + 2], a[k + 1]];
    } else {
      const p = g.attributes.position.array as Float32Array;
      for (let k = 0; k < p.length; k += 9) for (let c = 0; c < 3; c++) [p[k + 3 + c], p[k + 6 + c]] = [p[k + 6 + c], p[k + 3 + c]];
    }
    g.computeVertexNormals();
    P.add(fus, g);
    P.add(SATIN(), latheX([[0.36, -0.1], [0.36, 0.1]], 28), T(0, 0.78, -6.55));
  }
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.08, 12).rotateZ(Math.PI / 2), SATIN());
  tail.position.set(0, 0.78, -6.55);
  for (let i = 0; i < 9; i++) {
    const bl = new THREE.Mesh(rbox(0.01, 0.3, 0.07, 0.003), SATIN());
    bl.position.y = 0.17;
    const arm = new THREE.Group();
    arm.rotation.x = (i / 9) * Math.PI * 2;
    bl.rotation.y = 0.35;
    arm.add(bl);
    tail.add(arm);
  }
  root.add(tail);
  // Lights: anti-collision beacons, nav lights, a white tail light.
  P.add(glow(0xff2020), new THREE.SphereGeometry(0.06, 8, 6), T(0, 1.2, -1.4));
  P.add(glow(0xff2020), new THREE.SphereGeometry(0.05, 8, 6), T(0, -0.75, -0.6));
  P.add(glow(0xff2a20), new THREE.SphereGeometry(0.04, 8, 6), T(1.12, 0.85, -5.4));
  P.add(glow(0x20ff60), new THREE.SphereGeometry(0.04, 8, 6), T(-1.12, 0.85, -5.4));
  P.add(glow(0xfff4dc), new THREE.SphereGeometry(0.04, 8, 6), T(0, 0.55, -7.1));
  // Antennas and the wire cutter above the cockpit.
  P.add(pbr(0x111111, 0.5), rod(v3(0, 0.95, 1.4), v3(0, 1.15, 1.9), 0.012, 4));
  P.add(pbr(0x111111, 0.5), rod(v3(0, -0.75, 0.6), v3(0, -1.05, 0.4), 0.008, 4));
  P.emit(root);
  // Main rotor: hub, four tapered blades, and a faint disc that reads as motion blur.
  const rotor = new THREE.Mesh(latheY([[0.001, -0.08], [0.22, -0.06], [0.24, 0.04], [0.12, 0.12], [0.001, 0.14]], 20), SATIN());
  rotor.position.set(0, 1.62, -0.2);
  const bladeM = pbr(0x1a1b1d, 0.45, 0.3);
  for (let i = 0; i < 4; i++) {
    const g = new THREE.Group();
    g.rotation.y = (i / 4) * Math.PI * 2;
    const blade = new THREE.Mesh(body([[0.25, 0, 0.025, 0.06, 0.06, 2], [1.0, 0, 0.02, 0.15, 0.15, 2], [4.8, 0, 0.012, 0.15, 0.15, 2], [5.2, 0, 0.008, 0.1, 0.1, 2]], 2, 2, 10), bladeM);
    blade.rotation.y = Math.PI / 2;
    blade.rotation.z = 0.06;
    blade.castShadow = true;
    g.add(blade);
    rotor.add(g);
  }
  const blur = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const x = c.getContext('2d')!;
    const img = x.createImageData(256, 256);
    for (let j = 0; j < 256; j++)
      for (let i = 0; i < 256; i++) {
        const dx = (i - 127.5) / 127.5, dy = (j - 127.5) / 127.5;
        const r = Math.hypot(dx, dy);
        let a = 0;
        if (r < 0.99 && r > 0.06) {
          // Four trailing smears behind each blade.
          const ang = (Math.atan2(dy, dx) + Math.PI * 2) % (Math.PI / 2);
          a = Math.pow(1 - ang / (Math.PI / 2), 3) * 0.55 + 0.08;
          a *= Math.min(1, (0.99 - r) * 20) * (0.5 + 0.5 * r);
        }
        const k = (j * 256 + i) * 4;
        img.data[k] = img.data[k + 1] = img.data[k + 2] = 30;
        img.data[k + 3] = Math.round(a * 255);
      }
    x.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const disc = new THREE.Mesh(new THREE.CircleGeometry(5.2, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x222326, roughness: 0.6, transparent: true, alphaMap: blur, map: blur, depthWrite: false, side: THREE.DoubleSide }));
  disc.position.y = 0.04;
  disc.rotation.y = -0.6;
  rotor.add(disc);
  root.add(rotor);
  // Tail fan spins with the main rotor; the searchlight follows the beam's target.
  tail.onBeforeRender = () => {
    tail.rotation.x = rotor.rotation.y * 4.7;
  };
  const tmp = new THREE.Vector3();
  const lampMesh = lamp.children[0] as THREE.Mesh;
  if (lampMesh && target)
    lampMesh.onBeforeRender = () => {
      target.getWorldPosition(tmp);
      lamp.lookAt(tmp);
    };
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o !== disc) o.castShadow = true;
  });
  return { root, rotor, tail };
}

// ------------------------------------------------------------------ assembly

const SPECIAL = new Set(['bike', 'cablecar', 'boat', 'buggy', 'tank']);

/** Kinds with an Ultra model here (motorbikes, boats, buggy, cable car, tank). */
export function hasSpecialHD(spec: VehicleSpec): boolean {
  return SPECIAL.has(spec.body);
}

function make(spec: VehicleSpec, color: number): Built {
  switch (spec.body) {
    case 'bike':
      return spec.kind === 'scooter' ? buildScooter(color) : spec.kind === 'chopper' ? buildChopper(color) : buildSportBike(color);
    case 'boat':
      return spec.kind === 'jetski' ? buildJetSki(color) : spec.kind === 'fishingboat' ? buildFishingBoat(color) : spec.kind === 'policeboat' ? buildPoliceBoat(color) : buildSpeedboat(color);
    case 'buggy':
      return buildBuggy(color);
    case 'cablecar':
      return buildCableCar(color);
    default:
      return buildTank(color);
  }
}

const templates = new Map<string, Built>();

/** Ultra model for a non-car kind: built once per kind and colour, then cloned (geometry shared). */
/** Kinds whose colour-dependent materials are all noted with `tint` (others have one colour). */
const RECOLORABLE = new Set(['bike', 'scooter', 'chopper', 'jetski', 'speedboat', 'fishingboat', 'buggy']);
/** Per kind: the first model built and how to recolour its materials. */
const bases = new Map<string, { t: Built; recolor: Map<THREE.Material, (c: number) => THREE.Material> }>();

/** Another colour of a kind already built: the base model with its colour materials swapped. */
function recolored(base: { t: Built; recolor: Map<THREE.Material, (c: number) => THREE.Material> }, color: number): Built {
  const root = base.t.root.clone(true);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material)) return;
    const f = base.recolor.get(m.material as THREE.Material);
    if (f) m.material = f(color);
  });
  // The structure (names, wheel lists, tracks) is the base's; buildSpecialHD finds parts by name.
  return { ...base.t, root, body: root.getObjectByName('body') as THREE.Group };
}

export function buildSpecialHD(spec: VehicleSpec, color: number): VehicleModel {
  const key = `${spec.kind}|${color}`;
  let t = templates.get(key);
  const base = bases.get(spec.kind);
  if (!t && base) {
    t = recolored(base, color);
    templates.set(key, t);
  }
  if (!t) {
    const rec = RECOLORABLE.has(spec.kind) ? new Map<THREE.Material, (c: number) => THREE.Material>() : null;
    recolor = rec;
    try {
      t = make(spec, color);
    } finally {
      recolor = null;
    }
    t.body.name = 'body';
    t.wheels.forEach((w, i) => (w.name = 'w' + i));
    t.frontWheels.forEach((f, i) => {
      if (!t!.wheels.includes(f)) f.name = 'f' + i;
    });
    if (t.rider) t.rider.name = 'rider';
    if (t.turret) t.turret.name = 'turret';
    t.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && !(o as THREE.InstancedMesh).isInstancedMesh) {
        o.castShadow = o.castShadow || !((o as THREE.Mesh).material as THREE.Material).transparent;
        o.receiveShadow = true;
      }
    });
    templates.set(key, t);
    if (rec) bases.set(spec.kind, { t, recolor: rec });
  }
  const root = t.root.clone(true);
  const by = (n: string) => root.getObjectByName(n) as THREE.Group;
  const bodyG = by('body');
  const wheels = t.wheels.map((_, i) => by('w' + i));
  const frontWheels = t.frontWheels.map((f, i) => (t!.wheels.includes(f) ? by('w' + t!.wheels.indexOf(f)) : by('f' + i)));
  const paint: THREE.Mesh[] = [];
  const brake: THREE.Mesh[] = [];
  const sirenRed: THREE.Mesh[] = [];
  const sirenBlue: THREE.Mesh[] = [];
  const occupants: VehicleModel['occupants'] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (o.name.startsWith('occ')) {
      // Each car gets its own shirt colour.
      let shirt: THREE.MeshStandardMaterial | null = null;
      o.traverse((c) => {
        const cm = c as THREE.Mesh;
        if (cm.isMesh && cm.userData.shirt) {
          shirt ??= (cm.material as THREE.MeshStandardMaterial).clone();
          cm.material = shirt;
        }
      });
      if (shirt) occupants.push({ group: o as THREE.Group, shirt });
    }
    if (!m.isMesh) return;
    if (m.userData.paint) paint.push(m);
    if (m.userData.brake) brake.push(m);
    if (m.userData.sirenR) sirenRed.push(m);
    if (m.userData.sirenB) sirenBlue.push(m);
    const td = t!.tracks?.get(m.name);
    if (td) animateTrack(m as THREE.InstancedMesh, by(m.name === 'track1' ? 'mk1' : 'mk-1'), td);
  });
  occupants.sort((a, b) => a.group.name.localeCompare(b.group.name));
  return {
    root,
    body: bodyG,
    paint,
    wheels,
    frontWheels,
    brake,
    sirenRed,
    sirenBlue,
    rider: t.rider ? by('rider') : null,
    turret: t.turret ? by('turret') : undefined,
    gun: t.gun ? by('gun') : undefined,
    occupants,
    underglow: null,
    color,
    wheelRadius: t.wheelRadius,
  };
}
