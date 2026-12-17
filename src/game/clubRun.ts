/**
 * The Strip's empty club (world/stripClub.ts) in the running game: one bouncer on the door while you're
 * about. He never moves (`fixed`), never leaves his post, and T gets you a straight-faced line from the
 * `bouncerTalk` bank ("Go on in."). Inside there is nobody at all: the sim's customer pass skips the
 * building (`emptyBuilding`). No money, no crime, no prompt of its own. His own Rng stream and the activity
 * id range, so the main stream never shifts.
 */
import { Rng } from '../core/rng';
import { dist } from '../core/math';
import { ageCodeOfFace, sexOfFace } from '../core/personTraits';
import type { PedState } from '../ai/peds';
import type { Simulation } from './simulation';

/** He's put on the door while you're within this of it, taken off past BOUNCER_FAR (out of sight). */
export const BOUNCER_NEAR = 80;
export const BOUNCER_FAR = 120;

/** A face seed for him: a man of 25-45 (the first one from a fixed start, no Rng draw). */
export function bouncerFace(): number {
  for (let f = 0xb0c0; ; f++) {
    const age = ageCodeOfFace(f);
    if (sexOfFace(f, false) === 0 && age > 0.12 && age < 0.42) return f;
  }
}

const FALLBACK = ['Go on in.', 'Enjoy your evening.', 'Evening.'];

export class ClubRun {
  bouncer: PedState | null = null;
  private rng: Rng;

  constructor(private readonly sim: Simulation) {
    this.rng = new Rng((sim.city.seed ^ 0xc1b5) >>> 0);
  }

  /** The building nobody is ever put inside (customers, regulars): -1 if the city has no club. */
  get emptyBuilding(): number {
    return this.sim.city.club?.building ?? -1;
  }

  keepsPed(id: number): boolean {
    return !!this.bouncer && this.bouncer.id === id;
  }

  isBouncer(p: PedState): boolean {
    return this.bouncer === p;
  }

  step(): void {
    const s = this.sim;
    const c = s.city.club;
    if (!c) return;
    const d = dist(c.bouncerX, c.bouncerZ, s.px, s.pz);
    const b = this.bouncer;
    if (b) {
      // Gone if he's dead and you've left, or you're far off and can't see the spot.
      const gone = !s.peds.includes(b);
      if (gone || (d > BOUNCER_FAR && !s.inView(c.bouncerX, c.bouncerZ))) {
        if (!gone) s.removePed(b);
        this.bouncer = null;
      }
      return;
    }
    if (d > BOUNCER_NEAR || s.inView(c.bouncerX, c.bouncerZ)) return;
    const p = s.spawnPedFrom(this.rng, c.bouncerX, c.bouncerZ);
    p.fixed = { x: c.bouncerX, z: c.bouncerZ, facing: c.bouncerFacing };
    p.mode = 'idle';
    p.heading = c.bouncerFacing;
    p.armed = false;
    p.face = bouncerFace();
    p.shirt = 0x141414;
    p.pants = 0x1a1a1f;
    p.y = s.city.groundHeight(c.bouncerX, c.bouncerZ);
    this.bouncer = p;
  }

  /** T at the bouncer: a bank line, said straight. True if it was him. */
  talk(p: PedState): boolean {
    if (!this.isBouncer(p) || !p.alive) return false;
    const s = this.sim;
    p.heading = Math.atan2(s.px - p.x, s.pz - p.z);
    const name = `Bouncer, ${s.city.club!.name}`;
    if (s.gunDrawn()) s.say('Put that away, friend. Then we can talk.', { ped: p, name, prio: 3, t: 3 });
    else s.sayKey('bouncerTalk', p, FALLBACK, { name, prio: 3, t: 3.4 });
    return true;
  }
}
