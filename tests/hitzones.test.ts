import { describe, expect, it } from 'vitest';
import { bodyPart, PART_DAMAGE, runOverDamage } from '../src/game/simulation';
import { createPlayer, selectWeapon, updateWeapon, WEAPONS, weaponIndex, ensureCarried } from '../src/player/player';
import { emptyInput } from '../src/core/input';

const pistol = WEAPONS.find((w) => w.id === 'pistol')!;

describe('hit zones', () => {
  it('a pistol head shot drops a civilian (60) or a patrol officer (90) in one', () => {
    expect(pistol.damage * PART_DAMAGE.head).toBeGreaterThanOrEqual(90);
  });
  it('centre-mass is torso, not arm', () => {
    for (const side of [0, 0.1, 0.2, 0.25]) expect(bodyPart(1.2, side)).toBe('torso');
  });
  it('the head is at head height, narrow; wide of it misses', () => {
    expect(bodyPart(1.65, 0.05)).toBe('head');
    expect(bodyPart(1.65, 0.3)).toBeNull();
    expect(bodyPart(2.05, 0)).toBeNull();
    // A tall person's head (drawn up to ~1.95 m) still counts.
    expect(bodyPart(1.9, 0.1)).toBe('head');
  });
  it('arms are off to the side, legs low; far off is a miss', () => {
    expect(bodyPart(1.2, 0.33)).toBe('arm');
    expect(bodyPart(0.5, 0.1)).toBe('leg');
    expect(bodyPart(1.2, 0.5)).toBeNull();
  });
  it('a cowering person can be hit in the head at crouch height', () => {
    expect(bodyPart(0.95, 0.05, true)).toBe('head');
    // High / Low draw the cowering head up at ~1.33-1.63 m (people.ts): that counts too.
    expect(bodyPart(1.5, 0, true)).toBe('head');
    expect(bodyPart(1.75, 0, true)).toBeNull();
  });
});

describe('shooting feels fair', () => {
  const setup = () => {
    const p = createPlayer(0, 0);
    ensureCarried(p, weaponIndex('pistol'));
    p.weapon = weaponIndex('pistol');
    return p;
  };
  it('a click while the pistol is cycling is kept and fires when ready', () => {
    const p = setup();
    const inp = { ...emptyInput(), firePressed: true };
    expect(updateWeapon(p, inp, () => 0.5).length).toBe(1);
    // Clicked again too soon: nothing yet, but it isn't lost.
    expect(updateWeapon(p, inp, () => 0.5).length).toBe(0);
    p.fireCooldown = 0;
    expect(updateWeapon(p, { ...emptyInput() }, () => 0.5).length).toBe(1);
  });
  it('a click queued for one gun is dropped when you switch weapons', () => {
    const p = setup();
    ensureCarried(p, weaponIndex('fists'));
    const inp = { ...emptyInput(), firePressed: true };
    expect(updateWeapon(p, inp, () => 0.5).length).toBe(1);
    expect(updateWeapon(p, inp, () => 0.5).length).toBe(0); // queued
    expect(selectWeapon(p, weaponIndex('fists'))).toBe(true);
    p.fireCooldown = 0;
    expect(updateWeapon(p, { ...emptyInput() }, () => 0.5).length).toBe(0);
  });
  it('an aimed, unhurried pistol shot goes where the crosshair is', () => {
    const p = setup();
    const aimed = updateWeapon(p, { ...emptyInput(), firePressed: true, aim: true, cameraYaw: 0 }, () => 1)[0];
    const hip = (() => {
      const q = setup();
      return updateWeapon(q, { ...emptyInput(), firePressed: true, aim: false, cameraYaw: 0 }, () => 1)[0];
    })();
    // At 25 m the aimed shot strays under the head's half-width; the hip shot can miss it.
    expect(Math.abs(Math.atan2(aimed.dx, aimed.dz)) * 25).toBeLessThan(0.1);
    expect(Math.abs(Math.atan2(hip.dx, hip.dz)) * 25).toBeGreaterThan(0.2);
  });
  it('no shooting while knocked flat (run over, blown off your feet): the gun is not even drawn', () => {
    const p = setup();
    p.down = 1.5;
    expect(updateWeapon(p, { ...emptyInput(), firePressed: true, fire: true }, () => 0.5).length).toBe(0);
    p.down = 0;
    expect(updateWeapon(p, { ...emptyInput(), firePressed: true }, () => 0.5).length).toBe(1);
  });
});

describe('being run over', () => {
  it('scales with speed and tops out', () => {
    expect(runOverDamage(1, 100)).toBeLessThan(3);
    expect(runOverDamage(8.3, 100)).toBeGreaterThan(15);
    expect(runOverDamage(30, 100)).toBeLessThanOrEqual(60);
  });
  it('one hit never kills from healthy', () => {
    for (const hp of [41, 60, 100]) for (const sp of [5, 15, 40]) expect(hp - runOverDamage(sp, hp)).toBeGreaterThanOrEqual(10);
  });
});
