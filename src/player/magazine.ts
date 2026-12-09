/**
 * Magazines and reloading (pure simulation: no Three.js, no DOM, no Math.random).
 *
 * Reserve ammo is unlimited (you never run dry and never buy rounds), but every gun holds a
 * realistic number of rounds and takes a realistic time to reload for its type. Melee weapons
 * have no magazine (capacity 0). The tank's main gun keeps its own 2.5 s reload (simulation.ts).
 *
 * Per-gun table (generic types; the numbers follow the common real-world class of each gun):
 *
 * | weapon       | type                           | rounds | reload   | why                                              |
 * |--------------|--------------------------------|--------|----------|--------------------------------------------------|
 * | fists/bat/knife | melee                       | -      | -        | nothing to load                                  |
 * | pistol       | compact double-stack sidearm   | 15     | 1.4 s    | 12-17 round box mags, a quick tactical swap      |
 * | revolver     | heavy-calibre revolver         | 6      | 2.5 s    | six-shot cylinder, swing out, eject, reload      |
 * | smg          | compact submachine gun         | 30     | 2.0 s    | the standard 30-round stick                      |
 * | shotgun      | pump-action, tube magazine     | 7      | 0.5/shell| 6-8 shell tube, shells thumbed in one at a time  |
 * | autoshotgun  | drum-fed automatic shotgun     | 12     | 3.0 s    | 10-12 shell drum, heavy and awkward to swap      |
 * | rifle        | assault rifle                  | 30     | 2.2 s    | 30-round box mag                                 |
 * | lmg          | belt-fed light machine gun     | 100    | 5.0 s    | 100-round box: open the cover, lay a new belt    |
 * | sniper       | heavy-calibre bolt rifle       | 5      | 2.6 s    | 5-round box, bolt worked after the swap          |
 * | launcher     | single-shot rocket tube        | 1      | 3.0 s    | one rocket, a new one slid in and armed          |
 * | minigun      | six-barrel rotary gun          | 500    | 6.0 s    | 500-round ammo box (~18 s of fire), a long swap  |
 *
 * Rules: a magazine gun is refilled all at once when its reload finishes (an interrupted reload
 * keeps the old count); a tube gun gains one shell at a time (an interrupted reload keeps the
 * shells already loaded) and firing stops the tube reload after the shell in hand. No firing
 * while reloading. Each carried gun remembers its own count; a gun not carried (in the locker)
 * is always full, so it comes back full.
 */
import type { WeaponId } from './player';

export interface MagSpec {
  /** Rounds in a full magazine / tube / cylinder (0 = melee, nothing to load). */
  capacity: number;
  /** Seconds for the whole reload; for a tube gun, seconds per shell. */
  reload: number;
  /** Loaded one shell at a time (pump shotgun). */
  tube?: boolean;
}

export const MAGAZINES: Record<WeaponId, MagSpec> = {
  fists: { capacity: 0, reload: 0 },
  bat: { capacity: 0, reload: 0 },
  knife: { capacity: 0, reload: 0 },
  pistol: { capacity: 15, reload: 1.4 },
  revolver: { capacity: 6, reload: 2.5 },
  smg: { capacity: 30, reload: 2.0 },
  shotgun: { capacity: 7, reload: 0.5, tube: true },
  autoshotgun: { capacity: 12, reload: 3.0 },
  rifle: { capacity: 30, reload: 2.2 },
  lmg: { capacity: 100, reload: 5.0 },
  sniper: { capacity: 5, reload: 2.6 },
  launcher: { capacity: 1, reload: 3.0 },
  minigun: { capacity: 500, reload: 6.0 },
};

export function magCapacity(id: WeaponId): number {
  return MAGAZINES[id].capacity;
}

/** A reload in progress (the renderer can read `t / time` for a reload pose). */
export interface ReloadState {
  /** Index into WEAPONS of the gun being reloaded. */
  weapon: number;
  id: WeaponId;
  /** Seconds into the current reload (tube: into the current shell). */
  t: number;
  /** Seconds for the whole reload (tube: per shell). */
  time: number;
  tube: boolean;
  /** Tube: the trigger was pulled, stop after the shell in hand. */
  stop: boolean;
}

export interface MagHolder {
  weapon: number;
  /** Rounds in each gun, per WEAPONS index. */
  mags: number[];
  reload: ReloadState | null;
}

export type GunEvent = 'reloadStart' | 'shellIn' | 'reloadEnd' | 'reloadCancel' | 'dryFire';
/** `time`: reloadStart = expected seconds for the whole reload; otherwise 0. */
export type GunEventFn = (e: GunEvent, id: WeaponId, time: number) => void;

/** Full magazines for every weapon, in WEAPONS order. */
export function fullMags(ids: readonly WeaponId[]): number[] {
  return ids.map((id) => magCapacity(id));
}

/** Expected seconds to fill this gun from where it is now. */
export function reloadDuration(id: WeaponId, rounds: number): number {
  const m = MAGAZINES[id];
  return m.tube ? Math.max(0, m.capacity - rounds) * m.reload : m.reload;
}

/** Start reloading gun `i` (`id`). False when it has no magazine, is full or is already reloading. */
export function startReload(h: MagHolder, i: number, id: WeaponId, on?: GunEventFn): boolean {
  const m = MAGAZINES[id];
  if (m.capacity <= 0 || h.reload || h.mags[i] >= m.capacity) return false;
  h.reload = { weapon: i, id, t: 0, time: m.reload, tube: !!m.tube, stop: false };
  on?.('reloadStart', id, reloadDuration(id, h.mags[i]));
  return true;
}

/**
 * Stop a reload part way (switching guns, getting in a car, knocked down, swimming). A magazine
 * gun keeps its old count; a tube keeps the shells already in it.
 */
export function cancelReload(h: MagHolder, on?: GunEventFn): void {
  const r = h.reload;
  if (!r) return;
  h.reload = null;
  on?.('reloadCancel', r.id, 0);
}

/** Advance a reload by `dt`. Returns true when it finished this step. */
export function tickReload(h: MagHolder, dt: number, on?: GunEventFn): boolean {
  const r = h.reload;
  if (!r) return false;
  if (r.weapon !== h.weapon) {
    cancelReload(h, on);
    return false;
  }
  const cap = magCapacity(r.id);
  r.t += dt;
  if (!r.tube) {
    if (r.t + 1e-9 < r.time) return false;
    h.mags[r.weapon] = cap;
    h.reload = null;
    on?.('reloadEnd', r.id, 0);
    return true;
  }
  while (r.t + 1e-9 >= r.time) {
    r.t -= r.time;
    h.mags[r.weapon] = Math.min(cap, h.mags[r.weapon] + 1);
    on?.('shellIn', r.id, 0);
    if (h.mags[r.weapon] >= cap || r.stop) {
      h.reload = null;
      on?.('reloadEnd', r.id, 0);
      return true;
    }
  }
  return false;
}

/** 0..1 how far the reload has got (a tube counts shells in the tube), or -1 when not reloading. */
export function reloadProgress(h: MagHolder): number {
  const r = h.reload;
  if (!r) return -1;
  if (!r.tube) return Math.min(1, r.t / r.time);
  const cap = magCapacity(r.id);
  return cap > 0 ? Math.min(1, (h.mags[r.weapon] + r.t / r.time) / cap) : 1;
}

/** Guns you aren't carrying (in the locker, never picked up) are always full. */
export function refillUncarried(h: MagHolder, slots: readonly number[], ids: readonly WeaponId[], drawn = -1): void {
  for (let i = 0; i < ids.length; i++) if (i !== drawn && slots.indexOf(i) < 0) h.mags[i] = magCapacity(ids[i]);
}

// ------------------------------------------------------------------ NPC shooters

/** An NPC's gun: rounds left (-1 = not loaded yet) and seconds left reloading. Fields live on the ped / unit. */
export interface NpcGunHolder {
  id: number;
  mag?: number;
  reloadT?: number;
}

/** A small deterministic hash of an id (no RNG draws, so NPC magazines never shift the main stream). */
function idHash(id: number): number {
  let x = (id * 2654435761) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 2246822519) >>> 0;
  x ^= x >>> 13;
  return x >>> 0;
}

/** NPCs reload a little slower or faster than the table (0.9x..1.3x), fixed per person. */
export function npcReloadTime(id: number, gun: WeaponId): number {
  return MAGAZINES[gun].reload * (MAGAZINES[gun].tube ? MAGAZINES[gun].capacity : 1) * (0.9 + (idHash(id) % 41) / 100);
}

/** Rounds an NPC starts with: between half and a full magazine, fixed per person (so a squad doesn't reload in step). */
export function npcStartRounds(id: number, gun: WeaponId): number {
  const cap = magCapacity(gun);
  if (cap <= 1) return cap;
  const half = Math.ceil(cap / 2);
  return cap - (idHash(id + 7919) % half);
}

/** Tick an NPC's reload once a step. */
export function npcGunTick(h: NpcGunHolder, gun: WeaponId, dt: number): void {
  if (h.mag === undefined || h.mag < 0) h.mag = npcStartRounds(h.id, gun);
  if ((h.reloadT ?? 0) > 0) {
    h.reloadT = Math.max(0, (h.reloadT ?? 0) - dt);
    if (h.reloadT === 0) h.mag = magCapacity(gun);
  }
}

/** Can they fire this step (a round in the gun, not reloading)? */
export function npcGunReady(h: NpcGunHolder): boolean {
  return (h.reloadT ?? 0) <= 0 && (h.mag ?? 1) > 0;
}

/** They fired one round; an empty gun starts its reload. */
export function npcGunFired(h: NpcGunHolder, gun: WeaponId): void {
  if (h.mag === undefined || h.mag < 0) h.mag = npcStartRounds(h.id, gun);
  h.mag = Math.max(0, h.mag - 1);
  if (h.mag === 0) h.reloadT = npcReloadTime(h.id, gun);
}
