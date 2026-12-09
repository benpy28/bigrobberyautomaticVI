/**
 * How the walking wounded move (render-only, pure maths: no Three.js, no DOM). The sim records where a
 * person was hurt (PedState `hurtLeg` + `limp`, `hurtArm`, `hurtTorso`, `hurtHead`: src/ai/wounds.ts);
 * this turns it into a handful of numbers both people renderers apply on top of their own poses:
 *
 * - Leg: a limp on that side (the gait hurries off the hurt leg and dwells on the good one, the hips
 *   drop as the hurt leg takes the weight, a hop-skip off the good leg when running), the stride
 *   shortened by severity, a hand pressed on the wound while walking, standing with the weight off it.
 * - Arm: that arm doesn't swing; walking or standing it's held across the belly (cradled) and the good
 *   hand holds it, running it hangs and flops. A gun goes in the good hand.
 * - Torso: hunched over, a hand on the side / belly, a shorter, uneven gait.
 * - Head: a hand up to the head now and then, a slight stagger and the head tilted.
 *
 * Combos share the hands by a fixed priority (gun, the hurt arm, a head-wound touch on top, then the
 * body, the leg, holding the arm), so a hand never jumps between jobs while the wounds stay the same.
 * Arms owned by another pose (aiming, reloading, hands up, cowering, phoning, fighting, getting into a
 * car) are left alone; the renderers skip all of it for the dead and the knocked down.
 *
 * Sides are the person's own: +1 left, -1 right (the Ultra rig's SIDES, the gait's `limpSide`). The sim
 * stores -1 left / 1 right: `ownSide` converts.
 */

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const smooth01 = (x: number) => {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};

/** What a hand is doing. */
export const Hand = {
  /** Its usual pose (swinging, the walk's own). */
  Free: 0,
  /** Holding the gun (the renderer's own grip). */
  Gun: 1,
  /** The hurt arm: weight 0 hangs straight, 1 held bent across the belly. */
  Hurt: 2,
  /** Pressed on the hurt thigh (same side as the leg). */
  Thigh: 3,
  /** Pressed on the side / belly (a body wound). */
  Side: 4,
  /** The good hand holding the hurt arm (its forearm, cradled). */
  Clutch: 5,
} as const;
export type Hand = number;

/** Sim side (-1 left / 1 right / 0) -> own side (+1 left / -1 right / 0). */
export function ownSide(simSide: number | undefined): number {
  return simSide ? (simSide < 0 ? 1 : -1) : 0;
}

/** The sim's limp ceiling (PedState.limp 0..0.6). */
export const LIMP_MAX = 0.6;

export interface HurtIn {
  /** Hurt leg, own side (0: none) and the sim's limp 0..0.6 (how bad). */
  leg: number;
  limp: number;
  /** Hurt arm, own side (0: none). */
  arm: number;
  /** Body wound 0..1. */
  torso: number;
  /** A head wound they survived. */
  head: boolean;
  /** 0 walking .. 1 running. */
  run: number;
  /** Seconds (any running clock; add a per-person offset). */
  t: number;
  /** 0..1, stable per person. */
  seed: number;
  /** A weapon in the hand, and the hand this renderer normally holds it in (own side). */
  gun: boolean;
  gunSide: number;
  /** Another pose owns the arms (aim, reload, hands up, cower, phone, fists, getting in, vaulting). */
  armsBusy: boolean;
}

export interface HurtOut {
  /** Any wound showing at all (false: skip everything). */
  on: boolean;
  /** Gait: the limp to hand the gait (0..0.6) and its side (own), and a stride multiplier. */
  limp: number;
  limpSide: number;
  stride: number;
  /** Trunk bent forward (rad), leaning sideways (rad, + over to the left). */
  hunch: number;
  lean: number;
  /** Pelvis sideways (m, + left): the head wound's stagger and the body wound's lurch. */
  stagger: number;
  /** Head roll (rad, + to the left) and pitch down (rad). */
  headRoll: number;
  headDrop: number;
  /** Per hand, index 0 = left (+1), 1 = right (-1): the job, how far into it 0..1, arm-swing kept 0..1. */
  hand: Int8Array;
  handW: Float64Array;
  swing: Float64Array;
  /** A hand to the head now and then (blends over that hand's job): its side (own, 0 none), 0..1. */
  headSide: number;
  headW: number;
  /** The hand holding the gun (own side; the usual one unless that arm is hurt). */
  gunSide: number;
  /** A short signature of the hand jobs (changes only when the wounds or the gun do): pose-change key. */
  sig: number;
}

export function newHurtOut(): HurtOut {
  return {
    on: false, limp: 0, limpSide: 1, stride: 1, hunch: 0, lean: 0, stagger: 0, headRoll: 0, headDrop: 0,
    hand: new Int8Array(2), handW: new Float64Array(2), swing: new Float64Array([1, 1]),
    headSide: 0, headW: 0, gunSide: -1, sig: 0,
  };
}

const idx = (side: number) => (side > 0 ? 0 : 1);

/** Severity of a leg wound 0..1 (from the sim's limp). */
export function legSeverity(limp: number): number {
  return clamp(limp / LIMP_MAX, 0, 1);
}

/**
 * A hand to the head now and then: ~1 s up, every ~6-9 s, per person out of step. 0..1.
 */
export function headTouch(t: number, seed: number): number {
  const a = Math.sin(t * 0.83 + seed * 11.3) + 0.35 * Math.sin(t * 2.1 + seed * 5);
  return smooth01((a - 0.86) / 0.3);
}

/**
 * Work out the wounded pose for one person this frame (allocation-free: writes `out`).
 */
export function hurtPose(inp: HurtIn, out: HurtOut): HurtOut {
  const kLeg = inp.leg ? Math.max(0.35, legSeverity(inp.limp)) : 0;
  const kT = clamp(inp.torso, 0, 1);
  const arm = inp.arm;
  const head = inp.head;
  const run = clamp(inp.run, 0, 1);
  const t = inp.t;
  out.hand[0] = out.hand[1] = Hand.Free;
  out.handW[0] = out.handW[1] = 0;
  out.swing[0] = out.swing[1] = 1;
  out.headSide = 0;
  out.headW = 0;
  out.gunSide = inp.gunSide;
  out.sig = 0;
  out.on = kLeg > 0 || kT > 0.02 || arm !== 0 || head;
  out.limp = 0;
  out.limpSide = inp.leg || 1;
  out.stride = 1;
  out.hunch = out.lean = out.stagger = out.headRoll = out.headDrop = 0;
  if (!out.on) return out;

  // ---- body
  if (kLeg > 0) {
    out.limp = Math.max(inp.limp, 0.2);
    out.stride *= 1 - 0.3 * kLeg;
    // a little forward and over the good leg, standing; the gait does the lurch walking
    out.hunch += 0.05 * kLeg;
    out.lean -= inp.leg * 0.04 * kLeg * (1 - run);
  }
  if (kT > 0) {
    const h = smooth01(kT / 0.6);
    out.hunch += 0.32 * h * (1 - 0.35 * run);
    out.stride *= 1 - 0.22 * h;
    out.headDrop += 0.06 * h;
    // uneven: a lurch now and then, out of step with the stride
    out.stagger += 0.025 * h * Math.sin(t * 2.3 + inp.seed * 7) * Math.max(0, Math.sin(t * 0.9 + inp.seed * 3));
  }
  if (head) {
    out.stride *= 0.9;
    const sw = Math.sin(t * 1.15 + inp.seed * 9) * (0.6 + 0.4 * Math.sin(t * 0.41 + inp.seed * 4));
    out.stagger += 0.035 * sw;
    out.lean += 0.03 * sw;
    out.headRoll += (inp.seed < 0.5 ? 1 : -1) * 0.09 + 0.03 * sw;
    out.headDrop += 0.05;
  }
  if (arm) {
    // the hurt shoulder dropped, the body bent a touch over it
    out.lean += arm * 0.035;
    out.hunch += 0.04;
  }

  // ---- hands
  if (inp.gun && arm === inp.gunSide) out.gunSide = -inp.gunSide;
  if (inp.armsBusy) {
    out.sig = out.gunSide === inp.gunSide ? 0 : 1;
    return out;
  }
  const H = out.hand, W = out.handW;
  if (inp.gun) {
    H[idx(out.gunSide)] = Hand.Gun;
    W[idx(out.gunSide)] = 1;
  }
  const walkK = 1 - run;
  if (arm && H[idx(arm)] === Hand.Free) {
    H[idx(arm)] = Hand.Hurt;
    // some just let it hang; most hold it in, walking or standing
    W[idx(arm)] = (inp.seed < 0.25 ? 0.4 : 1) * smooth01(walkK * 1.4);
    out.swing[idx(arm)] = 0.12;
  }
  // a body wound: a hand on it (the seeded side, else the other free hand)
  if (kT > 0.02) {
    const pref = inp.seed < 0.5 ? 1 : -1;
    const s = H[idx(pref)] === Hand.Free ? pref : H[idx(-pref)] === Hand.Free ? -pref : 0;
    if (s) {
      H[idx(s)] = Hand.Side;
      W[idx(s)] = smooth01(kT / 0.3) * (1 - 0.6 * run);
    }
  }
  // the leg: the hand on that side pressed on the thigh while walking or standing
  if (kLeg > 0 && H[idx(inp.leg)] === Hand.Free) {
    H[idx(inp.leg)] = Hand.Thigh;
    W[idx(inp.leg)] = kLeg * smooth01(walkK * 1.25);
  }
  // the good hand holds the hurt arm
  if (arm && H[idx(-arm)] === Hand.Free) {
    H[idx(-arm)] = Hand.Clutch;
    W[idx(-arm)] = W[idx(arm)] * (inp.seed < 0.25 ? 0.6 : 1);
  }
  for (let k = 0; k < 2; k++) if (H[k] !== Hand.Free && H[k] !== Hand.Gun && H[k] !== Hand.Hurt) out.swing[k] = 1 - W[k];
  // a head wound: a hand to the head now and then (not the gun hand or the hurt arm)
  if (head) {
    const pref = inp.seed < 0.5 ? 1 : -1;
    const a = H[idx(pref)], b = H[idx(-pref)];
    const s = a !== Hand.Gun && a !== Hand.Hurt ? pref : b !== Hand.Gun && b !== Hand.Hurt ? -pref : 0;
    if (s) {
      out.headSide = s;
      out.headW = headTouch(t, inp.seed) * (1 - 0.7 * run);
    }
  }
  out.sig = 2 + H[0] * 8 + H[1] * 64 + (out.headSide + 1) * 512;
  return out;
}

/**
 * The hips through a limp: how loaded the hurt leg is (0..1) from the gait phase (left heel strike at
 * 0, `duty` the share of a cycle a foot is down, `side` the hurt leg).
 */
export function hurtStance(ph: number, duty: number, side: number): number {
  const pp = (((ph + (side > 0 ? 0 : 0.5)) % 1) + 1) % 1;
  return pp < duty ? Math.sin(Math.PI * (pp / duty)) : 0;
}

/**
 * Pelvis height offset (m, + up) through a limp: it gives a little as the hurt leg takes the weight
 * (walking), and running it's a hop-skip: down on the hurt leg, up off the good one.
 * `hurtOn` / `goodOn`: how loaded each leg is (0..1).
 */
export function limpDip(hurtOn: number, goodOn: number, limp: number, run: number): number {
  const k = legSeverity(limp);
  return -k * (0.045 - 0.01 * run) * hurtOn + k * 0.028 * run * goodOn;
}
