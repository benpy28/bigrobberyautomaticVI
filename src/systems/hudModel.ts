/**
 * What the HUD says (pure: no DOM), so the rules are testable (tests/hudModel.test.ts): the wanted status
 * word, the kind (colour + icon) of a notice, the notice queue, the weapon line and its key strip, the
 * health / armour readout and the progress of a hold in the action prompt. Where things go is hudLayout.ts.
 */

// ------------------------------------------------------------------ wanted status

export type WantedTone = 'none' | 'pursuit' | 'search' | 'coming' | 'manhunt';

export interface WantedStatus {
  /** One short word for the right column ('' with no stars). */
  word: string;
  /** What to do about it (desktop shows it under the word; touch has no room). */
  hint: string;
  tone: WantedTone;
  /** Show the escape bar (stars, not seen, not at 6). */
  escapeBar: boolean;
}

export function wantedStatus(stars: number, liveFix: boolean, searchingArea: boolean): WantedStatus {
  if (stars <= 0) return { word: '', hint: '', tone: 'none', escapeBar: false };
  if (stars >= 6) return { word: 'MANHUNT', hint: liveFix ? 'no escape' : 'they will not stop looking', tone: 'manhunt', escapeBar: false };
  if (liveFix) return { word: 'PURSUIT', hint: 'break their line of sight', tone: 'pursuit', escapeBar: false };
  if (searchingArea) return { word: 'SEARCHING', hint: 'stay out of sight', tone: 'search', escapeBar: true };
  return { word: 'POLICE COMING', hint: 'get away from here', tone: 'coming', escapeBar: true };
}

// ------------------------------------------------------------------ notices

export type NoticeKind = 'info' | 'money' | 'police' | 'error' | 'radio' | 'place';

/**
 * The kind of a plain-text notice, read from its words (the sim's `notify` events carry only text):
 * trouble first (can't / too heavy / closed...), then the police, then money, else info.
 */
export function noticeKind(text: string): NoticeKind {
  const t = text.replace(/<[^>]*>/g, '').toLowerCase();
  if (/\b(can't|cannot|can not|not enough|too heavy|no room|closed|refuse[sd]?|failed|lost|nothing to|need \$|isn't|won't|out of)\b/.test(t) && !/lost the cops/.test(t)) return 'error';
  if (/\b(cops?|police|wanted|officers?|stars?|arrest(ed)?|busted|swat|roadblock|helicopter|manhunt)\b|★/.test(t)) return 'police';
  if (/\$\s?\d|\b(paid|bought|sold|cash|bank(ed)?|deposit(ed)?|withdr[ae]w)\b/.test(t)) return 'money';
  return 'info';
}

export interface NoticeItem {
  id: number;
  kind: NoticeKind;
  html: string;
  /** Time it appeared (s). */
  t: number;
}

/**
 * Add a notice to the queue (newest last) and keep at most `max`; the same text twice in a row
 * restarts the older one instead of stacking a copy. Returns the new queue (the input is not changed).
 */
export function pushNotice(list: readonly NoticeItem[], item: NoticeItem, max: number): NoticeItem[] {
  const out = list.filter((n) => n.html !== item.html);
  out.push(item);
  while (out.length > max) out.shift();
  return out;
}

/** Notices still showing at time `now` (life seconds each). */
export function liveNotices(list: readonly NoticeItem[], now: number, life: number): NoticeItem[] {
  return list.filter((n) => now - n.t < life);
}

// ------------------------------------------------------------------ weapon

export interface WeaponLineInput {
  label: string;
  melee: boolean;
  /** Magazine size (0: no magazine). */
  cap: number;
  /** Rounds in the magazine. */
  mag: number;
  reloading: boolean;
  /** Key (0..8) the drawn weapon is on, -1 for fists / none. */
  key: number;
  /** A readied throwable's line ("Frag Grenade x2"), which replaces the weapon. */
  throwLabel?: string | null;
}

export interface WeaponLine {
  name: string;
  /** "15 / 30" style text ('' for melee / throwables). */
  ammo: string;
  /** Key cap to show ('' for fists). */
  key: string;
}

export function weaponLine(i: WeaponLineInput): WeaponLine {
  if (i.throwLabel) return { name: i.throwLabel, ammo: '', key: i.key >= 0 ? String(i.key + 1) : '' };
  const name = i.label === 'Unarmed' || (i.melee && i.key < 0) ? 'Unarmed' : i.label;
  const ammo = i.cap > 0 ? (i.reloading ? 'reloading' : `${i.mag} / ${i.cap}`) : '';
  return { name, ammo, key: i.key >= 0 ? String(i.key + 1) : '' };
}

export interface KeySlot {
  key: string;
  kind: 'gun' | 'item';
  drawn: boolean;
}

/**
 * The key strip under the weapon: one cap per key holding a gun or an item. Hidden (empty) when it would
 * say nothing the weapon line doesn't (nothing on a key, or only the drawn gun, whose key the line shows).
 */
export function weaponStrip(slots: readonly number[], keyItems: readonly (string | null | undefined)[], drawn: number): KeySlot[] {
  const out: KeySlot[] = [];
  for (let k = 0; k < slots.length; k++) {
    if (slots[k] >= 0) out.push({ key: String(k + 1), kind: 'gun', drawn: slots[k] === drawn });
    else if (keyItems[k]) out.push({ key: String(k + 1), kind: 'item', drawn: false });
  }
  return out.length >= 2 || (out.length === 1 && !out[0].drawn) ? out : [];
}

/** The key (0..8) the drawn weapon sits on, -1 if none (fists). */
export function drawnKey(slots: readonly number[], weapon: number): number {
  return weapon <= 0 ? -1 : slots.indexOf(weapon);
}

// ------------------------------------------------------------------ health / armour

export interface Vitals {
  hp: number;
  hpPct: number;
  low: boolean;
  /** null when there is no armour on (the row hides). */
  armor: { value: number; pct: number } | null;
}

export function vitals(health: number, maxHealth: number, armor: number, maxArmor: number): Vitals {
  const hp = Math.max(0, Math.ceil(health));
  const a = Math.max(0, Math.ceil(armor));
  return {
    hp,
    hpPct: Math.max(0, Math.min(100, (health / maxHealth) * 100)),
    low: health < 30,
    armor: a > 0 ? { value: a, pct: Math.max(0, Math.min(100, (armor / maxArmor) * 100)) } : null,
  };
}

// ------------------------------------------------------------------ prompt

/** A hold in progress in the prompt text ("Robbing… 40%"): 0..1, or null when there is none. */
export function promptProgress(html: string): number | null {
  const m = /(\d{1,3})%/.exec(html.replace(/<[^>]*>/g, ''));
  if (!m) return null;
  return Math.max(0, Math.min(1, Number(m[1]) / 100));
}
