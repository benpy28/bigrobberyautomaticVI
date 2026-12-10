/**
 * The people inside cars. Pure (no Three.js, no DOM).
 *
 *  - Seats: drivers sit front-left, a passenger front-right. A round through the
 *    glass only hurts someone if it passes close to where they're sitting;
 *    otherwise it just shatters the window.
 *  - Carjacking: you can only open the door of an occupied car that's (nearly)
 *    stopped. The driver reacts in character: hands over the keys, holds on to
 *    the wheel and fights you once you've dragged them out, or floors it.
 *  - Road rage: bump, block or lean on the horn at someone and they get angry.
 *    Calm drivers honk and shout; hotheads come after you, try to ram you, and
 *    get out to fight (now and then with a gun) when you stop.
 */
import type { VehicleKind, VehicleSpec } from '../vehicle/specs';
import { bodyLift } from '../vehicle/bodyBox';
export { JACK_MAX_SPEED } from '../core/stateMachine';
/** Extra seconds of struggle when the driver holds on to the wheel. */
export const RESIST_EXTRA = 1.4;
/** Seconds into the pull when a driver who floors it gets away. */
export const FLOOR_ESCAPE = 0.45;

/** Rage at which a driver snaps. */
export const RAGE_SNAP = 1;
/** Rage lost per second once you leave them be. */
export const RAGE_DECAY = 0.06;
/** How long a snapped driver stays after you (s). */
export const RAGE_CHASE_TIME = 20;

export interface Seat {
  /** Metres forward of the car's centre. */
  lf: number;
  /** Metres to the right of the centre line (+ = right). */
  lr: number;
  /** Chest height above the car's base (v.y; the body sits `bodyLift` up on its wheels). */
  y: number;
  /** Head (centre) height above the car's base. */
  head: number;
}

/**
 * Where the seated driver is drawn in each kind (the Ultra model, vehicleHD.ts `bodyHD().seat`):
 * [metres forward of the centre, metres left of the centre line, seat height above v.y, figure scale].
 * The seated figure's chest is 0.26 x scale above the seat, its head 0.7 x scale.
 * `tests/seats.test.ts` checks this against the model, so a change there shows up here.
 * (A bus driver sits right behind the windscreen and low, behind a glass side that starts at
 * the waist; a lorry driver sits high up in the cab. The old one-formula-fits-all seat put the
 * bus driver's head below where the sim thought the glass started: bus drivers couldn't be shot.)
 */
const DRAWN_SEAT: Partial<Record<VehicleKind, readonly [number, number, number, number]>> = {
  compact: [-0.22, 0.34, 0.83, 0.79],
  hatch: [-0.15, 0.36, 0.81, 0.76],
  sedan: [0.21, 0.38, 0.83, 0.79],
  taxi: [0.19, 0.38, 0.85, 0.81],
  muscle: [-0.52, 0.40, 0.73, 0.74],
  lowrider: [0.43, 0.40, 0.73, 0.64],
  sports: [0.10, 0.40, 0.67, 0.65],
  supercar: [-0.01, 0.42, 0.51, 0.79],
  suv: [0.31, 0.42, 1.22, 1.00],
  pickup: [0.43, 0.42, 1.23, 1.00],
  van: [0.68, 0.48, 1.65, 1.00],
  limo: [1.31, 0.42, 0.83, 0.79],
  bus: [4.50, 0.73, 1.01, 1.00],
  truck: [2.91, 0.60, 2.31, 1.00],
  armored: [2.07, 0.58, 1.80, 1.00],
  cruiser: [0.22, 0.40, 0.85, 0.81],
  interceptor: [0.06, 0.40, 0.73, 0.74],
  wagon: [0.20, 0.37, 0.87, 0.84],
  minivan: [0.19, 0.44, 1.15, 1.00],
  convertible: [0.04, 0.38, 0.71, 0.71],
  roadster: [0.01, 0.35, 0.53, 0.87],
  hotrod: [-0.08, 0.36, 0.77, 0.80],
  classic: [0.33, 0.40, 0.83, 0.79],
  luxury: [0.29, 0.40, 0.84, 0.80],
  electric: [-0.15, 0.37, 0.85, 0.81],
  microcar: [-0.36, 0.30, 0.83, 0.79],
  crossover: [0.32, 0.39, 1.08, 0.93],
  offroad: [0.14, 0.40, 1.41, 1.00],
  boxtruck: [2.43, 0.58, 2.14, 1.00],
  icecream: [0.51, 0.48, 1.85, 1.00],
  ambulance: [0.88, 0.51, 1.96, 1.00],
  towtruck: [0.45, 0.44, 1.58, 1.00],
  garbage: [3.16, 0.60, 2.31, 1.00],
  rally: [-0.14, 0.37, 0.83, 0.79],
  gt: [-0.01, 0.40, 0.55, 0.91],
  guard: [0.27, 0.46, 1.41, 1.00],
  swat: [0.25, 0.48, 1.79, 1.00],
  firetruck: [3.03, 0.60, 2.14, 1.00],
};

/** Chest and head heights of the seated figure above its seat, per unit of figure scale. */
export const SEATED_CHEST = 0.26;
export const SEATED_HEAD = 0.7;

/**
 * The driver's seated figure in model space, for the renderer (vehicleModel.ts `seat`): x to the
 * left, y up from the root, z forward, and the figure's scale. null: no table entry (bikes, boats,
 * the buggy, the tank, the cable car). Every model should draw its seated people here, so what
 * you aim at is what the rounds hit.
 */
export function drawnSeat(kind: VehicleKind): { x: number; y: number; z: number; scale: number } | null {
  const d = DRAWN_SEAT[kind];
  return d ? { x: d[1], y: d[2], z: d[0], scale: d[3] } : null;
}

/** Where the front seats are in this kind of car (driver first, front-left; then the passenger). */
export function frontSeats(spec: Pick<VehicleSpec, 'kind' | 'body' | 'length' | 'width' | 'height'>): Seat[] {
  const d = DRAWN_SEAT[spec.kind];
  if (d) {
    const [lf, side, y0, k] = d;
    const y = y0 + SEATED_CHEST * k;
    const head = y0 + SEATED_HEAD * k;
    return [
      { lf, lr: -side, y, head },
      { lf, lr: side, y, head },
    ];
  }
  // Anything else (the buggy, boats): on the seat at about the beltline.
  const L = spec.length;
  const W = spec.width;
  const H = spec.height;
  const lf = spec.body === 'hatch' ? -L * 0.1 : -L * 0.04;
  const y = bodyLift(spec) + H * 0.55 + 0.15;
  const head = y + 0.32;
  return [
    { lf, lr: -W * 0.21, y, head },
    { lf, lr: W * 0.21, y, head },
  ];
}

/** Distance from a ray (origin o, unit direction d) to a point p, in 3D. */
export function rayPointDistance(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, px: number, py: number, pz: number): number {
  const vx = px - ox;
  const vy = py - oy;
  const vz = pz - oz;
  const t = Math.max(0, vx * dx + vy * dy + vz * dz);
  return Math.hypot(vx - dx * t, vy - dy * t, vz - dz * t);
}

/** World position of a seat. */
export function seatWorld(v: { x: number; y: number; z: number; heading: number }, s: Seat): { x: number; y: number; z: number } {
  const fx = Math.sin(v.heading);
  const fz = Math.cos(v.heading);
  // right(h) = (-cos h, sin h)
  return { x: v.x + fx * s.lf - fz * s.lr, y: v.y + s.y, z: v.z + fz * s.lf + fx * s.lr };
}

/** A seated person's chest and shoulders fit in about this radius (m)... */
export const OCCUPANT_RADIUS = 0.3;
/** ...and their head in this one, centred `Seat.head` up. */
export const HEAD_RADIUS = 0.2;

export interface OccupantHit {
  /** 0 the driver, 1 the passenger. */
  seat: number;
  part: 'head' | 'torso';
}

/**
 * Who a round through the glass hits, and where: the first person along its path
 * whose head or chest it passes close to. null: nobody (the window just shatters).
 */
export function occupantHitPart(
  v: { x: number; y: number; z: number; heading: number; spec: Pick<VehicleSpec, 'kind' | 'body' | 'length' | 'width' | 'height'> },
  occupied: readonly boolean[],
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
): OccupantHit | null {
  const seats = frontSeats(v.spec);
  let best: OccupantHit | null = null;
  let bestT = Infinity;
  seats.forEach((s, i) => {
    if (!occupied[i]) return;
    const p = seatWorld(v, s);
    const hy = v.y + s.head;
    const head = rayPointDistance(ox, oy, oz, dx, dy, dz, p.x, hy, p.z) < HEAD_RADIUS;
    if (!head && rayPointDistance(ox, oy, oz, dx, dy, dz, p.x, p.y, p.z) >= OCCUPANT_RADIUS) return;
    const t = (p.x - ox) * dx + ((head ? hy : p.y) - oy) * dy + (p.z - oz) * dz;
    if (t > 0 && t < bestT) {
      bestT = t;
      best = { seat: i, part: head ? 'head' : 'torso' };
    }
  });
  return best;
}

/**
 * Which occupant (if any) a round through the glass hits: 0 the driver, 1 the
 * passenger, -1 nobody (the window just shatters). `occupied[i]` says whether
 * seat i has someone in it.
 */
export function occupantHit(
  v: { x: number; y: number; z: number; heading: number; spec: Pick<VehicleSpec, 'kind' | 'body' | 'length' | 'width' | 'height'> },
  occupied: readonly boolean[],
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
): number {
  return occupantHitPart(v, occupied, ox, oy, oz, dx, dy, dz)?.seat ?? -1;
}

/** A driver's temper (0 calm .. 1 hothead), fixed for a car in a given city. */
export function driverTemper(vehicleId: number, seed: number): number {
  let h = (vehicleId * 2654435761) ^ (seed * 40503);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

export type JackReaction = 'comply' | 'resist' | 'floor';

/**
 * How a driver reacts when you yank their door open. A gun in their face makes
 * almost everyone comply; without one, hotheads fight for the wheel and plenty
 * of people just put their foot down. `r` is a uniform random number.
 */
export function jackReaction(temper: number, gunDrawn: boolean, canDrive: boolean, r: number): JackReaction {
  const floor = canDrive ? (gunDrawn ? 0.12 : 0.3) : 0;
  const resist = gunDrawn ? (temper > 0.85 ? 0.25 : 0.02) : temper > 0.55 ? 0.6 : 0.15;
  if (r < floor) return 'floor';
  if (r < floor + resist * (1 - floor)) return 'resist';
  return 'comply';
}

export type RageEvent = 'bump' | 'honk' | 'block' | 'cutoff';

/** Rage added by one annoyance (block: per second), scaled by temper. */
export function rageFor(event: RageEvent, temper: number, amount = 1): number {
  const base = event === 'bump' ? 0.55 : event === 'honk' ? 0.22 : event === 'cutoff' ? 0.35 : 0.09;
  return base * amount * (0.4 + temper * 1.2);
}

export type RageAction = 'shout' | 'chase';

/** What a driver does when they snap: most shout and lean on the horn; hotheads come after you. */
export function rageAction(temper: number): RageAction {
  return temper > 0.62 ? 'chase' : 'shout';
}

/** Does an enraged driver get out to fight you when you stop? Armed now and then. */
export function rageGetsOut(temper: number, r: number): { out: boolean; armed: boolean } {
  const out = temper > 0.5;
  return { out, armed: out && temper > 0.8 && r < 0.3 };
}

/**
 * Steering for a driver trying to ram you: aim a little ahead of where you're
 * going, flat out, easing off when lined up right behind you so it's a shove,
 * not a head-on.
 */
export function rammingInput(
  v: { x: number; z: number; heading: number },
  tx: number, tz: number, tvx: number, tvz: number,
): { throttle: number; steer: number } {
  const d = Math.hypot(tx - v.x, tz - v.z);
  const lead = Math.min(1.2, d / 25);
  const ax = tx + tvx * lead;
  const az = tz + tvz * lead;
  const want = Math.atan2(ax - v.x, az - v.z);
  let err = want - v.heading;
  while (err > Math.PI) err -= Math.PI * 2;
  while (err < -Math.PI) err += Math.PI * 2;
  // Steering +1 turns right, which lowers the heading.
  const steer = Math.max(-1, Math.min(1, -err * 2));
  const throttle = Math.abs(err) > 1.6 ? 0.4 : 1;
  return { throttle, steer };
}

/** Lines shouted from a car window. All original. */
export const RAGE_LINES = [
  'Learn to drive!',
  'Are you kidding me?!',
  'Move it, genius!',
  'Who gave YOU a licence?',
  "You're gonna pay for that!",
  'Get off the road!',
  "Yeah, keep going, I've got your plate!",
  'Unbelievable. Un-be-lievable.',
  'Pull over! Pull over right now!',
  'I will end you, pal!',
];

export const JACK_LINES: Record<JackReaction, string[]> = {
  comply: ["Okay! Okay! It's yours!", "Don't shoot! Take it!", 'Fine! Just take it!', 'The keys are in it, go!'],
  resist: ['Get your hands off my car!', 'Not today, buddy!', "You picked the wrong car!", "Let go! LET GO!"],
  floor: ['Nope!', 'Not a chance!', 'Get away from me!'],
};
