/**
 * What hurts the player, and how much. Pure (no Three.js, no DOM).
 *
 * - NPC guns differ: a patrol officer's pistol, a shotgun (deadly close, weak at range), the
 *   rifles SWAT and soldiers carry, the helicopter's marksman.
 * - Where a round lands on you matters, as it does for everyone else: a head shot hurts more,
 *   an arm or a leg less, but a leg wound makes you limp and an arm wound spoils your aim for a while.
 * - Body armour is a vest: it stops most of a round's or a fragment's energy, a good part of a
 *   blast, and nothing against a fall, a crash, a car hitting you or fire. It doesn't cover the head.
 */
import { clamp } from '../core/math';
import type { PlayerState } from './player';

export type NpcGun = 'pistol' | 'shotgun' | 'rifle' | 'heli';

/** Damage per hit (before where it lands): min..max at close range, and how it falls off. */
export const NPC_GUNS: Record<NpcGun, { min: number; max: number; falloff: number; full: number }> = {
  // Damage is full up to `full` metres, then drops by `falloff` per metre (never below 35%).
  pistol: { min: 7, max: 12, full: 25, falloff: 0.012 },
  shotgun: { min: 14, max: 22, full: 6, falloff: 0.045 },
  rifle: { min: 11, max: 16, full: 60, falloff: 0.006 },
  heli: { min: 10, max: 15, full: 90, falloff: 0.004 },
};

/** One NPC round's damage at `range` metres (`r` is a 0..1 roll). */
export function npcRoundDamage(gun: NpcGun, range: number, r: number): number {
  const g = NPC_GUNS[gun];
  const base = g.min + (g.max - g.min) * clamp(r, 0, 1);
  const k = Math.max(0.35, 1 - Math.max(0, range - g.full) * g.falloff);
  return base * k;
}

export type PlayerPart = 'head' | 'torso' | 'arm' | 'leg';

/** Damage multiplier on you by where it lands (gentler than on NPCs: a head shot isn't the end). */
export const PLAYER_PART: Record<PlayerPart, number> = { head: 1.8, torso: 1, arm: 0.65, leg: 0.7 };

/**
 * Where a round meets you: `y` metres above your feet, `side` metres off your centre line
 * (0..~0.4). Lying down you're all torso and legs.
 */
export function playerPartAt(y: number, side: number, down = false): PlayerPart {
  if (down) return y > 0.3 ? 'torso' : 'leg';
  if (y > 1.5) return 'head';
  if (side > 0.27) return 'arm';
  return y < 0.85 ? 'leg' : 'torso';
}

export type HurtKind = 'round' | 'blast' | 'other';

/** Share of the damage the vest takes, by what hit you. */
export const ARMOUR_SOAK: Record<HurtKind, number> = { round: 0.7, blast: 0.4, other: 0 };

/** Seconds a limb wound takes to wear off (it fades steadily; a medkit or a bed clears it). */
export const WOUND_HEAL = 60;

/** A limb wound: legs limp (up to 40% slower), arms shake the aim (up to 2.5x the spread). */
export function woundPlayer(p: PlayerState, part: PlayerPart, amount: number): void {
  if (part === 'leg') p.limp = Math.min(0.4, (p.limp ?? 0) + 0.15 + amount * 0.005);
  else if (part === 'arm') p.armHurt = Math.min(1, (p.armHurt ?? 0) + 0.35 + amount * 0.01);
}

/** Wounds wear off. */
export function healWounds(p: PlayerState, dt: number): void {
  if (p.limp) p.limp = Math.max(0, p.limp - (0.4 / WOUND_HEAL) * dt);
  if (p.armHurt) p.armHurt = Math.max(0, p.armHurt - dt / WOUND_HEAL);
}

/** Walk / run speed multiplier from a leg wound. */
export function limpFactor(p: PlayerState): number {
  return 1 - (p.limp ?? 0);
}

/** Spread multiplier from an arm wound. */
export function aimShake(p: PlayerState): number {
  return 1 + 1.5 * (p.armHurt ?? 0);
}

/**
 * A blast's share that reaches the people inside a vehicle, by what it is: a tank's crew is
 * safe, an armoured truck shields most of it, a car some, a bike or a jet ski nothing.
 */
export function blastShelter(spec: { body: string; kind: string }): number {
  if (spec.body === 'tank') return 0;
  if (spec.kind === 'armored' || spec.kind === 'swat' || spec.kind === 'guard') return 0.25;
  if (spec.body === 'bike' || spec.kind === 'jetski') return 1;
  if (spec.body === 'boat') return 0.8;
  if (spec.body === 'bus' || spec.body === 'truck' || spec.body === 'cablecar') return 0.4;
  return 0.5;
}
