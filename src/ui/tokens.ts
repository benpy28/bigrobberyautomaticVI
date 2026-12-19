/**
 * Design tokens (pure). The same values as src/ui/tokens.css (tests/uiTokens.test.ts keeps them in step),
 * for canvas UIs (full map, minimap, Rail Dash) that can't read CSS custom properties cheaply.
 * Use roles, not raw hues: text on panels is TEXT / TEXT_2 / TEXT_3, the brand accent only for the
 * primary action and the selection, ACCENT_2 for info and focus.
 */

/** One typeface for the DOM and the canvas. */
export const FONT_UI = `'Trebuchet MS', 'Segoe UI', system-ui, sans-serif`;
export const FONT_MONO = `ui-monospace, Menlo, Consolas, monospace`;

/** Colour roles (CSS name without the leading dashes -> value). */
export const COLOR = {
  'bg-0': '#0b0618',
  panel: 'rgba(14, 9, 30, 0.92)',
  'panel-2': 'rgba(255, 255, 255, 0.06)',
  'panel-3': 'rgba(255, 255, 255, 0.12)',
  line: 'rgba(255, 255, 255, 0.14)',
  text: '#f4f1fb',
  'text-2': '#b9b3c9',
  'text-3': '#a29cb4',
  accent: '#ff2fa8',
  'accent-2': '#18f0ff',
  money: '#7dffa6',
  hot: '#ffb35c',
  warn: '#ffd166',
  danger: '#ff4a68',
  police: '#5aa9ff',
  ok: '#7dffa6',
  /** Text on an accent fill (primary buttons, active tabs). */
  'on-accent': '#0b0618',
} as const;
export type ColorRole = keyof typeof COLOR;

/**
 * The maps (minimap, full map, their symbols): every colour they draw, by what it shows. The ground is
 * the city's own palette; the overlays reuse the UI roles where one fits (waypoint and route = warn,
 * your arrow's outline = accent, your last car = accent-2).
 */
export const MAP = {
  // ground (the pre-rendered base image)
  water: '#1a6f86',
  countryside: '#4a5a3c',
  street: '#2a2833',
  sand: '#e9d29c',
  woods: 'rgba(48, 96, 44, 0.85)',
  scrub: 'rgba(110, 130, 70, 0.55)',
  park: '#3d8a48',
  plaza: '#8d8270',
  shorePath: 'rgba(214, 200, 160, 0.7)',
  fortYard: '#4b5320',
  fortHatch: 'rgba(214, 190, 70, 0.35)',
  fortFence: '#e3d06a',
  landmark: '#8a8170',
  pavement: '#6f6a62',
  building: '#4a4458',
  door: '#c9b8ff',
  centreLine: 'rgba(255, 255, 255, 0.25)',
  hillLight: 'rgba(255, 255, 255, 1)',
  hillShade: 'rgba(0, 0, 0, 1)',
  cableCar: '#a4161a',
  /** Under the minimap's circle where the image ends. */
  void: '#112233',
  // overlays
  search: 'rgba(255, 40, 80, 0.18)',
  searchEdge: 'rgba(255, 60, 100, 0.75)',
  target: 'rgba(255, 210, 63, 0.15)',
  targetEdge: 'rgba(255, 210, 63, 0.8)',
  route: '#ffd23f',
  /** Dark casing under routes, labels and symbols. */
  casing: 'rgba(11, 6, 24, 0.8)',
  ink: '#0b0618',
  policeRed: '#ff2a4a',
  policeBlue: '#3a6bff',
  copOnFoot: '#5a8cff',
  coneCar: 'rgba(80, 140, 255, 0.16)',
  coneSeen: 'rgba(255, 40, 60, 0.28)',
  coneFoot: 'rgba(80, 140, 255, 0.14)',
  coneCctv: 'rgba(255, 60, 90, 0.25)',
  heliLight: 'rgba(220, 240, 255, 0.3)',
  heliLightSeen: 'rgba(255, 60, 80, 0.4)',
  wreck: '#555555',
  traffic: 'rgba(230, 230, 240, 0.75)',
  trafficWreck: '#444444',
  armored: '#2ef2a0',
  witness: '#ffd23f',
  witnessCalling: '#ff3355',
  you: '#ffffff',
  rim: 'rgba(255, 255, 255, 0.6)',
  cross: 'rgba(255, 255, 255, 0.85)',
  // labels on the full map
  district: 'rgba(255, 255, 255, 0.85)',
  fortLabel: '#e3d06a',
  fortLabelSub: 'rgba(227, 208, 106, 0.8)',
  waterLabel: '#9fe8ff',
  parkLabel: '#b6f5a8',
  headlandLabel: '#f3e3b0',
  landmarkLabel: '#f1e2c0',
  roadLabel: '#e8e2d4',
  // symbols (mapDraw.ts / mapIcons.ts)
  iconDim: '#555555',
  hospital: '#e8213b',
} as const;

/** Map symbol colours, one per kind of place (mapIcons.ts ICON_COLOR). */
export const MAP_ICON = {
  store: '#ff5fb8',
  bank: '#ffd166',
  gunstore: '#ff4b2b',
  dealership: '#ffa200',
  hospital: '#ffffff',
  police: '#37b6ff',
  home: '#7cff6b',
  metro: '#18f0ff',
  military: '#c9d36a',
  tackle: '#4ea8de',
  pawn: '#b5838d',
  fishmarket: '#90e0ef',
  boutique: '#f4a7ff',
  den: '#9b5de5',
  chop: '#8d99ae',
  race: '#e9ecef',
  heist: '#06d6a0',
  club: '#ff3d8b',
} as const;

/** A packed 0xRRGGBB colour (district / gang data) as CSS. */
export function hexColor(n: number): string {
  return `#${(n & 0xffffff).toString(16).padStart(6, '0')}`;
}

/** A token colour with its alpha replaced (`#rrggbb` or `rgba(...)`). */
export function withAlpha(c: string, a: number): string {
  const [r, g, b] = parseColor(c);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}

/** Type scale in CSS px: desktop and touch (touch is the small landscape phone; 12 px is the floor). */
export const FONT_SIZE = {
  desktop: { xs: 12, sm: 13, md: 15, lg: 18, xl: 24, hero: 40, title: 48 },
  touch: { xs: 12, sm: 13, md: 14, lg: 16, xl: 20, hero: 28, title: 30 },
} as const;
export type FontStep = keyof typeof FONT_SIZE.desktop;

/** Weights: body and headings. */
export const WEIGHT = { body: 600, head: 800 } as const;

/** 4-pt spacing: s1..s6. */
export const SPACE = { s1: 4, s2: 8, s3: 12, s4: 16, s5: 24, s6: 32 } as const;

/** Corner radii. */
export const RADIUS = { sm: 6, md: 10, lg: 16, pill: 999 } as const;

/** Smallest hit target (px): touch follows the 44 pt guideline. */
export const TAP = { desktop: 32, touch: 44 } as const;

/** Panel shadow. */
export const SHADOW_PANEL = '0 12px 40px rgba(0, 0, 0, 0.5)';

/** A canvas font string from the scale (`px` already multiplied by the canvas's pixel ratio by the caller). */
export function canvasFont(px: number, weight: number = WEIGHT.body, italic = false): string {
  return `${italic ? 'italic ' : ''}${weight} ${Math.round(px)}px ${FONT_UI}`;
}

// ---- Contrast (WCAG 2): the tokens test checks every text role on every surface.
function channel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/** '#rrggbb' or 'rgba(r, g, b, a)' -> [r, g, b, a]. */
export function parseColor(c: string): [number, number, number, number] {
  const hex = /^#([0-9a-f]{6})$/i.exec(c.trim());
  if (hex) {
    const n = parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const m = /^rgba?\(([^)]+)\)$/.exec(c.trim());
  if (!m) throw new Error(`not a colour: ${c}`);
  const p = m[1].split(',').map((x) => Number(x.trim()));
  return [p[0], p[1], p[2], p[3] ?? 1];
}

/** `top` laid over the opaque colour `under`. */
export function over(top: string, under: [number, number, number]): [number, number, number] {
  const [r, g, b, a] = parseColor(top);
  return [r * a + under[0] * (1 - a), g * a + under[1] * (1 - a), b * a + under[2] * (1 - a)];
}

export function luminance(rgb: [number, number, number]): number {
  return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
}

export function contrast(a: [number, number, number], b: [number, number, number]): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
