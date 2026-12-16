/**
 * The icon set (pure strings, drawn here; no fonts, emoji or image files). Each icon is SVG path data on a
 * 24 x 24 grid, drawn with a 2 px round stroke in currentColor (`fill` icons are filled instead), so an
 * icon takes the colour of its text. `icon(name)` gives the <svg> markup; tests/uiIcons.test.ts checks
 * every path stays on the grid.
 */

export interface IconDef {
  /** SVG path data, 24 x 24. */
  d: string;
  /** Filled shape instead of a stroked line. */
  fill?: boolean;
}

export const ICONS = {
  close: { d: 'M6 6L18 18M18 6L6 18' },
  back: { d: 'M15 5L8 12L15 19' },
  next: { d: 'M9 5L16 12L9 19' },
  up: { d: 'M5 15L12 8L19 15' },
  down: { d: 'M5 9L12 16L19 9' },
  plus: { d: 'M12 5V19M5 12H19' },
  minus: { d: 'M5 12H19' },
  check: { d: 'M5 12.5L10 17.5L19 7' },
  pause: { d: 'M8 5V19M16 5V19' },
  play: { d: 'M7 5L19 12L7 19Z', fill: true },
  // folded paper map, three panels
  map: { d: 'M3 6L9 4L15 6L21 4V18L15 20L9 18L3 20ZM9 4V18M15 6V20' },
  // handset with a speaker slot and a home bar
  phone: { d: 'M8 2.5H16A2 2 0 0 1 18 4.5V19.5A2 2 0 0 1 16 21.5H8A2 2 0 0 1 6 19.5V4.5A2 2 0 0 1 8 2.5ZM10.5 5H13.5M10 18.5H14' },
  // backpack: body, flap, handle
  bag: { d: 'M6 9A3 3 0 0 1 9 6H15A3 3 0 0 1 18 9V19A2 2 0 0 1 16 21H8A2 2 0 0 1 6 19ZM9 6V4.5A1.5 1.5 0 0 1 10.5 3H13.5A1.5 1.5 0 0 1 15 4.5V6M6 12H18M10 12V14.5H14V12' },
  // cog: hub and eight teeth
  settings: { d: 'M12 8.5A3.5 3.5 0 1 0 12 15.5A3.5 3.5 0 1 0 12 8.5ZM12 2.5V5.5M12 18.5V21.5M2.5 12H5.5M18.5 12H21.5M5.3 5.3L7.4 7.4M16.6 16.6L18.7 18.7M5.3 18.7L7.4 16.6M16.6 7.4L18.7 5.3' },
  // almond eye with an iris (someone watching)
  eye: { d: 'M2.5 12C5 7.5 8.3 5.5 12 5.5S19 7.5 21.5 12C19 16.5 15.7 18.5 12 18.5S5 16.5 2.5 12ZM12 9A3 3 0 1 0 12 15A3 3 0 1 0 12 9Z' },
  // handset with call waves (someone phoning it in)
  call: { d: 'M5 4.5L8.5 4L10 8L8 9.5C9 11.8 12.2 15 14.5 16L16 14L20 15.5L19.5 19C12 19.5 4.5 12 5 4.5ZM14 3.5A6.5 6.5 0 0 1 20.5 10M14 7A3 3 0 0 1 17 10' },
  // wall-mounted camera
  cctv: { d: 'M3 8.5L15 5L17 10.5L5 14ZM17 8.5L21 7.5V12.5L17.5 11.5M9 13V18H4M4 15.5V20.5' },
  // map pin (waypoint)
  pin: { d: 'M12 21.5C12 21.5 5 14.5 5 9.5A7 7 0 0 1 19 9.5C19 14.5 12 21.5 12 21.5ZM12 7A2.5 2.5 0 1 0 12 12A2.5 2.5 0 1 0 12 7Z' },
  // a reticle (centre on me)
  locate: { d: 'M12 5.5A6.5 6.5 0 1 0 12 18.5A6.5 6.5 0 1 0 12 5.5ZM12 2V5.5M12 18.5V22M2 12H5.5M18.5 12H22M12 10.5A1.5 1.5 0 1 0 12 13.5A1.5 1.5 0 1 0 12 10.5Z' },
  // a list with bullets (legend)
  legend: { d: 'M9 6.5H20M9 12H20M9 17.5H20M4.5 6.5H5M4.5 12H5M4.5 17.5H5' },
  search: { d: 'M10.5 4A6.5 6.5 0 1 0 10.5 17A6.5 6.5 0 1 0 10.5 4ZM15.5 15.5L20.5 20.5' },
  info: { d: 'M12 3A9 9 0 1 0 12 21A9 9 0 1 0 12 3ZM12 11V16.5M12 7.5V8' },
  warning: { d: 'M12 3.5L21.5 20H2.5ZM12 10V14M12 17V17.5' },
  // banknote with a coin mark
  money: { d: 'M2.5 6.5H21.5V17.5H2.5ZM12 9.5A2.5 2.5 0 1 0 12 14.5A2.5 2.5 0 1 0 12 9.5ZM5.5 9.5V14.5M18.5 9.5V14.5' },
  star: { d: 'M12 2.8L14.7 8.6L21 9.3L16.3 13.6L17.6 19.9L12 16.7L6.4 19.9L7.7 13.6L3 9.3L9.3 8.6Z', fill: true },
  heart: { d: 'M12 20C12 20 3.5 14.5 3.5 8.8A4.3 4.3 0 0 1 12 7A4.3 4.3 0 0 1 20.5 8.8C20.5 14.5 12 20 12 20Z', fill: true },
  shield: { d: 'M12 2.8L19.5 5.5V11.5C19.5 16 16.3 19.5 12 21.2C7.7 19.5 4.5 16 4.5 11.5V5.5Z' },
  // clenched fist from the side
  fist: { d: 'M7 9.5V6.5A1.5 1.5 0 0 1 10 6.5V9M10 8.5V5.5A1.5 1.5 0 0 1 13 5.5V9M13 8.5V6A1.5 1.5 0 0 1 16 6V9.5M16 9A1.5 1.5 0 0 1 19 9V14C19 18 16.5 20.5 12.5 20.5C9 20.5 7 18.5 6 15.5L4.5 12A1.5 1.5 0 0 1 7 10.5L8.5 13' },
  // pistol silhouette
  gun: { d: 'M3 7H20.5V11H11L9.5 18H5.5L7 11H3ZM11 11V13.5H13.5' },
  car: { d: 'M3.5 16.5V12.5L5.5 7.5H18.5L20.5 12.5V16.5ZM3.5 12.5H20.5M6 16.5V19M18 16.5V19M6.5 14.2H8M16 14.2H17.5' },
  radio: { d: 'M3.5 9H20.5V19.5H3.5ZM6.5 9L17 4M15.5 12A2.5 2.5 0 1 0 15.5 17A2.5 2.5 0 1 0 15.5 12ZM6.5 12.5H10.5M6.5 15.5H10.5' },
  key: { d: 'M8 9.5A4.5 4.5 0 1 0 8 18.5A4.5 4.5 0 1 0 8 9.5ZM11.2 10.8L20 2M17 5L19.5 7.5M14.5 7.5L16.5 9.5' },
  // two-finger drag (map pan)
  drag: { d: 'M12 3V21M3 12H21M12 3L9.5 5.5M12 3L14.5 5.5M12 21L9.5 18.5M12 21L14.5 18.5M3 12L5.5 9.5M3 12L5.5 14.5M21 12L18.5 9.5M21 12L18.5 14.5' },
  // a keyboard: case, three rows of keys, the space bar (controls / help)
  keyboard: { d: 'M2.5 6H21.5V18H2.5ZM6 9.5H7M9.5 9.5H10.5M13.5 9.5H14.5M17 9.5H18M7.5 12.5H8.5M11.5 12.5H12.5M15.5 12.5H16.5M7.5 15H16.5' },
  // a door left by an arrow (back to the title screen)
  exit: { d: 'M13 4H19V20H13M4 12H14M8 8L4 12L8 16' },
  // --- things you carry and buy (shop rows, inventory cells) ---
  // a knife blade and its handle (melee weapons)
  blade: { d: 'M4 20L7 17M7 17L9 19M7 17L5 15M7 17L19.5 4.5L20 8L9 19' },
  // a burger in a bun (food and drink)
  food: { d: 'M4 11A8 6 0 0 1 20 11ZM3.5 14H20.5M5 17H19A1 1 0 0 1 19 19H5A1 1 0 0 1 5 17Z' },
  // a fish and its tail
  fish: { d: 'M3 12C6 7 12 6.5 16.5 12C12 17.5 6 17 3 12ZM16.5 12L21 8V16ZM7.5 11V11.5' },
  // a cut stone (valuables)
  gem: { d: 'M6.5 4H17.5L21 9L12 20.5L3 9ZM3 9H21M9 4L12 9L15 4M12 9V20.5' },
  // a crate (junk)
  box: { d: 'M3.5 7.5L12 3.5L20.5 7.5V16.5L12 20.5L3.5 16.5ZM3.5 7.5L12 11.5L20.5 7.5M12 11.5V20.5' },
  // an open-ended spanner (tools)
  wrench: { d: 'M14.5 3.5A4.5 4.5 0 0 0 10.5 9.5L3.5 16.5A2 2 0 0 0 6.5 19.5L13.5 12.5A4.5 4.5 0 0 0 19.5 8.5L16.5 9.5L14.5 7.5Z' },
  // a first aid box with a cross (consumables)
  medkit: { d: 'M3.5 7H20.5V19.5H3.5ZM9 7V4.5H15V7M12 10V16.5M8.75 13.25H15.25' },
  // a grenade: body, lever and the pin ring
  grenade: { d: 'M12 8A6 6 0 1 0 12 20A6 6 0 1 0 12 8ZM10 8V5.5H14V8M14 5.5L17.5 4M17.5 2.5A1.5 1.5 0 1 0 17.5 5.5A1.5 1.5 0 1 0 17.5 2.5' },
  // a shirt (outfits)
  shirt: { d: 'M8.5 3.5L3 6.5L5 11L7 10V20.5H17V10L19 11L21 6.5L15.5 3.5C15 5 13.7 6 12 6S9 5 8.5 3.5Z' },
  // a backpack and the locker it goes into: a cabinet with a vent and a handle (stashes)
  locker: { d: 'M5 3H19V21H5ZM8.5 6H15.5M8.5 8.5H15.5M15 13V16' },
  // a cart (shop tab)
  cart: { d: 'M2.5 4H5.5L8 15.5H18.5L20.5 7.5H6.5M9.5 19A1 1 0 1 0 9.5 21A1 1 0 1 0 9.5 19ZM17 19A1 1 0 1 0 17 21A1 1 0 1 0 17 19Z' },
  // a weight (backpack load)
  weight: { d: 'M9.5 7A2.5 2.5 0 1 1 14.5 7M6.5 9H17.5L20 20.5H4Z' },
  // a floppy disk (save)
  save: { d: 'M4 4H17L20 7V20H4ZM8 4V9H15V4M7.5 20V14H16.5V20' },
  // a compass (the Guide)
  guide: { d: 'M12 3A9 9 0 1 0 12 21A9 9 0 1 0 12 3ZM15.5 8.5L13.5 13.5L8.5 15.5L10.5 10.5Z' },
  // a briefcase (Work)
  work: { d: 'M3.5 8H20.5V19H3.5ZM9 8V5.5H15V8M3.5 13H20.5M11 13V15H13V13' },
  // a file with a folded corner and lines (the record)
  record: { d: 'M6 3H14L19 8V21H6ZM14 3V8H19M9 12H16M9 15.5H16M9 18.5H13' },
  // a folded newspaper
  news: { d: 'M4 5H17V19H6A2 2 0 0 1 4 17ZM17 9H20V17A2 2 0 0 1 18 19H17M7 8.5H14M7 12H14M7 15.5H11' },
  // a game pad (the arcade)
  arcade: { d: 'M7 8H17A4 4 0 0 1 21 12V14A3 3 0 0 1 15.8 16L15 15H9L8.2 16A3 3 0 0 1 3 14V12A4 4 0 0 1 7 8ZM7.5 10.5V13.5M6 12H9M15 11.5H15.5M17.5 13H18' },
  // a house (homes)
  home: { d: 'M3.5 11L12 4L20.5 11M6 9V20H18V9M10 20V14H14V20' },
} satisfies Record<string, IconDef>;

export type IconName = keyof typeof ICONS;

/** The <svg> markup for an icon (`size` in CSS px; it inherits the text colour). */
export function icon(name: IconName, size = 20, label?: string): string {
  const def: IconDef = ICONS[name];
  const paint = def.fill ? 'fill="currentColor" stroke="none"' : 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
  const a11y = label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"';
  return `<svg class="ui-icon" width="${size}" height="${size}" viewBox="0 0 24 24" ${a11y}><path d="${def.d}" ${paint}/></svg>`;
}

/** Every number in an icon's path data (the test keeps them on the 24 x 24 grid). */
export function pathNumbers(d: string): number[] {
  return (d.match(/-?\d*\.?\d+/g) ?? []).map(Number);
}
