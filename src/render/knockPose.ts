/**
 * Knocked off their feet (sim `PedState.down`, `player.down`): how far over a person is drawn, per id.
 * Pure maths, render-only (never touches the sim). High / Low tip the box body by `lie` (falling
 * forwards when shoved from behind, backwards otherwise) with the heading frozen at the moment they
 * went down, then a get-up: an arm push, a kneel and up over `RISE` s. Ultra uses `slideX/Z` (the shove
 * as it was when they went down) for the ragdoll's fall direction and its own get-up blend.
 */

/** Seconds to fall flat. */
export const FALL = 0.35;
/** Seconds from lying to standing. */
export const RISE = 0.9;

export interface KnockState {
  /** 0 standing .. 1 flat on the ground. */
  lie: number;
  /** +1 falls on their front (shoved from behind / along the way they faced), -1 onto their back. */
  dir: number;
  /** 0..1: knees bent (getting up). */
  kneel: number;
  /** Facing when they went down (the body doesn't spin as it slides). */
  heading: number;
  /** The shove (m/s) when they went down. */
  slideX: number;
  slideZ: number;
  down: boolean;
  /** Seconds since going down / since starting to get up. */
  t: number;
  upT: number;
  seen: number;
}

const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

export class KnockTracker {
  private m = new Map<number, KnockState>();
  private frame = 0;

  /** Call once per frame before the updates. Forgets people not updated for a while. */
  beginFrame(): void {
    this.frame++;
    if ((this.frame & 63) === 0) for (const [id, s] of this.m) if (this.frame - s.seen > 120) this.m.delete(id);
  }

  /**
   * One person this frame: down now or not, facing, velocity (the shove). Returns their state while
   * they're down or getting up, else null (cheap: no entry for anyone who was never knocked down).
   */
  update(id: number, down: boolean, heading: number, vx: number, vz: number, dt: number): KnockState | null {
    let s = this.m.get(id);
    if (!s) {
      if (!down) return null;
      s = { lie: 0, dir: -1, kneel: 0, heading, slideX: 0, slideZ: 0, down: false, t: 0, upT: 0, seen: 0 };
      this.m.set(id, s);
    }
    s.seen = this.frame;
    if (down) {
      if (!s.down) {
        // going down (again): fall the way the shove points
        const along = vx * Math.sin(heading) + vz * Math.cos(heading);
        const fresh = s.lie < 0.05;
        if (fresh) {
          s.heading = heading;
          s.dir = along > 0.5 ? 1 : -1;
        }
        s.slideX = vx;
        s.slideZ = vz;
        s.down = true;
        s.t = fresh ? 0 : FALL * Math.sqrt(s.lie);
      }
      s.t += dt;
      const u = Math.min(1, s.t / FALL);
      s.lie = Math.max(s.lie, u * u);
      s.kneel = Math.max(0, s.kneel - dt * 4);
      return s;
    }
    if (s.down) {
      s.down = false;
      s.upT = 0;
    }
    s.upT += dt;
    const u = s.upT / RISE;
    if (u >= 1) {
      this.m.delete(id);
      return null;
    }
    // arms push the chest up first, then the knees come under, then they stand
    s.lie = Math.min(s.lie, 1 - smooth(u * 1.4));
    s.kneel = Math.sin(Math.PI * Math.min(1, u * 1.15)) * (u < 0.5 ? smooth(u * 3) : 1);
    return s;
  }

  get size(): number {
    return this.m.size;
  }
}
