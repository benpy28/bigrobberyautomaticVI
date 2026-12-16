/**
 * Player settings: schema, defaults and validation (pure, no DOM; tested in tests/settings.test.ts).
 * The menu (settingsMenu.ts) is drawn from SETTINGS_SCHEMA; main.ts applies the values to the renderer,
 * HUD, audio and input. Everything here is view / feel only: nothing changes the simulation.
 *
 * Stored as JSON in localStorage under SETTINGS_KEY. Loading never throws: missing keys take their
 * default, out-of-range numbers are clamped (and snapped to the step), unknown keys and wrong types
 * are dropped, corrupt JSON gives the defaults. The graphics preset itself keeps its own key
 * (render/mobilePreset.ts) so the crash guard and the old setting carry on as before.
 */

export const SETTINGS_KEY = 'bra6-settings-v1';

export type Blood = 'full' | 'reduced' | 'off';
export type ShadowSetting = 'auto' | 'off' | 'low' | 'high';
export type ViewDistance = 'near' | 'normal' | 'far';

export interface Settings {
  // graphics
  renderScale: number;
  viewDistance: ViewDistance;
  shadows: ShadowSetting;
  antialias: boolean;
  motionBlur: boolean;
  dof: boolean;
  bloom: boolean;
  grain: boolean;
  fpsCap: number;
  fpsCounter: boolean;
  // camera & controls
  sensFoot: number;
  sensAim: number;
  sensDrive: number;
  invertY: boolean;
  fov: number;
  shake: number;
  touchStick: number;
  // audio
  master: number;
  /** N toggles it; remembered. */
  muted: boolean;
  effects: number;
  music: number;
  ambience: number;
  /** People's voice lines (speechSynthesis: systems/voices.ts). */
  voicesOn: boolean;
  voices: number;
  // HUD
  minimap: number;
  subtitles: boolean;
  hints: boolean;
  // content
  blood: Blood;
}

/** The menu's tabs. */
export type SectionId = 'graphics' | 'controls' | 'audio' | 'display' | 'game';
/** Headed groups inside a tab (rows with no group go into their tab's first group of rows). */
export type GroupId = 'quality' | 'effects' | 'performance' | 'camera' | 'touch' | 'sound' | 'hud' | 'content';

/** Where a row applies: every preset, Ultra only, or every preset but Ultra; touch screens only. */
export interface Row {
  key: keyof Settings;
  section: SectionId;
  group?: GroupId;
  label: string;
  /** One short line under the label (shown only where it matters). */
  hint?: string;
  kind: 'range' | 'toggle' | 'choice';
  min?: number;
  max?: number;
  step?: number;
  /** Choice rows: value and label. Number choices (fpsCap) are numbers. */
  options?: readonly (readonly [string | number, string])[];
  /** Shown as a percentage (0..1 values) or with a unit. */
  unit?: '%' | 'x' | '°' | '';
  /** Takes effect after a reload (the menu says so and offers it). */
  reload?: boolean;
  ultraOnly?: boolean;
  /** Not on Low / Phone (no shadow maps there). */
  notLow?: boolean;
  touchOnly?: boolean;
}

export const SECTIONS: readonly (readonly [SectionId, string])[] = [
  ['graphics', 'Graphics'],
  ['controls', 'Controls'],
  ['audio', 'Audio'],
  ['display', 'Display'],
  ['game', 'Game'],
];

/**
 * What a group of the menu is: rows of the schema, or one of the menu's own pieces (the graphics preset,
 * the key bindings, the save).
 */
export type GroupKind = 'rows' | 'preset' | 'keys' | 'save';

export interface GroupSpec {
  id: GroupId | 'preset' | 'keys' | 'save';
  section: SectionId;
  /** Heading ('' = none). */
  label: string;
  kind: GroupKind;
  /** Keyboard only (the key bindings: not on touch screens). */
  desktopOnly?: boolean;
}

/** Every tab's groups, top to bottom. */
export const GROUPS: readonly GroupSpec[] = [
  { id: 'preset', section: 'graphics', label: '', kind: 'preset' },
  { id: 'quality', section: 'graphics', label: 'Quality', kind: 'rows' },
  { id: 'effects', section: 'graphics', label: 'Ultra effects', kind: 'rows' },
  { id: 'performance', section: 'graphics', label: 'Performance', kind: 'rows' },
  { id: 'camera', section: 'controls', label: 'Camera', kind: 'rows' },
  { id: 'touch', section: 'controls', label: 'Touch', kind: 'rows' },
  { id: 'keys', section: 'controls', label: 'Keys', kind: 'keys', desktopOnly: true },
  { id: 'sound', section: 'audio', label: '', kind: 'rows' },
  { id: 'hud', section: 'display', label: 'HUD', kind: 'rows' },
  { id: 'content', section: 'display', label: 'Content', kind: 'rows' },
  { id: 'save', section: 'game', label: 'Save', kind: 'save' },
];

export const SETTINGS_SCHEMA: readonly Row[] = [
  { key: 'renderScale', section: 'graphics', group: 'quality', label: 'Render scale', hint: 'Lower is faster, higher is sharper', kind: 'range', min: 0.5, max: 1.5, step: 0.05, unit: 'x' },
  { key: 'viewDistance', section: 'graphics', group: 'quality', label: 'View distance', kind: 'choice', options: [['near', 'Near'], ['normal', 'Normal'], ['far', 'Far']] },
  { key: 'shadows', section: 'graphics', group: 'quality', label: 'Shadows', kind: 'choice', options: [['auto', 'Preset'], ['off', 'Off'], ['low', 'Low'], ['high', 'High']], reload: true, notLow: true },
  { key: 'antialias', section: 'graphics', group: 'quality', label: 'Antialiasing', kind: 'toggle', reload: true },
  { key: 'motionBlur', section: 'graphics', group: 'effects', label: 'Motion blur', kind: 'toggle', ultraOnly: true },
  { key: 'dof', section: 'graphics', group: 'effects', label: 'Depth of field', hint: 'Cinematic mode (C)', kind: 'toggle', ultraOnly: true },
  { key: 'bloom', section: 'graphics', group: 'effects', label: 'Bloom & lens effects', kind: 'toggle', ultraOnly: true },
  { key: 'grain', section: 'graphics', group: 'effects', label: 'Film grain', kind: 'toggle', ultraOnly: true },
  { key: 'fpsCap', section: 'graphics', group: 'performance', label: 'Frame rate cap', kind: 'choice', options: [[0, 'Off'], [30, '30'], [60, '60'], [120, '120']] },
  { key: 'fpsCounter', section: 'graphics', group: 'performance', label: 'FPS counter', kind: 'toggle' },

  { key: 'sensFoot', section: 'controls', group: 'camera', label: 'Look sensitivity', kind: 'range', min: 0.2, max: 3, step: 0.05, unit: 'x' },
  { key: 'sensAim', section: 'controls', group: 'camera', label: 'Aiming sensitivity', kind: 'range', min: 0.2, max: 3, step: 0.05, unit: 'x' },
  { key: 'sensDrive', section: 'controls', group: 'camera', label: 'Driving camera sensitivity', kind: 'range', min: 0.2, max: 3, step: 0.05, unit: 'x' },
  { key: 'invertY', section: 'controls', group: 'camera', label: 'Invert look up / down', kind: 'toggle' },
  { key: 'fov', section: 'controls', group: 'camera', label: 'Field of view', kind: 'range', min: 55, max: 95, step: 1, unit: '°' },
  { key: 'shake', section: 'controls', group: 'camera', label: 'Camera shake', kind: 'range', min: 0, max: 1.5, step: 0.05, unit: '%' },
  { key: 'touchStick', section: 'controls', group: 'touch', label: 'Stick size', kind: 'range', min: 0.7, max: 1.4, step: 0.05, unit: 'x', touchOnly: true },

  { key: 'muted', section: 'audio', group: 'sound', label: 'Mute', hint: 'N in game', kind: 'toggle' },
  { key: 'master', section: 'audio', group: 'sound', label: 'Master volume', kind: 'range', min: 0, max: 1, step: 0.05, unit: '%' },
  { key: 'effects', section: 'audio', group: 'sound', label: 'Effects', kind: 'range', min: 0, max: 1, step: 0.05, unit: '%' },
  { key: 'music', section: 'audio', group: 'sound', label: 'Radio & music', kind: 'range', min: 0, max: 1, step: 0.05, unit: '%' },
  { key: 'ambience', section: 'audio', group: 'sound', label: 'City ambience', kind: 'range', min: 0, max: 1, step: 0.05, unit: '%' },
  { key: 'voicesOn', section: 'audio', group: 'sound', label: 'Voices', hint: "People's lines read aloud (your browser's voices)", kind: 'toggle' },
  { key: 'voices', section: 'audio', group: 'sound', label: 'Voice volume', kind: 'range', min: 0, max: 1, step: 0.05, unit: '%' },

  { key: 'minimap', section: 'display', group: 'hud', label: 'Minimap size', kind: 'range', min: 0.7, max: 1.4, step: 0.05, unit: 'x' },
  { key: 'subtitles', section: 'display', group: 'hud', label: 'Subtitles', hint: 'What people say to you', kind: 'toggle' },
  { key: 'hints', section: 'display', group: 'hud', label: 'Place hints', hint: 'A line the first time you pass a bait shop, a den...', kind: 'toggle' },

  { key: 'blood', section: 'display', group: 'content', label: 'Blood', hint: 'Off also hides wounds on people', kind: 'choice', options: [['full', 'Full'], ['reduced', 'Reduced'], ['off', 'Off']] },
];

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  renderScale: 1,
  viewDistance: 'normal',
  shadows: 'auto',
  antialias: true,
  motionBlur: true,
  dof: true,
  bloom: true,
  grain: true,
  fpsCap: 0,
  fpsCounter: false,
  sensFoot: 1,
  sensAim: 1,
  sensDrive: 1,
  invertY: false,
  fov: 70,
  shake: 1,
  touchStick: 1,
  master: 1,
  muted: false,
  effects: 1,
  music: 1,
  ambience: 1,
  voicesOn: true,
  voices: 1,
  minimap: 1,
  subtitles: true,
  hints: true,
  blood: 'full',
});

const ROWS = new Map(SETTINGS_SCHEMA.map((r) => [r.key, r]));

/** One value checked against its row: the value itself if valid (numbers clamped and snapped), else undefined. */
export function validValue(key: keyof Settings, v: unknown): Settings[keyof Settings] | undefined {
  const row = ROWS.get(key);
  if (!row) return undefined;
  if (row.kind === 'toggle') return typeof v === 'boolean' ? v : undefined;
  if (row.kind === 'choice') {
    const hit = row.options!.find(([o]) => o === v);
    return hit ? (hit[0] as Settings[keyof Settings]) : undefined;
  }
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
  const min = row.min ?? -Infinity;
  const max = row.max ?? Infinity;
  let x = Math.min(max, Math.max(min, v));
  if (row.step) x = min + Math.round((x - min) / row.step) * row.step;
  // tidy float noise from the snap (0.30000000000000004)
  return Math.min(max, Math.max(min, +x.toFixed(4)));
}

/** Anything (parsed JSON, an old save, junk) into a complete, valid Settings. */
export function sanitizeSettings(raw: unknown): Settings {
  const out = { ...DEFAULT_SETTINGS } as Settings;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const src = raw as Record<string, unknown>;
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    if (!(key in src)) continue;
    const v = validValue(key, src[key]);
    if (v !== undefined) (out as unknown as Record<string, unknown>)[key] = v;
  }
  return out;
}

/** Stored text (or null) into Settings; corrupt JSON gives the defaults. */
export function parseSettings(text: string | null | undefined): Settings {
  if (!text) return { ...DEFAULT_SETTINGS };
  try {
    return sanitizeSettings(JSON.parse(text));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/** Only what differs from the defaults (small, and later default changes still reach old saves). */
export function serializeSettings(s: Settings): string {
  const diff: Record<string, unknown> = {};
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) if (s[key] !== DEFAULT_SETTINGS[key]) diff[key] = s[key];
  return JSON.stringify(diff);
}

/** What the running game is: the menu shows only the rows that do something there. */
export interface MenuContext {
  ultra: boolean;
  low: boolean;
  touch: boolean;
}

/** The tabs to show (the same five everywhere; the key bindings are a group of Controls, desktop only). */
export function visibleSections(_c?: MenuContext): (readonly [SectionId, string])[] {
  return [...SECTIONS];
}

/** Is this row shown for this preset / device? */
export function rowVisible(r: Row, c: MenuContext): boolean {
  return (!r.ultraOnly || c.ultra) && (!r.notLow || !c.low) && (!r.touchOnly || c.touch);
}

/** The rows of a tab shown for this preset / device. */
export function visibleRows(section: SectionId, c: MenuContext): Row[] {
  return SETTINGS_SCHEMA.filter((r) => r.section === section && rowVisible(r, c));
}

/** The group a row is drawn in: its own, else its tab's first group of rows. */
export function groupOf(r: Row): string {
  if (r.group && GROUPS.some((g) => g.id === r.group && g.section === r.section)) return r.group;
  return GROUPS.find((g) => g.section === r.section && g.kind === 'rows')?.id ?? r.section;
}

export interface LayoutGroup {
  spec: GroupSpec;
  rows: Row[];
}

/**
 * A tab as the menu draws it: its groups in order, each with its visible rows (a group of rows with none
 * shown here is left out; the key bindings only with a keyboard).
 */
export function sectionLayout(section: SectionId, c: MenuContext): LayoutGroup[] {
  const rows = visibleRows(section, c);
  const out: LayoutGroup[] = [];
  for (const g of GROUPS) {
    if (g.section !== section || (g.desktopOnly && c.touch)) continue;
    const mine = g.kind === 'rows' ? rows.filter((r) => groupOf(r) === g.id) : [];
    if (g.kind === 'rows' && !mine.length) continue;
    out.push({ spec: g, rows: mine });
  }
  return out;
}

/** Does changing this row need a reload here? (Ultra's antialiasing is its TAA: live.) */
export function needsReload(r: Row, c: MenuContext): boolean {
  return !!r.reload && !(c.ultra && r.key === 'antialias');
}

/** A value as the menu shows it. */
export function formatValue(row: Row, v: Settings[keyof Settings]): string {
  if (row.kind === 'toggle') return v ? 'On' : 'Off';
  if (row.kind === 'choice') return String(row.options!.find(([o]) => o === v)?.[1] ?? v);
  const n = v as number;
  if (row.unit === '%') return `${Math.round(n * 100)}%`;
  if (row.unit === 'x') return `${n.toFixed(2)}x`;
  if (row.unit === '°') return `${Math.round(n)}°`;
  return String(n);
}

/** View-distance multiplier for the far plane, fog and car draw distance. */
export function viewDistanceScale(v: ViewDistance): number {
  return v === 'near' ? 0.8 : v === 'far' ? 1.25 : 1;
}

/** Look sensitivity multiplier for the situation, with the Y sign. */
export function lookScale(s: Settings, driving: boolean, aiming: boolean): { x: number; y: number } {
  const k = driving ? s.sensDrive : aiming ? s.sensAim : s.sensFoot;
  return { x: k, y: s.invertY ? -k : k };
}

/**
 * Blood settings as numbers for the renderer: how many drops / how big a spray (0 = none), pools under
 * bodies, stains colour (0 = dark red, 1 = dark brown-grey), wounds drawn on people.
 */
export function bloodLook(b: Blood): { spray: number; size: number; pools: boolean; dark: number; wounds: boolean } {
  if (b === 'off') return { spray: 0, size: 0, pools: false, dark: 1, wounds: false };
  if (b === 'reduced') return { spray: 0.34, size: 0.6, pools: false, dark: 1, wounds: true };
  return { spray: 1, size: 1, pools: true, dark: 0, wounds: true };
}
