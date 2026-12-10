/**
 * Bullet holes on the drawn body of every vehicle kind (every quality). The sim's holes are on its
 * box (vehicle/bullets.ts); holeProbe.ts says where to look, this casts the rays against the model's
 * own meshes and puts the hole on the first surface met, flat on it: a dark puncture with a thin ring
 * of chipped paint in a panel, a dark hole in a pale frosted ring in glass. Nothing there: the hole
 * isn't drawn. Materials are shared and already compiled (no new programs).
 */
import * as THREE from 'three';
import { DARK, GLASS } from './materials';
import { holeMaxDepth, holeProbes } from './holeProbe';
import type { HoleSide } from './holeProbe';

/** The puncture (unlit near-black) and the glass's frosted star (grey, see-through). */
export const HOLE_BODY = new THREE.MeshBasicMaterial({ color: 0x0b0b0b });
// Lit like the cracked glass (an unlit pale colour comes out pure white once Ultra's exposure scales
// the frame up: the old starbursts read as white blobs).
export const HOLE_GLASS = new THREE.MeshStandardMaterial({ color: 0x8a949e, roughness: 0.6, metalness: 0.2, transparent: true, opacity: 0.45, depthWrite: false });

/** A flat disc facing +Z (shared). */
const DISC = new THREE.CircleGeometry(0.5, 12);
/** Frosted star round a hole in glass: a jagged ring (shared). */
const STAR = (() => {
  const s = new THREE.Shape();
  const n = 9;
  for (let i = 0; i < n * 2; i++) {
    const a = (i / (n * 2)) * Math.PI * 2;
    const r = i % 2 ? 0.28 : 0.5 + ((i * 37) % 5) * 0.03;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  return new THREE.ShapeGeometry(s);
})();

const _ray = new THREE.Raycaster();
// Car meshes may be on the near-shadow layer (renderer.ts): hit every layer.
_ray.layers.enableAll();
const _o = new THREE.Vector3();
const _d = new THREE.Vector3();
const _inv = new THREE.Matrix4();
const _n = new THREE.Vector3();
const _z = new THREE.Vector3(0, 0, 1);
const _q = new THREE.Quaternion();

/** Is `o` drawn (it and every parent up to `top` visible)? */
function shown(o: THREE.Object3D, top: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p && p !== top; p = p.parent) if (!p.visible) return false;
  return true;
}

/** Is this the model's glass? (the shared window glass, Ultra's is opaque; or see-through: cracked panes). */
export function isGlass(m: THREE.Material | THREE.Material[]): boolean {
  const mat = Array.isArray(m) ? m[0] : m;
  return !!mat && (mat === GLASS || (mat.transparent && mat.opacity < 0.95 && !(mat as THREE.MeshBasicMaterial).map));
}

/** The meshes a hole can sit on: the body's own (not the holes, not lights' glow cards). */
export function holeTargets(body: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  body.traverse((o) => {
    const m = o as THREE.Mesh;
    // (merged copies, carNear.ts, are hidden whenever a car has holes)
    if (!m.isMesh || m.userData.base?.hole || m.userData.hole || m.name === 'lod-part') return;
    const mat = Array.isArray(m.material) ? m.material[0] : m.material;
    if (mat === HOLE_BODY || mat === HOLE_GLASS) return;
    // additive glows, sprites and invisible helpers aren't surfaces
    if (mat && (mat.blending === THREE.AdditiveBlending || mat.visible === false)) return;
    out.push(m);
  });
  return out;
}

/**
 * Put `hole` (a fresh Mesh, child of `body`) on the drawn surface for the sim hole at body-local
 * (x, y, z) on `side`. `width / length / height` are the spec's. Returns false if no surface was found
 * (the caller hides the hole).
 */
export function placeHoleOnSurface(
  body: THREE.Object3D, targets: THREE.Mesh[], hole: THREE.Mesh,
  side: HoleSide, x: number, y: number, z: number, width: number, length: number, height: number,
): boolean {
  body.updateMatrixWorld(true);
  _inv.copy(body.matrixWorld).invert();
  const end = side === 'front' || side === 'rear';
  const start = end ? length / 2 : width / 2; // from the ray origin to the box's face
  const deep = holeMaxDepth(side, width, length);
  for (const pr of holeProbes(side, x, y, z, width, length, height)) {
    _o.set(pr.ox, pr.oy, pr.oz).applyMatrix4(body.matrixWorld);
    _d.set(pr.dx, pr.dy, pr.dz).transformDirection(body.matrixWorld);
    _ray.set(_o, _d);
    _ray.far = start + deep;
    const hits = _ray.intersectObjects(targets, false);
    // the first surface that's drawn (a fallen part, a hidden LOD or door piece isn't)
    let hit: THREE.Intersection | undefined;
    for (const h of hits) if (h.face && shown(h.object, body)) { hit = h; break; }
    if (!hit || !hit.face) continue;
    const glass = isGlass((hit.object as THREE.Mesh).material);
    const p = hit.point.applyMatrix4(_inv);
    _n.copy(hit.face.normal).transformDirection(hit.object.matrixWorld).transformDirection(_inv);
    // the face must look outwards (towards the shooter's side), not be the inside of a panel
    if (_n.x * pr.dx + _n.y * pr.dy + _n.z * pr.dz > 0) _n.negate();
    hole.position.copy(p).addScaledVector(_n, 0.006);
    hole.quaternion.setFromUnitVectors(_z, _n).multiply(_q.setFromAxisAngle(_z, ((x * 13.1 + y * 7.7 + z * 3.3) % 1) * Math.PI * 2));
    hole.geometry = DISC;
    hole.scale.setScalar(glass ? 0.035 : 0.03);
    hole.material = HOLE_BODY;
    hole.clear();
    // a ring round it, a hair behind: chipped paint on a panel, a frosted star in glass
    const ring = new THREE.Mesh(glass ? STAR : DISC, glass ? HOLE_GLASS : DARK);
    ring.userData.hole = true;
    ring.userData.base = { hole: true }; // never merged into the LOD template (vehicleLod.ts)
    ring.scale.setScalar(glass ? 3.2 : 1.9);
    ring.position.z = -0.002 / hole.scale.x;
    ring.renderOrder = 1;
    hole.add(ring);
    hole.userData.glass = glass;
    return true;
  }
  return false;
}
