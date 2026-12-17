/**
 * Fire escapes: ladders up the street side of low and mid-rise buildings, so
 * roofs are reachable on foot. Pure: no Three.js, no DOM.
 */
import type { City } from './city';
import { WALL } from './interiors';

export interface FireEscape {
  building: number;
  /** Foot of the ladder, on the sidewalk against the wall. */
  x: number;
  z: number;
  /** Where you step off at the top (on the roof, just inside the parapet). */
  topX: number;
  topZ: number;
  /** Ground and roof heights. */
  y0: number;
  y1: number;
  /** Facing out to the street. */
  facing: number;
}

/**
 * The roof deck (the membrane you walk on) sits this far above the top of a building's walls: the
 * roof slab and its insulation. Everything on a roof stands on it.
 */
export const ROOF_DECK = 0.66;

/** Climbing speed, m/s. */
export const CLIMB_SPEED = 3.2;

/** Roof styles that aren't flat (same list as roofProps' `flatRoofStyle`). */
const PITCHED = new Set(['victorian', 'pagoda', 'pyramid', 'canalhouse', 'mansion', 'warehouse', 'clocktower']);

export function fireEscapes(city: City): FireEscape[] {
  const out: FireEscape[] = [];
  const used = new Set(city.locations.map((l) => l.building));
  city.buildings.forEach((b, i) => {
    if (used.has(b) || b.height < 7 || b.height > 24 || i % 3 === 2) return;
    // Only flat roofs (roofProps' flatRoofStyle): on a gabled / hipped / pitched roof the top of the ladder
    // left you standing at the wall tops, inside the drawn roof (a black void with the slopes over you).
    if (PITCHED.has(b.style)) return;
    // (Two in three flat-roofed buildings get one, so there are about as many ladders as before.)
    const f = b.frame;
    const u = f.width * 0.32; // off to one side of the door
    const ox = f.ox + f.ux * u;
    const oz = f.oz + f.uz * u;
    const x = ox - f.ix * (WALL + 0.45);
    const z = oz - f.iz * (WALL + 0.45);
    out.push({ building: i, x, z, topX: ox + f.ix * 1.2, topZ: oz + f.iz * 1.2, y0: city.groundHeight(x, z), y1: b.base + b.height + ROOF_DECK, facing: b.door.facing });
  });
  return out;
}

// ---------------------------------------------------------------------------------------------
// How each fire escape is built. The renderer draws it (roofView.ts) and the roof layout
// (roofProps.ts) makes the solid bits at the top (side rails, a hatch, a chair...) from the same
// answers, so what you bump into is what you see.

/** How the ladder gets up the wall. */
export type EscapeRun =
  | 'balcony' // a landing with railings at every floor (old tenement style)
  | 'switchback' // landings and stair flights zig-zagging between them (taller ones)
  | 'cage'; // a caged ladder straight up, no landings (industrial)

export type EscapeLife = 'none' | 'chair' | 'crates' | 'plants' | 'dish';

export interface EscapeLook {
  run: EscapeRun;
  /** Which way along the wall (local x, +1 / -1) the hatch and the roof life go. */
  side: number;
  /** Across the top of the ladder: a swing gate (left open) or a chain hooked off. */
  gate: 'gate' | 'chain';
  /** A roof hatch beside the landing on the roof. */
  hatch: boolean;
  /** Bits of life on the roof by the top. */
  life: EscapeLife;
  /** A wall lamp by the top of the ladder (glows at night), wired up over the parapet. */
  lamp: boolean;
  /** A drainpipe down the wall beside the ladder. */
  pipe: boolean;
  /** 0..1: how rusty / stained it is. */
  rust: number;
  /** The warning plate: 0 yellow, 1 white with a red band. */
  sign: number;
  /** Landings run this much longer than the standard one (balcony / switchback). */
  stretch: number;
}

function escHash(i: number, k: number): number {
  const s = Math.sin(i * 91.7 + k * 271.3 + 5.1) * 43758.5453;
  return s - Math.floor(s);
}

/** Same answers every run: a hash of the building. */
export function escapeLook(e: FireEscape): EscapeLook {
  const H = (k: number) => escHash(e.building, k);
  const h = e.y1 - e.y0;
  const r = H(1);
  const run: EscapeRun = h > 12.5 && r < 0.38 ? 'switchback' : r > 0.72 ? 'cage' : 'balcony';
  const lives: EscapeLife[] = ['none', 'chair', 'crates', 'plants', 'dish', 'none', 'chair', 'plants'];
  return {
    run,
    side: H(2) < 0.5 ? 1 : -1,
    gate: H(3) < 0.55 ? 'gate' : 'chain',
    hatch: H(4) < 0.4,
    life: lives[Math.floor(H(5) * lives.length)],
    lamp: H(6) < 0.7,
    pipe: H(7) < 0.6,
    rust: H(8),
    sign: H(9) < 0.6 ? 0 : 1,
    stretch: H(10) < 0.4 ? 1.25 : 1,
  };
}

/** The ladder stands this far out from the wall's outer face. */
export const ESCAPE_GAP = 0.45;

/**
 * An escape's local frame to world (x, z): origin on the ladder's line, +z out to the street
 * (forward(facing)), +x along the wall. The wall's outer face is at z = -ESCAPE_GAP; the step-off
 * point on the roof (topX, topZ) is at x = 0, z = `escapeStepZ`.
 */
export function escapeWorld(e: FireEscape, lx: number, lz: number): [number, number] {
  const c = Math.cos(e.facing);
  const s = Math.sin(e.facing);
  return [e.x + lx * c + lz * s, e.z - lx * s + lz * c];
}

/** Local z of the step-off point (negative: in over the roof). */
export function escapeStepZ(e: FireEscape): number {
  return (e.topX - e.x) * Math.sin(e.facing) + (e.topZ - e.z) * Math.cos(e.facing);
}
