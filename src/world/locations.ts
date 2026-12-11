/**
 * Interactive locations placed on generated buildings: convenience stores and
 * a bank to rob, a gun store and a car dealership to spend the money in, plus
 * hospital/police station respawn points. Stores and the bank have CCTV.
 */
import { Rng } from '../core/rng';
import type { Building, City, DistrictId } from './city';
import type { InteriorKind } from './interiors';

export type LocationKind = 'store' | 'bank' | 'gunstore' | 'dealership' | 'hospital' | 'police' | 'tackle' | 'pawn' | 'fishmarket' | 'boutique';

export interface GameLocation {
  id: number;
  kind: LocationKind;
  name: string;
  /** Marker on the sidewalk in front of the building. */
  x: number;
  z: number;
  /** Heading facing out of the building towards the street. */
  facing: number;
  radius: number;
  building: Building;
  /** CCTV camera ids watching this location. */
  cameras: number[];
  /** Seconds until the place can be robbed again. */
  cooldown: number;
  /** Robbery progress 0..1 while the player holds E. */
  progress: number;
  /** Added by the shop coverage pass (or a later shop kind), after the original hand-placed set. */
  extra?: boolean;
}

export const ROB_TIME: Partial<Record<LocationKind, number>> = { store: 3.5, bank: 12 };
export const ROB_COOLDOWN: Partial<Record<LocationKind, number>> = { store: 120, bank: 300 };
export const ROB_PAYOUT: Partial<Record<LocationKind, [number, number]>> = { store: [350, 1200], bank: [7000, 9000] };

const STORE_NAMES = ['Sunrise Mart', 'Palm Pantry', 'Night Owl Mart', 'Corner Stop', 'Coral Mart', 'Harbor Quickstop', 'Tidewater 24/7', 'Grachten Market', 'Brug Corner Shop', 'Westgate Grocer', 'The Off-Licence', 'Crest Provisions', 'Dockside Deli'];

export interface Camera {
  id: number;
  locationId: number;
  /** Which ceiling mount of the building (0 = left, 1 = right). */
  mount: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  fov: number; // full cone angle (rad)
  range: number;
  alive: boolean;
}

export const CAMERA_FOV = (110 * Math.PI) / 180;
export const CAMERA_RANGE = 26;

const INTERIOR_FOR: Record<LocationKind, InteriorKind> = {
  store: 'store', bank: 'bank', gunstore: 'gunstore', dealership: 'dealership', hospital: 'hospital', police: 'police',
  // Counter shops: a clerk, shelves and a till.
  tackle: 'store', pawn: 'store', fishmarket: 'store',
  // Clothes shops are boutiques the sim turns into shops (sim constructor), never placed here.
  boutique: 'boutique',
};

/**
 * Choose buildings for the special locations and set their interior type.
 * Marker and camera positions are finalised by City once interiors are furnished.
 */
export function placeLocations(city: City, seed: number): { locations: GameLocation[]; cameras: Camera[] } {
  const rng = new Rng(seed ^ 0x5eed);
  const used = new Set<Building>();
  const out: GameLocation[] = [];
  const cameras: Camera[] = [];
  const add = (kind: LocationKind, name: string, b: Building, camCount: number) => {
    used.add(b);
    b.interior = INTERIOR_FOR[kind];
    const loc: GameLocation = {
      id: out.length, kind, name, x: b.door.x, z: b.door.z, facing: b.door.facing, radius: kind === 'bank' ? 2.2 : 1.8,
      building: b, cameras: [], cooldown: 0, progress: 0,
    };
    out.push(loc);
    for (let m = 0; m < camCount; m++) {
      const cam: Camera = { id: cameras.length, locationId: loc.id, mount: m, x: 0, y: 3.7, z: 0, heading: 0, fov: CAMERA_FOV, range: CAMERA_RANGE, alive: true };
      cameras.push(cam);
      loc.cameras.push(cam.id);
    }
  };
  // The street out front must be open to traffic (not a pedestrian street).
  const onOpenStreet = (b: Building) => {
    const d = b.door;
    return city.isOnRoad(d.x + Math.sin(d.facing) * 8, d.z + Math.cos(d.facing) * 8);
  };
  const pickIn = (districts: DistrictId[], pred: (b: Building) => boolean = () => true): Building | null => {
    const c = city.buildings.filter((b) => districts.includes(b.district) && !used.has(b) && pred(b) && roomy(b) && onOpenStreet(b));
    return c.length ? rng.pick(c) : null;
  };

  // Bank: the largest-footprint downtown tower.
  const downtown = city.buildings.filter((b) => b.district === 'downtown').sort((a, b) => footprint(b) - footprint(a));
  if (downtown.length) add('bank', 'Coastal Reserve Bank', downtown[0], 2);
  const storeDistricts: DistrictId[][] = [['strip'], ['coral'], ['heights'], ['harbor'], ['coral'], ['strip'], ['heights'], ['downtown'], ['canals'], ['canals'], ['westgate'], ['westgate'], ['palmcrest'], ['harbor']];
  storeDistricts.forEach((d, i) => {
    const b = pickIn(d);
    if (b) add('store', STORE_NAMES[i % STORE_NAMES.length], b, 1);
  });
  const gun1 = pickIn(['harbor']);
  if (gun1) add('gunstore', 'Bullseye Arms', gun1, 1);
  const gun2 = pickIn(['strip', 'coral']);
  if (gun2) add('gunstore', 'Bullseye Arms', gun2, 1);
  const dealer = pickIn(['coral', 'heights', 'strip']);
  if (dealer) add('dealership', 'Sunset Motors', dealer, 0);
  const dealer2 = pickIn(['downtown', 'harbor']);
  if (dealer2) add('dealership', 'Prestige Autohaus', dealer2, 0);
  const hosp = pickIn(['coral', 'heights']);
  if (hosp) add('hospital', 'Bayview Medical', hosp, 0);
  // Police stations: every unit is dispatched from one of these.
  const pd = pickIn(['downtown']) ?? pickIn(['coral', 'harbor']);
  if (pd) add('police', 'Precinct 6', pd, 0);
  const pd2 = pickIn(['harbor', 'lantern']);
  if (pd2) add('police', 'Bayside Station', pd2, 0);
  const pd3 = pickIn(['heights', 'coral', 'strip']);
  if (pd3) add('police', 'Hillcrest Station', pd3, 0);
  const pd4 = pickIn(['westgate']);
  if (pd4) add('police', 'Westgate Constabulary', pd4, 0);
  const pd5 = pickIn(['canals']);
  if (pd5) add('police', 'Canal Ring Precinct', pd5, 0);
  const pd6 = pickIn(['palmcrest']);
  if (pd6) add('police', 'Palm Crest Police', pd6, 0);
  const hosp2 = pickIn(['westgate', 'canals']);
  if (hosp2) add('hospital', 'St Wend Infirmary', hosp2, 0);
  const gun3 = pickIn(['westgate']);
  if (gun3) add('gunstore', 'Bullseye Arms', gun3, 1);
  const dealer3 = pickIn(['palmcrest']);
  if (dealer3) add('dealership', 'Crest Motor Gallery', dealer3, 0);

  // The city is ~2 km across: fill the gaps so every part of it has its shops (farthest-point coverage,
  // deterministic and with no Rng draws, so everything picked above stays exactly as it was).
  const firstExtra = out.length;
  const eligible = city.buildings.filter((b) => roomy(b) && onOpenStreet(b));
  const pts: number[] = [];
  const bd = city.bounds;
  for (let x = bd.minX + 20; x < bd.maxX; x += COVER_STEP) {
    for (let z = bd.minZ + 20; z < bd.maxZ; z += COVER_STEP) if (x < city.coastX(z) - 5) pts.push(x, z);
  }
  const cover = (kind: LocationKind, target: number, max: number, name: (n: number) => string, cams: number) => {
    const n = pts.length / 2;
    const best = new Float64Array(n).fill(Infinity);
    for (const l of out) {
      if (l.kind !== kind) continue;
      for (let i = 0; i < n; i++) best[i] = Math.min(best[i], Math.hypot(pts[i * 2] - l.x, pts[i * 2 + 1] - l.z));
    }
    for (let added = 0; added < max; added++) {
      let wi = -1;
      for (let i = 0; i < n; i++) if (wi < 0 || best[i] > best[wi]) wi = i;
      if (wi < 0 || best[wi] <= target) return;
      const px = pts[wi * 2], pz = pts[wi * 2 + 1];
      let pick: Building | null = null;
      let pd = Infinity;
      for (const b of eligible) {
        if (used.has(b)) continue;
        const d = Math.hypot(b.door.x - px, b.door.z - pz);
        if (d < pd) { pd = d; pick = b; }
      }
      if (!pick) return;
      add(kind, name(added), pick, cams);
      const l = out[out.length - 1];
      for (let i = 0; i < n; i++) best[i] = Math.min(best[i], Math.hypot(pts[i * 2] - l.x, pts[i * 2 + 1] - l.z));
      // A point we can't get closer to (deep in a park, out on a lake) mustn't keep pulling shops in.
      if (Math.hypot(l.x - px, l.z - pz) > target) best[wi] = 0;
    }
  };
  cover('gunstore', GUNSTORE_REACH, 14, () => 'Bullseye Arms', 1);
  cover('store', STORE_REACH, 40, (k) => STORE_NAMES[(k + 3) % STORE_NAMES.length], 1);
  cover('dealership', DEALER_REACH, 6, (k) => (k % 2 === 0 ? 'Sunset Motors' : 'Prestige Autohaus'), 0);

  // Bait & tackle by the water (the docks, the canals, the river, the lakes, the Wharf), pawn shops in the
  // rougher streets, and the Wharf fish market. Picked last so nothing above moves.
  const tackle: [DistrictId[], string][] = [
    [['harbor'], 'Bayside Bait & Tackle'], [['canals'], 'The Tackle Box'], [['westgate'], 'Riverbank Bait'],
    [['palmcrest'], 'Crest Angler'], [['strip'], 'Hook, Line & Sinker'],
  ];
  for (const [d, n] of tackle) {
    const b = pickIn(d);
    if (b) add('tackle', n, b, 0);
  }
  const pawn: [DistrictId[], string][] = [
    [['harbor'], 'Second Chance Pawn'], [['lantern', 'coral'], 'Gold & Loan'], [['westgate'], 'Brass Tag Pawnbrokers'],
    [['canals'], 'Lucky Loans'], [['downtown', 'heights'], 'Corner Pawn'], [['strip', 'coral'], 'Ace Pawn & Swap'],
  ];
  for (const [d, n] of pawn) {
    const b = pickIn(d);
    if (b) add('pawn', n, b, 1);
  }
  const market = pickIn(['strip']);
  if (market) add('fishmarket', 'Wharf Fish Market', market, 0);
  for (let i = firstExtra; i < out.length; i++) out[i].extra = true;
  // Wend General, the hospital campus landmark (last, so nothing above moves).
  for (const l of city.landmarks) if (l.kind === 'hospital') add('hospital', l.name, city.buildings[l.building], 0);
  return { locations: out, cameras };
}

/** Grid spacing of the coverage points. */
const COVER_STEP = 40;
/** A gun store within this of (nearly) anywhere on land. */
export const GUNSTORE_REACH = 500;
/** A corner shop within this. */
export const STORE_REACH = 300;
/** A car dealership within this. */
export const DEALER_REACH = 750;

function roomy(b: Building): boolean {
  const w = b.box.maxX - b.box.minX;
  const d = b.box.maxZ - b.box.minZ;
  // (The civic landmarks are what they are: never a shop.)
  return Math.min(w, d) > 9 && footprint(b) > 150 && b.landmark === undefined;
}

function footprint(b: Building): number {
  return (b.box.maxX - b.box.minX) * (b.box.maxZ - b.box.minZ);
}

export const ARMOR_PRICE = 650;
export const ARMOR_AMOUNT = 100;
