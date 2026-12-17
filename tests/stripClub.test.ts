import { beforeAll, describe, expect, it } from 'vitest';
import { City } from '../src/world/city';
import { CLUB_NAME, pickStripClub } from '../src/world/stripClub';
import { pickDens } from '../src/systems/contracts';
import { pickChopShops } from '../src/systems/chopShop';
import { pickHeists } from '../src/systems/heists';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { BANK } from '../src/systems/lines/roles';
import { dist } from '../src/core/math';

// The Strip's club (world/stripClub.ts): a real, furnished club lounge with a bouncer on the door and
// nobody, ever, inside. No machines, no till, no customers, no staff.

const DT = 1 / 60;
const step = (sim: Simulation, f: Partial<InputFrame> = {}) => sim.step({ ...emptyInput(), ...f }, DT);

describe('the strip club (world)', () => {
  let city: City;
  beforeAll(() => {
    city = new City(1);
  });

  it('is a club on the Strip, open to the street, and no shop, den, chop shop or heist target', () => {
    const c = city.club!;
    expect(c).not.toBeNull();
    expect(c.name).toBe(CLUB_NAME);
    const b = city.buildings[c.building];
    expect(b.interior).toBe('club');
    expect(b.district).toBe('strip');
    expect(b.landmark).toBeUndefined();
    expect(city.locations.some((l) => l.building === b)).toBe(false);
    const dens = pickDens(city).map((d) => d.building);
    const chops = pickChopShops(city, new Set(dens)).map((s) => s.building);
    const heists = pickHeists(city, new Set([...dens, ...chops])).map((h) => h.building);
    expect([...dens, ...chops, ...heists]).not.toContain(c.building);
    expect(city.isOnRoad(c.doorX + Math.sin(c.facing) * 8, c.doorZ + Math.cos(c.facing) * 8)).toBe(true);
    // The bouncer stands on the pavement outside, beside the door, not in it.
    expect(city.buildingAt(c.bouncerX, c.bouncerZ)).toBe(-1);
    const dd = dist(c.bouncerX, c.bouncerZ, c.doorX, c.doorZ);
    expect(dd).toBeGreaterThan(1.2);
    expect(dd).toBeLessThan(3.5);
  });

  it('is picked deterministically (the same city, the same pick inputs, the same club)', () => {
    const again = new City(1);
    expect(again.club).toEqual(city.club);
    const c = city.club!;
    const inp = { seed: 1, buildings: city.buildings, located: new Set(city.locations.map((l) => l.building)), avoid: new Set<number>(), onOpenStreet: () => true };
    expect(pickStripClub(inp)).toEqual(pickStripClub(inp));
    // Another seed builds its own club (still a Strip club).
    const other = new City(7);
    expect(other.club).not.toBeNull();
    expect(other.buildings[other.club!.building].interior).toBe('club');
    expect(c.building).toBeGreaterThanOrEqual(0);
  });

  it('is furnished as a lounge (stage, bar shelves, booths...) but has no machines and no till', () => {
    const i = city.club!.building;
    const looks = city.dressing(i).pieces.map((p) => p.look);
    expect(looks).toContain('stage');
    expect(looks).toContain('bottles');
    expect(looks.length).toBeGreaterThanOrEqual(15);
    expect(city.solids.filter((s) => s.building === i && s.kind === 'furniture').length).toBeGreaterThan(10);
    expect(city.machines.filter((m) => m.building === i)).toEqual([]);
    expect(city.loot.filter((l) => l.building === i)).toEqual([]);
    // Every other club keeps its jukebox and arcade cabinet.
    const other = city.buildings.findIndex((b, k) => k !== i && b.interior === 'club' && b.frame.width > 6.4 && b.landmark === undefined);
    expect(city.machines.some((m) => m.building === other)).toBe(true);
  });
});

describe('the strip club (in the game)', () => {
  it('the bouncer stays put and answers T straight; nobody is ever put inside', () => {
    const sim = new Simulation(1);
    sim.peds = [];
    const c = sim.city.club!;
    // Come within range looking away: he takes his post.
    sim.player.x = c.bouncerX + 30;
    sim.player.z = c.bouncerZ;
    for (let i = 0; i < 20 && !sim.club.bouncer; i++) step(sim, { cameraYaw: Math.PI / 2 });
    const p = sim.club.bouncer!;
    expect(p).not.toBeNull();
    expect(p.fixed).not.toBeNull();
    // Stand right in front of him and talk.
    sim.player.x = p.x + Math.sin(c.facing) * 1.4;
    sim.player.z = p.z + Math.cos(c.facing) * 1.4;
    sim.player.y = p.y;
    sim.player.heading = Math.atan2(p.x - sim.player.x, p.z - sim.player.z);
    step(sim);
    step(sim, { talk: true });
    expect(sim.speech?.name).toMatch(/Bouncer/);
    const lines = BANK.bouncerTalk.flatMap((s) => s.lines);
    expect(lines).toContain(sim.speech!.text);
    // A minute by the door: he never leaves his spot, and nobody turns up inside.
    const b = sim.city.buildings[c.building];
    for (let i = 0; i < 60 * 60; i++) {
      step(sim);
      if (i % 600 === 0) {
        expect(dist(p.x, p.z, c.bouncerX, c.bouncerZ)).toBeLessThan(0.6);
        for (const q of sim.peds) {
          if (q === p) continue;
          const inside = q.x > b.box.minX && q.x < b.box.maxX && q.z > b.box.minZ && q.z < b.box.maxZ;
          expect(inside && q.post !== undefined).toBe(false);
        }
      }
    }
    expect(sim.club.bouncer).toBe(p);
    expect(dist(p.x, p.z, c.bouncerX, c.bouncerZ)).toBeLessThan(0.6);
    // Customers still fill the other clubs nearby (the pass is skipped for this one building only).
    expect(sim.club.emptyBuilding).toBe(c.building);
  }, 60000);
});
