import { describe, expect, it } from 'vitest';
import { LAMP_PICK_R, lampScore, lampView, stepLampSlots, type LampView } from '../src/render/lampPick';

// A long straight street (lamps both sides every 30 m) with cross streets every 150 m (lamps up them),
// driven along at 45 m/s with the chase cam looking ahead: the distance at which each lamp ahead is
// fully lit, with the old pick and the new one. LAMP_LIGHTS = 14 pooled lights, re-picked every 4 frames.
const LIGHTS = 14;
type Lamp = { x: number; z: number };
function street(): Lamp[] {
  const out: Lamp[] = [];
  for (let x = 0; x <= 3000; x += 30) out.push({ x, z: 7 }, { x: x + 15, z: -7 });
  for (let x = 75; x <= 3000; x += 150) for (const z of [30, 60, 90, -30, -60, -90]) out.push({ x: x + (z > 0 ? 7 : -7), z });
  return out;
}

/** The pick before: distance from a point <= 40 m ahead, lamps behind at 1.8x. */
function oldScore(x: number, z: number, v: LampView, cam: { x: number; z: number }, vel: number): number {
  const ahead = Math.min(1, 40 / Math.max(1, vel));
  const px = cam.x + vel * ahead;
  const d = Math.hypot(x - px, z - cam.z);
  if (d > 110) return Infinity;
  const dNow = Math.hypot(x - cam.x, z - cam.z);
  const front = ((x - cam.x) * v.lx + (z - cam.z) * v.lz) / Math.max(dNow, 1);
  return Math.min(d, dNow * 1.3) * (front > 0 ? 1 : 1.8);
}

function drive(useNew: boolean, speed = 45): { litAt: number[]; nearMissing: number } {
  const lamps = street();
  const slot = new Int32Array(LIGHTS).fill(-1);
  const fade = new Float32Array(LIGHTS);
  const want = new Int32Array(LIGHTS);
  const wantS = new Float64Array(LIGHTS);
  const litAt = new Map<number, number>();
  const v: LampView = { cx: 0, cz: 0, lx: 1, lz: 0, px: 0, pz: 0 };
  const dt = 1 / 60;
  let wn = 0;
  let nearMissing = 0;
  for (let f = 0; f * dt * speed < 2600; f++) {
    const cx = f * dt * speed;
    lampView(v, cx, 0, 1, 0, speed, 0);
    if (f % 4 === 0) {
      wn = 0;
      lamps.forEach((l, i) => {
        let s: number;
        if (useNew) s = Math.hypot(l.x - v.px, l.z - v.pz) > LAMP_PICK_R ? Infinity : lampScore(l.x, l.z, v);
        else s = oldScore(l.x, l.z, v, { x: cx, z: 0 }, speed);
        if (!Number.isFinite(s)) return;
        if (wn === LIGHTS && s >= wantS[LIGHTS - 1]) return;
        let j = wn < LIGHTS ? wn++ : LIGHTS - 1;
        while (j > 0 && wantS[j - 1] > s) {
          wantS[j] = wantS[j - 1];
          want[j] = want[j - 1];
          j--;
        }
        wantS[j] = s;
        want[j] = i;
      });
    }
    stepLampSlots(slot, fade, want, wn, dt, () => false, () => {});
    for (let i = 0; i < LIGHTS; i++) {
      const li = slot[i];
      if (li >= 0 && fade[i] >= 1 && !litAt.has(li)) litAt.set(li, lamps[li].x - cx);
    }
    // A main-street lamp 0-25 m in front of the camera without a light: lit late, in plain view.
    if (cx > 300) for (const [i, l] of lamps.entries()) if (Math.abs(l.z) < 10 && l.x - cx > 0 && l.x - cx < 25 && !litAt.has(i)) nearMissing++;
  }
  const out: number[] = [];
  lamps.forEach((l, i) => {
    if (Math.abs(l.z) < 10 && l.x > 400 && l.x < 2400) out.push(litAt.get(i) ?? 0);
  });
  return { litAt: out.sort((a, b) => a - b), nearMissing };
}
const median = (a: number[]) => a[Math.floor(a.length / 2)];

describe('street lamp lights ahead of a fast car', () => {
  it('lamps ahead are lit well before you reach them (and further than before)', () => {
    const before = drive(false);
    const after = drive(true);
    // (here: ~97 m before, ~121 m now; 14 lights over lamps every 15 m can't reach much further)
    expect(median(after.litAt)).toBeGreaterThan(median(before.litAt) + 15);
    expect(median(after.litAt)).toBeGreaterThan(105);
    // every lamp along the street is fully lit at least 40 m out
    expect(after.litAt[0]).toBeGreaterThan(40);
    expect(after.nearMissing).toBe(0);
  });

  it('a lamp that lights nothing in view (well behind the camera) wants no light', () => {
    const v = lampView({ cx: 0, cz: 0, lx: 0, lz: 0, px: 0, pz: 0 }, 0, 0, 1, 0, 0, 0);
    expect(lampScore(-30, 0, v)).toBe(Infinity);
    expect(lampScore(-10, 3, v)).toBeLessThan(Infinity);
    expect(lampScore(30, 3, v)).toBeLessThan(lampScore(-20, 3, v));
  });

  it('standing still, the nearest lamps keep their lights', () => {
    const v = lampView({ cx: 0, cz: 0, lx: 0, lz: 0, px: 0, pz: 0 }, 0, 0, 0, 1, 0, 0);
    expect(lampScore(0, 10, v)).toBeLessThan(lampScore(0, 40, v));
  });

  it('a light fades in fast and keeps its lamp while wanted; a knocked-down lamp loses it', () => {
    const slot = new Int32Array(2).fill(-1);
    const fade = new Float32Array(2);
    const want = Int32Array.from([5, 7]);
    const got: number[] = [];
    stepLampSlots(slot, fade, want, 2, 1 / 60, () => false, (_i, l) => got.push(l));
    expect([...slot].sort()).toEqual([5, 7]);
    for (let f = 0; f < 10; f++) stepLampSlots(slot, fade, want, 2, 1 / 60, () => false, () => {});
    expect(fade[0]).toBe(1);
    for (let f = 0; f < 30; f++) stepLampSlots(slot, fade, want, 2, 1 / 60, (l) => l === 5, () => {});
    expect(slot.includes(5)).toBe(false);
  });
});
