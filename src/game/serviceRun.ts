/**
 * The fire service and the ambulance in the running city (emergency.ts has the rules). A fire near
 * you (a burning car or a wreck) gets a fire engine; someone lying hurt, or dead once it's known,
 * gets an ambulance. One of each at most, sent from round a corner out of your sight with the siren
 * going (traffic pulls over), parked a little short of the job; the crew walk over, hose the fire out
 * or kneel by the person (back on their feet, or taken away), walk back, and the truck drives off
 * into ordinary traffic. Never while you're wanted (SERVICE_MAX_STARS). Own Rng stream and the
 * activity id range, like the other runners.
 */
import { Rng } from '../core/rng';
import { dist } from '../core/math';
import type { PedState } from '../ai/peds';
import { createTrafficBrain, spawnPose } from '../ai/traffic';
import { avoidWalls, driveRoute, nearestEdge, planRoute, type Route } from '../ai/navigation';
import { settleVehicle, speed, type VehicleInput, type VehicleState } from '../vehicle/vehicle';
import {
  FIRE_CALL_HEAT, HOSE_REACH, HOSE_TIME, mayDispatch, needsMedic, SERVICE_COOLDOWN, SERVICE_GIVE_UP, SERVICE_PARK, SERVICE_RANGE,
  SERVICE_SPAWN_MAX, SERVICE_SPAWN_MIN, TEND_TIME, TENDED_HEALTH, type ServiceKind,
} from '../systems/emergency';
import type { Simulation } from './simulation';

/** Half-size (m) of a junction box a service vehicle won't park in. */
const JUNCTION_BOX = 12;
/** How far (m) short of a junction box it pulls up when the job is in or past it. */
const JUNCTION_SHORT = 14;

export interface ServiceCall {
  kind: ServiceKind;
  /** The burning vehicle, or the person. */
  target: number;
  vehicle: number;
  crew: number[];
  phase: 'driving' | 'working' | 'back' | 'done';
  /** Seconds in this phase. */
  t: number;
  /** Seconds of hosing / tending done. */
  work: number;
  route: Route | null;
  x: number;
  z: number;
  /** Seconds getting nowhere, and seconds left backing off (as the race rivals do). */
  stuck: number;
  reverse: number;
}

const HOLD: VehicleInput = { throttle: 0, steer: 0, handbrake: true, boost: false };
const BRAKE: VehicleInput = { throttle: -1, steer: 0, handbrake: false, boost: false };
const UNIFORM: Record<ServiceKind, { shirt: number; pants: number }> = {
  fire: { shirt: 0x2b2b2b, pants: 0x2b2b2b },
  medic: { shirt: 0x2e7d32, pants: 0x1b3a1d },
};

export class ServiceRun {
  readonly calls: ServiceCall[] = [];
  private cooldown: Record<ServiceKind, number> = { fire: 0, medic: 0 };
  private look = 0;
  private rng: Rng;
  /** People already seen to (a body collected, someone patched up): never called for twice. */
  private seen = new Set<number>();

  constructor(private readonly sim: Simulation) {
    this.rng = new Rng((sim.city.seed ^ 0x911e) >>> 0);
  }

  /** Is this person a fire / ambulance crew member on a call (their lines: talkRun.ts)? */
  crewKind(id: number): 'fire' | 'medic' | null {
    for (const c of this.calls) if (c.crew.includes(id)) return c.kind;
    return null;
  }

  keepsPed(id: number): boolean {
    for (const c of this.calls) if (c.crew.includes(id) || (c.kind === 'medic' && c.target === id)) return true;
    return false;
  }

  keepsVehicle(id: number): boolean {
    for (const c of this.calls) if (c.vehicle === id || (c.kind === 'fire' && c.target === id)) return true;
    return false;
  }

  /** A firefighter hosing a fire right now (for the renderer's water jet): the hose and where it's aimed. */
  hoses(): { x: number; y: number; z: number; tx: number; ty: number; tz: number }[] {
    const out: { x: number; y: number; z: number; tx: number; ty: number; tz: number }[] = [];
    for (const c of this.calls) {
      if (c.kind !== 'fire' || c.phase !== 'working') continue;
      const v = this.sim.vehicleById(c.target);
      if (!v) continue;
      for (const id of c.crew) {
        const p = this.sim.peds.find((q) => q.id === id);
        if (p && p.alive && dist(p.x, p.z, v.x, v.z) < HOSE_REACH + v.spec.length / 2) out.push({ x: p.x, y: p.y + 1.1, z: p.z, tx: v.x, ty: v.y + 1, tz: v.z });
      }
    }
    return out;
  }

  step(dt: number): void {
    for (const k of ['fire', 'medic'] as const) this.cooldown[k] = Math.max(0, this.cooldown[k] - dt);
    this.look -= dt;
    if (this.look <= 0) {
      this.look = 1;
      this.lookForJobs();
    }
    for (const c of this.calls) this.stepCall(c, dt);
    for (let i = this.calls.length - 1; i >= 0; i--) if (this.calls[i].phase === 'done') this.calls.splice(i, 1);
  }

  private busy(kind: ServiceKind): boolean {
    return this.calls.some((c) => c.kind === kind);
  }

  private lookForJobs(): void {
    const s = this.sim;
    const stars = s.wanted.stars;
    if (s.death) return;
    if (mayDispatch(stars, this.busy('fire'), this.cooldown.fire)) {
      for (let i = 0; i < s.fireCount; i++) {
        const f = s.fires[i];
        if (f.heat < FIRE_CALL_HEAT || this.seen.has(-1 - f.id) || dist(f.x, f.z, s.px, s.pz) > SERVICE_RANGE) continue;
        const v = s.vehicleById(f.id);
        if (!v || v.spec.body === 'boat' || s.city.waterAt(v.x, v.z)) continue;
        if (this.dispatch('fire', v.id, v.x, v.z)) {
          this.seen.add(-1 - v.id); // (vehicles: negative keys)
          break;
        }
      }
    }
    if (mayDispatch(stars, this.busy('medic'), this.cooldown.medic)) {
      for (const p of s.peds) {
        if (this.seen.has(p.id) || p.soldier || p.fixed || dist(p.x, p.z, s.px, s.pz) > SERVICE_RANGE) continue;
        const body = s.bodies.get(p.id);
        if (!needsMedic(p, !body || body.found)) continue;
        if (this.dispatch('medic', p.id, p.x, p.z)) break;
      }
    }
  }

  /** Send a crew from a junction out of your sight, on the side nearest the job. */
  private dispatch(kind: ServiceKind, target: number, x: number, z: number): boolean {
    const s = this.sim;
    const g = s.city.traffic;
    // Nearest junctions first (a wreck burns down in under half a minute).
    const ring = s.nodesNear('traffic', x, z, SERVICE_SPAWN_MIN, SERVICE_SPAWN_MAX).sort((p, q) => dist(g.nodes[p].x, g.nodes[p].z, x, z) - dist(g.nodes[q].x, g.nodes[q].z, x, z));
    if (!ring.length) return false;
    for (let tries = 0; tries < Math.min(8, ring.length); tries++) {
      const a = ring[tries];
      // Head down the street that leads towards the job.
      let b = -1;
      let bd = Infinity;
      for (const n of g.neighbours(a)) {
        const d = dist(g.nodes[n].x, g.nodes[n].z, x, z);
        if (d < bd) {
          bd = d;
          b = n;
        }
      }
      if (b < 0) continue;
      const pose = spawnPose(s.city, a, b, 0.25);
      if (s.inView(pose.x, pose.z) || dist(pose.x, pose.z, s.px, s.pz) < 50) continue;
      if (s.vehicles.some((o) => dist(o.x, o.z, pose.x, pose.z) < 10)) continue;
      const v = s.spawnVehicleFrom(kind === 'fire' ? 'firetruck' : 'ambulance', pose.x, pose.z, pose.heading, kind === 'fire' ? 0xc1121f : 0xffffff);
      settleVehicle(v, s.city);
      v.driver = 'npc';
      v.siren = true;
      this.calls.push({ kind, target, vehicle: v.id, crew: [], phase: 'driving', t: 0, work: 0, route: null, x, z, stuck: 0, reverse: 0 });
      this.cooldown[kind] = SERVICE_COOLDOWN;
      return true;
    }
    return false;
  }

  /** Driver input for the service vehicles still on their way (or parked at the job). */
  drive(inputs: Map<number, VehicleInput>, dt: number): void {
    const s = this.sim;
    for (const c of this.calls) {
      const v = s.vehicleById(c.vehicle);
      if (!v || !v.alive || v.driver !== 'npc') continue;
      if (c.phase !== 'driving') {
        inputs.set(v.id, speed(v) > 0.5 ? BRAKE : HOLD);
        continue;
      }
      if (!c.route || c.t % 10 < 1 / 60) c.route = planRoute(s.city, v, c.x, c.z, 2.5);
      const d = dist(v.x, v.z, c.x, c.z);
      if (this.atJob(v, c)) {
        inputs.set(v.id, speed(v) > 0.5 ? BRAKE : HOLD);
        continue;
      }
      // Wedged (a wall, a car across the road): back off a moment, then pick up the route again.
      c.stuck = speed(v) < 1 ? c.stuck + dt : 0;
      if (c.stuck > 2.5 && c.reverse <= 0) {
        c.reverse = 1.4;
        c.stuck = 0;
      }
      if (c.reverse > 0) {
        c.reverse -= dt;
        inputs.set(v.id, { throttle: -1, steer: (v.id & 1) ? 1 : -1, handbrake: false, boost: false });
        if (c.reverse <= 0) c.route = planRoute(s.city, v, c.x, c.z, 2.5);
        continue;
      }
      const inp = driveRoute(v, c.route, { city: s.city, cruise: d < 25 ? 7 : 15, overtake: true, others: s.vehicles });
      avoidWalls(s.city, v, inp);
      inputs.set(v.id, inp);
    }
  }

  private stepCall(c: ServiceCall, dt: number): void {
    const s = this.sim;
    c.t += dt;
    const v = s.vehicleById(c.vehicle);
    // Taken (or wrecked) from under them: the crew go about their business on foot.
    if (!v || !v.alive || v.driver !== 'npc') {
      this.release(c);
      return;
    }
    const target = c.kind === 'fire' ? s.vehicleById(c.target) : null;
    const person = c.kind === 'medic' ? s.peds.find((p) => p.id === c.target) ?? null : null;
    if (c.phase === 'driving') {
      if (target) {
        c.x = target.x;
        c.z = target.z;
      } else if (person) {
        c.x = person.x;
        c.z = person.z;
      }
      const gone = c.kind === 'fire' ? !target || s.fireHeat(target) <= 0 : !person || (person.alive && !needsMedic(person, true));
      if (gone && c.t > 3) {
        this.leave(c, v);
        return;
      }
      if (this.atJob(v, c) && speed(v) < 1.5) {
        c.phase = 'working';
        c.t = 0;
        v.siren = false;
        // Stopped at the job with the beacons going: traffic goes round it like a parked car.
        v.standing = true;
        // Two of them climb down on the kerb side.
        const r = { x: -Math.cos(v.heading), z: Math.sin(v.heading) };
        for (let k = 0; k < 2; k++) {
          const p = s.spawnPedFrom(this.rng, v.x + r.x * (v.spec.width / 2 + 0.8) - Math.sin(v.heading) * (k * 1.5 - 0.7), v.z + r.z * (v.spec.width / 2 + 0.8) - Math.cos(v.heading) * (k * 1.5 - 0.7));
          p.shirt = UNIFORM[c.kind].shirt;
          p.pants = UNIFORM[c.kind].pants;
          p.mode = 'idle';
          p.wallet = 0;
          this.post(p, c, k);
          c.crew.push(p.id);
        }
      } else if (c.t > SERVICE_GIVE_UP) this.leave(c, v);
      return;
    }
    const crew = c.crew.map((id) => s.peds.find((p) => p.id === id)).filter((p): p is PedState => !!p && p.alive && p.mode === 'idle');
    if (c.phase === 'working') {
      for (let k = 0; k < crew.length; k++) this.post(crew[k], c, k);
      if (!crew.length || c.t > 40) {
        this.back(c, v);
        return;
      }
      if (c.kind === 'fire') {
        if (!target || s.fireHeat(target) <= 0) {
          this.back(c, v);
          return;
        }
        if (crew.some((p) => dist(p.x, p.z, target.x, target.z) < HOSE_REACH + target.spec.length / 2)) c.work += dt;
        if (c.work >= HOSE_TIME) {
          s.putOut(target);
          this.back(c, v);
        }
      } else {
        // Gone, or up and about again before they got to them (needsMedic is for someone lying hurt).
        if (!person || (person.alive && !needsMedic(person, true))) {
          this.back(c, v);
          return;
        }
        if (crew.some((p) => dist(p.x, p.z, person.x, person.z) < 1.6)) c.work += dt;
        if (c.work >= TEND_TIME) {
          this.seen.add(person.id);
          if (person.alive) {
            // Patched up and back on their feet.
            const max = person.maxHealth ?? 100;
            person.health = Math.max(person.health, max * TENDED_HEALTH);
            person.down = Math.min(person.down ?? 0, 0.3);
            person.mode = 'walk';
          } else s.removePed(person); // taken away
          this.back(c, v);
        }
      }
      return;
    }
    // Back to the truck; aboard, it drives off as ordinary traffic.
    let aboard = true;
    for (const p of crew) {
      if (dist(p.x, p.z, v.x, v.z) < v.spec.length / 2 + 1) s.removePed(p);
      else aboard = false;
    }
    if (aboard || c.t > 15) {
      for (const p of crew) s.removePed(p);
      c.crew.length = 0;
      this.leave(c, v);
    }
  }

  /** Where each of the crew stands at the job: either side of the fire, or kneeling by the person. */
  private post(p: PedState, c: ServiceCall, k: number): void {
    const s = this.sim;
    if (c.phase !== 'working') return;
    let tx = c.x;
    let tz = c.z;
    if (c.kind === 'fire') {
      const t = s.vehicleById(c.target);
      if (t) {
        // A few metres off the flames, between them and the truck, spread out.
        const v = s.vehicleById(c.vehicle);
        const ax = v ? v.x - t.x : 1;
        const az = v ? v.z - t.z : 0;
        const l = Math.hypot(ax, az) || 1;
        const off = t.spec.width / 2 + 3.5;
        const sx = -az / l;
        const sz = ax / l;
        tx = t.x + (ax / l) * off + sx * (k ? 2 : -2);
        tz = t.z + (az / l) * off + sz * (k ? 2 : -2);
      }
    } else {
      tx += k ? 0.9 : -0.9;
    }
    p.fixed = { x: tx, z: tz, facing: Math.atan2(c.x - tx, c.z - tz) };
    p.mode = 'idle';
  }

  private back(c: ServiceCall, v: VehicleState): void {
    c.phase = 'back';
    c.t = 0;
    const s = this.sim;
    for (const id of c.crew) {
      const p = s.peds.find((q) => q.id === id);
      if (p && p.alive) p.fixed = { x: v.x - Math.cos(v.heading) * (v.spec.width / 2 + 0.6), z: v.z + Math.sin(v.heading) * (v.spec.width / 2 + 0.6), facing: v.heading };
    }
  }

  /**
   * Close enough to stop: within SERVICE_PARK of the job, or a little further off when the job is in or
   * past a junction (it pulls up short of the junction, not across it: one parked in the box held the
   * crossing traffic up for half a minute).
   */
  private atJob(v: VehicleState, c: ServiceCall): boolean {
    const d = dist(v.x, v.z, c.x, c.z);
    if (d < SERVICE_PARK) return !this.inJunction(v.x, v.z) || d < 5;
    return d < SERVICE_PARK + JUNCTION_SHORT && this.junctionAhead(v);
  }

  private inJunction(x: number, z: number): boolean {
    const g = this.sim.city.traffic;
    for (let i = 0; i < g.nodes.length; i++) {
      const n = g.nodes[i];
      if (Math.abs(n.x - x) < JUNCTION_BOX && Math.abs(n.z - z) < JUNCTION_BOX && g.edges[i].length) return true;
    }
    return false;
  }

  /** A junction box starts within JUNCTION_SHORT ahead (and nearly in line). */
  private junctionAhead(v: VehicleState): boolean {
    const g = this.sim.city.traffic;
    const fx = Math.sin(v.heading);
    const fz = Math.cos(v.heading);
    for (let i = 0; i < g.nodes.length; i++) {
      const n = g.nodes[i];
      const dx = n.x - v.x;
      const dz = n.z - v.z;
      const along = dx * fx + dz * fz;
      if (along < 0 || along > JUNCTION_SHORT + JUNCTION_BOX || Math.abs(dx * fz - dz * fx) > 8 || !g.edges[i].length) continue;
      return true;
    }
    return false;
  }

  /** Off it goes: into the traffic round here (or gone, if nobody can see it). */
  private leave(c: ServiceCall, v: VehicleState): void {
    const s = this.sim;
    c.phase = 'done';
    v.siren = false;
    this.release(c);
    if (!s.inView(v.x, v.z, v.y + 1.5) && dist(v.x, v.z, s.px, s.pz) > 60) {
      s.removeVehicle(v.id);
      return;
    }
    const e = nearestEdge(s.city, v.x, v.z, v.heading);
    if (e.dist === Infinity) return;
    const na = s.city.traffic.nodes[e.a];
    const nb = s.city.traffic.nodes[e.b];
    const fwd = (nb.x - na.x) * Math.sin(v.heading) + (nb.z - na.z) * Math.cos(v.heading) >= 0;
    const from = fwd ? e.a : e.b;
    const to = fwd ? e.b : e.a;
    if (!s.city.traffic.hasEdge(from, to)) return;
    s.traffic.set(v.id, createTrafficBrain(v.id, from, to));
  }

  /** The crew walk off as ordinary people (their truck's gone). */
  private release(c: ServiceCall): void {
    const s = this.sim;
    const v = s.vehicleById(c.vehicle);
    if (v) v.standing = false;
    for (const id of c.crew) {
      const p = s.peds.find((q) => q.id === id);
      if (p && p.alive && p.mode === 'idle') {
        p.fixed = null;
        p.mode = 'walk';
      }
    }
    c.crew.length = 0;
    c.phase = 'done';
  }
}
