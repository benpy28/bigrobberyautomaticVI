import { describe, expect, it } from 'vitest';
import { doppler, engineVoice, firingHz, footfall, hornVoice, place, screenAngle } from '../src/systems/audioMix';
import { SPECS } from '../src/vehicle/specs';
import { forward, right } from '../src/core/math';

describe('audio placement (pure)', () => {
  const l = { x: 0, z: 0, yaw: 0.7 };

  it('falls off with distance, low-passes far sounds, and is silent past its range', () => {
    const f = forward(l.yaw);
    const near = place(l, f.x * 5, f.z * 5, 8, 400);
    const mid = place(l, f.x * 80, f.z * 80, 8, 400);
    const far = place(l, f.x * 500, f.z * 500, 8, 400);
    expect(near.gain).toBe(1);
    expect(mid.gain).toBeLessThan(0.2);
    expect(mid.gain).toBeGreaterThan(0);
    expect(far.gain).toBe(0);
    expect(mid.cutoff).toBeLessThan(near.cutoff);
  });

  it('pans by direction relative to the camera', () => {
    const r = right(l.yaw);
    const f = forward(l.yaw);
    expect(place(l, r.x * 20, r.z * 20, 8, 400).pan).toBeGreaterThan(0.7);
    expect(place(l, -r.x * 20, -r.z * 20, 8, 400).pan).toBeLessThan(-0.7);
    expect(Math.abs(place(l, f.x * 20, f.z * 20, 8, 400).pan)).toBeLessThan(0.01);
    expect(screenAngle(l, r.x * 10, r.z * 10)).toBeCloseTo(Math.PI / 2, 5);
    expect(screenAngle(l, f.x * 10, f.z * 10)).toBeCloseTo(0, 5);
    expect(Math.abs(screenAngle(l, -f.x * 10, -f.z * 10))).toBeCloseTo(Math.PI, 5);
  });

  it('Doppler: higher coming at you, lower going away', () => {
    expect(doppler(l, 0, 50, 0, -30)).toBeGreaterThan(1.05);
    expect(doppler(l, 0, 50, 0, 30)).toBeLessThan(0.95);
    expect(doppler(l, 0, 50, 30, 0)).toBeCloseTo(1, 5);
  });
});

describe('vehicle voices', () => {
  it('engines differ by class: a scooter buzzes high, a V8 burbles, a bus and a tank rumble low', () => {
    const rpm = 3000;
    const scooter = firingHz(engineVoice('scooter'), rpm);
    const sedan = firingHz(engineVoice('sedan'), rpm);
    const bus = firingHz(engineVoice('bus'), rpm);
    expect(engineVoice('muscle').burble).toBeGreaterThan(0.3);
    expect(engineVoice('sedan').burble).toBe(0);
    expect(bus).toBeLessThan(sedan);
    expect(scooter).not.toBe(sedan);
    expect(engineVoice('tank').whine).toBeGreaterThan(0);
    expect(engineVoice('electric').tone).toBeLessThan(0.2);
    expect(engineVoice('jetski')).not.toBe(engineVoice('sedan'));
  });

  it('horns: a scooter beeps high, a truck blows a low air horn, police yelp', () => {
    const scooter = hornVoice(SPECS.scooter);
    const car = hornVoice(SPECS.sedan);
    const truck = hornVoice(SPECS.truck);
    expect(scooter.tones[0]).toBeGreaterThan(car.tones[0]);
    expect(truck.tones[0]).toBeLessThan(car.tones[0]);
    expect(truck.tones.length).toBe(3);
    expect(car.tones.length).toBe(2);
    expect(hornVoice(SPECS.cruiser).yelp).toBe(true);
    expect(car.yelp).toBe(false);
  });

  it('a footfall lands twice per stride of the walk cycle', () => {
    let steps = 0;
    let prev = 0;
    for (let i = 1; i <= 1000; i++) {
      const now = (i / 1000) * ((2 * Math.PI) / 2.2) * 3.1; // three full leg swings (and a bit)
      if (footfall(prev, now)) steps++;
      prev = now;
    }
    expect(steps).toBe(6);
  });
});
