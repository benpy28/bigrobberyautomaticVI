import type { Rng } from '../core/rng';
import type { City } from '../world/city';
import type { VehicleState } from '../vehicle/vehicle';
import type { PedState } from './peds';

/** Read-only view of the world handed to AI each step. */
export interface AiContext {
  city: City;
  time: number;
  rng: Rng;
  vehicles: readonly VehicleState[];
  peds: readonly PedState[];
  player: {
    x: number;
    z: number;
    vx: number;
    vz: number;
    heading: number;
    vehicleId: number | null;
    onFoot: boolean;
    alive: boolean;
    /** In the water: officers on foot wait at the quay instead of following. */
    swimming?: boolean;
  };
}
