/**
 * The local news feed. Pure: no DOM.
 *
 * Headlines only report what the police (and so the press) actually know:
 * reported crimes, bodies that were found, chases, arrests. Quiet stretches
 * are filled with ordinary city stories. All text is original.
 */
import type { Rng } from '../core/rng';
import type { Crime } from './wanted';

export interface Headline {
  /** In-game hour it ran (0..24). */
  hour: number;
  text: string;
  /** About the player (shown highlighted). */
  you: boolean;
}

export const NEWS_LIMIT = 30;

const CRIME_STORY: Partial<Record<Crime, string[]>> = {
  storeRobbery: ['Armed robbery at {place}: clerk shaken, suspect fled', 'Corner store held up in {district}', '{place} robbed at gunpoint, police appeal for witnesses'],
  heist: ['Safe emptied in {district}: police say the job was planned', 'Thieves crack a safe in {district} and vanish', 'Professional heist in {district}: "they knew exactly where to go"'],
  bankRobbery: ['BREAKING: Armed robbery at Coastal Reserve Bank', 'Bank heist in the Financial District: vault emptied', 'Silent alarm, empty vault: bank robbery shocks downtown'],
  pedKilled: ['Fatal shooting in {district}', 'Homicide investigation opens in {district}', 'Witnesses describe gunman after deadly attack in {district}'],
  policeKilled: ['Officer killed in the line of duty in {district}', 'City mourns officer slain in {district}', 'Manhunt after police officer shot dead'],
  gunfire: ['Shots fired in {district}, residents told to stay inside', 'Gunfire reported near {district} shops'],
  carjack: ['Driver dragged from car in {district} carjacking', 'Carjacking caught on phone video in {district}'],
  carTheft: ['Car break-ins on the rise in {district}', 'Parked car stolen in {district}'],
  mugging: ['Pedestrian robbed at gunpoint in {district}', 'Street robbery in {district}: "he just pointed it at me"'],
  vehicularManslaughter: ['Hit-and-run kills pedestrian in {district}', 'Driver flees after deadly crash in {district}'],
  pedHit: ['Pedestrian struck by speeding car in {district}'],
  assault: ['Assault reported in {district}'],
  assaultPolice: ['Officer attacked during arrest in {district}'],
  safeCracking: ['Office safe cracked in {district} break-in'],
  burglary: ['Home burgled in {district}: safe emptied', 'Residents on edge after {district} break-in'],
  trespass: ['Intruder reported in {district} apartment'],
  theft: ['Register emptied in {district} store'],
  policeVehicleDestroyed: ['Police cruiser destroyed in {district}'],
  trafficking: ['Drug courier arrested in police stop'],
  evadingPolice: ['Driver flees traffic stop in {district}'],
};

const AMBIENT = [
  'Cable car line closed for an hour after a very determined sea lion',
  'Sourdough bakery on the Wharf celebrates its 150th starter birthday',
  'Rents up again in Nob Heights; residents "not surprised"',
  'New mural unveiled in Mission Flats',
  'Pier 7 sea lion population hits record high',
  'Lantern Row night market returns this weekend',
  'City council debates more public restrooms, again',
  'Dogpatch brewery opens in a former shipyard',
  'Tech firm announces layoffs, free snacks to continue',
  'Fog to roll in early this week, forecasters "pretty sure"',
  'Local busker plays the same four songs for the 10,000th time',
  'Scooter crashes up 30%, nurses beg riders to wear helmets',
  'Container ship arrives at the docks, cranes working through the night',
  'Bayview Medical expands its emergency department',
  'Police chief promises faster response times from all three stations',
  'Food truck fight on the Wharf ends in a free taco giveaway',
  'Residents complain about car alarms in the side streets',
  'Startup promises to "disrupt" parking; parking remains difficult',
  'Retired fisherman wins the scratcher jackpot at a corner store',
  'Armored van company hires extra guards after recent incidents',
];

const WEATHER_STORY = {
  fog: ['Thick fog over the city: drive slowly, visibility poor', 'Fog advisory in effect: you might not be seen'],
  rain: ['Heavy rain: roads slick, expect longer braking', 'Storm rolls in off the bay, drivers urged to slow down'],
  clear: ['Skies clear over the bay', 'Sun breaks through after the weather'],
};

export function crimeHeadline(crime: Crime, district: string, place: string, rng: Rng): string | null {
  const pool = CRIME_STORY[crime];
  if (!pool) return null;
  return rng.pick(pool).replace('{district}', district).replace('{place}', place);
}

export function bodyFoundHeadline(district: string, rng: Rng): string {
  return rng.pick([`Body found in ${district}; police search the area`, `Grim discovery in ${district}: police appeal for witnesses`, `Death in ${district} treated as suspicious`]);
}

export function chaseHeadline(stars: number, district: string): string {
  if (stars >= 6) return `MANHUNT: every unit in the city closing in on suspect near ${district}`;
  if (stars >= 5) return `National Guard deployed as police pursuit tears through ${district}`;
  if (stars >= 4) return `SWAT teams called in, helicopter over ${district}`;
  return `Police pursuit under way in ${district}`;
}

export function escapeHeadline(district: string): string {
  return `Police call off search in ${district}; suspect still at large`;
}

export function arrestHeadline(stars: number): string {
  return stars >= 4 ? 'Suspect in custody after dramatic city-wide pursuit' : 'Suspect arrested and taken to the station';
}

/** You died: "killed by police" only when it was police fire (or a police tank's shell) that did it. */
export function deathHeadline(stars: number, byPolice = false): string {
  if (byPolice) return 'Suspect killed in confrontation with police';
  return stars > 0 ? 'Wanted suspect rushed to Bayview Medical, dead on arrival' : 'Person rushed to Bayview Medical';
}

export function weatherHeadline(kind: 'clear' | 'fog' | 'rain', rng: Rng): string {
  return rng.pick(WEATHER_STORY[kind]);
}

export function ambientHeadline(rng: Rng): string {
  return rng.pick(AMBIENT);
}
