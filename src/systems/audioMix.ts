/**
 * Pure audio maths (no WebAudio, no DOM), so it can be tested in Node:
 * where a sound sits relative to the listener (volume, pan, distance low-pass,
 * Doppler), and the per-vehicle engine and horn voices. All voicings are original.
 */
import type { VehicleKind, VehicleSpec } from '../vehicle/specs';

export interface Listener {
  x: number;
  z: number;
  /** Camera yaw (heading convention: forward = (sin, cos), right = (-cos, sin)). */
  yaw: number;
}

export interface Placement {
  dist: number;
  /** 0..1 */
  gain: number;
  /** -1 (left) .. 1 (right), relative to where the camera looks. */
  pan: number;
  /** Low-pass cutoff (Hz): the air eats the highs of far sounds. */
  cutoff: number;
}

/**
 * A sound at (x, z) heard from the listener. `ref` is the distance at which it is at
 * full level; it falls off roughly as 1/d past that and is silent at `range`.
 */
export function place(l: Listener, x: number, z: number, ref: number, range: number): Placement {
  const dx = x - l.x;
  const dz = z - l.z;
  const dist = Math.hypot(dx, dz);
  let gain = 0;
  if (dist < range) {
    gain = dist <= ref ? 1 : ref / dist;
    // Fade the last 30% of the range out smoothly.
    const t = Math.min(1, Math.max(0, (dist - range * 0.7) / (range * 0.3)));
    gain *= 1 - t * t * (3 - 2 * t);
  }
  // Pan: how far to the right of the camera's view the sound is (close sounds are wide).
  let pan = 0;
  if (dist > 0.5) pan = (dx * -Math.cos(l.yaw) + dz * Math.sin(l.yaw)) / dist;
  pan *= Math.min(1, dist / 3) * 0.85;
  const cutoff = Math.max(450, 16000 * Math.exp(-dist / 160));
  return { dist, gain, pan, cutoff };
}

/** Screen angle of a point seen from the listener: 0 = straight ahead, +pi/2 = right, pi = behind. */
export function screenAngle(l: Listener, x: number, z: number): number {
  const dx = x - l.x;
  const dz = z - l.z;
  const ahead = dx * Math.sin(l.yaw) + dz * Math.cos(l.yaw);
  const side = dx * -Math.cos(l.yaw) + dz * Math.sin(l.yaw);
  return Math.atan2(side, ahead);
}

/** Doppler pitch factor for a source moving at (vx, vz) relative to a listener moving at (lx, lz). */
export function doppler(l: Listener, x: number, z: number, vx: number, vz: number, lvx = 0, lvz = 0): number {
  const dx = l.x - x;
  const dz = l.z - z;
  const d = Math.hypot(dx, dz) || 1;
  // Closing speed (positive = coming together).
  const closing = ((vx - lvx) * dx + (vz - lvz) * dz) / d;
  const c = 343;
  return Math.min(1.25, Math.max(0.8, c / (c - Math.max(-120, Math.min(120, closing)))));
}

/** How an engine sounds. Firing frequency = rpm / 60 * cylinders / 2 (four-stroke) * `stroke`. */
export interface EngineVoice {
  cyl: number;
  /** 2 for two-strokes (they fire every turn). */
  stroke: number;
  /** Main waveform (the exhaust note) and its level (an electric motor has almost none). */
  tone: number;
  wave: OscillatorType;
  /** Level of the sub-octave (a V8's lumpy rumble lives there). */
  sub: number;
  /** Burble: amplitude wobble at half the firing rate (uneven firing, cross-plane V8s, V-twins). */
  burble: number;
  /** Induction / mechanical noise level and its band centre (Hz). */
  noise: number;
  noiseHz: number;
  /** Low-pass at idle and how far it opens with load (Hz). */
  lp: number;
  lpOpen: number;
  /** A turbine / electric whine: a pure tone at this multiple of the firing rate (0 = none). */
  whine: number;
  /** The sim's rpm (900..6800 for everything) scaled to this engine's range: diesels rev low, small bikes high. */
  rev: number;
  gain: number;
}

const V = (v: Partial<EngineVoice>): EngineVoice => ({
  cyl: 4, stroke: 1, tone: 1, wave: 'sawtooth', sub: 0.4, burble: 0, noise: 0.15, noiseHz: 900, lp: 500, lpOpen: 1600, whine: 0, rev: 1, gain: 1, ...v,
});

const FOUR = V({});
const VOICES: Partial<Record<VehicleKind, EngineVoice>> = {
  scooter: V({ cyl: 1, stroke: 2, wave: 'square', sub: 0.1, noise: 0.3, noiseHz: 2400, lp: 900, lpOpen: 2600, rev: 1.7, gain: 0.7 }),
  bike: V({ cyl: 2, wave: 'sawtooth', sub: 0.3, burble: 0.15, noise: 0.25, noiseHz: 1800, lp: 700, lpOpen: 2600, rev: 1.5, gain: 0.9 }),
  chopper: V({ cyl: 2, wave: 'sawtooth', sub: 0.8, burble: 0.65, noise: 0.15, noiseHz: 700, lp: 380, lpOpen: 1100, rev: 0.7, gain: 1.1 }),
  compact: V({ cyl: 3, wave: 'square', sub: 0.2, noise: 0.2, lp: 600, gain: 0.75 }),
  microcar: V({ cyl: 2, wave: 'square', sub: 0.15, noise: 0.25, noiseHz: 1400, lp: 700, gain: 0.6 }),
  hatch: V({ cyl: 4, noise: 0.25, noiseHz: 1500, lpOpen: 2200 }),
  rally: V({ cyl: 4, noise: 0.35, noiseHz: 1700, lpOpen: 2800, burble: 0.1, gain: 1.15 }),
  sports: V({ cyl: 6, noise: 0.25, noiseHz: 1600, lp: 650, lpOpen: 2800, gain: 1.1 }),
  gt: V({ cyl: 8, sub: 0.5, burble: 0.2, noise: 0.2, lp: 600, lpOpen: 2600, gain: 1.15 }),
  convertible: V({ cyl: 6, lp: 600, lpOpen: 2200 }),
  roadster: V({ cyl: 4, noise: 0.25, noiseHz: 1700, lpOpen: 2500 }),
  muscle: V({ cyl: 8, sub: 0.9, burble: 0.55, noise: 0.15, noiseHz: 600, lp: 420, lpOpen: 1700, gain: 1.3 }),
  hotrod: V({ cyl: 8, sub: 1, burble: 0.7, noise: 0.2, noiseHz: 600, lp: 400, lpOpen: 1800, gain: 1.35 }),
  lowrider: V({ cyl: 8, sub: 0.8, burble: 0.45, noise: 0.1, lp: 380, lpOpen: 1200, gain: 1.1 }),
  classic: V({ cyl: 8, sub: 0.7, burble: 0.35, noise: 0.1, lp: 380, lpOpen: 1200 }),
  interceptor: V({ cyl: 8, sub: 0.7, burble: 0.3, lp: 500, lpOpen: 2200, gain: 1.2 }),
  cruiser: V({ cyl: 8, sub: 0.6, burble: 0.2, lp: 450, lpOpen: 1800, gain: 1.05 }),
  supercar: V({ cyl: 12, sub: 0.25, noise: 0.3, noiseHz: 2200, lp: 800, lpOpen: 3600, rev: 1.15, gain: 1.25 }),
  luxury: V({ cyl: 12, sub: 0.2, noise: 0.05, lp: 350, lpOpen: 1000, gain: 0.6 }),
  limo: V({ cyl: 8, sub: 0.4, noise: 0.05, lp: 350, lpOpen: 1000, gain: 0.7 }),
  electric: V({ cyl: 4, tone: 0.05, sub: 0, noise: 0.05, noiseHz: 3000, lp: 1200, lpOpen: 3000, whine: 4, gain: 0.35 }),
  truck: V({ cyl: 6, wave: 'square', sub: 0.9, noise: 0.45, noiseHz: 420, lp: 300, lpOpen: 900, rev: 0.45, gain: 1.4 }),
  boxtruck: V({ cyl: 6, wave: 'square', sub: 0.8, noise: 0.4, noiseHz: 450, lp: 320, lpOpen: 950, rev: 0.45, gain: 1.25 }),
  garbage: V({ cyl: 6, wave: 'square', sub: 0.9, noise: 0.5, noiseHz: 400, lp: 300, lpOpen: 900, rev: 0.45, gain: 1.35 }),
  bus: V({ cyl: 6, wave: 'square', sub: 0.9, noise: 0.45, noiseHz: 380, lp: 280, lpOpen: 850, rev: 0.42, gain: 1.3 }),
  armored: V({ cyl: 8, wave: 'square', sub: 1, noise: 0.4, noiseHz: 380, lp: 300, lpOpen: 900, rev: 0.5, gain: 1.4 }),
  swat: V({ cyl: 8, wave: 'square', sub: 0.9, noise: 0.35, noiseHz: 420, lp: 320, lpOpen: 1000, rev: 0.55, gain: 1.3 }),
  guard: V({ cyl: 6, wave: 'square', sub: 0.8, noise: 0.35, noiseHz: 420, lp: 320, lpOpen: 1000, rev: 0.55, gain: 1.2 }),
  van: V({ cyl: 4, wave: 'square', sub: 0.5, noise: 0.3, noiseHz: 600, lp: 380, lpOpen: 1100, rev: 0.65 }),
  icecream: V({ cyl: 4, wave: 'square', sub: 0.5, noise: 0.3, noiseHz: 600, lp: 380, lpOpen: 1100, rev: 0.65 }),
  ambulance: V({ cyl: 6, wave: 'square', sub: 0.6, noise: 0.3, noiseHz: 500, lp: 380, lpOpen: 1200, rev: 0.6 }),
  minivan: V({ cyl: 4, noise: 0.1, lp: 420, lpOpen: 1200, gain: 0.8 }),
  towtruck: V({ cyl: 6, wave: 'square', sub: 0.7, noise: 0.35, noiseHz: 500, lp: 340, lpOpen: 1000, rev: 0.5, gain: 1.15 }),
  pickup: V({ cyl: 8, sub: 0.7, burble: 0.25, noise: 0.2, noiseHz: 600, lp: 400, lpOpen: 1300, gain: 1.1 }),
  offroad: V({ cyl: 6, sub: 0.6, noise: 0.3, noiseHz: 600, lp: 400, lpOpen: 1300, gain: 1.1 }),
  buggy: V({ cyl: 4, wave: 'square', sub: 0.4, burble: 0.2, noise: 0.4, noiseHz: 1200, lp: 600, lpOpen: 2400, gain: 1.1 }),
  // Tank: a gas turbine's rising whine over a low growl.
  tank: V({ cyl: 6, wave: 'square', sub: 1, noise: 0.6, noiseHz: 300, lp: 260, lpOpen: 700, whine: 9, rev: 0.4, gain: 1.5 }),
  // Boats: outboards are buzzy two-strokes, the fishing boat a slow diesel thump.
  jetski: V({ cyl: 2, stroke: 2, wave: 'square', sub: 0.15, noise: 0.45, noiseHz: 2000, lp: 900, lpOpen: 2800, rev: 1.4, gain: 0.85 }),
  speedboat: V({ cyl: 8, sub: 0.6, burble: 0.3, noise: 0.4, noiseHz: 900, lp: 450, lpOpen: 1500, gain: 1.15 }),
  policeboat: V({ cyl: 6, sub: 0.5, burble: 0.15, noise: 0.4, noiseHz: 800, lp: 420, lpOpen: 1400, gain: 1.1 }),
  fishingboat: V({ cyl: 4, wave: 'square', sub: 0.9, burble: 0.4, noise: 0.35, noiseHz: 350, lp: 260, lpOpen: 700, rev: 0.4, gain: 1.1 }),
  // The cable car is hauled by a cable: just a low electric hum and the clatter of the grip.
  cablecar: V({ cyl: 2, tone: 0.15, wave: 'sine', sub: 0.2, noise: 0.5, noiseHz: 250, lp: 300, lpOpen: 500, whine: 2, rev: 0.3, gain: 0.5 }),
};

export function engineVoice(kind: VehicleKind): EngineVoice {
  return VOICES[kind] ?? FOUR;
}

/** Firing frequency (Hz) for an engine at `rpm`. Heavier diesels rev lower: the sim's rpm is scaled for them. */
export function firingHz(voice: EngineVoice, rpm: number): number {
  return Math.max(8, ((rpm * voice.rev) / 60) * (voice.cyl / 2) * voice.stroke);
}

/** A horn: its tones (Hz), how buzzy, and how loud. Police use a siren yelp instead. */
export interface HornVoice {
  tones: number[];
  wave: OscillatorType;
  /** Band-pass centre that shapes the trumpet. */
  bandHz: number;
  gain: number;
  yelp: boolean;
}

export function hornVoice(spec: VehicleSpec): HornVoice {
  const k = spec.kind;
  if (k === 'cruiser' || k === 'interceptor' || k === 'swat' || k === 'policeboat' || k === 'ambulance') return { tones: [700, 1500], wave: 'square', bandHz: 1400, gain: 0.8, yelp: true };
  if (k === 'scooter' || k === 'microcar') return { tones: [620, 740], wave: 'square', bandHz: 1800, gain: 0.45, yelp: false };
  if (spec.body === 'bike') return { tones: [480, 570], wave: 'square', bandHz: 1500, gain: 0.55, yelp: false };
  if (spec.body === 'boat') return { tones: [146, 174], wave: 'sawtooth', bandHz: 500, gain: 1, yelp: false };
  if (k === 'truck' || k === 'boxtruck' || k === 'garbage' || k === 'armored' || k === 'tank' || k === 'towtruck' || k === 'guard') {
    // Air horn: three low reeds, a little sour.
    return { tones: [196, 247, 311], wave: 'sawtooth', bandHz: 700, gain: 1.2, yelp: false };
  }
  if (k === 'bus' || k === 'cablecar') return { tones: [277, 349], wave: 'sawtooth', bandHz: 800, gain: 1, yelp: false };
  if (k === 'luxury' || k === 'limo' || k === 'classic') return { tones: [349, 440], wave: 'sawtooth', bandHz: 900, gain: 0.8, yelp: false };
  return { tones: [415, 523], wave: 'sawtooth', bandHz: 1100, gain: 0.75, yelp: false };
}

/** Did a walk cycle put a foot down between two phases? (People swing their legs as sin(phase * 2.2).) */
export function footfall(prev: number, now: number): boolean {
  const k = 2.2 / Math.PI;
  return Math.floor(now * k) !== Math.floor(prev * k) && now > prev;
}
