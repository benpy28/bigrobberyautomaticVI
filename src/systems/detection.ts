/**
 * Crime detection: how the police find out. Nothing is instant unless a cop
 * personally sees it. Pure logic - the simulation answers perception queries.
 *
 *  Incident   - a crime at a place and time. Reported at most once.
 *
 *  Police     - a cop (car, foot, helicopter) with the player in its view cone
 *               and line of sight: reported instantly AND police get a live fix.
 *
 *  CCTV       - a working camera whose cone contains the player: reported after
 *               CCTV_DELAY. Cameras can be shot out beforehand.
 *
 *  Witnesses  - civilians who saw the crime (view cone + line of sight) start
 *               NOTICING: an awareness meter fills while they can see the
 *               player (faster when close) and drains when they can't. At 1.0
 *               they have identified the player and start CALLING (fleeing,
 *               phone out). The call lands after their call timer unless they
 *               are killed or intimidated (player aims at them up close).
 *
 *  Ear witnesses - people nearby who only HEARD it (shots, a killing) but never
 *               saw who did it. They phone it in too, but can't describe you:
 *               the police get a search area and no suspect.
 *
 *  A report gives the police the incident location only (a search area), not
 *  the player's live position. `described` says whether it came with your
 *  description (police, CCTV, or a witness who saw you): only then can officers
 *  chase you on sight.
 */
import type { Crime } from './wanted';

export const WITNESS_RANGE = 40; // m, max distance a civilian can witness from
export const WITNESS_FOV = (150 * Math.PI) / 180; // full cone angle
export const HEARING_RANGE = 26; // gunshots this close turn a civilian's head
export const CALL_DELAY_MIN = 4;
export const CALL_DELAY_MAX = 7.5;
export const CCTV_DELAY = 1.5;
export const AWARENESS_DRAIN = 0.3; // per second without line of sight
export const INTIMIDATE_RANGE = 12;
/** People this close who hear shots (or a killing) phone it in even if they never saw you. */
export const EARSHOT = 55;
/** An ear witness who then gets a look at you this close can describe you after all. */
export const LOOK_RANGE = 22;
/**
 * Someone it happened to (or right in front of) gets away before dialling: they only start the
 * call once you can't see them or they're this far off (m), and have been for SAFE_HOLD seconds.
 * Hit again or shot at while on the phone, they drop the call and run (`interrupt`).
 */
export const SAFE_RANGE = 30;
export const SAFE_HOLD = 1;

export interface Incident {
  id: number;
  crime: Crime;
  x: number;
  z: number;
  time: number;
  reported: boolean;
  /** The vehicle a witness saw involved (stolen, ran someone down, shot from): its plate goes out with the report. */
  vehicleId?: number;
  /** Done from the wheel of a stolen tank (wanted.ts RAMPAGE_CRIMES): it counts for more when reported. */
  rampage?: boolean;
}

/** noticing: staring to identify you; fleeing: knows who you are, getting away first; calling: on the phone. */
export type WitnessState = 'noticing' | 'fleeing' | 'calling';

export interface WitnessRecord {
  pedId: number;
  incidents: number[];
  awareness: number; // 0..1
  state: WitnessState;
  callTimer: number;
  callDuration: number;
  /** Only heard it: the call gives no description. */
  heardOnly: boolean;
  /** Fleeing: seconds they've been out of your sight (or far enough off). */
  safeFor?: number;
  /** They recognised a wanted fugitive here (no crime): the call is a sighting (see `sighted`). */
  sighting?: { x: number; z: number };
}

export interface CctvRecord {
  incidentId: number;
  cameraId: number;
  timer: number;
}

export type ReportSource = 'police' | 'cctv' | 'witness';

export interface Report {
  source: ReportSource;
  incidents: Incident[];
  /** Where the police will search (the most recent incident location). */
  x: number;
  z: number;
  /** The police know what you look like (they can chase you on sight). */
  described: boolean;
  /** Only a sighting of someone already wanted: a fresh search area, no crime, no heat, no live fix. */
  sighting?: boolean;
}

export interface Observers {
  policeSaw: boolean;
  /** Camera ids whose cone currently contains the player. */
  cameras: readonly number[];
  /** Civilians who saw the crime, with their distance to the player. `instant` = no need to
   *  identify first (they were shot at / it happened right in front of them). */
  peds: readonly { id: number; dist: number; instant?: boolean; heard?: boolean }[];
}

export interface PerceptionQuery {
  /** Distance to the player if this ped can currently see them, else -1. */
  pedSeesPlayer(pedId: number): number;
  pedAlive(pedId: number): boolean;
  /** True if the player is aiming a weapon at this ped from close range. */
  pedIntimidated(pedId: number): boolean;
  cameraAlive(cameraId: number): boolean;
}

/** Starting awareness when the crime is witnessed at distance d. */
export function initialAwareness(d: number): number {
  return Math.max(0.1, 0.85 * (1 - d / WITNESS_RANGE));
}

/** Awareness gain per second while the witness can see the player at distance d. */
export function awarenessRate(d: number): number {
  return Math.max(0.15, 1.6 * (1 - d / WITNESS_RANGE));
}

export class DetectionSystem {
  readonly incidents = new Map<number, Incident>();
  readonly witnesses = new Map<number, WitnessRecord>();
  cctv: CctvRecord[] = [];
  private nextId = 1;

  constructor(private readonly random: () => number) {}

  /**
   * Record a crime. Returns a report immediately if police saw it, otherwise
   * null (witnesses / CCTV may report it later).
   */
  register(crime: Crime, x: number, z: number, time: number, obs: Observers, vehicleId?: number, rampage = false): Report | null {
    const inc: Incident = { id: this.nextId++, crime, x, z, time, reported: false, vehicleId, rampage };
    this.incidents.set(inc.id, inc);
    if (obs.policeSaw) {
      inc.reported = true;
      return { source: 'police', incidents: [inc], x, z, described: true };
    }
    for (const cam of obs.cameras) this.cctv.push({ incidentId: inc.id, cameraId: cam, timer: CCTV_DELAY });
    for (const p of obs.peds) {
      let w = this.witnesses.get(p.id);
      if (!w) {
        w = { pedId: p.id, incidents: [], awareness: 0, state: 'noticing', callTimer: 0, callDuration: 0, heardOnly: !!p.heard };
        this.witnesses.set(p.id, w);
      } else if (!p.heard) w.heardOnly = false;
      w.incidents.push(inc.id);
      if (w.state === 'noticing' && p.heard) {
        // Heard it, didn't see it: on the phone straight away, with nothing to describe.
        w.awareness = 1;
        w.state = 'calling';
        w.callDuration = CALL_DELAY_MIN + (CALL_DELAY_MAX - CALL_DELAY_MIN) * this.random();
        w.callTimer = w.callDuration;
      } else if (w.state === 'noticing' && p.instant) {
        // It happened to them or right in front of them: no need to stare, but they get away
        // from you before they dial (nobody stands on the phone next to someone hitting them).
        w.awareness = 1;
        w.state = 'fleeing';
        w.safeFor = 0;
      } else if (w.state === 'noticing') w.awareness = Math.min(1, Math.max(w.awareness, initialAwareness(p.dist)));
    }
    return null;
  }

  /**
   * Someone recognised the wanted player at (x, z) (ai/fugitive.ts): they get away first and phone
   * it in once out of your sight, like any witness (killed or intimidated first: no call). Not a
   * crime: the report is a sighting. Nothing new if they're already a witness, or if
   * `maxOpen` sighting calls are already on the go. Returns whether they'll call.
   */
  sighted(pedId: number, x: number, z: number, maxOpen = 2): boolean {
    if (this.witnesses.has(pedId)) return false;
    let open = 0;
    for (const w of this.witnesses.values()) if (w.sighting && w.incidents.length === 0) open++;
    if (open >= maxOpen) return false;
    this.witnesses.set(pedId, {
      pedId, incidents: [], awareness: 1, state: 'fleeing', callTimer: 0, callDuration: 0, heardOnly: false, safeFor: 0, sighting: { x, z },
    });
    return true;
  }

  update(dt: number, q: PerceptionQuery): Report[] {
    const reports: Report[] = [];

    // CCTV.
    const keep: CctvRecord[] = [];
    for (const c of this.cctv) {
      const inc = this.incidents.get(c.incidentId);
      if (!inc || inc.reported) continue;
      // A camera destroyed before the footage is sent never reports.
      if (!q.cameraAlive(c.cameraId)) continue;
      c.timer -= dt;
      if (c.timer <= 0) {
        inc.reported = true;
        reports.push({ source: 'cctv', incidents: [inc], x: inc.x, z: inc.z, described: true });
      } else keep.push(c);
    }
    this.cctv = keep;

    // Witnesses.
    for (const [id, w] of this.witnesses) {
      // Incidents already reported (and possibly forgotten) by someone else are not open.
      w.incidents = w.incidents.filter((i) => {
        const inc = this.incidents.get(i);
        return inc !== undefined && !inc.reported;
      });
      const open = w.incidents;
      if (!q.pedAlive(id) || (open.length === 0 && !w.sighting)) {
        this.witnesses.delete(id);
        continue;
      }
      if (w.state === 'noticing') {
        const d = q.pedSeesPlayer(id);
        if (d >= 0) w.awareness += awarenessRate(d) * dt;
        else w.awareness -= AWARENESS_DRAIN * dt;
        if (w.awareness <= 0) {
          this.witnesses.delete(id); // lost track of the player: no ID, no call
          continue;
        }
        if (w.awareness >= 1) {
          w.awareness = 1;
          this.startCall(w);
        }
      } else if (w.state === 'fleeing') {
        if (q.pedIntimidated(id)) {
          this.witnesses.delete(id); // too scared to call
          continue;
        }
        const d = q.pedSeesPlayer(id);
        w.safeFor = d < 0 || d >= SAFE_RANGE ? (w.safeFor ?? 0) + dt : 0;
        if (w.safeFor >= SAFE_HOLD) this.startCall(w);
      } else {
        if (q.pedIntimidated(id)) {
          this.witnesses.delete(id); // dropped the phone
          continue;
        }
        // Someone who only heard it might still get a good look at you while they're on the phone.
        if (w.heardOnly) {
          const d = q.pedSeesPlayer(id);
          if (d >= 0 && d < LOOK_RANGE) w.heardOnly = false;
        }
        w.callTimer -= dt;
        if (w.callTimer <= 0 && open.length === 0 && w.sighting) {
          reports.push({ source: 'witness', incidents: [], x: w.sighting.x, z: w.sighting.z, described: true, sighting: true });
          this.witnesses.delete(id);
        } else if (w.callTimer <= 0) {
          const incs = open.map((i) => this.incidents.get(i)!);
          for (const inc of incs) inc.reported = true;
          const last = incs[incs.length - 1];
          reports.push({ source: 'witness', incidents: incs, x: last.x, z: last.z, described: !w.heardOnly });
          this.witnesses.delete(id);
        }
      }
    }

    // Forget old, settled incidents.
    for (const [id, inc] of this.incidents) {
      if (inc.reported && !this.cctv.some((c) => c.incidentId === id)) this.incidents.delete(id);
    }
    return reports;
  }

  private startCall(w: WitnessRecord): void {
    w.state = 'calling';
    w.callDuration = CALL_DELAY_MIN + (CALL_DELAY_MAX - CALL_DELAY_MIN) * this.random();
    w.callTimer = w.callDuration;
  }

  /**
   * A witness was hit, or shot at from close by: whatever they were doing, they drop the phone and
   * run. The call starts over once they're safe (they still know who you are: it isn't forgotten).
   */
  interrupt(pedId: number): void {
    const w = this.witnesses.get(pedId);
    if (!w || w.state === 'noticing') return;
    w.state = 'fleeing';
    w.safeFor = 0;
  }

  /** Everything known to police is now moot (wanted cleared, player died, etc.). */
  clear(): void {
    this.incidents.clear();
    this.witnesses.clear();
    this.cctv = [];
  }

  get callers(): number {
    let n = 0;
    for (const w of this.witnesses.values()) if (w.state === 'calling') n++;
    return n;
  }

  /** Witnesses not (yet) on the phone: staring at you, or getting away before they call. */
  get noticing(): number {
    let n = 0;
    for (const w of this.witnesses.values()) if (w.state !== 'calling') n++;
    return n;
  }

  get pendingCctv(): number {
    return this.cctv.length;
  }
}

/** Is target inside a view cone (heading, full fov angle, range)? Pure geometry. */
export function inViewCone(ox: number, oz: number, heading: number, fov: number, range: number, tx: number, tz: number): boolean {
  const dx = tx - ox;
  const dz = tz - oz;
  const d2 = dx * dx + dz * dz;
  if (d2 > range * range) return false;
  if (d2 < 1e-6) return true;
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  const cos = (dx * fx + dz * fz) / Math.sqrt(d2);
  return cos >= Math.cos(fov / 2);
}
