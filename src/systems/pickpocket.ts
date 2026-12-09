/**
 * Pickpocketing (pure: no Three.js, no DOM). Come up behind someone slowly (walking, not running; no
 * gun out), out of their view, and hold E for PICK_TIME. Their own eyes on you is failure; otherwise
 * at the end it's a roll: the warier the mark (a security guard, someone already spooked) and the
 * more people watching, the likelier they feel it. Felt: they shout and turn (the brave swing at you)
 * and it's a theft they report. Done clean with nobody watching: no crime anybody knows about. Done
 * clean but watched: an onlooker can report the theft (the usual witness rules).
 */
import type { Rng } from '../core/rng';

/** Hold E this long. */
export const PICK_TIME = 1.5;
/** Reach: within this of their back. */
export const PICK_REACH = 1.4;
/** Slower than this (m/s) to stay unnoticed (a walk, not a run). */
export const PICK_SPEED = 1.9;
/** "Behind": the angle from their facing to you is more than this (rad). */
export const BEHIND_ANGLE = (115 * Math.PI) / 180;
/** Onlookers are counted within this. */
export const CROWD_RANGE = 14;
/** Nobody gets dipped twice in this many seconds (they keep a hand on their pocket). */
export const PICK_AGAIN = 600;

/** How wary each kind of person is (0..1), by dialogue archetype id. */
const WARY: Record<string, number> = {
  security: 0.55, lawyer: 0.3, founder: 0.25, tech: 0.2, teacher: 0.25, nurse: 0.2, mechanic: 0.2, sailor: 0.25,
  construction: 0.25, conspiracy: 0.45, tourist: 0.05, influencer: 0.08, gamer: 0.1, retiree: 0.12, student: 0.12,
};

/** Is the player behind this person (outside the front ~230 degrees) and close enough to reach? */
export function behind(px: number, pz: number, x: number, z: number, heading: number): boolean {
  const dx = px - x;
  const dz = pz - z;
  const d = Math.hypot(dx, dz);
  if (d > PICK_REACH || d < 0.2) return false;
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  const cos = (dx * fx + dz * fz) / d;
  return Math.acos(Math.max(-1, Math.min(1, cos))) >= BEHIND_ANGLE;
}

/**
 * Chance they feel the hand at the end: their wariness, whether they're already on edge (watching,
 * just scared), and how many people are looking on (each adds a little: more eyes, more shouting).
 */
export function feelChance(archetype: string, onEdge: boolean, onlookers: number): number {
  const base = 0.08 + (WARY[archetype] ?? 0.15);
  return Math.min(0.95, base + (onEdge ? 0.35 : 0) + Math.min(0.35, onlookers * 0.07));
}

export interface PickLoot {
  cash: number;
  item: string | null;
}

/** Who carries what: the well-off have phones and watches worth taking; some people have next to nothing. */
const RICH = new Set(['lawyer', 'founder', 'tech', 'tourist', 'influencer']);
const POOR = new Set(['unhoused', 'busker', 'student', 'skater', 'artist']);

export function rollLoot(archetype: string, wallet: number, rng: Rng): PickLoot {
  const r = rng.next();
  if (RICH.has(archetype)) {
    if (r < 0.4) return { cash: 0, item: 'stolen_phone' };
    if (r < 0.6) return { cash: 0, item: 'stolen_watch' };
    return { cash: Math.max(20, Math.round(wallet * 0.8)), item: null };
  }
  if (POOR.has(archetype)) return { cash: Math.round(Math.min(wallet, rng.int(0, 25))), item: null };
  if (r < 0.15) return { cash: 0, item: 'stolen_phone' };
  return { cash: Math.max(5, Math.round(wallet * 0.7)), item: null };
}
