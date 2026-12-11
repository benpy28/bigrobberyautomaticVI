/**
 * The police helicopter (pure: no Three.js, no DOM).
 *
 * The crew has to SEE you to track you. Sight is a real 3D ray from the
 * helicopter to you against every building box (walls, upper floors), plus
 * cover a ray test can't model: underground, under a bridge deck, under tree
 * canopy. Inside a building, down an alley between towers, under a bridge, or
 * on the metro, they lose you.
 *
 *  track   - they have you in the spotlight: the light follows a smoothed
 *            estimate of where you are (it lags, and wobbles more the faster
 *            you go and the further away they are); the helicopter keeps an
 *            orbit offset with limited speed, acceleration and turn rate.
 *  search  - lost you: fly a sweep pattern around where they last saw you,
 *            drifting the way you were heading (or wherever the radio says).
 *  acquire - the light is on you again: it takes a short dwell with a clear
 *            line of sight before they call it and track you again.
 *
 * Helicopters never shoot (police or army): they are eyes in the sky. What they
 * see is a live fix for the units on the ground, and the spotlight shows you to
 * everyone. Only one is ever on you at a time (the sim's dispatch: MAX_HELIS).
 */
import { clamp, dist, rayVsBox3, wrapAngle } from '../core/math';
import type { City } from '../world/city';
import type { AiContext } from './context';
import type { PoliceIntel } from './police';

export const HELI_LIGHT_RADIUS = 15;
/** Cruise height above the street (it climbs higher over towers). */
export const HELI_CRUISE_Y = 72;
/** Clearance kept above the roof underneath. */
export const HELI_ROOF_CLEARANCE = 22;
/** Seconds of spotlight + clear sight needed to (re)acquire you. */
export const HELI_ACQUIRE = 0.8;
/** Seconds out of sight before the crew gives up the track and starts searching. */
export const HELI_LOSE = 1.2;
/** Flight limits. */
export const HELI_MAX_SPEED = 34;
export const HELI_SEARCH_SPEED = 22;
export const HELI_ACCEL = 7;
export const HELI_TURN_RATE = 0.75;
/** Stand-off orbit radius around the target (it never hovers straight over you). */
export const HELI_ORBIT = 38;
/** How far the crew can make you out (slant range). */
export const HELI_SIGHT = 190;

/**
 * From this many stars the crew also picks out the suspect's car tearing along in the open (over
 * HELI_SPOT_SPEED m/s, within HELI_SPOT_RANGE m, a clear line from the sky) without the light on it: the
 * light swings onto it and they call it after twice the usual dwell. (A car crawling, parked, under cover
 * or among towers is still only found by the light.)
 */
export const HELI_SPOT_STARS = 3;
export const HELI_SPOT_SPEED = 15;
export const HELI_SPOT_RANGE = 150;

export type HeliTrack = 'search' | 'acquire' | 'track';

export interface Helicopter {
  x: number;
  z: number;
  y: number;
  vx: number;
  vz: number;
  heading: number;
  lightX: number;
  lightZ: number;
  health: number;
  alive: boolean;
  /** The crew has you in the light with a clear line of sight right now. */
  seesPlayer: boolean;
  sweep: number;
  rotor: number;
  /** Crash animation (falls when shot down). */
  vy: number;
  /** Shot down and hit the ground or a roof (the sim then blows it up once). */
  crashed?: boolean;
  /** Brought down by you (the crash and the crew's deaths are your crime). */
  byPlayer?: boolean;
  /** The sim has handled the crash (explosion, crew). */
  wreckDone?: boolean;
  track: HeliTrack;
  /** Seconds of spotlight on you while acquiring. */
  dwell: number;
  /** Seconds since they last had you while tracking. */
  lostFor: number;
  /** Where they last saw you, and which way you were going. */
  lastX: number;
  lastZ: number;
  lastVx: number;
  lastVz: number;
  lastSeenAt: number;
  /** The crew's smoothed estimate of you (position + velocity) while tracking. */
  estX: number;
  estZ: number;
  estVx: number;
  estVz: number;
  /** Spotlight velocity (it has inertia). */
  lvx: number;
  lvz: number;
  /** Angle of the stand-off orbit, and of the search sweep. */
  orbit: number;
  sweepAng: number;
  /** Clear 3D line of sight to you this step (debug / tests). */
  los: boolean;
  /** An army helicopter from Fort Bayview (an unarmed spotter like the police one; it takes over at 5-6 stars). */
  military?: boolean;
  /** Stood down: another helicopter has the job. It flies home and lands, and sees nothing on the way. */
  standDown?: boolean;
  /** Sitting on its pad (no crew aboard, rotor still). */
  parked?: boolean;
  /** Where it parks (army helicopters). */
  homeX?: number;
  homeZ?: number;
  homeHeading?: number;
}

export const HELI_HEALTH = 450;

/**
 * Small arms barely scratch a helicopter (armoured floor, self-sealing tanks; most rounds go
 * through skin and out): roughly how many hits each gun needs to bring one down. Explosives (the
 * launcher, a blast) do their full damage as before.
 */
export const HELI_ROUNDS_TO_DOWN: Record<string, number> = {
  pistol: 3000,
  revolver: 1500,
  smg: 4000,
  /** Per pellet: nine to a shell, ~2,000 shells. */
  shotgun: 18000,
  autoshotgun: 16000,
  rifle: 300,
  lmg: 280,
  minigun: 450,
  /** A .50 calibre rifle really can bring one down. */
  sniper: 60,
};

/** Damage one of your rounds does to a helicopter (before your damage buff). */
export function heliRoundDamage(weaponId: string, explosive: boolean, damage: number): number {
  if (explosive) return damage;
  const n = HELI_ROUNDS_TO_DOWN[weaponId] ?? 3000;
  return HELI_HEALTH / n;
}

/** The airframe for hit tests (heli-local metres: x right, y up, z forward; matches the drawn model). */
const HELI_BODY = { hw: 1.5, y0: -1.4, y1: 1.3, z0: -2.6, z1: 2.6 };
const HELI_TAIL = { hw: 0.3, y0: 0, y1: 0.7, z0: -6.6, z1: -2.4 };
const HELI_PARTS = [HELI_BODY, HELI_TAIL];

/**
 * Where a ray (origin o, direction d, up to tMax in units of d) first meets the helicopter's body
 * or tail boom, or -1. A real 3D test against the airframe turned to its heading (not a cylinder).
 */
export function heliRayHit(h: Helicopter, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, tMax: number): number {
  const s = Math.sin(h.heading);
  const c = Math.cos(h.heading);
  // Into the helicopter's frame: forward (sin h, cos h), right (-cos h, sin h).
  const rx = ox - h.x;
  const rz = oz - h.z;
  const lox = rx * -c + rz * s;
  const loz = rx * s + rz * c;
  const ldx = dx * -c + dz * s;
  const ldz = dx * s + dz * c;
  const ly = oy - h.y;
  let best = -1;
  for (const b of HELI_PARTS) {
    const t = rayVsBox3(lox, ly, loz, ldx, dy, ldz, -b.hw, b.y0, b.z0, b.hw, b.y1, b.z1, tMax);
    if (t >= 0 && (best < 0 || t < best)) best = t;
  }
  return best;
}

export function createHelicopter(x: number, z: number, y = 55): Helicopter {
  return {
    x, z, y, vx: 0, vz: 0, heading: 0, lightX: x, lightZ: z, health: HELI_HEALTH, alive: true, seesPlayer: false, sweep: 0, rotor: 0, vy: 0,
    track: 'search', dwell: 0, lostFor: 0, lastX: x, lastZ: z, lastVx: 0, lastVz: 0, lastSeenAt: -999,
    estX: x, estZ: z, estVx: 0, estVz: 0, lvx: 0, lvz: 0, orbit: 0, sweepAng: 0, los: false,
  };
}

/** Exact 3D line of sight against building boxes (walls, lintels, upper floors). */
export function skyLineClear(city: City, ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  let blocked = false;
  city.grid.forEachIn(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), (b) => {
    if (blocked || !b.collide || b.kind === 'furniture' || b.kind === 'doorway') return;
    // Rays from the sky end at you: boxes entirely below the lower end can't block.
    if (b.maxY < Math.min(ay, by)) return;
    const t = rayVsBox3(ax, ay, az, dx, dy, dz, b.box.minX, b.minY, b.box.minZ, b.box.maxX, b.maxY, b.box.maxZ, 1);
    if (t >= 0 && t < 1) blocked = true;
  });
  return !blocked;
}

const palmIndex = new WeakMap<City, Map<number, { x: number; z: number }[]>>();
const cellKey = (x: number, z: number) => Math.floor(x / 10) * 100003 + Math.floor(z / 10);

function palmsNear(city: City, x: number, z: number, r: number): number {
  let idx = palmIndex.get(city);
  if (!idx) {
    idx = new Map();
    for (const p of city.props) {
      if (p.kind !== 'palm') continue;
      const k = cellKey(p.x, p.z);
      const list = idx.get(k) ?? [];
      list.push({ x: p.x, z: p.z });
      idx.set(k, list);
    }
    palmIndex.set(city, idx);
  }
  let n = 0;
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      for (const p of idx.get(cellKey(x + i * 10, z + j * 10)) ?? []) if (dist(p.x, p.z, x, z) < r) n++;
    }
  }
  return n;
}

/**
 * Cover from above that a ray against building boxes doesn't capture: indoors
 * (below the roof), under a bridge deck (on the water underneath), or under
 * tree canopy (a person, or a car crawling under a cluster of trees).
 */
export function coveredFromAbove(city: City, x: number, z: number, y: number, onFoot: boolean, speed: number): boolean {
  const roof = city.roofAt(x, z);
  if (roof > -Infinity && y < roof - 1 && city.buildingAt(x, z) >= 0) return true;
  if (city.isBridge(x, z)) {
    const lvl = city.waterLevelAt(x, z);
    if (lvl !== null && y < lvl + 1.5) return true; // down on the water, under the deck
  }
  if (onFoot || speed < 3) {
    if (palmsNear(city, x, z, onFoot ? 2.6 : 2) >= 1 || palmsNear(city, x, z, 5.5) >= 2) return true;
  }
  return false;
}

/** Can the helicopter crew make you out right now (wherever the light is pointing)? */
export function heliCanSee(h: Helicopter, city: City, px: number, py: number, pz: number, onFoot: boolean, speed: number, hidden = false, sight = 1): boolean {
  if (hidden) return false;
  // Fog and rain cut the slant range (`sight`: the weather's visibility).
  if (Math.hypot(h.x - px, h.y - py, h.z - pz) > HELI_SIGHT * sight) return false;
  if (coveredFromAbove(city, px, pz, py, onFoot, speed)) return false;
  return skyLineClear(city, h.x, h.y - 1.5, h.z, px, py + 1.2, pz);
}

/** Steer a velocity towards a desired one with an acceleration and a turn-rate limit. */
function fly(h: Helicopter, dvx: number, dvz: number, dt: number): void {
  const cur = Math.hypot(h.vx, h.vz);
  const want = Math.hypot(dvx, dvz);
  let ang = Math.atan2(h.vx, h.vz);
  const wantAng = Math.atan2(dvx, dvz);
  if (cur > 6) ang += clamp(wrapAngle(wantAng - ang), -HELI_TURN_RATE * dt, HELI_TURN_RATE * dt);
  else ang = wantAng;
  // Turning hard bleeds speed (it has to bank round).
  const turnErr = Math.abs(wrapAngle(wantAng - ang));
  const target = want * (turnErr > 1.2 ? 0.5 : 1);
  const sp = cur + clamp(target - cur, -HELI_ACCEL * dt * 1.5, HELI_ACCEL * dt);
  h.vx = Math.sin(ang) * Math.max(0, sp);
  h.vz = Math.cos(ang) * Math.max(0, sp);
}

/**
 * Shot down: it drops (carrying some of its speed, spinning) until it hits whatever is under it,
 * a roof or the street, and stops there (`crashed`). Never through a building.
 */
export function stepHeliFall(h: Helicopter, city: City, dt: number): void {
  if (h.crashed) return;
  const prevY = h.y;
  h.vy -= 20 * dt;
  const drag = Math.max(0, 1 - 0.4 * dt);
  h.vx *= drag;
  h.vz *= drag;
  h.x += h.vx * dt;
  h.z += h.vz * dt;
  h.y += h.vy * dt;
  h.heading += dt * 3;
  const roof = city.roofAt(h.x, h.z);
  const floor = roof > -Infinity && prevY >= roof - 0.6 ? roof : city.groundHeight(h.x, h.z);
  if (h.y <= floor) {
    h.y = floor;
    h.vx = h.vz = h.vy = 0;
    h.crashed = true;
  }
}

/** Helicopter AI: search, acquire, track (it never fires: a spotter for the units on the ground). */
export function stepHelicopter(h: Helicopter, ctx: AiContext, intel: PoliceIntel, dt: number): void {
  h.rotor += dt * 30;
  if (!h.alive) {
    stepHeliFall(h, ctx.city, dt);
    return;
  }
  const { player, city } = ctx;
  h.sweep += dt;
  const py = intel.playerY ?? city.groundHeight(player.x, player.z);
  const pSpeed = Math.hypot(player.vx, player.vz);
  const los = heliCanSee(h, city, player.x, py, player.z, player.onFoot, pSpeed, !!intel.hidden || !player.alive, intel.skySight ?? 1)
    && !(intel.smoke?.(h.x, h.y - 1.5, h.z, player.x, py + 1.2, player.z) ?? false);
  h.los = los;
  const lightOn = dist(h.lightX, h.lightZ, player.x, player.z);
  h.seesPlayer = false;
  const spotted = los && h.track !== 'track' && intel.stars >= HELI_SPOT_STARS && !!intel.driving && pSpeed > HELI_SPOT_SPEED && dist(h.x, h.z, player.x, player.z) < HELI_SPOT_RANGE;

  if (h.track === 'track') {
    if (los && lightOn < HELI_LIGHT_RADIUS * 1.3) {
      h.lostFor = 0;
      h.seesPlayer = true;
    } else {
      h.lostFor += dt;
      if (h.lostFor > HELI_LOSE) {
        h.track = 'search';
        h.dwell = 0;
        h.sweepAng = h.orbit;
      }
    }
  } else if (los && (lightOn < HELI_LIGHT_RADIUS || spotted)) {
    h.track = 'acquire';
    h.dwell += lightOn < HELI_LIGHT_RADIUS ? dt : dt * 0.5;
    if (h.dwell >= HELI_ACQUIRE) {
      h.track = 'track';
      h.lostFor = 0;
      h.seesPlayer = true;
      h.estX = player.x;
      h.estZ = player.z;
      h.estVx = player.vx;
      h.estVz = player.vz;
    }
  } else {
    h.dwell = Math.max(0, h.dwell - dt * 0.5);
    if (h.dwell === 0) h.track = 'search';
  }

  // The crew's picture of you: a smoothed estimate that lags behind sharp turns.
  if (h.seesPlayer) {
    h.estVx += (player.vx - h.estVx) * Math.min(1, dt * 2.2);
    h.estVz += (player.vz - h.estVz) * Math.min(1, dt * 2.2);
    h.estX += h.estVx * dt + (player.x - h.estX) * Math.min(1, dt * 2.5);
    h.estZ += h.estVz * dt + (player.z - h.estZ) * Math.min(1, dt * 2.5);
    h.lastX = player.x;
    h.lastZ = player.z;
    h.lastVx = player.vx;
    h.lastVz = player.vz;
    h.lastSeenAt = ctx.time;
  } else if (h.track === 'track') {
    // Just lost you: keep the light going the way you were going.
    h.estX += h.estVx * dt;
    h.estZ += h.estVz * dt;
  }

  // Where the light should point.
  let ax: number;
  let az: number;
  let slew: number;
  if (h.track === 'track') {
    const slant = Math.hypot(h.x - h.estX, h.y - py, h.z - h.estZ);
    const amp = 0.8 + Math.hypot(h.estVx, h.estVz) * 0.11 + slant * 0.02;
    const t = h.sweep;
    ax = h.estX + h.estVx * 0.2 + amp * (0.65 * Math.sin(t * 1.7 + 0.4) + 0.35 * Math.sin(t * 3.3 + 1.9));
    az = h.estZ + h.estVz * 0.2 + amp * (0.65 * Math.sin(t * 1.3 + 2.2) + 0.35 * Math.sin(t * 2.9 + 0.7));
    slew = 36;
  } else if (spotted) {
    // A car racing along in the open: swing the light onto it.
    ax = player.x;
    az = player.z;
    slew = 36;
  } else {
    let cx: number;
    let cz: number;
    let r: number;
    const since = ctx.time - h.lastSeenAt;
    if (intel.liveFix) {
      // Units on the ground have you: the radio talks the light onto you.
      cx = intel.knownX;
      cz = intel.knownZ;
      r = 9;
    } else if (since < 45) {
      // Search where they lost you, drifting the way you were heading.
      const drift = Math.min(since, 6) * 0.8;
      cx = h.lastX + h.lastVx * drift;
      cz = h.lastZ + h.lastVz * drift;
      r = Math.min(14 + since * 3.5, (intel.searchRadius ?? searchRadiusFor(intel.stars)) * 0.7);
    } else {
      cx = intel.knownX;
      cz = intel.knownZ;
      r = (intel.searchRadius ?? searchRadiusFor(intel.stars)) * 0.6;
    }
    // A slow spiral in and out over the area.
    const rr = Math.max(4, r * (0.3 + 0.7 * Math.abs(Math.sin(h.sweep * 0.21))));
    h.sweepAng += (dt * 13) / Math.max(rr, 8);
    ax = cx + Math.sin(h.sweepAng) * rr;
    az = cz + Math.cos(h.sweepAng) * rr;
    h.estX = cx;
    h.estZ = cz;
    h.estVx = 0;
    h.estVz = 0;
    slew = 16;
  }
  // The light has inertia: it accelerates towards the aim point with a speed limit.
  {
    const dx = ax - h.lightX;
    const dz = az - h.lightZ;
    const d = Math.hypot(dx, dz);
    const want = Math.min(slew, d * 3);
    const wvx = d > 0.01 ? (dx / d) * want : 0;
    const wvz = d > 0.01 ? (dz / d) * want : 0;
    const k = Math.min(1, dt * 6);
    h.lvx += (wvx - h.lvx) * k;
    h.lvz += (wvz - h.lvz) * k;
    h.lightX += h.lvx * dt;
    h.lightZ += h.lvz * dt;
  }

  // Fly a stand-off orbit round the target (never straight overhead).
  const tracking = h.track !== 'search';
  h.orbit += dt * (tracking ? 0.1 : 0.16);
  const tx = h.estX + h.estVx * 1.5;
  const tz = h.estZ + h.estVz * 1.5;
  const ox = tx + Math.sin(h.orbit) * HELI_ORBIT;
  const oz = tz + Math.cos(h.orbit) * HELI_ORBIT;
  const top = tracking ? HELI_MAX_SPEED : HELI_SEARCH_SPEED;
  const gx = ox - h.x;
  const gz = oz - h.z;
  const gd = Math.hypot(gx, gz) || 1;
  const want = Math.min(top, gd * 0.7 + (tracking ? Math.hypot(h.estVx, h.estVz) * 0.6 : 0));
  fly(h, (gx / gd) * want, (gz / gd) * want, dt);
  h.x += h.vx * dt;
  h.z += h.vz * dt;
  // Stay well above the roofs.
  const roof = city.roofAt(h.x, h.z);
  const floor = Math.max(HELI_CRUISE_Y, (roof > -Infinity ? roof : 0) + HELI_ROOF_CLEARANCE);
  if (h.y < floor) h.y = Math.min(floor, h.y + 12 * dt);
  h.heading = Math.atan2(h.lightX - h.x, h.lightZ - h.z);
}

function searchRadiusFor(stars: number): number {
  return 45 + stars * 18;
}
