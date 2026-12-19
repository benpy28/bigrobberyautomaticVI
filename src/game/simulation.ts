/**
 * The whole game world as pure simulation state. No Three.js, no DOM.
 * `step(input, dt)` advances everything by one fixed timestep; the renderer
 * and HUD only read from this object.
 */
import { EventBus, type GameEvents } from '../core/events';
import { emptyInput, InputFrame } from '../core/input';
import { addHot, loseHot, newHotCash, stepHotCash } from '../systems/hotCash';
import { circleVsAABB, dist, dist2, forward, rayCircle, rayVsBox3, rayVsOrientedBox, right, wrapAngle } from '../core/math';
import { Rng } from '../core/rng';
import { ENTER_RADIUS, EnterCandidate, initialModeState, ModeState, stepMode } from '../core/stateMachine';
import { City, CORE, CORE_Z, SIDEWALK } from '../world/city';
import type { Interactable, Solid } from '../world/interiors';
import { overBox, type FootBox, type FootWorld } from '../core/footCollision';
import { Camera, GameLocation, ROB_COOLDOWN, ROB_PAYOUT, ROB_TIME } from '../world/locations';
import type { LootSpot } from '../world/city';
import {
  PlayerState, createPlayer, damagePlayer, knockDown, PLAYER_MAX_HEALTH, PLAYER_RADIUS, regen, selectWeapon, selectSlot, SLOT_COUNT, giveGun, carries, owns, stashSlot, takeFromLocker, migrateGuns, freeSlot, ShotRequest, stepPlayerOnFoot, tickBuffs, updateWeapon, WEAPONS, CARRY_LIMIT, weaponIndex, startSwimming, WeaponId, WeaponSpec, AIM_PITCH_LIMIT,
} from '../player/player';
import { cancelReload, type GunEvent, npcGunFired, npcGunReady, npcGunTick } from '../player/magazine';
import { pageCount, pageOf, pawnStock, scratcherPrize, ShopEntry, shopEntries, shopGoods, StoreItemId } from '../systems/shop';
import { BaitKind, biteDelay, BITE_WINDOW, CAST_HOLD, CAST_REACH, CATCHES, CatchId, isCatchId, pickBait, rollCatch, sellPrice, WaterKind } from '../systems/fishing';
import {
  addToPack, ARMOUR_ITEMS, bagOf, bindFromPack, canCarry, carriedWeight, catchesIn, cleanStacks, confiscateGuns, countOf, gunItem, gunOfItem, hasItem,
  isItemId, itemSpec, migrateItems, PACK_LIMIT, type Stash, stashAdd, stashRows, storeFromKey, storeFromPack, swapKeys, takeFromPack,
  takeFromStash, unbindKey, type InvOp,
  itemUseless,
} from '../systems/inventory';
import {
  collideVehicles, collisionCircles, crashDamage, createVehicle, damage, forwardSpeed, NO_INPUT, settleVehicle, speed, stepVehicle, VehicleInput, VehicleState,
} from '../vehicle/vehicle';
import { CIVILIAN_KINDS, POLICE_KINDS, SPECS, VehicleKind } from '../vehicle/specs';
import { BOUTIQUE_NAMES, DEFAULT_OUTFIT, OUTFITS, outfitById } from '../systems/outfits';
import { garageRefusal, garageSpaces, homePremium, loadCars, type OwnedCar, type OwnedCarSave, pickGarage, saveCars } from '../systems/garage';
import { beltLine, bodyTop, glassLine } from '../vehicle/bodyBox';
import { isWildcard, personaOf, provoke as provokeLine, talkTo, Persona, TalkContext, type Say } from '../systems/dialogue';
import { officerName, PRIO, TalkRun, type SayOpts, type Speech } from './talkRun';
import { pedFace, driverFace } from '../core/personTraits';
import type { Key } from '../systems/lines/keys';
import { HERO_CHANCE, HERO_REROLL, heroEligible, heroMayRoll, heroSlots } from '../ai/heroes';
import {
  fugitiveReaction, fugitiveRoll, recogniseRange, recogniseTime, RECOGNISE_CAR_SPEED, ROLL_CALL, ROLL_HERO, ROLL_REACT, ROLL_SIDE,
  SIGHTING_CALL_CHANCE, SIGHTING_CALLS_MAX,
} from '../ai/fugitive';
import { ambientHeadline, arrestHeadline, bodyFoundHeadline, chaseHeadline, crimeHeadline, deathHeadline, escapeHeadline, Headline, NEWS_LIMIT, weatherHeadline } from '../systems/news';
import { fortDistance, insideBase } from '../world/military';
import { awarenessRate, darkAt, floodlit, hear, newSoldier, reserveSoldier, SOLDIER_HEAR, SOLDIER_SIGHT, soldierCanSee, stepSoldierCalm, AWARE_DRAIN, NOISE_TIME } from '../ai/army';
import { isBoat, stepBoat, WATER_Y } from '../vehicle/boat';
import { landingNear, SWIM_DEPTH, swimSurfaceAt } from '../player/swim';
import { CrowdGrid, VehicleGrid } from '../ai/crowd';
import { METRO_DWELL, METRO_FARE, METRO_SPEED, MetroStation, metroStations } from '../world/metro';
import { CLIMB_SPEED, FireEscape, fireEscapes } from '../world/roofs';
import { RoofProps, ROOF_RAY_ALL, ROOF_RAY_ROUNDS } from '../world/roofProps';
import { StreetProps, strikeDamage, strikeKnocksDown, strikePath, PROP_MASS } from '../world/knockdown';
import { blastReach, blastStrength, blastVehicle } from './blast';
import { Foliage } from '../world/foliage';
import { DEBRIS_MASS, DebrisField, partsBullet, partState } from '../vehicle/parts';
import { bulletHitsCar, carPartAt, GLASS_BIT, MAX_HOLES, roundIntoCar, sideFacing, smallArmsProof } from '../vehicle/bullets';
import { blastShelter, type HurtKind, npcRoundDamage, type NpcGun, PLAYER_PART, type PlayerPart, playerPartAt, woundPlayer } from '../player/incoming';
import { rolledBody } from '../vehicle/rollover';
import { reloadFraction, shellImpact, tankMuzzle, TANK_RELOAD, TANK_SHELL_RANGE, type ShellImpact, type ShellRay } from '../vehicle/tankGun';
import {
  driverTemper, FLOOR_ESCAPE, JACK_LINES, JackReaction, jackReaction, occupantHitPart, frontSeats, seatWorld, RAGE_CHASE_TIME, RAGE_DECAY, RAGE_LINES, RAGE_SNAP,
  rageAction, rageFor, rageGetsOut, rammingInput, RESIST_EXTRA,
} from '../ai/drivers';
import { BUS_DWELL, BUS_FARE, BusStop, busStops, CABLE_CAR_FARE } from '../world/transit';
import { CREW_SIZE, GANG_HOSTILE, GANGS, Turf, turfAt, turfOf } from '../world/gangs';
import { crowdFactor, daylightSight, initialWeather, isOpen, opensAt, roadGrip, stepWeather, visibility, waterRoughness, WeatherState } from '../world/weather';
import { activityObjective as trackedObjective, type Objective, trackedStep, waypointDone } from '../systems/tracking';
import { BEATER_CHANCE, CurbSpot, curbSpots, FUEL_PRICE, PARKED_KINDS, hotwireTime, breakInHasGlass, PUMP_RATE, pumpSpot, usesFuel } from '../vehicle/fuel';
import type { AiContext, Hazard } from '../ai/context';
import { createTrafficBrain, spawnPose, stepTraffic, TrafficBrain } from '../ai/traffic';
import { headShotLethal, hitSide, torsoHurt } from '../ai/wounds';
import { BAIL_SPEED, bailDownTime, bailHurt, isBike, npcRiderHurt, RIDER_HURT_JOLT, riderCrashHurt, riderThrown } from '../vehicle/rider';
import { hurtPed, integrate, knockDownPed, PANTS, PED_RADIUS, PedState, scare, SHIRTS, SKINS, stepCivilian, stepDownPed } from '../ai/peds';
import {
  CAR_FOV, CAR_SIGHT, CLOSE_SENSE, createHelicopter, createPoliceUnit, FOOT_FOV, FOOT_SIGHT, Helicopter, PoliceIntel,
  PoliceUnit, ARREST_HEIGHT, ARREST_REACH, TANK_LAUNCHER_STARS, roleTarget, stepCopOnFoot, stepHelicopter, stepPoliceUnit, UNITS_FOR_STARS, HELI_FROM_STARS, ROADBLOCKS_FROM_STARS, assignPursuitRoles,
} from '../ai/police';
import { HELI_CRUISE_Y, heliRayHit, heliRoundDamage, stepHeliFall } from '../ai/heli';
import { footWaypoint } from '../ai/navigation';
import { CITYWIDE_STARS, Crime, CRIME_HEAT, WantedSystem } from '../systems/wanted';
import { ActiveJob, generateOffer, JOB_KINDS, JobOffer, RIDE_WAIT, rideRefusal } from '../systems/jobs';
import { ContractRun, type ContractSave } from './contractRun';
import { ChopRun, type ChopSave } from './chopRun';
import { PickpocketRun } from './pickpocketRun';
import { FenceRun } from './fenceRun';
import { ClubRun, type ClubSave } from './clubRun';
import { StreetEventRun } from './streetEventRun';
import { ServiceRun } from './serviceRun';
import { distToBody, needsRepair, REPAIR_REACH, repairVehicle } from '../vehicle/repair';
import { RaceRun } from './raceRun';
import type { HeistSave } from '../systems/heists';
import { HeistRun } from './heistRun';
import { ThrowRun } from './throwRun';
import { pawnEach, pawnTakes, STOLEN } from '../systems/fence';
import { orderText } from '../systems/chopShop';
import { describeContract, tierUnlocked, TIER_UNLOCK } from '../systems/contracts';
import { addCrime, CrimeRecord, emptyRecord, markKnown, ThreatEffects, threatEffects, threatLevel } from '../systems/record';
import { lostSpeed, RAID_STARS, RAID_SWAT_STARS, searchAreaRadius, searchCentre, SearchCoordinator, SearchState } from '../ai/search';
import { CABLE_CAR_ROAD } from '../world/terrainConstants';
import { afterburnRate, AFTERBURN, burnRate, cabinBurn, FIRE_AVOID, FIRE_REACH, fireDistance, fireExposure, newFireSource, vehicleFire, vehicleHeat, WRECK_FLAMES, type FireSource } from '../vehicle/fire';
import { DetectionSystem, EARSHOT, HEARING_RANGE, INTIMIDATE_RANGE, inViewCone, Report, WITNESS_FOV, WITNESS_RANGE } from '../systems/detection';
import { NearIndex, PAIR } from '../core/nearIndex';
import { CATCH_UP_TIME, JUMP_DIST, lifeTarget, PED_BASE, TRAFFIC_BASE } from '../world/streetLife';

/** Seconds a pursuit carries on to where the suspect was heading after losing sight. */
const HOT_PURSUIT = 6;
/** An owner who just got out sees you take their car from this far (m). */
export const OWNER_SEES = 30;
/** Hands up at 1-2 stars: seconds of an officer beside you to be cuffed (1.6 otherwise). */
export const SURRENDER_CUFF_TIME = 0.8;
/** Seconds inside somewhere private before it counts as trespass. */
export const TRESPASS_AFTER = 2;
/** Seconds after someone last hit or shot at you that hitting back counts as self-defence. */
export const SELF_DEFENCE_WINDOW = 5;
/** Gunshots that aren't yours send people within this range (m) running or ducking. */
export const GUNSHOT_SCARE = 45;
/** Officers aboard the police helicopter. */
export const HELI_CREW = 2;
/** A parked helicopter's body centre above the pad (it stands on its skids). */
export const MIL_HELI_REST = 1.5;
/** From this many stars a bus driver or the cable car gripman may refuse to let you on. */
export const TRANSIT_REFUSE_STARS = 3;

/** A car going up: blast radius (m) and power, for the push it gives what is round it (blast.ts). */
export const CAR_BLAST_RADIUS = 6;
export const CAR_BLAST_POWER = 120;
/** How far a boat's crew stands above the hull's top (their chest and head are exposed). */
export const BOAT_CREW_ABOVE = 0.9;
/** Share of a blast that gets round a wall to someone on the same level behind it. */
export const BLAST_BEHIND_WALL = 0.2;
/** Through a floor or roof a blast only reaches someone this close (m), and then weakly. */
export const BLAST_ADJACENT = 2;
/** Base ambient budgets (x the hour, weather and district: streetLife.ts `lifeTarget`). */
export const TRAFFIC_TARGET = TRAFFIC_BASE;
export const PED_TARGET = PED_BASE;
/**
 * Traffic tops up in this ring round the player (out of view), people from PED_SPAWN_MIN to PED_SPAWN_MAX.
 * (A tighter ring for people, 85 / 105 m, reads busier for the same cost but packs them round a chase:
 * pursuers brake for them and the bot's one-star getaways escaped 10 of 14 seeds instead of 5.)
 */
export const TRAFFIC_SPAWN_MIN = 70;
export const PED_SPAWN_MIN = 30;
export const PED_SPAWN_MAX = 100;
export const TRAFFIC_SPAWN_MAX = 210;
export const TRAFFIC_DESPAWN = 250;
export const PED_DESPAWN = 120;
/** A found body is cleared once you are this far off (m). */
export const BODY_DESPAWN = 150;
/** A traffic driver's look round it (m, square half-width): cars, then people (stepAi). */
const NEAR_CARS = 170;
const NEAR_PEOPLE = 80;
/** Half-angle of the view cone (radians) used to keep spawning out of sight: wider than any lens, with margin. */
export const VIEW_HALF_ANGLE = 1.15;
/** People are small: past this they're not worth keeping in view. */
export const PED_DRAW = 250;
/** People this far in front of a car that honks react to it (m). */
export const HORN_REACH = 15;
/** How far from a boat you can step ashore (m from the hull's centre). */
export const LANDING_REACH = 5;
/** Kerbside parking: spots within PARK_FILL get their car; cars go again past PARK_DESPAWN. */
export const PARK_FILL = 125;
export const PARK_DESPAWN = 170;
/** Hard cap on parked cars (keeps the vehicle count and draw calls in budget). */
export const PARK_MAX = 100;
const ALARM_CAMERA = -1;

/** Key in `sim.bodies` for a body sitting in a vehicle (people's bodies use their ped id, never negative). */
export function seatBodyKey(vehicleId: number): number {
  return -1 - vehicleId;
}

/** Key for the front passenger of a vehicle in `killedByPlayer` (the driver's seat is `seatBodyKey`). */
export function passengerKillKey(vehicleId: number): number {
  return -10_000_000 - vehicleId;
}

/** A police car or the harbour patrol's boat. */
export function isPoliceVehicle(v: { spec: { kind: VehicleKind } }): boolean {
  return POLICE_KINDS.includes(v.spec.kind) || v.spec.kind === 'policeboat';
}

/** Six in ten ordinary cars have an alarm (by id: no Rng draw); bikes, boats, buses, trucks, the army's and the services' don't. */
export function hasCarAlarm(v: { id: number; spec: { kind: VehicleKind; body: string } }): boolean {
  const b = v.spec.body;
  if (b === 'bike' || b === 'boat' || b === 'bus' || b === 'truck' || b === 'cablecar' || b === 'tank' || b === 'buggy') return false;
  if (POLICE_KINDS.includes(v.spec.kind) || v.spec.kind === 'guard' || v.spec.kind === 'ambulance') return false;
  return v.id % 5 < 3;
}
/** A car alarm wails this long (s) and is heard (people look over) within this (m); a bump this hard (m/s) sets one off. */
export const CAR_ALARM_TIME = 20;
export const CAR_ALARM_HEARD = 30;
export const CAR_ALARM_BUMP = 2;
/** People who hear one stop and look over for this long (s). */
export const CAR_ALARM_LOOK = 4;

/** Has a siren you can switch on (police cars and boat, the ambulance, the fire engine). */
export function hasSiren(v: { spec: { kind: VehicleKind } }): boolean {
  return isPoliceVehicle(v) || v.spec.kind === 'ambulance' || v.spec.kind === 'firetruck';
}

/** Hold H this long (s) in a vehicle with a siren to switch it on or off (a tap is the horn). */
export const SIREN_HOLD = 0.6;
/** A siren on a stolen car the police know about gives you away to units within this (m). */
export const SIREN_HEARD = 180;
/** Pushing a car on foot: top speed for a 1.5 t car (m/s), how fast you get it going (m/s^2), and the heaviest you can shift (kg). */
export const PUSH_SPEED = 1.3;
export const PUSH_ACCEL = 1.2;
export const PUSH_MAX_MASS = 2800;
/** Riding on a roof: the most the car can push you about (m/s^2, cornering and braking together) before you're off, and how much a fall at its speed hurts (x a bail). */
export const ROOF_HOLD = 4.5;
export const ROOF_FALL_HURT = 0.8;
/** Someone standing this far (m) beside the cable car's side, level with its door, gets it to stop. */
export const CABLE_WAIT_SIDE = 3.5;

export interface Tracer {
  ax: number; ay: number; az: number; bx: number; by: number; bz: number; ttl: number; police: boolean; color?: number;
}
/** What a round met first (Simulation.traceRound). */
export type RoundKind = 'none' | 'wall' | 'ground' | 'hedge' | 'prop' | 'vehicle' | 'ped' | 'player';
export interface Explosion { x: number; y: number; z: number; t: number }
export interface Spark { x: number; y: number; z: number; t: number; big: boolean }

/** Parts of `Simulation.step` the F3 debug screen times. */
export type SimSection = 'player' | 'traffic' | 'police' | 'peds' | 'vehicles' | 'detection' | 'spawning' | 'other';
/** Debug timing hook: `now()` in ms (the caller's clock), `add` gets each section's ms. */
export interface SimProfiler {
  now(): number;
  add(section: SimSection, ms: number): void;
}

export interface DeathState {
  kind: 'flatlined' | 'cuffed';
  timer: number;
}

export interface Stats {
  robberies: number;
  kills: number;
  carsJacked: number;
  maxStars: number;
  mugged: number;
  safes: number;
  /** Pockets picked (activities). */
  pickpockets?: number;
}

/** Seconds a dropped gun lies on the ground before it's gone. */
export const WEAPON_PICKUP_TTL = 120;

export interface Pickup {
  id: number;
  kind: 'cash' | 'weapon';
  /** For a weapon: index into WEAPONS. */
  weapon?: number;
  /** Sim time it disappears (dropped guns). */
  expires?: number;
  /** You just dropped it: not picked up again until you've stepped away. */
  heldOff?: boolean;
  x: number;
  z: number;
  amount: number;
  /** Respawn timer for fixed pickups; -1 = one-off (removed when taken). */
  respawn: number;
  taken: number;
  spawnIndex: number;
}

export interface SaveData {
  version: 1;
  seed: number;
  cash: number;
  owned: boolean[];
  carried?: boolean[];
  /** Weapon keys 1-9 (WEAPONS index or -1) and the gun locker (duplicates allowed). Saves without them are migrated. */
  slots?: number[];
  locker?: number[];
  armor: number;
  scanner: boolean;
  record: CrimeRecord;
  stats: Stats;
  /** Old saves only (collectibles were removed). */
  flamingosTaken?: number[];
  bank?: number;
  homes?: number[];
  clock?: number;
  hunger?: number;
  energy?: number;
  /** Fishing gear and your bag (written for older builds; `pack` is the real thing). */
  rod?: boolean;
  worms?: number;
  lures?: number;
  bag?: Record<string, number>;
  /** Inventory (inventory.ts): the backpack, items on keys, the locker's items and the home stash. Older saves are migrated. */
  pack?: { id: string; n: number }[];
  keyItems?: (string | null)[];
  lockerItems?: { id: string; n: number }[];
  home?: { guns: number[]; items: { id: string; n: number }[] };
  /** Activities: the active hit contract and how many you've finished. */
  contracts?: ContractSave;
  /** The car order in hand and the chop shops' cooldowns. */
  chop?: ChopSave;
  heists?: HeistSave;
  /** The club regular (clubRun.ts). */
  club?: ClubSave;
  /** Stolen goods still too hot for a pawn shop: item id -> seconds left. */
  hotGoods?: Record<string, number>;
  /** The waypoint you set (map / Guide). */
  waypoint?: { x: number; z: number; label: string; ref?: string } | null;
  /** Cars you own (garage.ts) and where you were (on foot; `bed`: asleep in that home). */
  cars?: OwnedCarSave[];
  /** What you wear (outfits.ts). */
  outfit?: string;
  pos?: { x: number; y: number; z: number; heading: number; bed?: number };
}

/** What each machine does (HUD prompt). */
export const MACHINE_LABEL: Record<Interactable['kind'], string> = {
  vending: 'Buy a snack ($3)',
  coffee: 'Get a coffee ($3)',
  fountain: 'Have a drink of water',
  atm: 'Bank all your cash',
  jukebox: 'Play a song ($1)',
  arcade: 'Play the arcade machine ($1)',
};

/** What an old save's nitro canister is refunded at (the item was withdrawn: real cars, no nitro). */
export const NITRO_REFUND = 200;

/** Clothes shops are at least this far apart (m). */
const BOUTIQUE_SPACING = 380;

/** Length of a full in-game day in real seconds. */
export const DAY_LENGTH = 16 * 60;

/** How close you must be to hold someone up, and how long they take to comply. */
export const MUG_RANGE = 6;
export const MUG_TIME = 1.2;
/** How far away people notice a drawn gun. */
export const BRANDISH_RANGE = 28;

/**
 * Roadblocks (3+ stars, while they know where you are and where you're going): first ROADBLOCK_DELAY s
 * after reaching 3 stars, then every ROADBLOCK_EVERY s (4+: ROADBLOCK_EVERY_HIGH), at a junction down the
 * street you're heading along, from ROADBLOCK_MIN m up to ROADBLOCK_AHEAD s of your driving ahead (at most
 * ROADBLOCK_MAX m): the nearest one a police car can get to and park across before you do. Units already
 * out (searching, or backing up the chase) are re-tasked first, then cars from the station, then (from
 * FIELD_UNIT_STARS) a patrol already out on the streets nearby, out of your sight.
 */
export const ROADBLOCK_DELAY = 25;
export const ROADBLOCK_EVERY = 30;
export const ROADBLOCK_EVERY_HIGH = 20;
export const ROADBLOCK_MIN = 70;
export const ROADBLOCK_AHEAD = 22;
export const ROADBLOCK_MAX = 600;
/** Police cars on the way to a block average about this (m/s) with sirens; roads run ~1.3x the straight line. */
export const BLOCK_ETA_SPEED = 18;
/** A roadblock or barricade you've got past (this far behind you), or that's this far off, rejoins the hunt. */
export const BLOCK_REJOIN_BEHIND = 60;
export const BLOCK_REJOIN_FAR = 700;
/** ...and one that's sat there this long (s) with nobody in sight goes back to searching. */
export const BLOCK_HOLD = 75;
/**
 * From this many stars back-up can come from a patrol already out on the streets (a road out of your sight,
 * FIELD_UNIT_MIN+ m from you), not only from a station: when the station is over FIELD_STATION_FAR m from
 * the job, and for roadblocks / barricades no station car could reach in time.
 */
export const FIELD_UNIT_STARS = 3;
export const FIELD_STATION_FAR = 450;
export const FIELD_UNIT_MIN = 150;
/** Speeding, red lights and phones at the wheel: off (fast driving never gets you in trouble). */
export const MOVING_VIOLATIONS = false;
/** Crash jolt (m/s change of speed) below which nobody in a car gets hurt. */
export const CRASH_HURT_JOLT = 14;
/**
 * Barricades from 4 stars: first BARRICADE_DELAY s after reaching 4, then every BARRICADE_EVERY s, at most
 * BARRICADE_MAX blocks out at once (5+: BARRICADE_MAX_CITYWIDE), at junctions out of your sight 110-230 m
 * from where they think you are; when you're on the move, on the streets ahead of you (up to
 * BARRICADE_AHEAD s of your driving).
 */
export const BARRICADE_DELAY = 20;
export const BARRICADE_EVERY = 20;
export const BARRICADE_MAX = 4;
export const BARRICADE_MAX_CITYWIDE = 6;
export const BARRICADE_AHEAD = 15;
/** Police see a tank as if it were this many times nearer (it's a 45-tonne tank)... */
export const TANK_SIGHT_SCALE = 1.5;
/** ...and hear it all round them within this (m), whichever way they face. */
export const TANK_SENSE = 40;
/** Officers this close hear the tank's main gun and know where it fired from (m). */
export const TANK_GUN_HEARD = 220;
/** A stolen tank: roadblocks from this long into the hunt, then every TANK_ROADBLOCK_EVERY s, TANK_ROADBLOCK_MIN-MAX m ahead. */
export const TANK_ROADBLOCK_DELAY = 8;
export const TANK_ROADBLOCK_EVERY = 20;
export const TANK_ROADBLOCK_MIN = 60;
export const TANK_ROADBLOCK_MAX = 320;
/** Officers' launchers against a tank: range (m) and seconds between rounds (each officer). */
export const LAUNCHER_RANGE = 110;
export const LAUNCHER_MIN_RANGE = 15;
export const LAUNCHER_RELOAD = 6;
/** The launcher round's blast (radius m, power at the centre): about a dozen hits wreck a tank. */
export const LAUNCHER_BLAST = 5;
export const LAUNCHER_POWER = 160;
/** Most helicopters (police and army together) on you at once. None of them shoots. */
export const MAX_HELIS = 1;
/** A police unit dispatched while you're wanted is only cleared away this far off (m). */
export const DISPATCHED_DESPAWN = 2500;
/** Crews out against a tank run back to their car only once it's this far off (m). */
export const TANK_RECALL = 90;
/** Barricades against a tank from this long at 4 stars (a car: BARRICADE_DELAY). */
export const TANK_BARRICADE_DELAY = 15;

/** Damage multiplier by where a round lands. A head shot from the pistol (34 x 4 = 136) drops a civilian or a patrol officer. */
/**
 * Damage to the player on foot from a car at `speed` m/s: about 6 at a walking-pace nudge, 25 at
 * 30 km/h, 45 at 55 km/h, topping out at 60. Never more than leaves you on 10 from above 40 health,
 * so being clipped by traffic is never an instant death (a second hit can still finish you).
 */
export function runOverDamage(speed: number, health: number): number {
  const d = speed < 4 ? speed * 1.5 : Math.min(60, 6 + (speed - 4) * 3.5);
  return health > 40 ? Math.min(d, health - 10) : d;
}

/**
 * Can an arm or leg wound kill? Not the first wound on someone in good shape, but wounds add up:
 * from the third hit, or once they're down to 40% health, a limb hit takes its full damage.
 * (Six pistol rounds into anyone kills them.)
 */
export function limbCanKill(health: number, maxHealth: number, wounds: number): boolean {
  return wounds >= 3 || health <= maxHealth * 0.4;
}

/**
 * Damage to a pedestrian hit by a vehicle at `speed` m/s: a nudge at walking pace is a bruise
 * (1.5 per m/s), a real hit 6 per m/s as before.
 */
export function pedRunOverDamage(speed: number): number {
  return speed < 4 ? speed * 1.5 : speed * 6;
}
/** A vehicle hitting someone faster than this (m/s, ~18 km/h) knocks them off their feet. */
export const PED_KNOCKDOWN_SPEED = 5;
/** An AI vehicle coming at someone slower than this (m/s, the part that touches them) only brushes them aside. */
export const SIDE_BRUSH_SPEED = 2.5;

/** Seconds a wounded driver of a (nearly) stopped car takes to get out. */
export const BAIL_DELAY = 0.5;
/** Seconds after a traffic car catches fire before its driver (and passenger) get out; they pull up first, at most FIRE_BAIL_MAX longer. */
export const FIRE_BAIL = 0.8;
export const FIRE_BAIL_MAX = 3;
/** A car in deep water: how fast its drift dies (1/s), how fast it goes under (m/s) and its nose-down settle (rad). */
export const SINK_DRAG = 1.2;
export const SINK_RATE = 0.4;
export const SINK_PITCH = 0.3;
/** Bailing off a boat at speed hurts this share of a car bail at the same speed (water, not tarmac). */
export const BOAT_BAIL_HURT = 0.7;
/** Fuel docks: a boat stopped within this (m) of one fills up there. */
export const FUEL_DOCK_REACH = 9;
/** A blast site is avoided (traffic steers round, walkers go wide) for this long (s), within this radius (m). */
export const BLAST_HAZARD_TIME = 15;
export const BLAST_HAZARD_R = 4;
const FIRE_STOP: VehicleInput = { throttle: -1, steer: 0, handbrake: false, boost: false };
const FIRE_HOLD: VehicleInput = { throttle: 0, steer: 0, handbrake: true, boost: false };
/** A round passing this close to someone (m) counts as being shot at. */
export const NEAR_MISS = 2.5;

/** Top of a motorbike rider's helmet above the bike's base (vehicleModel.ts: helmet centre 0.26 + 1.75, 0.32 tall). */
export const RIDER_TOP = 2.15;

/** Most one shot (all its pellets) shoves someone, m/s: a 9-pellet kill used to send a body sliding ~5 m. */
export const SHOT_KICK_CAP = 3;
/** A shotgun blast closer than SHOT_KICK_CLOSE (m) shoves a little harder. */
export const SHOTGUN_KICK_CAP = 4.5;
export const SHOT_KICK_CLOSE = 5;
/** A body on the ground as rounds see it: within this of where it lies, up to this high. */
export const CORPSE_RADIUS = 0.6;
export const CORPSE_HEIGHT = 0.45;

/** A person's hit cylinder (m): arms out to the side are the widest part (bodyPart). */
export const PED_HIT_RADIUS = 0.45;

export const PART_DAMAGE = { head: 4, torso: 1, arm: 0.6, leg: 0.6 } as const;

/**
 * Which part of a person a round hits, from its height above their feet and how far it passes
 * from their centre line (metres). Null = it passes by.
 *
 * Cowering (crouched) people are drawn differently by the two people renderers: High / Low
 * (people.ts) keep the head up at ~1.33-1.63 m with the arms over it, Ultra (peopleHD.ts) curls
 * them right over, head at ~0.8-1.2 m and ~0.28 m forward of the feet (measured from the rig's head
 * bone). The volume used to stop at 1.2 m, so on High / Low every round at a cowering person's
 * drawn head passed over it. It now covers both: the head band runs 0.82-1.68 m and is wider
 * (0.3 m), since the curled head is off the centre line.
 */
export function bodyPart(y: number, side: number, crouched = false): keyof typeof PART_DAMAGE | null {
  // Tall people are drawn up to ~1.95 m: the volume covers the tallest head, so a round that visibly
  // lands on a head always counts. The head is a little forgiving sideways.
  const top = crouched ? 1.68 : 1.98;
  const neck = crouched ? 0.82 : 1.5;
  if (y < 0 || y > top) return null;
  if (y > neck) return side < (crouched ? 0.3 : 0.2) ? 'head' : null; // wide of the head is a miss
  if (side > 0.42) return null;
  if (side > 0.27) return 'arm';
  return y < (crouched ? 0.35 : 0.85) ? 'leg' : 'torso';
}

/** Ids of the clerks of the shops added by the coverage pass (their own range and Rng stream). */
const EXTRA_CLERK_ID = 2_000_000;
/** People and vehicles the activities put in the world (contracts, street events...): their own id range. */
const ACTIVITY_ID = 3_000_000;
/** Seconds between scans for people recognising a wanted player (sim.stepFugitive). */
const FUGITIVE_SCAN = 0.25;
/** Stolen goods stay too hot for a pawn shop this long (s). */
export const HOT_GOODS_TIME = 600;
/** The added shops' clerks are in the world within this distance of you (m), and gone past EXTRA_CLERK_FAR. */
const EXTRA_CLERK_NEAR = 200;
const EXTRA_CLERK_FAR = 260;

/** Seconds an officer who just got out of a car is kept at 0 stars before the out-of-sight despawn. */
const COP_OUT_GRACE = 20;

export class Simulation {
  readonly bus = new EventBus();
  readonly city: City;
  rng: Rng;
  readonly locations: GameLocation[];
  readonly cameras: Camera[];
  time = 0;

  vehicles: VehicleState[] = [];
  readonly traffic = new Map<number, TrafficBrain>();
  readonly police = new Map<number, PoliceUnit>();
  peds: PedState[] = [];
  heli: Helicopter | null = null;
  /** Army helicopters on Fort Bayview's pad (they scramble at 5-6 stars). */
  readonly milHelis: Helicopter[] = [];

  player: PlayerState;
  mode: ModeState = initialModeState();
  readonly wanted: WantedSystem;
  readonly detection: DetectionSystem;
  /** Last known / reported player position (police search centre). */
  knownX = 0;
  knownZ = 0;
  liveFix = false;
  /** When someone last had eyes on the suspect (hot pursuit carries on a few seconds after). */
  lastFixAt = -999;
  /**
   * Wanted, but nobody has described you: the police are searching for a suspect
   * they can't pick out (someone heard shots, a body turned up). Officers only
   * chase you on sight once you give yourself away (gun out, shooting, a reported
   * car) or a later report describes you.
   */
  anonymous = false;
  cash = 500;
  stats: Stats = { robberies: 0, kills: 0, carsJacked: 0, maxStars: 0, mugged: 0, safes: 0 };
  /** Permanent criminal record (only a new save clears it). */
  record: CrimeRecord = emptyRecord();
  pickups: Pickup[] = [];
  /** Monotonic counters for audio/visual listeners. */
  counters = { shots: 0, copShots: 0, explosions: 0 };
  /** Shop menu page (Q cycles). */
  shopPage = 0;
  /** Loot spot (register / safe) the player is at. */
  nearLoot: LootSpot | null = null;
  /** Ped the player is currently holding up. */
  muggingTarget: PedState | null = null;
  private nextPickupId = 1;
  /** Cable cars run on rails: vehicle id -> direction (+1 north / -1 south) and stop timer. */
  readonly cableCars = new Map<number, { dir: number; stopT: number; lastStopZ: number; speed?: number }>();
  readonly search: SearchCoordinator;
  /** Where the police last had eyes on the player, and how they were moving. */
  searchState: SearchState = { lastX: 0, lastZ: 0, lastVx: 0, lastVz: 0, lostFor: 0 };
  private brandishTimer = 0;
  private lastShotAt = -99;
  /** When you last fired (talk: a killing just now was a shooting). */
  get lastShotTime(): number {
    return this.lastShotAt;
  }
  private brandishScan = 0;
  private armoredTimer = 30;
  death: DeathState | null = null;

  tracers: Tracer[] = [];
  explosions: Explosion[] = [];
  /** Horns sounding this step (the player's while H is held, a traffic driver's when they lean on it). For audio. */
  honks: { x: number; z: number; vehicleId: number }[] = [];
  private honkPrev = new Map<number, number>();
  sparks: Spark[] = [];

  /** Location the player is standing in (for HUD prompts). */
  nearLocation: GameLocation | null = null;
  robbing: GameLocation | null = null;
  /** Closest enterable vehicle (for the HUD prompt). */
  enterHint: VehicleState | null = null;
  lastVehicleId: number | null = null;

  private nextVehicleId = 1;
  private nextPedId = 1;
  /** Clerks of the extra shops (spawnClerk): their own Rng stream and id range. */
  private readonly clerkRng = new Rng(0xc1e4);
  private nextClerkId = EXTRA_CLERK_ID;
  private perceptionTimer = 0;
  private spawnTimer = 0;
  private policeSpawnTimer = 0;
  private roadblockTimer = 10;
  /**
   * Roadblock / barricade bookkeeping for tuning (tests/helpers/chaseBot.ts): counts by event
   * ('roadblock.try', 'roadblock.order', 'roadblock.reject.<why>', 'roadblock.set', same for 'barricade')
   * and the time each first happened. Counters only: nothing reads them back.
   */
  readonly blockStats: Record<string, number> = {};
  readonly blockFirst: Record<string, number> = {};
  private blockNote(key: string): void {
    this.blockStats[key] = (this.blockStats[key] ?? 0) + 1;
    if (this.blockFirst[key] === undefined) this.blockFirst[key] = this.time;
  }
  private gunfireTimer = 0;
  private arrestTimer = 0;
  /** Hands up (H held on foot, no gun out): officers come and cuff you rather than shoot. */
  handsUp = false;
  private surrenderNoted = false;
  /** Gave yourself up at 1-2 stars: a quick arrest and half the bail. */
  private surrendered = false;
  /** When you last put on a disguise (calls about anything earlier describe your old look). */
  private disguisedAt = -Infinity;
  private lastPlayerHit = new Map<number, number>();
  /** Cars caught in a blast that go up a moment later (chain reactions): id -> time due. */
  private chainBlasts = new Map<number, number>();
  /** When each wreck went up (for its rocking while it burns). */
  private wreckedAt = new Map<number, number>();
  /** Body rock currently added to a burning car's pitch / roll (taken off before physics). */
  private rockOff = new Map<number, { p: number; r: number }>();
  /** Burning vehicles this step (pooled; `fireCount` in use) and whose doing each fire is. */
  readonly fires: FireSource[] = [];
  fireCount = 0;
  /** Fires and fresh blast sites for the AI to keep clear of (pooled; its length is the count). */
  readonly hazards: Hazard[] = [];
  /** Where things blew up lately (x, z, sim time), oldest first; kept BLAST_HAZARD_TIME. */
  private readonly blastSites: { x: number; z: number; t: number }[] = [];
  private fireBy = new Map<number, boolean>();
  /** Lingering burn left on you / on people who stepped out of the flames (s). */
  playerBurn = 0;
  private pedBurn = new Map<number, number>();
  private copsSeeing = new Set<number>();
  private cameraHits = new Set<number>();
  private intimidated = new Set<number>();
  private lastInput: InputFrame = emptyInput();

  constructor(seed = 1337) {
    this.rng = new Rng(seed);
    this.parkRng = new Rng(seed ^ 0x9a4c);
    this.popRng = new Rng(seed ^ 0x5f0b);
    this.weatherRng = new Rng(seed ^ 0x3e77);
    this.newsRng = new Rng(seed ^ 0x6e65);
    this.armyRng = new Rng(seed ^ 0x4a52);
    this.blockRng = new Rng(seed ^ 0xb10c);
    this.fishRng = new Rng(seed ^ 0xf15c);
    this.city = new City(seed);
    this.locations = this.city.locations;
    this.cameras = this.city.cameras;
    this.detection = new DetectionSystem(() => this.rng.next());
    this.search = new SearchCoordinator(this.city);
    this.turf = turfOf(this.city);
    this.busStops = busStops(this.city);
    this.fireEscapes = fireEscapes(this.city);
    this.roofProps = new RoofProps(this.city);
    this.search.setLadders(this.fireEscapes);
    this.streetProps = new StreetProps(this.city);
    this.foliage = new Foliage(this.city);
    // AI shortcuts go round poles, trees, hedges and bushes.
    this.city.streetBlocks = (ax, az, bx, bz, hw) => this.streetProps.blocksPath(ax, az, bx, bz, hw) || this.foliage.blocksPath(ax, az, bx, bz, hw);
    this.metroStations = metroStations(this.city);
    this.wanted = new WantedSystem({
      onStarsChanged: (stars, previous) => {
        this.stats.maxStars = Math.max(this.stats.maxStars, stars);
        if (stars === 0) this.anonymous = false;
        if (stars >= CITYWIDE_STARS && previous < CITYWIDE_STARS) this.notify('Five stars: the whole city is looking for you');
        if (stars > previous && stars >= 4) this.pushNews(chaseHeadline(stars, this.city.districtAt(this.knownX, this.knownZ).name), true);
        this.bus.emit('wantedChanged', { stars, previous });
      },
      onEvaded: (stars) => {
        // Getting away is its own reward: no cash for it.
        this.bus.emit('evaded', { stars, reward: 0 });
        this.pushNews(escapeHeadline(this.city.districtAt(this.knownX, this.knownZ).name), true);
        // If anyone got a look at you, the police keep your description for a while.
        if (this.describedThisChase) this.description = { until: this.time + 240, stars: Math.max(1, stars - 1) };
        this.describedThisChase = false;
        this.detection.clear();
        for (const u of this.police.values()) if (u.mode !== 'patrol') u.mode = 'leave';
      },
    });
    // Start on the beach at the end of the Neon Strip, looking back at the skyline.
    const lastRoad = this.city.roadsX[this.city.roadsX.length - 1];
    const startZ = (this.city.roadsZ[12].c + this.city.roadsZ[13].c) / 2;
    this.player = createPlayer(this.city.beach.minX + 4, startZ, -Math.PI / 2);
    this.knownX = this.player.x;
    this.knownZ = this.player.z;
    // A getaway car parked right next to the player.
    const car = this.spawnVehicle('sports', lastRoad.c + lastRoad.lane, startZ + 5, 0, 0xff2fa8);
    car.driver = 'none';
    this.keyed.add(car.id);
    // Two cable cars on the hill avenue, one in each direction.
    const cr = this.city.roadsX[CABLE_CAR_ROAD];
    const cz0 = this.city.roadsZ[CORE_Z].c;
    const cz1 = this.city.roadsZ[CORE_Z + CORE].c;
    for (const [lane, z, dir] of [[-cr.lane, cz0 + 40, 1], [cr.lane, cz1 - 40, -1]] as const) {
      const cc = this.spawnVehicle('cablecar', cr.c + (dir > 0 ? -lane : lane) * -1, z, dir > 0 ? 0 : Math.PI, 0xa4161a);
      cc.x = cr.c + (dir > 0 ? -cr.lane : cr.lane);
      cc.driver = 'npc';
      this.cableCars.set(cc.id, { dir, stopT: 0, lastStopZ: z });
    }
    // Boats moored just off the beach by the pier (keys aboard).
    const pierZ = (this.city.roadsZ[12].c + this.city.roadsZ[13].c) / 2;
    ([['speedboat', -14], ['speedboat', -26], ['fishingboat', 16], ['speedboat', 28]] as [VehicleKind, number][]).forEach(([k, dz]) => {
      const b = this.spawnVehicle(k, this.city.beach.maxX + 2.4, pierZ + dz, Math.PI / 2);
      b.driver = 'none';
      b.y = WATER_Y;
      this.keyed.add(b.id);
      this.moored.add(b.id);
    });
    // Jet skis and speedboats moored at the quay of every canal, the river and each lake
    // (the big lake gets a few more), tied up along the shore.
    this.city.water.forEach((w) => {
      if (!w.moor) return;
      const big = w.kind === 'lake' && w.box.maxX - w.box.minX > 300;
      const kinds: VehicleKind[] = w.kind === 'river' ? ['jetski', 'speedboat', 'jetski'] : big ? ['speedboat', 'jetski', 'fishingboat', 'speedboat', 'jetski'] : ['jetski', 'speedboat'];
      const spots = this.city.berths(w, kinds.length, 7.5, 2.8, big ? 40 : 9);
      kinds.forEach((k, i) => {
        const s = spots[i];
        if (!s) return;
        const b = this.spawnVehicle(k, s.x, s.z, s.heading);
        b.driver = 'none';
        b.y = w.level;
        this.keyed.add(b.id);
        this.moored.add(b.id);
      });
    });
    // Tanks parked at Fort Bayview (keys in: it's the army).
    if (this.city.base) {
      for (const t of this.city.base.tankSpots) {
        const tk = this.spawnVehicle('tank', t.x, t.z, t.heading);
        tk.driver = 'none';
        this.keyed.add(tk.id);
        this.moored.add(tk.id); // never despawns
      }
      // Army utility trucks in the motor pool beside them (parked, keys in: not a police unit).
      for (const t of this.city.base.truckSpots) {
        const tr = this.spawnVehicle('guard', t.x, t.z, t.heading);
        tr.driver = 'none';
        this.keyed.add(tr.id);
        this.moored.add(tr.id);
      }
      for (const s of this.city.base.heliSpots) this.milHelis.push(this.parkedMilHeli(s.x, s.z, s.heading));
    }
    // Clerks behind every shop counter (the added shops' only while you're near: stepExtraClerks).
    for (const l of this.locations) if (!l.extra) this.spawnClerk(l.building);
    this.stepExtraClerks();
    this.populate(true);
    // Kerbside parking spots (~10k): worked out here, while the game loads, not in the first
    // second of play (it was a 30-50 ms step).
    this.curb = this.kerbSpots();
    // The kerbs round the start filled now, behind the loading screen (after this, only out of view).
    this.fillKerbs = true;
    this.stepParking(0);
    this.fillKerbs = false;
    this.contracts = new ContractRun(this);
    this.chop = new ChopRun(this, new Set(this.contracts.dens.map((d) => d.building)));
    this.pickpocket = new PickpocketRun(this);
    this.fence = new FenceRun(this);
    this.club = new ClubRun(this);
    this.streetEvents = new StreetEventRun(this);
    this.talk = new TalkRun(this);
    this.races = new RaceRun(this);
    this.services = new ServiceRun(this);
    this.heists = new HeistRun(this, new Set([...this.contracts.dens.map((d) => d.building), ...this.chop.shops.map((c) => c.building)]));
    this.throws = new ThrowRun(this);
    // Clothes shops: the city's boutiques (not a den, chop shop or heist target, not a landmark hall) sell
    // outfits. Added last, so nothing picked above moves; their clerks come and go like the added shops'.
    const busy = new Set([...this.contracts.dens.map((d) => d.building), ...this.chop.shops.map((c) => c.building), ...this.heists.targets.map((t) => t.building)]);
    const taken = new Set(this.locations.map((l) => l.building));
    // One every BOUTIQUE_SPACING m at most (there are dozens of boutiques; the map shows a few shops).
    let nb = 0;
    this.city.buildings.forEach((b, i) => {
      if (b.interior !== 'boutique' || b.landmark !== undefined || busy.has(i) || taken.has(b) || !b.clerk || nb >= BOUTIQUE_NAMES.length) return;
      if (this.locations.some((l) => l.kind === 'boutique' && dist(l.x, l.z, b.marker.x, b.marker.z) < BOUTIQUE_SPACING)) return;
      this.locations.push({
        id: this.locations.length, kind: 'boutique', name: BOUTIQUE_NAMES[nb++ % BOUTIQUE_NAMES.length], x: b.marker.x, z: b.marker.z, facing: b.door.facing,
        radius: 1.8, building: b, cameras: [], cooldown: 0, progress: 0, extra: true,
      });
    });
    this.stepExtraClerks();
  }

  /** What you're wearing (outfits.ts): drawn on you, saved. */
  outfit = DEFAULT_OUTFIT;

  /** Grenades, sticky bombs, firebombs, smoke, spike strips, flashbangs (throwRun.ts). */
  readonly throws: ThrowRun;

  /** Witnessed street events: a bag snatch, a hold-up, a club fight, a drunk driver (streetEventRun.ts). */
  readonly streetEvents: StreetEventRun;
  /** Who says what, and the speech nobody asked for (talkRun.ts). */
  readonly talk: TalkRun;
  /** Night street races (raceRun.ts). */
  readonly races: RaceRun;
  /** The fire engine and the ambulance (serviceRun.ts). */
  readonly services: ServiceRun;
  /** Cased, prepped jobs (heistRun.ts). */
  readonly heists: HeistRun;

  /** The drunk driver has stopped: out he gets, swaying, and somebody calls the police. */
  stopDrunk(v: VehicleState): void {
    this.traffic.delete(v.id);
    v.driver = 'none';
    this.keyed.add(v.id);
    const l = right(v.heading);
    const p = this.spawnPedFrom(this.drunkRng, v.x - l.x * (v.spec.width / 2 + 0.8), v.z - l.z * (v.spec.width / 2 + 0.8));
    p.armed = false;
    p.walkSpeed = 0.8;
    this.owners.set(v.id, p.id);
    this.requestResponse(v.x, v.z);
  }
  private readonly drunkRng = new Rng(0xd2c4);

  /** The fence you call from the phone (fenceRun.ts). */
  readonly fence: FenceRun;
  /** The Strip's club, The Bare Minimum: its bouncer, staff, dancers and customers (clubRun.ts). */
  readonly club: ClubRun;

  /** Pickpocketing (pickpocketRun.ts). */
  readonly pickpocket: PickpocketRun;

  /**
   * Stolen goods are hot for a while (item id -> sim time it cools off): a pawn shop won't touch them
   * till then; a fence will (fence.ts).
   */
  readonly hotGoods = new Map<string, number>();

  markHotGoods(id: string): void {
    this.hotGoods.set(id, this.time + HOT_GOODS_TIME);
  }

  goodsHot(id: string): boolean {
    return (this.hotGoods.get(id) ?? -1) > this.time;
  }

  /** Something an activity gives you: into the backpack if it fits. */
  receiveItem(id: string, n: number): boolean {
    return this.receive(id, n, false) === 'pack';
  }

  /** Car theft orders and the chop shops (chopRun.ts). */
  readonly chop: ChopRun;

  /** The kerbside parking spots (worked out once in the constructor). */
  curbSpotList(): readonly CurbSpot[] {
    return this.curb ?? [];
  }

  /** You hand a car over (a chop shop takes it in): out on foot beside it, and it's gone. */
  handOverVehicle(v: VehicleState): void {
    const at = this.exitSpot(v);
    v.driver = 'none';
    this.mode = initialModeState();
    this.player.x = at.x;
    this.player.z = at.z;
    this.player.y = this.city.groundHeight(at.x, at.z);
    this.player.vx = 0;
    this.player.vz = 0;
    if (this.lastVehicleId === v.id) this.lastVehicleId = null;
    this.hotVehicles.delete(v.id);
    this.removeVehicle(v.id);
  }

  /** Hit contracts: the three dens, the active contract and its people (contractRun.ts). */
  readonly contracts: ContractRun;
  private nextActivityPed = ACTIVITY_ID;
  private nextActivityVehicle = ACTIVITY_ID;

  /**
   * Someone put in the world by an activity: drawn from that activity's own Rng stream and id range, so
   * the main stream (and every other id) is exactly as it was.
   */
  spawnPedFrom(rng: Rng, x: number, z: number, role: 'civ' | 'cop' = 'civ'): PedState {
    const main = this.rng;
    const id = this.nextPedId;
    this.rng = rng;
    this.nextPedId = this.nextActivityPed++;
    try {
      return this.spawnPed(x, z, role);
    } finally {
      this.rng = main;
      this.nextPedId = id;
    }
  }

  /** A vehicle for an activity (colour given: no Rng draw). `seat`: an id divisible by 3 (a front passenger, as drawn). */
  spawnVehicleFrom(kind: VehicleKind, x: number, z: number, heading: number, color: number, seat = false): VehicleState {
    const id = this.nextVehicleId;
    if (seat) while (this.nextActivityVehicle % 3 !== 0) this.nextActivityVehicle++;
    else if (this.nextActivityVehicle % 3 === 0) this.nextActivityVehicle++;
    this.nextVehicleId = this.nextActivityVehicle++;
    try {
      return this.spawnVehicle(kind, x, z, heading, color);
    } finally {
      this.nextVehicleId = id;
    }
  }

  /** Take someone out of the world (an activity's own people). */
  removePed(p: PedState): void {
    const i = this.peds.indexOf(p);
    if (i >= 0) this.peds.splice(i, 1);
  }

  /** The front passenger of this car is dead. */
  passengerDead(vehicleId: number): boolean {
    return this.deadPassengers.has(vehicleId);
  }

  /** When you last hit this vehicle (or its occupants), -99 never. */
  hitByPlayerAt(vehicleId: number): number {
    return this.lastPlayerHit.get(vehicleId) ?? -99;
  }

  /** Does this civilian see you (view cone, range, line of sight; the usual witness test)? */
  seenBy(p: PedState): boolean {
    return this.civSees(p, false) >= 0;
  }

  /** Kerbside parking spots, clear of shop doors, fuel pumps and the street in front of each police station. */
  private kerbSpots(): CurbSpot[] {
    const stations = this.stations.map((l) => ({ ...this.stationKerb(l), r: 50 }));
    return curbSpots(this.city, [...this.locations.map((l) => ({ x: l.building.door.x, z: l.building.door.z })), ...stations, ...this.pumps]);
  }

  /** The added shops' clerks that are in the world now (see stepExtraClerks). */
  private readonly extraClerks = new Map<GameLocation, PedState>();

  /**
   * The ~50 shops added across the wider city have their clerk only while you're within EXTRA_CLERK_NEAR
   * (all of them standing at their counters at once put ~50 more people in every per-step loop: +20% step
   * time). One goes home once you're past EXTRA_CLERK_FAR; a dead one is replaced, like the others, once
   * you're 120 m away. A cheap distance check per shop, no allocation.
   */
  private stepExtraClerks(): void {
    for (const l of this.locations) {
      if (!l.extra || !l.building.clerk) continue;
      const c = l.building.clerk;
      const d = dist(c.x, c.z, this.px, this.pz);
      const p = this.extraClerks.get(l);
      if (p && (d > EXTRA_CLERK_FAR || (!p.alive && d >= 120))) {
        // Home for the day (alive), or a body that's been dealt with (dead, far enough away).
        if (p.alive || d >= 120) {
          const i = this.peds.indexOf(p);
          if (i >= 0) this.peds.splice(i, 1);
        }
        this.extraClerks.delete(l);
      }
      if (!this.extraClerks.has(l) && d < EXTRA_CLERK_NEAR) {
        const q = this.spawnClerk(l.building, true);
        if (q) this.extraClerks.set(l, q);
      }
    }
  }

  private spawnClerk(b: import('../world/city').Building, extra = false): PedState | null {
    if (!b.clerk) return null;
    let p: PedState;
    if (extra) {
      // The shops added across the wider city get their clerks from their own stream and id range, so
      // adding them leaves every other draw and id (and so every seeded scene) as it was.
      const rng = this.rng;
      const id = this.nextPedId;
      this.rng = this.clerkRng;
      this.nextPedId = this.nextClerkId++;
      p = this.spawnPed(b.clerk.x, b.clerk.z);
      this.rng = rng;
      this.nextPedId = id;
    } else p = this.spawnPed(b.clerk.x, b.clerk.z);
    p.fixed = { ...b.clerk };
    p.mode = 'idle';
    p.heading = b.clerk.facing;
    p.wallet = 40;
    return p;
  }

  /**
   * A gun on the ground (knocked out of someone's hand, or dropped by the dead): walk over it to
   * take it. `y` is the height it falls from (the holder's feet): one that lands in the water
   * (the exact outlines and the curved coast; a bridge deck is dry) sinks and is gone.
   */
  dropWeapon(x: number, z: number, id: WeaponId, y = this.city.groundHeight(x, z)): Pickup | null {
    if (swimSurfaceAt(this.city, x, z, y) !== null) return null;
    const pk: Pickup = { id: this.nextPickupId++, kind: 'weapon', weapon: weaponIndex(id), x, z, amount: 0, respawn: -1, taken: 0, spawnIndex: -1, expires: this.time + WEAPON_PICKUP_TTL };
    this.pickups.push(pk);
    return pk;
  }

  /** What a person had in their hand, if anything (a dead officer's sidearm, a SWAT rifle, a crew member's piece). */
  private gunOf(p: PedState): WeaponId | null {
    if (p.gun) return p.gun;
    if (p.role === 'cop' || p.armed) return 'pistol';
    return null;
  }

  dropCash(x: number, z: number, amount: number): void {
    this.pickups.push({ id: this.nextPickupId++, kind: 'cash', x, z, amount: Math.round(amount), respawn: -1, taken: 0, spawnIndex: -1 });
  }

  // ---------------------------------------------------------------- helpers

  vehicleById(id: number | null): VehicleState | null {
    if (id === null) return null;
    return this.vehicles.find((v) => v.id === id) ?? null;
  }

  get playerVehicle(): VehicleState | null {
    return this.mode.mode === 'driving' || this.mode.mode === 'exiting' ? this.vehicleById(this.mode.vehicleId) : null;
  }

  /** Walking around (not driving, and not sitting on a bus as a passenger). */
  get playerOnFoot(): boolean {
    return (this.mode.mode === 'onFoot' || this.mode.mode === 'entering') && !this.riding;
  }

  /** Player position (follows the vehicle while driving). */
  /**
   * How far cars are drawn (main.ts sets it from the graphics setting). Ambient cars and people
   * never pop in or out in the camera's view closer than this: they spawn and despawn only out of
   * sight (behind the camera, or hidden by buildings).
   */
  drawDistance = 420;

  /** The camera as the simulation knows it: behind the player (further back in a car), looking along cameraYaw. */
  viewpoint(): { x: number; y: number; z: number; fx: number; fz: number } {
    const f = forward(this.lastInput.cameraYaw);
    const back = this.playerVehicle ? 8 : 5;
    const y = (this.playerVehicle ? this.playerVehicle.y : this.player.y) + 2.6;
    return { x: this.px - f.x * back, y, z: this.pz - f.z * back, fx: f.x, fz: f.z };
  }

  /**
   * Could the camera see a thing at (x, y, z)? In the view cone and not hidden behind a building
   * (a cheap march along the sight line against roof heights).
   */
  inView(x: number, z: number, y = this.city.groundHeight(x, z) + 1): boolean {
    const c = this.viewpoint();
    const dx = x - c.x;
    const dz = z - c.z;
    const d = Math.hypot(dx, dz);
    if (d < 2) return true;
    if ((dx * c.fx + dz * c.fz) / d < Math.cos(VIEW_HALF_ANGLE)) return false;
    const n = Math.min(160, Math.ceil(d / 4));
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const roof = this.city.roofAt(c.x + dx * t, c.z + dz * t);
      if (roof > c.y + (y - c.y) * t) return false;
    }
    return true;
  }

  private keptCars = new Map<number, number>();
  private keptPeds = new Map<number, number>();

  /** inView for something being kept because it's in sight, re-checked at most every 0.3 s. */
  private stillInView(kept: Map<number, number>, id: number, x: number, z: number, y: number): boolean {
    const until = kept.get(id);
    if (until !== undefined && until > this.time) return true;
    const seen = this.inView(x, z, y);
    if (seen) kept.set(id, this.time + 0.3);
    else kept.delete(id);
    return seen;
  }

  get px(): number {
    return this.player.x;
  }
  get pz(): number {
    return this.player.z;
  }

  playerSpeed(): number {
    const v = this.playerVehicle;
    return v ? speed(v) : Math.hypot(this.player.vx, this.player.vz);
  }

  playerVelocity(): { vx: number; vz: number } {
    const v = this.playerVehicle;
    return v ? { vx: v.vx, vz: v.vz } : { vx: this.player.vx, vz: this.player.vz };
  }

  /**
   * Hot money (hotCash.ts): the take from a job the police are after (the bank vault). Kept apart
   * from `cash` until your stars are back to 0, lost if you're arrested or killed first.
   */
  readonly hotCash = newHotCash();

  addHotCash(amount: number, reason: string): void {
    addHot(this.hotCash, amount, this.wanted.stars);
    this.bus.emit('cash', { amount: Math.round(amount), reason: `${reason} (hot until the heat is off)` });
  }

  addCash(amount: number, reason: string): void {
    this.cash = Math.max(0, Math.round(this.cash + amount));
    this.bus.emit('cash', { amount: Math.round(amount), reason });
  }

  notify(text: string): void {
    this.bus.emit('notify', { text });
  }

  spawnVehicle(kind: VehicleKind, x: number, z: number, heading: number, color?: number): VehicleState {
    const spec = SPECS[kind];
    const v = createVehicle(this.nextVehicleId++, kind, x, z, heading, color ?? this.rng.pick(spec.colors));
    // On the ground (or the water) where it's put, tilted with the slope: parked cars never step.
    settleVehicle(v, this.city);
    this.vehicles.push(v);
    return v;
  }

  removeVehicle(id: number): void {
    this.vehicles = this.vehicles.filter((v) => v.id !== id);
    this.traffic.delete(id);
    this.police.delete(id);
    this.lastPlayerHit.delete(id);
    this.owners.delete(id);
    this.extinguished.delete(id);
    this.sinkingCars.delete(id);
  }

  spawnPed(x: number, z: number, role: 'civ' | 'cop' = 'civ'): PedState {
    const node = this.city.peds.nearest(x, z);
    const p: PedState = {
      id: this.nextPedId++, role, x, z, y: this.city.groundHeight(x, z), vx: 0, vz: 0, heading: this.rng.range(-Math.PI, Math.PI),
      from: node, to: this.city.peds.neighbours(node)[0] ?? node, mode: role === 'cop' ? 'cop' : 'walk', timer: 0,
      threatX: x, threatZ: z, health: role === 'cop' ? 90 : 60, alive: true, deadTime: 0,
      shirt: role === 'cop' ? 0x1e3a8a : this.rng.pick(SHIRTS), pants: role === 'cop' ? 0x0f172a : this.rng.pick(PANTS),
      skin: this.rng.pick(SKINS), phase: this.rng.range(0, 6), walkSpeed: this.rng.range(1.2, 1.8), runSpeed: role === 'cop' ? this.rng.range(5.2, 6.4) : this.rng.range(3.8, 6.2), fireCooldown: 1, muzzle: 0,
      wallet: role === 'cop' ? this.rng.int(40, 200) : this.rng.chance(0.15) ? this.rng.int(150, 600) : this.rng.int(5, 120),
      fixed: null, mugged: 0, brave: role === 'civ' && this.rng.chance(0.3), attackCd: 0,
      armed: role === 'civ' && this.rng.chance(0.07), fightTarget: -1,
      // Optional state, declared up front so every person has the same object shape (the per-step
      // loops over everyone stay monomorphic instead of seeing a dozen hidden classes).
      maxHealth: undefined, dodgeT: undefined, dodgeX: undefined, dodgeZ: undefined, navX: undefined, navZ: undefined, navT: undefined,
      coverX: undefined, coverZ: undefined, fists: undefined, wounds: undefined, limp: undefined, hurtLeg: 0, hurtArm: 0, hurtTorso: 0, hurtHead: false, restX: NaN, restZ: NaN, gang: undefined, post: undefined,
      gun: undefined, launcher: undefined, gunDropped: undefined, swimming: undefined, mag: undefined, reloadT: undefined, down: undefined, soldier: undefined,
      wild: role === 'civ' && isWildcard(this.nextPedId - 1, this.city.seed, this.city.districtAt(x, z).id, this.clock * 24),
      face: undefined, talkAt: undefined, hurtByYouAt: undefined, hurtLimb: undefined, hurtOtherAt: undefined,
      recogT: undefined, knowsYou: undefined,
    };
    this.peds.push(p);
    return p;
  }

  private aiContext(): AiContext {
    const v = this.playerVehicle;
    const vel = this.playerVelocity();
    return {
      city: this.city,
      time: this.time,
      rng: this.rng,
      vehicles: this.vehicles,
      peds: this.peds,
      hazards: this.hazards,
      player: {
        x: this.player.x, z: this.player.z, vx: vel.vx, vz: vel.vz,
        heading: v ? v.heading : this.player.heading, vehicleId: v ? v.id : null,
        onFoot: this.playerOnFoot, alive: this.death === null, swimming: this.player.swimming,
      },
    };
  }

  private intel(): PoliceIntel {
    const vel = this.playerVelocity();
    const v = this.playerVehicle;
    return {
      // While searching, everyone works the predicted area, not just the last sighting.
      stars: this.wanted.stars, liveFix: this.liveFix,
      knownX: this.liveFix || this.wanted.stars === 0 ? this.knownX : this.searchCentre().x,
      knownZ: this.liveFix || this.wanted.stars === 0 ? this.knownZ : this.searchCentre().z,
      playerSpeed: this.playerSpeed(), playerVx: vel.vx, playerVz: vel.vz, playerHeading: v ? v.heading : this.player.heading,
      lethalFrom: this.threat().lethalFrom,
      stoppedFor: this.playerStoppedFor,
      dangerous: this.isDangerous(),
      driving: !!v && this.mode.mode === 'driving',
      playerY: this.player.y,
      hidden: !!this.metro,
      chasing: !this.liveFix && this.wanted.stars > 0 && this.time - this.lastFixAt < HOT_PURSUIT,
      ladderX: this.roofSeen?.x,
      ladderZ: this.roofSeen?.z,
      surrendered: this.handsUp,
      tank: this.inTank(),
      searchRadius: this.liveFix || this.wanted.stars === 0 ? undefined : Math.min(this.searchRadius(), 400),
      smoke: this.throws.smoke.length ? this.throws.smokeTest : undefined,
      // Fog and rain cut how far the helicopter crew can make you out (their light works by night).
      skySight: visibility(this.weather),
    };
  }

  /** Up on a roof (or an upper floor) or on a fire escape: out of reach of officers on the street. */
  playerUpHigh(): boolean {
    if (this.climbing) return true;
    return this.mode.mode === 'onFoot' && !this.riding && !this.metro && this.player.y > this.city.groundHeight(this.px, this.pz) + 2.5;
  }

  /** The fire escape down from the roof at (x, z): that building's own, else the nearest within 80 m. */
  ladderFor(x: number, z: number): FireEscape | null {
    const b = this.city.buildingAt(x, z);
    let best: FireEscape | null = null;
    let bd = 80;
    for (const e of this.fireEscapes) {
      if (b >= 0 && e.building === b) return e;
      const d = dist(e.x, e.z, x, z);
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  }

  /**
   * Seen up on a roof: officers on foot wait at the foot of the fire escape and the helicopter is
   * called (from 2 stars). Kept 2 minutes after the last sighting there; cleared when seen back down.
   */
  roofSeen: { x: number; z: number; building: number; at: number } | null = null;

  private stepRoofWatch(): void {
    if (this.wanted.stars === 0 || this.death) {
      this.roofSeen = null;
      return;
    }
    if (this.liveFix) {
      if (this.playerUpHigh()) {
        const e = this.climbing?.esc ?? this.ladderFor(this.px, this.pz);
        if (e) this.roofSeen = { x: e.x, z: e.z, building: e.building, at: this.time };
      } else this.roofSeen = null;
    } else if (this.roofSeen && this.time - this.roofSeen.at > 120) this.roofSeen = null;
  }

  /** Can this officer cuff you right now? Right beside you (3D), seeing you, and you above ground. */
  private cuffReach(p: PedState): boolean {
    if (!p.alive || this.death || this.metro || this.climbing || this.wanted.stars === 0 || this.player.swimming) return false;
    if (!this.copsSeeing.has(p.id)) return false;
    if (this.riding) {
      // On the bus: at the door once it has stopped.
      const rv = this.vehicleById(this.riding.vehicleId);
      return !!rv && speed(rv) < 0.6 && dist(p.x, p.z, this.px, this.pz) < rv.spec.width / 2 + 2 && Math.abs(p.y - rv.y) < 1.5;
    }
    if (!this.playerOnFoot || this.playerSpeed() >= 3) return false;
    return dist(p.x, p.z, this.px, this.pz) < ARREST_REACH && Math.abs(p.y - this.player.y) < ARREST_HEIGHT;
  }

  // ---------------------------------------------------------- perception

  /** Exact 3D line-of-sight against building boxes. */
  clearShot(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    let blocked = false;
    this.city.grid.forEachAlong(ax, az, bx, bz, (b) => {
      if (!b.collide || b.kind === 'furniture' || b.kind === 'doorway') return;
      const t = rayVsBox3(ax, ay, az, dx, dy, dz, b.box.minX, b.minY, b.box.minZ, b.box.maxX, b.maxY, b.box.maxZ, 1);
      if (t >= 0 && t < 1) blocked = true;
      return blocked;
    });
    // What stands on the roofs (plant, tanks, parapets, billboards: roofProps.ts) hides you too.
    return !blocked && this.roofProps.rayBlock(ax, ay, az, dx, dy, dz, 1, ROOF_RAY_ALL) >= 1;
  }

  private policeCarSees(u: PoliceUnit, v: VehicleState): boolean {
    if (!v.alive || u.crewOut) return false;
    // A 45-tonne tank is seen (and heard) a long way off: it looks nearer than it is.
    const tank = this.inTank();
    const d = (dist(v.x, v.z, this.px, this.pz) * (this.liveFix ? 1 : this.disguiseScale())) / this.streetSight() / (tank ? TANK_SIGHT_SCALE : 1);
    if (d > CAR_SIGHT) return false;
    if (d > (tank ? TANK_SENSE : CLOSE_SENSE) && !inViewCone(v.x, v.z, v.heading, CAR_FOV, CAR_SIGHT, this.px, this.pz)) return false;
    return this.clearShot(v.x, v.y + 1.4, v.z, this.px, this.player.y + 1.2, this.pz) && !this.throws.blocks(v.x, v.y + 1.4, v.z, this.px, this.player.y + 1.2, this.pz);
  }

  private copSees(p: PedState): boolean {
    if (!p.alive) return false;
    // The garrison: their own cones and ranges (army.ts); calm, only you inside the wire matters to them.
    if (p.soldier) return this.soldierSees(p) >= 0;
    if (this.throws.isDazed(p.id)) return false;
    const tank = this.inTank();
    const d = (dist(p.x, p.z, this.px, this.pz) * (this.liveFix ? 1 : this.disguiseScale())) / this.streetSight() / (tank ? TANK_SIGHT_SCALE : 1);
    if (d > FOOT_SIGHT) return false;
    if (d > (tank ? TANK_SENSE : CLOSE_SENSE) && !inViewCone(p.x, p.z, p.heading, FOOT_FOV, FOOT_SIGHT, this.px, this.pz)) return false;
    return this.clearShot(p.x, p.y + 1.6, p.z, this.px, this.player.y + 1.2, this.pz) && !this.throws.blocks(p.x, p.y + 1.6, p.z, this.px, this.player.y + 1.2, this.pz);
  }

  private cameraSees(c: Camera): boolean {
    if (!c.alive || this.metro) return false;
    if (!inViewCone(c.x, c.z, c.heading, c.fov, c.range, this.px, this.pz)) return false;
    return this.clearShot(c.x, c.y, c.z, this.px, this.player.y + 1.2, this.pz) && !this.throws.blocks(c.x, c.y, c.z, this.px, this.player.y + 1.2, this.pz);
  }

  /**
   * How far officers and witnesses make you out, relative to a clear day: the weather (fog, rain) and the
   * time of day (night takes a quarter off: the streets are lit). A car's headlights or a tank don't care.
   */
  streetSight(): number {
    return visibility(this.weather) * daylightSight(this.clock);
  }

  /** Disguised players look further away to witnesses (slower ID, shorter range). */
  private disguiseScale(): number {
    return this.player.buffs.disguise > 0 ? 1.7 : 1;
  }

  private civSees(p: PedState, ignoreCone: boolean): number {
    if (!p.alive || p.role !== 'civ' || this.metro) return -1;
    const d = (dist(p.x, p.z, this.px, this.pz) * this.disguiseScale()) / this.streetSight();
    if (d > WITNESS_RANGE) return -1;
    if (!ignoreCone && !inViewCone(p.x, p.z, p.heading, WITNESS_FOV, WITNESS_RANGE, this.px, this.pz)) return -1;
    if (this.throws.isDazed(p.id) || this.throws.blocks(p.x, p.y + 1.6, p.z, this.px, this.player.y + 1.2, this.pz)) return -1;
    return this.clearShot(p.x, p.y + 1.6, p.z, this.px, this.player.y + 1.2, this.pz) ? d : -1;
  }

  /** Does any police officer / helicopter see the player right now? */
  private computePoliceSight(): boolean {
    let any = false;
    this.copsSeeing.clear();
    if (this.metro) {
      for (const u of this.police.values()) u.seesPlayer = false;
      if (this.heli) this.heli.seesPlayer = false;
      for (const h of this.milHelis) h.seesPlayer = false;
      return false;
    }
    for (const [id, u] of this.police) {
      const v = this.vehicleById(id);
      u.seesPlayer = !!v && this.policeCarSees(u, v);
      if (u.seesPlayer) {
        u.lastSawAt = this.time;
        any = true;
      }
    }
    for (const p of this.peds) {
      if (p.role === 'cop' && this.copSees(p)) {
        this.copsSeeing.add(p.id);
        any = true;
      }
    }
    if (this.heli?.alive && this.heli.seesPlayer) any = true;
    for (const h of this.milHelis) if (h.alive && !h.parked && h.seesPlayer) any = true;
    const pb = this.vehicleById(this.patrolBoat);
    if (pb && pb.alive && dist(pb.x, pb.z, this.px, this.pz) < 90 && this.clearShot(pb.x, pb.y + 1.8, pb.z, this.px, this.player.y + 1.2, this.pz) && !this.throws.blocks(pb.x, pb.y + 1.8, pb.z, this.px, this.player.y + 1.2, this.pz)) any = true;
    return any;
  }

  // ---------------------------------------------------------------- crimes

  /** When each bystander last decided whether to step in (heroes.ts). */
  private heroRolled = new Map<number, number>();

  /** Bystanders fighting the player right now (the have-a-go heroes: heroes.ts caps them). */
  private activeHeroes(): number {
    let active = 0;
    for (const p of this.peds) {
      if (p.alive && p.role === 'civ' && p.mode === 'fight' && p.fightTarget === -1 && p.gang === undefined && !p.fixed && !p.soldier) active++;
    }
    return active;
  }

  /** Armed, brave witnesses who may pull a gun on you: capped, once per person per `HERO_REROLL` s. */
  private heroesStepIn(witnesses: { id: number; heard?: boolean }[]): void {
    let slots = heroSlots(this.activeHeroes());
    if (slots <= 0) return;
    const veh = this.mode.mode === 'driving' && this.mode.vehicleId !== null ? this.vehicleById(this.mode.vehicleId) : undefined;
    const pSpeed = veh ? Math.hypot(veh.vx, veh.vz) : 0;
    for (const w of witnesses) {
      if (slots <= 0) break;
      if (w.heard) continue;
      const p = this.peds.find((q) => q.id === w.id);
      if (!p) continue;
      const cand = {
        alive: p.alive, role: p.role, armed: p.armed, brave: p.brave, fighting: p.mode === 'fight', fixed: !!p.fixed,
        gang: p.gang !== undefined, soldier: !!p.soldier, witnessed: true, dist: dist(p.x, p.z, this.px, this.pz),
      };
      if (!heroEligible(cand, pSpeed) || !heroMayRoll(this.heroRolled.get(p.id), this.time)) continue;
      this.heroRolled.set(p.id, this.time);
      if (this.rng.chance(HERO_CHANCE)) {
        this.startFight(p, -1);
        slots--;
      }
    }
    if (this.heroRolled.size > 256) for (const [id, t] of this.heroRolled) if (this.time - t > HERO_REROLL) this.heroRolled.delete(id);
  }

  /** A crime happened. Works out who saw it; police only react to what they know. */
  crime(c: Crime, x = this.px, z = this.pz, extra: { alarm?: boolean; victims?: number[]; loud?: boolean; byCar?: boolean; vehicleId?: number; seatVehicle?: number } = {}): void {
    if (this.death) return;
    const policeSaw = this.computePoliceSight();
    // A soldier who sees it at the fort (inside the wire or at the fence: not a scuffle down the
    // street from the gate, which is a matter for the police) raises the base alarm.
    const yd = this.city.base?.yard;
    if (policeSaw && yd && !this.baseAlarm && x > yd.minX - 10 && x < yd.maxX + 10 && z > yd.minZ - 10 && z < yd.maxZ + 10) {
      for (const p of this.peds) {
        if (p.soldier && this.copsSeeing.has(p.id)) {
          this.raiseBaseAlarm(true, this.px, this.pz);
          break;
        }
      }
    }
    const audible = c === 'gunfire' || c === 'explosives' || c === 'pedKilled' || c === 'policeKilled' || c === 'vehicleDestroyed' || c === 'policeVehicleDestroyed' || !!extra.loud;
    const cameras = this.cameras.filter((cam) => this.cameraSees(cam)).map((cam) => cam.id);
    if (extra.alarm) cameras.push(ALARM_CAMERA);
    const peds: { id: number; dist: number; instant?: boolean; heard?: boolean }[] = [];
    // Violence right in front of someone needs no identifying: they run and dial at once.
    const violent = audible || c === 'assault' || c === 'mugging' || c === 'carjack' || c === 'pedHit' || c === 'vehicularManslaughter' || c === 'assaultPolice' || c === 'storeRobbery' || c === 'bankRobbery' || c === 'heist';
    for (const p of this.peds) {
      if (p.role !== 'civ' || !p.alive || p.gang !== undefined) continue; // crews don't talk to the police
      const d0 = dist(p.x, p.z, this.px, this.pz);
      const isVictim = extra.victims?.includes(p.id) ?? false;
      const d = this.civSees(p, isVictim || (audible && d0 < HEARING_RANGE));
      if (d >= 0) {
        const instant = violent && (isVictim || d0 < 25);
        peds.push({ id: p.id, dist: d, instant });
        p.threatX = this.px;
        p.threatZ = this.pz;
        if (p.mode === 'fight' || p.mode === 'cower') continue;
        if (instant) {
          // Get away first: they phone it in once you can't see them (detection.ts 'fleeing').
          if (p.mode !== 'call') {
            p.mode = 'flee';
            p.timer = 999;
            this.sendToCover(p, this.px, this.pz);
          }
        } else if (p.mode !== 'call') p.mode = 'watch';
      }
    }
    // Out of sight but within earshot: they heard it and phone it in, but can't say who.
    if (c === 'gunfire' || c === 'explosives' || c === 'pedKilled' || c === 'policeKilled' || c === 'vehicleDestroyed' || c === 'policeVehicleDestroyed' || extra.loud) {
      const ears = this.peds
        .filter((p) => p.role === 'civ' && p.alive && p.gang === undefined && !peds.some((q) => q.id === p.id))
        .map((p) => ({ p, d: dist(p.x, p.z, x, z) }))
        .filter((e) => e.d < EARSHOT)
        .sort((a, b) => a.d - b.d)
        .slice(0, 3);
      for (const e of ears) peds.push({ id: e.p.id, dist: e.d, heard: true });
    }
    // An armed bystander may decide to step in: one or two at most, who saw it (heroes.ts).
    if (audible || c === 'assault' || c === 'mugging') this.heroesStepIn(peds);
    this.bus.emit('crime', { crime: c, x, z, victims: extra.victims, vehicleId: extra.vehicleId ?? extra.seatVehicle, byCar: extra.byCar });
    // Deadly force needs a deadly suspect: running someone down (byCar) is a killing on the record and
    // raises the stars, but doesn't make an unarmed driver a gunman (at 3+ stars they shoot anyway).
    if ((c === 'pedKilled' || c === 'policeKilled' || c === 'gunfire' || c === 'explosives') && !extra.byCar) this.violentAt = this.time;
    addCrime(this.record, c, false);
    if (c === 'pedKilled' || c === 'policeKilled' || c === 'vehicularManslaughter') {
      // Someone will find the body eventually, unless they already saw it happen.
      const seen = policeSaw || cameras.length > 0 || peds.length > 0;
      for (const p of this.peds) {
        if (!p.alive && p.deadTime < 0.5 && dist(p.x, p.z, x, z) < 5 && !this.bodies.has(p.id)) this.bodies.set(p.id, { crime: c, found: seen, callT: -1, finder: -1 });
      }
      // Killed in their seat: the body is in the car, and someone will look in.
      const sv = extra.seatVehicle;
      if (sv !== undefined && !this.bodies.has(seatBodyKey(sv))) this.bodies.set(seatBodyKey(sv), { crime: c, found: seen, callT: -1, finder: -1, vehicleId: sv, at: this.time });
    }
    // Anything done from behind the wheel (a drive-by, running someone down) comes with the car's plate.
    const plate = extra.vehicleId ?? (this.mode.mode === 'driving' ? this.mode.vehicleId ?? undefined : undefined);
    const report = this.detection.register(c, x, z, this.time, { policeSaw, cameras, peds }, plate, this.inTank());
    if (report) this.applyReport(report);
    // Scare everyone nearby (sound travels further than sight).
    const scareR = audible ? 55 : 18;
    for (const p of this.peds) {
      if (p.mode === 'watch' || p.mode === 'call' || p.mode === 'fight') continue;
      const d = dist(p.x, p.z, x, z);
      if (d >= scareR) continue;
      scare(p, x, z, this.rng.next());
      // Gunfire: get indoors / behind something, not just away.
      if (audible && p.mode === 'flee') this.sendToCover(p, x, z);
    }
    if (audible) {
      for (const b of this.traffic.values()) {
        const v = this.vehicleById(b.vehicleId);
        if (v && dist(v.x, v.z, x, z) < 70) b.panic = 10;
      }
    }
  }

  /** When a sighting call last put up a notice. */
  private sightingNoteAt = -99;

  /**
   * Someone who recognised you (ai/fugitive.ts) phoned it in: the police search where they saw you
   * (and the way you were going). Not a crime: no heat, no stars, no live fix, no news; nothing at
   * 0 stars, nothing while they already have eyes on you.
   */
  private applySighting(r: Report): void {
    if (this.wanted.stars === 0 || this.liveFix) return;
    this.knownX = r.x;
    this.knownZ = r.z;
    this.knownUpdatedAt = this.time;
    const vel = this.playerVelocity();
    const sp = Math.hypot(vel.vx, vel.vz);
    const k = sp > 3 ? Math.min(1, 22 / sp) : 0;
    this.reportVel = { vx: vel.vx * k, vz: vel.vz * k };
    for (const u of this.police.values()) {
      if (u.mode === 'pursue' || u.mode === 'roadblock' || u.mode === 'leave' || u.mode === 'escort' || u.roadblockAt) continue;
      u.mode = 'search';
      u.searchX = r.x;
      u.searchZ = r.z;
      u.repath = 0;
    }
    if (this.time - this.sightingNoteAt > 12) {
      this.sightingNoteAt = this.time;
      this.notify('Someone recognised you and called the police');
    }
  }

  private applyReport(r: Report): void {
    if (r.sighting) {
      this.applySighting(r);
      return;
    }
    const before = this.wanted.stars;
    // A call (or footage) about something before you changed your look describes someone who no
    // longer looks like you: it doesn't give you away (the plate of a car still does).
    const stale = r.described && r.source !== 'police' && this.player.buffs.disguise > 0 && r.incidents.every((i) => i.time < this.disguisedAt);
    const described = r.described && !stale;
    if (described) {
      this.describedThisChase = true;
      if (this.anonymous && r.source !== 'police') this.notify('A witness gave the police your description');
      this.anonymous = false;
    } else if (before === 0) this.anonymous = true;
    // The press hears about the worst of it.
    const worst = [...r.incidents].sort((a, b) => CRIME_HEAT[b.crime] - CRIME_HEAT[a.crime])[0];
    if (worst) {
      const place = this.locations.reduce((best, l) => (dist(l.x, l.z, r.x, r.z) < dist(best.x, best.z, r.x, r.z) ? l : best), this.locations[0]);
      const h = crimeHeadline(worst.crime, this.city.districtAt(r.x, r.z).name, place?.name ?? 'a local store', this.newsRng);
      if (h) this.pushNews(h, true);
    }
    const fx = this.threat();
    this.wanted.heatMult = fx.heatMult;
    this.wanted.extraCooldown = fx.extraCooldown;
    for (const inc of r.incidents) {
      markKnown(this.record, inc.crime);
      this.wanted.commit(inc.crime, inc.rampage);
      // A report from someone who saw the car (a carjacking, a theft, a hit-and-run, a drive-by)
      // puts its plate on every patrol's list.
      if (inc.vehicleId !== undefined && r.described) this.hotVehicles.add(inc.vehicleId);
    }
    if (r.source === 'police') {
      this.liveFix = true;
      this.anonymous = false;
      this.knownX = this.px;
      this.knownZ = this.pz;
    } else {
      this.knownX = r.x;
      this.knownZ = r.z;
      this.knownUpdatedAt = this.time;
      // A caller who saw you says which way you went ("sped off north in a sedan").
      const vel = this.playerVelocity();
      const sp = Math.hypot(vel.vx, vel.vz);
      const k = described && sp > 3 ? Math.min(1, 22 / sp) : 0;
      this.reportVel = { vx: vel.vx * k, vz: vel.vz * k };
      for (const u of this.police.values()) {
        if (u.mode === 'pursue' || u.mode === 'roadblock') continue;
        u.mode = 'search';
        u.searchX = r.x;
        u.searchZ = r.z;
        u.repath = 0;
      }
    }
    const what = r.incidents.map((i) => CRIME_LABEL[i.crime]).filter((v, i, a) => a.indexOf(v) === i).join(', ');
    const who = r.source === 'police' ? 'Police saw' : r.source === 'cctv' ? 'CCTV caught' : r.described ? 'A witness reported' : 'Someone heard';
    if (stale) this.notify(`${who}: ${what}. The description doesn't match you any more.`);
    else if (this.wanted.stars > before || r.source !== 'police') this.notify(described ? `${who}: ${what}` : `${who} ${what}. Nobody saw who.`);
  }

  // ----------------------------------------------------------------- step

  /**
   * Debug timing hook (the F3 screen): when set, each part of `step` reports how long it took.
   * The caller supplies the clock, so the simulation stays free of DOM/browser APIs; null (the
   * default) costs one property read per section.
   */
  profiler: SimProfiler | null = null;
  private lapT = 0;
  /** Charge the time since the last lap to `section`. */
  private lap(section: SimSection): void {
    const pr = this.profiler;
    if (!pr) return;
    const n = pr.now();
    pr.add(section, n - this.lapT);
    this.lapT = n;
  }

  step(input: InputFrame, dt: number): void {
    if (this.profiler) this.lapT = this.profiler.now();
    this.time += dt;
    this.lastInput = input;
    this.tankAim = null; // (set again below while you're at a tank's wheel)
    const ctx = this.aiContext();

    if (this.death) {
      this.death.timer -= dt;
      if (this.death.timer <= 0) this.respawn();
    } else {
      this.stepPlayer(input, dt);
    }
    this.throws.step(input, dt);
    this.lap('player');

    this.hornEdge = input.horn && !this.hornWas;
    this.hornWas = input.horn;
    this.stepSiren(input, dt);
    this.stepAi(ctx, dt);
    for (const q of this.peds) if (q.alive) this.keepOffPoles(q, 0.35);
    this.stepRoadRage(dt);
    this.collectHonks(input);
    this.reactToHorns();
    this.stepJack(dt);
    if (this.bailing.size) this.stepBailing();
    this.lap('other');
    this.stepVehicles(dt);
    this.stepImpacts(dt);
    this.stepCrashInjuries();
    this.stepContacts(dt);
    // Bodywork that came off in crashes lies in the road; cars knock it about (parts.ts).
    for (const v of this.vehicles) this.debris.collect(v);
    this.debris.step(dt, this.vehicles, this.city, this.px, this.pz);
    this.debrisStrikes();
    this.stepFire(dt);
    this.lap('vehicles');
    this.stepPerception(dt);
    // Before the "person with a gun" check: near a murder scene a gun makes you the murder suspect.
    this.stepBodies(dt);
    this.stepTrespass(dt);
    this.stepInvestigation(dt);
    this.stepBrandishing(input, dt);
    this.lap('detection');
    this.stepFighters(dt);
    this.stepNpcJustice(dt);
    this.stepDodging(dt);
    this.stepAmbientEvents(dt);
    this.lap('other');
    this.stepRecognition(dt);
    this.stepFugitive(dt);
    this.lap('detection');
    this.stepLocker(input);
    this.stepTalk(input, dt);
    this.stepArmy(dt);
    this.stepLadders(input, dt);
    this.stepGangs(dt);
    this.stepCrashedDrivers();
    this.stepServices(input, dt);
    this.stepMachines(input, dt);
    this.stepCustomers(dt);
    this.stepTrafficLaw(input, dt);
    this.stepLife(input, dt);
    const wasWeather = this.weather.kind;
    stepWeather(this.weather, dt, this.weatherRng);
    if (this.weather.kind !== wasWeather) this.pushNews(weatherHeadline(this.weather.kind, this.newsRng), false);
    this.ambientNewsT -= dt;
    if (this.ambientNewsT <= 0) {
      this.ambientNewsT = this.newsRng.range(150, 320);
      this.pushNews(ambientHeadline(this.newsRng), false);
    }
    this.city.grip = roadGrip(this.weather);
    this.city.wetness = this.weather.wetness;
    this.stepFuel(input, dt);
    this.stepParking(dt);
    this.stepGarage(dt);
    this.stepJobs(input, dt);
    if (input.action?.type === 'service' && input.action.id.startsWith('act:')) this.activityAction(input.action.id.slice(4));
    this.contracts.step(dt);
    this.chop.step(input, dt);
    this.fence.step();
    this.club.step(input, dt);
    this.streetEvents.step(input, dt);
    this.races.step(input, dt);
    this.services.step(dt);
    this.heists.step(input, dt);
    this.stepWaypoint();
    this.stepLocations(input, dt);
    this.stepFishing(input, dt);
    this.pickpocket.step(input, dt);
    this.lap('other');
    this.stepPopulation(dt);
    this.lap('spawning');
    this.stepEffects(dt);
    this.checkDeath(dt);
    this.lap('other');
  }

  private stepPlayer(input: InputFrame, dt: number): void {
    const p = this.player;
    const cur = this.vehicleById(this.mode.vehicleId);
    const candidates: EnterCandidate[] = [];
    this.enterHint = null;
    this.handsUp = false;
    if (this.mode.mode === 'onFoot') {
      let best = ENTER_RADIUS * ENTER_RADIUS;
      for (const v of this.vehicles) {
        const d = dist2(v.x, v.z, p.x, p.z);
        if (d > 36) continue;
        // (The cable car you board with F, gun away; with a gun out, F takes it.)
        if ((this.cableCars.has(v.id) && !(this.gunDrawn() && v.driver === 'npc')) || this.sinkingCars.has(v.id)) continue;
        candidates.push({ id: v.id, x: v.x, z: v.z, speed: speed(v), occupied: this.occupied(v), alive: v.alive });
        if (v.alive && d < best) {
          best = d;
          this.enterHint = v;
        }
      }
    }
    // Public transport: board a stopped bus or cable car with your gun away; F again to get off.
    let interact = input.interact && !this.inShopMenu();
    if (this.mode.mode === 'onFoot' && !this.death) {
      if (this.riding) {
        const rv = this.vehicleById(this.riding.vehicleId);
        if (!rv || !rv.alive || rv.driver === 'none') this.getOff(true);
        else if (interact && speed(rv) < 0.6) this.getOff(false);
        interact = false;
      } else if (interact && !this.gunDrawn()) {
        const t = this.transitNear();
        const st = this.metroNear();
        if (t) {
          this.board(t);
          interact = false;
        } else if (st && !this.metro) {
          this.takeMetro(st);
          interact = false;
        }
      }
      if (this.metro) interact = false;
    }
    if (this.riding) candidates.length = 0;
    // (Out on the water you can always get off: you go over the side and swim. See 'exited' below.)
    const events = stepMode(this.mode, dt, interact, p.x, p.z, candidates, cur ? forwardSpeed(cur) : 0, cur ? cur.alive : false);
    for (const e of events) {
      if (e.type === 'startEnter') {
        const v = this.vehicleById(e.vehicleId)!;
        if (e.jacking) this.startJack(v);
        else if (v.deadDriver) this.pullOutBody(v);
        else if (this.parked.has(v.id) && !this.keyed.has(v.id)) this.breakIn(v);
      } else if (e.type === 'entered') {
        const v = this.vehicleById(e.vehicleId)!;
        // The pull is done: the driver (and any passenger) is out on the road.
        if (e.jacking && this.occupied(v)) this.ejectDriver(v, this.jack?.vehicleId === v.id ? this.jack.reaction : 'comply');
        this.jack = null;
        // A police car or boat its crew left standing: nobody in it, so it's taken like any empty car.
        if (v.driver === 'police') this.abandonPoliceVehicle(v);
        if (!e.jacking) this.ownerWatches(v);
        // A moored boat belongs to someone: casting it off is theft, if anyone sees it (only reported
        // through the usual witnesses / CCTV / police; once per boat).
        if (!e.jacking && isBoat(v) && this.moored.has(v.id) && !isPoliceVehicle(v) && !this.boatsTaken.has(v.id)) {
          this.boatsTaken.add(v.id);
          this.crime('carTheft', v.x, v.z, { vehicleId: v.id });
        }
        // Police know their own cars: a stolen one is on every patrol's list at once.
        if (isPoliceVehicle(v) && v.driver !== 'player' && !this.hotVehicles.has(v.id)) {
          this.hotVehicles.add(v.id);
          if (!e.jacking) this.crime('carTheft', v.x, v.z, { vehicleId: v.id });
        }
        if (v.spec.kind === 'tank' && v.driver !== 'player') {
          this.wanted.setMinimum(4);
          this.liveFix = true;
          this.anonymous = false;
          this.knownX = this.px;
          this.knownZ = this.pz;
          this.notify('You stole a tank. The whole city is coming.');
        }
        v.driver = 'player';
        v.siren = false;
        p.swimming = false;
        this.lastVehicleId = v.id;
        if (this.parked.has(v.id) && !this.keyed.has(v.id)) this.hotwire = { vehicleId: v.id, t: 0, need: hotwireTime(v.spec) };
        this.parked.delete(v.id);
        this.bus.emit('vehicleEntered', { vehicleId: v.id, jacked: e.jacking });
      } else if (e.type === 'exited' && this.vehicleById(e.vehicleId) && isBoat(this.vehicleById(e.vehicleId)!)) {
        const v = this.vehicleById(e.vehicleId)!;
        this.hotwire = null;
        if (v.driver === 'player') v.driver = 'none';
        // Over the side at speed: you hit the water hard (like bailing out of a car, a little softer).
        const sp = speed(v);
        const land = sp > BAIL_SPEED ? null : this.landingFor(v);
        if (sp > BAIL_SPEED && v.alive) {
          this.hurtPlayer(bailHurt(sp) * BOAT_BAIL_HURT, { cause: 'crash' });
          this.notify('You bailed out');
        }
        if (land) {
          p.x = land.x;
          p.z = land.z;
          p.y = this.city.groundHeight(p.x, p.z);
          p.heading = -Math.PI / 2;
          p.swimming = false;
        } else {
          // Lost the boat out on the water: you're in the water where it was, swimming.
          const f = right(v.heading);
          p.x = v.x - f.x * (v.spec.width / 2 + 0.6);
          p.z = v.z - f.z * (v.spec.width / 2 + 0.6);
          if (swimSurfaceAt(this.city, p.x, p.z, -99) === null) {
            p.x = v.x;
            p.z = v.z;
          }
          p.y = (swimSurfaceAt(this.city, p.x, p.z, -99) ?? WATER_Y) - SWIM_DEPTH;
          p.heading = v.heading;
          startSwimming(p);
        }
        p.vx = p.vz = 0;
        this.bus.emit('vehicleExited', { vehicleId: v.id });
      } else if (e.type === 'exited' && this.sinkingCars.has(e.vehicleId) && this.vehicleById(e.vehicleId)) {
        // Out of a car in the water: you swim.
        const v = this.vehicleById(e.vehicleId)!;
        this.hotwire = null;
        if (v.driver === 'player') v.driver = 'none';
        this.swimFrom(v);
        this.bus.emit('vehicleExited', { vehicleId: v.id });
      } else if (e.type === 'exited') {
        const v = this.vehicleById(e.vehicleId);
        this.hotwire = null;
        if (v) {
          // The car rolls on driverless.
          if (v.driver === 'player') v.driver = 'none';
          const spot = this.exitSpot(v);
          p.x = spot.x;
          p.z = spot.z;
          p.y = Math.max(v.y, this.city.surfaceAt(p.x, p.z, v.y));
          p.heading = v.heading;
          p.swimming = false;
          const sp = speed(v);
          if (sp > BAIL_SPEED && v.alive) {
            // Bailing out: you hit the road and tumble along with the car's speed.
            this.hurtPlayer(bailHurt(sp), { cause: 'crash' });
            knockDown(p, v.vx * 0.6, v.vz * 0.6, 2, bailDownTime(sp));
            this.notify('You bailed out');
          } else {
            p.vx = v.vx * 0.3;
            p.vz = v.vz * 0.3;
          }
          this.bus.emit('vehicleExited', { vehicleId: v.id });
        }
      }
    }

    const v = this.vehicleById(this.mode.vehicleId);
    // Getting in a car, onto the bus or the metro, or climbing: hands busy, the reload stops.
    if (p.reload && (this.mode.mode !== 'onFoot' || this.metro || this.climbing || this.riding)) cancelReload(p, this.onGun);
    // ...and a vault under way is over. Left on you it was only stepped again on foot, wherever that was:
    // F mid-vault, drive across town, get out and you were carried back along the old vault (where you got in).
    if (p.vault && (this.mode.mode !== 'onFoot' || this.metro || this.climbing || this.riding)) p.vault = undefined;
    switch (this.mode.mode) {
      case 'onFoot': {
        if (this.metro) {
          this.stepMetro(dt);
          break;
        }
        if (this.climbing) {
          this.stepClimb(dt);
          regen(p, dt);
          break;
        }
        if (this.riding) {
          // Sitting on the bus: you go where it goes.
          const rv = this.vehicleById(this.riding.vehicleId);
          if (rv) {
            const f = forward(rv.heading);
            p.x = rv.x - f.x * 1.2;
            p.z = rv.z - f.z * 1.2;
            p.y = rv.y + 0.5;
            p.vx = rv.vx;
            p.vz = rv.vz;
            p.heading = rv.heading;
          }
          regen(p, dt);
          break;
        }
        if (!this.inShopMenu()) {
          if (input.digit >= 0) {
            // A key with an item on it uses one (eat, drink, heal, put on armour); a gun key draws / holsters.
            const it = input.digit < SLOT_COUNT && p.slots[input.digit] < 0 ? p.keyItems[input.digit] : null;
            if (it) this.useFromPack(it);
            else if (input.digit < SLOT_COUNT) selectSlot(p, input.digit);
            else selectWeapon(p, 0); // 0: holster
          }
          if (input.cycleWeapon) this.throws.cycle(false);
        }
        const wasSwimming = p.swimming;
        // Vehicles where they are now (spawned / moved since the last contacts pass included).
        const pv = this.playerVehicle;
        this.vehicleGrid.build(this.vehicles, (q) => q === pv);
        // Hands up (hold H on foot, no gun out): you stand still and do nothing else.
        this.handsUp = input.horn && !p.swimming && !this.gunDrawn() && !this.death && !this.inShopMenu();
        const footInput = this.handsUp ? { ...input, moveX: 0, moveZ: 0, jump: false, sprint: false, fire: false, firePressed: false, aim: false } : input;
        if (this.handsUp && this.wanted.stars > 0 && !this.surrenderNoted) {
          this.surrenderNoted = true;
          this.notify('Hands up: the police will come and cuff you');
        }
        if (!this.handsUp) this.surrenderNoted = false;
        input = footInput;
        stepPlayerOnFoot(p, input, dt, this.city, this.footWorld);
        this.pushCar(input, dt);
        this.findRoofCar();
        // A hard landing (a drop off a roof, thrown off a bridge or blasted into the air) hurts.
        if (p.fallHurt) {
          const f = p.fallHurt;
          p.fallHurt = 0;
          if (!this.death) this.hurtPlayer(f, { cause: 'fall' });
        }
        if (p.swimming && !wasSwimming) this.notify('In the water: swim to a quay, bank or the beach, E to climb out');
        if (p.swimming) this.keepOffPoles(p, PLAYER_RADIUS);
        const shots = updateWeapon(p, this.crosshairAim(this.throws.weaponInput(input)), () => this.rng.next(), dt, this.onGun);
        if (shots.length) this.resolvePlayerAttack(shots);
        this.updateIntimidation(input);
        break;
      }
      case 'entering': {
        if (v) {
          const l = right(v.heading);
          const dx = v.x - l.x * (v.spec.width / 2 + 0.5);
          const dz = v.z - l.z * (v.spec.width / 2 + 0.5);
          p.x += (dx - p.x) * Math.min(1, dt * 8);
          p.z += (dz - p.z) * Math.min(1, dt * 8);
          p.heading = v.heading;
        }
        regen(p, dt);
        break;
      }
      case 'driving':
      case 'exiting': {
        this.tankGunCd = Math.max(0, this.tankGunCd - dt);
        if (v && v.spec.kind === 'tank' && this.mode.mode === 'driving' && input.firePressed && this.tankGunCd === 0) this.fireTankGun(v, input);
        this.updateTankAim(v, input);
        if (v) {
          p.x = v.x;
          p.z = v.z;
          p.y = v.y;
          p.heading = v.heading;
        }
        regen(p, dt);
        tickBuffs(p, dt);
        break;
      }
    }
  }

  /** The vehicle whose roof (or load bed, or bonnet) you're standing on (-1 none): you ride along on it. */
  roofCar = -1;
  private roofScanY = 0;
  private readonly roofScan = (b: FootBox): void => {
    if (b.kind !== 'vehicle' || Math.abs(b.y1 - this.roofScanY) > 0.3 || !overBox(b, this.player.x, this.player.z)) return;
    this.roofCar = b.id;
  };

  /** Standing on top of a vehicle? (Not while swimming, climbing a ladder, vaulting or knocked down.) */
  private findRoofCar(): void {
    this.roofCar = -1;
    const p = this.player;
    if (p.swimming || p.vault || this.climbing || this.metro || this.riding) return;
    if (p.y < this.city.groundHeight(p.x, p.z) + 0.6) return;
    this.roofScanY = p.y;
    this.vehicleGrid.forEachBox(p.x, p.z, 0.5, this.roofScan);
  }

  /**
   * You go where the car under your feet goes (and turn with it). A hard turn, hard braking or
   * acceleration, or a crash and you're off: thrown along with the car's speed, hurt by how fast.
   */
  private carryOnRoof(v: VehicleState, x0: number, z0: number, y0: number, h0: number, vx0: number, vz0: number, dt: number): void {
    const p = this.player;
    const dh = wrapAngle(v.heading - h0);
    const ox = p.x - x0;
    const oz = p.z - z0;
    const c = Math.cos(dh);
    const sn = Math.sin(dh);
    // (Positive heading turns left: rotating (x, z) by dh about +Y as Object3D.rotation.y does.)
    p.x = v.x + ox * c + oz * sn;
    p.z = v.z - ox * sn + oz * c;
    p.y += v.y - y0;
    p.heading += dh;
    const sp = speed(v);
    // How hard the car pushed you about this step (cornering, braking, a shunt): its change of velocity.
    const ax = (v.vx - vx0) / dt;
    const az = (v.vz - vz0) / dt;
    const g = Math.hypot(ax, az);
    if (g < ROOF_HOLD && !v.airborne) return;
    const lat = Math.abs(ax * Math.cos(v.heading) - az * Math.sin(v.heading));
    // Off you go.
    this.roofCar = -1;
    const hurt = bailHurt(sp) * ROOF_FALL_HURT;
    if (hurt > 0) this.hurtPlayer(hurt, { cause: 'fall' });
    // You carry on the way the car was going (it turned or stopped under you): off over the side or the front.
    knockDown(p, vx0 * 1.3, vz0 * 1.3, 2.6, Math.max(1, bailDownTime(sp)));
    this.notify(lat > g * 0.7 ? 'Thrown off the roof on the turn' : 'Thrown off the roof');
  }

  /** The car you're leaning on and pushing this step (-1 none): it rolls free, no handbrake. */
  pushing = -1;

  /**
   * Walking (not sprinting) into an empty car you can shift moves it: it rolls along at a walking
   * pace or less (the heavier, the slower; PUSH_SPEED for a 1.5 t car), in the direction you're
   * walking, as far as its wheels let it (pushed from the side it barely goes).
   */
  private pushCar(input: InputFrame, dt: number): void {
    this.pushing = -1;
    const p = this.player;
    if (p.swimming || p.sprinting || this.handsUp || (p.down ?? 0) > 0 || this.death) return;
    const mx = input.moveX;
    const mz = input.moveZ;
    if (mx * mx + mz * mz < 0.25) return;
    // Where you're trying to walk (the camera's frame, as the on-foot controller does).
    const f = forward(input.cameraYaw);
    const r = right(input.cameraYaw);
    let dx = f.x * mz + r.x * mx;
    let dz = f.z * mz + r.z * mx;
    const l = Math.hypot(dx, dz);
    dx /= l;
    dz /= l;
    for (const v of this.vehicles) {
      if (!v.alive || v.driver !== 'none' || v.spec.mass > PUSH_MAX_MASS || isBoat(v) || v.overturned || this.cableCars.has(v.id) || this.sinkingCars.has(v.id)) continue;
      if (Math.abs(v.y - p.y) > 1 || Math.abs(v.x - p.x) > 8 || Math.abs(v.z - p.z) > 8) continue;
      if (distToBody(v, p.x, p.z) > PLAYER_RADIUS + 0.2) continue;
      // Into it, not along or away from it.
      if ((v.x - p.x) * dx + (v.z - p.z) * dz <= 0) continue;
      const cap = PUSH_SPEED * Math.min(1.3, 1500 / v.spec.mass);
      const along = v.vx * dx + v.vz * dz;
      if (along < cap) {
        // (Once it's moving it keeps rolling: vehicle.ts parks anything creeping under 0.25 m/s.)
        const add = Math.min(cap - along, Math.max(0.3 - along, PUSH_ACCEL * dt));
        v.vx += dx * add;
        v.vz += dz * add;
      }
      this.pushing = v.id;
      return;
    }
  }

  /** Magazine / reload events from the player's gun (magazine.ts) onto the bus, for the HUD, audio and a reload pose. */
  private readonly onGun = (e: GunEvent, weapon: WeaponId, time: number): void => {
    if (e === 'reloadStart') this.bus.emit('reloadStart', { weapon, time });
    else if (e === 'shellIn') this.bus.emit('reloadShell', { weapon });
    else if (e === 'reloadEnd' || e === 'reloadCancel') this.bus.emit('reloadEnd', { weapon, complete: e === 'reloadEnd' });
    else this.bus.emit('dryFire', { weapon });
  };

  /** Driver input for the player's vehicle. */
  private playerDriveInput(input: InputFrame): VehicleInput {
    if (this.mode.mode === 'exiting' || this.hotwire) return { throttle: 0, steer: 0, handbrake: true, boost: false };
    // No nitro: these are real cars.
    return { throttle: input.moveZ, steer: input.moveX, handbrake: input.handbrake, boost: false };
  }

  /** Drag a dead driver out onto the road (the keys are still in it). */
  private pullOutBody(v: VehicleState): void {
    const l = right(v.heading);
    const body = this.spawnPed(v.x + l.x * (v.spec.width / 2 + 0.9), v.z + l.z * (v.spec.width / 2 + 0.9), v.deadDriver === 'cop' ? 'cop' : 'civ');
    if (v.deadDriver !== 'cop') body.face = driverFace(v.id); // the one who sat there (core/personTraits.ts)
    body.alive = false;
    body.health = 0;
    body.mode = 'dead';
    body.deadTime = 1;
    v.deadDriver = undefined;
    this.keyed.add(v.id);
    // The body on the road is the one that was in the seat: still on file until somebody finds it.
    const rec = this.bodies.get(seatBodyKey(v.id));
    if (rec) {
      this.bodies.set(body.id, { crime: rec.crime, found: rec.found, callT: -1, finder: -1 });
      if (!this.deadPassengers.has(v.id)) this.bodies.delete(seatBodyKey(v.id)); // nobody else in there
    }
  }

  private ejectDriver(v: VehicleState, reaction: JackReaction = 'comply'): void {
    const wasPolice = v.driver === 'police';
    const hadPassenger = !wasPolice && this.hasPassenger(v);
    this.traffic.delete(v.id);
    const unit = this.police.get(v.id);
    this.police.delete(v.id);
    const l = right(v.heading);
    const ex = v.x + l.x * (v.spec.width / 2 + 1.2);
    const ez = v.z + l.z * (v.spec.width / 2 + 1.2);
    const ped = this.spawnPed(ex, ez, wasPolice ? 'cop' : 'civ');
    v.driver = 'none';
    v.siren = false;
    this.keyed.add(v.id); // the engine was running
    this.stats.carsJacked++;
    this.bus.emit('driverEjected', { vehicleId: v.id, x: ex, z: ez });
    if (wasPolice) {
      if (unit && !unit.crewOut) this.spawnPed(ex + l.x, ez + l.z, 'cop');
      this.hotVehicles.add(v.id);
      this.crime('assaultPolice', v.x, v.z, { vehicleId: v.id });
    } else {
      ped.face = driverFace(v.id); // the driver who spoke from the seat: same face, voice and name
      ped.heading = Math.atan2(this.px - ex, this.pz - ez);
      this.crime('carjack', v.x, v.z, { victims: [ped.id], vehicleId: v.id });
      // A driver who fought for the wheel comes straight back at you.
      if (reaction === 'resist') this.startFight(ped, -1);
      if (hadPassenger) {
        const q = this.spawnPed(v.x - l.x * (v.spec.width / 2 + 1.2), v.z - l.z * (v.spec.width / 2 + 1.2), 'civ');
        scare(q, this.px, this.pz, 1, 14);
        this.sendToCover(q, this.px, this.pz);
        this.talk.react(q, 'carjackPassenger', PRIO.you, 0.3);
      }
    }
    this.deadPassengers.delete(v.id);
    this.passengerHealth.delete(v.id);
  }

  // ------------------------------------------------------------ people in cars

  /** The carjacking under way: the car is held while you pull, unless the driver floors it. */
  private jack: { vehicleId: number; reaction: JackReaction; t: number } | null = null;
  private hornWas = false;
  private hornEdge = false;
  private passengerHealth = new Map<number, number>();
  /** Wounded civilian drivers getting out (vehicle id -> sim time they're out). */
  private bailing = new Map<number, number>();
  private deadPassengers = new Set<number>();
  /** Road rage per traffic car: how wound up the driver is, and what they're doing about it. */
  readonly rage = new Map<number, { rage: number; mode: 'calm' | 'shout' | 'chase'; t: number; stuck: number }>();

  /** Is there someone in the front passenger seat? (Matches who the renderer draws.) */
  hasPassenger(v: VehicleState): boolean {
    if (this.deadPassengers.has(v.id)) return false;
    if (v.driver === 'police') {
      const u = this.police.get(v.id);
      return !!u && !u.crewOut;
    }
    return v.driver === 'npc' && v.id % 3 === 0 && v.spec.body !== 'bike' && v.spec.body !== 'cablecar';
  }

  /** Police crew sitting in this car (a unit whose crew is out on foot has nobody aboard). */
  crewAboard(v: VehicleState): boolean {
    return v.driver === 'police' && !(this.police.get(v.id)?.crewOut ?? false);
  }

  /** Somebody (an NPC driver or a police crew) is really sitting in it. */
  occupied(v: VehicleState): boolean {
    return v.driver === 'npc' || this.crewAboard(v);
  }

  /**
   * The crew is gone from a police car (dead, strayed, or you're getting in): it's an empty car
   * now, engine running, keys in it. Officers still out on foot carry on on foot.
   */
  private abandonPoliceVehicle(v: VehicleState): void {
    this.police.delete(v.id);
    for (const [pid, car] of [...this.copCar]) if (car === v.id) this.copCar.delete(pid);
    if (v.id === this.patrolBoat) this.patrolBoat = -1;
    if (v.driver === 'police') v.driver = 'none';
    v.siren = false;
    this.keyed.add(v.id);
  }

  /** Vehicle id -> the person who just got out of it (crash, road rage, wounded, thrown off). */
  private owners = new Map<number, number>();

  /**
   * You got into a car whose driver only just stepped out. If they're still about and see you
   * take it, that's theft with the usual witness rules (they phone it in, and the car is hot).
   */
  private ownerWatches(v: VehicleState): void {
    const id = this.owners.get(v.id);
    if (id === undefined) return;
    this.owners.delete(v.id);
    const o = this.peds.find((p) => p.id === id);
    if (!o || !o.alive || o.role !== 'civ' || o.gang !== undefined || dist(o.x, o.z, v.x, v.z) > OWNER_SEES) return;
    if (!this.clearShot(o.x, o.y + 1.6, o.z, this.px, this.player.y + 1.2, this.pz)) return;
    o.mode = 'watch';
    o.threatX = this.px;
    o.threatZ = this.pz;
    this.sayKey('carStolenShout', o, ['Hey! That\'s my car!', 'Stop! Thief!', 'Get out of my car!'], { t: 2.5 });
    this.crime('carTheft', v.x, v.z, { victims: [o.id], vehicleId: v.id });
  }

  /** A driver's temper (0 calm .. 1 hothead). */
  temperOf(vehicleId: number): number {
    return driverTemper(vehicleId, this.city.seed);
  }

  /** You yank the door open: the driver reacts in character. */
  private startJack(v: VehicleState): void {
    if (this.crewAboard(v)) {
      // Officers fight for the car: it's a struggle either way.
      this.jack = { vehicleId: v.id, reaction: 'resist', t: 0 };
      this.mode.timer += RESIST_EXTRA * 0.5;
      return;
    }
    const canDrive = !this.cableCars.has(v.id) && v.spec.kind !== 'bus' && v.health > v.spec.maxHealth * 0.2;
    const reaction = jackReaction(this.temperOf(v.id), this.gunDrawn(), canDrive, this.rng.next());
    this.jack = { vehicleId: v.id, reaction, t: 0 };
    if (reaction === 'resist') this.mode.timer += RESIST_EXTRA;
    const lines = reaction === 'comply' && !this.gunDrawn() ? ["Hey! What are you doing?!", 'Alright, alright! Take it!'] : JACK_LINES[reaction];
    this.sayKey(reaction === 'comply' ? 'carjackComply' : reaction === 'resist' ? 'carjackResist' : 'carjackFlee', v.id, lines, { t: 2.5 });
  }

  private stepJack(dt: number): void {
    const j = this.jack;
    if (!j) return;
    const v = this.vehicleById(j.vehicleId);
    if (this.mode.mode !== 'entering' || this.mode.vehicleId !== j.vehicleId || !v || !v.alive) {
      this.jack = null;
      return;
    }
    j.t += dt;
    if (j.reaction === 'floor' && j.t >= FLOOR_ESCAPE) {
      // They stamp on the gas: the door's torn out of your hand and you're thrown clear.
      this.mode = initialModeState();
      this.jack = null;
      const f = forward(v.heading);
      const r = right(v.heading);
      this.player.vx += -r.x * 3 - f.x * 1.5;
      this.player.vz += -r.z * 3 - f.z * 1.5;
      this.hurtPlayer(3, { x: v.x, z: v.z, cause: 'car' });
      const b = this.traffic.get(v.id);
      if (b) b.panic = 10;
      this.annoy(v.id, 'bump', 2);
      this.notify('The driver floored it');
    }
  }

  /** Something you did wound a driver up. */
  private annoy(vehicleId: number, event: 'bump' | 'honk' | 'block' | 'cutoff', amount = 1): void {
    const v = this.vehicleById(vehicleId);
    if (!v || v.driver !== 'npc' || !this.traffic.has(vehicleId) || this.cableCars.has(vehicleId)) return;
    const st = this.rage.get(vehicleId) ?? { rage: 0, mode: 'calm' as const, t: 0, stuck: 0 };
    st.rage += rageFor(event, this.temperOf(vehicleId), amount);
    this.rage.set(vehicleId, st);
  }

  /**
   * Road rage. Annoyances (bumping them, sitting in their way, leaning on the horn at
   * them) build up; when a driver snaps they shout and honk, or, if they're a hothead,
   * come after you, try to ram you and get out to fight once you stop.
   */
  private stepRoadRage(dt: number): void {
    const pv = this.playerVehicle;
    // Annoyances.
    if (pv && pv.driver === 'player' && !isBoat(pv)) {
      const pf = forward(pv.heading);
      for (const [id, b] of this.traffic) {
        const v = this.vehicleById(id);
        if (!v || !v.alive || v.driver !== 'npc') continue;
        const ax = pv.x - v.x;
        const az = pv.z - v.z;
        const d = Math.hypot(ax, az);
        if (d > 30) continue;
        const f = forward(v.heading);
        const ahead = ax * f.x + az * f.z;
        const lat = Math.abs(ax * f.z - az * f.x);
        // Sitting in their way while they wait behind you.
        if (ahead > 2 && ahead < 11 && lat < 2.4 && speed(pv) < 1 && speed(v) < 1 && b.brakingFor === 'obstacle') this.annoy(id, 'block', dt);
        // Honking at the car in front of you.
        if (this.hornEdge) {
          const bx = -ax;
          const bz = -az;
          const inFront = bx * pf.x + bz * pf.z;
          const side = Math.abs(bx * pf.z - bz * pf.x);
          if (inFront > 0 && inFront < 25 && side < 3.5) this.annoy(id, 'honk');
        }
      }
    }
    for (const [id, st] of this.rage) {
      const v = this.vehicleById(id);
      const b = this.traffic.get(id);
      if (!v || !v.alive || v.driver !== 'npc' || !b) {
        this.rage.delete(id);
        continue;
      }
      // Just been in a real crash: they pull up first (and a hothead has it out with you on foot).
      if (this.crashedDrivers.has(id)) continue;
      const temper = this.temperOf(id);
      const tx = pv ? pv.x : this.px;
      const tz = pv ? pv.z : this.pz;
      const d = dist(v.x, v.z, tx, tz);
      if (st.mode === 'calm') {
        st.rage = Math.max(0, st.rage - RAGE_DECAY * dt);
        if (st.rage >= RAGE_SNAP) {
          st.mode = rageAction(temper);
          st.t = st.mode === 'chase' ? RAGE_CHASE_TIME : 6;
          st.stuck = 0;
          b.honk = 2.5;
          if (d < 45) this.sayKey('roadRageShout', id, RAGE_LINES, { t: 3 });
        } else if (st.rage === 0 && d > 40) this.rage.delete(id);
        continue;
      }
      st.t -= dt;
      if (st.mode === 'shout') {
        if (Math.floor(st.t * 2) % 3 === 0) b.honk = Math.max(b.honk, 0.4);
        if (st.t <= 0) {
          st.mode = 'calm';
          st.rage = 0.3;
        }
        continue;
      }
      // Chasing you down.
      const onFootNear = this.mode.mode === 'onFoot' && d < 25;
      const stoppedNear = !!pv && speed(pv) < 1.5 && d < 14;
      if ((onFootNear || stoppedNear) && speed(v) < 6) {
        const out = rageGetsOut(temper, this.rng.next());
        if (out.out) {
          this.rage.delete(id);
          this.traffic.delete(id);
          v.driver = 'none';
          this.keyed.add(v.id);
          const l = right(v.heading);
          const p = this.spawnPed(v.x + l.x * (v.spec.width / 2 + 0.9), v.z + l.z * (v.spec.width / 2 + 0.9), 'civ');
          this.owners.set(v.id, p.id);
          p.face = driverFace(v.id);
          p.armed = out.armed;
          this.startFight(p, -1);
          this.sayKey('driverRage', p, [out.armed ? "You wanna play? Let's play!" : 'Get out of the car! GET OUT!'], { t: 3 });
          continue;
        }
      }
      st.stuck = speed(v) < 1 ? st.stuck + dt : 0;
      if (st.t <= 0 || d > 110 || st.stuck > 2.5) {
        // They give up and drive off: back onto the road network from wherever they are.
        st.mode = 'calm';
        st.rage = 0.2;
        const from = this.city.traffic.nearest(v.x, v.z);
        const f = forward(v.heading);
        let best = this.city.traffic.neighbours(from)[0] ?? from;
        let bd = -Infinity;
        for (const n of this.city.traffic.neighbours(from)) {
          const m = this.city.traffic.nodes[n];
          const s2 = (m.x - v.x) * f.x + (m.z - v.z) * f.z;
          if (s2 > bd) {
            bd = s2;
            best = n;
          }
        }
        b.from = from;
        b.prev = -1;
        b.to = best;
        b.next = -1;
        continue;
      }
      const inp = rammingInput(v, tx, tz, pv ? pv.vx : 0, pv ? pv.vz : 0);
      // Slow down to shove rather than smash when right behind you.
      const throttle = d < 8 && pv && speed(v) > speed(pv) + 6 ? 0.2 : inp.throttle;
      b.honk = Math.max(b.honk, 0.2);
      this.inputs.set(id, { throttle, steer: inp.steer, handbrake: false, boost: false });
    }
  }

  /** Who is sounding a horn this step: the player while H is held in a vehicle, traffic when its honk timer is (re)set. */
  /** Seconds H has been held this press in the driver's seat, and whether this press already switched the siren. */
  private hornHeld = 0;
  private sirenSwitched = false;
  private sirenReportAt = -99;

  /**
   * Your siren: hold H (SIREN_HOLD) in a police car, the ambulance or the fire engine to switch it on
   * or off; traffic pulls over for it as for any siren. Not a crime in itself, but on a stolen car
   * the police already know about it tells every unit in earshot where you are (and, with nobody
   * after you, gets it reported again).
   */
  private stepSiren(input: InputFrame, dt: number): void {
    const pv = this.playerVehicle;
    if (!pv || !pv.alive || this.mode.mode !== 'driving' || !input.horn) {
      this.hornHeld = 0;
      this.sirenSwitched = false;
    } else {
      this.hornHeld += dt;
      if (!this.sirenSwitched && this.hornHeld >= SIREN_HOLD && hasSiren(pv)) {
        this.sirenSwitched = true;
        pv.siren = !pv.siren;
        this.notify(pv.siren ? 'Siren on (hold H to switch it off)' : 'Siren off');
      }
    }
    if (!pv || !pv.siren || !this.hotVehicles.has(pv.id) || this.time - this.sirenReportAt < 1) return;
    this.sirenReportAt = this.time;
    if (this.wanted.stars > 0) {
      for (const [id] of this.police) {
        const u = this.vehicleById(id);
        if (u && dist(u.x, u.z, pv.x, pv.z) < SIREN_HEARD) {
          this.knownX = pv.x;
          this.knownZ = pv.z;
          break;
        }
      }
    } else if (this.time - this.sirenCrimeAt > 30) {
      this.sirenCrimeAt = this.time;
      this.crime('carTheft', pv.x, pv.z, { vehicleId: pv.id });
    }
  }
  private sirenCrimeAt = -99;

  private collectHonks(input: InputFrame): void {
    this.honks.length = 0;
    const pv = this.playerVehicle;
    // (Holding H on to switch a siren isn't a long honk.)
    if (input.horn && pv && pv.alive && this.mode.mode === 'driving' && !(hasSiren(pv) && this.hornHeld >= SIREN_HOLD)) this.honks.push({ x: pv.x, z: pv.z, vehicleId: pv.id });
    for (const [id, b] of this.traffic) {
      const was = this.honkPrev.get(id) ?? 0;
      if (b.honk > was + 1e-6) {
        const v = this.vehicleById(id);
        if (v && v.alive) this.honks.push({ x: v.x, z: v.z, vehicleId: id });
      }
      if (b.honk > 0) this.honkPrev.set(id, b.honk);
      else this.honkPrev.delete(id);
    }
    if (this.honkPrev.size > this.traffic.size) for (const id of this.honkPrev.keys()) if (!this.traffic.has(id)) this.honkPrev.delete(id);
  }

  /** A round through the glass hits the passenger. */
  private hitPassenger(v: VehicleState, amount: number, part: 'head' | 'torso' = 'torso', lethalHead = false): void {
    const cop = v.driver === 'police';
    const before = this.passengerHealth.get(v.id) ?? 100;
    if (lethalHead && part === 'head' && !cop && !this.contracts.isTargetSeat(v.id)) amount = Math.max(amount, before); // see hitPed
    const hp = before - amount;
    this.passengerHealth.set(v.id, hp);
    this.lastPlayerHit.set(v.id, this.time);
    this.occupantHitEvent(v, 1, amount, part, hp);
    if (hp > 0) {
      if (this.freshHit(seatBodyKey(v.id))) this.crime(cop ? 'assaultPolice' : 'assault', v.x, v.z);
      const u = this.police.get(v.id);
      if (u && !u.crewOut && speed(v) < 12) this.dismountCrew(u, v);
      const b = this.traffic.get(v.id);
      if (b) b.panic = 12;
      return;
    }
    this.deadPassengers.add(v.id);
    this.youKilled(passengerKillKey(v.id));
    this.crime(cop ? 'policeKilled' : 'pedKilled', v.x, v.z, { seatVehicle: v.id });
    const b = this.traffic.get(v.id);
    if (b) b.panic = 15;
  }

  /** A round breaks a window: the glass shows it. */
  private shatter(v: VehicleState, fromX: number, fromZ: number, hx: number, hy: number, hz: number): void {
    const side = sideFacing(v, fromX, fromZ);
    v.glass |= GLASS_BIT[side];
    const f = forward(v.heading);
    const r = right(v.heading);
    const lf = (hx - v.x) * f.x + (hz - v.z) * f.z;
    const lr = (hx - v.x) * r.x + (hz - v.z) * r.z;
    v.holes.push({ x: -lr, y: hy - v.y, z: lf, side, glass: true });
    if (v.holes.length > MAX_HOLES) v.holes.shift();
    const b = this.traffic.get(v.id);
    if (b && v.driver === 'npc') b.panic = Math.max(b.panic, 10);
  }

  private resolvePlayerAttack(shots: ShotRequest[]): void {
    const w = shots[0].weapon;
    if (w.melee) {
      this.meleeSwing(w);
      // Knives are quiet; fists and bats only alarm people who see it.
      return;
    }
    this.lastShotAt = this.time;
    this.kickN = 0;
    this.soldiersHear(this.px, this.pz);
    this.brandishTimer = Math.max(this.brandishTimer, 8); // gunfire supersedes "person with a gun"
    // The round first, then the bang: the shot is judged on people where they stood when it was fired.
    // (Registering the gunfire first scared the person the crosshair was on, and 15% of the time they
    // ducked under a head shot within the same step.)
    for (const s of shots) this.hitscan(s);
    if (this.gunfireTimer <= 0) {
      this.gunfireTimer = 2;
      this.crime('gunfire');
    }
  }

  /**
   * A punch, a bat swing or a stab: the nearest person in front within reach that you can really
   * get at (no reaching through a wall or up to a roof). With nobody there, a vehicle in front: whoever
   * sits on that side through a broken window or a missing door (or on a motorbike) is hit; a bat
   * smashes the glass or dents the panel (your vandalism if it's someone else's car). A bat also
   * reaches a CCTV camera on the ceiling.
   */
  private meleeSwing(w: (typeof WEAPONS)[number]): void {
    const pl = this.player;
    const f = forward(pl.heading);
    const cy = pl.y + 1.2;
    const dmg = w.damage * this.damageMult();
    let target: PedState | null = null;
    let best = w.range;
    for (const p of this.peds) {
      if (!p.alive) continue;
      const dx = p.x - pl.x;
      const dz = p.z - pl.z;
      const d = Math.hypot(dx, dz);
      if (d >= best || (dx * f.x + dz * f.z) / (d || 1) <= 0.4) continue;
      // Someone on the floor above (or down in the water) is out of reach.
      if (Math.abs(p.y - pl.y) > 1.3) continue;
      if (!this.clearShot(pl.x, cy, pl.z, p.x, p.y + (p.down ? 0.3 : 1.2), p.z)) continue;
      best = d;
      target = p;
    }
    if (target) {
      this.hitPed(target, dmg, f.x * w.knockback, f.z * w.knockback);
      return;
    }
    const bat = w.id === 'bat';
    // A vehicle in front of you, at the height you swing.
    const sy = pl.y + (bat ? 1.15 : 1.25);
    let car: VehicleState | null = null;
    let tc = w.range;
    for (const v of this.vehicles) {
      if (v.driver === 'player' || dist2(v.x, v.z, pl.x, pl.z) > (v.spec.length / 2 + w.range + 1) ** 2) continue;
      const t = this.rayVsVehicle(v, pl.x, sy, pl.z, f.x, 0, f.z, tc);
      if (t >= 0 && t < tc) {
        tc = t;
        car = v;
      }
    }
    if (car && this.clearShot(pl.x, sy, pl.z, pl.x + f.x * tc * 0.9, sy, pl.z + f.z * tc * 0.9)) {
      this.meleeOnVehicle(car, w.id, dmg, pl.x + f.x * tc, sy, pl.z + f.z * tc);
      return;
    }
    if (!bat) return;
    for (const c of this.cameras) {
      if (!c.alive || dist(c.x, c.z, pl.x, pl.z) > w.range + 0.4 || Math.abs(c.y - (pl.y + 2.7)) > 1.2) continue;
      const dx = c.x - pl.x;
      const dz = c.z - pl.z;
      if ((dx * f.x + dz * f.z) / (Math.hypot(dx, dz) || 1) <= 0.3) continue;
      if (!this.clearShot(pl.x, pl.y + 1.6, pl.z, c.x, c.y, c.z)) continue;
      c.alive = false;
      this.cameraHits.add(c.id);
      this.sparks.push({ x: c.x, y: c.y, z: c.z, t: 0.4, big: true });
      this.notify('CCTV camera smashed');
      this.crime('vandalism', c.x, c.z);
      return;
    }
  }

  /** A melee blow lands on a vehicle at (x, y, z): see meleeSwing. */
  private meleeOnVehicle(v: VehicleState, weapon: WeaponId, dmg: number, x: number, y: number, z: number): void {
    this.carAlarm(v);
    const side = sideFacing(v, this.px, this.pz);
    const bike = v.spec.body === 'bike';
    // Driver on the left, a passenger on the right (drivers.ts frontSeats).
    const seat = side === 'left' ? 0 : side === 'right' ? 1 : -1;
    const glassBroken = (v.glass & GLASS_BIT[side]) !== 0;
    const doorGone = seat >= 0 && !bike && partState(v, seat === 0 ? 'doorFL' : 'doorFR') !== 'intact' && partState(v, seat === 0 ? 'doorFL' : 'doorFR') !== 'dented';
    const atSeat = seat >= 0 && (bike || ((glassBroken || doorGone) && y > v.y + glassLine(v.spec) - 0.3));
    if (atSeat && seat === 0 && this.occupied(v) && !v.deadDriver) {
      this.hitOccupant(v, dmg, 'torso');
      const b = this.traffic.get(v.id);
      if (b) b.panic = Math.max(b.panic, 8);
      return;
    }
    if (atSeat && seat === 1 && this.hasPassenger(v)) {
      this.hitPassenger(v, dmg, 'torso');
      return;
    }
    if (weapon !== 'bat' || bike || v.spec.body === 'tank') return;
    const yours = this.mode.vehicleId === v.id || this.lastVehicleId === v.id;
    const vandal = () => {
      if (!yours && this.freshHit(seatBodyKey(v.id))) this.crime(v.driver === 'police' ? 'assaultPolice' : 'vandalism', v.x, v.z);
    };
    const glassy = v.spec.body !== 'boat' && v.spec.body !== 'cablecar' && v.spec.body !== 'buggy';
    if (glassy && !glassBroken && y > v.y + glassLine(v.spec)) {
      // The window goes.
      this.shatter(v, this.px, this.pz, x, y, z);
      this.bus.emit('vehicleHit', { vehicleId: v.id, amount: 0, part: 'body', health: v.health, maxHealth: v.spec.maxHealth, x, y, z });
      vandal();
      return;
    }
    // A dent in the panel (parts.ts) and a little damage.
    const f = forward(v.heading);
    const rt = right(v.heading);
    const lf = (x - v.x) * f.x + (z - v.z) * f.z;
    const lr = (x - v.x) * rt.x + (z - v.z) * rt.z;
    const along = side === 'front' || side === 'rear' ? lr / (v.spec.width / 2) : lf / (v.spec.length / 2);
    partsBullet(v, side, Math.max(-1, Math.min(1, along)));
    v.damage[side] = Math.min(1, v.damage[side] + 0.02);
    crashDamage(v, 4);
    this.sparks.push({ x, y, z, t: 0.1, big: false });
    this.bus.emit('vehicleHit', { vehicleId: v.id, amount: 4, part: 'body', health: v.health, maxHealth: v.spec.maxHealth, x, y, z });
    if (v.driver === 'npc') this.annoy(v.id, 'bump', 2);
    vandal();
  }

  /** The shove each person has had from the shot being resolved (ped ids / m/s; reset per trigger pull). */
  private readonly kickIds: number[] = [];
  private readonly kickAmt: number[] = [];
  private kickN = 0;

  /** How hard this pellet may shove person `id` (m/s) so the whole shot stays within `cap`. */
  private shotKick(id: number, k: number, cap: number): number {
    let i = 0;
    while (i < this.kickN && this.kickIds[i] !== id) i++;
    if (i === this.kickN) {
      this.kickIds[i] = id;
      this.kickAmt[i] = 0;
      this.kickN++;
    }
    const give = Math.max(0, Math.min(k, cap - this.kickAmt[i]));
    this.kickAmt[i] += give;
    return give;
  }

  /** A round or a blast hits a body on the ground: an event for the renderer (it jolts the body); no damage, no shove. */
  private corpseHit(p: PedState, x: number, y: number, z: number, dx: number, dy: number, dz: number, part: 'head' | 'torso' | 'arm' | 'leg', kind: string): void {
    const l = Math.hypot(dx, dy, dz) || 1;
    this.bus.emit('corpseHit', { pedId: p.id, x, y, z, dx: dx / l, dy: dy / l, dz: dz / l, part, kind });
  }

  /**
   * How far a round along (o + d t) gets before the world stops it (buildings, the ground or water,
   * a standing hedge, a tree trunk or pole), up to `max`.
   */
  private worldReach(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number): number {
    let tMax = max;
    const ex = ox + dx * max;
    const ez = oz + dz * max;
    this.city.grid.forEachAlong(ox, oz, ex, ez, (b) => {
      if (!b.collide || b.kind === 'doorway') return;
      const t = rayVsBox3(ox, oy, oz, dx, dy, dz, b.box.minX, b.minY, b.box.minZ, b.box.maxX, b.maxY, b.box.maxZ, tMax);
      if (t >= 0 && t < tMax) tMax = t;
    });
    // Where does the shot hit the (hilly) ground? March along the ray.
    for (let t = 1; t < tMax; t += 1.5) {
      if (oy + dy * t < this.floorAt(ox + dx * t, oz + dz * t)) {
        tMax = Math.max(0.5, t - 0.75);
        break;
      }
    }
    // A thick hedge stops a round (foliage.ts); shrubs don't.
    tMax = this.foliage.stopsRound(ox, oy, oz, dx, dy, dz, tMax, this.groundAt);
    // So do tree trunks, lamp and signal poles, by their real radius (knockdown.ts).
    tMax = this.streetProps.rayBlock(ox, oy, oz, dx, dy, dz, tMax);
    // And what stands on the roofs (roofProps.ts).
    return this.roofProps.rayBlock(ox, oy, oz, dx, dy, dz, tMax, ROOF_RAY_ROUNDS);
  }

  private hitscan(s: ShotRequest): void {
    this.counters.shots++;
    const max = s.weapon.range;
    // World geometry.
    const tMax = this.worldReach(s.ox, s.oy, s.oz, s.dx, s.dy, s.dz, max);
    const h = Math.hypot(s.dx, s.dz) || 1e-6;
    const hx = s.dx / h;
    const hz = s.dz / h;
    type Hit = { t: number; apply: () => void };
    let hit: Hit | null = null;
    const consider = (t: number, apply: () => void) => {
      if (t >= 0 && t < tMax && (!hit || t < hit.t)) hit = { t, apply };
    };
    for (const p of this.peds) {
      if (!p.alive) continue;
      const t = this.rayVsPed(p, s.ox, s.oy, s.oz, s.dy, hx, hz, h);
      if (t < 0) continue;
      const part = this.pedPart;
      // Judged where the round passes the body's centre line (pedTc), not where it grazes the outer cylinder.
      const tc = this.pedTc;
      // Which of their sides it hit (their own left / right), and whether it's a head shot nobody survives.
      const lr = hitSide(p.x, p.z, p.heading, s.ox + s.dx * tc, s.oz + s.dz * tc, s.ox, s.oz);
      const lethal = part === 'head' && headShotLethal(s.weapon.id, tc * h);
      const range = tc * h;
      consider(t, () => {
        // However many pellets land, one shot shoves them at most SHOT_KICK_CAP (a shotgun up close a little more).
        const k = this.shotKick(p.id, s.weapon.knockback, s.weapon.explosive ? Infinity : s.weapon.pellets > 1 && range < SHOT_KICK_CLOSE ? SHOTGUN_KICK_CAP : SHOT_KICK_CAP);
        this.hitPed(p, s.weapon.damage * this.damageMult() * PART_DAMAGE[part], hx * k, hz * k, part, lr, lethal, s.weapon.id, s.ox, s.oz, s.weapon.knockback);
      });
    }
    // Bodies on the ground: a round that comes down to one (aimed at it) stops in it; one passing over a
    // body at a standing person's height (the person behind) carries on.
    for (const p of this.peds) {
      if (p.alive || p.deadTime < 0.2 || p.swimming) continue;
      const fx = p.x - s.ox;
      const fz = p.z - s.oz;
      const along = fx * hx + fz * hz;
      const side = Math.abs(fx * hz - fz * hx);
      if (along < 0 || side > CORPSE_RADIUS) continue;
      const tc = along / h;
      const y = s.oy + s.dy * tc - p.y;
      if (y < -0.1 || y > CORPSE_HEIGHT) continue;
      const t = Math.max(0, along - Math.sqrt(CORPSE_RADIUS * CORPSE_RADIUS - side * side)) / h;
      const cx = s.ox + s.dx * tc;
      const cy = s.oy + s.dy * tc;
      const cz = s.oz + s.dz * tc;
      consider(t, () => this.corpseHit(p, cx, cy, cz, s.dx, s.dy, s.dz, y > CORPSE_HEIGHT * 0.6 ? 'torso' : 'leg', s.weapon.id));
    }
    for (const v of this.vehicles) {
      if (v.driver === 'player') continue;
      // A rider sits up above a motorbike's body: their head is well over spec.height. On its side
      // or roof, the box it lies in (rayVsVehicle).
      const t = this.rayVsVehicle(v, s.ox, s.oy, s.oz, s.dx, s.dy, s.dz, tMax);
      if (t < 0) continue;
      const y = s.oy + s.dy * t;
      // Above the bottom of the glass it shatters, and the round hurts whoever it passes (front seats).
      // Heights are the drawn body's (bodyBox.ts: the shell sits on its wheels; a bus is glazed from
      // the driver's waist up), so a round aimed at a driver's head meets the glass.
      const window = !v.tip && y > v.y + glassLine(v.spec) && v.spec.body !== 'bike' && v.spec.body !== 'tank' && v.spec.body !== 'boat';
      // A rider, or a boat's crew above the gunwale, is in the open.
      const exposed = v.driver !== 'none' && (v.spec.body === 'bike' ? y > v.y + 0.8 : v.spec.body === 'boat' && y > v.y + v.spec.height * 0.7);
      // Tyres: low down, at an axle, at the edge of the car.
      const px = s.ox + s.dx * t - v.x;
      const pz = s.oz + s.dz * t - v.z;
      const lf = px * Math.sin(v.heading) + pz * Math.cos(v.heading);
      const lr = px * -Math.cos(v.heading) + pz * Math.sin(v.heading); // + = right
      const tyre = !v.tip && v.spec.body !== 'cablecar' && v.spec.body !== 'boat' && v.spec.body !== 'tank' && y < v.y + 0.8 && Math.abs(Math.abs(lf) - v.spec.wheelBase / 2) < 0.55 && Math.abs(lr) > v.spec.width / 2 - 0.5;
      if (tyre) consider(t, () => this.hitTyre(v, lf > 0, lr < 0));
      else if (exposed) {
        // The helmet is the top 0.33 m of the rider (vehicleModel.ts): a head shot there, else the body.
        const headY = v.spec.body === 'boat' ? v.spec.height + BOAT_CREW_ABOVE - 0.3 : RIDER_TOP - 0.33;
        const part = y > v.y + headY ? 'head' : 'torso';
        const lethal = part === 'head' && headShotLethal(s.weapon.id, t * Math.hypot(s.dx, s.dy, s.dz));
        consider(t, () => this.hitOccupant(v, s.weapon.damage * this.damageMult() * PART_DAMAGE[part], part, lethal));
      }
      else if (window) {
        const dl = Math.hypot(s.dx, s.dy, s.dz) || 1;
        const live = this.occupied(v) && !v.deadDriver;
        const who = occupantHitPart(v, [live, this.hasPassenger(v)], s.ox, s.oy, s.oz, s.dx / dl, s.dy / dl, s.dz / dl);
        const hx = s.ox + s.dx * t;
        const hz = s.oz + s.dz * t;
        consider(t, () => {
          // Smashing the windows of a parked car is vandalism (once per car per 6 s).
          if (v.driver === 'none' && !v.deadDriver && this.freshHit(seatBodyKey(v.id))) this.crime('vandalism', v.x, v.z);
          this.shatter(v, s.ox, s.oz, hx, y, hz);
          if (!who) return;
          const dmg = s.weapon.damage * this.damageMult() * PART_DAMAGE[who.part];
          const lethal = who.part === 'head' && headShotLethal(s.weapon.id, t * dl);
          if (who.seat === 0) this.hitOccupant(v, dmg, who.part, lethal);
          else this.hitPassenger(v, dmg, who.part, lethal);
        });
      }
      else {
        // Bodywork: the full bullet model where it lands (bullets.ts): the radiator and engine from
        // the front (less power), the tank from the back (a leak), mirrors, lamps, holes.
        const hx = s.ox + s.dx * t;
        const hz = s.oz + s.dz * t;
        consider(t, () => this.yourRoundIntoCar(v, s.ox, s.oz, hx, y, hz, lf, lr, s.weapon.damage * this.damageMult()));
      }
    }
    for (const c of this.cameras) {
      if (!c.alive) continue;
      const t2 = rayCircle(s.ox, s.oz, hx, hz, c.x, c.z, 0.55);
      if (t2 < 0) continue;
      const t = t2 / h;
      const y = s.oy + s.dy * t;
      if (Math.abs(y - c.y) > 0.7) continue;
      consider(t, () => {
        c.alive = false;
        this.cameraHits.add(c.id);
        this.sparks.push({ x: c.x, y: c.y, z: c.z, t: 0.4, big: true });
        this.notify('CCTV camera destroyed');
        this.crime('vandalism', c.x, c.z);
      });
    }
    // Helicopters (the police one, the army's, flying or on the pad): the airframe, in 3D. Small arms
    // barely scratch one (heliRoundDamage); explosives as ever.
    for (let k = -1; k < this.milHelis.length; k++) {
      const heli = k < 0 ? this.heli : this.milHelis[k];
      if (!heli?.alive) continue;
      const t = heliRayHit(heli, s.ox, s.oy, s.oz, s.dx, s.dy, s.dz, tMax);
      if (t < 0) continue;
      const hx2 = s.ox + s.dx * t;
      const hy2 = s.oy + s.dy * t;
      const hz2 = s.oz + s.dz * t;
      consider(t, () => this.roundIntoHeli(heli, k, hx2, hy2, hz2, s.weapon));
    }
    const res = hit as Hit | null;
    const tEnd = res ? res.t : tMax;
    const ex2 = s.ox + s.dx * tEnd;
    const ey2 = s.oy + s.dy * tEnd;
    const ez2 = s.oz + s.dz * tEnd;
    this.tracers.push({
      ax: s.ox + s.dx * 0.6, ay: s.oy - 0.1, az: s.oz + s.dz * 0.6,
      bx: ex2, by: ey2, bz: ez2, ttl: s.weapon.explosive ? 0.25 : 0.06, police: false, color: s.weapon.tracer,
    });
    if (res) res.apply();
    else if (tMax < max) this.sparks.push({ x: ex2, y: ey2, z: ez2, t: 0.15, big: false });
    // Rounds cracking past someone (within NEAR_MISS of their body) send them running.
    for (const p of this.peds) {
      if (!p.alive || p.role !== 'civ' || p.mode === 'fight' || p.mode === 'flee' || p.mode === 'cower') continue;
      const tc = Math.max(0, Math.min(tEnd, ((p.x - s.ox) * s.dx + (p.y + 1.2 - s.oy) * s.dy + (p.z - s.oz) * s.dz) / (s.dx * s.dx + s.dy * s.dy + s.dz * s.dz)));
      const d = Math.hypot(s.ox + s.dx * tc - p.x, s.oy + s.dy * tc - (p.y + 1.2), s.oz + s.dz * tc - p.z);
      if (d < NEAR_MISS) this.underFire(p);
    }
    if (s.weapon.explosive && (res || tMax < max)) {
      // Goes off just short of what it hit (not inside the wall: blastExposure looks from there).
      const back = Math.min(tEnd, 0.4 / (Math.hypot(s.dx, s.dy, s.dz) || 1));
      const bx = s.ox + s.dx * (tEnd - back);
      const bz = s.oz + s.dz * (tEnd - back);
      this.explode(bx, Math.max(this.city.groundHeight(bx, bz) + 0.3, s.oy + s.dy * (tEnd - back)), bz, s.weapon.explosive, s.weapon.damage * this.damageMult(), true);
    }
  }

  damageMult(): number {
    return this.player.buffs.damage > 0 ? 1.5 : 1;
  }

  /**
   * Damage the player, honouring the adrenaline buff. `from` is where it came from, when known
   * (the HUD shows a damage-direction arc).
   */
  hurtPlayer(amount: number, from?: { cause: GameEvents['playerHurt']['cause']; x?: number; z?: number; part?: PlayerPart }): void {
    const a = amount * (this.player.buffs.damage > 0 ? 0.7 : 1);
    // Armour (incoming.ts): mostly stops rounds and fragments, some of a blast, nothing else.
    const cause = from?.cause ?? 'other';
    const kind: HurtKind = cause === 'shot' ? 'round' : cause === 'blast' ? 'blast' : 'other';
    damagePlayer(this.player, a, kind, from?.part === 'head');
    if (a > 0) this.bus.emit('playerHurt', { amount: a, health: this.player.health, cause, x: from?.x, z: from?.z, part: from?.part });
  }

  /**
   * A round reaches you (on foot, or through your car's glass): damage by where it lands
   * (incoming.ts PLAYER_PART), limb wounds limp you or spoil your aim for a while.
   */
  private roundHitsPlayer(amount: number, part: PlayerPart, x: number, z: number): void {
    const dmg = amount * PLAYER_PART[part];
    const hp = this.player.health;
    this.hurtPlayer(dmg, { x, z, cause: 'shot', part });
    if (this.player.health < hp && (part === 'arm' || part === 'leg')) woundPlayer(this.player, part, dmg);
  }

  /**
   * How much of a blast at (x, y, z) reaches the point (tx, ty, tz): all of it in the open, a
   * fraction (BLAST_BEHIND_WALL) round a wall on the same level, nothing through a floor or a roof
   * unless it's right there (BLAST_ADJACENT). Building boxes only: furniture doesn't shield.
   */
  blastExposure(x: number, y: number, z: number, tx: number, ty: number, tz: number): number {
    if (this.clearShot(x, y, z, tx, ty, tz)) return 1;
    if (Math.abs(ty - y) > 2.5) return Math.hypot(tx - x, ty - y, tz - z) < BLAST_ADJACENT ? 0.3 : 0;
    return BLAST_BEHIND_WALL;
  }

  /** Area blast: people, cars, the helicopter, and the player. */
  explode(x: number, y: number, z: number, radius: number, power: number, byPlayer: boolean): void {
    this.explosions.push({ x, y, z, t: 0 });
    this.counters.explosions++;
    if (this.blastSites.length >= 8) this.blastSites.shift();
    this.blastSites.push({ x, z, t: this.time });
    // Bodies already on the ground (before this blast's own victims fall): a jolt away from it.
    for (const p of this.peds) {
      if (p.alive || p.swimming) continue;
      const d = Math.hypot(p.x - x, p.y + 0.3 - y, p.z - z);
      if (d > radius || this.blastExposure(x, y, z, p.x, p.y + 0.3, p.z) <= 0) continue;
      this.corpseHit(p, p.x, p.y + 0.3, p.z, p.x - x, p.y + 0.3 - y, p.z - z, 'torso', 'blast');
    }
    for (const p of this.peds) {
      if (!p.alive) continue;
      // 3D: a blast in the street doesn't reach the roof above, nor one on a roof the street.
      const d = Math.hypot(p.x - x, p.y + 1 - y, p.z - z);
      if (d > radius) continue;
      const e = this.blastExposure(x, y, z, p.x, p.y + 1, p.z);
      if (e <= 0) continue;
      const k = (1 - d / radius) * e;
      const h = Math.hypot(p.x - x, p.z - z) || 1;
      const kx = ((p.x - x) / h) * 12 * k;
      const kz = ((p.z - z) / h) * 12 * k;
      const killed = hurtPed(p, power * k, kx, kz);
      this.bus.emit('pedHit', { pedId: p.id, amount: power * k, part: 'torso', health: Math.max(0, p.health), maxHealth: p.maxHealth ?? 100, x: p.x, y: p.y + 1.2, z: p.z, sx: x, sz: z, kind: 'blast' });
      if (!killed) knockDownPed(p, 1.5 + 3 * k);
      if (byPlayer) {
        p.hurtByYouAt = this.time;
        p.hurtLimb = false;
      } else p.hurtOtherAt = this.time;
      if (byPlayer) this.blastVictim(p, killed);
    }
    const reach = blastReach(radius);
    const strength = blastStrength(power);
    const pv = this.playerVehicle;
    for (const v of this.vehicles) {
      const d = Math.hypot(v.x - x, v.y + 1 - y, v.z - z);
      if (d > reach) continue;
      const e = this.blastExposure(x, y, z, v.x, v.y + 1, v.z);
      if (e <= 0) continue;
      const was = v.alive;
      if (d <= radius + 1) {
        const k = (1 - Math.min(1, d / (radius + 1))) * e;
        if (byPlayer) this.lastPlayerHit.set(v.id, this.time);
        damage(v, power * 1.3 * k);
        // Whoever's inside takes a share by what they're sitting in (a tank: none).
        if (v.alive && v !== pv) this.blastOccupants(v, power * 0.6 * k, byPlayer);
      }
      this.pushVehicle(v, x, z, reach, strength * e);
      if (was && !v.alive) this.onVehicleDestroyed(v);
    }
    this.blastSurroundings(x, y, z, radius, reach, byPlayer);
    for (let k = -1; k < this.milHelis.length; k++) {
      const h = k < 0 ? this.heli : this.milHelis[k];
      if (h?.alive && Math.hypot(h.x - x, h.y - y, h.z - z) < radius * 1.6) {
        h.health -= power * 1.5;
        if (h.health <= 0) this.heliDown(h, byPlayer);
      }
    }
    if (!byPlayer) this.alarm(x, z, EARSHOT);
    this.blastPlayer(x, y, z, radius, power * 0.6);
  }

  /**
   * A blast's push on a vehicle (blast.ts): cars are shoved, lifted and spun; boats are pushed
   * across the water (no lift); the cable car runs on its cable.
   */
  private pushVehicle(v: VehicleState, x: number, z: number, reach: number, strength: number): void {
    if (this.cableCars.has(v.id) || strength <= 0) return;
    if (!isBoat(v)) {
      blastVehicle(v, x, z, reach, strength);
      return;
    }
    const d = Math.hypot(v.x - x, v.z - z);
    if (d >= reach) return;
    const k = 1 - d / reach;
    const dv = Math.min(12, (strength * k * k) / v.spec.mass);
    v.vx += ((v.x - x) / (d || 1)) * dv;
    v.vz += ((v.z - z) / (d || 1)) * dv;
  }

  /**
   * The people inside a vehicle caught in a blast (not the player's: see blastPlayer): `amount`
   * scaled by how well it shelters them (incoming.ts blastShelter). Killing them with your blast is
   * your killing; a blast that wasn't yours is nobody's crime.
   */
  private blastOccupants(v: VehicleState, amount: number, byPlayer: boolean): void {
    const a = amount * blastShelter(v.spec);
    if (a <= 0) return;
    if (this.occupied(v) && !v.deadDriver) {
      if (byPlayer) this.hitOccupant(v, a);
      else {
        v.occupantHealth -= a;
        if (v.occupantHealth <= 0) this.occupantDiesUnblamed(v);
      }
    }
    if (this.hasPassenger(v)) {
      if (byPlayer) this.hitPassenger(v, a);
      else {
        const hp = (this.passengerHealth.get(v.id) ?? 100) - a;
        this.passengerHealth.set(v.id, hp);
        if (hp <= 0) this.deadPassengers.add(v.id);
      }
    }
  }

  /**
   * A blast at (x, y, z) and the player: on foot, by 3D distance and what's in between
   * (blastExposure), knocked flying; in a vehicle, a share by what you're in (a tank: nothing).
   * `power` is the damage at the centre.
   */
  private blastPlayer(x: number, y: number, z: number, radius: number, power: number): void {
    if (this.death || this.metro) return;
    const pv = this.playerVehicle;
    const cy = pv ? pv.y + 1 : this.player.y + 1;
    const pd = Math.hypot(this.px - x, cy - y, this.pz - z);
    if (pd >= radius) return;
    const e = this.blastExposure(x, y, z, this.px, cy, this.pz);
    if (e <= 0) return;
    const k = (1 - pd / radius) * e;
    const share = pv ? blastShelter(pv.spec) : 1;
    if (share > 0) this.hurtPlayer(power * k * share, { x, z, cause: 'blast' });
    if (this.mode.mode === 'onFoot' && !this.riding) {
      const h = Math.hypot(this.px - x, this.pz - z) || 1;
      knockDown(this.player, ((this.px - x) / h) * 9 * k, ((this.pz - z) / h) * 9 * k, 5 * k, 1.5 * k);
    }
  }

  /** A round in the tyre: it bursts. No damage to the car itself. */
  private hitTyre(v: VehicleState, front: boolean, left: boolean): void {
    const bit = (front ? 0 : 2) + (left ? 0 : 1);
    v.flats |= 1 << bit;
    this.lastPlayerHit.set(v.id, this.time);
    this.sparks.push({ x: v.x, y: v.y + 0.35, z: v.z, t: 0.2, big: false });
    this.bus.emit('vehicleHit', { vehicleId: v.id, amount: 0, part: 'tyre', health: v.health, maxHealth: v.spec.maxHealth, x: v.x, y: v.y + 0.35, z: v.z });
    if (v.driver === 'npc') {
      const b = this.traffic.get(v.id);
      if (b) b.panic = 8;
    }
    this.shotAtPolice(v);
  }

  private alarmAt = { x: 0, z: 0, t: -99 };

  /**
   * Gunfire or a blast that wasn't yours (police, an armed civilian, a tank shell, a wreck going
   * up): everyone within earshot takes cover or runs. No crime, nobody phones in a description.
   */
  alarm(x: number, z: number, r: number): void {
    if (this.time - this.alarmAt.t < 0.5 && dist(x, z, this.alarmAt.x, this.alarmAt.z) < 10) return;
    this.alarmAt.x = x;
    this.alarmAt.z = z;
    this.alarmAt.t = this.time;
    for (const p of this.peds) {
      if (!p.alive || p.role !== 'civ' || p.fixed || p.gang !== undefined) continue;
      if (p.mode === 'flee' || p.mode === 'cower' || p.mode === 'fight' || p.mode === 'call' || p.mode === 'dead') continue;
      if (dist(p.x, p.z, x, z) >= r) continue;
      // Who freezes and who runs: a stable hash, not the shared random stream.
      const h = (((p.id * 2654435761) ^ Math.floor(this.time * 7)) >>> 0) % 1000;
      scare(p, x, z, h / 1000);
    }
  }

  /** You put rounds into a police car (bodywork, tyres): that's attacking the officers, and they get out to fight. */
  private shotAtPolice(v: VehicleState): void {
    if (v.driver !== 'police') return;
    const u = this.police.get(v.id);
    if (this.freshHit(seatBodyKey(v.id))) this.crime('assaultPolice', v.x, v.z);
    if (u && !u.crewOut && speed(v) < 12) this.dismountCrew(u, v);
  }

  /**
   * `side` is the side of them it hit (-1 their left, 1 their right; 0 unknown: worked out from where you
   * stand). `lethalHead`: a head shot from a heavy gun (wounds.ts LETHAL_HEAD) drops an ordinary person
   * outright; officers (helmets) and a contract target keep the plain damage maths.
   */
  private hitPed(p: PedState, amount: number, kx: number, kz: number, part: 'head' | 'torso' | 'arm' | 'leg' = 'torso', side = 0, lethalHead = false, kind: string = WEAPONS[this.player.weapon].id, sx = this.px, sz = this.pz, knock = Math.hypot(kx, kz)): void {
    const cop = p.role === 'cop';
    if (side === 0) side = hitSide(p.x, p.z, p.heading, p.x, p.z, this.px, this.pz);
    if (part === 'leg') p.hurtLeg = side;
    else if (part === 'arm') p.hurtArm = side;
    else if (part === 'torso') p.hurtTorso = torsoHurt(p.hurtTorso ?? 0, amount, p.maxHealth ?? p.health);
    else if (lethalHead && !cop && !this.contracts.isTarget(p.id)) amount = Math.max(amount, p.health);
    // Someone attacking you right now: hitting back is self-defence, not a crime (police are never "attackers").
    const defending = this.selfDefence(p);
    this.angerCrew(p);
    p.maxHealth ??= p.health;
    p.wounds = (p.wounds ?? 0) + 1;
    if (part === 'arm' || part === 'leg') {
      // A first arm or leg wound never kills someone in good shape, but wounds add up:
      // once they're badly hurt or have been hit a few times, the next one can finish them.
      if (!limbCanKill(p.health, p.maxHealth, p.wounds)) amount = Math.min(amount, Math.max(0, p.health - 1));
      if (part === 'leg') p.limp = Math.min(0.6, (p.limp ?? 0) + 0.3);
      else if (p.role === 'civ' && p.armed && this.rng.chance(0.5)) {
        p.armed = false; // drops the gun
        if (!p.gunDropped) this.dropWeapon(p.x + Math.sin(p.id * 2.4) * 0.6, p.z + Math.cos(p.id * 2.4) * 0.6, this.gunOf(p) ?? 'pistol', p.y);
        p.gunDropped = true;
        if (p.mode === 'fight') p.fists = true;
      }
    }
    const killed = hurtPed(p, amount, kx, kz);
    if (!killed && part === 'head') p.hurtHead = true;
    // (talk: they know who did this)
    p.hurtByYouAt = this.time;
    p.hurtLimb = part === 'arm' || part === 'leg';
    // A soldier who's hit and still up knows the base is under attack.
    if (p.soldier && !killed) this.raiseBaseAlarm(this.soldierSees(p) >= 0, this.px, this.pz);
    // A heavy blow (a bat, a hand cannon round) sends them off their feet.
    // (`knock`: the blow's own strength, before the per-shot cap on how fast it shoves them.)
    if (!killed && knock >= 6) knockDownPed(p, 1.2 + knock * 0.15);
    const hy = part === 'head' ? 1.7 : part === 'leg' ? 0.6 : part === 'arm' ? 1.2 : 1.25;
    this.bus.emit('pedHit', { pedId: p.id, amount, part, health: Math.max(0, p.health), maxHealth: p.maxHealth, x: p.x, y: p.y + hy, z: p.z, sx, sz, kind });
    if (killed) {
      this.youKilled(p.id);
      this.bus.emit('pedKilled', { pedId: p.id, x: p.x, z: p.z });
      if (!defending) this.crime(cop ? 'policeKilled' : 'pedKilled', p.x, p.z);
      this.aggressors.delete(p.id);
    } else {
      if (!cop) {
        p.heading = Math.atan2(this.px - p.x, this.pz - p.z);
        // One assault per victim per 6 s (a flurry of punches is one charge), as for officers.
        if (!defending && !this.streetEvents.isCulprit(p.id) && this.freshHit(p.id)) this.crime('assault', p.x, p.z, { victims: [p.id] });
        if (p.armed && !p.fixed && this.rng.chance(0.75)) this.startFight(p, -1);
        else if (p.brave && !p.fixed && WEAPONS[this.player.weapon].melee) this.startFight(p, -1);
        else this.underFire(p);
      } else if (this.freshHit(p.id)) this.crime('assaultPolice', p.x, p.z);
    }
  }

  /**
   * A civilian was hit or a round passed close by: anyone on the phone drops the call and runs
   * (the call starts again once they've got away: detection.ts `interrupt`). Nobody stands there
   * dialling while they're being shot at.
   */
  private underFire(p: PedState): void {
    if (!p.alive || p.role !== 'civ' || p.mode === 'fight') return;
    this.detection.interrupt(p.id);
    if (p.mode === 'cower') return;
    if (p.mode === 'call' || p.mode === 'watch') p.mode = 'idle';
    scare(p, this.px, this.pz, this.rng.next(), 12);
    if (p.mode === 'flee') this.sendToCover(p, this.px, this.pz);
  }

  /** Wounded drivers whose moment is up get out and run for cover (keys left in). */
  private stepBailing(): void {
    for (const [id, at] of this.bailing) {
      if (this.time < at) continue;
      this.bailing.delete(id);
      const v = this.vehicleById(id);
      if (!v || !v.alive || v.driver !== 'npc' || v.deadDriver) continue;
      this.traffic.delete(v.id);
      const l = right(v.heading);
      const ped = this.spawnPed(v.x - l.x * (v.spec.width / 2 + 0.8), v.z - l.z * (v.spec.width / 2 + 0.8), 'civ');
      this.owners.set(v.id, ped.id);
      ped.health = Math.max(5, Math.min(ped.health, v.occupantHealth * 0.6));
      scare(ped, this.px, this.pz, 1, 14);
      this.sendToCover(ped, this.px, this.pz);
      v.driver = 'none';
      this.keyed.add(v.id);
    }
  }

  /** Someone in a front seat was hit: the same hit marker / debug number as a pedestrian, at their seat. */
  private occupantHitEvent(v: VehicleState, seat: number, amount: number, part: 'head' | 'torso', health: number): void {
    const st = frontSeats(v.spec)[Math.min(seat, 1)];
    const p = seatWorld(v, st);
    const y = part === 'head' ? v.y + st.head : p.y;
    this.sparks.push({ x: p.x, y, z: p.z, t: 0.12, big: false });
    this.bus.emit('pedHit', { pedId: -1, vehicleId: v.id, amount, part, health: Math.max(0, health), maxHealth: 100, x: p.x, y, z: p.z, sx: this.px, sz: this.pz, kind: WEAPONS[this.player.weapon].id });
  }

  /** A bullet through the window. Killing the driver leaves the car coasting and the body to loot. */
  private hitOccupant(v: VehicleState, amount: number, part: 'head' | 'torso' = 'torso', lethalHead = false): void {
    if (!this.occupied(v)) return;
    this.lastPlayerHit.set(v.id, this.time);
    const cop = v.driver === 'police';
    if (lethalHead && part === 'head' && !cop) amount = Math.max(amount, v.occupantHealth); // see hitPed
    v.occupantHealth -= amount;
    this.occupantHitEvent(v, 0, amount, part, v.occupantHealth);
    if (v.occupantHealth > 0) {
      if (this.freshHit(seatBodyKey(v.id))) this.crime(cop ? 'assaultPolice' : 'assault', v.x, v.z);
      const u = this.police.get(v.id);
      if (u) {
        // Officers under fire get out and fight back.
        if (!u.crewOut && speed(v) < 12) this.dismountCrew(u, v);
        return;
      }
      // A wounded civilian: slow enough, they bail out and run (keys left in); fast, they floor it.
      // Getting out takes a moment (belt, door), so the rest of a burst or a shotgun blast still lands.
      if (v.driver === 'npc' && speed(v) < 10 && !this.cableCars.has(v.id)) {
        if (!this.bailing.has(v.id)) this.bailing.set(v.id, this.time + BAIL_DELAY);
        const b = this.traffic.get(v.id);
        if (b) b.panic = 12;
        return;
      }
      const b = this.traffic.get(v.id);
      if (b) b.panic = 12;
      return;
    }
    this.bailing.delete(v.id);
    const l = right(v.heading);
    // They die in their seat; the car rolls to a stop with the keys in it.
    v.deadDriver = cop ? 'cop' : 'civ';
    this.keyed.add(v.id);
    this.traffic.delete(v.id);
    const u = this.police.get(v.id);
    if (u) {
      // The partner bails out and returns fire.
      this.police.delete(v.id);
      if (!u.crewOut) this.spawnPed(v.x + l.x * (v.spec.width / 2 + 1), v.z + l.z * (v.spec.width / 2 + 1), 'cop');
    }
    v.driver = 'none';
    v.siren = false;
    this.youKilled(seatBodyKey(v.id));
    this.crime(cop ? 'policeKilled' : 'pedKilled', v.x, v.z, { seatVehicle: v.id });
  }

  /**
   * Your round into a vehicle's bodywork at (x, y, z) (local lf ahead / lr right of centre): what it
   * hits there (bullets.ts carPartAt / roundIntoCar), plus the usual body damage (hitVehicle).
   */
  private yourRoundIntoCar(v: VehicleState, sx: number, sz: number, x: number, y: number, z: number, lf: number, lr: number, dmg: number): void {
    const side = sideFacing(v, sx, sz);
    const along = side === 'front' || side === 'rear' ? lr / (v.spec.width / 2) : lf / (v.spec.length / 2);
    if (!v.tip && v.spec.body !== 'boat' && v.spec.body !== 'cablecar' && v.spec.body !== 'bike') {
      const part = carPartAt(v, side, y - v.y, glassLine(v.spec), () => this.rng.next());
      roundIntoCar(v, side, part, Math.max(-1, Math.min(1, along)), y - v.y, dmg / 34, () => this.rng.next());
    }
    // Armour plate: rounds barely mark a tank.
    this.hitVehicle(v, smallArmsProof(v.spec) ? dmg * 0.02 : dmg * 0.6);
    this.sparks.push({ x, y, z, t: 0.1, big: false });
  }

  private hitVehicle(v: VehicleState, amount: number): void {
    const was = v.alive;
    // Gunfire can wreck a car (smoking, barely running) but never makes it explode.
    const floor = v.spec.maxHealth * 0.16; // just above the 15% where fires start
    if (v.health - amount < floor) amount = Math.max(0, v.health - floor);
    damage(v, amount);
    this.lastPlayerHit.set(v.id, this.time);
    this.carAlarm(v);
    this.sparks.push({ x: v.x, y: v.y + 1, z: v.z, t: 0.12, big: false });
    this.bus.emit('vehicleHit', { vehicleId: v.id, amount, part: 'body', health: Math.max(0, v.health), maxHealth: v.spec.maxHealth, x: v.x, y: v.y + v.spec.height * 0.6, z: v.z });
    if (v.driver === 'npc') {
      const b = this.traffic.get(v.id);
      if (b) b.panic = 10;
    }
    this.shotAtPolice(v);
    if (was && !v.alive) this.onVehicleDestroyed(v);
  }

  /**
   * Who you killed lately (ped id, or a seat: `seatBodyKey` / `passengerKillKey`) -> when. Whoever pays
   * for a death (a hit contract) asks `killedByPlayer`; a death by someone else's hand isn't yours.
   */
  private readonly yourKills = new Map<number, number>();

  /** A killing that was yours: counted, and remembered by who it was. */
  private youKilled(key?: number): void {
    this.stats.kills++;
    if (key !== undefined) this.markYourKill(key);
  }

  private markYourKill(key: number): void {
    if (this.yourKills.size > 64) for (const [k, t] of this.yourKills) if (this.time - t > 300) this.yourKills.delete(k);
    this.yourKills.set(key, this.time);
  }

  /** Did you kill this one (ped id or seat key) in the last 5 minutes? */
  killedByPlayer(key: number): boolean {
    const t = this.yourKills.get(key);
    return t !== undefined && this.time - t <= 300;
  }

  private onVehicleDestroyed(v: VehicleState): void {
    this.explosions.push({ x: v.x, y: v.y + 1, z: v.z, t: 0 });
    this.counters.explosions++;
    this.bus.emit('vehicleDestroyed', { vehicleId: v.id, x: v.x, z: v.z });
    const byPlayer = this.time - (this.lastPlayerHit.get(v.id) ?? -99) < 8 || v.driver === 'player';
    const wasPolice = this.police.has(v.id);
    this.wreckedAt.set(v.id, this.time);
    // Your doing if you hit it lately, or the fire it went up from was yours (vehicle/fire.ts).
    const blame = byPlayer || (this.fireBy.get(v.id) ?? false);
    this.fireBy.set(v.id, blame);
    // Whoever rode in it died by your hand (a contract's passenger included).
    if (blame) {
      this.markYourKill(seatBodyKey(v.id));
      this.markYourKill(passengerKillKey(v.id));
    }
    this.chainBlasts.delete(v.id);
    // Whoever was inside dies with it; they lie by the wreck.
    this.occupantsDie(v, blame);
    // You were in it: an enclosed vehicle going up kills you; off a bike or a jet ski you're thrown.
    if (this.playerVehicle === v) this.playerInBlownVehicle(v);
    // Blast damage (3D, and walls shield: blastExposure): every death you caused counts.
    const cx = v.x;
    const cy = v.y + 1;
    const cz = v.z;
    for (const p of this.peds) {
      if (!p.alive) continue;
      const d = Math.hypot(p.x - cx, p.y + 1 - cy, p.z - cz);
      if (d >= 8) continue;
      const e = this.blastExposure(cx, cy, cz, p.x, p.y + 1, p.z);
      if (e <= 0) continue;
      const amount = (8 - d) * 20 * e;
      const killed = hurtPed(p, amount, (p.x - v.x) * 2 * e, (p.z - v.z) * 2 * e);
      this.bus.emit('pedHit', { pedId: p.id, amount, part: 'torso', health: Math.max(0, p.health), maxHealth: p.maxHealth ?? 100, x: p.x, y: p.y + 1.2, z: p.z, sx: v.x, sz: v.z, kind: 'blast' });
      if (!killed) knockDownPed(p, 1.5 + 3 * (1 - d / 8) * e);
      if (blame) this.blastVictim(p, killed);
    }
    if (!blame) this.alarm(v.x, v.z, EARSHOT);
    const reach = blastReach(CAR_BLAST_RADIUS);
    const strength = blastStrength(CAR_BLAST_POWER);
    const pv = this.playerVehicle;
    for (const o of this.vehicles) {
      if (o === v) continue;
      const d = Math.hypot(o.x - cx, o.y + 1 - cy, o.z - cz);
      if (d > reach) continue;
      const e = this.blastExposure(cx, cy, cz, o.x, o.y + 1, o.z);
      if (e <= 0) continue;
      if (d < 9) {
        const wasAlive = o.alive;
        damage(o, (9 - d) * 9 * e);
        if (byPlayer) this.lastPlayerHit.set(o.id, this.time);
        // Chain reaction: a car the blast finishes off goes up a moment later, with its own blast.
        if (wasAlive && !o.alive) this.chainBlasts.set(o.id, this.time + 0.35);
        else {
          // The heat sets a badly damaged neighbour burning (it goes up on its own fuse).
          if (o.alive && d < 6 && o.health < o.spec.maxHealth * 0.35) o.health = Math.min(o.health, o.spec.maxHealth * 0.15);
          if (o.alive && o !== pv && d < 8) this.blastOccupants(o, (8 - d) * 14 * e, blame);
        }
      }
      this.pushVehicle(o, v.x, v.z, reach, strength * e);
    }
    this.blastSurroundings(cx, cy, cz, CAR_BLAST_RADIUS, reach, blame);
    if (this.playerVehicle !== v) this.blastPlayer(cx, cy, cz, 8, 8 * 14);
    if (blame && v.driver !== 'player') {
      this.crime(wasPolice ? 'policeVehicleDestroyed' : 'vehicleDestroyed', v.x, v.z);
    }
    // Armored cash vans burst open.
    if (v.spec.kind === 'armored') {
      const total = this.rng.range(3000, 7000);
      for (let i = 0; i < 6; i++) this.dropCash(v.x + this.rng.range(-3, 3), v.z + this.rng.range(-3, 3), total / 6);
      this.notify('The armored van burst open - grab the cash!');
    }
    this.traffic.delete(v.id);
    const u = this.police.get(v.id);
    if (u) u.mode = 'leave';
    if (v.driver !== 'player') v.driver = 'none';
  }

  /**
   * The vehicle you're in went up. Shut in (a car, a van, the tank) nobody survives it; off a
   * motorbike or a jet ski you're thrown clear, badly hurt. Either way you're out of it.
   */
  private playerInBlownVehicle(v: VehicleState): void {
    const p = this.player;
    const open = v.spec.body === 'bike' || v.spec.body === 'boat';
    v.driver = 'none';
    this.mode = initialModeState();
    this.hotwire = null;
    const r = right(v.heading);
    p.x = v.x + r.x * (v.spec.width / 2 + 0.8);
    p.z = v.z + r.z * (v.spec.width / 2 + 0.8);
    p.y = v.y + 0.6;
    p.swimming = false;
    if (this.death) return;
    this.hurtPlayer(open ? 60 : PLAYER_MAX_HEALTH * 10, { x: v.x, z: v.z, cause: 'blast' });
    knockDown(p, r.x * 7, r.z * 7, 4, 2.5);
  }

  /**
   * A boat smashed on a quay or the shore goes down: you (or the crew) end up swimming. A crew
   * that drowned... nobody drowns: they swim for the bank (peds.ts swimToBank).
   */
  private boatSunk(v: VehicleState): void {
    this.bus.emit('vehicleDestroyed', { vehicleId: v.id, x: v.x, z: v.z });
    this.wreckedAt.set(v.id, this.time);
    const r = right(v.heading);
    if (this.playerVehicle === v) {
      const p = this.player;
      v.driver = 'none';
      this.mode = initialModeState();
      p.x = v.x + r.x * (v.spec.width / 2 + 0.6);
      p.z = v.z + r.z * (v.spec.width / 2 + 0.6);
      const wl = this.city.waterLevelAt(p.x, p.z) ?? v.y;
      p.y = wl - SWIM_DEPTH;
      p.vx = p.vz = p.vy = 0;
      startSwimming(p);
      this.notify('The boat is going down: swim for it');
      return;
    }
    const cop = v.driver === 'police';
    const crew = (this.occupied(v) ? 1 : 0) + (this.hasPassenger(v) ? 1 : 0);
    for (let i = 0; i < crew; i++) {
      const side = i === 0 ? 1 : -1;
      const ped = this.spawnPed(v.x + r.x * side * (v.spec.width / 2 + 0.6), v.z + r.z * side * (v.spec.width / 2 + 0.6), cop ? 'cop' : 'civ');
      ped.armed = false;
      ped.swimming = true;
      ped.y = (this.city.waterLevelAt(ped.x, ped.z) ?? v.y) - SWIM_DEPTH;
    }
    this.traffic.delete(v.id);
    this.police.delete(v.id);
    v.driver = 'none';
  }

  /** Land vehicles in deep water (vehicle id -> when it went in, the water's surface there). */
  readonly sinkingCars = new Map<number, { t: number; surface: number }>();

  /** A car in the water: the engine's dead, whoever's in it (not you) gets out and swims. */
  private startSinking(v: VehicleState): void {
    const surface = swimSurfaceAt(this.city, v.x, v.z, v.y) ?? v.y;
    this.sinkingCars.set(v.id, { t: this.time, surface });
    v.siren = false;
    v.burning = 0;
    v.airborne = false;
    v.vy = 0;
    if (v === this.playerVehicle) {
      this.notify('In the water: the engine is dead. F to get out and swim');
      return;
    }
    const r = right(v.heading);
    const cop = v.driver === 'police';
    const crew = (this.occupied(v) && !v.deadDriver ? 1 : 0) + (this.hasPassenger(v) ? 1 : 0);
    for (let i = 0; i < crew; i++) {
      const side = i === 0 ? -1 : 1;
      const ped = this.spawnPed(v.x + r.x * side * (v.spec.width / 2 + 0.6), v.z + r.z * side * (v.spec.width / 2 + 0.6), cop ? 'cop' : 'civ');
      ped.armed = false;
      ped.swimming = true;
      ped.y = (swimSurfaceAt(this.city, ped.x, ped.z, -99) ?? surface) - SWIM_DEPTH;
    }
    this.traffic.delete(v.id);
    if (this.police.has(v.id)) this.abandonPoliceVehicle(v);
    this.fireBail.delete(v.id);
    if (v.driver !== 'player') v.driver = 'none';
  }

  /**
   * Sinking: it drifts to a stop, settles nose first and goes under (SINK_RATE). You're out of it
   * (swimming) by the time the roof goes under; once it's gone it's gone.
   */
  private stepSinking(v: VehicleState, dt: number): void {
    const s = this.sinkingCars.get(v.id)!;
    const k = Math.exp(-SINK_DRAG * dt);
    v.vx *= k;
    v.vz *= k;
    v.yawRate *= k;
    const nx = v.x + v.vx * dt;
    const nz = v.z + v.vz * dt;
    // (Drifting on: never out of the water, through a quay wall onto land.)
    if (swimSurfaceAt(this.city, nx, nz, s.surface) !== null) {
      v.x = nx;
      v.z = nz;
    } else v.vx = v.vz = 0;
    v.heading += v.yawRate * dt;
    // Down to the surface (it may have flown in), then under.
    v.y = v.y > s.surface ? Math.max(s.surface, v.y - 8 * dt) : v.y - SINK_RATE * dt;
    v.pitch += (SINK_PITCH - v.pitch) * Math.min(1, dt * 0.8);
    v.throttle = 0;
    v.rpm = 0;
    if (v === this.playerVehicle && v.y + v.spec.height * 0.6 < s.surface && !this.death) {
      // The water's up to the roof: you're out.
      this.mode = initialModeState();
      v.driver = 'none';
      this.swimFrom(v);
      this.bus.emit('vehicleExited', { vehicleId: v.id });
      this.notify('The car went under: swim for it');
    }
    if (v.y + v.spec.height < s.surface - 0.5) {
      this.sinkingCars.delete(v.id);
      if (this.mode.vehicleId === v.id) this.mode = initialModeState();
      if (this.lastVehicleId === v.id) this.lastVehicleId = null;
      this.hotVehicles.delete(v.id);
      this.removeVehicle(v.id);
    }
  }

  /** You in the water beside a vehicle (out of a sinking car, or over the side). */
  private swimFrom(v: VehicleState): void {
    const p = this.player;
    const l = right(v.heading);
    p.x = v.x - l.x * (v.spec.width / 2 + 0.6);
    p.z = v.z - l.z * (v.spec.width / 2 + 0.6);
    if (swimSurfaceAt(this.city, p.x, p.z, -99) === null) {
      p.x = v.x;
      p.z = v.z;
    }
    p.y = (swimSurfaceAt(this.city, p.x, p.z, -99) ?? WATER_Y) - SWIM_DEPTH;
    p.vx = p.vz = 0;
    p.heading = v.heading;
    startSwimming(p);
  }

  /** The helicopter is going down (shot or caught in a blast). */
  private heliDown(h: Helicopter, byPlayer: boolean): void {
    if (!h.alive) return;
    h.alive = false;
    h.seesPlayer = false;
    h.byPlayer = byPlayer;
    if (byPlayer) this.crime('policeVehicleDestroyed', h.x, h.z);
  }

  /**
   * One of your rounds hits a helicopter (`k`: -1 the police one, else the army's): a spark, a sliver of
   * damage (heliRoundDamage: it takes hundreds of rifle rounds), and shooting at a crewed one is
   * assaulting police (once per 6 s). Enough of it and it goes down (stepHeliFall).
   */
  private roundIntoHeli(h: Helicopter, k: number, x: number, y: number, z: number, w: WeaponSpec): void {
    h.health -= heliRoundDamage(w.id, w.explosive > 0, w.damage) * this.damageMult();
    this.sparks.push({ x, y, z, t: 0.2, big: false });
    if (this.freshHit(-1_000_000 - (k + 1))) this.crime(h.parked ? 'vandalism' : 'assaultPolice', h.x, h.z);
    if (h.health <= 0) this.heliDown(h, true);
  }

  /** An army helicopter sitting on its pad at Fort Bayview. */
  private parkedMilHeli(x: number, z: number, heading: number): Helicopter {
    const h = createHelicopter(x, z, this.city.groundHeight(x, z) + MIL_HELI_REST);
    h.military = true;
    h.parked = true;
    h.heading = heading;
    h.homeX = x;
    h.homeZ = z;
    h.homeHeading = heading;
    h.lightX = x;
    h.lightZ = z;
    return h;
  }

  /**
   * The army's helicopters: at 5-6 stars one scrambles and takes over from the police one (which flies
   * home: never more than MAX_HELIS on you), and hunts like it (it has to see you: heli.ts). Unarmed:
   * a spotter, like the police one. If it's brought down the other one comes. Once it's over they fly
   * home and land; a wreck is replaced once you're well away.
   */
  private stepMilHelis(ctx: AiContext, intel: PoliceIntel, dt: number): void {
    const stars = this.wanted.stars;
    const want = stars >= 5 ? MAX_HELIS : 0;
    let up = 0;
    for (const h of this.milHelis) if (h.alive && !h.parked) up++;
    for (let i = 0; i < this.milHelis.length; i++) {
      let h = this.milHelis[i];
      if (h.parked && h.alive) {
        if (up < want) {
          h.parked = false;
          h.track = 'search';
          up++;
          this.notify('Army helicopter scrambled from Fort Bayview');
          // The army takes over the eye in the sky: the police chopper heads home.
          if (this.heli?.alive && !this.heli.standDown) {
            this.heli.standDown = true;
            this.heli.seesPlayer = false;
          }
        }
        continue;
      }
      if (!h.alive) {
        if (h.parked) h.crashed = true; // blown up on the pad
        else stepHeliFall(h, this.city, dt);
        if (h.crashed && !h.wreckDone) this.heliCrash(h);
        // The wreck is cleared away (and a fresh one parked) once you're far off and it's over.
        if (h.crashed && stars === 0 && dist(h.homeX ?? h.x, h.homeZ ?? h.z, this.px, this.pz) > 260 && dist(h.x, h.z, this.px, this.pz) > 200) {
          h = this.milHelis[i] = this.parkedMilHeli(h.homeX ?? h.x, h.homeZ ?? h.z, h.homeHeading ?? 0);
        }
        continue;
      }
      if (stars > 0) {
        h.y += Math.max(0, HELI_CRUISE_Y - h.y) * Math.min(1, dt * 0.6); // climb out
        stepHelicopter(h, ctx, intel, dt);
        continue;
      }
      // Stood down: fly home and land on the pad.
      h.rotor += dt * 30;
      h.seesPlayer = false;
      const hx = h.homeX ?? h.x;
      const hz = h.homeZ ?? h.z;
      const dx = hx - h.x;
      const dz = hz - h.z;
      const d = Math.hypot(dx, dz);
      const sp = Math.min(30, d);
      h.x += (dx / (d || 1)) * sp * dt;
      h.z += (dz / (d || 1)) * sp * dt;
      if (d > 1) h.heading = Math.atan2(dx, dz);
      const pad = this.city.groundHeight(hx, hz) + MIL_HELI_REST;
      if (d < 30) h.y += (pad - h.y) * Math.min(1, dt);
      if (d < 1 && h.y < pad + 0.5) {
        const hp = h.health;
        h = this.milHelis[i] = this.parkedMilHeli(hx, hz, h.homeHeading ?? 0);
        h.health = hp;
      }
    }
  }

  /** It hit the ground or a roof: it goes up, and the crew of two is dead (your killings if you brought it down). */
  private heliCrash(h: Helicopter): void {
    h.wreckDone = true;
    this.explode(h.x, h.y + 1, h.z, 8, 140, !!h.byPlayer);
    this.effectsShake = Math.max(this.effectsShake, dist(h.x, h.z, this.px, this.pz) < 80 ? 0.8 : 0.2);
    if (!h.byPlayer || h.parked) return; // nobody aboard one on the pad
    for (let i = 0; i < HELI_CREW; i++) {
      this.youKilled();
      this.crime('policeKilled', h.x, h.z);
    }
  }

  /** Someone caught in a blast that was your doing: a crew wants you gone, and a death is a killing. */
  private blastVictim(p: PedState, killed: boolean): void {
    this.angerCrew(p);
    if (!killed) return;
    this.youKilled(p.id);
    this.bus.emit('pedKilled', { pedId: p.id, x: p.x, z: p.z });
    this.crime(p.role === 'cop' ? 'policeKilled' : 'pedKilled', p.x, p.z, { victims: [p.id] });
  }

  /**
   * A vehicle went up with people in it: the driver and any passenger (or the police crew) die,
   * and their bodies lie beside the wreck. Each death is your killing if the blast was your doing;
   * someone already dead in a seat is just moved out (their body stays on file).
   */
  private occupantsDie(v: VehicleState, blame: boolean): void {
    if (v.driver === 'player') return;
    const cop = v.driver === 'police';
    const seats: { role: 'civ' | 'cop'; alive: boolean }[] = [];
    if (this.occupied(v)) seats.push({ role: cop ? 'cop' : 'civ', alive: true });
    else if (v.deadDriver) seats.push({ role: v.deadDriver === 'cop' ? 'cop' : 'civ', alive: false });
    if (this.hasPassenger(v)) seats.push({ role: cop ? 'cop' : 'civ', alive: true });
    else if (this.deadPassengers.has(v.id)) seats.push({ role: cop ? 'cop' : 'civ', alive: false });
    if (!seats.length) return;
    const rec = this.bodies.get(seatBodyKey(v.id));
    this.bodies.delete(seatBodyKey(v.id));
    const l = right(v.heading);
    seats.forEach((st, i) => {
      const side = i === 0 ? 1 : -1;
      const b = this.spawnPed(v.x + l.x * side * (v.spec.width / 2 + 0.7), v.z + l.z * side * (v.spec.width / 2 + 0.7), st.role);
      b.alive = false;
      b.health = 0;
      b.mode = 'dead';
      b.deadTime = 0;
      b.armed = false;
      if (!st.alive) {
        b.deadTime = 1;
        if (rec) this.bodies.set(b.id, { crime: rec.crime, found: rec.found, callT: -1, finder: -1 });
      } else if (blame) {
        this.youKilled(b.id);
        this.bus.emit('pedKilled', { pedId: b.id, x: b.x, z: b.z });
        this.crime(st.role === 'cop' ? 'policeKilled' : 'pedKilled', b.x, b.z, { victims: [b.id] });
      }
    });
    v.deadDriver = undefined;
    this.deadPassengers.delete(v.id);
    this.passengerHealth.delete(v.id);
    if (this.police.get(v.id)) this.police.get(v.id)!.crewOut = true; // nobody left to drive it
  }

  /**
   * What a blast does to the street round it: loose furniture is thrown, poles bend, and people
   * near it who survive are knocked off their feet (they stay down a moment, then run).
   */
  private blastSurroundings(x: number, y: number, z: number, radius: number, reach: number, byPlayer: boolean): void {
    // Thrown furniture and falling poles strike whoever's in the way (propStrike).
    for (const i of this.streetProps.blast(x, z, reach * 0.8, this.time)) this.propStrike(i, byPlayer ? -2 : -1);
    // Hedges and bushes are blown flat; loose car parts fly.
    this.foliage.blast(x, z, radius * 0.8, this.time);
    this.debris.blast(x, z, reach);
    // CCTV cameras close by are wrecked (vandalism, if it was your blast).
    for (const c of this.cameras) {
      if (!c.alive || Math.hypot(c.x - x, c.y - y, c.z - z) > radius * 0.7) continue;
      if (this.blastExposure(x, y, z, c.x, c.y, c.z) < 1) continue;
      c.alive = false;
      this.cameraHits.add(c.id);
      this.sparks.push({ x: c.x, y: c.y, z: c.z, t: 0.4, big: true });
      if (byPlayer) this.crime('vandalism', c.x, c.z);
    }
    // Everyone in the outer ring (officers too) is shoved; civilians cower; close in, off their feet.
    for (const p of this.peds) {
      if (!p.alive) continue;
      const d = dist(p.x, p.z, x, z);
      if (d > radius * 1.6 || Math.abs(p.y + 1 - y) > 4) continue;
      const e = this.blastExposure(x, y, z, p.x, p.y + 1, p.z);
      if (e <= 0) continue;
      const k = (1 - d / (radius * 1.6)) * e;
      p.vx += ((p.x - x) / (d || 1)) * 6 * k;
      p.vz += ((p.z - z) / (d || 1)) * 6 * k;
      if (k > 0.45) knockDownPed(p, 1 + 2 * k);
      if (p.role === 'cop' || p.mode === 'fight') continue;
      p.mode = 'cower';
      p.timer = Math.max(p.timer, 2 + 3 * k);
    }
  }

  /**
   * Loose car parts flying fast (shed in a crash, punted by a car, blown by a blast) hit people
   * in their way (strikeAlong over this step's flight). It loses most of its speed in them.
   * Your doing if your car shed it or sent it flying.
   */
  private debrisStrikes(): void {
    const pv = this.playerVehicle;
    for (const d of this.debris.list) {
      const sp = Math.hypot(d.vx, d.vz);
      if (sp < 5 || d.y > this.city.groundHeight(d.x, d.z) + 2) continue;
      const m = DEBRIS_MASS[d.kind];
      if (strikeDamage(m, sp) < 1) continue;
      const ax = d.x - d.vx / 60;
      const az = d.z - d.vz / 60;
      let struck = false;
      for (const p of this.peds) if (p.alive && !p.swimming && dist2(p.x, p.z, d.x, d.z) < 1) struck = true;
      if (this.playerOnFoot && dist2(this.px, this.pz, d.x, d.z) < 1) struck = true;
      if (!struck) continue;
      this.strikeAlong(ax, az, d.x, d.z, 1 - PED_RADIUS, m, sp, pv && d.by === pv.id ? 'car' : null);
      d.vx *= 0.3;
      d.vz *= 0.3;
    }
  }

  /**
   * A street item just went down (knockdown.ts): if it was thrown or a pole fell, anyone on its path
   * is struck: hurt by its mass and speed, a heavy one knocks them off their feet. `by` is the
   * vehicle that hit it (-2: your blast, -1: nobody's). Your doing (your car, your blast) is your crime.
   */
  private propStrike(i: number, by: number): void {
    const item = this.streetProps.items[i];
    const f = this.streetProps.fallen.get(i);
    if (!item || !f) return;
    const path = strikePath(item, f);
    if (!path) return;
    const mass = f.how === 'thrown' ? PROP_MASS[item.kind] : Math.min(PROP_MASS[item.kind], 150);
    const pv = this.playerVehicle;
    const yours = by === -2 || (pv !== null && by === pv.id);
    this.strikeAlong(path.ax, path.az, path.bx, path.bz, path.w, mass, path.speed, yours ? (by === -2 ? 'blast' : 'car') : null);
  }

  /**
   * People within `w` of the segment a->b are struck by something of `mass` kg at `speed` m/s
   * (strikeDamage; strikeKnocksDown): pedestrians and you on foot. `yours` says how it was your
   * doing (your car hit it, your blast threw it): then hurting someone is your crime, as if you'd
   * hit them with the car / the blast; null: nobody's.
   */
  strikeAlong(ax: number, az: number, bx: number, bz: number, w: number, mass: number, speed: number, yours: 'car' | 'blast' | null): void {
    const dmg = strikeDamage(mass, speed);
    if (dmg <= 0) return;
    const lx = bx - ax;
    const lz = bz - az;
    const l2 = lx * lx + lz * lz || 1e-6;
    const ll = Math.sqrt(l2);
    const ux = lx / ll;
    const uz = lz / ll;
    const near = (x: number, z: number): boolean => {
      const t = Math.max(0, Math.min(1, ((x - ax) * lx + (z - az) * lz) / l2));
      return Math.hypot(ax + lx * t - x, az + lz * t - z) < w + PED_RADIUS;
    };
    const knock = strikeKnocksDown(mass, speed);
    for (const p of this.peds) {
      if (!p.alive || p.swimming || !near(p.x, p.z)) continue;
      const killed = hurtPed(p, dmg, ux * speed * 0.3, uz * speed * 0.3);
      this.bus.emit('pedHit', { pedId: p.id, amount: dmg, part: 'torso', health: Math.max(0, p.health), maxHealth: p.maxHealth ?? 100, x: p.x, y: p.y + 1, z: p.z, sx: ax, sz: az, kind: 'debris' });
      if (!killed && knock) knockDownPed(p, 1.5 + mass / 100);
      else if (!killed && p.role === 'civ' && !p.fixed && p.mode !== 'fight') scare(p, ax, az, this.rng.next(), 10);
      if (!yours) continue;
      this.angerCrew(p);
      const car = yours === 'car';
      if (killed) {
        this.youKilled(p.id);
        this.bus.emit('pedKilled', { pedId: p.id, x: p.x, z: p.z });
        this.crime(p.role === 'cop' ? 'policeKilled' : car ? 'vehicularManslaughter' : 'pedKilled', p.x, p.z, { byCar: car, victims: [p.id] });
      } else if (this.freshHit(p.id)) this.crime(p.role === 'cop' ? 'assaultPolice' : car ? 'pedHit' : 'assault', p.x, p.z, { victims: [p.id], byCar: car });
    }
    if (this.playerOnFoot && !this.death && near(this.px, this.pz)) {
      this.hurtPlayer(dmg, { cause: 'car', x: ax, z: az });
      if (knock) knockDown(this.player, ux * speed * 0.3, uz * speed * 0.3, 1.5, 1.2);
    }
  }

  /** Chain reactions due now, and burning cars and fresh wrecks rocking on their springs. */
  private stepBlastAftermath(): void {
    for (const [id, due] of this.chainBlasts) {
      if (this.time < due) continue;
      this.chainBlasts.delete(id);
      const v = this.vehicles.find((o) => o.id === id);
      if (v) this.onVehicleDestroyed(v);
    }
    for (const [id, t] of this.wreckedAt) if (this.time - t > 40) this.wreckedAt.delete(id);
  }

  /**
   * Fire hurts (vehicle/fire.ts): anyone on foot in or touching a burning car's or a wreck's
   * flames burns, with a short lingering burn after stepping out; sitting in a car that's on fire
   * hurts too. People keep clear of the flames (civilians run from them, nobody walks into them).
   * Someone burnt to death by a fire that was your doing counts as your killing.
   */
  private stepFire(dt: number): void {
    let n = 0;
    for (const v of this.vehicles) {
      if (v.alive ? v.burning <= 0 : !this.wreckedAt.has(v.id)) continue;
      if (v.alive && !this.fireBy.has(v.id)) {
        // Set going: the player's car, or one they hit in the last few seconds.
        this.fireBy.set(v.id, v.driver === 'player' || this.mode.vehicleId === v.id || this.time - (this.lastPlayerHit.get(v.id) ?? -99) < 8);
      }
      if (n === this.fires.length) this.fires.push(newFireSource());
      const since = this.wreckedAt.get(v.id);
      if (vehicleFire(v, since === undefined ? undefined : this.time - since, this.fireBy.get(v.id) ?? false, this.fires[n])) n++;
    }
    // Firebomb patches burn like a car's flames (throwRun.ts).
    n = this.throws.addFires(this.fires, n);
    this.fireCount = n;
    // What traffic and people keep clear of: the flames (body plus their reach), and fresh blast sites.
    while (this.blastSites.length && this.time - this.blastSites[0].t > BLAST_HAZARD_TIME) this.blastSites.shift();
    const hz = this.hazards;
    let h = 0;
    for (let i = 0; i < n + this.blastSites.length; i++) {
      if (h === hz.length) hz.push({ x: 0, z: 0, r: 0 });
      if (i < n) {
        const f = this.fires[i];
        hz[h].x = f.x;
        hz[h].z = f.z;
        hz[h].r = f.hw + FIRE_REACH + 0.6;
      } else {
        const b = this.blastSites[i - n];
        hz[h].x = b.x;
        hz[h].z = b.z;
        hz[h].r = BLAST_HAZARD_R;
      }
      h++;
    }
    hz.length = h;
    if (this.fireBy.size > n) {
      for (const id of this.fireBy.keys()) {
        let live = false;
        for (let i = 0; i < n; i++) if (this.fires[i].id === id) live = true;
        if (!live) this.fireBy.delete(id);
      }
    }

    // The player.
    if (!this.death) {
      const pv = this.playerVehicle;
      let rate = 0;
      let fx: number | undefined;
      let fz: number | undefined;
      if (pv) rate = cabinBurn(pv);
      else if (this.playerOnFoot) {
        const p = this.player;
        for (let i = 0; i < n; i++) {
          const f = this.fires[i];
          const e = fireExposure(f, p.x, p.y, p.z);
          if (e <= 0) continue;
          const r = burnRate(f.heat, e);
          if (r > rate) {
            rate = r;
            fx = f.x;
            fz = f.z;
          }
        }
        if (rate > 0) this.playerBurn = AFTERBURN;
        else if (this.playerBurn > 0) {
          rate = afterburnRate(this.playerBurn);
          this.playerBurn = Math.max(0, this.playerBurn - dt);
        }
      } else this.playerBurn = 0;
      if (rate > 0) this.hurtPlayer(rate * dt, { cause: 'fire', x: fx, z: fz });
    }

    // People sitting in a burning car burn too, until they're out: drivers pull up and everyone
    // gets out (FIRE_BAIL after it catches; police crews pile out).
    for (const v of this.vehicles) {
      if (!v.alive || v.burning <= 0 || v === this.playerVehicle) continue;
      if (v.driver === 'npc' && !v.deadDriver && !this.cableCars.has(v.id) && !this.fireBail.has(v.id)) this.fireBail.set(v.id, this.time + FIRE_BAIL + (v.id % 5) * 0.12);
      else if (this.crewAboard(v) && !isBoat(v)) {
        const u = this.police.get(v.id);
        if (u && v.burning > FIRE_BAIL && speed(v) < 3) {
          this.dismountCrew(u, v);
          // They're not going back in.
          this.abandonPoliceVehicle(v);
        }
      }
      const rate = cabinBurn(v) * dt;
      if (rate <= 0) continue;
      const blame = this.fireBy.get(v.id) ?? false;
      if (this.hasPassenger(v)) {
        const hp = (this.passengerHealth.get(v.id) ?? 100) - rate;
        this.passengerHealth.set(v.id, hp);
        if (hp <= 0) this.passengerDies(v, blame, false);
      }
      if (this.occupied(v) && !v.deadDriver) {
        v.occupantHealth -= rate;
        if (v.occupantHealth <= 0) {
          if (blame) {
            this.lastPlayerHit.set(v.id, this.time);
            this.hitOccupant(v, 1);
          } else this.occupantDiesUnblamed(v);
        }
      }
    }

    if (this.fireBail.size) this.stepFireBail();
    if (this.blastSites.length) this.walkWideOfBlasts();

    if (n === 0 && this.pedBurn.size === 0) return;
    for (const p of this.peds) {
      if (!p.alive || p.swimming) continue;
      let rate = 0;
      let by = false;
      let near = Infinity;
      let nx = 0;
      let nz = 0;
      // A couple of steps ahead of where they're heading, so walkers turn away before they get there.
      const ax = p.x + Math.sin(p.heading) * 2.5;
      const az = p.z + Math.cos(p.heading) * 2.5;
      for (let i = 0; i < n; i++) {
        const f = this.fires[i];
        const d = fireDistance(f, p.x, p.y, p.z);
        if (d === Infinity) continue;
        const e = fireExposure(f, p.x, p.y, p.z);
        if (e > 0) {
          const r = burnRate(f.heat, e);
          if (r > rate) {
            rate = r;
            by = f.byPlayer;
          }
        }
        const da = Math.min(d, fireDistance(f, ax, p.y, az));
        if (da < near) {
          near = da;
          nx = f.x;
          nz = f.z;
        }
      }
      const left = this.pedBurn.get(p.id) ?? 0;
      if (rate > 0) this.pedBurn.set(p.id, AFTERBURN);
      else if (left > 0) {
        rate = afterburnRate(left);
        if (left - dt > 0) this.pedBurn.set(p.id, left - dt);
        else this.pedBurn.delete(p.id);
      }
      if (rate > 0 && hurtPed(p, rate * dt)) {
        this.pedBurn.delete(p.id);
        this.bus.emit('pedHit', { pedId: p.id, amount: rate * dt, part: 'torso', health: 0, maxHealth: p.maxHealth ?? 100, x: p.x, y: p.y + 1.2, z: p.z, sx: p.x, sz: p.z, kind: 'fire' });
        if (by) {
          this.angerCrew(p);
          this.youKilled(p.id);
          this.bus.emit('pedKilled', { pedId: p.id, x: p.x, z: p.z });
          this.crime(p.role === 'cop' ? 'policeKilled' : 'pedKilled', p.x, p.z);
        }
        continue;
      }
      if (near >= FIRE_AVOID) continue;
      // Keep off the flames: civilians run from them; anyone else (officers, fighters) is
      // walked back out of them.
      if (p.role === 'civ' && p.mode !== 'fight' && (p.mode !== 'flee' || near < 1.5) && !(p.fixed && this.services.keepsPed(p.id))) {
        p.threatX = nx;
        p.threatZ = nz;
        p.mode = 'flee';
        p.timer = Math.max(p.timer, 4);
      } else if (rate > 0 || near < 1) {
        const d = Math.hypot(p.x - nx, p.z - nz) || 1;
        p.x += ((p.x - nx) / d) * 2.5 * dt;
        p.z += ((p.z - nz) / d) * 2.5 * dt;
      }
    }
  }

  /** How fierce a vehicle's fire is now, 0..1 (0: not burning, or put out). The renderer can draw wreck flames by it. */
  fireHeat(v: VehicleState): number {
    const since = this.wreckedAt.get(v.id);
    return vehicleHeat(v, since === undefined ? undefined : this.time - since);
  }

  /** The fire crew has it out: a burning car stops burning (and won't catch again on its own), a wreck stops flaming. */
  putOut(v: VehicleState): void {
    if (v.alive) {
      v.burning = 0;
      v.health = Math.max(v.health, v.spec.maxHealth * 0.16 + 1);
    } else if (this.wreckedAt.has(v.id)) this.wreckedAt.set(v.id, this.time - WRECK_FLAMES);
    this.fireBy.delete(v.id);
    this.extinguished.add(v.id);
  }

  /** Vehicles whose fire the fire crew put out (renderer: no more flames on that wreck). */
  readonly extinguished = new Set<number>();

  /** People out walking keep away from where something just blew up: they turn back from it. */
  private walkWideOfBlasts(): void {
    for (const p of this.peds) {
      if (!p.alive || p.role !== 'civ' || p.mode !== 'walk' || p.down) continue;
      const ax = p.x + Math.sin(p.heading) * 2.5;
      const az = p.z + Math.cos(p.heading) * 2.5;
      for (const b of this.blastSites) {
        if (Math.hypot(ax - b.x, az - b.z) > BLAST_HAZARD_R + 1) continue;
        p.threatX = b.x;
        p.threatZ = b.z;
        p.mode = 'flee';
        p.timer = Math.max(p.timer, 3);
        break;
      }
    }
  }

  /** Burning cars with people in them: vehicle id -> sim time the driver gets out (once it has pulled up). */
  private readonly fireBail = new Map<number, number>();

  /**
   * A traffic car on fire pulls up (stepAi brakes it) and everyone gets out and runs from the
   * flames, as hurt as the cabin left them. They never wait for it to stop past FIRE_BAIL_MAX.
   */
  private stepFireBail(): void {
    for (const [id, at] of this.fireBail) {
      const v = this.vehicleById(id);
      if (!v || !v.alive || v.driver !== 'npc' || v.deadDriver) {
        this.fireBail.delete(id);
        continue;
      }
      if (this.time < at || (speed(v) > 3 && this.time < at + FIRE_BAIL_MAX)) continue;
      this.fireBail.delete(id);
      const passenger = this.hasPassenger(v);
      this.traffic.delete(v.id);
      this.crashedDrivers.delete(v.id);
      this.bailing.delete(v.id);
      v.driver = 'none';
      this.keyed.add(v.id);
      const l = right(v.heading);
      const off = v.spec.width / 2 + 0.9;
      const d = this.spawnPed(v.x - l.x * off, v.z - l.z * off, 'civ');
      d.health = Math.max(5, Math.min(d.health, v.occupantHealth));
      this.owners.set(v.id, d.id);
      scare(d, v.x, v.z, 1, 10);
      if (passenger) {
        const q = this.spawnPed(v.x + l.x * off, v.z + l.z * off, 'civ');
        q.health = Math.max(5, Math.min(q.health, this.passengerHealth.get(v.id) ?? 100));
        scare(q, v.x, v.z, 1, 10);
      }
      this.passengerHealth.delete(v.id);
      this.bus.emit('driverEjected', { vehicleId: v.id, x: d.x, z: d.z });
    }
  }

  /** Burning cars creak and shift as tyres pop and the fire takes hold: a small rock on the body. */
  private rockBurning(v: VehicleState, apply: boolean): void {
    const off = this.rockOff.get(v.id);
    if (off) {
      v.pitch -= off.p;
      v.roll -= off.r;
      this.rockOff.delete(v.id);
    }
    if (!apply) return;
    const since = this.wreckedAt.get(v.id);
    const a = v.alive ? (v.burning > 0 ? 0.004 + 0.01 * Math.min(1, v.burning / 7) : 0) : since !== undefined ? 0.012 * Math.max(0, 1 - (this.time - since) / 30) : 0;
    if (a <= 0) return;
    const t = this.time + v.id * 1.7;
    const p = a * 0.6 * Math.sin(t * 5.3) + a * 0.3 * Math.sin(t * 11.9);
    const r = a * (Math.sin(t * 7.1) * 0.7 + Math.sin(t * 13.3 + 1) * 0.3);
    v.pitch += p;
    v.roll += r;
    this.rockOff.set(v.id, { p, r });
  }

  /** Witnesses on the phone drop it when the player aims at them up close. */
  private updateIntimidation(input: InputFrame): void {
    this.intimidated.clear();
    // Holding a gun on someone can stop a call - but not seconds after you opened fire.
    if (!this.gunDrawn() || this.time - this.lastShotAt < 4) return;
    for (const p of this.peds) {
      if (!p.alive || p.role !== 'civ') continue;
      const d = dist(p.x, p.z, this.px, this.pz);
      if (d > INTIMIDATE_RANGE) continue;
      if (!inViewCone(this.px, this.pz, input.aimYaw ?? input.cameraYaw, 0.5, INTIMIDATE_RANGE, p.x, p.z)) continue;
      if (!this.clearShot(this.px, this.player.y + 1.4, this.pz, p.x, p.y + 1.4, p.z)) continue;
      this.intimidated.add(p.id);
      if (p.mode === 'call') {
        p.mode = 'cower';
        p.timer = 6;
        this.notify('Witness dropped the phone');
      }
    }
  }

  /** Reused per-driver lists for stepAi (no allocation per car). */
  private readonly nearCars: VehicleState[] = [];
  private readonly nearPeds: PedState[] = [];
  private stepAi(ctx: AiContext, dt: number): void {
    // How long the suspect's car has been sitting still (on foot counts as stopped).
    this.playerStoppedFor = this.playerOnFoot || this.playerSpeed() < 1.5 ? this.playerStoppedFor + dt : 0;
    this.lap('other');
    const intel = this.intel();
    this.inputs.clear();
    this.lap('police');
    // Each driver looks at the cars and people round it, not the whole list (a car's furthest look,
    // an overtake's oncoming check, is well inside NEAR_CARS): the same answers, a fraction of the work
    // with the kerbs full (NEAR_PEOPLE likewise for the people checks: 25-40 m at most).
    const allCars = ctx.vehicles;
    const allPeds = ctx.peds;
    // (Positions as of the start of the AI pass: a car moves centimetres while the others decide.)
    this.carIndex.build(allCars);
    this.pedIndex.build(allPeds);
    const nearCars = this.nearCars;
    const nearPeds = this.nearPeds;
    for (const [id, b] of this.traffic) {
      const v = this.vehicleById(id);
      if (!v || !v.alive || v.driver !== 'npc') continue;
      // Hotheads (and anyone already wound up) don't go round you: they stay and fume.
      b.fuming = this.temperOf(id) > 0.62 || (this.rage.get(id)?.mode ?? 'calm') !== 'calm';
      this.carIndex.near(v.x, v.z, NEAR_CARS, nearCars);
      this.pedIndex.near(v.x, v.z, NEAR_PEOPLE, nearPeds);
      ctx.vehicles = nearCars;
      ctx.peds = nearPeds;
      let inp: VehicleInput;
      try {
        inp = stepTraffic(b, v, ctx, dt);
      } finally {
        ctx.vehicles = allCars;
        ctx.peds = allPeds;
      }
      if (id === this.streetEvents.drunkCar) this.streetEvents.weave(v, inp);
      if (v.spec.kind === 'bus') this.busAtStops(v, inp, dt);
      // Pulled over with you aboard: stop right here and open up.
      if (this.pulledOver === id) inp = { throttle: forwardSpeed(v) > 0.3 ? -1 : 0, steer: 0, handbrake: speed(v) < 1.5, boost: false };
      // Someone's pulling at the door: the car's held (unless they floor it).
      if (this.jack?.vehicleId === id) inp = this.jack.reaction === 'floor' && this.jack.t > 0.15 ? { throttle: 1, steer: 0, handbrake: false, boost: false } : { throttle: 0, steer: 0, handbrake: true, boost: false };
      // Just been in a crash: pull up and stop.
      if (this.crashedDrivers.has(id)) inp = { throttle: forwardSpeed(v) > 0.5 ? -1 : 0, steer: 0, handbrake: speed(v) < 2, boost: false };
      this.inputs.set(id, inp);
    }
    this.races.drive(this.inputs, dt);
    this.services.drive(this.inputs, dt);
    this.lap('traffic');
    // Team up: lead, cutoff, flankers and back-up instead of everyone in one lane.
    const team: { u: PoliceUnit; v: VehicleState }[] = [];
    for (const [id, u] of this.police) {
      const v = this.vehicleById(id);
      if (v && v.alive && v.driver === 'police' && !isBoat(v)) team.push({ u, v });
    }
    assignPursuitRoles(team, this.city, intel, this.px, this.pz);
    for (const [id, u] of this.police) {
      const v = this.vehicleById(id);
      if (!v || !v.alive || v.driver !== 'police') continue;
      if (u.crewOut) {
        // Done here: everyone back in the car before it drives off (a patrol never drives off without its crew).
        if (u.mode === 'leave' || u.mode === 'patrol') u.recall = true;
        this.inputs.set(id, { throttle: 0, steer: 0, handbrake: true, boost: false });
        this.stepRecall(u, v);
        continue;
      }
      const act = stepPoliceUnit(u, v, ctx, intel, dt);
      this.inputs.set(id, act.input);
      if (v.spec.kind === 'tank') {
        this.tankFire(v, u);
        act.dismount = false;
        act.shoot = 0;
      }
      if (act.shoot > 0) this.policeShot(v.x, v.y + 1.3, v.z, act.shoot, v.spec.kind === 'swat' || v.spec.kind === 'guard' ? 'rifle' : 'pistol', -1, v.id);
      if (act.dismount && !u.crewOut && this.wanted.stars > 0) this.dismountCrew(u, v);
    }
    this.lap('police');
    for (const p of this.peds) {
      // Knocked off their feet: nothing but lying there till they're up (peds.ts stepDownPed).
      if (p.down && p.alive && stepDownPed(p, dt, this.city)) continue;
      // Dazed by a flashbang, or diving away from a live grenade (throwRun.ts).
      if (this.throws.holdPed(p, dt)) continue;
      // The club's staff, dancers and customers while calm (clubRun.ts).
      if (this.club.holdPed(p, dt)) continue;
      const sol = p.soldier;
      if (sol && this.city.base) {
        if (sol.role === 'tower' && !p.alive) {
          // A guard dropped on their tower lies up there.
          p.deadTime += dt;
          p.vx = 0;
          p.vz = 0;
          p.y = this.city.groundHeight(sol.postX, sol.postZ) + sol.up;
          continue;
        }
        if (p.alive && !this.armyFighting()) {
          stepSoldierCalm(p, sol, this.city.base, this.city, this.time, dt);
          continue;
        }
        if (sol.role === 'tower' && p.alive) {
          // Fighting from the tower: they stay up there.
          const act = stepCopOnFoot(p, ctx, intel, this.copsSeeing.has(p.id), dt);
          p.x = sol.postX;
          p.z = sol.postZ;
          p.vx = 0;
          p.vz = 0;
          p.y = this.city.groundHeight(sol.postX, sol.postZ) + sol.up;
          if (act.shoot > 0) this.policeShot(p.x, p.y + 1.4, p.z, act.shoot, 'rifle', p.id);
          continue;
        }
      }
      if (p.role === 'cop') {
        const car = this.copCar.get(p.id);
        const unit = car !== undefined ? this.police.get(car) : undefined;
        const cv = unit?.recall ? this.vehicleById(car!) : null;
        if (cv && p.alive) {
          // Running back to the car to follow the suspect.
          const dx = cv.x - p.x;
          const dz = cv.z - p.z;
          const d = Math.hypot(dx, dz) || 1;
          const sp = p.runSpeed ?? 5.5;
          integrate(p, (dx / d) * sp, (dz / d) * sp, dt, this.city);
          continue;
        }
        const collared = this.wanted.stars === 0 ? this.collar.get(p.id) : undefined;
        const ag = collared !== undefined ? this.peds.find((q) => q.id === collared && q.alive) : undefined;
        if (ag && p.alive) {
          this.stepCollar(p, ag, dt);
          continue;
        }
        const act = stepCopOnFoot(p, ctx, intel, this.copsSeeing.has(p.id), dt);
        if (p.launcher && intel.tank) this.fireLauncher(p, dt);
        else if (act.shoot > 0) this.policeShot(p.x, p.y + 1.4, p.z, act.shoot, this.copGun(p), p.id);
        if ((act.arresting || this.riding) && this.cuffReach(p)) this.arrestTimer += dt;
      } else stepCivilian(p, ctx, dt);
    }
    this.lap('peds');
    this.stepHarbourPatrol(dt);
    if (this.heli) {
      // Stood down (the army's has the job): it flies home (stepPopulation) and sees nothing.
      if (this.heli.standDown && this.heli.alive) {
        this.heli.rotor += dt * 30;
        this.heli.seesPlayer = false;
      } else stepHelicopter(this.heli, ctx, intel, dt);
      if (this.heli.crashed && !this.heli.wreckDone) this.heliCrash(this.heli);
    }
    this.stepMilHelis(ctx, intel, dt);
    this.lap('police');
  }

  private inputs = new Map<number, VehicleInput>();

  /** crosshairAim's input (reused: no allocation per shot). */
  private readonly aimInput = {} as InputFrame;

  /**
   * Where your shots go: from the hand (1.45 m up, where updateWeapon fires from) at whatever is
   * under the crosshair. The renderer's own aim (aimYaw / aimPitch) points the hand at where the
   * camera ray meets a wall or the ground: it ignores people, and the camera sits ~0.7 m right of
   * and 2.2 m behind you, so a round aimed at the wall behind someone near passed up to ~0.6 m wide
   * of the person the crosshair was on (head shots at 2-20 m nearly always missed). With the camera
   * ray in the input (camX.., lookX..) the sim traces it itself, from where it passes you, against
   * everything a round can meet (people where they are now, cars, poles, hedges, walls, the ground),
   * and aims the hand at that point: at a person, at the point on their centre line, so the round
   * meets the same part the crosshair is on. Only when the trigger is (or may be) pulled.
   */
  private crosshairAim(input: InputFrame): InputFrame {
    const p = this.player;
    if (input.camX === undefined || input.lookX === undefined || !(input.fire || input.firePressed || (p.fireQueued ?? 0) > 0)) return input;
    const w = WEAPONS[p.weapon];
    if (w.melee) return input;
    const ox = input.camX;
    const oy = input.camY ?? 0;
    const oz = input.camZ ?? 0;
    let lx = input.lookX;
    let ly = input.lookY ?? 0;
    let lz = input.lookZ ?? 0;
    const ll = Math.hypot(lx, ly, lz);
    if (!(ll > 1e-6) || !Number.isFinite(ox + oy + oz)) return input;
    lx /= ll;
    ly /= ll;
    lz /= ll;
    const hx = p.x;
    const hy = p.y + 1.45;
    const hz = p.z;
    // From the camera, but things behind you (a hedge, a pole the camera looks past) don't count:
    // only a person the crosshair is on (point blank, the camera looking across you at them).
    const pv = this.playerVehicle;
    const hlx = lx / (Math.hypot(lx, lz) || 1);
    const hlz = lz / (Math.hypot(lx, lz) || 1);
    let t0 = Math.max(0, (hx - ox) * lx + (hy - oy) * ly + (hz - oz) * lz - 3);
    const tEnd = t0 + 3 + w.range;
    let t = tEnd;
    for (let k = 0; k < 4 && t0 < tEnd; k++) {
      const r = this.traceRound(ox + lx * t0, oy + ly * t0, oz + lz * t0, lx, ly, lz, tEnd - t0, -1, pv ? pv.id : -1);
      if (r.kind === 'none') break;
      const th = t0 + r.t;
      if (r.kind === 'ped') {
        const q = this.peds.find((x) => x.id === r.id);
        const lh = Math.hypot(lx, lz);
        // The point on their centre line under the crosshair.
        if (q && lh > 1e-4) t = Math.max(0, ((q.x - ox) * lx + (q.z - oz) * lz) / (lh * lh));
        else t = th;
        break;
      }
      // Behind your hand: look on past it.
      if ((ox + lx * th - hx) * hlx + (oz + lz * th - hz) * hlz < 0) {
        t0 = th + 0.3;
        continue;
      }
      t = th;
      break;
    }
    const tx = ox + lx * t;
    const ty = oy + ly * t;
    const tz = oz + lz * t;
    const dh = Math.hypot(tx - hx, tz - hz);
    if (dh < 0.05) return input;
    const a = Object.assign(this.aimInput, input);
    a.aimYaw = Math.atan2(tx - hx, tz - hz);
    a.aimPitch = Math.atan2(ty - hy, dh);
    return a;
  }

  /** rayVsPed's answer: the part hit, and the ray parameter where it passes the body's centre line. */
  private pedPart: 'head' | 'torso' | 'arm' | 'leg' = 'torso';
  private pedTc = 0;

  /**
   * A round along a + d t against a person (their 0.45 m cylinder, the part judged by bodyPart
   * where it passes their centre line; knocked down: low and anywhere inside it). `hx, hz` is the
   * unit horizontal direction and `hl` the horizontal length of d. Returns t where it enters the
   * body (0 when the muzzle is already inside it: point blank, pressed up against them), or -1.
   * Answer in pedPart / pedTc.
   */
  private rayVsPed(p: PedState, ax: number, ay: number, az: number, dy: number, hx: number, hz: number, hl: number): number {
    const fx = p.x - ax;
    const fz = p.z - az;
    const along = fx * hx + fz * hz;
    const side = Math.abs(fx * hz - fz * hx);
    if (along < 0 || side > PED_HIT_RADIUS) return -1;
    // (rayCircle went negative when the muzzle was inside the cylinder, and that was read as a miss.)
    const tc = along / hl;
    const y = ay + dy * tc - p.y;
    const part = p.down ? (y >= 0 && y < 0.5 ? 'torso' : null) : bodyPart(y, side, p.mode === 'cower');
    if (!part) return -1;
    this.pedPart = part;
    this.pedTc = tc;
    return Math.max(0, along - Math.sqrt(PED_HIT_RADIUS * PED_HIT_RADIUS - side * side)) / hl;
  }

  /** traceRound's answer (one object, reused: no allocation per shot). */
  private readonly round: { t: number; kind: RoundKind; id: number; part: 'head' | 'torso' | 'arm' | 'leg' } = { t: 1, kind: 'none', id: -1, part: 'torso' };

  /**
   * One round along a + d t (t in [0, tMax]): the first thing it really meets. Building walls,
   * floors and furniture (counters, shelves), the ground, a standing hedge (foliage.ts), tree trunks
   * and poles (knockdown.ts rayBlock), vehicles (their drawn body, bodyBox.ts; on its side or roof,
   * the rolled box), people (bodyPart), and you on foot when `player` is set. `skipPed` and
   * `skipVehicle` / `skipVehicle2` are the shooter (and, for a miss, your car). Answer in `this.round`.
   */
  traceRound(ax: number, ay: number, az: number, dx: number, dy: number, dz: number, tMax: number, skipPed = -1, skipVehicle = -1, player = false, skipVehicle2 = -1): Simulation['round'] {
    const r = this.round;
    r.kind = 'none';
    r.id = -1;
    r.part = 'torso';
    let best = tMax;
    const ex = ax + dx * tMax;
    const ez = az + dz * tMax;
    this.city.grid.forEachAlong(ax, az, ex, ez, (b) => {
      if (!b.collide || b.kind === 'doorway') return;
      const t = rayVsBox3(ax, ay, az, dx, dy, dz, b.box.minX, b.minY, b.box.minZ, b.box.maxX, b.maxY, b.box.maxZ, best);
      if (t >= 0 && t < best) {
        best = t;
        r.kind = 'wall';
      }
    });
    const len = Math.hypot(dx, dy, dz) || 1e-6;
    const dt = 1.5 / len;
    for (let t = dt; t < best; t += dt) {
      if (ay + dy * t < this.floorAt(ax + dx * t, az + dz * t)) {
        best = Math.max(0, t - dt / 2);
        r.kind = 'ground';
        break;
      }
    }
    const th = this.foliage.stopsRound(ax, ay, az, dx, dy, dz, best, this.groundAt);
    if (th < best) {
      best = th;
      r.kind = 'hedge';
    }
    const tp = this.streetProps.rayBlock(ax, ay, az, dx, dy, dz, best);
    if (tp < best) {
      best = tp;
      r.kind = 'prop';
    }
    const tr = this.roofProps.rayBlock(ax, ay, az, dx, dy, dz, best, ROOF_RAY_ROUNDS);
    if (tr < best) {
      best = tr;
      r.kind = 'wall';
    }
    const hl = Math.hypot(dx, dz) || 1e-6;
    const hx = dx / hl;
    const hz = dz / hl;
    for (const v of this.vehicles) {
      if (v.id === skipVehicle || v.id === skipVehicle2) continue;
      // Quick reject: the vehicle's circle against the segment so far.
      const reach = v.spec.length / 2 + 1;
      const along = (v.x - ax) * hx + (v.z - az) * hz;
      if (along < -reach || along > best * hl + reach) continue;
      if (Math.abs((v.x - ax) * hz - (v.z - az) * hx) > reach) continue;
      const t = this.rayVsVehicle(v, ax, ay, az, dx, dy, dz, best);
      if (t >= 0 && t < best) {
        best = t;
        r.kind = 'vehicle';
        r.id = v.id;
      }
    }
    for (const p of this.peds) {
      if (!p.alive || p.id === skipPed) continue;
      const t = this.rayVsPed(p, ax, ay, az, dy, hx, hz, hl);
      if (t < 0 || t >= best) continue;
      best = t;
      r.kind = 'ped';
      r.id = p.id;
      r.part = this.pedPart;
    }
    if (player && this.playerOnFoot && !this.death) {
      const t2 = rayCircle(ax, az, hx, hz, this.px, this.pz, 0.4);
      if (t2 >= 0 && t2 / hl < best) {
        const tc = ((this.px - ax) * hx + (this.pz - az) * hz) / hl;
        const y = ay + dy * tc - this.player.y;
        const top = this.player.down > 0 ? 0.55 : 1.85;
        if (y >= 0 && y <= top) {
          best = t2 / hl;
          r.kind = 'player';
          r.part = playerPartAt(y, Math.abs((this.px - ax) * hz - (this.pz - az) * hx), this.player.down > 0);
        }
      }
    }
    r.t = best;
    return r;
  }

  private readonly groundAt = (x: number, z: number): number => this.city.groundHeight(x, z);

  /** What a round meets going down: the water surface over a canal, the river, a lake or the bay, else the ground. */
  private floorAt(x: number, z: number): number {
    return this.city.waterLevelAt(x, z) ?? this.city.groundHeight(x, z);
  }

  /**
   * A ray against a vehicle as it's drawn: the body box up to its roof (a motorbike with a rider
   * up to the helmet), or, tipped on its side or roof, the box it lies in (rollover.ts rolledBody).
   */
  private rayVsVehicle(v: VehicleState, ax: number, ay: number, az: number, dx: number, dy: number, dz: number, tMax: number): number {
    if (v.tip) {
      const rb = rolledBody(v);
      const lx = Math.cos(v.heading);
      const lz = -Math.sin(v.heading);
      return rayVsOrientedBox(ax, ay, az, dx, dy, dz, v.x + lx * rb.off, v.z + lz * rb.off, v.heading, rb.hw, v.spec.length / 2, v.y, v.y + rb.top, tMax);
    }
    // Crew standing on a boat's open deck show above the gunwale.
    const top = v.spec.body === 'bike' && v.driver !== 'none' ? Math.max(bodyTop(v.spec), RIDER_TOP) : v.spec.body === 'boat' && v.driver !== 'none' ? v.spec.height + BOAT_CREW_ABOVE : bodyTop(v.spec);
    return rayVsOrientedBox(ax, ay, az, dx, dy, dz, v.x, v.z, v.heading, v.spec.width / 2, v.spec.length / 2, v.y, v.y + top, tMax);
  }

  /**
   * An NPC fires at you from (sx, sy, sz) with `gun`: `chance` is how likely it's on target. The
   * round is a real ray (traceRound): cover between you takes it (a parked car, a counter, a wall,
   * a tree trunk, a hedge), and a miss flies on past you. Whatever it meets first is hit: you, your
   * car (bullets.ts), or a bystander, another car, a window (strayRound: never your crime). The
   * tracer ends where it landed.
   */
  private npcFire(sx: number, sy: number, sz: number, gun: NpcGun, chance: number, skipPed: number, skipVehicle: number, police: boolean): void {
    if (this.death) return;
    this.counters.copShots++;
    const pv = this.playerVehicle;
    const onTarget = this.rng.next() < chance;
    let tx = this.px;
    let tz = this.pz;
    // Aim at the body: anywhere from the knees to the head (you lying down: low), in a car the cabin.
    let ty = pv ? pv.y + (pv.spec.body === 'bike' || pv.spec.body === 'boat' ? 1.2 : glassLine(pv.spec) + 0.25) : this.player.y + (this.player.down > 0 ? 0.25 : 0.35 + this.rng.next() * 1.35);
    if (!onTarget) {
      tx += this.rng.range(-2.5, 2.5);
      tz += this.rng.range(-2.5, 2.5);
      ty += this.rng.range(-1, 1);
    }
    const dx = tx - sx;
    const dy = ty - sy;
    const dz = tz - sz;
    const range = Math.hypot(dx, dy, dz) || 1;
    // A miss carries on past you (up to ~40 m further).
    const tMax = onTarget ? 1.05 : 1 + 40 / range;
    const hit = this.traceRound(sx, sy, sz, dx, dy, dz, tMax, skipPed, skipVehicle, onTarget && !pv, onTarget || !pv ? -1 : pv.id);
    const dmg = npcRoundDamage(gun, range, this.rng.next());
    const ex = sx + dx * hit.t;
    const ey = sy + dy * hit.t;
    const ez = sz + dz * hit.t;
    const color = police ? undefined : 0xffd08a;
    this.tracers.push({ ax: sx, ay: sy, az: sz, bx: ex, by: ey, bz: ez, ttl: 0.07, police, color });
    if (onTarget && pv && (hit.kind === 'none' || (hit.kind === 'vehicle' && hit.id === pv.id))) {
      this.roundIntoYourCar(pv, sx, sz, dmg);
      return;
    }
    if (hit.kind === 'player') {
      this.roundHitsPlayer(dmg, hit.part, sx, sz);
      return;
    }
    if (onTarget && hit.kind === 'none') {
      // Right at you and nothing in the way (the ray grazed the edge of the body): it hits.
      this.roundHitsPlayer(dmg, 'torso', sx, sz);
      return;
    }
    this.strayRound(hit.kind, hit.id, hit.part, sx, sz, ex, ey, ez, dmg, gun);
  }

  /**
   * An NPC's round that didn't reach you lands in whatever it met first: a bystander is hurt
   * (scared, maybe killed), a car is holed (its glass, the engine, a tyre, whoever's behind the
   * window), anything else throws sparks. None of it is your crime.
   */
  private strayRound(kind: RoundKind, id: number, part: 'head' | 'torso' | 'arm' | 'leg', sx: number, sz: number, x: number, y: number, z: number, dmg: number, gun: NpcGun): void {
    if (kind === 'ped') {
      const p = this.peds.find((q) => q.id === id);
      if (!p) return;
      const amount = dmg * PART_DAMAGE[part];
      p.maxHealth ??= p.health;
      p.wounds = (p.wounds ?? 0) + 1;
      const killed = hurtPed(p, amount);
      p.hurtOtherAt = this.time;
      this.bus.emit('pedHit', { pedId: p.id, amount, part, health: Math.max(0, p.health), maxHealth: p.maxHealth, x, y, z, sx, sz, kind: gun });
      if (killed) this.bus.emit('pedKilled', { pedId: p.id, x: p.x, z: p.z });
      else if (p.role === 'civ' && p.mode !== 'fight' && !p.fixed) {
        this.detection.interrupt(p.id);
        scare(p, sx, sz, this.rng.next(), 12);
      }
      return;
    }
    if (kind === 'vehicle') {
      const v = this.vehicleById(id);
      if (v) this.strayIntoVehicle(v, sx, sz, x, y, z, dmg);
      return;
    }
    if (kind !== 'none') this.sparks.push({ x, y, z, t: 0.12, big: false });
  }

  /** A stray round (not yours) into a vehicle: the full bullet model, and whoever's behind the glass. */
  private strayIntoVehicle(v: VehicleState, sx: number, sz: number, x: number, y: number, z: number, dmg: number): void {
    this.carAlarm(v);
    const side = sideFacing(v, sx, sz);
    const f = forward(v.heading);
    const rt = right(v.heading);
    const lf = (x - v.x) * f.x + (z - v.z) * f.z;
    const lr = (x - v.x) * rt.x + (z - v.z) * rt.z;
    const along = side === 'front' || side === 'rear' ? lr / (v.spec.width / 2) : lf / (v.spec.length / 2);
    const ly = y - v.y;
    const part = carPartAt(v, side, ly, glassLine(v.spec), () => this.rng.next());
    const hit = roundIntoCar(v, side, part, Math.max(-1, Math.min(1, along)), ly, dmg / 9.5, () => this.rng.next());
    this.sparks.push({ x, y, z, t: 0.12, big: false });
    this.bus.emit('vehicleHit', { vehicleId: v.id, amount: 0, part: 'body', health: Math.max(0, v.health), maxHealth: v.spec.maxHealth, x, y, z });
    if (v.driver === 'npc') {
      const b = this.traffic.get(v.id);
      if (b) b.panic = Math.max(b.panic, 10);
    }
    if (!hit.throughToYou || !this.occupied(v) || v.deadDriver) return;
    v.occupantHealth -= dmg;
    this.occupantHitEvent(v, 0, dmg, 'torso', v.occupantHealth);
    if (v.occupantHealth <= 0) this.occupantDiesUnblamed(v);
  }

  /** The driver dies in their seat from something that wasn't you (a stray round, the blast of someone else's car). */
  private occupantDiesUnblamed(v: VehicleState): void {
    const cop = v.driver === 'police';
    this.bailing.delete(v.id);
    v.deadDriver = cop ? 'cop' : 'civ';
    this.keyed.add(v.id);
    this.traffic.delete(v.id);
    const u = this.police.get(v.id);
    if (u) {
      this.police.delete(v.id);
      if (!u.crewOut && this.hasPassengerSeat(v)) {
        const l = right(v.heading);
        this.spawnPed(v.x + l.x * (v.spec.width / 2 + 1), v.z + l.z * (v.spec.width / 2 + 1), 'cop');
      }
    }
    v.driver = 'none';
    v.siren = false;
  }

  /** A police car's crew of two (the partner climbs out when the driver's hit). */
  private hasPassengerSeat(v: VehicleState): boolean {
    return v.spec.body !== 'bike' && !this.deadPassengers.has(v.id);
  }

  /** Police fire (a car crew, an officer on foot, the helicopter, the launch). */
  private policeShot(x: number, y: number, z: number, chance: number, gun: NpcGun = 'pistol', skipPed = -1, skipVehicle = -1): void {
    if (this.death) return;
    const hp = this.player.health;
    this.npcFire(x, y, z, gun, chance, skipPed, skipVehicle, true);
    this.alarm(x, z, GUNSHOT_SCARE);
    this.crewDefends(x, z);
    if (this.player.health < hp) this.policeHurtAt = this.time;
  }

  /** What an officer on foot carries: SWAT and soldiers rifles, one patrol officer in five a shotgun. */
  private copGun(p: PedState): NpcGun {
    return p.gun === 'rifle' ? 'rifle' : p.id % 5 === 0 ? 'shotgun' : 'pistol';
  }

  /** Last time police fire hurt you (for the news when you die). */
  private policeHurtAt = -99;

  /**
   * A round hits the car you're in. It holes the bodywork, bursts a tyre, holes the
   * engine or the tank, or comes through a window: only that last one can hurt you.
   * A tank stops them all; armoured glass most.
   */
  private roundIntoYourCar(v: VehicleState, fromX: number, fromZ: number, dmg = 9.5): void {
    const hit = bulletHitsCar(v, fromX, fromZ, () => this.rng.next());
    const f = forward(v.heading);
    this.sparks.push({ x: v.x + f.x * (hit.side === 'front' ? 1.5 : hit.side === 'rear' ? -1.5 : 0), y: v.y + 0.8, z: v.z + f.z * (hit.side === 'front' ? 1.5 : hit.side === 'rear' ? -1.5 : 0), t: 0.1, big: false });
    this.bus.emit('carHit', { part: hit.part, x: v.x, z: v.z });
    // Ducked under the dash while hot-wiring: a round through the glass usually misses you.
    if (hit.throughToYou && (!this.hotwire || this.rng.chance(0.3))) {
      // Seated, the window frames your head and chest.
      const part: PlayerPart = this.rng.chance(0.25) ? 'head' : this.rng.chance(0.2) ? 'arm' : 'torso';
      this.roundHitsPlayer(dmg, part, fromX, fromZ);
    }
  }

  private stepVehicles(dt: number): void {
    const pv = this.playerVehicle;
    for (const v of this.vehicles) {
      let input: VehicleInput = NO_INPUT;
      if (v === pv) input = this.playerDriveInput(this.lastInput);
      else if (this.mode.mode === 'entering' && v.id === this.mode.vehicleId) input = { throttle: 0, steer: 0, handbrake: true, boost: false };
      else if (v.driver === 'none') input = v.id === this.pushing ? NO_INPUT : { throttle: 0, steer: 0, handbrake: speed(v) < 6, boost: false };
      else if (v.driver === 'npc' && this.fireBail.has(v.id)) input = forwardSpeed(v) > 0.5 ? FIRE_STOP : FIRE_HOLD; // on fire: pull up
      else input = this.inputs.get(v.id) ?? NO_INPUT;
      const cc = this.cableCars.get(v.id);
      if (cc && v.alive) {
        this.stepCableCar(v, cc, dt);
        continue;
      }
      const wasAlive = v.alive;
      this.rockBurning(v, false);
      // Parked cars at rest sleep (there are a lot of them): anything that moves one wakes it.
      const parked = this.parked.has(v.id) && v.driver === 'none' && v.alive && v.burning === 0;
      if (parked && v.vx === 0 && v.vz === 0 && v.yawRate === 0 && !v.airborne) continue;
      if (isBoat(v)) {
        stepBoat(v, input, dt, this.city, this.time, waterRoughness(this.weather));
        // Smashed on a quay: it sinks (no fireball), and whoever's aboard is in the water.
        if (wasAlive && !v.alive) {
          this.boatSunk(v);
          continue;
        }
      } else if (this.sinkingCars.has(v.id)) {
        this.stepSinking(v, dt);
        continue;
      } else {
        const riding = v.id === this.roofCar && this.playerOnFoot;
        const rx0 = v.x;
        const rz0 = v.z;
        const ry0 = v.y;
        const rh0 = v.heading;
        const rvx0 = v.vx;
        const rvz0 = v.vz;
        stepVehicle(v, input, dt, this.city);
        if (riding) this.carryOnRoof(v, rx0, rz0, ry0, rh0, rvx0, rvz0, dt);
        // Driven (or shoved, or flown) off the edge into the bay, a canal or a lake: it stalls and sinks.
        if (v.alive && swimSurfaceAt(this.city, v.x, v.z, v.y) !== null) {
          this.startSinking(v);
          continue;
        }
        this.knockProps(v);
        if (v.y < this.city.groundHeight(v.x, v.z) + 1) this.foliage.collide(v, this.time, dt);
        if (v.toppled) this.bikeWentOver(v);
        if (v.overturned) this.overturned(v, dt);
        if (parked && v.id !== this.pushing && !v.airborne && Math.abs(v.vy) < 0.05 && speed(v) < 0.05 && Math.abs(v.yawRate) < 0.02) v.vx = v.vz = v.yawRate = v.vy = 0;
      }
      if (wasAlive && !v.alive) this.onVehicleDestroyed(v);
      if (!isBoat(v) && !v.airborne) this.rockBurning(v, true);
    }
    this.stepBlastAftermath();
    if (Math.floor(this.time) !== Math.floor(this.time - dt)) {
      this.streetProps.tidy(this.px, this.pz, this.time);
      this.foliage.tidy(this.px, this.pz, this.time);
    }
  }

  /**
   * Street furniture (knockdown.ts): trees, signal poles, avenue lamps and planters are
   * walls to a car; thin lamp posts go down above ~40 km/h; bins, hydrants, benches and
   * the like are knocked flying; a tank flattens the lot.
   */
  readonly streetProps: StreetProps;
  /** Bumpers, doors, bonnets, mirrors and hubcaps that came off in crashes (parts.ts). */
  readonly debris = new DebrisField();
  /** Bushes and hedges a car can drive through (foliage.ts). */
  readonly foliage: Foliage;

  /** People on foot walk round lamp posts, signal poles and trees, not through them. */
  private keepOffPoles(p: { x: number; z: number; y: number; vx: number; vz: number }, r: number): void {
    if (p.y > this.city.groundHeight(p.x, p.z) + 1.5) return;
    // Poles and trees, then hedges and bushes (nobody walks through a hedge).
    const q0 = this.streetProps.pushOut(p.x, p.z, r);
    const q = this.foliage.pushOut(q0.x, q0.z, r);
    if (q.x === p.x && q.z === p.z) return;
    const nx = q.x - p.x;
    const nz = q.z - p.z;
    const nl = Math.hypot(nx, nz);
    // Lose the speed into the pole, keep the slide round it.
    const vn = (p.vx * nx + p.vz * nz) / nl;
    if (vn < 0) {
      p.vx -= (vn * nx) / nl;
      p.vz -= (vn * nz) / nl;
    }
    p.x = q.x;
    p.z = q.z;
  }

  private knockProps(v: VehicleState): void {
    if (v.y > this.city.groundHeight(v.x, v.z) + 1.5) return; // airborne over them
    const hits = this.streetProps.collide(v, this.time);
    for (const h of hits) {
      // Something knocked flying, or a pole coming down, can hit people (propStrike).
      if (h.how === 'thrown' || h.how === 'bend' || h.how === 'snap') this.propStrike(h.index, v.id);
      // Leaning on a tree at walking pace isn't an event.
      if (h.how === 'blocked' && h.impact < 2) continue;
      const p = this.streetProps.items[h.index];
      this.bus.emit('propHit', { kind: p.kind, x: p.x, z: p.z });
      if (v === this.playerVehicle && h.how !== 'blocked') {
        const big = p.cls !== 'breakaway' || p.mass >= 85;
        this.effectsShake = Math.max(this.effectsShake, big ? 0.3 : 0.08);
      }
    }
  }

  /** The vehicles sorted along x, rebuilt where needed in a step (stepImpacts, stepAi). */
  private readonly carIndex = new NearIndex<VehicleState>();
  private readonly pedIndex = new NearIndex<PedState>();
  private readonly carPairs: number[] = [];
  private stepImpacts(dt: number): void {
    const pv = this.playerVehicle;
    const vs = this.vehicles;
    // Only pairs within 7 m can touch: found by a sweep along x (NearIndex), met in the same order
    // as the old double loop over every pair (200 cars with the kerbs full: 20k pairs a step).
    this.carIndex.build(vs);
    const pairs = this.carIndex.pairs(7, this.carPairs);
    for (let k = 0; k < pairs.length; k++) {
      {
        const i = Math.floor(pairs[k] / PAIR);
        const j = pairs[k] - i * PAIR;
        const a = vs[i];
        const b = vs[j];
        if (!a || !b || dist2(a.x, a.z, b.x, b.z) > 49) continue;
        // Two cars at rest (the parked kerbs: nose to tail 6.5 m apart) can't run into each other.
        if (a.vx === 0 && a.vz === 0 && b.vx === 0 && b.vz === 0 && a.yawRate === 0 && b.yawRate === 0 && !a.airborne && !b.airborne) continue;
        const aAlive = a.alive;
        const bAlive = b.alive;
        // Who drove into whom: each car's speed towards the other, before the hit.
        const nx = b.x - a.x;
        const nz = b.z - a.z;
        const nl = Math.hypot(nx, nz) || 1;
        const aInto = (a.vx * nx + a.vz * nz) / nl;
        const bInto = -(b.vx * nx + b.vz * nz) / nl;
        const impact = collideVehicles(a, b);
        if (impact > 2) this.sparks.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + 0.8, z: (a.z + b.z) / 2, t: 0.25, big: impact > 10 });
        // A parked car knocked hard enough sets its alarm off.
        if (impact > CAR_ALARM_BUMP) {
          if (a.driver === 'none' && a.alarm <= 0) this.carAlarm(a);
          if (b.driver === 'none' && b.alarm <= 0) this.carAlarm(b);
        }
        if (impact > 0 && pv && (a === pv || b === pv)) {
          const other = a === pv ? b : a;
          // Only your fault if you drove into them (police ramming you is not a crime of yours,
          // and if they then wreck themselves or die in the crash, that's not on you either).
          const mine = a === pv ? aInto : bInto;
          const theirs = a === pv ? bInto : aInto;
          const yourFault = mine > theirs + 2;
          if (yourFault) {
            this.lastPlayerHit.set(other.id, this.time);
            if (impact > 1) this.annoy(other.id, 'bump', Math.min(3, impact / 4));
          }
          if (impact > 5) {
            // (A car that was just hit pulls up: see crashedDrivers below.)
            // A shoving match with one police car is one charge, not one per bump.
            const rammedLast = this.rammedAt.get(other.id) ?? -99;
            if (this.police.has(other.id) && impact > 8 && yourFault && this.time - rammedLast > 10) {
              this.rammedAt.set(other.id, this.time);
              this.crime('policeRammed', other.x, other.z);
            }
            // A real crash: once the car stops, the other driver gets out.
            if (other.driver === 'npc' && this.traffic.has(other.id) && !this.cableCars.has(other.id)) this.crashedDrivers.set(other.id, this.time + 1.2);
          }
        }
        if (aAlive && !a.alive) this.onVehicleDestroyed(a);
        if (bAlive && !b.alive) this.onVehicleDestroyed(b);
      }
    }
    // Vehicles vs pedestrians and the on-foot player.
    if (this.pedRunOverAt.size > 64) for (const [id, t] of this.pedRunOverAt) if (this.time - t > 2) this.pedRunOverAt.delete(id);
    for (const v of vs) {
      const sp = speed(v);
      if (sp < 2.5) continue;
      for (const p of this.peds) {
        if (!p.alive) continue;
        if (dist2(p.x, p.z, v.x, v.z) > 16) continue;
        for (const c of collisionCircles(v)) {
          if (dist2(p.x, p.z, c.x, c.z) > (c.r + PED_RADIUS) ** 2) continue;
          // Someone walking into the side of a car driving on (a truck pulling round the corner
          // of a crossing): brushed aside, not run over. Judged by how fast that part of the car
          // comes at them; the player's car keeps the plain speed rule.
          if (v !== pv) {
            const nx = p.x - c.x;
            const nz = p.z - c.z;
            const nd = Math.sqrt(nx * nx + nz * nz) || 1;
            if (((v.vx - p.vx) * nx + (v.vz - p.vz) * nz) / nd < SIDE_BRUSH_SPEED) {
              p.vx += (v.vx - p.vx) * 0.2 + (nx / nd) * 0.5;
              p.vz += (v.vz - p.vz) * 0.2 + (nz / nd) * 0.5;
              break;
            }
          }
          // One hit per person per second (it used to land every step they overlapped): a slow
          // nudge pushes them aside and hurts a little; a real hit sends them flying (down).
          const last = this.pedRunOverAt.get(p.id);
          if (last !== undefined && this.time - last < 1) {
            p.vx += (v.vx - p.vx) * 0.2;
            p.vz += (v.vz - p.vz) * 0.2;
            break;
          }
          this.pedRunOverAt.set(p.id, this.time);
          const killed = hurtPed(p, pedRunOverDamage(sp), v.vx * 0.7, v.vz * 0.7);
          if (!killed && sp > PED_KNOCKDOWN_SPEED) knockDownPed(p, 1.5 + sp * 0.12);
          if (v === pv) {
            this.lastPlayerHit.set(v.id, this.time);
            p.hurtByYouAt = this.time;
            p.hurtLimb = false;
            if (!killed) this.talk.react(p, 'hitByCar', PRIO.you, sp > PED_KNOCKDOWN_SPEED ? 2.5 : 0.4, 4);
            this.angerCrew(p);
            if (killed) {
              this.youKilled(p.id);
              this.lastVehicularKill = p.id;
              // Already counted as a hit a moment ago? The death replaces it rather than stacking.
              if (p.role !== 'cop' && this.recentlyHit.get(p.id) !== undefined && this.time - this.recentlyHit.get(p.id)! < 6) this.wanted.heat = Math.max(0, this.wanted.heat - CRIME_HEAT.pedHit * this.wanted.heatMult);
              this.crime(p.role === 'cop' ? 'policeKilled' : 'vehicularManslaughter', p.x, p.z, { byCar: true });
            } else if (this.time - (this.recentlyHit.get(p.id) ?? -99) > 6) {
              // One charge per person per incident (pushing someone along is one hit, not sixty).
              this.recentlyHit.set(p.id, this.time);
              this.crime(p.role === 'cop' ? 'assaultPolice' : 'pedHit', p.x, p.z, { victims: [p.id] });
            }
          }
          break;
        }
      }
      // Up on its bonnet or roof (or vaulting over it) it can't run you down.
      if (v !== pv && this.playerOnFoot && !this.death && this.mode.mode === 'onFoot' && this.player.y < v.y + beltLine(v.spec) - 0.1) {
        for (const c of collisionCircles(v)) {
          if (dist2(this.px, this.pz, c.x, c.z) > (c.r + 0.45) ** 2) continue;
          // Getting hit by a car hurts and you go flying, but one hit never kills you outright: the
          // contact counts once per car per second (it used to land again every step it overlapped).
          if (this.time - (this.runOverAt.get(v.id) ?? -99) < 1) break;
          this.runOverAt.set(v.id, this.time);
          this.hurtPlayer(runOverDamage(sp, this.player.health), { x: v.x, z: v.z, cause: 'car' });
          knockDown(this.player, v.vx * 0.7, v.vz * 0.7, Math.min(7, sp * 0.35), sp > 6 ? 1.8 : 0.9);
          if (v.driver === 'npc') {
            const b = this.traffic.get(v.id);
            if (b) b.panic = 6;
          }
          break;
        }
      }
    }
    void dt;
  }

  /** People in the road in front of a horn that's just started look round and step aside (on the pavement: a glance). */
  private reactToHorns(): void {
    const pv = this.playerVehicle;
    for (const h of this.honks) {
      // Traffic horns are listed on their onset; the player's every step H is held, so react on the press.
      if (pv && h.vehicleId === pv.id && !this.hornEdge) continue;
      const v = this.vehicleById(h.vehicleId)!;
      const f = forward(v.heading);
      for (const p of this.peds) {
        if (!p.alive || p.role !== 'civ' || p.fixed || p.mode === 'cower' || p.mode === 'fight' || p.swimming) continue;
        const rx = p.x - v.x;
        const rz = p.z - v.z;
        const ahead = rx * f.x + rz * f.z;
        if (ahead < 0 || ahead > HORN_REACH) continue;
        const lat = rx * f.z - rz * f.x;
        if (Math.abs(lat) > v.spec.width / 2 + 2) continue;
        // Look round at the noise.
        p.heading = Math.atan2(-rx, -rz);
        if (this.city.isOnRoad(p.x, p.z)) {
          // In the road: step aside, out of the car's path.
          if (p.dodgeT === undefined) {
            p.dodgeT = this.rng.range(0.2, 0.5);
            const side = lat >= 0 ? 1 : -1;
            p.dodgeX = f.z * side;
            p.dodgeZ = -f.x * side;
          }
        } else if (p.mode === 'walk' || p.mode === 'idle') {
          // On the pavement: a glance (a second's pause) and on their way.
          p.mode = 'idle';
          p.timer = Math.max(p.timer, 1);
        }
        if (pv && h.vehicleId === pv.id && Math.abs(lat) < v.spec.width / 2 + 1.2) this.talk.react(p, 'honkedAt', PRIO.you, 0.5);
      }
    }
  }

  private readonly vehicleGrid = new VehicleGrid();
  private readonly crowdGrid = new CrowdGrid();
  /** City solids as foot-collision boxes (made once per solid, on first contact). */
  private readonly solidBoxes = new WeakMap<Solid, FootBox>();

  /**
   * What the player on foot collides with (footCollision.ts): building solids (walls, furniture,
   * low walls, fences), vehicles (body + cabin boxes), low street furniture (planters, benches)
   * and, as circles, poles and trees. Vaulting and standing on things use the same boxes.
   */
  readonly footWorld: FootWorld = {
    boxes: (x, z, r, fn) => {
      const y = this.player.y;
      this.city.forEachSolidNear(x, z, r, y - 3, y + 4, (s) => {
        let b = this.solidBoxes.get(s);
        if (!b) {
          const a = s.box;
          // heading 0: the box's width (hw) runs along x, its length (hl) along z.
          b = { x: (a.minX + a.maxX) / 2, z: (a.minZ + a.maxZ) / 2, heading: 0, hw: (a.maxX - a.minX) / 2, hl: (a.maxZ - a.minZ) / 2, y0: s.minY, y1: s.maxY, kind: 'solid', id: s.building };
          this.solidBoxes.set(s, b);
        }
        fn(b);
      });
      this.vehicleGrid.forEachBox(x, z, r, fn);
      this.streetProps.footBoxes(x, z, r, fn);
      // Up on a roof: the plant, tanks, parapets... (roofProps.ts; the renderer draws the same layout).
      if (y > this.city.groundHeight(x, z) + 3) this.roofProps.footBoxes(x, z, r, y - 3, y + 4, fn);
    },
    ground: (x, z, y) => this.city.surfaceAt(x, z, y),
    poles: (x, z, r) => {
      if (this.player.y > this.city.groundHeight(x, z) + 1.5) return { x, z };
      // Poles and trees, then hedges and bushes (foliage.ts).
      const q = this.streetProps.pushOut(x, z, r, true);
      return this.foliage.pushOut(q.x, q.z, r);
    },
    indoors: (x, z) => this.city.buildingAt(x, z) >= 0,
    clamp: (x, z, r) => this.city.clampToBounds(x, z, r),
  };
  private crowdBodies: PedState[] = [];
  private crowdR: number[] = [];
  private crowdW: number[] = [];

  /**
   * Nobody walks through a car or another person: everyone on foot is pushed out of every
   * vehicle (parked and slow ones too: no damage, that's the run-over path above), and people
   * keep a little apart (soft, with a step to the right when walking into someone).
   */
  private stepContacts(dt: number): void {
    const pv = this.playerVehicle;
    this.vehicleGrid.build(this.vehicles, (v) => v === pv);
    const p = this.player;
    const playerFree = this.mode.mode === 'onFoot' && !this.riding && !this.metro && !this.climbing && !this.death;
    if (playerFree && !p.vault) this.vehicleGrid.pushOut(p, PLAYER_RADIUS, p.swimming);
    const bodies = this.crowdBodies;
    const R = this.crowdR;
    const W = this.crowdW;
    bodies.length = 0;
    R.length = 0;
    W.length = 0;
    if (playerFree) {
      bodies.push(p as unknown as PedState);
      R.push(PLAYER_RADIUS);
      W.push(0.35);
    }
    for (const q of this.peds) {
      if (!q.alive) continue;
      // Running back to their own car to get in: let them reach the door.
      if (q.role === 'cop' && this.copCar.has(q.id) && this.police.get(this.copCar.get(q.id)!)?.recall) continue;
      this.vehicleGrid.pushOut(q, PED_RADIUS, q.swimming);
      bodies.push(q);
      R.push(PED_RADIUS);
      W.push(q.fixed ? 0 : 1);
    }
    this.crowdGrid.separate(bodies, R, W, dt);
  }

  /**
   * Keep the search going: track where the player was last seen, check off
   * points as units reach them, and hand out new ones.
   */
  private stepSearch(dt: number): void {
    const st = this.searchState;
    if (this.liveFix || this.wanted.stars === 0) {
      const vel = this.playerVelocity();
      st.lastX = this.px;
      st.lastZ = this.pz;
      st.lastVx = vel.vx;
      st.lastVz = vel.vz;
      st.lostFor = 0;
      const high = this.playerUpHigh();
      st.building = high ? -1 : this.buildingNearPlayer();
      st.roof = high ? (this.climbing?.esc.building ?? this.city.buildingAt(this.px, this.pz)) : -1;
      if (this.wanted.stars === 0 || this.liveFix) this.search.reset();
      return;
    }
    // A report gives a fresh last-known position.
    if (dist(this.knownX, this.knownZ, st.lastX, st.lastZ) > 1 && st.lostFor > 0.5 && this.knownUpdatedAt > this.time - dt * 1.5) {
      st.lastX = this.knownX;
      st.lastZ = this.knownZ;
      st.lastVx = this.reportVel.vx;
      st.lastVz = this.reportVel.vz;
      st.lostFor = 0;
    }
    st.lostFor += dt;
    const stars = this.wanted.stars;
    // 3+ stars: lost near buildings, they raid the likely ones one after another (SWAT teams from 4).
    this.raidTimer -= dt;
    if (this.raidTimer <= 0) {
      this.raidTimer = 1;
      if (stars >= RAID_STARS) {
        this.search.updateRaids(st, stars, this.time);
        this.sendRaidTeams(stars);
      }
    }
    for (const [id, u] of this.police) {
      if (u.mode !== 'search' || u.crewOut) continue;
      const v = this.vehicleById(id);
      if (!v) continue;
      if (u.taskKind === 'raid') {
        // On the way to (or parked outside) a raid: it keeps that job until the raid is over.
        const b = u.taskKey ? parseInt(u.taskKey.slice(1), 10) : -1;
        if (this.search.raids.some((r) => r.building === b)) continue;
        u.taskDone = true;
        u.taskKey = null;
      }
      if (u.taskDone && u.taskKey) this.search.markChecked(u.taskKey, this.time);
      if (!u.taskKey || u.taskDone) {
        const p = this.search.assign(id, v.x, v.z, st, stars, false, this.time);
        const c = searchCentre(st);
        u.taskKey = p ? p.key : null;
        u.taskKind = p ? p.kind : null;
        u.searchX = p ? p.x : c.x;
        u.searchZ = p ? p.z : c.z;
        u.taskDone = false;
        u.holdT = 0;
        u.route = null;
      }
    }
    // Lost them going into a building: nearby crews get out and go in after them.
    if (st.building !== undefined && st.building >= 0 && st.lostFor < 150) {
      const d = this.city.buildings[st.building].door;
      for (const [id, u] of this.police) {
        if (u.crewOut || u.mode === 'leave' || u.mode === 'roadblock' || u.mode === 'patrol') continue;
        const v = this.vehicleById(id);
        if (!v || !v.alive || dist(v.x, v.z, d.x, d.z) > 45 || speed(v) > 6) continue;
        this.dismountCrew(u, v);
      }
    }
    // Officers on foot check alleys, courtyards and doorways.
    for (const p of this.peds) {
      if (p.role !== 'cop' || !p.alive || this.copsSeeing.has(p.id)) continue;
      const arrived = p.coverX !== undefined && p.coverZ !== undefined && dist(p.x, p.z, p.coverX, p.coverZ) < 1.8;
      // Watching the foot of a fire escape: they stay put (nobody comes down that ladder unseen).
      if (arrived && st.roof !== undefined && st.roof >= 0 && (this.footTasks.get(p.id) ?? '').startsWith('l')) continue;
      if (p.coverX === undefined || arrived) {
        if (arrived) this.search.markChecked(this.footTasks.get(p.id) ?? '', this.time);
        const t = this.search.assign(100000 + p.id, p.x, p.z, st, stars, true, this.time);
        if (t) {
          p.coverX = t.x;
          p.coverZ = t.z;
          this.footTasks.set(p.id, t.key);
        } else {
          const c = searchCentre(st);
          p.coverX = c.x;
          p.coverZ = c.z;
        }
      }
    }
  }

  private footTasks = new Map<number, string>();
  private raidTimer = 0;

  /**
   * Every raid needs a team: officers on foot already at the door, or a car sent there whose crew goes in
   * (a SWAT truck first from RAID_SWAT_STARS).
   */
  private sendRaidTeams(stars: number): void {
    for (const r of this.search.raids) {
      const key = `R${r.building}`;
      let manned = false;
      for (const u of this.police.values()) if (u.taskKey === key) manned = true;
      if (manned) continue;
      const door = this.city.buildings[r.building].door;
      let onFoot = 0;
      for (const p of this.peds) if (p.role === 'cop' && p.alive && dist(p.x, p.z, door.x, door.z) < 45) onFoot++;
      if (onFoot >= 2) continue;
      let best: PoliceUnit | null = null;
      let bestScore = Infinity;
      for (const [id, u] of this.police) {
        if (u.mode !== 'search' || u.crewOut || u.taskKind === 'raid') continue;
        const v = this.vehicleById(id);
        if (!v || !v.alive) continue;
        const d = dist(v.x, v.z, door.x, door.z);
        if (d > 700) continue;
        const score = d - (stars >= RAID_SWAT_STARS && v.spec.kind === 'swat' ? 250 : 0);
        if (score < bestScore) {
          bestScore = score;
          best = u;
        }
      }
      if (!best) continue;
      const at = this.search.raidStaging(r.building);
      this.search.release(best.vehicleId);
      best.taskKey = key;
      best.taskKind = 'raid';
      best.searchX = at.x;
      best.searchZ = at.z;
      best.taskDone = false;
      best.holdT = 0;
      best.route = null;
    }
  }

  /** Officer on foot -> the police car they got out of. */
  readonly copCar = new Map<number, number>();
  playerStoppedFor = 0;

  /**
   * The suspect drove off while the crew was out: they run back, get in and
   * carry on the chase. Officers who strayed too far stay on foot.
   */
  private stepRecall(u: PoliceUnit, v: VehicleState): void {
    const crew = this.peds.filter((p) => p.alive && this.copCar.get(p.id) === v.id);
    if (!u.recall) {
      // (Out against a tank with launchers: only once it's well off.)
      const tank = this.inTank();
      const fled = this.wanted.stars > 0 && !this.playerOnFoot && this.playerSpeed() > (tank ? 2 : 6) && dist(v.x, v.z, this.px, this.pz) > (tank ? TANK_RECALL : 15);
      if (!fled && crew.length > 0) return;
      u.recall = true;
    }
    for (const p of crew) {
      const d = dist(p.x, p.z, v.x, v.z);
      if (d > 45) this.copCar.delete(p.id); // too far: carries on on foot
      else if (d < 2.4) {
        this.copCar.delete(p.id);
        this.peds = this.peds.filter((q) => q !== p); // back in the car
        this.boarded.set(v.id, (this.boarded.get(v.id) ?? 0) + 1);
      }
    }
    if (!this.peds.some((p) => p.alive && this.copCar.get(p.id) === v.id)) {
      const back = this.boarded.get(v.id) ?? 0;
      this.boarded.delete(v.id);
      if (back === 0) {
        // Nobody came back (dead, or carried on on foot): the car stands there empty.
        this.abandonPoliceVehicle(v);
        return;
      }
      u.crewOut = false;
      u.recall = false;
      u.route = null;
    }
  }

  /** Officers who got back into each police car since its crew got out. */
  private boarded = new Map<number, number>();
  /** When each officer got out of a car (sim time): a crew just out stays a while at 0 stars. */
  private copOutAt = new Map<number, number>();

  /** The crew gets out (two officers, dressed for the unit they came in). */
  private dismountCrew(u: PoliceUnit, v: VehicleState): void {
    if (u.crewOut) return;
    u.crewOut = true;
    this.boarded.delete(v.id);
    u.recall = false;
    for (const id of [...this.copCar.keys()]) if (!this.peds.some((p) => p.id === id)) this.copCar.delete(id);
    for (const id of [...this.copOutAt.keys()]) if (!this.peds.some((p) => p.id === id)) this.copOutAt.delete(id);
    const l = right(v.heading);
    for (const side of [-1, 1]) {
      const cop = this.spawnPed(v.x + l.x * side * 1.8, v.z + l.z * side * 1.8, 'cop');
      cop.heading = v.heading;
      this.copCar.set(cop.id, v.id);
      this.copOutAt.set(cop.id, this.time);
      // SWAT in black, soldiers in olive; both better protected.
      if (v.spec.kind === 'swat') {
        cop.shirt = 0x1f2937;
        cop.pants = 0x111827;
        cop.health = 130;
        cop.gun = 'rifle';
      } else if (v.spec.kind === 'guard') {
        cop.shirt = 0x4b5320;
        cop.pants = 0x3b4220;
        cop.health = 140;
        cop.gun = 'rifle';
      }
      // Against a tank at 5+ stars one of each SWAT / Guard crew carries an anti-tank launcher.
      if (side === -1 && (v.spec.kind === 'swat' || v.spec.kind === 'guard') && this.wanted.stars >= TANK_LAUNCHER_STARS && this.inTank()) cop.launcher = true;
    }
  }

  /** The building the player is in, or right at the door of (-1 if none). */
  private buildingNearPlayer(): number {
    const b = this.city.buildingAt(this.px, this.pz);
    if (b >= 0) return b;
    let best = -1;
    let bd = 7;
    for (const l of this.city.buildings.keys()) {
      const d = this.city.buildings[l].door;
      const dd = dist(d.x, d.z, this.px, this.pz);
      if (dd < bd) {
        bd = dd;
        best = l;
      }
    }
    return best;
  }

  /** Sim time when knownX/knownZ last changed through a report. */
  private knownUpdatedAt = -99;

  /** Centre of the current police search area (for the HUD / minimap). */
  searchCentre(): { x: number; z: number } {
    return this.liveFix ? { x: this.px, z: this.pz } : searchCentre(this.searchState);
  }

  /**
   * Occupants feel crashes. The jolt is the car's change of velocity in the
   * impact: big ones injure you, a massive frontal hit (or any real hit on a
   * motorbike) throws you out of the vehicle.
   */
  private stepCrashInjuries(): void {
    for (const v of this.vehicles) {
      // A jet ski rider has no more around them than a motorbike rider (thrown into the water).
      const bike = isBike(v.spec) || v.spec.kind === 'jetski';
      if (v.jolt < (bike ? RIDER_HURT_JOLT : 6)) continue;
      if (v === this.playerVehicle && !this.death) {
        // Seatbelts and airbags: a bad crash hurts a lot, but one hit only kills at truly huge speeds.
        // In a car only a real high-speed crash hurts you (a ~50 km/h change of speed or more).
        // A rider has none of that: no cap, and a real hit throws you off (rider.ts).
        const hurt = bike ? riderCrashHurt(v.jolt) : Math.min((v.jolt - CRASH_HURT_JOLT) * 2.6, PLAYER_MAX_HEALTH * (v.jolt > 38 ? 0.95 : 0.55));
        if (hurt > 0) this.hurtPlayer(hurt, { cause: 'crash' });
        if (v.jolt > 9) this.effectsShake = Math.max(this.effectsShake, Math.min(1, v.jolt / 25));
        const eject = bike ? riderThrown(v.jolt) : v.jolt > 24 && v.joltZone === 'front';
        if (eject) this.ejectPlayer(v);
      } else if (bike && this.occupied(v)) {
        if (riderThrown(v.jolt)) this.throwRider(v);
        else {
          v.occupantHealth -= riderCrashHurt(v.jolt);
          // Knocks too small to throw them off still add up: on no health they come off, dead.
          if (v.occupantHealth <= 0) this.throwRider(v, true);
        }
      } else if (this.occupied(v) || this.hasPassenger(v)) {
        const hurt = Math.max(0, v.jolt - 9) * 4;
        // The passenger takes the same knock (deadPassengers: a body in the seat, yours if you caused it).
        if (hurt > 0 && this.hasPassenger(v)) {
          const hp = (this.passengerHealth.get(v.id) ?? 100) - hurt;
          this.passengerHealth.set(v.id, hp);
          if (hp <= 0) this.passengerDies(v, this.time - (this.lastPlayerHit.get(v.id) ?? -99) < 3, true);
        }
        if (this.occupied(v)) {
          v.occupantHealth -= hurt;
          if (v.occupantHealth <= 0) this.killDriverInCrash(v);
        }
      }
    }
  }

  /**
   * The front passenger dies in their seat (a crash, a fire, a blast that wasn't a bullet). Your
   * killing if `blame` (`byCar`: a killing with a car, not a gunman).
   */
  private passengerDies(v: VehicleState, blame: boolean, byCar: boolean): void {
    if (this.deadPassengers.has(v.id)) return;
    const cop = v.driver === 'police';
    this.deadPassengers.add(v.id);
    if (!blame) return;
    this.youKilled(passengerKillKey(v.id));
    this.crime(cop ? 'policeKilled' : byCar ? 'vehicularManslaughter' : 'pedKilled', v.x, v.z, { seatVehicle: v.id, byCar });
  }

  /** Camera shake request for the renderer (crashes). */
  effectsShake = 0;

  /**
   * An NPC rider comes off the bike in a crash: they land beside it, hurt as if a
   * car had hit them on foot (it may kill them), and the bike slides on riderless.
   */
  private throwRider(v: VehicleState, fatal = false): void {
    const cop = v.driver === 'police';
    this.traffic.delete(v.id);
    this.police.delete(v.id);
    v.driver = 'none';
    v.siren = false;
    this.keyed.add(v.id);
    const sp = speed(v);
    const d = sp > 0.5 ? { x: v.vx / sp, z: v.vz / sp } : forward(v.heading);
    const p = this.spawnPed(v.x + d.x * 1.2, v.z + d.z * 1.2, cop ? 'cop' : 'civ');
    if (!cop) this.owners.set(v.id, p.id);
    p.armed = false;
    const killed = hurtPed(p, fatal ? p.health + 1 : npcRiderHurt(v.jolt), d.x * v.jolt * 0.6, d.z * v.jolt * 0.6);
    if (!killed) scare(p, v.x, v.z, 1, 14);
    // If you knocked them off, it's on you (with a car: not a gunman).
    if (this.time - (this.lastPlayerHit.get(v.id) ?? -99) < 3) {
      if (killed) {
        this.youKilled(p.id);
        this.lastVehicularKill = p.id;
        this.crime(cop ? 'policeKilled' : 'vehicularManslaughter', p.x, p.z, { byCar: true });
      } else {
        if (!cop) this.recentlyHit.set(p.id, this.time);
        this.crime(cop ? 'assaultPolice' : 'pedHit', p.x, p.z, { victims: [p.id], byCar: true });
      }
    }
  }

  /**
   * A bike crawling through the sand dug in and went over (vehicle.ts roughGround): the rider
   * is put down beside it, a little bruised. Nobody's fault, no crime.
   */
  /** A car on its side or roof (rollover.ts): the player crawls out with F, NPC drivers crawl out on their own. */
  private overturned(v: VehicleState, _dt: number): void {
    if (v === this.playerVehicle) {
      // Once, on the step it comes to rest (overturnedFor is 0 then and dt the step after: both used to say it).
      if (v.overturnedFor === 0) this.notify(Math.abs(v.tip) > 2 ? 'On the roof. F to crawl out' : 'On its side. F to crawl out');
      return;
    }
    if (this.occupied(v) && v.overturnedFor > 1.5 && speed(v) < 1) this.bikeWentOver(v);
  }

  private bikeWentOver(v: VehicleState): void {
    const r = right(v.heading);
    if (v === this.playerVehicle && !this.death) {
      const p = this.player;
      v.driver = 'none';
      this.mode = initialModeState();
      p.x = v.x + r.x * 1.0;
      p.z = v.z + r.z * 1.0;
      p.y = v.y + 0.4;
      knockDown(p, r.x * 1.5, r.z * 1.5, 1.5, 1.2);
      this.hurtPlayer(3);
      this.notify('The bike went over in the sand');
    } else if (this.occupied(v)) {
      this.traffic.delete(v.id);
      this.police.delete(v.id);
      const cop = v.driver === 'police';
      v.driver = 'none';
      v.siren = false;
      this.keyed.add(v.id);
      const off = v.spec.width / 2 + 0.5;
      const ped = this.spawnPed(v.x + r.x * off, v.z + r.z * off, cop ? 'cop' : 'civ');
      if (!cop) this.owners.set(v.id, ped.id);
      ped.armed = false;
    }
  }

  private ejectPlayer(v: VehicleState): void {
    const p = this.player;
    v.driver = 'none';
    this.mode = initialModeState();
    // Off a bike (or a jet ski) you fly the way it was going (a side hit sends you sideways).
    const rider = isBike(v.spec) || v.spec.kind === 'jetski';
    const sp = speed(v);
    const f = rider && sp > 0.5 ? { x: v.vx / sp, z: v.vz / sp } : forward(v.heading);
    // A rider lands beside the bike; a driver goes out through the windscreen.
    const r = right(v.heading);
    const off = rider ? { x: r.x * 1.1, z: r.z * 1.1 } : { x: f.x * (v.spec.length / 2 + 0.6), z: f.z * (v.spec.length / 2 + 0.6) };
    p.x = v.x + off.x;
    p.z = v.z + off.z;
    p.y = v.y + 1.2;
    // You keep going at the speed the car was doing before the hit.
    const before = Math.max(8, v.jolt * 0.8);
    knockDown(p, f.x * before, f.z * before, 5, 2.5);
    this.notify(v.spec.body === 'bike' ? 'Thrown off the bike!' : v.spec.kind === 'jetski' ? 'Thrown into the water!' : 'Thrown through the windshield!');
  }

  private killDriverInCrash(v: VehicleState): void {
    const cop = v.driver === 'police';
    v.deadDriver = cop ? 'cop' : 'civ';
    this.keyed.add(v.id);
    this.traffic.delete(v.id);
    this.police.delete(v.id);
    v.driver = 'none';
    v.siren = false;
    // If you caused it, it's on you (a killing with a car: not a gunman).
    if (this.time - (this.lastPlayerHit.get(v.id) ?? -99) < 3) {
      this.youKilled(seatBodyKey(v.id));
      this.crime(cop ? 'policeKilled' : 'vehicularManslaughter', v.x, v.z, { byCar: true, seatVehicle: v.id, vehicleId: this.mode.vehicleId ?? undefined });
    }
  }

  private stepPerception(dt: number): void {
    this.gunfireTimer -= dt;
    this.perceptionTimer -= dt;
    if (this.perceptionTimer <= 0) {
      this.perceptionTimer = 0.15;
      const sees = this.computePoliceSight() && !this.death;
      if (this.wanted.stars >= CITYWIDE_STARS) this.anonymous = false; // your face is on every screen in the city
      if (sees && this.anonymous && this.wanted.stars > 0 && this.givingYourselfAway()) {
        this.anonymous = false;
        this.describedThisChase = true;
        this.notify("An officer clocked you: that's the suspect!");
      }
      this.liveFix = sees && this.wanted.stars > 0 && !this.anonymous;
    }
    if (this.liveFix) {
      this.knownX = this.px;
      this.knownZ = this.pz;
      this.lastFixAt = this.time;
    }
    if (!this.death) {
      const c = this.searchCentre();
      // From five stars there's no area to leave: the whole city is looking.
      const outside = this.wanted.stars > 0 && this.wanted.stars < CITYWIDE_STARS && dist(this.px, this.pz, c.x, c.z) > this.searchRadius() * 1.1;
      const inside = this.city.buildingAt(this.px, this.pz);
      const holedUp = !outside && !this.liveFix && !this.playerUpHigh()
        && ((this.wanted.stars >= RAID_STARS && this.search.inRaidReach(inside, this.searchState, this.wanted.stars, this.time))
          || this.sweptBuilding(inside));
      this.wanted.update(dt, this.liveFix, this.policeSearchingArea(), outside, holedUp);
      const clean = stepHotCash(this.hotCash, this.wanted.stars, dt);
      if (clean > 0) this.addCash(clean, 'The heat is off: the money is yours');
    }

    const stars = this.wanted.stars;
    for (const u of this.police.values()) {
      if (u.mode === 'leave' || u.mode === 'roadblock') continue;
      // On its way to set up a roadblock: a live fix doesn't call it back into the chase (it used to,
      // the moment it pulled out, so roadblocks, which are only ordered with a live fix, never formed).
      if (stars > 0 && u.mode === 'respond' && u.roadblockAt) continue;
      if (stars === 0) {
        if (u.mode !== 'patrol' && u.mode !== 'respond' && u.mode !== 'stop' && u.mode !== 'escort') u.mode = 'leave';
        continue;
      }
      if (this.liveFix) u.mode = 'pursue';
      else if (u.mode === 'pursue' && this.time - this.lastFixAt < HOT_PURSUIT) continue; // keep after them where they were heading
      else if (u.mode === 'pursue' || u.mode === 'patrol' || u.mode === 'respond' || u.mode === 'stop') {
        u.mode = 'search';
        u.taskKey = null;
      }
    }
    this.stepRoofWatch();
    this.stepPulledOver();
    this.stepSearch(dt);
    // A tank isn't hiding in an alley: every car out looking for one heads for the last place it was
    // reported (or heard firing), not a search pattern.
    if (stars >= 4 && !this.liveFix && this.inTank()) {
      for (const u of this.police.values()) {
        if (u.mode !== 'search' || u.crewOut) continue;
        u.searchX = this.knownX;
        u.searchZ = this.knownZ;
        u.taskKind = null;
      }
    }

    // Witnesses and CCTV.
    const reports = this.detection.update(dt, {
      pedSeesPlayer: (id) => {
        const p = this.peds.find((q) => q.id === id);
        return p && !this.death ? this.civSees(p, true) : -1;
      },
      pedAlive: (id) => this.peds.some((q) => q.id === id && q.alive),
      pedIntimidated: (id) => this.intimidated.has(id),
      cameraAlive: (id) => id === ALARM_CAMERA || (this.cameras[id]?.alive ?? false),
    });
    for (const r of reports) if (!this.death) this.applyReport(r);
    // Sync ped behaviour with witness state.
    for (const p of this.peds) {
      if (p.role !== 'civ' || !p.alive) continue;
      const w = this.detection.witnesses.get(p.id);
      // Busy fighting or frozen with hands up: they can still identify you and report it afterwards.
      if (p.mode === 'fight' || (p.mode === 'cower' && p.timer > 0)) continue;
      if (w) {
        if (w.state === 'noticing') {
          p.mode = 'watch';
          p.threatX = this.px;
          p.threatZ = this.pz;
        } else if (w.state === 'fleeing') {
          // Running (or cowering) until they're out of your sight; no phone yet.
          if (p.mode !== 'flee' && p.mode !== 'cower') {
            p.mode = 'flee';
            p.threatX = this.px;
            p.threatZ = this.pz;
            this.sendToCover(p, this.px, this.pz);
          }
          p.timer = Math.max(p.timer, 2);
        } else if (p.mode !== 'call' && p.mode !== 'cower') {
          p.mode = 'call';
          p.timer = 999;
          p.threatX = this.px;
          p.threatZ = this.pz;
          // (a sighting caller's side of the doorway is their own roll: no draw on the main stream)
          this.sendToCover(p, this.px, this.pz, w.sighting && !w.incidents.length ? (fugitiveRoll(p.id, this.city.seed, ROLL_SIDE) < 0.5 ? 1 : -1) : undefined);
        }
      } else if (p.mode === 'watch' || p.mode === 'call') {
        scare(p, p.threatX, p.threatZ, 1);
        if (p.mode === 'watch' || p.mode === 'call') {
          p.mode = 'flee';
          // (A mugging victim who's just phoned it in stays hidden as long as they meant to.)
          p.timer = Math.max(6, (p.hideUntil ?? 0) - this.time);
        }
      }
    }
  }

  /** Catalogue for the shop the player is standing in (empty if none). */
  /** You asked the clerk: the shop menu is open (closes when you walk off or draw a gun). */
  shopOpen = false;

  /** Places with a clerk who sells things. */
  sellsHere(l: GameLocation | null): boolean {
    return !!l && (l.kind === 'store' || l.kind === 'gunstore' || l.kind === 'dealership' || l.kind === 'tackle' || l.kind === 'pawn' || l.kind === 'fishmarket' || l.kind === 'boutique');
  }

  shopEntries(): ShopEntry[] {
    const l = this.nearLocation;
    if (!l || !this.shopOpen || this.mode.mode !== 'onFoot' || !this.isOpen(l.kind)) return [];
    if (l.kind === 'pawn') return [...this.sellEntries('pawn'), ...pawnStock(this.city.buildings.indexOf(l.building), Math.floor(this.time / DAY_LENGTH))];
    if (l.kind === 'boutique') return OUTFITS.map((o) => ({ id: `outfit:${o.id}`, label: `${o.label}${o.id === this.outfit ? ' (wearing)' : ''}`, price: o.price, detail: o.detail }));
    if (l.kind === 'fishmarket') {
      const sell = this.sellEntries('fishmonger');
      return sell.length ? sell : [{ id: 'none', label: 'Nothing to sell', price: 0, detail: 'Bring fish: rods and bait at any bait & tackle shop', sell: true }];
    }
    return shopEntries(l.kind, l.name);
  }

  // ------------------------------------------------------------ fishing

  /** Your line in the water (fishing.ts): casting (holding E), waiting, or a bite to strike at. */
  fishing: { phase: 'cast' | 'wait' | 'bite'; t: number; x: number; z: number; water: WaterKind; bait: BaitKind | null } | null = null;
  private fishHold = 0;
  private fishPrevE = false;
  private readonly fishRng: Rng;

  /** Which water is in front of you within casting reach (null if none, or you're not on dry ground above it). */
  fishableWater(): WaterKind | null {
    const p = this.player;
    if (this.mode.mode !== 'onFoot' || this.riding || this.metro || this.climbing || p.swimming || this.death) return null;
    const f = forward(p.heading);
    for (const reach of [CAST_REACH, CAST_REACH + 2]) {
      const x = p.x + f.x * reach;
      const z = p.z + f.z * reach;
      const lvl = this.city.waterLevelAt(x, z);
      if (lvl === null || this.city.isBridge(x, z) || p.y - lvl > 9) continue;
      const w = this.city.waterAt(x, z);
      return w ? w.kind : 'sea';
    }
    return null;
  }

  private stepFishing(input: InputFrame, dt: number): void {
    const p = this.player;
    const press = input.rob && !this.fishPrevE;
    this.fishPrevE = input.rob;
    const fsh = this.fishing;
    if (fsh) {
      // Walking off, drawing a gun or getting into anything reels the line in.
      if (this.mode.mode !== 'onFoot' || this.gunDrawn() || p.swimming || dist(p.x, p.z, fsh.x, fsh.z) > 1.5 || this.death) {
        this.fishing = null;
        return;
      }
      fsh.t -= dt;
      if (fsh.phase === 'cast') {
        if (!input.rob) this.fishing = null;
        else if (fsh.t <= 0) {
          fsh.phase = 'wait';
          fsh.t = biteDelay(this.fishRng.next(), fsh.bait);
        }
        return;
      }
      if (fsh.phase === 'wait') {
        if (press) {
          this.notify('You reel in. Nothing yet');
          this.fishing = null;
        } else if (fsh.t <= 0) {
          fsh.phase = 'bite';
          fsh.t = BITE_WINDOW;
          this.notify('Something is biting! Press E');
          this.bus.emit('fishBite', { x: fsh.x, z: fsh.z });
        }
        return;
      }
      // A bite: strike now or it's gone (and so is the bait, sometimes).
      if (press) {
        const id = rollCatch(this.fishRng.next(), fsh.water, this.hour, fsh.bait);
        this.useBait(fsh.bait);
        const c = CATCHES[id];
        // Into the backpack; too heavy and it goes back (fish) or stays on the bottom.
        if (!this.receive(id, 1, false)) this.packFull(c.kind === 'fish' ? `Caught a ${c.label}, but you let it go` : `Fished up a ${c.label}, but you leave it`);
        else this.notify(c.kind === 'fish' ? `Caught a ${c.label}!` : c.kind === 'valuable' ? `You fished up a ${c.label}! That's worth something` : `${c.label}. Great`);
        this.bus.emit('fishCaught', { id, x: fsh.x, z: fsh.z });
        this.fishing = null;
      } else if (fsh.t <= 0) {
        if (this.fishRng.chance(0.5)) this.useBait(fsh.bait);
        this.notify('It got away');
        this.fishing = null;
      }
      return;
    }
    // Hold E facing the water with a rod and no gun out to cast.
    if (!hasItem(p, 'rod') || !input.rob || this.gunDrawn() || this.nearLocation || this.nearLoot || this.nearMachine || this.nearLadder || this.nearService || this.nearPump || this.nearBed) {
      this.fishHold = 0;
      return;
    }
    const water = this.fishableWater();
    if (!water) {
      this.fishHold = 0;
      return;
    }
    this.fishHold += dt;
    if (this.fishHold < CAST_HOLD) return;
    this.fishHold = 0;
    const bait = pickBait(water, countOf(p.pack, 'worms'), countOf(p.pack, 'lures'));
    if (!bait) this.notify('No bait on the hook: fish will mostly ignore it');
    this.fishing = { phase: 'cast', t: 0.4, x: p.x, z: p.z, water, bait };
  }

  private useBait(b: BaitKind | null): void {
    if (b) takeFromPack(this.player, b, 1);
  }

  /** Eat a catch from your backpack: fish fill you up; anything else isn't food. */
  eat(id: CatchId): boolean {
    const c = CATCHES[id];
    if (!c || c.food <= 0) {
      this.notify(`You can't eat a ${c ? c.label : 'that'}`);
      return false;
    }
    return this.useFromPack(id);
  }

  /** What this buyer would pay for what's in your bag, one row per kind of thing (sells them all). */
  private sellEntries(buyer: 'pawn' | 'fishmonger'): ShopEntry[] {
    const out: ShopEntry[] = [];
    for (const [cid, n] of catchesIn(this.player.pack)) {
      const id = cid as CatchId;
      const each = sellPrice(id, buyer);
      if (n <= 0 || (buyer === 'fishmonger' && each <= 0)) continue;
      out.push({ id: `sell:${id}`, label: `Sell ${CATCHES[id].label} x${n}`, price: each * n, detail: `$${each} each`, sell: true });
    }
    if (buyer === 'pawn') {
      for (const id of STOLEN) {
        const n = countOf(this.player.pack, id);
        if (n <= 0) continue;
        const label = itemSpec(id)?.label ?? id;
        if (pawnTakes(id, this.goodsHot(id))) out.push({ id: `sell:${id}`, label: `Sell ${label} x${n}`, price: pawnEach(id) * n, detail: `$${pawnEach(id)} each`, sell: true });
        else out.push({ id: 'none', label: `${label} x${n}`, price: 0, detail: id === 'jewellery' ? '"We don\'t handle that. Try a fence."' : '"Too hot. Come back when it\'s cooled off."', sell: true });
      }
    }
    return out;
  }

  shopPageEntries(): { entries: ShopEntry[]; page: number; pages: number } {
    const all = this.shopEntries();
    const pages = pageCount(all);
    const page = ((this.shopPage % pages) + pages) % pages;
    return { entries: pageOf(all, page), page, pages };
  }

  inShopMenu(): boolean {
    return this.shopEntries().length > 0 || this.lockerOpen;
  }

  /**
   * Buy (or sell) one catalogue row by its id, as the shop screen's row / digit does (src/ui/shopScreen.ts):
   * the same rules as a number key at the counter (shop open, nobody sells to the wanted, cash, room).
   * Returns false if no such row is on offer here now.
   */
  shopBuy(id: string): boolean {
    const l = this.nearLocation;
    const item = this.shopEntries().find((e) => e.id === id);
    if (!l || !item || id === 'none') return false;
    this.buyAt(item, l);
    return true;
  }

  /** Buy over the counter; a sale made, the clerk says thanks (a bank line). */
  private buyAt(item: ShopEntry, l: GameLocation): void {
    const cash = this.cash;
    this.buy(item, l);
    if (this.cash >= cash) return;
    const id = this.clerksIn(l.building)[0];
    const clerk = id === undefined ? undefined : this.peds.find((p) => p.id === id);
    if (clerk) {
      this.talk.notePaid(clerk);
      this.sayKey('clerkThanks', clerk, ['Thanks. Come again.', 'There you go.', 'Have a good one.'], { prio: PRIO.convo });
    }
  }

  /** Walk away from the counter: the shop menu closes (the shop screen's Esc / ✕). */
  closeShop(): void {
    this.shopOpen = false;
    this.shopPage = 0;
  }

  /** The locker menu is done with (T at the locker opens the inventory screen on the locker instead). */
  closeLocker(): void {
    this.lockerOpen = false;
    this.lockerPick = -1;
  }

  // ------------------------------------------------------------ gun locker

  /** Your gun locker is open. */
  lockerOpen = false;

  /** Standing at the locker in a gun store (same stash in every one). */
  nearLocker(): boolean {
    if (this.mode.mode !== 'onFoot' || this.riding) return false;
    for (const l of this.locations) {
      if (l.kind !== 'gunstore') continue;
      const f = l.building.room;
      const x = f.ox + f.ux * (f.width / 2 - 1.1) + f.ix * (f.depth * 0.35);
      const z = f.oz + f.uz * (f.width / 2 - 1.1) + f.iz * (f.depth * 0.35);
      if (dist(x, z, this.px, this.pz) < 1.4 && Math.abs(this.player.y - l.building.base) < 1.5) return true;
    }
    return false;
  }

  /**
   * The gun in the locker picked to go into a slot (index into player.locker), or -1: nothing picked,
   * and a slot number puts that slot's gun away.
   */
  lockerPick = -1;

  /**
   * Locker menu. Q picks the next gun in the locker (then back to "nothing picked"); a number key puts the
   * picked gun on that weapon key (whatever was there goes into the locker). With nothing picked, a number
   * key puts that key's gun back in the locker.
   */
  private stepLocker(input: InputFrame): void {
    const near = this.nearLocker();
    if (!near || this.death) {
      this.lockerOpen = false;
      this.lockerPick = -1;
      return;
    }
    if (input.talk && !this.lockerOpen) {
      this.lockerOpen = true;
      this.lockerPick = this.player.locker.length ? 0 : -1;
      return;
    }
    if (!this.lockerOpen) return;
    const p = this.player;
    if (this.lockerPick >= p.locker.length) this.lockerPick = -1;
    if (input.cycleWeapon) {
      this.lockerPick = this.lockerPick + 1 < p.locker.length ? this.lockerPick + 1 : -1;
      return;
    }
    const k = input.digit;
    if (k < 0 || k >= SLOT_COUNT) return;
    if (this.lockerPick >= 0) {
      const g = p.locker[this.lockerPick];
      const old = p.slots[k];
      takeFromLocker(p, this.lockerPick, k);
      this.notify(`${WEAPONS[g].label} on key ${k + 1}${old >= 0 ? ` (${WEAPONS[old].label} into the locker)` : ''}`);
      this.lockerPick = p.locker.length ? Math.min(this.lockerPick, p.locker.length - 1) : -1;
    } else if (p.slots[k] >= 0) {
      const g = stashSlot(p, k);
      this.notify(`${WEAPONS[g].label} put in your locker`);
    }
  }

  private stepLocations(input: InputFrame, dt: number): void {
    const prevLoc = this.nearLocation;
    this.nearLocation = null;
    this.nearLoot = null;
    for (const l of this.locations) {
      l.cooldown = Math.max(0, l.cooldown - dt);
      if (this.mode.mode === 'onFoot' && !this.death && dist(l.x, l.z, this.px, this.pz) < l.radius) this.nearLocation = l;
    }
    for (const t of this.city.loot) {
      t.cooldown = Math.max(0, t.cooldown - dt);
      if (this.mode.mode === 'onFoot' && !this.death && dist(t.x, t.z, this.px, this.pz) < 1.3) this.nearLoot = t;
    }
    if (this.nearLocation !== prevLoc) {
      this.shopPage = 0;
      this.shopOpen = false;
    }
    // Talk to the clerk to shop (with your gun away).
    if (this.gunDrawn() || !this.nearLocation) this.shopOpen = false;
    else if (input.talk && this.sellsHere(this.nearLocation) && this.isOpen(this.nearLocation.kind)) this.shopOpen = true;
    this.stepPickups();
    if (this.mode.mode !== 'onFoot' || this.death) {
      this.muggingTarget = null;
      return;
    }
    const l = this.nearLocation;
    if (this.robbing && this.robbing !== l) {
      this.robbing.progress = 0;
      this.notify('Robbery abandoned');
      this.robbing = null;
    }

    // Shop menus.
    if (l && this.inShopMenu()) {
      if (input.cycleWeapon) this.shopPage++;
      if (input.digit >= 0 && input.digit < 9) {
        const item = this.shopPageEntries().entries[input.digit];
        if (item) this.buyAt(item, l);
      }
    }

    const armed = !WEAPONS[this.player.weapon].melee;
    // 1) Robbing a store / the bank at the counter marker.
    if (l && (l.kind === 'store' || l.kind === 'bank')) {
      if (this.stepRobbery(l, input, dt, armed)) return;
    }
    // 2) Emptying a register / cracking a safe.
    if (this.nearLoot && this.stepLoot(this.nearLoot, input, dt)) return;
    // 3) Mugging someone at gunpoint.
    this.stepMugging(input, dt, armed);
  }

  private stepRobbery(l: GameLocation, input: InputFrame, dt: number, armed: boolean): boolean {
    if (!input.rob || l.cooldown > 0) {
      if (this.robbing === l && !input.rob) {
        l.progress = Math.max(0, l.progress - dt * 0.5);
        if (l.progress === 0) this.robbing = null;
      }
      if (input.rob && l.cooldown > 0 && this.time % 2 < dt) this.notify('The till is empty. Come back later');
      return input.rob;
    }
    if (!armed) {
      if (this.time % 2 < dt) this.notify('You need a gun out to rob this place');
      return true;
    }
    // A hold-up needs someone to hold up: with the clerk dead (or gone) nobody opens the till or the
    // vault for you. A store's register can still be emptied by hand (the loot spot behind the counter).
    if (this.robbing !== l && this.clerksIn(l.building).length === 0) {
      if (this.time % 2 < dt) this.notify(l.kind === 'bank' ? 'Nobody left to open the vault' : 'Nobody left to hand over the till: empty the register yourself');
      return false;
    }
    if (this.robbing !== l) {
      this.robbing = l;
      if (l.kind === 'bank') {
        this.notify('Silent alarm tripped! Crack the vault and get out.');
        this.crime('bankRobbery', l.x, l.z, { alarm: true, victims: this.clerksIn(l.building) });
      } else this.notify(`Hands up! Robbing ${l.name}...`);
    }
    // Clerks freeze with their hands up while you hold them at gunpoint.
    for (const id of this.clerksIn(l.building)) {
      const c = this.peds.find((p) => p.id === id);
      if (c && c.mode !== 'call') {
        c.mode = 'cower';
        c.timer = 8;
      }
    }
    this.player.aimTimer = 0.5;
    l.progress += dt / (ROB_TIME[l.kind] ?? 3);
    if (l.progress >= 1) {
      const [lo, hi] = ROB_PAYOUT[l.kind] ?? [100, 200];
      const take = Math.round(this.rng.range(lo, hi) / 10) * 10;
      // The bank's money is hot (hotCash.ts): yours once you've shaken the police off. A store's
      // till goes straight in your pocket, as before.
      if (l.kind === 'bank') this.addHotCash(take, 'Vault cracked!');
      else this.addCash(take, `Robbed ${l.name}`);
      this.stats.robberies++;
      l.progress = 0;
      l.cooldown = ROB_COOLDOWN[l.kind] ?? 60;
      this.robbing = null;
      if (l.kind === 'store') this.crime('storeRobbery', l.x, l.z, { victims: this.clerksIn(l.building) });
    }
    return true;
  }

  /** Somebody at home in each apartment you've walked into (building -> ped id). */
  private residents = new Map<number, number>();
  /** The building you're trespassing in, and for how long. */
  private privateIn = -1;
  private privateT = 0;

  private residentsIn(building: number): number[] {
    const id = this.residents.get(building);
    return id !== undefined && this.peds.some((p) => p.id === id && p.alive) ? [id] : [];
  }

  /**
   * Somewhere you've no business being: someone else's home, or an office or warehouse with a gun
   * out (or while wanted). Shops, diners, clubs and the like are public. A couple of seconds in and
   * it's trespass, reported by whoever sees you (now and then someone is home).
   */
  private privateHere(b: number): boolean {
    if (b < 0 || this.homes.has(b)) return false;
    const kind = this.city.buildings[b].interior;
    if (kind === 'apartment') return true;
    return (kind === 'office' || kind === 'warehouse') && (this.gunDrawn() || this.wanted.stars > 0);
  }

  private stepTrespass(dt: number): void {
    const b = this.playerOnFoot && !this.metro ? this.city.buildingAt(this.px, this.pz) : -1;
    if (b !== this.privateIn) {
      this.privateIn = b;
      this.privateT = 0;
      // (A resident who has since gone from the world, not just died, can be replaced.)
      const rid = this.residents.get(b);
      if (rid !== undefined && !this.peds.some((p) => p.id === rid)) this.residents.delete(b);
      if (b >= 0 && this.city.buildings[b].interior === 'apartment' && !this.homes.has(b) && !this.residents.has(b)) {
        // Someone home? The same answer for the same flat on the same day.
        const day = Math.floor(this.time / DAY_LENGTH);
        const h = (((b * 2654435761) ^ (day * 40503) ^ this.city.seed) >>> 0) % 100;
        if (h < 40) {
          const bd = this.city.buildings[b];
          const f = bd.frame;
          // In the living room (floorPlan.ts `home`).
          const hm = bd.plan.home ?? { u: 0, d: Math.max(1.5, f.depth * 0.75) };
          const r = this.spawnPed(f.ox + f.ux * hm.u + f.ix * hm.d, f.oz + f.uz * hm.u + f.iz * hm.d, 'civ');
          r.mode = 'idle';
          r.timer = 1e9;
          r.heading = Math.atan2(-f.ix, -f.iz);
          this.residents.set(b, r.id);
        }
      }
    }
    if (b < 0 || !this.privateHere(b)) return;
    this.privateT += dt;
    if (this.privateT < TRESPASS_AFTER || this.privateT - dt >= TRESPASS_AFTER) return;
    this.crime('trespass', this.px, this.pz, { victims: this.residentsIn(b) });
  }

  private clerksIn(building: import('../world/city').Building): number[] {
    if (!building.clerk) return [];
    const c = building.clerk;
    return this.peds.filter((p) => p.fixed && p.alive && dist(p.fixed.x, p.fixed.z, c.x, c.z) < 0.5).map((p) => p.id);
  }

  private stepLoot(t: LootSpot, input: InputFrame, dt: number): boolean {
    if (!input.rob) {
      t.progress = Math.max(0, t.progress - dt);
      return false;
    }
    if (t.cooldown > 0) {
      if (this.time % 2 < dt) this.notify(t.kind === 'safe' ? 'Already cleaned out' : 'Register is empty');
      return true;
    }
    t.progress += dt / t.time;
    if (t.progress >= 1) {
      t.progress = 0;
      t.cooldown = 240;
      const b = this.city.buildings[t.building];
      if (this.homes.has(t.building)) {
        this.notify('Your own safe: nothing in it but your papers');
        return true;
      }
      const amount = Math.round(this.rng.range(t.min, t.max) / 5) * 5;
      this.addCash(amount, t.kind === 'safe' ? 'Safe cracked' : 'Emptied the register');
      if (t.kind === 'safe') this.stats.safes++;
      // Someone's home: that's a burglary.
      const crime: Crime = t.kind !== 'safe' ? 'theft' : b.interior === 'apartment' ? 'burglary' : 'safeCracking';
      this.crime(crime, t.x, t.z, { victims: [...this.clerksIn(b), ...this.residentsIn(t.building)] });
    }
    return true;
  }

  /**
   * Mugging: point a gun at a civilian up close and hold it on them. They put
   * their hands up and hand over their wallet. No button needed.
   */
  private stepMugging(input: InputFrame, dt: number, armed: boolean): void {
    const m = this.muggingTarget;
    const yaw = input.aimYaw ?? input.cameraYaw;
    const onTarget = (p: PedState) =>
      p.alive && dist(p.x, p.z, this.px, this.pz) < MUG_RANGE && inViewCone(this.px, this.pz, yaw, 0.45, MUG_RANGE, p.x, p.z);
    if (!armed || this.mode.mode !== 'onFoot') {
      if (m) m.mugged = 0;
      this.muggingTarget = null;
      return;
    }
    if (!m || !onTarget(m)) {
      if (m) m.mugged = Math.max(0, m.mugged - dt);
      let best: PedState | null = null;
      let bd = MUG_RANGE;
      for (const p of this.peds) {
        if (p.role !== 'civ' || p.wallet <= 0 || p.mode === 'fight' || !onTarget(p)) continue;
        const d = dist(p.x, p.z, this.px, this.pz);
        if (d < bd && this.clearShot(this.px, this.player.y + 1.4, this.pz, p.x, p.y + 1.4, p.z)) {
          bd = d;
          best = p;
        }
      }
      this.muggingTarget = best;
      if (!best) return;
    }
    const t = this.muggingTarget!;
    if (t.armed && t.mugged === 0 && this.rng.chance(0.45)) {
      // Wrong person to rob.
      this.muggingTarget = null;
      this.startFight(t, -1);
      this.notify('They pulled a gun on you!');
      return;
    }
    if (t.mode !== 'call') {
      t.mode = 'cower';
      t.timer = 5;
    }
    t.heading = Math.atan2(this.px - t.x, this.pz - t.z);
    if (t.mugged === 0) this.talk.react(t, 'gunPointed', PRIO.you, 0.2, 1.5);
    t.mugged += dt / MUG_TIME;
    if (t.mugged >= 1) {
      const amount = t.wallet;
      t.wallet = 0;
      t.mugged = 0;
      this.stats.mugged++;
      this.addCash(amount, 'They handed over their wallet');
      this.sayKey('mugHandOver', t, ['Here! Take it! Just take it!', "That's everything, I swear."], { panic: true });
      this.talk.react(t, 'mugAfter', PRIO.you, 2.2, 3);
      this.crime('mugging', t.x, t.z, { victims: [t.id] });
      // They run for it (into the nearest safe building) and stay hidden a good while.
      t.mode = 'flee';
      t.timer = 30;
      t.hideUntil = this.time + 30;
      t.threatX = this.px;
      t.threatZ = this.pz;
      this.sendToCover(t, this.px, this.pz);
      this.muggingTarget = null;
    }
  }

  /**
   * Would an officer looking for an unknown suspect pick you out? A gun in your hand,
   * shots from you a moment ago, or the car that was reported stolen.
   */
  /** Direction of travel given by the last caller (zero if they didn't see you leave). */
  reportVel = { vx: 0, vz: 0 };

  /** Time of the player's last killing or shooting (police only use deadly force on a dangerous suspect). */
  violentAt = -999;

  /**
   * Officers below 3 stars only open fire on a suspect who is a danger: gun out,
   * shooting in the last 30 s, or a killing in the last 2 minutes. An unarmed
   * driver at 1-2 stars gets chased and arrested, not shot.
   */
  isDangerous(): boolean {
    return this.wanted.stars >= 3 || this.gunDrawn() || this.time - this.lastShotAt < 30 || this.time - this.violentAt < 120;
  }

  givingYourselfAway(): boolean {
    if (this.gunDrawn()) return true;
    if (this.time - this.lastShotAt < 8) return true;
    const v = this.playerVehicle;
    return !!v && this.hotVehicles.has(v.id);
  }

  /** Is a gun out (not holstered)? */
  gunDrawn(): boolean {
    return this.mode.mode === 'onFoot' && !this.death && !WEAPONS[this.player.weapon].melee;
  }

  /**
   * People notice a gun in public: those who can see it stare and back off or
   * run, and anyone who saw it may report "a person with a gun" (one star).
   */
  private stepBrandishing(input: InputFrame, dt: number): void {
    this.brandishTimer = Math.max(0, this.brandishTimer - dt);
    if (!this.gunDrawn()) return;
    this.brandishScan -= dt;
    if (this.brandishScan > 0) return;
    this.brandishScan = 0.3;
    const yaw = input.aimYaw ?? input.cameraYaw;
    let seen = false;
    for (const p of this.peds) {
      if (!p.alive || p.role !== 'civ' || p.gang !== undefined) continue;
      if (p.mode === 'watch' || p.mode === 'call' || p.mode === 'fight' || p.mode === 'flee') continue;
      if (p === this.muggingTarget) continue;
      const d = this.civSees(p, false);
      if (d < 0 || d > BRANDISH_RANGE) continue;
      seen = true;
      const pointedAt = inViewCone(this.px, this.pz, yaw, 0.5, 15, p.x, p.z);
      if (p.fixed) {
        // Clerks freeze with their hands up.
        p.mode = 'cower';
        p.timer = 6;
      } else if (pointedAt || d < 9) {
        if (this.rng.chance(0.35)) {
          p.mode = 'cower';
          p.timer = 4;
        } else scare(p, this.px, this.pz, 1, 7);
      } else if (p.mode === 'walk' || p.mode === 'idle') {
        // Further away: stop, stare, then walk off the other way.
        p.mode = 'flee';
        p.timer = 3;
        p.threatX = this.px;
        p.threatZ = this.pz;
      }
    }
    if (this.computePoliceSight()) seen = true;
    if (seen && this.wanted.stars === 0 && this.brandishTimer === 0) {
      this.brandishTimer = 8;
      this.crime('brandishing');
    }
  }

  private ambientTimer = 150;
  private responseCooldown = 0;
  /** Car thieves at work: ped id -> vehicle id and time left. */
  private breakIns = new Map<number, { vehicleId: number; t: number }>();

  /** Police drive to an incident that doesn't involve the player (911 calls about NPC crime). */
  requestResponse(x: number, z: number): void {
    if (this.responseCooldown > 0) return;
    this.responseCooldown = 45;
    this.spawnPoliceUnit({ x, z });
  }

  /**
   * Rare background events so the city has a life of its own: street fights,
   * shootouts, car break-ins (with alarms) and reckless drivers. They happen
   * out of view, 40-140 m away, every few minutes at most.
   */
  private stepAmbientEvents(dt: number): void {
    this.responseCooldown = Math.max(0, this.responseCooldown - dt);
    for (const v of this.vehicles) if (v.alarm > 0) v.alarm = Math.max(0, v.alarm - dt);
    for (const [pid, b] of [...this.breakIns]) {
      const p = this.peds.find((q) => q.id === pid);
      const v = this.vehicleById(b.vehicleId);
      if (!p || !p.alive || !v || p.mode !== 'idle') {
        this.breakIns.delete(pid);
        continue;
      }
      b.t -= dt;
      p.heading = Math.atan2(v.x - p.x, v.z - p.z);
      if (b.t <= 0) {
        // Smash and grab.
        this.sparks.push({ x: v.x, y: v.y + 1.1, z: v.z, t: 0.4, big: true });
        this.carAlarm(v);
        damage(v, 3);
        p.wallet += this.rng.int(40, 400);
        scare(p, v.x, v.z, 1, 12);
        this.breakIns.delete(pid);
        // Somebody calls about the alarm now and then: a patrol swings by.
        if (this.rng.chance(0.35)) this.requestResponse(v.x, v.z);
      }
    }
    this.ambientTimer -= dt;
    if (this.ambientTimer > 0) return;
    this.ambientTimer = this.rng.range(110, 230);
    if (this.death || this.wanted.stars >= 3) return;
    const far = (x: number, z: number) => {
      const d = dist(x, z, this.px, this.pz);
      return d > 40 && d < 140;
    };
    const r = this.rng.next();
    if (r < 0.35) {
      // Street fight between two people.
      const a = this.peds.find((p) => p.role === 'civ' && p.alive && !p.fixed && p.mode === 'walk' && far(p.x, p.z));
      const b = a && this.peds.find((p) => p !== a && p.role === 'civ' && p.alive && !p.fixed && p.mode === 'walk' && dist(p.x, p.z, a.x, a.z) < 30);
      if (a && b) {
        a.armed = false;
        b.armed = false;
        this.startFight(a, b.id);
        this.startFight(b, a.id);
        if (this.rng.chance(0.5)) this.requestResponse(a.x, a.z);
      }
    } else if (r < 0.65) {
      // Car break-in.
      const v = this.vehicles.find((q) => q.driver === 'none' && q.alive && q.id !== this.lastVehicleId && far(q.x, q.z));
      if (v) {
        const l = right(v.heading);
        const p = this.spawnPed(v.x - l.x * (v.spec.width / 2 + 0.7), v.z - l.z * (v.spec.width / 2 + 0.7));
        p.mode = 'idle';
        p.timer = 99;
        p.shirt = 0x222222;
        this.breakIns.set(p.id, { vehicleId: v.id, t: 3 });
        this.streetEvents.mark(p.id);
      }
    } else if (r < 0.85) {
      // Somebody driving like a maniac.
      const b = [...this.traffic.values()].find((t) => {
        const v = this.vehicleById(t.vehicleId);
        return v && far(v.x, v.z);
      });
      if (b) b.panic = 30;
    } else if (r >= 0.94 && this.rivalClash()) {
      // (Two crews at it on a corner.)
    } else {
      // Two armed people settle a dispute.
      const ring = this.nodesNear('peds', this.px, this.pz, 40, 140);
      const node = this.city.peds.nodes[ring.length ? ring[this.rng.int(0, ring.length - 1)] : 0];
      if (far(node.x, node.z)) {
        const a = this.spawnPed(node.x, node.z);
        const b = this.spawnPed(node.x + this.rng.range(-12, 12), node.z + this.rng.range(8, 14));
        a.armed = b.armed = true;
        this.startFight(a, b.id);
        this.startFight(b, a.id);
      }
    }
  }

  /**
   * Cable cars: on rails up and down the hill avenue at ~16 km/h, a stop at
   * every corner, turned around at each end of the line.
   */
  private stepCableCar(v: VehicleState, cc: { dir: number; stopT: number; lastStopZ: number; speed?: number }, dt: number): void {
    const cr = this.city.roadsX[CABLE_CAR_ROAD];
    const b = this.city.bounds;
    // Stay on the rails even after being shunted.
    v.x = cr.c + (cc.dir > 0 ? -cr.lane : cr.lane);
    v.heading = cc.dir > 0 ? 0 : Math.PI;
    v.yawRate = 0;
    let sp = v.spec.maxSpeed;
    if (v.driver !== 'npc') {
      // Taken (or left standing): you work the grip, forwards or back along the rails; nobody else drives it.
      const want = v.driver === 'player' && this.mode.mode === 'driving' ? this.lastInput.moveZ * v.spec.maxSpeed : 0;
      const cur = cc.speed ?? 0;
      cc.speed = cur + Math.sign(want - cur) * Math.min(Math.abs(want - cur), v.spec.accel * dt);
      const lineZ0 = this.city.roadsZ[CORE_Z].c + 30;
      const lineZ1 = this.city.roadsZ[CORE_Z + CORE].c - 30;
      let vz = cc.dir * cc.speed;
      if ((vz > 0 && v.z >= lineZ1) || (vz < 0 && v.z <= lineZ0)) vz = cc.speed = 0;
      for (const o of this.vehicles) {
        if (o === v) continue;
        const ahead = (o.z - v.z) * Math.sign(vz);
        if (vz !== 0 && ahead > 0 && ahead < v.spec.length / 2 + o.spec.length / 2 + 0.5 && Math.abs(o.x - v.x) < 2.2) vz = cc.speed = 0;
      }
      v.vx = 0;
      v.vz = vz;
      v.z += vz * dt;
      v.y = this.city.groundHeight(v.x, v.z);
      v.wheelSpin += (Math.abs(vz) * dt) / 0.4;
      return;
    }
    cc.speed = 0;
    if (this.pulledOver === v.id) sp = 0;
    else if (cc.stopT > 0) {
      cc.stopT -= dt;
      sp = 0;
    } else {
      // Stop at each intersection we reach.
      for (const r of this.city.roadsZ) {
        const stopZ = r.c - cc.dir * (r.width / 2 + 4);
        if (Math.abs(v.z - stopZ) < 0.3 && Math.abs(stopZ - cc.lastStopZ) > 5) {
          cc.stopT = 7;
          cc.lastStopZ = stopZ;
        }
      }
      // Someone waiting beside the rails ahead (you, or a passer-by standing there): it stops for them.
      if (cc.stopT <= 0 && this.waitingForCableCar(v)) {
        cc.stopT = 7;
        cc.lastStopZ = v.z;
      }
      // Something in the way on the rails? Wait.
      for (const o of this.vehicles) {
        if (o === v) continue;
        const ahead = (o.z - v.z) * cc.dir;
        if (ahead > 0 && ahead < v.spec.length / 2 + o.spec.length / 2 + 3 && Math.abs(o.x - v.x) < 2.2) sp = 0;
      }
    }
    v.vx = 0;
    v.vz = cc.dir * sp;
    v.z += v.vz * dt;
    const lineZ0 = this.city.roadsZ[CORE_Z].c + 30;
    const lineZ1 = this.city.roadsZ[CORE_Z + CORE].c - 30;
    void b;
    if ((cc.dir > 0 && v.z > lineZ1) || (cc.dir < 0 && v.z < lineZ0)) {
      // End of the line: turn around.
      cc.dir = -cc.dir;
      cc.stopT = 12;
      cc.lastStopZ = v.z;
    }
    v.y = this.city.groundHeight(v.x, v.z);
    const g = this.city.gradient(v.x, v.z);
    v.slopeF = g.gz * (cc.dir > 0 ? 1 : -1);
    v.slopeR = -g.gx * (cc.dir > 0 ? 1 : -1);
    v.wheelSpin += (sp * dt) / 0.4;
  }

  /**
   * Is somebody standing by the cable car's door here, waiting? (You on foot and still, or anyone
   * idle, beside its lane level with the middle of the car.) Not again within 10 m of the last stop.
   */
  private waitingForCableCar(v: VehicleState): boolean {
    const cc = this.cableCars.get(v.id);
    if (cc && Math.abs(v.z - cc.lastStopZ) < 10) return false;
    const reach = v.spec.width / 2 + CABLE_WAIT_SIDE;
    const p = this.player;
    if (this.playerOnFoot && !this.riding && !p.swimming && p.vx * p.vx + p.vz * p.vz < 0.25 && Math.abs(p.z - v.z) < 1 && Math.abs(p.x - v.x) < reach) return true;
    for (const q of this.peds) if (q.alive && q.role === 'civ' && q.mode === 'idle' && !q.fixed && Math.abs(q.z - v.z) < 1 && Math.abs(q.x - v.x) < reach) return true;
    return false;
  }

  /** Current police threat level effects, from the criminal record. */
  threat(): ThreatEffects {
    return threatEffects(threatLevel(this.record));
  }

  /** Top-tier offenders get recognised by any officer who gets a good look at them. */
  private stepRecognition(dt: number): void {
    this.recogniseCd = Math.max(0, this.recogniseCd - dt);
    // They have your description from a recent chase: officers who get a good look know it's you.
    const desc = this.description;
    if (desc && (this.time > desc.until || this.wanted.stars > 0)) this.description = null;
    else if (desc && !this.death && this.player.buffs.disguise <= 0) {
      let spotted = false;
      for (const [id, u] of this.police) {
        const v = this.vehicleById(id);
        if (v && u.seesPlayer && dist(v.x, v.z, this.px, this.pz) < 30) spotted = true;
      }
      for (const p of this.peds) if (this.copsSeeing.has(p.id) && dist(p.x, p.z, this.px, this.pz) < 22) spotted = true;
      if (spotted) {
        this.description = null;
        this.wanted.setMinimum(desc.stars);
        this.liveFix = true;
        this.anonymous = false;
        this.knownX = this.px;
        this.knownZ = this.pz;
        this.notify('An officer matched you to the description!');
        return;
      }
    }
    if (this.wanted.stars > 0 || this.death || this.recogniseCd > 0 || !this.threat().recognised) return;
    if (this.player.buffs.disguise > 0) return;
    for (const [id, u] of this.police) {
      const v = this.vehicleById(id);
      if (!v || !u.seesPlayer || dist(v.x, v.z, this.px, this.pz) > 35) continue;
      this.recogniseCd = 20;
      this.wanted.setMinimum(1);
      this.liveFix = true;
      this.anonymous = false;
      this.knownX = this.px;
      this.knownZ = this.pz;
      this.notify('An officer recognised you from your record!');
      return;
    }
  }

  private recogniseCd = 0;

  /** The wanted spell people know you in (one reaction per person per spell: PedState.knowsYou). */
  private fugitiveSpell = 0;
  private fugitiveWasWanted = false;
  private fugitiveScan = 0;

  /**
   * Ordinary people who see you while you're wanted recognise you (ai/fugitive.ts): the bigger the
   * manhunt the further; quick indoors. Each reacts once per wanted spell: most get away, some
   * cower, a wildcard may stand there, an armed brave one may step in (hero rules); some phone in a
   * sighting. Scanned every FUGITIVE_SCAN s; only people in range get the sight test.
   */
  private stepFugitive(dt: number): void {
    const stars = this.wanted.stars;
    if (stars > 0 && !this.fugitiveWasWanted) this.fugitiveSpell++;
    this.fugitiveWasWanted = stars > 0;
    this.fugitiveScan -= dt;
    if (this.fugitiveScan > 0) return;
    this.fugitiveScan = FUGITIVE_SCAN;
    if (stars === 0 || this.anonymous || this.death || this.metro || this.riding) return;
    const veh = this.mode.mode === 'driving' && this.mode.vehicleId !== null ? this.vehicleById(this.mode.vehicleId) : undefined;
    if (veh && Math.hypot(veh.vx, veh.vz) > RECOGNISE_CAR_SPEED) return;
    const inside = veh ? -1 : this.city.buildingAt(this.px, this.pz);
    const reach = recogniseRange(stars, false, inside >= 0);
    const spell = this.fugitiveSpell;
    let barked = false;
    for (const p of this.peds) {
      if (!p.alive || p.role !== 'civ' || p.gang !== undefined || p.soldier || p.knowsYou === spell || p.id >= ACTIVITY_ID) continue;
      const dx = p.x - this.px;
      const dz = p.z - this.pz;
      const d2 = dx * dx + dz * dz;
      if (d2 > reach * reach || Math.abs(p.y - this.player.y) > 3) {
        if (p.recogT) p.recogT = 0;
        continue;
      }
      if (p.swimming || (p.down ?? 0) > 0 || p.mode === 'fight' || p.mode === 'call' || this.detection.witnesses.has(p.id)) continue;
      const indoors = inside >= 0 && this.city.buildingAt(p.x, p.z) === inside;
      const range = recogniseRange(stars, false, indoors);
      // In a room everyone looks up at who walks in, whichever way they face.
      const d = this.civSees(p, indoors);
      const need = recogniseTime(d, range, indoors);
      if (need === Infinity) {
        if (p.recogT) p.recogT = Math.max(0, p.recogT - FUGITIVE_SCAN * 0.5);
        continue;
      }
      p.recogT = (p.recogT ?? 0) + FUGITIVE_SCAN;
      if (p.recogT < need) continue;
      p.recogT = 0;
      p.knowsYou = spell;
      this.reactToFugitive(p, indoors ? inside : -1, stars, veh ? Math.hypot(veh.vx, veh.vz) : 0, !barked);
      barked = true;
    }
  }

  /** Someone just recognised you: how they take it (ai/fugitive.ts), and maybe a call. */
  private reactToFugitive(p: PedState, building: number, stars: number, pSpeed: number, bark: boolean): void {
    const seed = this.city.seed ^ Math.imul(this.fugitiveSpell, 0x9e3779b1);
    const clerk = !!p.fixed;
    let r = fugitiveReaction(
      { temper: this.persona(p).temper, brave: p.brave, armed: p.armed, wild: !!p.wild && !clerk, clerk },
      stars,
      fugitiveRoll(p.id, seed, ROLL_REACT),
    );
    p.threatX = this.px;
    p.threatZ = this.pz;
    if (r === 'hero') {
      // Only through the have-a-go rules: eligible, a free slot, one decision per HERO_REROLL.
      const cand = {
        alive: p.alive, role: p.role, armed: p.armed, brave: p.brave, fighting: false, fixed: clerk,
        gang: false, soldier: false, witnessed: true, dist: dist(p.x, p.z, this.px, this.pz),
      };
      if (heroSlots(this.activeHeroes()) > 0 && heroEligible(cand, pSpeed) && heroMayRoll(this.heroRolled.get(p.id), this.time)) {
        this.heroRolled.set(p.id, this.time);
        if (fugitiveRoll(p.id, seed, ROLL_HERO) < HERO_CHANCE) {
          p.heading = Math.atan2(this.px - p.x, this.pz - p.z);
          this.startFight(p, -1);
          return;
        }
      }
      r = 'flee';
    }
    if (r === 'stand') {
      // Says their piece and stays (no call: they're not scared of you).
      p.mode = 'idle';
      p.timer = 6;
      p.vx = 0;
      p.vz = 0;
      p.heading = Math.atan2(this.px - p.x, this.pz - p.z);
      if (bark) this.talk.react(p, stars >= 4 ? 'knownWantedHigh' : 'knownWanted', PRIO.you, 0.2, 3);
      return;
    }
    if (r === 'flee') r = this.fugitiveFlee(p, building, fugitiveRoll(p.id, seed, ROLL_SIDE) < 0.5 ? 1 : -1);
    if (r === 'cower') {
      p.mode = 'cower';
      p.timer = clerk ? 15 : 12 + 8 * fugitiveRoll(p.id, seed, ROLL_SIDE);
      p.vx = 0;
      p.vz = 0;
      p.coverX = undefined;
      p.coverZ = undefined;
    }
    // Some phone it in (once they're out of your sight: detection.ts). Clerks keep to the counter.
    if (!clerk && fugitiveRoll(p.id, seed, ROLL_CALL) < SIGHTING_CALL_CHANCE) this.detection.sighted(p.id, this.px, this.pz, SIGHTING_CALLS_MAX);
    if (bark) this.talk.react(p, 'recogniseYou', PRIO.you, 0.2, 3);
  }

  /**
   * Get away from a recognised fugitive: outdoors into the nearest safe doorway; indoors out of the
   * building's door, unless you stand between them and it: then they cower where they are.
   */
  private fugitiveFlee(p: PedState, building: number, side: number): 'flee' | 'cower' {
    if (building < 0) {
      p.mode = 'flee';
      p.timer = Math.max(p.timer, 14);
      this.sendToCover(p, this.px, this.pz, side);
      return 'flee';
    }
    const b = this.city.buildings[building];
    const sx = b.door.x - p.x;
    const sz = b.door.z - p.z;
    const L2 = sx * sx + sz * sz || 1;
    const u = Math.max(0, Math.min(1, ((this.px - p.x) * sx + (this.pz - p.z) * sz) / L2));
    const f = b.room;
    p.mode = 'flee';
    p.timer = 16;
    p.navT = 0;
    if (dist(p.x + sx * u, p.z + sz * u, this.px, this.pz) < 1.8) {
      // You're in the way out: half freeze where they are, the rest back off to the far corner.
      if (side > 0) return 'cower';
      const back = (this.px - f.ox) * f.ux + (this.pz - f.oz) * f.uz > 0 ? -1 : 1;
      p.coverX = f.ox + f.ix * f.depth * 0.85 + f.ux * back * f.width * 0.35;
      p.coverZ = f.oz + f.iz * f.depth * 0.85 + f.uz * back * f.width * 0.35;
      return 'flee';
    }
    p.coverX = b.door.x - f.ix * 8 + f.ux * side * 3;
    p.coverZ = b.door.z - f.iz * 8 + f.uz * side * 3;
    return 'flee';
  }

  private customerT = 0;
  /** Shoppers and regulars inside nearby stores, boutiques, diners and clubs (added while you're outside). */
  private stepCustomers(dt: number): void {
    this.customerT -= dt;
    if (this.customerT > 0) return;
    this.customerT = 2;
    const inside = this.city.buildingAt(this.px, this.pz);
    const want: Partial<Record<string, number>> = { store: 2, boutique: 2, diner: 4, club: 5 };
    // Customers already posted, per building: one pass over the people (not one per shop).
    const posted = new Map<number, number>();
    for (const p of this.peds) {
      if (!p.alive || !p.post) continue;
      const bi = this.city.buildingAt(p.post.x, p.post.z);
      posted.set(bi, (posted.get(bi) ?? 0) + 1);
    }
    const empty = this.club.emptyBuilding;
    this.city.buildings.forEach((b, i) => {
      const n = want[b.interior];
      if (!n || i === inside || i === empty) return;
      if (Math.abs(b.door.x - this.px) > 80 || Math.abs(b.door.z - this.pz) > 80) return;
      if (dist(b.door.x, b.door.z, this.px, this.pz) > 80) return;
      if (b.interior === 'diner' && !this.isOpen('diner')) return; // closed for the night
      if ((posted.get(i) ?? 0) >= n) return;
      const spots = this.search.frontPoints(i);
      if (!spots.length) return;
      const s = spots[this.rng.int(0, spots.length - 1)];
      const p = this.spawnPed(s.x + this.rng.range(-0.4, 0.4), s.z + this.rng.range(-0.4, 0.4), 'civ');
      p.post = { x: s.x, z: s.z };
      p.y = b.base;
      p.mode = 'idle';
      p.timer = 1e9;
      p.heading = this.rng.range(-Math.PI, Math.PI);
    });
  }

  // ------------------------------------------------------------ machines

  /** The machine you're standing at (for the HUD prompt). */
  nearMachine: Interactable | null = null;
  machineProgress = 0;
  /** A jukebox playing somewhere (audio follows it). */
  jukebox: { x: number; z: number; until: number; track: number } | null = null;
  private machineT = 0;
  private fountainAt = -99;


  private stepMachines(input: InputFrame, dt: number): void {
    if (this.jukebox && this.time > this.jukebox.until) this.jukebox = null;
    this.nearMachine = null;
    if (this.mode.mode !== 'onFoot' || this.riding || this.death || this.robbing) {
      this.machineT = 0;
      return;
    }
    let best = 1.3;
    for (const m of this.city.machines) {
      if (Math.abs(m.y - this.player.y) > 1.5) continue;
      const d = dist(m.x, m.z, this.px, this.pz);
      if (d < best) {
        best = d;
        this.nearMachine = m;
      }
    }
    const m = this.nearMachine;
    if (!m || !input.rob) {
      this.machineT = 0;
      this.machineProgress = 0;
      return;
    }
    if (this.machineT < 0) return; // let go of E first
    this.machineT += dt;
    this.machineProgress = Math.min(1, this.machineT / 0.6);
    if (this.machineT < 0.6) return;
    this.machineT = -1;
    const p = this.player;
    const pay = (amt: number) => {
      if (this.cash < amt) {
        this.notify(`You need $${amt}`);
        return false;
      }
      this.addCash(-amt, MACHINE_LABEL[m.kind]);
      return true;
    };
    switch (m.kind) {
      case 'vending':
        if (pay(3)) {
          p.hunger = Math.min(100, p.hunger + 18);
          this.notify(this.rng.pick(['Crisps. Fine.', 'A chocolate bar, slightly melted.', 'Peanuts. Again.', 'The machine ate your coin, then gave you two.']));
        }
        break;
      case 'coffee':
        if (pay(3)) {
          p.energy = Math.min(100, p.energy + 25);
          this.notify(this.rng.pick(['Bitter, hot, exactly what you needed.', 'Tastes like the office. Works anyway.', 'Extra shot. You can hear colours now.']));
        }
        break;
      case 'fountain':
        if (this.time - this.fountainAt < 30) this.notify("You're not thirsty");
        else {
          this.fountainAt = this.time;
          p.health = Math.min(PLAYER_MAX_HEALTH, p.health + 5);
          this.notify('Cold water. Better.');
        }
        break;
      case 'atm':
        if (this.cash <= 0) this.notify(`Balance: $${this.bank.toLocaleString()}`);
        else {
          const amt = this.cash;
          this.cash = 0;
          this.bank += amt;
          this.notify(`Deposited $${amt.toLocaleString()} · balance $${this.bank.toLocaleString()}`);
        }
        break;
      case 'jukebox':
        if (pay(1)) {
          this.jukebox = { x: m.x, z: m.z, until: this.time + 180, track: this.rng.int(0, 2) };
          this.notify('♪ The jukebox clunks into life');
        }
        break;
      case 'arcade':
        if (pay(1)) this.bus.emit('arcade', {});
        break;
    }
  }

  /**
   * Where you get out of a car: your side (left), else the right, else out of the back. Never
   * into a wall, the water or a lane with a car in it (or coming).
   */
  exitSpot(v: VehicleState): { x: number; z: number } {
    const r = right(v.heading);
    const f = forward(v.heading);
    const side = v.spec.width / 2 + 0.9;
    const back = v.spec.length / 2 + 0.9;
    const spots = [
      { x: v.x - r.x * side, z: v.z - r.z * side },
      { x: v.x + r.x * side, z: v.z + r.z * side },
      { x: v.x - f.x * back, z: v.z - f.z * back },
    ];
    for (const s of spots) if (this.exitClear(s.x, s.z, v)) return s;
    // Nowhere clean: the side with no wall, else your own door.
    return spots.find((s) => this.exitClear(s.x, s.z, v, true)) ?? spots[0];
  }

  private exitClear(x: number, z: number, v: VehicleState, wallsOnly = false): boolean {
    const c = this.city;
    if (c.buildingAt(x, z) >= 0) return false;
    const y = Math.max(v.y, c.surfaceAt(x, z, v.y));
    let blocked = false;
    c.forEachSolidNear(x, z, 1.5, y + 0.3, y + 1.8, (b) => {
      if (!blocked && circleVsAABB(x, z, PLAYER_RADIUS, b.box).hit) blocked = true;
    });
    if (blocked) return false;
    // Off a bridge or a quay.
    if (swimSurfaceAt(c, x, z, y) !== null) return false;
    if (wallsOnly) return true;
    for (const o of this.vehicles) {
      if (o === v || dist2(o.x, o.z, x, z) > 900) continue;
      if (dist2(o.x, o.z, x, z) < 3 * 3) return false;
      // A car coming along that lane in the next second or so.
      if (speed(o) > 2) {
        for (let t = 0.4; t <= 1.6; t += 0.4) if (dist2(o.x + o.vx * t, o.z + o.vz * t, x, z) < 2.5 * 2.5) return false;
      }
    }
    return true;
  }

  /**
   * Where you step ashore from a boat: the nearest dry spot (a quay, a bank, an island or the
   * beach) within LANDING_REACH of the hull's centre, clear of walls, or null if too far out.
   */
  landingFor(v: { x: number; z: number }): { x: number; z: number } | null {
    return landingNear(this.city, v.x, v.z, LANDING_REACH);
  }


  // ------------------------------------------------------------ the army

  private tankGunCd = 0;
  private trespassT = 0;
  /** Fort Bayview's garrison: the soldier (ped id) in each slot of base.guards (-1: none yet). */
  private garrison: number[] = [];
  /** Slots whose soldier was killed: refilled only once you're well away (and the alarm is off). */
  private garrisonDead = new Set<number>();
  /** The base alarm is up: soldiers fight, reinforcements come out of the barracks. */
  baseAlarm = false;
  private reserves = 0;
  private reserveT = 0;
  private garrisonT = 0;
  private bodyScanT = 0;
  /** Its own stream: the garrison never shifts the main one. */
  private readonly armyRng: Rng;

  /** A soldier of the garrison (or a reinforcement) at (x, z): olive, a rifle, tougher than a patrol officer. */
  private spawnSoldier(x: number, z: number, role: 'garrison' | 'reserve'): PedState {
    const main = this.rng;
    this.rng = this.armyRng;
    const s = this.spawnPed(x, z, 'cop');
    this.rng = main;
    s.shirt = 0x4b5320;
    s.pants = 0x3b4220;
    s.health = 140;
    s.gun = 'rifle';
    if (role === 'reserve') s.soldier = reserveSoldier(x, z, Math.atan2(this.px - x, this.pz - z));
    return s;
  }

  /**
   * Fort Bayview (army.ts): the garrison in its slots while you're within 300 m of the wire (towers, posts,
   * patrols; nobody pops in closer than that), what they see (awareness builds while one can see you
   * inside the wire; at 1 the alarm), bodies they find, and the alarm: three stars (the trespass
   * rule), reinforcements out of the barracks, every soldier fights. It ends with the stars.
   */
  private stepGarrison(dt: number): void {
    const base = this.city.base!;
    // (How far you are from the wire, 0 inside: the fort is ~290 m across.)
    const near = fortDistance(base, this.px, this.pz);
    if (this.baseAlarm && this.wanted.stars === 0) {
      this.baseAlarm = false;
      this.reserves = 0;
    }
    this.garrisonT -= dt;
    if (this.garrisonT <= 0) {
      this.garrisonT = 1;
      for (let i = 0; i < base.guards.length; i++) {
        const id = this.garrison[i] ?? -1;
        const p = id >= 0 ? this.peds.find((q) => q.id === id) : undefined;
        if (p && p.alive) continue;
        if (p && !p.alive) this.garrisonDead.add(i);
        if (near > 300) {
          if (!p) this.garrisonDead.delete(i);
          continue;
        }
        if (this.garrisonDead.has(i) || p) continue;
        const g = base.guards[i];
        const s = this.spawnSoldier(g.x, g.z, 'garrison');
        s.soldier = newSoldier(base, i);
        s.heading = g.facing;
        s.y = this.city.groundHeight(g.x, g.z) + g.up;
        this.garrison[i] = s.id;
      }
    }
    if (near > 200 || this.death) return;
    // Entering: a warning sign at the wire.
    const inside = insideBase(base, this.px, this.pz);
    if (inside) {
      if (this.trespassT === 0) this.notify('Restricted military area: keep out of sight');
      this.trespassT += dt;
    } else this.trespassT = 0;
    if (this.baseAlarm) {
      // Reinforcements: four at once out of the barracks, then one every 8 s (up to 8) while you're near.
      this.reserveT -= dt;
      if (this.reserves < 8 && this.reserveT <= 0 && near < 160) {
        const d = base.barracksDoor;
        const s = this.spawnSoldier(d.x + (this.reserves % 2 ? 0.8 : -0.8), d.z + ((this.reserves % 3) - 1) * 0.8, 'reserve');
        s.heading = Math.atan2(this.px - s.x, this.pz - s.z);
        this.reserves++;
        this.reserveT = this.reserves < 4 ? 0.4 : 8;
      }
      return;
    }
    const dark = darkAt(this.clock);
    const vis = visibility(this.weather);
    if (inside) {
      const lit = floodlit(base, this.px, this.pz);
      for (const p of this.peds) {
        const s = p.soldier;
        if (!s || !p.alive) continue;
        const d = this.soldierSees(p, dark, lit, vis);
        if (d >= 0) {
          s.aware += dt * awarenessRate(d, SOLDIER_SIGHT[s.role].range);
          // Something's not right: they turn (and walk) towards you.
          if (s.aware > 0.3) {
            s.noiseX = this.px;
            s.noiseZ = this.pz;
            s.noiseT = NOISE_TIME;
          }
          if (s.aware >= 1) {
            this.raiseBaseAlarm(true, this.px, this.pz);
            return;
          }
        } else s.aware = Math.max(0, s.aware - AWARE_DRAIN * dt);
      }
    } else {
      for (const p of this.peds) if (p.soldier) p.soldier.aware = Math.max(0, p.soldier.aware - AWARE_DRAIN * dt);
    }
    // Bodies in the yard: a guard who sees one raises the alarm.
    this.bodyScanT -= dt;
    if (this.bodyScanT > 0) return;
    this.bodyScanT = 0.5;
    const y = base.yard;
    for (const b of this.peds) {
      if (b.alive || b.deadTime < 0.3 || b.x < y.minX - 3 || b.x > y.maxX + 3 || b.z < y.minZ - 3 || b.z > y.maxZ + 3) continue;
      const lit = floodlit(base, b.x, b.z);
      for (const p of this.peds) {
        const s = p.soldier;
        if (!s || !p.alive) continue;
        const d = soldierCanSee(s, p.x, p.z, p.heading, b.x, b.z, dark, lit, vis);
        if (d < 0 || d > 30) continue;
        if (!this.clearShot(p.x, p.y + 1.6, p.z, b.x, b.y + 0.3, b.z)) continue;
        this.notify('A soldier found a body');
        this.raiseBaseAlarm(false, b.x, b.z);
        return;
      }
    }
  }

  /** Can this soldier see you right now (their cone, range, night, line of sight)? Distance or -1. */
  private soldierSees(p: PedState, dark = darkAt(this.clock), lit = this.city.base ? floodlit(this.city.base, this.px, this.pz) : false, vis = visibility(this.weather)): number {
    const s = p.soldier;
    if (!s || !p.alive || this.metro || this.death) return -1;
    const d = soldierCanSee(s, p.x, p.z, p.heading, this.px, this.pz, dark, lit, vis);
    if (d < 0 || this.throws.isDazed(p.id) || this.throws.blocks(p.x, p.y + 1.6, p.z, this.px, this.player.y + 1.2, this.pz)) return -1;
    return this.clearShot(p.x, p.y + 1.6, p.z, this.px, this.player.y + 1.2, this.pz) ? d : -1;
  }

  /** The base alarm: three stars (a live fix if they saw you), every soldier on alert, reinforcements. */
  raiseBaseAlarm(sawYou: boolean, x: number, z: number): void {
    if (this.baseAlarm || this.death) return;
    this.baseAlarm = true;
    this.reserves = 0;
    this.reserveT = 0;
    this.notify('ALARM at Fort Bayview! Soldiers are pouring out of the barracks');
    this.wanted.setMinimum(3);
    if (sawYou) {
      this.liveFix = true;
      this.anonymous = false;
      this.knownX = this.px;
      this.knownZ = this.pz;
      this.lastFixAt = this.time;
    } else if (!this.liveFix) {
      this.knownX = x;
      this.knownZ = z;
    }
    for (const p of this.peds) if (p.soldier) p.soldier.aware = 1;
  }

  /** You fired: guards within earshot go to look where it came from. A guard you hit (and didn't drop) raises the alarm. */
  private soldiersHear(x: number, z: number): void {
    if (!this.city.base || this.baseAlarm) return;
    for (const p of this.peds) {
      if (p.soldier && p.alive && dist(p.x, p.z, x, z) < SOLDIER_HEAR) hear(p.soldier, x, z);
    }
  }

  /** Is the garrison fighting (the alarm is up and you're near the base)? */
  private armyFighting(): boolean {
    const b = this.city.base;
    if (!b || !this.baseAlarm || this.wanted.stars === 0) return false;
    return dist((b.yard.minX + b.yard.maxX) / 2, (b.yard.minZ + b.yard.maxZ) / 2, this.px, this.pz) < 170;
  }
  private barricadeT = 0;
  private tankSpawnT = 0;

  /**
   * A tank's main gun is heard a long way off: officers within TANK_GUN_HEARD know where it fired from
   * (a radio fix on the spot, not a live fix: they still have to see it to chase it).
   */
  private tankGunHeard(): void {
    if (this.liveFix || this.wanted.stars === 0) return;
    let heard = false;
    for (const [id, u] of this.police) {
      const pv = this.vehicleById(id);
      if (pv && pv.alive && u.mode !== 'leave' && dist(pv.x, pv.z, this.px, this.pz) < TANK_GUN_HEARD) heard = true;
    }
    for (const p of this.peds) if (!heard && p.alive && p.role === 'cop' && dist(p.x, p.z, this.px, this.pz) < TANK_GUN_HEARD) heard = true;
    if (!heard) return;
    this.knownX = this.px;
    this.knownZ = this.pz;
    this.knownUpdatedAt = this.time;
    for (const u of this.police.values()) {
      if (u.mode !== 'search') continue;
      u.searchX = this.px;
      u.searchZ = this.pz;
      u.repath = 0;
    }
  }

  /** At the wheel of a tank (a stolen one: the army's own are never yours to drive legally). */
  inTank(): boolean {
    const v = this.playerVehicle;
    return !!v && v.spec.kind === 'tank' && this.mode.mode === 'driving';
  }

  /** Your tank's main gun: a shell where you aim (2.5 s reload). */
  private fireTankGun(v: VehicleState, input: InputFrame): void {
    this.tankGunCd = TANK_RELOAD;
    this.tankGunHeard();
    const r = this.tankRay(v, input);
    const launcher = WEAPONS.find((w) => w.id === 'launcher')!;
    const shell = { ...launcher, damage: 220, explosive: 7, range: TANK_SHELL_RANGE, tracer: 0xffd166 };
    this.hitscan({ weapon: shell, ox: r.ox, oy: r.oy, oz: r.oz, dx: r.dx, dy: r.dy, dz: r.dz });
    this.effectsShake = Math.max(this.effectsShake, 0.6);
    this.crime('gunfire');
  }

  private readonly shellRay: ShellRay = { ox: 0, oy: 0, oz: 0, dx: 0, dy: 0, dz: 1 };
  private readonly shellHit: ShellImpact = { x: 0, y: 0, z: 0, t: 0, hits: false };

  /** The main gun's ray from the input's aim (the same one the shell is fired along). */
  private tankRay(v: VehicleState, input: InputFrame): ShellRay {
    const yaw = input.aimYaw ?? input.cameraYaw;
    const pitch = Math.max(-AIM_PITCH_LIMIT, Math.min(AIM_PITCH_LIMIT, input.aimPitch ?? input.cameraPitch));
    return tankMuzzle(v.x, v.y, v.z, yaw, pitch, this.shellRay);
  }

  /**
   * At the wheel of a tank: where a shell fired now would go off (the HUD's reticle is drawn there),
   * and how far the gun has reloaded (0..1). null when you're not in one.
   */
  tankAim: { x: number; y: number; z: number; hits: boolean; reload: number } | null = null;
  private readonly tankAimPt = { x: 0, y: 0, z: 0, hits: false, reload: 1 };

  private updateTankAim(v: VehicleState | null, input: InputFrame): void {
    if (!v || v.spec.kind !== 'tank' || this.mode.mode !== 'driving' || this.death) {
      this.tankAim = null;
      return;
    }
    const r = this.tankRay(v, input);
    // What the shell meets first: walls, the ground, poles and hedges (the same test as hitscan), and vehicles.
    let reach = this.worldReach(r.ox, r.oy, r.oz, r.dx, r.dy, r.dz, TANK_SHELL_RANGE);
    for (const o of this.vehicles) {
      if (o === v || o.driver === 'player') continue;
      const t = this.rayVsVehicle(o, r.ox, r.oy, r.oz, r.dx, r.dy, r.dz, reach);
      if (t >= 0 && t < reach) reach = t;
    }
    const hit = shellImpact(r, reach < TANK_SHELL_RANGE ? reach : Infinity, this.shellHit);
    const a = this.tankAimPt;
    a.x = hit.x;
    a.y = hit.y;
    a.z = hit.z;
    a.hits = hit.hits;
    a.reload = reloadFraction(this.tankGunCd);
    this.tankAim = a;
  }

  /**
   * The army side: soldiers on guard at Fort Bayview (and trespassers dealt with),
   * tanks rolling out at 5-6 stars, and barricades on roads out of sight from 4.
   */
  private stepArmy(dt: number): void {
    const base = this.city.base;
    const stars = this.wanted.stars;
    if (base) this.stepGarrison(dt);
    // Tanks join the hunt at 5-6 stars, out of the base gate.
    const tanks = [...this.police.keys()].filter((id) => this.vehicleById(id)?.spec.kind === 'tank').length;
    const wantTanks = stars >= 6 ? 2 : stars >= 5 ? 1 : 0;
    this.tankSpawnT -= dt;
    if (base && tanks < wantTanks && this.tankSpawnT <= 0) {
      const g = base.gate;
      if (!this.vehicles.some((o) => dist2(o.x, o.z, g.x, g.z - 6) < 36)) {
        const tk = this.spawnVehicle('tank', g.x, g.z - 6, Math.PI);
        tk.driver = 'police';
        const a = this.city.traffic.nearest(g.x, g.z - 12);
        const u = createPoliceUnit(tk.id, this.liveFix ? 'pursue' : 'search', a, this.city.traffic.neighbours(a)[0], 1);
        u.searchX = this.knownX;
        u.searchZ = this.knownZ;
        u.home = { x: g.x, z: g.z - 6 };
        this.police.set(tk.id, u);
        this.tankSpawnT = 20;
        this.notify('Tanks are rolling out of Fort Bayview');
      }
    }
    // Barricades: from 4 stars, cars set up across junctions you can't see, around where they think you
    // are; on the move, on the streets ahead of you.
    this.barricadeT -= dt;
    if (stars < 4) this.fourStarSince = -1;
    else if (this.fourStarSince < 0) this.fourStarSince = this.time;
    // A stolen tank: sooner, more often, more of them, and only on the side it's heading for.
    const tank = this.inTank();
    if (stars >= 4 && this.barricadeT <= 0 && this.time - this.fourStarSince >= (tank ? TANK_BARRICADE_DELAY : BARRICADE_DELAY)) {
      // Every BARRICADE_EVERY s (a tank: 20 s); sooner again if no car could get there to set one up.
      this.barricadeT = 2;
      let blocking = 0;
      for (const u of this.police.values()) if (u.mode === 'roadblock' || u.roadblockAt) blocking++;
      this.blockNote('barricade.try');
      const most = tank ? 6 : stars >= CITYWIDE_STARS ? BARRICADE_MAX_CITYWIDE : BARRICADE_MAX;
      if (blocking >= most) this.blockNote('barricade.reject.full');
      else if (this.placeBarricade(tank)) this.barricadeT = tank ? 20 : BARRICADE_EVERY;
    }
  }

  /**
   * One barricade: a junction out of your sight (no car swings across the road in front of you) 110-230 m
   * from where the police think you are, or, when you're on the move, down the streets ahead of you (up to
   * BARRICADE_AHEAD s of your driving) that a car can get to first. Units already out, then the station,
   * then a patrol nearby.
   */
  private placeBarricade(tank: boolean): boolean {
    const track = this.suspectTrack();
    const tv = this.playerVehicle;
    const sp = Math.hypot(track.vx, track.vz);
    // (A tank barely moving: the way its nose points.)
    const fx = sp > 2 ? track.vx / sp : tank && tv ? Math.sin(tv.heading) : 0;
    const fz = sp > 2 ? track.vz / sp : tank && tv ? Math.cos(tv.heading) : 0;
    const nodes = this.city.traffic.nodes;
    const ok = (x: number, z: number, d: number): boolean =>
      d >= 110 && dist(x, z, this.px, this.pz) >= 110 && !this.city.lineOfSight(x, z, this.px, this.pz) && !this.roadblockNear(x, z);
    let tried = false;
    if (!tank && sp > 8) {
      // On the move: the street ahead first, then any junction ahead of you in reach.
      const far = Math.max(230, Math.min(520, sp * BARRICADE_AHEAD));
      const cands: { x: number; z: number; d: number }[] = [];
      for (const { i, d } of this.junctionsAhead(track.x, track.z, fx, fz, far)) cands.push({ x: nodes[i].x, z: nodes[i].z, d });
      for (const i of this.nodesNear('traffic', track.x, track.z, 110, far)) {
        const n = nodes[i];
        const d = dist(n.x, n.z, track.x, track.z);
        if (((n.x - track.x) * fx + (n.z - track.z) * fz) / d > 0.6) cands.push({ x: n.x, z: n.z, d: d * 1.2 });
      }
      for (let k = 0; k < cands.length && k < 40; k++) {
        // (The street ahead in order, then a random pick from the rest.)
        const c = k < 6 || cands.length <= 6 ? cands[k] : cands[this.blockRng.int(6, cands.length - 1)];
        if (!ok(c.x, c.z, c.d)) continue;
        tried = true;
        // (Down the street ahead a car already out may make it, and a new one only nearer.)
        if (this.sendBlock(c.x, c.z, c.d / (sp * 1.1), 1, 'barricade', track, k >= 6) > 0) {
          this.blockNote('barricade.order');
          return true;
        }
      }
    }
    // Stopped, hiding, or nothing ahead could be reached in time: a ring round where they think you are.
    const ring = this.nodesNear('traffic', track.x, track.z, 110, 230);
    for (let n = 0; n < 30 && ring.length; n++) {
      const node = nodes[ring[this.rng.int(0, ring.length - 1)]];
      const d = dist(node.x, node.z, track.x, track.z);
      if (!ok(node.x, node.z, d) || d > 230) continue;
      if (tank && ((node.x - track.x) * fx + (node.z - track.z) * fz) / d < 0.4) continue;
      tried = true;
      if (this.sendBlock(node.x, node.z, Infinity, 1, 'barricade', track) > 0) {
        this.blockNote('barricade.order');
        return true;
      }
      break;
    }
    this.blockNote(tried ? 'barricade.reject.noCar' : 'barricade.reject.noJunction');
    return false;
  }

  /** Seconds till each launcher officer (ped id) can fire again. */
  private launcherCds = new Map<number, number>();

  /**
   * An officer with a launcher and your tank in sight (LAUNCHER_MIN_RANGE..LAUNCHER_RANGE, a clear
   * line): a traced explosive round, aimed at the hull (leading it a little), missing by more at range
   * and when the tank's moving; it goes off where it lands (explode(): the tank takes the blast, and
   * so does anyone near it; not your crime). They keep back from it (police.ts TANK_FOOT_KEEP).
   */
  private fireLauncher(p: PedState, dt: number): void {
    const cd = Math.max(0, (this.launcherCds.get(p.id) ?? this.armyRng.range(1, 3)) - dt);
    this.launcherCds.set(p.id, cd);
    const v = this.playerVehicle;
    if (cd > 0 || !p.alive || p.down || !v || this.death || !this.copsSeeing.has(p.id)) return;
    const d = dist(p.x, p.z, v.x, v.z);
    if (d < LAUNCHER_MIN_RANGE || d > LAUNCHER_RANGE) return;
    const oy = p.y + 1.5;
    const err = 0.6 + d / 40 + speed(v) * 0.18;
    const a = this.armyRng.range(0, Math.PI * 2);
    const m = this.armyRng.range(0, err);
    const tx = v.x + v.vx * (d / 60) + Math.cos(a) * m;
    const tz = v.z + v.vz * (d / 60) + Math.sin(a) * m;
    // At the hull, or the ground where it lands short.
    const ty = Math.max(this.city.groundHeight(tx, tz) + 0.4, v.y + 1.2);
    if (!this.clearShot(p.x, oy, p.z, tx, ty, tz)) return;
    this.launcherCds.set(p.id, LAUNCHER_RELOAD + this.armyRng.range(0, 1.5));
    p.heading = Math.atan2(v.x - p.x, v.z - p.z);
    p.muzzle = 0.12;
    this.tracers.push({ ax: p.x, ay: oy, az: p.z, bx: tx, by: ty, bz: tz, ttl: 0.25, police: true, color: 0xff6b35 });
    const hp = v.health;
    this.explode(tx, ty, tz, LAUNCHER_BLAST, LAUNCHER_POWER, false);
    this.bus.emit('policeLauncher', { x: tx, y: ty, z: tz, fromX: p.x, fromZ: p.z, hit: v.health < hp });
  }

  /** Tank crews fire their main gun at you when they can see you. */
  private tankFire(v: VehicleState, u: PoliceUnit): void {
    const cd = (this.tankCds.get(v.id) ?? 0) - 1 / 60;
    this.tankCds.set(v.id, cd);
    if (cd > 0 || !u.seesPlayer || this.death) return;
    const d = dist(v.x, v.z, this.px, this.pz);
    if (d > 110 || d < 12) return;
    this.tankCds.set(v.id, this.rng.range(3.5, 5.5));
    // Shells land near you: closer the closer they are.
    const miss = this.rng.range(0, Math.min(9, d / 10));
    const a = this.rng.range(0, Math.PI * 2);
    const tx = this.px + Math.cos(a) * miss;
    const tz = this.pz + Math.sin(a) * miss;
    this.tracers.push({ ax: v.x, ay: v.y + 2.1, az: v.z, bx: tx, by: this.city.groundHeight(tx, tz) + 0.5, bz: tz, ttl: 0.18, police: true });
    const hp = this.player.health;
    this.explode(tx, this.city.groundHeight(tx, tz) + 0.5, tz, 6, 90, false);
    if (this.player.health < hp) this.policeHurtAt = this.time;
  }
  private tankCds = new Map<number, number>();
  /** Last time you rammed each police car. */
  private rammedAt = new Map<number, number>();
  /** When the stars first reached 3 / 4 (-1 below): roadblocks and barricades take time to organise. */
  private threeStarSince = -1;
  private fourStarSince = -1;
  /** Last time you hurt each person (ped id) or the crew of each vehicle (seatBodyKey): one assault per 6 s. */
  private copHitAt = new Map<number, number>();

  /** Is this a new assault on them (none in the last 6 s)? Records it. */
  private freshHit(key: number): boolean {
    if (this.time - (this.copHitAt.get(key) ?? -99) <= 6) return false;
    this.copHitAt.set(key, this.time);
    if (this.copHitAt.size > 200) for (const [k, t] of this.copHitAt) if (this.time - t > 6) this.copHitAt.delete(k);
    return true;
  }

  /** NPCs (ped id) who attacked anyone, and when: police who see them deal with them. */
  private aggressors = new Map<number, number>();
  /** NPCs who attacked you, and when (self-defence). */
  private attackedYouAt = new Map<number, number>();

  /**
   * Are they attacking you right now (in a fight with you and hit or shot at you in the last
   * SELF_DEFENCE_WINDOW s)? Then your force against them is self-defence: no assault, no murder
   * charge. Someone running away is no longer attacking you.
   */
  selfDefence(p: PedState): boolean {
    if (p.role === 'cop' || !p.alive || p.mode !== 'fight' || p.fightTarget !== -1) return false;
    return this.time - (this.attackedYouAt.get(p.id) ?? -99) < SELF_DEFENCE_WINDOW;
  }

  /** Officer (ped id) -> the NPC aggressor they're dealing with (at 0 stars). */
  private collar = new Map<number, number>();
  private justiceT = 0;

  /**
   * Police deal with people they see attacking someone (street fights, shootouts, road rage,
   * a crew coming for you): patrols that see it pull up, crews get out, and officers on foot go
   * for the aggressor: cuff them, or shoot it out if they're shooting. Only while you're not
   * wanted (then you're the job).
   */
  private stepNpcJustice(dt: number): void {
    this.justiceT -= dt;
    if (this.justiceT > 0) return;
    this.justiceT = 0.25;
    if (this.aggressors.size === 0 && this.collar.size === 0) return;
    for (const [id, t] of this.aggressors) if (this.time - t > 20) this.aggressors.delete(id);
    for (const [c, a] of this.collar) {
      const cop = this.peds.find((p) => p.id === c);
      const ag = this.peds.find((p) => p.id === a);
      if (cop && cop.alive && ag && ag.alive && this.wanted.stars === 0) continue;
      this.collar.delete(c);
      // Job done: back to the car.
      const car = this.copCar.get(c);
      const u = car !== undefined ? this.police.get(car) : undefined;
      if (u && ![...this.collar.keys()].some((k) => this.copCar.get(k) === car)) {
        u.recall = true;
        u.mode = 'leave';
      }
    }
    if (this.wanted.stars > 0 || this.death) return;
    for (const [aid] of this.aggressors) {
      const ag = this.peds.find((p) => p.id === aid);
      if (!ag || !ag.alive || ag.role !== 'civ') {
        this.aggressors.delete(aid);
        continue;
      }
      // Officers on foot who see it.
      for (const p of this.peds) {
        if (p.role !== 'cop' || !p.alive || this.collar.has(p.id)) continue;
        if (dist(p.x, p.z, ag.x, ag.z) > 35 || !this.clearShot(p.x, p.y + 1.6, p.z, ag.x, ag.y + 1.2, ag.z)) continue;
        this.collar.set(p.id, ag.id);
        this.talk.react(p, 'copNpcCollar', PRIO.react, 0.4, 4);
        if (ag.armed && !ag.fists && ag.mode === 'fight') this.startFight(ag, p.id); // turns on the officer
      }
      // Patrol cars that see it pull up; a unit on the scene sends its crew out.
      for (const [vid, u] of this.police) {
        const v = this.vehicleById(vid);
        if (!v || !v.alive || !this.crewAboard(v) || isBoat(v)) continue;
        const d = dist(v.x, v.z, ag.x, ag.z);
        if (u.mode === 'patrol' && d < 60 && this.clearShot(v.x, v.y + 1.4, v.z, ag.x, ag.y + 1.2, ag.z)) {
          u.mode = 'respond';
          u.searchX = ag.x;
          u.searchZ = ag.z;
          u.onScene = 0;
          u.route = null;
        } else if (u.mode === 'respond' && d < 70 && speed(v) < 2 && (u.onScene > 0.5 || d < 25)) {
          this.dismountCrew(u, v);
          for (const [pid, car] of this.copCar) if (car === vid) this.collar.set(pid, ag.id);
        }
      }
    }
  }

  /** An officer on foot going after an NPC aggressor: close in and cuff them, or shoot if they're shooting. */
  private stepCollar(p: PedState, ag: PedState, dt: number): void {
    p.fireCooldown = Math.max(0, p.fireCooldown - dt);
    p.muzzle = Math.max(0, p.muzzle - dt);
    npcGunTick(p, p.gun ?? 'pistol', dt);
    const d = dist(p.x, p.z, ag.x, ag.z);
    const shooting = ag.armed && !ag.fists && ag.mode === 'fight';
    const keep = shooting ? 10 : 0.9;
    let tvx = 0;
    let tvz = 0;
    if (d > keep) {
      const w = footWaypoint(this.city, p.x, p.z, ag.x, ag.z);
      const wd = dist(p.x, p.z, w.x, w.z) || 1;
      const sp = d > 12 ? 5.5 : 3.8;
      tvx = ((w.x - p.x) / wd) * sp;
      tvz = ((w.z - p.z) / wd) * sp;
    }
    integrate(p, tvx, tvz, dt, this.city);
    p.heading = Math.atan2(ag.x - p.x, ag.z - p.z);
    if (shooting && d < 35 && p.fireCooldown === 0 && npcGunReady(p) && this.clearShot(p.x, p.y + 1.4, p.z, ag.x, ag.y + 1.2, ag.z)) {
      p.fireCooldown = this.rng.range(0.8, 1.4);
      p.muzzle = 0.06;
      npcGunFired(p, p.gun ?? 'pistol');
      this.npcShot(p, ag, Math.max(0.15, 0.6 - d / 50));
    } else if (!shooting && d < 1.6) {
      // Cuffed and taken away.
      this.peds = this.peds.filter((q) => q !== ag);
      this.aggressors.delete(ag.id);
      this.collar.delete(p.id);
    }
  }

  /** You hurt one of a crew's members (any way: shot, punched, run down, blown up): they want you gone. */
  private angerCrew(p: PedState): void {
    if (p.gang !== undefined) this.gangHeat[p.gang] = Math.max(this.gangHeat[p.gang], GANG_HOSTILE + 60);
  }
  /** When the current wanted level started (-1 when clean), to ramp up the response. */
  private wantedSince = -1;

  // ------------------------------------------------------------ the bay

  /** Moored boats never despawn. */
  readonly moored = new Set<number>();
  /** Moored boats the player has already taken (theft charged once). */
  readonly boatsTaken = new Set<number>();
  /** Harbour patrol boat id, if one is out. */
  private patrolBoat = -1;
  private patrolShootCd = 0;

  /** The marina where the harbour patrol is based (off the pier). */
  private get marina(): { x: number; z: number } {
    return { x: this.city.beach.maxX + 40, z: (this.city.roadsZ[12].c + this.city.roadsZ[13].c) / 2 + 60 };
  }

  private stepHarbourPatrol(dt: number): void {
    const pv = this.playerVehicle;
    const onWater = !!pv && isBoat(pv);
    let boat = this.vehicleById(this.patrolBoat);
    if (boat && boat.driver !== 'police') {
      // Taken (by you): it's no longer the harbour patrol.
      this.patrolBoat = -1;
      boat = null;
    }
    if (boat && !boat.alive) boat = null;
    if (!boat && onWater && this.wanted.stars >= 3) {
      // Launch from the marina for the bay, or from a dock on the canal / river / lake you're on.
      const here = pv ? this.city.waterAt(pv.x, pv.z) : null;
      const dock = here ? this.city.berths(here, 1, 8, 3)[0] : undefined;
      const m = dock ?? this.marina;
      const b = this.spawnVehicle('policeboat', m.x, m.z, dock ? dock.heading : Math.PI / 2);
      if (here) b.y = here.level;
      b.driver = 'police';
      b.siren = true;
      this.patrolBoat = b.id;
      this.notify('Harbour patrol launched');
      return;
    }
    if (!boat) return;
    const input: VehicleInput = { throttle: 0, steer: 0, handbrake: false, boost: false };
    const chase = this.wanted.stars > 0 && onWater && pv;
    const tx = chase ? pv.x + pv.vx * 1.2 : this.marina.x;
    const tz = chase ? pv.z + pv.vz * 1.2 : this.marina.z;
    const d = dist(boat.x, boat.z, tx, tz);
    const want = Math.atan2(tx - boat.x, tz - boat.z);
    let err = want - boat.heading;
    while (err > Math.PI) err -= Math.PI * 2;
    while (err < -Math.PI) err += Math.PI * 2;
    input.steer = Math.max(-1, Math.min(1, -err * 2));
    input.throttle = chase ? (d > 12 ? 1 : 0.2) : d > 8 ? 0.6 : 0;
    this.inputs.set(boat.id, input);
    boat.siren = !!chase;
    // Officers aboard return fire at 3+ stars.
    this.patrolShootCd = Math.max(0, this.patrolShootCd - dt);
    if (chase && d < 45 && this.patrolShootCd === 0 && this.clearShot(boat.x, boat.y + 1.6, boat.z, this.px, this.player.y + 1.2, this.pz)) {
      this.patrolShootCd = this.rng.range(0.7, 1.3);
      this.policeShot(boat.x, boat.y + 1.6, boat.z, 0.25, 'pistol', -1, boat.id);
    }
    // Back at the marina with nothing to do: tie up.
    if (!chase && d < 10) {
      this.removeVehicle(boat.id);
      this.patrolBoat = -1;
    }
  }

  // ------------------------------------------------------------ the underground

  readonly metroStations: MetroStation[];
  /** Riding the metro: where to, and seconds left underground. */
  metro: { from: number; to: number; t: number } | null = null;

  /** Metro entrance at your feet. */
  metroNear(): MetroStation | null {
    if (this.mode.mode !== 'onFoot' || this.riding || this.climbing) return null;
    return this.metroStations.find((s) => dist(s.x, s.z, this.px, this.pz) < 2.2) ?? null;
  }

  nextStation(s: MetroStation): MetroStation {
    return this.metroStations[(s.id + 1) % this.metroStations.length];
  }

  private takeMetro(s: MetroStation): void {
    if (this.cash < METRO_FARE) {
      this.notify(`The fare is $${METRO_FARE}`);
      return;
    }
    this.addCash(-METRO_FARE, 'Metro fare');
    const to = this.nextStation(s);
    this.metro = { from: s.id, to: to.id, t: METRO_DWELL + dist(s.x, s.z, to.x, to.z) / METRO_SPEED };
    // Seen going down? They'll search here and send a car to the next station.
    if (this.liveFix && this.wanted.stars > 0) {
      this.knownX = s.x;
      this.knownZ = s.z;
      this.liveFix = false;
      this.spawnPoliceUnit({ x: to.x, z: to.z });
      this.notify('Police saw you go underground.');
    }
  }

  private stepMetro(dt: number): void {
    const m = this.metro!;
    const p = this.player;
    m.t -= dt;
    // Underground: you're not on the street map.
    const from = this.metroStations[m.from];
    p.x = from.x;
    p.z = from.z;
    p.vx = p.vz = 0;
    if (m.t <= 0) {
      const to = this.metroStations[m.to];
      p.x = to.x;
      p.z = to.z;
      p.y = this.city.groundHeight(to.x, to.z);
      p.onGround = true;
      this.metro = null;
      this.notify(`${to.name} station`);
    }
  }

  // ------------------------------------------------------------ rooftops

  readonly fireEscapes: FireEscape[];
  /** What stands on the flat roofs, solid to people on foot (roofProps.ts). */
  readonly roofProps: RoofProps;
  /** Ladder you can climb from here (bottom or top), for the HUD. */
  nearLadder: { esc: FireEscape; up: boolean } | null = null;
  climbing: { esc: FireEscape; up: boolean } | null = null;
  private climbHold = 0;

  /** Hold E at the foot of a fire escape to climb, or at the top to climb down. */
  private stepLadders(input: InputFrame, dt: number): void {
    this.nearLadder = null;
    if (this.mode.mode !== 'onFoot' || this.riding || this.climbing || this.death) return;
    const p = this.player;
    for (const e of this.fireEscapes) {
      if (Math.abs(p.y - e.y0) < 1 && dist(p.x, p.z, e.x, e.z) < 1.3) this.nearLadder = { esc: e, up: true };
      else if (Math.abs(p.y - e.y1) < 0.8 && dist(p.x, p.z, e.topX, e.topZ) < 1.6) this.nearLadder = { esc: e, up: false };
      if (this.nearLadder) break;
    }
    // Let go of E between climbs (so holding it at the top doesn't send you straight back down).
    if (!input.rob) this.climbHold = 0;
    else if (this.nearLadder && this.climbHold >= 0) {
      this.climbHold += dt;
      if (this.climbHold > 0.25) {
        this.climbing = this.nearLadder;
        this.climbHold = -1;
      }
    }
  }

  private stepClimb(dt: number): void {
    const c = this.climbing!;
    const p = this.player;
    const e = c.esc;
    p.vx = p.vz = p.vy = 0;
    p.heading = e.facing + Math.PI; // facing the wall
    p.x = e.x;
    p.z = e.z;
    p.y += (c.up ? 1 : -1) * CLIMB_SPEED * dt;
    if (c.up && p.y >= e.y1) {
      p.y = e.y1;
      p.x = e.topX;
      p.z = e.topZ;
      p.onGround = true;
      this.climbing = null;
    } else if (!c.up && p.y <= e.y0) {
      p.y = e.y0;
      p.onGround = true;
      this.climbing = null;
    }
  }
  private busTimer = 2;

  // ------------------------------------------------------------ public transport

  readonly busStops: BusStop[];
  /** Riding as a passenger. */
  riding: { vehicleId: number; kind: 'bus' | 'cablecar' } | null = null;
  /** Buses: time left at the current stop, and the last stop they served. */
  private busState = new Map<number, { stopT: number; last: number }>();

  /** A bus pulls in at stops on its side of the road and waits. */
  private busAtStops(v: VehicleState, inp: VehicleInput, dt: number): void {
    const st = this.busState.get(v.id) ?? { stopT: 0, last: -1 };
    this.busState.set(v.id, st);
    if (st.stopT > 0) {
      st.stopT -= dt;
      inp.throttle = -1;
      inp.handbrake = speed(v) < 0.5;
      return;
    }
    const f = forward(v.heading);
    for (const s of this.busStops) {
      if (s.id === st.last || f.x * s.dx + f.z * s.dz < 0.8) continue;
      const ahead = (s.x - v.x) * f.x + (s.z - v.z) * f.z;
      const lat = Math.abs((s.x - v.x) * -f.z + (s.z - v.z) * f.x);
      if (ahead < -1 || ahead > 26 || lat > 5) continue;
      const sp = speed(v);
      if (ahead < 2.5) {
        if (sp < 2.5) {
          st.stopT = BUS_DWELL;
          st.last = s.id;
        }
        inp.throttle = -1;
      } else {
        // Ease in: no faster than we can stop at the kerb.
        const vmax = Math.sqrt(2 * 3 * Math.max(0, ahead - 2)) + 0.5;
        if (sp > vmax) inp.throttle = -1;
        else inp.throttle = Math.min(inp.throttle, 0.4);
      }
      return;
    }
  }

  /** A bus waiting at a stop, or the cable car stopped, within a step or two. */
  transitNear(): { vehicle: VehicleState; kind: 'bus' | 'cablecar' } | null {
    for (const v of this.vehicles) {
      if (!v.alive || dist(v.x, v.z, this.px, this.pz) > v.spec.length / 2 + 3) continue;
      if (v.spec.kind === 'bus' && v.driver === 'npc' && (this.busState.get(v.id)?.stopT ?? 0) > 0) return { vehicle: v, kind: 'bus' };
      const cc = this.cableCars.get(v.id);
      if (cc && cc.stopT > 0) return { vehicle: v, kind: 'cablecar' };
    }
    return null;
  }

  private board(t: { vehicle: VehicleState; kind: 'bus' | 'cablecar' }): void {
    const fare = t.kind === 'bus' ? BUS_FARE : CABLE_CAR_FARE;
    if (this.cash < fare) {
      this.notify(`The fare is $${fare}`);
      return;
    }
    // A driver who knows half the city's police are after you keeps the doors shut (sometimes).
    if (this.wanted.stars >= TRANSIT_REFUSE_STARS && this.rng.chance(0.6)) {
      this.notify(t.kind === 'bus' ? "The driver won't open the doors for you" : 'The gripman waves you off');
      if (t.kind === 'bus') this.sayKey('busDriver', t.vehicle.id, ['Not today. Doors are staying shut.'], { t: 2.6 });
      return;
    }
    this.addCash(-fare, t.kind === 'bus' ? 'Bus fare' : 'Cable car fare');
    this.riding = { vehicleId: t.vehicle.id, kind: t.kind };
    if (t.kind === 'bus') this.sayKey('busDriver', t.vehicle.id, ['Fare\'s in. Find a seat.', 'Hold on to something.'], { t: 2.4 });
  }

  /**
   * Police who see you riding a bus or the cable car while you're wanted have it stopped where it
   * is (the driver pulls up; officers come to the door). Held until you get off or the stars go.
   */
  pulledOver = -1;

  private stepPulledOver(): void {
    if (!this.riding || this.wanted.stars === 0) {
      this.pulledOver = -1;
      return;
    }
    if (this.pulledOver !== this.riding.vehicleId && this.liveFix) {
      this.pulledOver = this.riding.vehicleId;
      this.notify(this.riding.kind === 'bus' ? 'Police are pulling the bus over' : 'Police stopped the cable car');
    }
  }

  private getOff(thrown: boolean): void {
    const rv = this.riding ? this.vehicleById(this.riding.vehicleId) : null;
    this.riding = null;
    this.climbing = null;
    this.metro = null;
    if (!rv) return;
    // Step off onto the kerb side.
    const r = right(rv.heading);
    const p = this.player;
    p.x = rv.x + r.x * (rv.spec.width / 2 + 1);
    p.z = rv.z + r.z * (rv.spec.width / 2 + 1);
    p.y = this.city.groundHeight(p.x, p.z);
    p.vx = p.vz = 0;
    if (thrown) this.notify('Everybody off!');
  }

  // ------------------------------------------------------------ gangs

  private crewDefendT = GANGS.map(() => -99);

  /** Police shooting on a crew's turf: the crew's armed members turn on the nearest officers. */
  private crewDefends(x: number, z: number): void {
    const g = turfAt(this.turf, x, z);
    if (g < 0 || this.time - this.crewDefendT[g] < 2) return;
    this.crewDefendT[g] = this.time;
    for (const p of this.peds) {
      if (p.gang !== g || !p.alive || !p.armed || p.mode === 'fight') continue;
      if (dist(p.x, p.z, x, z) > 45) continue;
      let best: PedState | null = null;
      let bd = 50;
      for (const c of this.peds) {
        if (c.role !== 'cop' || !c.alive) continue;
        const d = dist(c.x, c.z, p.x, p.z);
        if (d < bd) {
          bd = d;
          best = c;
        }
      }
      if (best) {
        this.startFight(p, best.id);
        p.timer = 30;
      }
    }
  }

  /**
   * Now and then the other crew turns up on a corner looking for trouble: a short, rare shootout
   * at the turf (seeded, out of your sight). Returns false when no corner is manned nearby.
   */
  private rivalClash(): boolean {
    for (const t of this.turf) {
      const d = dist(t.spot.x, t.spot.z, this.px, this.pz);
      if (d < 40 || d > 150) continue;
      const home = this.peds.filter((p) => p.alive && p.gang === t.gang && p.post && dist(p.x, p.z, t.spot.x, t.spot.z) < 8);
      if (!home.length) continue;
      const rival = (t.gang + 1) % GANGS.length;
      const a = this.rng.range(0, Math.PI * 2);
      for (let k = 0; k < 2; k++) {
        const r = this.spawnPed(t.spot.x + Math.cos(a) * (14 + k * 2), t.spot.z + Math.sin(a) * (14 + k * 2), 'civ');
        r.gang = rival;
        r.shirt = GANGS[rival].color;
        r.pants = 0x111827;
        r.armed = true;
        r.brave = true;
        const foe = home[k % home.length];
        this.startFight(r, foe.id);
        r.timer = 25;
        if (foe.mode !== 'fight') {
          foe.armed = foe.armed || this.rng.chance(0.5);
          this.startFight(foe, r.id);
        }
      }
      return true;
    }
    return false;
  }

  readonly turf: Turf[];
  /** How much each crew wants you gone (>= GANG_HOSTILE: they come for you). */
  readonly gangHeat = GANGS.map(() => 0);
  /** Crew whose turf you're on (-1 if none). */
  onTurf = -1;
  private gangSpawnT = 0;

  private stepGangs(dt: number): void {
    // Keep each corner manned while you're nearby (they arrive out of sight).
    this.gangSpawnT -= dt;
    if (this.gangSpawnT <= 0) {
      this.gangSpawnT = 1.5;
      for (const t of this.turf) {
        const d = dist(t.spot.x, t.spot.z, this.px, this.pz);
        if (d > 170) continue;
        const crew = this.peds.filter((p) => p.alive && p.gang === t.gang && p.post && dist(p.post.x, p.post.z, t.spot.x, t.spot.z) < 1);
        if (crew.length >= CREW_SIZE) continue;
        if (d < 60 && this.clearShot(t.spot.x, 1.6, t.spot.z, this.px, this.player.y + 1.6, this.pz)) continue;
        const g = GANGS[t.gang];
        const p = this.spawnPed(t.spot.x + this.rng.range(-2.5, 2.5), t.spot.z + this.rng.range(-2.5, 2.5), 'civ');
        p.gang = t.gang;
        p.post = { x: t.spot.x, z: t.spot.z };
        p.shirt = g.color;
        p.pants = 0x111827;
        p.armed = this.rng.chance(0.55);
        p.brave = true;
        p.wallet = this.rng.int(80, 600);
        p.mode = 'idle';
        p.timer = 1e9;
        p.heading = this.rng.range(-Math.PI, Math.PI);
      }
    }
    // Where are you, and what are you doing there?
    const was = this.onTurf;
    this.onTurf = this.mode.mode === 'onFoot' || this.playerVehicle ? turfAt(this.turf, this.px, this.pz) : -1;
    if (this.onTurf >= 0 && was !== this.onTurf) this.notify(`${GANGS[this.onTurf].name} territory`);
    for (let g = 0; g < GANGS.length; g++) {
      let near = false;
      for (const p of this.peds) if (p.gang === g && p.alive && dist(p.x, p.z, this.px, this.pz) < 8) near = true;
      if (this.onTurf === g && this.gunDrawn()) this.gangHeat[g] += dt * 9;
      else if (near && this.mode.mode === 'onFoot') this.gangHeat[g] += dt * 1.4; // loitering on their corner
      else this.gangHeat[g] = Math.max(0, this.gangHeat[g] - dt * (this.onTurf === g ? 0.3 : 1));
      this.gangHeat[g] = Math.min(this.gangHeat[g], 200);
      if (this.gangHeat[g] < GANG_HOSTILE || this.death) continue;
      // Hostile: anyone from the crew who can see you comes for you.
      for (const p of this.peds) {
        if (p.gang !== g || !p.alive || p.mode === 'fight') continue;
        const d = dist(p.x, p.z, this.px, this.pz);
        if (d > 45 || !this.clearShot(p.x, p.y + 1.6, p.z, this.px, this.player.y + 1.2, this.pz)) continue;
        this.startFight(p, -1);
        p.timer = 30;
      }
    }
  }
  /** Traffic cars you crashed into, and when their driver gets out to deal with you. */
  private crashedDrivers = new Map<number, number>();

  /** After a crash the other driver steps out: hotheads come at you, others take a look and phone it in. */
  private stepCrashedDrivers(): void {
    for (const [id, at] of this.crashedDrivers) {
      const v = this.vehicleById(id);
      if (!v || !v.alive || v.driver !== 'npc') {
        this.crashedDrivers.delete(id);
        continue;
      }
      if (this.time < at || speed(v) > 1.5) continue;
      this.crashedDrivers.delete(id);
      this.traffic.delete(id);
      v.driver = 'none';
      this.keyed.add(v.id);
      const l = right(v.heading);
      const p = this.spawnPed(v.x - l.x * (v.spec.width / 2 + 0.8), v.z - l.z * (v.spec.width / 2 + 0.8), 'civ');
      this.owners.set(v.id, p.id);
      p.face = driverFace(v.id);
      p.heading = Math.atan2(this.px - p.x, this.pz - p.z);
      const per = this.persona(p);
      if (this.mode.mode !== 'onFoot' && this.playerVehicle && dist(this.px, this.pz, p.x, p.z) < 25 && (p.brave || per.temper > 0.75)) {
        p.mode = 'watch';
        p.threatX = this.px;
        p.threatZ = this.pz;
        this.sayKey('driverCrashOut', p, ["Hey! Are you blind?", "You hit my car! Get out here!", 'Look at my bumper! Look at it!', "Oh, you're paying for this."], { t: 3.5 });
      } else {
        p.mode = 'watch';
        p.threatX = v.x;
        p.threatZ = v.z;
      }
    }
  }
  /** Pedestrians you hit with a car, and when (so a death replaces the hit, not stacks on it). */
  private recentlyHit = new Map<number, number>();
  /** When each car last knocked the player down (one hit per car per second). */
  private runOverAt = new Map<number, number>();
  /** Last time each pedestrian was hit by a vehicle (one hit per second, like runOverAt). */
  private pedRunOverAt = new Map<number, number>();

  // ------------------------------------------------------------ services

  /** A service you can use right here (for the HUD prompt). */
  nearService: { kind: 'meal' | 'clinic' | 'respray' | 'garage'; label: string; price: number; progress: number } | null = null;
  private serviceT = 0;
  private refusedRespray = -99;
  private dinerSpots: { x: number; z: number; y: number }[] | null = null;

  /** Order spots in every diner: the middle of the room, near the counter. */
  get diners(): { x: number; z: number; y: number }[] {
    if (!this.dinerSpots) {
      this.dinerSpots = this.city.buildings
        .filter((b) => b.interior === 'diner')
        .map((b) => {
          const f = b.room;
          const d = Math.min(4, f.depth * 0.45);
          return { x: f.ox + f.ix * d, z: f.oz + f.iz * d, y: b.base };
        });
    }
    return this.dinerSpots;
  }

  /**
   * Places that do something for you: diners serve hot meals, the hospital
   * treats walk-ins, and dealerships run a body shop (repair, respray and new
   * plates, which takes a reported car off the police list). Hold E.
   */
  private stepServices(input: InputFrame, dt: number): void {
    const prev = this.nearService?.kind;
    this.nearService = null;
    if (this.death || this.wanted.stars > 0) {
      this.serviceT = 0;
      return;
    }
    const v = this.playerVehicle;
    if (this.mode.mode === 'onFoot') {
      if (this.isOpen('diner') && this.diners.some((d) => dist(d.x, d.z, this.px, this.pz) < 3 && Math.abs(d.y - this.player.y) < 1.5)) {
        this.nearService = { kind: 'meal', label: 'Hot meal', price: 18, progress: 0 };
      } else {
        const h = this.locations.find((l) => l.kind === 'hospital' && dist(l.x, l.z, this.px, this.pz) < 2.6);
        if (h && this.player.health < PLAYER_MAX_HEALTH) this.nearService = { kind: 'clinic', label: 'See a doctor', price: 150, progress: 0 };
      }
    } else if (v && this.mode.mode === 'driving' && speed(v) < 1) {
      const shop = this.isOpen('dealership') ? this.locations.find((l) => l.kind === 'dealership' && dist(l.building.door.x, l.building.door.z, v.x, v.z) < 14) : undefined;
      const home = this.garageHere(v);
      if (home >= 0 && !shop) {
        const why = this.ownedCars.some((c) => c.vehicleId === v.id) ? null : garageRefusal(v.spec, isPoliceVehicle(v), this.hotVehicles.has(v.id));
        if (!why) {
          if (!this.ownedCars.some((c) => c.vehicleId === v.id)) this.nearService = { kind: 'garage', label: 'Keep it in your garage', price: 0, progress: 0 };
        } else if (this.time - this.refusedRespray > 20) {
          this.notify(why);
          this.refusedRespray = this.time;
        }
      } else if (shop && isPoliceVehicle(v)) {
        if (this.time - this.refusedRespray > 20) this.notify("The body shop won't touch a police car");
        this.refusedRespray = this.time;
      } else if (shop) this.nearService = { kind: 'respray', label: 'Repair, respray and new plates', price: 400, progress: 0 };
    }
    const s = this.nearService;
    if (!s || s.kind !== prev || !input.rob) {
      this.serviceT = 0;
      return;
    }
    this.serviceT += dt;
    s.progress = Math.min(1, this.serviceT / 1.2);
    if (this.serviceT < 1.2) return;
    this.serviceT = -999; // once per hold
    if (this.cash < s.price) {
      this.notify(`That's $${s.price}. You don't have it on you.`);
      return;
    }
    if (s.kind === 'garage' && v) {
      this.keepInGarage(v);
      return;
    }
    this.addCash(-s.price, s.label);
    const p = this.player;
    if (s.kind === 'meal') {
      p.hunger = Math.min(100, p.hunger + 75);
      p.energy = Math.min(100, p.energy + 10);
      p.health = Math.min(PLAYER_MAX_HEALTH, p.health + 10);
      this.notify('A proper meal. You feel human again.');
    } else if (s.kind === 'clinic') {
      p.health = PLAYER_MAX_HEALTH;
      this.notify('Patched up. Try not to come back.');
    } else if (v) {
      // Everything: bodywork and parts, tyres, glass, bullet holes, the tank.
      repairVehicle(v);
      const colors = [0x111827, 0xffffff, 0x8d99ae, 0x1d3557, 0x7f1d1d, 0x14532d, 0xd4a373];
      v.color = colors[(colors.indexOf(v.color) + 1 + this.rng.int(0, colors.length - 2)) % colors.length];
      const wasHot = this.hotVehicles.delete(v.id);
      this.keyed.add(v.id);
      this.notify(wasHot ? 'Fixed, new paint and plates. The police are looking for a different car now.' : 'Fixed and freshly painted.');
    }
  }

  // ------------------------------------------------------------ conversation

  /** The line on screen right now (one subtitle, nothing more; talkRun.ts decides who gets it). */
  speech: Speech | null = null;
  /** A screen is open (main.ts): nobody talks unprompted. */
  quiet = false;
  /** Who you'd talk to if you pressed T (for the HUD prompt). */
  talkTarget: PedState | null = null;
  private convo = new Map<number, { talks: number; provokes: number; last: number }>();

  persona(p: PedState): Persona {
    return personaOf(p.id, this.city.seed, pedFace(p), p.role === 'cop', !!p.wild && !p.fixed && p.gang === undefined);
  }

  /** Display name: "Marisol, barista" / "Officer Reyes" / "Theo, clerk". */
  speakerName(p: PedState): string {
    if (p.role === 'cop') return officerName(p.id, this.city.seed, !!p.soldier);
    if (p.gang !== undefined) return `${this.persona(p).name}, ${GANGS[p.gang].name}`;
    const per = this.persona(p);
    return p.fixed ? `${per.name}, clerk` : `${per.name}, ${per.archetype.label}`;
  }

  /** Put a line on screen (and in the voice) through the priority rules (talkRun.ts). */
  say(text: string, o: SayOpts = {}): boolean {
    return this.talk.show(text, o);
  }

  /** A bank line (lines/keys.ts) said by this person or from this vehicle's driver's seat, with fallbacks. */
  sayKey(key: Key, who: PedState | number, fallback?: readonly string[], o?: SayOpts): boolean {
    return this.talk.sayKey(key, who, fallback, o);
  }

  /** Someone the activities are keeping in the world (their people don't chat with strangers). */
  keepsForActivity(id: number): boolean {
    return id >= ACTIVITY_ID && (this.contracts.keepsPed(id) || this.fence.keepsPed(id) || this.club.keepsPed(id) || this.streetEvents.keepsPed(id) || this.races.keepsPed(id) || this.heists.keepsPed(id));
  }

  private stepTalk(input: InputFrame, dt: number): void {
    if (this.speech) {
      this.speech.t -= dt;
      if (this.speech.t <= 0) this.speech = null;
    }
    this.talk.step(dt);
    this.talkTarget = null;
    if (this.mode.mode !== 'onFoot' || this.death) return;
    // The person in front of you, close enough to talk to.
    const f = forward(this.player.heading);
    let best = 3.4;
    for (const p of this.peds) {
      // Not someone fighting you (or cowering); two brawlers going at each other can be talked down.
      if (!p.alive || p.mode === 'cower' || (p.mode === 'fight' && !(p.fightTarget >= 0 && this.streetEvents.isCulprit(p.id)))) continue;
      const dx = p.x - this.px;
      const dz = p.z - this.pz;
      const d = Math.hypot(dx, dz);
      if (d > best || (dx * f.x + dz * f.z) / (d || 1) < 0.35) continue;
      if (Math.abs(p.y - this.player.y) > 1.5) continue;
      best = d;
      this.talkTarget = p;
    }
    const p = this.talkTarget;
    if (!p || (!input.talk && !input.provoke)) return;
    if (input.talk && this.activityTalk(p)) return;
    const c = this.convo.get(p.id) ?? { talks: 0, provokes: 0, last: -99 };
    if (this.time - c.last > 90) {
      c.talks = 0;
      c.provokes = 0;
    }
    c.last = this.time;
    this.convo.set(p.id, c);
    const per = this.persona(p);
    const district = this.city.districtAt(p.x, p.z);
    const yaw = input.aimYaw ?? input.cameraYaw;
    const ctx: TalkContext = {
      hour: this.clock * 24,
      district: district.id,
      talks: c.talks,
      provokes: c.provokes,
      wanted: this.wanted.stars,
      notorious: threatLevel(this.record) >= 3,
      gunOut: this.gunDrawn(),
      hurt: this.player.health < 45,
      tired: this.player.energy < 25,
      hungry: this.player.hunger < 30,
      role: p.role === 'cop' ? 'cop' : p.fixed ? 'clerk' : p.gang !== undefined ? 'gang' : 'civ',
      armed: p.armed,
      brave: p.brave,
      aiming: this.gunDrawn() && inViewCone(this.px, this.pz, yaw, 0.5, 15, p.x, p.z),
      hurtByYou: p.hurtByYouAt !== undefined && this.time - p.hurtByYouAt < 120,
      hurtByYouLimb: !!p.hurtLimb,
      hurtOther: p.hurtOtherAt !== undefined && this.time - p.hurtOtherAt < 120 && p.health < (p.maxHealth ?? p.health) * 0.9,
      downed: p.down !== undefined && p.down > 0,
      disguised: this.player.buffs.disguise > 0,
      inCar: false,
      swimming: this.player.swimming || this.time - this.talk.wetAt < 30,
      heroFull: input.provoke && heroSlots(this.activeHeroes()) <= 0,
      recall: this.talk.recallFor(p, !!input.provoke) ?? undefined,
    };
    // Lines from the voice-line banks for this person (the old built-in ones while a key is empty).
    // (your own provoking lines, youProvoke1-3, filter on the person you say them to: their sex, age, job)
    const sp = this.talk.speakerOf(p, per);
    // (detail tokens: what this person remembers, your car, your gun: lines/tokens.ts)
    const tok = this.talk.prepTokens(p, ctx.recall?.key ?? '');
    const say: Say = (key, fallback) => this.talk.line(key, sp, p.x, p.z, undefined, undefined, undefined, tok) ?? this.talk.rng.pick(fallback);
    const ex = input.provoke ? provokeLine(per, ctx, this.talk.rng, say) : talkTo(per, ctx, this.talk.rng, say);
    if (p.gang !== undefined) this.gangHeat[p.gang] += input.provoke ? 18 : 4;
    if (input.provoke) c.provokes++;
    else c.talks++;
    this.talk.interrupt(p);
    this.say(ex.them, { ped: p, you: ex.you, key: ex.key, prio: PRIO.convo, t: 3.2 + ex.them.length * 0.045 + (ex.you ? 1 + ex.you.length * 0.03 : 0) });
    // How they react.
    const face = () => {
      p.heading = Math.atan2(this.px - p.x, this.pz - p.z);
      p.vx = 0;
      p.vz = 0;
    };
    let reaction = ex.reaction;
    // Squaring up to (or pulling a gun on) a wanted man is a have-a-go hero: held to the cap
    // (heroes.ts); with it full they run like everyone else.
    if ((reaction === 'fight' || reaction === 'gun') && ctx.role === 'civ' && (ctx.wanted > 0 || ctx.notorious) && heroSlots(this.activeHeroes()) <= 0) reaction = 'flee';
    switch (reaction) {
      case 'chat':
      case 'warn':
        face();
        if (!p.fixed && p.role !== 'cop') {
          p.mode = 'idle';
          p.timer = 7;
        }
        break;
      case 'retort':
        face();
        if (!p.fixed) {
          // Say their piece, then carry on (a little faster).
          p.mode = 'flee';
          p.timer = 2.5;
          p.threatX = this.px;
          p.threatZ = this.pz;
          p.coverX = undefined;
          p.coverZ = undefined;
        }
        break;
      case 'leave':
        if (!p.fixed && p.role !== 'cop') {
          p.mode = 'walk';
          const n = this.city.peds.nearest(p.x - (this.px - p.x) * 3, p.z - (this.pz - p.z) * 3);
          p.to = n;
        }
        break;
      case 'flee':
        if (!p.fixed) scare(p, this.px, this.pz, 1, 8);
        break;
      case 'fight':
        face();
        this.startFight(p, -1);
        p.fists = true;
        break;
      case 'gun':
        face();
        this.startFight(p, -1);
        break;
      case 'arrest':
        face();
        this.reportedByPolice('disorderly');
        break;
    }
  }

  // ------------------------------------------------------------ investigations

  /** Bodies you left behind, and whether anyone has found them yet. */
  readonly bodies = new Map<number, { crime: Crime; found: boolean; callT: number; finder: number; vehicleId?: number; at?: number }>();
  /** Police canvassing an area around a body, with no suspect yet. */
  investigation: { x: number; z: number; t: number; crime: Crime } | null = null;
  /** The police know what you look like (from a recent chase), until `until`. */
  description: { until: number; stars: number } | null = null;
  private describedThisChase = false;
  private bodyScan = 0;

  /**
   * Bodies get found: an officer who sees one reacts at once; a passer-by runs
   * off and phones it in a few seconds later (unless something happens to them
   * first). With no description of the killer, the police canvass the area.
   */
  private stepBodies(dt: number): void {
    this.bodyScan -= dt;
    const scan = this.bodyScan <= 0;
    if (scan) this.bodyScan = 0.4;
    for (const [id, b] of this.bodies) {
      if (b.found) continue;
      // A body in a car (killed in their seat) is where the car is.
      const car = b.vehicleId !== undefined ? this.vehicleById(b.vehicleId) : null;
      const body: { x: number; y: number; z: number; deadTime: number } | undefined = b.vehicleId !== undefined
        ? car && (car.deadDriver || this.deadPassengers.has(car.id)) ? { x: car.x, y: car.y + 0.8, z: car.z, deadTime: this.time - (b.at ?? 0) } : undefined
        : this.peds.find((p) => p.id === id);
      if (!body) {
        this.bodies.delete(id);
        continue;
      }
      if (b.callT >= 0) {
        const finder = this.peds.find((p) => p.id === b.finder);
        if (!finder || !finder.alive) {
          b.callT = -1; // they never made the call
          continue;
        }
        b.callT -= dt;
        if (b.callT <= 0) {
          b.found = true;
          this.bodyFound(body.x, body.z, b.crime, false);
        }
        continue;
      }
      if (!scan || body.deadTime < 3) continue;
      const sees = (x: number, y: number, z: number, r: number) => dist(x, z, body.x, body.z) < r && this.clearShot(x, y, z, body.x, body.y + 0.3, body.z);
      let copFound = false;
      for (const [vid] of this.police) {
        const v = this.vehicleById(vid);
        if (v && v.alive && sees(v.x, v.y + 1.4, v.z, 25)) copFound = true;
      }
      for (const p of this.peds) if (p.role === 'cop' && p.alive && sees(p.x, p.y + 1.6, p.z, 25)) copFound = true;
      if (copFound) {
        b.found = true;
        this.bodyFound(body.x, body.z, b.crime, true);
        continue;
      }
      for (const p of this.peds) {
        // Crews don't phone the police, whatever they find.
        if (p.role !== 'civ' || p.gang !== undefined || !p.alive || p.fixed || (p.mode !== 'walk' && p.mode !== 'idle')) continue;
        // Someone slumped in a car is only noticed up close.
        if (!sees(p.x, p.y + 1.6, p.z, car ? 9 : 14)) continue;
        b.callT = this.rng.range(4, 7.5);
        b.finder = p.id;
        scare(p, body.x, body.z, 1, 10);
        this.talk.react(p, 'seeBody', PRIO.react, 0.3, 3);
        break;
      }
    }
  }

  private bodyFound(x: number, z: number, crime: Crime, byPolice: boolean): void {
    this.pushNews(bodyFoundHeadline(this.city.districtAt(x, z).name, this.newsRng), true);
    if (this.wanted.stars > 0) return; // they're already after you
    this.notify(byPolice ? 'Police found a body. They are searching the area.' : 'Someone found a body and called it in. Police are searching the area.');
    if (this.investigation) {
      this.investigation.x = x;
      this.investigation.z = z;
      this.investigation.t = 0;
      return;
    }
    this.investigation = { x, z, t: 0, crime };
    // Nearby patrols head over; two more units come from the station.
    for (const [id, u] of this.police) {
      const v = this.vehicleById(id);
      if (!v || u.mode !== 'patrol' || dist(v.x, v.z, x, z) > 300) continue;
      u.mode = 'respond';
      u.searchX = x;
      u.searchZ = z;
      u.onScene = 0;
      u.route = null;
      u.investigating = true;
    }
    for (let k = 0; k < 2; k++) {
      const v = this.spawnPoliceUnit({ x, z });
      if (v) this.police.get(v.id)!.investigating = true;
    }
  }

  /** Units canvass the streets around the scene; anyone acting suspicious gets stopped. */
  private stepInvestigation(dt: number): void {
    const inv = this.investigation;
    if (!inv) return;
    inv.t += dt;
    if (this.wanted.stars > 0 || inv.t > 180) {
      for (const u of this.police.values()) if (u.investigating) {
        u.investigating = false;
        if (this.wanted.stars === 0) u.mode = 'leave';
      }
      this.investigation = null;
      return;
    }
    // Keep the units moving between junctions near the scene.
    const nodes = this.city.traffic.nodes;
    for (const u of this.police.values()) {
      if (!u.investigating || u.mode !== 'respond' || u.onScene < 8) continue;
      const ring = this.nodesNear('traffic', inv.x, inv.z, 0, 160);
      for (let n = 0; n < 12 && ring.length; n++) {
        const c = nodes[ring[this.rng.int(0, ring.length - 1)]];
        u.searchX = c.x;
        u.searchZ = c.z;
        u.onScene = 0;
        u.route = null;
        break;
      }
    }
    // Who looks like the killer? A gun in hand, or hanging around the body.
    if (this.death || dist(this.px, this.pz, inv.x, inv.z) > 260) return;
    const watched = [...this.police.values()].some((u) => u.seesPlayer) || this.copsSeeing.size > 0;
    if (!watched) return;
    const nearScene = dist(this.px, this.pz, inv.x, inv.z) < 12;
    if (this.gunDrawn() || nearScene) {
      this.investigation = null;
      markKnown(this.record, inv.crime);
      this.wanted.commit(inv.crime);
      this.wanted.setMinimum(2);
      this.liveFix = true;
      this.anonymous = false;
      this.knownX = this.px;
      this.knownZ = this.pz;
      this.describedThisChase = true;
      this.notify(this.gunDrawn() ? 'Police: armed suspect near the murder scene!' : 'Police: suspect at the scene!');
    }
  }

  /** Everything worth keeping between sessions (the world itself regenerates from the seed). */
  exportSave(): SaveData {
    return {
      version: 1,
      seed: this.city.seed,
      cash: this.cash,
      // Flags kept for older builds reading this save; slots + locker are the real thing.
      owned: WEAPONS.map((_w, i) => owns(this.player, i)),
      carried: WEAPONS.map((_w, i) => carries(this.player, i)),
      slots: [...this.player.slots],
      locker: [...this.player.locker],
      armor: this.player.armor,
      scanner: this.ownsAnywhere('scanner'),
      record: JSON.parse(JSON.stringify(this.record)),
      stats: { ...this.stats },
      bank: this.bank,
      homes: [...this.homes],
      clock: this.clock,
      hunger: this.player.hunger,
      energy: this.player.energy,
      // Old fishing fields, for older builds reading this save; the inventory below is the real thing.
      rod: this.ownsAnywhere('rod'),
      worms: countOf(this.player.pack, 'worms'),
      lures: countOf(this.player.pack, 'lures'),
      bag: bagOf(this.player.pack),
      pack: this.player.pack.map((x) => ({ ...x })),
      keyItems: [...this.player.keyItems],
      lockerItems: this.player.lockerItems.map((x) => ({ ...x })),
      home: { guns: [...this.player.home.guns], items: this.player.home.items.map((x) => ({ ...x })) },
      contracts: this.contracts.save(),
      chop: this.chop.save(),
      heists: this.heists.save(),
      club: this.club.save(),
      hotGoods: Object.fromEntries([...this.hotGoods].filter(([, t]) => t > this.time).map(([id, t]) => [id, Math.round(t - this.time)])),
      waypoint: this.waypoint ? { ...this.waypoint } : null,
      cars: saveCars(this.ownedCars),
      outfit: this.outfit,
      pos: this.savePos(),
    };
  }

  /**
   * Never leave you with no gun at all: if the police took everything you had and the
   * locker is empty, you still have the old pistol you keep at home.
   */
  ensureSidearm(): void {
    const p = this.player;
    const gun = (g: number) => g >= 0 && !WEAPONS[g].melee;
    if (p.slots.some(gun) || p.locker.some(gun) || p.home.guns.some(gun)) {
      if (!p.slots.some(gun)) this.notify(`Your guns are in your ${p.locker.some(gun) ? 'locker at any gun store (T at the locker)' : 'stash at home'}`);
      return;
    }
    const k = giveGun(p, weaponIndex('pistol'));
    this.notify(`You dug out your spare pistol (press ${k >= 0 ? k + 1 : 'Q'} to draw it)`);
  }

  importSave(d: SaveData): void {
    if (d.version !== 1) return;
    this.cash = d.cash;
    const p = this.player;
    if (Array.isArray(d.slots)) {
      // Weapon keys and locker (gun instances; duplicates allowed).
      const ok = (g: unknown): g is number => typeof g === 'number' && Number.isInteger(g) && g > 0 && g < WEAPONS.length;
      p.slots = Array.from({ length: SLOT_COUNT }, (_x, k) => (ok(d.slots![k]) ? d.slots![k] : -1));
      p.locker = (d.locker ?? []).filter(ok);
    } else {
      // Older saves: owned / carried flags per gun (and before that, everything owned was carried).
      const m = migrateGuns(d.owned ?? [], d.carried);
      p.slots = m.slots;
      p.locker = m.locker;
    }
    p.weapon = 0;
    this.player.armor = d.armor;
    this.record = d.record;
    this.stats = { ...this.stats, ...d.stats };
    this.bank = d.bank ?? 0;
    for (const h of d.homes ?? []) this.homes.add(h);
    if (d.clock !== undefined) this.clock = d.clock;
    if (d.hunger !== undefined) this.player.hunger = d.hunger;
    if (d.energy !== undefined) this.player.energy = d.energy;
    // The inventory; saves from before it: the scanner flag, rod, bait and the fishing bag go into the backpack.
    if (Array.isArray(d.pack)) {
      // Nitro canisters are gone (real cars, no nitro): any an old save still holds are refunded.
      const nitro = [d.pack, d.lockerItems, d.home?.items].reduce((n, l) => n + (Array.isArray(l) ? l.reduce((m, x) => m + (x && x.id === 'nitro' && x.n > 0 ? Math.floor(x.n) : 0), 0) : 0), 0);
      if (nitro > 0) {
        this.cash += nitro * NITRO_REFUND;
        this.notify(`Nitro canisters aren't sold any more: $${(nitro * NITRO_REFUND).toLocaleString()} refunded`);
      }
      p.pack = cleanStacks(d.pack);
      p.lockerItems = cleanStacks(d.lockerItems);
      const ok = (g: unknown): g is number => typeof g === 'number' && Number.isInteger(g) && g > 0 && g < WEAPONS.length;
      p.home = { guns: (d.home?.guns ?? []).filter(ok), items: cleanStacks(d.home?.items) };
      p.keyItems = Array.from({ length: SLOT_COUNT }, (_x, k) => {
        const id = d.keyItems?.[k];
        return typeof id === 'string' && p.slots[k] < 0 && countOf(p.pack, id) > 0 ? id : null;
      });
    } else {
      p.pack = migrateItems(d);
      p.lockerItems = [];
      p.home = { guns: [], items: [] };
      p.keyItems = new Array<string | null>(SLOT_COUNT).fill(null);
    }
    this.contracts.load(d.contracts);
    this.chop.load(d.chop);
    this.heists.load(d.heists);
    this.club.load(d.club);
    for (const [id, left] of Object.entries(d.hotGoods ?? {})) if (typeof left === 'number' && left > 0) this.hotGoods.set(id, this.time + left);
    const w = d.waypoint;
    if (w && typeof w.x === 'number' && typeof w.z === 'number') this.setWaypoint(w.x, w.z, String(w.label ?? ''), typeof w.ref === 'string' ? w.ref : undefined);
    this.lastContract = this.contracts.contract;
    // Your cars (back in their garages) and where you were (same city only: another seed, another map).
    this.ownedCars = loadCars(d.cars, (k) => k in SPECS, this.city.buildings.length).filter((c) => this.homes.has(c.garage) || this.city.locations.some((l) => l.kind === 'dealership' && this.city.buildings.indexOf(l.building) === c.garage));
    this.garageSpotCache.clear();
    if (typeof d.outfit === 'string' && OUTFITS.some((o) => o.id === d.outfit)) this.outfit = d.outfit;
    const pos = d.pos;
    if (pos && d.seed === this.city.seed && [pos.x, pos.y, pos.z, pos.heading].every((n) => typeof n === 'number' && Number.isFinite(n)) && pos.x >= this.city.bounds.minX && pos.x <= this.city.bounds.maxX && pos.z >= this.city.bounds.minZ && pos.z <= this.city.bounds.maxZ) {
      p.x = pos.x;
      p.y = pos.y;
      p.z = pos.z;
      p.heading = pos.heading;
      p.vx = p.vz = 0;
      this.knownX = p.x;
      this.knownZ = p.z;
      if (typeof pos.bed === 'number' && this.homes.has(pos.bed)) this.sleptIn = pos.bed;
    }
    this.ensureSidearm();
  }

  /** Time of day 0..1 (0 = midnight, 0.5 = noon). Starts at golden hour. */
  clock = 0.66;
  /** Money in the bank: safe from death and arrest. */
  bank = 0;
  /** Buildings the player owns as homes (indices into city.buildings). */
  readonly homes = new Set<number>();
  private sleepT = 0;

  /** Apartments for sale, with prices (deterministic per city). */
  homeListings(): { building: number; name: string; price: number; district: string; spaces: number }[] {
    const out: { building: number; name: string; price: number; district: string; spaces: number }[] = [];
    const names = ['Studio', 'Loft', 'Flat', 'Penthouse', 'Garden unit', 'Victorian walk-up'];
    this.city.buildings.forEach((b, i) => {
      if (b.interior !== 'apartment' || out.length >= 8) return;
      const prem = homePremium(b.district);
      out.push({ building: i, name: `${names[i % names.length]}, ${this.city.districtAt(b.door.x, b.door.z).name}`, price: Math.round((12000 + (i % 7) * 4000) * prem / 500) * 500, district: b.district, spaces: garageSpaces(prem) });
    });
    return out;
  }

  // ------------------------------------------------------------ cars you own (garage.ts)

  /** Cars you own: kept at a home's garage (kerb spaces out front) or a dealer's lot. Saved. */
  ownedCars: OwnedCar[] = [];
  private garageT = 0;
  /** Each garage's spaces (building -> kerb spots, nearest the door first); curb indices reserved from parking. */
  private readonly garageSpotCache = new Map<number, { x: number; z: number; heading: number; si: number }[]>();
  private readonly reservedCurb = new Set<number>();
  /** The home you last slept in (-1: none): a save made then wakes you at its bed. */
  private sleptIn = -1;

  /** Homes you own with their garage spaces and door (for `pickGarage`). */
  private homeGarages(): { building: number; spaces: number; x: number; z: number }[] {
    return [...this.homes].map((h) => {
      const b = this.city.buildings[h];
      return { building: h, spaces: garageSpaces(homePremium(b.district)), x: b.door.x, z: b.door.z };
    });
  }

  /**
   * A garage's spaces: the kerb spots nearest its door (within 60 m, one per car it holds), else in front of
   * the door. Those kerb spots are kept free of the street's parked cars.
   */
  garageSpots(building: number): { x: number; z: number; heading: number; si: number }[] {
    let out = this.garageSpotCache.get(building);
    if (out) return out;
    const b = this.city.buildings[building];
    const n = this.homes.has(building) ? garageSpaces(homePremium(b.district)) : Math.max(1, this.ownedCars.filter((c) => c.garage === building).length);
    const curb = this.curb ?? [];
    const near = curb
      .map((c, si) => ({ x: c.x, z: c.z, heading: c.heading, si, d: dist(c.x, c.z, b.door.x, b.door.z) }))
      .filter((c) => c.d < 60)
      .sort((a, c) => a.d - c.d);
    out = [];
    for (const c of near) {
      if (out.length >= n) break;
      if (out.some((o) => dist(o.x, o.z, c.x, c.z) < 6)) continue;
      out.push({ x: c.x, z: c.z, heading: c.heading, si: c.si });
    }
    const f = forward(b.door.facing);
    for (let k = out.length; k < n; k++) out.push({ x: b.door.x + f.x * 8 + Math.sin(b.door.facing + Math.PI / 2) * 6.5 * k, z: b.door.z + f.z * 8 + Math.cos(b.door.facing + Math.PI / 2) * 6.5 * k, heading: b.door.facing + Math.PI / 2, si: -1 });
    this.garageSpotCache.set(building, out);
    this.reservedCurb.clear();
    for (const h of this.homes) for (const sp of this.garageSpots(h)) if (sp.si >= 0) this.reservedCurb.add(sp.si);
    return out;
  }

  /** Stopped in a car at one of your homes' garage spaces: that home, else -1. */
  private garageHere(v: VehicleState): number {
    for (const h of this.homes) for (const sp of this.garageSpots(h)) if (dist(sp.x, sp.z, v.x, v.z) < 7) return h;
    return -1;
  }

  /** Put the car you're in into this home's garage (if there's a free space). */
  private keepInGarage(v: VehicleState): void {
    const h = this.garageHere(v);
    if (h < 0) return;
    const spaces = garageSpaces(homePremium(this.city.buildings[h].district));
    if (this.ownedCars.filter((c) => c.garage === h).length >= spaces) {
      this.notify(`Your garage here is full (${spaces} ${spaces > 1 ? 'cars' : 'car'})`);
      return;
    }
    this.ownedCars.push({ kind: v.spec.kind, color: v.color, garage: h, health: v.health / v.spec.maxHealth, fuel: v.fuel, vehicleId: v.id });
    this.keyed.add(v.id);
    this.parked.delete(v.id);
    this.owners.delete(v.id);
    this.notify(`${v.spec.label} kept in your garage. It's yours now.`);
  }

  /**
   * Cars you own: while one is out, its record follows it (health, fuel); gone from the world, it's back
   * in its garage; wrecked or sunk, it's written off. A garaged car is put at its space once you're
   * near (out of sight, the space clear), like the street's parked cars.
   */
  private stepGarage(dt: number): void {
    this.garageT -= dt;
    if (this.garageT > 0 || !this.ownedCars.length) return;
    this.garageT = 0.5;
    this.ownedCars = this.ownedCars.filter((c) => {
      if (c.vehicleId < 0) return true;
      const v = this.vehicleById(c.vehicleId);
      if (!v) {
        c.vehicleId = -1; // back in its garage
        return true;
      }
      if (!v.alive || this.sinkingCars.has(v.id)) {
        this.notify(`Your ${v.spec.label} is a write-off`);
        return false;
      }
      c.health = Math.max(0.05, v.health / v.spec.maxHealth);
      c.fuel = v.fuel;
      return true;
    });
    if (this.death) return;
    const byGarage = new Map<number, number>();
    for (const c of this.ownedCars) {
      const k = byGarage.get(c.garage) ?? 0;
      byGarage.set(c.garage, k + 1);
      if (c.vehicleId >= 0) continue;
      const spots = this.garageSpots(c.garage);
      const sp = spots[k % spots.length];
      const d = dist(sp.x, sp.z, this.px, this.pz);
      if (d > 150 || (d > 8 && this.inView(sp.x, sp.z)) || this.vehicles.some((v) => dist2(v.x, v.z, sp.x, sp.z) < 16)) continue;
      const v = this.spawnVehicleFrom(c.kind, sp.x, sp.z, sp.heading, c.color);
      v.driver = 'none';
      v.health = c.health * v.spec.maxHealth;
      v.fuel = c.fuel;
      this.keyed.add(v.id);
      c.vehicleId = v.id;
    }
  }

  /** A cars-you-own vehicle (not despawned while you're about: see the despawn pass). */
  isOwnedCar(id: number): boolean {
    return this.ownedCars.some((c) => c.vehicleId === id);
  }

  /**
   * Time passes all at once (sleeping): the clock is moved by the caller; here the sim's own time, the
   * weather, every till and safe, the chop shops and the heists' cool-downs, and your buffs move on with it.
   */
  passTime(sec: number): void {
    if (!(sec > 0)) return;
    this.time += sec;
    for (let t = sec; t > 0; t -= 1) stepWeather(this.weather, Math.min(1, t), this.weatherRng);
    for (const l of this.locations) l.cooldown = Math.max(0, l.cooldown - sec);
    for (const t of this.city.loot) t.cooldown = Math.max(0, t.cooldown - sec);
    this.chop.passTime(sec);
    const b = this.player.buffs;
    b.speed = Math.max(0, b.speed - sec);
    b.jump = Math.max(0, b.jump - sec);
    b.disguise = Math.max(0, b.disguise - sec);
    b.damage = Math.max(0, b.damage - sec);
  }

  /** May the game be saved now? Not while wanted, dead or in cuffs, or holding hot money. */
  canSave(): boolean {
    return this.wanted.stars === 0 && !this.death && this.hotCash.amount <= 0;
  }

  /** Where a save puts you: on foot where you stand (a bed you just slept in), else the nearest pavement. */
  private savePos(): SaveData['pos'] {
    const p = this.player;
    if (this.sleptIn >= 0 && this.homes.has(this.sleptIn) && dist(this.bedOf(this.sleptIn).x, this.bedOf(this.sleptIn).z, this.px, this.pz) < 3) {
      const bed = this.bedOf(this.sleptIn);
      return { x: bed.x, y: this.city.buildings[this.sleptIn].base, z: bed.z, heading: p.heading, bed: this.sleptIn };
    }
    const free = this.mode.mode === 'onFoot' && !this.riding && !this.metro && !this.climbing && !p.swimming && p.onGround;
    if (free) return { x: p.x, y: p.y, z: p.z, heading: p.heading };
    const n = this.city.peds.nearest(this.px, this.pz);
    const node = this.city.peds.nodes[n];
    return { x: node.x, y: this.city.groundHeight(node.x, node.z), z: node.z, heading: p.heading };
  }

  /** Where your bed is in a home you own: where you stand beside it (floorPlan.ts `bedSide`). */
  bedOf(building: number): { x: number; z: number } {
    const b = this.city.buildings[building];
    const f = b.frame;
    const s = b.plan.bedSide ?? { u: f.width / 4 - 1.7, d: f.depth - 1.8 };
    return { x: f.ox + f.ux * s.u + f.ix * s.d, z: f.oz + f.uz * s.u + f.iz * s.d };
  }

  /** Standing at an ATM: inside a store or the bank, or at one of the street ATMs. */
  atATM(): boolean {
    if (this.mode.mode !== 'onFoot') return false;
    for (const l of this.locations) if ((l.kind === 'store' || l.kind === 'bank') && dist(l.x, l.z, this.px, this.pz) < 6) return true;
    return false;
  }

  /**
   * Daily life: hunger and tiredness, the bank and homes. Starving drains
   * health; exhaustion stops you sprinting. Sleeping at home skips 8 hours,
   * heals you and saves.
   */
  private stepLife(input: InputFrame, dt: number): void {
    this.clock = (this.clock + dt / DAY_LENGTH) % 1;
    const p = this.player;
    if (!this.death) {
      p.hunger = Math.max(0, p.hunger - dt * (100 / 1500));
      // Starving never hurts you: stamina just drains 20% faster and sprinting is 20% slower.
      const starving = p.hunger <= 0 ? 1.2 : 1;
      p.energy = Math.max(0, p.energy - dt * (100 / 2400) * (p.sprinting ? 2.5 : 1) * starving);
    }
    // Phone actions: bank transfers and buying homes.
    const a = input.action;
    if (a?.type === 'bank') {
      if (!this.atATM()) this.notify('Find an ATM: inside any store or the bank');
      else if (a.amount > 0) {
        const amt = Math.min(a.amount, this.cash);
        this.cash -= amt;
        this.bank += amt;
        this.notify(`Deposited $${amt.toLocaleString()}`);
      } else {
        const amt = Math.min(-a.amount, this.bank);
        this.bank -= amt;
        this.cash += amt;
        this.notify(`Withdrew $${amt.toLocaleString()}`);
      }
    } else if (a?.type === 'service' && a.id.startsWith('eat:')) {
      const id = a.id.slice(4);
      if (isCatchId(id)) this.eat(id);
    } else if (a?.type === 'inv') {
      this.inventoryOp(a.op);
    } else if (a?.type === 'service' && a.id.startsWith('buyHome:')) {
      const b = Number(a.id.slice(8));
      const listing = this.homeListings().find((l) => l.building === b);
      if (listing && !this.homes.has(b)) {
        // Real estate is paid from the bank, then cash.
        const total = this.bank + this.cash;
        if (total < listing.price) this.notify(`Need $${listing.price.toLocaleString()} (bank + cash)`);
        else {
          const fromBank = Math.min(this.bank, listing.price);
          this.bank -= fromBank;
          this.cash -= listing.price - fromBank;
          this.homes.add(b);
          this.garageSpotCache.clear();
          // Cars waiting on a dealer's lot move into the new garage's spaces.
          let moved = 0;
          for (const c of this.ownedCars) {
            if (this.homes.has(c.garage) || this.ownedCars.filter((o) => o.garage === b).length >= listing.spaces) continue;
            c.garage = b;
            moved++;
          }
          this.notify(`You bought: ${listing.name} (garage for ${listing.spaces}). Sleep in your bed to save and rest.${moved ? ` ${moved > 1 ? `${moved} of your cars are` : 'Your car is'} parked out front.` : ''}`);
        }
      }
    }
    // Sleeping: hold E at your bed.
    let atBed = false;
    if (this.mode.mode === 'onFoot' && !this.death) {
      for (const h of this.homes) {
        const bed = this.bedOf(h);
        if (dist(bed.x, bed.z, this.px, this.pz) < 2) atBed = true;
      }
    }
    this.nearBed = atBed;
    if (atBed && input.rob) {
      if (this.wanted.stars > 0) {
        if (this.time % 2 < dt) this.notify("You can't sleep with the police looking for you");
        return;
      }
      this.sleepT += dt;
      if (this.sleepT > 1.2) {
        this.sleepT = 0;
        this.clock = (this.clock + 8 / 24) % 1;
        this.passTime((8 / 24) * DAY_LENGTH);
        this.sleptIn = [...this.homes].find((h) => dist(this.bedOf(h).x, this.bedOf(h).z, this.px, this.pz) < 2) ?? -1;
        p.energy = 100;
        p.hunger = Math.max(0, p.hunger - 25);
        p.health = PLAYER_MAX_HEALTH;
        this.notify('You slept 8 hours. Game saved.');
        this.bus.emit('slept', {});
      }
    } else this.sleepT = 0;
  }

  /** At the bed in a home you own (for the HUD prompt). */
  nearBed = false;

  // ------------------------------------------------------------ fuel & keys

  /** Vehicles the player can start without hot-wiring. */
  readonly keyed = new Set<number>();
  /** Kerbside parked cars (no keys inside). */
  readonly parked = new Set<number>();
  /** Hot-wiring in progress. */
  hotwire: { vehicleId: number; t: number; need: number } | null = null;
  /** In a car at a pump (for the HUD prompt). */
  nearPump = false;
  private curb: CurbSpot[] | null = null; // set at the end of the constructor

  /** The local news feed, newest first. */
  news: Headline[] = [];
  private readonly newsRng: Rng;
  private ambientNewsT = 20;
  private lastNews = '';

  private pushNews(text: string, you: boolean): void {
    if (text === this.lastNews) return;
    this.lastNews = text;
    this.news.unshift({ hour: this.hour, text, you });
    if (this.news.length > NEWS_LIMIT) this.news.length = NEWS_LIMIT;
  }
  /** Weather has its own random stream too. */
  private readonly weatherRng: Rng;
  readonly weather: WeatherState = initialWeather();

  /** Hour of the day, 0..24. */
  get hour(): number {
    return this.clock * 24;
  }

  /** Is this place open right now? */
  isOpen(kind: GameLocation['kind'] | 'diner'): boolean {
    return isOpen(kind, this.hour);
  }

  opensAt(kind: GameLocation['kind'] | 'diner'): string {
    return opensAt(kind);
  }
  /** Own random stream so kerbside parking doesn't shift the rest of the city. */
  private readonly parkRng: Rng;
  /** The ambient crowd and traffic (populate): their own stream, so their numbers never shift the main one. */
  private readonly popRng: Rng;
  /** Seconds left of the catch-up after a jump (streetLife.ts JUMP_DIST): top up every step. */
  private refillT = 0;
  /** A respawn just happened under the black: fill the new streets at the end of this step's population. */
  private fillPending = false;
  private lastPx = NaN;
  private lastPz = NaN;
  private parkTimer = 0;
  private pumpBill = 0;
  private dryWarned = false;

  /** Gas pumps: one at the kerb outside every store. */
  private fuelDockList: { x: number; z: number }[] | null = null;

  /**
   * Fuel docks for boats: the marina, and one on each stretch of water where boats are moored
   * (by the first berth along its shore).
   */
  get fuelDocks(): { x: number; z: number }[] {
    if (!this.fuelDockList) {
      const out = [{ x: this.marina.x, z: this.marina.z }];
      const named = new Set<string>();
      for (const w of this.city.water) {
        if (!w.moor || named.has(w.name)) continue;
        const b = this.city.berths(w, 1, 8, 3)[0];
        if (!b) continue;
        named.add(w.name);
        out.push({ x: b.x, z: b.z });
      }
      this.fuelDockList = out;
    }
    return this.fuelDockList;
  }

  get pumps(): { x: number; z: number }[] {
    return this.locations.filter((l) => l.kind === 'store').map(pumpSpot);
  }

  /** Smash a window: the alarm goes off if it has one (else the glass is loud now and then), and anyone watching may call it in. */
  private breakIn(v: VehicleState): void {
    const smash = this.rng.chance(0.4); // drawn for every vehicle: the main stream never shifts
    const loud = hasCarAlarm(v) || (smash && breakInHasGlass(v.spec));
    this.carAlarm(v);
    this.crime('carTheft', v.x, v.z, { loud, vehicleId: v.id });
  }

  /**
   * A parked car's alarm goes off (hit, shot, struck or broken into; see hasCarAlarm): it wails for
   * CAR_ALARM_TIME, and people about within CAR_ALARM_HEARD stop and look over at it, which is how
   * whoever's at it gets seen. A mild noise: nobody runs, nobody calls about the noise itself.
   */
  carAlarm(v: VehicleState): void {
    if (!hasCarAlarm(v) || !v.alive || v.driver !== 'none') return;
    const fresh = v.alarm <= 0;
    v.alarm = CAR_ALARM_TIME;
    if (!fresh) return;
    for (const p of this.peds) {
      if (!p.alive || p.role !== 'civ' || (p.mode !== 'walk' && p.mode !== 'idle') || p.fixed || p.gang !== undefined) continue;
      if (Math.abs(p.x - v.x) > CAR_ALARM_HEARD || Math.abs(p.z - v.z) > CAR_ALARM_HEARD || dist(p.x, p.z, v.x, v.z) > CAR_ALARM_HEARD) continue;
      // Someone crossing the road keeps going (stopping in a lane to look held the traffic up).
      if (this.city.isOnRoad(p.x, p.z)) continue;
      // They stop and look over (a pause, not the witness's stare: they walk on after).
      p.mode = 'idle';
      p.heading = Math.atan2(v.x - p.x, v.z - p.z);
      p.timer = CAR_ALARM_LOOK;
    }
  }

  private stepFuel(input: InputFrame, dt: number): void {
    const v = this.playerVehicle;
    // Hot-wiring: a few seconds under the dash.
    if (this.hotwire) {
      if (!v || v.id !== this.hotwire.vehicleId) this.hotwire = null;
      else {
        this.hotwire.t += dt;
        if (this.hotwire.t >= this.hotwire.need) {
          this.keyed.add(v.id);
          this.hotwire = null;
          this.notify('Engine started');
        }
      }
    }
    this.nearPump = false;
    if (!v || this.mode.mode !== 'driving' || !usesFuel(v.spec.kind)) {
      this.pumpBill = 0;
      return;
    }
    const boat = isBoat(v);
    if (v.fuel <= 0 && !this.dryWarned) {
      this.dryWarned = true;
      this.notify(boat ? 'Out of fuel: you drift. Fuel docks at the marina and on the canals, river and lakes; F to swim for it.' : 'Out of gas. Push on, or find a pump outside any store.');
    } else if (v.fuel > 0.05) this.dryWarned = false;
    const atPump = speed(v) < 1.5 && (boat ? this.fuelDocks.some((p) => dist(p.x, p.z, v.x, v.z) < FUEL_DOCK_REACH) : this.pumps.some((p) => dist(p.x, p.z, v.x, v.z) < 5));
    this.nearPump = atPump && v.fuel < 0.995;
    if (atPump && input.rob && v.fuel < 0.995) {
      const add = Math.min(1 - v.fuel, PUMP_RATE * dt);
      const cost = add * FUEL_PRICE;
      if (this.cash < cost) {
        if (this.time % 2 < dt) this.notify("You're out of cash");
        return;
      }
      this.cash -= cost;
      this.pumpBill += cost;
      v.fuel += add;
      if (v.fuel >= 0.995) {
        v.fuel = 1;
        this.notify(`Tank full: $${Math.round(this.pumpBill)}`);
        this.pumpBill = 0;
      }
    } else if (this.pumpBill > 0 && !input.rob) {
      this.notify(`Fuel: $${Math.round(this.pumpBill)}`);
      this.pumpBill = 0;
    }
  }

  /** Kerb spot index -> the parked car standing in it. */
  private readonly curbCar = new Map<number, number>();
  /** Spots whose car was taken or wrecked: left empty until you've gone well away. */
  private readonly curbGone = new Set<number>();
  /** Reused candidate list for stepParking (spot index, distance): no allocation per tick. */
  private readonly parkCands: { si: number; d: number }[] = [];

  /**
   * Fill the kerbs around the player. Each spot is either always taken or always
   * empty (`CurbSpot.taken`), so the streets look settled, not random. Cars appear
   * only where you can't see them (`inView`, as for traffic and people; never within 20 m) and
   * go again once you're PARK_DESPAWN away and they're out of sight. A car taken from a spot leaves
   * it empty until you've left the area.
   */
  /** fillAround: the kerbs fill at once, in view or not (behind a loading screen or the black). */
  private fillKerbs = false;
  private stepParking(dt: number): void {
    this.parkTimer -= dt;
    if (this.parkTimer > 0 && this.refillT <= 0) return;
    // Little and often: a few cars per quarter second (the step budget allows a handful of new vehicles per step).
    this.parkTimer = 0.25;
    this.curb ??= this.kerbSpots();
    const curb = this.curb;
    const first = this.fillKerbs;
    // (Deleting the entry being visited is safe while iterating a Map or Set.)
    for (const [si, id] of this.curbCar) {
      const v = this.vehicleById(id);
      const s = curb[si];
      if (!v || !this.parked.has(id) || !v.alive || dist2(v.x, v.z, s.x, s.z) > 4) {
        this.curbCar.delete(si);
        this.curbGone.add(si);
      }
    }
    for (const id of this.parked) {
      const v = this.vehicleById(id);
      if (!v) this.parked.delete(id);
      // (Never out of plain view: one you can see stays till it's past the draw distance.)
      else if (v.id !== this.lastVehicleId && dist(v.x, v.z, this.px, this.pz) > PARK_DESPAWN && (dist(v.x, v.z, this.px, this.pz) > this.drawDistance || !this.stillInView(this.keptCars, v.id, v.x, v.z, v.y + 1))) {
        this.keptCars.delete(v.id);
        this.removeVehicle(v.id);
        this.parked.delete(id);
      }
    }
    for (const si of this.curbGone) {
      const s = curb[si];
      if (dist(s.x, s.z, this.px, this.pz) > PARK_DESPAWN + 20) this.curbGone.delete(si);
    }
    // Nearest first, so the cap never leaves the street you're on empty.
    const cands = this.parkCands;
    let n = 0;
    for (let si = 0; si < curb.length; si++) {
      const s = curb[si];
      if (!s.taken || this.curbCar.has(si) || this.curbGone.has(si) || this.reservedCurb.has(si)) continue;
      const dx = s.x - this.px;
      const dz = s.z - this.pz;
      if (Math.abs(dx) > PARK_FILL || Math.abs(dz) > PARK_FILL) continue;
      const d = Math.hypot(dx, dz);
      if (d > PARK_FILL) continue;
      if (first ? d < 6 : d < 20) continue;
      const c = cands[n] ?? (cands[n] = { si: 0, d: 0 });
      c.si = si;
      c.d = d;
      n++;
    }
    // Nearest first (insertion sort on the reused list: it's short, and nearly sorted tick to tick).
    for (let i = 1; i < n; i++) {
      const c = cands[i];
      let j = i - 1;
      while (j >= 0 && cands[j].d > c.d) {
        cands[j + 1] = cands[j];
        j--;
      }
      cands[j + 1] = c;
    }
    let budget = first ? 1000 : 3;
    for (let ci = 0; ci < n; ci++) {
      const si = cands[ci].si;
      if (budget <= 0 || this.parked.size >= PARK_MAX) break;
      const s = curb[si];
      if (this.vehicles.some((v) => dist2(v.x, v.z, s.x, s.z) < 30)) continue;
      // Never pop into view: the same sight test as traffic and people (view cone, buildings in the way).
      if (!first && this.inView(s.x, s.z)) continue;
      const kinds = PARKED_KINDS[s.district];
      const kind = kinds[this.parkRng.int(0, kinds.length - 1)];
      // Colour from the parking stream too: filling the kerbs never shifts the rest of the city.
      const v = this.spawnVehicle(kind, s.x, s.z, s.heading, this.parkRng.pick(SPECS[kind].colors));
      v.driver = 'none';
      v.fuel = this.parkRng.range(0.2, 0.9);
      // Beaters: dents and scrapes from years on the street.
      if (this.parkRng.chance(BEATER_CHANCE[s.district] ?? 0.05)) {
        for (const k of ['front', 'rear', 'left', 'right'] as const) v.damage[k] = this.parkRng.chance(0.5) ? this.parkRng.range(0.15, 0.45) : 0;
      }
      this.parked.add(v.id);
      this.curbCar.set(si, v.id);
      budget--;
    }
  }

  /** Phone job board and the job in progress. */
  jobOffers: JobOffer[] = [];
  activeJob: ActiveJob | null = null;
  /** Carrying a smuggling bag. */
  contraband = false;
  private jobOfferTimer = 0;
  private nextJobId = 1;
  /** The last person you ran down (a contract target hit by a car looks like an accident). */
  lastVehicularKill = -1;

  /**
   * Where the current job or activity wants you to go (HUD line, minimap, world beam). `subtle`: a small
   * marker only (a contract target you've seen), no beam. None at all while it isn't known where to go.
   */
  jobMarker(): { x: number; z: number; label: string; subtle?: boolean } | null {
    const j = this.activeJob;
    if (!j) {
      const o = this.activityObjective();
      return o && o.marker ? { x: o.x, z: o.z, label: o.label, subtle: o.subtle } : null;
    }
    const p = j.stage === 'pickup' ? j.pickup : j.dropoff;
    const d = Math.round(dist(p.x, p.z, this.px, this.pz));
    const time = j.timeLimit ? ` · ${Math.max(0, Math.ceil(j.timeLimit - j.t))}s` : '';
    const label =
      j.kind === 'rideshare' ? (j.stage === 'pickup' ? `Pick up your passenger (${d} m)` : `Drive your passenger to their stop (${d} m)`)
      : j.kind === 'courier' ? (j.stage === 'pickup' ? `Collect the package (${d} m)${time}` : `Deliver the package on foot (${d} m)${time}`)
      : j.kind === 'smuggle' ? (j.stage === 'pickup' ? `Collect the bag at the docks (${d} m)` : `Drop the bag on foot (${d} m) - avoid the police`)
      : '';
    return { x: p.x, z: p.z, label };
  }

  /** The one objective line: the job in progress, else an activity (a contract, an order...), else nothing. */
  objectiveLine(): string {
    if (this.activeJob) return this.jobMarker()?.label ?? '';
    return this.activityObjective()?.label ?? '';
  }

  /**
   * The activity objective: what you're doing right now, else what you picked last (the waypoint, as its
   * next step), else any other activity (tracking.ts has the order and the step lines).
   */
  activityObjective(): Objective | null {
    return trackedObjective(this);
  }

  /**
   * The one waypoint: what you picked last in the phone (Work > Contacts / Plans, the Guide), a ping on the full
   * map (M), or a contract you just took. `ref` ties it to an activity (tracking.ts: `heist:2`, `den:0`...):
   * the line shows its next step and the marker follows it. Places let go within 10 m, activities when
   * they move on. UI state only (nothing in the game reads it), so the phone and the paused map set it
   * directly with setWaypoint / clearWaypoint.
   */
  waypoint: { x: number; z: number; label: string; ref?: string } | null = null;

  setWaypoint(x: number, z: number, label: string, ref?: string): void {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    this.waypoint = { x, z, label: label || 'Waypoint', ...(ref ? { ref } : {}) };
  }

  clearWaypoint(): void {
    this.waypoint = null;
  }

  /** Track a phone row's thing (`heist:2`...): again on the same one stops tracking it. */
  track(ref: string, x: number, z: number, label: string): void {
    if (this.waypoint?.ref === ref) {
      this.waypoint = null;
      this.notify(`Stopped tracking ${label}`);
      return;
    }
    this.setWaypoint(x, z, label, ref);
    const step = trackedStep(this, ref);
    this.notify(`Tracking: ${step ? step.label : label}`);
  }

  private lastContract: unknown = null;

  private stepWaypoint(): void {
    // A contract you've just taken is what you're on now.
    const c = this.contracts.contract;
    if (c && c !== this.lastContract) {
      const o = this.contracts.objective();
      if (o) this.setWaypoint(o.x, o.z, c.name, 'contract');
    }
    this.lastContract = c;
    const w = this.waypoint;
    if (!w) return;
    if (waypointDone(this)) {
      this.waypoint = null;
      return;
    }
    // The marker follows the activity's next step (the heist's door, then its safe...).
    if (w.ref) {
      const t = trackedStep(this, w.ref);
      if (t) {
        w.x = t.x;
        w.z = t.z;
      }
    }
  }

  /** The phone's Work > Contacts tab: one row per contact / place (activities add theirs). */
  contactRows(): { tag: string; title: string; detail: string; action: string | null; shady: boolean }[] {
    const rows: { tag: string; title: string; detail: string; action: string | null; shady: boolean }[] = [];
    const c = this.contracts.contract;
    if (c) {
      const den = this.contracts.dens[c.den];
      rows.push({
        tag: c.done ? 'CONTRACT · DONE' : `CONTRACT · TIER ${c.tier}`, title: c.name,
        detail: c.done ? `Collect from ${den.handler} at ${den.name} (${den.district}) with no stars` : describeContract(c),
        action: c.done ? `mark:den:${c.den}` : 'mark:contract', shady: true,
      });
      if (!c.done) rows.push({ tag: 'CONTRACT', title: 'Give up the contract', detail: 'The handler will find someone else.', action: 'drop:contract', shady: true });
    }
    const goods = this.player.pack.filter((x) => STOLEN.has(x.id)).reduce((a, x) => a + x.n, 0);
    rows.push({
      tag: 'FENCE', title: `${this.fence.name} · buys stolen goods`,
      detail: this.fence.meeting ? 'Waiting for you at the spot.' : `Pays better than a pawn shop, and takes things hot. Not while you're wanted.${goods ? ` You have ${goods} stolen item${goods > 1 ? 's' : ''}.` : ''}`,
      action: 'call:fence', shady: true,
    });
    const o = this.chop.order;
    if (o) rows.push({ tag: 'ORDER', title: `A ${orderText(o)}`, detail: `One's parked in ${o.district}. Any ${orderText(o)} will do: bring it in clean. Hot plates pay half.`, action: 'mark:order', shady: true });
    if (o) rows.push({ tag: 'ORDER', title: 'Give up the order', detail: 'Another one will come by text later.', action: 'drop:order', shady: true });
    this.chop.shops.forEach((sh, i) => {
      const busy = this.chop.strip[i] > 0;
      rows.push({ tag: 'CHOP SHOP', title: sh.name, detail: `${this.city.districtAt(sh.x, sh.z).name}. Orders by text; strips any car for parts${busy ? ` (full for ${Math.ceil(this.chop.strip[i] / 60)} min)` : ''}. Not while you're wanted.`, action: `mark:chop:${i}`, shady: true });
    });
    this.races.meets.forEach((m, i) => {
      rows.push({ tag: 'STREET RACES', title: m.name, detail: `${this.city.districtAt(m.x, m.z).name}. Racers meet from 22:00 to 4:00. Pull up in a car and put your money in; the winner takes the pot.`, action: `mark:race:${i}`, shady: true });
    });
    const cr = this.club.contactRow();
    if (cr) rows.push(cr);
    this.contracts.dens.forEach((den, i) => {
      const open = tierUnlocked(den.tier, this.contracts.finished);
      rows.push({
        tag: `CONTRACTS · TIER ${den.tier}`, title: `${den.handler} · ${den.name}`,
        detail: `${this.city.districtAt(den.x, den.z).name}. ${open ? 'Ask in the back (T).' : `Wants ${TIER_UNLOCK[den.tier]} contract${TIER_UNLOCK[den.tier] > 1 ? 's' : ''} done first.`}`,
        action: `mark:den:${i}`, shady: true,
      });
    });
    return rows;
  }

  /** The phone's Work > Plans tab: heist targets once cased, and the prep. */
  planRows(): { tag: string; title: string; detail: string; action: string | null; shady: boolean }[] {
    return this.heists.planRows();
  }

  /**
   * A Work > Contacts / Plans row was picked (phone): `mark:<ref>` tracks it (tracking.ts; again: stops),
   * `drop:contract` / `drop:order` give it up, `call:fence`, and the heist prep.
   */
  private activityAction(id: string): void {
    const [verb, what, n] = id.split(':');
    const i = Number(n);
    if (verb === 'mark') {
      const ref = n === undefined ? what : `${what}:${n}`;
      const den = what === 'den' ? this.contracts.dens[i] : undefined;
      const sh = what === 'chop' ? this.chop.shops[i] : undefined;
      const t = what === 'heist' ? this.heists.targets[i] : undefined;
      const m = what === 'race' ? this.races.meets[i] : undefined;
      const at = den ? { x: den.x, z: den.z, label: `${den.name}, ${den.handler}` }
        : sh ? { x: sh.x, z: sh.z, label: sh.name }
        : t ? { x: t.doorX, z: t.doorZ, label: t.name }
        : m ? { x: m.x, z: m.z, label: m.name }
        : what === 'contract' && this.contracts.contract ? { ...this.contracts.objective()!, label: this.contracts.contract.name }
        : what === 'order' && this.chop.order ? { ...this.chop.objective()!, label: `the ${orderText(this.chop.order)}` }
        : null;
      if (at) this.track(ref, at.x, at.z, at.label);
    } else if (this.heists.action(verb, what)) {
      // Prep bought (Work > Plans).
    } else if (verb === 'drop' && what === 'contract') this.contracts.cancel();
    else if (verb === 'drop' && what === 'order') this.chop.drop();
    else if (verb === 'call' && what === 'fence') this.fence.call();
  }

  /**
   * The context prompt an activity wants shown right now ("[T] Talk to Vic about work"): keys in
   * brackets (the HUD draws them as keys). Null: nothing to say.
   */
  activityPrompt(): string | null {
    if (this.death) return null;
    if (this.mode.mode === 'driving') return this.throws.prompt() ?? this.races.prompt() ?? this.chop.prompt();
    if (this.mode.mode !== 'onFoot') return null;
    return this.throws.prompt() ?? this.club.prompt() ?? this.contracts.prompt() ?? this.races.prompt() ?? this.heists.prompt() ?? this.streetEvents.prompt() ?? this.fence.prompt() ?? this.pickpocket.prompt();
  }

  /** T at someone an activity owns (a handler...): true if it was handled. */
  private activityTalk(p: PedState): boolean {
    return this.contracts.talk(p) || this.streetEvents.talk(p) || this.fence.talk(p) || this.club.talk(p);
  }

  private rideRefusedAt = -99;

  private failJob(why: string): void {
    if (!this.activeJob) return;
    const ped = this.peds.find((p) => p.id === this.activeJob!.pedId);
    if (ped && this.activeJob.kind === 'rideshare') ped.fixed = null;
    this.activeJob = null;
    this.contraband = false;
    this.notify(`Job failed: ${why}`);
  }

  private stepJobs(input: InputFrame, dt: number): void {
    const a = input.action;
    if (a?.type === 'acceptJob' && !this.activeJob && this.jobOffers[a.index]) {
      const o = this.jobOffers.splice(a.index, 1)[0];
      this.activeJob = { ...o, stage: 'pickup', t: 0, pedId: -1, rating: 1 };
      this.notify(`Job accepted: ${o.title}`);
    } else if (a?.type === 'cancelJob' && this.activeJob) this.failJob('cancelled');
    this.jobOfferTimer -= dt;
    if (this.jobOffers.length < 4 && this.jobOfferTimer <= 0) {
      this.jobOfferTimer = 20;
      const kind = JOB_KINDS[this.jobOffers.length % JOB_KINDS.length];
      this.jobOffers.push(generateOffer(this.nextJobId++, this.rng.chance(0.5) ? kind : this.rng.pick(JOB_KINDS), this.city, this.rng, { x: this.px, z: this.pz }));
    }
    const j = this.activeJob;
    if (!j || this.death) return;
    j.t += dt;
    if (j.timeLimit && j.t > j.timeLimit) {
      this.failJob('out of time');
      return;
    }
    // Legal gigs end the moment the police want you: nobody books a ride or trusts a parcel to a suspect.
    // (Smuggling is a criminal job: it carries on, and being caught with the bag is trafficking.)
    if (j.kind !== 'smuggle' && this.wanted.stars > 0) {
      this.failJob(j.kind === 'rideshare' ? (j.stage === 'deliver' ? 'your passenger jumped out at the first chance' : 'the rider cancelled: you\'re on the police radio') : 'the client cancelled: you\'re on the police radio');
      return;
    }
    const v = this.playerVehicle;
    const onFoot = this.mode.mode === 'onFoot';
    const at = (p: { x: number; z: number }, r: number) => dist(p.x, p.z, this.px, this.pz) < r;
    const pay = (amount: number, why: string) => {
      this.addCash(amount, why);
      this.activeJob = null;
      this.contraband = false;
    };
    switch (j.kind) {
      case 'rideshare': {
        if (j.stage === 'pickup') {
          let ped = this.peds.find((p) => p.id === j.pedId);
          if (!ped && at(j.pickup, 160)) {
            ped = this.spawnPed(j.pickup.x, j.pickup.z);
            ped.fixed = { x: j.pickup.x, z: j.pickup.z, facing: 0 };
            ped.mode = 'idle';
            ped.armed = false;
            j.pedId = ped.id;
          }
          if (ped && !ped.alive) return this.failJob('your passenger got hurt');
          if (v && at(j.pickup, 8) && speed(v) < 2) {
            const refuse = rideRefusal(v.spec, v.burning > 0, isPoliceVehicle(v));
            if (refuse) {
              if (this.time - this.rideRefusedAt > 6) this.notify(refuse);
              this.rideRefusedAt = this.time;
              return;
            }
            const rider = ped;
            if (rider) this.peds = this.peds.filter((p) => p !== rider);
            j.stage = 'deliver';
            j.pedId = -1;
            j.vehicleId = v.id;
            j.outT = 0;
            this.notify('Passenger in. Drive smooth: crashes cost you the tip.');
          }
        } else {
          // They're in the car they got into: it's wrecked or on fire, they're gone; you get out for a
          // moment, they wait (RIDE_WAIT s); turn up in another car and the ride is over.
          const car = this.vehicleById(j.vehicleId ?? -1);
          if (!car || !car.alive || car.burning > 0) return this.failJob('your passenger bailed');
          if (v !== car) {
            j.outT = (j.outT ?? 0) + dt;
            if (v || j.outT > RIDE_WAIT) return this.failJob(v ? 'your passenger was in the other car' : 'your passenger got tired of waiting');
            break;
          }
          j.outT = 0;
          if (v.jolt > 4) j.rating = Math.max(0, j.rating - Math.min(0.4, v.jolt / 40));
          if (at(j.dropoff, 9) && speed(v) < 2) {
            const tip = Math.round(j.pay * 0.35 * j.rating);
            pay(j.pay + tip, tip > 0 ? `Fare + $${tip} tip` : 'Fare (no tip after that ride)');
          }
        }
        break;
      }
      case 'courier':
      case 'smuggle': {
        if (j.stage === 'pickup') {
          if (at(j.pickup, onFoot ? 2.5 : 6)) {
            j.stage = 'deliver';
            if (j.kind === 'smuggle') this.contraband = true;
            this.notify(j.kind === 'smuggle' ? 'Got the bag. Keep it away from the police.' : 'Package collected.');
          }
        } else if (onFoot && at(j.dropoff, 3)) pay(j.pay, j.kind === 'smuggle' ? 'Delivery complete. No questions.' : 'Package delivered');
        break;
      }
    }
  }

  /** Cars the police have a plate for (reported stolen / seen in a chase). */
  readonly hotVehicles = new Set<number>();
  /** Active traffic stop, if a patrol is pulling the player over. */
  trafficStop: { unitId: number; t: number; stillT: number; parkedT: number; phase: 'signal' | 'stopped'; reason: string } | null = null;
  private wasInIntersection = false;

  /** A crime an officer knows about first-hand (fleeing a stop, plate check): straight on file. */
  private reportedByPolice(c: Crime): void {
    this.bus.emit('crime', { crime: c, x: this.px, z: this.pz });
    addCrime(this.record, c, false);
    const report = this.detection.register(c, this.px, this.pz, this.time, { policeSaw: true, cameras: [], peds: [] });
    if (report) this.applyReport(report);
  }

  /** Speed limit (m/s) on the road at a point: 30 mph on streets, 40 mph on avenues. */
  speedLimitAt(x: number, z: number): number {
    for (const r of this.city.roadsX) if (Math.abs(x - r.c) <= r.width / 2) return r.avenue ? 17.9 : 13.4;
    for (const r of this.city.roadsZ) if (Math.abs(z - r.c) <= r.width / 2) return r.avenue ? 17.9 : 13.4;
    return 13.4;
  }

  /**
   * Traffic law: patrols pull you over for speeding, running reds or using your
   * phone at the wheel. Stop and you get a ticket; run and it's a chase. Cars the
   * police have a plate for get you stopped (or chased) on sight.
   */
  private stepTrafficLaw(input: InputFrame, dt: number): void {
    const v = this.playerVehicle;
    const stars = this.wanted.stars;
    if (v && stars > 0 && this.liveFix) this.hotVehicles.add(v.id); // they've seen you in it
    if (this.death) {
      this.trafficStop = null;
      return;
    }
    // Hot car spotted by a patrol.
    if (v && stars === 0 && this.hotVehicles.has(v.id) && !this.trafficStop) {
      for (const [id, u] of this.police) {
        const pv = this.vehicleById(id);
        if (pv && u.seesPlayer && dist(pv.x, pv.z, v.x, v.z) < 45) {
          this.notify('Patrol ran your plates: this car is reported stolen!');
          this.reportedByPolice('stolenVehicle');
          break;
        }
      }
    }
    const stop = this.trafficStop;
    if (stop) {
      const unit = this.police.get(stop.unitId);
      const uv = this.vehicleById(stop.unitId);
      if (!unit || !uv || !uv.alive || stars > 0 || unit.mode !== 'stop') {
        this.trafficStop = null;
        if (unit && unit.mode === 'stop') unit.mode = 'patrol';
        return;
      }
      stop.t += dt;
      const d = dist(uv.x, uv.z, this.px, this.pz);
      const evade = () => {
        this.notify('You ran from a traffic stop!');
        this.trafficStop = null;
        this.reportedByPolice('evadingPolice');
      };
      if (stop.phase === 'signal') {
        const still = !v || speed(v) < 1.5;
        stop.stillT = still && d < 30 ? stop.stillT + dt : 0;
        if (stop.stillT > 1.5) stop.phase = 'stopped';
        else if (stop.t > 25 || d > 120) evade();
      } else {
        if ((v && speed(v) > 3) || (!v && d > 40)) {
          evade();
          return;
        }
        stop.parkedT += dt;
        if (stop.parkedT > 6) {
          this.trafficStop = null;
          unit.mode = 'patrol';
          if (this.contraband) {
            this.notify('The officer searched the car and found the bag!');
            this.contraband = false;
            this.activeJob = null;
            this.reportedByPolice('trafficking');
          } else if ((v && this.hotVehicles.has(v.id)) || this.threat().recognised) {
            this.notify('The officer ran your plates and your name. Hands on the wheel!');
            this.reportedByPolice('stolenVehicle');
            this.wanted.setMinimum(2);
          } else {
            const fine = stop.reason.startsWith('Speeding') ? 250 : stop.reason.startsWith('Running') ? 300 : 200;
            this.addCash(-fine, `Ticket: ${stop.reason}`);
            addCrime(this.record, 'trafficViolation', true);
          }
        }
      }
      return;
    }
    if (!v || stars > 0) {
      this.wasInIntersection = false;
      return;
    }
    // Driving itself is never a crime here: no speeding, red-light or phone stops.
    // Only a car reported stolen gets you pulled over (above), and only running people over is a crime.
    if (!MOVING_VIOLATIONS) return;
    // Spot violations.
    let reason = '';
    const sp = speed(v);
    if (sp > this.speedLimitAt(v.x, v.z) * 1.3) reason = `Speeding (${Math.round(sp * 3.6)} km/h)`;
    const node = this.city.traffic.nodes[this.city.traffic.nearest(v.x, v.z)];
    const rx = this.city.roadsX[node.gx];
    const rz = this.city.roadsZ[node.gz];
    const inside = Math.abs(v.x - node.x) < rx.width / 2 && Math.abs(v.z - node.z) < rz.width / 2;
    if (inside && !this.wasInIntersection && sp > 3) {
      const axis: 'x' | 'z' = Math.abs(v.vx) > Math.abs(v.vz) ? 'x' : 'z';
      if (this.city.lightState(node.id, axis, this.time) === 'red') reason = 'Running a red light';
    }
    this.wasInIntersection = inside;
    if (input.phoneOut && sp > 3) reason = reason || 'Using a phone while driving';
    if (!reason) return;
    for (const [id, u] of this.police) {
      const pv = this.vehicleById(id);
      if (!pv || u.mode !== 'patrol' || !u.seesPlayer || dist(pv.x, pv.z, v.x, v.z) > 60) continue;
      u.mode = 'stop';
      u.route = null;
      this.trafficStop = { unitId: id, t: 0, stillT: 0, parkedT: 0, phase: 'signal', reason };
      this.notify(`Lights behind you: ${reason}. Pull over and wait - or run.`);
      return;
    }
  }

  /** Make a civilian fight someone: `target` is a ped id or -1 for the player. */
  startFight(p: PedState, target: number): void {
    if (!p.alive || p.fixed) return;
    p.mode = 'fight';
    p.fightTarget = target;
    p.fists = false;
    p.timer = p.armed ? 20 : 12;
    p.attackCd = p.armed ? 0.8 : 0.6;
    p.coverX = undefined;
    p.coverZ = undefined;
  }

  /**
   * Civilians fighting: fists up close, or (if armed) shooting from range.
   * Targets can be the player or another civilian (street fights, shootouts).
   */
  private stepFighters(dt: number): void {
    for (const p of this.peds) {
      if (!p.alive || p.mode !== 'fight' || p.down) continue;
      p.attackCd = Math.max(0, p.attackCd - dt);
      if (p.armed) npcGunTick(p, p.gun ?? 'pistol', dt);
      const foe = p.fightTarget >= 0 ? this.peds.find((q) => q.id === p.fightTarget) : null;
      if (p.fightTarget >= 0 && (!foe || !foe.alive)) {
        p.mode = 'flee';
        p.timer = 6;
        continue;
      }
      const tx = foe ? foe.x : this.px;
      const tz = foe ? foe.z : this.pz;
      p.threatX = tx;
      p.threatZ = tz;
      const shooting = p.armed && !p.fists;
      if (!foe && (this.death || !this.playerOnFoot && !shooting)) continue;
      if (!foe && !shooting && this.gunDrawn() && inViewCone(p.x, p.z, p.heading, 2, 20, this.px, this.pz)) {
        // Nobody brings fists to a gunfight.
        p.mode = 'flee';
        p.timer = 8;
        this.sendToCover(p, this.px, this.pz);
        continue;
      }
      const d = dist(p.x, p.z, tx, tz);
      if (p.armed) {
        // Hold position at range and fire.
        p.heading = Math.atan2(tx - p.x, tz - p.z);
        // Line of sight to the body (you up on a roof or a car are aimed at there, not the ground below).
        const ty = foe ? foe.y + 1.2 : this.player.y + 1.2;
        if (p.attackCd === 0 && d < 35 && npcGunReady(p) && this.clearShot(p.x, p.y + 1.4, p.z, tx, ty, tz)) {
          p.attackCd = this.rng.range(0.7, 1.4);
          p.muzzle = 0.06;
          npcGunFired(p, p.gun ?? 'pistol');
          const chance = Math.max(0.08, 0.5 - d / 60);
          this.aggressors.set(p.id, this.time);
          if (foe) this.npcShot(p, foe, chance);
          else {
            this.attackedYouAt.set(p.id, this.time);
            this.npcShotAtPlayer(p, chance);
          }
        }
        p.muzzle = Math.max(0, p.muzzle - dt);
        continue;
      }
      if (d < 1.4 && p.attackCd === 0) {
        p.attackCd = 0.9;
        const f = forward(p.heading);
        this.aggressors.set(p.id, this.time);
        if (foe) hurtPed(foe, 9, f.x * 2, f.z * 2);
        else if (!this.playerVehicle) {
          this.attackedYouAt.set(p.id, this.time);
          this.hurtPlayer(6, { x: p.x, z: p.z, cause: 'melee' });
          this.player.vx += f.x * 2.5;
          this.player.vz += f.z * 2.5;
        }
      }
    }
  }

  /** A civilian shoots another civilian (ambient shootouts). */
  private npcShot(from: PedState, to: PedState, chance: number): void {
    this.counters.copShots++;
    const hit = this.rng.next() < chance;
    const o = hit ? 0 : this.rng.range(-2, 2);
    this.tracers.push({ ax: from.x, ay: from.y + 1.4, az: from.z, bx: to.x + o, by: to.y + 1.2, bz: to.z - o, ttl: 0.07, police: false, color: 0xffd08a });
    if (hit) hurtPed(to, this.rng.range(20, 40), 0, 0);
    // Gunshots send everyone nearby for cover and bring the police.
    for (const p of this.peds) {
      if (p === from || p === to || !p.alive || p.role !== 'civ' || p.mode === 'fight') continue;
      if (dist(p.x, p.z, from.x, from.z) < 50) {
        scare(p, from.x, from.z, this.rng.next());
        if (p.mode === 'flee') this.sendToCover(p, from.x, from.z);
      }
    }
    this.requestResponse(from.x, from.z);
  }

  /** A civilian shoots at the player (a real round: npcFire). */
  private npcShotAtPlayer(p: PedState, chance: number): void {
    if (this.death) return;
    this.npcFire(p.x, p.y + 1.4, p.z, p.gun === 'rifle' ? 'rifle' : 'pistol', chance, p.id, -1, false);
    this.alarm(p.x, p.z, GUNSHOT_SCARE);
  }

  /**
   * Send someone to cover: the nearest doorway that doesn't lead them towards
   * the danger, otherwise just away from it.
   */
  /** `side` (-1 / 1): which side of the doorway, if the caller has decided (no Rng draw). */
  sendToCover(p: PedState, tx: number, tz: number, side0?: number): void {
    let best = -1;
    let bestScore = Infinity;
    const ax = p.x - tx;
    const az = p.z - tz;
    const ad = Math.hypot(ax, az) || 1;
    for (let i = 0; i < this.city.buildings.length; i++) {
      const d = this.city.buildings[i].door;
      const dd = dist(p.x, p.z, d.x, d.z);
      if (dd > 35) continue;
      // Doors on the far side of the danger are a bad idea.
      const toward = ((d.x - p.x) * -ax + (d.z - p.z) * -az) / (ad * (dd || 1));
      if (toward > 0.4 && dist(d.x, d.z, tx, tz) < ad) continue;
      // Never run right past the danger to get there.
      {
        const sx = d.x - p.x;
        const sz = d.z - p.z;
        const L2 = sx * sx + sz * sz || 1;
        const u = Math.max(0, Math.min(1, ((tx - p.x) * sx + (tz - p.z) * sz) / L2));
        if (dist(p.x + sx * u, p.z + sz * u, tx, tz) < Math.min(7, ad * 0.8)) continue;
      }
      const score = dd + (toward > 0 ? toward * 25 : 0) - Math.min(20, dist(d.x, d.z, tx, tz)) * 0.3;
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    }
    if (best >= 0) {
      const b = this.city.buildings[best];
      const f = b.room;
      // A spot a few metres inside, off to the side of the doorway.
      const side = side0 ?? (this.rng.chance(0.5) ? 1 : -1);
      p.coverX = f.ox + f.ix * Math.min(3.5, f.depth * 0.4) + f.ux * side * Math.min(2.5, f.width * 0.3);
      p.coverZ = f.oz + f.iz * Math.min(3.5, f.depth * 0.4) + f.uz * side * Math.min(2.5, f.width * 0.3);
    } else {
      p.coverX = p.x + (ax / ad) * 30;
      p.coverZ = p.z + (az / ad) * 30;
    }
    p.navT = 0;
    if (p.mode !== 'call') {
      p.mode = 'flee';
      p.timer = Math.max(p.timer, 14);
    }
  }

  /**
   * People get out of the way of cars heading at them - like people do: it
   * takes them a moment to notice (longer when they're busy or on the phone),
   * then they run at human speeds, so a fast car can still catch them.
   */
  private stepDodging(dt: number): void {
    for (const p of this.peds) {
      if (p.dodgeT === undefined) continue;
      p.dodgeT -= dt;
      if (p.dodgeT > 0) continue;
      if (p.alive && p.mode !== 'cower' && p.mode !== 'fight' && p.dodgeX !== undefined && p.dodgeZ !== undefined) {
        // Run sideways, out of the car's path (flee steers away from the threat point).
        p.threatX = p.x - p.dodgeX * 5;
        p.threatZ = p.z - p.dodgeZ * 5;
        p.coverX = undefined;
        p.coverZ = undefined;
        if (p.mode !== 'call') {
          p.mode = 'flee';
          p.timer = 2.5;
        }
      }
      p.dodgeT = undefined;
    }
    for (const v of this.vehicles) {
      const sp = speed(v);
      if (sp < 5) continue;
      const dx = v.vx / sp;
      const dz = v.vz / sp;
      for (const p of this.peds) {
        if (!p.alive || p.role !== 'civ' || p.mode === 'cower' || p.dodgeT !== undefined) continue;
        if (p.mode === 'flee' && p.timer > 0 && p.threatX !== undefined) {
          // Already getting out of the way of something.
          const tx = p.x - p.threatX;
          const tz = p.z - p.threatZ;
          if (Math.abs(tx * dx + tz * dz) < 2) continue;
        }
        const rx = p.x - v.x;
        const rz = p.z - v.z;
        const ahead = rx * dx + rz * dz;
        if (ahead < 0 || ahead > sp * 2 + 4) continue;
        const lat = rx * -dz + rz * dx;
        if (Math.abs(lat) > v.spec.width / 2 + 1.6) continue;
        // Reaction time: 0.4-0.9 s, slower when standing around or on the phone.
        const busy = p.mode === 'idle' || p.mode === 'call' || p.mode === 'watch' ? 0.35 : 0;
        p.dodgeT = this.rng.range(0.4, 0.9) + busy;
        const side = lat >= 0 ? 1 : -1;
        p.dodgeX = -dz * side;
        p.dodgeZ = dx * side;
      }
    }
  }

  private stepPickups(): void {
    if (this.death) return;
    const r = this.playerVehicle ? 3 : 1.4;
    // The dead drop what they were holding.
    for (const p of this.peds) {
      if (p.alive || p.gunDropped) continue;
      p.gunDropped = true;
      const g = this.gunOf(p);
      // Beside the body (placed from the id: no draw on the shared random stream).
      if (g) this.dropWeapon(p.x + Math.sin(p.id * 2.4) * 0.8, p.z + Math.cos(p.id * 2.4) * 0.8, g, p.y);
    }
    const onFoot = this.mode.mode === 'onFoot' && !this.riding && !this.player.swimming;
    for (const pk of this.pickups) {
      if (pk.expires !== undefined && this.time >= pk.expires) {
        pk.taken = Infinity;
        continue;
      }
      if (pk.taken > 0) {
        pk.taken -= 1 / 60;
        continue;
      }
      if (dist(pk.x, pk.z, this.px, this.pz) > r) {
        if (pk.heldOff && dist(pk.x, pk.z, this.px, this.pz) > 2.5) pk.heldOff = false;
        continue;
      }
      if (pk.heldOff) continue;
      if (pk.kind === 'weapon') {
        if (onFoot) this.takeWeapon(pk);
        continue;
      }
      this.addCash(pk.amount, 'Picked up cash');
      pk.taken = pk.respawn < 0 ? Infinity : pk.respawn;
    }
    this.pickups = this.pickups.filter((pk) => pk.taken !== Infinity);
    // Loot wallets from bodies.
    if (this.mode.mode === 'onFoot') {
      for (const p of this.peds) {
        if (p.alive || p.wallet <= 0) continue;
        if (dist(p.x, p.z, this.px, this.pz) < 1.5) {
          this.addCash(p.wallet, p.role === 'cop' ? 'Looted a cop' : 'Looted a wallet');
          p.wallet = 0;
        }
      }
    }
  }

  private fullHandsNotified = new Set<number>();

  /**
   * Walk over a gun to take it: onto a free weapon key if you have one (and it isn't too heavy: the prompt
   * line says so), else it stays where it is.
   */
  private takeWeapon(pk: Pickup): void {
    const p = this.player;
    const wi = pk.weapon ?? weaponIndex('pistol');
    const w = WEAPONS[wi];
    if (carries(p, wi)) return; // already carrying one: leave it
    if (freeSlot(p) < 0) {
      if (!this.fullHandsNotified.has(pk.id)) {
        this.fullHandsNotified.add(pk.id);
        this.notify(`Can't carry the ${w.label}: all ${CARRY_LIMIT} keys are taken`);
      }
      return;
    }
    if (!canCarry(p, gunItem(wi))) {
      this.packFull(`Too heavy to pick up the ${w.label}`);
      return;
    }
    const k = giveGun(p, wi);
    pk.taken = Infinity;
    this.fullHandsNotified.delete(pk.id);
    this.notify(`Picked up a ${w.label}. Press ${k + 1} to draw it`);
  }

  // ------------------------------------------------------------ inventory

  /** One line for the HUD prompt when something didn't fit (too heavy), and until when it shows. */
  invNote: { text: string; until: number } | null = null;

  private packFull(what: string): void {
    this.invNote = { text: `${what}: backpack full (${carriedWeight(this.player).toFixed(1)} / ${PACK_LIMIT} kg)`, until: this.time + 3 };
  }

  /** Your stash here: the locker in a gun store, the stash in a home you own (null: not at one). */
  stashHere(): { kind: 'locker' | 'home'; stash: Stash } | null {
    if (this.mode.mode !== 'onFoot' || this.riding || this.death) return null;
    const p = this.player;
    const b = this.city.buildingAt(p.x, p.z);
    if (b < 0 || Math.abs(p.y - this.city.buildings[b].base) > 1.5) return null;
    if (this.homes.has(b)) return { kind: 'home', stash: p.home };
    if (this.locations.some((l) => l.kind === 'gunstore' && l.building === this.city.buildings[b])) return { kind: 'locker', stash: this.lockerStash() };
    return null;
  }

  /** The gun-store locker as a stash (the same arrays as player.locker / lockerItems). */
  lockerStash(): Stash {
    return { guns: this.player.locker, items: this.player.lockerItems };
  }

  /**
   * Something you got (bought, caught, found) goes into the backpack; too heavy and it goes to your locker
   * stash instead when `orStash` (shop buys: the shop sends it on), else it's left. Returns where it went.
   */
  private receive(id: string, n: number, orStash: boolean): 'pack' | 'stash' | null {
    if (addToPack(this.player, id, n)) return 'pack';
    if (!orStash) return null;
    stashAdd(this.lockerStash(), id, n);
    return 'stash';
  }

  /** Use one of an item from the backpack (a key, the inventory screen). Returns true if it was used up. */
  useFromPack(id: string): boolean {
    const p = this.player;
    const spec = itemSpec(id);
    if (!spec || countOf(p.pack, id) <= 0) return false;
    if (spec.use === 'throw') {
      // A throwable isn't used up from the menu: it goes in your hand (throwRun.ts).
      this.throws.select(id);
      return false;
    }
    if (spec.use === 'none') {
      this.notify(spec.kind === 'tool' || spec.kind === 'gear' ? `${spec.label}: works from your backpack` : `Nothing to do with the ${spec.label}`);
      return false;
    }
    if (this.death || p.down > 0 || p.swimming) return false;
    if (!this.useItem(id)) return false;
    takeFromPack(p, id, 1);
    return true;
  }

  /**
   * Inventory screen / phone actions. `pack` = backpack stack index, `key` = key 0..8, `row` = stash row (as
   * stashRows lists it). Returns true if anything changed.
   */
  inventoryOp(op: InvOp): boolean {
    const p = this.player;
    if (this.death) return false;
    const here = this.stashHere();
    switch (op.op) {
      case 'use': {
        const id = op.key !== undefined ? (p.slots[op.key] > 0 ? null : p.keyItems[op.key]) : p.pack[op.pack ?? -1]?.id;
        if (op.key !== undefined && p.slots[op.key] > 0) return selectSlot(p, op.key);
        return id ? this.useFromPack(id) : false;
      }
      case 'bind':
        if (op.key === undefined || op.key < 0 || op.key >= SLOT_COUNT) return false;
        if (op.fromKey !== undefined) return swapKeys(p, op.fromKey, op.key);
        if (op.row !== undefined) {
          if (!here) return false;
          if (takeFromStash(p, here.stash, op.row, op.key) > 0) return true;
          this.packFull('Too heavy to carry that');
          return false;
        }
        return bindFromPack(p, op.pack ?? -1, op.key);
      case 'unbind':
        return op.key !== undefined && unbindKey(p, op.key);
      case 'store': {
        if (!here) return false;
        const moved = op.key !== undefined ? storeFromKey(p, here.stash, op.key) : storeFromPack(p, here.stash, op.pack ?? -1);
        if (moved && gunOfItem(moved.id) > 0) cancelReload(p);
        return !!moved;
      }
      case 'take': {
        if (!here || op.row === undefined) return false;
        const rows = stashRows(here.stash);
        const r = rows[op.row];
        if (!r) return false;
        const n = takeFromStash(p, here.stash, op.row);
        if (n <= 0) this.packFull(`Too heavy to take the ${itemSpec(r.id)?.label ?? 'item'}`);
        return n > 0;
      }
      case 'drop': {
        let id: string | null = null;
        let n = 1;
        if (op.key !== undefined) {
          const g = p.slots[op.key];
          if (g > 0) {
            // A gun is put down on the ground, not thrown out of a car or into the water.
            if (this.mode.mode !== 'onFoot' || this.riding || p.swimming) {
              this.notify('Put a gun down on foot, on dry ground');
              return false;
            }
            p.slots[op.key] = -1;
            if (p.weapon === g && p.slots.indexOf(g) < 0) {
              p.weapon = 0;
              cancelReload(p);
            }
            id = gunItem(g);
          } else if (p.keyItems[op.key]) {
            id = p.keyItems[op.key];
            n = countOf(p.pack, id!);
            takeFromPack(p, id!, n);
          }
        } else {
          const s = p.pack[op.pack ?? -1];
          if (s) {
            id = s.id;
            n = s.n;
            p.pack.splice(op.pack!, 1);
            if (countOf(p.pack, id) <= 0) for (let k = 0; k < SLOT_COUNT; k++) if (p.keyItems[k] === id) p.keyItems[k] = null;
          }
        }
        if (!id) return false;
        const wi = gunOfItem(id);
        const label = itemSpec(id)?.label ?? id;
        if (wi > 0 && this.mode.mode === 'onFoot') {
          // A gun lands at your feet (you won't pick it straight back up).
          const f = forward(p.heading);
          const pk = this.dropWeapon(p.x + f.x * 0.9, p.z + f.z * 0.9, WEAPONS[wi].id, p.y);
          if (pk) pk.heldOff = true;
        }
        this.notify(`Dropped ${label}${n > 1 ? ` x${n}` : ''}`);
        return true;
      }
    }
    return false;
  }

  private buy(item: ShopEntry, l: GameLocation): void {
    if (this.wanted.stars > 0) {
      this.notify("\"Get out! I'm calling the cops!\" - nobody sells to the wanted");
      return;
    }
    if (this.clerksIn(l.building).length === 0) {
      this.notify('Nobody is behind the counter...');
      return;
    }
    const [kind, arg] = item.id.split(':');
    if (kind === 'none') return;
    const p = this.player;
    if (kind === 'sell') {
      // Sell all of that kind from the backpack.
      const id = arg;
      const label = itemSpec(id)?.label ?? id;
      const count = takeFromPack(p, id, countOf(p.pack, id));
      if (count <= 0) return;
      if (item.price > 0) this.addCash(item.price, `Sold ${label} x${count}`);
      else this.notify(`"I'll take that off your hands." ${label} x${count} gone`);
      return;
    }
    // What goes into the inventory, and how many.
    const got = shopGoods(item.id);
    if (got && !isItemId(got.id)) return;
    if (kind === 'outfit') {
      const o = outfitById(arg);
      if (o.id !== arg) return;
      if (o.id === this.outfit) {
        this.notify(`You're already wearing the ${o.label}`);
        return;
      }
      if (this.cash < item.price) {
        this.notify(`Need $${item.price.toLocaleString()} for the ${o.label}`);
        return;
      }
      this.addCash(-item.price, `Bought the ${o.label}`);
      this.outfit = o.id;
      // A new look: the description the police kept after a chase doesn't fit you any more.
      const had = this.description !== null;
      this.description = null;
      this.notify(`You're wearing the ${o.label} now${had ? ': the description the police have is of someone else' : ''}`);
      return;
    }
    if (got && (got.id === 'rod' || got.id === 'scanner') && this.ownsAnywhere(got.id)) {
      this.notify(`You already have a ${got.id === 'rod' ? 'fishing rod' : 'scanner'}`);
      return;
    }
    if (this.cash < item.price) {
      this.notify(`Need $${item.price.toLocaleString()} for the ${item.label}`);
      return;
    }
    this.addCash(-item.price, `Bought ${item.label}`);
    if (kind === 'w') {
      const wi = Number(arg);
      // Another of the same is fine: every gun is its own (stashes keep duplicates). A free key if it
      // isn't too heavy, else the backpack, else your locker.
      const k = freeSlot(p);
      if (k >= 0 && canCarry(p, gunItem(wi))) {
        giveGun(p, wi);
        this.notify(`${item.label} bought. Press ${k + 1} to draw it (press it again to holster)`);
      } else {
        p.locker.push(wi);
        if (k < 0) this.notify(`${item.label} bought and put in your gun locker (all ${CARRY_LIMIT} weapon keys are taken)`);
        else this.packFull(`${item.label} sent to your locker (any gun store)`);
      }
      return;
    }
    if (kind === 'car') {
      const k = arg as VehicleKind;
      const f = forward(l.building.door.facing);
      const d = l.building.door;
      // (Its own id range, colour by count: buying a car never shifts the city's random stream.)
      const color = SPECS[k].colors[this.ownedCars.length % SPECS[k].colors.length];
      const v = this.spawnVehicleFrom(k, d.x + f.x * 8, d.z + f.z * 8, d.facing + Math.PI / 2, color);
      v.driver = 'none';
      this.keyed.add(v.id);
      this.lastVehicleId = v.id;
      const garage = pickGarage(this.ownedCars, this.homeGarages(), d, this.city.buildings.indexOf(l.building));
      this.ownedCars.push({ kind: k, color, garage, health: 1, fuel: 1, vehicleId: v.id });
      this.garageSpotCache.clear();
      this.notify(`Your ${SPECS[k].label} is parked out front (keys included). ${this.homes.has(garage) ? 'It lives in your garage at home.' : 'It\'s kept on the lot here: buy a home with a garage.'}`);
      return;
    }
    if (!got) return;
    const label = itemSpec(got.id)!.label;
    if (this.receive(got.id, got.n, true) === 'pack') {
      const key = p.keyItems.indexOf(got.id);
      const how = key >= 0 ? `key ${key + 1} uses it` : itemSpec(got.id)!.use === 'none' ? 'it works from there' : 'I: inventory';
      this.notify(`${label}${got.n > 1 ? ` x${got.n}` : ''} in your backpack (${how})`);
    } else this.packFull(`${label} sent to your locker (any gun store)`);
  }

  /** You own one of these somewhere: carried or in a stash. */
  private ownsAnywhere(id: string): boolean {
    const p = this.player;
    return hasItem(p, id) || countOf(p.lockerItems, id) > 0 || countOf(p.home.items, id) > 0;
  }

  /**
   * What using one of an item does (from the backpack: a key or the inventory screen). Returns false
   * (and the item is kept) if it would do nothing now: a first aid kit at full health, a vest no
   * better than the one you're wearing, a repair kit with no car of yours about.
   */
  /** The car a repair kit would fix: on foot, right beside it (REPAIR_REACH); your last car first. */
  repairable(): VehicleState | null {
    if (this.mode.mode !== 'onFoot' || this.riding || this.player.swimming || this.metro || this.climbing) return null;
    const p = this.player;
    const last = this.vehicleById(this.lastVehicleId);
    const ok = (v: VehicleState) => v.alive && v.spec.kind !== 'cablecar' && Math.abs(v.y - p.y) < 2 && distToBody(v, p.x, p.z) < REPAIR_REACH;
    if (last && ok(last)) return last;
    let best: VehicleState | null = null;
    let bd = Infinity;
    for (const v of this.vehicles) {
      if (!ok(v)) continue;
      const d = distToBody(v, p.x, p.z);
      if (d < bd) {
        bd = d;
        best = v;
      }
    }
    return best;
  }

  private useItem(id: string): boolean {
    const p = this.player;
    if (isCatchId(id)) {
      const c = CATCHES[id];
      if (c.food <= 0) return false;
      if (p.hunger >= 100) {
        this.notify("You're full");
        return false;
      }
      p.hunger = Math.min(100, p.hunger + c.food);
      this.notify(`Ate the ${c.label}`);
      return true;
    }
    const armour = ARMOUR_ITEMS[id];
    if (armour) {
      if (p.armor >= armour) {
        this.notify('You already have armour on as good as that');
        return false;
      }
      p.armor = armour;
      this.notify(`Put on the ${itemSpec(id)!.label}`);
      return true;
    }
    if (id === 'handbag') {
      this.addCash(this.streetEvents.openBag(), 'Went through the handbag');
      return true;
    }
    // Food and drink that would do nothing now (you're full, wide awake, unhurt) stays in the bag.
    const useless = itemUseless(id, p.health >= PLAYER_MAX_HEALTH, p.hunger >= 100, p.energy >= 100);
    if (useless) {
      this.notify(useless);
      return false;
    }
    switch (id as StoreItemId) {
      case 'protein': p.buffs.speed = Math.max(p.buffs.speed, 90); p.hunger = Math.min(100, p.hunger + 20); break;
      case 'energy': p.buffs.speed = Math.max(p.buffs.speed, 30); p.buffs.jump = Math.max(p.buffs.jump, 30); p.energy = Math.min(100, p.energy + 35); break;
      case 'hotdog': p.health = Math.min(PLAYER_MAX_HEALTH, p.health + 25); p.hunger = Math.min(100, p.hunger + 30); break;
      case 'donut': p.health = Math.min(PLAYER_MAX_HEALTH, p.health + 40); p.buffs.speed = Math.max(p.buffs.speed, 15); p.hunger = Math.min(100, p.hunger + 30); break;
      case 'sandwich': p.hunger = Math.min(100, p.hunger + 55); break;
      case 'coffee': p.energy = Math.min(100, p.energy + 30); break;
      case 'medkit':
        p.health = PLAYER_MAX_HEALTH;
        break;
      case 'disguise':
        p.buffs.disguise = 180;
        this.disguisedAt = this.time;
        this.description = null;
        // A new look: unless they've got eyes on you (or it's gone city-wide), they're back to looking for a stranger.
        if (this.wanted.stars > 0 && this.wanted.stars < CITYWIDE_STARS && !this.liveFix) this.anonymous = true;
        break;
      case 'adrenaline': p.buffs.damage = 45; break;
      case 'scratcher': {
        const prize = scratcherPrize(this.rng.next());
        if (prize > 0) this.addCash(prize, prize >= 1000 ? 'JACKPOT scratcher!' : 'Scratcher win');
        else this.notify('Scratcher: nothing. Of course');
        break;
      }
      case 'repair': {
        // Only standing right beside the car (your last one if it's there, else the nearest).
        const car = this.repairable();
        if (!car) {
          this.notify(this.mode.mode !== 'onFoot' ? 'Get out and stand by the car to use the repair kit' : 'Stand right next to the car to use the repair kit');
          return false;
        }
        if (!needsRepair(car)) {
          this.notify('Nothing to fix on it');
          return false;
        }
        repairVehicle(car);
        this.notify(`${car.spec.label} repaired`);
        break;
      }
      case 'cigars': this.notify('You look incredible'); break;

      default: return false;
    }
    return true;
  }

  private stepPopulation(dt: number): void {
    this.spawnTimer -= dt;
    this.policeSpawnTimer -= dt;
    this.roadblockTimer -= dt;
    // A jump (teleport, the metro, a respawn): top the area up every step for a while, still out of view.
    if (!(Math.abs(this.px - this.lastPx) < JUMP_DIST && Math.abs(this.pz - this.lastPz) < JUMP_DIST)) this.refillT = CATCH_UP_TIME;
    this.lastPx = this.px;
    this.lastPz = this.pz;
    if (this.refillT > 0) this.refillT -= dt;
    if (this.spawnTimer <= 0 || this.refillT > 0) {
      this.spawnTimer = 0.4;
      this.populate(false);
    }
    // A few buses always running.
    this.busTimer -= dt;
    if (this.busTimer <= 0) {
      this.busTimer = 6;
      const buses = this.vehicles.filter((v) => v.spec.kind === 'bus' && v.driver === 'npc').length;
      if (buses < 4) this.spawnTrafficCar('bus');
    }
    // Armored cash van roams the streets now and then.
    this.armoredTimer -= dt;
    if (this.armoredTimer <= 0) {
      this.armoredTimer = 45;
      if (!this.vehicles.some((v) => v.spec.kind === 'armored')) this.spawnTrafficCar('armored');
    }
    // Clerks come back once you are far away.
    for (const l of this.locations) {
      const b = l.building;
      if (l.extra || !b.clerk || dist(b.clerk.x, b.clerk.z, this.px, this.pz) < 120) continue;
      if (this.clerksIn(b).length === 0) {
        this.peds = this.peds.filter((p) => !(p.fixed && dist(p.fixed.x, p.fixed.z, b.clerk!.x, b.clerk!.z) < 0.5));
        this.spawnClerk(b);
      }
    }
    this.stepExtraClerks();
    // Police.
    const stars = this.wanted.stars;
    // (Cars blocking a road, or on their way to, are not the response: they're replaced.)
    const active = [...this.police.values()].filter((u) => u.mode !== 'leave' && u.mode !== 'roadblock' && !u.roadblockAt);
    // The response builds up: a first car or two, then more as the incident goes on.
    if (stars === 0) this.wantedSince = -1;
    else if (this.wantedSince < 0) this.wantedSince = this.time;
    // A 2-star car chase: back-up is sent sooner, and one extra car joins a chase that drags on.
    // (1 star keeps the slow build-up: a fast car that gets out of sight early can still slip one patrol.)
    const lowChase = stars === 2 && !!this.playerVehicle && this.time - this.lastFixAt < HOT_PURSUIT;
    const full = UNITS_FOR_STARS[stars] + (stars > 0 ? this.threat().extraUnits : 0) + (lowChase && this.time - this.wantedSince > 30 ? 1 : 0);
    // A stolen tank: the whole city comes at once (no build-up).
    const tankHunt = stars >= 4 && this.inTank();
    const want = stars === 0 || tankHunt ? full : Math.min(full, 1 + Math.floor((this.time - this.wantedSince) / (lowChase ? 4 : 7)));
    if (this.policeSpawnTimer <= 0 && active.length < want) {
      // Don't pull a car out of a station right in front of the suspect: wait till they've gone by.
      const st = stars > 0 ? this.nearestStation(this.knownX, this.knownZ) : null;
      const kerb = st ? this.stationKerb(st) : null;
      if (kerb && dist(kerb.x, kerb.z, this.px, this.pz) < 70 && this.city.lineOfSight(kerb.x, kerb.z, this.px, this.pz)) this.policeSpawnTimer = 1;
      else {
        this.policeSpawnTimer = stars === 0 ? 4 : lowChase ? 2.5 : Math.max(2.5, 5 - stars * 0.5);
        // From 3 stars, with the nearest station a long way off, a patrol already out nearby joins instead.
        if (!(stars >= FIELD_UNIT_STARS && kerb && dist(kerb.x, kerb.z, this.knownX, this.knownZ) > FIELD_STATION_FAR && this.spawnFieldBackup())) this.spawnPoliceUnit();
      }
    }
    this.stepRoadblockSetup();
    if (stars < ROADBLOCKS_FROM_STARS) this.threeStarSince = -1;
    else if (this.threeStarSince < 0) this.threeStarSince = this.time;
    // A tank: roadblocks go up sooner and more often, further ahead (it's slow: a car can beat it there).
    // (A car chase: with a live fix, or just lost with a good idea where you're heading.)
    const onTrail = this.liveFix || (!tankHunt && this.time - this.lastFixAt < HOT_PURSUIT + 4);
    if (stars >= ROADBLOCKS_FROM_STARS && onTrail && this.roadblockTimer <= 0 && this.playerVehicle && this.time - this.threeStarSince >= (tankHunt ? TANK_ROADBLOCK_DELAY : ROADBLOCK_DELAY)) {
      this.roadblockTimer = tankHunt ? TANK_ROADBLOCK_EVERY : stars >= 4 ? ROADBLOCK_EVERY_HIGH : ROADBLOCK_EVERY;
      // (None could be set up: try again soon.)
      if (!this.spawnRoadblock()) this.roadblockTimer = tankHunt ? 3 : 4;
    }
    // Helicopter: only ever one on you (MAX_HELIS), so none while the army's is up.
    const roofCall = stars >= 2 && this.roofSeen !== null;
    if ((stars >= HELI_FROM_STARS || roofCall) && this.helisOnPlayer() < MAX_HELIS && (!this.heli || (!this.heli.alive && !!this.heli.crashed && dist(this.heli.x, this.heli.z, this.px, this.pz) > 60))) {
      const st = this.nearestStation(this.px, this.pz);
      if (st) {
        this.heli = createHelicopter(st.x, st.z, st.building.base + st.building.height + 2);
        this.notify('Police chopper inbound');
      }
    }
    if (this.heli?.alive && stars > 0 && !this.heli.standDown) this.heli.y += Math.max(0, HELI_CRUISE_Y - this.heli.y) * Math.min(1, dt * 0.6); // climb out
    if (this.heli && (stars === 0 || this.heli.standDown)) {
      // Fly back to the nearest station's roof and land.
      const st = this.nearestStation(this.heli.x, this.heli.z);
      if (this.heli.alive && st) {
        const dx = st.x - this.heli.x;
        const dz = st.z - this.heli.z;
        const d = Math.hypot(dx, dz);
        const sp = Math.min(30, d);
        this.heli.x += (dx / (d || 1)) * sp * dt;
        this.heli.z += (dz / (d || 1)) * sp * dt;
        this.heli.heading = Math.atan2(dx, dz);
        const roof = st.building.base + st.building.height + 2;
        if (d < 30) this.heli.y += (roof - this.heli.y) * Math.min(1, dt);
        if (d < 3 && this.heli.y < roof + 1) this.heli = null;
      } else if (!this.heli.alive && this.heli.crashed && dist(this.heli.x, this.heli.z, this.px, this.pz) > 200) this.heli = null;
    }
    // Despawn.
    const pv = this.playerVehicle;
    for (const v of [...this.vehicles]) {
      if (v === pv || v.id === this.mode.vehicleId || this.cableCars.has(v.id) || this.moored.has(v.id) || v.id === this.patrolBoat || this.contracts.keepsVehicle(v.id) || this.chop.keepsVehicle(v.id) || this.races.keepsVehicle(v.id) || this.heists.keepsVehicle(v.id) || this.services.keepsVehicle(v.id)) continue;
      // A body nobody has found yet stays where it is, car and all (up to ~6 min).
      const sb = this.bodies.get(seatBodyKey(v.id));
      if (sb && !sb.found && this.time - (sb.at ?? 0) < 400) continue;
      const d = dist(v.x, v.z, this.px, this.pz);
      const u = this.police.get(v.id);
      if (u && u.home && u.mode === 'leave' && dist(v.x, v.z, u.home.x, u.home.z) < 12) {
        this.removeVehicle(v.id); // back in the station garage
        continue;
      }
      // A unit sent after you from a station across the city is on its way, not gone: it stays until it's
      // stood down (it used to vanish at 500 m, so nobody ever came from a station further off than that:
      // a tank taken from the fort in the far corner went a minute and more without a police car).
      const enRoute = !!u && this.wanted.stars > 0 && u.mode !== 'leave' && u.mode !== 'patrol';
      const limit = u ? (!v.alive ? 150 : v.spec.kind === 'tank' ? 4000 : enRoute ? DISPATCHED_DESPAWN : 500) : v.id === this.lastVehicleId || this.isOwnedCar(v.id) ? 600 : TRAFFIC_DESPAWN;
      // Ambient cars in plain view stay until they're past the draw distance (no popping out).
      if (d > limit && (u || d > Math.max(limit, this.drawDistance) || !this.stillInView(this.keptCars, v.id, v.x, v.z, v.y + 1))) {
        this.keptCars.delete(v.id);
        this.removeVehicle(v.id);
      }
    }
    this.peds = this.peds.filter((p) => {
      const d = dist(p.x, p.z, this.px, this.pz);
      if (this.detection.witnesses.has(p.id)) return true;
      if (p.fixed) return true;
      if (this.activeJob && this.activeJob.pedId === p.id) return true;
      if (p.id >= ACTIVITY_ID && (this.contracts.keepsPed(p.id) || this.fence.keepsPed(p.id) || this.club.keepsPed(p.id) || this.streetEvents.keepsPed(p.id) || this.races.keepsPed(p.id) || this.heists.keepsPed(p.id) || this.services.keepsPed(p.id))) return true;
      // The garrison stays while you are anywhere near the fort (it is only posted within 300 m of the
      // wire, past the 250 m people are drawn to), and goes once you are well away (450 m from the
      // wire): nobody simulated city-wide.
      if (p.soldier && p.soldier.slot >= 0) return fortDistance(this.city.base!, this.px, this.pz) < 450 && (p.alive || p.deadTime < 400);
      // An officer on foot at 0 stars goes once out of sight, but a crew just out of its car stays a
      // while (a burning cruiser between them and you used to make them vanish the moment they got out).
      if (p.role === 'cop' && p.alive && stars === 0) {
        const out = this.copOutAt.get(p.id);
        if (out !== undefined && this.time - out < COP_OUT_GRACE && d < 60) return true;
        const keep = d < 60 && (this.inView(p.x, p.z, p.y + 1) || this.clearShot(p.x, p.y + 1.5, p.z, this.px, this.player.y + 1.5, this.pz));
        if (!keep) this.copOutAt.delete(p.id);
        return keep;
      }
      if (!p.alive) {
        const body = this.bodies.get(p.id);
        if (body && !body.found) return p.deadTime < 400; // lies there until someone finds it
        if (p.deadTime >= 90 || d >= BODY_DESPAWN) this.bodies.delete(p.id);
        return p.deadTime < 90 && d < BODY_DESPAWN;
      }
      // Someone in plain view isn't whisked away: they go once out of sight (or really far).
      if (d < PED_DESPAWN) return true;
      const keep = d < PED_DRAW && this.stillInView(this.keptPeds, p.id, p.x, p.z, p.y + 1);
      if (!keep) this.keptPeds.delete(p.id);
      return keep;
    });
    // After a respawn (under the black, the old area gone): the new streets filled at once.
    if (this.fillPending) {
      this.fillPending = false;
      this.fillAround();
    }
  }

  /** Spawn one traffic car of a given kind at a valid spot out of view. Returns null if none found. */
  spawnTrafficCar(kind: VehicleKind): VehicleState | null {
    const ring = this.nodesNear('traffic', this.px, this.pz, TRAFFIC_SPAWN_MIN - 80, TRAFFIC_SPAWN_MAX + 80);
    for (let n = 0; n < 40 && ring.length; n++) {
      const a = ring[this.rng.int(0, ring.length - 1)];
      const nb = this.city.traffic.neighbours(a);
      const b = nb[this.rng.int(0, nb.length - 1)];
      const pose = spawnPose(this.city, a, b, this.rng.range(0.25, 0.7));
      const d = dist(pose.x, pose.z, this.px, this.pz);
      if (d < TRAFFIC_SPAWN_MIN || d > TRAFFIC_SPAWN_MAX) continue;
      if (this.vehicles.some((v) => dist2(v.x, v.z, pose.x, pose.z) < 144)) continue;
      if (this.inView(pose.x, pose.z)) continue;
      const v = this.spawnVehicle(kind, pose.x, pose.z, pose.heading);
      v.driver = 'npc';
      this.traffic.set(v.id, createTrafficBrain(v.id, a, b));
      return v;
    }
    return null;
  }

  /**
   * Keep traffic and pedestrians topped up around the player, to the hour's and the district's target
   * (streetLife.ts). `initial` / `fill`: everything at once, in view or not (the start of the game, or
   * behind the loading screen / the respawn's black: `fillAround`); otherwise a few at a time, out of view.
   * Drawn from the population's own stream (`popRng`): the main stream never shifts with the crowd.
   */
  populate(initial: boolean): void {
    const main = this.rng;
    this.rng = this.popRng;
    try {
      this.populateFrom(initial);
    } finally {
      this.rng = main;
    }
  }

  /** Ambient people on foot counted against the street target (not shop customers, clerks or gangs). */
  streetCrowd(): number {
    let n = 0;
    for (const p of this.peds) if (p.role === 'civ' && p.alive && p.gang === undefined && p.id < EXTRA_CLERK_ID && !p.post) n++;
    return n;
  }

  private populateFrom(initial: boolean): void {
    const district = this.city.districtAt(this.px, this.pz).id;
    const trafficTarget = lifeTarget('traffic', district, crowdFactor(this.hour, 'traffic', this.weather));
    const pedTarget = lifeTarget('peds', district, crowdFactor(this.hour, 'peds', this.weather));
    let budget = initial ? trafficTarget : 2;
    const tRing = this.nodesNear('traffic', this.px, this.pz, 0, TRAFFIC_SPAWN_MAX + 80);
    for (let n = 0; n < (initial ? 600 : 40) && budget > 0 && this.traffic.size < trafficTarget && tRing.length; n++) {
      const a = tRing[this.rng.int(0, tRing.length - 1)];
      const nb = this.city.traffic.neighbours(a);
      const b = nb[this.rng.int(0, nb.length - 1)];
      const pose = spawnPose(this.city, a, b, this.rng.range(0.25, 0.7));
      const d = dist(pose.x, pose.z, this.px, this.pz);
      if (d < (initial ? 25 : TRAFFIC_SPAWN_MIN) || d > TRAFFIC_SPAWN_MAX) continue;
      if (this.vehicles.some((v) => dist2(v.x, v.z, pose.x, pose.z) < 100)) continue;
      if (!initial && this.inView(pose.x, pose.z)) continue;
      const v = this.spawnVehicle(this.rng.pick(CIVILIAN_KINDS), pose.x, pose.z, pose.heading);
      v.driver = 'npc';
      // Under way (not parked in the lane): the start of the game too, once the street's been filled.
      if (!initial || this.fillKerbs) {
        const fwd = forward(v.heading);
        v.vx = fwd.x * 10;
        v.vz = fwd.z * 10;
      }
      this.traffic.set(v.id, createTrafficBrain(v.id, a, b));
      budget--;
    }
    // (The extra shops' clerks are indoors all over the city: they don't stand in for the street crowd;
    // nor do the customers posted inside the shops.)
    let crowd = this.streetCrowd();
    let pb = initial ? pedTarget : 3;
    const rMin = initial ? 6 : PED_SPAWN_MIN;
    const pRing = this.nodesNear('peds', this.px, this.pz, rMin, PED_SPAWN_MAX);
    for (let n = 0; n < (initial ? 800 : 30) && pb > 0 && crowd < pedTarget && pRing.length; n++) {
      const id = pRing[this.rng.int(0, pRing.length - 1)];
      const node = this.city.peds.nodes[id];
      if (!initial && this.inView(node.x, node.z)) continue;
      // Spread along the pavement, not bunched on the corners.
      const nb = this.city.peds.neighbours(id);
      const to = nb[this.rng.int(0, nb.length - 1)];
      const tn = this.city.peds.nodes[to] ?? node;
      const t = this.rng.range(0, 0.5);
      const x = node.x + (tn.x - node.x) * t + this.rng.range(-0.8, 0.8);
      const z = node.z + (tn.z - node.z) * t + this.rng.range(-0.8, 0.8);
      const d = dist(x, z, this.px, this.pz);
      if (d > PED_SPAWN_MAX || d < rMin) continue;
      if (!initial && this.inView(x, z)) continue;
      const p = this.spawnPed(x, z);
      p.from = id;
      p.to = to;
      pb--;
      crowd++;
    }
  }

  /**
   * Fill the streets round the player at once, in view or not: only behind a loading screen or the
   * respawn's black (main.ts after the load, `respawn`). Traffic and people to the target, the kerbs'
   * parked cars, the shops' customers.
   */
  fillAround(): void {
    // Unseen now: the ambient crowd, traffic and parked cars left far from here go first (a save that
    // puts you across the city from where the game started), so they don't count against this street.
    for (const v of [...this.vehicles]) {
      const d = dist(v.x, v.z, this.px, this.pz);
      if (v.id >= ACTIVITY_ID || v.id === this.mode.vehicleId || v.id === this.lastVehicleId || this.isOwnedCar(v.id)) continue;
      if ((this.traffic.has(v.id) && !this.police.has(v.id) && d > TRAFFIC_DESPAWN) || (this.parked.has(v.id) && d > PARK_DESPAWN)) {
        this.parked.delete(v.id);
        this.keptCars.delete(v.id);
        this.removeVehicle(v.id);
      }
    }
    this.peds = this.peds.filter((p) => !(p.role === 'civ' && p.alive && !p.fixed && !p.post && p.gang === undefined && p.id < EXTRA_CLERK_ID && !this.detection.witnesses.has(p.id) && dist(p.x, p.z, this.px, this.pz) > PED_DESPAWN));
    this.parkTimer = 0;
    this.fillKerbs = true;
    try {
      this.populate(true);
      this.stepParking(0);
    } finally {
      this.fillKerbs = false;
    }
    this.customerT = 0;
    this.stepCustomers(0);
    this.lastPx = this.px;
    this.lastPz = this.pz;
  }

  /** Junctions (or pedestrian corners) within a ring around a point: random picks only from these on a big map. */
  nodesNear(graph: 'traffic' | 'peds', x: number, z: number, rMin: number, rMax: number): number[] {
    const g = graph === 'traffic' ? this.city.traffic : this.city.peds;
    const nodes = g.nodes;
    const out: number[] = [];
    for (let i = 0; i < nodes.length; i++) {
      if (!g.edges[i].length) continue; // inside a park or lake
      const d = dist(nodes[i].x, nodes[i].z, x, z);
      if (d >= rMin && d <= rMax) out.push(i);
    }
    return out;
  }

  /** Cable car vehicle ids (for sound). */
  cableCarIds(): number[] {
    return [...this.cableCars.keys()];
  }

  /** Police stations: where every unit comes from and goes back to. */
  get stations(): GameLocation[] {
    return this.locations.filter((l) => l.kind === 'police');
  }

  /** The kerb out front of a station, where its cars pull out from and park. */
  stationKerb(l: GameLocation): { x: number; z: number } {
    const d = l.building.door;
    const f = forward(d.facing);
    return { x: d.x + f.x * (SIDEWALK + 3), z: d.z + f.z * (SIDEWALK + 3) };
  }

  /** The hospital nearest a point (several: Bayview Medical, St Wend Infirmary, Wend General...). */
  nearestHospital(x: number, z: number): GameLocation | null {
    let best: GameLocation | null = null;
    let bd = Infinity;
    for (const l of this.locations) {
      if (l.kind !== 'hospital') continue;
      const d = dist(l.x, l.z, x, z);
      if (d < bd) {
        bd = d;
        best = l;
      }
    }
    return best;
  }

  nearestStation(x: number, z: number): GameLocation | null {
    let best: GameLocation | null = null;
    let bd = Infinity;
    for (const s of this.stations) {
      const d = dist(s.x, s.z, x, z);
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    return best;
  }

  /**
   * Dispatch a car from the station nearest to where it's needed. It pulls
   * out onto the street in front of the station; nothing appears from thin air.
   */
  private spawnPoliceUnit(respondTo?: { x: number; z: number }, roadblockAt?: { x: number; z: number }): VehicleState | null {
    const stars = this.wanted.stars;
    const nodes = this.city.traffic.nodes;
    const target = roadblockAt ?? respondTo ?? (stars > 0 ? { x: this.knownX, z: this.knownZ } : { x: this.px, z: this.pz });
    // Quiet times: patrols come out of any station.
    const st = stars === 0 && !respondTo && !roadblockAt ? this.stations[this.rng.int(0, this.stations.length - 1)] : this.nearestStation(target.x, target.z);
    if (!st) return null;
    const kerb = this.stationKerb(st);
    // The street segment in front of the station.
    const a = this.city.traffic.nearest(kerb.x, kerb.z);
    let b = this.city.traffic.neighbours(a)[0];
    let bestOff = Infinity;
    let bestT = 0.5;
    for (const c of this.city.traffic.neighbours(a)) {
      const na = nodes[a];
      const nc = nodes[c];
      const ex = nc.x - na.x;
      const ez = nc.z - na.z;
      const len2 = ex * ex + ez * ez;
      const t = Math.max(0.12, Math.min(0.88, ((kerb.x - na.x) * ex + (kerb.z - na.z) * ez) / len2));
      const off = Math.hypot(na.x + ex * t - kerb.x, na.z + ez * t - kerb.z);
      if (off < bestOff) {
        bestOff = off;
        b = c;
        bestT = t;
      }
    }
    for (let n = 0; n < 4; n++) {
      // Pull out heading towards the job if possible.
      const [from, to] = n % 2 === 0 ? [a, b] : [b, a];
      const t = n % 2 === 0 ? bestT : 1 - bestT;
      const pose = spawnPose(this.city, from, to, Math.max(0.1, Math.min(0.9, t + (n >= 2 ? 0.08 : 0))));
      // (A car parked at the kerb beside the lane doesn't block it.)
      if (this.vehicles.some((v) => { const d2 = dist2(v.x, v.z, pose.x, pose.z); return d2 < 64 && !(this.parked.has(v.id) && d2 > 5.5); })) continue;
      const mode = respondTo || roadblockAt ? 'respond' : stars === 0 ? 'patrol' : this.liveFix ? 'pursue' : 'search';
      return this.newPoliceCar(pose, from, to, target, kerb, mode, roadblockAt, this.rng);
    }
    return null;
  }

  /** A police car of the kind the star level calls for, on the road at `pose`, on its way to `target`. */
  private newPoliceCar(pose: { x: number; z: number; heading: number }, from: number, to: number, target: { x: number; z: number }, home: { x: number; z: number }, mode: PoliceUnit['mode'], roadblockAt: { x: number; z: number } | undefined, rng: Rng): VehicleState {
    const stars = this.wanted.stars;
    // From five stars the National Guard always sends at least one truck.
    const guardOut = [...this.police.keys()].some((id) => this.vehicleById(id)?.spec.kind === 'guard');
    const r = stars >= 5 && !guardOut && this.police.size >= 2 ? 0 : rng.next();
    const kind: VehicleKind =
      stars >= 6 ? (r < 0.45 ? 'guard' : r < 0.75 ? 'swat' : 'interceptor')
      : stars >= 5 ? (r < 0.4 ? 'guard' : r < 0.6 ? 'swat' : r < 0.85 ? 'interceptor' : 'cruiser')
      : stars >= 4 ? (r < 0.35 ? 'swat' : r < 0.75 ? 'interceptor' : 'cruiser')
      : stars >= 3 && r < 0.45 ? 'interceptor'
      // From 2 stars a fast getaway car gets a pursuit-rated car sent after it (1 star: patrol cars only).
      : stars >= 2 && (this.playerVehicle?.spec.maxSpeed ?? 0) >= 50 && r < 0.85 ? 'interceptor' : 'cruiser';
    const v = this.spawnVehicle(kind, pose.x, pose.z, pose.heading);
    v.driver = 'police';
    const u = createPoliceUnit(v.id, mode, from, to, rng.chance(0.5) ? 1 : -1);
    u.searchX = target.x;
    u.searchZ = target.z;
    u.home = home;
    u.roadblockAt = roadblockAt;
    this.police.set(v.id, u);
    return v;
  }

  /**
   * Back-up from the field: a patrol already out joins, on a road out of your sight a few blocks from where
   * they think you are (ahead of you if you're on the move).
   */
  private spawnFieldBackup(): boolean {
    const track = this.suspectTrack();
    const sp = Math.hypot(track.vx, track.vz);
    const ahead = sp > 6 ? Math.min(200, sp * 5) : 0;
    const cx = track.x + (sp > 6 ? (track.vx / sp) * ahead : 0);
    const cz = track.z + (sp > 6 ? (track.vz / sp) * ahead : 0);
    const v = this.spawnFieldUnit(cx, cz, 60, 260, { x: track.x, z: track.z });
    if (v) this.blockNote('field.backup');
    return !!v;
  }

  /** Own stream for back-up from the field and roadblock picks (the main stream doesn't shift). */
  private readonly blockRng: Rng;

  /**
   * A patrol car already out on the streets joins (FIELD_UNIT_STARS+): a spot on a road rMin-rMax m from
   * (x, z), at least FIELD_UNIT_MIN m from you, out of your view and line of sight (nothing appears in front
   * of you). It belongs to the nearest station (and goes back there).
   */
  private spawnFieldUnit(x: number, z: number, rMin: number, rMax: number, target: { x: number; z: number }, roadblockAt?: { x: number; z: number }): VehicleState | null {
    const stars = this.wanted.stars;
    if (stars < FIELD_UNIT_STARS) return null;
    const ring = this.nodesNear('traffic', x, z, Math.max(0, rMin - 60), rMax + 60);
    const g = this.city.traffic;
    for (let n = 0; n < 24 && ring.length; n++) {
      const a = ring[this.blockRng.int(0, ring.length - 1)];
      const nb = g.neighbours(a);
      if (!nb.length) continue;
      const b = nb[this.blockRng.int(0, nb.length - 1)];
      const pose = spawnPose(this.city, a, b, this.blockRng.range(0.3, 0.7));
      const d = dist(pose.x, pose.z, x, z);
      if (d < rMin || d > rMax || dist(pose.x, pose.z, this.px, this.pz) < FIELD_UNIT_MIN) continue;
      if (this.vehicles.some((v) => dist2(v.x, v.z, pose.x, pose.z) < 100)) continue;
      if (this.inView(pose.x, pose.z) || this.city.lineOfSight(pose.x, pose.z, this.px, this.pz)) continue;
      const st = this.nearestStation(pose.x, pose.z);
      const home = st ? this.stationKerb(st) : { x: pose.x, z: pose.z };
      const mode = roadblockAt ? 'respond' : this.liveFix ? 'pursue' : 'search';
      return this.newPoliceCar(pose, a, b, target, home, mode, roadblockAt, this.blockRng);
    }
    return null;
  }

  /**
   * Where the police think you are and which way you're going: with a live fix the truth, else where the
   * last sighting (or report) puts you, carried on the way you were going (the search centre).
   */
  private suspectTrack(): { x: number; z: number; vx: number; vz: number } {
    if (this.liveFix) {
      const vel = this.playerVelocity();
      return { x: this.px, z: this.pz, vx: vel.vx, vz: vel.vz };
    }
    const st = this.searchState;
    const c = searchCentre(st);
    return { x: c.x, z: c.z, vx: st.lastVx, vz: st.lastVz };
  }

  /**
   * Junctions down the street ahead of (x, z) going (fx, fz) (unit vector), straight on at each junction,
   * with the road distance to each, up to maxD m.
   */
  junctionsAhead(x: number, z: number, fx: number, fz: number, maxD: number): { i: number; d: number }[] {
    const g = this.city.traffic;
    const nodes = g.nodes;
    const straightOn = (from: number, dx: number, dz: number, min: number): number => {
      const c = nodes[from];
      let best = -1;
      let bd = min;
      for (const nb of g.neighbours(from)) {
        const m = nodes[nb];
        const L = dist(m.x, m.z, c.x, c.z) || 1;
        const dot = ((m.x - c.x) * dx + (m.z - c.z) * dz) / L;
        if (dot > bd) {
          bd = dot;
          best = nb;
        }
      }
      return best;
    };
    let cur = g.nearest(x, z);
    // That junction is behind us (or we're in it): the next one along.
    if ((nodes[cur].x - x) * fx + (nodes[cur].z - z) * fz < 5) cur = straightOn(cur, fx, fz, 0.5);
    const out: { i: number; d: number }[] = [];
    let px = x;
    let pz = z;
    let dx = fx;
    let dz = fz;
    let d = 0;
    for (let k = 0; k < 24 && cur >= 0; k++) {
      const c = nodes[cur];
      d += dist(px, pz, c.x, c.z);
      if (d > maxD) break;
      out.push({ i: cur, d });
      const next = straightOn(cur, dx, dz, 0.8);
      if (next < 0) break;
      const m = nodes[next];
      const L = dist(m.x, m.z, c.x, c.z) || 1;
      dx = (m.x - c.x) / L;
      dz = (m.z - c.z) / L;
      px = c.x;
      pz = c.z;
      cur = next;
    }
    return out;
  }

  /**
   * Police cars out on the streets that can get to (x, z) and park across within `within` s: not the
   * one on your tail, not a crew out of its car, not one behind you on your own street. Quickest first.
   */
  private blockersFor(x: number, z: number, within: number, track: { x: number; z: number; vx: number; vz: number }, max: number): PoliceUnit[] {
    const sp = Math.hypot(track.vx, track.vz);
    const fx = sp > 1 ? track.vx / sp : 0;
    const fz = sp > 1 ? track.vz / sp : 0;
    const picks: { u: PoliceUnit; eta: number }[] = [];
    for (const [id, u] of this.police) {
      if (u.crewOut || u.recall || u.seesPlayer || u.roadblockAt || u.taskKind === 'raid' || u.escortOf !== undefined) continue;
      if (u.mode !== 'pursue' && u.mode !== 'search') continue;
      const v = this.vehicleById(id);
      if (!v || !v.alive || v.driver !== 'police' || isBoat(v) || v.spec.kind === 'tank') continue;
      // (The lead stays on your tail; a "lead" that's only the nearest car, well off, can go.)
      if (u.role === 'lead' && (this.inTank() || dist(v.x, v.z, track.x, track.z) < 120)) continue;
      const eta = (dist(v.x, v.z, x, z) * 1.3) / BLOCK_ETA_SPEED + 5;
      if (eta > within) continue;
      const rx = v.x - track.x;
      const rz = v.z - track.z;
      if (rx * fx + rz * fz < 0 && Math.abs(rx * fz - rz * fx) < 12) continue;
      picks.push({ u, eta });
    }
    picks.sort((a, b) => a.eta - b.eta);
    return picks.slice(0, max).map((p) => p.u);
  }

  /** Send a unit already out to block the junction at (x, z). */
  private retaskAsBlock(u: PoliceUnit, x: number, z: number, kind: 'roadblock' | 'barricade'): void {
    this.search.release(u.vehicleId);
    u.mode = 'respond';
    u.roadblockAt = { x, z };
    u.blockKind = kind;
    u.searchX = x;
    u.searchZ = z;
    u.onScene = 0;
    u.holdT = 0;
    u.role = undefined;
    u.taskKey = null;
    u.taskKind = null;
    u.route = null;
  }

  /**
   * Get `want` cars to block the junction at (x, z) within `within` s (Infinity: no hurry): units already
   * out first, then the nearest station, then a patrol out on the streets nearby. Returns how many went.
   */
  private sendBlock(x: number, z: number, within: number, want: number, kind: 'roadblock' | 'barricade', track: { x: number; z: number; vx: number; vz: number }, outOnly = false): number {
    let sent = 0;
    for (const u of this.blockersFor(x, z, within, track, want)) {
      this.retaskAsBlock(u, x, z, kind);
      sent++;
    }
    if (outOnly) return sent;
    const at = { x, z };
    const st = this.nearestStation(x, z);
    if (sent < want && st) {
      const k = this.stationKerb(st);
      if ((dist(k.x, k.z, x, z) * 1.3) / BLOCK_ETA_SPEED + 7 <= within) {
        for (let n = sent; n < want; n++) {
          const v = this.spawnPoliceUnit(undefined, at);
          if (!v) break;
          this.police.get(v.id)!.blockKind = kind;
          sent++;
        }
      }
    }
    for (let n = sent; n < want; n++) {
      // Close enough to get there in time.
      const reach = Math.min(240, ((within - 5) * BLOCK_ETA_SPEED) / 1.3);
      if (reach < 60) break;
      const v = this.spawnFieldUnit(x, z, 40, reach, at, at);
      if (!v) break;
      this.police.get(v.id)!.blockKind = kind;
      sent++;
    }
    return sent;
  }

  /** Roadblock units park across the road once they reach their junction. */
  private stepRoadblockSetup(): void {
    const tank = this.inTank() && this.wanted.stars > 0;
    const vel = tank ? this.playerVelocity() : null;
    const sp = vel ? Math.hypot(vel.vx, vel.vz) : 0;
    const intel = vel ? this.intel() : null;
    let track: { x: number; z: number; vx: number; vz: number } | null = null;
    for (const u of this.police.values()) {
      if (intel && vel && u.mode === 'pursue' && u.role === 'cutoff' && !u.crewOut && sp > 3 && this.liveFix) {
        // The cutoff got to the junction ahead of a tank first: it parks across it (a roadblock the
        // tank is driving straight at), rather than waiting to turn in after it.
        const v = this.vehicleById(u.vehicleId);
        if (v && v.alive && speed(v) < 5) {
          const t = roleTarget('cutoff', 1, this.city, intel, this.px, this.pz, v.x, v.z);
          const rx = t.x - this.px;
          const rz = t.z - this.pz;
          const dt = Math.hypot(rx, rz);
          if (dist(v.x, v.z, t.x, t.z) < 22 && dt > 35 && (rx * vel.vx + rz * vel.vz) / (dt * sp) > 0.85) {
            this.parkAcross(v, t.x, t.z);
            u.mode = 'roadblock';
            u.role = undefined;
            continue;
          }
        }
      }
      if (vel && (u.mode === 'roadblock' || (u.mode === 'respond' && u.roadblockAt)) && !u.crewOut) {
        // Against a tank a roadblock it has gone past (or turned away from) is back on the hunt.
        const v = this.vehicleById(u.vehicleId);
        const at = u.roadblockAt ?? v;
        if (v && at) {
          const d = dist(at.x, at.z, this.px, this.pz);
          const behind = (at.x - this.px) * vel.vx + (at.z - this.pz) * vel.vz < 0 && Math.hypot(vel.vx, vel.vz) > 3;
          if ((behind && d > 40) || d > TANK_ROADBLOCK_MAX + 40) {
            u.mode = 'pursue';
            u.roadblockAt = undefined;
            u.route = null;
            continue;
          }
        }
      }
      if (!vel && this.wanted.stars > 0 && !u.crewOut && (u.mode === 'roadblock' || (u.mode === 'respond' && u.roadblockAt))) {
        // A roadblock or barricade you've got past (or that's far off the way you went) is back on the hunt.
        const v = this.vehicleById(u.vehicleId);
        const at = u.roadblockAt ?? v;
        if (v && at) {
          track ??= this.suspectTrack();
          const d = dist(at.x, at.z, track.x, track.z);
          const behind = (at.x - track.x) * track.vx + (at.z - track.z) * track.vz < 0 && Math.hypot(track.vx, track.vz) > 6;
          // (Nobody has come its way for BLOCK_HOLD s and they've no fix: it goes back to looking.)
          const stale = u.mode === 'roadblock' && !this.liveFix && this.time - (u.blockSince ?? this.time) > BLOCK_HOLD;
          if ((behind && d > BLOCK_REJOIN_BEHIND) || d > BLOCK_REJOIN_FAR || stale) {
            u.mode = this.liveFix ? 'pursue' : 'search';
            u.roadblockAt = undefined;
            u.blockKind = undefined;
            u.taskKey = null;
            u.route = null;
            continue;
          }
        }
      }
      if (!u.roadblockAt || u.mode !== 'respond') continue;
      const v = this.vehicleById(u.vehicleId);
      if (!v) continue;
      if (this.liveFix && this.wanted.stars < 3) {
        u.roadblockAt = undefined;
        u.mode = 'pursue';
        continue;
      }
      if (dist(v.x, v.z, u.roadblockAt.x, u.roadblockAt.z) < 14) {
        this.blockNote(`${u.blockKind ?? 'roadblock'}.set`);
        this.parkAcross(v, u.roadblockAt.x, u.roadblockAt.z);
        u.mode = 'roadblock';
        u.blockSince = this.time;
        u.roadblockAt = undefined;
      }
    }
  }

  /** A roadblock car at the junction (x, z) parks across the road (only swung round where you can't see it happen). */
  private parkAcross(v: VehicleState, x: number, z: number): void {
    if (this.city.lineOfSight(v.x, v.z, this.px, this.pz)) return;
    const onNS = Math.abs(v.x - x) < Math.abs(v.z - z);
    v.heading = onNS ? Math.PI / 2 : 0;
    v.vx = v.vz = 0;
  }

  /**
   * A roadblock ahead of a car chase: the nearest junction down the street you're heading along (from
   * ROADBLOCK_MIN m to ROADBLOCK_AHEAD s of your driving) that two police cars can get to and park across
   * before you do: units already out first, then the nearest station, then a patrol nearby (out of sight).
   * Planned from what they know (a live fix, or the last one carried on), never from where you really are.
   */
  private spawnRoadblock(): boolean {
    if (this.inTank()) {
      const vel = this.playerVelocity();
      return this.tankRoadblock(vel.vx, vel.vz, Math.hypot(vel.vx, vel.vz));
    }
    this.blockNote('roadblock.try');
    const track = this.suspectTrack();
    const sp = Math.hypot(track.vx, track.vz);
    if (sp < 12) {
      this.blockNote('roadblock.reject.slow');
      return false;
    }
    const fx = track.vx / sp;
    const fz = track.vz / sp;
    const ahead = this.junctionsAhead(track.x, track.z, fx, fz, Math.min(ROADBLOCK_MAX, Math.max(ROADBLOCK_MIN + 60, sp * ROADBLOCK_AHEAD)));
    let any = false;
    // Units already out first (anywhere down the street), then new cars to the nearest junction they can make.
    for (const outOnly of [true, false]) {
      for (const { i, d } of ahead) {
        if (d < ROADBLOCK_MIN) continue;
        const n = this.city.traffic.nodes[i];
        if (this.roadblockNear(n.x, n.z)) continue;
        any = true;
        // They'd have to be there and parked before you arrive (a little faster than you're going now).
        if (this.sendBlock(n.x, n.z, d / (sp * 1.1), 2, 'roadblock', track, outOnly) > 0) {
          this.blockNote(outOnly ? 'roadblock.order.out' : 'roadblock.order');
          return true;
        }
      }
    }
    this.blockNote(any ? 'roadblock.reject.tooFar' : 'roadblock.reject.noJunction');
    return false;
  }

  /**
   * A roadblock in a tank's path: a junction straight ahead along the street it's on (it can turn
   * off before, but that's the bet), the nearest one police can get to and park across first. A
   * tank is slow, so that can be a few blocks ahead. Two units already out on the hunt (not the one
   * on its tail) are sent if they can make it; failing that, two cars from the nearest station.
   */
  private tankRoadblock(vx: number, vz: number, sp: number): boolean {
    const v = this.playerVehicle;
    if (!v) return false;
    // Which way it's going (its nose, if it's barely moving).
    const fx = sp > 2 ? vx / sp : Math.sin(v.heading);
    const fz = sp > 2 ? vz / sp : Math.cos(v.heading);
    // It'll be going flat out soon if it isn't now; roads aren't straight lines (x1.3), and a car
    // needs a few seconds to get there and park across.
    const speedEst = Math.max(sp, v.spec.maxSpeed * 0.8);
    const nodes = this.city.traffic.nodes;
    const ahead: { i: number; d: number }[] = [];
    for (const i of this.nodesNear('traffic', this.px, this.pz, TANK_ROADBLOCK_MIN, TANK_ROADBLOCK_MAX)) {
      const n = nodes[i];
      const rx = n.x - this.px;
      const rz = n.z - this.pz;
      // On the line ahead: within a lane or two of it.
      if (rx * fx + rz * fz <= 0 || Math.abs(rx * fz - rz * fx) > 12 || this.roadblockNear(n.x, n.z)) continue;
      ahead.push({ i, d: Math.hypot(rx, rz) });
    }
    ahead.sort((a, b) => a.d - b.d);
    for (const { i, d } of ahead) {
      const n = nodes[i];
      const tankT = d / speedEst;
      // Units on the hunt that can beat it there (sirens ~18 m/s on city streets, a few seconds to park).
      const picks: PoliceUnit[] = [];
      for (const [id, u] of this.police) {
        if (picks.length >= 2 || u.crewOut || u.role === 'lead' || u.roadblockAt || (u.mode !== 'pursue' && u.mode !== 'search')) continue;
        const pv = this.vehicleById(id);
        if (!pv || !pv.alive || pv.driver !== 'police' || isBoat(pv) || pv.spec.kind === 'tank') continue;
        if ((dist(pv.x, pv.z, n.x, n.z) * 1.3) / 18 + 4 > tankT) continue;
        // Not one that's behind the tank on the same street: it would have to get past it.
        if ((pv.x - this.px) * fx + (pv.z - this.pz) * fz < 0 && Math.abs((pv.x - this.px) * fz - (pv.z - this.pz) * fx) < 12) continue;
        picks.push(u);
      }
      if (picks.length) {
        for (const u of picks) {
          u.mode = 'respond';
          u.roadblockAt = { x: n.x, z: n.z };
          u.searchX = n.x;
          u.searchZ = n.z;
          u.onScene = 0;
          u.holdT = 0;
          u.role = undefined;
          u.route = null;
        }
        return true;
      }
      const st = this.nearestStation(n.x, n.z);
      if (!st || (dist(st.x, st.z, n.x, n.z) * 1.3) / 18 + 8 > tankT) continue;
      for (let k = 0; k < 2; k++) this.spawnPoliceUnit(undefined, { x: n.x, z: n.z });
      return true;
    }
    return false;
  }

  /** A roadblock (set up, or on its way) within 20 m of (x, z)? */
  private roadblockNear(x: number, z: number): boolean {
    for (const u of this.police.values()) {
      if (u.roadblockAt && dist(u.roadblockAt.x, u.roadblockAt.z, x, z) < 20) return true;
      if (u.mode !== 'roadblock') continue;
      const v = this.vehicleById(u.vehicleId);
      if (v && dist(v.x, v.z, x, z) < 20) return true;
    }
    return false;
  }

  private stepEffects(dt: number): void {
    this.effectsShake = Math.max(0, this.effectsShake - dt * 3);
    for (const t of this.tracers) t.ttl -= dt;
    this.tracers = this.tracers.filter((t) => t.ttl > 0);
    for (const e of this.explosions) e.t += dt;
    this.explosions = this.explosions.filter((e) => e.t < 1.6);
    for (const s of this.sparks) s.t -= dt;
    this.sparks = this.sparks.filter((s) => s.t > 0);
  }

  private checkDeath(dt: number): void {
    if (this.death) return;
    if (this.player.health <= 0) {
      this.pushNews(deathHeadline(this.wanted.stars, this.time - this.policeHurtAt < 1.5), true);
      this.death = { kind: 'flatlined', timer: 4 };
      this.bus.emit('playerWasted', {});
      this.bailOut();
      return;
    }
    // Arrest: cops in contact with an on-foot player, or a car pinned with cops beside it.
    const pv = this.playerVehicle;
    if (pv && this.wanted.stars > 0 && speed(pv) < 1.5 && !this.metro) {
      const near = this.peds.some((p) => p.role === 'cop' && p.alive && dist(p.x, p.z, pv.x, pv.z) < 3.4 && Math.abs(p.y - pv.y) < 2);
      if (near) this.arrestTimer += dt;
    }
    if (this.arrestTimer > 0 && this.arrestTimer === this.lastArrest) this.arrestTimer = Math.max(0, this.arrestTimer - dt * 2);
    this.lastArrest = this.arrestTimer;
    // Giving yourself up at 1-2 stars: they cuff you quickly, and it goes easier on you.
    const giveUp = this.handsUp && this.wanted.stars <= 2;
    if (this.arrestTimer > (giveUp ? SURRENDER_CUFF_TIME : 1.6)) {
      this.surrendered = giveUp;
      this.death = { kind: 'cuffed', timer: 4 };
      let cuffer: PedState | null = null;
      let cd = 6;
      for (const p of this.peds) {
        if (p.role !== 'cop' || !p.alive) continue;
        const d = dist(p.x, p.z, this.px, this.pz);
        if (d < cd) {
          cd = d;
          cuffer = p;
        }
      }
      if (cuffer) this.sayKey('copCuff', cuffer, ["You're under arrest.", 'Hands behind your back.'], { prio: PRIO.convo, t: 3 });
      this.pushNews(arrestHeadline(this.wanted.stars), true);
      this.bus.emit('playerBusted', {});
      this.bailOut();
    }
  }

  private lastArrest = 0;

  private bailOut(): void {
    const v = this.playerVehicle;
    if (v) v.driver = 'none';
    this.mode = initialModeState();
    this.robbing = null;
  }

  private respawn(): void {
    const kind = this.death?.kind ?? 'flatlined';
    if (kind === 'flatlined') this.record.deaths++;
    else {
      this.record.arrests++;
      if (this.contraband) addCrime(this.record, 'trafficking', true);
    }
    if (this.activeJob) {
      this.activeJob = null;
      this.contraband = false;
    }
    // Killed: you wake up in the hospital nearest where you fell; arrested: the station nearest the arrest.
    const loc = (kind === 'flatlined' ? this.nearestHospital(this.px, this.pz) : this.nearestStation(this.px, this.pz)) ?? this.locations[0];
    this.description = null;
    this.investigation = null;
    this.riding = null;
    let fee = Math.max(kind === 'flatlined' ? 100 : 250, Math.round(this.cash * (kind === 'flatlined' ? 0.1 : 0.15)));
    if (kind === 'cuffed' && this.surrendered) fee = Math.round(fee / 2);
    const lost = loseHot(this.hotCash);
    if (lost > 0) this.notify(`The $${lost.toLocaleString()} from the job is gone${kind === 'flatlined' ? '' : ': seized as evidence'}`);
    this.surrendered = false;
    this.player = {
      ...createPlayer(loc.x, loc.z, loc.facing),
      // Arrested: the guns you had on you (keys and backpack) are confiscated; everything else you carry,
      // your locker and your home stash are untouched. Killed: you keep it all.
      slots: [...this.player.slots],
      locker: this.player.locker,
      lockerItems: this.player.lockerItems,
      home: this.player.home,
      keyItems: [...this.player.keyItems],
      pack: this.player.pack,
      hunger: Math.max(40, this.player.hunger),
      energy: Math.max(40, this.player.energy),
    };
    this.player.health = PLAYER_MAX_HEALTH;
    if (kind === 'cuffed') {
      confiscateGuns(this.player);
      // Grenades, bombs and the rest go with the guns (throwRun.ts confiscate).
      this.throws.confiscate();
    }
    this.ensureSidearm();
    this.addCash(-fee, kind === 'flatlined' ? 'Hospital bill' : 'Bail');
    this.wanted.clear();
    this.detection.clear();
    this.liveFix = false;
    this.arrestTimer = 0;
    this.death = null;
    for (const u of this.police.values()) if (u.mode !== 'patrol') u.mode = 'leave';
    this.peds = this.peds.filter((p) => p.role !== 'cop');
    this.bus.emit('wantedChanged', { stars: 0, previous: 0 });
    // The hospital / station street filled behind the black (stepPopulation, once the old area's gone).
    this.fillPending = true;
  }

  /** Short descriptive state for the HUD's detection panel. */
  detectionSummary(): { noticing: number; calling: number; cctv: number; nextCall: number } {
    let next = Infinity;
    for (const w of this.detection.witnesses.values()) if (w.state === 'calling') next = Math.min(next, w.callTimer);
    for (const c of this.detection.cctv) next = Math.min(next, c.timer);
    return { noticing: this.detection.noticing, calling: this.detection.callers, cctv: this.detection.pendingCctv, nextCall: next };
  }

  searchRadius(): number {
    return searchAreaRadius(this.wanted.stars, this.searchState.lostFor, lostSpeed(this.searchState));
  }

  /** Helicopters hunting you right now (the police one unless it's stood down, the army's in the air). */
  helisOnPlayer(): number {
    let n = this.heli?.alive && !this.heli.standDown ? 1 : 0;
    for (const h of this.milHelis) if (h.alive && !h.parked) n++;
    return n;
  }

  /** Are any officers (in cars, on foot or in the air) actually in the search area? */
  /**
   * Still in the building they saw you go into while officers on foot are in it going room to room: the
   * escape clock runs at the holed-up rate, so a back room or the toilet is no place to wait it out (the
   * rooms behind the shop floor used to be one room they took in from the door).
   */
  private sweptBuilding(bi: number): boolean {
    const s = this.searchState;
    if (bi < 0 || this.wanted.stars <= 0 || !s || s.building !== bi) return false;
    for (const p of this.peds) if (p.role === 'cop' && p.alive && this.city.buildingAt(p.x, p.z) === bi) return true;
    return false;
  }

  policeSearchingArea(): boolean {
    if (this.wanted.stars === 0) return false;
    if (this.heli?.alive && !this.heli.standDown) return true;
    for (const h of this.milHelis) if (h.alive && !h.parked) return true;
    if (this.wanted.stars >= CITYWIDE_STARS) return [...this.police.values()].some((u) => u.mode !== 'leave');
    const c = this.searchCentre();
    const r = this.searchRadius() + 40;
    for (const u of this.police.values()) {
      if (u.mode === 'leave') continue;
      const v = this.vehicleById(u.vehicleId);
      if (v && dist(v.x, v.z, c.x, c.z) < r) return true;
    }
    for (const p of this.peds) if (p.role === 'cop' && p.alive && dist(p.x, p.z, c.x, c.z) < r) return true;
    return false;
  }
  // ------------------------------------------------------------ throwables hooks (throwRun.ts)

  /** Does any officer / police car / helicopter see you right now? */
  policeSeesNow(): boolean {
    return !this.death && this.computePoliceSight();
  }

  /**
   * Tyres burst on a spike strip you laid: as a round in a tyre (hitTyre), a police car's is assaulting
   * police (if anyone sees you at the time, like any crime).
   */
  spikeTyres(v: VehicleState, bits: number): void {
    v.flats |= bits;
    this.lastPlayerHit.set(v.id, this.time);
    this.sparks.push({ x: v.x, y: v.y + 0.35, z: v.z, t: 0.2, big: false });
    this.bus.emit('vehicleHit', { vehicleId: v.id, amount: 0, part: 'tyre', health: v.health, maxHealth: v.spec.maxHealth, x: v.x, y: v.y + 0.35, z: v.z });
    if (v.driver === 'npc') {
      const b = this.traffic.get(v.id);
      if (b) b.panic = 8;
    }
    this.shotAtPolice(v);
  }

  /** Your firebomb sets a car alight: it burns down its fuse and goes up (your fire; a police car: assault). */
  igniteVehicle(v: VehicleState): void {
    if (!v.alive || v.burning > 0) return;
    v.health = Math.min(v.health, v.spec.maxHealth * 0.15);
    this.lastPlayerHit.set(v.id, this.time);
    this.fireBy.set(v.id, true);
    this.shotAtPolice(v);
  }
}

export const CRIME_LABEL: Record<Crime, string> = {
  gunfire: 'shots fired',
  assault: 'assault',
  carjack: 'carjacking',
  pedHit: 'hit and run',
  pedKilled: 'murder',
  vehicleDestroyed: 'arson',
  recklessCollision: 'reckless driving',
  assaultPolice: 'assaulting an officer',
  policeKilled: 'killing a cop',
  policeVehicleDestroyed: 'destroying police property',
  policeRammed: 'ramming police',
  storeRobbery: 'armed robbery',
  bankRobbery: 'bank robbery',
  heist: 'heist',
  mugging: 'mugging',
  theft: 'theft',
  safeCracking: 'safe cracking',
  brandishing: 'a person with a gun',
  vehicularManslaughter: 'vehicular manslaughter',
  evadingPolice: 'evading police',
  trafficViolation: 'a traffic violation',
  stolenVehicle: 'a stolen vehicle',
  carTheft: 'car theft',
  disorderly: 'disorderly conduct',
  trafficking: 'drug trafficking',
  trespass: 'trespassing',
  burglary: 'burglary',
  vandalism: 'vandalism',
  explosives: 'an explosion',
  obstruction: 'obstructing police',
};


