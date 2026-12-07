/**
 * Crash damage you can see (renderer only; reads `VehicleState.parts` and `sim.debris`).
 *
 *  - Loose parts hang off the car on a hinge with a little spring-damper physics driven by
 *    the car's motion: a door swings open and slams about as you corner and brake, a popped
 *    bonnet flaps in the wind, the boot lid bounces, a bumper hangs off one end and drags
 *    along the road throwing sparks. Only damaged cars get these meshes (a handful at most).
 *  - Where a door or the bonnet is gone (or hanging open) a dark opening shows. A front door is the
 *    model's own door (doorRig.ts: the panel cut from the body, its opening): it hangs on its hinge
 *    here, and once torn off its opening stays.
 *  - Debris lying in the road: two instanced meshes for the whole city (panels/bumpers/
 *    doors/mirrors as boxes, hubcaps as discs), capped by the sim at 30 pieces.
 */
import * as THREE from 'three';
import type { Simulation } from '../game/simulation';
import { PART_INDEX, partAnchor, partState, type PartId } from '../vehicle/parts';
import type { VehicleState } from '../vehicle/vehicle';
import { BOX, mat } from './materials';
import type { GroundFx } from './groundFx';
import type { VehicleModel } from './vehicleModel';
import type { DoorRig } from './doorRig';

const OPENING = mat(0x0b0b0c, { rough: 0.95 });
const UNDERSIDE = mat(0x26262a, { rough: 0.8, metal: 0.3 });

interface Hinge {
  pivot: THREE.Group;
  mesh: THREE.Mesh;
  /** Current angle (rad) and rate. */
  a: number;
  w: number;
}

interface Dangle {
  hinges: Map<PartId, Hinge>;
  /** Front doors hanging loose on the model's own door rig: angle and rate. */
  rigs: Map<PartId, { a: number; w: number }>;
  holes: Map<PartId, THREE.Mesh>;
  /** Surface heights/sides found on this model (body space). */
  hoodY: number;
  bootY: number;
  sideX: number;
  key: string;
}

const _ray = new THREE.Raycaster();
// Car meshes may be on the near-shadow layer (renderer.ts): hit every layer.
_ray.layers.enableAll();
const _o = new THREE.Vector3();
const _d = new THREE.Vector3();
const _inv = new THREE.Matrix4();
const _v = new THREE.Vector3();

/** Find the body surface along a ray in body space (falls back to `def`). */
function probe(m: VehicleModel, from: THREE.Vector3, dir: THREE.Vector3, axis: 'x' | 'y', def: number): number {
  m.body.updateMatrixWorld(true);
  _o.copy(from).applyMatrix4(m.body.matrixWorld);
  _d.copy(dir).transformDirection(m.body.matrixWorld);
  _ray.set(_o, _d);
  _ray.far = 6;
  const hits = _ray.intersectObjects(m.paint, false);
  if (!hits.length) return def;
  _inv.copy(m.body.matrixWorld).invert();
  const p = hits[0].point.clone().applyMatrix4(_inv);
  return axis === 'x' ? Math.abs(p.x) : p.y;
}

/** The parts we hang on a hinge (mirrors snap, lamps break, hubcaps roll: nothing to hang). */
const HINGED: PartId[] = ['bumperF', 'bumperR', 'bonnet', 'boot', 'doorFL', 'doorFR', 'doorRL', 'doorRR'];

function dangleKey(v: VehicleState): string {
  let k = '';
  for (const p of HINGED) {
    const st = partState(v, p);
    k += st === 'loose' ? 'l' : st === 'detached' ? 'x' : '.';
  }
  return k;
}

/**
 * Hanging and missing bodywork on one car. Call every frame for drawn cars; cheap when the
 * car is undamaged (one string compare). `sparks` throws sparks from a dragging bumper.
 */
export function updateDangling(m: VehicleModel, v: VehicleState, dt: number, time: number, fx: GroundFx | null): void {
  let dg = m.body.userData.dangle as Dangle | undefined;
  const key = dangleKey(v);
  if (!dg) {
    if (!key.includes('l') && !key.includes('x')) return;
    const H = v.spec.height;
    const L = v.spec.length;
    dg = {
      hinges: new Map(),
      rigs: new Map(),
      holes: new Map(),
      hoodY: probe(m, _v.set(0, H + 1.5, L * 0.32), new THREE.Vector3(0, -1, 0), 'y', H * 0.58),
      bootY: probe(m, _v.set(0, H + 1.5, -L * 0.4), new THREE.Vector3(0, -1, 0), 'y', H * 0.6),
      sideX: probe(m, _v.set(v.spec.width + 1, H * 0.45, 0), new THREE.Vector3(-1, 0, 0), 'x', v.spec.width / 2),
      key: '',
    };
    m.body.userData.dangle = dg;
  }
  if (dg.key !== key) rebuild(m, v, dg);
  if (!dg.hinges.size && !dg.rigs.size) return;
  const paint = (m.paint[0]?.material as THREE.Material) ?? OPENING;
  const sp = Math.hypot(v.vx, v.vz);
  const fwd = Math.sin(v.heading) * v.vx + Math.cos(v.heading) * v.vz;
  const lat = v.yawRate * fwd; // sideways acceleration (left positive)
  for (const [p, h] of dg.rigs) {
    swingDoor(h, p, v, lat, sp, dt);
    rigFor(m, p)?.pose(h.a, true, true);
  }
  for (const [p, h] of dg.hinges) {
    if (h.mesh.material !== paint && v.alive) h.mesh.material = paint;
    // Spring towards a resting angle, damped, pushed about by the car's motion.
    let rest = 0;
    let push = 0;
    let lo = 0;
    let hi = 1.3;
    if (p.startsWith('door')) {
      swingDoor(h, p, v, lat, sp, dt);
      apply(p, h);
      continue;
    } else if (p === 'bonnet') {
      // Popped: the wind lifts it at speed and it flaps.
      rest = 0.18 + Math.min(0.9, sp * sp * 0.0012);
      push = Math.sin(time * 17 + v.id) * Math.min(3, sp * 0.12) * 6;
      hi = 1.25;
    } else if (p === 'boot') {
      rest = 0.55;
      push = v.ax * 1.2 + Math.sin(time * 11 + v.id) * Math.min(2, sp * 0.06) * 4;
      hi = 1.4;
    } else {
      // A bumper hanging off one end: its free end drags on the road.
      const y = p === 'bumperF' ? partAnchor(v, 'bumperF').y : partAnchor(v, 'bumperR').y;
      hi = Math.asin(Math.min(0.95, (y - 0.06) / (v.spec.width * 0.94)));
      rest = hi;
      push = Math.sin(time * 23 + v.id) * Math.min(1, sp / 10) * 8;
    }
    const acc = -40 * (h.a - rest) - 7 * h.w + push;
    h.w += acc * dt;
    h.a += h.w * dt;
    if (h.a > hi) {
      h.a = hi;
      if (h.w > 0) h.w *= -0.35;
    } else if (h.a < lo) {
      h.a = lo;
      if (h.w < 0) h.w *= -0.35;
    }
    apply(p, h);
    // Sparks from the bumper's free end scraping the road.
    if (fx && (p === 'bumperF' || p === 'bumperR') && sp > 4 && Math.random() < dt * sp * 1.5) {
      _v.set(h.mesh.position.x * 2, 0, 0);
      h.pivot.localToWorld(_v);
      fx.sparks(_v.x, v.y + 0.06, _v.z, v.vx, v.vz, 2 + Math.floor(sp / 8));
    }
  }
}

/** A loose door on its hinge: a spring to half open, flung about by the car's motion. */
function swingDoor(h: { a: number; w: number }, p: PartId, v: VehicleState, lat: number, sp: number, dt: number): void {
  // Brake: it swings forward (open); accelerate: it slams back. Corners fling it out or in.
  const push = -v.ax * 1.4 + (p.endsWith('L') ? lat : -lat) * 0.6 - sp * sp * 0.004;
  const acc = -40 * (h.a - 0.55) - 7 * h.w + push;
  h.w += acc * dt;
  h.a += h.w * dt;
  if (h.a > 1.35) {
    h.a = 1.35;
    if (h.w > 0) h.w *= -0.35;
  } else if (h.a < 0.05) {
    h.a = 0.05;
    if (h.w < 0) h.w *= -0.35;
  }
}

/** The model's own front door (doorRig.ts), if it has one for this part. */
function rigFor(m: VehicleModel, p: PartId): DoorRig | undefined {
  return p === 'doorFL' ? m.door : p === 'doorFR' ? m.doorR : undefined;
}

/** Set the pivot rotation for a hinge angle. */
function apply(p: PartId, h: Hinge): void {
  if (p === 'doorFL' || p === 'doorRL') h.pivot.rotation.set(0, -h.a, 0);
  else if (p === 'doorFR' || p === 'doorRR') h.pivot.rotation.set(0, h.a, 0);
  else if (p === 'bonnet') h.pivot.rotation.set(-h.a, 0, 0);
  else if (p === 'boot') h.pivot.rotation.set(h.a, 0, 0);
  else h.pivot.rotation.set(0, 0, h.pivot.userData.sgn * h.a);
}

/** (Re)make the hanging parts and openings for the current part states. */
function rebuild(m: VehicleModel, v: VehicleState, dg: Dangle): void {
  dg.key = dangleKey(v);
  const W = v.spec.width;
  const L = v.spec.length;
  const H = v.spec.height;
  const paint = (m.paint[0]?.material as THREE.Material) ?? OPENING;
  for (const p of HINGED) {
    const st = partState(v, p);
    const rig = rigFor(m, p);
    if (rig) {
      // The real door hangs open on its hinge; torn off, its opening stays (the door lies in the road).
      if (st === 'loose') {
        if (!dg.rigs.has(p)) dg.rigs.set(p, { a: 0.3, w: 0 });
      } else {
        dg.rigs.delete(p);
        rig.pose(0, false, st === 'detached');
      }
      continue;
    }
    const has = dg.hinges.get(p);
    if (st === 'loose' && !has) {
      const pivot = new THREE.Group();
      const mesh = new THREE.Mesh(BOX, paint);
      mesh.castShadow = true;
      pivot.add(mesh);
      const a = partAnchor(v, p);
      if (p.startsWith('door')) {
        const len = L * 0.21;
        const hgt = H * 0.42;
        const side = p.endsWith('L') ? 1 : -1; // body space: left is +x
        pivot.position.set(side * (dg.sideX + 0.02), a.y, a.f + len / 2);
        mesh.scale.set(0.06, hgt, len);
        mesh.position.set(side * 0.03, 0, -len / 2);
        const inner = new THREE.Mesh(BOX, UNDERSIDE);
        inner.scale.set(0.02, hgt * 0.95, len * 0.95);
        inner.position.set(-side * 0.035, 0, -len / 2);
        pivot.add(inner);
      } else if (p === 'bonnet' || p === 'boot') {
        const len = p === 'bonnet' ? L * 0.27 : L * 0.17;
        const y = (p === 'bonnet' ? dg.hoodY : dg.bootY) + 0.03;
        const z = p === 'bonnet' ? a.f - len / 2 : a.f + len / 2 + 0.1;
        pivot.position.set(0, y, z);
        mesh.scale.set(W * 0.8, 0.04, len);
        mesh.position.set(0, 0.02, p === 'bonnet' ? len / 2 : -len / 2);
        const under = new THREE.Mesh(BOX, UNDERSIDE);
        under.scale.set(W * 0.76, 0.01, len * 0.95);
        under.position.set(0, -0.005, mesh.position.z);
        pivot.add(under);
      } else {
        // Hangs from one end (which end: from the car's id, so it's stable).
        const sgn = v.id % 2 ? 1 : -1;
        const w = W * 0.94;
        pivot.position.set(sgn * w / 2, a.y, p === 'bumperF' ? L / 2 + 0.06 : -L / 2 - 0.06);
        pivot.userData.sgn = sgn;
        mesh.scale.set(w, 0.24, 0.2);
        mesh.position.set(-sgn * w / 2, 0, 0);
      }
      m.body.add(pivot);
      dg.hinges.set(p, { pivot, mesh, a: 0, w: 0 });
    } else if (st !== 'loose' && has) {
      m.body.remove(has.pivot);
      dg.hinges.delete(p);
    }
    // A dark opening where a door or the bonnet is gone or hanging open.
    const open = (st === 'loose' || st === 'detached') && (p.startsWith('door') || p === 'bonnet' || p === 'boot');
    const hole = dg.holes.get(p);
    if (open && !hole) {
      const a = partAnchor(v, p);
      const h = new THREE.Mesh(BOX, OPENING);
      if (p.startsWith('door')) {
        const side = p.endsWith('L') ? 1 : -1;
        h.scale.set(0.02, H * 0.4, L * 0.2);
        h.position.set(side * (dg.sideX + 0.012), a.y, a.f);
      } else {
        const len = p === 'bonnet' ? L * 0.26 : L * 0.16;
        h.scale.set(W * 0.76, 0.02, len);
        h.position.set(0, (p === 'bonnet' ? dg.hoodY : dg.bootY) + 0.012, p === 'bonnet' ? a.f - 0.02 : a.f + 0.05);
      }
      m.body.add(h);
      dg.holes.set(p, h);
    } else if (!open && hole) {
      m.body.remove(hole);
      dg.holes.delete(p);
    }
  }
}

/** Lamp state per mesh: which lamp a light mesh is (body space: left is +x, front is +z). */
export function lampFor(x: number, z: number): 'lightFL' | 'lightFR' | 'lightRL' | 'lightRR' {
  return z >= 0 ? (x >= 0 ? 'lightFL' : 'lightFR') : x >= 0 ? 'lightRL' : 'lightRR';
}

export function lampBroken(v: VehicleState, x: number, z: number): boolean {
  return v.parts[PART_INDEX[lampFor(x, z)]] >= 0.4;
}

const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);
const FWD = new THREE.Vector3(0, 0, 1);

/** Bodywork lying in the road (sim.debris): two instanced meshes, pooled. */
export class DebrisView {
  readonly group = new THREE.Group();
  private boxes: THREE.InstancedMesh;
  private discs: THREE.InstancedMesh;

  constructor() {
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.35 });
    this.boxes = new THREE.InstancedMesh(BOX, m, 32);
    this.discs = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 18), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25, metalness: 0.9 }), 32);
    for (const im of [this.boxes, this.discs]) {
      im.castShadow = true;
      im.receiveShadow = true;
      im.frustumCulled = false;
      im.count = 0;
      this.group.add(im);
    }
  }

  update(sim: Simulation): void {
    let nb = 0;
    let nd = 0;
    for (const d of sim.debris.list) {
      _q.setFromAxisAngle(UP, d.yaw);
      if (d.kind === 'hubcap') {
        // On its edge while rolling (axis across the roll), flat once it falls.
        _q2.setFromAxisAngle(FWD, Math.PI / 2 - d.tilt);
        _q.multiply(_q2);
        _s.set(d.w, d.l, d.w);
        _m4.compose(_p.set(d.x, d.y, d.z), _q, _s);
        if (nd < 32) {
          this.discs.setMatrixAt(nd, _m4);
          this.discs.setColorAt(nd++, _c.setHex(d.color));
        }
      } else {
        _q2.setFromAxisAngle(FWD, d.tilt);
        _q.multiply(_q2);
        _s.set(d.w, d.h, d.l);
        _m4.compose(_p.set(d.x, d.y, d.z), _q, _s);
        if (nb < 32) {
          this.boxes.setMatrixAt(nb, _m4);
          // Bumpers are part paint, part black plastic.
          this.boxes.setColorAt(nb++, _c.setHex(d.kind === 'bumper' && d.id % 3 === 0 ? 0x1d1d1f : d.color));
        }
      }
    }
    this.boxes.count = nb;
    this.discs.count = nd;
    for (const im of [this.boxes, this.discs]) {
      im.visible = im.count > 0;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  }
}
