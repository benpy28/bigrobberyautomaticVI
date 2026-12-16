/**
 * Touch controls, the pure part: how thumbs on a phone screen turn into the same
 * `InputFrame` the keyboard and mouse produce. No DOM here (the browser layer is
 * `src/systems/touchUi.ts`), so all of this is tested in Node.
 *
 * Screen coordinates: x right, y DOWN (CSS pixels). The stick returns y +1 = pushed up = forward.
 */
import type { InputFrame } from './input';

/** How far (CSS px) the thumb can push the stick knob from where it landed. */
export const STICK_RADIUS = 58;
/** Fraction of the radius that counts as "not pushed" (thumbs never rest exactly still). */
export const STICK_DEADZONE = 0.14;
/** Pushing the stick this far out (on foot) sprints. */
export const SPRINT_PUSH = 0.92;
/** Driving: the stick's vertical axis only works the pedals past this push (steering stays clean). */
export const DRIVE_THROTTLE_DEAD = 0.4;
/** Desktop mouse look turns 0.0023 rad per pixel; a thumb has a much smaller travel. */
export const TOUCH_LOOK_GAIN = 2.6;

export interface StickVector {
  /** -1 left .. +1 right */
  x: number;
  /** -1 back .. +1 forward (pushed up the screen) */
  y: number;
  /** 0..1 after the deadzone */
  mag: number;
}

/**
 * Knob offset (px, screen y down) to a stick vector. Radial deadzone, rescaled so the
 * output still starts at 0 just outside it and reaches 1 at the rim; never longer than 1.
 */
export function stickVector(dx: number, dy: number, radius = STICK_RADIUS, dead = STICK_DEADZONE): StickVector {
  const len = Math.hypot(dx, dy);
  const raw = Math.min(1, len / Math.max(1e-6, radius));
  if (raw <= dead || len === 0) return { x: 0, y: 0, mag: 0 };
  const mag = Math.min(1, (raw - dead) / (1 - dead));
  return { x: (dx / len) * mag, y: (-dy / len) * mag, mag };
}

/** Where the knob is drawn: the thumb position clamped to the rim. */
export function clampKnob(dx: number, dy: number, radius = STICK_RADIUS): { x: number; y: number } {
  const len = Math.hypot(dx, dy);
  if (len <= radius) return { x: dx, y: dy };
  return { x: (dx / len) * radius, y: (dy / len) * radius };
}

/** Steering response: gentle near the centre, full lock at the rim. */
export function steerCurve(x: number): number {
  return Math.sign(x) * Math.pow(Math.abs(x), 1.5);
}

export interface TouchPad {
  /** A thumb is on the stick. */
  stickActive: boolean;
  stick: StickVector;
  /** Driving pedals (right thumb). */
  gas: boolean;
  brake: boolean;
}

export function emptyPad(): TouchPad {
  return { stickActive: false, stick: { x: 0, y: 0, mag: 0 }, gas: false, brake: false };
}

/**
 * Write the stick / pedals into a frame the keyboard already filled. Touch only
 * overrides an axis it is actually using, so a keyboard on a touch laptop still works.
 */
export function applyTouchMove(f: InputFrame, pad: TouchPad, driving: boolean): void {
  const s = pad.stick;
  if (!driving) {
    if (pad.stickActive && s.mag > 0) {
      f.moveX = s.x;
      f.moveZ = s.y;
      if (s.mag >= SPRINT_PUSH) f.sprint = true;
    }
    return;
  }
  if (pad.stickActive && s.mag > 0) f.moveX = steerCurve(s.x);
  if (pad.gas || pad.brake) {
    // Both pedals at once: brake wins (that's what a foot would do).
    f.moveZ = pad.brake ? -1 : 1;
  } else if (pad.stickActive && Math.abs(s.y) > DRIVE_THROTTLE_DEAD) {
    f.moveZ = Math.sign(s.y) * Math.min(1, (Math.abs(s.y) - DRIVE_THROTTLE_DEAD) / (1 - DRIVE_THROTTLE_DEAD) * 1.25);
  }
}

/**
 * A look drag (CSS px) as mouse-look pixels for `GameRenderer.look`. `sensitivity` is
 * the player's setting (1 = default). Vertical is a little slower: thumbs drift up and down.
 */
export function touchLook(dx: number, dy: number, sensitivity = 1): { dx: number; dy: number } {
  const k = TOUCH_LOOK_GAIN * Math.max(0.2, Math.min(4, sensitivity));
  return { dx: dx * k, dy: dy * k * 0.8 };
}

/**
 * Pinch on the full map as mouse-wheel steps (the map zooms by 0.8^wheel): fingers
 * spreading apart zoom in (negative wheel).
 */
export function pinchToWheel(prevDist: number, dist: number): number {
  if (prevDist <= 0 || dist <= 0) return 0;
  return Math.log(dist / prevDist) / Math.log(0.8);
}

/** A thumb that lands and lifts without travelling far, quickly, is a tap. */
export function isTap(travel: number, ms: number): boolean {
  return travel < 12 && ms < 300;
}

/** Swipe direction for flick gestures (phone apps), or null for a tap / short drag. */
export function swipeDir(dx: number, dy: number, min = 28): 'left' | 'right' | 'up' | 'down' | null {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < min) return null;
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
}

/** Keys named in the HUD's context prompt (it marks them up as `<kbd>F</kbd>`), each with a short label. */
export interface PromptAction {
  key: string;
  label: string;
}

const STOP = new Set(['the', 'a', 'to', 'your']);

/**
 * Read the HUD prompt's keys and the verb after each one, e.g.
 * `<kbd>F</kbd> Jack Sedan` -> F "Jack"; `Hold <kbd>E</kbd> to rob Corner Mart` -> E "Rob".
 */
export function promptActions(html: string): PromptAction[] {
  const out: PromptAction[] = [];
  const re = /<kbd>([^<]+)<\/kbd>([^<·]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const key = m[1].trim();
    if (out.some((a) => a.key === key)) continue;
    const words = m[2]
      .replace(/[:…—-]/g, ' ')
      .split(/\s+/)
      .filter((w) => w && !/^\(|^\$/.test(w));
    while (words.length > 1 && STOP.has(words[0].toLowerCase())) words.shift();
    let w = (words[0] ?? '').replace(/[^\w'-]/g, '');
    // "get out" / "get off" read better as two words.
    if (w.toLowerCase() === 'get' && /^(out|off)$/i.test(words[1] ?? '')) w = `${w} ${words[1].toLowerCase()}`;
    out.push({ key, label: w ? w[0].toUpperCase() + w.slice(1) : key });
  }
  return out;
}

export type TouchButton =
  | 'fire' | 'jump' | 'aim' | 'weapon' | 'reload' | 'handsup'
  | 'gas' | 'brake' | 'handbrake' | 'horn' | 'radio'
  | 'F' | 'E' | 'T' | 'G'
  /** Set off the sticky bombs you placed (X). */
  | 'X';

export interface TouchContext {
  driving: boolean;
  /** Riding a bus / cable car, entering, exiting, on the metro: only the prompt's keys. */
  busy: boolean;
  dead: boolean;
  tank: boolean;
  /** A gun (not fists) is in the hand. */
  armed: boolean;
  /** Carried weapons, fists included. */
  carried: number;
  /** The gun in hand has room in its magazine and isn't reloading already (RELOAD shows). */
  reloadable?: boolean;
  /** A shop / locker menu is open (tap its rows). */
  menu: boolean;
  /** Wanted by the police (HANDS UP shows on foot with no gun out: hold to surrender). */
  wanted?: boolean;
  /** Keys in the current HUD prompt. */
  keys: string[];
  /** A throwable is readied (FIRE throws it; at the wheel too: it drops out of the window). */
  throwReady?: boolean;
  /** Throwables on keys (WEAPON cycles to them; at the wheel too). */
  throwables?: boolean;
  /** Sticky bombs placed (X: DETONATE shows). */
  stickies?: boolean;
}

/** Which buttons the right thumb gets right now. Nothing that does nothing. */
export function touchButtons(c: TouchContext): TouchButton[] {
  if (c.dead) return [];
  const out: TouchButton[] = [];
  const has = (k: string) => c.keys.includes(k);
  if (c.driving) {
    out.push('gas', 'brake', 'handbrake', 'horn', 'radio', 'F');
    if (c.tank || c.throwReady) out.push('fire');
    if (!c.tank && c.throwables) out.push('weapon');
    if (has('E')) out.push('E');
    if (c.stickies) out.push('X');
    return out;
  }
  if (c.busy) {
    for (const k of ['F', 'E'] as const) if (has(k)) out.push(k);
    return out;
  }
  out.push('fire', 'jump');
  if (c.armed) out.push('aim');
  else if (c.wanted && !c.menu) out.push('handsup');
  if ((c.carried > 1 || c.throwables) && !c.menu) out.push('weapon');
  if (c.armed && c.reloadable && !c.menu) out.push('reload');
  for (const k of ['F', 'E', 'T', 'G'] as const) if (has(k)) out.push(k);
  if (c.stickies) out.push('X');
  return out;
}

/**
 * A tapped shop / locker row to the number key it stands for. The HUD prints that
 * key in the row's `<b>`: "1".."9" are digits 0..8 and "0" is digit 9.
 */
export function menuDigit(label: string): number {
  if (!label.trim()) return -1; // an empty marker column (Number('') is 0)
  const n = Number(label.trim());
  if (!Number.isInteger(n) || n < 0 || n > 9) return -1;
  return n === 0 ? 9 : n - 1;
}
