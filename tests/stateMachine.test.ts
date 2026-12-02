import { describe, expect, it } from 'vitest';
import {
  ENTER_DURATION, ENTER_RADIUS, EnterCandidate, EXIT_DURATION, findEnterable, initialModeState, JACK_DURATION, MAX_ENTER_SPEED, stepMode,
} from '../src/core/stateMachine';

const car = (over: Partial<EnterCandidate> = {}): EnterCandidate => ({ id: 1, x: 2, z: 0, speed: 0, occupied: false, alive: true, ...over });
const DT = 1 / 60;

function runFor(s: ReturnType<typeof initialModeState>, seconds: number, cands: EnterCandidate[], alive = true) {
  const events = [];
  for (let i = 0; i < Math.ceil(seconds / DT); i++) events.push(...stepMode(s, DT, false, 0, 0, cands, 0, alive));
  return events;
}

describe('vehicle enter/exit state machine', () => {
  it('starts on foot', () => {
    expect(initialModeState()).toEqual({ mode: 'onFoot', vehicleId: null, timer: 0, jacking: false });
  });

  it('does nothing without the interact key', () => {
    const s = initialModeState();
    expect(stepMode(s, DT, false, 0, 0, [car()], 0, true)).toEqual([]);
    expect(s.mode).toBe('onFoot');
  });

  it('enters an empty car: onFoot -> entering -> driving', () => {
    const s = initialModeState();
    const ev = stepMode(s, DT, true, 0, 0, [car()], 0, true);
    expect(ev).toEqual([{ type: 'startEnter', vehicleId: 1, jacking: false }]);
    expect(s.mode).toBe('entering');
    expect(s.timer).toBe(ENTER_DURATION);
    const later = runFor(s, ENTER_DURATION + 0.05, [car()]);
    expect(later).toEqual([{ type: 'entered', vehicleId: 1, jacking: false }]);
    expect(s.mode).toBe('driving');
    expect(s.vehicleId).toBe(1);
  });

  it('jacking an occupied car takes longer and is flagged', () => {
    const s = initialModeState();
    stepMode(s, DT, true, 0, 0, [car({ occupied: true })], 0, true);
    expect(s.jacking).toBe(true);
    expect(s.timer).toBe(JACK_DURATION);
    runFor(s, ENTER_DURATION + 0.05, [car()]);
    expect(s.mode).toBe('entering');
    const ev = runFor(s, JACK_DURATION, [car()]);
    expect(ev).toEqual([{ type: 'entered', vehicleId: 1, jacking: true }]);
  });

  it('ignores cars out of range, wrecked, or moving too fast', () => {
    expect(findEnterable(0, 0, [car({ x: ENTER_RADIUS + 0.1 })])).toBeNull();
    expect(findEnterable(0, 0, [car({ alive: false })])).toBeNull();
    expect(findEnterable(0, 0, [car({ speed: MAX_ENTER_SPEED + 1 })])).toBeNull();
  });

  it('picks the closest of several cars', () => {
    const c = findEnterable(0, 0, [car({ id: 1, x: 3 }), car({ id: 2, x: 1 }), car({ id: 3, x: -2.5 })]);
    expect(c?.id).toBe(2);
  });

  it('exits: driving -> exiting -> onFoot', () => {
    const s = { mode: 'driving' as const, vehicleId: 4, timer: 0, jacking: false };
    const ev = stepMode(s, DT, true, 0, 0, [], 3, true);
    expect(ev).toEqual([{ type: 'startExit', vehicleId: 4 }]);
    expect(s.mode).toBe('exiting');
    const ev2 = runFor(s, EXIT_DURATION + 0.05, []);
    expect(ev2).toEqual([{ type: 'exited', vehicleId: 4 }]);
    expect(s.mode).toBe('onFoot');
    expect(s.vehicleId).toBeNull();
  });

  it('cannot bail out at very high speed', () => {
    const s = { mode: 'driving' as const, vehicleId: 4, timer: 0, jacking: false };
    expect(stepMode(s, DT, true, 0, 0, [], MAX_ENTER_SPEED * 3, true)).toEqual([]);
    expect(s.mode).toBe('driving');
  });

  it('entering is cancelled if the car is destroyed', () => {
    const s = initialModeState();
    stepMode(s, DT, true, 0, 0, [car()], 0, true);
    const ev = stepMode(s, DT, false, 0, 0, [], 0, false);
    expect(ev).toEqual([{ type: 'cancelled' }]);
    expect(s.mode).toBe('onFoot');
  });

  it('a destroyed vehicle throws the driver out immediately', () => {
    const s = { mode: 'driving' as const, vehicleId: 4, timer: 0, jacking: false };
    const ev = stepMode(s, DT, false, 0, 0, [], 0, false);
    expect(ev).toEqual([{ type: 'exited', vehicleId: 4 }]);
    expect(s.mode).toBe('onFoot');
  });
});
