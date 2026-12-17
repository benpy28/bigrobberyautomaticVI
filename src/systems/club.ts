/**
 * The Bare Minimum's rules (pure; tests/stripClub.test.ts): prices, how busy it is by the hour, the
 * dancers' stage names and looks, the stage rota, how a drink or three makes you tipsy, and when a dancer
 * you keep coming back to becomes a contact. The people themselves run in game/clubRun.ts.
 *
 * Non-graphic by design: clubwear (sequinned two-pieces, crop tops and shorts), dancing, deadpan lines.
 */

/** Cover at the rope at night (CLUB_BUSY_FROM .. CLUB_BUSY_TO); free by day. */
export const COVER_CHARGE = 20;
/** A drink at the bar. */
export const DRINK_PRICE = 8;
/** Tips on stage: the first to a dancer this set, the second, then every one after. */
export const TIPS = [10, 20, 50] as const;
/** A private dance on the VIP sofa: the price by dancer (her own rate), and how long it lasts (s). */
export const PRIVATE_PRICES = [100, 150, 200] as const;
export const PRIVATE_TIME = 35;
/** Seconds one dancer stays on a pole before the next one takes over. */
export const STAGE_SET = 50;
/** Busy hours: 21:00 to 04:00. Open all day like everything else, just quieter. */
export const CLUB_BUSY_FROM = 21;
export const CLUB_BUSY_TO = 4;
/** Tipsy: each drink adds this (0..1), and it wears off at TIPSY_FADE a second. */
export const TIPSY_PER_DRINK = 0.3;
export const TIPSY_FADE = 1 / 150;
/** Thrown out: how long (sim s) the bouncer won't let you back in. */
export const BAN_TIME = 300;
/** Tips and private dances to one dancer before she gives you her number. */
export const REGULAR_AT = 4;
/** A regular's tip-off comes this often (sim s), the first one this long after she gives you her number. */
export const TIP_OFF_GAP = 900;
export const TIP_OFF_FIRST = 240;

/** Is it the busy part of the night? */
export function clubBusy(hour: number): boolean {
  const h = ((hour % 24) + 24) % 24;
  return h >= CLUB_BUSY_FROM || h < CLUB_BUSY_TO;
}

/** How many dancers are working, poles in use and customers in at this hour. */
export function clubStaffing(hour: number): { dancers: number; poles: number; patrons: number } {
  return clubBusy(hour) ? { dancers: 4, poles: 2, patrons: 7 } : { dancers: 2, poles: 1, patrons: 2 };
}

/** The cover at this hour (0 by day). */
export function coverCharge(hour: number): number {
  return clubBusy(hour) ? COVER_CHARGE : 0;
}

/** The tip you hand a dancer: by how many you've already given her this set. */
export function tipAmount(given: number): number {
  return TIPS[Math.min(TIPS.length - 1, Math.max(0, given))];
}

export interface Dancer {
  /** Stage name (all original). */
  name: string;
  /** Top and bottoms (clubwear colours: sequins, satin, metallics). */
  top: number;
  bottom: number;
  /** Her private-dance rate. */
  price: number;
}

/** The roster: six stage names and looks; a city works with the first CLUB dancers its hours need. */
const NAMES = ['Velvet', 'Juniper', 'Sapphire', 'Clementine', 'Rook', 'Marigold', 'Opal', 'Saffron'];
const TOPS = [0xc8c8d4, 0xd4af37, 0xe0218a, 0x111114, 0x6a0dad, 0x00a6a6, 0xb31b1b, 0xf2f2f2];
const BOTTOMS = [0x111114, 0x2a2a30, 0x6a0dad, 0xc8c8d4, 0x111114, 0x1c1c22, 0x111114, 0xd4af37];

function hash(n: number): number {
  let h = Math.imul(n ^ 0x2c1b3c6d, 0x9e3779b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return h >>> 0;
}

/** The city's dancers (seeded by the city, no Rng draw): four, distinct names. */
export function clubRoster(seed: number): Dancer[] {
  const start = hash(seed) % NAMES.length;
  const out: Dancer[] = [];
  for (let k = 0; k < 4; k++) {
    const i = (start + k * 3) % NAMES.length;
    const h = hash(seed * 31 + k);
    out.push({ name: NAMES[i], top: TOPS[(i + h) % TOPS.length], bottom: BOTTOMS[(i + (h >>> 8)) % BOTTOMS.length], price: PRIVATE_PRICES[(h >>> 16) % PRIVATE_PRICES.length] });
  }
  // (two dancers never wear the same top)
  for (let k = 1; k < out.length; k++) {
    while (out.slice(0, k).some((d) => d.top === out[k].top)) out[k].top = TOPS[(TOPS.indexOf(out[k].top) + 1) % TOPS.length];
  }
  return out;
}

/**
 * The stage rota: which dancer is on pole `pole` at sim time `t` (-1: nobody). Sets of STAGE_SET s; with
 * one pole in use the working dancers take turns on it, with two each pole has its own pair.
 */
export function onPole(t: number, pole: number, dancers: number, poles: number): number {
  if (pole >= poles || dancers <= 0) return -1;
  const set = Math.floor(Math.max(0, t) / STAGE_SET);
  if (poles === 1) return set % dancers;
  // two poles: dancers 0,2 share pole 0 and 1,3 pole 1, a set apart (so the stage never empties at once)
  const pair = Math.max(1, Math.floor(dancers / 2));
  return pole + 2 * ((set + pole) % pair);
}

/** Tipsy after a drink (0..1). */
export function drink(tipsy: number): number {
  return Math.min(1, tipsy + TIPSY_PER_DRINK);
}

/** Tipsy wearing off. */
export function soberUp(tipsy: number, dt: number): number {
  return Math.max(0, tipsy - TIPSY_FADE * dt);
}

/**
 * The tipsy sway the renderer puts on the camera (and so on the crosshair): small, slow, two sines so it
 * never settles into a rhythm. Radians of yaw / pitch / roll at time t. Nothing below a couple of drinks.
 */
export function tipsySway(tipsy: number, t: number): { yaw: number; pitch: number; roll: number } {
  const k = Math.max(0, tipsy - TIPSY_PER_DRINK) / (1 - TIPSY_PER_DRINK);
  if (k <= 0) return { yaw: 0, pitch: 0, roll: 0 };
  return {
    yaw: k * 0.018 * (Math.sin(t * 0.9) + 0.5 * Math.sin(t * 2.3 + 1)),
    pitch: k * 0.01 * Math.sin(t * 1.3 + 2),
    roll: k * 0.025 * Math.sin(t * 0.7),
  };
}

/** A regular: enough tips and dances for one dancer, and she gives you her number. */
export function becomesRegular(n: number): boolean {
  return n >= REGULAR_AT;
}
