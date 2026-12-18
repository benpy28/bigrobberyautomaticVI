/**
 * How busy the streets are where you are (pure: no Three.js, no DOM; tests/streetLife.test.ts).
 *
 * The ambient crowd and traffic are topped up around the player to a target count. The target is the
 * base budget x the hour and weather (`crowdFactor`, weather.ts) x the district's own life: the
 * Financial District, the Wharf and Lantern Row are full of people on foot; Palm Crest's villa streets
 * and the Dogpatch warehouses are quiet; avenues everywhere carry traffic.
 */
import type { DistrictId } from './city';

/** People on foot around the player at a normal daytime hour, before the district's factor. */
export const PED_BASE = 96;
/**
 * Moving traffic around the player at a normal daytime hour, before the district's factor. (Kept near
 * the old 30: the traffic AI's rarer tangles, a bus and a car across each other in a junction, become
 * jams that block a junction for minutes when the streets round you carry much more; tests/gridlock.)
 */
export const TRAFFIC_BASE = 32;

/** Per district: people on foot and traffic, relative to the base. */
export const DISTRICT_LIFE: Record<DistrictId, { peds: number; traffic: number }> = {
  downtown: { peds: 1.25, traffic: 1.0 },
  strip: { peds: 1.3, traffic: 0.95 },
  lantern: { peds: 1.25, traffic: 0.9 },
  canals: { peds: 1.15, traffic: 0.8 },
  coral: { peds: 1.1, traffic: 0.95 },
  westgate: { peds: 1.05, traffic: 0.95 },
  heights: { peds: 0.85, traffic: 0.85 },
  harbor: { peds: 0.6, traffic: 0.9 },
  palmcrest: { peds: 0.5, traffic: 0.7 },
};

/** The target number of ambient people on foot / traffic cars around a player in `district`. */
export function lifeTarget(kind: 'peds' | 'traffic', district: DistrictId, crowd: number): number {
  const base = kind === 'peds' ? PED_BASE : TRAFFIC_BASE;
  return Math.round(base * crowd * DISTRICT_LIFE[district][kind]);
}

/** A player move longer than this in one step is a jump (a teleport, the metro, a respawn): the area is refilled. */
export const JUMP_DIST = 60;
/** After a jump, the crowd and the kerbs are topped up every step (not every 0.4 s) for this long (s). */
export const CATCH_UP_TIME = 3;
