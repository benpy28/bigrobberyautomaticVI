/**
 * Ultra gunfire effects (render-only; may use Math.random):
 *  - muzzle flashes per weapon at the real muzzle of the gun in someone's hands (weaponsHD.heldGuns):
 *    a short star-shaped front flash, a flame cone along the bore, side jets from a muzzle brake,
 *    a launcher's back-blast, a brief light and a wisp of smoke;
 *  - ejected cases (brass, shotgun shells) that tumble, bounce and lie on the ground for a while;
 *  - impacts: hot sparks streaking off, a puff of dust and a bullet hole on the wall or the street.
 */
import * as THREE from 'three';
import type { Simulation, Spark, Tracer } from '../game/simulation';
import { heldGuns } from './weaponsHD';
import type { HeldGun, HeldId } from './weaponsHD';

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Front view of a muzzle flash: a hot core with uneven prongs. */
function starTexture(): THREE.CanvasTexture {
  return canvasTex(128, 128, (g) => {
    g.translate(64, 64);
    g.globalCompositeOperation = 'lighter';
    const n = 5;
    for (let i = 0; i < n * 2; i++) {
      const a = (i / (n * 2)) * Math.PI * 2 + (i % 2 ? 0.2 : 0);
      const len = (i % 2 ? 26 : 60) * (0.75 + ((i * 37) % 10) / 40);
      const w = i % 2 ? 4 : 7;
      g.save();
      g.rotate(a);
      const gr = g.createLinearGradient(0, 0, len, 0);
      gr.addColorStop(0, 'rgba(255,240,210,0.95)');
      gr.addColorStop(0.4, 'rgba(255,170,70,0.55)');
      gr.addColorStop(1, 'rgba(255,90,20,0)');
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(0, -w);
      g.quadraticCurveTo(len * 0.4, -w * 0.7, len, 0);
      g.quadraticCurveTo(len * 0.4, w * 0.7, 0, w);
      g.fill();
      g.restore();
    }
    const core = g.createRadialGradient(0, 0, 0, 0, 0, 30);
    core.addColorStop(0, 'rgba(255,255,245,1)');
    core.addColorStop(0.3, 'rgba(255,225,160,0.85)');
    core.addColorStop(1, 'rgba(255,120,30,0)');
    g.fillStyle = core;
    g.beginPath();
    g.arc(0, 0, 30, 0, Math.PI * 2);
    g.fill();
  });
}

/** Side view of the flame leaving the bore (muzzle at the bottom, along +y of the texture). */
function flameTexture(): THREE.CanvasTexture {
  return canvasTex(64, 128, (g) => {
    g.globalCompositeOperation = 'lighter';
    const lobe = (cy: number, ry: number, rx: number, a: number) => {
      g.save();
      g.translate(32, 128 - cy);
      g.scale(rx / ry, 1);
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, ry);
      gr.addColorStop(0, `rgba(255,236,190,${a})`);
      gr.addColorStop(0.45, `rgba(255,160,60,${a * 0.6})`);
      gr.addColorStop(1, 'rgba(255,80,10,0)');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(0, 0, ry, 0, Math.PI * 2);
      g.fill();
      g.restore();
    };
    lobe(14, 16, 12, 1);
    lobe(42, 30, 16, 0.75);
    lobe(80, 34, 13, 0.45);
    lobe(108, 18, 8, 0.25);
  });
}

/** A bullet hole: a dark pit, a ring of chipped surface and a soft scorch. */
function holeTexture(): THREE.CanvasTexture {
  return canvasTex(64, 64, (g) => {
    g.translate(32, 32);
    const sc = g.createRadialGradient(0, 0, 0, 0, 0, 31);
    sc.addColorStop(0, 'rgba(0,0,0,0.55)');
    sc.addColorStop(0.5, 'rgba(0,0,0,0.18)');
    sc.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = sc;
    g.fillRect(-32, -32, 64, 64);
    g.fillStyle = 'rgba(0,0,0,0.35)';
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + ((i * 7) % 3) * 0.2;
      const r = 8 + ((i * 13) % 7);
      g.beginPath();
      g.moveTo(Math.cos(a - 0.15) * 5, Math.sin(a - 0.15) * 5);
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      g.lineTo(Math.cos(a + 0.15) * 5, Math.sin(a + 0.15) * 5);
      g.fill();
    }
    g.fillStyle = 'rgba(0,0,0,0.95)';
    g.beginPath();
    g.arc(0, 0, 5.5, 0, Math.PI * 2);
    g.fill();
  });
}

function softTexture(): THREE.CanvasTexture {
  return canvasTex(64, 64, (g) => {
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.4)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  });
}

/** Per weapon: star size, flame length, flame width, light, smoke, brake jets. */
const FLASH: Record<HeldId, [number, number, number, number, number, number]> = {
  pistol: [0.15, 0.2, 0.09, 22, 0.25, 0],
  revolver: [0.3, 0.34, 0.17, 40, 0.5, 0],
  smg: [0.11, 0.16, 0.07, 18, 0.15, 0],
  shotgun: [0.32, 0.42, 0.2, 45, 0.7, 0],
  autoshotgun: [0.28, 0.36, 0.17, 40, 0.5, 0],
  rifle: [0.16, 0.26, 0.09, 30, 0.25, 0],
  lmg: [0.2, 0.3, 0.11, 32, 0.3, 0],
  sniper: [0.2, 0.18, 0.1, 55, 0.9, 1],
  launcher: [0.34, 0.3, 0.24, 60, 1.6, 0],
  minigun: [0.13, 0.2, 0.08, 26, 0.12, 0],
  bat: [0, 0, 0, 0, 0, 0],
  knife: [0, 0, 0, 0, 0, 0],
};

interface Flash {
  root: THREE.Object3D;
  star: THREE.Sprite;
  cone: THREE.Mesh;
  jets: THREE.Mesh;
  life: number;
  max: number;
}

interface Casing {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  q: THREE.Quaternion;
  w: THREE.Vector3;
  r: number; len: number;
  shell: boolean;
  delay: number;
  age: number;
  rest: boolean;
}

interface Streak {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number; max: number;
}

interface Puff {
  sprite: THREE.Sprite;
  vx: number; vy: number; vz: number;
  life: number; max: number;
  grow: number; alpha: number;
}

const MAX_CASES = 160;
const MAX_STREAKS = 220;
const MAX_HOLES = 360;

export class GunEffectsHD {
  readonly group = new THREE.Group();
  private flashes: Flash[] = [];
  private flashIdx = 0;
  private cases: Casing[] = [];
  private brass: THREE.InstancedMesh;
  private shells: THREE.InstancedMesh;
  private streaks: Streak[] = [];
  private streakMesh: THREE.InstancedMesh;
  private holes: THREE.InstancedMesh;
  private holeIdx = 0;
  private holeCount = 0;
  private puffs: Puff[] = [];
  private smokeMat: THREE.SpriteMaterial;
  private seenTracers = new WeakSet<Tracer>();
  private seenSparks = new WeakSet<Spark>();
  private light = 0;
  private lightPos = new THREE.Vector3();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();

  constructor() {
    const star = starTexture();
    const flame = flameTexture();
    const cone = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    const coneGeo = mergeCross(cone);
    const jet = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    const jetGeo = mergeJets(jet);
    for (let i = 0; i < 14; i++) {
      const root = new THREE.Object3D();
      const sm = new THREE.SpriteMaterial({ map: star, color: new THREE.Color(3.2, 2.4, 1.5), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
      const s = new THREE.Sprite(sm);
      const cm = new THREE.MeshBasicMaterial({ map: flame, color: new THREE.Color(3, 2.1, 1.2), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide });
      const c = new THREE.Mesh(coneGeo, cm);
      const j = new THREE.Mesh(jetGeo, cm);
      c.frustumCulled = j.frustumCulled = s.frustumCulled = false;
      root.add(s, c, j);
      root.visible = false;
      this.group.add(root);
      this.flashes.push({ root, star: s, cone: c, jets: j, life: 0, max: 1 });
    }
    // cases: a unit cylinder scaled per case
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 10);
    this.brass = new THREE.InstancedMesh(cyl, new THREE.MeshStandardMaterial({ color: 0xc39a48, metalness: 1, roughness: 0.3 }), MAX_CASES);
    const shellGeo = shellGeometry();
    this.shells = new THREE.InstancedMesh(shellGeo, new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.35, roughness: 0.45 }), MAX_CASES);
    for (const im of [this.brass, this.shells]) {
      im.frustumCulled = false;
      im.castShadow = true;
      im.count = 0;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(im);
    }
    // spark streaks: thin boxes stretched along their velocity
    const sg = new THREE.BoxGeometry(1, 1, 1).translate(0, 0, -0.5);
    this.streakMesh = new THREE.InstancedMesh(sg, new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 2.4, 0.9), toneMapped: false }), MAX_STREAKS);
    this.streakMesh.frustumCulled = false;
    this.streakMesh.count = 0;
    this.streakMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.streakMesh);
    // bullet holes
    const hm = new THREE.MeshBasicMaterial({ map: holeTexture(), color: 0x15120f, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.holes = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), hm, MAX_HOLES);
    this.holes.frustumCulled = false;
    this.holes.count = 0;
    this.holes.renderOrder = 1;
    this.group.add(this.holes);
    this.smokeMat = new THREE.SpriteMaterial({ map: softTexture(), color: 0x8a8a8a, transparent: true, depthWrite: false, opacity: 0.3 });
  }

  /** Brightest muzzle flash this frame (for the shared point light). */
  get flashLight(): { intensity: number; pos: THREE.Vector3 } {
    return { intensity: this.light, pos: this.lightPos };
  }

  update(sim: Simulation, dt: number): void {
    // ---- new shots: match each new tracer to the gun it came from
    const fired = new Set<HeldGun>();
    for (const t of sim.tracers) {
      if (this.seenTracers.has(t)) continue;
      this.seenTracers.add(t);
      let best: HeldGun | null = null;
      let bd = 2.6 * 2.6;
      for (const g of heldGuns) {
        const d = (g.mx - t.ax) ** 2 + (g.my - t.ay) ** 2 + (g.mz - t.az) ** 2;
        if (d < bd) {
          bd = d;
          best = g;
        }
      }
      if (best) {
        if (fired.has(best)) continue; // shotgun pellets: one flash
        fired.add(best);
        this.shot(best);
      } else {
        // a gun we don't draw (a cop shooting from a car, the helicopter): a generic flash
        const dx = t.bx - t.ax, dy = t.by - t.ay, dz = t.bz - t.az;
        const l = Math.hypot(dx, dy, dz) || 1;
        this.flash('rifle', t.ax, t.ay, t.az, dx / l, dy / l, dz / l, 0, 1, 0, 1, 0, 0, 0.7);
      }
    }
    // ---- impacts
    for (const sp of sim.sparks) {
      if (this.seenSparks.has(sp)) continue;
      this.seenSparks.add(sp);
      let dir: THREE.Vector3 | null = null;
      for (const t of sim.tracers) {
        if (Math.abs(t.bx - sp.x) + Math.abs(t.by - sp.y) + Math.abs(t.bz - sp.z) < 0.02) {
          dir = new THREE.Vector3(t.bx - t.ax, t.by - t.ay, t.bz - t.az).normalize();
          break;
        }
      }
      this.impact(sim, sp, dir);
    }
    this.stepFlashes(dt);
    this.stepCases(sim, dt);
    this.stepStreaks(dt);
    this.stepPuffs(dt);
  }

  // ------------------------------------------------------------ shots

  private shot(g: HeldGun): void {
    this.flash(g.id, g.mx, g.my, g.mz, g.fx, g.fy, g.fz, g.ux, g.uy, g.uz, g.lx, g.ly, g.lz, 1);
    const kind = g.id === 'shotgun' || g.id === 'autoshotgun' ? 'shell' : g.id === 'sniper' ? 'big' : g.id === 'pistol' || g.id === 'smg' ? 'pistol' : g.id === 'revolver' || g.id === 'launcher' ? null : 'rifle';
    if (!kind) return;
    // thrown out of the right side, up and a little back (down for the belt-fed guns)
    const down = g.id === 'lmg' || g.id === 'minigun';
    const side = down ? 0.8 : 2.6 + Math.random() * 1.2;
    const up = down ? -1.2 : 1.6 + Math.random() * 1.0;
    const back = down ? 0.1 : 0.6 + Math.random() * 0.5;
    const c: Casing = {
      x: g.ex, y: g.ey, z: g.ez,
      vx: -g.lx * side + g.ux * up - g.fx * back,
      vy: -g.ly * side + g.uy * up - g.fy * back,
      vz: -g.lz * side + g.uz * up - g.fz * back,
      q: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(g.fx, g.fy, g.fz)),
      w: new THREE.Vector3((Math.random() - 0.5) * 40, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 40),
      r: kind === 'shell' ? 0.0105 : kind === 'big' ? 0.0105 : 0.0048,
      len: kind === 'shell' ? 0.066 : kind === 'big' ? 0.099 : kind === 'pistol' ? 0.019 : 0.045,
      shell: kind === 'shell',
      delay: g.id === 'shotgun' ? 0.3 : 0,
      age: 0,
      rest: false,
    };
    if (this.cases.length >= MAX_CASES) this.cases.shift();
    this.cases.push(c);
  }

  /** Show a flash at a muzzle pointing along f (u: gun up, l: gun left); k scales it. */
  private flash(id: HeldId, x: number, y: number, z: number, fx: number, fy: number, fz: number, ux: number, uy: number, uz: number, lx: number, ly: number, lz: number, k: number): void {
    const [star, len, wid, light, smoke, jets] = FLASH[id];
    if (!star) return;
    const fl = this.flashes[this.flashIdx];
    this.flashIdx = (this.flashIdx + 1) % this.flashes.length;
    const r = 0.75 + Math.random() * 0.5;
    fl.root.visible = true;
    fl.root.position.set(x, y, z);
    fl.life = fl.max = 0.045 + Math.random() * 0.02;
    fl.star.position.set(fx * 0.02, fy * 0.02, fz * 0.02);
    fl.star.scale.setScalar(star * r * k);
    fl.star.material.rotation = Math.random() * Math.PI * 2;
    fl.star.visible = Math.random() < 0.85;
    // the flame cone along the bore, rolled at random
    this.q.setFromUnitVectors(this.v.set(0, 1, 0), this.s.set(fx, fy, fz));
    fl.cone.quaternion.copy(this.q).multiply(new THREE.Quaternion().setFromAxisAngle(this.v.set(0, 1, 0), Math.random() * Math.PI));
    fl.cone.scale.set(wid * r * k, len * (0.7 + Math.random() * 0.6) * k, wid * r * k);
    // brake jets out of both sides (and a launcher's back-blast)
    fl.jets.visible = !!jets;
    if (jets) {
      this.m.makeBasis(this.v.set(lx, ly, lz), this.s.set(ux, uy, uz), new THREE.Vector3(fx, fy, fz));
      fl.jets.quaternion.setFromRotationMatrix(this.m);
      fl.jets.position.set(-fx * 0.04, -fy * 0.04, -fz * 0.04);
      fl.jets.scale.set(0.3 * r, 0.12, 0.12);
    }
    // light: the strongest flash wins
    const li = light * k * (0.8 + Math.random() * 0.4);
    if (li >= this.light) {
      this.light = li;
      this.lightPos.set(x + fx * 0.15, y + fy * 0.15, z + fz * 0.15);
    }
    // smoke
    if (smoke > 0) {
      const n = id === 'launcher' ? 1 : smoke > 0.4 ? 2 : 1;
      for (let i = 0; i < n; i++) this.puff(this.smokeMat, x + fx * 0.05, y + fy * 0.05, z + fz * 0.05, fx * 1.2 + (Math.random() - 0.5) * 0.3, fy * 1.2 + 0.25, fz * 1.2 + (Math.random() - 0.5) * 0.3, 0.8 + smoke, 0.08 + smoke * 0.12, 1.8, 0.18 + smoke * 0.12);
      if (id === 'launcher') {
        // back-blast: a cloud behind the shooter
        for (let i = 0; i < 6; i++) {
          const bx = x - fx * 1.25, by = y - fy * 1.25, bz = z - fz * 1.25;
          const sp = 3 + Math.random() * 4;
          this.puff(this.smokeMat, bx, by, bz, -fx * sp + (Math.random() - 0.5) * 2, -fy * sp + Math.random(), -fz * sp + (Math.random() - 0.5) * 2, 1.8 + Math.random(), 0.5, 1.6, 0.4);
        }
      }
    }
  }

  private stepFlashes(dt: number): void {
    for (const f of this.flashes) {
      if (!f.root.visible) continue;
      f.life -= dt;
      if (f.life <= 0) {
        f.root.visible = false;
        continue;
      }
      const a = Math.min(1, (f.life / f.max) * 1.6);
      f.star.material.opacity = a;
      (f.cone.material as THREE.MeshBasicMaterial).opacity = a;
    }
    this.light *= Math.exp(-dt * 60);
    if (this.light < 0.5) this.light = 0;
  }

  // ------------------------------------------------------------ cases

  private stepCases(sim: Simulation, dt: number): void {
    let nb = 0, ns = 0;
    const keep: Casing[] = [];
    const e = new THREE.Euler();
    const dq = new THREE.Quaternion();
    for (const c of this.cases) {
      c.age += dt;
      if (c.age > 14) continue;
      keep.push(c);
      if (c.age < c.delay) continue;
      if (!c.rest) {
        c.vy -= 9.8 * dt;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        c.z += c.vz * dt;
        e.set(c.w.x * dt, c.w.y * dt, c.w.z * dt);
        c.q.premultiply(dq.setFromEuler(e));
        const gy = sim.city.surfaceAt(c.x, c.z, c.y + 0.3) + c.r;
        if (c.y < gy) {
          c.y = gy;
          if (Math.abs(c.vy) < 0.8) {
            c.rest = true;
            // lie on its side, axis along the ground
            const yaw = Math.atan2(c.vx, c.vz) + Math.random();
            c.q.setFromEuler(e.set(Math.PI / 2, yaw, 0, 'YXZ'));
          } else {
            c.vy = -c.vy * 0.35;
            c.vx *= 0.5;
            c.vz *= 0.5;
            c.w.multiplyScalar(0.6);
          }
        }
      }
      this.m.compose(this.v.set(c.x, c.y, c.z), c.q, this.s.set(c.r, c.len, c.r));
      if (c.shell) this.shells.setMatrixAt(ns++, this.m);
      else this.brass.setMatrixAt(nb++, this.m);
    }
    this.cases = keep;
    this.brass.count = nb;
    this.shells.count = ns;
    this.brass.instanceMatrix.needsUpdate = true;
    this.shells.instanceMatrix.needsUpdate = true;
  }

  // ------------------------------------------------------------ impacts

  private impact(sim: Simulation, sp: Spark, dir: THREE.Vector3 | null): void {
    const g = sim.city.groundHeight(sp.x, sp.z);
    const n = new THREE.Vector3(0, 1, 0);
    const onGround = sp.y < g + 0.08;
    if (dir && !onGround) {
      // walls in the grid city face along x or z
      if (Math.abs(dir.x) > Math.abs(dir.z)) n.set(-Math.sign(dir.x), 0, 0);
      else n.set(0, 0, -Math.sign(dir.z));
    }
    // sparks: bounce off around the reflected direction
    const cnt = sp.big ? 16 : dir ? 7 : 4;
    const refl = dir ? dir.clone().addScaledVector(n, -2 * dir.dot(n)) : n.clone();
    for (let i = 0; i < cnt; i++) {
      if (this.streaks.length >= MAX_STREAKS) this.streaks.shift();
      const s = 3 + Math.random() * (sp.big ? 9 : 7);
      const rx = refl.x + (Math.random() - 0.5) * 1.4 + n.x * 0.5;
      const ry = refl.y + (Math.random() - 0.5) * 1.4 + n.y * 0.5 + 0.3;
      const rz = refl.z + (Math.random() - 0.5) * 1.4 + n.z * 0.5;
      const l = Math.hypot(rx, ry, rz) || 1;
      const life = 0.12 + Math.random() * (sp.big ? 0.45 : 0.25);
      this.streaks.push({ x: sp.x, y: sp.y, z: sp.z, vx: (rx / l) * s, vy: (ry / l) * s, vz: (rz / l) * s, life, max: life });
    }
    if (!dir) return;
    // dust: concrete off the walls, grit off the street
    const dust = new THREE.SpriteMaterial({ map: this.smokeMat.map, color: onGround ? 0x6a665f : 0xa39d92, transparent: true, depthWrite: false, opacity: 0.5 });
    for (let i = 0; i < 2; i++) this.puff(dust, sp.x + n.x * 0.05, sp.y + n.y * 0.05, sp.z + n.z * 0.05, n.x * (0.6 + Math.random()) + (Math.random() - 0.5) * 0.4, n.y * 0.8 + 0.3 + Math.random() * 0.3, n.z * (0.6 + Math.random()) + (Math.random() - 0.5) * 0.4, 0.9 + Math.random() * 0.7, 0.14 + Math.random() * 0.1, 2.2, 0.45);
    dust.dispose();
    // a bullet hole
    this.q.setFromUnitVectors(this.v.set(0, 0, 1), n).multiply(new THREE.Quaternion().setFromAxisAngle(this.v.set(0, 0, 1), Math.random() * Math.PI * 2));
    const sz = 0.05 + Math.random() * 0.035;
    this.m.compose(this.s.set(sp.x + n.x * 0.006, sp.y + n.y * 0.006, sp.z + n.z * 0.006), this.q, this.v.set(sz, sz, sz));
    this.holes.setMatrixAt(this.holeIdx, this.m);
    this.holeIdx = (this.holeIdx + 1) % MAX_HOLES;
    this.holeCount = Math.min(MAX_HOLES, this.holeCount + 1);
    this.holes.count = this.holeCount;
    this.holes.instanceMatrix.needsUpdate = true;
  }

  private stepStreaks(dt: number): void {
    let n = 0;
    const keep: Streak[] = [];
    for (const s of this.streaks) {
      s.life -= dt;
      if (s.life <= 0) continue;
      keep.push(s);
      s.vy -= 9.8 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      const sp = Math.hypot(s.vx, s.vy, s.vz) || 1;
      const len = Math.min(0.35, sp * 0.022) * (0.4 + 0.6 * (s.life / s.max));
      this.q.setFromUnitVectors(this.v.set(0, 0, 1), this.s.set(s.vx / sp, s.vy / sp, s.vz / sp));
      const w = 0.006 * (0.5 + s.life / s.max);
      this.m.compose(this.v.set(s.x, s.y, s.z), this.q, this.s.set(w, w, len));
      this.streakMesh.setMatrixAt(n++, this.m);
    }
    this.streaks = keep;
    this.streakMesh.count = n;
    this.streakMesh.instanceMatrix.needsUpdate = true;
  }

  // ------------------------------------------------------------ smoke and dust

  private puff(mat: THREE.SpriteMaterial, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, grow: number, alpha: number): void {
    if (this.puffs.length > 140) {
      const old = this.puffs.shift()!;
      this.group.remove(old.sprite);
      old.sprite.material.dispose();
    }
    const s = new THREE.Sprite(mat.clone());
    s.material.rotation = Math.random() * Math.PI * 2;
    s.position.set(x, y, z);
    s.scale.setScalar(size);
    this.group.add(s);
    this.puffs.push({ sprite: s, vx, vy, vz, life, max: life, grow, alpha });
  }

  private stepPuffs(dt: number): void {
    this.puffs = this.puffs.filter((p) => {
      p.life -= dt;
      if (p.life <= 0) {
        this.group.remove(p.sprite);
        p.sprite.material.dispose();
        return false;
      }
      const drag = Math.exp(-dt * 3);
      p.vx *= drag;
      p.vz *= drag;
      p.vy = p.vy * drag + dt * 0.25;
      p.sprite.position.x += p.vx * dt;
      p.sprite.position.y += p.vy * dt;
      p.sprite.position.z += p.vz * dt;
      p.sprite.scale.multiplyScalar(1 + p.grow * dt);
      const t = p.life / p.max;
      p.sprite.material.opacity = p.alpha * t * Math.min(1, (1 - t) * 12);
      return true;
    });
  }
}

/** Two crossed planes along +Y (a flame seen from any side). */
function mergeCross(g: THREE.PlaneGeometry): THREE.BufferGeometry {
  const a = g.clone();
  const b = g.clone().rotateY(Math.PI / 2);
  return mergeAll([a, b]);
}

/** Planes along +X and -X (muzzle-brake jets), crossed for volume. */
function mergeJets(g: THREE.PlaneGeometry): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const s of [1, -1]) for (const r of [0, Math.PI / 2]) parts.push(g.clone().rotateY(r).rotateZ(s * -Math.PI / 2));
  return mergeAll(parts);
}

function mergeAll(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  for (const g of gs) {
    const n = g.index ? g.toNonIndexed() : g;
    pos.push(...(n.attributes.position.array as Float32Array));
    uv.push(...(n.attributes.uv.array as Float32Array));
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return out;
}

/** A shotgun shell (unit radius and length, along Y): red hull, brass head. */
function shellGeometry(): THREE.BufferGeometry {
  const hull = new THREE.CylinderGeometry(1, 1, 0.78, 12).translate(0, 0.11, 0).toNonIndexed();
  const head = new THREE.CylinderGeometry(1.06, 1.06, 0.22, 12).translate(0, -0.39, 0).toNonIndexed();
  const col = (g: THREE.BufferGeometry, c: THREE.Color) => {
    const a = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < a.length; i += 3) a.set([c.r, c.g, c.b], i);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    g.deleteAttribute('uv');
  };
  col(hull, new THREE.Color(0x8a1a16));
  col(head, new THREE.Color(0xc9a050));
  const pos = [...(hull.attributes.position.array as Float32Array), ...(head.attributes.position.array as Float32Array)];
  const nor = [...(hull.attributes.normal.array as Float32Array), ...(head.attributes.normal.array as Float32Array)];
  const cl = [...(hull.attributes.color.array as Float32Array), ...(head.attributes.color.array as Float32Array)];
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(cl, 3));
  return out;
}
