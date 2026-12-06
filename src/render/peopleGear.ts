/**
 * Ultra people: things worn over the body — hoods up, hard hats, headphones, sunglasses, backpacks
 * and cross-body bags. Rigid instanced meshes riding on the head, chest and pelvis bones (their skin
 * matrices, so they follow each person's proportions). Render-only.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { B, buildHat, eyeCentres, makeBodyType } from './peopleMesh';
import type { Lod } from './peopleMesh';
import { GEAR } from './peopleLook';
import type { Look } from './peopleLook';
import { makeGearMaterial } from './peopleShader';
import { uploadPrefix } from './instanceUpload';

class Rigid {
  readonly mesh: THREE.InstancedMesh;
  private n = 0;
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, cap: number, shadow = true) {
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = shadow;
    this.mesh.receiveShadow = true;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
  }
  push(m: THREE.Matrix4, col?: THREE.Color): void {
    if (this.n >= this.mesh.instanceMatrix.count) return;
    this.mesh.setMatrixAt(this.n, m);
    if (col) this.mesh.setColorAt(this.n, col);
    this.n++;
  }
  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    uploadPrefix(this.mesh.instanceMatrix, this.n);
    uploadPrefix(this.mesh.instanceColor, this.n);
    this.n = 0;
  }
}

function clean(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  n.deleteAttribute('uv');
  return n;
}
function merge(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  return mergeGeometries(gs.map(clean))!;
}
function rbox(w: number, h: number, d: number, x: number, y: number, z: number, r: number, rotY = 0, rotX = 0): THREE.BufferGeometry {
  const g = new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.2, h / 2.2, d / 2.2));
  if (rotX) g.rotateX(rotX);
  if (rotY) g.rotateY(rotY);
  g.translate(x, y, z);
  return g;
}
/** A flat strap (ribbon) along a path, `w` wide and `t` thick, its flat side facing `up` x tangent. */
function strap(pts: number[][], w: number, t: number, closed = false): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])), closed);
  const g = new THREE.TubeGeometry(curve, 48, 1, 6, closed);
  // flatten the round tube into a strap: scale its cross-section along the binormal / normal
  const pos = g.getAttribute('position');
  const frames = curve.computeFrenetFrames(48, closed);
  const v = new THREE.Vector3();
  for (let i = 0; i <= 48; i++) {
    const c = curve.getPointAt(i / 48);
    const N = frames.normals[i], Bn = frames.binormals[i];
    for (let j = 0; j <= 6; j++) {
      const k = i * 7 + j;
      v.fromBufferAttribute(pos, k).sub(c);
      const a = v.dot(N), b = v.dot(Bn);
      v.copy(c).addScaledVector(N, a * t / 2).addScaledVector(Bn, b * w / 2);
      pos.setXYZ(k, v.x, v.y, v.z);
    }
  }
  g.computeVertexNormals();
  return g;
}

/** Backpack (chest bind space): body, front pocket, top handle and two shoulder straps. */
function backpackGeo(): THREE.BufferGeometry {
  const parts = [
    rbox(0.28, 0.38, 0.13, 0, 1.2, -0.205, 0.045, 0, -0.06),
    rbox(0.22, 0.15, 0.05, 0, 1.08, -0.282, 0.02, 0, -0.06),
    strap([[-0.05, 1.395, -0.2], [0, 1.43, -0.2], [0.05, 1.395, -0.2]], 0.018, 0.008),
  ];
  for (const s of [1, -1]) {
    parts.push(strap([[s * 0.075, 1.36, -0.15], [s * 0.095, 1.455, -0.085], [s * 0.11, 1.468, 0.0], [s * 0.115, 1.42, 0.09], [s * 0.118, 1.3, 0.122], [s * 0.128, 1.16, 0.105], [s * 0.15, 1.06, 0.03], [s * 0.13, 1.04, -0.12]], 0.05, 0.008));
  }
  return merge(parts);
}

/** Cross-body bag: the strap (chest space, left shoulder to right hip) and the bag (pelvis space). */
function bagStrapGeo(): THREE.BufferGeometry {
  return merge([
    strap([[0.11, 1.468, -0.02], [0.07, 1.43, 0.1], [0.0, 1.31, 0.13], [-0.09, 1.18, 0.12], [-0.16, 1.07, 0.085], [-0.2, 0.99, 0.02]], 0.032, 0.006),
    strap([[0.11, 1.468, -0.02], [0.05, 1.38, -0.135], [-0.06, 1.22, -0.15], [-0.16, 1.07, -0.11], [-0.205, 0.99, -0.02]], 0.032, 0.006),
  ]);
}
function bagGeo(): THREE.BufferGeometry {
  // pelvis bind space (the pelvis joint is at y 0.97)
  return merge([rbox(0.065, 0.17, 0.23, -0.238, 0.94, 0.0, 0.025), rbox(0.07, 0.06, 0.235, -0.24, 1.0, 0.0, 0.02)]);
}

/** Sunglasses (head bind space): two dark lenses and a frame. */
function shadesGeo(): { lens: THREE.BufferGeometry; frame: THREE.BufferGeometry } {
  const [[ex, ey, ez]] = eyeCentres(makeBodyType(0));
  const z = ez + 0.024;
  const lenses: THREE.BufferGeometry[] = [];
  const frames: THREE.BufferGeometry[] = [];
  for (const s of [1, -1]) {
    const shape = new THREE.Shape();
    for (let i = 0; i <= 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      const c = Math.cos(a), sn = Math.sin(a);
      // rounded trapezoid, a little deeper on the outer side
      const x = Math.sign(c) * Math.pow(Math.abs(c), 0.6) * 0.026;
      const y = Math.sign(sn) * Math.pow(Math.abs(sn), 0.7) * (sn > 0 ? 0.018 : 0.021) + (c * s > 0 ? -0.002 : 0);
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    const g = new THREE.ShapeGeometry(shape, 1);
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i);
      // wrap round the face
      pos.setXYZ(i, s * ex + x, ey + 0.002 + y, z - (s * x > 0 ? (s * x) * (s * x) * 6 : 0) - y * y * 2);
    }
    g.computeVertexNormals();
    lenses.push(g);
    const rim = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * (ex - 0.026), ey + 0.019, z),
      new THREE.Vector3(s * ex, ey + 0.022, z + 0.001),
      new THREE.Vector3(s * (ex + 0.026), ey + 0.017, z - 0.004),
    ]);
    frames.push(new THREE.TubeGeometry(rim, 10, 0.0022, 5, false));
    const arm = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * (ex + 0.026), ey + 0.015, z - 0.004),
      new THREE.Vector3(s * 0.074, ey + 0.012, z - 0.03),
      new THREE.Vector3(s * 0.08, ey + 0.008, -0.005),
      new THREE.Vector3(s * 0.078, ey - 0.012, -0.024),
    ]);
    frames.push(new THREE.TubeGeometry(arm, 14, 0.0017, 4, false));
  }
  const bridge = new THREE.CatmullRomCurve3([new THREE.Vector3(-ex + 0.026, ey + 0.016, z), new THREE.Vector3(0, ey + 0.012, z + 0.006), new THREE.Vector3(ex - 0.026, ey + 0.016, z)]);
  frames.push(new THREE.TubeGeometry(bridge, 8, 0.0018, 4, false));
  return { lens: merge(lenses), frame: merge(frames) };
}

export class PeopleGear {
  readonly group = new THREE.Group();
  private hood: Rigid;
  private hardhat: Rigid;
  private phones: Rigid;
  private lens: Rigid;
  private frame: Rigid;
  private pack: Rigid;
  private bagStrap: Rigid;
  private bag: Rigid;
  private m = new THREE.Matrix4();
  private head = new THREE.Matrix4();
  private col = new THREE.Color();

  constructor(max = 160) {
    const fabric = makeGearMaterial(4, 0.85);
    fabric.side = THREE.DoubleSide;
    this.hood = new Rigid(buildHat('hood'), fabric, max);
    this.hardhat = new Rigid(buildHat('hardhat'), makeGearMaterial(2, 0.42), max);
    this.phones = new Rigid(buildHat('phones'), makeGearMaterial(2, 0.35), max);
    const sh = shadesGeo();
    this.lens = new Rigid(sh.lens, new THREE.MeshPhysicalMaterial({ color: 0x050607, roughness: 0.15, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.15, side: THREE.DoubleSide }), max, false);
    this.frame = new Rigid(sh.frame, makeGearMaterial(2, 0.3), max, false);
    const nylon = makeGearMaterial(4, 0.6);
    this.pack = new Rigid(backpackGeo(), nylon, max);
    this.bagStrap = new Rigid(bagStrapGeo(), nylon, max);
    this.bag = new Rigid(bagGeo(), makeGearMaterial(5, 0.5), max);
    for (const r of [this.hood, this.hardhat, this.phones, this.lens, this.frame, this.pack, this.bagStrap, this.bag]) this.group.add(r.mesh);
  }

  /** One person's gear; `skin(bone)` returns that bone's skin matrix (scratch: copied at once). */
  push(look: Look, skin: (bone: number) => THREE.Matrix4, lod: Lod, dist: number): void {
    const g = look.gear;
    if (!g) return;
    this.head.copy(skin(B.head));
    if (g & GEAR.hood) this.hood.push(this.head, look.gearCol);
    if (g & GEAR.hardhat) this.hardhat.push(this.head, look.gearCol);
    if (g & GEAR.phones && lod < 2) this.phones.push(this.head, this.col.setHex(0x151517));
    if (g & GEAR.shades && dist < 30) {
      this.lens.push(this.head);
      this.frame.push(this.head, this.col.setHex(0x0e0e10));
    }
    if (g & GEAR.backpack) this.pack.push(this.m.copy(skin(B.chest)), look.bagCol);
    if (g & GEAR.shoulderBag) {
      this.bagStrap.push(this.m.copy(skin(B.chest)), look.bagCol);
      this.bag.push(this.m.copy(skin(B.pelvis)), look.bagCol);
    }
  }

  end(): void {
    for (const r of [this.hood, this.hardhat, this.phones, this.lens, this.frame, this.pack, this.bagStrap, this.bag]) r.end();
  }
}
