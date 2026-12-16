/**
 * What you're tracking, and the one objective line (pure over the sim; tests/tracking.test.ts).
 *
 * The waypoint (`sim.waypoint`) is whatever you picked last: a phone row (Work > Contacts / Plans, the Guide), a
 * ping on the full map, or a contract you just took. A waypoint with a `ref` follows its activity: the
 * line is the NEXT STEP ("Case the Velvet Lantern back office (Canal Ring): hang by the door, gun away"),
 * the marker moves with it (the heist's door, then its safe), and it lets go when the activity no longer
 * needs you there (`trackedStep` returns null).
 *
 * Objective line, first that applies:
 *  1. a phone job in progress (sim.jobMarker handles it);
 *  2. something you're doing right now: a race on the grid / under way, a safe being opened;
 *  3. what you picked last (the waypoint);
 *  4. any other activity: casing, a street event, the fence meet, the contract, the car order.
 *
 * Refs: `heist:N`, `den:N`, `chop:N`, `race:N`, `order`, `contract`, `guide:<entry id>`; none = a plain place / ping.
 */
import type { Simulation } from '../game/simulation';
import { dist } from '../core/math';
import { isRaceHour } from './races';
import { orderText } from './chopShop';
import { TIER_UNLOCK, tierUnlocked } from './contracts';
import { CASE_REACH } from './heists';
import { GUIDE_BY_ID } from './guide';

export interface Objective {
  label: string;
  x: number;
  z: number;
  /** Show a marker (and a route) at x, z. */
  marker: boolean;
  /** A small marker only (no beam). */
  subtle: boolean;
  /** A zone to search (m): drawn as a tinted circle on the maps. */
  area?: number;
  /** It's the thing you picked (the waypoint). */
  tracked?: boolean;
}

/** A contract target's patch, and an unseen car order's: searched, not pinpointed. */
export const CONTRACT_AREA = 70;
export const ORDER_AREA = 90;
/** Within this (m) of a plain waypoint / ping, it's done. */
export const ARRIVE = 10;

const m = (sim: Simulation, x: number, z: number) => `${Math.round(dist(x, z, sim.px, sim.pz))} m`;

/** The next step for a tracked ref (null: nothing left to do there: the waypoint lets go). */
export function trackedStep(sim: Simulation, ref: string): Objective | null {
  const [kind, arg] = ref.split(':');
  const n = Number(arg);
  const district = (x: number, z: number) => sim.city.districtAt(x, z).name;
  if (kind === 'heist') {
    const h = sim.heists;
    const t = h.targets[n];
    if (!t) return null;
    const at = `${t.name} (${district(t.doorX, t.doorZ)})`;
    if (h.job && h.job.target === n) return null; // under way: its own line
    if (!h.ready(t.kind)) return { label: `${t.name}: laying low for ${Math.ceil(((h.again.get(t.kind) ?? 0) - sim.time) / 60)} min`, x: t.doorX, z: t.doorZ, marker: true, subtle: false, tracked: true };
    if (!h.cased.has(t.kind)) {
      const c = Math.floor((h.casing.get(t.kind) ?? 0) * 100);
      const label = c > 0 ? `Casing ${t.name} · ${c}%: stay by the door, gun away` : `Case the ${at}: hang by the door, gun away (${m(sim, t.doorX, t.doorZ)})`;
      return { label, x: t.doorX, z: t.doorZ, marker: true, subtle: false, area: CASE_REACH, tracked: true };
    }
    // One step at a time, each line naming one place (and its distance is to that place): get a tool
    // (from the phone: nowhere to go, so a small pin on the safe, no beam), then the safe itself.
    const tool = h.tool();
    if (tool === 'none') return { label: `${t.name} cased. Next: phone (P) > Work > Plans > buy a safe drill or a thermal charge`, x: t.safeX, z: t.safeZ, marker: false, subtle: true, tracked: true };
    const verb = tool === 'drill' ? 'drill it' : 'set the charge';
    if (h.atSafe() === n) return { label: `At the safe: hold E to ${verb}`, x: t.safeX, z: t.safeZ, marker: true, subtle: false, tracked: true };
    if (sim.city.buildingAt(sim.px, sim.pz) === t.building) return { label: `Safe: in the back office, hold E at it to ${verb} (${m(sim, t.safeX, t.safeZ)})`, x: t.safeX, z: t.safeZ, marker: true, subtle: false, tracked: true };
    return { label: `Go to the safe in the ${t.name} (${m(sim, t.safeX, t.safeZ)})`, x: t.safeX, z: t.safeZ, marker: true, subtle: false, tracked: true };
  }
  if (kind === 'den') {
    const cr = sim.contracts;
    const den = cr.dens[n];
    if (!den) return null;
    const c = cr.contract;
    const here = `${den.name} (${m(sim, den.x, den.z)})`;
    if (c && c.den === n) return c.done ? { ...cr.objective()!, marker: true, tracked: true } : null;
    if (c) return { label: `${den.name}: finish your contract first`, x: den.x, z: den.z, marker: true, subtle: false, tracked: true };
    if (!tierUnlocked(den.tier, cr.finished)) return { label: `${den.handler} wants ${TIER_UNLOCK[den.tier]} contracts done first · ${here}`, x: den.x, z: den.z, marker: true, subtle: false, tracked: true };
    return { label: `Ask ${den.handler} for work: T at ${here}`, x: den.x, z: den.z, marker: true, subtle: false, tracked: true };
  }
  if (kind === 'contract') {
    const o = sim.contracts.objective();
    if (!o) return null;
    // An unseen target is a zone to search (no beam, no exact marker): `area`.
    return { ...o, area: o.marker ? undefined : CONTRACT_AREA, tracked: true };
  }
  if (kind === 'order') {
    const o = sim.chop.objective();
    if (!o) return null;
    return { ...o, area: o.marker ? undefined : ORDER_AREA, tracked: true };
  }
  if (kind === 'chop') {
    const sh = sim.chop.shops[n];
    if (!sh) return null;
    const o = sim.chop.order;
    const label = sim.wanted.stars > 0 ? `${sh.name}: shut while you're wanted (${m(sim, sh.x, sh.z)})`
      : o ? `Bring a ${orderText(o)} to ${sh.name} (${m(sim, sh.x, sh.z)})`
      : `${sh.name}: drive any car to the door, hold E to strip it (${m(sim, sh.x, sh.z)})`;
    return { label, x: sh.x, z: sh.z, marker: true, subtle: false, tracked: true };
  }
  if (kind === 'race') {
    const r = sim.races.meets[n];
    if (!r) return null;
    const label = isRaceHour(Math.floor(sim.hour)) ? `Race meet at ${r.name}: pull up in a car, hold E to pay in (${m(sim, r.x, r.z)})` : `${r.name}: racers meet 22:00-04:00 (${m(sim, r.x, r.z)})`;
    return { label, x: r.x, z: r.z, marker: true, subtle: false, tracked: true };
  }
  const w = sim.waypoint;
  if (!w) return null;
  if (kind === 'guide') {
    const e = GUIDE_BY_ID.get(arg);
    const step = e?.step;
    return { label: `${step ? `${step} · ` : ''}${w.label} (${m(sim, w.x, w.z)})`, x: w.x, z: w.z, marker: true, subtle: false, tracked: true };
  }
  return { label: `${w.label} (${m(sim, w.x, w.z)})`, x: w.x, z: w.z, marker: true, subtle: false, tracked: true };
}

/** Does this ref let go when you get there (a place to go), or only when its activity moves on? */
export function clearsOnArrival(ref: string | undefined): boolean {
  const kind = (ref ?? '').split(':')[0];
  return kind !== 'heist' && kind !== 'den' && kind !== 'contract' && kind !== 'order';
}

/** The activity objective (everything but a phone job), in the order above. */
export function activityObjective(sim: Simulation): Objective | null {
  const now = sim.races.state === 'grid' || sim.races.state === 'race' ? sim.races.objective() : sim.heists.job ? sim.heists.objective() : null;
  if (now) return now;
  const w = sim.waypoint;
  if (w) {
    const t = trackedStep(sim, w.ref ?? '');
    if (t) return t;
  }
  const c = sim.heists.objective() ?? sim.streetEvents.objective() ?? sim.fence.objective();
  if (c) return c;
  const k = sim.contracts.objective();
  if (k) return { ...k, area: k.marker ? undefined : CONTRACT_AREA };
  const o = sim.chop.objective();
  if (o) return { ...o, area: o.marker ? undefined : ORDER_AREA };
  return null;
}

/** Each step: the waypoint lets go on arrival (places) or when its activity has moved on (null step). */
export function waypointDone(sim: Simulation): boolean {
  const w = sim.waypoint;
  if (!w) return false;
  if (!clearsOnArrival(w.ref)) return trackedStep(sim, w.ref ?? '') === null;
  return dist(w.x, w.z, sim.px, sim.pz) < ARRIVE;
}

/** The ref a phone row's `mark:` action tracks (`mark:heist:2` -> `heist:2`), or null. */
export function refOfAction(action: string | null): string | null {
  return action && action.startsWith('mark:') ? action.slice(5) : null;
}

export interface MapTarget {
  x: number;
  z: number;
  label: string;
  /** Search zone radius (m), drawn as a tinted circle. */
  area?: number;
}

/** Where the maps point (pin, zone, GPS route): the phone job, else the objective above. */
export function mapTarget(sim: Simulation): MapTarget | null {
  if (sim.activeJob) {
    const j = sim.jobMarker();
    return j ? { x: j.x, z: j.z, label: j.label } : null;
  }
  const o = activityObjective(sim);
  if (!o || (!o.marker && !o.area && !o.subtle)) return null;
  // The maps give the distance themselves.
  return { x: o.x, z: o.z, label: o.label.replace(/ \(\d+ m\)$/, ""), area: o.area };
}
