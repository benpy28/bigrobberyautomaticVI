/**
 * Body parts that dent, come loose and fall off. Pure (no Three.js).
 *
 * Each car keeps a damage value 0..1 per part (`VehicleState.parts`, indexed by PARTS):
 * bumpers, bonnet, boot, four doors, mirrors, hubcaps and lamps. Crash impacts dent the
 * parts near the contact point (more the harder the hit and the more fragile the part);
 * the state follows from the damage:
 *   intact -> dented -> loose (a bumper hanging off one side and dragging, the bonnet
 *   popped open and flapping, a door hanging open on its hinges, the boot lid up)
 *   -> detached (it falls off and lies in the road as `Debris` that cars knock about).
 * Mirrors snap straight off, hubcaps pop off and roll away, lamps just break (no light).
 * Gunfire alone only ever takes off mirrors and lamps; panels just get dented.
 * A bumper dragging on the road adds a little rolling drag (`VehicleState.dragging`).
 */
import { forward, right } from '../core/math';
import type { BodyStyle } from './specs';
import type { VehicleState } from './vehicle';

export const PARTS = [
  'bumperF', 'bumperR', 'bonnet', 'boot',
  'doorFL', 'doorFR', 'doorRL', 'doorRR',
  'mirrorL', 'mirrorR',
  'hubFL', 'hubFR', 'hubRL', 'hubRR',
  'lightFL', 'lightFR', 'lightRL', 'lightRR',
] as const;
export type PartId = (typeof PARTS)[number];
export const PART_INDEX = Object.fromEntries(PARTS.map((p, i) => [p, i])) as Record<PartId, number>;

export type PartState = 'intact' | 'dented' | 'loose' | 'detached';

/** What kind of piece it is (debris shape, thresholds). */
export type PartKind = 'bumper' | 'panel' | 'door' | 'mirror' | 'hubcap' | 'lamp';

export function partKind(p: PartId): PartKind {
  if (p.startsWith('bumper')) return 'bumper';
  if (p === 'bonnet' || p === 'boot') return 'panel';
  if (p.startsWith('door')) return 'door';
  if (p.startsWith('mirror')) return 'mirror';
  if (p.startsWith('hub')) return 'hubcap';
  return 'lamp';
}

/** Damage at which a part is dented / comes loose / falls off. Mirrors and hubcaps skip "loose". */
export const DENTED = 0.15;
const LOOSE: Record<PartKind, number> = { bumper: 0.45, panel: 0.45, door: 0.45, mirror: 2, hubcap: 2, lamp: 2 };
const OFF: Record<PartKind, number> = { bumper: 0.88, panel: 0.9, door: 0.9, mirror: 0.35, hubcap: 0.5, lamp: 0.4 };
/** Gunfire can dent a panel this far, never more (nothing but mirrors and lamps is shot off). */
export const BULLET_PANEL_CAP = 0.42;

/** Crash damage per (m/s of impact over the threshold), before the part's own sensitivity. */
const PER_MS = 0.06;
const THRESH = 3.5;

/** Which parts a body style has (bit per PARTS index). */
export function partsMask(body: BodyStyle): number {
  const bits = (...ids: PartId[]) => ids.reduce((m, id) => m | (1 << PART_INDEX[id]), 0);
  const lamps = bits('lightFL', 'lightFR', 'lightRL', 'lightRR');
  const hubs = bits('hubFL', 'hubFR', 'hubRL', 'hubRR');
  const ends = bits('bumperF', 'bumperR', 'bonnet', 'boot');
  const front = bits('doorFL', 'doorFR', 'mirrorL', 'mirrorR');
  const rear = bits('doorRL', 'doorRR');
  switch (body) {
    case 'car':
    case 'limo':
    case 'hatch':
    case 'suv':
    case 'pickup':
      return lamps | hubs | ends | front | rear;
    case 'coupe':
    case 'super':
    case 'van':
      return lamps | hubs | ends | front;
    case 'bus':
    case 'truck':
      return lamps | bits('bumperF', 'bumperR', 'mirrorL', 'mirrorR');
    default:
      return 0;
  }
}

export function hasPart(v: Pick<VehicleState, 'spec'>, p: PartId): boolean {
  return (partsMask(v.spec.body) & (1 << PART_INDEX[p])) !== 0;
}

export function partState(v: Pick<VehicleState, 'parts' | 'spec'>, p: PartId): PartState {
  const d = v.parts[PART_INDEX[p]];
  const k = partKind(p);
  if (d >= OFF[k]) return 'detached';
  if (d >= LOOSE[k]) return 'loose';
  return d >= DENTED ? 'dented' : 'intact';
}

/** Lamp still working? */
export function lampWorks(v: Pick<VehicleState, 'parts' | 'spec'>, p: 'lightFL' | 'lightFR' | 'lightRL' | 'lightRR'): boolean {
  return partState(v, p) !== 'detached';
}

/** Triangle falloff: 1 at c, 0 at c +- half. */
function tri(x: number, c: number, half: number): number {
  return Math.max(0, 1 - Math.abs(x - c) / half);
}

/** Lamps: a hit anywhere across that end reaches them (glass is fragile), most near the lamp. */
function lamp(r: number, c: number): number {
  return 1.1 * Math.max(0.2, 1 - 0.4 * Math.abs(r - c));
}

/**
 * How much a hit at normalised local (f: -1 rear .. +1 front, r: -1 left .. +1 right)
 * reaches each part, times that part's fragility.
 */
function reach(p: PartId, f: number, r: number, wheelF: number): number {
  const end = f > 0.55 ? 1 : f < -0.55 ? -1 : 0;
  const side = Math.abs(r) > 0.6 ? Math.sign(r) : 0;
  switch (p) {
    case 'bumperF': return end === 1 ? 1 - 0.3 * Math.abs(r) : 0;
    case 'bumperR': return end === -1 ? 1 - 0.3 * Math.abs(r) : 0;
    case 'bonnet': return end === 1 ? 0.85 : side !== 0 ? 0.4 * tri(f, 0.6, 0.3) : 0;
    case 'boot': return end === -1 ? 0.85 : side !== 0 ? 0.4 * tri(f, -0.65, 0.3) : 0;
    case 'doorFL': return side === -1 ? 1.5 * tri(f, 0.18, 0.42) : 0;
    case 'doorFR': return side === 1 ? 1.5 * tri(f, 0.18, 0.42) : 0;
    case 'doorRL': return side === -1 ? 1.5 * tri(f, -0.3, 0.42) : 0;
    case 'doorRR': return side === 1 ? 1.5 * tri(f, -0.3, 0.42) : 0;
    case 'mirrorL': return side === -1 ? 1.6 * tri(f, 0.35, 0.3) : end === 1 && r < -0.7 ? 0.6 : 0;
    case 'mirrorR': return side === 1 ? 1.6 * tri(f, 0.35, 0.3) : end === 1 && r > 0.7 ? 0.6 : 0;
    case 'hubFL': return (side === -1 ? 1.1 * tri(f, wheelF, 0.3) : 0) + (end === 1 && r < -0.6 ? 0.5 : 0);
    case 'hubFR': return (side === 1 ? 1.1 * tri(f, wheelF, 0.3) : 0) + (end === 1 && r > 0.6 ? 0.5 : 0);
    case 'hubRL': return (side === -1 ? 1.1 * tri(f, -wheelF, 0.3) : 0) + (end === -1 && r < -0.6 ? 0.5 : 0);
    case 'hubRR': return (side === 1 ? 1.1 * tri(f, -wheelF, 0.3) : 0) + (end === -1 && r > 0.6 ? 0.5 : 0);
    case 'lightFL': return end === 1 ? lamp(r, -0.7) : 0;
    case 'lightFR': return end === 1 ? lamp(r, 0.7) : 0;
    case 'lightRL': return end === -1 ? lamp(r, -0.7) : 0;
    case 'lightRR': return end === -1 ? lamp(r, 0.7) : 0;
  }
}

/** A world point in the car's normalised frame (f along, r across: right positive). */
function localOf(v: VehicleState, px: number, pz: number): { f: number; r: number } {
  const fw = forward(v.heading);
  const rt = right(v.heading);
  const dx = px - v.x;
  const dz = pz - v.z;
  return { f: (dx * fw.x + dz * fw.z) / (v.spec.length / 2), r: (dx * rt.x + dz * rt.z) / (v.spec.width / 2) };
}

function setDamage(v: VehicleState, i: number, d: number): void {
  const p = PARTS[i];
  const was = partState(v, p);
  v.parts[i] = Math.min(1, d);
  if (was !== 'detached' && partState(v, p) === 'detached' && partKind(p) !== 'lamp') v.shed.push(i);
}

/** Recompute the drag from bodywork hanging down onto the road. */
function updateDrag(v: VehicleState): void {
  let drag = 0;
  for (const p of ['bumperF', 'bumperR'] as const) if (partState(v, p) === 'loose') drag += 0.02;
  if (partState(v, 'bonnet') === 'loose') drag += 0.005;
  v.dragging = drag;
}

/**
 * A crash: dent the parts near the contact point (px, pz). `impact` is the closing speed
 * (m/s) and `scale` the share of it this car takes (the heavier car crumples less).
 */
export function partsImpact(v: VehicleState, px: number, pz: number, impact: number, scale = 1): void {
  const mask = partsMask(v.spec.body);
  if (!mask || !v.alive) return;
  const amt = Math.max(0, impact - THRESH) * PER_MS * scale;
  if (amt <= 0) return;
  const { f, r } = localOf(v, px, pz);
  const wheelF = v.spec.wheelBase / v.spec.length;
  for (let i = 0; i < PARTS.length; i++) {
    if (!(mask & (1 << i))) continue;
    const w = reach(PARTS[i], f, r, wheelF);
    if (w > 0) setDamage(v, i, v.parts[i] + amt * w);
  }
  updateDrag(v);
}

/**
 * A round hits the bodywork on `side` at `along` (-1..1 along that side: front/rear sides
 * run across the car, left positive; left/right sides run along it, front positive).
 * Mirrors and lamps can be shot off; panels only dent (BULLET_PANEL_CAP).
 */
export function partsBullet(v: VehicleState, side: 'front' | 'rear' | 'left' | 'right', along: number): void {
  const mask = partsMask(v.spec.body);
  if (!mask) return;
  const hit = (p: PartId, d: number, cap = 1) => {
    const i = PART_INDEX[p];
    if (!(mask & (1 << i))) return;
    setDamage(v, i, Math.max(v.parts[i], Math.min(cap, v.parts[i] + d)));
  };
  if (side === 'front' || side === 'rear') {
    const left = along > 0;
    if (Math.abs(along) > 0.45) hit(side === 'front' ? (left ? 'lightFL' : 'lightFR') : left ? 'lightRL' : 'lightRR', 1);
    else hit(side === 'front' ? 'bonnet' : 'boot', 0.05, BULLET_PANEL_CAP);
    hit(side === 'front' ? 'bumperF' : 'bumperR', 0.03, BULLET_PANEL_CAP);
  } else {
    const L = side === 'left';
    if (along > 0.2 && along < 0.5) hit(L ? 'mirrorL' : 'mirrorR', 1);
    else hit(along > 0 ? (L ? 'doorFL' : 'doorFR') : L ? 'doorRL' : 'doorRR', 0.05, BULLET_PANEL_CAP);
  }
  updateDrag(v);
}

/** Parts that fell off and lie in (or roll along) the road. */
export interface Debris {
  id: number;
  part: PartId;
  kind: PartKind;
  /** Paint colour (hubcaps are chrome). */
  color: number;
  /** Size (m): width (across), height, length. */
  w: number;
  h: number;
  l: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  spin: number;
  /** Tumble about the long axis (rad) and its rate: a hubcap rolls on its edge. */
  tilt: number;
  tiltRate: number;
  /** A hubcap still rolling on its edge. */
  rolling: boolean;
  /** Seconds since it came off. */
  age: number;
  /** Seconds since it last moved (it sleeps once settled). */
  still: number;
  /** Vehicle that sent it flying last (shed it or punted it), -1 for a blast or nobody. */
  by: number;
}

/** Rough mass (kg) of a loose part: what it does to someone it hits. */
export const DEBRIS_MASS: Record<PartKind, number> = { bumper: 9, panel: 14, door: 22, mirror: 1, hubcap: 1, lamp: 1.5 };

/** Most debris kept at once (oldest go first). */
export const MAX_DEBRIS = 30;
/** Debris is cleared once you're this far away, or after this long. */
export const DEBRIS_RANGE = 280;
export const DEBRIS_LIFE = 300;

/** Size of a detached part for a car (m: across, up, along). */
export function debrisSize(v: Pick<VehicleState, 'spec'>, p: PartId): { w: number; h: number; l: number } {
  const W = v.spec.width;
  const L = v.spec.length;
  switch (partKind(p)) {
    case 'bumper': return { w: W * 0.94, h: 0.26, l: 0.22 };
    case 'panel': return p === 'bonnet' ? { w: W * 0.82, h: 0.05, l: L * 0.27 } : { w: W * 0.78, h: 0.05, l: L * 0.17 };
    // A door lies flat once it's off (its height becomes its width).
    case 'door': return { w: v.spec.height * 0.48, h: 0.07, l: L * 0.2 };
    case 'mirror': return { w: 0.18, h: 0.11, l: 0.09 };
    default: return { w: 0.42, h: 0.42, l: 0.05 };
  }
}

/** Where a part sits on the car (local: right positive, up, forward) - for where debris starts. */
export function partAnchor(v: Pick<VehicleState, 'spec'>, p: PartId): { r: number; y: number; f: number } {
  const W = v.spec.width / 2;
  const L = v.spec.length / 2;
  const H = v.spec.height;
  const wb = v.spec.wheelBase / 2;
  switch (p) {
    case 'bumperF': return { r: 0, y: 0.45, f: L };
    case 'bumperR': return { r: 0, y: 0.45, f: -L };
    case 'bonnet': return { r: 0, y: H * 0.58, f: L * 0.62 };
    case 'boot': return { r: 0, y: H * 0.6, f: -L * 0.75 };
    case 'doorFL': return { r: -W, y: H * 0.45, f: L * 0.15 };
    case 'doorFR': return { r: W, y: H * 0.45, f: L * 0.15 };
    case 'doorRL': return { r: -W, y: H * 0.45, f: -L * 0.28 };
    case 'doorRR': return { r: W, y: H * 0.45, f: -L * 0.28 };
    case 'mirrorL': return { r: -W - 0.08, y: H * 0.66, f: L * 0.33 };
    case 'mirrorR': return { r: W + 0.08, y: H * 0.66, f: L * 0.33 };
    case 'hubFL': return { r: -W, y: 0.36, f: wb };
    case 'hubFR': return { r: W, y: 0.36, f: wb };
    case 'hubRL': return { r: -W, y: 0.36, f: -wb };
    case 'hubRR': return { r: W, y: 0.36, f: -wb };
    case 'lightFL': return { r: -W * 0.7, y: 0.65, f: L };
    case 'lightFR': return { r: W * 0.7, y: 0.65, f: L };
    case 'lightRL': return { r: -W * 0.7, y: 0.7, f: -L };
    default: return { r: W * 0.7, y: 0.7, f: -L };
  }
}

type DebrisCity = { groundHeight(x: number, z: number): number };

/**
 * Loose parts on the road: they bounce and slide to a stop, hubcaps roll away on their
 * edge, and passing cars knock them about. Deterministic (no randomness at all: the
 * spin and the throw come from the car's own motion and the part).
 */
export class DebrisField {
  readonly list: Debris[] = [];
  private nextId = 1;

  /** Take the parts that came off `v` this step and drop them in the road. */
  collect(v: VehicleState): void {
    if (!v.shed.length) return;
    const f = forward(v.heading);
    const rt = right(v.heading);
    for (const i of v.shed) {
      const p = PARTS[i];
      const a = partAnchor(v, p);
      const s = debrisSize(v, p);
      const kind = partKind(p);
      const out = Math.sign(a.r) || (a.f > 0 ? 0 : 0);
      // Thrown off the way it was facing, with a bit of the car's speed and a hop.
      const fling = kind === 'mirror' ? 2.5 : 1.2;
      const d: Debris = {
        id: this.nextId++, part: p, kind, color: kind === 'hubcap' ? 0xc8ccd2 : v.color, ...s,
        x: v.x + rt.x * a.r + f.x * a.f,
        y: v.y + a.y,
        z: v.z + rt.z * a.r + f.z * a.f,
        vx: v.vx * 0.85 + rt.x * out * fling + f.x * Math.sign(a.f) * 0.8,
        vy: kind === 'hubcap' ? 0.5 : 1.6,
        vz: v.vz * 0.85 + rt.z * out * fling + f.z * Math.sign(a.f) * 0.8,
        yaw: v.heading + (kind === 'hubcap' ? (Math.PI / 2) * (out || 1) : 0),
        spin: (v.yawRate || 0) + (i % 2 ? 2.5 : -2.5),
        tilt: 0,
        tiltRate: kind === 'hubcap' ? 0 : (i % 3 - 1) * 4,
        rolling: kind === 'hubcap',
        age: 0,
        still: 0,
        by: v.id,
      };
      if (kind === 'hubcap') {
        // Rolls off the way the car was going (it's spinning with the wheel).
        const sp = Math.hypot(v.vx, v.vz);
        d.vx = v.vx * 0.9 + rt.x * out * 1.5;
        d.vz = v.vz * 0.9 + rt.z * out * 1.5;
        d.yaw = sp > 0.5 ? Math.atan2(d.vx, d.vz) + Math.PI / 2 : d.yaw;
      }
      this.list.push(d);
      if (this.list.length > MAX_DEBRIS) this.list.shift();
    }
    v.shed.length = 0;
  }

  /** A blast at (x, z) throws loose parts lying within `reach` away from it, with a hop. */
  blast(x: number, z: number, reach: number): void {
    for (const d of this.list) {
      const dx = d.x - x;
      const dz = d.z - z;
      const r = Math.hypot(dx, dz);
      if (r >= reach) continue;
      const k = 1 - r / reach;
      const u = (DEBRIS_MASS[d.kind] < 5 ? 18 : 11) * k;
      const ux = r > 1e-3 ? dx / r : 1;
      const uz = r > 1e-3 ? dz / r : 0;
      d.vx += ux * u;
      d.vz += uz * u;
      d.vy = Math.max(d.vy, 2 + 4 * k);
      d.spin += 6 * k;
      d.tiltRate += 5 * k;
      d.still = 0;
      d.by = -1;
    }
  }

  step(dt: number, vehicles: readonly VehicleState[], city: DebrisCity | null, px: number, pz: number): void {
    for (let k = this.list.length - 1; k >= 0; k--) {
      const d = this.list[k];
      d.age += dt;
      if (d.age > DEBRIS_LIFE || Math.hypot(d.x - px, d.z - pz) > DEBRIS_RANGE) {
        this.list.splice(k, 1);
        continue;
      }
      // Cars knock it about.
      for (const v of vehicles) {
        if (v.spec.body === 'boat') continue;
        const dx = d.x - v.x;
        const dz = d.z - v.z;
        if (dx * dx + dz * dz > (v.spec.length / 2 + 1.5) ** 2) continue;
        const f = forward(v.heading);
        const rt = right(v.heading);
        const along = dx * f.x + dz * f.z;
        const across = dx * rt.x + dz * rt.z;
        if (Math.abs(along) > v.spec.length / 2 + 0.2 || Math.abs(across) > v.spec.width / 2 + 0.2) continue;
        if (d.y > v.y + 0.8) continue;
        const sp = Math.hypot(v.vx, v.vz);
        const rel = Math.hypot(v.vx - d.vx, v.vz - d.vz);
        if (sp < 0.8 || rel < 0.5) continue;
        // Punted ahead and off to the side it was on, with a hop and a spin.
        const side = Math.sign(across) || 1;
        d.vx = v.vx * 1.15 + rt.x * side * (1 + sp * 0.08);
        d.vz = v.vz * 1.15 + rt.z * side * (1 + sp * 0.08);
        d.vy = Math.min(4, 0.8 + sp * 0.12);
        d.spin += side * (2 + sp * 0.3);
        d.tiltRate = d.kind === 'hubcap' ? 0 : side * (3 + sp * 0.4);
        d.still = 0;
        d.by = v.id;
      }
      if (d.still > 2 && d.vy === 0) continue; // asleep
      const g = city ? city.groundHeight(d.x, d.z) : 0;
      d.vy -= 9.81 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      d.yaw += d.spin * dt;
      d.tilt += d.tiltRate * dt;
      const rest = g + (d.rolling ? d.h / 2 : Math.min(d.w, d.h, d.l) / 2);
      if (d.y <= rest) {
        d.y = rest;
        if (d.vy < -1.5) d.vy = -d.vy * 0.3; // bounce
        else d.vy = 0;
        const sp = Math.hypot(d.vx, d.vz);
        if (d.rolling) {
          // On its edge: rolls on with little friction, wobbles, falls flat when it slows.
          const k = Math.max(0, sp - 0.5 * dt) / (sp || 1);
          d.vx *= k;
          d.vz *= k;
          d.spin *= Math.exp(-1.5 * dt);
          d.tilt += d.tiltRate * dt;
          if (sp < 1.2) {
            d.rolling = false;
            d.tiltRate = 0;
            d.tilt = Math.PI / 2;
          }
        } else {
          // Scraping along the road: about 0.6 g of friction; flips settle flat.
          const k = Math.max(0, sp - 6 * dt) / (sp || 1);
          d.vx *= k;
          d.vz *= k;
          d.spin *= Math.exp(-4 * dt);
          d.tiltRate *= Math.exp(-6 * dt);
          const flat = Math.round(d.tilt / Math.PI) * Math.PI;
          if (Math.abs(d.tiltRate) < 1) d.tilt += (flat - d.tilt) * Math.min(1, dt * 8);
        }
      }
      const moving = Math.hypot(d.vx, d.vz) > 0.05 || d.vy !== 0;
      d.still = moving ? 0 : d.still + dt;
    }
  }
}
