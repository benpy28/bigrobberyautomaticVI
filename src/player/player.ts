/**
 * Third-person on-foot character controller (pure simulation).
 * Movement is camera-relative; the character turns to face its movement
 * direction, or the camera direction while shooting.
 */
import { circleVsAABB, clamp, damp, forward, right, wrapAngle } from '../core/math';
import type { InputFrame } from '../core/input';
import type { City } from '../world/city';
import { findVault, type FootWorld, moveFoot, stepVault, supportAt, type Vault } from '../core/footCollision';
import { CLIMB_REACH, landingNear, LOW_BANK, SWIM_DEPTH, SWIM_SPEED, SWIM_SPRINT_DRAIN, SWIM_SPRINT_SPEED, swimSurfaceAt } from './swim';
import { footSpeed, isSoftFooting, SOFT_SPRINT } from '../world/surface';
import { aimShake, ARMOUR_SOAK, healWounds, type HurtKind, limpFactor } from './incoming';
import { cancelReload, fullMags, type GunEventFn, magCapacity, refillUncarried, type ReloadState, startReload, tickReload } from './magazine';
import type { ItemStack, Stash } from '../systems/inventory';

export const WALK_SPEED = 4.2;
export const SPRINT_SPEED = 7.8;
/** Creeping up behind someone (pickpocketing): about their walking pace. */
export const SNEAK_SPEED = 1.6;
export const JUMP_SPEED = 8.5;
export const PLAYER_GRAVITY = 24;
export const PLAYER_RADIUS = 0.42;
export const PLAYER_MAX_HEALTH = 100;

export type WeaponId =
  | 'fists' | 'bat' | 'knife' | 'pistol' | 'revolver' | 'smg' | 'shotgun' | 'autoshotgun' | 'rifle' | 'lmg' | 'sniper' | 'launcher' | 'minigun';

export interface WeaponSpec {
  id: WeaponId;
  label: string;
  damage: number;
  cooldown: number;
  range: number;
  spread: number; // radians
  automatic: boolean;
  melee: boolean;
  pellets: number;
  price: number;
  /** Explosion radius at impact (0 = none). */
  explosive: number;
  /** Camera kick per shot (radians), sold to the renderer as recoil. */
  recoil: number;
  /** Aim-down-sights zoom factor (right mouse). */
  zoom: number;
  /** Knockback impulse on people hit. */
  knockback: number;
  /** Walk speed multiplier while carried. */
  mobility: number;
  tracer: number;
  blurb: string;
}

type W = Omit<WeaponSpec, 'id'>;
const w = (id: WeaponId, x: W): WeaponSpec => ({ id, ...x });

export const WEAPONS: WeaponSpec[] = [
  w('fists', { label: 'Unarmed', damage: 22, cooldown: 0.38, range: 1.9, spread: 0, automatic: false, melee: true, pellets: 1, price: 0, explosive: 0, recoil: 0, zoom: 1, knockback: 3, mobility: 1, tracer: 0, blurb: '' }),
  w('bat', { label: 'Baseball Bat', damage: 45, cooldown: 0.7, range: 2.4, spread: 0, automatic: false, melee: true, pellets: 1, price: 45, explosive: 0, recoil: 0, zoom: 1, knockback: 9, mobility: 1, tracer: 0, blurb: 'Home run. Sends people flying' }),
  w('knife', { label: 'Switchblade', damage: 70, cooldown: 0.45, range: 1.7, spread: 0, automatic: false, melee: true, pellets: 1, price: 60, explosive: 0, recoil: 0, zoom: 1, knockback: 1, mobility: 1.05, tracer: 0, blurb: 'Silent. Gunfire alerts everyone, this does not' }),
  w('pistol', { label: 'Pistol', damage: 34, cooldown: 0.22, range: 80, spread: 0.012, automatic: false, melee: false, pellets: 1, price: 550, explosive: 0, recoil: 0.025, zoom: 1.3, knockback: 1.5, mobility: 1, tracer: 0xfff1a8, blurb: 'Reliable sidearm' }),
  w('revolver', { label: 'Hand Cannon', damage: 95, cooldown: 0.75, range: 100, spread: 0.006, automatic: false, melee: false, pellets: 1, price: 1400, explosive: 0, recoil: 0.09, zoom: 1.4, knockback: 6, mobility: 1, tracer: 0xffc070, blurb: 'One shot, one problem solved' }),
  w('smg', { label: 'Buzzsaw SMG', damage: 15, cooldown: 0.065, range: 55, spread: 0.05, automatic: true, melee: false, pellets: 1, price: 1900, explosive: 0, recoil: 0.012, zoom: 1.2, knockback: 1, mobility: 1, tracer: 0xfff1a8, blurb: 'Sprays like a garden hose. Great drive-by energy' }),
  w('shotgun', { label: 'Pump Shotgun', damage: 14, cooldown: 0.85, range: 26, spread: 0.11, automatic: false, melee: false, pellets: 9, price: 480, explosive: 0, recoil: 0.11, zoom: 1.15, knockback: 4, mobility: 0.97, tracer: 0xffd08a, blurb: 'Point blank devastation' }),
  w('autoshotgun', { label: 'Street Sweeper', damage: 11, cooldown: 0.24, range: 22, spread: 0.13, automatic: true, melee: false, pellets: 7, price: 2600, explosive: 0, recoil: 0.06, zoom: 1.1, knockback: 3, mobility: 0.95, tracer: 0xffd08a, blurb: 'Fully automatic shotgun. Clears rooms' }),
  w('rifle', { label: 'Assault Rifle', damage: 27, cooldown: 0.1, range: 120, spread: 0.018, automatic: true, melee: false, pellets: 1, price: 2400, explosive: 0, recoil: 0.018, zoom: 1.6, knockback: 2, mobility: 0.95, tracer: 0xfff1a8, blurb: 'Accurate, punchy, the all-rounder' }),
  w('lmg', { label: 'Thunder LMG', damage: 24, cooldown: 0.075, range: 110, spread: 0.04, automatic: true, melee: false, pellets: 1, price: 9500, explosive: 0, recoil: 0.02, zoom: 1.4, knockback: 2.5, mobility: 0.85, tracer: 0xff9a5a, blurb: 'Endless belt. Chews through cop cars' }),
  w('sniper', { label: 'Longshot .50', damage: 260, cooldown: 1.4, range: 400, spread: 0, automatic: false, melee: false, pellets: 1, price: 11000, explosive: 0, recoil: 0.16, zoom: 4, knockback: 8, mobility: 0.9, tracer: 0xbfe8ff, blurb: 'Hold right mouse to scope. The one rifle a chopper crew fears' }),
  w('launcher', { label: 'Boom Tube', damage: 120, cooldown: 1.6, range: 160, spread: 0.01, automatic: false, melee: false, pellets: 1, price: 15000, explosive: 7, recoil: 0.2, zoom: 1.5, knockback: 10, mobility: 0.85, tracer: 0xff6b35, blurb: 'Rocket launcher. Explosions on impact' }),
  w('minigun', { label: 'Whirlwind Minigun', damage: 18, cooldown: 0.035, range: 90, spread: 0.06, automatic: true, melee: false, pellets: 1, price: 25000, explosive: 0, recoil: 0.008, zoom: 1.1, knockback: 2, mobility: 0.7, tracer: 0xffe08a, blurb: 'Six barrels of nonsense' }),
];

const WEAPON_IDS: readonly WeaponId[] = WEAPONS.map((x) => x.id);

export function weaponIndex(id: WeaponId): number {
  return WEAPONS.findIndex((x) => x.id === id);
}

export interface PlayerState {
  x: number;
  z: number;
  y: number;
  vx: number;
  vz: number;
  vy: number;
  heading: number;
  onGround: boolean;
  health: number;
  armor: number;
  weapon: number; // index into WEAPONS
  /**
   * Weapon keys 1-9: the gun (WEAPONS index) in each slot, -1 empty: what you carry. Fists are always
   * there: an empty key, or the drawn gun's own key, holsters.
   */
  slots: number[];
  /** Your gun locker (one shared stash in every gun store): every gun you own that you aren't carrying, duplicates too. */
  locker: number[];
  /** The rest of the locker stash: any item (inventory.ts). */
  lockerItems: ItemStack[];
  /** The stash at home (the same in every home you own). */
  home: Stash;
  /** Keys 1-9 that point at a backpack item instead of a gun (item id, null none; never both on one key). */
  keyItems: (string | null)[];
  /** The backpack (inventory.ts): food, fish, gear, bait, spare guns... limited by weight. */
  pack: ItemStack[];
  fireCooldown: number;
  /** A single-shot click made while the gun was cycling (seconds it stays queued). */
  fireQueued?: number;
  /** Seconds since the last shot. */
  sinceShot?: number;
  /** Seconds since last shot/punch: the character faces the camera while > 0. */
  aimTimer: number;
  punchAnim: number;
  muzzleFlash: number;
  sprinting: boolean;
  /** Creeping up on someone (holding E behind them to pick a pocket): a slow walk. */
  sneaking: boolean;
  walkPhase: number;
  regenDelay: number;
  /** Timed consumable effects (seconds remaining). */
  buffs: { speed: number; jump: number; disguise: number; damage: number };
  /** Seconds left lying on the ground after being knocked down (no control). */
  down: number;
  /** 100 = full / rested, 0 = starving / exhausted. */
  hunger: number;
  energy: number;
  /** In the water (canal, river, lake or the bay): slow, no guns, head at the surface. */
  swimming: boolean;
  /** Legs burning from sprinting on soft ground (sand, mud), 0..1: at 1 the sprint is down to a jog. */
  softTire?: number;
  /** Rounds in each gun's magazine, per WEAPONS index (reserve ammo is unlimited: see magazine.ts). */
  mags: number[];
  /** A reload in progress (`reloadProgress` in magazine.ts gives 0..1 for a reload pose), or null. */
  reload: ReloadState | null;
  /** Mid-vault (over a bonnet, a low wall, a bench) or climbing onto a car roof: a short timed move (footCollision.ts). */
  vault?: Vault;
  /** Leg wound 0..0.4: you limp (slower). Arm wound 0..1: your aim shakes (incoming.ts). */
  limp?: number;
  armHurt?: number;
  /** Fall damage from the last hard landing, waiting for the simulation to apply it (hurtPlayer). */
  fallHurt?: number;
}

export function createPlayer(x: number, z: number, heading = 0): PlayerState {
  return {
    x, z, y: 0, vx: 0, vz: 0, vy: 0, heading, onGround: true,
    health: PLAYER_MAX_HEALTH, armor: 0, weapon: weaponIndex('fists'), slots: startSlots(), locker: [],
    lockerItems: [], home: { guns: [], items: [] }, keyItems: new Array<string | null>(SLOT_COUNT).fill(null), pack: [],
    buffs: { speed: 0, jump: 0, disguise: 0, damage: 0 }, down: 0, hunger: 85, energy: 90, fireCooldown: 0, aimTimer: 0,
    punchAnim: 0, muzzleFlash: 0, sprinting: false, sneaking: false, walkPhase: 0, regenDelay: 0, swimming: false,
    mags: fullMags(WEAPON_IDS), reload: null, vault: undefined, limp: 0, armHurt: 0, fallHurt: 0,
  };
}

/** Knock the player over (hit by a car, blast, thrown from a vehicle). */
export function knockDown(p: PlayerState, vx: number, vz: number, vy: number, seconds: number): void {
  p.vx = vx;
  p.vz = vz;
  p.vy = Math.max(p.vy, vy);
  p.onGround = false;
  p.down = Math.max(p.down, seconds);
  p.aimTimer = 0;
}

/**
 * One step on foot. `foot` (the simulation's collision world: buildings, vehicles, low street
 * furniture, poles) gives sub-stepped collision, standing on things and vaulting; without it
 * only the city's solids are walls (old behaviour, for bare tests).
 */
export function stepPlayerOnFoot(p: PlayerState, input: InputFrame, dt: number, city: City | null, foot?: FootWorld): void {
  if (p.down > 0) {
    // Tumbling / lying on the ground: physics only, no control.
    p.vault = undefined;
    p.down -= dt;
    const fr = p.onGround ? Math.exp(-4 * dt) : 1;
    p.vx *= fr;
    p.vz *= fr;
    if (foot) moveFoot(p, PLAYER_RADIUS, p.vx * dt, p.vz * dt, foot);
    else {
      p.x += p.vx * dt;
      p.z += p.vz * dt;
    }
    const wl = city ? swimSurfaceAt(city, p.x, p.z, p.y) : null;
    const g = wl !== null ? wl - SWIM_DEPTH : foot ? supportAt(foot, p.x, p.z, p.y) : city ? city.surfaceAt(p.x, p.z, p.y) : 0;
    p.vy -= PLAYER_GRAVITY * dt;
    p.y += p.vy * dt;
    if (p.y <= g) {
      // Landing hard while tumbling hurts too (blasted off a roof, thrown out of a car off a bridge).
      if (wl === null) landing(p);
      p.y = g;
      p.vy = 0;
      p.onGround = true;
      // Knocked into the water: you come up swimming.
      if (wl !== null) startSwimming(p);
    }
    if (city && !foot) collidePlayer(p, city);
    tickBuffs(p, dt);
    p.fireCooldown = Math.max(0, p.fireCooldown - dt);
    p.fireQueued = Math.max(0, (p.fireQueued ?? 0) - dt);
    p.sinceShot = (p.sinceShot ?? 9) + dt;
    return;
  }
  if (p.swimming && city) {
    // In the water a vault is over (left pending it would carry you back to where it began once ashore).
    p.vault = undefined;
    stepSwim(p, input, dt, city);
    return;
  }
  p.swimming = false;
  if (p.vault) {
    // Mid-vault / climbing up: the move carries you (no steering, no shooting).
    const v = p.vault;
    p.vx = (v.toX - v.fromX) / v.dur;
    p.vz = (v.toZ - v.fromZ) / v.dur;
    p.heading = Math.atan2(v.toX - v.fromX, v.toZ - v.fromZ);
    p.walkPhase += Math.hypot(p.vx, p.vz) * dt * 1.6;
    if (stepVault(p, v, dt)) {
      p.vault = undefined;
      p.y = v.toY;
      p.vy = 0;
      p.onGround = true;
      // Keep a little of the run (a vault flows on; a climb ends standing).
      const k = v.kind === 'climb' ? 0 : 0.6;
      p.vx *= k;
      p.vz *= k;
    }
    tickTimers(p, dt);
    return;
  }
  const cf = forward(input.cameraYaw);
  const cr = right(input.cameraYaw);
  let mx = cf.x * input.moveZ + cr.x * input.moveX;
  let mz = cf.z * input.moveZ + cr.z * input.moveX;
  const mag = Math.hypot(mx, mz);
  if (mag > 1) {
    mx /= mag;
    mz /= mag;
  }
  // Exhausted: no sprinting.
  p.sprinting = input.sprint && mag > 0.1 && p.energy > 12;
  const buff = (p.buffs.speed > 0 ? 1.3 : 1) * WEAPONS[p.weapon].mobility;
  // Starving: sprinting is 20% slower (no damage).
  let spd = (p.sprinting ? SPRINT_SPEED * (p.hunger <= 0 ? 0.8 : 1) : WALK_SPEED) * buff * limpFactor(p);
  // Sand and mud: slower going, and a sprint fades to a jog after a few seconds (surface.ts).
  const ground = city && p.onGround && p.y < city.groundHeight(p.x, p.z) + 0.3 ? city.surfaceKind(p.x, p.z) : 'concrete';
  const footing = footSpeed(ground);
  const soft = isSoftFooting(ground);
  const tire = p.softTire ?? 0;
  p.softTire = soft && p.sprinting && mag > 0.1 ? Math.min(1, tire + dt / SOFT_SPRINT) : Math.max(0, tire - dt / (soft ? 8 : 4));
  if (p.sprinting) spd *= footing.sprint * (1 - 0.3 * (soft ? p.softTire : 0));
  else spd *= footing.walk;
  if (p.sneaking && !p.sprinting) spd = Math.min(spd, SNEAK_SPEED);
  const accel = p.onGround ? 14 : 3;
  p.vx = damp(p.vx, mx * spd, accel, dt);
  p.vz = damp(p.vz, mz * spd, accel, dt);

  // Facing.
  p.aimTimer = Math.max(0, p.aimTimer - dt);
  if (p.aimTimer > 0) {
    const aimYaw = input.aimYaw ?? input.cameraYaw;
    p.heading = wrapAngle(p.heading + wrapAngle(aimYaw - p.heading) * Math.min(1, dt * 20));
  } else if (mag > 0.1) {
    const target = Math.atan2(mx, mz);
    p.heading = wrapAngle(p.heading + wrapAngle(target - p.heading) * Math.min(1, dt * 12));
  }
  const hs = Math.hypot(p.vx, p.vz);
  p.walkPhase += hs * dt * 1.6;

  // Vaulting: sprinting (or jumping) into something waist-to-chest high with room beyond goes
  // over it; jumping at something higher you can stand on (a car roof) climbs up. Not while aiming.
  if (foot && mag > 0.3 && (p.sprinting || input.jump) && (p.onGround || p.vy > 0) && !input.aim && p.aimTimer <= 0) {
    const n = Math.hypot(mx, mz);
    const v = findVault(foot, p.x, p.z, p.y, mx / n, mz / n, PLAYER_RADIUS, input.jump);
    if (v) {
      p.vault = v;
      p.onGround = false;
      p.vy = 0;
      tickTimers(p, dt);
      return;
    }
  }

  // Jump & gravity.
  if (input.jump && p.onGround) {
    p.vy = JUMP_SPEED * (p.buffs.jump > 0 ? 1.45 : 1);
    p.onGround = false;
  }
  if (foot) moveFoot(p, PLAYER_RADIUS, p.vx * dt, p.vz * dt, foot);
  else {
    p.x += p.vx * dt;
    p.z += p.vz * dt;
  }
  // Roofs (and car roofs, bonnets, wall tops) are walkable once you're up there. Over water
  // (off a quay) there's nothing to stand on.
  const wl = city ? swimSurfaceAt(city, p.x, p.z, p.y) : null;
  const g = wl !== null ? wl - SWIM_DEPTH : foot ? supportAt(foot, p.x, p.z, p.y) : city ? city.surfaceAt(p.x, p.z, p.y) : 0;
  if (p.onGround) {
    if (g >= p.y - 0.4) p.y = g;
    else p.onGround = false;
  }
  if (!p.onGround) {
    p.vy -= PLAYER_GRAVITY * dt;
    p.y += p.vy * dt;
    if (p.y <= g && wl !== null) {
      // Into the water (no fall damage): swim.
      p.y = g;
      p.vy = 0;
      p.onGround = true;
      startSwimming(p);
    } else if (p.y <= g) {
      // Fall damage for long drops.
      landing(p);
      p.y = g;
      p.vy = 0;
      p.onGround = true;
    }
  }
  if (city && !foot) collidePlayer(p, city);
  tickTimers(p, dt);
}

/** Speed of a landing (m/s, downwards) above which it hurts. */
export const FALL_HURT_SPEED = 13;

/** Damage from landing at `vy` m/s (negative = falling): none up to 13 m/s (~3.5 m), then 6 per m/s. */
export function fallDamage(vy: number): number {
  return vy < -FALL_HURT_SPEED ? (-vy - FALL_HURT_SPEED) * 6 : 0;
}

/** A hard landing: the damage waits in `fallHurt` for the simulation (hurtPlayer), a big one floors you. */
function landing(p: PlayerState): void {
  const d = fallDamage(p.vy);
  if (d <= 0) return;
  p.fallHurt = (p.fallHurt ?? 0) + d;
  if (p.vy < -17) p.down = Math.max(p.down, 1.2);
}

function tickTimers(p: PlayerState, dt: number): void {
  tickBuffs(p, dt);
  p.punchAnim = Math.max(0, p.punchAnim - dt);
  p.muzzleFlash = Math.max(0, p.muzzleFlash - dt);
  p.fireCooldown = Math.max(0, p.fireCooldown - dt);
  p.fireQueued = Math.max(0, (p.fireQueued ?? 0) - dt);
  p.sinceShot = (p.sinceShot ?? 9) + dt;
  regen(p, dt);
}

/** Into the water: guns away (they'd be soaked and you need your arms). */
export function startSwimming(p: PlayerState): void {
  p.swimming = true;
  p.down = 0;
  p.weapon = weaponIndex('fists');
  p.aimTimer = 0;
  p.sprinting = false;
}

/**
 * Swimming: slow (a flat-out crawl drains energy), head at the surface, no guns. Quay walls
 * are hard edges; swim into a low bank (the beach) to walk out, or press E / Space within reach
 * of a quay, bank or steps to climb out. You never drown: with no way out in reach, keep swimming.
 */
export function stepSwim(p: PlayerState, input: InputFrame, dt: number, city: City): void {
  p.weapon = weaponIndex('fists');
  p.aimTimer = 0;
  p.punchAnim = 0;
  p.muzzleFlash = 0;
  const cf = forward(input.cameraYaw);
  const cr = right(input.cameraYaw);
  let mx = cf.x * input.moveZ + cr.x * input.moveX;
  let mz = cf.z * input.moveZ + cr.z * input.moveX;
  const mag = Math.hypot(mx, mz);
  if (mag > 1) {
    mx /= mag;
    mz /= mag;
  }
  p.sprinting = input.sprint && mag > 0.1 && p.energy > 0;
  if (p.sprinting) p.energy = Math.max(0, p.energy - SWIM_SPRINT_DRAIN * dt);
  const spd = p.sprinting ? SWIM_SPRINT_SPEED : SWIM_SPEED;
  p.vx = damp(p.vx, mx * spd, 3, dt);
  p.vz = damp(p.vz, mz * spd, 3, dt);
  if (mag > 0.1) p.heading = wrapAngle(p.heading + wrapAngle(Math.atan2(mx, mz) - p.heading) * Math.min(1, dt * 5));
  p.walkPhase += Math.hypot(p.vx, p.vz) * dt * 1.2 + dt * 0.8;
  const here = swimSurfaceAt(city, p.x, p.z, p.y) ?? p.y + SWIM_DEPTH;
  // Climb out at a quay, bank or steps within reach.
  if (input.rob || input.jump) {
    const l = landingNear(city, p.x, p.z, CLIMB_REACH);
    if (l) {
      leaveWater(p, l.x, l.z, city);
      finishStep(p, dt);
      return;
    }
  }
  const tryMove = (nx: number, nz: number): 'water' | 'out' | 'blocked' => {
    const wl = swimSurfaceAt(city, nx, nz, p.y);
    if (wl !== null) return 'water';
    // Land: walk out if the bank is low (the beach); a quay or a high bank is a wall.
    const bank = city.groundHeight(nx, nz);
    return bank - here <= LOW_BANK && city.buildingAt(nx, nz) < 0 ? 'out' : 'blocked';
  };
  const nx = p.x + p.vx * dt;
  const nz = p.z + p.vz * dt;
  const r = tryMove(nx, nz);
  if (r === 'out') {
    leaveWater(p, nx, nz, city);
    finishStep(p, dt);
    return;
  }
  if (r === 'water') {
    p.x = nx;
    p.z = nz;
  } else if (tryMove(nx, p.z) === 'water') {
    p.x = nx;
    p.vz = 0;
  } else if (tryMove(p.x, nz) === 'water') {
    p.z = nz;
    p.vx = 0;
  } else {
    p.vx = 0;
    p.vz = 0;
  }
  const wl = swimSurfaceAt(city, p.x, p.z, p.y) ?? here;
  p.y = wl - SWIM_DEPTH;
  p.vy = 0;
  p.onGround = true;
  collidePlayer(p, city);
  finishStep(p, dt);
}

function leaveWater(p: PlayerState, x: number, z: number, city: City): void {
  p.x = x;
  p.z = z;
  p.y = city.groundHeight(x, z);
  p.vx = 0;
  p.vz = 0;
  p.vy = 0;
  p.onGround = true;
  p.swimming = false;
}

function finishStep(p: PlayerState, dt: number): void {
  tickBuffs(p, dt);
  p.fireCooldown = Math.max(0, p.fireCooldown - dt);
  p.fireQueued = 0;
  p.sinceShot = (p.sinceShot ?? 9) + dt;
  regen(p, dt);
}

export function tickBuffs(p: PlayerState, dt: number): void {
  const b = p.buffs;
  b.speed = Math.max(0, b.speed - dt);
  b.jump = Math.max(0, b.jump - dt);
  b.disguise = Math.max(0, b.disguise - dt);
  b.damage = Math.max(0, b.damage - dt);
  healWounds(p, dt);
}

export function regen(p: PlayerState, dt: number): void {
  p.regenDelay = Math.max(0, p.regenDelay - dt);
  if (p.regenDelay === 0 && p.health < PLAYER_MAX_HEALTH * 0.5) p.health = Math.min(PLAYER_MAX_HEALTH * 0.5, p.health + dt * 3);
}

export function collidePlayer(p: PlayerState, city: City): void {
  if (p.swimming) {
    // Out in the bay the city's edge (the beach) isn't the limit.
    const b = city.bounds;
    p.x = clamp(p.x, b.minX + PLAYER_RADIUS, city.beach.maxX + 400);
    p.z = clamp(p.z, b.minZ - 140, b.maxZ + 140);
  } else {
    const c = city.clampToBounds(p.x, p.z, PLAYER_RADIUS);
    p.x = c.x;
    p.z = c.z;
  }
  city.forEachSolidNear(p.x, p.z, 1.5, p.y + 0.3, p.y + 1.8, (b) => {
    const hit = circleVsAABB(p.x, p.z, PLAYER_RADIUS, b.box);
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

/**
 * Take damage. Body armour (`kind`: incoming.ts ARMOUR_SOAK) takes most of a round, part of a
 * blast and nothing of a fall, crash, run-over or fire; it doesn't cover the head.
 */
export function damagePlayer(p: PlayerState, amount: number, kind: HurtKind = 'other', head = false): void {
  const absorbed = head ? 0 : Math.min(p.armor, amount * ARMOUR_SOAK[kind]);
  p.armor -= absorbed;
  p.health = clamp(p.health - (amount - absorbed), 0, PLAYER_MAX_HEALTH);
  p.regenDelay = 5;
}

export interface ShotRequest {
  weapon: WeaponSpec;
  ox: number;
  oy: number;
  oz: number;
  dx: number;
  dy: number;
  dz: number;
}

/** Aim elevation limit (rad): near straight up or down (a helicopter overhead, the street below a roof). */
export const AIM_PITCH_LIMIT = 1.45;
/** Weapon keys 1-9: one gun each. Fists don't take a slot. */
export const SLOT_COUNT = 9;
/** Most guns you can carry at once (one per slot). The rest stay in your locker. */
export const CARRY_LIMIT = SLOT_COUNT;
const FISTS = 0;

/** A new player: the old pistol on key 2 (key 1 left empty: it holsters). */
function startSlots(): number[] {
  const s = new Array<number>(SLOT_COUNT).fill(-1);
  s[1] = WEAPONS.findIndex((w) => w.id === 'pistol');
  return s;
}

export function carriedCount(p: PlayerState): number {
  let n = 0;
  for (const g of p.slots) if (g >= 0) n++;
  return n;
}

/** Are you carrying one of these (in any slot)? Fists always. */
export function carries(p: PlayerState, wi: number): boolean {
  return wi === FISTS || p.slots.indexOf(wi) >= 0;
}

/** How many of this gun you own, carried and in the locker. */
export function ownedCount(p: PlayerState, wi: number): number {
  let n = 0;
  for (const g of p.slots) if (g === wi) n++;
  for (const g of p.locker) if (g === wi) n++;
  // Guns in the stash at home (inventory.ts) are yours too.
  for (const g of p.home?.guns ?? []) if (g === wi) n++;
  return n;
}

export function owns(p: PlayerState, wi: number): boolean {
  return wi === FISTS || ownedCount(p, wi) > 0;
}

/** First free slot (key 2 first: key 1 is left as the holster key until the others fill up), or -1. */
export function freeSlot(p: PlayerState): number {
  const free = (k: number) => p.slots[k] < 0 && !p.keyItems?.[k];
  for (let k = 1; k < SLOT_COUNT; k++) if (free(k)) return k;
  return free(0) ? 0 : -1;
}

/** A new gun: into a free slot if there is one (returns the slot), else into the locker (-1). */
export function giveGun(p: PlayerState, wi: number): number {
  const k = freeSlot(p);
  if (k >= 0) p.slots[k] = wi;
  else p.locker.push(wi);
  return k;
}

/** Make sure you carry one of these (gives one if not). Returns its slot, or -1 if it went to the locker. */
export function ensureCarried(p: PlayerState, wi: number): number {
  if (wi === FISTS) return -1;
  const k = p.slots.indexOf(wi);
  return k >= 0 ? k : giveGun(p, wi);
}

/** The slot holding this gun (the first if you carry two), or -1. */
export function slotOf(p: PlayerState, wi: number): number {
  return p.slots.indexOf(wi);
}

/** Every gun you own (keys, the locker, home), for saves and the record. */
export function allGuns(p: PlayerState): number[] {
  return [...p.slots.filter((g) => g >= 0), ...p.locker, ...(p.home?.guns ?? [])];
}

function draw(p: PlayerState, wi: number): boolean {
  if (wi === p.weapon) return false;
  p.weapon = wi;
  p.fireQueued = 0; // a click queued for the old gun never fires the new one
  cancelReload(p); // a magazine keeps its old count, a tube the shells already in it
  return true;
}

/** Weapon key `slot` (0 = key 1): draw that slot's gun; an empty slot or the gun already drawn holsters. */
export function selectSlot(p: PlayerState, slot: number): boolean {
  if (p.swimming || slot < 0 || slot >= SLOT_COUNT) return false;
  const g = p.slots[slot];
  return draw(p, g < 0 || g === p.weapon ? FISTS : g);
}

/**
 * Select a carried weapon by WEAPONS index (fists always), or cycle with index -2: fists, then each
 * filled slot in key order. Returns true if changed.
 */
export function selectWeapon(p: PlayerState, index: number): boolean {
  if (p.swimming) return false;
  if (index === -2) {
    // Where are we in the cycle? -1 = fists.
    let at = -1;
    if (p.weapon !== FISTS) at = p.slots.indexOf(p.weapon);
    for (let k = 1; k <= SLOT_COUNT + 1; k++) {
      const pos = ((at + 1 + k) % (SLOT_COUNT + 1)) - 1; // -1..8
      if (pos < 0) return draw(p, FISTS);
      if (p.slots[pos] >= 0) return draw(p, p.slots[pos]);
    }
    return false;
  }
  if (index >= 0 && index < WEAPONS.length && carries(p, index)) return draw(p, index);
  return false;
}

/** Locker: put the gun in `slot` back in the locker (holstering it if drawn). */
export function stashSlot(p: PlayerState, slot: number): number {
  const g = p.slots[slot];
  if (g === undefined || g < 0) return -1;
  p.slots[slot] = -1;
  p.locker.push(g);
  if (p.weapon === g && p.slots.indexOf(g) < 0) draw(p, FISTS);
  return g;
}

/** Locker: take locker entry `i` into `slot`; whatever was in that slot goes back in the locker. */
export function takeFromLocker(p: PlayerState, i: number, slot: number): boolean {
  if (i < 0 || i >= p.locker.length || slot < 0 || slot >= SLOT_COUNT) return false;
  const g = p.locker[i];
  p.locker.splice(i, 1);
  if (p.slots[slot] >= 0) stashSlot(p, slot);
  p.slots[slot] = g;
  if (p.keyItems) p.keyItems[slot] = null; // a gun replaces an item on that key (the item stays in the backpack)
  return true;
}

/** Arrested: every gun you carry is taken (the locker is safe). */
export function confiscateCarried(p: PlayerState): number[] {
  const taken = p.slots.filter((g) => g >= 0);
  p.slots.fill(-1);
  p.weapon = FISTS;
  return taken;
}

/**
 * Old saves had `owned` / `carried` flags per WEAPONS index: carried guns go into slots in catalogue
 * order (key 2 on), the rest of what you owned into the locker.
 */
export function migrateGuns(owned: readonly boolean[], carried: readonly boolean[] | undefined): { slots: number[]; locker: number[] } {
  const slots = new Array<number>(SLOT_COUNT).fill(-1);
  const locker: number[] = [];
  const p = { slots, locker } as PlayerState;
  for (let i = 0; i < Math.min(owned.length, WEAPONS.length); i++) {
    if (!owned[i] || i === FISTS) continue;
    if ((carried ? carried[i] : true) && freeSlot(p) >= 0) giveGun(p, i);
    else locker.push(i);
  }
  return { slots, locker };
}

/**
 * Trigger handling. Returns shot rays (one per pellet) when the weapon fires
 * this step. `rand` returns [0,1) (deterministic RNG).
 */
export function updateWeapon(p: PlayerState, input: InputFrame, rand: () => number, dt = 1 / 60, onGun?: GunEventFn): ShotRequest[] {
  // No shooting (or punching, or reloading) while swimming or knocked flat (hit by a car, a blast).
  if (p.swimming || p.down > 0) {
    cancelReload(p, onGun);
    return [];
  }
  const w = WEAPONS[p.weapon];
  const cap = magCapacity(w.id);
  // Guns in the locker are always full, so they come back full.
  refillUncarried(p, p.slots, WEAPON_IDS, p.weapon);
  if (p.reload) {
    const r = p.reload;
    // Pump gun: pulling the trigger stops the reload after the shell in hand, then it fires.
    if (r.tube && (input.firePressed || input.fire)) r.stop = true;
    const finished = tickReload(p, dt, onGun);
    if (p.reload) return []; // no firing while reloading
    if (finished && r.stop && p.weapon === r.weapon) p.fireQueued = 0.25;
  }
  // R: reload a magazine that isn't full.
  if (input.reload && cap > 0 && p.mags[p.weapon] < cap) {
    startReload(p, p.weapon, w.id, onGun);
    return [];
  }
  // A click a moment before the gun is ready is kept and fires as soon as it is (never swallowed).
  if (!w.automatic && input.firePressed && p.fireCooldown > 0) p.fireQueued = 0.25;
  const trigger = w.automatic ? input.fire : input.firePressed || (p.fireQueued ?? 0) > 0;
  if (!trigger || p.fireCooldown > 0) return [];
  p.fireQueued = 0;
  if (cap > 0) {
    // Empty: a dry click, and the gun is reloaded.
    if (p.mags[p.weapon] <= 0) {
      onGun?.('dryFire', w.id, 0);
      startReload(p, p.weapon, w.id, onGun);
      return [];
    }
    p.mags[p.weapon]--;
  }
  // Aimed, unhurried single shots go where the crosshair is (spread is for hip fire and spraying).
  const steady = !w.automatic && w.pellets === 1 && input.aim && (p.sinceShot ?? 9) > w.cooldown + 0.25;
  // A wounded arm shakes the aim (incoming.ts).
  const spread = (steady ? w.spread * 0.15 : w.spread) * aimShake(p);
  p.sinceShot = 0;
  p.fireCooldown = w.cooldown;
  p.aimTimer = 1.2;
  if (w.melee) p.punchAnim = 0.3;
  else p.muzzleFlash = 0.05;
  const shots: ShotRequest[] = [];
  for (let i = 0; i < w.pellets; i++) {
    const yaw = (input.aimYaw ?? input.cameraYaw) + (rand() * 2 - 1) * spread;
    const pitch = clamp((input.aimPitch ?? input.cameraPitch) + (rand() * 2 - 1) * spread * 0.5, -AIM_PITCH_LIMIT, AIM_PITCH_LIMIT);
    const cp = Math.cos(pitch);
    shots.push({
      weapon: w,
      ox: p.x,
      oy: p.y + 1.45,
      oz: p.z,
      dx: Math.sin(yaw) * cp,
      dy: Math.sin(pitch),
      dz: Math.cos(yaw) * cp,
    });
  }
  return shots;
}
