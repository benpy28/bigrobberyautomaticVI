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
  /** A planned job (heists.ts): stars as the bank. */
  | 'heist'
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
  | 'disorderly'
  | 'trespass'
  | 'burglary'
  | 'vandalism'
  /** A grenade, sticky bomb, firebomb or flashbang (throwables.ts): seen or heard going off. */
  | 'explosives'
  /** Smoke thrown in front of the police, seen (throwables.ts). */
  | 'obstruction';

export const CRIME_HEAT: Record<Crime, number> = {
  gunfire: 6,
  assault: 10,
  carjack: 14,
  pedHit: 12,
  /** A killing is one star, two killings two. A spree climbs from there. */
  pedKilled: 20,
  vehicleDestroyed: 18,
  recklessCollision: 3,
  assaultPolice: 16,
  policeKilled: 40,
  policeVehicleDestroyed: 40,
  policeRammed: 15,
  storeRobbery: 42,
  bankRobbery: 70,
  heist: 70,
  mugging: 12,
  theft: 10,
  safeCracking: 18,
  /** Someone reported a person with a gun: enough for one star. */
  brandishing: 10,
  /** Hit-and-run death: one star. */
  vehicularManslaughter: 20,
  /** Ignoring a traffic stop: two stars straight away. */
  evadingPolice: 40,
  /** Speeding / red light / phone at the wheel: a ticket, no stars. */
  trafficViolation: 0,
  /** Spotted in a reported stolen car. */
  stolenVehicle: 15,
  /** Caught with contraband: two stars. */
  trafficking: 45,
  /** Breaking into a parked car: one star if someone reports it. */
  carTheft: 12,
  /** Mouthing off to an officer who warned you: an arrest, not a manhunt. */
  disorderly: 10,
  /** In someone's home (or an office / warehouse with a gun out) and reported: one star. */
  trespass: 10,
  /** Cracking the safe in someone else's home. */
  burglary: 18,
  /** Shooting out a CCTV camera, smashing a parked car's windows: not a star on its own. */
  vandalism: 5,
  /** A thrown explosive or firebomb going off: more than a shot, still a chase crime (its victims count on their own). */
  explosives: 12,
  /** Smoke laid in front of officers. */
  obstruction: 6,
};

/** Heat needed for each star: index = stars. */
/** 5 and 6 stars are a long way past 4: a real rampage (a dozen dead officers / wrecked police cars). */
export const STAR_THRESHOLDS = [0, 10, 40, 100, 200, 650, 1200];
export const MAX_STARS = 6;
/**
 * How it escalates (the design):
 *  - one or two killings: 1-2 stars; robbing a store: 2; the bank: just under 3 (BANK_JOB_HEAT)
 *  - keep a chase going and it climbs, faster the longer it runs (`pursuitHeatRate`):
 *    from 1 star, 2 after ~35 s of live pursuit, 3 after ~80 s, 4 after ~2.5 minutes.
 *    A chase on its own never goes past 4.
 *  - 5 and 6 stars only come from tearing up the city: killing officers, wrecking
 *    police cars, a long run of killings.
 *  - stars rise at most one level every STAR_RAISE_GAP seconds once you're at 2+,
 *    so a burst of crimes builds over time instead of jumping straight to 6.
 */
export const STAR_RAISE_GAP = 12;
/** Most stars a chase alone can reach. */
export const CHASE_STAR_CAP = 4;
/** Going up to 5 or 6 stars takes longer: the state has to call in the Guard. */
export const HIGH_STAR_RAISE_GAP = 30;
/**
 * Crimes that are part of any car chase (bumping police cars, clipping traffic,
 * a stolen car, the odd shot): they add heat but can never take you past
 * CHASE_STAR_CAP. Only killing officers, wrecking police cars, a spree of
 * killings, robberies and the like reach 5-6.
 */
export const CHASE_CRIMES: ReadonlySet<Crime> = new Set<Crime>([
  'policeRammed', 'recklessCollision', 'evadingPolice', 'stolenVehicle', 'pedHit', 'carTheft', 'carjack',
  'brandishing', 'gunfire', 'trafficViolation', 'theft', 'mugging', 'assault', 'disorderly', 'trespass', 'vandalism',
  'explosives', 'obstruction',
]);

/**
 * A rampage in a stolen tank (the army's armour loose in the streets) is not a car chase: what it
 * destroys counts RAMPAGE_HEAT_MULT times over and is never held under the chase cap, so a visible
 * rampage climbs from the four stars the theft gives to five in about a minute (~10 wrecked cars or
 * dead), and to six if it keeps going. Gunfire, ramming and the like stay chase crimes: only the
 * destruction itself escalates (tests/tankrampage.test.ts measures it).
 */
export const RAMPAGE_CRIMES: ReadonlySet<Crime> = new Set<Crime>([
  'vehicleDestroyed', 'policeVehicleDestroyed', 'pedKilled', 'policeKilled', 'vehicularManslaughter',
]);
export const RAMPAGE_HEAT_MULT = 2.5;

/** A reported bank robbery takes the heat to here at once: a hair under three stars (~2.9). */
export const BANK_JOB_HEAT = STAR_THRESHOLDS[3] - 1;

/** Heat gained per second while police can see you, at the start of a pursuit. */
export const SEEN_HEAT_RATE = 0.7;
/** The rate grows by this much per second of live pursuit... */
export const PURSUIT_HEAT_RAMP = 0.012;
/** ...up to this (reached after ~75 s of pursuit). */
export const PURSUIT_HEAT_MAX = 1.6;
/** Pursuit time winds down at this rate while police have lost you (a brief break doesn't reset it). */
export const PURSUIT_COOL_RATE = 0.5;

/** Heat per second while police have a live fix, `pursuit` seconds into the chase. */
export function pursuitHeatRate(pursuit: number): number {
  return Math.min(PURSUIT_HEAT_MAX, SEEN_HEAT_RATE + PURSUIT_HEAT_RAMP * pursuit);
}
export const HEAT_CAP = 1500;
/** From this many stars the whole city is looking: no search area to slip out of. */
export const CITYWIDE_STARS = 5;

export function starsForHeat(heat: number): number {
  let s = 0;
  for (let i = 1; i <= MAX_STARS; i++) if (heat >= STAR_THRESHOLDS[i]) s = i;
  return s;
}

/**
 * Base search time: 30 s at one star, +10 s per star. Out of the search area
 * the clock runs 1.3x as fast (two stars gone in ~30 s; from 3 stars 0.8x); hiding inside the
 * area while officers comb it, it runs at 0.6x (~65 s); while units are still
 * on their way, 0.35x.
 */
/** How much faster the escape clock runs once you're out of the search area. */
export const OUTSIDE_AREA_RATE = 1.3;
/**
 * From 3 stars getting out of the area isn't a free pass: the search follows a fast car (search.ts
 * FAST_AREA_*), roadblocks and the helicopter are out, and the clock runs at this out of the area.
 */
export const OUTSIDE_AREA_HIGH_STARS = 3;
export const OUTSIDE_AREA_RATE_HIGH = 0.8;
/** Hiding in a building inside the raid ring while police go door to door: the clock barely runs. */
export const HOLED_UP_RATE = 0.2;

export function cooldownFor(stars: number): number {
  if (stars >= MAX_STARS) return Infinity; // six stars: there's no getting away
  if (stars >= CITYWIDE_STARS) return 110; // ~3 minutes lying low with every unit out looking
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
  /** Seconds of live pursuit (winds down while unseen): long chases heat up faster. */
  pursuitTime = 0;

  constructor(private readonly listener: WantedListener = {}) {}

  get searching(): boolean {
    return this.stars > 0 && !this.seen;
  }

  /** 0..1 progress towards losing the cops. */
  get escapeProgress(): number {
    return this.stars === 0 ? 0 : Math.min(1, this.unseenTime / (cooldownFor(this.stars) + this.extraCooldown));
  }

  /** `rampage`: done from the wheel of a stolen tank (RAMPAGE_CRIMES count RAMPAGE_HEAT_MULT times over). */
  commit(crime: Crime, rampage = false): void {
    let amount = CRIME_HEAT[crime] * this.heatMult;
    if (rampage && RAMPAGE_CRIMES.has(crime)) amount *= RAMPAGE_HEAT_MULT;
    // A bank job puts you just short of three stars at once, whatever your record (BANK_JOB_HEAT):
    // two stars now, the third as soon as anything else comes in or they get eyes on you.
    if ((crime === 'bankRobbery' || crime === 'heist') && this.heat < BANK_JOB_HEAT) amount = BANK_JOB_HEAT - this.heat;
    if (CHASE_CRIMES.has(crime)) amount = Math.min(amount, Math.max(0, STAR_THRESHOLDS[CHASE_STAR_CAP + 1] - 1 - this.heat));
    this.addHeat(amount);
    this.crimeHeat = Math.max(this.crimeHeat, this.heat);
    // Any new crime resets the escape timer - the cops know where you are.
    this.unseenTime = 0;
  }

  /** Seconds before the stars may rise another level. */
  private raiseCd = 0;

  private addHeat(amount: number): void {
    this.heat = Math.min(HEAT_CAP, this.heat + amount);
    if (starsForHeat(this.heat) > this.stars && this.raiseCd === 0) this.raise();
  }

  /**
   * Raise the stars towards the heat. From nothing, a single crime can put you
   * straight at its level (at most 3); after that, one level
   * at a time with a gap in between.
   */
  private raise(): void {
    const target = starsForHeat(this.heat);
    if (target <= this.stars) return;
    const prev = this.stars;
    this.stars = prev === 0 ? Math.min(target, 3) : prev + 1;
    if (this.stars >= 2) this.raiseCd = this.stars >= CHASE_STAR_CAP ? HIGH_STAR_RAISE_GAP : STAR_RAISE_GAP;
    this.listener.onStarsChanged?.(this.stars, prev);
  }

  /** Force a minimum star level (e.g. a scripted alarm). */
  setMinimum(stars: number): void {
    if (stars > this.stars) {
      // Scripted: straight to that level, no build-up.
      this.heat = Math.max(this.heat, STAR_THRESHOLDS[Math.min(stars, MAX_STARS)]);
      const prev = this.stars;
      this.stars = Math.min(stars, MAX_STARS);
      this.listener.onStarsChanged?.(this.stars, prev);
    }
    this.crimeHeat = Math.max(this.crimeHeat, this.heat);
  }

  /** Heat from actual crimes (being watched can only add one star on top of this). */
  private crimeHeat = 0;

  /**
   * `searching` = officers are actually out looking in the search area. While
   * they're still on their way the clock doesn't run: you can't "escape" a
   * search that hasn't started. `holedUp` = sitting tight in a building the police are working their
   * way through (raids, 3+ stars): the heat doesn't die down while they go door to door.
   */
  update(dt: number, policeHasLineOfSight: boolean, searching = true, outsideArea = false, holedUp = false): void {
    if (this.stars === 0) {
      this.seen = false;
      this.unseenTime = 0;
      this.pursuitTime = 0;
      // Minor heat (below one star) fades away.
      this.heat = Math.max(0, this.heat - dt * 2);
      return;
    }
    this.chaseTime += dt;
    this.seen = policeHasLineOfSight;
    this.raiseCd = Math.max(0, this.raiseCd - dt);
    // Crimes that came in faster than the stars may rise catch up now.
    if (this.raiseCd === 0 && starsForHeat(this.heat) > this.stars) this.raise();
    if (policeHasLineOfSight) {
      this.unseenTime = 0;
      // A chase escalates on its own, faster the longer it runs; never past 4 on its own.
      const rate = pursuitHeatRate(this.pursuitTime);
      this.pursuitTime += dt;
      const cap = STAR_THRESHOLDS[CHASE_STAR_CAP + 1] - 1;
      if (this.heat < cap) this.addHeat(Math.min(rate * dt, cap - this.heat));
      return;
    }
    this.pursuitTime = Math.max(0, this.pursuitTime - dt * PURSUIT_COOL_RATE);
    this.unseenTime += dt * (outsideArea ? (this.stars >= OUTSIDE_AREA_HIGH_STARS ? OUTSIDE_AREA_RATE_HIGH : OUTSIDE_AREA_RATE) : holedUp ? HOLED_UP_RATE : searching ? 0.6 : 0.35);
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
    this.raiseCd = 0;
    this.stars = 0;
    this.unseenTime = 0;
    this.seen = false;
    this.chaseTime = 0;
    this.pursuitTime = 0;
  }
}
