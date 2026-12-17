/**
 * Effects for the emergency services, cars going under and the tank's main gun (renderer only; reads
 * the sim, never writes it). Everything is pooled and drawn in two draw calls at most:
 *
 *  - One instanced particle system (a fixed ring of slots, no objects per particle): the fire hose's
 *    water jet and its spray off the burning car, bubbles over a sinking car, flat ripple rings on the
 *    water round it and the splash as it goes in, the tank's muzzle flash and its smoke. Soft puffs,
 *    flat rings and additive glows share one program (premultiplied blending: a glow adds, a puff
 *    covers).
 *  - The hoses (`sim.services.hoses()`): a thin tube from the fire engine's pump panel to the nozzle in
 *    each firefighter's hands, lying on the ground between (emergencyLook.ts hosePoints), drawn as one
 *    instanced mesh of short segments.
 *  - Ultra: `SirenLights`, two of the street lamps' pooled point lights borrowed while a light bar is near
 *    (no lights of its own: the light count never changes) that follow the nearest flashing light bars.
 * Math.random is fine here: nothing in this file feeds back into the simulation.
 */
import * as THREE from 'three';
import type { Simulation } from '../game/simulation';
import type { VehicleState } from '../vehicle/vehicle';
import { firePump, hosePoints, jetVelocity, JET_G, muzzleFlash, sirenFlash, type SirenKind } from './emergencyLook';
const PUMP = { f: 0, y: 0, half: 0 };

const MAX = 720;
const HOSES = 4;
const HOSE_SEG = 18;
/** Kinds of particle (the shader's `kind`). */
const PUFF = 0;
const RING = 1;
const GLOW = 2;

const VERT = /* glsl */ `
attribute vec3 aPos;
attribute vec4 aCol;
attribute vec3 aSize; // size, rotation, kind
varying vec2 vUv;
varying vec4 vCol;
varying float vKind;
void main() {
  vUv = uv;
  vCol = aCol;
  vKind = aSize.z;
  float c = cos( aSize.y );
  float s = sin( aSize.y );
  vec2 q = vec2( position.x * c - position.y * s, position.x * s + position.y * c ) * aSize.x;
  vec4 mv;
  if ( aSize.z > 0.5 && aSize.z < 1.5 ) {
    // A ripple lies flat on the water.
    mv = viewMatrix * vec4( aPos + vec3( q.x, 0.0, q.y ), 1.0 );
  } else {
    mv = viewMatrix * vec4( aPos, 1.0 );
    mv.xy += q;
  }
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform float uLight;
uniform float uGlow;
varying vec2 vUv;
varying vec4 vCol;
varying float vKind;
void main() {
  float r = length( vUv - 0.5 ) * 2.0;
  float a;
  vec3 col;
  if ( vKind < 0.5 ) {
    a = pow( max( 0.0, 1.0 - r ), 1.5 );
    col = vCol.rgb * uLight;
  } else if ( vKind < 1.5 ) {
    a = smoothstep( 0.72, 0.86, r ) * ( 1.0 - smoothstep( 0.88, 1.0, r ) );
    col = vCol.rgb * uLight;
  } else {
    // A hot core fading out: added (alpha 0 in the premultiplied blend).
    a = pow( max( 0.0, 1.0 - r ), 2.2 );
    col = vCol.rgb * uGlow;
  }
  a *= vCol.a;
  if ( a < 0.004 ) discard;
  gl_FragColor = vec4( col * a, vKind > 1.5 ? 0.0 : a );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const _c = new THREE.Color();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _d = new THREE.Vector3();
const _s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class EmergencyFx {
  readonly group = new THREE.Group();
  private geo = new THREE.InstancedBufferGeometry();
  private mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  private aPos = new Float32Array(MAX * 3);
  private aCol = new Float32Array(MAX * 4);
  private aSize = new Float32Array(MAX * 3);
  // The particle pool (struct of arrays).
  private px = new Float32Array(MAX);
  private py = new Float32Array(MAX);
  private pz = new Float32Array(MAX);
  private vx = new Float32Array(MAX);
  private vy = new Float32Array(MAX);
  private vz = new Float32Array(MAX);
  private life = new Float32Array(MAX);
  private max = new Float32Array(MAX);
  private size = new Float32Array(MAX);
  private grow = new Float32Array(MAX);
  private grav = new Float32Array(MAX);
  private drag = new Float32Array(MAX);
  private floor = new Float32Array(MAX);
  private rot = new Float32Array(MAX);
  private kind = new Uint8Array(MAX);
  private col = new Float32Array(MAX * 4);
  private next = 0;
  private attrs: THREE.InstancedBufferAttribute[];
  private hoseMesh: THREE.InstancedMesh;
  private hosePts = new Float32Array(HOSE_SEG * 3);
  private jet = new Float32Array(3);
  /** Sinking cars seen last frame (to splash once as one goes in) and when each made its last ring. */
  private sinkSeen = new Map<number, number>();
  private sinkMark = 0;
  /** Scratch for the per-frame walk over the sinking cars (bound once: no closure per frame). */
  private frameSim: Simulation | null = null;
  private frameDt = 0;
  private frameCam = new THREE.Vector3();
  private frameTime = 0;

  /** The fire engines are the detailed ones (crew cab, pump panel behind it: vehicleHD.ts). */
  private readonly crewCab: boolean;

  constructor(ultra: boolean, crewCab = false) {
    this.crewCab = crewCab;
    const quad = new THREE.PlaneGeometry(1, 1);
    this.geo.index = quad.index;
    this.geo.setAttribute('position', quad.getAttribute('position'));
    this.geo.setAttribute('uv', quad.getAttribute('uv'));
    const inst = (a: Float32Array, n: number) => new THREE.InstancedBufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('aPos', inst(this.aPos, 3));
    this.geo.setAttribute('aCol', inst(this.aCol, 4));
    this.geo.setAttribute('aSize', inst(this.aSize, 3));
    this.geo.instanceCount = 0;
    this.attrs = [this.geo.attributes.aPos, this.geo.attributes.aCol, this.geo.attributes.aSize] as THREE.InstancedBufferAttribute[];
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uLight: { value: 1 }, uGlow: { value: ultra ? 3 : 1.4 } },
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.name = 'emergencyFx';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.group.add(this.mesh);
    // Hose: a unit cylinder along +Y, scaled per segment.
    const hoseGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);
    this.hoseMesh = new THREE.InstancedMesh(hoseGeo, new THREE.MeshStandardMaterial({ color: 0xc9a23a, roughness: 0.85 }), HOSES * (HOSE_SEG - 1));
    this.hoseMesh.name = 'hoses';
    this.hoseMesh.frustumCulled = false;
    this.hoseMesh.castShadow = false;
    this.hoseMesh.receiveShadow = true;
    this.hoseMesh.count = 0;
    this.group.add(this.hoseMesh);
  }

  /** One particle into the next slot (the oldest is reused when the ring is full). */
  private spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, grow: number, color: number, a: number, kind: number, grav: number, drag: number, floor = -1e9): void {
    const i = this.next;
    this.next = (i + 1) % MAX;
    this.px[i] = x;
    this.py[i] = y;
    this.pz[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.life[i] = life;
    this.max[i] = life;
    this.size[i] = size;
    this.grow[i] = grow;
    this.grav[i] = grav;
    this.drag[i] = drag;
    this.floor[i] = floor;
    this.rot[i] = Math.random() * 6.28;
    this.kind[i] = kind;
    _c.setHex(color);
    this.col[i * 4] = _c.r;
    this.col[i * 4 + 1] = _c.g;
    this.col[i * 4 + 2] = _c.b;
    this.col[i * 4 + 3] = a;
  }

  /** The tank's main gun went off at (x, y, z) along (dx, dy, dz): a flash, a blast of smoke. */
  muzzle(x: number, y: number, z: number, dx: number, dy: number, dz: number): void {
    this.spawn(x, y, z, 0, 0, 0, 0.12, 2.6, 2, 0xffd28a, 1, GLOW, 0, 0);
    this.spawn(x + dx * 0.8, y + dy * 0.8, z + dz * 0.8, dx * 6, dy * 6, dz * 6, 0.1, 1.8, 3, 0xffb050, 1, GLOW, 0, 4);
    for (let i = 0; i < 16; i++) {
      const s = 3 + Math.random() * 9;
      const sx = (Math.random() - 0.5) * 3;
      const sy = (Math.random() - 0.2) * 2;
      const sz = (Math.random() - 0.5) * 3;
      this.spawn(x, y, z, dx * s + sx, dy * s + sy, dz * s + sz, 1.4 + Math.random() * 1.2, 0.9, 2.2, 0x8a8478, 0.5, PUFF, -0.4, 2.2);
    }
    // Dust kicked up off the ground under the muzzle blast.
    for (let i = 0; i < 6; i++) this.spawn(x + (Math.random() - 0.5) * 3, y - 1.6, z + (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, 0.6, (Math.random() - 0.5) * 3, 1.6, 1.2, 1.6, 0x9a8f78, 0.35, PUFF, 0, 1.5);
  }

  /** The flash's size now, for a muzzle light (0..1), `t` seconds after the shot. */
  static flash(t: number): number {
    return muzzleFlash(t);
  }

  update(sim: Simulation, dt: number, cam: THREE.Vector3, night: number, time: number): void {
    this.mat.uniforms.uLight.value = 1 - night * 0.6;
    this.updateHoses(sim, dt, cam);
    this.frameSim = sim;
    this.frameDt = dt;
    this.frameCam.copy(cam);
    this.frameTime = time;
    if (sim.sinkingCars.size) sim.sinkingCars.forEach(this.sinkOne);
    // Forget cars that have gone under (or been removed) now and then.
    if (++this.sinkMark > 120 && this.sinkSeen.size) {
      this.sinkMark = 0;
      for (const id of this.sinkSeen.keys()) if (!sim.sinkingCars.has(id)) this.sinkSeen.delete(id);
    }
    this.stepParticles(dt);
  }

  /** One sinking car (bound: Map.forEach without a closure per frame). */
  private sinkOne = (s: { t: number; surface: number }, id: number): void => {
    const sim = this.frameSim!;
    let v: VehicleState | null = null;
    for (let i = 0; i < sim.vehicles.length; i++) if (sim.vehicles[i].id === id) {
      v = sim.vehicles[i];
      break;
    }
    if (!v) return;
    const cam = this.frameCam;
    if ((v.x - cam.x) ** 2 + (v.z - cam.z) ** 2 > 160 * 160) return;
    const age = sim.time - s.t;
    const L = v.spec.length;
    const W = v.spec.width;
    const y = s.surface + 0.03;
    const fx = Math.sin(v.heading);
    const fz = Math.cos(v.heading);
    let last = this.sinkSeen.get(id);
    if (last === undefined) {
      // In it goes: a splash up and out, and a ring.
      last = -1;
      const sp = Math.min(1.5, 0.4 + Math.hypot(v.vx, v.vz) * 0.08);
      for (let i = 0; i < 40; i++) {
        const u = (Math.random() - 0.5) * L;
        const w = (Math.random() - 0.5) * W;
        const out = 1.5 + Math.random() * 3;
        this.spawn(v.x + fx * u + fz * w, y, v.z + fz * u - fx * w, (Math.random() - 0.5) * out, (2.5 + Math.random() * 4) * sp, (Math.random() - 0.5) * out, 0.9 + Math.random() * 0.4, 0.5, 1.2, 0xe6f0f5, 0.7, PUFF, JET_G, 0.5, y);
      }
      this.spawn(v.x, y, v.z, 0, 0, 0, 2.2, L * 0.7, 0, 0xffffff, 0.55, RING, 0, 0);
    }
    // Bubbles over the hull, thinning out as it settles; rings now and then while it's going down.
    const top = v.y + v.spec.height;
    const under = top < s.surface;
    const rate = (under ? 14 : 30) * Math.max(0.15, 1 - age / 25);
    let n = rate * this.frameDt;
    while (n > 0) {
      if (n < 1 && Math.random() > n) break;
      n -= 1;
      // Air comes out mostly at the back and the cabin (the nose goes down first).
      const u = (Math.random() - 0.65) * L * 0.8;
      const w = (Math.random() - 0.5) * W * 0.9;
      this.spawn(v.x + fx * u + fz * w, y, v.z + fz * u - fx * w, (Math.random() - 0.5) * 0.3, 0.25 + Math.random() * 0.5, (Math.random() - 0.5) * 0.3, 0.35 + Math.random() * 0.4, 0.12 + Math.random() * 0.22, 1.4, 0xf2f7fa, 0.75, PUFF, 0, 1.2);
    }
    const ringGap = under ? 1.6 : 0.8;
    if (this.frameTime - last > ringGap * (0.8 + Math.random() * 0.4)) {
      this.sinkSeen.set(id, this.frameTime);
      const u = (Math.random() - 0.5) * L * 0.6;
      this.spawn(v.x + fx * u, y, v.z + fz * u, 0, 0, 0, 2.4, 0.6, 2.2, 0xffffff, 0.4, RING, 0, 0);
    } else if (last < 0) this.sinkSeen.set(id, this.frameTime);
  };

  private updateHoses(sim: Simulation, dt: number, cam: THREE.Vector3): void {
    let segs = 0;
    const calls = sim.services.calls;
    let any = false;
    for (let i = 0; i < calls.length; i++) if (calls[i].kind === 'fire' && calls[i].phase === 'working') any = true;
    // (hoses() makes a small list: only while a fire is being put out)
    const hoses = any ? sim.services.hoses() : null;
    if (hoses) {
      for (let h = 0; h < hoses.length && h < HOSES; h++) {
        const ho = hoses[h];
        if ((ho.x - cam.x) ** 2 + (ho.z - cam.z) ** 2 > 220 * 220) continue;
        // The nearest fire engine on a fire call: its pump panel, on the side facing the firefighter.
        let truck: VehicleState | null = null;
        let best = Infinity;
        for (let i = 0; i < calls.length; i++) {
          const c = calls[i];
          if (c.kind !== 'fire') continue;
          for (let j = 0; j < sim.vehicles.length; j++) {
            const v = sim.vehicles[j];
            if (v.id !== c.vehicle) continue;
            const d = (v.x - ho.x) ** 2 + (v.z - ho.z) ** 2;
            if (d < best) {
              best = d;
              truck = v;
            }
          }
        }
        // The nozzle: at the hands, a little ahead of the body towards the fire.
        const ax = ho.tx - ho.x;
        const az = ho.tz - ho.z;
        const al = Math.hypot(ax, az) || 1;
        const nx = ho.x + (ax / al) * 0.55;
        const ny = ho.y;
        const nz = ho.z + (az / al) * 0.55;
        if (truck && best < 60 * 60) {
          const fx = Math.sin(truck.heading);
          const fz = Math.cos(truck.heading);
          // (+x local is the truck's left: right(h) = (-cos h, sin h))
          const lx = fz;
          const lz = -fx;
          const side = (ho.x - truck.x) * lx + (ho.z - truck.z) * lz >= 0 ? 1 : -1;
          const pump = firePump(truck.spec.length, truck.spec.width, this.crewCab, PUMP);
          const back = pump.f;
          const half = pump.half;
          const px = truck.x + fx * back + lx * side * half;
          const pz = truck.z + fz * back + lz * side * half;
          const py = truck.y + pump.y;
          const ga = sim.city.groundHeight(px, pz);
          const gb = sim.city.groundHeight(ho.x, ho.z);
          hosePoints(px, py, pz, nx, ny, nz, ga, gb, HOSE_SEG, this.hosePts);
          const P = this.hosePts;
          for (let k = 0; k < HOSE_SEG - 1; k++) {
            _a.set(P[k * 3], P[k * 3 + 1], P[k * 3 + 2]);
            _b.set(P[k * 3 + 3], P[k * 3 + 4], P[k * 3 + 5]);
            _d.subVectors(_b, _a);
            const len = _d.length();
            if (len < 1e-4) continue;
            _q.setFromUnitVectors(UP, _d.multiplyScalar(1 / len));
            _m.compose(_a.add(_b).multiplyScalar(0.5), _q, _s.set(0.045, len + 0.02, 0.045));
            this.hoseMesh.setMatrixAt(segs++, _m);
          }
        }
        // The jet: drops from the nozzle on a low arc onto the fire, spray where they land.
        const T = jetVelocity(nx, ny, nz, ho.tx, ho.ty, ho.tz, 15, this.jet);
        const J = this.jet;
        let n = 70 * dt;
        while (n > 0) {
          if (n < 1 && Math.random() > n) break;
          n -= 1;
          const k = 1 + (Math.random() - 0.5) * 0.08;
          const sp = 0.5;
          this.spawn(nx, ny, nz, J[0] * k + (Math.random() - 0.5) * sp, J[1] * k + (Math.random() - 0.5) * sp, J[2] * k + (Math.random() - 0.5) * sp, T * (0.9 + Math.random() * 0.2), 0.16, 1.6, 0xdfeef6, 0.55, PUFF, JET_G, 0);
        }
        // Spray and steam off the car.
        let m = 26 * dt;
        while (m > 0) {
          if (m < 1 && Math.random() > m) break;
          m -= 1;
          const steam = Math.random() < 0.4;
          this.spawn(ho.tx + (Math.random() - 0.5) * 1.6, ho.ty + Math.random() * 0.6, ho.tz + (Math.random() - 0.5) * 1.6,
            (Math.random() - 0.5) * 2, steam ? 1.2 + Math.random() : 1.5 + Math.random() * 2, (Math.random() - 0.5) * 2,
            steam ? 2 + Math.random() : 0.5, steam ? 0.8 : 0.35, steam ? 1.5 : 2, steam ? 0xd5d8da : 0xe6f0f5, steam ? 0.35 : 0.5, PUFF, steam ? -0.3 : JET_G, 1.2);
        }
      }
    }
    this.hoseMesh.count = segs;
    this.hoseMesh.visible = segs > 0;
    if (segs) this.hoseMesh.instanceMatrix.needsUpdate = true;
  }

  private stepParticles(dt: number): void {
    let n = 0;
    const P = this.aPos;
    const C = this.aCol;
    const S = this.aSize;
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) continue;
      const k = Math.exp(-this.drag[i] * dt);
      this.vx[i] *= k;
      this.vz[i] *= k;
      this.vy[i] = this.vy[i] * k - this.grav[i] * dt;
      this.px[i] += this.vx[i] * dt;
      this.py[i] += this.vy[i] * dt;
      this.pz[i] += this.vz[i] * dt;
      if (this.py[i] < this.floor[i]) {
        // Back into the water: gone.
        this.life[i] = 0;
        continue;
      }
      this.size[i] *= 1 + this.grow[i] * dt;
      const f = this.life[i] / this.max[i];
      P[n * 3] = this.px[i];
      P[n * 3 + 1] = this.py[i];
      P[n * 3 + 2] = this.pz[i];
      C[n * 4] = this.col[i * 4];
      C[n * 4 + 1] = this.col[i * 4 + 1];
      C[n * 4 + 2] = this.col[i * 4 + 2];
      // Fade in fast, out with life.
      C[n * 4 + 3] = this.col[i * 4 + 3] * Math.min(1, f * 1.6) * Math.min(1, (1 - f) * 12 + 0.2);
      S[n * 3] = this.size[i];
      S[n * 3 + 1] = this.rot[i];
      S[n * 3 + 2] = this.kind[i];
      n++;
    }
    this.geo.instanceCount = n;
    this.mesh.visible = n > 0;
    if (n) {
      for (let j = 0; j < 3; j++) {
        const a = this.attrs[j];
        a.clearUpdateRanges();
        a.addUpdateRange(0, n * a.itemSize);
        a.needsUpdate = true;
      }
    }
  }
}

/** Light-bar colours: red, blue (police), white (fire engine, ambulance). */
const RED = new THREE.Color(1, 0.08, 0.06);
const BLUE = new THREE.Color(0.12, 0.25, 1);
const WHITE = new THREE.Color(1, 0.95, 0.9);

/**
 * Ultra: two point lights for the nearest flashing light bars (offered each frame while the cars are
 * drawn); they take the flash's colour and throw it on the street and the walls round the car. They are
 * two of the street lamps' pooled lights, borrowed only while a light bar is near (`commit` runs after
 * the lamps set theirs, and the lamps put them back each frame): two lights of their own made every lit
 * program loop over two more point lights on every pixel, siren or not. The light count never changes.
 */
export class SirenLights {
  readonly lights: THREE.PointLight[] = [];
  private ids = new Int32Array(2);
  private d = new Float64Array(2);
  private x = new Float64Array(2);
  private y = new Float64Array(2);
  private z = new Float64Array(2);
  private kinds: SirenKind[] = ['police', 'police'];
  private o = { a: 0, b: 0 };

  /** `lights`: the two borrowed lamp lights. */
  constructor(lights: THREE.PointLight[]) {
    for (let i = 0; i < 2; i++) this.lights.push(lights[i]);
  }

  begin(): void {
    this.ids.fill(-1);
    this.d.fill(Infinity);
  }

  /** A car with its siren on, `d` metres from the camera, light bar at (x, y, z). Keeps the nearest two. */
  offer(id: number, kind: SirenKind, d: number, x: number, y: number, z: number): void {
    let j = this.d[0] > this.d[1] ? 0 : 1;
    if (d >= this.d[j]) return;
    this.ids[j] = id;
    this.d[j] = d;
    this.x[j] = x;
    this.y[j] = y;
    this.z[j] = z;
    this.kinds[j] = kind;
  }

  commit(time: number): void {
    for (let i = 0; i < 2; i++) {
      const l = this.lights[i];
      // No light bar near: the light stays its lamp's.
      if (this.ids[i] < 0 || this.d[i] > 90) continue;
      sirenFlash(time, this.ids[i], this.kinds[i], this.o);
      l.position.set(this.x[i], this.y[i], this.z[i]);
      l.distance = 22;
      if (this.o.a) l.color.copy(RED);
      else if (this.o.b) l.color.copy(this.kinds[i] === 'police' ? BLUE : WHITE);
      l.intensity = this.o.a || this.o.b ? 55 : 0;
    }
  }
}
