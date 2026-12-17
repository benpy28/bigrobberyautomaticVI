/**
 * Lived-in rooms: the second pass of furnishing, on top of `furnish()` (interiors.ts) and the civic halls'
 * `landmarkInterior()`. Reception and waiting areas, desks with monitors, kitchens, beds and wardrobes,
 * racking with pallets, display cases, notice boards, screens, plants, bins and the like.
 *
 * Pure and deterministic: its own Rng stream per building (`dressSeed`), never the main one, so the rest
 * of the city, the spawns and every test stay the same. Big pieces (`collide`) become furniture solids the
 * sim collides with (the city keeps them in `city.dressed`); everything else is render-only and is never
 * stored: the renderers call `city.dressing(i)` for a room's pieces when they build it, which runs the same
 * pass again over the same inputs (the room's furniture before dressing), so both sides agree.
 *
 * Every piece is checked before it goes in (`fits`): inside the room, clear of every piece of furniture
 * already there (same height band), and floor pieces clear of the places the game uses: the door corridor
 * (straight on to the counter, the line raid guards stand on), the machines and where you stand at them,
 * the clerk and the counter front, the safe, the bed side, a den handler's spot, the gun locker, and the
 * nine room points police raid teams and customers use (`roomSpots`). A piece that doesn't fit is left out.
 */
import type { AABB } from '../core/math';
import { Rng } from '../core/rng';
import { CEILING, DOOR_WIDTH, localBox, type Frame, type InteriorKind, type Solid } from './interiors';
import { innerBlocks, planSpots, PART, type FloorPlan, type PlanRect, type PlanRoom } from './floorPlan';

/** Which way a piece's front faces: towards the door, the back wall, the left (-u) or right (+u) wall. */
export type Face = 'door' | 'back' | 'left' | 'right';

export type Look =
  | 'plant' | 'tree' | 'sofa' | 'armchair' | 'chair' | 'chairRow' | 'table2' | 'table4' | 'diningSet' | 'coffeeTable'
  | 'workstation' | 'reception' | 'cabinet' | 'filing' | 'bookshelf' | 'shelving' | 'wardrobe' | 'nightstand'
  | 'bed' | 'hospitalBed' | 'curtain' | 'ivStand' | 'wheelchair' | 'trolley' | 'kitchen' | 'wallCab' | 'fridge'
  | 'tv' | 'screen' | 'board' | 'whiteboard' | 'menu' | 'picture' | 'mirror' | 'sign' | 'clock' | 'sconce'
  | 'rug' | 'decal' | 'floorLamp' | 'bin' | 'boxes' | 'printer' | 'cooler' | 'coatRack' | 'bench' | 'stool'
  | 'highTable' | 'speaker' | 'poolTable' | 'booth' | 'grill' | 'hood' | 'backBar' | 'glassCase' | 'rail'
  | 'mannequin' | 'changing' | 'rack' | 'pallets' | 'drums' | 'tyres' | 'workbench' | 'forklift' | 'lockers'
  | 'flag' | 'judgeBench' | 'witnessBox' | 'lectern' | 'railing' | 'kiosk' | 'ticketMachine' | 'departures'
  | 'hoop' | 'concession' | 'shopfront' | 'directory' | 'rods' | 'iceBed' | 'guitars' | 'stretch' | 'cell'
  | 'ballot' | 'ropePosts' | 'sanitizer' | 'extinguisher' | 'mirrorBall' | 'laptopDesk'
  // The Strip's club (stripClub.ts): a low stage with two chrome poles, bottle shelves behind the bar.
  | 'stage' | 'bottles'
  // Rooms of a floor plan (floorPlan.ts): bathrooms, a home's lobby, columns, small wall pieces.
  | 'toilet' | 'basin' | 'bathtub' | 'shower' | 'towelRail' | 'stairs' | 'lift' | 'mailboxes' | 'column' | 'wallShelf'
  | 'plaque' | 'shoeRack' | 'dresser' | 'console' | 'radiator' | 'sideTable' | 'single' | 'deskLamp';

/** One piece of dressing, in the room's frame (u along the front wall, d inward; y above the floor). */
export interface Piece {
  look: Look;
  /** Centre on the floor plan. */
  u: number;
  d: number;
  /** Size in the piece's own frame: width across its front, depth front to back, height. */
  w: number;
  dep: number;
  h: number;
  /** Bottom above the floor (wall-mounted and hung pieces). */
  y0: number;
  face: Face;
  color: number;
  /** Lit (screens, signs, menu boards). */
  glow: number;
  /** A solid the sim collides with. */
  collide: boolean;
  /** Clutter: left out on Low / Phone, drawn only near the camera on Ultra. */
  small: boolean;
  /** Per-piece variation for the renderers. */
  seed: number;
  /** A look's style (pictures: abstract / landscape / photo / poster / map / botanical / lines / seascape / skyline;
   *  rugs: medallion / stripes / kilim / checks / plain / speckle), picked per room. */
  variant?: number;
}

/** How many styles pictures and rugs come in (renderers: interiorsHD's art and rug patterns). */
export const ART_STYLES = 9;
export const RUG_STYLES = 6;

export interface DressInput {
  kind: InteriorKind;
  frame: Frame;
  base: number;
  building: number;
  seed: number;
  /** The room's furniture before dressing (furnish, the landmark hall, the safe): pieces keep clear of it. */
  existing: readonly Solid[];
  /** A counter shop's trade (they all use the store room) or a civic hall. */
  variant?: DressVariant;
  /** Dev: told why each piece that didn't fit was left out. */
  debug?: (look: Look, why: string) => void;
  /** The ground floor's rooms (floorPlan.ts); `frame` is then its first room, `whole` the whole floor. */
  plan?: FloorPlan;
  whole?: Frame;
}

export type DressVariant = 'tackle' | 'pawn' | 'fishmarket' | 'cityhall' | 'courthouse' | 'station' | 'arena' | 'mall' | 'hospital'
  // The Strip's club lounge (stripClub.ts).
  | 'lounge';

export interface Dressing {
  pieces: Piece[];
  /** One solid per colliding piece (in `pieces` order). */
  solids: Solid[];
}

/** The room's own stream: never the city's main Rng. */
export function dressSeed(citySeed: number, building: number): number {
  return (Math.imul(citySeed | 0, 0x9e3779b1) ^ Math.imul(building + 1, 0x85ebca6b) ^ 0x2d1e55) >>> 0;
}

/** The nine spots police raid teams sweep and customers stand on (search.ts `roomPoints`, same maths). */
export function roomSpots(f: Frame): { u: number; d: number }[] {
  const out: { u: number; d: number }[] = [];
  for (const dd of [0.3, 0.6, 0.88]) for (const uu of [-0.32, 0, 0.32]) out.push({ u: f.width * uu, d: Math.max(1.5, Math.min(f.depth - 1.2, f.depth * dd)) });
  return out;
}

/** Where furnish() puts the counter, the clerk behind it and the interaction marker in front of it. */
export function counterLine(f: Frame): { counterD: number; clerkD: number; markerD: number } {
  const counterD = Math.min(f.depth * 0.55, f.depth - 2.4);
  return { counterD, clerkD: Math.min(counterD + 1.1, f.depth - 0.6), markerD: Math.max(2.2, counterD - 1.2) };
}

const COUNTER_KINDS = new Set<InteriorKind>(['store', 'bank', 'gunstore', 'dealership', 'hospital', 'police', 'office', 'boutique']);
const SAFE_KINDS = new Set<InteriorKind>(['office', 'apartment', 'warehouse', 'police']);
const MACHINE_KINDS = new Set<InteriorKind>(['store', 'bank', 'office', 'hospital', 'police', 'diner', 'club', 'warehouse', 'dealership']);

/** A place the game uses, kept clear of floor pieces: a circle or a rectangle in room coordinates. */
interface Zone { u: number; d: number; r: number; hu: number; hd: number }

/** Is the local rectangle clear of the zone? */
function clearOf(z: Zone, u0: number, u1: number, d0: number, d1: number): boolean {
  if (z.r > 0) {
    const cu = Math.max(u0, Math.min(z.u, u1));
    const cd = Math.max(d0, Math.min(z.d, d1));
    return (cu - z.u) ** 2 + (cd - z.d) ** 2 >= z.r * z.r;
  }
  return u1 <= z.u - z.hu || u0 >= z.u + z.hu || d1 <= z.d - z.hd || d0 >= z.d + z.hd;
}

interface Rect { u0: number; u1: number; d0: number; d1: number; y0: number; y1: number }

const WOOD = [0x6b4a32, 0x8a6a4a, 0xa47c55, 0x3a2e26, 0xc8a878];
const UPHOLSTERY = [0x3c5068, 0x6b6b6b, 0x4f6b58, 0x7a4a3a, 0x2b3a55, 0x8a7a68, 0x5a3e5a];
const ART = [0xe63946, 0x457b9d, 0xf4a261, 0x2a9d8f, 0xe9c46a, 0x8338ec, 0x3a86ff, 0x606c38, 0xbc6c25];
const BOX = [0xb08d5a, 0xa47c48, 0xc4a070];

export function dressRoom(inp: DressInput): Dressing {
  const { kind, frame: f, base, building, variant } = inp;
  const W = f.width;
  const D = f.depth;
  const pieces: Piece[] = [];
  const solids: Solid[] = [];
  if (W < 3 || D < 3) return { pieces, solids };
  const rng = new Rng(dressSeed(inp.seed, building));
  const plan = inp.plan && inp.plan.rooms.length ? inp.plan : null;
  const whole = inp.whole ?? f;
  const ceil = plan ? plan.ceiling : CEILING;
  const home = kind === 'apartment' && !!plan;
  /** The room being dressed (the first room unless a plan room is being done). */
  let RB: PlanRect = { u0: -W / 2, u1: W / 2, d0: 0, d1: D };
  /** Rooms carved out of the one being dressed (a shower room in a corner): nothing goes there. */
  let forbid: PlanRect[] = [];
  const hall = variant === 'cityhall' || variant === 'courthouse' || variant === 'station' || variant === 'arena' || variant === 'mall' || (variant === 'hospital' && W > 40);

  // What's there already, in room coordinates (rugs and floor decals take no room).
  const occ: Rect[] = [];
  const toLocal = (b: AABB, y0: number, y1: number): Rect => {
    const a = local(f, b.minX, b.minZ);
    const c = local(f, b.maxX, b.maxZ);
    return { u0: Math.min(a.u, c.u), u1: Math.max(a.u, c.u), d0: Math.min(a.d, c.d), d1: Math.max(a.d, c.d), y0: y0 - base, y1: y1 - base };
  };
  for (const s of inp.existing) {
    if (s.kind !== 'furniture') continue;
    const r = toLocal(s.box, s.minY, s.maxY);
    if (r.y1 - r.y0 <= 0.05 && r.y0 < 0.06) continue;
    occ.push(r);
  }
  // The partitions (and their lintels).
  const walls: Rect[] = plan ? plan.walls.map((w) => ({ u0: w.u0, u1: w.u1, d0: w.d0, d1: w.d1, y0: w.y0, y1: w.y1 })) : [];

  // Places the game uses.
  const zones: Zone[] = [];
  const zoneName: string[] = [];
  const circle = (u: number, d: number, r: number, name = 'spot') => (zoneName.push(name), zones.push({ u, d, r, hu: 0, hd: 0 }));
  const rect = (u: number, d: number, hu: number, hd: number, name = 'area') => (zoneName.push(name), zones.push({ u, d, r: 0, hu, hd }));
  const { counterD, clerkD, markerD } = counterLine(f);
  const corr = home ? 2.2 : Math.max(3.2, markerD + 1.1);
  rect(0, corr / 2, hall ? 1.6 : 1.25, corr / 2, 'corridor');
  if (hall) rect(0, 3.4, 3.4, 3.4, 'hallDoor');
  if (W > 6.4 && MACHINE_KINDS.has(kind)) for (const s of [-1, 1]) rect(s * (W / 2 - 1.6), 1.05, 0.75, 1.05, 'machine');
  if (COUNTER_KINDS.has(kind)) {
    circle(0, clerkD, 0.85, 'clerk');
    circle(0, markerD, 0.95, 'marker');
  }
  if (!home) roomSpots(f).forEach((p, i) => circle(p.u, p.d, 0.85, `room${i}`));
  if (SAFE_KINDS.has(kind)) {
    if (plan?.safe) circle(plan.safe.u, plan.safe.d, 0.6, 'safe');
    else circle(-W / 2 + 0.9, D - 0.9, 1.0, 'safe');
  }
  // Doors, the other rooms' spots (raids sweep every room), the bed side, a home's front door.
  /** Zones that wall pieces keep off too (door openings): index from here on. */
  const tallFrom = zones.length;
  // The street door itself (a picture or a board on the front wall was hung across the opening).
  rect(0, 0.4, DOOR_WIDTH / 2 + 0.15, 0.4, 'streetDoor');
  if (plan) {
    for (const dr of plan.doors) {
      if (dr.closed) continue;
      // The opening and a step either side of it.
      if (dr.alongU) rect(dr.u, dr.d, dr.w / 2 + 0.12, PART / 2 + 0.85, 'door');
      else rect(dr.u, dr.d, PART / 2 + 0.85, dr.w / 2 + 0.12, 'door');
    }
    if (plan.staffDoor !== null) rect(plan.staffDoor, D, 0.6, 1.0, 'staffDoor');
  }
  const tallTo = zones.length;
  if (plan) {
    planSpots(plan).forEach((p, i) => {
      if (p.room === 0 && !home) return; // the first room's are the nine above
      circle(p.u, p.d, 0.65, `plan${i}`);
    });
    if (plan.bedSide) circle(plan.bedSide.u, plan.bedSide.d, 0.45, 'bedside');
    // Keep the closed doors (other flats) clear on the lobby side.
    for (const dr of plan.doors) if (dr.closed) rect(dr.u, dr.alongU ? dr.d - 0.5 : dr.d, dr.alongU ? dr.w / 2 + 0.1 : 0.5, dr.alongU ? 0.5 : dr.w / 2 + 0.1, 'closedDoor');
  }
  if (kind === 'diner') circle(W / 2 - 1.3, Math.max(2.5, D - 2.6), 0.9, 'handler');
  if (kind === 'club') circle(-W / 2 + 1.4, D * 0.5, 0.9, 'handler');
  if (kind === 'gunstore') rect(W / 2 - 0.9, D * 0.35, 0.9, 0.95, 'locker');

  const placed: Rect[] = [];
  // What a piece in the room being dressed can meet (a piece stays in RB, gaps are at most 0.55 m):
  // the whole lists for the first room, the ones near RB for each plan room (a big flat has ~40 walls).
  let wallsIn = walls;
  let occIn = occ;
  let placedIn = placed;
  /** The zones that reach into a plan room being dressed (null: all of them). */
  let zonesIn: number[] | null = null;
  const zoneNear = (z: Zone) => {
    const eu = z.r > 0 ? z.r : z.hu;
    const ed = z.r > 0 ? z.r : z.hd;
    return z.u + eu > RB.u0 && z.u - eu < RB.u1 && z.d + ed > RB.d0 && z.d - ed < RB.d1;
  };
  const nearRB = (o: Rect) => o.u1 > RB.u0 - 0.6 && o.u0 < RB.u1 + 0.6 && o.d1 > RB.d0 - 0.6 && o.d0 < RB.d1 + 0.6;
  /** Pieces put in unchecked (`force`): the last check never takes them out. */
  const forced = new Set<number>();
  const overlaps = (r: Rect, list: Rect[], pad: number): boolean => {
    for (const o of list) {
      if (r.y1 <= o.y0 || r.y0 >= o.y1) continue;
      if (r.u1 <= o.u0 - pad || r.u0 >= o.u1 + pad || r.d1 <= o.d0 - pad || r.d0 >= o.d1 + pad) continue;
      return true;
    }
    return false;
  };
  /** Room for a piece (local rectangle and height band)? */
  let why = '';
  const fits = (r: Rect, floor: boolean, flat: boolean, gap = 0.03): boolean => {
    if (r.u0 < RB.u0 + 0.01 || r.u1 > RB.u1 - 0.01 || r.d0 < RB.d0 + 0.01 || r.d1 > RB.d1 - 0.01 || r.y1 > ceil + 0.001) return (why = 'room'), false;
    for (const k of forbid) if (r.u0 < k.u1 && r.u1 > k.u0 && r.d0 < k.d1 && r.d1 > k.d0) return (why = 'inner room'), false;
    if (flat) {
      for (const o of placedIn) if (o.y1 - o.y0 <= 0.05 && r.y1 > o.y0 && r.y0 < o.y1 && r.u1 > o.u0 && r.u0 < o.u1 && r.d1 > o.d0 && r.d0 < o.d1) return false;
      return true;
    }
    if (floor) {
      if (zonesIn) {
        for (const i of zonesIn) if (!clearOf(zones[i], r.u0, r.u1, r.d0, r.d1)) return (why = zoneName[i]), false;
      } else for (let i = 0; i < zones.length; i++) if (!clearOf(zones[i], r.u0, r.u1, r.d0, r.d1)) return (why = zoneName[i]), false;
    }
    if (!floor && r.y0 < 2.4) {
      for (let i = tallFrom; i < tallTo; i++) if ((!zonesIn || zoneNear(zones[i])) && !clearOf(zones[i], r.u0, r.u1, r.d0, r.d1)) return (why = zoneName[i]), false;
    }
    if (overlaps(r, wallsIn, 0)) return (why = 'wall'), false;
    if (overlaps(r, occIn, gap)) return (why = 'furniture'), false;
    if (overlaps(r, placedIn, gap)) return (why = 'placed'), false;
    return true;
  };

  interface Opt {
    y0?: number;
    glow?: number;
    collide?: boolean;
    small?: boolean;
    /** How far it may move to find room (see put). */
    slide?: number;
    /** Room to leave round it (an aisle to the next table). */
    gap?: number;
    /** A style (pictures, rugs: `Piece.variant`). */
    variant?: number;
    /** Goes in where asked, unchecked (the bed on the plan's spot: the game's own place for it). */
    force?: boolean;
  }
  const SLIDES = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.6, -1.6];
  /**
   * Put a piece if it fits; true if it went in. `slide`: how far (m) it may move to find room, along the
   * wall it's against (wall pieces: 1.6 by default) or across the room (free pieces: none by default).
   */
  const put = (look: Look, u: number, d: number, w: number, dep: number, h: number, face: Face, color: number, o: Opt = {}): boolean => {
    const side = face === 'left' || face === 'right';
    const hu = (side ? dep : w) / 2;
    const hd = (side ? w : dep) / 2;
    const y0 = o.y0 ?? 0;
    const flat = h <= 0.05 && y0 < 0.06;
    const floor = !flat && y0 < 0.3;
    const seed = rng.int(0, 0x7fffffff);
    // Against a side wall it slides along d, against the front or back wall along u.
    const atSide = Math.abs(u - hu - RB.u0) < 0.05 || Math.abs(u + hu - RB.u1) < 0.05;
    const atEnd = d - hd < RB.d0 + 0.05 || d + hd > RB.d1 - 0.05;
    const slide = o.slide ?? (atSide || atEnd ? 1.6 : 0);
    for (const k of SLIDES) {
      if (Math.abs(k) > slide + 1e-6) continue;
      const pu = atSide || !atEnd ? u : u + k;
      const pd = atSide || !atEnd ? d + k : d;
      const r: Rect = { u0: pu - hu, u1: pu + hu, d0: pd - hd, d1: pd + hd, y0, y1: y0 + h };
      if (!o.force && !fits(r, floor, flat, o.gap)) continue;
      placed.push(r);
      if (placedIn !== placed) placedIn.push(r);
      const collide = o.collide ?? (floor && !o.small);
      const pc: Piece = { look, u: pu, d: pd, w, dep, h, y0, face, color, glow: o.glow ?? 0, collide, small: o.small ?? false, seed };
      if (o.variant !== undefined) pc.variant = o.variant;
      if (o.force) forced.add(pieces.length);
      pieces.push(pc);
      if (collide) solids.push({ box: localBox(f, pu, pd, hu, hd), minY: base + y0, maxY: base + y0 + h, kind: 'furniture', building, color, glow: 0, collide: true });
      return true;
    }
    inp.debug?.(look, why);
    return false;
  };
  // Against a wall: the piece's back to the wall, `along` = position along that wall.
  const onLeft = (look: Look, d: number, w: number, dep: number, h: number, color: number, o: Opt = {}) => put(look, -W / 2 + dep / 2 + 0.02, d, w, dep, h, 'right', color, o);
  const onRight = (look: Look, d: number, w: number, dep: number, h: number, color: number, o: Opt = {}) => put(look, W / 2 - dep / 2 - 0.02, d, w, dep, h, 'left', color, o);
  const onBack = (look: Look, u: number, w: number, dep: number, h: number, color: number, o: Opt = {}) => put(look, u, D - dep / 2 - 0.02, w, dep, h, 'door', color, o);
  const onFront = (look: Look, u: number, w: number, dep: number, h: number, color: number, o: Opt = {}) => put(look, u, dep / 2 + 0.02, w, dep, h, 'back', color, o);
  const onSide = (s: number, look: Look, d: number, w: number, dep: number, h: number, color: number, o: Opt = {}) => (s < 0 ? onLeft : onRight)(look, d, w, dep, h, color, o);
  /** Run pieces along a side wall from d0 to d1, `step` apart. */
  const alongSide = (_s: number, d0: number, d1: number, step: number, fn: (d: number, i: number) => void) => {
    let i = 0;
    for (let d = d0; d <= d1; d += step) fn(d, i++);
  };
  const pick = <T,>(a: readonly T[]): T => rng.pick(a);
  const plantAt = (u: number, d: number, big = false) => put(big ? 'tree' : 'plant', u, d, big ? 0.9 : 0.5, big ? 0.9 : 0.5, big ? rng.range(2.2, 2.8) : rng.range(1.0, 1.6), 'door', 0x3a6b35);
  /** Wall art: pictures along both side walls where there's room (legacy ones are skipped by the overlap test). */
  const art = (n: number, y0 = 1.45) => {
    for (const s of [-1, 1]) for (let k = 0; k < n; k++) {
      const d = D * (0.2 + (0.65 * (k + 0.5)) / n) + rng.range(-0.4, 0.4);
      const w = rng.range(0.5, 1.0);
      onSide(s, 'picture', d, w, 0.04, w * rng.range(0.7, 1.1), pick(ART), { y0, variant: rng.int(0, ART_STYLES - 1) });
    }
  };
  const bins = (n: number) => {
    for (let k = 0; k < n; k++) {
      const s = k % 2 ? 1 : -1;
      onSide(s, 'bin', rng.range(1.2, D - 1.2), 0.32, 0.32, 0.45, pick([0x2b2d42, 0x6b7280, 0x2f6b3a]), { small: true });
    }
  };
  /**
   * The Strip's club: a low stage with two chrome poles (lit edge), bottle shelves over the bar,
   * stools along it, booths and small tables with chairs, a curtained VIP corner with a sofa, a coat check
   * by the door and neon over it all. Every piece goes where it fits (put); the people are clubRun.ts.
   */
  function lounge(): void {
    const velvet = 0x5a0f2a;
    // The stage: out in the room between the spots people use, first place it fits.
    const sw = Math.min(2.6, W * 0.22);
    for (const [u, d] of [[0.17, 0.45], [-0.17, 0.45], [0.17, 0.74], [-0.17, 0.74], [0.17, 0.2], [-0.17, 0.2]]) {
      if (put('stage', u * W, d * D, sw, 1.9, 0.4, 'door', 0x1c1220, { slide: 0.5 })) break;
    }
    onLeft('bottles', D * 0.5, Math.min(3.2, D * 0.5), 0.28, 1.0, 0x2a1d18, { y0: 1.35 });
    // (the bar's counter stands BAR_SHIFT further out: stripClub.ts shiftClubBar)
    for (let d = D * 0.3; d < D * 0.72; d += 0.75) put('stool', -W / 2 + 2.25, d, 0.4, 0.4, 0.75, 'right', 0xb0121f, { small: true });
    // Booths along the back wall, small tables for two out in the room.
    for (const s of [-1, 1]) put('booth', s * (W / 2 - 1.9), D - 0.75, 1.4, 1.2, 1.2, 'left', velvet, { slide: 0.6 });
    for (const [u, d] of [[0.16, 0.3], [-0.16, 0.3], [0.16, 0.6], [-0.16, 0.6], [0.36, 0.75], [-0.36, 0.45]]) {
      put('table2', u * W, d * D, 0.75, 1.5, 0.74, 'door', 0x111111, { gap: 0.4, slide: 0.4 });
    }
    // The VIP corner: a curtain across a back corner, a sofa behind it, a sign over it.
    if (onBack('sofa', W / 2 - 1.5, 2.0, 0.85, 0.85, velvet, { slide: 0.4 })) {
      put('curtain', W / 2 - 1.5, D - 1.55, 2.6, 0.05, 2.4, 'door', 0x7a0f2e, { collide: false, slide: 0.3 });
      put('sign', W / 2 - 1.5, D - 1.6, 0.9, 0.04, 0.35, 'door', 0xffd166, { y0: 2.6, glow: 1.4 });
    }
    // Coat check by the door (left wall), with a neon strip.
    onLeft('concession', 1.2, 1.4, 0.55, 1.05, 0x2a1d2e);
    for (const s of [-1, 1]) onSide(s, 'sign', D * 0.78, 1.4, 0.04, 0.14, s < 0 ? 0xff2fa8 : 0x18f0ff, { y0: 2.9, glow: 1.5 });
    for (const s of [-1, 1]) onSide(s, 'sconce', D * 0.6, 0.25, 0.15, 0.3, 0xffb0d8, { y0: 1.9, small: true });
  }

  if (hall && variant) {
    civicHall(variant);
    return done();
  }

  switch (kind) {
    case 'hospital': {
      // Waiting area: rows of linked seats along the left wall facing the right, a TV above the far wall.
      const seat = pick([0x2a9d8f, 0x3d7ea6, 0x5b8e7d]);
      alongSide(-1, 2.6, counterD - 1.2, 2.4, (d) => onLeft('chairRow', d, 2.2, 0.62, 0.85, seat));
      if (W > 9) for (let d = 2.8; d < counterD - 1.4; d += 2.6) put('chairRow', -W / 2 + 2.6, d, 2.2, 0.62, 0.85, 'left', seat);
      put('coffeeTable', -W / 2 + 1.35, counterD - 1.0, 0.9, 0.5, 0.42, 'right', 0x8a6a4a, { small: true });
      onRight('screen', counterD * 0.5, 1.3, 0.08, 0.75, 0x16171a, { y0: 2.0, glow: 1 });
      onLeft('board', counterD * 0.5, 1.4, 0.04, 0.9, 0xc9a66b, { y0: 1.35 });
      onRight('sanitizer', 2.2, 0.15, 0.12, 0.3, 0xf2f2f0, { y0: 1.2, small: true });
      onLeft('wheelchair', counterD - 0.6, 0.65, 0.9, 0.95, 0x2b2d42, { small: true });
      // Hanging direction signs over the counter.
      put('sign', 0, counterD - 0.1, Math.min(2.4, W - 2), 0.06, 0.35, 'door', 0x2a7fd4, { y0: 3.1, glow: 1.2 });
      // Behind the desk: records shelving, a printer, a nurse's chair.
      onBack('shelving', -W / 2 + 1.0, 1.8, 0.45, 2.0, 0xd9dde3);
      onBack('filing', W / 2 - 1.6, 0.5, 0.6, 1.3, 0xc8ccd2);
      put('printer', W / 2 - 0.5, counterD + 1.3, 0.6, 0.55, 1.0, 'left', 0xe8e8e6, { small: true });
      put('chair', 1.5, counterD + 0.95, 0.5, 0.5, 0.9, 'door', 0x2a9d8f, { small: true });
      // Treatment bays at the back: beds with curtains, drip stands, a trolley.
      if (D - clerkD > 3.4) {
        for (const s of [-1, 1]) {
          // Head to the side wall in the back corners, a curtain on a rail in front, a drip stand.
          const u = s * (W / 2 - 1.07);
          if (put('hospitalBed', u, D - 0.55, 1.0, 2.1, 0.95, s < 0 ? 'right' : 'left', 0xf1efe9, { slide: 0 })) {
            put('curtain', u, D - 1.2, 2.2, 0.05, 2.3, 'door', 0x9fd3c7, { collide: false, slide: 0 });
            put('ivStand', s * (W / 2 - 0.25), D - 1.45, 0.35, 0.35, 1.9, 'door', 0xc0c4c8, { small: true, slide: 0 });
          }
        }
        put('trolley', 0, D - 0.5, 0.8, 0.5, 1.0, 'door', 0xd9dde3, { small: true });
      }
      onRight('extinguisher', D - 0.6, 0.2, 0.18, 0.55, 0xc1121f, { y0: 0.3, small: true });
      art(1, 1.5);
      bins(2);
      break;
    }
    case 'diner': {
      // The kitchen line along the back wall behind the bar: griddle, fryers, range and an extractor hood;
      // menu boards either side of the sign, a back-bar with the coffee and pies.
      const lw = W - 1.4;
      put('grill', 0, D - 0.27, lw, 0.45, 0.95, 'door', 0xb8bcc0, { collide: false });
      put('hood', 0, D - 0.3, lw, 0.55, 0.55, 'door', 0xc0c4c8, { y0: 2.15 });
      for (const s of [-1, 1]) put('menu', s * Math.min(W / 2 - 1.2, 3.2), D - 0.04, 1.5, 0.04, 0.6, 'door', 0x1a1a1a, { y0: 2.75, glow: 1 });
      // More booths down both side walls, tables for two and four in the middle.
      const seat = pick([0xb0121f, 0x1f6f78, 0xd9a21b]);
      for (const s of [-1, 1]) alongSide(s, 7.8, D - 3.4, 2.6, (d) => put('booth', s * (W / 2 - 1.1), d, 1.4, 1.0, 1.2, 'door', seat, { gap: 0.2, slide: 0.6 }));
      // Tables between the corridor, the booths and the spots people stand on, an aisle round each.
      const us = [0.2 + 0.16 * W, 0.32 * W, 0];
      for (let d = 2.8; d < D - 2.6; d += 2.0) {
        for (const u0 of us) for (const s of u0 ? [-1, 1] : [1]) {
          const t = 0xe9e2d2;
          if (!put('table4', s * u0, d, 1.5, 1.6, 0.78, 'door', t, { gap: 0.55, slide: 0.4 })) put('table2', s * u0, d, 0.75, 1.5, 0.78, 'door', t, { gap: 0.55, slide: 0.4 });
        }
      }
      onFront('board', -W / 2 + 2.6, 0.9, 0.05, 1.1, 0x2a2a2a, { y0: 1.3 }); // specials chalkboard
      onRight('coatRack', 1.9, 0.45, 0.45, 1.8, 0x3a2e26, { small: true });
      onLeft('screen', D * 0.5, 1.1, 0.08, 0.65, 0x16171a, { y0: 2.0, glow: 1 });
      onRight('clock', D * 0.45, 0.4, 0.05, 0.4, 0x222222, { y0: 2.6, small: true });
      art(2, 1.55);
      bins(1);
      break;
    }
    case 'store': {
      storeShop();
      break;
    }
    case 'bank': {
      // Queue posts before the counter, loan desks down both sides, a lounge, screens and plants.
      for (let k = -1; k <= 1; k++) put('ropePosts', k * 2.6, counterD - 1.9, 2.4, 0.3, 1.0, 'door', 0xc9b27c, { collide: false, small: true });
      for (const s of [-1, 1]) {
        alongSide(s, 4.0, counterD - 3.5, 3.4, (d) => {
          if (put('workstation', s * (W / 2 - 1.3), d, 1.5, 0.8, 0.76, s < 0 ? 'right' : 'left', 0x5b3c26)) put('chair', s * (W / 2 - 2.35), d, 0.5, 0.5, 0.9, s < 0 ? 'left' : 'right', 0x2b3a55);
        });
      }
      put('sofa', -W / 2 + 0.55, 2.8, 2.0, 0.9, 0.85, 'right', 0x5b3c26);
      put('armchair', W / 2 - 0.55, 2.8, 0.9, 0.85, 0.85, 'left', 0x5b3c26);
      for (const s of [-1, 1]) onSide(s, 'screen', counterD * 0.5, 1.4, 0.08, 0.8, 0x16171a, { y0: 2.1, glow: 1 });
      for (const s of [-1, 1]) plantAt(s * (W / 2 - 0.6), counterD - 1.0, true);
      onBack('filing', W / 2 - 1.5, 1.0, 0.6, 1.3, 0x6b7280);
      onBack('filing', W / 2 - 2.6, 1.0, 0.6, 1.3, 0x6b7280);
      for (let k = 0; k < 4; k++) put('workstation', -W / 2 + 2.2 + k * 2.4, clerkD + 1.6, 1.5, 0.8, 0.76, 'door', 0x5b3c26);
      onFront('board', W / 2 - 3.2, 1.0, 0.04, 1.4, 0xe9e2d2, { y0: 0.9 });
      art(2, 1.6);
      bins(2);
      break;
    }
    case 'gunstore': {
      // Glass cases of handguns along the left, a target-poster wall, ear defenders, stacked ammo crates.
      alongSide(-1, D * 0.7, D - 1.2, 1.8, (d) => onLeft('glassCase', d, 1.6, 0.6, 1.0, 0x2e2f33));
      for (const s of [-1, 1]) put('glassCase', s * Math.min(W / 2 - 1.6, 3.0), counterD - 1.9, 1.6, 0.6, 1.0, 'door', 0x2e2f33);
      onRight('board', D * 0.62, 2.0, 0.04, 1.2, 0xe8e2d0, { y0: 1.2 });
      onRight('boxes', D * 0.8, 0.8, 0.6, 0.9, 0x4b5320, { small: true });
      onFront('rail', W / 2 - 2.8, 1.4, 0.5, 1.5, 0x4b5320);
      put('bench', -W / 2 + 2.0, 2.4, 1.6, 0.45, 0.45, 'right', 0x3a2e26);
      onFront('flag', -W / 2 + 2.3, 0.5, 0.3, 2.4, 0x2b3a55, { collide: false, small: true });
      onBack('lockers', W / 2 - 1.2, 1.2, 0.5, 2.0, 0x4a5340);
      art(1, 1.6);
      bins(1);
      break;
    }
    case 'dealership': {
      // Sales desks with chairs down the sides, a customer lounge, screens showing the range, a tyre stack.
      for (const s of [-1, 1]) {
        alongSide(s, D * 0.62, D - 1.6, 3.0, (d) => {
          if (put('workstation', s * (W / 2 - 1.2), d, 1.6, 0.8, 0.76, s < 0 ? 'right' : 'left', 0xf3f3f1)) {
            put('chair', s * (W / 2 - 2.3), d - 0.4, 0.5, 0.5, 0.9, s < 0 ? 'left' : 'right', 0x1f2328);
            put('chair', s * (W / 2 - 2.3), d + 0.4, 0.5, 0.5, 0.9, s < 0 ? 'left' : 'right', 0x1f2328);
          }
        });
      }
      put('sofa', -W / 2 + 0.55, D * 0.62 - 1.6, 2.0, 0.9, 0.85, 'right', 0x1f2328);
      put('coffeeTable', -W / 2 + 1.6, D * 0.62 - 1.6, 1.0, 0.55, 0.42, 'right', 0x3a2e26, { small: true });
      for (const s of [-1, 1]) onSide(s, 'screen', D * 0.35, 2.2, 0.08, 1.2, 0x16171a, { y0: 1.8, glow: 1.2 });
      onBack('tyres', -W / 2 + 0.6, 0.8, 0.8, 1.1, 0x1a1a1a, { small: true });
      for (const s of [-1, 1]) plantAt(s * (W / 2 - 0.6), D - 0.6, true);
      art(1, 1.7);
      bins(1);
      break;
    }
    case 'police': {
      // Public side: a bench row, wanted posters, flags. Behind the desk: the duty office (desks,
      // filing, a water cooler, an evidence shelf) and a holding cell in a back corner.
      onLeft('chairRow', Math.max(2.8, counterD * 0.45), 2.2, 0.62, 0.85, 0x2b3a55);
      onRight('board', counterD * 0.5, 1.6, 0.04, 1.0, 0xc9a66b, { y0: 1.3 });
      for (const s of [-1, 1]) put('flag', s * 2.0, counterD - 0.15, 0.5, 0.3, 2.4, 'door', s < 0 ? 0x1e3a8a : 0xf2f2f0, { collide: false, small: true });
      for (let k = 0; k < 3; k++) put('workstation', -W / 2 + 1.6 + k * 2.4, D - 2.2, 1.5, 0.8, 0.76, 'door', 0x9aa3ad);
      onBack('filing', -W / 2 + 0.4, 0.6, 0.6, 1.3, 0x6b7280);
      onRight('cooler', D - 1.6, 0.4, 0.4, 1.3, 0xd9dde3);
      onRight('shelving', D - 3.0, 1.6, 0.5, 2.0, 0x5a5e62);
      put('cell', W / 2 - 1.4, D - 1.2, 2.4, 2.0, 2.4, 'back', 0x5a5e62);
      onFront('board', -W / 2 + 2.6, 1.0, 0.04, 0.7, 0x1e3a8a, { y0: 1.4 });
      onRight('clock', counterD + 1.0, 0.4, 0.05, 0.4, 0x222222, { y0: 2.6, small: true });
      art(1, 1.6);
      bins(2);
      break;
    }
    case 'club': {
      // Lounge seating down the right wall, high tables with stools, speaker stacks either side of the
      // DJ, a mirror ball, neon art and a cloakroom counter by the door.
      const leather = pick([0x2a1a2e, 0x1a1a1a, 0x3a1424]);
      alongSide(1, 2.6, D - 2.6, 2.6, (d) => onRight('sofa', d, 2.2, 0.9, 0.85, leather));
      alongSide(1, 2.6, D - 2.6, 2.6, (d) => put('coffeeTable', W / 2 - 1.5, d, 0.9, 0.5, 0.42, 'left', 0x111111, { small: true }));
      for (const s of [-1, 1]) put('speaker', s * 2.1, D - 0.5, 0.7, 0.6, 1.6, 'door', 0x111111);
      for (let d = 3.0; d < D - 3; d += 2.6) {
        const u = -W / 2 + 2.6;
        if (put('highTable', u, d, 0.7, 0.7, 1.1, 'door', 0x111111)) for (const e of [-1, 1]) put('stool', u, d + e * 0.65, 0.4, 0.4, 0.75, 'door', 0x18f0ff, { small: true });
      }
      put('mirrorBall', 0, D * 0.5, 0.5, 0.5, 0.9, 'door', 0xdddddd, { y0: CEILING - 1.0, small: true });
      for (const s of [-1, 1]) onSide(s, 'sign', D * 0.25, 1.6, 0.04, 0.9, pick([0xff2fa8, 0x18f0ff, 0xb44dff]), { y0: 1.6, glow: 1.3 });
      onFront('ropePosts', W / 2 - 2.8, 2.4, 0.3, 1.0, 0xc9a45c, { collide: false, small: true });
      if (variant === 'lounge') lounge();
      art(1, 1.7);
      break;
    }
    case 'office': {
      // Lobby: armchairs and a low table, a water cooler, the company sign behind reception. Office floor:
      // filing along the walls, a copier, a whiteboard, a meeting table, bins.
      put('armchair', -W / 2 + 0.5, 3.0, 0.9, 0.85, 0.85, 'right', pick(UPHOLSTERY));
      put('armchair', -W / 2 + 0.5, 4.1, 0.9, 0.85, 0.85, 'right', pick(UPHOLSTERY));
      put('coffeeTable', W / 2 - 2.0, 3.8, 0.6, 1.1, 0.42, 'left', 0x3a2e26, { small: true });
      put('sign', 0, counterD + 0.2, Math.min(2.6, W - 3), 0.06, 0.4, 'door', pick([0x2a7fd4, 0x2a9d8f, 0xe76f51]), { y0: 2.8, glow: 1.1 });
      onRight('cooler', counterD - 1.6, 0.4, 0.4, 1.3, 0xd9dde3);
      alongSide(-1, counterD + 1.5, D - 1.4, 1.2, (d) => onLeft('filing', d, 0.5, 0.6, 1.3, 0x6b7280));
      onRight('printer', D - 2.2, 0.8, 0.65, 1.05, 0xe8e8e6);
      onRight('whiteboard', counterD + 2.5, 1.8, 0.05, 1.0, 0xf6f6f4, { y0: 1.0 });
      onBack('bookshelf', W / 2 - 1.2, 1.0, 0.35, 2.0, 0x6b4a32);
      onLeft('clock', 2.0, 0.4, 0.05, 0.4, 0x222222, { y0: 2.6, small: true });
      plantAt(-W / 2 + 0.5, counterD - 0.8);
      art(2, 1.55);
      bins(3);
      break;
    }
    case 'apartment': {
      if (home) break; // room by room below
      // A home: a kitchen run with a fridge along the back wall, a dining table, an armchair by the sofa,
      // nightstands and a wardrobe by the bed, a desk with a laptop, a coat rack and shoes by the door,
      // a bookshelf, plants, a mirror and pictures.
      const kw = Math.min(2.8, W / 2 - 2.2);
      if (onBack('kitchen', -W / 2 + 2.2 + kw / 2, kw, 0.6, 0.92, 0xdedede, { slide: 0 })) onBack('wallCab', -W / 2 + 2.2 + kw / 2, kw, 0.35, 0.7, 0xdedede, { y0: 1.55, slide: 0 });
      onBack('fridge', -W / 2 + 2.6 + kw, 0.7, 0.7, 1.85, pick([0xe8e8e6, 0xc0c4c8, 0x2b2b2b]), { slide: 0.8 });
      put('diningSet', -W / 4 - 0.2, D * 0.74, 1.4, 1.9, 0.76, 'door', pick(WOOD), { slide: 0.8 });
      onLeft('armchair', D * 0.45, 0.85, 0.85, 0.85, pick(UPHOLSTERY));
      put('rug', W / 4, D - 1.8, 2.8, 2.4, 0.01, 'door', pick([0x7f5539, 0x6d597a, 0x264653, 0xb56576]));
      for (const s of [-1, 1]) put('nightstand', W / 4 + s * 1.3, D - 0.25, 0.45, 0.4, 0.55, 'door', 0x6b4a32, { slide: 0.3 });
      onRight('wardrobe', D - 1.0, 1.2, 0.6, 2.1, pick([0xf2f0ea, 0x6b4a32, 0x3a2e26]));
      if (onRight('laptopDesk', D * 0.5 + 1.0, 1.2, 0.6, 0.76, pick(WOOD))) put('chair', W / 2 - 1.0, D * 0.5 + 1.0, 0.48, 0.5, 0.9, 'right', 0x2a2a2a, { small: true, slide: 0.8 });
      onLeft('coatRack', 1.5, 0.45, 0.45, 1.8, 0x3a2e26, { small: true });
      onRight('boxes', 2.8, 0.6, 0.35, 0.2, 0x3a3a3a, { small: true }); // shoes
      onFront('bookshelf', -W / 2 + 2.0, 1.0, 0.35, 1.9, pick(WOOD));
      put('plant', -W / 2 + 0.4, D * 0.45 - 1.0, 0.5, 0.5, 1.3, 'door', 0x3a6b35, { slide: 0.8 });
      onFront('mirror', W / 2 - 2.2, 0.6, 0.04, 1.6, 0xc0c4c8, { y0: 0.4 });
      onLeft('clock', D * 0.55, 0.35, 0.05, 0.35, 0x222222, { y0: 2.3, small: true });
      art(2, 1.5);
      bins(1);
      break;
    }
    case 'warehouse': {
      // Pallet racking in rows with aisles, pallets on the floor, drums, a forklift, a workbench, the
      // site office corner, floor markings and safety kit.
      const rack = 3.6;
      for (let u = -W / 2 + 2.2; u < W / 2 - 3; u += 4.6) {
        for (let d = D * 0.45; d < D - 2.4; d += 2.9) put('rack', u, d, 2.7, 1.1, rack, 'right', 0x2a5ea8);
      }
      for (let k = 0; k < 6; k++) put('pallets', rng.range(-W / 2 + 2, W / 2 - 2), rng.range(4, D * 0.42), 1.2, 1.0, pick([0.8, 1.3, 1.8]), 'door', pick(BOX));
      for (let k = 0; k < 2; k++) put('drums', rng.range(-W / 2 + 1, W / 2 - 1), rng.range(3, D - 2), 1.2, 0.6, 0.9, 'door', pick([0x2b5d8a, 0xb0121f, 0x2f6b3a]));
      put('forklift', W / 2 - 4.5, D * 0.3, 1.2, 2.4, 2.1, 'door', 0xe0a400);
      onLeft('workbench', 5.0, 2.0, 0.8, 0.95, 0x6b7280);
      onLeft('shelving', 7.2, 1.8, 0.5, 2.0, 0x5a5e62);
      put('workstation', W / 2 - 1.2, 3.4, 1.4, 0.8, 0.76, 'left', 0x9aa3ad);
      onRight('filing', 4.6, 0.5, 0.6, 1.3, 0x6b7280);
      onFront('board', -W / 2 + 3.4, 1.2, 0.04, 0.8, 0xe0a400, { y0: 1.4 });
      onBack('decal', 0, Math.min(6, W - 4), 0.3, 0.01, 0xf2c12e, { y0: 0 });
      for (let d = 4; d < D - 2; d += 6) put('decal', -W / 2 + 4.2, d, 0.12, 4.5, 0.01, 'door', 0xf2c12e);
      onBack('tyres', W / 2 - 1.5, 0.8, 0.8, 1.2, 0x1a1a1a, { small: true });
      for (const s of [-1, 1]) onSide(s, 'extinguisher', D * 0.5, 0.2, 0.18, 0.55, 0xc1121f, { y0: 0.3, small: true });
      onLeft('coatRack', 2.6, 0.45, 0.45, 1.8, 0xe0a400, { small: true });
      break;
    }
    case 'boutique': {
      // More rails and shelving with folded stock, a mirror, changing rooms in a back corner, an ottoman,
      // a jewellery case and plants.
      alongSide(1, D * 0.55, D - 2.0, 1.8, (d) => onRight('shelving', d, 1.6, 0.45, 2.1, 0xf3e9d2));
      for (let k = 0; k < 2; k++) put('rail', -W / 2 + 2.4, D * 0.62 + k * 1.9, 1.4, 0.5, 1.45, 'right', 0xd0d0d0);
      put('changing', -W / 2 + 0.7, D - 0.7, 1.3, 1.3, 2.2, 'right', pick([0x6d597a, 0x264653, 0x9c4a3c]));
      put('changing', -W / 2 + 2.1, D - 0.7, 1.3, 1.3, 2.2, 'door', pick([0x6d597a, 0x264653, 0x9c4a3c]));
      onBack('mirror', W / 2 - 1.6, 0.8, 0.05, 1.8, 0xc0c4c8, { y0: 0.2 });
      put('stool', 0, D * 0.78, 0.9, 0.5, 0.45, 'door', 0xc9a7f5);
      put('glassCase', W / 2 - 2.6, counterD - 1.6, 1.4, 0.6, 1.0, 'door', 0xf3e9d2);
      for (const s of [-1, 1]) plantAt(s * (W / 2 - 0.5), counterD + 0.2);
      art(1, 1.8);
      break;
    }
  }
  if (plan) dressPlan(plan);
  return done();

  /**
   * Last check: everything a person could walk to from the door before (the counter, the clerk, the room
   * points, machines, the safe, the bed, a handler) must still be reachable. Where a piece closed the way
   * (a shelf in the gap beside a counter), the piece nearest the place cut off goes, until all are back.
   */
  function done(): Dressing {
    const band = (y0: number, y1: number) => y1 > 0.2 && y0 < 1.8;
    const before: Rect[] = [];
    for (const s of inp.existing) if (s.kind === 'furniture' && s.collide && band(s.minY - base, s.maxY - base)) before.push(toLocal(s.box, s.minY, s.maxY));
    for (const w of walls) if (band(w.y0, w.y1)) before.push(w);
    const keys: { u: number; d: number; r?: number }[] = home ? [] : [...roomSpots(f)];
    if (COUNTER_KINDS.has(kind)) keys.push({ u: 0, d: markerD }, { u: 0, d: clerkD });
    if (W > 6.4 && MACHINE_KINDS.has(kind)) keys.push({ u: -(W / 2 - 1.6), d: 1.4 }, { u: W / 2 - 1.6, d: 1.4 });
    if (SAFE_KINDS.has(kind)) keys.push(plan?.safe ?? { u: -W / 2 + 0.9, d: D - 0.9 });
    if (plan) {
      // The plan's own spots: within reach (0.9 m), not just in the room.
      for (const p of planSpots(plan)) keys.push({ u: p.u, d: p.d, r: 0.9 });
      if (plan.bedSide) keys.push({ ...plan.bedSide, r: 0.9 });
      if (plan.home) keys.push({ ...plan.home, r: 0.9 });
    } else if (kind === 'apartment') keys.push({ u: W / 4 - 1.7, d: D - 1.8 });
    if (kind === 'diner') keys.push({ u: W / 2 - 1.3, d: Math.max(2.5, D - 2.6) });
    if (kind === 'club') keys.push({ u: -W / 2 + 1.4, d: D * 0.5 });
    // the pieces that block a walker, with their solids
    const mine: { piece: number; solid: number; r: Rect }[] = [];
    let si = 0;
    pieces.forEach((p, i) => {
      if (!p.collide) return;
      const { hu, hd } = pieceHalf(p);
      const r: Rect = { u0: p.u - hu, u1: p.u + hu, d0: p.d - hd, d1: p.d + hd, y0: p.y0, y1: p.y0 + p.h };
      if (band(r.y0, r.y1) && !forced.has(i)) mine.push({ piece: i, solid: si, r });
      else if (band(r.y0, r.y1)) before.push(r);
      si++;
    });
    if (!mine.length) return { pieces, solids };
    // The whole floor (the plan's rooms share the first room's origin).
    const GW = plan ? whole.width : W;
    const GD = plan ? whole.depth : D;
    const free0 = freeGrid(GW, GD, before);
    // Usually nothing is cut off: one flood with everything in settles it.
    const gAll = reachGrid(GW, GD, freeGrid(GW, GD, mine.map((m) => m.r), free0));
    if (keys.every((k) => reachedNear(gAll, GW, k.u, k.d, k.r ?? 1.3))) return { pieces, solids };
    const g0 = reachGrid(GW, GD, free0);
    const need = keys.filter((k) => reachedNear(g0, GW, k.u, k.d, k.r ?? 1.3));
    const dropPiece = new Set<number>();
    const dropSolid = new Set<number>();
    for (let guard = 0; guard <= mine.length; guard++) {
      const live = mine.filter((m) => !dropPiece.has(m.piece));
      const g = reachGrid(GW, GD, freeGrid(GW, GD, live.map((m) => m.r), free0));
      const lost = need.find((k) => !reachedNear(g, GW, k.u, k.d, k.r ?? 1.3));
      if (!lost || !live.length) break;
      let best = live[0];
      let bestD = Infinity;
      for (const m of live) {
        const du = Math.max(m.r.u0 - lost.u, 0, lost.u - m.r.u1);
        const dd = Math.max(m.r.d0 - lost.d, 0, lost.d - m.r.d1);
        if (du * du + dd * dd < bestD) { bestD = du * du + dd * dd; best = m; }
      }
      dropPiece.add(best.piece);
      dropSolid.add(best.solid);
    }
    if (!dropPiece.size) return { pieces, solids };
    return { pieces: pieces.filter((_p, i) => !dropPiece.has(i)), solids: solids.filter((_s, i) => !dropSolid.has(i)) };
  }

  /**
   * The plan's other rooms, each dressed by what it is (a home's rooms all of them): the kitchen, the
   * bathroom, the bedroom round the bed on the plan's own spot, the hall, a study, a lobby with the
   * mailboxes, the stairs and the lift; a shop's stock room, staff room, office, galley and WC. Columns
   * hold up big shop floors. Every piece is kept in its room (RB) and off the doorways (`fits`).
   */
  function dressPlan(pl: FloorPlan): void {
    if (!home) columns(pl);
    pl.rooms.forEach((rm, i) => {
      if (i === 0 && !home) return; // the shop floor: done above
      RB = { u0: rm.u0, u1: rm.u1, d0: rm.d0, d1: rm.d1 };
      forbid = innerBlocks(pl, i);
      wallsIn = walls.filter(nearRB);
      occIn = occ.filter(nearRB);
      placedIn = placed.filter(nearRB);
      zonesIn = [];
      for (let k = 0; k < zones.length; k++) if (zoneNear(zones[k])) zonesIn.push(k);
      const style = rm.seed % ART_STYLES;
      const rug = (rm.seed >>> 4) % RUG_STYLES;
      switch (rm.role) {
        case 'living': living(rm, style, rug); break;
        case 'kitchen': kitchen(rm, true); break;
        case 'bedroom': bedroom(pl, i, rm, style, rug); break;
        case 'bath': bath(rm, false); break;
        case 'wc': bath(rm, true); break;
        case 'hall': hallway(rm, style, rug); break;
        case 'study': study(rm, style); break;
        case 'lobby': lobby(rm, style); break;
        case 'stock': stock(rm); break;
        case 'staff': staffRoom(rm, style); break;
        case 'office': backOffice(rm, style); break;
        case 'galley': galley(rm); break;
        default: break;
      }
    });
    RB = { u0: -W / 2, u1: W / 2, d0: 0, d1: D };
    forbid = [];
    wallsIn = walls;
    occIn = occ;
    placedIn = placed;
    zonesIn = null;
  }

  /** The four walls of the room being dressed: a piece with its back to one, `t` 0..1 along it. */
  type Wall = 'back' | 'left' | 'right' | 'front';
  function wallLen(wl: Wall): number {
    return wl === 'left' || wl === 'right' ? RB.d1 - RB.d0 : RB.u1 - RB.u0;
  }
  function onWall(wl: Wall, look: Look, t: number, w: number, dep: number, h: number, color: number, o: Opt = {}): boolean {
    const len = wallLen(wl);
    const a = Math.max(w / 2 + 0.02, Math.min(len - w / 2 - 0.02, len * t));
    switch (wl) {
      case 'back': return put(look, RB.u0 + a, RB.d1 - dep / 2 - 0.02, w, dep, h, 'door', color, o);
      case 'front': return put(look, RB.u0 + a, RB.d0 + dep / 2 + 0.02, w, dep, h, 'back', color, o);
      case 'left': return put(look, RB.u0 + dep / 2 + 0.02, RB.d0 + a, w, dep, h, 'right', color, o);
      default: return put(look, RB.u1 - dep / 2 - 0.02, RB.d0 + a, w, dep, h, 'left', color, o);
    }
  }
  /** Try each wall (in this order) and a few spots along it; the first that fits. */
  function anyWall(walls: readonly Wall[], look: Look, w: number, dep: number, h: number, color: number, o: Opt = {}, ts = [0.5, 0.25, 0.75, 0.1, 0.9]): Wall | null {
    for (const wl of walls) {
      if (wallLen(wl) < w + 0.1) continue;
      for (const t of ts) if (onWall(wl, look, t, w, dep, h, color, { slide: 0.3, ...o })) return wl;
    }
    return null;
  }
  /** Walls ordered longest first (rugs, sofas), with a seeded tie-break. */
  function wallsBy(longest: boolean): Wall[] {
    const all: Wall[] = ['back', 'left', 'right', 'front'];
    const k = all.map((wl) => ({ wl, v: wallLen(wl) + rng.range(0, 0.3) }));
    k.sort((a, b) => (longest ? b.v - a.v : a.v - b.v));
    return k.map((x) => x.wl);
  }
  function opposite(wl: Wall): Wall {
    return wl === 'back' ? 'front' : wl === 'front' ? 'back' : wl === 'left' ? 'right' : 'left';
  }
  function cu(): number {
    return (RB.u0 + RB.u1) / 2;
  }
  function cd(): number {
    return (RB.d0 + RB.d1) / 2;
  }
  /** The way a piece with its back to this wall faces. */
  function faceOf(wl: Wall): Face {
    return wl === 'back' ? 'door' : wl === 'front' ? 'back' : wl === 'left' ? 'right' : 'left';
  }
  /** A point `off` m out from the middle of a wall (t along it). */
  function offWall(wl: Wall, t: number, off: number): { u: number; d: number } {
    const len = wallLen(wl);
    const a = len * t;
    if (wl === 'back') return { u: RB.u0 + a, d: RB.d1 - off };
    if (wl === 'front') return { u: RB.u0 + a, d: RB.d0 + off };
    if (wl === 'left') return { u: RB.u0 + off, d: RB.d0 + a };
    return { u: RB.u1 - off, d: RB.d0 + a };
  }
  /** Pictures on the walls of the room, one style per room. */
  function roomArt(n: number, style: number, y0 = 1.45): void {
    let k = 0;
    for (const wl of wallsBy(true)) {
      if (k >= n) break;
      const w = rng.range(0.5, 1.0);
      const h = w * rng.range(0.65, 1.15);
      if (anyWall([wl], 'picture', w, 0.04, h, pick(ART), { y0, variant: (style + k) % ART_STYLES }, [0.5, 0.3, 0.7])) k++;
    }
  }
  /** A kitchen run (base units with the sink and hob, wall cupboards over, the fridge at its end). */
  function kitchenRun(walls: readonly Wall[], maxLen: number): Wall | null {
    const col = pick([0xdedede, 0xf2efe6, 0x2f3a45, 0x5b6b5a, 0xc8b89a, 0x1f2a36]);
    for (const wl of walls) {
      const len = Math.min(maxLen, wallLen(wl) - 1.6);
      for (let L = Math.floor(len / 0.6) * 0.6; L >= 1.8; L -= 0.6) {
        for (const t of [0.5, 0.3, 0.7]) {
          if (!onWall(wl, 'kitchen', t, L, 0.62, 0.92, col, { slide: 0.4 })) continue;
          const kp = pieces[pieces.length - 1];
          const side = wl === 'left' || wl === 'right';
          const along = side ? kp.d - RB.d0 : kp.u - RB.u0;
          const len2 = wallLen(wl);
          onWall(wl, 'wallCab', along / len2, L, 0.35, 0.7, col, { y0: 1.5, slide: 0 });
          // The fridge at one end of the run.
          for (const e of [1, -1]) {
            const at = (along + e * (L / 2 + 0.41)) / len2;
            if (onWall(wl, 'fridge', at, 0.7, 0.68, 1.85, pick([0xe8e8e6, 0xc0c4c8, 0x2b2b2b]), { slide: 0 })) break;
          }
          return wl;
        }
      }
    }
    return null;
  }
  /** A table for four with its chairs where it fits, nearest the middle of the room first. */
  function dining(): boolean {
    const col = pick(WOOD);
    const cands: { u: number; d: number }[] = [];
    for (const fu of [0.5, 0.32, 0.68, 0.2, 0.8]) for (const fd of [0.5, 0.32, 0.68, 0.2, 0.8]) cands.push({ u: RB.u0 + (RB.u1 - RB.u0) * fu, d: RB.d0 + (RB.d1 - RB.d0) * fd });
    for (const c of cands) {
      if (put('diningSet', c.u, c.d, 1.4, 1.9, 0.76, 'door', col, { slide: 0, gap: 0.1 })) return true;
      if (put('diningSet', c.u, c.d, 1.4, 1.9, 0.76, 'left', col, { slide: 0, gap: 0.1 })) return true;
    }
    return false;
  }
  function kitchen(rm: PlanRect, table: boolean): void {
    const wl = kitchenRun(wallsBy(true), 3.6);
    if (table) dining();
    if (wl) anyWall([opposite(wl)], 'wallShelf', 0.9, 0.22, 0.3, pick(WOOD), { y0: 1.5, small: true });
    anyWall(['front', 'left', 'right'], 'bin', 0.32, 0.32, 0.5, 0xc0c4c8, { small: true });
    void rm;
  }
  function living(rm: PlanRoom, style: number, rug: number): void {
    if (rm.kitchenette) kitchenRun(['back', 'left', 'right'], 3.0);
    // The sofa against a long wall facing in, the TV on its unit across from it, the coffee table between.
    const upholstery = pick(UPHOLSTERY);
    let sofaWall: Wall | null = null;
    for (const wl of wallsBy(true)) {
      if (wl === 'front' && RB.d0 < 0.05) continue; // the front wall has the street door and windows
      if (anyWall([wl], 'sofa', 2.1, 0.92, 0.85, upholstery, {}, [0.5, 0.35, 0.65])) { sofaWall = wl; break; }
    }
    if (sofaWall) {
      const sp = pieces[pieces.length - 1];
      const tw = opposite(sofaWall);
      const t = sofaWall === 'left' || sofaWall === 'right' ? (sp.d - RB.d0) / wallLen(tw) : (sp.u - RB.u0) / wallLen(tw);
      const tvW = rng.range(1.25, 1.6);
      onWall(tw, 'tv', t, tvW, 0.45, 0.62 + tvW * 0.56, 0x0c0c0d, { glow: 1, slide: 0.8 });
      // Coffee table and rug in the middle of the pair.
      const tvp = pieces[pieces.length - 1];
      const gotTv = tvp.look === 'tv';
      const mu = gotTv ? (sp.u + tvp.u) / 2 : sp.u;
      const md = gotTv ? (sp.d + tvp.d) / 2 : sp.d;
      const side = sofaWall === 'left' || sofaWall === 'right';
      const toward = (a: number, b: number) => Math.sign(b - a) || 1;
      const cu1 = gotTv ? mu : sp.u + (side ? toward(sp.u, cu()) * 1.1 : 0);
      const cd1 = gotTv ? md : sp.d + (side ? 0 : toward(sp.d, cd()) * 1.1);
      put('rug', cu1, cd1, side ? 2.0 : 2.6, side ? 2.6 : 2.0, 0.01, faceOf(sofaWall), pick([0x7f5539, 0x6d597a, 0x264653, 0xb56576, 0x8a7a68, 0x3d5a80]), { variant: rug });
      put('coffeeTable', cu1, cd1, side ? 0.6 : 1.1, side ? 1.1 : 0.6, 0.42, 'door', pick(WOOD), { small: true, slide: 0.3 });
      // An armchair at one end of the sofa, a floor lamp at the other.
      const ends = side ? [{ u: sp.u + toward(sp.u, cu()) * 0.3, d: sp.d + 1.65 }, { u: sp.u + toward(sp.u, cu()) * 0.3, d: sp.d - 1.65 }] : [{ u: sp.u + 1.65, d: sp.d + toward(sp.d, cd()) * 0.3 }, { u: sp.u - 1.65, d: sp.d + toward(sp.d, cd()) * 0.3 }];
      const af: Face = side ? (ends[0].d > sp.d ? 'back' : 'door') : sofaWall === 'back' ? 'door' : 'back';
      if (!put('armchair', ends[0].u, ends[0].d, 0.85, 0.85, 0.85, af, pick(UPHOLSTERY), { slide: 0.3 })) put('floorLamp', ends[0].u, ends[0].d, 0.4, 0.4, 1.6, 'door', 0x222222, { small: true, slide: 0.3 });
      put('floorLamp', ends[1].u, ends[1].d, 0.4, 0.4, 1.6, 'door', 0x222222, { small: true, slide: 0.3 });
    }
    anyWall(wallsBy(false), 'bookshelf', rng.range(0.8, 1.2), 0.34, rng.range(1.7, 2.1), pick(WOOD));
    if (!rm.kitchenette && rng.chance(0.6)) anyWall(wallsBy(true), 'sideTable', 1.2, 0.42, 0.8, pick(WOOD));
    else if (rm.kitchenette) dining();
    for (let k = 0; k < 2; k++) {
      const c = offWall(k ? 'back' : 'front', k ? 0.08 : 0.92, 0.35);
      put('plant', c.u, c.d, 0.5, 0.5, rng.range(0.9, 1.5), 'door', 0x3a6b35, { slide: 0.6 });
    }
    roomArt(rng.int(2, 3), style);
    anyWall(wallsBy(false), 'clock', 0.35, 0.05, 0.35, 0x222222, { y0: 2.25, small: true });
    anyWall(wallsBy(false), 'radiator', 0.9, 0.1, 0.6, 0xf2f2f0, { y0: 0.12, small: true, collide: false });
  }
  /** Find a spot for a bed (not on the plan's spot: a second bedroom). */
  function freeBed(w: number): Piece | null {
    for (const wl of wallsBy(false)) {
      if (wallLen(wl) < w + 1.0) continue;
      for (const t of [0.5, 0.3, 0.7]) {
        const len = 2.05;
        const c = offWall(wl, t, len / 2 + 0.02);
        if (put('bed', c.u, c.d, w, len, 0.55, faceOf(wl), pick([0x6b4a32, 0x3a2e26, 0xe9e4da, 0x5c6670]), { slide: 0 })) return pieces[pieces.length - 1];
      }
    }
    return null;
  }
  function bedroom(pl: FloorPlan, i: number, _rm: PlanRect, style: number, rug: number): void {
    let bp: Piece | null = null;
    if (pl.bed && pl.bed.room === i) {
      const b = pl.bed;
      // The plan's face is where the foot points, as a piece's front.
      put('bed', b.u, b.d, b.w, b.len, 0.55, b.face, pick([0x6b4a32, 0x3a2e26, 0xe9e4da, 0x5c6670]), { force: true, collide: true });
      bp = pieces[pieces.length - 1];
    } else bp = freeBed(rng.chance(0.5) ? 1.4 : 0.95);
    if (bp) {
      // A rug under the foot of the bed, a nightstand either side of the head.
      const side = bp.face === 'left' || bp.face === 'right';
      const back = bp.face === 'door' ? 1 : bp.face === 'back' ? -1 : bp.face === 'right' ? -1 : 1; // the head's side
      const hu = (side ? bp.dep : bp.w) / 2;
      const hd = (side ? bp.w : bp.dep) / 2;
      put('rug', bp.u + (side ? -back * 0.35 : 0), bp.d + (side ? 0 : -back * 0.35), side ? bp.dep * 0.7 : bp.w + 0.9, side ? bp.w + 0.9 : bp.dep * 0.7, 0.01, bp.face, pick([0x7f5539, 0x6d597a, 0x264653, 0xb56576, 0xd8cfc0]), { variant: rug });
      for (const e of [-1, 1]) {
        if (side) put('nightstand', bp.u + back * (hu - 0.22), bp.d + e * (hd + 0.27), 0.45, 0.4, 0.55, bp.face, 0x6b4a32, { slide: 0 });
        else put('nightstand', bp.u + e * (hu + 0.27), bp.d + back * (hd - 0.22), 0.45, 0.4, 0.55, bp.face, 0x6b4a32, { slide: 0 });
      }
      // Art over the bed head.
      const wa = Math.min(1.2, bp.w);
      if (side) put('picture', bp.u + back * (hu + 0.0), bp.d, wa, 0.04, 0.6, bp.face, pick(ART), { y0: 1.25, variant: style, slide: 0 });
      else put('picture', bp.u, bp.d + back * (hd + 0.0), wa, 0.04, 0.6, bp.face, pick(ART), { y0: 1.25, variant: style, slide: 0 });
    }
    anyWall(wallsBy(true), 'wardrobe', rng.range(1.0, 1.6), 0.6, rng.range(2.0, 2.2), pick([0xf2f0ea, 0x6b4a32, 0x3a2e26, 0xd8cfc0]));
    if (rng.chance(0.7)) {
      const wl = anyWall(wallsBy(false), 'dresser', 1.0, 0.45, 0.8, pick(WOOD));
      if (wl) {
        const dp = pieces[pieces.length - 1];
        const t = (wl === 'left' || wl === 'right' ? dp.d - RB.d0 : dp.u - RB.u0) / wallLen(wl);
        onWall(wl, 'mirror', t, 0.6, 0.04, 0.8, 0xc0c4c8, { y0: 1.0, slide: 0 });
      }
    }
    roomArt(1, style + 3);
    put('plant', RB.u0 + 0.35, RB.d1 - 0.35, 0.45, 0.45, 1.0, 'door', 0x3a6b35, { slide: 0.5, small: true });
    anyWall(wallsBy(false), 'radiator', 0.8, 0.1, 0.6, 0xf2f2f0, { y0: 0.12, small: true, collide: false });
  }
  function bath(_rm: PlanRect, wc: boolean): void {
    const tile = pick([0xf2f2f0, 0xe8e2d6, 0xdfe7ea]);
    const walls = wallsBy(true);
    // The bath (or a shower tray) along the longest wall it fits, the toilet, the basin with a mirror.
    if (!wc) {
      if (!anyWall(walls, 'bathtub', 1.7, 0.75, 0.58, tile, { slide: 0.2 }, [0.0, 1.0, 0.5])) anyWall(walls, 'shower', 0.9, 0.9, 2.05, tile, { slide: 0.2 }, [0.0, 1.0, 0.5]);
    }
    anyWall(wallsBy(false), 'toilet', 0.4, 0.66, 0.8, 0xf6f6f4, {}, [0.85, 0.15, 0.5, 0.3, 0.7]);
    const bw = anyWall(walls, 'basin', wc ? 0.45 : 0.6, wc ? 0.35 : 0.46, 0.86, 0xf6f6f4, {}, [0.5, 0.3, 0.7, 0.15, 0.85]);
    if (bw) {
      const bp = pieces[pieces.length - 1];
      const t = (bw === 'left' || bw === 'right' ? bp.d - RB.d0 : bp.u - RB.u0) / wallLen(bw);
      onWall(bw, 'mirror', t, wc ? 0.4 : 0.55, 0.03, 0.7, 0xc0c4c8, { y0: 1.15, slide: 0 });
    }
    if (!wc) {
      anyWall(walls, 'towelRail', 0.6, 0.08, 0.7, 0xcccccc, { y0: 0.7, small: true, collide: false });
      put('rug', cu(), cd(), 0.8, 0.5, 0.01, 'door', pick([0xf1faee, 0x8ecae6, 0xd8cfc0]), { variant: 4 });
    }
  }
  function hallway(_rm: PlanRect, style: number, rug: number): void {
    const len = RB.d1 - RB.d0;
    put('rug', cu(), cd() + 0.2, Math.min(0.8, RB.u1 - RB.u0 - 0.4), Math.max(1.0, len - 1.6), 0.01, 'door', pick([0x7f5539, 0x6d597a, 0x264653, 0xb56576]), { variant: rug === 4 ? 1 : rug });
    anyWall(['left', 'right'], 'coatRack', 0.4, 0.3, 1.8, 0x3a2e26, { small: true, collide: false }, [0.15, 0.3]);
    anyWall(['left', 'right'], 'console', 0.9, 0.3, 0.8, pick(WOOD), { small: true, collide: false }, [0.55, 0.75, 0.4]);
    anyWall(['left', 'right'], 'mirror', 0.5, 0.03, 0.9, 0xc0c4c8, { y0: 1.15, small: true }, [0.55, 0.75, 0.4]);
    anyWall(['right', 'left'], 'shoeRack', 0.7, 0.3, 0.45, pick(WOOD), { small: true, collide: false }, [0.2, 0.35]);
    anyWall(['left', 'right'], 'picture', 0.6, 0.04, 0.5, pick(ART), { y0: 1.5, variant: style }, [0.85, 0.7]);
  }
  function study(_rm: PlanRect, style: number): void {
    const wl = anyWall(wallsBy(true), 'laptopDesk', 1.2, 0.6, 0.76, pick(WOOD));
    if (wl) {
      const dp = pieces[pieces.length - 1];
      const n = wl === 'back' ? -1 : wl === 'front' ? 1 : 0;
      const m = wl === 'left' ? 1 : wl === 'right' ? -1 : 0;
      put('chair', dp.u + m * 0.6, dp.d + n * 0.6, 0.48, 0.5, 0.9, faceOf(opposite(wl)), 0x2a2a2a, { small: true, slide: 0.3 });
    }
    anyWall(wallsBy(false), 'bookshelf', 1.0, 0.34, 2.0, pick(WOOD));
    anyWall(wallsBy(false), 'filing', 0.5, 0.6, 1.0, 0x6b7280);
    roomArt(1, style + 5);
    put('plant', RB.u1 - 0.35, RB.d1 - 0.35, 0.45, 0.45, 1.1, 'door', 0x3a6b35, { slide: 0.5, small: true });
  }
  function lobby(_rm: PlanRect, style: number): void {
    // Stairs up one side wall, the lift door on the other, the mailboxes by the door, a plant, a notice board.
    const s = rng.chance(0.5) ? 1 : -1;
    const stairsW: Wall = s > 0 ? 'right' : 'left';
    const liftW: Wall = s > 0 ? 'left' : 'right';
    onWall(stairsW, 'stairs', 0.55, Math.min(3.2, RB.d1 - RB.d0 - 0.2), 1.1, ceil, 0x9a8f80, { slide: 0.2 });
    onWall(liftW, 'lift', 0.6, 1.1, 0.12, 2.2, 0xb8bcc0, { slide: 0.6, collide: false });
    anyWall(['front'], 'mailboxes', 1.4, 0.3, 0.9, pick([0x8a7a5a, 0x5a6b7a, 0xb8bcc0]), { y0: 0.8, collide: false }, [0.2, 0.8]);
    anyWall(['front', 'back'], 'board', 0.9, 0.04, 0.6, 0xc9a66b, { y0: 1.4, small: true }, [0.85, 0.15, 0.3]);
    anyWall(['back'], 'plaque', 0.5, 0.03, 0.3, 0xc9b27c, { y0: 1.5, small: true }, [0.5, 0.35]);
    put('plant', RB.u0 + 0.45, RB.d0 + 0.45, 0.6, 0.6, 1.4, 'door', 0x3a6b35, { slide: 0.6 });
    put('rug', 0, 0.9, 1.4, 0.9, 0.01, 'back', 0x3a3a3a, { variant: 4 });
    roomArt(1, style);
  }
  function stock(_rm: PlanRect): void {
    for (const wl of wallsBy(true)) {
      const len = wallLen(wl);
      for (let t = 0.2; t < 0.95; t += 1.9 / len) onWall(wl, 'shelving', t, 1.7, 0.5, Math.min(2.2, ceil - 0.3), 0x7a7f86, { slide: 0.2 });
    }
    for (let k = 0; k < 3; k++) put('boxes', cu() + rng.range(-1, 1), cd() + rng.range(-1, 1), 0.7, 0.6, pick([0.6, 1.0]), 'door', pick(BOX), { slide: 0.8, collide: true });
    anyWall(['front'], 'bin', 0.5, 0.5, 0.9, 0x2f6b3a, { small: true });
  }
  function staffRoom(_rm: PlanRect, style: number): void {
    kitchenRun(wallsBy(false), 1.8);
    put('table4', cu(), cd(), 1.5, 1.6, 0.76, 'door', 0xe9e2d2, { slide: 0.6, gap: 0.1 });
    anyWall(wallsBy(true), 'lockers', 1.2, 0.5, 1.9, pick([0x4a5340, 0x5a6b7a, 0x8a8f99]));
    anyWall(wallsBy(true), 'board', 0.9, 0.04, 0.6, 0xc9a66b, { y0: 1.4, small: true });
    roomArt(1, style);
  }
  function backOffice(_rm: PlanRect, style: number): void {
    const wl = anyWall(wallsBy(true), 'workstation', 1.4, 0.75, 0.76, pick(WOOD));
    void wl;
    anyWall(wallsBy(false), 'filing', 0.5, 0.6, 1.3, 0x6b7280);
    anyWall(wallsBy(false), 'bookshelf', 0.9, 0.34, 1.9, pick(WOOD));
    anyWall(wallsBy(true), 'whiteboard', 1.2, 0.04, 0.8, 0xf6f6f4, { y0: 1.1, small: true });
    roomArt(1, style + 2);
    put('plant', RB.u1 - 0.35, RB.d1 - 0.35, 0.45, 0.45, 1.1, 'door', 0x3a6b35, { slide: 0.5, small: true });
  }
  function galley(_rm: PlanRect): void {
    const wl = anyWall(['back'], 'grill', Math.min(3.0, RB.u1 - RB.u0 - 1.2), 0.7, 0.95, 0xb8bcc0, { collide: true });
    if (wl) {
      const gp = pieces[pieces.length - 1];
      put('hood', gp.u, gp.d, gp.w, 0.75, 0.55, 'door', 0xc0c4c8, { y0: 2.1, slide: 0 });
    }
    put('trolley', cu(), cd() - 0.3, 1.6, 0.7, 0.9, 'door', 0xc8ccd2, { slide: 0.6 }); // the steel prep table
    anyWall(['left', 'right', 'front'], 'fridge', 0.8, 0.75, 2.0, 0xc8ccd2);
    anyWall(['left', 'right', 'front'], 'shelving', 1.4, 0.45, 2.0, 0xb8bcc0);
    anyWall(['left', 'right'], 'basin', 0.6, 0.5, 0.9, 0xc0c4c8);
  }
  /** Columns on a big open floor: a grid clear of the counter, the doors and the spots people use. */
  function columns(pl: FloorPlan): void {
    const r0 = pl.rooms[0];
    const w = r0.u1 - r0.u0;
    const dd = r0.d1 - r0.d0;
    if (w < 13 || dd < 12 || kind === 'apartment' || hall || variant === 'lounge') return;
    const nu = Math.max(1, Math.round(w / 7) - 1);
    const nd = Math.max(1, Math.round(dd / 7) - 1);
    const col = pick([0xe9e4da, 0xd6d0c4, 0x8a8f99]);
    for (let a = 1; a <= nu; a++) for (let b = 1; b <= nd; b++) {
      const u = r0.u0 + (w * a) / (nu + 1);
      const d = r0.d0 + (dd * b) / (nd + 1);
      put('column', u, d, 0.4, 0.4, ceil, 'door', col, { slide: 0.5 });
    }
  }

  /** A corner shop (and the bait shop, pawn shop and fish market, which use the same room). */
  function storeShop(): void {
    // Behind the till: tobacco and lottery shelving on the back wall, stock boxes and a mop.
    onBack('shelving', -W / 2 + 1.2, 1.8, 0.45, 2.0, 0xd6d0c4);
    onBack('boxes', W / 2 - 1.0, 1.2, 0.8, 1.2, pick(BOX), { collide: true });
    onBack('boxes', W / 2 - 2.4, 1.0, 0.8, 0.8, pick(BOX), { collide: true });
    put('chair', -1.6, clerkD + 0.1, 0.48, 0.5, 0.9, 'door', 0x2a2a2a, { small: true });
    onRight('bin', D - 2.0, 0.4, 0.4, 0.7, 0xf2c12e, { small: true });
    onRight('board', D * 0.62, 1.2, 0.04, 0.7, 0xe9e2d2, { y0: 1.4 });
    onFront('sign', W / 2 - 3.0, 1.6, 0.05, 0.4, 0xff9f1c, { y0: 2.9, glow: 1.1 });
    onRight('clock', counterD, 0.4, 0.05, 0.4, 0x222222, { y0: 2.6, small: true });
    switch (variant) {
      case 'tackle':
        // Rods on the right wall, a bait fridge, nets and a mounted catch.
        alongSide(1, 2.6, counterD - 1.4, 1.6, (d) => onRight('rods', d, 1.4, 0.3, 2.2, 0x3a2e26));
        onBack('fridge', W / 2 - 3.6, 0.8, 0.7, 1.9, 0xdff7ff, { glow: 0.6 });
        onBack('picture', 0, 1.2, 0.06, 0.45, 0x5a7a6a, { y0: 2.35 });
        onFront('boxes', -W / 2 + 2.6, 1.0, 0.6, 0.7, 0x2f6b3a, { small: true });
        break;
      case 'pawn':
        // Glass cases of jewellery and watches, guitars on the wall, second-hand TVs, a bike.
        alongSide(1, 2.6, counterD - 1.4, 1.9, (d) => onRight('glassCase', d, 1.7, 0.6, 1.0, 0x3a2e26));
        onRight('guitars', counterD + 1.6, 1.8, 0.2, 1.4, 0x6b4a32, { y0: 1.0 });
        onBack('tv', W / 2 - 3.6, 1.2, 0.45, 1.3, 0x0c0c0d, { collide: true });
        onFront('rail', -W / 2 + 2.6, 1.4, 0.5, 1.45, 0xd0d0d0);
        break;
      case 'fishmarket':
        // Ice beds of fish, crates, scales.
        for (const s of [-1, 1]) put('iceBed', s * Math.min(W / 2 - 1.6, 3.2), counterD - 2.2, 2.2, 0.9, 0.95, 'door', 0xe9f5f8);
        alongSide(1, 2.6, counterD - 1.6, 1.6, (d) => onRight('boxes', d, 1.0, 0.6, 0.6, 0x2b5d8a, { collide: true }));
        onBack('stretch', 0, 2.0, 0.05, 0.6, 0x2b5d8a, { y0: 2.2 });
        break;
      default:
        // Corner shop: an ice chest and a chest freezer, a newspaper stand by the door.
        put('fridge', -W / 2 + 1.9, 3.0, 1.4, 0.7, 0.9, 'door', 0xe8f4f8, { glow: 0.4, slide: 1.2 });
        onFront('rail', -W / 2 + 2.6, 0.9, 0.4, 1.2, 0x2a2a2c);
        break;
    }
    bins(1);
  }

  /** The civic halls: big rooms with their own furniture on top of landmarkInterior's columns and benches. */
  function civicHall(k: DressVariant): void {
    switch (k) {
      case 'cityhall': {
        // Information desks, public seating, flags behind, display boards and planters down the walls.
        for (const s of [-1, 1]) put('reception', s * 6, D * 0.45, 4.0, 1.0, 1.1, 'door', 0xe8e2d0);
        for (let r = 0; r < 3; r++) for (const s of [-1, 1]) put('chairRow', s * 12, D * 0.62 + r * 1.3, 4.4, 0.62, 0.85, 'door', 0x6b4f3a);
        for (const s of [-1, 1]) for (let k2 = 0; k2 < 3; k2++) onBack('flag', s * (3 + k2 * 1.2), 0.5, 0.3, 2.8, [0x1e3a8a, 0xf2f2f0, 0xb0121f][k2], { collide: false });
        alongSide(-1, 4, D - 4, 4, (d) => onLeft('board', d, 2.0, 0.06, 1.4, 0x1e3a8a, { y0: 1.0 }));
        for (let u = -W / 2 + 4; u < W / 2 - 4; u += 8) onFront('tree', u, 1.0, 1.0, 2.6, 0x3a6b35);
        for (let u = -W / 2 + 8; u < W / 2 - 8; u += 12) onBack('bench', u, 2.2, 0.5, 0.45, 0x6b4f3a);
        for (let u = -W / 2 + 10; u < W / 2 - 10; u += 20) put('ballot', u, D * 0.25, 2.4, 0.6, 1.3, 'door', 0x6b4f3a);
        put('directory', -8, 7, 1.0, 0.35, 2.0, 'door', 0x2b3a55, { glow: 1 });
        for (const s of [-1, 1]) put('ropePosts', s * 6, D * 0.45 - 1.5, 3.0, 0.3, 1.0, 'door', 0xc9b27c, { collide: false, small: true });
        break;
      }
      case 'courthouse': {
        // The well of the court at the back: the judge's bench, witness box, jury box, counsel tables,
        // a railing with a gate between it and the public benches, flags.
        const jd = D - 1.0;
        put('judgeBench', 0, jd, 5.0, 1.4, 1.4, 'door', 0x5b3c26);
        put('witnessBox', -4.2, jd - 0.4, 1.6, 1.4, 1.15, 'right', 0x5b3c26);
        put('chairRow', 9, D - 2.2, 4.4, 0.62, 0.85, 'left', 0x5b3c26);
        put('chairRow', 10.2, D - 2.2, 4.4, 0.62, 0.85, 'left', 0x5b3c26);
        put('railing', 9.6, D - 4.8, 2.4, 0.2, 1.0, 'door', 0x5b3c26);
        for (const s of [-1, 1]) put('table2', s * 3.0, D * 0.4 + 6.4 + 2.2, 2.4, 1.6, 0.78, 'back', 0x6b4f3a);
        for (const s of [-1, 1]) put('railing', s * 5.2, D * 0.4 + 6.4 + 0.8, 8.0, 0.15, 1.0, 'door', 0x5b3c26);
        put('lectern', 0, D * 0.4 + 6.4 + 2.6, 0.6, 0.5, 1.2, 'back', 0x5b3c26);
        for (const s of [-1, 1]) onBack('flag', s * 3.4, 0.5, 0.3, 3.0, s < 0 ? 0x1e3a8a : 0xf2f2f0, { collide: false });
        onBack('sign', 0, 2.2, 0.08, 1.0, 0xc9b27c, { y0: 2.5, glow: 0.6 });
        put('clock', 6, D - 0.04, 0.6, 0.05, 0.6, 'door', 0x222222, { y0: 3.0, small: true });
        alongSide(-1, 6, D - 6, 6, (d) => onLeft('picture', d, 1.4, 0.05, 1.8, pick(ART), { y0: 1.4 }));
        alongSide(1, 6, D - 8, 6, (d) => onRight('bench', d, 2.4, 0.5, 0.45, 0x5b3c26));
        break;
      }
      case 'station': {
        // Departure boards hung over the concourse, ticket machines along the walls, a newsstand, café
        // tables, bins and luggage trolleys.
        for (let u = -W / 2 + 14; u < W / 2 - 10; u += 22) put('departures', u, D * 0.62, 5.0, 0.25, 1.2, 'door', 0x111111, { y0: 2.8, glow: 1.2 });
        alongSide(-1, 4, D - 4, 2.2, (d) => onLeft('ticketMachine', d, 0.8, 0.5, 1.75, 0x2a7fd4));
        alongSide(1, 4, D - 4, 2.2, (d) => onRight('ticketMachine', d, 0.8, 0.5, 1.75, 0x2a7fd4));
        put('kiosk', -W / 2 + 6, D * 0.25, 2.4, 1.6, 2.4, 'door', 0x1f6f78);
        put('kiosk', W / 2 - 6, D * 0.25, 2.4, 1.6, 2.4, 'door', 0xb0121f);
        for (let u = -W / 2 + 6; u < W / 2 - 6; u += 9) put('table2', u, D * 0.82, 0.8, 1.6, 0.78, 'door', 0xe9e2d2);
        for (let u = -W / 2 + 4; u < W / 2 - 4; u += 7) put('bin', u, D * 0.15, 0.4, 0.4, 0.8, 'door', 0x2b2d42, { small: true });
        for (let k = 0; k < 4; k++) put('trolley', -W / 2 + 10 + k * 1.0, 2.0, 0.6, 1.0, 1.0, 'back', 0xc0c4c8, { small: true });
        put('clock', 0, D - 0.04, 1.2, 0.05, 1.2, 'door', 0x222222, { y0: 2.8 });
        alongSide(-1, 6, D - 6, 10, (d) => onLeft('screen', d, 2.0, 0.1, 1.0, 0x16171a, { y0: 2.4, glow: 1 }));
        break;
      }
      case 'arena': {
        // A court painted on the floor, hoops at both ends, a scoreboard hung over centre court,
        // concession stands by the doors, team banners.
        const cw = Math.min(28, W - 22);
        const cd = Math.min(15, D - 12);
        put('decal', 0, D * 0.5, cw, cd, 0.01, 'door', 0xc8873a);
        for (const s of [-1, 1]) put('hoop', s * (cw / 2 - 0.4), D * 0.5, 0.8, 1.2, 3.6, s < 0 ? 'right' : 'left', 0xf2f2f0);
        put('departures', 0, D * 0.5, 4.0, 1.8, 1.0, 'door', 0x111111, { y0: 3.0, glow: 1.3 });
        for (const s of [-1, 1]) put('concession', s * (W / 2 - 3.0), 4.5, 4.0, 1.4, 1.1, s < 0 ? 'right' : 'left', 0xb0121f);
        for (let u = -W / 2 + 12; u < W / 2 - 12; u += 10) onFront('flag', u, 0.6, 0.3, 3.2, pick([0xb0121f, 0x1e3a8a, 0xf2c12e]), { collide: false });
        for (let u = -W / 2 + 6; u < W / 2 - 6; u += 8) put('bin', u, 3.0, 0.4, 0.4, 0.8, 'door', 0x2b2d42, { small: true });
        break;
      }
      case 'mall': {
        // Shop fronts down both long walls, benches and planter trees between the kiosks, bins, a directory.
        for (const s of [-1, 1]) alongSide(s, 8, D - 6, 7.5, (d) => onSide(s, 'shopfront', d, 6.4, 0.3, 3.6, pick([0x2a7fd4, 0xe76f51, 0x2a9d8f, 0xb44dff, 0xf2c12e, 0xb0121f])));
        for (let d = 16; d < D - 6; d += 12) for (const s of [-1, 1]) {
          put('bench', s * 4.2, d, 2.0, 0.5, 0.45, s < 0 ? 'right' : 'left', 0x6b4a32);
          put('tree', s * 4.4, d - 2.5, 1.2, 1.2, 2.8, 'door', 0x3a6b35);
        }
        put('directory', 4.5, 7.5, 1.0, 0.35, 2.0, 'door', 0x2b3a55, { glow: 1 });
        for (let d = 10; d < D - 4; d += 9) put('bin', -3.4, d, 0.4, 0.4, 0.8, 'door', 0x2b2d42, { small: true });
        break;
      }
      case 'hospital': {
        // A long reception desk, rows of waiting seats, a nurses' station, curtained bays along the
        // back wall, wheelchairs and trolleys, signs.
        put('reception', -8, D * 0.42, 6.0, 1.0, 1.1, 'door', 0xf4f6f6);
        for (let r = 0; r < 3; r++) for (const s of [-1, 1]) put('chairRow', s * 14, D * 0.3 + r * 1.4, 4.4, 0.62, 0.85, 'door', 0x2a9d8f);
        put('reception', 14, D - 5.5, 5.0, 1.0, 1.1, 'back', 0xf4f6f6);
        for (let u = -W / 2 + 3; u < W / 2 - 3; u += 3.2) {
          if (put('hospitalBed', u, D - 1.2, 1.0, 2.1, 0.95, 'door', 0xf1efe9)) put('curtain', u + 1.55, D - 1.3, 2.4, 0.05, 2.3, 'left', 0x9fd3c7, { collide: false });
        }
        for (let k = 0; k < 4; k++) put('wheelchair', -W / 2 + 4 + k * 0.8, 2.0, 0.65, 0.9, 0.95, 'back', 0x2b2d42, { small: true });
        for (let k = 0; k < 3; k++) put('trolley', W / 2 - 6 - k * 1.2, D - 3.4, 0.8, 0.5, 1.0, 'door', 0xd9dde3, { small: true });
        put('sign', -8, D * 0.42 + 0.3, 4.0, 0.06, 0.5, 'door', 0x2a7fd4, { y0: 3.0, glow: 1.2 });
        alongSide(-1, 5, D - 5, 6, (d) => onLeft('screen', d, 1.4, 0.08, 0.8, 0x16171a, { y0: 2.1, glow: 1 }));
        for (let u = -W / 2 + 8; u < W / 2 - 8; u += 12) onFront('tree', u, 1.0, 1.0, 2.4, 0x3a6b35);
        break;
      }
      default:
        break;
    }
  }
}

const REACH_STEP = 0.25;
const REACH_BODY = 0.3;
interface ReachGrid { nu: number; nd: number; ok: Uint8Array }

/** Floor cells a person (REACH_BODY round) can stand on, clear of the walls and of the blocking rectangles. */
function freeGrid(W: number, D: number, blocks: readonly Rect[], from?: Uint8Array): Uint8Array {
  const S = REACH_STEP;
  const B = REACH_BODY;
  const nu = Math.max(1, Math.floor(W / S));
  const nd = Math.max(1, Math.floor(D / S));
  // one blocked cell of border all round: the flood needs no bounds checks
  const st = nu + 2;
  let free: Uint8Array;
  if (from) free = from.slice();
  else {
    free = new Uint8Array(st * (nd + 2));
    for (let j = 0; j < nd; j++) {
      if ((j + 0.5) * S > D - B) continue;
      for (let i = 0; i < nu; i++) {
        const u = -W / 2 + (i + 0.5) * S;
        if (u >= -W / 2 + B && u <= W / 2 - B) free[(j + 1) * st + i + 1] = 1;
      }
    }
  }
  for (const b of blocks) {
    const i0 = Math.max(0, Math.floor((b.u0 - B + W / 2) / S - 0.5));
    const i1 = Math.min(nu - 1, Math.ceil((b.u1 + B + W / 2) / S - 0.5));
    const j0 = Math.max(0, Math.floor((b.d0 - B) / S - 0.5));
    const j1 = Math.min(nd - 1, Math.ceil((b.d1 + B) / S - 0.5));
    for (let j = j0; j <= j1; j++) {
      const d = (j + 0.5) * S;
      if (!(d > b.d0 - B && d < b.d1 + B)) continue;
      for (let i = i0; i <= i1; i++) {
        const u = -W / 2 + (i + 0.5) * S;
        if (u > b.u0 - B && u < b.u1 + B) free[(j + 1) * st + i + 1] = 0;
      }
    }
  }
  return free;
}

let stack = new Int32Array(4096);
/** The free cells reachable from the door (the middle of the front wall). */
function reachGrid(W: number, D: number, free: Uint8Array): ReachGrid {
  const nu = Math.max(1, Math.floor(W / REACH_STEP));
  const nd = Math.max(1, Math.floor(D / REACH_STEP));
  const st = nu + 2;
  if (stack.length < free.length) stack = new Int32Array(free.length);
  const ok = new Uint8Array(free.length);
  let n = 0;
  const mid = Math.floor(nu / 2) + 1;
  for (let j = 1; j <= Math.min(nd, 3); j++) if (free[j * st + mid]) { ok[j * st + mid] = 1; stack[n++] = j * st + mid; }
  // scanline fill: run each seed out along its row, then seed the free runs above and below
  while (n > 0) {
    let a = stack[--n];
    let b = a;
    while (free[a - 1] && !ok[a - 1]) a--;
    while (free[b + 1] && !ok[b + 1]) b++;
    for (let c = a; c <= b; c++) ok[c] = 1;
    for (let k = 0; k < 2; k++) {
      const off = k ? st : -st;
      let inRun = false;
      for (let c = a + off; c <= b + off; c++) {
        if (free[c] && !ok[c]) {
          if (!inRun) { stack[n++] = c; ok[c] = 1; inRun = true; }
        } else inRun = false;
      }
    }
  }
  return { nu, nd, ok };
}

/** Can someone get within 1.3 m of (u, d)? */
function reachedNear(g: ReachGrid, W: number, u: number, d: number, r = 1.3): boolean {
  const S = REACH_STEP;
  for (let j = Math.max(0, Math.floor((d - r) / S)); j <= Math.min(g.nd - 1, Math.floor((d + r) / S)); j++) {
    const cd = (j + 0.5) * S;
    for (let i = 0; i < g.nu; i++) {
      if (!g.ok[(j + 1) * (g.nu + 2) + i + 1]) continue;
      const cu = -W / 2 + (i + 0.5) * S;
      if ((cu - u) ** 2 + (cd - d) ** 2 <= r * r) return true;
    }
  }
  return false;
}

/** Local (u, d) of a world point in a frame. */
function local(f: Frame, x: number, z: number): { u: number; d: number } {
  return { u: (x - f.ox) * f.ux + (z - f.oz) * f.uz, d: (x - f.ox) * f.ix + (z - f.oz) * f.iz };
}

/** A piece's footprint in room coordinates (half sizes along u and d). */
export function pieceHalf(p: Piece): { hu: number; hd: number } {
  const side = p.face === 'left' || p.face === 'right';
  return { hu: (side ? p.dep : p.w) / 2, hd: (side ? p.w : p.dep) / 2 };
}

/** Heading of a piece's front in the room (0: facing the door), as the renderers turn it. */
export function faceYaw(face: Face): number {
  return face === 'door' ? 0 : face === 'back' ? Math.PI : face === 'right' ? Math.PI / 2 : -Math.PI / 2;
}
