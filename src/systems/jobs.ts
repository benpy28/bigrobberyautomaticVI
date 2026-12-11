/**
 * Jobs: legal gigs and criminal contracts, offered through the phone.
 *
 *  rideshare - pick a passenger up at the curb, drive them to their stop.
 *              Pay by distance; the tip drops with every bump and crash.
 *  courier   - collect a package from one business, deliver it to another
 *              before the timer runs out. On foot or by car.
 *  smuggle   - collect a bag at the docks, drop it across town. Getting
 *              stopped or arrested with it means a trafficking charge.
 *
 * Hit contracts are their own thing now (contracts.ts: handlers at three dens).
 * Pure data and generation; the simulation runs the stages.
 */
import type { Rng } from '../core/rng';
import type { City } from '../world/city';
import type { VehicleSpec } from '../vehicle/specs';

export type JobKind = 'rideshare' | 'courier' | 'smuggle';

export interface Point {
  x: number;
  z: number;
}

export interface JobOffer {
  id: number;
  kind: JobKind;
  title: string;
  desc: string;
  pay: number;
  pickup: Point;
  dropoff: Point;
  /** Seconds allowed (0 = no limit). */
  timeLimit: number;
}

export type JobStage = 'pickup' | 'deliver';

export interface ActiveJob extends JobOffer {
  stage: JobStage;
  t: number;
  /** Ped id of the passenger. */
  pedId: number;
  /** Rideshare: ride quality 0..1 (drops with crashes). */
  rating: number;
  /** Rideshare: the vehicle the passenger got into, and how long you've been out of it. */
  vehicleId?: number;
  outT?: number;
}

/** A rideshare passenger waits this long (s) in the car while you're out of it. */
export const RIDE_WAIT = 20;

/**
 * Passenger rules: will a rideshare fare get into this? Null if yes, else the line they say. A
 * proper car with a seat for them: no motorbike or bicycle, boat, tank, bus or cable car, nothing
 * on fire and no police car.
 */
export function rideRefusal(spec: VehicleSpec, burning: boolean, police: boolean): string | null {
  if (burning) return '"Your car is ON FIRE. I\'ll walk."';
  if (police) return '"In a police car? No thanks."';
  if (spec.body === 'bike') return '"On the back of that? Get a car."';
  if (spec.body === 'boat') return '"I booked a car, not a boat."';
  if (spec.body === 'tank') return '"...is that a tank? I\'ll get a cab."';
  if (spec.body === 'bus' || spec.body === 'cablecar' || spec.body === 'truck') return '"I booked a car. Come back in a car."';
  return null;
}

const FIRST = ['Dana', 'Marco', 'Priya', 'Jules', 'Wen', 'Tasha', 'Diego', 'Noor', 'Kai', 'Rosa', 'Omar', 'Lena'];
const LAST = ['Okafor', 'Lindqvist', 'Mendez', 'Huang', 'Kowalski', 'Reyes', 'Nakamura', 'Duarte', 'Haddad', 'Moreau'];

export function generateOffer(id: number, kind: JobKind, city: City, rng: Rng, near: Point): JobOffer {
  const doors = city.buildings.map((b) => b.door);
  const pickDoor = (min: number, max: number, from: Point): Point => {
    for (let i = 0; i < 60; i++) {
      const d = rng.pick(doors);
      const dd = Math.hypot(d.x - from.x, d.z - from.z);
      if (dd >= min && dd <= max) {
        const f = { x: Math.sin(d.facing), z: Math.cos(d.facing) };
        return { x: d.x + f.x * 3, z: d.z + f.z * 3 };
      }
    }
    const d = rng.pick(doors);
    return { x: d.x, z: d.z };
  };
  const name = `${rng.pick(FIRST)} ${rng.pick(LAST)}`;
  switch (kind) {
    case 'rideshare': {
      const pickup = pickDoor(60, 250, near);
      const dropoff = pickDoor(200, 600, pickup);
      const km = Math.hypot(dropoff.x - pickup.x, dropoff.z - pickup.z) / 1000;
      return {
        id, kind, title: `Ride for ${name.split(' ')[0]}`, desc: `${city.districtAt(pickup.x, pickup.z).name} → ${city.districtAt(dropoff.x, dropoff.z).name}`,
        pay: Math.round(25 + km * 160), pickup, dropoff, timeLimit: 0,
      };
    }
    case 'courier': {
      const pickup = pickDoor(40, 250, near);
      const dropoff = pickDoor(250, 650, pickup);
      const dist = Math.hypot(dropoff.x - pickup.x, dropoff.z - pickup.z);
      return {
        id, kind, title: 'Courier run', desc: `Package from ${city.districtAt(pickup.x, pickup.z).name} to ${city.districtAt(dropoff.x, dropoff.z).name}`,
        pay: Math.round(60 + dist * 0.35), pickup, dropoff, timeLimit: Math.round(40 + dist / 7),
      };
    }
    case 'smuggle': {
      const docks = city.blocks.filter((b) => b.district === 'harbor' || b.district === 'strip');
      const k = rng.pick(docks);
      const pickup = { x: k.box.minX + 2.5, z: (k.box.minZ + k.box.maxZ) / 2 };
      const dropoff = pickDoor(300, 700, pickup);
      return {
        id, kind, title: 'Discreet delivery', desc: `A bag from the docks to ${city.districtAt(dropoff.x, dropoff.z).name}. Don't get stopped with it.`,
        pay: Math.round(rng.range(1800, 4200) / 50) * 50, pickup, dropoff, timeLimit: 0,
      };
    }
  }
}

export const JOB_KINDS: JobKind[] = ['rideshare', 'courier', 'smuggle'];
