import { describe, expect, it } from 'vitest';
import { voiceFor, voiceGain, voiceSex, voicesFor, voiceTone } from '../src/systems/voices';
import type { Voice } from '../src/game/talkRun';

const LIST = [
  { name: 'Samantha', lang: 'en-US' }, { name: 'Alex', lang: 'en-US' }, { name: 'Daniel', lang: 'en-GB' }, { name: 'Serena', lang: 'en-GB' },
  { name: 'Google UK English Female', lang: 'en-GB' }, { name: 'Google UK English Male', lang: 'en-GB' }, { name: 'Microsoft Zira', lang: 'en-US' },
  { name: 'Microsoft David', lang: 'en-US' }, { name: 'Thomas', lang: 'fr-FR' }, { name: 'Amelie', lang: 'fr-CA' },
];
const base: Voice = { id: 77, sex: 1, years: 40, temper: 0.5, panic: false, accent: 'us', radio: false };

describe('voices', () => {
  it('tells women from men by the voice name', () => {
    expect(voiceSex({ name: 'Google UK English Female', lang: 'en-GB' })).toBe('f');
    expect(voiceSex({ name: 'Google UK English Male', lang: 'en-GB' })).toBe('m');
    expect(voiceSex({ name: 'Samantha', lang: 'en-US' })).toBe('f');
    expect(voiceSex({ name: 'Microsoft David', lang: 'en-US' })).toBe('m');
  });

  it("a woman never gets a man's voice; English first; en-GB in Westgate", () => {
    for (let id = 0; id < 200; id++) {
      expect(voiceSex(voiceFor(LIST, { ...base, id, sex: 1 })!)).toBe('f');
      expect(voiceSex(voiceFor(LIST, { ...base, id, sex: 0 })!)).toBe('m');
    }
    expect(voicesFor(LIST, 'f', 'us').every((v) => v.lang === 'en-US')).toBe(true);
    expect(voicesFor(LIST, 'm', 'gb').every((v) => v.lang === 'en-GB')).toBe(true);
  });

  it('the same person always sounds the same', () => {
    expect(voiceFor(LIST, base)).toBe(voiceFor(LIST, { ...base }));
    expect(voiceTone(base)).toEqual(voiceTone({ ...base }));
    const names = new Set(Array.from({ length: 50 }, (_, id) => voiceFor(LIST, { ...base, id })!.name));
    expect(names.size).toBeGreaterThan(1);
  });

  it('old people speak slower and lower, scared people faster and higher', () => {
    const mid = voiceTone(base);
    const old = voiceTone({ ...base, years: 75 });
    const young = voiceTone({ ...base, years: 22 });
    const panic = voiceTone({ ...base, panic: true });
    expect(old.rate).toBeLessThan(mid.rate);
    expect(old.pitch).toBeLessThan(mid.pitch);
    expect(young.rate).toBeGreaterThan(mid.rate);
    expect(panic.rate).toBeGreaterThan(mid.rate);
    expect(panic.pitch).toBeGreaterThan(mid.pitch);
  });

  it('fades with distance', () => {
    expect(voiceGain(2)).toBe(1);
    expect(voiceGain(15)).toBeLessThan(1);
    expect(voiceGain(15)).toBeGreaterThan(voiceGain(30));
    expect(voiceGain(45)).toBe(0);
  });
});
