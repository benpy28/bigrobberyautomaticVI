/**
 * Throwables, drawn (renderer only: reads `sim.throws`, never changes it). Everything is pooled and built
 * once, so nothing compiles in play: the bodies (grenade, sticky bomb with its blinking light, bottle,
 * smoke canister, flashbang, spike strips) are two instanced meshes sharing one standard material; the
 * arc preview is a row of instanced dots plus a landing ring (basic materials); smoke is a volume of
 * billboard puffs and the firebomb flames and the flashbang's flash are additive billboards, all with the
 * sprite program the precompile already builds. The group is in the scene from the start, so
 * GameRenderer.precompile compiles its programs behind the loading screen.
 */
import * as THREE from 'three';
import type { Simulation } from '../game/simulation';
import { BOX, SPHERE } from './materials';
import { FIRE_PATCH_R, FIRE_PATCH_TIME, patchHeat, SMOKE_MAX, SPIKE_LEN, SPIKE_WIDTH, smokeRadius, type ThrowKind } from '../systems/throwables';

const MAX_BOXES = 160;
const MAX_BALLS = 24;
const MAX_DOTS = 96;
const PUFFS = 18;
const FLAMES = 9;
const MAX_PATCHES = 8;
const MAX_FLASHES = 4;
const SPIKES_PER_STRIP = 14;

const BODY: Record<ThrowKind, { color: number; sx: number; sy: number; sz: number }> = {
  frag: { color: 0x4b5a2a, sx: 0.07, sy: 0.09, sz: 0.07 },
  sticky: { color: 0x3a3f47, sx: 0.26, sy: 0.1, sz: 0.17 },
  firebomb: { color: 0x3f7a3a, sx: 0.075, sy: 0.25, sz: 0.075 },
  smoke: { color: 0x9aa0a6, sx: 0.075, sy: 0.16, sz: 0.075 },
  spikes: { color: 0x1b1b1b, sx: 1, sy: 1, sz: 1 },
  flashbang: { color: 0x2a2d31, sx: 0.065, sy: 0.14, sz: 0.065 },
};

function softTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** Stable pseudo-random 0..1 from an integer (puff layout: the same every frame). */
function hash(i: number): number {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export class ThrowView {
  readonly group = new THREE.Group();
  private readonly boxes: THREE.InstancedMesh;
  private readonly balls: THREE.InstancedMesh;
  private readonly leds: THREE.InstancedMesh;
  private readonly dots: THREE.InstancedMesh;
  private readonly ring: THREE.Mesh;
  private readonly puffs: THREE.Sprite[] = [];
  private readonly flames: THREE.Sprite[] = [];
  private readonly flashes: THREE.Sprite[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private shown = true;

  constructor() {
    this.group.name = 'throwables';
    const body = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.3 });
    this.boxes = new THREE.InstancedMesh(BOX, body, MAX_BOXES);
    this.balls = new THREE.InstancedMesh(SPHERE, body, MAX_BALLS);
    // (instance colours from the start: the program is the instanced-colour one from the first compile)
    for (const im of [this.boxes, this.balls]) {
      im.setColorAt(0, this.c.set(0xffffff));
      im.count = 0;
      im.frustumCulled = false;
      im.castShadow = false;
      im.receiveShadow = false;
    }
    this.leds = new THREE.InstancedMesh(SPHERE, new THREE.MeshBasicMaterial({ color: 0xff2a10, toneMapped: false }), 16);
    this.leds.count = 0;
    this.leds.frustumCulled = false;
    this.dots = new THREE.InstancedMesh(SPHERE, new THREE.MeshBasicMaterial({ color: 0xffe2b0, toneMapped: false }), MAX_DOTS);
    this.dots.count = 0;
    this.dots.frustumCulled = false;
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 40), new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.visible = false;
    this.group.add(this.boxes, this.balls, this.leds, this.dots, this.ring);
    const tex = softTexture();
    for (let i = 0; i < SMOKE_MAX * PUFFS; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0xc4c8cc, transparent: true, depthWrite: false, opacity: 0 }));
      sp.visible = false;
      sp.renderOrder = 2;
      this.puffs.push(sp);
      this.group.add(sp);
    }
    for (let i = 0; i < MAX_PATCHES * FLAMES; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0xff8a2a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      sp.visible = false;
      this.flames.push(sp);
      this.group.add(sp);
    }
    for (let i = 0; i < MAX_FLASHES; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      sp.visible = false;
      this.flashes.push(sp);
      this.group.add(sp);
    }
  }

  private box(i: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx: number, ry: number, rz: number, color: number): number {
    if (i >= MAX_BOXES) return i;
    this.e.set(rx, ry, rz);
    this.q.setFromEuler(this.e);
    this.m.compose(this.p.set(x, y, z), this.q, this.s.set(sx, sy, sz));
    this.boxes.setMatrixAt(i, this.m);
    this.boxes.setColorAt(i, this.c.set(color));
    return i + 1;
  }

  update(sim: Simulation, time: number): void {
    const t = sim.throws;
    const idle = t.idle();
    if (idle && !this.shown) return;
    this.shown = !idle;
    let nb = 0;
    let nl = 0;
    let ns = 0;
    // In flight and lying about.
    for (const q of t.projectiles) {
      if (q.sunk) continue;
      const b = BODY[q.kind];
      const spin = q.rest || q.stuckTo !== 'none' ? 0 : q.age * 9;
      if (q.kind === 'frag') {
        if (ns >= MAX_BALLS) continue;
        this.e.set(spin, spin * 0.6, 0);
        this.q.setFromEuler(this.e);
        this.m.compose(this.p.set(q.x, q.y, q.z), this.q, this.s.set(b.sx, b.sy, b.sz));
        this.balls.setMatrixAt(ns, this.m);
        this.balls.setColorAt(ns++, this.c.set(b.color));
        continue;
      }
      const lying = q.rest && q.stuckTo === 'none' && q.kind !== 'sticky';
      nb = this.box(nb, q.x, q.y + (lying ? 0.02 : 0), q.z, b.sx, b.sy, b.sz, lying ? Math.PI / 2 : spin, q.id, 0, b.color);
      // The sticky bomb's light blinks (faster once it's set off).
      if (q.kind === 'sticky' && nl < 16 && Math.sin(time * (q.fuse !== Infinity ? 40 : 8) + q.id) > 0.3) {
        this.m.compose(this.p.set(q.x, q.y + 0.08, q.z), this.q.identity(), this.s.set(0.04, 0.04, 0.04));
        this.leds.setMatrixAt(nl++, this.m);
      }
    }
    // Spike strips: a dark base with rows of spikes.
    for (const st of t.strips) {
      const yaw = Math.atan2(st.ax, st.az);
      nb = this.box(nb, st.x, st.y + 0.025, st.z, SPIKE_WIDTH * 0.6, 0.05, SPIKE_LEN, 0, yaw, 0, 0x1b1b1b);
      for (let k = 0; k < SPIKES_PER_STRIP; k++) {
        const a = ((k >> 1) / (SPIKES_PER_STRIP / 2 - 1) - 0.5) * (SPIKE_LEN - 0.3);
        const side = (k & 1 ? 1 : -1) * SPIKE_WIDTH * 0.18;
        nb = this.box(nb, st.x + st.ax * a + st.az * side, st.y + 0.09, st.z + st.az * a - st.ax * side, 0.035, 0.09, 0.035, 0, yaw, 0, 0xc9ced4);
      }
    }
    // A smoking canister under each cloud.
    for (const cl of t.smoke) nb = this.box(nb, cl.x, cl.y - 1.5 + 0.04, cl.z, 0.075, 0.16, 0.075, Math.PI / 2, 0, 0, BODY.smoke.color);
    this.boxes.count = nb;
    this.balls.count = ns;
    this.leds.count = nl;
    for (const im of [this.boxes, this.balls, this.leds]) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }

    // The arc preview: a dotted line and a ring where it lands.
    const n = t.arcN;
    let nd = 0;
    for (let i = 1; i < n - 1 && nd < MAX_DOTS; i++) {
      this.m.compose(this.p.set(t.arc[i * 3], t.arc[i * 3 + 1], t.arc[i * 3 + 2]), this.q.identity(), this.s.set(0.05, 0.05, 0.05));
      this.dots.setMatrixAt(nd++, this.m);
    }
    this.dots.count = nd;
    this.dots.instanceMatrix.needsUpdate = true;
    this.ring.visible = n > 0;
    if (n > 0) {
      const k = (n - 1) * 3;
      this.ring.position.set(t.arc[k], t.arc[k + 1] + 0.05, t.arc[k + 2]);
      const pulse = 1 + Math.sin(time * 6) * 0.08;
      this.ring.scale.setScalar(t.ready === 'spikes' ? 3.2 : pulse);
    }

    // Smoke: a billowing volume of soft puffs.
    let np = 0;
    for (let ci = 0; ci < t.smoke.length; ci++) {
      const cl = t.smoke[ci];
      const r = smokeRadius(cl.t);
      for (let j = 0; j < PUFFS && np < this.puffs.length; j++) {
        const sp = this.puffs[np++];
        const h0 = hash(j * 3 + 1);
        const h1 = hash(j * 3 + 2);
        const h2 = hash(j * 3 + 3);
        const a = h0 * Math.PI * 2 + time * (0.05 + h2 * 0.08);
        const rr = Math.sqrt(h1) * r * 0.62;
        const y = cl.y - 1.2 + h2 * r * 0.75 + Math.sin(time * 0.4 + j) * 0.2;
        sp.position.set(cl.x + Math.cos(a) * rr, Math.max(cl.y - 1.2, y), cl.z + Math.sin(a) * rr);
        sp.scale.setScalar(r * (0.75 + h2 * 0.45) + 0.6);
        (sp.material as THREE.SpriteMaterial).opacity = Math.min(0.75, 0.25 + r / 10) * (0.7 + 0.3 * h1);
        sp.visible = r > 0.1;
      }
    }
    for (let i = np; i < this.puffs.length; i++) if (this.puffs[i].visible) this.puffs[i].visible = false;

    // Firebomb flames.
    let nf = 0;
    for (const f of t.fires) {
      const heat = patchHeat(f.t);
      const grow = Math.min(1, f.t / 0.4);
      for (let j = 0; j < FLAMES && nf < this.flames.length; j++) {
        const sp = this.flames[nf++];
        const a = hash(j + 50) * Math.PI * 2;
        const rr = Math.sqrt(hash(j + 70)) * FIRE_PATCH_R * 0.75 * grow;
        const fl = 0.75 + 0.25 * Math.sin(time * (9 + j) + j * 1.7);
        sp.position.set(f.x + Math.cos(a) * rr, f.y + 0.5 * fl * heat + 0.2, f.z + Math.sin(a) * rr);
        sp.scale.set(1.3 * fl * grow, 1.9 * fl * heat * grow + 0.2, 1);
        const mt = sp.material as THREE.SpriteMaterial;
        mt.opacity = Math.min(1, heat * 1.1) * (f.t < FIRE_PATCH_TIME ? 1 : 0);
        mt.color.setHSL(0.06 + 0.03 * fl, 1, 0.5);
        sp.visible = true;
      }
    }
    for (let i = nf; i < this.flames.length; i++) if (this.flames[i].visible) this.flames[i].visible = false;

    // Flashbang flashes.
    for (let i = 0; i < this.flashes.length; i++) {
      const fl = t.flashes[i];
      const sp = this.flashes[i];
      if (!fl || fl.t > 0.6) {
        sp.visible = false;
        continue;
      }
      sp.visible = true;
      sp.position.set(fl.x, fl.y, fl.z);
      sp.scale.setScalar(4 + fl.t * 30);
      (sp.material as THREE.SpriteMaterial).opacity = Math.max(0, 1 - fl.t / 0.6);
    }
  }
}
