/**
 * The Guide (phone app): how and where to do everything. Pure: the text is a table, the places are
 * queries over the simulation's own data (locations, activity runners, transit, water...), so the
 * Guide never points at something that isn't in the world. Tested in tests/guide.test.ts.
 *
 * Each entry: a title, 2-4 plain lines (keys, hours or requirements, risks) and either `where` (the
 * nearest places, with a distance; the phone can set a waypoint on one) or `noPlace` (where it lives
 * instead: a phone app, anywhere...).
 */
import type { Simulation } from '../game/simulation';
import { dist } from '../core/math';
import { landingNear } from '../player/swim';
import { isRaceHour } from './races';
import { turfOf, GANGS } from '../world/gangs';
import { CABLE_CAR_ROAD } from '../world/terrainConstants';
import { CORE, CORE_Z } from '../world/city';
import { isBoat } from '../vehicle/boat';
import { CLUB_BUSY_FROM, CLUB_BUSY_TO, COVER_CHARGE, DRINK_PRICE, TIPS } from './club';

export type GuideGroup = 'money' | 'activities' | 'shops' | 'around' | 'alive';

export const GUIDE_GROUPS: readonly (readonly [GuideGroup, string])[] = [
  ['money', 'Money'],
  ['activities', 'Activities'],
  ['shops', 'Shops & services'],
  ['around', 'Getting around'],
  ['alive', 'Staying alive & the police'],
];

export interface GuidePlace {
  x: number;
  z: number;
  label: string;
  /** A short state note ("open now", "opens 22:00", "cased"). */
  note?: string;
  /** The activity it belongs to (tracking.ts ref: `heist:2`...): tracking it follows the activity's steps. */
  ref?: string;
}

export interface GuideEntry {
  id: string;
  group: GuideGroup;
  title: string;
  /** 2-4 short lines: keys, hours / requirements, risks. */
  how: string[];
  /** Every place for it (the phone shows the nearest few). */
  where?: (sim: Simulation) => GuidePlace[];
  /** Where it lives when it has no place on the map. */
  noPlace?: string;
  /** The objective line's next step while you track one of its places ("Case it: ..."). */
  step?: string;
}

const district = (sim: Simulation, x: number, z: number) => sim.city.districtAt(x, z).name;
const locs = (sim: Simulation, kind: string, label?: (n: string) => string): GuidePlace[] =>
  sim.locations.filter((l) => l.kind === kind).map((l) => ({ x: l.x, z: l.z, label: label ? label(l.name) : l.name, note: district(sim, l.x, l.z) }));
const hourText = (h: number) => `${String(h).padStart(2, '0')}:00`;

/**
 * Where you can fish: a dry spot on the shore of every canal, the river, each lake and the beach,
 * close to (px, pz). Shore spots are worked out round you (the nearest point of each body of water),
 * so the list stays short and the spots are real (`landingNear`: clear of walls, on dry land).
 */
export function fishingSpots(sim: Simulation, px: number, pz: number, max = 4): GuidePlace[] {
  const c = sim.city;
  const out: (GuidePlace & { d: number })[] = [];
  const byName = new Map<string, { w: (typeof c.water)[number]; d: number }>();
  for (const w of c.water) {
    const b = w.box;
    const dx = Math.max(b.minX - px, 0, px - b.maxX);
    const dz = Math.max(b.minZ - pz, 0, pz - b.maxZ);
    const d = Math.hypot(dx, dz);
    const best = byName.get(w.name);
    if (!best || d < best.d) byName.set(w.name, { w, d });
  }
  const near = [...byName.values()].sort((a, b) => a.d - b.d).slice(0, max + 2);
  for (const { w } of near) {
    // The outline point nearest you, then the nearest dry, clear spot to stand on.
    let bx = w.shape.outer[0].x;
    let bz = w.shape.outer[0].z;
    let bd = Infinity;
    for (const p of w.shape.outer) {
      const d = dist(p.x, p.z, px, pz);
      if (d < bd) {
        bd = d;
        bx = p.x;
        bz = p.z;
      }
    }
    const spot = landingNear(c, bx, bz, 8);
    if (!spot) continue;
    const kind = w.kind === 'lake' ? 'lake shore' : w.kind === 'river' ? 'river bank' : 'canal quay';
    out.push({ x: spot.x, z: spot.z, label: w.name, note: kind, d: dist(spot.x, spot.z, px, pz) });
  }
  // The bay, off the beach level with you.
  const bz = Math.max(c.bounds.minZ + 20, Math.min(c.bounds.maxZ - 20, pz));
  const beach = { x: c.coastX(bz) - 4, z: bz };
  out.push({ ...beach, label: 'The bay', note: 'beach, sea fish (lures)', d: dist(beach.x, beach.z, px, pz) });
  return out
    .sort((a, b) => a.d - b.d)
    .slice(0, max)
    .map(({ d: _d, ...p }) => p);
}

/** Every Guide entry, in the order the phone lists them inside each group. */
export const GUIDE: readonly GuideEntry[] = [
  // ------------------------------------------------------------------ money
  {
    id: 'jobs', group: 'money', title: 'Odd jobs',
    how: ['Phone (P) > Work > Gigs: rides, courier runs and the odd shady delivery.', 'Pick one (Enter); the marker shows where to go. X there cancels it.', 'Smuggling runs pay more and draw the police.'],
    noPlace: 'Phone > Work > Gigs',
  },
  {
    id: 'storeRobbery', group: 'money', title: 'Rob a store', step: 'Gun out, hold E at the counter',
    how: ['Gun out, stand at the counter and hold E: the clerk empties the till (cash at once).', 'CCTV and anyone inside can report you: about 2 stars. Shoot the camera first.', 'The same store can be hit again after a couple of minutes.'],
    where: (s) => locs(s, 'store'),
  },
  {
    id: 'bankJob', group: 'money', title: 'Rob the bank', step: 'Gun out, hold E at the counter (12 s)',
    how: ['Gun out, hold E at the counter for 12 s: $7,000-9,000.', 'Almost 3 stars at once. The take is hot money: it is only yours once you lose the stars.', 'Arrested or killed first and it is gone.'],
    where: (s) => locs(s, 'bank'),
  },
  {
    id: 'mugging', group: 'money', title: 'Mugging',
    how: ['No button: point a gun at someone within 6 m for about a second and they hand over their wallet.', 'They run and usually phone the police. Witnesses count too.'],
    noPlace: 'Anyone on the street',
  },
  {
    id: 'pickpocket', group: 'money', title: 'Pickpocketing',
    how: ['Come up behind someone, gun away, and hold E: you sneak in and lift their wallet.', 'If they turn, a wary mark or a crowd sees you: caught (theft).', 'Phones and watches go in your bag and stay hot for a while: sell them to the fence.'],
    noPlace: 'Anyone walking or standing about',
  },
  {
    id: 'looting', group: 'money', title: 'Tills & safes', step: 'Hold E at the safe',
    how: ['Hold E at a till behind a shop counter or at a safe: robbery if anyone sees, burglary in a flat (someone is sometimes home).', 'Armoured vans (green dots on the minimap) carry a lot, and armed guards.'],
    where: (s) => s.city.loot.filter((t) => t.kind === 'safe').map((t) => ({ x: t.x, z: t.z, label: 'Safe', note: district(s, t.x, t.z) })),
  },
  {
    id: 'fence', group: 'money', title: 'The fence',
    how: ['Phone > Work > Contacts > the fence: call, then meet at the spot (a short walk, out of sight).', 'T sells all your stolen goods at 80%, hot or not. Not while you are wanted.', 'Pawn shops pay 45% and never for hot goods or jewellery.'],
    noPlace: 'Phone > Work > Contacts (call to set up a meet)',
  },
  {
    id: 'pawn', group: 'money', title: 'Pawn shops', step: 'T at the counter to sell',
    how: ['T at the counter: they buy any catch or valuable in your bag (fish 40%, valuables 60%).', 'Six cheap second-hand things for sale, a new lot every day.'],
    where: (s) => locs(s, 'pawn'),
  },
  {
    id: 'bank', group: 'money', title: 'Bank & ATMs', step: 'Hold E at the ATM',
    how: ['Money in the bank is safe if you are arrested or killed; cash on you is not.', 'Hold E at an ATM to bank all your cash, or use Phone > Money > Bank while standing at one.', 'ATMs are inside stores and the bank.'],
    where: (s) => s.city.machines.filter((m) => m.kind === 'atm').map((m) => ({ x: m.x, z: m.z, label: 'ATM', note: district(s, m.x, m.z) })),
  },
  // ------------------------------------------------------------------ activities
  {
    id: 'contracts', group: 'activities', title: 'Hit contracts', step: 'Ask the handler for work (T)',
    how: ['Three handlers in three dens. T at the handler twice to take a contract.', 'Better tiers open as you finish contracts. The target is marked once you have seen them.', 'Paid only back at the same den, with no stars.'],
    where: (s) => s.contracts.dens.map((d, i) => ({ x: d.x, z: d.z, label: `${d.name} (${d.handler})`, note: `tier ${d.tier}`, ref: `den:${i}` })),
  },
  {
    id: 'carOrders', group: 'activities', title: 'Car orders & chop shops', step: 'In the car, stop at the door and hold E',
    how: ['Orders (a kind of car in a colour) come by text: find one, bring it in clean.', 'Stop in front of the chop shop door in it and hold E. Hot plates pay half.', 'Any other car strips for a little. Shut while you are wanted.'],
    where: (s) => s.chop.shops.map((c, i) => ({ x: c.x, z: c.z, label: c.name, note: district(s, c.x, c.z), ref: `chop:${i}` })),
  },
  {
    id: 'races', group: 'activities', title: 'Street races', step: 'Pull up in a car, hold E (22:00-04:00)',
    how: ['22:00 to 04:00 at two meets. Pull up in a car and hold E to pay in.', 'Follow the flares through the checkpoints; the winner takes the pot.', 'A patrol that spots the crowd breaks it up: your entry is lost.'],
    where: (s) => s.races.meets.map((m, i) => ({ x: m.x, z: m.z, label: m.name, note: isRaceHour(Math.floor(s.hour)) ? 'open now' : `opens ${hourText(22)}`, ref: `race:${i}` })),
  },
  {
    id: 'heists', group: 'activities', title: 'Heists', step: 'Case it: hang by the door, gun away',
    how: ['Case the place first: stand by the door or inside, gun away, no stars, for about 25 s.', 'Phone > Work > Plans then shows the plan and prep (drill, thermal charge, a getaway car).', 'Blind: three guards and the alarm at once. The take is hot money; bank-job stars.'],
    where: (s) => s.heists.targets.map((t, i) => ({ x: t.doorX, z: t.doorZ, label: t.name, note: s.heists.cased.has(t.kind) ? 'cased' : 'not cased yet', ref: `heist:${i}` })),
  },
  {
    id: 'fishing', group: 'activities', title: 'Fishing', step: 'Face the water, gun away, hold E to cast',
    how: ['Buy a rod and bait at a bait & tackle shop. Gun away, face the water from a quay, bank, the pier or the beach, hold E to cast.', 'When it bites, press E quickly. Worms for fresh water, lures for the bay.', 'Eat the catch, or sell it at the fish market (full price) or a pawn shop.'],
    where: (s) => [...locs(s, 'tackle', (n) => `${n} (bait & tackle)`), ...fishingSpots(s, s.px, s.pz)],
  },
  {
    id: 'fishmarket', group: 'activities', title: 'Fish market', step: 'T at the counter to sell your catch',
    how: ['T at the counter: pays full price for every fish in your bag.'],
    where: (s) => locs(s, 'fishmarket'),
  },
  {
    id: 'streetEvents', group: 'activities', title: 'Street events',
    how: ['Now and then something happens nearby: a bag snatch, a hold-up, a club fight, a drunk driver.', 'You hear it on the subtitle line. Step in for a thank-you, or ignore it.', 'Stopping the culprit is never a crime.'],
    noPlace: 'They come to you',
  },
  {
    id: 'gangs', group: 'activities', title: 'Gang turf',
    how: ['Two crews hold a few corners (tinted on the map). Many are armed.', 'A gun out, hanging about or mouthing off on their turf winds them up; hurting one makes the crew come for you.', 'They never call the police.'],
    where: (s) => turfOf(s.city).map((t) => ({ x: t.spot.x, z: t.spot.z, label: `${GANGS[t.gang].name} corner`, note: district(s, t.spot.x, t.spot.z) })),
  },
  {
    id: 'fort', group: 'activities', title: 'The army base',
    how: ['Towers, gate guards and patrols. Seen inside the wire: the alarm and 3 stars.', 'Tanks in the motor pool: taking one is 4 stars at once. Left-click fires the gun.', 'There is a gap in the wire somewhere on the west side.'],
    where: (s) => (s.city.base ? [{ x: (s.city.base.yard.minX + s.city.base.yard.maxX) / 2, z: s.city.base.yard.minZ - 8, label: 'Fort Bayview', note: 'no entry' }] : []),
  },
  {
    id: 'club', group: 'activities', title: 'The Bare Minimum (club)', step: 'Walk in past the bouncer, gun away',
    how: [`The Strip's gentlemen's club. Open all day, busy from ${CLUB_BUSY_FROM}:00 to 0${CLUB_BUSY_TO}:00 ($${COVER_CHARGE} cover then).`, `E: tip the dancer on the pole ($${TIPS[0]}-$${TIPS[TIPS.length - 1]}), a drink at the bar ($${DRINK_PRICE}), a private dance from a dancer on the floor.`, 'A gun out or a punch thrown and the bouncer throws you out.', 'Keep coming back to one dancer and she may give you her number.'],
    where: (s) => (s.city.club ? [{ x: s.city.club.doorX, z: s.city.club.doorZ, label: s.city.club.name, note: district(s, s.city.club.doorX, s.city.club.doorZ) }] : []),
  },
  {
    id: 'fun', group: 'activities', title: 'Arcade & jukebox', step: 'Hold E to play ($1)',
    how: ['Hold E at an arcade cabinet ($1) to play Rail Dash (also in Phone > Arcade), or at a jukebox ($1) for music.', 'Found in diners and clubs.'],
    where: (s) => s.city.machines.filter((m) => m.kind === 'arcade' || m.kind === 'jukebox').map((m) => ({ x: m.x, z: m.z, label: m.kind === 'arcade' ? 'Arcade cabinet' : 'Jukebox', note: district(s, m.x, m.z) })),
  },
  // ------------------------------------------------------------------ shops & services
  {
    id: 'stores', group: 'shops', title: 'Corner shops', step: 'T at the counter to shop',
    how: ['T at the counter (gun away) to shop: food, drink, first aid, the disguise kit, the police scanner, repair kits.', 'Buys go in your bag. A pump at the kerb outside: stop by it and hold E for fuel.'],
    where: (s) => locs(s, 'store'),
  },
  {
    id: 'gunstores', group: 'shops', title: 'Gun stores', step: 'T at the counter to shop',
    how: ['T at the counter for guns, ammo and armour. A new gun goes on the first free key (1-9).', 'Your locker is in every gun store (T at the locker); guns you do not carry wait there.'],
    where: (s) => locs(s, 'gunstore'),
  },
  {
    id: 'dealers', group: 'shops', title: 'Car dealers & body shop', step: 'T to buy; in a car, stop outside and hold E to fix it',
    how: ['T at the counter to buy a car.', 'Body shop: drive up to the dealer, stop and hold E ($400): repair, respray and new plates (a reported car is off the list).', "They won't touch a police car."],
    where: (s) => locs(s, 'dealership'),
  },
  {
    id: 'boutique', group: 'shops', title: 'Clothes shops', step: 'T at the counter to shop',
    how: ['T at the counter (gun away): eight outfits. What you wear is what people see, and it is saved.', 'A change of clothes after a chase: the description the police keep is of someone else (not mid-search: that takes a disguise kit).'],
    where: (s) => locs(s, 'boutique'),
  },
  {
    id: 'food', group: 'shops', title: 'Food & rest', step: 'Hold E at the counter for a meal',
    how: ['Hunger and tiredness only slow you (no damage). Eat from your bag, or hold E at a diner counter for a hot meal ($18).', 'Coffee and snack machines in stores ($3). Sleep in your own bed to rest.'],
    where: (s) => s.diners.map((d) => ({ x: d.x, z: d.z, label: 'Diner', note: district(s, d.x, d.z) })),
  },
  {
    id: 'homes', group: 'shops', title: 'Homes, sleep & saving', step: 'Buy it in Phone > Money > Homes',
    how: ['Phone > Money > Homes to buy a flat. Hold E beside your bed: sleep 8 hours, heal and save (not while wanted).', 'Every home you own shares one stash (I, inside).'],
    where: (s) => s.homeListings().map((l) => {
      const b = s.city.buildings[l.building];
      return { x: b.door.x, z: b.door.z, label: l.name, note: s.homes.has(l.building) ? 'yours' : `$${l.price.toLocaleString()}` };
    }),
  },
  {
    id: 'inventory', group: 'shops', title: 'Inventory & keys',
    how: ['I or Tab: your bag (40 kg), keys 1-9 and the stash you are at. Click or drag to move things.', 'A gun key draws it, Q cycles guns, R reloads. Item keys eat, drink, heal or put on armour.', 'Arrest takes the guns on your keys; death keeps everything but hot money.'],
    noPlace: 'I / Tab (the bag button on touch)',
  },
  {
    id: 'hospital', group: 'shops', title: 'Hospital', step: 'Hold E at the entrance',
    how: ['Hurt? Hold E at the entrance to see a doctor ($150, full health; not while wanted).', 'Killed, you wake up at the hospital.'],
    where: (s) => locs(s, 'hospital'),
  },
  // ------------------------------------------------------------------ getting around
  {
    id: 'cars', group: 'around', title: 'Cars', step: 'Stop by the pump, hold E',
    how: ['F at a car to get in. Parked cars need hot-wiring (a few seconds); someone driving must be nearly stopped and gets dragged out.', 'Stealing in sight of anyone is reported. Driving fast is never a crime; running people over is.', 'Out of fuel? A pump outside any corner shop.'],
    where: (s) => s.pumps.map((p) => ({ x: p.x, z: p.z, label: 'Fuel pump', note: district(s, p.x, p.z) })),
  },
  {
    id: 'bus', group: 'around', title: 'Buses & the cable car', step: 'Wait, F to board a stopped bus',
    how: ['Wait at a stop; F boards a stopped bus ($3) or the cable car ($8), gun away. F again to get off when it stops.', 'Wanted at 3+ stars, drivers may refuse you; police who see you aboard have it stopped.'],
    where: (s) => {
      const cr = s.city.roadsX[CABLE_CAR_ROAD];
      const cable: GuidePlace[] = cr ? [s.city.roadsZ[CORE_Z], s.city.roadsZ[CORE_Z + CORE]].filter(Boolean).map((r, i) => ({ x: cr.c, z: r.c, label: 'Cable car', note: i ? 'north end' : 'south end' })) : [];
      return [...s.busStops.map((b) => ({ x: b.sx, z: b.sz, label: 'Bus stop', note: district(s, b.sx, b.sz) })), ...cable];
    },
  },
  {
    id: 'metro', group: 'around', title: 'Metro', step: 'F at the entrance',
    how: ['F at a station entrance rides to the next station ($3).', 'Underground nobody sees you, but police who watched you go down search there.'],
    where: (s) => s.metroStations.map((m) => ({ x: m.x, z: m.z, label: `${m.name} station`, note: district(s, m.x, m.z) })),
  },
  {
    id: 'boats', group: 'around', title: 'Boats', step: 'F to take it',
    how: ['Jet skis and speedboats are moored on every canal, the river, the lakes and off the beach. F to take one (theft if seen).', 'Get off with F by a quay or bank. Boats pass under the bridges; at 3+ stars the water police come out.'],
    where: (s) => {
      const out: GuidePlace[] = [];
      for (const id of s.moored) {
        const v = s.vehicleById(id);
        if (v && v.alive && isBoat(v) && v.driver === 'none') out.push({ x: v.x, z: v.z, label: v.spec.label, note: district(s, v.x, v.z) });
      }
      return out;
    },
  },
  {
    id: 'swimming', group: 'around', title: 'Swimming', step: 'Walk in to swim',
    how: ['Walk into the water to swim; Shift for a faster crawl. Nobody drowns, but you cannot use a gun.', 'E or Space by a quay or bank climbs out. Officers cannot cuff a swimmer.'],
    where: (s) => fishingSpots(s, s.px, s.pz).map((p) => ({ ...p, note: 'way in' })),
  },
  {
    id: 'roofs', group: 'around', title: 'Roofs', step: 'Hold E to climb',
    how: ['Hold E at a fire escape to climb; roofs are walkable. Falling off hurts.', 'A good place to lie low, but a helicopter sees you up there, and police wait at the ladder.'],
    where: (s) => s.fireEscapes.map((e) => ({ x: e.x, z: e.z, label: 'Fire escape', note: district(s, e.x, e.z) })),
  },
  {
    id: 'map', group: 'around', title: 'Map & waypoints',
    how: ['M opens the city map: drag to move, wheel to zoom. Click a spot or a symbol to set a waypoint; click it again to clear it.', 'Click a legend row to hide or show that kind of place.', 'Any Guide entry can set a waypoint too. It clears when you get there.'],
    noPlace: 'M',
  },
  // ------------------------------------------------------------------ staying alive & the police
  {
    id: 'stars', group: 'alive', title: 'How stars work',
    how: ['Police only act on what they know: a cop saw it, CCTV caught it, or a witness phoned it in (a few seconds later).', 'Stop a witness before the call, or shoot the camera, and nothing is reported.', '1 star: patrols. 2: more units, armed if you are. 3: helicopter, roadblocks. 4: SWAT. 5-6: the army.'],
    noPlace: 'Anywhere',
  },
  {
    id: 'escape', group: 'alive', title: 'Losing the police',
    how: ['Get out of sight, then out of the red search circle: the clock runs while officers search it.', 'From 3 stars they raid the buildings near where they lost you. A disguise or a respray helps.', 'Stars turn your hot money into cash.'],
    noPlace: 'Away from the red circle',
  },
  {
    id: 'surrender', group: 'alive', title: 'Surrender',
    how: ['On foot with no gun out, hold H: hands up, nobody shoots, an officer cuffs you.', 'At 1-2 stars it is quick and half the bail. Arrest takes the guns on your keys.'],
    noPlace: 'Anywhere, on foot',
  },
  {
    id: 'disguise', group: 'alive', title: 'Disguise kit',
    how: ['$400 at any corner shop. Witnesses and police take far longer to know you for 3 minutes.', 'Put on during a search (under 5 stars, out of sight) and they lose your description.'],
    where: (s) => locs(s, 'store'),
  },
  {
    id: 'police', group: 'alive', title: 'Police stations',
    how: ['Every unit pulls out of one of these. Give them a wide berth when you are wanted.', 'Arrested, you walk out of one.'],
    where: (s) => locs(s, 'police'),
  },
];

export const GUIDE_BY_ID: ReadonlyMap<string, GuideEntry> = new Map(GUIDE.map((e) => [e.id, e]));

export interface NearPlace extends GuidePlace {
  dist: number;
}

/** The nearest `max` places for an entry, nearest first (empty for entries with no place). */
export function nearestPlaces(e: GuideEntry, sim: Simulation, px = sim.px, pz = sim.pz, max = 3): NearPlace[] {
  if (!e.where) return [];
  const all = e.where(sim).map((p) => ({ ...p, dist: dist(p.x, p.z, px, pz) }));
  all.sort((a, b) => a.dist - b.dist);
  // One per kind of label close together: two ATMs in the same store are one place.
  const out: NearPlace[] = [];
  for (const p of all) {
    if (out.some((q) => q.label === p.label && dist(q.x, q.z, p.x, p.z) < 25)) continue;
    out.push(p);
    if (out.length >= max) break;
  }
  return out;
}

/** "120 m" / "1.4 km". */
export function distanceText(m: number): string {
  return m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`;
}

/** The entries in phone order: by group, then table order. */
export function guideList(): GuideEntry[] {
  return GUIDE_GROUPS.flatMap(([g]) => GUIDE.filter((e) => e.group === g));
}
