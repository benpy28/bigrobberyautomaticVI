/**
 * What the wheels throw up and leave behind, by surface (renderer only; reads the sim).
 *
 *  - One pooled, instanced billboard system (a single draw call) for dust plumes on dirt
 *    and gravel, sand spray, grass and mud clumps, wet-road spray, water splashes, leaves
 *    burst out of bushes and hedges (foliage) and sparks from bodywork dragging on the road.
 *  - Wheel ruts and tyre marks on soft ground (sand, grass, dirt, mud) in their own ring
 *    buffer, so they stay a while after skid marks elsewhere have been recycled.
 * Math.random is fine here: nothing in this file feeds back into the simulation.
 */
import * as THREE from 'three';
import { forward, right } from '../core/math';
import type { Simulation } from '../game/simulation';
import type { VehicleState } from '../vehicle/vehicle';
import { SURFACES, type SurfaceKind } from '../world/surface';

const MAX = 900;
const RUTS = 2400;

/** Skid-mark / rut colour per surface (sRGB hex). */
export const MARK_COLOR: Record<SurfaceKind, number> = {
  asphalt: 0x0a0a0a, concrete: 0x1c1c1c, cobbles: 0x161616, metal: 0x111111,
  grass: 0x3a4a22, dirt: 0x4a3826, mud: 0x2c2117, sand: 0x8f7650, water: 0x000000,
};

const VERT = /* glsl */ `
attribute vec3 aPos;
attribute vec4 aCol; // rgb + alpha
attribute vec2 aSize; // size, rotation
attribute float aHard;
varying vec2 vUv;
varying vec4 vCol;
varying float vHard;
void main() {
  vUv = uv;
  vCol = aCol;
  vHard = aHard;
  vec4 mv = viewMatrix * vec4( aPos, 1.0 );
  float c = cos( aSize.y );
  float s = sin( aSize.y );
  vec2 q = vec2( position.x * c - position.y * s, position.x * s + position.y * c ) * aSize.x;
  mv.xy += q;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform float uLight;
varying vec2 vUv;
varying vec4 vCol;
varying float vHard;
void main() {
  vec2 d = vUv - 0.5;
  float r = length( d ) * 2.0;
  // Soft puffs for dust and spray; small hard-edged bits for clumps, leaves and sparks.
  float a = vHard > 0.5 ? 1.0 - smoothstep( 0.55, 0.8, r ) : pow( max( 0.0, 1.0 - r ), 1.6 );
  float alpha = a * vCol.a;
  if ( alpha < 0.01 ) discard;
  vec3 col = vHard > 1.5 ? vCol.rgb * 3.0 : vCol.rgb * uLight;
  gl_FragColor = vec4( col, alpha );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

interface P {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number; max: number;
  size: number; grow: number;
  r: number; g: number; b: number; a: number;
  /** 0 soft puff, 1 hard bit, 2 glowing spark. */
  hard: number;
  grav: number;
  drag: number;
  floor: number;
  rot: number;
  spin: number;
}

const _c = new THREE.Color();

export class GroundFx {
  readonly group = new THREE.Group();
  private mesh: THREE.Mesh;
  private geo: THREE.InstancedBufferGeometry;
  private aPos = new Float32Array(MAX * 3);
  private aCol = new Float32Array(MAX * 4);
  private aSize = new Float32Array(MAX * 2);
  private aHard = new Float32Array(MAX);
  private parts: P[] = [];
  private mat: THREE.ShaderMaterial;
  private ruts: THREE.InstancedMesh;
  private rutIndex = 0;
  private lastRut = new Map<number, { x: number; z: number }>();
  private seenLeaves = new Map<number, number>();
  private m4 = new THREE.Matrix4();

  constructor() {
    this.geo = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    this.geo.index = quad.index;
    this.geo.setAttribute('position', quad.getAttribute('position'));
    this.geo.setAttribute('uv', quad.getAttribute('uv'));
    const inst = (a: Float32Array, n: number) => new THREE.InstancedBufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('aPos', inst(this.aPos, 3));
    this.geo.setAttribute('aCol', inst(this.aCol, 4));
    this.geo.setAttribute('aSize', inst(this.aSize, 2));
    this.geo.setAttribute('aHard', inst(this.aHard, 1));
    this.geo.instanceCount = 0;
    this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, uniforms: { uLight: { value: 1 } } });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.group.add(this.mesh);
    const rutGeo = new THREE.PlaneGeometry(0.3, 0.6).rotateX(-Math.PI / 2);
    this.ruts = new THREE.InstancedMesh(rutGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), RUTS);
    this.ruts.frustumCulled = false;
    const hide = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < RUTS; i++) {
      this.ruts.setMatrixAt(i, hide);
      this.ruts.setColorAt(i, _c.setHex(0));
    }
    this.group.add(this.ruts);
  }

  /** Spawn one particle (oldest recycled once the pool is full). */
  spawn(o: Partial<P> & { x: number; y: number; z: number; color: number; life: number; size: number }): void {
    if (this.parts.length >= MAX) this.parts.shift();
    _c.setHex(o.color);
    this.parts.push({
      x: o.x, y: o.y, z: o.z, vx: o.vx ?? 0, vy: o.vy ?? 0, vz: o.vz ?? 0,
      life: o.life, max: o.life, size: o.size, grow: o.grow ?? 0,
      r: _c.r, g: _c.g, b: _c.b, a: o.a ?? 0.6, hard: o.hard ?? 0, grav: o.grav ?? 0, drag: o.drag ?? 1.5,
      floor: o.floor ?? -100, rot: Math.random() * 6.28, spin: o.spin ?? 0,
    });
  }

  /** A burst of leaves and twigs (a bush or hedge driven through). */
  leaves(x: number, y: number, z: number, vx: number, vz: number, n: number, color = 0x4a6e2c): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 1 + Math.random() * 3;
      this.spawn({
        x: x + (Math.random() - 0.5) * 1.2, y: y + Math.random() * 0.8, z: z + (Math.random() - 0.5) * 1.2,
        vx: vx * 0.35 + Math.cos(a) * s, vy: 1.5 + Math.random() * 3, vz: vz * 0.35 + Math.sin(a) * s,
        color: Math.random() < 0.2 ? 0x6b5a2e : color + Math.floor(Math.random() * 3) * 0x050800,
        life: 1.4 + Math.random() * 1.4, size: 0.09 + Math.random() * 0.08, a: 0.95, hard: 1, grav: 3.2, drag: 2.2, floor: y - 0.2, spin: (Math.random() - 0.5) * 12,
      });
    }
  }

  /** Sparks off bodywork scraping the road. */
  sparks(x: number, y: number, z: number, vx: number, vz: number, n: number): void {
    for (let i = 0; i < n; i++) {
      this.spawn({
        x, y, z, vx: -vx * 0.15 + (Math.random() - 0.5) * 3, vy: 0.8 + Math.random() * 2.2, vz: -vz * 0.15 + (Math.random() - 0.5) * 3,
        color: 0xffb040, life: 0.25 + Math.random() * 0.25, size: 0.05, a: 1, hard: 2, grav: 9.8, drag: 0.5, floor: y - 0.05,
      });
    }
  }

  update(sim: Simulation, dt: number, cam: THREE.Vector3, night: number): void {
    this.mat.uniforms.uLight.value = 1 - night * 0.82;
    const wet = sim.city.wetness;
    let rutsDirty = false;
    for (const v of sim.vehicles) {
      if (v.airborne || v.spec.body === 'boat' || v.spec.body === 'cablecar') continue;
      const d2 = (v.x - cam.x) ** 2 + (v.z - cam.z) ** 2;
      if (d2 > 160 * 160) continue;
      const sp = Math.hypot(v.vx, v.vz);
      if (sp < 1) {
        this.lastRut.delete(v.id);
        continue;
      }
      if (this.marks(v, sp)) rutsDirty = true;
      if (d2 < 120 * 120) this.wheelSpray(v, sp, dt, wet);
    }
    if (rutsDirty) {
      this.ruts.instanceMatrix.needsUpdate = true;
      if (this.ruts.instanceColor) this.ruts.instanceColor.needsUpdate = true;
    }
    this.foliageBursts(sim, cam);
    this.integrate(dt);
  }

  /** Wheel positions (world, on the ground): front-left, front-right, rear-left, rear-right (bikes: front, rear). */
  private wheels(v: VehicleState): { x: number; z: number; rear: boolean }[] {
    const f = forward(v.heading);
    const r = right(v.heading);
    const a = v.spec.wheelBase / 2;
    if (v.spec.body === 'bike') return [{ x: v.x + f.x * a, z: v.z + f.z * a, rear: false }, { x: v.x - f.x * a, z: v.z - f.z * a, rear: true }];
    const w = v.spec.width / 2 - 0.2;
    const out: { x: number; z: number; rear: boolean }[] = [];
    for (const fs of [1, -1]) for (const s of [-1, 1]) out.push({ x: v.x + f.x * a * fs + r.x * s * w, z: v.z + f.z * a * fs + r.z * s * w, rear: fs < 0 });
    return out;
  }

  /** Ruts in sand, tyre tracks across lawns and through mud. */
  private marks(v: VehicleState, sp: number): boolean {
    const S = SURFACES[v.surface];
    if (!S.loose || v.surface === 'water') {
      this.lastRut.delete(v.id);
      return false;
    }
    const last = this.lastRut.get(v.id);
    if (last && Math.hypot(last.x - v.x, last.z - v.z) < 0.5) return false;
    this.lastRut.set(v.id, { x: v.x, z: v.z });
    if (!last) return false;
    const yaw = Math.atan2(v.vx, v.vz);
    const len = Math.min(1.2, Math.hypot(last.x - v.x, last.z - v.z) + 0.1);
    _c.setHex(MARK_COLOR[v.surface]);
    // Sand ruts are deep and wide; on grass only a skid really marks it.
    const width = v.surface === 'sand' ? 1.25 : v.surface === 'grass' && !v.skidding ? 0.8 : 1;
    if (v.surface === 'grass' && !v.skidding && sp < 6) return false;
    const heavy = v.spec.mass > 4000 ? 1.4 : 1;
    for (const w of this.wheels(v)) {
      if (v.spec.body !== 'bike' && !w.rear && !v.skidding) continue; // the rears run in the fronts' ruts
      this.m4.makeRotationY(yaw);
      this.m4.scale(new THREE.Vector3(width * heavy, 1, len / 0.6));
      this.m4.setPosition(w.x, v.y + 0.025, w.z);
      this.ruts.setMatrixAt(this.rutIndex, this.m4);
      this.ruts.setColorAt(this.rutIndex, _c);
      this.rutIndex = (this.rutIndex + 1) % RUTS;
    }
    return true;
  }

  /** Dust, sand, clumps, spray and splashes from the wheels. */
  private wheelSpray(v: VehicleState, sp: number, dt: number, wet: number): void {
    const kind = v.surface;
    const slip = Math.min(1, Math.abs(v.slip) / 6 + (v.wheelspin ? 0.6 : 0) + (v.skidding ? 0.4 : 0));
    const big = v.spec.mass > 4000 ? 1.5 : v.spec.body === 'bike' ? 0.6 : 1;
    const y = v.y;
    const ws = this.wheels(v);
    const emit = (rate: number) => Math.random() < rate * dt;
    for (const w of ws) {
      if (!w.rear && v.spec.body !== 'bike' && kind !== 'sand') continue;
      const bx = -v.vx;
      const bz = -v.vz;
      switch (kind) {
        case 'dirt':
          // A plume of dust that hangs and drifts.
          if (emit((sp * 0.9 + slip * 14) * big)) this.spawn({ x: w.x, y: y + 0.3, z: w.z, vx: bx * 0.12 + (Math.random() - 0.5), vy: 0.5 + Math.random() * 0.6, vz: bz * 0.12 + (Math.random() - 0.5), color: 0xb79c76, life: 1.8 + Math.random() * 1.6, size: 0.7 * big, grow: 1.4, a: 0.32, drag: 1.2 });
          if (emit(slip * 20)) this.spawn({ x: w.x, y: y + 0.1, z: w.z, vx: bx * 0.25 + (Math.random() - 0.5) * 2, vy: 1.5 + Math.random() * 2, vz: bz * 0.25 + (Math.random() - 0.5) * 2, color: 0x6e5a40, life: 0.8, size: 0.06, a: 1, hard: 1, grav: 9.8, drag: 0.6, floor: y });
          break;
        case 'sand':
          // A rooster tail of sand off every wheel, plus a light haze.
          if (emit((sp * 3 + slip * 30) * big)) {
            const k = 0.25 + Math.random() * 0.2;
            this.spawn({ x: w.x, y: y + 0.15, z: w.z, vx: bx * k + (Math.random() - 0.5) * 1.5, vy: 1.2 + Math.random() * (1.5 + slip * 3), vz: bz * k + (Math.random() - 0.5) * 1.5, color: Math.random() < 0.5 ? 0xc4a574 : 0xb39463, life: 0.7 + Math.random() * 0.5, size: 0.24 + Math.random() * 0.26, grow: 0.9, a: 0.9, hard: 1, grav: 7, drag: 0.8, floor: y });
          }
          if (emit((sp * 0.5 + slip * 6) * big)) this.spawn({ x: w.x, y: y + 0.3, z: w.z, vx: bx * 0.1, vy: 0.5, vz: bz * 0.1, color: 0xcfb88e, life: 2.2, size: 1.4 * big, grow: 1.5, a: 0.38, drag: 1.4 });
          break;
        case 'grass':
        case 'mud':
          // Clumps of turf (or mud) flung off the tyres; mud sprays more.
          if (emit((kind === 'mud' ? sp * 1.2 : sp * 0.35) + slip * 22)) {
            const turf = kind === 'grass' && Math.random() < 0.6;
            this.spawn({ x: w.x, y: y + 0.2, z: w.z, vx: bx * 0.3 + (Math.random() - 0.5) * 2, vy: 1.5 + Math.random() * 2.5, vz: bz * 0.3 + (Math.random() - 0.5) * 2, color: turf ? 0x47662a : kind === 'mud' ? 0x3a2c1e : 0x5a4630, life: 1.1, size: 0.08 + Math.random() * 0.09, a: 1, hard: 1, grav: 9.8, drag: 0.4, floor: y, spin: 8 });
          }
          if (kind === 'mud' && emit(sp * 0.6)) this.spawn({ x: w.x, y: y + 0.3, z: w.z, vx: bx * 0.15, vy: 0.6, vz: bz * 0.15, color: 0x6b5a48, life: 0.7, size: 0.5, grow: 1.3, a: 0.22 });
          break;
        case 'water':
          if (emit(sp * 3 + 4)) this.spawn({ x: w.x, y: y + 0.1, z: w.z, vx: bx * 0.2 + (Math.random() - 0.5) * 3, vy: 1.5 + Math.random() * 2.5, vz: bz * 0.2 + (Math.random() - 0.5) * 3, color: 0xe2eef4, life: 0.8, size: 0.25 + Math.random() * 0.3, grow: 1.4, a: 0.5, grav: 8, drag: 0.6, floor: y - 0.4 });
          break;
        default:
          // Wet roads: a fine mist kicked up behind the tyres at speed.
          if (wet > 0.25 && sp > 7 && emit((sp - 7) * 0.9 * wet * big)) this.spawn({ x: w.x, y: y + 0.25, z: w.z, vx: bx * 0.2 + (Math.random() - 0.5), vy: 0.3 + Math.random() * 0.5, vz: bz * 0.2 + (Math.random() - 0.5), color: 0xc7cdd2, life: 0.7 + Math.random() * 0.4, size: 0.6 * big, grow: 2.2, a: 0.2 * wet, drag: 2 });
      }
    }
  }

  /** Leaves out of bushes and hedges a car is pushing through (foliage.ts records the contact). */
  private foliageBursts(sim: Simulation, cam: THREE.Vector3): void {
    const fol = sim.foliage;
    if (!fol) return;
    for (const [i, f] of fol.flat) {
      if (sim.time - f.touched > 0.15) continue;
      const it = fol.items[i];
      if ((it.x - cam.x) ** 2 + (it.z - cam.z) ** 2 > 140 * 140) continue;
      const seen = this.seenLeaves.get(i);
      const first = seen === undefined || seen < f.t;
      this.seenLeaves.set(i, sim.time);
      const gy = sim.city.groundHeight(it.x, it.z);
      const n = first ? Math.round(10 + f.speed * 1.5) : Math.random() < 0.35 ? 2 : 0;
      this.leaves(it.x, gy + it.h * 0.6, it.z, f.dx * f.speed, f.dz * f.speed, Math.min(40, n), it.kind === 'hedge' ? 0x34522a : 0x4a6e2c);
    }
    if (this.seenLeaves.size > 400) this.seenLeaves.clear();
  }

  private integrate(dt: number): void {
    let n = 0;
    const keep: P[] = [];
    for (const p of this.parts) {
      p.life -= dt;
      if (p.life <= 0) continue;
      p.vy -= p.grav * dt;
      const k = Math.exp(-p.drag * dt);
      p.vx *= k;
      p.vz *= k;
      if (p.grav === 0) p.vy *= k;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < p.floor) {
        // Clumps and leaves land and lie there for the rest of their short life.
        p.y = p.floor;
        p.vx = p.vy = p.vz = 0;
        p.spin = 0;
        p.grav = 0;
      }
      p.size *= 1 + p.grow * dt;
      p.rot += p.spin * dt;
      keep.push(p);
      this.aPos[n * 3] = p.x;
      this.aPos[n * 3 + 1] = p.y;
      this.aPos[n * 3 + 2] = p.z;
      const fade = p.hard ? Math.min(1, p.life / Math.min(0.4, p.max)) : Math.min(1, p.life / p.max * 1.3) * Math.min(1, (p.max - p.life) * 8 + 0.2);
      this.aCol[n * 4] = p.r;
      this.aCol[n * 4 + 1] = p.g;
      this.aCol[n * 4 + 2] = p.b;
      this.aCol[n * 4 + 3] = p.a * fade;
      this.aSize[n * 2] = p.size;
      this.aSize[n * 2 + 1] = p.rot;
      this.aHard[n] = p.hard;
      n++;
    }
    this.parts = keep;
    this.geo.instanceCount = n;
    this.mesh.visible = n > 0;
    for (const name of ['aPos', 'aCol', 'aSize', 'aHard']) {
      const a = this.geo.getAttribute(name) as THREE.InstancedBufferAttribute;
      a.needsUpdate = true;
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * a.itemSize);
    }
  }
}
