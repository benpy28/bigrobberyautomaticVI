/** Graphics detail: 'high' (default) or 'low' for weaker laptops. Chosen on the start screen. */
export type Quality = 'high' | 'low';

const KEY = 'bra6-gfx';

export function loadQuality(): Quality {
  const params = new URLSearchParams(location.search);
  if (params.has('low')) return 'low';
  if (params.has('high')) return 'high';
  try {
    return window.localStorage.getItem(KEY) === 'low' ? 'low' : 'high';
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
