/**
 * Boats that go down without a blast (sim `boatSunk`: holed or smashed on a quay; `vehicleDestroyed`
 * with no explosion): render-only. A boat that dies with no explosion near it is "sunk": it keeps its
 * paint (no burnt shell, no flames), settles stern first with a list, goes under and is hidden once
 * it's well below the surface; bubbles and foam come up over it for a while. A boat blown up keeps
 * the wreck look and fire. Pure maths, no Three.js.
 */

export interface SinkState {
  /** Sim time it went down. */
  t0: number;
  /** True: sank (no blast). False: blown up (burns as before). */
  sunk: boolean;
  /** -1 / +1: which way it lists. */
  side: number;
}

export interface Blast {
  x: number;
  z: number;
  t: number;
}
interface BoatLike {
  id: number;
  x: number;
  z: number;
  alive: boolean;
  spec: { body: string; length: number };
}

export class SinkTracker {
  private m = new Map<number, SinkState>();
  private sweep = 0;

  /** Once a frame: note boats that just died, and how (a blast within reach of the hull, or not). */
  update(vehicles: readonly BoatLike[], explosions: readonly Blast[], time: number): void {
    for (const v of vehicles) {
      if (v.alive || v.spec.body !== 'boat' || this.m.has(v.id)) continue;
      let blast = false;
      for (const e of explosions) {
        const r = v.spec.length / 2 + 8;
        if (e.t < 1.5 && (e.x - v.x) ** 2 + (e.z - v.z) ** 2 < r * r) blast = true;
      }
      this.m.set(v.id, { t0: time, sunk: !blast, side: v.id % 2 ? 1 : -1 });
    }
    if (++this.sweep > 300 && this.m.size) {
      this.sweep = 0;
      const live = new Set<number>();
      for (const v of vehicles) live.add(v.id);
      for (const id of this.m.keys()) if (!live.has(id)) this.m.delete(id);
    }
  }

  /** The boat's sinking (no blast), or null (afloat, or blown up). */
  sinking(id: number): SinkState | null {
    const s = this.m.get(id);
    return s && s.sunk ? s : null;
  }
}

export interface SinkPose {
  /** Bow up (radians, positive = nose up). */
  pitch: number;
  /** List to one side (radians). */
  roll: number;
  /** How far the hull's base has gone below the surface (m). */
  depth: number;
  /** 0..1: water churning over it (bubbles, foam). */
  churn: number;
  /** Well under: stop drawing it. */
  gone: boolean;
}

const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/**
 * `t` seconds after it was holed: it wallows for a moment, the stern fills and drops (bow up), it
 * lists, then the whole hull slides under, faster as it fills.
 */
export function sinkPose(t: number, height: number, length: number, side: number, out: SinkPose): SinkPose {
  const fill = smooth(t / 3.5);
  out.pitch = (0.16 + Math.min(0.2, 3 / Math.max(3, length) * 0.12)) * fill + Math.sin(t * 2.1) * 0.025 * (1 - fill);
  out.roll = side * (0.2 * smooth(t / 4.5) + Math.sin(t * 1.7) * 0.03);
  out.depth = 0.1 * t + 0.08 * t * t;
  const under = height + length * Math.sin(out.pitch) * 0.5 + 0.6;
  out.gone = out.depth > under;
  out.churn = out.gone ? Math.max(0, 1 - (out.depth - under) / 3) : 1;
  return out;
}
