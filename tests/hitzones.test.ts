import { describe, expect, it } from 'vitest';
import { bodyPart, PART_DAMAGE } from '../src/game/simulation';
import { WEAPONS } from '../src/player/player';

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
    expect(bodyPart(1.9, 0)).toBeNull();
  });
  it('arms are off to the side, legs low; far off is a miss', () => {
    expect(bodyPart(1.2, 0.33)).toBe('arm');
    expect(bodyPart(0.5, 0.1)).toBe('leg');
    expect(bodyPart(1.2, 0.5)).toBeNull();
  });
  it('a cowering person can be hit in the head at crouch height', () => {
    expect(bodyPart(0.95, 0.05, true)).toBe('head');
    expect(bodyPart(1.5, 0, true)).toBeNull();
  });
});
