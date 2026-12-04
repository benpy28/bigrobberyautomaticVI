/**
 * Player control-mode state machine: OnFoot <-> Entering -> Driving -> Exiting -> OnFoot.
 * Pure data + transition rules so it can be unit-tested.
 */
export type PlayerMode = 'onFoot' | 'entering' | 'driving' | 'exiting';

export const ENTER_DURATION = 0.55; // seconds to open door / pull driver
export const JACK_DURATION = 0.9; // longer if an NPC must be ejected
export const EXIT_DURATION = 0.35;
export const ENTER_RADIUS = 3.6; // metres from vehicle centre
export const MAX_ENTER_SPEED = 9; // m/s, cannot hop into a car moving faster
/** An occupied car: you can only yank the door open when it's (nearly) stopped. */
export const JACK_MAX_SPEED = 2.5;

export interface ModeState {
  mode: PlayerMode;
  vehicleId: number | null;
  timer: number;
  jacking: boolean;
}

export function initialModeState(): ModeState {
  return { mode: 'onFoot', vehicleId: null, timer: 0, jacking: false };
}

export interface EnterCandidate {
  id: number;
  x: number;
  z: number;
  speed: number;
  occupied: boolean; // NPC/police driver inside
  alive: boolean;
}

/** Pick the closest enterable vehicle in range, or null. */
export function findEnterable(px: number, pz: number, vehicles: readonly EnterCandidate[]): EnterCandidate | null {
  let best: EnterCandidate | null = null;
  let bestD = ENTER_RADIUS * ENTER_RADIUS;
  for (const v of vehicles) {
    if (!v.alive || Math.abs(v.speed) > (v.occupied ? JACK_MAX_SPEED : MAX_ENTER_SPEED)) continue;
    const d = (v.x - px) ** 2 + (v.z - pz) ** 2;
    if (d <= bestD) {
      bestD = d;
      best = v;
    }
  }
  return best;
}

export type ModeEvent =
  | { type: 'startEnter'; vehicleId: number; jacking: boolean }
  | { type: 'entered'; vehicleId: number; jacking: boolean }
  | { type: 'startExit'; vehicleId: number }
  | { type: 'exited'; vehicleId: number }
  | { type: 'cancelled' };

/**
 * Advance the mode machine. `interact` is the F key edge; `candidates` are
 * vehicles near the player. `vehicleAlive` tells whether the current vehicle
 * still exists (e.g. it may explode while entering).
 */
export function stepMode(
  s: ModeState,
  dt: number,
  interact: boolean,
  px: number,
  pz: number,
  candidates: readonly EnterCandidate[],
  vehicleSpeed: number,
  vehicleAlive: boolean,
): ModeEvent[] {
  const events: ModeEvent[] = [];
  switch (s.mode) {
    case 'onFoot': {
      if (!interact) break;
      const c = findEnterable(px, pz, candidates);
      if (!c) break;
      s.mode = 'entering';
      s.vehicleId = c.id;
      s.jacking = c.occupied;
      s.timer = c.occupied ? JACK_DURATION : ENTER_DURATION;
      events.push({ type: 'startEnter', vehicleId: c.id, jacking: c.occupied });
      break;
    }
    case 'entering': {
      if (!vehicleAlive || s.vehicleId === null) {
        s.mode = 'onFoot';
        s.vehicleId = null;
        s.jacking = false;
        events.push({ type: 'cancelled' });
        break;
      }
      s.timer -= dt;
      if (s.timer <= 0) {
        s.mode = 'driving';
        s.timer = 0;
        events.push({ type: 'entered', vehicleId: s.vehicleId, jacking: s.jacking });
      }
      break;
    }
    case 'driving': {
      if (!vehicleAlive && s.vehicleId !== null) {
        // Vehicle destroyed: bail out instantly.
        const id = s.vehicleId;
        s.mode = 'onFoot';
        s.vehicleId = null;
        events.push({ type: 'exited', vehicleId: id });
        break;
      }
      if (interact && s.vehicleId !== null && Math.abs(vehicleSpeed) < MAX_ENTER_SPEED * 2) {
        s.mode = 'exiting';
        s.timer = EXIT_DURATION;
        events.push({ type: 'startExit', vehicleId: s.vehicleId });
      }
      break;
    }
    case 'exiting': {
      s.timer -= dt;
      if (s.timer <= 0 || !vehicleAlive) {
        const id = s.vehicleId!;
        s.mode = 'onFoot';
        s.vehicleId = null;
        s.jacking = false;
        s.timer = 0;
        events.push({ type: 'exited', vehicleId: id });
      }
      break;
    }
  }
  return events;
}
