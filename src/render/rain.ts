/**
 * Rain (renderer only; Math.random is fine). Streaks in a box around the camera, in
 * world space, that:
 * - stop at whatever is above the ground where they fall (roofs, bridge decks, the
 *   water), so there's no rain inside buildings or under bridges;
 * - are never drawn inside a building's footprint under its roof, nor over the building the camera
 *   is in (rainCover.ts), so from a room you see it rain outside the door and nowhere else;
 * - are hidden altogether while the camera is in the metro;
 * - slant with the wind and with the camera's own motion (rain streaks at you when
 *   you drive into it);
 * - splash where they land close to the camera.
 */
import * as THREE from 'three';
import type { City } from '../world/city';
import { rainFloor, upwind } from './rainFloor';
import { RainCover } from './rainCover';
import { ROOF_DECK } from '../world/roofs';

const N = 2200;
const HALF = 35;
const SPLASHES = 400;
const FALL = 26;

export class RainFx {
  readonly group = new THREE.Group();
  private lines: THREE.LineSegments;
  private splash: THREE.Points;
  private px = new Float32Array(N);
  private py = new Float32Array(N);
  private pz = new Float32Array(N);
  /** Height where each drop stops (roof, deck, water or ground). */
  private floor = new Float32Array(N);
  private sx = new Float32Array(SPLASHES * 3);
  private sv = new Float32Array(SPLASHES * 3);
  private sl = new Float32Array(SPLASHES);
  private nextSplash = 0;
  private filled = false;
  private camPrev = new THREE.Vector3();
  private camVel = new THREE.Vector3();
  private fade = 0;
  private tmpV = new THREE.Vector3();
  /** Roof heights round the camera: no streak in a room. */
  private cover: RainCover;

  constructor(private readonly city: City) {
    this.cover = new RainCover(city.buildings, ROOF_DECK);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 6), 3));
    this.lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xaab4c4, transparent: true, opacity: 0, depthWrite: false }));
    this.lines.frustumCulled = false;
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(this.sx, 3));
    sg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(SPLASHES * 3), 3));
    this.splash = new THREE.Points(
      sg,
      new THREE.PointsMaterial({ size: 0.07, vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }),
    );
    this.splash.frustumCulled = false;
    for (let i = 0; i < SPLASHES; i++) this.sx[i * 3 + 1] = -1e4;
    this.group.add(this.lines, this.splash);
    this.group.visible = false;
  }

  /** Where a drop at (x, z) stops: the roof of a building, a bridge deck, the water, or the drawn ground. */
  private floorAt(x: number, z: number): number {
    return rainFloor(this.city, x, z);
  }

  /** Wind the drops are being blown along by (m/s), for aiming new drops at their landing spot. */
  private windX = 0;
  private windZ = 0;

  /**
   * A new drop at height y: its landing spot is picked first and the drop starts upwind of it, so it
   * stops on what is really under where it comes down (a drop that kept the floor of where it started
   * splashed in mid air at roof height once the wind had carried it out over the street).
   */
  private spawn(i: number, cam: THREE.Vector3, y: number, leadX: number, leadZ: number): void {
    const x = cam.x + leadX + (Math.random() - 0.5) * HALF * 2;
    const z = cam.z + leadZ + (Math.random() - 0.5) * HALF * 2;
    const floor = this.floorAt(x, z);
    const u = upwind(y, floor, this.windX, this.windZ, FALL);
    this.px[i] = x + u.dx;
    this.pz[i] = z + u.dz;
    this.py[i] = y;
    this.floor[i] = floor;
  }

  private addSplash(x: number, y: number, z: number): void {
    for (let k = 0; k < 2; k++) {
      const i = this.nextSplash;
      this.nextSplash = (this.nextSplash + 1) % SPLASHES;
      this.sx[i * 3] = x;
      this.sx[i * 3 + 1] = y + 0.02;
      this.sx[i * 3 + 2] = z;
      const a = Math.random() * Math.PI * 2;
      this.sv[i * 3] = Math.cos(a) * 0.9;
      this.sv[i * 3 + 1] = 1.2 + Math.random() * 0.8;
      this.sv[i * 3 + 2] = Math.sin(a) * 0.9;
      this.sl[i] = 0.18 + Math.random() * 0.08;
    }
  }

  /**
   * `amount` 0..1 (rain intensity), `hidden` whether the camera is underground (the metro),
   * `wind` (m/s, x/z) pushes and slants the drops, `inside` the building the camera is in (-1: none).
   */
  update(dt: number, cam: THREE.Vector3, amount: number, hidden: boolean, windX: number, windZ: number, inside = -1): void {
    // Camera velocity (smoothed; a jump cut resets it).
    if (dt > 0) {
      const vx = (cam.x - this.camPrev.x) / dt;
      const vy = (cam.y - this.camPrev.y) / dt;
      const vz = (cam.z - this.camPrev.z) / dt;
      if (Math.hypot(vx, vy, vz) > 90) this.camVel.set(0, 0, 0);
      else this.camVel.lerp(this.tmpV.set(vx, vy, vz), Math.min(1, dt * 6));
    }
    this.camPrev.copy(cam);
    this.windX = windX;
    this.windZ = windZ;
    this.fade += ((hidden ? 0 : 1) - this.fade) * Math.min(1, dt * 8);
    const show = amount > 0.02 && this.fade > 0.02;
    this.group.visible = show;
    if (!show) {
      this.filled = false;
      return;
    }
    (this.lines.material as THREE.LineBasicMaterial).opacity = 0.35 * amount * this.fade;
    this.cover.update(cam.x, cam.z, inside);
    const cover = this.cover;
    // Lead the box a little the way the camera moves, so there's rain ahead when driving.
    const leadX = this.camVel.x * 0.6;
    const leadZ = this.camVel.z * 0.6;
    if (!this.filled) {
      for (let i = 0; i < N; i++) this.spawn(i, cam, cam.y - 6 + Math.random() * 42, leadX, leadZ);
      this.filled = true;
    }
    // Streak direction: the drop's velocity relative to the camera.
    const rx = windX - this.camVel.x;
    const ry = -FALL - this.camVel.y;
    const rz = windZ - this.camVel.z;
    const rl = Math.hypot(rx, ry, rz) || 1;
    const len = Math.min(2.2, 0.7 * (rl / FALL));
    const tx = (-rx / rl) * len;
    const ty = (-ry / rl) * len;
    const tz = (-rz / rl) * len;
    const pos = this.lines.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const fall = FALL * dt;
    const close2 = 22 * 22;
    let splashes = 0;
    const maxSplash = Math.ceil(40 * amount);
    for (let i = 0; i < N; i++) {
      let x = this.px[i] + windX * dt;
      let z = this.pz[i] + windZ * dt;
      let y = this.py[i] - fall;
      // Left the box (the camera moved): wrap to the far side.
      const ox = x - (cam.x + leadX);
      const oz = z - (cam.z + leadZ);
      if (ox > HALF || ox < -HALF || oz > HALF || oz < -HALF) {
        if (ox > HALF) x -= HALF * 2;
        else if (ox < -HALF) x += HALF * 2;
        if (oz > HALF) z -= HALF * 2;
        else if (oz < -HALF) z += HALF * 2;
        if (Math.abs(x - cam.x - leadX) > HALF || Math.abs(z - cam.z - leadZ) > HALF) {
          x = cam.x + leadX + (Math.random() - 0.5) * HALF * 2;
          z = cam.z + leadZ + (Math.random() - 0.5) * HALF * 2;
        }
        this.floor[i] = this.floorAt(x, z);
      }
      // Landed: on what is under it now (the wind or a gust may have carried it off its aim, e.g. off a roof).
      if (y < this.floor[i] && y >= cam.y - 12) {
        const f = this.floorAt(x, z);
        if (f < y - 0.05) this.floor[i] = f;
      }
      if (y < this.floor[i] || y < cam.y - 12) {
        // Landed: a splash if it's near the camera, then back up top.
        if (y >= cam.y - 12 && splashes < maxSplash && (x - cam.x) ** 2 + (z - cam.z) ** 2 < close2 && cover.open(x, this.floor[i], z)) {
          this.addSplash(x, this.floor[i], z);
          splashes++;
        }
        this.spawn(i, cam, Math.max(cam.y + 26, this.floor[i] + 1) + Math.random() * 10, leadX, leadZ);
        x = this.px[i];
        z = this.pz[i];
        y = this.py[i];
      }
      this.px[i] = x;
      this.py[i] = y;
      this.pz[i] = z;
      const j = i * 6;
      // Above its floor and not in a building: draw it (hidden drops sit far below).
      const vis = y > this.floor[i] && cover.open(x, y, z) && cover.open(x + tx, y + ty, z + tz);
      arr[j] = x;
      arr[j + 1] = vis ? y : -1e4;
      arr[j + 2] = z;
      arr[j + 3] = x + tx;
      arr[j + 4] = vis ? Math.max(this.floor[i], y + ty) : -1e4;
      arr[j + 5] = z + tz;
    }
    pos.needsUpdate = true;
    // Splashes: a couple of droplets thrown up, falling back, fading.
    const sp = this.splash.geometry.getAttribute('position') as THREE.BufferAttribute;
    const col = this.splash.geometry.getAttribute('color') as THREE.BufferAttribute;
    const ca = col.array as Float32Array;
    for (let i = 0; i < SPLASHES; i++) {
      if (this.sl[i] <= 0) {
        ca[i * 3] = ca[i * 3 + 1] = ca[i * 3 + 2] = 0;
        continue;
      }
      this.sl[i] -= dt;
      this.sv[i * 3 + 1] -= 9.8 * dt;
      this.sx[i * 3] += this.sv[i * 3] * dt;
      this.sx[i * 3 + 1] += this.sv[i * 3 + 1] * dt;
      this.sx[i * 3 + 2] += this.sv[i * 3 + 2] * dt;
      const b = Math.max(0, this.sl[i] / 0.26) * 0.7 * amount;
      ca[i * 3] = b * 0.75;
      ca[i * 3 + 1] = b * 0.8;
      ca[i * 3 + 2] = b * 0.9;
    }
    sp.needsUpdate = true;
    col.needsUpdate = true;
  }
}
