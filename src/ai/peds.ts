/**
 * Pedestrians: civilians wander the sidewalk graph and flee from gunfire,
 * collisions and violence. Cops on foot (role 'cop') are driven by police.ts.
 */
import type { SoldierState } from './army';
import { AABB, circleVsAABB, damp, wrapAngle } from '../core/math';
import { chooseNextNode } from '../world/graph';
import { footWaypoint } from './navigation';
import type { City } from '../world/city';
import type { AiContext } from './context';
import { TORSO_HURT_DECAY } from './wounds';
import { CLIMB_REACH, landingNear, nearestBank, SWIM_DEPTH, swimSurfaceAt } from '../player/swim';

/**
 * walk  - wandering the sidewalk graph
 * flee  - running from a threat
 * cower - frozen in fear (also: intimidated witness who dropped the phone)
 * watch - a witness staring at the player, trying to identify them
 * call  - an identified witness running away while phoning the police
 * idle  - standing still (clerks at their counter, people pausing / waiting to cross)
 * fight - a brave civilian squaring up to the player after being hit
 */
export type PedMode = 'walk' | 'idle' | 'flee' | 'cower' | 'watch' | 'call' | 'fight' | 'dead' | 'cop';

export interface PedState {
  id: number;
  role: 'civ' | 'cop';
  x: number;
  z: number;
  y: number;
  vx: number;
  vz: number;
  heading: number;
  from: number;
  to: number;
  mode: PedMode;
  timer: number;
  threatX: number;
  threatZ: number;
  health: number;
  /** Health before the first time they were hurt (set on the first hit; debug readout). */
  maxHealth?: number;
  alive: boolean;
  deadTime: number;
  shirt: number;
  pants: number;
  skin: number;
  phase: number;
  walkSpeed: number;
  /** Top running speed (m/s): most people manage 4-6, a fit few more. */
  runSpeed?: number;
  /** Seconds until they notice an oncoming car and move (reaction time). */
  dodgeT?: number;
  /** Which way they'll go when they react (unit vector). */
  dodgeX?: number;
  dodgeZ?: number;
  fireCooldown: number;
  muzzle: number;
  /** Rounds left in their gun (-1 / undefined = not loaded yet) and seconds left reloading (magazine.ts). */
  mag?: number;
  reloadT?: number;
  /** Cash carried; dropped as loot when killed. */
  wallet: number;
  /** Stationary clerk: stays at a counter and never despawns. */
  fixed: { x: number; z: number; facing: number } | null;
  /** Hold-up progress while being mugged (0..1). */
  mugged: number;
  /** Fights back with fists when assaulted instead of running. */
  brave: boolean;
  /** Seconds until this ped can throw another punch. */
  attackCd: number;
  /** Cached navigation waypoint (cops on foot, people running for cover). */
  navX?: number;
  navZ?: number;
  navT?: number;
  /** Where this person is running to hide (inside a doorway / behind cover). */
  /** Sim time until which they stay hidden (a mugging victim keeps out of sight ~30 s, even after phoning it in). */
  hideUntil?: number;
  coverX?: number;
  coverZ?: number;
  /** Carries a handgun and will use it. */
  armed: boolean;
  /** Armed, but this is a fist fight (they keep the gun in their pocket). */
  fists?: boolean;
  /** Rounds / blows taken so far (wounds add up: see limbCanKill). */
  wounds?: number;
  /** 0..0.6: leg wounds slow them down (they limp). */
  limp?: number;
  /** Where they're hurt, for the renderer (wounds.ts): -1 left / 1 right / 0 none. */
  hurtLeg?: number;
  hurtArm?: number;
  /** 0..1 body-wound severity (eases off slowly). */
  hurtTorso?: number;
  /** Survived a head wound (a graze from a light gun). */
  hurtHead?: boolean;
  /** Where integrate last left them (it skips the ground / wall checks while they stand still there). */
  restX?: number;
  restZ?: number;
  /** Crew member (index into GANGS) and the corner they hang out on. */
  gang?: number;
  post?: { x: number; z: number };
  /** Who they're fighting: a ped id, or -1 for the player. */
  fightTarget: number;
  /** Fort Bayview's garrison (army.ts): their post, patrol, awareness. */
  soldier?: SoldierState;
  /** Long gun carried (SWAT, soldiers): what they drop when killed instead of a pistol. */
  gun?: 'rifle';
  /** A SWAT / Guard officer sent against a tank with an anti-tank launcher (sim.fireLauncher). */
  launcher?: boolean;
  /** Their gun has already hit the ground (dropped or killed). */
  gunDropped?: boolean;
  /** In the water (knocked off a quay): swimming for the nearest bank. */
  swimming?: boolean;
  /** Getting nowhere (see sidestep): where they were, for how long, and a sidestep under way. */
  stuckX?: number;
  stuckZ?: number;
  stuckT?: number;
  sidestepT?: number;
  sidestepSide?: number;
  /**
   * Seconds left lying on the ground after being knocked off their feet (a car, a bat, a blast,
   * something thrown): no walking, fleeing or fighting until they're up. The renderer poses them.
   */
  down?: number;
  /** Their face seed when it isn't `id * 31 + 7` (core/personTraits.ts pedFace: a driver dragged out keeps theirs). */
  face?: number;
  /** A wildcard (dialogue.ts isWildcard): the fearless street eccentric. */
  wild?: boolean;
  /** Talk (talkRun.ts): sim time they last spoke unprompted; when you last hurt them (and was it an arm / leg); when someone else did. */
  talkAt?: number;
  hurtByYouAt?: number;
  hurtLimb?: boolean;
  hurtOtherAt?: number;
  /** A wanted player in sight (ai/fugitive.ts): seconds spent making them out; the wanted spell they recognised you in. */
  recogT?: number;
  knowsYou?: number;
}

export const PED_RADIUS = 0.35;
export const SHIRTS = [0xff5fb8, 0x18f0ff, 0xfff04f, 0xffffff, 0x2ef2a0, 0xff7a6b, 0xb44dff, 0xffa200, 0x5a8cff];
export const PANTS = [0x1f2937, 0x334155, 0xe5e7eb, 0x7c5a3a, 0x0f766e, 0x3a5a8c];
export const SKINS = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac, 0x6b4226];

export function stepCivilian(p: PedState, ctx: AiContext, dt: number): void {
  const { city } = ctx;
  if (!p.alive) {
    stepCorpse(p, dt, city);
    return;
  }
  if (p.swimming) {
    swimToBank(p, city, dt);
    return;
  }
  let tvx = 0;
  let tvz = 0;
  if (p.mode === 'idle' && p.post && !p.fixed) {
    // Crew members hang around their corner.
    const dx = p.post.x - p.x;
    const dz = p.post.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d > 3) {
      tvx = (dx / d) * 1.2;
      tvz = (dz / d) * 1.2;
    }
  } else if (p.mode === 'idle') {
    if (p.fixed) {
      const dx = p.fixed.x - p.x;
      const dz = p.fixed.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.3) {
        tvx = (dx / d) * 1.3;
        tvz = (dz / d) * 1.3;
      }
    } else {
      // A pause (phone, window shopping) or waiting for the lights.
      p.timer -= dt;
      if (p.timer <= 0) p.mode = 'walk';
    }
  } else if (p.mode === 'walk') {
    const n = city.peds.nodes[p.to];
    const dx = n.x - p.x;
    const dz = n.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.8) {
      const next = chooseNextNode(city.peds, p.from, p.to, ctx.rng.next());
      p.from = p.to;
      p.to = next;
      if (ctx.rng.chance(0.12)) {
        p.mode = 'idle';
        p.timer = ctx.rng.range(2, 6);
      }
    } else if (!mayCross(city, p, ctx.time, ctx.vehicles)) {
      // Wait at the kerb for the traffic on the road ahead to get a red light.
      const f = city.peds.nodes[p.from];
      if (Math.hypot(f.x - p.x, f.z - p.z) > 0.6) {
        tvx = ((f.x - p.x) / Math.hypot(f.x - p.x, f.z - p.z)) * p.walkSpeed;
        tvz = ((f.z - p.z) / Math.hypot(f.x - p.x, f.z - p.z)) * p.walkSpeed;
      } else p.heading = Math.atan2(dx, dz);
    } else {
      tvx = (dx / d) * p.walkSpeed;
      tvz = (dz / d) * p.walkSpeed;
    }
  } else if (p.mode === 'fight') {
    // Square up to the player; the simulation resolves the punches.
    p.timer -= dt;
    const dx = p.threatX - p.x;
    const dz = p.threatZ - p.z;
    const d = Math.hypot(dx, dz) || 1;
    if (d > 1.1) {
      tvx = (dx / d) * 4.5;
      tvz = (dz / d) * 4.5;
    }
    p.heading = Math.atan2(dx, dz);
    if (p.timer <= 0) {
      if (p.post) {
        // Crew members go back to their corner.
        p.mode = 'idle';
        p.timer = 1e9;
      } else {
        p.mode = 'flee';
        p.timer = 5;
      }
    }
  } else if (p.mode === 'watch') {
    // Stand and stare, backing away slowly if the threat is close.
    const dx = p.threatX - p.x;
    const dz = p.threatZ - p.z;
    const d = Math.hypot(dx, dz) || 1;
    p.heading = Math.atan2(dx, dz);
    if (d < 8) {
      tvx = (-dx / d) * 1.2;
      tvz = (-dz / d) * 1.2;
    }
  } else if (p.mode === 'flee' || p.mode === 'cower' || p.mode === 'call') {
    p.timer -= dt;
    if ((p.mode === 'flee' || p.mode === 'call') && p.coverX !== undefined && p.coverZ !== undefined) {
      // Running for cover through the nearest safe doorway.
      const cd = Math.hypot(p.coverX - p.x, p.coverZ - p.z);
      if (cd > 1.2) {
        p.navT = (p.navT ?? 0) - dt;
        if (p.navT <= 0 || p.navX === undefined || p.navZ === undefined || Math.hypot(p.navX - p.x, p.navZ - p.z) < 0.8) {
          const w = footWaypoint(city, p.x, p.z, p.coverX, p.coverZ);
          p.navX = w.x;
          p.navZ = w.z;
          p.navT = 0.5;
        }
        const nd = Math.hypot(p.navX - p.x, p.navZ - p.z) || 1;
        const run = p.runSpeed ?? 5;
        const sp = p.mode === 'call' ? run * 0.8 : run;
        tvx = ((p.navX - p.x) / nd) * sp;
        tvz = ((p.navZ - p.z) / nd) * sp;
      }
    } else if (p.mode === 'flee' || p.mode === 'call') {
      let dx = p.x - p.threatX;
      let dz = p.z - p.threatZ;
      const d = Math.hypot(dx, dz) || 1;
      dx /= d;
      dz /= d;
      const s = (p.runSpeed ?? 5) * (p.mode === 'call' ? 0.75 : 1);
      tvx = dx * s;
      tvz = dz * s;
    }
    if (p.timer <= 0) {
      p.coverX = undefined;
      p.coverZ = undefined;
    }
    if (p.timer <= 0 && p.mode !== 'call' && p.fixed) {
      p.mode = 'idle';
    } else if (p.timer <= 0 && p.mode !== 'call') {
      p.mode = 'walk';
      const nearest = city.peds.nearest(p.x, p.z);
      p.from = nearest;
      p.to = nearest;
    }
  }
  if (!p.fixed) {
    const k = sidestep(p, tvx, tvz, dt);
    if (k !== 0) {
      const t = tvx;
      tvx = -tvz * k;
      tvz = t * k;
    }
  }
  integrate(p, tvx, tvz, dt, city);
  if (p.mode === 'watch') p.heading = Math.atan2(p.threatX - p.x, p.threatZ - p.z);
  else if (p.mode === 'idle' && p.fixed && Math.hypot(p.vx, p.vz) < 0.3) p.heading = p.fixed.facing;
}

/** Trying to walk somewhere but still within this of one spot (m) after STUCK_AFTER s: sidestep. */
const STUCK_R = 2;
const STUCK_AFTER = 3;
const SIDESTEP_TIME = 1.5;

/**
 * Someone walking into a corner they can't get out of (between a stopped van's nose and the side
 * of a parked car, say) slides along one and back along the other for ever, and the van waits for
 * them. After a few seconds of getting nowhere they step sideways for a moment (a quarter turn
 * from where they were heading, the other way each time) and try again from there.
 * Returns 0, or the side to turn the wanted velocity to (+1 / -1).
 */
export function sidestep(p: PedState, tvx: number, tvz: number, dt: number): number {
  if ((p.sidestepT ?? 0) > 0) {
    p.sidestepT! -= dt;
    return p.sidestepSide ?? 1;
  }
  const dx = p.x - (p.stuckX ?? 1e9);
  const dz = p.z - (p.stuckZ ?? 1e9);
  if (tvx * tvx + tvz * tvz < 0.25 || dx * dx + dz * dz > STUCK_R * STUCK_R) {
    p.stuckX = p.x;
    p.stuckZ = p.z;
    p.stuckT = 0;
    return 0;
  }
  p.stuckT = (p.stuckT ?? 0) + dt;
  if (p.stuckT < STUCK_AFTER) return 0;
  p.stuckT = 0;
  p.sidestepT = SIDESTEP_TIME;
  p.sidestepSide = -(p.sidestepSide ?? -1);
  return p.sidestepSide;
}

/**
 * Pedestrians only start crossing a road when the cars on it have a red
 * light. Once they've stepped off the kerb they keep going.
 */
export function mayCross(city: City, p: PedState, time: number, cars: readonly { x: number; z: number; vx: number; vz: number; siren: boolean }[] = []): boolean {
  const a = city.peds.nodes[p.from];
  const b = city.peds.nodes[p.to];
  const crossX = Math.floor(a.gx / 2) !== Math.floor(b.gx / 2);
  const crossZ = Math.floor(a.gz / 2) !== Math.floor(b.gz / 2);
  // (Over the boulevard's mouth both ends are on one block's corner.)
  const crossD = !crossX && !crossZ && a.gx >= 0 && b.gx >= 0 && city.crossesBoulevard(a.x, a.z, b.x, b.z);
  if (!crossX && !crossZ && !crossD) return true;
  if (Math.hypot(a.x - p.x, a.z - p.z) > 1.0) return true; // already on the crossing
  // A closed street (park path, pedestrian street): no traffic to wait for.
  if (!city.isOnRoad((a.x + b.x) / 2, (a.z + b.z) / 2)) return true;
  // Never step out in front of a car coming with its siren on (police run red lights).
  const cx = (a.x + b.x) / 2;
  const cz = (a.z + b.z) / 2;
  for (const c of cars) {
    if (!c.siren) continue;
    const d = Math.hypot(cx - c.x, cz - c.z);
    if (d < 12 || (d < 90 && ((cx - c.x) * c.vx + (cz - c.z) * c.vz) / d > 3)) return false;
  }
  // Round a roundabout there are no lights: wait for a gap in the traffic.
  if (city.roundaboutAt(cx, cz, 8)) {
    for (const c of cars) {
      const dx = cx - c.x;
      const dz = cz - c.z;
      const d = Math.hypot(dx, dz);
      if (d < 9 || (d < 40 && (dx * c.vx + dz * c.vz) / d > 2)) return false;
    }
    return true;
  }
  const mid = city.traffic.nearest(cx, cz);
  // Walking along X crosses a north-south road, whose cars travel along Z.
  return city.lightState(mid, crossD ? 'd' : crossX ? 'z' : 'x', time) === 'red';
}

/** Human acceleration (m/s^2): a few strides to get up to a run, quicker to stop. */
export const PED_ACCEL = 3.2;
export const PED_DECEL = 7;

export function integrate(p: PedState, tvx: number, tvz: number, dt: number, city: City): void {
  if (p.hurtTorso) p.hurtTorso = Math.max(0, p.hurtTorso - TORSO_HURT_DECAY * dt);
  // Standing still exactly where the last step left them (a clerk at the counter, someone idling): nothing
  // moves, so the ground, water and wall checks would give the same answer again. Skip them.
  if (tvx === 0 && tvz === 0 && p.vx === 0 && p.vz === 0 && p.x === p.restX && p.z === p.restZ) return;
  if (p.limp) {
    tvx *= 1 - p.limp;
    tvz *= 1 - p.limp;
  }
  // Velocity moves towards the target at human rates (no instant sprints).
  const dvx = tvx - p.vx;
  const dvz = tvz - p.vz;
  const dv = Math.hypot(dvx, dvz);
  if (dv > 1e-6) {
    const speeding = tvx * tvx + tvz * tvz > p.vx * p.vx + p.vz * p.vz;
    const step = Math.min(dv, (speeding ? PED_ACCEL : PED_DECEL) * dt);
    p.vx += (dvx / dv) * step;
    p.vz += (dvz / dv) * step;
  }
  p.x += p.vx * dt;
  p.z += p.vz * dt;
  const sp = Math.hypot(p.vx, p.vz);
  if (sp > 0.2) p.heading = wrapAngle(p.heading + wrapAngle(Math.atan2(p.vx, p.vz) - p.heading) * Math.min(1, dt * 10));
  p.phase += sp * dt * 1.8;
  const ground = city.groundHeight(p.x, p.z);
  // Over water (not on a bridge): in it, swimming. Swimmers pass under bridges.
  const wl = swimSurfaceAt(city, p.x, p.z, p.swimming ? -1e3 : ground);
  p.swimming = wl !== null;
  p.y = wl !== null ? wl - SWIM_DEPTH : ground;
  const c = city.clampToBounds(p.x, p.z, PED_RADIUS);
  p.x = c.x;
  p.z = c.z;
  wallPed = p;
  city.forEachSolidNear(p.x, p.z, 1, p.y + 0.3, p.y + 1.7, pushOffWall);
  wallPed = null;
  p.restX = p.x;
  p.restZ = p.z;
}

/** integrate's per-solid push-out (module-level: it runs for every person every step, no closure per call). */
let wallPed: { x: number; z: number; vx: number; vz: number } | null = null;
function pushOffWall(b: { box: AABB }): void {
  const p = wallPed!;
  const hit = circleVsAABB(p.x, p.z, PED_RADIUS, b.box);
  if (hit.hit) {
    p.x += hit.px;
    p.z += hit.pz;
    // Slide along walls when fleeing so peds don't get pinned.
    const vn = p.vx * hit.nx + p.vz * hit.nz;
    if (vn < 0) {
      p.vx -= vn * hit.nx;
      p.vz -= vn * hit.nz;
    }
  }
}

/** Someone in the water swims (slowly) for the nearest quay steps or bank and climbs out. */
export function swimToBank(p: PedState, city: City, dt: number): void {
  const out = landingNear(city, p.x, p.z, CLIMB_REACH);
  if (out) {
    p.x = out.x;
    p.z = out.z;
    p.y = city.groundHeight(out.x, out.z);
    p.vx = 0;
    p.vz = 0;
    p.swimming = false;
    p.navX = undefined;
    p.navZ = undefined;
    return;
  }
  p.navT = (p.navT ?? 0) - dt;
  if (p.navT <= 0 || p.navX === undefined || p.navZ === undefined) {
    const b = nearestBank(city, p.x, p.z);
    p.navX = b?.x ?? p.x;
    p.navZ = b?.z ?? p.z;
    p.navT = 2;
  }
  const dx = p.navX - p.x;
  const dz = p.navZ - p.z;
  const d = Math.hypot(dx, dz) || 1;
  integrate(p, (dx / d) * 1.1, (dz / d) * 1.1, dt, city);
}

export function stepCorpse(p: PedState, dt: number, city: City): void {
  p.deadTime += dt;
  p.vx = damp(p.vx, 0, 3, dt);
  p.vz = damp(p.vz, 0, 3, dt);
  p.x += p.vx * dt;
  p.z += p.vz * dt;
  const c = city.clampToBounds(p.x, p.z, PED_RADIUS);
  p.x = c.x;
  p.z = c.z;
  // A body is stopped by walls like anyone else, lies on the ground (slopes, floors) and floats in water.
  const ground = city.surfaceAt(p.x, p.z, p.y);
  const wl = swimSurfaceAt(city, p.x, p.z, p.swimming ? -1e3 : Math.max(p.y, ground));
  p.swimming = wl !== null;
  p.y = wl !== null ? wl - 0.25 : ground;
  pushOutOfWalls(p, city, p.y + 0.1, p.y + 1.2);
}

function pushOutOfWalls(p: PedState, city: City, y0: number, y1: number): void {
  city.forEachSolidNear(p.x, p.z, 1, y0, y1, (b) => {
    const hit = circleVsAABB(p.x, p.z, PED_RADIUS, b.box);
    if (!hit.hit) return;
    p.x += hit.px;
    p.z += hit.pz;
    const vn = p.vx * hit.nx + p.vz * hit.nz;
    if (vn < 0) {
      p.vx -= vn * hit.nx;
      p.vz -= vn * hit.nz;
    }
  });
}

/** Make a ped flee from a point. Cowering (frozen) peds sometimes freeze instead of running. */
export function scare(p: PedState, x: number, z: number, r: number, duration = 9): void {
  if (!p.alive || p.role === 'cop' || p.mode === 'watch' || p.mode === 'call' || p.mode === 'fight') return;
  p.threatX = x;
  p.threatZ = z;
  p.mode = r < 0.15 ? 'cower' : 'flee';
  p.timer = duration;
}

/** Lying this long (s) after a knockdown, longer the harder the hit; badly hurt, they stay down. */
export const DOWN_MIN = 1.2;
export const DOWN_BADLY_HURT = 25;

/**
 * Knock someone off their feet (they slide along `kx, kz` m/s). `seconds` on the ground; someone
 * left badly hurt (under 30% of their health) stays down much longer.
 */
export function knockDownPed(p: PedState, seconds: number, kx = 0, kz = 0): void {
  if (!p.alive || p.swimming || p.fixed) return;
  const max = p.maxHealth ?? 100;
  const t = p.health < max * 0.3 ? DOWN_BADLY_HURT : Math.max(DOWN_MIN, seconds);
  p.down = Math.max(p.down ?? 0, t);
  p.vx += kx;
  p.vz += kz;
  p.dodgeT = undefined;
  p.sidestepT = undefined;
}

/**
 * One step on the ground: they slide to a stop (walls stop them, water takes them), then get up.
 * Up again, a civilian runs from whatever floored them (a fighter fights on). Returns true while down.
 */
export function stepDownPed(p: PedState, dt: number, city: City): boolean {
  if (!p.down) return false;
  p.down = Math.max(0, p.down - dt);
  p.vx = damp(p.vx, 0, 3, dt);
  p.vz = damp(p.vz, 0, 3, dt);
  p.x += p.vx * dt;
  p.z += p.vz * dt;
  const c = city.clampToBounds(p.x, p.z, PED_RADIUS);
  p.x = c.x;
  p.z = c.z;
  const ground = city.groundHeight(p.x, p.z);
  const wl = swimSurfaceAt(city, p.x, p.z, ground);
  if (wl !== null) {
    // Knocked into the water: they come up swimming.
    p.swimming = true;
    p.y = wl - SWIM_DEPTH;
    p.down = 0;
    return false;
  }
  p.y = ground;
  pushOutOfWalls(p, city, p.y + 0.1, p.y + 1.2);
  if (p.down > 0) return true;
  if (p.role === 'civ' && p.mode !== 'fight' && !p.fixed) {
    p.mode = 'flee';
    p.timer = Math.max(p.timer, 6);
  }
  return false;
}

export function hurtPed(p: PedState, amount: number, kx = 0, kz = 0): boolean {
  if (!p.alive) return false;
  p.health -= amount;
  p.vx += kx;
  p.vz += kz;
  if (p.health <= 0) {
    p.alive = false;
    p.down = 0;
    p.mode = 'dead';
    p.deadTime = 0;
    return true;
  }
  return false;
}
