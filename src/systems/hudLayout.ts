/**
 * Where every piece of the in-play HUD goes (pure: no DOM). One rectangle ("zone") per piece, worked out
 * from the screen size, touch or not, the safe-area insets, the minimap scale and two states that move
 * things (at the wheel; a shop / locker menu open on the left). hud.ts writes these rectangles onto its
 * elements, so the rules tested here are the ones on screen (tests/hudLayout.test.ts: no two zones meet,
 * none meets a touch button, the notch or the home bar, at 1600x900, 1280x720, 852x393 and 734x343).
 *
 * Desktop: right column = you vs the police (cash, hot cash, stars, wanted status, detection); notices on
 * the left (on the right under the status while a shop menu covers the left); objective and district
 * name top centre; cash pop-ups under them; subtitle above the action prompt at the bottom centre;
 * minimap + health / armour + status icons bottom-left; weapon or speedometer bottom-right.
 * Touch (landscape phone): minimap column top-left beside the system buttons; status top-right in two or
 * three short rows (shorter at the wheel: the Exit button column comes up the right edge); objective and
 * notices right of the system buttons; subtitle and prompt between the thumbs; speedometer bottom centre.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type ZoneId =
  | 'map' | 'vitals' | 'status' | 'notices' | 'objective' | 'district' | 'popups' | 'crosshair'
  | 'speech' | 'prompt' | 'gear' | 'menu';

export interface Zone {
  rect: Rect;
  /** Most items shown at once (notices, pop-ups, lines of text...). */
  max: number;
  /** How the content sits in the rectangle. */
  align: 'left' | 'center' | 'right';
}

export interface Insets {
  t: number;
  r: number;
  b: number;
  l: number;
}

export interface HudLayoutInput {
  w: number;
  h: number;
  touch: boolean;
  /** At the wheel (the speedometer shows; on touch the right thumb gets the pedals). */
  driving: boolean;
  /** A shop / gun locker menu is open (a card on the left, still part of the HUD until it becomes a screen). */
  menu: boolean;
  /** Settings > HUD > Minimap size (0.7..1.4). */
  mm?: number;
  safe?: Insets;
}

export type HudLayout = Partial<Record<ZoneId, Zone>>;

/** Most notices on screen at once (older ones go). */
export const MAX_NOTICES = { desktop: 3, touch: 2 } as const;
/** Seconds a notice stays (then fades over NOTICE_FADE). */
export const NOTICE_LIFE = 4;
export const NOTICE_FADE = 0.5;
/** Height of one notice of up to two lines (px), and the gap between notices. */
export const NOTICE_H = { desktop: 46, touch: 40 } as const;
export const NOTICE_GAP = 6;

const NO_INSETS: Insets = { t: 0, r: 0, b: 0, l: 0 };

const rect = (x: number, y: number, w: number, h: number): Rect => ({ x: Math.round(x), y: Math.round(y), w: Math.round(Math.max(0, w)), h: Math.round(Math.max(0, h)) });
const centred = (cx: number, y: number, w: number, h: number): Rect => rect(cx - w / 2, y, w, h);
const bottom = (r: Rect) => r.y + r.h;
const right = (r: Rect) => r.x + r.w;

export function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

// ------------------------------------------------------------------ touch controls (mirrors touch.css)

/** A touch control as touch.css places it: offsets from the right / bottom edge (inside the insets). */
export interface TouchSpot {
  sel: string;
  right: number;
  bottom: number;
  w: number;
  h: number;
  mode: 'foot' | 'drive';
}

/** The right-thumb buttons (touch.css; tests/hudLayout.test.ts reads the stylesheet to keep these in step). */
export const TOUCH_SPOTS: readonly TouchSpot[] = [
  { sel: '.b-fire', right: 22, bottom: 30, w: 86, h: 86, mode: 'foot' },
  { sel: '.b-jump', right: 124, bottom: 14, w: 60, h: 60, mode: 'foot' },
  { sel: '.b-aim', right: 36, bottom: 134, w: 60, h: 60, mode: 'foot' },
  { sel: '.b-handsup', right: 30, bottom: 134, w: 70, h: 44, mode: 'foot' },
  { sel: '.b-weapon', right: 114, bottom: 94, w: 78, h: 44, mode: 'foot' },
  { sel: '.b-reload', right: 124, bottom: 146, w: 60, h: 34, mode: 'foot' },
  { sel: '.b-gas', right: 20, bottom: 18, w: 76, h: 118, mode: 'drive' },
  { sel: '.b-brake', right: 108, bottom: 18, w: 76, h: 84, mode: 'drive' },
  { sel: '.b-handbrake', right: 196, bottom: 18, w: 64, h: 64, mode: 'drive' },
  { sel: '.b-horn', right: 118, bottom: 116, w: 54, h: 54, mode: 'drive' },
  { sel: '.b-radio', right: 190, bottom: 98, w: 56, h: 36, mode: 'drive' },
  { sel: '#touch.driving .b-weapon', right: 270, bottom: 162, w: 78, h: 44, mode: 'drive' },
  { sel: '#touch.driving .b-fire', right: 190, bottom: 150, w: 70, h: 70, mode: 'drive' },
];
/** The context buttons (F / E / T / G / X) stack in a column, `slot` * CTX_STEP apart. */
export const CTX = {
  foot: { right: 204, bottom: 14 },
  drive: { right: 26, bottom: 152 },
  size: 60,
  step: 66,
  /** Slots kept clear: on foot two (Talk + Provoke, Fill up + Exit), at the wheel two (Exit + one more). */
  slots: 2,
} as const;
/** The system buttons beside the minimap (pause, map, phone, bag) and the resting stick. */
export const SYS_COLUMN = { left: 116, top: 8, w: 38, h: 38 * 4 + 8 * 3 } as const;
export const STICK_REST = { left: 104, bottom: 96, r: 58 } as const;

/** Where the touch controls sit in this state (screen px). Empty off touch. */
export function touchReserved(i: HudLayoutInput): Rect[] {
  if (!i.touch) return [];
  const s = i.safe ?? NO_INSETS;
  const mode = i.driving ? 'drive' : 'foot';
  const out: Rect[] = [];
  const fromBR = (r: number, b: number, w: number, h: number) => rect(i.w - s.r - r - w, i.h - s.b - b - h, w, h);
  for (const t of TOUCH_SPOTS) if (t.mode === mode) out.push(fromBR(t.right, t.bottom, t.w, t.h));
  const c = CTX[mode];
  for (let k = 0; k < CTX.slots; k++) out.push(fromBR(c.right, c.bottom + k * CTX.step, CTX.size, CTX.size));
  out.push(rect(s.l + SYS_COLUMN.left, s.t + SYS_COLUMN.top, SYS_COLUMN.w, SYS_COLUMN.h));
  out.push(rect(s.l + STICK_REST.left - STICK_REST.r, i.h - s.b - STICK_REST.bottom - STICK_REST.r, STICK_REST.r * 2, STICK_REST.r * 2));
  return out;
}

// ------------------------------------------------------------------ zones

export function hudLayout(i: HudLayoutInput): HudLayout {
  return i.touch ? touchLayout(i) : desktopLayout(i);
}

function desktopLayout(i: HudLayoutInput): HudLayout {
  const { w, h } = i;
  const mm = i.mm ?? 1;
  const z: HudLayout = {};
  const side = 22;
  // bottom-left: minimap, then health / armour and the status icons under it
  const mapSize = 220 * mm;
  const vitals = rect(side, h - 20 - 50, Math.max(240, mapSize), 50);
  const map = rect(side, vitals.y - 8 - mapSize, mapSize, mapSize);
  z.map = { rect: map, max: 1, align: 'left' };
  z.vitals = { rect: vitals, max: 2, align: 'left' };
  // bottom-right: weapon block on foot, speedometer at the wheel
  const gear = rect(w - 24 - 300, h - 22 - 112, 300, 112);
  z.gear = { rect: gear, max: 1, align: 'right' };
  // top-right: you vs the police
  const status = rect(w - side - 300, 18, 300, 196);
  z.status = { rect: status, max: 5, align: 'right' };
  // a shop / locker card on the left (positioned here, styled by the shop menu)
  const menu = i.menu ? rect(24, 20, 380, map.y - 12 - 20) : null;
  if (menu) z.menu = { rect: menu, max: 1, align: 'left' };
  // top centre: the objective (two lines at most), the district name under it, cash pop-ups under that
  const sideW = Math.max(w - status.x, menu ? right(menu) : 0) + 20;
  const midW = Math.min(720, w - 2 * sideW);
  const objective = centred(w / 2, 14, midW, 50);
  z.objective = { rect: objective, max: 2, align: 'center' };
  const district = centred(w / 2, bottom(objective) + 6, midW, 44);
  z.district = { rect: district, max: 1, align: 'center' };
  const popups = centred(w / 2, bottom(district) + 6, Math.min(400, midW), 76);
  z.popups = { rect: popups, max: 2, align: 'center' };
  z.crosshair = { rect: centred(w / 2, h / 2 - 22, 44, 44), max: 1, align: 'center' };
  // notices: left (max 3), clear of the minimap; on the right under the status while a menu covers the left
  const nh = MAX_NOTICES.desktop * NOTICE_H.desktop + (MAX_NOTICES.desktop - 1) * NOTICE_GAP;
  const notices = menu
    ? rect(w - side - 380, bottom(status) + 10, 380, nh)
    : rect(24, Math.max(24, Math.min(Math.round(h * 0.3), map.y - 16 - nh)), 380, nh);
  z.notices = { rect: notices, max: MAX_NOTICES.desktop, align: menu ? 'right' : 'left' };
  // bottom centre: the subtitle above the action prompt, between the minimap and the weapon block
  const lowW = Math.min(720, w - 2 * (Math.max(right(vitals), w - gear.x) + 24));
  const prompt = centred(w / 2, h - 22 - 96, lowW, 46);
  z.prompt = { rect: prompt, max: 1, align: 'center' };
  const speech = centred(w / 2, prompt.y - 8 - 76, lowW, 76);
  z.speech = { rect: speech, max: 2, align: 'center' };
  return z;
}

function touchLayout(i: HudLayoutInput): HudLayout {
  const { w, h } = i;
  const s = i.safe ?? NO_INSETS;
  const mm = i.mm ?? 1;
  const z: HudLayout = {};
  // top-left column: minimap, health / armour + status icons under it
  const mapSize = 100 * mm;
  const map = rect(s.l + 10, s.t + 8, mapSize, mapSize);
  z.map = { rect: map, max: 1, align: 'left' };
  z.vitals = { rect: rect(s.l + 10, bottom(map) + 6, Math.max(100, mapSize), 40), max: 2, align: 'left' };
  const sysRight = s.l + SYS_COLUMN.left + SYS_COLUMN.w;
  // top-right status: short rows; at the wheel it ends above the Exit column coming up the right edge
  const statusW = 270;
  const ctxDriveTop = h - s.b - CTX.drive.bottom - (CTX.slots - 1) * CTX.step - CTX.size;
  const statusH = i.driving ? Math.min(72, ctxDriveTop - 6 - (s.t + 6)) : 72;
  const status = rect(w - s.r - 12 - statusW, s.t + 6, statusW, statusH);
  z.status = { rect: status, max: 3, align: 'right' };
  const left = sysRight + 8;
  const crossY = h / 2 - 14;
  if (i.menu) {
    // the card covers the left: notices on the right under the status, above the right-thumb buttons;
    // objective, district and pop-ups wait (pop-ups go into the notices)
    // (only open with the gun away: no crosshair; kept clear of the status, the context buttons and the subtitle)
    const mx = s.l + 164;
    const ctxX = w - s.r - CTX.foot.right - CTX.size;
    const speechTop = h - s.b - 62 - 4 - 56;
    z.menu = { rect: rect(mx, s.t + 8, Math.min(340, w * 0.42, status.x - 8 - mx, ctxX - 8 - mx), speechTop - 6 - (s.t + 8)), max: 1, align: 'left' };
    const top = bottom(status) + 6;
    const aimTop = h - s.b - 134 - 60;
    const nh = Math.min(MAX_NOTICES.touch * NOTICE_H.touch + NOTICE_GAP, aimTop - 6 - top);
    z.notices = { rect: rect(status.x, top, statusW, nh), max: nh >= 2 * NOTICE_H.touch + NOTICE_GAP ? 2 : 1, align: 'right' };
  } else {
    const objective = rect(left, s.t + 6, status.x - 8 - left, 26);
    z.objective = { rect: objective, max: 1, align: 'left' };
    const nh = MAX_NOTICES.touch * NOTICE_H.touch + NOTICE_GAP;
    const notices = rect(left, bottom(objective) + 6, Math.min(300, status.x - 8 - left), nh);
    // (the district name comes as a notice on touch: no big title over the middle of a small screen)
    z.notices = { rect: notices, max: MAX_NOTICES.touch, align: 'left' };
    // cash pop-ups under the notices (left: at the wheel the drive-by buttons come up the middle-right)
    z.popups = { rect: rect(left, bottom(notices) + 4, 200, Math.min(28, crossY - 4 - (bottom(notices) + 4))), max: 1, align: 'left' };
  }
  if (!i.driving && !i.menu) z.crosshair = { rect: centred(w / 2, crossY, 28, 28), max: 1, align: 'center' };
  // between the thumbs: the subtitle above the prompt
  const x0 = s.l + STICK_REST.left + STICK_REST.r + 8;
  if (i.driving) {
    // the speedometer at the bottom centre, the prompt over it, the subtitle over that (clear of the
    // drive-by / weapon buttons up the right thumb)
    z.gear = { rect: centred(w / 2, h - s.b - 4 - 70, 130, 70), max: 1, align: 'center' };
    const prompt = rect(x0, h - s.b - 126, w - s.r - 268 - x0, 48);
    const speech = rect(x0, prompt.y - 4 - 52, w - s.r - 356 - x0, 52);
    z.prompt = { rect: prompt, max: 2, align: 'center' };
    z.speech = { rect: speech, max: 3, align: 'center' };
  } else {
    // on foot the weapon is named by the WEAPON button: no weapon block on touch
    const x1 = w - s.r - CTX.foot.right - CTX.size - 8;
    const prompt = rect(x0, h - s.b - 62, x1 - x0, 48);
    const speech = rect(x0, prompt.y - 4 - 56, x1 - x0, 56);
    z.prompt = { rect: prompt, max: 2, align: 'center' };
    z.speech = { rect: speech, max: 3, align: 'center' };
  }
  return z;
}

/** Every zone's rectangle in this layout (for the overlap checks). */
export function zoneRects(z: HudLayout): [ZoneId, Rect][] {
  return (Object.entries(z) as [ZoneId, Zone][]).map(([k, v]) => [k, v.rect]);
}

/** Pairs of zones that meet, zones that meet a touch control, and zones outside the safe screen. Empty = good. */
export function layoutProblems(i: HudLayoutInput): string[] {
  const z = zoneRects(hudLayout(i));
  const s = i.safe ?? NO_INSETS;
  const out: string[] = [];
  for (let a = 0; a < z.length; a++) {
    const [ida, ra] = z[a];
    if (ra.w <= 0 || ra.h <= 0) out.push(`${ida} is empty`);
    if (ra.x < s.l || ra.y < s.t || right(ra) > i.w - s.r || bottom(ra) > i.h - s.b) out.push(`${ida} is off the safe screen`);
    for (let b = a + 1; b < z.length; b++) if (overlaps(ra, z[b][1])) out.push(`${ida} meets ${z[b][0]}`);
    for (const t of touchReserved(i)) if (overlaps(ra, t)) out.push(`${ida} meets a touch control at ${t.x},${t.y}`);
  }
  return out;
}
