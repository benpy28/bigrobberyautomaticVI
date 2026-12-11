/**
 * Clothes (pure; tests/outfits.test.ts). Boutiques sell outfits: what you wear is drawn on you (shirt and
 * trousers, on foot and at the wheel) and saved. A change of clothes is also a change of look: the
 * description the police keep after a chase ("pink jacket, dark trousers") no longer fits you. It does
 * nothing mid-search (a disguise kit does that) and nothing in plain sight of an officer.
 */
export interface Outfit {
  id: string;
  label: string;
  price: number;
  detail: string;
  shirt: number;
  pants: number;
}

/** What you start in. */
export const DEFAULT_OUTFIT = 'signature';

export const OUTFITS: readonly Outfit[] = [
  { id: 'signature', label: 'Magenta Bomber', price: 180, detail: 'The one you came in. Loud', shirt: 0xff2fa8, pants: 0x1e293b },
  { id: 'charcoal', label: 'Charcoal Suit', price: 900, detail: 'Grey jacket, grey trousers. Nobody remembers grey', shirt: 0x3d4148, pants: 0x2b2e33 },
  { id: 'workwear', label: 'Hi-Vis Workwear', price: 120, detail: 'Orange vest, work trousers. Walk in anywhere', shirt: 0xff7a1a, pants: 0x3b4252 },
  { id: 'denim', label: 'Double Denim', price: 260, detail: 'Blue on blue. Brave', shirt: 0x3b6ea5, pants: 0x27466b },
  { id: 'tracksuit', label: 'Green Tracksuit', price: 150, detail: 'For running. From anything', shirt: 0x1f8a4c, pants: 0x1f8a4c },
  { id: 'linen', label: 'White Linen', price: 420, detail: 'Palm Crest summer look', shirt: 0xf2efe6, pants: 0xd8cfb8 },
  { id: 'leather', label: 'Black Leather', price: 650, detail: 'Jacket and jeans, all black', shirt: 0x15161a, pants: 0x202228 },
  { id: 'camel', label: 'Camel Overcoat', price: 1100, detail: 'Westgate in the rain', shirt: 0xb08a5a, pants: 0x2d2a26 },
];

export function outfitById(id: string | undefined): Outfit {
  return OUTFITS.find((o) => o.id === id) ?? OUTFITS[0];
}

/** Boutique names (by index; the sim names its clothes shops from this list). */
export const BOUTIQUE_NAMES = ['Threadline', 'Mode Atelier', 'Canal Cloth Co.', 'Hem & Seam', 'Velour', 'The Tailor\'s Room', 'Linen & Lace', 'Westgate Outfitters'];
