/**
 * Car lamps that follow use (renderer only; reads sim state, never writes it).
 *
 * - Headlights and tail lights are on at night, in thick fog and in heavy rain, and
 *   only on vehicles someone is in: parked empty cars are dark.
 * - Brake lights when slowing (either way), reversing lamps when backing up.
 * - Indicators blink before a traffic car's turn (TrafficBrain.turnSignal); hazards
 *   on wrecks, while a car alarm is going and on a bus the police have pulled over.
 * - A small fixed pool of spotlights puts real headlight beams on the road for the
 *   cars nearest the camera. The number of lights never changes (unused ones sit at
 *   intensity 0), so no shader recompiles.
 */
import * as THREE from 'three';
import type { VehicleState } from '../vehicle/vehicle';
import { forwardSpeed } from '../vehicle/vehicle';
import { glow, mat } from './materials';
import { BRAKE_OFF, BRAKE_ON, type VehicleModel } from './vehicleModel';
import { hdLampMaterial } from './vehicleHD';
import { lampBroken } from './carDamage';

const HEAD_ON = glow(0xfff6d8);
/** An unlit headlamp: a clear lens over a reflector. */
const HEAD_OFF = mat(0xd4d8dc, { rough: 0.15, metal: 0.6 });
/** An unlit tail lamp (BRAKE_OFF is the tail light on: a dim running glow). */
const TAIL_DARK = mat(0x4a0710, { rough: 0.3, metal: 0.1 });
const REVERSE_ON = glow(0xf2f6ff);
const AMBER_ON = glow(0xffa21a);
const LIGHT_DEAD = mat(0x222222);

/** Materials a car can switch to at runtime (for the Ultra shader warm-up). */
export const LAMP_LOOKS: THREE.Material[] = [HEAD_OFF, TAIL_DARK, REVERSE_ON, AMBER_ON];

interface Rig {
  head: THREE.Mesh[];
  /** HD reversing-lamp meshes (material swapped), or our own small overlays. */
  reverse: THREE.Mesh[];
  reverseOn: THREE.Material;
  reverseOff: THREE.Material[];
  blinkL: THREE.Mesh[];
  blinkR: THREE.Mesh[];
  /** Body-space front lamp centre (for the beam). */
  front: THREE.Vector3;
  state: string;
}

const BLINK_GEO = new THREE.SphereGeometry(1, 8, 6);
const REV_GEO = new THREE.BoxGeometry(1, 1, 1);
const _box = new THREE.Box3();
const _b = new THREE.Box3();

function boxOf(meshes: THREE.Mesh[], body: THREE.Object3D): THREE.Box3 | null {
  if (!meshes.length) return null;
  _box.makeEmpty();
  for (const m of meshes) {
    if (m.parent !== body) continue;
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    m.updateMatrix();
    _b.copy(m.geometry.boundingBox!).applyMatrix4(m.matrix);
    _box.union(_b);
  }
  return _box.isEmpty() ? null : _box.clone();
}

function overlay(body: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number): THREE.Mesh {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.scale.set(sx, sy, sz);
  o.castShadow = false;
  o.receiveShadow = false;
  o.visible = false;
  o.userData.lampOverlay = true;
  body.add(o);
  return o;
}

/** Head and reversing lamps change material at runtime: the far-detail merge (vehicleLod.ts) keeps them live. */
export function isLampMesh(o: THREE.Object3D): boolean {
  const mesh = o as THREE.Mesh;
  if (!mesh.isMesh) return false;
  const rev = hdLampMaterial('reverse');
  return mesh.material === HEAD_ON || (!!rev && mesh.material === rev);
}

/**
 * The look a lamp has on an empty parked car (always dark: nobody to switch it on), for the far-detail
 * merge of parked cars (vehicleLod.ts). Null: not one of the switched lamps.
 */
export function darkLampMaterial(m: VehicleModel, o: THREE.Object3D): THREE.Material | null {
  const mesh = o as THREE.Mesh;
  if (!mesh.isMesh) return null;
  if (m.brake.includes(mesh)) return TAIL_DARK;
  if (mesh.material === HEAD_ON || mesh.material === HEAD_OFF) return HEAD_OFF;
  const rev = hdLampMaterial('reverse');
  return rev && mesh.material === rev ? rev : null;
}

/** Find (or add) a model's lamps. Built once per model. */
function rigFor(m: VehicleModel, v: VehicleState): Rig {
  const cached = m.body.userData.lampRig as Rig | undefined;
  if (cached) return cached;
  const head: THREE.Mesh[] = [];
  const reverse: THREE.Mesh[] = [];
  const revHD = hdLampMaterial('reverse');
  m.body.traverse((o) => {
    const mesh = o as THREE.Mesh;
    // (merged copies of the lamps, carNear.ts, take their look from these: not lamps of their own)
    if (!mesh.isMesh || mesh.name === 'lod-part') return;
    if (mesh.material === HEAD_ON) head.push(mesh);
    else if (revHD && mesh.material === revHD) reverse.push(mesh);
  });
  const s = v.spec;
  const L = s.length;
  const W = s.width;
  const fb = boxOf(head, m.body);
  const rb = boxOf(m.brake, m.body);
  const y0 = m.wheelRadius * 1.9;
  const front = fb ? fb.getCenter(new THREE.Vector3()) : new THREE.Vector3(0, y0, L / 2);
  const fx = fb ? Math.max(0.1, fb.max.x - 0.04) : W / 2 - 0.15;
  const fz = fb ? fb.max.z + 0.02 : L / 2 + 0.02;
  const ry = rb ? (rb.min.y + rb.max.y) / 2 : y0;
  const rx = rb ? Math.max(0.1, rb.max.x - 0.04) : W / 2 - 0.15;
  const rz = rb ? rb.min.z - 0.02 : -L / 2 - 0.02;
  const blinkL: THREE.Mesh[] = [];
  const blinkR: THREE.Mesh[] = [];
  const bike = s.body === 'bike';
  const r = bike ? 0.04 : 0.06;
  if (s.body !== 'boat' && s.body !== 'tank' && s.body !== 'cablecar') {
    // Left is +x in body space (the driver sits front-left at +x).
    const fy = fb ? (fb.min.y + fb.max.y) / 2 : y0;
    const sideX = bike ? 0.22 : null;
    blinkL.push(overlay(m.body, BLINK_GEO, AMBER_ON, sideX ?? fx, fy, fz, r * 1.3, r, r * 0.6));
    blinkR.push(overlay(m.body, BLINK_GEO, AMBER_ON, -(sideX ?? fx), fy, fz, r * 1.3, r, r * 0.6));
    blinkL.push(overlay(m.body, BLINK_GEO, AMBER_ON, sideX ?? rx, ry, rz, r * 1.3, r, r * 0.6));
    blinkR.push(overlay(m.body, BLINK_GEO, AMBER_ON, -(sideX ?? rx), ry, rz, r * 1.3, r, r * 0.6));
  }
  let reverseOn: THREE.Material = REVERSE_ON;
  const reverseOff = reverse.map((x) => x.material as THREE.Material);
  if (!reverse.length && !bike && s.body !== 'boat' && s.body !== 'tank' && s.body !== 'cablecar') {
    // Low-detail bodies have no reversing lamps: small white ones inboard of the tail lights.
    for (const sx of [1, -1]) reverse.push(overlay(m.body, REV_GEO, REVERSE_ON, sx * rx * 0.55, ry - 0.06, rz + 0.01, 0.16, 0.07, 0.03));
    reverseOn = REVERSE_ON;
  }
  const rig: Rig = { head, reverse, reverseOn, reverseOff, blinkL, blinkR, front, state: '' };
  m.body.userData.lampRig = rig;
  return rig;
}

export interface LampEnv {
  /** Ambient reason for lights: night, thick fog or heavy rain. */
  dark: boolean;
  elapsed: number;
}

/**
 * Set a car's lamps for this frame (call after damage is applied). Returns whether its
 * headlights are on (the beam pool picks from those).
 */
export function updateLamps(m: VehicleModel, v: VehicleState, env: LampEnv, signal: number, hazards = false): boolean {
  const rig = rigFor(m, v);
  const occupied = v.alive && v.driver !== 'none';
  const on = occupied && env.dark;
  const fs = forwardSpeed(v);
  const braking = occupied && ((v.throttle < -0.1 && fs > 0.5) || (v.throttle > 0.1 && fs < -0.5) || v.handbrake);
  const reversing = occupied && (v.gear === -1 || (fs < -0.5 && v.throttle < 0));
  const alarm = v.alarm > 0;
  const hazard = v.alive && (hazards || alarm || !!v.deadDriver || v.health <= v.spec.maxHealth * 0.15);
  const blink = Math.floor((env.elapsed + (v.id % 7) * 0.13) * 3) % 2 === 0;
  const bl = blink && (hazard || signal < 0);
  const br = blink && (hazard || signal > 0);
  // Each lamp goes out on its own when it's smashed (parts.ts lightFL..lightRR, via carDamage.ts).
  const headL = lampBroken(v, 1, 1);
  const headR = lampBroken(v, -1, 1);
  const frontDead = headL && headR;
  const rearDead = lampBroken(v, 1, -1) && lampBroken(v, -1, -1);
  let lamps = 0;
  for (let i = 14; i < 18; i++) if (v.parts[i] >= 0.4) lamps |= 1 << i;
  const key = `${m.body.userData.dmgKey ?? ''}${on ? 1 : 0}${braking ? 1 : 0}${reversing ? 1 : 0}${bl ? 1 : 0}${br ? 1 : 0}${frontDead ? 1 : 0}${rearDead ? 1 : 0}${alarm && blink ? 1 : 0}|${lamps}`;
  if (key === rig.state) return on && !frontDead;
  rig.state = key;
  for (const h of rig.head) h.material = lampBroken(v, h.position.x, 1) ? LIGHT_DEAD : on ? HEAD_ON : HEAD_OFF;
  for (const b of m.brake) b.material = lampBroken(v, b.position.x, -1) ? LIGHT_DEAD : braking || (alarm && blink) ? BRAKE_ON : on ? BRAKE_OFF : TAIL_DARK;
  rig.reverse.forEach((r, i) => {
    const dead = lampBroken(v, r.position.x, -1);
    const off = rig.reverseOff[i];
    if (off) r.material = reversing && !dead ? rig.reverseOn : off;
    else r.visible = reversing && !dead;
  });
  // Indicators in a smashed lamp cluster don't blink.
  for (const b of rig.blinkL) b.visible = bl && !lampBroken(v, b.position.x, b.position.z);
  for (const b of rig.blinkR) b.visible = br && !lampBroken(v, b.position.x, b.position.z);
  return on && !frontDead;
}


/** Where a car's headlight beam starts, in body space. */
export function beamOrigin(m: VehicleModel): THREE.Vector3 | null {
  return (m.body.userData.lampRig as Rig | undefined)?.front ?? null;
}

/**
 * Real headlight beams for the few cars nearest the camera (and yours first). A fixed
 * set of spotlights, moved between cars and faded, so the light count never changes.
 */
export class HeadlightPool {
  private lights: THREE.SpotLight[] = [];
  private ids: number[] = [];
  private fade: number[] = [];
  private cand: { id: number; score: number; x: number; y: number; z: number; h: number }[] = [];
  private n = 0;

  constructor(scene: THREE.Scene, count: number) {
    for (let i = 0; i < count; i++) {
      const l = new THREE.SpotLight(0xfff1dc, 0, 48, 0.55, 0.65, 1.6);
      l.castShadow = false;
      scene.add(l);
      scene.add(l.target);
      this.lights.push(l);
      this.ids.push(-1);
      this.fade.push(0);
    }
    for (let i = 0; i < 24; i++) this.cand.push({ id: -1, score: 0, x: 0, y: 0, z: 0, h: 0 });
  }

  begin(): void {
    this.n = 0;
  }

  /** A car with its headlights on: world position of its lamps, heading, and how much we want it lit (lower = more). */
  offer(id: number, x: number, y: number, z: number, heading: number, score: number): void {
    if (!this.lights.length) return;
    let i = this.n;
    if (i >= this.cand.length) {
      // Full: replace the worst if this one is better.
      let worst = 0;
      for (let k = 1; k < this.cand.length; k++) if (this.cand[k].score > this.cand[worst].score) worst = k;
      if (this.cand[worst].score <= score) return;
      i = worst;
    } else this.n++;
    const c = this.cand[i];
    c.id = id;
    c.score = score;
    c.x = x;
    c.y = y;
    c.z = z;
    c.h = heading;
  }

  commit(dt: number): void {
    const want = this.cand.slice(0, this.n).sort((a, b) => a.score - b.score).slice(0, this.lights.length);
    const k = Math.min(1, dt * 5);
    for (let i = 0; i < this.lights.length; i++) {
      const l = this.lights[i];
      let c = want.find((w) => w.id === this.ids[i]);
      if (!c && this.fade[i] <= 0.02) {
        // Free: take a wanted car no light has.
        c = want.find((w) => !this.ids.includes(w.id));
        if (c) this.ids[i] = c.id;
        else this.ids[i] = -1;
      }
      this.fade[i] += ((c ? 1 : 0) - this.fade[i]) * k;
      if (c) {
        const fx = Math.sin(c.h);
        const fz = Math.cos(c.h);
        l.position.set(c.x, c.y, c.z);
        l.target.position.set(c.x + fx * 16, c.y - 1.4, c.z + fz * 16);
        l.target.updateMatrixWorld();
      }
      l.intensity = this.ids[i] >= 0 ? 220 * this.fade[i] : 0;
    }
  }
}
