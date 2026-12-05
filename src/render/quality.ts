/**
 * Graphics detail, chosen on the start screen:
 *  - 'low' for weaker laptops (no shadows or antialiasing, lower resolution),
 *  - 'high' (default),
 *  - 'ultra' for strong desktop GPUs (cinematic post-processing, sharper shadows, longer view).
 */
export type Quality = 'low' | 'high' | 'ultra';

const KEY = 'bra6-gfx';

export function loadQuality(): Quality {
  const params = new URLSearchParams(location.search);
  if (params.has('low')) return 'low';
  if (params.has('high')) return 'high';
  if (params.has('ultra')) return 'ultra';
  try {
    const q = window.localStorage.getItem(KEY);
    return q === 'low' || q === 'ultra' ? q : 'high';
  } catch {
    return 'high';
  }
}

export function saveQuality(q: Quality): void {
  try {
    window.localStorage.setItem(KEY, q);
  } catch {
    /* storage unavailable */
  }
}

/** The next setting when the Graphics button is clicked: Low -> High -> Ultra -> Low. */
export function nextQuality(q: Quality): Quality {
  return q === 'low' ? 'high' : q === 'high' ? 'ultra' : 'low';
}

export const QUALITY_LABEL: Record<Quality, string> = { low: 'Low', high: 'High', ultra: 'Ultra (cinematic)' };
