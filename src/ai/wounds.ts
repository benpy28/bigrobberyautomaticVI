/**
 * Where people are hurt, and which head shots nobody walks away from. Pure (no Three.js, no DOM).
 *
 * Wound fields on PedState (declared in spawnPed; the renderer reads them to animate the hurt):
 * - `hurtLeg`  -1 left leg / 1 right leg / 0 none (the latest leg wound; `limp` is how bad).
 * - `hurtArm`  -1 left arm / 1 right arm / 0 none (the latest arm wound).
 * - `hurtTorso` 0..1 how badly hit in the body (each round adds; eases off slowly).
 * - `hurtHead` true after a head wound they survived (a graze from a light gun).
 * Left / right are the person's own, from where the round passed them relative to the way they face.
 */
import type { WeaponId } from '../player/player';

/**
 * Head shots from heavy guns drop an ordinary person outright (police, SWAT and soldiers keep their
 * helmets and the plain damage maths). The value is the range (m) out to which it holds: shotguns
 * only up close, the rest at any range. Light guns (pistol, SMG) and melee are absent: x4 damage as usual.
 */
export const LETHAL_HEAD: Partial<Record<WeaponId, number>> = {
  revolver: Infinity,
  rifle: Infinity,
  lmg: Infinity,
  minigun: Infinity,
  sniper: Infinity,
  shotgun: 12,
  autoshotgun: 10,
};

export function headShotLethal(weapon: WeaponId, distance: number): boolean {
  const r = LETHAL_HEAD[weapon];
  return r !== undefined && distance <= r;
}

/**
 * Which side of a person (-1 their left, 1 their right) a round hit. (qx, qz) is where it passed
 * closest to their centre line; if it went dead centre, the side facing the shooter (fromX, fromZ).
 * Their right is (-cos h, sin h) for heading h.
 */
export function hitSide(px: number, pz: number, heading: number, qx: number, qz: number, fromX: number, fromZ: number): -1 | 1 {
  const rx = -Math.cos(heading);
  const rz = Math.sin(heading);
  const off = (qx - px) * rx + (qz - pz) * rz;
  if (Math.abs(off) > 0.02) return off > 0 ? 1 : -1;
  return (fromX - px) * rx + (fromZ - pz) * rz >= 0 ? 1 : -1;
}

/** Body-wound severity added per hit (by the damage it did against their full health). */
export function torsoHurt(prev: number, amount: number, maxHealth: number): number {
  return Math.min(1, prev + Math.max(0.15, amount / Math.max(1, maxHealth)));
}

/** hurtTorso eases off at this rate (per second) while they live: it's a flinch and a hunch, not a scar. */
export const TORSO_HURT_DECAY = 0.02;
