/**
 * The Bare Minimum: the Strip's gentlemen's club. From the street it's a club in full neon (sign, a martini
 * glass and a high heel in tubes, blacked-out windows, a velvet rope, a red carpet, a bouncer at the rope).
 * Inside: a lounge with a stage and two poles, a bar (a metre deeper, so the bartender stands between
 * the counter and the back bar: `shiftClubBar`), booths, sofas along the side, a DJ booth at the back. The people and what you
 * can do there are game/clubRun.ts (rules: systems/club.ts). Non-graphic by design: clubwear, dancing,
 * deadpan lines, nothing more.
 *
 * Pure. The building is picked from the Strip's clubs with a hash of the city seed (no Rng draw), and never
 * one the activities would take (a contract den, chop shop or heist target: the city passes those in), so
 * nothing else in the city moves.
 */
import type { Building } from './city';
import { localPoint, type Frame, type Solid } from './interiors';
import type { Face, Piece } from './dressing';

export const CLUB_NAME = 'The Bare Minimum';
export const CLUB_TAGLINE = "GENTLEMEN'S CLUB";

export interface StripClub {
  /** Index into city.buildings. */
  building: number;
  name: string;
  /** Door centre on the outer wall face and the heading out of the building. */
  doorX: number;
  doorZ: number;
  facing: number;
  /** Where the bouncer stands on the pavement beside the door (by the rope), facing the street. */
  bouncerX: number;
  bouncerZ: number;
  bouncerFacing: number;
}

/** A club-sized room: big enough for the lounge, not a warehouse-sized hall it would be lost in. */
const MIN_W = 11;
const MIN_D = 12;
const MAX_W = 24;
const MAX_D = 26;

function hash(n: number): number {
  let h = Math.imul(n ^ 0x51c1b, 0x9e3779b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return h >>> 0;
}

export interface ClubPickInput {
  seed: number;
  buildings: readonly Building[];
  /** Buildings already a shop, bank, station... (locations.ts). */
  located: ReadonlySet<Building>;
  /** Buildings the activities take (dens, chop shops, heist targets). */
  avoid: ReadonlySet<number>;
  /** The street in front of a door is open to traffic. */
  onOpenStreet: (b: Building) => boolean;
}

/** Can this building be the club? */
export function clubCandidate(inp: ClubPickInput, i: number, district: string | null): boolean {
  const b = inp.buildings[i];
  if (b.interior !== 'club' || b.landmark !== undefined || inp.located.has(b) || inp.avoid.has(i)) return false;
  if (district && b.district !== district) return false;
  if (b.frame.width < MIN_W || b.frame.depth < MIN_D || b.frame.width > MAX_W || b.frame.depth > MAX_D) return false;
  return inp.onOpenStreet(b);
}

/** Pick the club (the Strip first, else any club in the city). Null if there's no club at all. */
export function pickStripClub(inp: ClubPickInput): StripClub | null {
  for (const district of ['strip', null]) {
    const cands: number[] = [];
    for (let i = 0; i < inp.buildings.length; i++) if (clubCandidate(inp, i, district)) cands.push(i);
    if (!cands.length) continue;
    const i = cands[hash(inp.seed) % cands.length];
    const b = inp.buildings[i];
    const d = b.door;
    const f = b.frame;
    // On the pavement 1.6 m out from the wall, 1.7 m to the side of the door (u+ side).
    const out = { x: Math.sin(d.facing), z: Math.cos(d.facing) };
    const side = localPoint(f, 1.7, 0);
    const sx = side.x - f.ox;
    const sz = side.z - f.oz;
    return {
      building: i, name: CLUB_NAME, doorX: d.x, doorZ: d.z, facing: d.facing,
      bouncerX: d.x + sx + out.x * 1.6, bouncerZ: d.z + sz + out.z * 1.6,
      bouncerFacing: d.facing,
    };
  }
  return null;
}

// ------------------------------------------------------------------ the room

/** How far (m) the bar is moved off the left wall, so the bartender has room behind it. */
export const BAR_SHIFT = 1.0;
/** The bar's colour in furnish() (interiors.ts, kind 'club'): how it is told apart from the other pieces. */
const BAR_COLOR = 0xff2fa8;

/**
 * Bring the club's bar (furnish's 'club' bar: against the left wall, 1.1 m high) `BAR_SHIFT` further out
 * into the room: its box grows on the room side, so the counter (drawn at the room side of the box) stands
 * off the wall with the back bar against it and the bartender between the two. In place, on the club's own
 * furniture only. Returns true if it found the bar.
 */
export function shiftClubBar(solids: Solid[], f: Frame, base: number): boolean {
  for (const s of solids) {
    if (s.kind !== 'furniture' || s.color !== BAR_COLOR || Math.abs(s.maxY - base - 1.1) > 0.01 || s.minY > base + 0.01) continue;
    const dx = f.ux * BAR_SHIFT;
    const dz = f.uz * BAR_SHIFT;
    s.box = { minX: s.box.minX + Math.min(0, dx), maxX: s.box.maxX + Math.max(0, dx), minZ: s.box.minZ + Math.min(0, dz), maxZ: s.box.maxZ + Math.max(0, dz) };
    return true;
  }
  return false;
}

/** A spot in the club: where someone stands (or sits: y is the seat's top) and which way they face. */
export interface ClubSpot {
  x: number;
  z: number;
  y: number;
  facing: number;
}

export interface ClubLayout {
  base: number;
  /** The stage: centre, half sizes along u (width) and d (depth), its top. */
  stage: { x: number; z: number; hw: number; hd: number; top: number };
  /** The two poles (world), and where a dancer starts her routine at each (on the stage, in front). */
  poles: { x: number; z: number }[];
  poleSpots: ClubSpot[];
  /** Behind the bar, facing the room; the bar's front edge (a segment) for "at the bar". */
  bartender: ClubSpot;
  barA: { x: number; z: number };
  barB: { x: number; z: number };
  /** Behind the DJ booth, facing the room. */
  dj: ClubSpot;
  /** The private dance: your seat (a sofa at the back of the room), where she dances, the booth camera. */
  vipSeat: ClubSpot;
  vipDance: ClubSpot;
  vipCam: { x: number; y: number; z: number; lx: number; ly: number; lz: number };
  /** Seats for customers (stools and sofas: y = the seat's top) and spots by the stage to stand at. */
  seats: (ClubSpot & { knee: number })[];
  rail: ClubSpot[];
  /** Where a dancer works the floor between sets (clear spots in the room). */
  floor: ClubSpot[];
  /** The till (behind the bar's door end). */
  till: { x: number; z: number };
}

/** Heading (sim convention: forward = (sin h, cos h)) of a direction given in room coordinates. */
function headingOf(f: Frame, du: number, dd: number): number {
  return Math.atan2(du * f.ux + dd * f.ix, du * f.uz + dd * f.iz);
}

/** Room-coordinate unit vector a piece faces. */
function faceDir(face: Face): [number, number] {
  return face === 'door' ? [0, -1] : face === 'back' ? [0, 1] : face === 'left' ? [-1, 0] : [1, 0];
}

/**
 * Where everyone goes in the club, from the room's frame and its dressing (pure; the same city always
 * gives the same layout). `blocked(x, z, r)`: furniture within r of that point (spots that would put
 * someone inside a table are dropped).
 */
export function clubLayout(f: Frame, base: number, pieces: readonly Piece[], blocked: (x: number, z: number, r: number) => boolean): ClubLayout {
  const W = f.width;
  const D = f.depth;
  const at = (u: number, d: number, y: number, du: number, dd: number): ClubSpot => {
    const p = localPoint(f, u, d);
    return { x: p.x, z: p.z, y: base + y, facing: headingOf(f, du, dd) };
  };
  // The stage (dressing always tries to place it; if it didn't fit, a spot in the middle of the room).
  const st = pieces.find((p) => p.look === 'stage');
  const su = st ? st.u : 0;
  const sd = st ? st.d : D * 0.55;
  const sw = st ? st.w : 2.4;
  const sdep = st ? st.dep : 1.9;
  const top = st ? st.h : 0;
  const sc = localPoint(f, su, sd);
  const poles = [-1, 1].map((e) => localPoint(f, su + e * sw * 0.22, sd));
  // A dancer at a pole starts just in front of it (towards the door), facing the room.
  const poleSpots = [-1, 1].map((e) => at(su + e * sw * 0.22, sd - 0.32, top, 0, -1));
  // The bar: furnish's bar runs along the left wall from 0.2 D to 0.8 D, its counter front BAR_SHIFT further out.
  const barU = -W / 2 + 0.5 + BAR_SHIFT;
  const bartender = at(-W / 2 + 0.5, D * 0.5, 0, 1, 0);
  const a = localPoint(f, barU + 0.4, D * 0.2 + 0.3);
  const b = localPoint(f, barU + 0.4, D * 0.8 - 0.3);
  const till = localPoint(f, -W / 2 + 0.5, D * 0.2 + 0.6);
  // The DJ, behind the booth at the back.
  const dj = at(0, D - 0.32, 0, 0, -1);
  // The private dance: the sofa furthest back (the dressing's side sofas, else a booth, else the back corner).
  const sofas = pieces.filter((p) => p.look === 'sofa').sort((p, q) => q.d - p.d);
  const booths = pieces.filter((p) => p.look === 'booth').sort((p, q) => q.d - p.d);
  const sofa = sofas[0] ?? booths[0];
  // The VIP seat and the dancer's spot in room coordinates (vu, vd), she stands (fu, fd) of it.
  let vu: number;
  let vd: number;
  let fu: number;
  let fd: number;
  if (sofa) {
    [fu, fd] = faceDir(sofa.face);
    // Sit towards the back end of the sofa (clear of a coffee table nearer the door), facing out of it.
    const along = Math.abs(fu) > 0 ? 1 : 0;
    const off = Math.min(0.5, sofa.w / 2 - 0.4);
    vu = sofa.u + fu * 0.05 + (along ? 0 : off);
    vd = sofa.d + fd * 0.05 + (along ? off : 0);
  } else {
    vu = W / 2 - 0.6;
    vd = D - 1.6;
    fu = -1;
    fd = 0;
  }
  const vipSeat = at(vu, vd, 0.45, fu, fd);
  const vipDance = at(vu + fu, vd + fd, 0, -fu, -fd);
  // The booth camera: side on, between the two (you on the sofa, her dancing), from whichever side has
  // more room, at standing head height, so nobody's shoulder is in the way.
  const mu = vu + fu * 0.5;
  const md = vd + fd * 0.5;
  const room = (u: number, d: number) => Math.min(W / 2 - Math.abs(u), d, D - d);
  let cu = mu;
  let cd = md;
  let best = -Infinity;
  for (const e of [1, -1]) {
    for (const r of [1.9, 1.6, 1.3, 1.0]) {
      const u = mu - fd * e * r;
      const d = md + fu * e * r;
      const m = room(u, d);
      // Furthest out with room to spare wins; failing that, the side with the most room at 1 m.
      const score = m >= 0.45 ? r : m - 1;
      if (score > best) {
        best = score;
        cu = u;
        cd = d;
      }
      if (m >= 0.45) break;
    }
  }
  const eye = localPoint(f, cu, cd);
  const mid = localPoint(f, mu + fu * 0.15, md + fd * 0.15);
  const vipCam = { x: eye.x, y: base + 1.45, z: eye.z, lx: mid.x, ly: base + 0.95, lz: mid.z };
  // Customers: the stools (facing the stage) and the side sofas other than the VIP one.
  const seats: (ClubSpot & { knee: number })[] = [];
  const toStage = (x: number, z: number) => Math.atan2(sc.x - x, sc.z - z);
  for (const p of pieces) {
    if (p.look === 'stool') {
      const q = localPoint(f, p.u, p.d);
      seats.push({ x: q.x, z: q.z, y: base + p.h, facing: toStage(q.x, q.z), knee: 0.95 });
    } else if (p.look === 'sofa' && p !== sofa) {
      const [fu, fd] = faceDir(p.face);
      const s = at(p.u + fu * 0.05, p.d + fd * 0.05, 0.45, fu, fd);
      seats.push({ ...s, knee: 1.45 });
    }
  }
  // Standing room along the front of the stage, facing it.
  const rail: ClubSpot[] = [];
  for (const k of [-0.9, 0, 0.9]) {
    const s = at(su + k, sd - sdep / 2 - 0.65, 0, 0, 1);
    if (!blocked(s.x, s.z, 0.35)) rail.push(s);
  }
  // The floor: the room's clear spots (search.ts room points: the dressing keeps furniture off them),
  // not on the stage.
  const floor: ClubSpot[] = [];
  for (const dd of [0.3, 0.6, 0.88]) {
    for (const uu of [-0.32, 0, 0.32]) {
      const u = W * uu;
      const d = Math.max(1.5, Math.min(D - 1.2, D * dd));
      if (Math.abs(u - su) < sw / 2 + 0.6 && Math.abs(d - sd) < sdep / 2 + 0.6) continue;
      const s = at(u, d, 0, 0, -1);
      if (!blocked(s.x, s.z, 0.3)) floor.push(s);
    }
  }
  return {
    base, stage: { x: sc.x, z: sc.z, hw: sw / 2, hd: sdep / 2, top: base + top }, poles, poleSpots, bartender, barA: a, barB: b, dj, vipSeat, vipDance, vipCam, seats, rail, floor, till,
  };
}
