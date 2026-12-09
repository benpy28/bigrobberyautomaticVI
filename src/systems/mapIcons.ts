/**
 * Which places the minimap shows, and how far out. Pure (no DOM) so it can be tested.
 *
 *  - Places inside the minimap's circle are drawn where they are.
 *  - Places just beyond the edge (up to RIM_RANGE) show as a small symbol on the rim,
 *    and only the nearest of each kind, so the rim never fills up.
 *  - Everything further away is hidden: the full map (M) shows the whole city.
 */
export type MapIconKind = 'store' | 'bank' | 'gunstore' | 'dealership' | 'hospital' | 'police' | 'home' | 'metro' | 'military';

/** The map symbol for a location: the smaller counter shops (tackle, pawn, fish market) share the shop symbol. */
export function iconFor(kind: string): MapIconKind {
  return kind === 'tackle' || kind === 'pawn' || kind === 'fishmarket' ? 'store' : (kind as MapIconKind);
}

export interface MapPlace {
  kind: MapIconKind;
  x: number;
  z: number;
  /** Greyed out (e.g. a store that was just robbed). */
  dim?: boolean;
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
};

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
