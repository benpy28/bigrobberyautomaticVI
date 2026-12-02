/**
 * Jobs: legal gigs and criminal contracts, offered through the phone.
 *
 *  rideshare - pick a passenger up at the curb, drive them to their stop.
 *              Pay by distance; the tip drops with every bump and crash.
 *  courier   - collect a package from one business, deliver it to another
 *              before the timer runs out. On foot or by car.
 *  hit       - a named target with a description and rough area. Pays big;
 *              more if it looks like a traffic accident.
 *  smuggle   - collect a bag at the docks, drop it across town. Getting
 *              stopped or arrested with it means a trafficking charge.
 *
 * Pure data and generation; the simulation runs the stages.
 */
import type { Rng } from '../core/rng';
import type { City } from '../world/city';

export type JobKind = 'rideshare' | 'courier' | 'hit' | 'smuggle';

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
  /** Hit target's look. */
  target?: { name: string; shirt: number; pants: number; hat: number | null; armed: boolean };
}

export type JobStage = 'pickup' | 'deliver';

export interface ActiveJob extends JobOffer {
  stage: JobStage;
  t: number;
  /** Ped id of the passenger / hit target. */
  pedId: number;
  /** Rideshare: ride quality 0..1 (drops with crashes). */
  rating: number;
}

const FIRST = ['Dana', 'Marco', 'Priya', 'Jules', 'Wen', 'Tasha', 'Diego', 'Noor', 'Kai', 'Rosa', 'Omar', 'Lena'];
const LAST = ['Okafor', 'Lindqvist', 'Mendez', 'Huang', 'Kowalski', 'Reyes', 'Nakamura', 'Duarte', 'Haddad', 'Moreau'];
const CLOTHES: [string, number][] = [['gold jacket', 0xd4a017], ['red tracksuit', 0xc1121f], ['white suit', 0xf4f4f4], ['green hoodie', 0x2a9d8f], ['purple coat', 0x7b2cbf]];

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
    case 'hit': {
      const [what, shirt] = rng.pick(CLOTHES);
      const area = pickDoor(150, 500, near);
      const armed = rng.chance(0.4);
      return {
        id, kind, title: `Contract: ${name}`, desc: `Wears a ${what}. Last seen around ${city.districtAt(area.x, area.z).name}.${armed ? ' Carries a gun.' : ''} Bonus if it looks like an accident.`,
        pay: Math.round(rng.range(3000, 8000) / 100) * 100, pickup: area, dropoff: area, timeLimit: 0,
        target: { name, shirt, pants: 0x111827, hat: rng.chance(0.5) ? 0x111111 : null, armed },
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

export const JOB_KINDS: JobKind[] = ['rideshare', 'courier', 'hit', 'smuggle'];
