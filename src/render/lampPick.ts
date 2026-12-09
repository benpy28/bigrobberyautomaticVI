/**
 * Ultra: which street lamps get one of the few real point lights (renderer-only, pure).
 *
 * There are LAMP_LIGHTS pooled lights (a fixed count: no shader recompiles); the ground and water take
 * every lamp from the lamp grid, so these only light what stands near a lamp (facades, cars, poles).
 * The pick used to score lamps by distance from a point ~1 s ahead (at most 40 m), and lamps behind
 * the camera only at 1.8x their distance: driving at 45 m/s, the lamps just passed kept their lights
 * and the ones ahead got one late (and then faded in over 0.3 s), so the light on the buildings ahead
 * "appeared" well inside 100 m. Now a lamp whose light can't reach anything in view (behind the
 * camera, beyond its range) is not wanted at all, the look-ahead goes further at speed, and a light
 * fades in faster than it fades out.
 */

/** Search radius (m) around the look-ahead point. */
export const LAMP_PICK_R = 140;
/** The lights' range (m): matches LAMP_LIGHT_RANGE in water.ts (kept apart: this module is pure). */
const REACH = 34;
/** Look-ahead time (s) and its cap (m). */
const LEAD_T = 1.6;
const LEAD_MAX = 80;
/** Fade times (s): in fast (it's a light coming into range), out slower (no blink on a re-pick). */
export const LAMP_FADE_IN = 0.15;
export const LAMP_FADE_OUT = 0.3;

export interface LampView {
  /** Camera position. */
  cx: number;
  cz: number;
  /** Camera look direction on the ground (unit). */
  lx: number;
  lz: number;
  /** Look-ahead point (camera + velocity x lead). */
  px: number;
  pz: number;
}

/** Fill `out` with the look-ahead for a camera at (cx, cz) moving at (vx, vz) m/s, looking along (lx, lz). */
export function lampView(out: LampView, cx: number, cz: number, lx: number, lz: number, vx: number, vz: number): LampView {
  const sp = Math.hypot(vx, vz);
  const t = sp > 1e-3 ? Math.min(LEAD_T, LEAD_MAX / sp) : 0;
  const ll = Math.hypot(lx, lz) || 1;
  out.cx = cx;
  out.cz = cz;
  out.lx = lx / ll;
  out.lz = lz / ll;
  out.px = cx + vx * t;
  out.pz = cz + vz * t;
  return out;
}

/** How much a lamp at (x, z) wants a light: lower is better; Infinity: not wanted. */
export function lampScore(x: number, z: number, v: LampView): number {
  const ex = x - v.cx;
  const ez = z - v.cz;
  const dNow = Math.hypot(ex, ez);
  // Along the view: how far in front (negative: behind) of the camera the lamp stands.
  const along = ex * v.lx + ez * v.lz;
  // Behind the camera, its light reaches only REACH + along (< REACH) metres into view: past ~2/3 of
  // its range behind, it lights nothing on screen.
  if (along < -REACH * 0.65) return Infinity;
  const dAhead = Math.hypot(x - v.px, z - v.pz);
  let s = Math.min(dAhead, dNow * 1.3);
  if (along < 0) s *= 1.8;
  // Well off to the side (a cross street): its light shows less.
  else if (dNow > REACH && along < dNow * 0.5) s *= 1.4;
  return s;
}

/**
 * Keep each light's lamp while it's still wanted (fade in), otherwise fade it out and then give it
 * the best wanted lamp no light shows. `slot[i]`: lamp shown by light i (-1 none); `fade[i]` 0..1;
 * `want` the wanted lamps best first (`wn` of them); `gone(lamp)`: knocked down. `picked(i, lamp)`
 * is called when light i moves to a new lamp. Returns nothing; the caller sets intensities from fade.
 */
export function stepLampSlots(
  slot: Int32Array,
  fade: Float32Array,
  want: Int32Array,
  wn: number,
  dt: number,
  gone: (lamp: number) => boolean,
  picked: (light: number, lamp: number) => void,
): void {
  const n = slot.length;
  const up = Math.min(1, dt / LAMP_FADE_IN);
  const down = Math.min(1, dt / LAMP_FADE_OUT);
  for (let i = 0; i < n; i++) {
    const cur = slot[i];
    let wanted = false;
    if (cur >= 0) for (let j = 0; j < wn; j++) if (want[j] === cur) { wanted = true; break; }
    if (cur >= 0 && gone(cur)) wanted = false;
    fade[i] = wanted ? Math.min(1, fade[i] + up) : Math.max(0, fade[i] - down);
    if (!wanted && fade[i] <= 0) {
      let pick = -1;
      for (let j = 0; j < wn && pick < 0; j++) {
        let taken = false;
        for (let k = 0; k < n; k++) if (slot[k] === want[j]) { taken = true; break; }
        if (!taken) pick = want[j];
      }
      slot[i] = pick;
      if (pick >= 0) picked(i, pick);
    }
  }
}
