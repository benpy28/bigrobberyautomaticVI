import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  armDepth, clearArms, danceBones, danceFK, DANCE_DJ, DANCE_POLE, DANCE_PRIVATE, DANCE_SWAY, lowArmClear, lowDance, newDanceFK, POLE_LOOP,
} from '../src/render/clubDance';
import { B, makeBodyType, NBONES, PARENT } from '../src/render/peopleMesh';

// The club's dancing (render/clubDance.ts): the arms stay outside the body. The detailed rig's poses run
// through `clearArms` (peopleHD.poseDance does), which opens an arm out from the shoulder while its elbow,
// forearm, wrist or hand is inside the torso, hips, thighs, neck or head; the plain rig's `lowDance` does
// the same against its boxes. Sampled over whole cycles, several dancers, both bodies.

/** The rest offsets poseDance builds the pose on (shoulders / hips widened by a build like it does). */
function offsets(sex: 0 | 1, build = 1): Float32Array {
  const bt = makeBodyType(sex);
  const off = new Float32Array(NBONES * 3);
  for (let b = 0; b < NBONES; b++) {
    const pa = PARENT[b];
    for (let k = 0; k < 3; k++) off[b * 3 + k] = bt.joints[b * 3 + k] - (pa >= 0 ? bt.joints[pa * 3 + k] : 0);
  }
  off[B.shL * 3] *= 1 + (build - 1) * 0.8;
  off[B.shR * 3] *= 1 + (build - 1) * 0.8;
  off[B.hipL * 3] *= 1 + (build - 1) * 0.5;
  off[B.hipR * 3] *= 1 + (build - 1) * 0.5;
  return off;
}

const SEEDS = [0.05, 0.31, 0.58, 0.83, 0.97];
const KINDS: [number, 0 | 1][] = [[DANCE_POLE, 1], [DANCE_SWAY, 1], [DANCE_PRIVATE, 1], [DANCE_DJ, 0], [DANCE_DJ, 1], [DANCE_SWAY, 0]];
/** Two full pole loops, two 16 s private turns, many 8 s arm phrases and beats. */
const SPAN = POLE_LOOP * 2 + 4;

describe('club dancing: forward kinematics', () => {
  it('matches the renderer (three.js: W = W[parent] * T(off) * R(XYZ))', () => {
    const off = offsets(1);
    const rot = new Float32Array(NBONES * 3);
    danceBones(DANCE_POLE, 6.3, 0.4, rot);
    danceBones(DANCE_SWAY, 2.2, 0.7, rot);
    const fk = newDanceFK();
    danceFK(rot, off, fk);
    const W: THREE.Matrix4[] = [];
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    for (let b = 0; b < NBONES; b++) {
      q.setFromEuler(e.set(rot[b * 3], rot[b * 3 + 1], rot[b * 3 + 2], 'XYZ'));
      M.compose(v.set(off[b * 3], off[b * 3 + 1], off[b * 3 + 2]), q, one);
      W[b] = PARENT[b] >= 0 ? W[PARENT[b]].clone().multiply(M) : M.clone();
      const p = new THREE.Vector3().setFromMatrixPosition(W[b]);
      expect(fk.P[b * 3]).toBeCloseTo(p.x, 5);
      expect(fk.P[b * 3 + 1]).toBeCloseTo(p.y, 5);
      expect(fk.P[b * 3 + 2]).toBeCloseTo(p.z, 5);
    }
  });

  it('+z opens the left arm, -z the right (and the bare rest pose has the hands in the hips)', () => {
    const off = offsets(1);
    const rot = new Float32Array(NBONES * 3);
    const fk = newDanceFK();
    danceFK(rot, off, fk);
    const x0 = fk.P[B.wrL * 3];
    // the I-pose: arms straight down, the wrists inside the hips (what the old poses started from)
    expect(armDepth(fk, 0, 1)).toBeLessThan(1);
    expect(armDepth(fk, 1, 1)).toBeLessThan(1);
    rot[B.shL * 3 + 2] = 0.3;
    rot[B.shR * 3 + 2] = -0.3;
    danceFK(rot, off, fk);
    expect(fk.P[B.wrL * 3]).toBeGreaterThan(x0 + 0.1);
    expect(fk.P[B.wrR * 3]).toBeLessThan(-x0 - 0.1);
    expect(armDepth(fk, 0, 1)).toBeGreaterThan(1);
    expect(armDepth(fk, 1, 1)).toBeGreaterThan(1);
    // clearArms leaves a clear arm alone and opens a clipping one just enough
    const before = Float32Array.from(rot);
    clearArms(rot, off, 1);
    expect(Array.from(rot)).toEqual(Array.from(before));
    rot.fill(0);
    clearArms(rot, off, 1);
    expect(rot[B.shL * 3 + 2]).toBeGreaterThan(0.05);
    expect(rot[B.shL * 3 + 2]).toBeLessThan(0.45);
    expect(rot[B.shR * 3 + 2]).toBeCloseTo(-rot[B.shL * 3 + 2], 5);
    danceFK(rot, off, fk);
    expect(armDepth(fk, 0, 1, 1, 0.008)).toBeGreaterThanOrEqual(1);
  });
});

describe('club dancing: no arms through the body', () => {
  it('detailed rig: elbows, forearms, wrists and hands stay outside the torso, hips, thighs and head', () => {
    const fk = newDanceFK();
    const rot = new Float32Array(NBONES * 3);
    for (const [kind, sex] of KINDS) {
      for (const build of [0.95, 1, 1.12]) {
        const off = offsets(sex, build);
        let worst = 9, maxFix = 0;
        for (const seed of SEEDS) {
          for (let t = 0; t < SPAN; t += 1 / 30) {
            rot.fill(0);
            danceBones(kind, t, seed, rot);
            const z0 = rot[B.shL * 3 + 2], z1 = rot[B.shR * 3 + 2];
            clearArms(rot, off, sex, Math.max(1, build));
            maxFix = Math.max(maxFix, Math.abs(rot[B.shL * 3 + 2] - z0), Math.abs(rot[B.shR * 3 + 2] - z1));
            danceFK(rot, off, fk);
            // (clearArms keeps 12 mm clear; checked with 5)
            worst = Math.min(worst, armDepth(fk, 0, sex, Math.max(1, build), 0.005), armDepth(fk, 1, sex, Math.max(1, build), 0.005));
          }
        }
        expect(worst, `dance ${kind} sex ${sex} build ${build}`).toBeGreaterThanOrEqual(1);
        // the poses themselves keep the arms out: the clamp only nudges (no arm flung out to clear a bad pose)
        expect(maxFix, `dance ${kind} sex ${sex} build ${build}`).toBeLessThan(0.35);
      }
    }
  });

  it('the clamp is continuous: it never moves an arm faster than the dance does, plus a hair', () => {
    const off = offsets(1);
    const rot = new Float32Array(NBONES * 3);
    for (const kind of [DANCE_POLE, DANCE_SWAY, DANCE_PRIVATE]) {
      let raw0 = [NaN, NaN], fin0 = [NaN, NaN], extra = 0;
      for (let t = 0; t < SPAN; t += 1 / 60) {
        rot.fill(0);
        danceBones(kind, t, 0.31, rot);
        const raw = [rot[B.shL * 3 + 2], rot[B.shR * 3 + 2]];
        clearArms(rot, off, 1);
        const fin = [rot[B.shL * 3 + 2], rot[B.shR * 3 + 2]];
        for (let s = 0; s < 2; s++) if (raw0[s] === raw0[s]) extra = Math.max(extra, Math.abs(fin[s] - fin0[s]) - Math.abs(raw[s] - raw0[s]));
        raw0 = raw;
        fin0 = fin;
      }
      // (a frame's step of the opening is the step a body part makes into the hand: two degrees at most)
      expect(extra, `dance ${kind}`).toBeLessThan(0.035);
    }
  });

  it('plain rig: the box arms stay clear of the trunk, the head and the legs', () => {
    const o = { roll: 0, lean: 0, aL: 0, aR: 0, zL: 0, zR: 0, legL: 0, legR: 0 };
    // the rest pose's arms hang just clear of the trunk
    expect(lowArmClear(-1, 0, 0)).toBeGreaterThanOrEqual(0);
    expect(lowArmClear(1, 0, 0)).toBeGreaterThanOrEqual(0);
    // an arm swung in across the body is caught
    expect(lowArmClear(1, -0.3, -0.5)).toBeLessThan(0);
    expect(lowArmClear(-1, -2.6, 0.4)).toBeLessThan(0);
    for (const kind of [DANCE_POLE, DANCE_SWAY, DANCE_PRIVATE, DANCE_DJ]) {
      let worst = 9;
      for (const seed of SEEDS) {
        for (let t = 0; t < SPAN; t += 1 / 30) {
          lowDance(kind, t, seed, o);
          for (const v of Object.values(o)) expect(Number.isFinite(v)).toBe(true);
          worst = Math.min(worst, lowArmClear(-1, o.aL, o.zL, o.legR, o.legL, 0), lowArmClear(1, o.aR, o.zR, o.legR, o.legL, 0));
        }
      }
      expect(worst, `dance ${kind}`).toBeGreaterThanOrEqual(0);
    }
  });
});
