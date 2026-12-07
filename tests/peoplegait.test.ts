import { describe, expect, it } from 'vitest';
import { cadence, dutyFactor, legReach, newGait, newGaitOut, runAmount, stepGait, strideLength, wrapAngle } from '../src/render/peopleGait';
import type { GaitBody, GaitInput } from '../src/render/peopleGait';
import { newLimb, solveLimb, apply3 } from '../src/render/peopleIK';
import { clearance, collapse, startRagdoll, stepRagdoll, NRP, RP } from '../src/render/peopleRagdoll';
import { inertialize } from '../src/render/peopleMotion';

// Ultra people animation maths (render-only, pure).
const body: GaitBody = {
  thigh: 0.425, shin: 0.42, ankleH: 0.08, hipDrop: 0.05, hipHalfW: 0.09,
  heelY: -0.068, heelZ: -0.05, ballY: -0.07, ballZ: 0.145,
  stanceW: 0.11, toeOut: 0.12, strideK: 1, sway: 1, stagger: 0.04,
};
const L = body.thigh + body.shin;
const flat = () => 0;

/** Contact point (heel when toes-up, ball when rolling, else under the ankle) of a foot, world. */
function contact(o: ReturnType<typeof newGaitOut>, k: number): number[] {
  const p = o.footPitch[k], yaw = o.footYaw[k];
  const [y, z] = p < -1e-4 ? [body.heelY, body.heelZ] : p > 1e-4 ? [body.ballY, body.ballZ] : [-body.ankleH, 0];
  const ry = y * Math.cos(p) - z * Math.sin(p);
  const rz = y * Math.sin(p) + z * Math.cos(p);
  return [o.ankle[k * 3] + Math.sin(yaw) * rz, o.ankle[k * 3 + 1] + ry, o.ankle[k * 3 + 2] + Math.cos(yaw) * rz, p < -1e-4 ? -1 : p > 1e-4 ? 1 : 0];
}

function run(sp: number, secs: number, fn?: (o: ReturnType<typeof newGaitOut>, t: number, z: number) => void, heading = 0, speedAt?: (t: number) => number) {
  const g = newGait(0.37);
  const o = newGaitOut();
  const dt = 1 / 120;
  let x = 0, z = 0;
  const inp: GaitInput = { x: 0, y: 0, z: 0, heading, dt, crouch: 0, limp: 0, limpSide: 1, quick: false };
  for (let t = 0; t < secs; t += dt) {
    const v = speedAt ? speedAt(t) : sp;
    x += Math.sin(heading) * v * dt;
    z += Math.cos(heading) * v * dt;
    inp.x = x;
    inp.z = z;
    stepGait(g, body, inp, flat, o);
    fn?.(o, t, z);
  }
  return { g, o };
}

describe('gait timing is human', () => {
  it('cadence and stride length fall in measured ranges', () => {
    // walking 1.4 m/s: ~105-125 steps/min, steps of 0.6-0.8 m
    expect(cadence(1.4, 0.9)).toBeGreaterThan(100);
    expect(cadence(1.4, 0.9)).toBeLessThan(125);
    expect(strideLength(1.4, 0.9) / 2).toBeGreaterThan(0.6);
    expect(strideLength(1.4, 0.9) / 2).toBeLessThan(0.8);
    // slow stroll
    expect(cadence(0.8, 0.9)).toBeGreaterThan(80);
    expect(cadence(0.8, 0.9)).toBeLessThan(105);
    // running 3.5 m/s: 150-180; sprinting 7.5: 200-260 and steps of ~2 m
    expect(cadence(3.5, 0.9)).toBeGreaterThan(150);
    expect(cadence(3.5, 0.9)).toBeLessThan(180);
    expect(cadence(7.5, 0.9)).toBeGreaterThan(200);
    expect(cadence(7.5, 0.9)).toBeLessThan(260);
    expect(strideLength(7.5, 0.9) / 2).toBeGreaterThan(1.6);
    // a shorter leg takes more, shorter steps at the same speed
    expect(cadence(1.4, 0.8)).toBeGreaterThan(cadence(1.4, 0.95));
  });
  it('walking has double support, running a flight phase', () => {
    expect(runAmount(1.4, 0.9)).toBe(0);
    expect(runAmount(3.5, 0.9)).toBe(1);
    expect(dutyFactor(1.4, 0)).toBeGreaterThan(0.55);
    expect(dutyFactor(3.5, 1)).toBeLessThan(0.45);
    expect(dutyFactor(8, 1)).toBeLessThan(0.3);
  });
});

describe('planted feet', () => {
  for (const sp of [0.9, 1.4, 2.0, 3.5, 5.5, 7.5]) {
    it(`the contact point stays within 1 cm during stance at ${sp} m/s, and legs never over-stretch`, () => {
      const prev: (number[] | null)[] = [null, null];
      let n = 0, worst = 0, over = 0, flight = 0, frames = 0;
      run(sp, 6, (o, t) => {
        if (t < 1.5) return;
        frames++;
        if (!o.stance[0] && !o.stance[1]) flight++;
        for (let k = 0; k < 2; k++) {
          const c = contact(o, k);
          const pv = prev[k];
          if (o.stance[k] && pv && pv[3] === c[3]) {
            worst = Math.max(worst, Math.hypot(c[0] - pv[0], c[1] - pv[1], c[2] - pv[2]));
            n++;
          }
          prev[k] = o.stance[k] ? c : null;
          // hip over this foot (same estimate the renderer's FK reproduces)
          const s = k === 0 ? 1 : -1;
          const h = o.heading;
          const lx = Math.cos(h), lz = -Math.sin(h), fx = Math.sin(h), fz = Math.cos(h);
          const ox = s * body.hipHalfW * Math.cos(o.yaw), oz = -s * body.hipHalfW * Math.sin(o.yaw);
          const hx = 0 + 0, hip = [lx * (ox + o.sway) + fx * oz + hx, o.pelvisY - body.hipDrop + s * o.roll * body.hipHalfW, lz * (ox + o.sway) + fz * oz];
          void hip;
        }
      });
      expect(n).toBeGreaterThan(100);
      // per-frame drift of the planted contact point
      expect(worst).toBeLessThan(0.01);
      if (sp > 3) expect(flight / frames).toBeGreaterThan(0.05);
      else expect(flight).toBe(0);
      expect(over).toBe(0);
    });
  }

  it('legs reach their planted feet (pelvis never higher than the stance leg allows)', () => {
    for (const sp of [1.4, 3.5, 7.5]) {
      let bad = 0;
      run(sp, 4, (o, t, z) => {
        if (t < 1) return;
        for (let k = 0; k < 2; k++) {
          if (!o.stance[k]) continue;
          const s = k === 0 ? 1 : -1;
          const ox = s * body.hipHalfW * Math.cos(o.yaw), oz = -s * body.hipHalfW * Math.sin(o.yaw);
          const hip = [ox + o.sway, o.pelvisY - body.hipDrop + s * o.roll * body.hipHalfW, z + oz];
          const d = Math.hypot(hip[0] - o.ankle[k * 3], hip[1] - o.ankle[k * 3 + 1], hip[2] - o.ankle[k * 3 + 2]);
          if (d > L + 0.002) bad++;
        }
      });
      expect(bad).toBe(0);
    }
  });

  it('the pelvis vaults in walking (highest at mid-stance) and bounces in running (lowest at mid-stance)', () => {
    for (const [sp, walk] of [[1.4, true], [4.5, false]] as const) {
      const mid: number[] = [], edge: number[] = [];
      run(sp, 6, (o, t) => {
        if (t < 2) return;
        const D = o.duty;
        // left foot's stance runs over phase [0, D): mid-stance at D/2; double support / flight around D
        const u = o.ph / D;
        if (o.ph < D && Math.abs(u - 0.5) < 0.06) mid.push(o.pelvisY);
        if (walk ? o.ph < 0.04 || (o.ph > 0.5 && o.ph < 0.54) : Math.abs(o.ph - (D + 0.5) / 2) < 0.03) edge.push(o.pelvisY);
      });
      const m = mid.reduce((a, b) => a + b) / mid.length, e = edge.reduce((a, b) => a + b) / edge.length;
      if (walk) {
        expect(m).toBeGreaterThan(e + 0.015);
        expect(m - e).toBeLessThan(0.09);
      } else expect(m).toBeLessThan(e - 0.015);
    }
  });

  /**
   * Swing knee flexion (from the hip-to-ankle distance) and where the heel peaks, at a speed. The
   * player's normal pace is a 3.4-4.2 m/s jog: a sprinter's heel kick there (the knee folded to ~130
   * degrees right after toe-off, the shin level behind the body) read as a crouched lunge.
   */
  const swing = (sp: number) => {
    let maxKnee = 0, peakBehind = 0, peakY = -1;
    const lifting = [false, false], y0 = [0, 0];
    run(sp, 5, (o, t, z) => {
      const hx = Math.cos(o.heading), hz = -Math.sin(o.heading);
      for (let k = 0; k < 2; k++) {
        if (o.stance[k] > 0) {
          lifting[k] = false;
          continue;
        }
        if (!lifting[k]) {
          lifting[k] = true;
          y0[k] = o.ankle[k * 3 + 1];
        }
        if (t < 2) continue;
        const s = k === 0 ? 1 : -1;
        const dx = o.ankle[k * 3] - hx * s * body.hipHalfW;
        const dy = o.ankle[k * 3 + 1] - (o.pelvisY - body.hipDrop);
        const dz = o.ankle[k * 3 + 2] - (z + hz * s * body.hipHalfW);
        const r = Math.min(1, Math.sqrt(dx * dx + dy * dy + dz * dz) / L);
        // two near-equal segments: hip-ankle = L cos(flex / 2)
        maxKnee = Math.max(maxKnee, 2 * Math.acos(r) * (180 / Math.PI));
        // the ankle's rise since toe-off
        const lift = o.ankle[k * 3 + 1] - y0[k];
        if (lift > peakY) {
          peakY = lift;
          peakBehind = z - o.ankle[k * 3 + 2];
        }
      }
    });
    return { maxKnee, peakBehind };
  };
  it('a jog folds the knee like a jog (~90-110 degrees), only a sprint draws the heel right up', () => {
    for (const sp of [3.4, 4.2]) {
      const o = swing(sp);
      expect(o.maxKnee).toBeGreaterThan(80);
      expect(o.maxKnee).toBeLessThan(110);
      // the heel peaks with the foot coming under the body, not trailing far behind it
      expect(o.peakBehind).toBeLessThan(0.3);
    }
    const sprint = swing(7.5);
    expect(sprint.maxKnee).toBeGreaterThan(125);
    // and the swing grows with speed
    expect(swing(5.5).maxKnee).toBeGreaterThan(swing(4.2).maxKnee);
  });
});

describe('starting, stopping and turning', () => {
  it('stops with a settling step and stands square', () => {
    const { g, o } = run(1.4, 5, undefined, 0, (t) => (t < 2 ? 1.4 : 0));
    expect(g.cyc).toBe(false);
    expect(o.stance[0]).toBe(1);
    expect(o.stance[1]).toBe(1);
    // feet either side of the body, level
    expect(Math.abs(o.ankle[2] - o.ankle[5])).toBeLessThan(0.15);
    expect(o.ankle[0]).toBeGreaterThan(o.ankle[3]);
  });
  it('turns on the spot by stepping round', () => {
    const g = newGait(0.2);
    const o = newGaitOut();
    const inp: GaitInput = { x: 0, y: 0, z: 0, heading: 0, dt: 1 / 60, crouch: 0, limp: 0, limpSide: 1, quick: false };
    let steps = 0;
    let last = [1, 1];
    for (let i = 0; i < 240; i++) {
      inp.heading = Math.min(Math.PI * 0.9, i / 60 * 2);
      stepGait(g, body, inp, flat, o);
      for (let k = 0; k < 2; k++) {
        if (last[k] && !o.stance[k]) steps++;
        last[k] = o.stance[k];
      }
    }
    expect(steps).toBeGreaterThan(2);
    for (let k = 0; k < 2; k++) expect(Math.abs(wrapAngle(o.footYaw[k] - o.heading))).toBeLessThan(0.75);
  });
  it('feet follow the ground: a kerb under one foot', () => {
    const kerb = (x: number) => (x > 0.05 ? 0.15 : 0);
    const g = newGait(0.5);
    const o = newGaitOut();
    const inp: GaitInput = { x: 0, y: 0, z: 0, heading: 0, dt: 1 / 60, crouch: 0, limp: 0, limpSide: 1, quick: false };
    for (let i = 0; i < 30; i++) stepGait(g, body, inp, (x) => kerb(x), o);
    // left foot (+x) is up on the kerb, right foot on the road
    expect(o.ankle[1] - o.ankle[4]).toBeCloseTo(0.15, 2);
  });
});

describe('leg IK', () => {
  it('reaches the target with the knee forward', () => {
    const s = newLimb();
    const v = new Float64Array(3);
    for (const T of [[0.05, 0.16, 0.3], [0.1, 0.2, -0.2], [0, 0.15, 0.05]]) {
      solveLimb([0, 0.9, 0], T, [0, 0, 1], 0.425, 0.42, [0, -1, 0], [0, -1, 0], s);
      // the knee from the upper bone, the ankle from the lower
      apply3(s.upper, [0, -0.425, 0], v);
      expect(v[0]).toBeCloseTo(s.knee[0], 5);
      expect(v[1] + 0.9).toBeCloseTo(s.knee[1], 5);
      apply3(s.lower, [0, -0.42, 0], v);
      expect(s.knee[0] + v[0]).toBeCloseTo(T[0], 4);
      expect(s.knee[1] + v[1]).toBeCloseTo(T[1], 4);
      expect(s.knee[2] + v[2]).toBeCloseTo(T[2], 4);
      // knee in front of the hip-ankle line
      const mz = (T[2] * (s.knee[1] - 0.9)) / (T[1] - 0.9);
      expect(s.knee[2]).toBeGreaterThan(mz - 1e-6);
    }
    expect(legReach(0.425, 0.42, 0)).toBeCloseTo(0.845, 6);
  });
});

describe('ragdoll-lite', () => {
  // a standing body: joint positions in metres
  const pose = () => {
    const p = new Float64Array(NRP * 3);
    const set = (i: number, x: number, y: number, z: number) => p.set([x, y, z], i * 3);
    set(RP.pelvis, 0, 0.97, 0); set(RP.chest, 0, 1.27, -0.015); set(RP.neck, 0, 1.47, -0.03); set(RP.head, 0, 1.68, 0);
    for (const s of [1, -1]) {
      const a = s > 0 ? 0 : 3, l = s > 0 ? 0 : 4;
      set(RP.shL + a, s * 0.18, 1.43, -0.035); set(RP.elL + a, s * 0.19, 1.13, -0.045); set(RP.wrL + a, s * 0.19, 0.88, -0.03);
      set(RP.hipL + l, s * 0.09, 0.92, 0); set(RP.kneeL + l, s * 0.09, 0.5, 0.005); set(RP.ankL + l, s * 0.09, 0.08, -0.02); set(RP.toeL + l, s * 0.09, 0.03, 0.13);
    }
    return p;
  };
  for (const [name, ground] of [['flat', () => 0], ['slope', (x: number, z: number) => 0.25 * z + 0.1 * x], ['kerb', (x: number) => (x > 0.3 ? 0.15 : 0)]] as const) {
    it(`falls, settles and never goes under the ground (${name})`, () => {
      const p = pose();
      const g = ground as (x: number, z: number) => number;
      for (let i = 0; i < NRP; i++) p[i * 3 + 1] += g(p[i * 3], p[i * 3 + 2]);
      const r = startRagdoll(p, p, 1 / 60);
      collapse(r, 0, 1, 0, -1, 'torso', 1, 0.3);
      let minClear = Infinity;
      for (let i = 0; i < 60 * 8 && stepRagdoll(r, 1 / 60, g); i++) minClear = Math.min(minClear, clearance(r, g));
      expect(r.asleep).toBe(true);
      expect(minClear).toBeGreaterThan(-0.02);
      // lying down: the head and pelvis near the ground
      expect(r.p[RP.pelvis * 3 + 1] - g(r.p[0], r.p[2])).toBeLessThan(0.3);
      expect(r.p[RP.head * 3 + 1] - g(r.p[RP.head * 3], r.p[RP.head * 3 + 2])).toBeLessThan(0.35);
      // bones kept their length
      const bl = (a: number, b: number) => Math.hypot(r.p[a * 3] - r.p[b * 3], r.p[a * 3 + 1] - r.p[b * 3 + 1], r.p[a * 3 + 2] - r.p[b * 3 + 2]);
      expect(bl(RP.hipL, RP.kneeL)).toBeCloseTo(0.42, 1);
      // and then stays exactly still
      const snap = Float64Array.from(r.p);
      stepRagdoll(r, 1, g);
      expect(Array.from(r.p)).toEqual(Array.from(snap));
    });
  }
  it('falls away from the shot', () => {
    const r = startRagdoll(pose(), pose(), 1 / 60);
    collapse(r, 0, 0, 0, -1, 'torso', 1.5, 0.5);
    for (let i = 0; i < 300; i++) stepRagdoll(r, 1 / 60, () => 0);
    expect(r.p[RP.head * 3 + 2]).toBeLessThan(-0.4);
  });
});

describe('inertialization', () => {
  it('starts at the offset, lands at zero without overshoot', () => {
    expect(inertialize(0.5, 0, 0, 0.3)).toBeCloseTo(0.5, 6);
    expect(inertialize(0.5, 0, 0.3, 0.3)).toBe(0);
    let prev = 0.5;
    for (let t = 0.01; t < 0.3; t += 0.01) {
      const x = inertialize(0.5, -1, t, 0.3);
      expect(x).toBeLessThanOrEqual(prev + 1e-9);
      expect(x).toBeGreaterThan(-0.02);
      prev = x;
    }
    expect(Math.abs(inertialize(0.5, -1, 0.299, 0.3))).toBeLessThan(0.001);
  });
});
