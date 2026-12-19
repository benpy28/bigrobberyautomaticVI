/**
 * Instanced low-poly people: every pedestrian, cop and the player share seven
 * InstancedMeshes (legs, torso, arms, head, hat, gun). Poses are computed per
 * frame from simulation state: walk cycle, aiming, punching, cowering with
 * hands up, phoning the police, lying dead.
 */
import * as THREE from 'three';
import { sexOfFace } from '../core/personTraits';
import { BOX } from './materials';
import { uploadPrefix } from './instanceUpload';
import type { WeaponId } from '../player/player';
import { WOUND_SLOTS } from './woundFx';
import type { WoundSet } from './woundFx';
import { Hand, hurtPose, legSeverity, limpDip, newHurtOut, ownSide } from './hurtPose';
import type { HurtIn } from './hurtPose';
import { lowDance, type LowDance } from './clubDance';

export type Pose = 'walk' | 'aim' | 'punch' | 'cower' | 'phone' | 'dead' | 'watch';

export interface PersonDraw {
  x: number;
  y: number;
  z: number;
  heading: number;
  phase: number;
  speed: number;
  pose: Pose;
  shirt: number;
  pants: number;
  skin: number;
  hat: number | null;
  gun: boolean;
  /** Scale of the gun (bigger weapons look bigger). */
  gunSize: number;
  /** Seconds since death (for the fall animation). */
  deadTime: number;
  /** Seed for their face and hair (stable per person). */
  face?: number;
  /** Which weapon is in the hand (Ultra models it; otherwise gunSize is used). */
  weapon?: WeaponId;
  /** Muzzle-flash timer (jumps up on each shot): drives recoil, slides, pumps, spinning barrels. */
  fire?: number;
  /** Aim pitch (radians, up positive) for the player. */
  aimPitch?: number;
  /** Ultra animation hints (all optional, read-only copies of sim state): the ped's mode, health,
   *  leg wound, hold-up progress, and the player getting into a car ('enter' / 'jack', 0..1). */
  mode?: string;
  health?: number;
  limp?: number;
  /**
   * Where they're hurt (sim PedState, src/ai/wounds.ts; sides the sim's: -1 left / 1 right / 0): a leg
   * (with `limp` as how bad), an arm, the body 0..1, a head wound they survived. Animated by hurtPose.ts.
   */
  hurtLeg?: number;
  hurtArm?: number;
  hurtTorso?: number;
  hurtHead?: boolean;
  mugged?: number;
  /** High / Low: hands raised (the player surrendering), 0..1 eased. */
  handsUp?: number;
  /**
   * Reloading (sim player.reload / NPC reloadT): progress 0..1 (a pump gun: through the shell in
   * hand), undefined / negative when not; and what's being loaded.
   */
  reload?: number;
  reloadKind?: 'mag' | 'shell' | 'cyl';
  act?: 'enter' | 'jack' | 'vault';
  actT?: number;
  /** Gunshot wounds (every quality): where they are, and the latest hit (seconds ago in hitAge). */
  wounds?: WoundSet;
  hitAge?: number;
  /**
   * Knocked off their feet (knockPose.ts): how far over, signed (+ on their front, - on their back),
   * knees bent while getting up 0..1, and the shove when they went down (Ultra's ragdoll direction).
   * With `knock` set, `pose: 'dead'` means lying there alive (eyes open, no blood).
   */
  knock?: number;
  kneel?: number;
  /**
   * In a vehicle (Ultra / desktop High rig only; seatedPeople.ts): 1 seated (y = the seat's top),
   * 2 standing holding a pole with the `seatHand` hand (1 left, -1 right), 3 standing at a lever
   * (both hands forward and down), 4 at a car's wheel, 5 in a car's passenger seat (4 and 5 lean
   * back into a reclined seat). Undefined: an ordinary pedestrian.
   */
  seat?: number;
  /** Seated: knee bend (rad; ~1.5 feet on the floor, less: legs hanging off a high bench). */
  seatKnee?: number;
  seatHand?: number;
  /**
   * Dancing (the Strip's club, clubRun.ts / clubDance.ts): 2 the pole routine (x / z already round the
   * pole), 3 a floor sway, 4 the private dance, 5 the DJ; `danceT` its clock (s).
   */
  dance?: number;
  danceT?: number;
  /**
   * Clubwear (the club's dancers): a sleeveless top and shorts or a short skirt, heeled boots (Ultra /
   * High); 'bikini' for the private dance: a plain two-piece swimsuit (Ultra / High: peopleShader; the
   * plain rig: bare skin with two bands in her colour).
   */
  wear?: 'club' | 'bikini';
  slideX?: number;
  slideZ?: number;
}

const HAIR = [0x1b1b1b, 0x3b2314, 0x6b4423, 0xa0522d, 0xd9b26f, 0xe8e1d5, 0x7a7a7a, 0x9b2335, 0x2b4c7e];

/** Small integer hash -> stable face features. */
function bits(seed: number): number {
  let h = (seed * 2654435761) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519) >>> 0;
  return (h ^ (h >>> 13)) >>> 0;
}

const PARTS = ['legL', 'legR', 'torso', 'armL', 'armR', 'head', 'hat', 'gun', 'phone', 'eyeL', 'eyeR', 'brows', 'nose', 'mouth', 'hair', 'hairBack', 'beard', 'glasses', 'wound0', 'wound1', 'wound2'] as const;
/** Wound marks drawn per person on the low-poly body (the latest ones). */
const LOW_WOUNDS = 3;
const WOUND_PARTS = ['wound0', 'wound1', 'wound2'] as const;
/** Wound colour: dark red, or a dark brown-grey with blood set to Reduced (settings.ts). */
let woundCol = 0x3d0609;
export function setWoundDarkLow(k: number): void {
  woundCol = new THREE.Color(0x3d0609).lerp(new THREE.Color(0x1c1a18), k * 0.85).getHex();
}
type Part = (typeof PARTS)[number];

export class PeopleRenderer {
  readonly group = new THREE.Group();
  private meshes = {} as Record<Part, THREE.InstancedMesh>;
  private count = 0;
  private m = new THREE.Matrix4();
  private base = new THREE.Matrix4();
  private local = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private c = new THREE.Color();
  private hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  private dz: LowDance = { roll: 0, lean: 0, aL: 0, aR: 0, zL: 0, zR: 0, legL: 0, legR: 0 };
  private hin: HurtIn = { leg: 0, limp: 0, arm: 0, torso: 0, head: false, run: 0, t: 0, seed: 0, gun: false, gunSide: 1, armsBusy: false };
  private ho = newHurtOut();
  private clock = 0;
  private lastNow = 0;
  /** This person's head: pitched forward (rad) and pushed forward with a hunch (m), for face(). */
  private headTilt = 0;
  private hz = 0;

  constructor(private readonly max = 160) {
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
    for (const p of PARTS) {
      const mat = p === 'phone' ? new THREE.MeshBasicMaterial({ color: 0x9fe8ff, toneMapped: false }) : material;
      const mesh = new THREE.InstancedMesh(BOX, mat, max);
      mesh.castShadow = p !== 'phone';
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.meshes[p] = mesh;
      this.group.add(mesh);
    }
  }

  begin(): void {
    this.count = 0;
    const now = performance.now() / 1000;
    this.clock += Math.min(0.1, Math.max(0, now - this.lastNow));
    this.lastNow = now;
  }

  private put(part: Part, i: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx: number, ry: number, rz: number, pivotY: number, color: number): void {
    // Rotate around a pivot at (x, pivotY, z) in body space, box hangs from it.
    this.e.set(rx, ry, rz);
    this.q.setFromEuler(this.e);
    this.local.compose(this.v.set(x, pivotY, z), this.q, this.s.set(1, 1, 1));
    this.m.makeTranslation(0, y - pivotY, 0);
    this.m.scale(this.s.set(sx, sy, sz));
    this.local.multiply(this.m);
    this.m.multiplyMatrices(this.base, this.local);
    this.meshes[part].setMatrixAt(i, this.m);
    this.meshes[part].setColorAt(i, this.c.setHex(color));
  }

  add(p: PersonDraw): void {
    if (this.count >= this.max) return;
    const i = this.count++;
    // Base transform: position + heading (+ falling over when dead).
    const knocked = p.knock !== undefined;
    const fall = knocked ? Math.abs(p.knock!) : p.pose === 'dead' ? Math.min(1, p.deadTime * 3) : 0;
    const tip = knocked && p.knock! > 0 ? 1 : -1;
    const kneel = p.kneel ?? 0;
    // hit: the body jerks away along the shot (a leg hit sags), more as they weaken
    let leanX = 0, leanZ = 0, sag = 0;
    const w = p.wounds;
    if (w && p.hitAge !== undefined && p.hitAge < 0.7 && p.pose !== 'dead') {
      const t = p.hitAge;
      const k = (t / 0.08) * Math.exp(1 - t / 0.08) * (1 + 0.8 * w.sev);
      const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
      const hz = w.lastDX * fx + w.lastDZ * fz, hx = w.lastDX * fz - w.lastDZ * fx;
      const g = w.lastPart === 'head' ? 0.45 : w.lastPart === 'leg' ? 0.15 : w.lastPart === 'arm' ? 0.2 : 0.32;
      leanX = hz * g * k;
      leanZ = -hx * g * k;
      if (w.lastPart === 'leg') sag = 0.12 * k;
    }
    // a body on the ground hit again (a round, a blast: renderer.corpseHits): it jerks along the hit
    let jx = 0, jz = 0, jy = 0;
    if (w && p.hitAge !== undefined && p.hitAge < 0.5 && p.pose === 'dead' && !knocked && p.deadTime > 0.5) {
      const t = p.hitAge;
      const k = (t / 0.05) * Math.exp(1 - t / 0.05);
      jx = w.lastDX * 0.07 * k;
      jz = w.lastDZ * 0.07 * k;
      jy = 0.04 * k;
    }
    // wounds (hurtPose.ts; +x here is the person's left, own side +1, and the gun is in the +x hand)
    const alive = p.pose !== 'dead' && !knocked;
    const run = Math.min(1, Math.max(0, (p.speed - 2.2) / 1.5));
    const hin = this.hin;
    hin.leg = ownSide(p.hurtLeg);
    hin.limp = p.limp ?? 0;
    hin.arm = ownSide(p.hurtArm);
    hin.torso = p.hurtTorso ?? 0;
    hin.head = !!p.hurtHead;
    hin.run = run;
    const seed = (bits((p.face ?? 7) + 99) & 1023) / 1024;
    hin.t = this.clock + seed * 100;
    hin.seed = seed;
    hin.gun = p.gun;
    hin.armsBusy = (p.pose !== 'walk' && p.pose !== 'watch') || p.act !== undefined || (p.reload ?? -1) >= 0 || (p.handsUp ?? 0) > 0.001;
    const ho = hurtPose(hin, this.ho);
    const hurt = alive && ho.on;
    let th = p.phase * 2.2;
    let legK = 1;
    // a hurt leg: the body drops and leans over it each time it takes the weight (antalgic gait)
    const limp = alive ? (hurt && ho.limp > 0 ? ho.limp : p.limp ?? 0) : 0;
    if (limp > 0.01 && p.speed > 0.3) {
      if (hurt && ho.limp > 0) {
        // the hurt leg's stance hurried through (the phase runs faster while it's loaded: the box's -x
        // leg, their right, is loaded while cos(th) > 0), the hips dropping onto it, a hop off the good
        // one running, and it swings stiffer
        const r = ho.limpSide < 0 ? 1 : -1;
        th += r * legSeverity(limp) * 0.5 * Math.sin(th);
        const hurtOn = Math.max(0, r * Math.cos(th)), goodOn = Math.max(0, -r * Math.cos(th));
        const mv = Math.min(1, p.speed / 1.2);
        sag -= limpDip(hurtOn, goodOn, limp, run) * 2 * mv;
        leanZ -= ho.limpSide * 0.26 * limp * hurtOn * mv;
        legK = 0.7;
      } else {
        const on = Math.max(0, Math.sin(p.phase * 2.2));
        sag += limp * 0.1 * on;
        leanZ += limp * 0.16 * on * ((p.face ?? 7) % 2 ? 1 : -1);
      }
    }
    let px = p.x, pz = p.z;
    // Dancing (clubDance.ts) or sitting (the club's customers, you on the VIP sofa): the plain rig's version.
    const dz = this.dz;
    const dancing = alive && p.dance !== undefined && p.dance > 0;
    if (dancing) {
      lowDance(p.dance!, p.danceT ?? this.clock, seed, dz);
      leanZ += dz.roll;
      leanX += dz.lean;
    }
    const seated = alive && !dancing && p.seat === 1;
    if (seated) sag += 0.92 - 0.1;
    if (hurt) {
      leanZ -= ho.lean;
      px += Math.cos(p.heading) * ho.stagger;
      pz -= Math.sin(p.heading) * ho.stagger;
    }
    this.e.set(tip * fall * Math.PI / 2 + leanX, p.heading, leanZ, 'YXZ');
    this.q.setFromEuler(this.e);
    this.base.compose(this.v.set(px + jx, p.y + 0.06 + fall * 0.15 - sag + jy, pz + jz), this.q, this.s.set(1, 1, 1));

    // Vaulting: legs swung up and through, body leaning over, hands planted on the top.
    const vault = p.act === 'vault' ? Math.sin(Math.PI * Math.min(1, Math.max(0, p.actT ?? 0))) : 0;
    const swing = (p.pose === 'walk' || p.pose === 'aim' || p.pose === 'phone' ? Math.sin(th) * Math.min(1, p.speed / 4) * 0.7 : 0) * (1 - vault) * (1 - fall * (knocked ? 1 : 0)) * (1 - kneel) * (hurt ? ho.stride : 1);
    // hunched over a wound: the trunk bends at the hips, the shoulders and head come forward with it
    const hun = hurt ? ho.hunch * 0.8 : 0;
    const hz = 0.62 * Math.sin(hun);
    const hurtR = hurt && ho.limp > 0 && ho.limpSide < 0 ? legK : 1;
    const hurtL = hurt && ho.limp > 0 && ho.limpSide > 0 ? legK : 1;
    // getting up: knees under them (the cower crouch), one leg first
    const crouch = p.pose === 'cower' ? -0.35 : -0.35 * kneel;
    const legBend = p.pose === 'cower' ? -1.2 : -1.3 * kneel;
    const hip = 0.92 + crouch;
    const seatLeg = seated ? -1.45 : 0;
    // the private dance's swimsuit: skin with two bands in her colour (the hat's and the gun's boxes: no
    // hat or gun on her, so no new draws)
    const swim = p.wear === 'bikini' && p.hat === null && !p.gun;
    const limbCol = swim ? p.skin : p.pants;
    const trunkCol = swim ? p.skin : p.shirt;
    const trunkRx = (p.pose === 'cower' ? 0.3 : vault * 0.35) + hun;
    this.put('legL', i, -0.12, hip - 0.45, 0, 0.18, 0.9, 0.2, swing * hurtR + legBend - vault * 1.3 + seatLeg + (dancing ? dz.legR : 0), 0, 0, hip, limbCol);
    this.put('legR', i, 0.12, hip - 0.45, 0, 0.18, 0.9, 0.2, -swing * hurtL + legBend * 0.75 - vault * 1.1 + seatLeg + (dancing ? dz.legL : 0), 0, 0, hip, limbCol);
    this.put('torso', i, 0, hip + 0.34, 0, 0.5, 0.68, 0.28, trunkRx, 0, 0, hip, trunkCol);
    if (swim) {
      this.put('hat', i, 0, hip + 0.53, 0, 0.51, 0.1, 0.29, trunkRx, 0, 0, hip, p.shirt);
      this.put('gun', i, 0, hip + 0.03, 0, 0.51, 0.12, 0.29, trunkRx, 0, 0, hip, p.shirt);
    }
    const sh = hip + 0.62 * Math.cos(hun);
    // (aL is the -x arm, their right: hurtPose hand index 1; aR the +x arm, their left: index 0)
    let aL = -swing * 0.8 * (hurt ? ho.swing[1] : 1);
    let aR = swing * 0.8 * (hurt ? ho.swing[0] : 1);
    let zL = 0.05;
    let zR = -0.05;
    if (p.pose === 'aim') aR = -Math.PI / 2;
    if (p.pose === 'aim' && p.gunSize > 1.4) aL = -Math.PI / 2 + 0.3;
    if (p.pose === 'punch') aR = -Math.PI / 2 - 0.1;
    if (p.pose === 'cower') {
      aL = -Math.PI + 0.2;
      aR = -Math.PI + 0.2;
      zL = 0.3;
      zR = -0.3;
    }
    if (p.pose === 'phone') aR = -2.6;
    if (p.pose === 'watch') {
      aL = -0.3;
      aR = -0.3;
    }
    if (vault > 0) {
      aL = -0.55 * vault;
      aR = -0.55 * vault;
    }
    if (dancing) {
      // (the box's -x arm is their right: lowDance's aL)
      aL = dz.aL;
      aR = dz.aR;
      zL = dz.zL;
      zR = dz.zR;
    } else if (seated) {
      aL = -0.5;
      aR = -0.5;
    }
    if (knocked) {
      // on the way down the arms fly out to break the fall; lying, sprawled; getting up, they push
      // the chest off the ground (on their front) or prop them up behind (on their back)
      const brace = tip > 0 ? -1.5 : -2.4;
      const k = Math.min(1, fall * 1.6);
      aL += (brace - aL) * k;
      aR += (brace + 0.25 - aR) * k;
      zL += (0.35 - zL) * k;
      zR += (-0.45 - zR) * k;
    }
    // Reloading: the gun held in front, angled down; the off hand down to the belt for a fresh
    // magazine (drawn in it on the way), up to the gun to seat it, and a rack; a pump gun shell by
    // shell, a revolver muzzle up to dump the empties first.
    const rl = p.gun && p.pose !== 'dead' ? (p.reload ?? -1) : -1;
    let magIn = false;
    if (rl >= 0) {
      const cyl = p.reloadKind === 'cyl';
      const shell = p.reloadKind === 'shell';
      const inK = Math.min(1, rl / 0.08, (1 - rl) / 0.08);
      aR += (-1.15 - aR) * inK;
      if (cyl) aR += (-2.3 + 1.15) * Math.max(0, Math.min(1, (rl - 0.05) / 0.08, (0.35 - rl) / 0.08));
      zR += (-0.25 - zR) * inK;
      // off hand: 0 = at the gun, 1 = down at the belt
      const belt = shell ? 1 - Math.max(0, Math.min(1, (rl - 0.3) / 0.25, (0.95 - rl) / 0.25)) : cyl ? Math.max(0, Math.min(1, (rl - 0.3) / 0.15, (0.75 - rl) / 0.15)) : Math.max(0, Math.min(1, (rl - 0.1) / 0.15, (0.6 - rl) / 0.15));
      const rack = shell || cyl ? 0 : Math.max(0, Math.min(1, (rl - 0.8) / 0.06, (1 - rl) / 0.06));
      aL = -1.2 * (1 - belt) + 0.1 * belt - rack * 0.25;
      zL = 0.42 * (1 - belt) - 0.05 * belt;
      magIn = shell ? rl < 0.65 : cyl ? rl > 0.4 && rl < 0.8 : rl > 0.22 && rl < 0.66;
    }
    const hu = p.handsUp ?? 0;
    if (hu > 0.001) {
      // Hands up by the head, a little forward, elbows out (surrendering).
      aL += (-Math.PI + 0.32 - aL) * hu;
      aR += (-Math.PI + 0.32 - aR) * hu;
      zL += (-0.42 - zL) * hu;
      zR += (0.42 - zR) * hu;
    }
    // the gun's arm hurt: the whole pose mirrored, the gun in the other hand
    const mir = hurt && p.gun && ho.gunSide < 0;
    if (mir) {
      const a = aL, z = zL;
      aL = aR;
      zL = -zR;
      aR = a;
      zR = -z;
    }
    let headW = 0;
    if (hurt && !hin.armsBusy) {
      // the wounded's hands (own side: 0 = left = the +x arm aR, 1 = right = the -x arm aL): an arm angle
      // (x, - forward) and how far in across the body, blended in by the job's weight
      for (let k = 0; k < 2; k++) {
        const job = ho.hand[k];
        let w = ho.handW[k];
        let ta = 0, tz = 0;
        if (job === Hand.Hurt) {
          // hanging still (w 0) .. held in across the belly (w 1)
          ta = 0.03 + (-0.6 - 0.03) * w;
          tz = 0.02 + (0.7 - 0.02) * w;
          w = 1;
        } else if (job === Hand.Thigh) {
          ta = -0.2;
          tz = 0.22;
        } else if (job === Hand.Side) {
          ta = -0.3;
          tz = 0.4;
        } else if (job === Hand.Clutch) {
          // holding the hurt arm: its elbow while it hangs, the forearm once it's held in
          const c = ho.handW[1 - k];
          ta = -0.5 + (-0.6 + 0.5) * c;
          tz = 0.95 + (0.6 - 0.95) * c;
        } else w = 0;
        const hw = ho.headSide === (k === 0 ? 1 : -1) ? ho.headW : 0;
        if (hw > 0.001) {
          // a hand up to the head now and then
          if (w < 0.001) {
            ta = -2.6;
            tz = 0.55;
          } else {
            ta += (-2.6 - ta) * hw;
            tz += (0.55 - tz) * hw;
          }
          w += (1 - w) * hw;
          headW = hw;
        }
        if (w < 0.001) continue;
        if (k === 0) {
          aR += (ta - aR) * w;
          zR += (-tz - zR) * w;
        } else {
          aL += (ta - aL) * w;
          zL += (tz - zL) * w;
        }
      }
    }
    this.hz = hz;
    this.headTilt = (p.pose === 'cower' ? 0.3 : 0) + (hurt ? ho.headDrop + headW * 0.25 - hun * 0.4 : 0);
    this.put('armL', i, -0.33, sh - 0.3, hz, 0.14, 0.62, 0.16, aL, 0, zL, sh, trunkCol);
    this.put('armR', i, 0.33, sh - 0.3, hz, 0.14, 0.62, 0.16, aR, 0, zR, sh, trunkCol);
    // Hands (skin) are approximated by the head colour on the arm tips: keep it simple.
    this.put('head', i, 0, sh + 0.24, hz, 0.3, 0.32, 0.3, this.headTilt, 0, 0, sh, p.skin);
    if (p.hat !== null) this.put('hat', i, 0, sh + 0.45, 0.04 + hz, 0.34, 0.1, 0.38, 0, 0, 0, sh, p.hat);
    else if (!swim) this.meshes.hat.setMatrixAt(i, this.hidden);
    this.face(i, p, sh);
    const gx = mir ? -0.33 : 0.33, ga = mir ? aL : aR, gz = mir ? zL : zR;
    if (p.gun) {
      // Gun sits at the end of the gun arm (+x; -x when that arm is hurt).
      const len = 0.25 + p.gunSize * 0.22;
      this.put('gun', i, gx, sh - 0.62 - len / 2 + 0.1, hz, 0.08, len, 0.14, ga, 0, gz, sh, 0x1b1b1f);
    } else if (!swim) this.meshes.gun.setMatrixAt(i, this.hidden);
    if (p.pose === 'phone') this.put('phone', i, 0.33, sh - 0.66, hz, 0.1, 0.16, 0.04, aR, 0, zR, sh, 0x9fe8ff);
    // (the phone's box doubles as the fresh magazine / shell / speed loader in the off hand)
    else if (magIn) this.put('phone', i, -gx, sh - 0.68, 0.02 + hz, 0.06, p.reloadKind === 'mag' ? 0.16 : 0.06, 0.05, mir ? aR : aL, 0, mir ? zR : zL, sh, 0x15151a);
    else this.meshes.phone.setMatrixAt(i, this.hidden);
    // wounds: a dark stain on the trunk or head, a dark band round an arm or leg
    for (let j = 0; j < LOW_WOUNDS; j++) {
      const part = WOUND_PARTS[j];
      const n = w ? w.n : 0;
      if (j >= Math.min(n, WOUND_SLOTS) || !w) {
        this.meshes[part].setMatrixAt(i, this.hidden);
        continue;
      }
      const wd = w.w[(n - 1 - j + WOUND_SLOTS * 4) % WOUND_SLOTS];
      const sa = Math.sin(wd.ang), ca = Math.cos(wd.ang);
      const col = woundCol;
      if (wd.part === 'torso') {
        const y = hip + 0.12 + wd.u * 0.45;
        this.put(part, i, sa * 0.252, y, ca * 0.142 + (y - hip) * Math.sin(hun), 0.13, 0.13, 0.03, (p.pose === 'cower' ? 0.3 : 0) + hun, wd.ang, 0, y, col);
      } else if (wd.part === 'head') {
        const y = sh + 0.27;
        this.put(part, i, sa * 0.152, y, ca * 0.152 + hz, 0.09, 0.09, 0.03, 0, wd.ang, 0, y, col);
      } else if (wd.part === 'arm') {
        const left = wd.side > 0;
        this.put(part, i, left ? 0.33 : -0.33, sh - 0.12 - wd.u * 0.4, hz, 0.152, 0.08, 0.172, left ? aR : aL, 0, left ? zR : zL, sh, col);
      } else {
        const left = wd.side > 0;
        this.put(part, i, left ? 0.12 : -0.12, hip - 0.15 - wd.u * 0.6, 0, 0.192, 0.09, 0.212, (left ? -swing * hurtL + legBend * 0.75 : swing * hurtR + legBend), 0, 0, hip, col);
      }
    }
  }

  /** Eyes, brows, nose, mouth, hair, beard and glasses, all from the face seed. */
  private face(i: number, p: PersonDraw, sh: number): void {
    const b = bits(p.face ?? 7);
    const tilt = this.headTilt;
    const hz = this.hz;
    const hy = sh + 0.24; // head centre
    const fz = 0.152 + hz; // front of the head
    const hide = (...parts: Part[]) => {
      for (const q of parts) this.meshes[q].setMatrixAt(i, this.hidden);
    };
    if (p.pose === 'dead' && p.deadTime > 0.5) {
      // Eyes closed.
      hide('eyeL', 'eyeR');
    } else {
      const spread = 0.06 + ((b >> 0) & 3) * 0.008;
      const eye = 0.035 + ((b >> 2) & 1) * 0.012;
      this.put('eyeL', i, -spread, hy + 0.03, fz, eye, eye, 0.01, tilt, 0, 0, sh, 0x101014);
      this.put('eyeR', i, spread, hy + 0.03, fz, eye, eye, 0.01, tilt, 0, 0, sh, 0x101014);
    }
    // Brows: neutral, angry (angled in) or raised.
    const browMood = (b >> 3) % 3;
    const hair = HAIR[(b >> 5) % HAIR.length];
    const browCol = (b >> 9) & 1 ? hair : 0x2a1d14;
    this.put('brows', i, 0, hy + 0.085 + (browMood === 2 ? 0.015 : 0), fz + 0.004, 0.2, 0.022 + ((b >> 10) & 1) * 0.012, 0.012, tilt, 0, browMood === 1 ? 0 : 0, sh, browCol);
    // Nose.
    const nose = 0.04 + ((b >> 11) & 3) * 0.012;
    this.put('nose', i, 0, hy - 0.015, fz + 0.012, nose * 0.8, nose, 0.035, tilt, 0, 0, sh, p.skin);
    // Mouth: smile, flat or frown (a little wider or narrower).
    const mood = (b >> 13) % 3;
    const mw = 0.08 + ((b >> 15) & 3) * 0.015;
    this.put('mouth', i, 0, hy - 0.085 + (mood === 0 ? 0.005 : mood === 2 ? -0.005 : 0), fz + 0.002, mw, 0.018, 0.01, tilt, 0, mood === 0 ? 0.12 : mood === 2 ? -0.12 : 0, sh, 0x5a1f1f);
    // Hair: bald, short, long, bun or big afro (hidden under a hat).
    const style = (b >> 17) % 5;
    if (p.hat !== null || style === 0) hide('hair', 'hairBack');
    else {
      const top = style === 4 ? 0.14 : 0.07;
      const wide = style === 4 ? 0.4 : 0.33;
      this.put('hair', i, 0, hy + 0.15 + top / 2 - 0.02, -0.01 + hz, wide, top, wide, tilt, 0, 0, sh, hair);
      if (style === 2) this.put('hairBack', i, 0, hy - 0.05, -0.12 + hz, 0.32, 0.36, 0.1, tilt, 0, 0, sh, hair);
      else if (style === 3) this.put('hairBack', i, 0, hy + 0.17, -0.16 + hz, 0.12, 0.12, 0.12, tilt, 0, 0, sh, hair);
      else hide('hairBack');
    }
    // Beards on some, glasses on fewer.
    // (beards on men only: the same sex as their voice and name, core/personTraits.ts)
    if ((b >> 20) % 4 === 0 && sexOfFace(p.face ?? 7, p.hat === 0x0b1640) === 0) this.put('beard', i, 0, hy - 0.1, fz - 0.01, 0.28, 0.1, 0.04, tilt, 0, 0, sh, hair);
    else hide('beard');
    if ((b >> 22) % 6 === 0) this.put('glasses', i, 0, hy + 0.03, fz + 0.012, 0.24, 0.06, 0.01, tilt, 0, 0, sh, 0x0e0e12);
    else hide('glasses');
  }

  end(): void {
    for (const p of PARTS) {
      const mesh = this.meshes[p];
      mesh.count = this.count;
      uploadPrefix(mesh.instanceMatrix, this.count);
      uploadPrefix(mesh.instanceColor, this.count);
    }
  }
}
