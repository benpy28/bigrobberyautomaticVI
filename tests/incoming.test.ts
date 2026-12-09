import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { createPlayer, damagePlayer, stepPlayerOnFoot, WALK_SPEED } from '../src/player/player';
import { NPC_GUNS, npcRoundDamage, PLAYER_PART, playerPartAt } from '../src/player/incoming';

const DT = 1 / 60;

function empty(seed = 12): Simulation {
  const sim = new Simulation(seed);
  sim.peds = [];
  sim.vehicles = [];
  sim.police.clear();
  sim.traffic.clear();
  return sim;
}

describe('armour', () => {
  it('stops most of a round, some of a blast, nothing of a fall, crash or fire', () => {
    const cases: [Parameters<typeof damagePlayer>[2], number][] = [['round', 70], ['blast', 40], ['other', 0]];
    for (const [kind, soaked] of cases) {
      const p = createPlayer(0, 0);
      p.armor = 100;
      damagePlayer(p, 50, kind);
      expect(100 - p.health).toBeCloseTo(50 - soaked * 0.5, 5);
    }
    // Not the head.
    const p = createPlayer(0, 0);
    p.armor = 100;
    damagePlayer(p, 50, 'round', true);
    expect(p.health).toBe(50);
  });

  it('the sim routes causes to armour: shots soak, run-overs and falls do not', () => {
    const sim = empty();
    sim.player.armor = 100;
    sim.hurtPlayer(40, { cause: 'shot' });
    expect(sim.player.health).toBeCloseTo(88, 5);
    sim.player.health = 100;
    sim.hurtPlayer(40, { cause: 'car' });
    expect(sim.player.health).toBe(60);
  });

  it('you do not survive your own car blowing up with you in it, armour or not, and you are out of it', () => {
    const sim = empty();
    const road = sim.city.roadsX[20];
    const z = sim.city.roadsZ[11].c + 25;
    const car = sim.spawnVehicle('sedan', road.c, z, 0);
    car.y = sim.city.groundHeight(car.x, car.z);
    car.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: car.id, timer: 0, jacking: false };
    sim.player.armor = 100;
    car.health = 1;
    sim.explode(car.x + 3, car.y + 0.5, car.z, 7, 120, false);
    expect(car.alive).toBe(false);
    expect(sim.player.health).toBe(0);
    expect(sim.mode.mode).toBe('onFoot');
    expect(sim.playerVehicle).toBeNull();
  });
});

describe('NPC guns and where they hit you', () => {
  it('guns differ: a shotgun is brutal close and weak far, a rifle carries', () => {
    expect(npcRoundDamage('shotgun', 3, 0.5)).toBeGreaterThan(npcRoundDamage('pistol', 3, 0.5));
    expect(npcRoundDamage('shotgun', 30, 0.5)).toBeLessThan(npcRoundDamage('pistol', 30, 0.5));
    expect(npcRoundDamage('rifle', 50, 0.5)).toBeGreaterThan(npcRoundDamage('pistol', 50, 0.5));
    expect(npcRoundDamage('pistol', 10, 0)).toBe(NPC_GUNS.pistol.min);
  });

  it('a head shot hurts more than a torso shot, a limb less', () => {
    expect(playerPartAt(1.7, 0.05)).toBe('head');
    expect(playerPartAt(1.2, 0.05)).toBe('torso');
    expect(playerPartAt(1.2, 0.35)).toBe('arm');
    expect(playerPartAt(0.5, 0.1)).toBe('leg');
    expect(PLAYER_PART.head).toBeGreaterThan(PLAYER_PART.torso);
    expect(PLAYER_PART.leg).toBeLessThan(PLAYER_PART.torso);
  });

  it('a leg wound makes you limp (slower) and wears off; an arm wound shakes your aim', () => {
    const sim = empty();
    const hit = sim as unknown as { roundHitsPlayer(a: number, part: string, x: number, z: number): void };
    let parts: (string | undefined)[] = [];
    sim.bus.on('playerHurt', (e) => parts.push(e.part));
    hit.roundHitsPlayer(10, 'leg', sim.player.x + 10, sim.player.z);
    expect(parts).toEqual(['leg']);
    expect(sim.player.limp ?? 0).toBeGreaterThan(0.1);
    const p = createPlayer(0, 0);
    p.limp = sim.player.limp;
    for (let i = 0; i < 60; i++) stepPlayerOnFoot(p, { ...emptyInput(), moveZ: 1 }, DT, null);
    expect(Math.hypot(p.vx, p.vz)).toBeLessThan(WALK_SPEED * 0.9);
    hit.roundHitsPlayer(10, 'arm', sim.player.x + 10, sim.player.z);
    expect(sim.player.armHurt ?? 0).toBeGreaterThan(0.2);
    const l0 = sim.player.limp!;
    for (let i = 0; i < 600; i++) sim.step(emptyInput(), DT);
    expect(sim.player.limp!).toBeLessThan(l0);
    parts = [];
  });

  it('officers carry different guns: SWAT rifles hurt more than patrol pistols on average', () => {
    const avg = (gun: string) => {
      const sim = empty();
      const road = sim.city.roadsX[20];
      const z = sim.city.roadsZ[11].c + 25;
      sim.player.x = road.c;
      sim.player.z = z;
      sim.player.y = sim.city.groundHeight(road.c, z);
      let total = 0;
      const shoot = sim as unknown as { policeShot(x: number, y: number, z: number, c: number, g: string): void };
      for (let i = 0; i < 40; i++) {
        sim.player.health = 100;
        shoot.policeShot(road.c, sim.player.y + 1.4, z + 40, 1, gun);
        total += 100 - sim.player.health;
      }
      return total / 40;
    };
    expect(avg('rifle')).toBeGreaterThan(avg('pistol'));
  });
});

describe('falls', () => {
  it('a hard landing while knocked flat still hurts, through hurtPlayer (event)', () => {
    const sim = empty();
    const road = sim.city.roadsX[20];
    const z = sim.city.roadsZ[11].c + 25;
    sim.player.x = road.c;
    sim.player.z = z;
    sim.player.y = sim.city.groundHeight(road.c, z) + 14;
    sim.player.onGround = false;
    sim.player.vy = 0;
    sim.player.down = 5;
    const causes: string[] = [];
    sim.bus.on('playerHurt', (e) => causes.push(e.cause));
    for (let i = 0; i < 120; i++) sim.step(emptyInput(), DT);
    expect(sim.player.health).toBeLessThan(100);
    expect(causes).toContain('fall');
  });
});
