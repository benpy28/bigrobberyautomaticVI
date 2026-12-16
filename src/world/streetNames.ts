/**
 * Street names (pure: the signs on the street and the voice lines' {street} share them). Lettered
 * names on the north-south roads, numbered streets east-west; avenues say "Av".
 */
import type { City } from './city';

const NAMES_X = ['Alder', 'Birchwood', 'Cedar', 'Dunmore', 'Elmhurst', 'Fairview', 'Granger', 'Hollis', 'Iris', 'Juniper', 'Kestrel', 'Laurel', 'Marlow', 'Norton', 'Oakley', 'Pinecrest', 'Quarry', 'Rowan', 'Sycamore', 'Thornton', 'Upton', 'Vale', 'Willow', 'Yardley', 'Zephyr', 'Ashby', 'Bramble'];
const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;

/** Original street names: lettered names one way, numbered streets the other. */
export function streetName(city: City, axis: 'x' | 'z', i: number): string {
  if (axis === 'x') return `${NAMES_X[i % NAMES_X.length]} ${city.roadsX[i]?.avenue ? 'Av' : 'St'}`;
  return `${ordinal(i + 1)} ${city.roadsZ[i]?.avenue ? 'Av' : 'St'}`;
}

/** The street nearest a point (within `reach` m of its centre line), or undefined. Spoken: "Av" -> "Avenue". */
export function streetNear(city: City, x: number, z: number, reach = 40): string | undefined {
  let best = reach;
  let axis: 'x' | 'z' | null = null;
  let idx = 0;
  const rx = city.roadsX;
  for (let i = 0; i < rx.length; i++) {
    const d = Math.abs(rx[i].c - x);
    if (d < best) {
      best = d;
      axis = 'x';
      idx = i;
    }
  }
  const rz = city.roadsZ;
  for (let i = 0; i < rz.length; i++) {
    const d = Math.abs(rz[i].c - z);
    if (d < best) {
      best = d;
      axis = 'z';
      idx = i;
    }
  }
  if (!axis) return undefined;
  const n = streetName(city, axis, idx);
  return n.endsWith(' Av') ? `${n.slice(0, -3)} Avenue` : `${n.slice(0, -3)} Street`;
}
