/**
 * Blood (render-only, every quality; pooled, no per-frame allocation): a brief dark-red mist and a
 * few droplets along the shot at each hit, small spots where the droplets land, and a pool that
 * spreads slowly under a body. Kept understated: dark, matte-wet, small, fading.
 */
import * as THREE from 'three';
import { poolRadius, sprayVelocities } from './woundFx';
import { bloodLook } from '../systems/settings';

const DROPS = 160;
const MIST = 24;
const SPOTS = 240;
const POOLS = 48;
const DROPS_PER_HIT = 9;
/** Reduced / Off: stains are a dark brown-grey, not red. */
const STAIN_DARK = new THREE.Color(0x1c1a18);

export type GroundFn = (x: number, z: number, y: number) => number;

/** Soft, slightly irregular round blot (alpha), drawn once. */
function blotTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.translate(32, 32);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const r = 6 + ((i * 37) % 9);
    const grad = g.createRadialGradient(Math.cos(a) * 9, Math.sin(a) * 9, 0, Math.cos(a) * 9, Math.sin(a) * 9, r + 12);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.7, 'rgba(255,255,255,0.9)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(Math.cos(a) * 9, Math.sin(a) * 9, r + 12, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  return t;
}

export class BloodFx {
  readonly group = new THREE.Group();
  private drops: THREE.InstancedMesh;
  private mist: THREE.InstancedMesh;
  private spots: THREE.InstancedMesh;
  private pools: THREE.InstancedMesh;
  // droplets: position, velocity, life
  private dp = new Float32Array(DROPS * 3);
  private dv = new Float32Array(DROPS * 3);
  private dl = new Float32Array(DROPS);
  private dNext = 0;
  // mist puffs: position, age, direction
  private mp = new Float32Array(MIST * 3);
  private md = new Float32Array(MIST * 2);
  private ma = new Float32Array(MIST).fill(9);
  private mNext = 0;
  // spots on the ground: position, size, age
  private sp = new Float32Array(SPOTS * 3);
  private ss = new Float32Array(SPOTS);
  private sa = new Float32Array(SPOTS).fill(999);
  private sNext = 0;
  // pools under bodies: key, position, age
  private pk = new Int32Array(POOLS).fill(-1);
  private pp = new Float32Array(POOLS * 3);
  private pa = new Float32Array(POOLS);
  private pSeen = new Uint8Array(POOLS);
  private vel = new Float32Array(DROPS_PER_HIT * 3);
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  /** The player's blood setting (settings.ts): how much spray, how big, pools, stain colour. */
  private look = bloodLook('full');
  private mats: { m: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial; red: number }[] = [];

  constructor() {
    const dropMat = new THREE.MeshStandardMaterial({ color: 0x4a0508, roughness: 0.3 });
    this.drops = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), dropMat, DROPS);
    const mistMat = new THREE.MeshBasicMaterial({ color: 0x3a0306, transparent: true, opacity: 0.42, depthWrite: false });
    this.mist = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), mistMat, MIST);
    const blot = blotTexture();
    // Decals lie a few mm over the ground: the slope-scaled offset alone is ~0 seen from above, and
    // far off the depth buffer can't tell 8 mm apart, so they faded in and out with distance. The
    // units term pushes them forward by a fixed number of depth steps at any range.
    const spotMat = new THREE.MeshStandardMaterial({ color: 0x3a0306, roughness: 0.35, alphaMap: blot, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 });
    this.spots = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), spotMat, SPOTS);
    const poolMat = new THREE.MeshStandardMaterial({ color: 0x320205, roughness: 0.12, metalness: 0.05, alphaMap: blot, transparent: true, opacity: 0.92, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8 });
    this.pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), poolMat, POOLS);
    for (const im of [this.drops, this.mist, this.spots, this.pools]) {
      im.frustumCulled = false;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.count = 0;
      this.group.add(im);
    }
    this.pools.renderOrder = 1;
    this.spots.renderOrder = 2;
    this.mats = [dropMat, mistMat, spotMat, poolMat].map((m) => ({ m, red: m.color.getHex() }));
  }

  /**
   * Full / Reduced / Off (settings.ts bloodLook): fewer, smaller drops; reduced and off leave no pools
   * and darker, brown-grey stains rather than red. Only colours change (no new shaders).
   */
  setLook(look: ReturnType<typeof bloodLook>): void {
    this.look = look;
    const c = new THREE.Color();
    for (const { m, red } of this.mats) m.color.copy(c.setHex(red).lerp(STAIN_DARK, look.dark * 0.85));
    if (look.spray <= 0) {
      this.dl.fill(0);
      this.ma.fill(9);
      this.sa.fill(999);
    }
  }

  /**
   * A round hit someone at (x, y, z), travelling (dx, dz). `strength` ~1 for a handgun round, more
   * for heavy weapons.
   */
  hit(x: number, y: number, z: number, dx: number, dz: number, strength = 1): void {
    if (this.look.spray <= 0) return;
    const drops = Math.max(1, Math.round(DROPS_PER_HIT * this.look.spray));
    strength *= this.look.size;
    const l = Math.sqrt(dx * dx + dz * dz) || 1;
    dx /= l;
    dz /= l;
    sprayVelocities(DROPS_PER_HIT, dx, dz, strength, Math.random, this.vel);
    for (let i = 0; i < drops; i++) {
      const k = this.dNext;
      this.dNext = (this.dNext + 1) % DROPS;
      this.dp[k * 3] = x + dx * 0.08;
      this.dp[k * 3 + 1] = y;
      this.dp[k * 3 + 2] = z + dz * 0.08;
      this.dv[k * 3] = this.vel[i * 3];
      this.dv[k * 3 + 1] = this.vel[i * 3 + 1];
      this.dv[k * 3 + 2] = this.vel[i * 3 + 2];
      this.dl[k] = 1.6;
    }
    for (let b = this.look.spray < 1 ? 1 : 0; b < 2; b++) {
      const back = b === 0;
      const k = this.mNext;
      this.mNext = (this.mNext + 1) % MIST;
      const o = back ? -0.06 : 0.12;
      this.mp[k * 3] = x + dx * o;
      this.mp[k * 3 + 1] = y;
      this.mp[k * 3 + 2] = z + dz * o;
      this.md[k * 2] = dx * (back ? -0.4 : 1) * strength;
      this.md[k * 2 + 1] = dz * (back ? -0.4 : 1) * strength;
      this.ma[k] = back ? 0.02 : 0;
    }
  }

  private spot(x: number, y: number, z: number, size: number): void {
    const k = this.sNext;
    this.sNext = (this.sNext + 1) % SPOTS;
    this.sp[k * 3] = x;
    this.sp[k * 3 + 1] = y + 0.012;
    this.sp[k * 3 + 2] = z;
    this.ss[k] = size;
    this.sa[k] = 0;
  }

  /** Call before listing the bodies this frame. */
  beginPools(): void {
    this.pSeen.fill(0);
  }
  /**
   * A body that's bleeding out here (key: a stable id), dead for `age` seconds (the sim's deadTime, so
   * the pool's size never restarts). List every such body every frame, near or far: pools of bodies
   * not listed this frame go. When all slots are taken, a new body gets none until one frees
   * up (it used to take the oldest's slot, and two bodies swapped a slot back and forth: flicker).
   */
  pool(key: number, x: number, y: number, z: number, age: number): void {
    if (!this.look.pools) return;
    let k = -1;
    for (let i = 0; i < POOLS; i++) if (this.pk[i] === key) k = i;
    if (k < 0) {
      // a free slot (slots of bodies that are gone free up at the end of the frame)
      for (let i = 0; i < POOLS && k < 0; i++) if (this.pk[i] < 0) k = i;
      if (k < 0) return;
      this.pk[k] = key;
    }
    this.pSeen[k] = 1;
    this.pp[k * 3] = x;
    this.pp[k * 3 + 1] = y + 0.008;
    this.pp[k * 3 + 2] = z;
    this.pa[k] = age;
  }

  update(dt: number, ground: GroundFn): void {
    const m = this.m;
    // droplets
    let n = 0;
    for (let k = 0; k < DROPS; k++) {
      if (this.dl[k] <= 0) continue;
      this.dl[k] -= dt;
      const o = k * 3;
      this.dv[o + 1] -= 9.8 * dt;
      const px = this.dp[o] + this.dv[o] * dt, py = this.dp[o + 1] + this.dv[o + 1] * dt, pz = this.dp[o + 2] + this.dv[o + 2] * dt;
      const gy = ground(px, pz, py + 0.5);
      if (py <= gy || this.dl[k] <= 0) {
        if (py <= gy + 0.05) this.spot(px, gy, pz, (0.035 + ((k * 7) % 5) * 0.01) * this.look.size);
        this.dl[k] = 0;
        continue;
      }
      this.dp[o] = px;
      this.dp[o + 1] = py;
      this.dp[o + 2] = pz;
      const r = (0.008 + (k % 3) * 0.004) * (0.5 + 0.5 * this.look.size);
      m.makeScale(r, r * 1.6, r).setPosition(px, py, pz);
      this.drops.setMatrixAt(n++, m);
    }
    this.drops.count = n;
    if (n) this.drops.instanceMatrix.needsUpdate = true;
    // mist: a quick puff that drifts with the shot and thins out
    n = 0;
    for (let k = 0; k < MIST; k++) {
      if (this.ma[k] > 0.32) continue;
      this.ma[k] += dt;
      const a = this.ma[k];
      const o = k * 3;
      const r = (0.04 + a * 0.55) * this.look.size;
      const fade = Math.max(0, 1 - a / 0.32);
      this.v.set(this.mp[o] + this.md[k * 2] * a * 1.5, this.mp[o + 1] - a * 0.2, this.mp[o + 2] + this.md[k * 2 + 1] * a * 1.5);
      m.compose(this.v, this.q.identity(), this.s.set(r, r * 0.8, r).multiplyScalar(0.4 + 0.6 * fade));
      this.mist.setMatrixAt(n++, m);
    }
    this.mist.count = n;
    if (n) this.mist.instanceMatrix.needsUpdate = true;
    // spots: stay a while, then fade by shrinking
    let any = false;
    for (let k = 0; k < SPOTS; k++) if (this.sa[k] < 60) {
      this.sa[k] += dt;
      any = true;
    }
    if (any || this.spots.count) {
      n = 0;
      for (let k = 0; k < SPOTS; k++) {
        if (this.sa[k] >= 60) continue;
        const size = this.ss[k] * Math.min(1, this.sa[k] * 8) * (this.sa[k] > 45 ? (60 - this.sa[k]) / 15 : 1);
        this.v.set(this.sp[k * 3], this.sp[k * 3 + 1], this.sp[k * 3 + 2]);
        m.compose(this.v, this.flat, this.s.set(size, size, 1));
        this.spots.setMatrixAt(n++, m);
      }
      this.spots.count = n;
      this.spots.instanceMatrix.needsUpdate = true;
    }
    // pools
    n = 0;
    for (let k = 0; k < POOLS; k++) {
      if (this.pk[k] < 0) continue;
      if (!this.pSeen[k]) {
        this.pk[k] = -1;
        continue;
      }
      const r = poolRadius(this.pa[k]) * 2;
      this.v.set(this.pp[k * 3], this.pp[k * 3 + 1], this.pp[k * 3 + 2]);
      m.compose(this.v, this.flat, this.s.set(r, r * 0.85, 1));
      this.pools.setMatrixAt(n++, m);
    }
    this.pools.count = n;
    if (n) this.pools.instanceMatrix.needsUpdate = true;
  }
}
