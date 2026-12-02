/**
 * Static city geometry, almost entirely instanced so the whole map is a few
 * dozen draw calls: facades with procedural lit windows (shader), hollow
 * walls and furnished interiors, road markings, traffic lights, lamps, palms,
 * ramps, beach and an animated ocean.
 */
import * as THREE from 'three';
import { City, DISTRICTS, LIGHT_CYCLE, rampProgress } from '../world/city';
import { CEILING, InteriorKind } from '../world/interiors';
import { forward, right } from '../core/math';
import { BOX, CONE, CYL, glow, mat, textTexture } from './materials';

export interface CityView {
  group: THREE.Group;
  /** Update animated bits (traffic lights, ocean, neon flicker). */
  update(time: number, simTime: number, night: number): void;
  windowUniforms: { uNight: { value: number } };
}

const LOC_COLORS: Record<string, string> = {
  store: '#ff5fb8', bank: '#ffd166', gunstore: '#ff4b2b', dealership: '#ffa200', hospital: '#ff3355', police: '#37b6ff',
};

const FLOOR_COLORS: Record<InteriorKind, number> = {
  store: 0xe8e4da, bank: 0xd9cfb8, gunstore: 0x5a524a, dealership: 0xf4f4f4, hospital: 0xeaf6f6, police: 0x9aa3ad,
  diner: 0xf2d0d8, club: 0x1a1024, office: 0xc8ccd2, apartment: 0xb08a64, warehouse: 0x6b6b66, boutique: 0xf6eadf,
};

/** Instanced helper: collects box transforms + colours, then builds one InstancedMesh. */
class BoxBatch {
  private mats: THREE.Matrix4[] = [];
  private cols: THREE.Color[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  add(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, ry = 0, rx = 0, rz = 0): void {
    this.e.set(rx, ry, rz);
    this.q.setFromEuler(this.e);
    this.m.compose(new THREE.Vector3(x, y, z), this.q, new THREE.Vector3(sx, sy, sz));
    this.mats.push(this.m.clone());
    this.cols.push(new THREE.Color(color));
  }
  get count(): number {
    return this.mats.length;
  }
  build(geo: THREE.BufferGeometry, material: THREE.Material, shadows: { cast: boolean; receive: boolean }): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, material, Math.max(1, this.mats.length));
    this.mats.forEach((m, i) => {
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, this.cols[i]);
    });
    mesh.count = this.mats.length;
    mesh.castShadow = shadows.cast;
    mesh.receiveShadow = shadows.receive;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    return mesh;
  }
}

/** Facade material: procedural window grid with randomly lit windows above the ground floor. */
function facadeMaterial(uNight: { value: number }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0.05 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = uNight;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vONormal;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 wp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
        #endif
        vWPos = (modelMatrix * wp).xyz;
        vONormal = normal;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vONormal;\nuniform float uNight;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (abs(vONormal.y) < 0.5 && vWPos.y > ${(CEILING + 0.6).toFixed(1)}) {
          float u = abs(vONormal.x) > 0.5 ? vWPos.z : vWPos.x;
          vec2 cell = vec2(u / 3.1, (vWPos.y - ${(CEILING + 0.6).toFixed(1)}) / 3.4);
          vec2 f = fract(cell);
          float win = step(0.16, f.x) * step(f.x, 0.84) * step(0.2, f.y) * step(f.y, 0.8);
          float h = fract(sin(dot(floor(cell) + floor(vWPos.xz / 40.0), vec2(12.9898, 78.233))) * 43758.5453);
          vec3 lit = mix(vec3(1.0, 0.72, 0.42), vec3(0.55, 0.85, 1.0), step(0.62, fract(h * 7.3)));
          lit = mix(lit, vec3(1.0, 0.45, 0.85), step(0.93, fract(h * 13.1)));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.06, 0.08, 0.14), win * 0.88);
          float on = step(0.42 - uNight * 0.15, h);
          totalEmissiveRadiance += win * on * lit * (0.25 + uNight * 1.1);
          // Floor slab lines.
          float slab = 1.0 - step(0.04, f.y);
          diffuseColor.rgb *= 1.0 - slab * 0.25;
        }`,
      );
  };
  return m;
}

export function buildCity(city: City): CityView {
  const group = new THREE.Group();
  const uNight = { value: 0 };
  const bounds = city.bounds;
  const W = bounds.maxX - bounds.minX;
  const D = bounds.maxZ - bounds.minZ;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cz = (bounds.minZ + bounds.maxZ) / 2;

  // ---- Ground: asphalt everywhere + land skirt outside the city.
  const asphalt = new THREE.Mesh(new THREE.PlaneGeometry(W + 600, D + 600).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2b2a33, roughness: 0.95 }));
  asphalt.position.set(cx - 250, 0, cz);
  asphalt.receiveShadow = true;
  group.add(asphalt);

  // ---- Sidewalks / parks / blocks.
  const walk = new BoxBatch();
  const grass = new BoxBatch();
  for (const b of city.blocks) {
    const w = b.box.maxX - b.box.minX;
    const d = b.box.maxZ - b.box.minZ;
    const tint = new THREE.Color(0xb9b4c4).lerp(new THREE.Color(DISTRICTS[b.district].mapColor), 0.12).getHex();
    walk.add((b.box.minX + b.box.maxX) / 2, 0.04, (b.box.minZ + b.box.maxZ) / 2, w, 0.08, d, tint);
    if (b.park) grass.add((b.box.minX + b.box.maxX) / 2, 0.06, (b.box.minZ + b.box.maxZ) / 2, w - 6, 0.1, d - 6, 0x4fae5a);
    // Curb edge darker strip.
    for (const [x, z, sx, sz] of [
      [(b.box.minX + b.box.maxX) / 2, b.box.minZ + 0.15, w, 0.3], [(b.box.minX + b.box.maxX) / 2, b.box.maxZ - 0.15, w, 0.3],
      [b.box.minX + 0.15, (b.box.minZ + b.box.maxZ) / 2, 0.3, d], [b.box.maxX - 0.15, (b.box.minZ + b.box.maxZ) / 2, 0.3, d],
    ]) walk.add(x, 0.05, z, sx, 0.1, sz, 0x8e8a99);
  }
  const blockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
  group.add(walk.build(BOX, blockMat, { cast: false, receive: true }));
  group.add(grass.build(BOX, blockMat, { cast: false, receive: true }));

  // ---- Road markings.
  const marks = new BoxBatch();
  const yellow = 0xffd23f;
  const white = 0xf2f2f2;
  const segs = (roads: typeof city.roadsX, cross: typeof city.roadsZ, alongZ: boolean) => {
    for (const r of roads) {
      for (let j = 0; j < cross.length - 1; j++) {
        const a = cross[j].c + cross[j].width / 2;
        const b = cross[j + 1].c - cross[j + 1].width / 2;
        const len = b - a;
        const mid = (a + b) / 2;
        const put = (off: number, along: number, l: number, w: number, color: number) => {
          if (alongZ) marks.add(r.c + off, 0.015, along, w, 0.02, l, color);
          else marks.add(along, 0.015, r.c + off, l, 0.02, w, color);
        };
        if (r.avenue) {
          put(-0.18, mid, len, 0.14, yellow);
          put(0.18, mid, len, 0.14, yellow);
          for (const s of [-1, 1]) for (let t = a + 2; t < b - 2; t += 6) put(s * (r.width / 4), t + 1.5, 3, 0.14, white);
        } else {
          for (let t = a + 2; t < b - 2; t += 6) put(0, t + 1.5, 3, 0.14, white);
        }
        for (const s of [-1, 1]) put(s * (r.width / 2 - 0.5), mid, len, 0.12, white);
        // Crosswalks + stop lines at both ends.
        for (const [end, dir] of [[a, 1], [b, -1]] as const) {
          for (let k = -r.width / 2 + 1; k < r.width / 2 - 0.5; k += 1.2) put(k + 0.3, end + dir * 1.6, 2.6, 0.6, white);
          put(0, end + dir * 3.4, r.width - 1, 0.35, white);
        }
      }
    }
  };
  segs(city.roadsX, city.roadsZ, true);
  segs(city.roadsZ, city.roadsX, false);
  group.add(marks.build(BOX, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 }), { cast: false, receive: true }));

  // ---- Buildings: walls, lintels and upper floors with the window shader.
  const facade = new BoxBatch();
  const furniture = new BoxBatch();
  const glowFurn = new BoxBatch();
  for (const s of city.solids) {
    const w = s.box.maxX - s.box.minX;
    const d = s.box.maxZ - s.box.minZ;
    const h = s.maxY - s.minY;
    const x = (s.box.minX + s.box.maxX) / 2;
    const z = (s.box.minZ + s.box.maxZ) / 2;
    const y = (s.minY + s.maxY) / 2;
    if (s.kind === 'doorway') continue;
    if (s.kind === 'furniture') (s.glow > 0 ? glowFurn : furniture).add(x, y, z, w, Math.max(0.02, h), d, s.glow > 0 ? new THREE.Color(s.color).multiplyScalar(Math.min(1.4, s.glow)).getHex() : s.color);
    else facade.add(x, y, z, w, h, d, s.kind === 'core' ? new THREE.Color(s.color).multiplyScalar(0.97).getHex() : s.color);
  }
  group.add(facade.build(BOX, facadeMaterial(uNight), { cast: true, receive: true }));
  group.add(furniture.build(BOX, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 }), { cast: false, receive: true }));
  group.add(glowFurn.build(BOX, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), { cast: false, receive: false }));

  // Interior floors, ceilings, roofs, door frames, awnings, neon, rooftop clutter.
  const floors = new BoxBatch();
  const trim = new BoxBatch();
  const neon = new BoxBatch();
  for (const b of city.buildings) {
    const bx = (b.box.minX + b.box.maxX) / 2;
    const bz = (b.box.minZ + b.box.maxZ) / 2;
    const bw = b.box.maxX - b.box.minX;
    const bd = b.box.maxZ - b.box.minZ;
    floors.add(bx, 0.09, bz, bw - 1.2, 0.02, bd - 1.2, FLOOR_COLORS[b.interior]);
    floors.add(bx, CEILING - 0.01, bz, bw - 1.2, 0.02, bd - 1.2, 0xeeeae2); // ceiling underside
    if (b.height <= CEILING) floors.add(bx, b.height + 0.05, bz, bw, 0.1, bd, 0x555060);
    // Roof parapet + clutter.
    trim.add(bx, b.height + 0.3, bz, bw + 0.3, 0.6, bd + 0.3, new THREE.Color(b.color).multiplyScalar(0.8).getHex());
    trim.add(bx, b.height + 0.35, bz, bw - 0.6, 0.62, bd - 0.6, 0x3b3946);
    if (b.roof === 1) trim.add(bx + bw * 0.2, b.height + 1.6, bz, 2.2, 2.6, 2.2, 0x7c5a3a);
    if (b.roof === 2) for (let i = 0; i < 3; i++) trim.add(bx - bw * 0.25 + i * 1.6, b.height + 1, bz + bd * 0.2, 1.2, 0.9, 1.2, 0xb8c2cc);
    if (b.roof === 3 && b.height > 30) {
      trim.add(bx, b.height + 6, bz, 0.25, 12, 0.25, 0x999999);
      neon.add(bx, b.height + 12.2, bz, 0.5, 0.5, 0.5, 0xff2030);
    }
    // Door frame + awning + neon band on the street face.
    const d = b.door;
    const f = forward(d.facing);
    const r = right(d.facing);
    const ry = d.facing;
    const fx = d.x + f.x * 0.05;
    const fz = d.z + f.z * 0.05;
    const doorGlow = b.neon ?? 0xfff1c9;
    neon.add(fx, 2.78, fz, 2.1, 0.08, 0.1, doorGlow, ry);
    neon.add(fx + r.x * 1.0, 1.4, fz + r.z * 1.0, 0.08, 2.8, 0.1, doorGlow, ry);
    neon.add(fx - r.x * 1.0, 1.4, fz - r.z * 1.0, 0.08, 2.8, 0.1, doorGlow, ry);
    if (b.interior !== 'apartment' && b.interior !== 'warehouse' && b.interior !== 'office') {
      trim.add(d.x + f.x * 1.0, 3.3, d.z + f.z * 1.0, 3.6, 0.12, 2.0, b.neon ?? 0xff5fb8, ry, -0.18);
    }
    if (b.neon !== null) {
      const facadeW = d.side === 'x-' || d.side === 'x+' ? bd : bw;
      for (const y of [CEILING + 0.3, b.height - 0.8]) {
        if (y < CEILING || y > b.height) continue;
        neon.add(d.x + f.x * 0.08, y, d.z + f.z * 0.08, facadeW * 0.96, 0.18, 0.08, b.neon, ry);
      }
      if (b.height > 14) {
        // Vertical blade sign at one end of the facade.
        const ox = r.x * (facadeW / 2 - 1.2);
        const oz = r.z * (facadeW / 2 - 1.2);
        neon.add(d.x + f.x * 0.8 + ox, Math.min(b.height - 2, 11), d.z + f.z * 0.8 + oz, 0.25, Math.min(b.height - 6, 9), 1.2, b.neon, ry);
      }
    }
  }
  group.add(floors.build(BOX, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.05 }), { cast: false, receive: true }));
  group.add(trim.build(BOX, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75 }), { cast: true, receive: true }));
  const neonMesh = neon.build(BOX, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), { cast: false, receive: false });
  group.add(neonMesh);

  const rings: THREE.Mesh[] = [];
  // ---- Shop signs (canvas text) above location doors.
  for (const l of city.locations) {
    const d = l.building.door;
    const f = forward(d.facing);
    const tex = textTexture(l.name.toUpperCase(), LOC_COLORS[l.kind] ?? '#ffffff');
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.5), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    sign.position.set(d.x + f.x * 0.35, 3.9, d.z + f.z * 0.35);
    sign.rotation.y = d.facing;
    group.add(sign);
    // Floor marker ring at the counter.
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.15, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(LOC_COLORS[l.kind] ?? '#ffffff'), transparent: true, opacity: 0.8, toneMapped: false }));
    ring.position.set(l.x, 0.12, l.z);
    rings.push(ring);
    group.add(ring);
  }

  // ---- Traffic lights: a head on the near-right corner of every approach.
  const poles = new BoxBatch();
  const lampSlots: { node: number; axis: 'x' | 'z'; color: 'red' | 'amber' | 'green' }[] = [];
  const lamps = new BoxBatch();
  for (const n of city.traffic.nodes) {
    for (const nb of city.traffic.neighbours(n.id)) {
      const m = city.traffic.nodes[nb];
      // Traffic coming from m towards n.
      const dx = n.x - m.x;
      const dz = n.z - m.z;
      const len = Math.hypot(dx, dz);
      const ux = dx / len;
      const uz = dz / len;
      const axis: 'x' | 'z' = Math.abs(ux) > Math.abs(uz) ? 'x' : 'z';
      const travelRoad = axis === 'z' ? city.roadsX[n.gx] : city.roadsZ[n.gz];
      const crossRoad = axis === 'z' ? city.roadsZ[n.gz] : city.roadsX[n.gx];
      const h = Math.atan2(ux, uz);
      const rr = right(h);
      const px = n.x + rr.x * (travelRoad.width / 2 + 1) - ux * (crossRoad.width / 2 + 1);
      const pz = n.z + rr.z * (travelRoad.width / 2 + 1) - uz * (crossRoad.width / 2 + 1);
      poles.add(px, 2.6, pz, 0.18, 5.2, 0.18, 0x2a2a30);
      // Arm reaching over the road.
      const armLen = travelRoad.width / 2;
      poles.add(px - rr.x * armLen / 2, 5.1, pz - rr.z * armLen / 2, Math.abs(rr.x) * armLen + 0.15, 0.14, Math.abs(rr.z) * armLen + 0.15, 0x2a2a30);
      const hx = px - rr.x * (armLen - 0.5);
      const hz = pz - rr.z * (armLen - 0.5);
      poles.add(hx, 4.4, hz, 0.45, 1.4, 0.45, 0x16161a);
      (['red', 'amber', 'green'] as const).forEach((c, i) => {
        lamps.add(hx - ux * 0.24, 4.85 - i * 0.43, hz - uz * 0.24, 0.3, 0.3, 0.06, 0x222222, h);
        lampSlots.push({ node: n.id, axis, color: c });
      });
    }
  }
  group.add(poles.build(BOX, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.4 }), { cast: true, receive: false }));
  const lampMesh = lamps.build(BOX, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), { cast: false, receive: false });
  group.add(lampMesh);

  // ---- Props: street lamps, palms, hydrants, benches.
  const lampPole = new BoxBatch();
  const bulbs = new BoxBatch();
  const trunks = new BoxBatch();
  const fronds = new BoxBatch();
  const small = new BoxBatch();
  for (const p of city.props) {
    if (p.kind === 'lamp') {
      lampPole.add(p.x, 3.5, p.z, 0.16, 7, 0.16, 0x3a3a44);
      const f = forward(p.rot);
      lampPole.add(p.x - f.x * 0.9, 6.95, p.z - f.z * 0.9, Math.abs(f.x) * 1.8 + 0.12, 0.12, Math.abs(f.z) * 1.8 + 0.12, 0x3a3a44);
      bulbs.add(p.x - f.x * 1.7, 6.8, p.z - f.z * 1.7, 0.5, 0.18, 0.5, 0xffd9a0);
    } else if (p.kind === 'palm') {
      const lean = 0.12 + (Math.abs(Math.sin(p.rot * 3)) * 0.12);
      const lx = Math.sin(p.rot) * lean;
      const lz = Math.cos(p.rot) * lean;
      const h = 7 + Math.abs(Math.sin(p.rot * 7)) * 4;
      for (let i = 0; i < 4; i++) {
        const t = (i + 0.5) / 4;
        trunks.add(p.x + lx * h * t * t, h * t, p.z + lz * h * t * t, 0.42 - i * 0.05, h / 4 + 0.1, 0.42 - i * 0.05, i % 2 ? 0x8b6a45 : 0x7a5c3c, 0, lz * 1.5 * t, -lx * 1.5 * t);
      }
      const tx = p.x + lx * h;
      const tz = p.z + lz * h;
      for (let k = 0; k < 7; k++) {
        const a = p.rot + (k / 7) * Math.PI * 2;
        fronds.add(tx + Math.sin(a) * 1.4, h - 0.2, tz + Math.cos(a) * 1.4, 0.9, 0.08, 3.2, k % 2 ? 0x2f9e44 : 0x3cb554, a, 0.45);
      }
      fronds.add(tx, h + 0.1, tz, 0.6, 0.5, 0.6, 0x6b4f2a);
    } else if (p.kind === 'hydrant') {
      small.add(p.x, 0.4, p.z, 0.3, 0.8, 0.3, 0xe63946);
    } else {
      small.add(p.x, 0.45, p.z, 2.2, 0.12, 0.6, 0x8b5e3c, p.rot);
      small.add(p.x, 0.22, p.z, 2.0, 0.44, 0.1, 0x333333, p.rot);
    }
  }
  const metal = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.5 });
  group.add(lampPole.build(BOX, metal, { cast: true, receive: false }));
  group.add(bulbs.build(BOX, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), { cast: false, receive: false }));
  group.add(trunks.build(CYL, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), { cast: true, receive: false }));
  group.add(fronds.build(BOX, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side: THREE.DoubleSide }), { cast: true, receive: false }));
  group.add(small.build(BOX, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }), { cast: true, receive: false }));
  // Warm pools of light under lamps (cheap fake: additive discs).
  const pool = new BoxBatch();
  for (const p of city.props) if (p.kind === 'lamp') {
    const f = forward(p.rot);
    pool.add(p.x - f.x * 1.7, 0.1, p.z - f.z * 1.7, 9, 1, 9, 0xffb860);
  }
  const poolGeo = new THREE.CircleGeometry(0.5, 20).rotateX(-Math.PI / 2);
  const poolMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  group.add(pool.build(poolGeo, poolMat, { cast: false, receive: false }));

  // ---- Ramps (wedges with chevrons).
  for (const r of city.ramps) {
    const w = r.box.maxX - r.box.minX;
    const d = r.box.maxZ - r.box.minZ;
    const geo = new THREE.BufferGeometry();
    const corners = [
      [r.box.minX, r.box.minZ], [r.box.maxX, r.box.minZ], [r.box.maxX, r.box.maxZ], [r.box.minX, r.box.maxZ],
    ].map(([x, z]) => [x, r.height * rampProgress(r, x, z), z]);
    const pos: number[] = [];
    const tri = (a: number[], b: number[], c: number[]) => pos.push(...a, ...b, ...c);
    const g = (i: number) => [corners[i][0], 0, corners[i][2]];
    const t = (i: number) => corners[i];
    tri(t(0), t(2), t(1));
    tri(t(0), t(3), t(2));
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      tri(g(i), g(j), t(j));
      tri(g(i), t(j), t(i));
    }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xffa200, roughness: 0.6, side: THREE.DoubleSide }));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    const along = r.dir === 'x+' || r.dir === 'x-';
    for (let k = 0; k < 3; k++) {
      const tt = 0.2 + k * 0.3;
      const x = along ? (r.dir === 'x+' ? r.box.minX + w * tt : r.box.maxX - w * tt) : (r.box.minX + r.box.maxX) / 2;
      const z = along ? (r.box.minZ + r.box.maxZ) / 2 : r.dir === 'z+' ? r.box.minZ + d * tt : r.box.maxZ - d * tt;
      const stripe = new THREE.Mesh(BOX, glow(0x111111));
      stripe.position.set(x, r.height * tt + 0.03, z);
      stripe.scale.set(along ? 0.5 : w * 0.9, 0.04, along ? d * 0.9 : 0.5);
      stripe.rotation.set(along ? 0 : (r.dir === 'z+' ? -1 : 1) * Math.atan(r.height / d), 0, along ? (r.dir === 'x+' ? 1 : -1) * Math.atan(r.height / w) : 0);
      group.add(stripe);
    }
  }

  // ---- Beach, lifeguard towers, ocean.
  const beach = city.beach;
  const sand = new THREE.Mesh(new THREE.BoxGeometry(beach.maxX - beach.minX + 40, 0.12, beach.maxZ - beach.minZ + 300), new THREE.MeshStandardMaterial({ color: 0xf3dcae, roughness: 1 }));
  sand.position.set((beach.minX + beach.maxX) / 2 + 20, 0.02, (beach.minZ + beach.maxZ) / 2);
  sand.receiveShadow = true;
  group.add(sand);
  for (let i = 0; i < 4; i++) {
    const z = beach.minZ + 60 + i * ((beach.maxZ - beach.minZ - 120) / 3);
    const x = beach.maxX - 14;
    const tower = new THREE.Group();
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const leg = new THREE.Mesh(BOX, mat(0xffffff));
      leg.scale.set(0.15, 2.6, 0.15);
      leg.position.set(sx * 0.9, 1.3, sz * 0.9);
      tower.add(leg);
    }
    const hut = new THREE.Mesh(BOX, mat([0xff5fb8, 0x18f0ff, 0xfff04f, 0x2ef2a0][i]));
    hut.scale.set(2.4, 1.8, 2.4);
    hut.position.y = 3.4;
    hut.castShadow = true;
    tower.add(hut);
    const roof = new THREE.Mesh(CONE, mat(0xffffff));
    roof.scale.set(2, 1, 2);
    roof.position.y = 4.8;
    tower.add(roof);
    tower.position.set(x, 0, z);
    group.add(tower);
  }
  const oceanGeo = new THREE.PlaneGeometry(900, D + 900, 90, 90).rotateX(-Math.PI / 2);
  const oceanMat = new THREE.MeshStandardMaterial({ color: 0x1aa6b7, roughness: 0.15, metalness: 0.3, transparent: true, opacity: 0.92 });
  const uTime = { value: 0 };
  oceanMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying float vWave;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float wv = sin(position.x * 0.08 + uTime * 1.3) * 0.35 + sin(position.z * 0.11 + uTime * 0.9) * 0.25 + sin((position.x + position.z) * 0.21 + uTime * 2.1) * 0.08;
        transformed.y += wv;
        vWave = wv;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vWave;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.6, 0.95, 1.0) * smoothstep(0.35, 0.6, vWave) * 0.35;');
  };
  const ocean = new THREE.Mesh(oceanGeo, oceanMat);
  ocean.position.set(beach.maxX + 450 - 10, -0.25, cz);
  group.add(ocean);

  // ---- Hills / distant skyline silhouettes to frame the city (west, north, south).
  const far = new BoxBatch();
  for (let i = 0; i < 80; i++) {
    const side = i % 3;
    const t = (i / 80) * 2 - 1;
    const h = 30 + ((i * 37) % 70);
    const x = side === 0 ? bounds.minX - 90 - (i % 5) * 20 : cx + t * W * 0.6;
    const z = side === 0 ? cz + t * D * 0.7 : side === 1 ? bounds.maxZ + 90 + (i % 4) * 18 : bounds.minZ - 90 - (i % 4) * 18;
    far.add(x, h / 2, z, 18 + (i % 4) * 6, h, 18 + (i % 3) * 7, [0x4a3d6b, 0x5b4a7d, 0x3d3460][i % 3]);
  }
  group.add(far.build(BOX, facadeMaterial(uNight), { cast: false, receive: false }));

  // ---- Animation.
  const red = new THREE.Color(0xff2a2a);
  const amber = new THREE.Color(0xffb020);
  const green = new THREE.Color(0x30ff7a);
  const off = new THREE.Color(0x221d1d);
  let lightTick = 0;
  const update = (time: number, simTime: number, night: number) => {
    uNight.value = night;
    uTime.value = time;
    poolMat.opacity = 0.05 + night * 0.28;
    lightTick -= 1;
    if (lightTick <= 0) {
      lightTick = 6;
      lampSlots.forEach((s, i) => {
        const st = city.lightState(s.node, s.axis, simTime);
        const on = st === s.color;
        lampMesh.setColorAt(i, on ? (s.color === 'red' ? red : s.color === 'amber' ? amber : green) : off);
      });
      if (lampMesh.instanceColor) lampMesh.instanceColor.needsUpdate = true;
    }
    for (const r of rings) (r.material as THREE.MeshBasicMaterial).opacity = 0.5 + Math.sin(time * 4) * 0.3;
  };
  void LIGHT_CYCLE;
  return { group, update, windowUniforms: { uNight } };
}
