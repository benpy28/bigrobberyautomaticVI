/**
 * Ultra / desktop High: a few dozen loose leaves, bits of paper and the odd plastic bag near the camera,
 * blown about by the renderer's wind (`windAt`), pulled along behind passing cars and scuffed by people
 * walking through (`stepLitter`, pure, in litterRules.ts). One InstancedMesh in the streetHD hard
 * material (same program as the other clutter), no shadows, nothing allocated per frame.
 * Also drives the shared wind / wetness uniforms (street-tree sway, wet litter).
 */
import * as THREE from 'three';
import type { City } from '../world/city';
import { BAG, densityOf, KIND, LEAF, LitterPool, PAPER, startVortex, stepLitter, swayAmp, windAt, type LitterWorld, type Movers, type WeatherKind, type Wind } from './litterRules';
import { Geo, HARD_WET, M, WIND_U } from './streetHD';

const POOL = 40;
const NEAR = 6;
const FAR = 36;
const DROP = 46;
const MAX_MOVERS = 48;

/** A curled card, both faces (leaves, paper, a bag), 1 x 1 m before scaling. */
function cardGeo(): THREE.BufferGeometry {
  const g = new Geo();
  const pg = new THREE.PlaneGeometry(1, 1, 4, 4).rotateX(-Math.PI / 2);
  const p = pg.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    p.setY(i, 0.12 * x * x * 4 * 0.25 + 0.04 * Math.sin(z * 5 + x * 2));
  }
  pg.computeVertexNormals();
  g.add(pg, M(), 0xffffff, 0.7, 0, 1);
  g.add(pg, M(), 0xdddddd, 0.7, 0, 1, { flip: true });
  return g.build();
}

const LEAF_C = [0x8a5a22, 0xa2672a, 0xb5822f, 0x7a3a1c, 0xc49a3a, 0x5f6e2a, 0x6f7a34, 0x9a4a22];
const PAPER_C = [0xeeebe2, 0xf4f2ea, 0xd8c8a0, 0xe0dccf, 0xc9b48a];
const BAG_C = [0xe8ece8, 0xdfe6ee, 0x2a2c30, 0x3b5a9a];

export interface WindInput {
  weather: WeatherKind;
  intensity: number;
  wetness: number;
  vehicles: readonly { x: number; z: number; vx: number; vz: number }[];
  peds: readonly { x: number; z: number; vx: number; vz: number }[];
  player: { x: number; z: number; vx: number; vz: number };
}

export class WindLitter {
  readonly mesh: THREE.InstancedMesh;
  readonly pool = new LitterPool(POOL);
  readonly wind: Wind = { x: 0, z: 0, speed: 0, gust: 0 };
  private movers: Movers = { data: new Float32Array(MAX_MOVERS * 5), count: 0 };
  private world: LitterWorld;
  private seeded = false;
  private waterfront = 0;
  private wfTimer = 0;
  private col = new THREE.Color();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  constructor(private city: City, hard: THREE.Material) {
    this.mesh = new THREE.InstancedMesh(cardGeo(), hard, POOL);
    this.mesh.name = 'litter-wind';
    this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.count = 0;
    this.world = {
      ground: (x, z) => city.groundHeight(x, z) + 0.008,
      wall: (x, z) => city.roofAt(x, z) !== -Infinity,
      kerb: (x, z) => city.raisedAt(x, z),
      water: (x, z) => !!city.waterAt(x, z) || x > city.coastX(z) - 2.5,
    };
  }

  /** A fresh piece somewhere outdoors 6-36 m from (cx, cz), lying on the ground. Renderer-only: Math.random. */
  private respawn(i: number, cx: number, cz: number): void {
    const c = this.city;
    for (let tries = 0; tries < 6; tries++) {
      const a = Math.random() * Math.PI * 2;
      const d = NEAR + Math.sqrt(Math.random()) * (FAR - NEAR);
      const x = cx + Math.cos(a) * d;
      const z = cz + Math.sin(a) * d;
      if (this.world.wall(x, z) || this.world.water(x, z)) continue;
      const dens = densityOf(c.districtAt(x, z).id);
      const r = Math.random();
      const pBag = 0.025 * dens.rubbish;
      const pPaper = 0.16 * dens.rubbish;
      const kind = r < pBag ? BAG : r < pBag + pPaper ? PAPER : LEAF;
      this.pool.place(i, kind, x, this.world.ground(x, z), z, Math.random());
      return;
    }
    // Nowhere found: park it far below (not drawn).
    this.pool.place(i, LEAF, cx, -1000, cz, 0.5);
  }

  update(dt: number, elapsed: number, input: WindInput): void {
    dt = Math.min(dt, 0.05);
    const c = this.city;
    // Where the camera looks at (the player): pieces live round that.
    const cx = input.player.x;
    const cz = input.player.z;
    // Waterfront: by the bay or open water (sampled every half second).
    this.wfTimer -= dt;
    if (this.wfTimer <= 0) {
      this.wfTimer = 0.5;
      let wf = Math.max(0, 1 - (c.coastX(cz) - cx) / 160);
      for (let k = 0; k < 4; k++) if (c.waterAt(cx + Math.sin(k * 1.57) * 18, cz + Math.cos(k * 1.57) * 18)) wf += 0.25;
      this.waterfront = Math.min(1, wf);
    }
    windAt(elapsed, input.weather, input.intensity, this.waterfront, false, this.wind);
    const w = this.wind;
    WIND_U.amp.value += (swayAmp(w.speed) - WIND_U.amp.value) * Math.min(1, dt * 2);
    if (w.speed > 0.01) WIND_U.dir.value.set(w.x / w.speed, w.z / w.speed);
    HARD_WET.value = input.wetness;

    const pool = this.pool;
    if (!this.seeded) {
      this.seeded = true;
      for (let i = 0; i < pool.n; i++) this.respawn(i, cx, cz);
    }
    // Who is stirring the air near here.
    const md = this.movers.data;
    let n = 0;
    for (let vi = 0; vi < input.vehicles.length && n < MAX_MOVERS; vi++) {
      const v = input.vehicles[vi];
      const dx = v.x - cx;
      const dz = v.z - cz;
      if (dx * dx + dz * dz > 55 * 55) continue;
      md[n * 5] = v.x; md[n * 5 + 1] = v.z; md[n * 5 + 2] = v.vx; md[n * 5 + 3] = v.vz; md[n * 5 + 4] = 1;
      n++;
    }
    const pl = input.player;
    if (n < MAX_MOVERS) {
      md[n * 5] = pl.x; md[n * 5 + 1] = pl.z; md[n * 5 + 2] = pl.vx; md[n * 5 + 3] = pl.vz; md[n * 5 + 4] = 0;
      n++;
    }
    for (let pi = 0; pi < input.peds.length && n < MAX_MOVERS; pi++) {
      const p = input.peds[pi];
      const dx = p.x - cx;
      const dz = p.z - cz;
      if (dx * dx + dz * dz > 45 * 45) continue;
      md[n * 5] = p.x; md[n * 5 + 1] = p.z; md[n * 5 + 2] = p.vx; md[n * 5 + 3] = p.vz; md[n * 5 + 4] = 0;
      n++;
    }
    this.movers.count = n;
    // Now and then a little whirl in a gust, by a wall near you.
    if (w.gust > 0.4 && input.weather !== 'fog' && Math.random() < dt / 25) {
      const a = Math.random() * Math.PI * 2;
      const d = 5 + Math.random() * 14;
      const x = cx + Math.cos(a) * d;
      const z = cz + Math.sin(a) * d;
      let byWall = false;
      for (let k = 0; k < 4 && !byWall; k++) byWall = this.world.wall(x + Math.sin(k * 1.57) * 2.5, z + Math.cos(k * 1.57) * 2.5);
      if (byWall && !this.world.wall(x, z)) startVortex(pool, x, z, 1.3 + Math.random() * 0.9, 2.2 + w.speed * 0.4, 3 + Math.random() * 3);
    }
    stepLitter(pool, dt, w, input.wetness, this.world, this.movers);
    // Recycle what blew away, sank, or lay still far off (a couple a frame).
    let recycled = 0;
    for (let i = 0; i < pool.n && recycled < 3; i++) {
      const dx = pool.px[i] - cx;
      const dz = pool.pz[i] - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 > DROP * DROP || pool.py[i] < -100 || this.world.water(pool.px[i], pool.pz[i]) || (pool.still[i] > 30 && d2 > 20 * 20)) {
        this.respawn(i, cx, cz);
        recycled++;
      }
    }
    // Draw.
    const mesh = this.mesh;
    let k = 0;
    for (let i = 0; i < pool.n; i++) {
      if (pool.py[i] < -100) continue;
      const kind = pool.kind[i];
      const sz = KIND[kind].size;
      const look = pool.look[i];
      const wet = pool.soak[i];
      if (kind === LEAF) {
        this.s.set(sz, sz, sz * 0.62);
        this.col.setHex(LEAF_C[Math.floor(look * LEAF_C.length) % LEAF_C.length]);
      } else if (kind === PAPER) {
        this.s.set(sz * (0.7 + look * 0.5), sz * (0.4 + wet * -0.3), sz * (1.1 - look * 0.4));
        this.col.setHex(PAPER_C[Math.floor(look * PAPER_C.length) % PAPER_C.length]);
      } else {
        // A bag billows: deeper curl in the air.
        const air = pool.py[i] - pool.gy[i] > 0.05 ? 1 : 0;
        this.s.set(sz, sz * (0.6 + air * 1.2), sz * 1.1);
        this.col.setHex(BAG_C[Math.floor(look * BAG_C.length) % BAG_C.length]);
      }
      this.q.setFromEuler(this.e.set(pool.rx[i], pool.ry[i], pool.rz[i]));
      this.m.compose(this.p.set(pool.px[i], pool.py[i] + 0.004, pool.pz[i]), this.q, this.s);
      mesh.setMatrixAt(k, this.m);
      mesh.setColorAt(k, this.col);
      k++;
    }
    mesh.count = k;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
}
