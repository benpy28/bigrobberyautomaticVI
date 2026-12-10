import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SPECS, type VehicleKind } from '../src/vehicle/specs';

// The detailed models paint a few canvas textures (plates, seats): a do-nothing 2D canvas is enough
// in Node (only geometry and mesh structure are checked here).
function stubCanvas(): void {
  const g = globalThis as unknown as { document?: unknown };
  if (g.document) return;
  const noop: ProxyHandler<object> = {
    get: (_t, k) => (k === 'data' ? new Uint8ClampedArray(4) : k === 'width' ? 1 : () => new Proxy({}, noop)),
    set: () => true,
  };
  g.document = { createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => new Proxy({}, noop) }) };
}

let buildVehicle: typeof import('../src/render/vehicleModel').buildVehicle;
let N: typeof import('../src/render/carNear');
let lodFrame: () => void;
beforeAll(async () => {
  stubCanvas();
  buildVehicle = (await import('../src/render/vehicleModel')).buildVehicle;
  N = await import('../src/render/carNear');
  lodFrame = (await import('../src/render/vehicleLod')).lodFrame;
  // (a car's merges in one go here; the slicing has a test of its own)
  N.nearBuild.sliceMs = Infinity;
});

/** Meshes that would be drawn (visible all the way up). */
function drawn(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverseVisible((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
}

/**
 * What is drawn, exactly: triangles (as the GPU sees them: index, draw range, both sides of a
 * double-sided material), those that cast, the world box of the vertices drawn and the sum of every drawn
 * corner's world position (a part out of place moves it).
 */
function picture(root: THREE.Object3D): { tris: number; castTris: number; box: THREE.Box3; sum: THREE.Vector3 } {
  root.updateMatrixWorld(true);
  let tris = 0;
  let castTris = 0;
  const box = new THREE.Box3();
  const sum = new THREE.Vector3();
  const p = new THREE.Vector3();
  for (const m of drawn(root)) {
    const g = m.geometry;
    const n = Math.min(g.index ? g.index.count : g.attributes.position.count, g.drawRange.count);
    const sides = (m.material as THREE.Material).side === THREE.DoubleSide ? 2 : 1;
    const t = Math.floor(n / 3) * sides;
    tris += t;
    if (m.castShadow) castTris += t;
    const pos = g.attributes.position;
    for (let k = g.drawRange.start; k < g.drawRange.start + n; k++) {
      p.fromBufferAttribute(pos, g.index ? g.index.getX(k) : k).applyMatrix4(m.matrixWorld);
      box.expandByPoint(p);
      sum.addScaledVector(p, sides);
    }
  }
  return { tris, castTris, box, sum };
}

function model(kind: VehicleKind, i = 0, detail = true) {
  const spec = SPECS[kind];
  const m = buildVehicle(spec, spec.colors[i % spec.colors.length], detail);
  // (posed as on the road: a little pitch, the wheels turned and steered)
  m.body.rotation.x = 0.03;
  for (const w of m.wheels) for (const c of w.children) c.rotation.x = 1.1;
  for (const w of m.frontWheels) w.rotation.y = 0.2;
  m.root.updateMatrixWorld(true);
  return m;
}

const KINDS: VehicleKind[] = ['sedan', 'compact', 'suv', 'cruiser', 'taxi', 'bus', 'firetruck', 'ambulance', 'tank', 'bike', 'buggy', 'speedboat', 'swat', 'supercar'];

describe('near cars drawn from merged copies of their own parts (carNear.ts)', () => {
  it('cuts the draws hard and draws the same triangles in the same place, shadows the same', () => {
    for (const k of KINDS) {
      const m = model(k);
      const before = picture(m.root);
      const n0 = drawn(m.root).length;
      const st = N.newNearState();
      lodFrame();
      expect(N.nearOn(m, st), k).toBe(true);
      const after = picture(m.root);
      const n1 = drawn(m.root).length;
      // (a sedan: ~100 meshes -> ~25)
      // (the tank: each of its 26 road wheels spins on its own and is four looks: those stay as they are;
      // the bike: its rider is live)
      expect(n1, k).toBeLessThanOrEqual(n0 * (k === 'tank' ? 0.95 : k === 'bike' ? 0.6 : 0.5));
      expect(after.tris, k).toBe(before.tris);
      // the same parts cast (merged per cast / no-cast)
      expect(after.castTris, k).toBe(before.castTris);
      for (const c of ['min', 'max'] as const) {
        expect(after.box[c].distanceTo(before.box[c]), k).toBeLessThan(1e-4);
      }
      // (float32 positions summed over ~100k corners)
      expect(after.sum.distanceTo(before.sum) / (before.tris * 3), k).toBeLessThan(1e-5);
      // back to its own meshes: exactly the old picture
      N.nearOff(st);
      expect(drawn(m.root).length, k).toBe(n0);
      expect(picture(m.root).tris, k).toBe(before.tris);
    }
  }, 120000);

  it("High's models too: fewer meshes, the same triangles in the same place", () => {
    for (const k of ['sedan', 'cruiser', 'bus', 'bike', 'pickup'] as VehicleKind[]) {
      const m = model(k, 0, false);
      const before = picture(m.root);
      const n0 = drawn(m.root).length;
      const st = N.newNearState();
      lodFrame();
      expect(N.nearOn(m, st), k).toBe(true);
      const after = picture(m.root);
      expect(drawn(m.root).length, k).toBeLessThan(n0);
      expect(after.tris, k).toBe(before.tris);
      expect(after.castTris, k).toBe(before.castTris);
      expect(after.sum.distanceTo(before.sum) / (before.tris * 3), k).toBeLessThan(1e-5);
    }
  });

  it('a sedan: under a quarter of the meshes', () => {
    const m = model('sedan');
    const n0 = drawn(m.root).length;
    const st = N.newNearState();
    lodFrame();
    N.nearOn(m, st);
    expect(drawn(m.root).length).toBeLessThanOrEqual(Math.ceil(n0 / 4));
  });

  it('moving parts still move: the merged wheel spins and steers, the body pitches', () => {
    const m = model('sedan');
    const st = N.newNearState();
    lodFrame();
    N.nearOn(m, st);
    const wheel = m.frontWheels[0];
    const spinner = m.wheels.find((w) => w === wheel)!.children.find((c) => !(c as THREE.Mesh).isMesh)!;
    const merged = spinner.children.find((c) => c.name === 'near');
    expect(merged).toBeTruthy();
    // a child of the spinning group: spin and steering carry it
    expect(merged!.parent).toBe(spinner);
    spinner.rotation.x += 0.7;
    wheel.rotation.y += 0.3;
    m.root.updateMatrixWorld(true);
    expect(merged!.matrixWorld.equals(spinner.matrixWorld)).toBe(true);
    // the body's copy hangs off the body: pitch / roll / lean move it
    expect(m.body.children.some((c) => c.name === 'near')).toBe(true);
  });

  it('every car of a kind with the same parts shares the merged copies', () => {
    lodFrame();
    const first = model('sedan', 0);
    const st0 = N.newNearState();
    N.nearOn(first, st0);
    const base = N.nearMerges();
    let fresh = 0;
    for (let i = 1; i < 30; i++) {
      lodFrame();
      const m = model('sedan', i);
      const st = N.newNearState();
      expect(N.nearOn(m, st)).toBe(true);
      fresh = N.nearMerges() - base;
    }
    // (rim designs x dust levels for the wheels, plastics for the body: a handful, not one per car)
    expect(fresh).toBeLessThan(16);
  }, 60000);

  it('one car built at a time, a slice a frame: it stays on its own meshes until its copies are done', () => {
    N.clearNearMerges();
    lodFrame();
    const a = model('hatch');
    const b = model('wagon');
    const sa = N.newNearState();
    const sb = N.newNearState();
    expect(N.nearOn(a, sa)).toBe(true);
    // (the frame's build went to the hatch)
    expect(N.nearOn(b, sb)).toBe(false);
    expect(sb.on).toBe(false);
    N.nearBuild.sliceMs = 0;
    try {
      const n0 = drawn(b.root).length;
      let frames = 0;
      for (;;) {
        lodFrame();
        frames++;
        if (N.nearOn(b, sb)) break;
        // nothing hidden while it builds
        expect(drawn(b.root).length).toBe(n0);
        expect(frames).toBeLessThan(500);
      }
      // (a slice is a part or a slot: many frames, each short)
      expect(frames).toBeGreaterThan(10);
      expect(drawn(b.root).length).toBeLessThan(n0);
    } finally {
      N.nearBuild.sliceMs = Infinity;
    }
  });

  it('big parts stay live; unused shared copies are dropped past the budget, ones in use never', () => {
    N.clearNearMerges();
    const m = model('bus');
    const st = N.newNearState();
    lodFrame();
    expect(N.nearOn(m, st)).toBe(true);
    // (the bus body's shell, ~32k corners a part, is a draw of its own either way: not copied)
    for (const o of st.hidden) expect((o as THREE.Mesh).geometry.attributes.position.count).toBeLessThanOrEqual(N.nearBuild.bigPart);
    const used = N.nearCacheBytes();
    expect(used).toBeGreaterThan(0);
    const keep = N.nearBuild.cacheBytes;
    try {
      N.nearBuild.cacheBytes = 0;
      const other = model('sedan');
      const so = N.newNearState();
      lodFrame();
      expect(N.nearOn(other, so)).toBe(true);
      // both in use: nothing dropped, both still drawn merged
      expect(N.nearCacheBytes()).toBeGreaterThan(used);
      N.nearRelease(so);
      // the sedan gone: its copies go, the bus's stay
      expect(N.nearCacheBytes()).toBe(used);
      expect(st.on).toBe(true);
      N.nearRelease(st);
      expect(N.nearCacheBytes()).toBe(0);
    } finally {
      N.nearBuild.cacheBytes = keep;
    }
  });

  it('lamps: the merged lamp takes the look its lamps were given; lamps that disagree send the car back', async () => {
    const { updateLamps } = await import('../src/render/carLamps');
    const { createVehicle } = await import('../src/vehicle/vehicle');
    const m = model('sedan');
    const st = N.newNearState();
    lodFrame();
    N.nearOn(m, st);
    const v = createVehicle(1, 'sedan', 0, 0, 0);
    v.driver = 'npc';
    updateLamps(m, v, { dark: true, elapsed: 0 }, 0);
    expect(N.nearSync(st)).toBe(true);
    const lampCopies: THREE.Mesh[] = [];
    m.body.traverse((o) => {
      if (o.name === 'lod-part' && (o as THREE.Mesh).isMesh) lampCopies.push(o as THREE.Mesh);
    });
    const heads = (m.body.userData.lampRig as { head: THREE.Mesh[] }).head;
    expect(heads.length).toBeGreaterThan(0);
    // (the rig never picks up the merged copies as lamps of their own)
    expect(heads.every((h) => h.name !== 'lod-part')).toBe(true);
    expect(lampCopies.some((c) => c.material === heads[0].material)).toBe(true);
    // one lamp out on its own (damage): the copy can't show it, so the car's own meshes come back
    heads[0].material = new THREE.MeshBasicMaterial();
    expect(N.nearSync(st)).toBe(false);
    expect(st.on).toBe(false);
    expect(heads[0].visible).toBe(true);
  });

  it('lamps only (a moving car past LOD_MID): just its lamps merged per role, the rest untouched', async () => {
    const m = model('taxi');
    const n0 = drawn(m.root).length;
    const before = picture(m.root);
    const st = N.newNearState();
    lodFrame();
    expect(N.nearOn(m, st, N.NEAR_LAMPS)).toBe(true);
    expect(st.mode).toBe(N.NEAR_LAMPS);
    // only lamps were hidden
    expect(st.hidden.length).toBeGreaterThan(1);
    const { darkLampMaterial } = await import('../src/render/carLamps');
    expect(st.hidden.every((o) => m.brake.includes(o as THREE.Mesh) || darkLampMaterial(m, o) !== null)).toBe(true);
    const n1 = drawn(m.root).length;
    expect(n1).toBeLessThan(n0);
    expect(n1).toBeGreaterThan(n0 - st.hidden.length);
    expect(picture(m.root).tris).toBe(before.tris);
    // then all of it (through off), and back
    lodFrame();
    expect(N.nearOn(m, st, N.NEAR_FULL)).toBe(true);
    expect(drawn(m.root).length).toBeLessThan(n1);
    N.nearOff(st);
    expect(drawn(m.root).length).toBe(n0);
  });

  it('live parts stay live: occupants, sirens, the rider, the turret, the tank tracks', () => {
    for (const k of ['cruiser', 'firetruck', 'ambulance', 'bike', 'tank'] as VehicleKind[]) {
      const m = model(k);
      for (const oc of m.occupants) oc.group.visible = true;
      const st = N.newNearState();
      lodFrame();
      N.nearOn(m, st);
      const keep: THREE.Object3D[] = [...m.sirenRed, ...m.sirenBlue, ...m.occupants.map((o) => o.group)];
      if (m.rider) keep.push(m.rider);
      for (const o of keep) {
        o.traverse((c) => {
          expect(st.hidden.includes(c), `${k} ${c.name}`).toBe(false);
        });
      }
      m.root.traverse((c) => {
        if ((c as THREE.InstancedMesh).isInstancedMesh) expect(st.hidden.includes(c)).toBe(false);
      });
      if (m.turret) {
        // the turret's parts merge in the turret's own space: they turn with it
        const before = picture(m.turret).box.clone();
        m.turret.rotation.y += 1;
        expect(picture(m.turret).box.max.distanceTo(before.max)).toBeGreaterThan(0.05);
      }
    }
  });
});
