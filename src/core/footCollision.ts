/**
 * On-foot collision and vaulting. Pure (no Three.js, no DOM).
 *
 * Everything a person on foot can bump into is a `FootBox`: an oriented box on the
 * ground plane with a bottom and a TOP height. Buildings' solids, low walls and
 * planters, benches and vehicles (a car is two boxes: the body up to the beltline
 * and the cabin up to the roof) all go through the same code:
 *
 *  - a box whose top is within `STEP_UP` of your feet is stepped onto (kerb-like);
 *  - a box that reaches your body pushes you out along its nearest face, and only
 *    the velocity into it is removed, so you slide along it;
 *  - movement is sub-stepped (never more than half a body radius per pass), so a
 *    sprint or a body thrown by a car can't tunnel through a car;
 *  - you stand on the highest top under your feet (a car roof, a bonnet, a wall).
 *
 * Vaulting: running (or jumping) into something whose top is 0.5-1.3 m above your
 * feet with room on the far side goes over it in a short timed move (`Vault`);
 * jumping at something 1.3-1.95 m high and wide enough to stand on (a car roof) climbs on top. Taller things
 * block. Thin poles and trees stay circles (`StreetProps.pushOut`).
 */
import { forward, right } from './math';

/** Highest ledge you walk up without noticing (a kerb, a low step). */
export const STEP_UP = 0.35;
/** Vaultable height band above your feet. */
export const VAULT_MIN = 0.5;
export const VAULT_MAX = 1.3;
/** Highest thing a jump can climb onto (a car roof; an SUV is too tall). */
export const CLIMB_MAX = 1.95;
/** Longest obstacle you can vault across in one move (a car's width, a bench). */
export const VAULT_DEPTH = 2.6;
/** How close you must be to the obstacle to start a vault. */
export const VAULT_REACH = 0.45;
/** Head height above the feet (what a box must reach to block you). */
export const BODY_HEIGHT = 1.8;

export interface FootBox {
  /** Centre on the ground plane. */
  x: number;
  z: number;
  /** Orientation: the box's length runs along forward(heading). */
  heading: number;
  /** Half extents: across (right) and along (forward). */
  hw: number;
  hl: number;
  /** Bottom and top heights (world). */
  y0: number;
  y1: number;
  kind: 'vehicle' | 'solid' | 'prop';
  /** Owner (vehicle id, solid index...): boxes of one thing vault as one. */
  id: number;
}

/** Where the colliders come from (the simulation wires city solids, props and vehicles). */
export interface FootWorld {
  /** Every box near (x, z) within r (broad phase; extra boxes are fine). */
  boxes(x: number, z: number, r: number, fn: (b: FootBox) => void): void;
  /** Ground / roof height under a person at height y (no boxes). */
  ground(x: number, z: number, y: number): number;
  /** Push a circle out of standing poles and trees (round colliders). */
  poles?(x: number, z: number, r: number): { x: number; z: number };
  /** Inside a building (no vaulting indoors). */
  indoors?(x: number, z: number): boolean;
  /** Keep the circle inside the map. */
  clamp?(x: number, z: number, r: number): { x: number; z: number };
}

export interface FootBody {
  x: number;
  z: number;
  y: number;
  vx: number;
  vz: number;
}

/** The box's local coordinates of a world point: lr (+ right), lf (+ forward). */
function toLocal(b: FootBox, x: number, z: number): { lr: number; lf: number } {
  const dx = x - b.x;
  const dz = z - b.z;
  const s = Math.sin(b.heading);
  const c = Math.cos(b.heading);
  return { lf: dx * s + dz * c, lr: -dx * c + dz * s };
}

/** Does the box reach a body whose feet are at y (it is neither stepped on nor overhead)? */
export function blocks(b: FootBox, y: number): boolean {
  return b.y1 > y + STEP_UP && b.y0 < y + BODY_HEIGHT;
}

/** Is (x, z) over the box's footprint (grown by `pad`)? */
export function overBox(b: FootBox, x: number, z: number, pad = 0): boolean {
  const l = toLocal(b, x, z);
  return Math.abs(l.lr) <= b.hw + pad && Math.abs(l.lf) <= b.hl + pad;
}

/**
 * Push a circle (radius r) out of one box. Returns the outward normal (world) if it
 * overlapped, and takes the velocity into the box away (so you slide along it).
 */
export function pushOutOfBox(p: FootBody, r: number, b: FootBox): { nx: number; nz: number } | null {
  const l = toLocal(b, p.x, p.z);
  const cr = Math.max(-b.hw, Math.min(b.hw, l.lr));
  const cf = Math.max(-b.hl, Math.min(b.hl, l.lf));
  let dr = l.lr - cr;
  let df = l.lf - cf;
  const d2 = dr * dr + df * df;
  if (d2 >= r * r) return null;
  let push: number;
  if (d2 > 1e-10) {
    const d = Math.sqrt(d2);
    dr /= d;
    df /= d;
    push = r - d;
  } else {
    // Centre inside the box: out through the nearest face.
    const er = b.hw - Math.abs(l.lr);
    const ef = b.hl - Math.abs(l.lf);
    if (er < ef) {
      dr = l.lr >= 0 ? 1 : -1;
      df = 0;
      push = er + r;
    } else {
      dr = 0;
      df = l.lf >= 0 ? 1 : -1;
      push = ef + r;
    }
  }
  const f = forward(b.heading);
  const rt = right(b.heading);
  const nx = f.x * df + rt.x * dr;
  const nz = f.z * df + rt.z * dr;
  p.x += nx * push;
  p.z += nz * push;
  const vn = p.vx * nx + p.vz * nz;
  if (vn < 0) {
    p.vx -= vn * nx;
    p.vz -= vn * nz;
  }
  return { nx, nz };
}

const scratch: FootBox[] = [];

/** Push a body out of everything that blocks it (two passes so corners settle). Returns true if it touched something. */
export function resolveFoot(p: FootBody, r: number, world: FootWorld, skip?: (b: FootBox) => boolean): boolean {
  scratch.length = 0;
  world.boxes(p.x, p.z, r + 0.5, (b) => {
    if (blocks(b, p.y) && !skip?.(b)) scratch.push(b);
  });
  let touched = false;
  for (let pass = 0; pass < 2; pass++) {
    for (const b of scratch) if (pushOutOfBox(p, r, b)) touched = true;
  }
  if (world.poles) {
    const q = world.poles(p.x, p.z, r);
    if (q.x !== p.x || q.z !== p.z) {
      const nx = q.x - p.x;
      const nz = q.z - p.z;
      const n = Math.hypot(nx, nz) || 1;
      p.x = q.x;
      p.z = q.z;
      const vn = (p.vx * nx + p.vz * nz) / n;
      if (vn < 0) {
        p.vx -= (vn * nx) / n;
        p.vz -= (vn * nz) / n;
      }
      touched = true;
    }
  }
  if (world.clamp) {
    const c = world.clamp(p.x, p.z, r);
    p.x = c.x;
    p.z = c.z;
  }
  return touched;
}

/**
 * Move a body by (dx, dz) with collision, in passes of at most half its radius so
 * nothing thin enough to fit between two positions gets skipped.
 */
export function moveFoot(p: FootBody, r: number, dx: number, dz: number, world: FootWorld, skip?: (b: FootBox) => boolean): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (r * 0.5)));
  let touched = false;
  for (let i = 0; i < n; i++) {
    p.x += dx / n;
    p.z += dz / n;
    if (resolveFoot(p, r, world, skip)) touched = true;
  }
  return touched;
}

/**
 * What you stand on at (x, z) with your feet at y: the ground / roof, or the top
 * of a box under you that is no higher than a step up (a car roof once you're up
 * there, a bonnet, a wall top).
 */
export function supportAt(world: FootWorld, x: number, z: number, y: number, skip?: (b: FootBox) => boolean): number {
  let g = world.ground(x, z, y);
  world.boxes(x, z, 0.1, (b) => {
    if (b.y1 > g && b.y1 <= y + STEP_UP && b.y0 < y + STEP_UP && overBox(b, x, z) && !skip?.(b)) g = b.y1;
  });
  return g;
}

/** Entry / exit distances of a ground-plane ray through a box's footprint and how square-on it enters (cosine), or null. */
function rayBox(b: FootBox, ox: number, oz: number, dx: number, dz: number): [number, number, number] | null {
  const l = toLocal(b, ox, oz);
  const s = Math.sin(b.heading);
  const c = Math.cos(b.heading);
  const df = dx * s + dz * c;
  const dr = -dx * c + dz * s;
  let t0 = -Infinity;
  let t1 = Infinity;
  let cosIn = 1;
  for (const [o, d, h] of [[l.lr, dr, b.hw], [l.lf, df, b.hl]] as const) {
    if (Math.abs(d) < 1e-9) {
      if (Math.abs(o) > h) return null;
      continue;
    }
    let a = (-h - o) / d;
    let e = (h - o) / d;
    if (a > e) [a, e] = [e, a];
    if (a > t0) {
      t0 = a;
      cosIn = Math.abs(d);
    }
    t1 = Math.min(t1, e);
  }
  return t0 <= t1 ? [t0, t1, cosIn] : null;
}

export interface Vault {
  /** Seconds into the move / its length. */
  t: number;
  dur: number;
  fromX: number;
  fromZ: number;
  fromY: number;
  toX: number;
  toZ: number;
  toY: number;
  /** Top of what you go over (hands planted here). */
  topY: number;
  /** 'vault' goes over and lands beyond; 'climb' ends standing on top. */
  kind: 'vault' | 'climb';
}

/** Length of a vault over something `h` metres above your feet (0.45 s for a bench, ~0.7 s for a chest-high wall). */
export function vaultDuration(h: number): number {
  return 0.45 + Math.max(0, Math.min(1, (h - VAULT_MIN) / (VAULT_MAX - VAULT_MIN))) * 0.25;
}

/** Is a body of radius r free to stand at (x, z) with feet at y (no blocking box, no pole)? */
export function clearAt(world: FootWorld, x: number, z: number, y: number, r: number): boolean {
  let clear = true;
  world.boxes(x, z, r + 0.5, (b) => {
    if (!clear || !blocks(b, y)) return;
    const probe = { x, z, y, vx: 0, vz: 0 };
    if (pushOutOfBox(probe, r, b)) clear = false;
  });
  if (clear && world.poles) {
    const q = world.poles(x, z, r);
    if (q.x !== x || q.z !== z) clear = false;
  }
  return clear;
}

/**
 * Should a person at (x, z), feet at y, heading along unit (dx, dz), vault or climb
 * what's in front of them? `jump`: they pressed jump (climbing needs it; a vault
 * happens on a sprint or a jump). Returns the move, or null (blocked or nothing there).
 */
export function findVault(world: FootWorld, x: number, z: number, y: number, dx: number, dz: number, r: number, jump: boolean): Vault | null {
  if (world.indoors?.(x, z)) return null;
  const hits: { t0: number; t1: number; top: number; id: number; cos: number }[] = [];
  world.boxes(x + dx * 2, z + dz * 2, 3.5, (b) => {
    if (!blocks(b, y)) return;
    const h = rayBox(b, x, z, dx, dz);
    if (!h || h[1] <= 0) return;
    hits.push({ t0: h[0], t1: h[1], top: b.y1, id: b.id, cos: h[2] });
  });
  if (!hits.length) return null;
  hits.sort((a, b) => a.t0 - b.t0);
  const first = hits[0];
  // Too far, or running along it rather than at it (more than ~55 degrees off square).
  if (first.t0 > r + VAULT_REACH || (first.t0 > 0 && first.cos < 0.57)) return null;
  // The obstacle: the first box and everything touching it along the line (a car's body and cabin).
  let t1 = first.t1;
  let top = first.top;
  let peakT = (Math.max(0, first.t0) + first.t1) / 2;
  for (const h of hits.slice(1)) {
    if (h.t0 > t1 + 0.05) break;
    t1 = Math.max(t1, h.t1);
    if (h.top > top) {
      top = h.top;
      peakT = (Math.max(first.t0, h.t0) + h.t1) / 2;
    }
  }
  const rise = top - y;
  const t0 = Math.max(0, first.t0);
  if (rise >= VAULT_MIN && rise <= VAULT_MAX && t1 - t0 <= VAULT_DEPTH) {
    // Land just beyond the far side, if there's room and the ground there is about level.
    const land = t1 + r + 0.15;
    const lx = x + dx * land;
    const lz = z + dz * land;
    const ly = world.ground(lx, lz, y);
    if (Math.abs(ly - y) > 1 || world.indoors?.(lx, lz)) return null;
    if (!clearAt(world, lx, lz, ly, r)) return null;
    return { t: 0, dur: vaultDuration(rise), fromX: x, fromZ: z, fromY: y, toX: lx, toZ: lz, toY: ly, topY: top, kind: 'vault' };
  }
  if (jump && rise > VAULT_MAX && rise <= CLIMB_MAX && t1 - t0 >= 0.9) {
    // Climb onto the top: stand over the middle of the highest part (at least a body's width in).
    const tc = Math.min(peakT, t0 + Math.max(r + 0.1, (t1 - t0) / 2));
    const cx = x + dx * tc;
    const cz = z + dz * tc;
    let ok = true;
    // Nothing above the top in the way (a box higher still over that spot).
    world.boxes(cx, cz, r + 0.5, (b) => {
      if (ok && b.y1 > top + STEP_UP && b.y0 < top + BODY_HEIGHT && overBox(b, cx, cz, r)) ok = false;
    });
    if (!ok) return null;
    return { t: 0, dur: 0.55 + (rise - VAULT_MAX) * 0.3, fromX: x, fromZ: z, fromY: y, toX: cx, toZ: cz, toY: top, topY: top, kind: 'climb' };
  }
  return null;
}

/** Where the body is a fraction s (0..1) through a vault: a smooth run across, an arc just clearing the top. */
export function vaultPose(v: Vault, s: number): { x: number; y: number; z: number } {
  const k = Math.max(0, Math.min(1, s));
  // Climbs go up first, then in; vaults cross at an even pace.
  const across = v.kind === 'climb' ? Math.max(0, Math.min(1, (k - 0.35) / 0.65)) : k * k * (3 - 2 * k);
  const x = v.fromX + (v.toX - v.fromX) * across;
  const z = v.fromZ + (v.toZ - v.fromZ) * across;
  let y: number;
  if (v.kind === 'climb') {
    const up = Math.min(1, k / 0.55);
    y = v.fromY + (v.toY + 0.05 - v.fromY) * Math.sin((up * Math.PI) / 2);
    if (k >= 1) y = v.toY;
  } else {
    const clear = v.topY + 0.12;
    const base = v.fromY + (v.toY - v.fromY) * k;
    y = base + (clear - Math.max(v.fromY, v.toY)) * Math.sin(Math.PI * k);
  }
  return { x, y, z };
}

/** Advance a vault by dt. Returns true when it is over. Positions the body. */
export function stepVault(p: FootBody, v: Vault, dt: number): boolean {
  v.t = Math.min(v.dur, v.t + dt);
  const q = vaultPose(v, v.t / v.dur);
  p.x = q.x;
  p.y = q.y;
  p.z = q.z;
  return v.t >= v.dur;
}
