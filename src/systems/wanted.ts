/**
 * Wanted level state machine (0-6 stars).
 *
 *  - Police only learn about a crime when it is REPORTED (see witness.ts):
 *    a cop sees it, CCTV records it, or a civilian witness survives long
 *    enough to phone it in. `commit` here means "the police now know".
 *  - Crimes add heat; stars are derived from heat thresholds and never drop
 *    while a chase is on.
 *  - While police have line of sight, heat keeps creeping up (long chases
 *    escalate) and the escape timer is reset.
 *  - Out of sight, an escape timer runs ("searching" - stars flash in the HUD).
 *    When it reaches cooldownFor(stars) the wanted level clears and the player
 *    is rewarded for evading.
 */
export type Crime =
  | 'gunfire'
  | 'assault'
  | 'carjack'
  | 'pedHit'
  | 'pedKilled'
  | 'vehicleDestroyed'
  | 'recklessCollision'
  | 'assaultPolice'
  | 'policeKilled'
  | 'policeVehicleDestroyed'
  | 'policeRammed'
  | 'storeRobbery'
  | 'bankRobbery'
  | 'mugging'
  | 'theft'
  | 'safeCracking'
  | 'brandishing'
  | 'vehicularManslaughter'
  | 'evadingPolice'
  | 'trafficViolation'
  | 'stolenVehicle'
  | 'trafficking'
  | 'carTheft'
  | 'disorderly';

export const CRIME_HEAT: Record<Crime, number> = {
  gunfire: 8,
  assault: 12,
  carjack: 15,
  pedHit: 14,
  /** A killing: one star, two for a couple of them; a spree climbs from there. */
  pedKilled: 24,
  vehicleDestroyed: 28,
  recklessCollision: 3,
  assaultPolice: 45,
  policeKilled: 90,
  policeVehicleDestroyed: 70,
  policeRammed: 25,
  storeRobbery: 45,
  bankRobbery: 110,
  mugging: 14,
  theft: 11,
  safeCracking: 22,
  /** Someone reported a person with a gun: enough for one star. */
  brandishing: 10,
  /** Hit-and-run death: one star, two if they also saw the hit (see Simulation). */
  vehicularManslaughter: 28,
  /** Ignoring a traffic stop: two stars straight away. */
  evadingPolice: 40,
  /** Speeding / red light / phone at the wheel: a ticket, no stars. */
  trafficViolation: 0,
  /** Spotted in a reported stolen car. */
  stolenVehicle: 15,
  /** Caught with contraband. */
  trafficking: 100,
  /** Breaking into a parked car: one star if someone reports it. */
  carTheft: 12,
  /** Mouthing off to an officer who warned you: an arrest, not a manhunt. */
  disorderly: 10,
};

/** Heat needed for each star: index = stars. */
export const STAR_THRESHOLDS = [0, 10, 40, 100, 200, 350, 550];
export const MAX_STARS = 6;
/** Heat gained per second while police can see you. */
export const SEEN_HEAT_RATE = 1.2;
export const HEAT_CAP = 800;

export function starsForHeat(heat: number): number {
  let s = 0;
  for (let i = 1; i <= MAX_STARS; i++) if (heat >= STAR_THRESHOLDS[i]) s = i;
  return s;
}

/**
 * Base search time: 30 s at one star, +10 s per star. Out of the search area
 * the clock runs at double speed (two stars gone in ~20 s); hiding inside the
 * area while officers comb it, it runs at 0.6x (~65 s); while units are still
 * on their way, 0.35x.
 */
export function cooldownFor(stars: number): number {
  if (stars >= MAX_STARS) return Infinity; // six stars: there's no getting away
  return stars <= 0 ? 0 : 20 + stars * 10;
}


export interface WantedListener {
  onStarsChanged?(stars: number, previous: number): void;
  onEvaded?(stars: number): void;
}

export class WantedSystem {
  heat = 0;
  stars = 0;
  /** Seconds since police last had line of sight. */
  unseenTime = 0;
  seen = false;
  /** Total time with stars > 0 (for scoring). */
  chaseTime = 0;
  /** From the criminal record: known offenders draw more heat and take longer to lose. */
  heatMult = 1;
  extraCooldown = 0;

  constructor(private readonly listener: WantedListener = {}) {}

  get searching(): boolean {
    return this.stars > 0 && !this.seen;
  }

  /** 0..1 progress towards losing the cops. */
  get escapeProgress(): number {
    return this.stars === 0 ? 0 : Math.min(1, this.unseenTime / (cooldownFor(this.stars) + this.extraCooldown));
  }

  commit(crime: Crime): void {
    this.addHeat(CRIME_HEAT[crime] * this.heatMult);
    this.crimeHeat = Math.max(this.crimeHeat, this.heat);
    // Any new crime resets the escape timer - the cops know where you are.
    this.unseenTime = 0;
  }

  private addHeat(amount: number): void {
    this.heat = Math.min(HEAT_CAP, this.heat + amount);
    const next = Math.max(this.stars, starsForHeat(this.heat));
    if (next !== this.stars) {
      const prev = this.stars;
      this.stars = next;
      this.listener.onStarsChanged?.(next, prev);
    }
  }

  /** Force a minimum star level (e.g. a scripted alarm). */
  setMinimum(stars: number): void {
    if (stars > this.stars) this.addHeat(Math.max(0, STAR_THRESHOLDS[Math.min(stars, MAX_STARS)] - this.heat));
    this.crimeHeat = Math.max(this.crimeHeat, this.heat);
  }

  /** Heat from actual crimes (being watched can only add one star on top of this). */
  private crimeHeat = 0;

  /**
   * `searching` = officers are actually out looking in the search area. While
   * they're still on their way the clock doesn't run: you can't "escape" a
   * search that hasn't started.
   */
  update(dt: number, policeHasLineOfSight: boolean, searching = true, outsideArea = false): void {
    if (this.stars === 0) {
      this.seen = false;
      this.unseenTime = 0;
      // Minor heat (below one star) fades away.
      this.heat = Math.max(0, this.heat - dt * 2);
      return;
    }
    this.chaseTime += dt;
    this.seen = policeHasLineOfSight;
    if (policeHasLineOfSight) {
      this.unseenTime = 0;
      // Staying in sight of the police escalates things, but only one star past what you did.
      const cap = STAR_THRESHOLDS[Math.min(MAX_STARS, starsForHeat(this.crimeHeat) + 1)];
      if (this.heat < cap) this.addHeat(Math.min(SEEN_HEAT_RATE * dt, cap - this.heat));
      return;
    }
    this.unseenTime += dt * (outsideArea ? 2 : searching ? 0.6 : 0.35);
    if (this.unseenTime >= cooldownFor(this.stars) + this.extraCooldown) {
      const stars = this.stars;
      this.clear();
      this.listener.onStarsChanged?.(0, stars);
      this.listener.onEvaded?.(stars);
    }
  }

  clear(): void {
    this.heat = 0;
    this.crimeHeat = 0;
    this.stars = 0;
    this.unseenTime = 0;
    this.seen = false;
    this.chaseTime = 0;
  }
}
