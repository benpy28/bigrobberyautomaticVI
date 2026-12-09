/** Transient visual effects: tracers, explosions, sparks, smoke, skid marks. */
import * as THREE from 'three';
import { forward, right } from '../core/math';
import type { Simulation } from '../game/simulation';
import { BOX, SPHERE } from './materials';
import { GunEffectsHD } from './effectsHD';
import { EffectsHD } from './fxHD';
import { SinkTracker, sinkPose } from './boatSink';
import type { SinkPose } from './boatSink';
import { GroundFx, MARK_COLOR } from './groundFx';

function softTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

interface Particle {
  sprite: THREE.Sprite;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  max: number;
  grow: number;
  fade: number;
  /** Gravity (m/s^2): water from a broken hydrant falls back down. */
  g: number;
}

export class Effects {
  readonly group = new THREE.Group();
  private tracerGeo = new THREE.BufferGeometry();
  private tracerPos = new Float32Array(400 * 6);
  private tracerCol = new Float32Array(400 * 6);
  private tracers: THREE.LineSegments;
  private fireballs: THREE.Mesh[] = [];
  private flash = new THREE.PointLight(0xffa040, 0, 40, 1.5);
  private muzzle = new THREE.PointLight(0xffd080, 0, 12, 2);
  private sparks: THREE.InstancedMesh;
  private skids: THREE.InstancedMesh;
  private skidIndex = 0;
  private skidEuler = new THREE.Euler();
  private lastSkid = new Map<number, { x: number; z: number }>();
  private particles: Particle[] = [];
  private smokeMat: THREE.SpriteMaterial;
  private fireMat: THREE.SpriteMaterial;
  private waterMat: THREE.SpriteMaterial;
  private seenExplosions = new WeakSet<object>();
  private seenSparks = new WeakSet<object>();
  shake = 0;
  /** Ultra: per-weapon muzzle flashes, ejected cases, impact sparks, dust and bullet holes. */
  ultra = false;
  private gunfx: GunEffectsHD | null = null;
  /** Ultra: photoreal explosions, fire, smoke, weather and skid marks (fxHD.ts) replace the simple ones. */
  private hd: EffectsHD | null = null;
  /** Dust, sand, clumps, spray, leaves, scrape sparks and ruts (groundFx.ts). */
  readonly ground = new GroundFx();
  /** Boats that sank (no blast): drawn going under with bubbles and foam, not as a burning wreck. */
  readonly sinks = new SinkTracker();
  private sinkP: SinkPose = { pitch: 0, roll: 0, depth: 0, churn: 0, gone: false };
  private skidColor = new THREE.Color();

  constructor() {
    this.tracerGeo.setAttribute('position', new THREE.BufferAttribute(this.tracerPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.tracerGeo.setAttribute('color', new THREE.BufferAttribute(this.tracerCol, 3).setUsage(THREE.DynamicDrawUsage));
    this.tracers = new THREE.LineSegments(this.tracerGeo, new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, opacity: 0.9 }));
    this.tracers.frustumCulled = false;
    this.group.add(this.tracers);
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(SPHERE, new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0, toneMapped: false, depthWrite: false }));
      m.visible = false;
      this.fireballs.push(m);
      this.group.add(m);
    }
    this.group.add(this.flash, this.muzzle);
    this.sparks = new THREE.InstancedMesh(BOX, new THREE.MeshBasicMaterial({ color: 0xffe08a, toneMapped: false }), 64);
    this.sparks.frustumCulled = false;
    this.group.add(this.sparks);
    const skidGeo = new THREE.PlaneGeometry(0.32, 0.9).rotateX(-Math.PI / 2);
    this.skids = new THREE.InstancedMesh(skidGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false }), 3000);
    this.skids.frustumCulled = false;
    const hide = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < 3000; i++) {
      this.skids.setMatrixAt(i, hide);
      this.skids.setColorAt(i, this.skidColor.setHex(MARK_COLOR.asphalt));
    }
    this.group.add(this.skids);
    this.group.add(this.ground.group);
    const tex = softTexture();
    this.smokeMat = new THREE.SpriteMaterial({ map: tex, color: 0x555560, transparent: true, depthWrite: false, opacity: 0.6 });
    this.fireMat = new THREE.SpriteMaterial({ map: tex, color: 0xff8a30, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    this.waterMat = new THREE.SpriteMaterial({ map: tex, color: 0xd8e8f2, transparent: true, depthWrite: false, opacity: 0.7 });
  }

  /** When the helicopter wreck hit the ground (sim time; -1: none). */
  private heliCrashAt = -1;

  enableHD(camera: THREE.PerspectiveCamera): void {
    this.hd = new EffectsHD(camera, this.flash);
    this.group.add(this.hd.group);
    this.group.remove(this.skids, ...this.fireballs);
  }

  private emit(fire: boolean | 'water', x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number): void {
    if (this.hd && fire !== 'water') return;
    if (this.particles.length > 260) {
      const old = this.particles.shift()!;
      this.group.remove(old.sprite);
      old.sprite.material.dispose();
    }
    const water = fire === 'water';
    const s = new THREE.Sprite((water ? this.waterMat : fire ? this.fireMat : this.smokeMat).clone());
    s.position.set(x, y, z);
    s.scale.setScalar(size);
    this.group.add(s);
    this.particles.push({ sprite: s, vx, vy, vz, life, max: life, grow: water ? 0.9 : fire ? 0.5 : 1.6, fade: water ? 0.8 : fire ? 1 : 0.6, g: water ? 9.8 : 0 });
  }

  update(sim: Simulation, dt: number, camPos: THREE.Vector3, night = 0): void {
    this.sinks.update(sim.vehicles, sim.explosions, sim.time);
    if (this.hd) this.hd.sinks = this.sinks;
    // Tracers.
    let n = 0;
    const c = new THREE.Color();
    for (const t of sim.tracers) {
      if (n >= 400) break;
      this.tracerPos.set([t.ax, t.ay, t.az, t.bx, t.by, t.bz], n * 6);
      c.setHex(t.police ? 0x9fd0ff : t.color ?? 0xfff1a8);
      this.tracerCol.set([c.r * 0.6, c.g * 0.6, c.b * 0.6, c.r, c.g, c.b], n * 6);
      n++;
    }
    this.tracerGeo.setDrawRange(0, n * 2);
    this.tracerGeo.attributes.position.needsUpdate = true;
    this.tracerGeo.attributes.color.needsUpdate = true;

    // Explosions.
    let flash = 0;
    sim.explosions.forEach((e, i) => {
      const fb = this.fireballs[i % this.fireballs.length];
      const k = Math.max(0, e.t);
      fb.visible = k < 0.7;
      fb.position.set(e.x, e.y + k * 2, e.z);
      fb.scale.setScalar(1 + k * 9);
      (fb.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.9 - k * 1.4);
      (fb.material as THREE.MeshBasicMaterial).color.setHSL(0.08 - k * 0.05, 1, 0.6 - k * 0.3);
      if (k < 0.3) {
        flash = Math.max(flash, 1 - k / 0.3);
        this.flash.position.set(e.x, e.y + 3, e.z);
      }
      if (!this.seenExplosions.has(e)) {
        this.seenExplosions.add(e);
        const d = camPos.distanceTo(new THREE.Vector3(e.x, e.y, e.z));
        this.shake = Math.max(this.shake, Math.max(0, 1.2 - d / 60));
        for (let j = 0; j < 14; j++) {
          const a = Math.random() * Math.PI * 2;
          const sp = 2 + Math.random() * 6;
          this.emit(true, e.x, e.y + 1, e.z, Math.cos(a) * sp, 3 + Math.random() * 5, Math.sin(a) * sp, 0.6 + Math.random() * 0.4, 2.5);
          this.emit(false, e.x, e.y + 1, e.z, Math.cos(a) * sp * 0.4, 2 + Math.random() * 3, Math.sin(a) * sp * 0.4, 2.5 + Math.random() * 2, 3);
        }
      }
    });
    for (let i = sim.explosions.length; i < this.fireballs.length; i++) this.fireballs[i].visible = false;
    this.flash.intensity = flash * 400;

    // Ultra: modelled flashes, cases, impacts (replace the spark cubes and the player-only light).
    if (this.ultra && !this.gunfx) {
      this.gunfx = new GunEffectsHD();
      this.group.add(this.gunfx.group);
    }
    if (this.gunfx) this.gunfx.update(sim, dt);

    // Sparks.
    const m = new THREE.Matrix4();
    let sc = 0;
    if (!this.gunfx) for (const s of sim.sparks) {
      for (let k = 0; k < (s.big ? 4 : 2) && sc < 64; k++) {
        const j = (Math.sin(sim.time * 97 + k * 13 + sc) * 0.5) * (s.big ? 1.2 : 0.5);
        m.makeTranslation(s.x + j, s.y + Math.abs(j) * 0.7, s.z - j);
        m.scale(new THREE.Vector3(0.08, 0.08, 0.08));
        this.sparks.setMatrixAt(sc++, m);
      }
    }
    // High / Low: each new impact (your rounds and NPC rounds alike: walls, ground, props, cars) also
    // kicks up a little puff of dust and a few hot fragments (groundFx's pooled particles: no new objects).
    if (!this.gunfx) for (const s of sim.sparks) {
      if (this.seenSparks.has(s)) continue;
      this.seenSparks.add(s);
      if ((s.x - camPos.x) ** 2 + (s.z - camPos.z) ** 2 > 90 * 90) continue;
      const g = this.ground;
      g.spawn({ x: s.x, y: s.y, z: s.z, vx: (Math.random() - 0.5) * 0.6, vy: 0.5 + Math.random() * 0.5, vz: (Math.random() - 0.5) * 0.6, color: 0x7a746a, life: 0.7 + Math.random() * 0.4, size: s.big ? 0.55 : 0.3, grow: 2.4, a: 0.6, drag: 3 });
      g.sparks(s.x, s.y, s.z, 0, 0, s.big ? 8 : 3);
    }
    this.sparks.count = sc;
    this.sparks.instanceMatrix.needsUpdate = true;

    // Muzzle flash light.
    const p = sim.player;
    if (this.gunfx) {
      const fl = this.gunfx.flashLight;
      this.muzzle.position.copy(fl.pos);
      this.muzzle.intensity = fl.intensity;
    } else if (p.muzzleFlash > 0 && sim.playerOnFoot) {
      const f = forward(p.heading);
      this.muzzle.position.set(p.x + f.x * 0.9, p.y + 1.4, p.z + f.z * 0.9);
      this.muzzle.intensity = 30;
    } else this.muzzle.intensity = 0;

    // Skid marks at rear wheels + damaged-car smoke and fire.
    for (const v of sim.vehicles) {
      // Soft ground keeps its own ruts (groundFx); water leaves nothing.
      if (v.skidding && !v.airborne && v.surface !== 'water' && v.surface !== 'sand') {
        const last = this.lastSkid.get(v.id);
        if (!last || Math.hypot(last.x - v.x, last.z - v.z) > 0.45) {
          const f = forward(v.heading);
          const r = right(v.heading);
          const back = -v.spec.wheelBase / 2;
          const sides = v.spec.body === 'bike' ? [0] : [-1, 1];
          this.skidColor.setHex(MARK_COLOR[v.surface]);
          for (const s of sides) {
            const x = v.x + f.x * back + r.x * s * (v.spec.width / 2 - 0.15);
            const z = v.z + f.z * back + r.z * s * (v.spec.width / 2 - 0.15);
            // Lie on the road: tilt the mark to the slope under it, 2 cm up.
            const yaw = Math.atan2(v.vx, v.vz);
            const ux = Math.sin(yaw) * 0.45;
            const uz = Math.cos(yaw) * 0.45;
            const y0 = sim.city.groundHeight(x - ux, z - uz);
            const y1 = sim.city.groundHeight(x + ux, z + uz);
            const flat = Math.abs(y1 - y0) > 0.5 || Math.abs((y0 + y1) / 2 - v.y) > 0.6;
            this.skidEuler.set(flat ? 0 : -Math.atan2(y1 - y0, 0.9), yaw, 0, 'YXZ');
            m.makeRotationFromEuler(this.skidEuler);
            m.setPosition(x, (flat ? v.y : (y0 + y1) / 2) + 0.02, z);
            this.skids.setMatrixAt(this.skidIndex, m);
            this.skids.setColorAt(this.skidIndex, this.skidColor);
            this.skidIndex = (this.skidIndex + 1) % 3000;
          }
          this.skids.instanceMatrix.needsUpdate = true;
          if (this.skids.instanceColor) this.skids.instanceColor.needsUpdate = true;
          this.lastSkid.set(v.id, { x: v.x, z: v.z });
          if (Math.random() < 0.3 && (v.surface === 'asphalt' || v.surface === 'concrete' || v.surface === 'cobbles' || v.surface === 'metal')) this.emit(false, v.x + f.x * back, v.y + 0.3, v.z + f.z * back, 0, 0.6, 0, 1.2, 1.4);
        }
      } else this.lastSkid.delete(v.id);
      const hp = v.health / v.spec.maxHealth;
      const sink = v.alive ? null : this.sinks.sinking(v.id);
      if (sink) {
        // Going under: air bubbling up and breaking the surface over the hull, then a few last ones.
        if (this.hd || (v.x - camPos.x) ** 2 + (v.z - camPos.z) ** 2 > 150 * 150) continue;
        const sp = sinkPose(sim.time - sink.t0, v.spec.height, v.spec.length, sink.side, this.sinkP);
        const level = sim.city.waterLevelAt(v.x, v.z);
        if (level === null || sp.churn <= 0) continue;
        if (Math.random() < dt * 26 * sp.churn) {
          const f = forward(v.heading);
          const u = (Math.random() - 0.3) * v.spec.length * 0.5;
          const w = (Math.random() - 0.5) * v.spec.width;
          this.emit('water', v.x + f.x * u + f.z * w, level + 0.05, v.z + f.z * u - f.x * w, (Math.random() - 0.5) * 0.6, 1.2 + Math.random() * 2.2, (Math.random() - 0.5) * 0.6, 0.45, 0.35 + Math.random() * 0.35);
        }
        continue;
      }
      if ((hp < 0.45 || !v.alive) && Math.random() < (v.alive ? (0.5 - hp) * 0.6 : 0.25) * dt * 60) {
        const f = forward(v.heading);
        this.emit(false, v.x + f.x * v.spec.length * 0.35, v.y + v.spec.height, v.z + f.z * v.spec.length * 0.35, 0, 1.5, 0, 2, 1.2);
      }
      if (v.burning > 0 && v.alive && Math.random() < 0.6 * dt * 60) {
        const f = forward(v.heading);
        this.emit(true, v.x + f.x * v.spec.length * 0.35, v.y + v.spec.height * 0.8, v.z + f.z * v.spec.length * 0.35, 0, 2, 0, 0.5, 1);
      }
      if (v.boosting && Math.random() < 0.7 * dt * 60) {
        const f = forward(v.heading);
        this.emit(true, v.x - f.x * v.spec.length * 0.55, v.y + 0.45, v.z - f.z * v.spec.length * 0.55, -f.x * 4, 0.2, -f.z * 4, 0.25, 0.7);
      }
    }

    // A shot-down helicopter (Low / High; Ultra: fxHD.ts): smoke as it falls, then the wreck burns
    // and smoulders while it's there.
    const h = sim.heli;
    if (h && !h.alive && !this.hd) {
      if (!h.crashed) {
        if (Math.random() < dt * 20) this.emit(false, h.x, h.y + 1, h.z, 0, 1.5, 0, 2.5, 2);
        this.heliCrashAt = -1;
      } else {
        if (this.heliCrashAt < 0) this.heliCrashAt = sim.time;
        const age = sim.time - this.heliCrashAt;
        if (age < 35 && Math.random() < dt * 40) this.emit(true, h.x + (Math.random() - 0.5) * 3, h.y + 0.6, h.z + (Math.random() - 0.5) * 3, 0, 2.2, 0, 0.6, 1.6);
        if (age < 100 && Math.random() < dt * (age < 35 ? 14 : 5)) this.emit(false, h.x + (Math.random() - 0.5) * 2, h.y + 1.6, h.z + (Math.random() - 0.5) * 2, 0, 1.8, 0, 3.5, 2.4);
      }
    } else this.heliCrashAt = -1;

    // A hydrant knocked off its stand gushes for a while (knockdown.ts keeps it "fallen").
    for (const [i, f] of sim.streetProps.fallen) {
      const it = sim.streetProps.items[i];
      if (it.kind !== 'hydrant' || sim.time - f.t > 50) continue;
      if ((it.x - camPos.x) ** 2 + (it.z - camPos.z) ** 2 > 140 * 140) continue;
      const gy = sim.city.groundHeight(it.x, it.z);
      const fade = Math.min(1, (50 - (sim.time - f.t)) / 10);
      for (let k = 0; k < 2; k++) {
        if (Math.random() > dt * 22 * fade) continue;
        this.emit('water', it.x + (Math.random() - 0.5) * 0.2, gy + 0.3, it.z + (Math.random() - 0.5) * 0.2,
          (Math.random() - 0.5) * 1.6, 8 + Math.random() * 4, (Math.random() - 0.5) * 1.6, 1.4 + Math.random() * 0.5, 0.6);
      }
    }

    this.ground.update(sim, dt, camPos, night);

    // Particles.
    this.particles = this.particles.filter((q) => {
      q.life -= dt;
      if (q.life <= 0) {
        this.group.remove(q.sprite);
        q.sprite.material.dispose();
        return false;
      }
      q.sprite.position.x += q.vx * dt;
      q.sprite.position.y += q.vy * dt;
      q.sprite.position.z += q.vz * dt;
      q.vy -= q.g * dt;
      q.vy *= 0.97;
      q.sprite.scale.multiplyScalar(1 + q.grow * dt);
      q.sprite.material.opacity = (q.life / q.max) * q.fade;
      return true;
    });
    this.hd?.update(sim, dt, camPos);
    this.shake = Math.max(0, this.shake - dt * 2.5);
  }
}
