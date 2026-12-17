/**
 * People riding a vehicle, drawn with the detailed people rig (Ultra / desktop High: peopleHD's
 * `poseSeat`) instead of figures baked into the vehicle's model: the cable car's gripman, conductor and
 * riders (outward benches at the open ends, the cabin benches, standing on the running boards holding a
 * pole). Pure: places in the vehicle's chassis frame (metres; +z the car's front end, heading 0 = facing
 * +z), chosen by a hash of the vehicle id so a car keeps its riders. The renderer moves them with the car.
 */
import { PANTS, SHIRTS, SKINS } from '../ai/peds';

export interface Rider {
  /** Chassis-local position: the seat's top (seated) or the floor under the feet (standing). */
  x: number;
  y: number;
  z: number;
  /** Chassis-local heading (0 faces +z). */
  heading: number;
  /** PersonDraw.seat: 1 seated, 2 standing holding a pole, 3 at the grip lever. */
  seat: 1 | 2 | 3;
  knee: number;
  hand: number;
  face: number;
  shirt: number;
  pants: number;
  skin: number;
}

function hash(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

/** Crew uniform (navy jacket, dark trousers): not the police hat colour, so they dress as civilians. */
const CREW_SHIRT = 0x1f3a5f;
const CREW_PANTS = 0x23262b;
/** Face seeds for riders: far from any pedestrian's id-derived seed. */
const FACE_BASE = 0x3c0000;

/** Deck top and seat heights of the detailed cable car (vehicleSpecialHD.buildCableCar). */
const DECK = 1.22;
const END_SEAT = 1.575;
const CABIN_SEAT = 1.68;
const BOARD = 0.745;

/** The riders of cable car `id` (fills and returns `out`). */
export function cableCarRiders(id: number, out: Rider[] = []): Rider[] {
  out.length = 0;
  let slot = 0;
  const person = (x: number, y: number, z: number, heading: number, seat: 1 | 2 | 3, knee: number, hand: number, crew: boolean): void => {
    const s = slot++;
    const r = (k: number) => hash(id * 131 + s, k);
    out.push({
      x, y, z, heading, seat, knee, hand,
      face: FACE_BASE + id * 32 + s,
      shirt: crew ? CREW_SHIRT : SHIRTS[Math.floor(r(1) * SHIRTS.length)],
      pants: crew ? CREW_PANTS : PANTS[Math.floor(r(2) * PANTS.length)],
      skin: SKINS[Math.floor(r(3) * SKINS.length)],
    });
  };
  // the gripman at the grip on the front deck, the conductor at the back brake
  person(0, DECK, 2.92, 0, 3, 0, 1, true);
  person(0, DECK, -2.92, Math.PI, 3, 0, 1, true);
  const busy = 0.35 + hash(id, 7) * 0.5; // how full this car is
  // on the running boards by the outer pole, facing the car, a hand on the pole (that end's outer
  // bench seat stays free: their legs would be in the way)
  const board = [false, false, false, false];
  for (const sx of [-1, 1])
    for (const zs of [-1, 1])
      if (hash(id * 13 + sx, zs) < busy * 0.45) {
        board[(sx + 1) + (zs + 1) / 2] = true;
        const hand = hash(id, zs + sx * 3) < 0.5 ? 1 : -1;
        // (facing -x the person's left is +z: the hand holding on is beside the pole)
        person(sx * 1.6, BOARD, zs * 3.88 - sx * 0.17 * hand, -sx * (Math.PI / 2), 2, 0, hand, false);
      }
  // outward-facing benches at the open ends: legs over the side
  for (const zs of [-1, 1])
    for (const sx of [-1, 1])
      for (const dz of [-0.6, 0.05, 0.65]) {
        if (hash(id * 7 + zs * 3 + sx, dz * 10) > busy) continue;
        if (board[(sx + 1) + (zs + 1) / 2] && dz * zs > 0.3) continue;
        person(sx * 1.08, END_SEAT, zs * 2.98 + dz, sx * (Math.PI / 2) + (hash(id, dz + sx) - 0.5) * 0.3, 1, 1.1 + hash(id + 1, dz) * 0.25, 1, false);
      }
  // the cabin's long benches, facing across
  for (const sx of [-1, 1])
    for (const z of [-1.3, -0.4, 0.5, 1.4]) {
      if (hash(id * 11 + sx, z * 10) > busy * 0.7) continue;
      person(sx * 0.95, CABIN_SEAT, z, -sx * (Math.PI / 2), 1, 1.5, 1, false);
    }
  return out;
}
