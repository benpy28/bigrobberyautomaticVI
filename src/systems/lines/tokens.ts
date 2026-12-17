/**
 * Detail tokens for voice lines (pure; tests/witnessLines.test.ts). On top of {name} {other} {district}
 * {street} (pick.ts), a line may name what actually happened:
 *
 *   {car}     the vehicle's spoken name, e.g. "Movemaster" (specs.ts label, trailing model number dropped)
 *   {colour}  its paint, e.g. "silver"
 *   {plate}   the first characters of its plate, spoken: "7-K-Q"
 *   {heading} where you were going: "north", "towards the water", "towards downtown"
 *   {weapon}  the gun you hold (or used): "rifle", "shotgun"
 *   {count}   how many died there, as a word: "three"
 *   {victim}  the first name of someone you killed in front of them
 *   {shirt}   what you wear, e.g. "pink bomber jacket"
 *   {place}   where it happened: "the corner store", "the bank", else a street name
 *   {he} {him} {his}  the victim's pronouns (with {victim})
 *
 * A line that uses one of these is only picked when the talk runner can fill it (`availMask` vs the
 * line's `tokenMask`): a line about the car is never said by someone who saw no car.
 */

export interface LineTokens {
  car?: string;
  colour?: string;
  plate?: string;
  heading?: string;
  weapon?: string;
  count?: string;
  victim?: string;
  shirt?: string;
  place?: string;
  /** The victim's pronouns ("he" / "she", "him" / "her", "his" / "her"). */
  he?: string;
  him?: string;
  his?: string;
}

export const TOKEN_BITS = { car: 1, colour: 2, plate: 4, heading: 8, weapon: 16, count: 32, victim: 64, shirt: 128, place: 256, he: 512, him: 1024, his: 2048 } as const;
export type DetailToken = keyof typeof TOKEN_BITS;
export const DETAIL_TOKENS = Object.keys(TOKEN_BITS) as DetailToken[];

/** The detail tokens a line needs (a bit per token). */
export function tokenMask(text: string): number {
  if (text.indexOf('{') < 0) return 0;
  let m = 0;
  for (const k of DETAIL_TOKENS) if (text.indexOf(`{${k}}`) >= 0) m |= TOKEN_BITS[k];
  return m;
}

/** The detail tokens these values can fill. */
export function availMask(tok: LineTokens | undefined): number {
  if (!tok) return 0;
  let m = 0;
  for (const k of DETAIL_TOKENS) if (tok[k]) m |= TOKEN_BITS[k];
  return m;
}

/** Fill the detail tokens (call only for lines whose mask is available). */
export function fillDetail(text: string, tok: LineTokens | undefined): string {
  if (!tok || text.indexOf('{') < 0) return text;
  let t = text;
  for (const k of DETAIL_TOKENS) {
    const v = tok[k];
    if (v !== undefined && t.indexOf(`{${k}}`) >= 0) t = t.split(`{${k}}`).join(v);
  }
  // "a orange", "a hi-vis": the article fits the word after it; "white Hauler." at a sentence start: "White".
  return t.replace(/\b([Aa]) ([aeiouAEIOU])/g, '$1n $2').replace(/(^|[.!?]\s+)([a-z])/g, (_m, a: string, b: string) => a + b.toUpperCase());
}

/** Clear every field (reused object: no allocation). */
export function clearTokens(tok: LineTokens): void {
  tok.car = tok.colour = tok.plate = tok.heading = tok.weapon = tok.count = tok.victim = tok.shirt = tok.place = tok.he = tok.him = tok.his = undefined;
}

// ------------------------------------------------------------------ helpers

const carNames = new Map<string, string>();
/** "Movemaster 16" -> "Movemaster", "Bel Rosa 58" -> "Bel Rosa", "Zippa GTi" stays. */
export function carName(label: string): string {
  let n = carNames.get(label);
  if (n === undefined) {
    n = label.replace(/\s+[0-9.]+$/, '').trim();
    carNames.set(label, n);
  }
  return n;
}

/** A paint colour as people say it. */
export function colourName(hex: number): string {
  const r = ((hex >> 16) & 255) / 255;
  const g = ((hex >> 8) & 255) / 255;
  const b = (hex & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d < 0.12) return l > 0.85 ? 'white' : l > 0.55 ? 'silver' : l > 0.22 ? 'grey' : 'black';
  const s = d / (1 - Math.abs(2 * l - 1) || 1);
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  if (l > 0.85 && s < 0.9) return h > 20 && h < 70 ? 'cream' : h > 280 || h < 20 ? 'pink' : 'pale blue';
  if (l < 0.2) return 'black';
  if (s < 0.25) return l > 0.6 ? 'silver' : 'grey';
  if (h < 12 || h >= 345) return l > 0.7 ? 'pink' : l < 0.35 ? 'maroon' : 'red';
  if (h < 40) return l < 0.4 ? 'brown' : 'orange';
  if (h < 68) return l < 0.4 ? 'brown' : 'yellow';
  if (h < 160) return l < 0.3 ? 'dark green' : 'green';
  if (h < 195) return 'teal';
  if (h < 255) return l < 0.3 ? 'navy' : 'blue';
  if (h < 290) return 'purple';
  return 'pink';
}

/** The first three plate characters, spelled out: "7-K-Q" (stable per vehicle). */
export function plateOf(vehicleId: number): string {
  let h = Math.imul(vehicleId ^ 0x5bd1e995, 0x27d4eb2d);
  h ^= h >>> 15;
  const L = 'ABCDEFGHJKLMNPRSTUVWXYZ';
  const a = (h >>> 0) % 9 + 1;
  const b = L[((h >>> 8) >>> 0) % L.length];
  const c = L[((h >>> 16) >>> 0) % L.length];
  return `${a}-${b}-${c}`;
}

const HEADINGS = ['north', 'east', 'south', 'west'] as const;
/**
 * Where someone moving at (vx, vz) from (x, z) is going, as people say it. +Z is north, +X east (the
 * coast is east). `coastX`: the coastline's x there. Undefined when barely moving.
 */
export function headingPhrase(x: number, z: number, vx: number, vz: number, coastX: number): string | undefined {
  const sp = Math.hypot(vx, vz);
  if (sp < 1.2) return undefined;
  const ux = vx / sp;
  const uz = vz / sp;
  const r = Math.hypot(x, z);
  if (ux > 0.7 && coastX - x < 450) return 'towards the water';
  if (r > 380 && (-x * ux - z * uz) / r > 0.8) return 'towards downtown';
  if (r < 260 && (x * ux + z * uz) / (r || 1) > 0.8 && r > 40) return 'out of downtown';
  const a = Math.atan2(ux, uz); // 0 = north (+Z), pi/2 = east (+X)
  const i = ((Math.round(a / (Math.PI / 2)) % 4) + 4) % 4;
  return HEADINGS[i];
}

const WEAPON_WORDS: Record<string, string> = {
  bat: 'bat', knife: 'knife', pistol: 'pistol', revolver: 'revolver', smg: 'machine pistol', shotgun: 'shotgun', autoshotgun: 'shotgun',
  rifle: 'rifle', lmg: 'machine gun', sniper: 'sniper rifle', launcher: 'rocket launcher', minigun: 'minigun',
};
/** A weapon id as people say it (fists: undefined). */
export function weaponWord(id: string): string | undefined {
  return WEAPON_WORDS[id];
}

const SHIRTS: Record<string, string> = {
  signature: 'pink bomber jacket', charcoal: 'grey suit', workwear: 'hi-vis vest', denim: 'denim jacket', tracksuit: 'green tracksuit',
  linen: 'white linen suit', leather: 'black leather jacket', camel: 'camel coat',
};
/** What the player wears (outfits.ts id), as a witness describes it. */
export function shirtOf(outfit: string): string {
  return SHIRTS[outfit] ?? 'pink bomber jacket';
}

const COUNTS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
/** 3 -> "three"; over twelve: "a dozen". */
export function countWord(n: number): string {
  return n <= 12 ? COUNTS[Math.max(0, n)] : 'a dozen';
}

const PLACES: Record<string, string> = {
  store: 'the corner store', bank: 'the bank', gunstore: 'the gun shop', dealership: 'the car lot', hospital: 'the hospital',
  police: 'the police station', diner: 'the diner', club: 'the club', office: 'the office block', apartment: 'the flats',
  warehouse: 'the warehouse', boutique: 'the clothes shop', tackle: 'the bait shop', pawn: 'the pawn shop', fishmarket: 'the fish market',
};
/** A building's interior kind as a place people name ("the diner"); undefined for unknown kinds. */
export function placeOf(interior: string | undefined): string | undefined {
  return interior ? PLACES[interior] : undefined;
}
