import { describe, expect, it } from 'vitest';
import { clampMapZoom, iconFor, MapPlace, nearbyPlaces, RIM_RANGE } from '../src/systems/mapIcons';
import { Simulation } from '../src/game/simulation';
import { metroStations } from '../src/world/metro';

describe('minimap places', () => {
  const places: MapPlace[] = [
    { kind: 'store', x: 50, z: 0 },
    { kind: 'store', x: 150, z: 0 },
    { kind: 'store', x: 0, z: 200 },
    { kind: 'bank', x: 180, z: 0 },
    { kind: 'bank', x: 210, z: 0 },
    { kind: 'gunstore', x: 0, z: 900 },
  ];

  it('shows places inside the circle where they are, and hides far ones', () => {
    const shown = nearbyPlaces(places, 0, 0, 120);
    expect(shown.filter((p) => !p.onRim).map((p) => p.x)).toEqual([50]);
    expect(shown.some((p) => p.kind === 'gunstore')).toBe(false);
  });

  it('only the nearest of each kind sits on the rim, and not when one is already in view', () => {
    const shown = nearbyPlaces(places, 0, 0, 120);
    const rim = shown.filter((p) => p.onRim);
    expect(rim.map((p) => p.kind)).toEqual(['bank']);
    expect(rim[0].x).toBe(180);
  });

  it('draws the nearest last so it ends up on top', () => {
    const shown = nearbyPlaces(places, 0, 0, 500, 1000);
    for (let i = 1; i < shown.length; i++) expect(shown[i].dist).toBeLessThanOrEqual(shown[i - 1].dist);
  });

  it('in the real city the minimap never shows more than a handful of places', () => {
    const sim = new Simulation(5);
    const all: MapPlace[] = [
      ...sim.locations.map((l) => ({ kind: iconFor(l.kind), x: l.x, z: l.z })),
      ...metroStations(sim.city).map((s) => ({ kind: 'metro' as const, x: s.x, z: s.z })),
    ];
    const b = sim.city.bounds;
    let most = 0;
    for (let x = b.minX; x < b.maxX; x += 60) for (let z = b.minZ; z < b.maxZ; z += 60) most = Math.max(most, nearbyPlaces(all, x, z, 120).length);
    expect(most).toBeLessThanOrEqual(12);
    expect(all.length).toBeGreaterThan(most);
    expect(RIM_RANGE).toBeGreaterThan(120);
  });

  it('full map zoom stays between the whole city and a close-up', () => {
    expect(clampMapZoom(0.01, 0.5)).toBe(0.5);
    expect(clampMapZoom(100, 0.5)).toBe(4);
    expect(clampMapZoom(1, 0.5)).toBe(1);
  });
});

describe('Fort Bayview on the map', () => {
  it('is a place with its own symbol, in the yard', async () => {
    const { Simulation } = await import('../src/game/simulation');
    const { mapPlaces } = await import('../src/systems/minimap');
    const sim = new Simulation(1);
    const fort = sim.city.base!;
    const p = mapPlaces(sim).filter((q) => q.kind === 'military');
    expect(p).toHaveLength(1);
    expect(p[0].x).toBeGreaterThan(fort.yard.minX);
    expect(p[0].x).toBeLessThan(fort.yard.maxX);
    expect(p[0].z).toBeGreaterThan(fort.yard.minZ);
    expect(p[0].z).toBeLessThan(fort.yard.maxZ);
  });
});

describe('map colours come from the design tokens', () => {
  it('no colour literals in the map code (tokens.ts MAP / MAP_ICON / COLOR)', async () => {
    const fs = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync(p: URL, e: string): string };
    for (const f of ['minimap.ts', 'mapDraw.ts', 'fullmap.ts', 'mapIcons.ts']) {
      const text = fs.readFileSync(new URL(`../src/systems/${f}`, import.meta.url), 'utf8');
      const code = text.split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n');
      expect(code.match(/['"`]#[0-9a-fA-F]{3,8}['"`]|rgba?\(|hsla?\(|system-ui/g) ?? [], f).toEqual([]);
    }
  });
});
