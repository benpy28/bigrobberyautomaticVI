/**
 * The fire service and the ambulance (pure rules; serviceRun.ts runs them in the city). Light touch:
 * at most one fire engine and one ambulance out at a time, only near you, never in a chase.
 */

export type ServiceKind = 'fire' | 'medic';

/** Only jobs within this of you get a crew (m). */
export const SERVICE_RANGE = 220;
/** The crew is sent from this far off (m), round a corner out of your sight. */
export const SERVICE_SPAWN_MIN = 55;
export const SERVICE_SPAWN_MAX = 130;
/** Nobody comes while you're this wanted (they'd only clutter a chase). */
export const SERVICE_MAX_STARS = 2;
/** Parks this far (m) from the job; the crew walk the rest. */
export const SERVICE_PARK = 18;
/** Seconds hosing a fire before it's out; seconds a paramedic kneels by someone. */
export const HOSE_TIME = 4;
export const TEND_TIME = 6;
/** The hose reaches this far (m) from a firefighter to the flames. */
export const HOSE_REACH = 6;
/** A fire is worth a call while it's at least this fierce (a wreck burns down over 28 s). */
export const FIRE_CALL_HEAT = 0.4;
/** Gives up if not there after this long (s). */
export const SERVICE_GIVE_UP = 70;
/** Seconds between two call-outs of the same service. */
export const SERVICE_COOLDOWN = 25;
/** A wounded person is worth an ambulance below this share of their health, lying down. */
export const MEDIC_HURT = 0.4;
/** Someone dead is collected only once it's known (reported, or nothing to report) and they've lain this long (s). */
export const MEDIC_BODY_AFTER = 12;
/** A paramedic gets someone wounded back on their feet with this share of their health. */
export const TENDED_HEALTH = 0.6;

/** Is a service free to go out now? */
export function mayDispatch(stars: number, busy: boolean, cooldown: number): boolean {
  return stars < SERVICE_MAX_STARS && !busy && cooldown <= 0;
}

/** Does someone need the ambulance? (`known`: their death has been called in, or was never anybody's crime.) */
export function needsMedic(p: { alive: boolean; health: number; maxHealth?: number; down?: number; deadTime: number; swimming?: boolean }, known: boolean): boolean {
  if (p.swimming) return false;
  if (!p.alive) return known && p.deadTime >= MEDIC_BODY_AFTER;
  return (p.down ?? 0) > 0 && p.health < (p.maxHealth ?? 100) * MEDIC_HURT;
}
