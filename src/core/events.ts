/** Typed synchronous event bus. Simulation systems publish facts; HUD/audio/render subscribe. */
import type { Crime } from '../systems/wanted';
import type { WeaponId } from '../player/player';

export interface GameEvents {
  /** `victims`, `vehicleId`, `byCar`: as passed to sim.crime (who it was done to, the vehicle involved). */
  crime: { crime: Crime; x: number; z: number; victims?: number[]; vehicleId?: number; byCar?: boolean };
  gunfire: { x: number; z: number };
  wantedChanged: { stars: number; previous: number };
  evaded: { stars: number; reward: number };
  cash: { amount: number; reason: string };
  vehicleEntered: { vehicleId: number; jacked: boolean };
  vehicleExited: { vehicleId: number };
  driverEjected: { vehicleId: number; x: number; z: number };
  vehicleDestroyed: { vehicleId: number; x: number; z: number };
  pedKilled: { pedId: number; x: number; z: number };
  /** Fishing (fishing.ts): a bite on the line, and what you landed. */
  fishBite: { x: number; z: number };
  fishCaught: { id: string; x: number; z: number };
  /** The player hurt someone (for the F3 debug screen's damage numbers). `health` is after the hit. */
  /** `pedId` -1 with `vehicleId`: someone in that car's front seats (shot through the glass). */
  /**
   * `sx`/`sz`: where it came from (the shooter, the blast's centre, the car or thrown thing; a fire: where
   * they stand). `kind`: the weapon (a WeaponId for your rounds and blows, an NPC's gun: 'pistol' | 'rifle'
   * | 'shotgun') or the cause: 'blast' | 'debris' | 'fire'.
   */
  pedHit: { pedId: number; vehicleId?: number; amount: number; part: 'head' | 'torso' | 'arm' | 'leg'; health: number; maxHealth: number; x: number; y: number; z: number; sx: number; sz: number; kind: string };
  /**
   * A round or a blast hit a body on the ground (dead: no damage). (x, y, z) where; (dx, dy, dz) the unit
   * direction it was travelling (a blast: away from its centre); `kind` as pedHit's.
   */
  corpseHit: { pedId: number; x: number; y: number; z: number; dx: number; dy: number; dz: number; part: 'head' | 'torso' | 'arm' | 'leg'; kind: string };
  /** The player's round hit a vehicle's bodywork or a tyre (debug damage numbers). */
  vehicleHit: { vehicleId: number; amount: number; part: 'body' | 'tyre'; health: number; maxHealth: number; x: number; y: number; z: number };
  /**
   * The player took damage (`amount` after the adrenaline buff, before armour). `x`/`z` is where it
   * came from when that's known (a shooter, a car, a blast), for the HUD's damage-direction arc.
   */
  playerHurt: { amount: number; health: number; cause: 'shot' | 'car' | 'blast' | 'melee' | 'crash' | 'fire' | 'fall' | 'other'; x?: number; z?: number; part?: 'head' | 'torso' | 'arm' | 'leg' };
  /** An officer fired a launcher at your tank (a traced explosive round): where it went off, and whether it hit the tank. */
  policeLauncher: { x: number; y: number; z: number; fromX: number; fromZ: number; hit: boolean };
  playerWasted: Record<string, never>;
  playerBusted: Record<string, never>;
  notify: { text: string };
  slept: Record<string, never>;
  speech: { pedId: number };
  propHit: { kind: string; x: number; z: number };
  carHit: { part: string; x: number; z: number };
  arcade: Record<string, never>;
  /** The player started reloading (`time`: expected seconds to fill it; a tube counts the shells to go). */
  reloadStart: { weapon: WeaponId; time: number };
  /** A shell pushed into a tube (pump shotgun), one per shell. */
  reloadShell: { weapon: WeaponId };
  /** The reload finished (`complete`) or was cut short (gun switched, got in a car, knocked down, swimming). */
  reloadEnd: { weapon: WeaponId; complete: boolean };
  /** The trigger pulled on an empty gun (it starts reloading). */
  dryFire: { weapon: WeaponId };
}

type Handler<T> = (payload: T) => void;

export class EventBus<E extends object = GameEvents> {
  private handlers: { [K in keyof E]?: Handler<E[K]>[] } = {};

  on<K extends keyof E>(type: K, fn: Handler<E[K]>): () => void {
    const list = (this.handlers[type] ??= []);
    list.push(fn);
    return () => {
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    };
  }

  emit<K extends keyof E>(type: K, payload: E[K]): void {
    const list = this.handlers[type];
    if (!list) return;
    for (const fn of list.slice()) fn(payload);
  }

  clear(): void {
    this.handlers = {};
  }
}
