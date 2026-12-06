/**
 * Bushes and hedges (world/foliage.ts) as two instanced meshes (two draw calls for the
 * whole city). Anything a car has driven through is squashed and tipped over the way the
 * car went, with a shake that dies away; it pops back when the sim grows it back (only
 * once you're far away). Renderer only: reads `sim.foliage`, never writes it.
 */
import * as THREE from 'three';
import type { City } from '../world/city';
import type { Foliage, FoliageItem } from '../world/foliage';
import { hedgeMaterial } from './landmarks';

/** A lumpy unit ball for shrubs (deterministic jitter, radius ~1, sits on y = 0). */
function bushGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = Math.sin(v.x * 5.1 + v.y * 3.7) * Math.cos(v.z * 4.3 - v.y * 2.1);
    v.multiplyScalar(1 + n * 0.12);
    if (v.y < 0) v.y *= 0.35; // flat-ish underneath
    pos.setXYZ(i, v.x, v.y + 0.35, v.z);
  }
  g.computeVertexNormals();
  return g;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _c = new THREE.Color();

export class FoliageView {
  readonly group = new THREE.Group();
  private hedges: THREE.InstancedMesh;
  private bushes: THREE.InstancedMesh;
  /** item index → [mesh, instance]. */
  private slot: { mesh: THREE.InstancedMesh; k: number }[] = [];
  private base: number[] = [];
  private shown = new Set<number>();

  constructor(private readonly foliage: Foliage, city: City, ultra: boolean) {
    const items = foliage.items;
    const nh = items.filter((i) => i.kind === 'hedge').length;
    const nb = items.length - nh;
    const leaf = ultra ? hedgeMaterial() : new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
    this.hedges = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), leaf, Math.max(1, nh));
    this.bushes = new THREE.InstancedMesh(bushGeometry(), leaf, Math.max(1, nb));
    for (const m of [this.hedges, this.bushes]) {
      m.castShadow = true;
      m.receiveShadow = true;
      m.count = 0;
      this.group.add(m);
    }
    items.forEach((it, i) => {
      const mesh = it.kind === 'hedge' ? this.hedges : this.bushes;
      const k = mesh.count++;
      this.slot[i] = { mesh, k };
      this.base[i] = city.terrain(it.x, it.z);
      this.place(i, it, 0, 0, 0);
      const col = it.kind === 'hedge' ? (ultra ? 0x2f4a26 : 0x2d6a4f) : [0x3d6b2c, 0x4f7a34, 0x355e2a, 0x5d8c3a][Math.floor(it.seed * 4)];
      mesh.setColorAt(k, _c.setHex(col).multiplyScalar(0.9 + it.seed * 0.2));
    });
    for (const m of [this.hedges, this.bushes]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
    }
  }

  /** Put an item's instance: `flat` 0..1 squashed, tipped by `tilt` (rad) towards (dx, dz). */
  private place(i: number, it: FoliageItem, flat: number, tilt: number, shake: number, dx = 0, dz = 1): void {
    const { mesh, k } = this.slot[i];
    const yaw = Math.atan2(it.ax, it.az);
    _q.setFromAxisAngle(_up, yaw);
    if (tilt !== 0 || shake !== 0) {
      // Tip over about the horizontal axis across the push, plus a wobble.
      _axis.set(dz, 0, -dx).normalize();
      _q2.setFromAxisAngle(_axis, tilt + shake);
      _q.premultiply(_q2);
    }
    const sq = 1 - flat * (it.kind === 'hedge' ? 0.7 : 0.62);
    const spread = 1 + flat * 0.25;
    if (it.kind === 'hedge') _s.set(it.hw * 2 * spread, it.h * sq, it.hl * 2);
    else _s.set(it.hw * spread, it.h * 0.75 * sq, it.hl * spread);
    _p.set(it.x, this.base[i] - (it.kind === 'hedge' ? 0 : 0.05), it.z);
    _m.compose(_p, _q, _s);
    mesh.setMatrixAt(k, _m);
  }

  update(time: number): void {
    const fol = this.foliage;
    let dirty = false;
    for (const i of this.shown) {
      if (fol.flat.has(i)) continue;
      // Grown back.
      this.place(i, fol.items[i], 0, 0, 0);
      this.shown.delete(i);
      dirty = true;
    }
    for (const [i, f] of fol.flat) {
      const age = time - f.t;
      const since = time - f.touched;
      const settled = age > 3 && since > 3;
      if (settled && this.shown.has(i)) continue;
      const it = fol.items[i];
      const k = Math.min(1, age / 0.18);
      const hard = Math.min(1, 0.45 + f.speed / 20);
      const shake = Math.sin(time * 26 + i) * 0.16 * Math.exp(-Math.min(age, since) * 2.5);
      this.place(i, it, k * hard, k * hard * (it.kind === 'hedge' ? 0.75 : 0.55), shake, f.dx, f.dz);
      this.shown.add(i);
      dirty = true;
    }
    if (dirty) {
      this.hedges.instanceMatrix.needsUpdate = true;
      this.bushes.instanceMatrix.needsUpdate = true;
    }
  }
}
