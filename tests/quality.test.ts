import { describe, expect, it } from 'vitest';
import { nextQuality, QUALITY_LABEL } from '../src/render/quality';

describe('graphics setting', () => {
  it('the start-screen button cycles Low -> High -> Ultra -> Low', () => {
    expect(nextQuality('low')).toBe('high');
    expect(nextQuality('high')).toBe('ultra');
    expect(nextQuality('ultra')).toBe('low');
    expect(QUALITY_LABEL.ultra).toMatch(/Ultra/);
  });
});
