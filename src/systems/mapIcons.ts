/**
 * Which places the minimap shows, and how far out. Pure (no DOM) so it can be tested.
 *
 *  - Places inside the minimap's circle are drawn where they are.
 *  - Places just beyond the edge (up to RIM_RANGE) show as a small symbol on the rim,
 *    and only the nearest of each kind, so the rim never fills up.
 *  - Everything further away is hidden: the full map (M) shows the whole city.
 */
export type MapIconKind =
  | 'store' | 'bank' | 'gunstore' | 'dealership' | 'hospital' | 'police' | 'home' | 'metro' | 'military'
  | 'tackle' | 'pawn' | 'fishmarket' | 'boutique' | 'den' | 'chop' | 'race' | 'heist';

/** Every kind, in legend order. */
export const ICON_KINDS: readonly MapIconKind[] = [
  'store', 'bank', 'gunstore', 'dealership', 'boutique', 'tackle', 'pawn', 'fishmarket', 'hospital', 'police', 'home', 'metro',
  'den', 'chop', 'race', 'heist', 'military',
];

/** The map symbol for a location kind (every location kind has its own). */
export function iconFor(kind: string): MapIconKind {
  return kind as MapIconKind;
}

export interface MapPlace {
  kind: MapIconKind;
  x: number;
  z: number;
  /** Greyed out (e.g. a store that was just robbed). */
  dim?: boolean;
  /** Its name (a waypoint set on it is called this). */
  name?: string;
  /** An activity's place (tracking.ts ref): picking it on the map tracks the activity. */
  ref?: string;
}

export interface ShownPlace extends MapPlace {
  dist: number;
  /** Beyond the minimap edge: draw small, pinned to the rim. */
  onRim: boolean;
}

/** Metres beyond which a place is not on the minimap at all. */
export const RIM_RANGE = 230;

export const ICON_COLOR: Record<MapIconKind, string> = {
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
};

export const ICON_LABEL: Record<MapIconKind, string> = {
  store: 'Store / fuel',
  bank: 'Bank',
  gunstore: 'Gun store',
  dealership: 'Car dealer',
  hospital: 'Hospital',
  police: 'Police station',
  home: 'Your home',
  metro: 'Metro',
  military: 'Army base (no entry)',
  tackle: 'Bait & tackle',
  pawn: 'Pawn shop',
  fishmarket: 'Fish market',
  boutique: 'Clothes shop',
  den: 'Contract den',
  chop: 'Chop shop',
  race: 'Race meet (night)',
  heist: 'Heist target',
};

/** Screen-space hit test for the full map: the place nearest (sx, sy) within `r` pixels, or null. */
export function pickPlace<T extends { x: number; y: number }>(items: readonly T[], sx: number, sy: number, r: number): T | null {
  let best: T | null = null;
  let bd = r;
  for (const p of items) {
    const d = Math.hypot(p.x - sx, p.y - sy);
    if (d <= bd) {
      bd = d;
      best = p;
    }
  }
  return best;
}

/** Full-map legend layout: rows per column so the legend fits `height` pixels. */
export function legendColumns(count: number, height: number, row: number): { perCol: number; cols: number } {
  const perCol = Math.max(1, Math.min(count, Math.floor(height / row)));
  return { perCol, cols: Math.ceil(count / perCol) };
}

/** The places to draw on a minimap of radius `range` metres around (px, pz). */
export function nearbyPlaces(places: readonly MapPlace[], px: number, pz: number, range: number, rimRange = RIM_RANGE): ShownPlace[] {
  const inside: ShownPlace[] = [];
  const rim = new Map<MapIconKind, ShownPlace>();
  for (const p of places) {
    const d = Math.hypot(p.x - px, p.z - pz);
    if (d <= range) inside.push({ ...p, dist: d, onRim: false });
    else if (d <= rimRange) {
      const best = rim.get(p.kind);
      if (!best || d < best.dist) rim.set(p.kind, { ...p, dist: d, onRim: true });
    }
  }
  // A kind already visible inside the circle doesn't also need a rim marker.
  const shownKinds = new Set(inside.map((p) => p.kind));
  const out = inside.concat([...rim.values()].filter((p) => !shownKinds.has(p.kind)));
  // Far ones first, so the nearest is drawn on top.
  return out.sort((a, b) => b.dist - a.dist);
}

/** Full-map view: zoom (pixels per metre) clamped between fitting the whole city and close-up. */
export function clampMapZoom(zoom: number, fit: number): number {
  return Math.max(fit, Math.min(fit * 8, zoom));
}
