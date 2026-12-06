/**
 * Gridlock watch for a full Simulation: driven cars (traffic and police) sitting still near a
 * junction for a long time while not waiting at a red light.
 */
import type { Simulation } from '../../src/game/simulation';
import { speed, type VehicleState } from '../../src/vehicle/vehicle';

export interface Jam {
  id: number;
  kind: string;
  x: number;
  z: number;
  /** Longest unbroken stretch stopped near a junction (s). */
  t: number;
  why: string;
}

export class GridlockWatch {
  private still = new Map<number, number>();
  /** Longest stop per car so far. */
  readonly worst = new Map<number, Jam>();
  /** `near`: only watch cars within `r` m of (x, z) (a test about one spot, not the whole city). */
  constructor(private sim: Simulation, private radius = 30, private near: { x: number; z: number; r: number } | null = null) {}

  private nearJunction(v: VehicleState): boolean {
    const r = this.radius;
    for (const n of this.sim.city.traffic.nodes) {
      const dx = n.x - v.x;
      const dz = n.z - v.z;
      if (Math.abs(dx) < r && Math.abs(dz) < r && dx * dx + dz * dz < r * r) return true;
    }
    return false;
  }

  /** Call once per step after sim.step. */
  sample(dt: number): void {
    const seen = new Set<number>();
    for (const v of this.sim.vehicles) {
      if (!v.alive || (v.driver !== 'npc' && v.driver !== 'police')) continue;
      const b = this.sim.traffic.get(v.id);
      if (!b && !this.sim.police.has(v.id)) continue;
      // Police units parked at a job, or crews out, are not a jam.
      const u = this.sim.police.get(v.id);
      if (u && (u.crewOut || u.mode !== 'patrol')) continue;
      seen.add(v.id);
      const far = this.near !== null && Math.hypot(v.x - this.near.x, v.z - this.near.z) > this.near.r;
      if (far || speed(v) >= 0.5 || b?.brakingFor === 'light' || !this.nearJunction(v)) {
        this.still.delete(v.id);
        continue;
      }
      const t = (this.still.get(v.id) ?? 0) + dt;
      this.still.set(v.id, t);
      const w = this.worst.get(v.id);
      if (!w || t > w.t) this.worst.set(v.id, { id: v.id, kind: v.spec.kind, x: v.x, z: v.z, t, why: b ? `${b.brakingFor}${b.blockerId !== undefined ? ` by ${b.blockerId}` : ''}` : 'police' });
    }
    for (const id of [...this.still.keys()]) if (!seen.has(id)) this.still.delete(id);
  }

  /** The longest jam so far. */
  longest(): Jam | null {
    let best: Jam | null = null;
    for (const j of this.worst.values()) if (!best || j.t > best.t) best = j;
    return best;
  }
}
