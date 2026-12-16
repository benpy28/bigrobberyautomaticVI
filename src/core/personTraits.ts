/**
 * Who a person IS, as both the simulation (their voice, name and lines) and the renderer (their body,
 * face and hair) see them. Pure and deterministic: one function per trait, so a woman's lines and voice
 * never come out of a man's model. The renderer's people (peopleHD.ts makeTraits, people.ts on Low)
 * read sex and age from here; dialogue.ts / the voice-line picker read the same.
 *
 * A person's face seed is `pedFace(p)`: their own `face` if they were given one (a driver dragged out
 * of a car keeps the face of the person who sat in it), else `id * 31 + 7`.
 */

/** Small integer hash (the renderer's face hash; keep it bit-exact). */
export function faceBits(seed: number): number {
  let h = (seed * 2654435761) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519) >>> 0;
  return (h ^ (h >>> 13)) >>> 0;
}

/** The face seed of a person with this id (or their own `face`). */
export function pedFace(p: { id: number; face?: number }): number {
  return p.face ?? p.id * 31 + 7;
}

/** A face for whoever sits at the wheel of a vehicle (the driver dragged out keeps it). */
export function driverFace(vehicleId: number): number {
  return (vehicleId * 7919 + 1013) >>> 0;
}

/** The player's face seed in the renderer. */
export const PLAYER_FACE = 424242;

/** 0 male, 1 female. `law`: officers, SWAT and soldiers (a quarter are women). */
export function sexOfFace(face: number, law: boolean): 0 | 1 {
  if (face === PLAYER_FACE) return 0;
  if (law) return (faceBits(face ^ 0x5bd1e995) >>> 3) % 4 === 0 ? 1 : 0;
  return ((faceBits(face) >>> 4) & 1) as 0 | 1;
}

/** Adults out in public (years, share): median ~38, few over 75. */
export const AGE_BANDS: [number, number, number][] = [
  [18, 25, 0.18], [25, 35, 0.26], [35, 45, 0.18], [45, 55, 0.14], [55, 65, 0.11], [65, 75, 0.08], [75, 81, 0.05],
];
/** Inverse CDF of the age mix. */
export function adultAge(u: number): number {
  let acc = 0;
  for (const [a, b, w] of AGE_BANDS) {
    if (u <= acc + w) return a + ((u - acc) / w) * (b - a);
    acc += w;
  }
  return 80.99;
}
/** The renderer's 0..1 age code (o[29]) <-> years. */
export const ageCode = (years: number) => Math.min(1, Math.max(0, (years - 18) / 63));
export const yearsOf = (code: number) => 18 + code * 63;

/** The age code the renderer draws for this face (rounded to 0.01, as peopleHD stores it). */
export function ageCodeOfFace(face: number): number {
  if (face === PLAYER_FACE) return 0.3;
  const b3 = faceBits(face * 7 + 13);
  return Math.round(ageCode(adultAge((((b3 >>> 3) % 1000) + 0.5) / 1000)) * 100) / 100;
}

/** Years, as drawn. */
export function yearsOfFace(face: number): number {
  return yearsOf(ageCodeOfFace(face));
}

export type AgeBandId = 'young' | 'adult' | 'old';
/** young 18-29, adult 30-59, old 60+. */
export function ageBandOf(years: number): AgeBandId {
  return years < 30 ? 'young' : years < 60 ? 'adult' : 'old';
}
