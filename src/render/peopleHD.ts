/**
 * Ultra: high-detail instanced people. Same interface as PeopleRenderer, but every
 * body is a jointed rig: hips, thighs, knees, shins, shoes; a chest with rounded
 * shoulders, neck, upper arms, elbows, forearms and hands; an oval head with ears,
 * eyes (whites and pupils), brows, nose, lips, hair styles, beards, glasses; caps
 * with brims. Knees and elbows bend with the walk; poses are built joint by joint.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { PersonDraw } from './people';

const HAIR = [0x1b1b1b, 0x3b2314, 0x6b4423, 0xa0522d, 0xd9b26f, 0xe8e1d5, 0x7a7a7a, 0x9b2335, 0x2b4c7e];
const SHOES = [0x15151a, 0xf2f2f2, 0x5a3a22, 0x2a2f45, 0x8a1c1c, 0x3a3a3a];

function bits(seed: number): number {
  let h = (seed * 2654435761) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519) >>> 0;
  return (h ^ (h >>> 13)) >>> 0;
}

/** Unit-height capsule (diameter 1), so instance scale = (width, length, depth). */
const CAPSULE = new THREE.CapsuleGeometry(0.25, 0.5, 6, 14).scale(2, 1, 2);
const ROUND = new RoundedBoxGeometry(1, 1, 1, 3, 0.22);
const SOFT = new RoundedBoxGeometry(1, 1, 1, 2, 0.12);
const BALL = new THREE.SphereGeometry(0.5, 20, 14);
const HALF = new THREE.SphereGeometry(0.5, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
const DISC = new THREE.CylinderGeometry(0.5, 0.5, 1, 20);

type Geo = THREE.BufferGeometry;
const PARTS: Record<string, [Geo, 'skin' | 'cloth' | 'shiny' | 'glow']> = {
  hips: [ROUND, 'cloth'],
  thighL: [CAPSULE, 'cloth'], thighR: [CAPSULE, 'cloth'],
  shinL: [CAPSULE, 'cloth'], shinR: [CAPSULE, 'cloth'],
  shoeL: [ROUND, 'shiny'], shoeR: [ROUND, 'shiny'],
  belly: [ROUND, 'cloth'], chest: [ROUND, 'cloth'], shoulders: [CAPSULE, 'cloth'], collar: [DISC, 'cloth'],
  neck: [DISC, 'skin'],
  upperL: [CAPSULE, 'cloth'], upperR: [CAPSULE, 'cloth'],
  foreL: [CAPSULE, 'cloth'], foreR: [CAPSULE, 'cloth'],
  handL: [BALL, 'skin'], handR: [BALL, 'skin'],
  head: [BALL, 'skin'], jaw: [BALL, 'skin'], earL: [BALL, 'skin'], earR: [BALL, 'skin'],
  eyeWL: [BALL, 'shiny'], eyeWR: [BALL, 'shiny'], eyeL: [BALL, 'shiny'], eyeR: [BALL, 'shiny'],
  browL: [SOFT, 'cloth'], browR: [SOFT, 'cloth'], nose: [ROUND, 'skin'], mouth: [SOFT, 'cloth'],
  hair: [HALF, 'cloth'], hairBack: [ROUND, 'cloth'], beard: [ROUND, 'cloth'], glasses: [SOFT, 'shiny'],
  hat: [HALF, 'cloth'], brim: [SOFT, 'cloth'],
  belt: [SOFT, 'shiny'],
  gun: [SOFT, 'shiny'], gunGrip: [SOFT, 'shiny'], phone: [SOFT, 'glow'],
};
type Part = keyof typeof PARTS;

export class PeopleRendererHD {
  readonly group = new THREE.Group();
  private meshes = {} as Record<Part, THREE.InstancedMesh>;
  private count = 0;
  private c = new THREE.Color();
  private hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  private e = new THREE.Euler();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  private tmp = new THREE.Matrix4();
  private pool: THREE.Matrix4[] = [];
  private poolI = 0;

  constructor(private readonly max = 160) {
    const mats = {
      skin: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0 }),
      cloth: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0 }),
      shiny: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.15 }),
      glow: new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
    };
    for (const [name, [geo, m]] of Object.entries(PARTS) as [Part, [Geo, keyof typeof mats]][]) {
      const mesh = new THREE.InstancedMesh(geo, mats[m], max);
      mesh.castShadow = m !== 'glow' && !name.startsWith('eye') && name !== 'mouth' && !name.startsWith('brow');
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.meshes[name] = mesh;
      this.group.add(mesh);
    }
    for (let i = 0; i < 48; i++) this.pool.push(new THREE.Matrix4());
  }

  begin(): void {
    this.count = 0;
  }

  /** parent * T(x,y,z) * R(rx,ry,rz): a joint frame (from a reused pool). */
  private joint(parent: THREE.Matrix4, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 {
    const m = this.pool[this.poolI++ % this.pool.length];
    this.e.set(rx, ry, rz, 'XYZ');
    this.q.setFromEuler(this.e);
    m.compose(this.v.set(x, y, z), this.q, this.one);
    return m.premultiply(parent);
  }

  /** A body part in a joint frame: centre offset (x,y,z), size (sx,sy,sz), optional local tilt. */
  private seg(part: Part, i: number, J: THREE.Matrix4, x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, rx = 0, rz = 0): void {
    this.e.set(rx, 0, rz);
    this.q.setFromEuler(this.e);
    this.tmp.compose(this.v.set(x, y, z), this.q, this.one);
    this.tmp.scale(this.v.set(sx, sy, sz));
    this.tmp.premultiply(J);
    this.meshes[part].setMatrixAt(i, this.tmp);
    this.meshes[part].setColorAt(i, this.c.setHex(color));
  }

  add(p: PersonDraw): void {
    if (this.count >= this.max) return;
    const i = this.count++;
    const b = bits(p.face ?? 7);
    const hairCol = HAIR[(b >> 5) % HAIR.length];
    const shoe = SHOES[(b >> 24) % SHOES.length];
    const shortSleeves = ((b >> 27) & 3) === 0;
    const build = 0.92 + ((b >> 7) & 3) * 0.05; // slim .. broad
    const tall = 0.95 + ((b >> 29) & 3) * 0.03;

    // Root: position + heading (+ falling over when dead).
    const fall = p.pose === 'dead' ? Math.min(1, p.deadTime * 3) : 0;
    const root = this.pool[this.poolI++ % this.pool.length];
    this.e.set(-fall * Math.PI / 2, p.heading, 0, 'YXZ');
    this.q.setFromEuler(this.e);
    root.compose(this.v.set(p.x, p.y + 0.02 + fall * 0.15, p.z), this.q, this.v.clone().set(tall, tall, tall));

    const moving = p.pose === 'walk' || p.pose === 'aim' || p.pose === 'phone';
    const amt = moving ? Math.min(1, p.speed / 4) : 0;
    const ph = p.phase * 2.2;
    const swing = Math.sin(ph) * amt * 0.65;
    const run = Math.min(1, Math.max(0, (p.speed - 3) / 3));
    const bob = moving ? Math.abs(Math.cos(ph)) * 0.035 * amt : 0;
    const cower = p.pose === 'cower';
    const hipY = (cower ? 0.55 : 0.93) + bob;
    const lean = (cower ? 0.35 : 0) + run * 0.18;

    // Pelvis and legs.
    const pelvis = this.joint(root, 0, hipY, 0, 0, moving ? Math.sin(ph) * 0.08 * amt : 0, 0);
    this.seg('hips', i, pelvis, 0, 0.02, 0, 0.4 * build, 0.2, 0.25, p.pants);
    this.seg('belt', i, pelvis, 0, 0.115, 0, 0.41 * build, 0.045, 0.26, 0x1c1a18);
    const legs: [Part, Part, Part, number, number][] = [['thighL', 'shinL', 'shoeL', -0.11, 1], ['thighR', 'shinR', 'shoeR', 0.11, -1]];
    for (const [th, sh, so, lx, s] of legs) {
      let hipRot = s * swing + (cower ? -1.5 : 0);
      // The knee bends as the leg comes through, more when running.
      let knee = moving ? Math.max(0, Math.sin(ph * s + (s > 0 ? -1.3 : 1.8))) * amt * (0.7 + run * 0.6) + 0.05 : 0.04;
      if (cower) knee = 2.2;
      if (p.pose === 'dead') hipRot = s * 0.1;
      const hip = this.joint(pelvis, lx * build, -0.02, 0, hipRot, 0, s * -0.03);
      this.seg(th, i, hip, 0, -0.22, 0, 0.19, 0.5, 0.2, p.pants);
      const kn = this.joint(hip, 0, -0.44, 0, knee);
      this.seg(sh, i, kn, 0, -0.21, 0, 0.155, 0.48, 0.165, p.pants);
      const ankle = this.joint(kn, 0, -0.43, 0, -knee * 0.5 - (cower ? 0.6 : 0));
      this.seg(so, i, ankle, 0, -0.03, 0.06, 0.15, 0.1, 0.29, shoe);
    }

    // Spine.
    const spine = this.joint(pelvis, 0, 0.12, 0, lean, moving ? -Math.sin(ph) * 0.1 * amt : 0, 0);
    this.seg('belly', i, spine, 0, 0.13, 0, 0.42 * build, 0.28, 0.24, p.shirt);
    this.seg('chest', i, spine, 0, 0.36, 0.005, 0.47 * build, 0.3, 0.26, p.shirt);
    this.seg('shoulders', i, spine, 0, 0.5, 0, 0.15, 0.56 * build, 0.18, p.shirt, 0, Math.PI / 2);
    this.seg('collar', i, spine, 0, 0.56, 0, 0.17, 0.05, 0.15, p.shirt);
    this.seg('neck', i, spine, 0, 0.6, 0, 0.11, 0.12, 0.11, p.skin);

    // Arms.
    const shY = 0.5;
    const shX = 0.27 * build;
    let upL = -swing * 0.9, upR = swing * 0.9, zL = 0.08, zR = -0.08, elL = -0.25 - amt * 0.35, elR = -0.25 - amt * 0.35;
    let yL = 0, yR = 0;
    if (p.pose === 'aim') {
      upR = -Math.PI / 2;
      elR = 0;
      zR = 0;
      if (p.gunSize > 1.4) {
        // Two hands on a long gun: the left arm reaches across to the fore-grip.
        upL = -Math.PI / 2 + 0.15;
        yL = -0.55;
        elL = -0.5;
        zL = 0;
      }
    }
    if (p.pose === 'punch') {
      upR = -Math.PI / 2 - 0.05;
      elR = 0;
      upL = -0.9;
      elL = -1.8;
    }
    if (cower) {
      upL = upR = -2.7;
      zL = 0.35;
      zR = -0.35;
      elL = elR = -1.3;
    }
    if (p.pose === 'phone') {
      upR = -0.35;
      elR = -2.3;
      zR = -0.2;
    }
    if (p.pose === 'watch') {
      upL = upR = -0.2;
      elL = elR = -1.4;
      zL = 0.25;
      zR = -0.25;
    }
    if (p.pose === 'dead') {
      upL = -0.3;
      upR = 0.4;
      zL = 0.9;
      zR = -0.7;
      elL = elR = -0.2;
    }
    const sleeve = shortSleeves ? p.skin : p.shirt;
    const arms: [Part, Part, Part, number, number, number, number, number][] = [
      ['upperL', 'foreL', 'handL', -shX, upL, zL, elL, yL],
      ['upperR', 'foreR', 'handR', shX, upR, zR, elR, yR],
    ];
    let rightHand: THREE.Matrix4 | null = null;
    for (const [up, fo, ha, x, rx, rz, el, ry] of arms) {
      const sh = this.joint(spine, x, shY, 0, rx, ry, rz);
      this.seg(up, i, sh, 0, -0.15, 0, 0.13, 0.34, 0.135, p.shirt);
      const elbow = this.joint(sh, 0, -0.3, 0, el);
      this.seg(fo, i, elbow, 0, -0.14, 0, 0.11, 0.31, 0.115, sleeve);
      const wrist = this.joint(elbow, 0, -0.29, 0);
      this.seg(ha, i, wrist, 0, -0.05, 0.01, 0.085, 0.12, 0.06, p.skin);
      if (x > 0) rightHand = wrist;
    }

    // Head.
    const tilt = cower ? 0.35 : p.pose === 'phone' ? 0.15 : p.pose === 'dead' ? 0 : -run * 0.1;
    const head = this.joint(spine, 0, 0.66, 0.01, tilt, 0, p.pose === 'phone' ? -0.15 : 0);
    const hc = 0.16; // head centre above the neck joint
    this.seg('head', i, head, 0, hc, 0, 0.25, 0.3, 0.27, p.skin);
    this.seg('jaw', i, head, 0, hc - 0.08, 0.025, 0.2, 0.15, 0.21, p.skin);
    this.seg('earL', i, head, -0.125, hc, -0.01, 0.04, 0.08, 0.06, p.skin);
    this.seg('earR', i, head, 0.125, hc, -0.01, 0.04, 0.08, 0.06, p.skin);
    const fz = 0.12;
    const spread = 0.05 + ((b >> 0) & 3) * 0.005;
    const eyesShut = p.pose === 'dead' && p.deadTime > 0.5;
    if (eyesShut) {
      for (const e of ['eyeWL', 'eyeWR', 'eyeL', 'eyeR'] as Part[]) this.meshes[e].setMatrixAt(i, this.hidden);
    } else {
      this.seg('eyeWL', i, head, -spread, hc + 0.02, fz, 0.05, 0.034, 0.03, 0xf4f1ea);
      this.seg('eyeWR', i, head, spread, hc + 0.02, fz, 0.05, 0.034, 0.03, 0xf4f1ea);
      const iris = [0x3b2a1a, 0x2f5d8a, 0x3f6b3a, 0x1a1410][(b >> 12) & 3];
      this.seg('eyeL', i, head, -spread, hc + 0.02, fz + 0.012, 0.026, 0.028, 0.012, iris);
      this.seg('eyeR', i, head, spread, hc + 0.02, fz + 0.012, 0.026, 0.028, 0.012, iris);
    }
    const browMood = (b >> 3) % 3;
    const browCol = (b >> 9) & 1 ? hairCol : 0x2a1d14;
    const by = hc + 0.06 + (browMood === 2 ? 0.012 : 0);
    const bt = browMood === 1 ? 0.25 : 0;
    this.seg('browL', i, head, -spread, by, fz + 0.005, 0.065, 0.016 + ((b >> 10) & 1) * 0.008, 0.015, browCol, 0, -bt);
    this.seg('browR', i, head, spread, by, fz + 0.005, 0.065, 0.016 + ((b >> 10) & 1) * 0.008, 0.015, browCol, 0, bt);
    const nose = 0.05 + ((b >> 11) & 3) * 0.01;
    this.seg('nose', i, head, 0, hc - 0.02, fz + 0.02, nose * 0.65, nose * 1.2, 0.05, p.skin, -0.2);
    const mood = (b >> 13) % 3;
    const mw = 0.07 + ((b >> 15) & 3) * 0.01;
    this.seg('mouth', i, head, 0, hc - 0.085, fz - 0.005, mw, 0.017, 0.02, 0x7a3434, 0, mood === 0 ? 0.08 : mood === 2 ? -0.08 : 0);

    // Hair: bald, short crop, long, bun, curly volume.
    const style = (b >> 17) % 5;
    if (p.hat === null && style !== 0) {
      const vol = style === 4 ? 1.25 : 1;
      this.seg('hair', i, head, 0, hc + 0.035, -0.01, 0.275 * vol, 0.29 * vol, 0.295 * vol, hairCol);
      if (style === 2) this.seg('hairBack', i, head, 0, hc - 0.06, -0.1, 0.25, 0.32, 0.09, hairCol);
      else if (style === 3) this.seg('hairBack', i, head, 0, hc + 0.13, -0.13, 0.11, 0.11, 0.11, hairCol);
      else this.meshes.hairBack.setMatrixAt(i, this.hidden);
    } else {
      this.meshes.hair.setMatrixAt(i, this.hidden);
      this.meshes.hairBack.setMatrixAt(i, this.hidden);
    }
    if (p.hat !== null) {
      this.seg('hat', i, head, 0, hc + 0.05, -0.01, 0.29, 0.26, 0.31, p.hat);
      this.seg('brim', i, head, 0, hc + 0.07, 0.15, 0.24, 0.025, 0.14, p.hat);
    } else {
      this.meshes.hat.setMatrixAt(i, this.hidden);
      this.meshes.brim.setMatrixAt(i, this.hidden);
    }
    if ((b >> 20) % 4 === 0) this.seg('beard', i, head, 0, hc - 0.09, 0.05, 0.21, 0.12, 0.16, hairCol);
    else this.meshes.beard.setMatrixAt(i, this.hidden);
    if ((b >> 22) % 6 === 0) this.seg('glasses', i, head, 0, hc + 0.02, fz + 0.025, 0.22, 0.05, 0.012, 0x0e0e12);
    else this.meshes.glasses.setMatrixAt(i, this.hidden);

    // Held items.
    if (p.gun && rightHand) {
      const len = 0.22 + p.gunSize * 0.2;
      // Barrel points along the forearm's "down" (the way the hand points).
      this.seg('gun', i, rightHand, 0, -0.06 - len * 0.42, 0.05, 0.055, len, 0.11, 0x1b1b1f);
      this.seg('gunGrip', i, rightHand, 0, -0.06, 0.0, 0.05, 0.08, 0.13, 0x2a2420, 0.3);
    } else {
      this.meshes.gun.setMatrixAt(i, this.hidden);
      this.meshes.gunGrip.setMatrixAt(i, this.hidden);
    }
    if (p.pose === 'phone' && rightHand) this.seg('phone', i, rightHand, 0, -0.1, 0.04, 0.07, 0.14, 0.012, 0x9fe8ff);
    else this.meshes.phone.setMatrixAt(i, this.hidden);
  }

  end(): void {
    for (const name of Object.keys(PARTS) as Part[]) {
      const mesh = this.meshes[name];
      mesh.count = this.count;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
}
