/**
 * Criminal record: every crime the police have on file (reported to them)
 * plus the ones you got away with. It never clears except with a new save.
 * The record sets a THREAT LEVEL that changes how the police treat you:
 * heat builds faster, they bring more units, shoot sooner, take longer to
 * give up, and at the top tiers patrol officers recognise your face.
 *
 * Pure data + rules; serialisable.
 */
import type { Crime } from './wanted';

export interface CrimeRecord {
  /** Crimes the police know about (reported / witnessed by officers). */
  known: Partial<Record<Crime, number>>;
  /** Crimes nobody reported. */
  unsolved: Partial<Record<Crime, number>>;
  arrests: number;
  deaths: number;
}

export function emptyRecord(): CrimeRecord {
  return { known: {}, unsolved: {}, arrests: 0, deaths: 0 };
}

/** How the charge reads on your record. */
export const CHARGE_NAME: Record<Crime, string> = {
  pedKilled: 'Murder',
  policeKilled: 'Murder of a police officer',
  vehicularManslaughter: 'Vehicular manslaughter',
  pedHit: 'Hit and run',
  assault: 'Assault',
  assaultPolice: 'Assaulting an officer',
  bankRobbery: 'Bank robbery',
  heist: 'Heist',
  storeRobbery: 'Armed robbery',
  mugging: 'Mugging',
  carjack: 'Carjacking',
  theft: 'Theft',
  safeCracking: 'Burglary (safe cracking)',
  vehicleDestroyed: 'Destruction of property',
  policeVehicleDestroyed: 'Destroying police property',
  policeRammed: 'Ramming a police vehicle',
  recklessCollision: 'Reckless driving',
  gunfire: 'Discharging a firearm',
  brandishing: 'Brandishing a weapon',
  evadingPolice: 'Evading police',
  trafficViolation: 'Traffic violation',
  stolenVehicle: 'Possession of a stolen vehicle',
  carTheft: 'Vehicle theft',
  disorderly: 'Disorderly conduct',
  trafficking: 'Drug trafficking',
  trespass: 'Trespassing',
  burglary: 'Burglary',
  vandalism: 'Vandalism',
  explosives: 'Use of an explosive device',
  obstruction: 'Obstructing police',
};

/** Seriousness of each charge for the threat score. */
const WEIGHT: Record<Crime, number> = {
  pedKilled: 12, policeKilled: 25, vehicularManslaughter: 8, pedHit: 3, assault: 2, assaultPolice: 5,
  bankRobbery: 15, heist: 15, storeRobbery: 6, mugging: 2, carjack: 3, theft: 1, safeCracking: 3,
  vehicleDestroyed: 2, policeVehicleDestroyed: 6, policeRammed: 3, recklessCollision: 0.5, gunfire: 1, brandishing: 0.5,
  evadingPolice: 3, trafficViolation: 0.2, stolenVehicle: 2, trafficking: 10, carTheft: 1.5, disorderly: 0.3,
  trespass: 0.5, burglary: 3, vandalism: 0.3,
  explosives: 3, obstruction: 0.5,
};

export const THREAT_TIERS = [
  { name: 'Clean record', min: 0 },
  { name: 'Petty offender', min: 8 },
  { name: 'Known offender', min: 30 },
  { name: 'Violent offender', min: 80 },
  { name: 'Most wanted', min: 180 },
  { name: 'Public enemy', min: 400 },
];

export function threatScore(r: CrimeRecord): number {
  let s = 0;
  for (const [c, n] of Object.entries(r.known) as [Crime, number][]) s += WEIGHT[c] * n;
  return s;
}

/** 0..5 */
export function threatLevel(r: CrimeRecord): number {
  const s = threatScore(r);
  let t = 0;
  THREAT_TIERS.forEach((tier, i) => {
    if (s >= tier.min) t = i;
  });
  return t;
}

export function addCrime(r: CrimeRecord, c: Crime, known: boolean): void {
  const bucket = known ? r.known : r.unsolved;
  bucket[c] = (bucket[c] ?? 0) + 1;
}

/** A crime first logged as unsolved that later gets reported moves to known. */
export function markKnown(r: CrimeRecord, c: Crime): void {
  if ((r.unsolved[c] ?? 0) > 0) r.unsolved[c] = (r.unsolved[c] ?? 0) - 1;
  r.known[c] = (r.known[c] ?? 0) + 1;
}

/** How the threat level changes police behaviour. */
export interface ThreatEffects {
  /** Multiplier on heat from reported crimes. */
  heatMult: number;
  /** Extra police units at any star level. */
  extraUnits: number;
  /** Officers open fire from this star level. */
  lethalFrom: number;
  /** Extra seconds out of sight needed to lose them. */
  extraCooldown: number;
  /** Patrols recognise you on sight (no disguise) and call it in. */
  recognised: boolean;
}

export function threatEffects(level: number): ThreatEffects {
  return {
    heatMult: 1 + level * 0.07,
    extraUnits: Math.floor(level / 2),
    lethalFrom: level >= 3 ? 1 : 2,
    extraCooldown: level * 2,
    recognised: level >= 4,
  };
}

/** Rows for the record screen, most serious first. */
export function recordRows(r: CrimeRecord): { charge: string; known: number; unsolved: number }[] {
  const crimes = new Set<Crime>([...(Object.keys(r.known) as Crime[]), ...(Object.keys(r.unsolved) as Crime[])]);
  return [...crimes]
    .map((c) => ({ c, charge: CHARGE_NAME[c], known: r.known[c] ?? 0, unsolved: r.unsolved[c] ?? 0 }))
    .filter((row) => row.known + row.unsolved > 0)
    .sort((a, b) => WEIGHT[b.c] - WEIGHT[a.c])
    .map(({ charge, known, unsolved }) => ({ charge, known, unsolved }));
}
