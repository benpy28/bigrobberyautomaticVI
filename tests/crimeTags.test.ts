import { describe, expect, it } from 'vitest';
import { crimeOfLine, tagCrimes } from '../src/systems/lines/crimeTags';
import { BANKS } from '../src/systems/lines/index';

describe('witness calls are tagged by the crime they name', () => {
  it('reads the crime from the words', () => {
    expect(crimeOfLine('He took the car. Grey, I think.')).toBe('carjack');
    expect(crimeOfLine('He shot someone and walked off.')).toBe('shooting');
    expect(crimeOfLine("There's a body in the alley.")).toBe('body');
    expect(crimeOfLine('He took her wallet.')).toBe('mugging');
    expect(crimeOfLine('A man with a gun in the park.')).toBeNull();
    // Two crimes named: left for any crime rather than guessed.
    expect(crimeOfLine('He shot the cashier and robbed the store.')).toBeNull();
  });
  it('splits untagged sets, keeps filters and leaves tagged sets alone', () => {
    const out = tagCrimes({
      witnessCall: [{ when: { sex: 'f' }, lines: ['He took the car.', 'Send someone.'] }, { when: { crime: 'body' }, lines: ['He shot him.'] }],
      greet: [{ lines: ['He shot him.'] }],
    });
    expect(out.witnessCall).toEqual([
      { when: { sex: 'f' }, lines: ['Send someone.'] },
      { when: { sex: 'f', crime: 'carjack' }, lines: ['He took the car.'] },
      { when: { crime: 'body' }, lines: ['He shot him.'] },
    ]);
    expect(out.greet).toEqual([{ lines: ['He shot him.'] }]);
  });
  it('in the real banks no carjack line is left for any crime', () => {
    for (const b of BANKS) for (const s of b.witnessCall ?? []) if (!s.when?.crime) for (const t of s.lines) expect(crimeOfLine(t)).toBeNull();
  });
});
