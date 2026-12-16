import { describe, expect, it } from 'vitest';
import { emptyInput } from '../src/core/input';
import {
  applyTouchMove, clampKnob, DRIVE_THROTTLE_DEAD, emptyPad, menuDigit, pinchToWheel, promptActions, SPRINT_PUSH, steerCurve,
  stickVector, STICK_DEADZONE, STICK_RADIUS, swipeDir, touchButtons, touchLook, type TouchContext,
} from '../src/core/touch';
import { choosePreset, nextPixelRatio, nextPreset, presetQuality, DynamicResolution, ULTRA_TOUCH_RATIO } from '../src/render/mobilePreset';

const ctx = (o: Partial<TouchContext> = {}): TouchContext => ({
  driving: false, busy: false, dead: false, tank: false, armed: false, carried: 1, menu: false, keys: [], ...o,
});

describe('touch stick', () => {
  it('ignores a resting thumb inside the deadzone', () => {
    const r = STICK_RADIUS * STICK_DEADZONE * 0.9;
    expect(stickVector(r, 0)).toEqual({ x: 0, y: 0, mag: 0 });
    expect(stickVector(0, 0).mag).toBe(0);
  });

  it('pushing up the screen is forward, right is right, and the rim is full deflection', () => {
    const up = stickVector(0, -STICK_RADIUS);
    expect(up.y).toBeCloseTo(1);
    expect(up.x).toBeCloseTo(0);
    expect(up.mag).toBeCloseTo(1);
    const right = stickVector(STICK_RADIUS * 3, 0); // far past the rim
    expect(right.x).toBeCloseTo(1);
    expect(right.mag).toBe(1);
  });

  it('rescales so output starts at 0 just past the deadzone and grows smoothly', () => {
    const just = stickVector(STICK_RADIUS * (STICK_DEADZONE + 0.01), 0);
    expect(just.mag).toBeGreaterThan(0);
    expect(just.mag).toBeLessThan(0.03);
    const half = stickVector(STICK_RADIUS * (STICK_DEADZONE + (1 - STICK_DEADZONE) / 2), 0);
    expect(half.mag).toBeCloseTo(0.5);
    // Diagonal never exceeds 1.
    const d = stickVector(STICK_RADIUS, STICK_RADIUS);
    expect(Math.hypot(d.x, d.y)).toBeCloseTo(1);
  });

  it('draws the knob on the rim when the thumb runs off it', () => {
    const k = clampKnob(300, 400);
    expect(Math.hypot(k.x, k.y)).toBeCloseTo(STICK_RADIUS);
    expect(clampKnob(3, 4)).toEqual({ x: 3, y: 4 });
  });
});

describe('touch -> InputFrame', () => {
  it('walks with an analog stick and sprints when pushed to the rim', () => {
    const f = emptyInput();
    const pad = emptyPad();
    pad.stickActive = true;
    pad.stick = stickVector(0, -STICK_RADIUS * 0.6);
    applyTouchMove(f, pad, false);
    expect(f.moveZ).toBeGreaterThan(0.4);
    expect(f.moveZ).toBeLessThan(0.7);
    expect(f.sprint).toBe(false);
    pad.stick = stickVector(0, -STICK_RADIUS);
    applyTouchMove(f, pad, false);
    expect(pad.stick.mag).toBeGreaterThanOrEqual(SPRINT_PUSH);
    expect(f.sprint).toBe(true);
  });

  it('leaves keyboard input alone when no thumb is on the stick', () => {
    const f = emptyInput();
    f.moveX = 1;
    f.moveZ = -1;
    applyTouchMove(f, emptyPad(), false);
    applyTouchMove(f, emptyPad(), true);
    expect(f.moveX).toBe(1);
    expect(f.moveZ).toBe(-1);
  });

  it('driving: the stick steers (finer near the centre), pedals give full gas / brake', () => {
    const f = emptyInput();
    const pad = emptyPad();
    pad.stickActive = true;
    pad.stick = { x: 0.5, y: 0.1, mag: 0.51 };
    applyTouchMove(f, pad, true);
    expect(f.moveX).toBeCloseTo(steerCurve(0.5));
    expect(f.moveX).toBeLessThan(0.5);
    expect(f.moveZ).toBe(0); // a little vertical drift while steering is not throttle
    pad.gas = true;
    applyTouchMove(f, pad, true);
    expect(f.moveZ).toBe(1);
    pad.brake = true; // both: brake wins
    applyTouchMove(f, pad, true);
    expect(f.moveZ).toBe(-1);
  });

  it('driving without pedals: pushing the stick well up / down is gas / brake', () => {
    const f = emptyInput();
    const pad = emptyPad();
    pad.stickActive = true;
    pad.stick = { x: 0, y: 1, mag: 1 };
    applyTouchMove(f, pad, true);
    expect(f.moveZ).toBe(1);
    pad.stick = { x: 0, y: -(DRIVE_THROTTLE_DEAD + 0.3), mag: 0.7 };
    applyTouchMove(f, pad, true);
    expect(f.moveZ).toBeLessThan(0);
    expect(f.moveZ).toBeGreaterThan(-1);
    expect(steerCurve(-1)).toBe(-1);
    expect(steerCurve(1)).toBe(1);
  });

  it('look drags scale with the sensitivity setting, vertical a little slower', () => {
    const a = touchLook(10, 10, 1);
    const b = touchLook(10, 10, 2);
    expect(b.dx).toBeCloseTo(a.dx * 2);
    expect(a.dy).toBeLessThan(a.dx);
    expect(touchLook(-5, 0).dx).toBeLessThan(0);
    // A half-screen swipe on an 852 px phone turns the camera a good way round (desktop: 0.0023 rad/px).
    expect(touchLook(426, 0).dx * 0.0023).toBeGreaterThan(Math.PI * 0.6);
  });

  it('pinch: spreading fingers zooms in (negative wheel), the map zooms by 0.8^wheel', () => {
    expect(pinchToWheel(100, 200)).toBeLessThan(0);
    expect(pinchToWheel(200, 100)).toBeGreaterThan(0);
    expect(Math.pow(0.8, pinchToWheel(100, 150))).toBeCloseTo(1.5);
    expect(pinchToWheel(0, 100)).toBe(0);
  });

  it('swipes and taps', () => {
    expect(swipeDir(5, 3)).toBeNull();
    expect(swipeDir(60, 10)).toBe('right');
    expect(swipeDir(-10, -60)).toBe('up');
  });
});

describe('context buttons', () => {
  it('reads the keys and verbs out of the HUD prompt', () => {
    expect(promptActions('<kbd>F</kbd> Jack Sedan')).toEqual([{ key: 'F', label: 'Jack' }]);
    expect(promptActions('Hold <kbd>E</kbd> to rob Corner Mart — trips the silent alarm!')).toEqual([{ key: 'E', label: 'Rob' }]);
    expect(promptActions('<kbd>T</kbd> Talk · <kbd>G</kbd> Provoke')).toEqual([{ key: 'T', label: 'Talk' }, { key: 'G', label: 'Provoke' }]);
    expect(promptActions('Hold <kbd>E</kbd>: Coffee ($3)')[0]).toEqual({ key: 'E', label: 'Coffee' });
    expect(promptActions('Your car is on fire! <kbd>F</kbd> get out before it goes up')[0].label).toBe('Get out');
    expect(promptActions('Hold <kbd>E</kbd> to fill up · <kbd>F</kbd> Exit').map((a) => a.label)).toEqual(['Fill', 'Exit']);
    expect(promptActions('Walking.')).toEqual([]);
  });

  it('only shows what does something right now', () => {
    // Unarmed, nothing nearby: fire (punch) and jump only.
    expect(touchButtons(ctx())).toEqual(['fire', 'jump']);
    // Gun out with a second weapon carried, next to a car.
    expect(touchButtons(ctx({ armed: true, carried: 2, keys: ['F'] }))).toEqual(['fire', 'jump', 'aim', 'weapon', 'F']);
    // At a store counter with a gun: hold E to rob.
    expect(touchButtons(ctx({ armed: true, keys: ['E'] }))).toContain('E');
    // Shop menu open: weapon cycling would page the menu, so it hides.
    expect(touchButtons(ctx({ carried: 3, menu: true }))).not.toContain('weapon');
    // Driving: pedals, handbrake, horn, radio, exit; no jump or aim; fire only in a tank.
    const car = touchButtons(ctx({ driving: true }));
    expect(car).toEqual(['gas', 'brake', 'handbrake', 'horn', 'radio', 'F']);
    expect(touchButtons(ctx({ driving: true, tank: true }))).toContain('fire');
    // Riding a bus: just the prompt's keys.
    expect(touchButtons(ctx({ busy: true, keys: ['F'] }))).toEqual(['F']);
    expect(touchButtons(ctx({ dead: true, keys: ['F'] }))).toEqual([]);
    // HANDS UP: on foot, wanted, no gun out (a gun gives AIM in its place); not in a menu or a car.
    expect(touchButtons(ctx({ wanted: true }))).toEqual(['fire', 'jump', 'handsup']);
    expect(touchButtons(ctx({ wanted: true, armed: true }))).not.toContain('handsup');
    expect(touchButtons(ctx({ wanted: true, menu: true }))).not.toContain('handsup');
    expect(touchButtons(ctx({ wanted: true, driving: true }))).not.toContain('handsup');
    expect(touchButtons(ctx())).not.toContain('handsup');
  });

  it('a tapped shop / locker row presses its number key', () => {
    expect(menuDigit('1')).toBe(0);
    expect(menuDigit('9')).toBe(8);
    expect(menuDigit('0')).toBe(9);
    expect(menuDigit('x')).toBe(-1);
    expect(menuDigit('')).toBe(-1); // the locker's empty pick column
    expect(menuDigit('  ')).toBe(-1);
  });
});

describe('phone graphics preset', () => {
  const none = new URLSearchParams('');
  it('is picked on touch devices unless the player chose a setting; never Ultra by itself', () => {
    expect(choosePreset(none, null, true)).toBe('phone');
    expect(choosePreset(none, null, false)).toBe('high');
    expect(choosePreset(none, 'high', true)).toBe('high');
    expect(choosePreset(none, 'ultra', true)).toBe('ultra'); // only because they picked it
    expect(choosePreset(new URLSearchParams('phone'), null, false)).toBe('phone');
    expect(choosePreset(new URLSearchParams('low'), 'phone', true)).toBe('low');
    expect(choosePreset(none, 'garbage', true)).toBe('phone');
    expect(presetQuality('phone')).toBe('low');
  });

  it('the Graphics button keeps Low -> High -> Ultra on desktop and adds Phone on touch screens', () => {
    expect(nextPreset('low', false)).toBe('high');
    expect(nextPreset('high', false)).toBe('ultra');
    expect(nextPreset('ultra', false)).toBe('low');
    expect(nextPreset('phone', true)).toBe('low');
    expect(nextPreset('ultra', true)).toBe('phone');
  });

  it('dynamic resolution drops under ~48 fps, creeps up with headroom, stays in bounds', () => {
    expect(nextPixelRatio(1.3, 1000 / 40)).toBeCloseTo(1.2);
    expect(nextPixelRatio(1.3, 1000 / 20)).toBeCloseTo(1.1);
    expect(nextPixelRatio(1.3, 1000 / 60)).toBeCloseTo(1.35);
    expect(nextPixelRatio(1.3, 1000 / 55)).toBeCloseTo(1.3); // in the band: hold
    expect(nextPixelRatio(0.75, 100)).toBeCloseTo(0.75);
    expect(nextPixelRatio(1.5, 5)).toBeCloseTo(1.5);
  });

  it('the governor ignores hitches and settles before measuring', () => {
    let ratio = 1.3;
    let resized = 0;
    const view = { renderer: { getPixelRatio: () => ratio, setPixelRatio: (r: number) => (ratio = r) }, resize: () => resized++ };
    const dr = new DynamicResolution(view);
    for (let i = 0; i < 120; i++) dr.frame(1 / 30); // the settle window (3 s)... then 1 s more
    expect(resized).toBe(0);
    for (let i = 0; i < 90; i++) dr.frame(1 / 30);
    expect(resized).toBe(1);
    expect(ratio).toBeLessThan(1.3);
    dr.frame(5); // a tab switch: ignored
    expect(resized).toBe(1);
  });
});

describe('Ultra on a phone', () => {
  it('starts sharp but bounded, and the governor keeps it inside 0.6x - 2x', () => {
    expect(ULTRA_TOUCH_RATIO.min).toBeLessThan(ULTRA_TOUCH_RATIO.start);
    expect(ULTRA_TOUCH_RATIO.start).toBeLessThanOrEqual(ULTRA_TOUCH_RATIO.max);
    let r = ULTRA_TOUCH_RATIO.start;
    for (let i = 0; i < 30; i++) r = nextPixelRatio(r, 60, ULTRA_TOUCH_RATIO.min, ULTRA_TOUCH_RATIO.max); // 16 fps
    expect(r).toBe(ULTRA_TOUCH_RATIO.min);
    for (let i = 0; i < 60; i++) r = nextPixelRatio(r, 10, ULTRA_TOUCH_RATIO.min, ULTRA_TOUCH_RATIO.max); // 100 fps
    expect(r).toBe(ULTRA_TOUCH_RATIO.max);
  });
  it('Ultra is reachable from the touch Graphics button but never auto-picked', () => {
    expect(nextPreset('high', true)).toBe('ultra');
    expect(nextPreset('ultra', true)).toBe('phone');
    expect(choosePreset(new URLSearchParams(''), null, true)).toBe('phone');
  });
});
