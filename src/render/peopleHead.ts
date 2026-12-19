/**
 * Ultra / desktop High people: what the head shaders share (GLSL, render only).
 *
 * - The eyelids' opening (`pplLidOpen`): the same almond the sculpt cuts the lids along
 *   (peopleMesh.lidOpening), so the eyeball's paint (iris, the lid's shadow, the lash line) and the
 *   lid margin painted on the face line up with the geometry.
 * - Facial hair (`pplBeard`): where a man's beard grows and how thick it stands, by style (stubble,
 *   full, short boxed, goatee, moustache), in face-sculpt coordinates (`hp`: relative to the head's
 *   centre, the face below the eyes unwarped, divided by the head size). The vertex shader pushes the
 *   skin out by the thickness (a full beard has a silhouette), the fragment shader paints the hair.
 * - Eyeball centres in bind space (peopleMesh.eyeCentres).
 */
import { EYE_FWD, EYE_R, EYE_Y, FACE_BEND, LID } from './peopleMesh';

export const HEAD_GLSL = /* glsl */ `
// The lid edges (peopleMesh.lidUp / lidLo / lidOpening, from LID): u across (+ = outer corner), v up,
// both in eyeball radii
float pplLidUp(float u, float fem) {
  float k = u / ${LID.half.toFixed(3)};
  return (${LID.up.toFixed(3)} + ${LID.upF.toFixed(3)} * fem) * pow(max(0.0, 1.0 - k * k), 0.55) * (1.0 - 0.12 * k) + ${LID.mid.toFixed(3)} + ${LID.tilt.toFixed(3)} * k;
}
float pplLidLo(float u) {
  float k = u / ${LID.half.toFixed(3)};
  return -${LID.lo.toFixed(3)} * pow(max(0.0, 1.0 - k * k), 0.75) * (1.0 + 0.1 * k) + ${LID.mid.toFixed(3)} + ${LID.tilt.toFixed(3)} * k;
}
// < 0 inside the opening (scaled by 0.7, as the sculpt's)
float pplLidOpen(float u, float v, float fem) {
  return max(max(v - pplLidUp(u, fem), pplLidLo(u) - v), abs(u / ${LID.half.toFixed(3)}) - 1.0) * 0.7;
}
// bind-space eyeball centre for a head of size hs (x of the left eye; mirror for the right)
vec3 pplEyeC(float hs) {
  return vec3(0.032 * hs, 1.585 + (${EYE_Y} - 1.585) * hs, -0.01 + ${(0.0775 + EYE_FWD).toFixed(4)} * hs - ${FACE_BEND.toFixed(3)} * (0.032 * hs) * (0.032 * hs));
}
const float PPL_EYE_R = ${EYE_R};
// Beard style from the beard amount and the face seed: 0 none, 1 stubble, 2 full, 3 short boxed,
// 4 goatee with a moustache, 5 moustache
int pplBeardStyle(float beard, float seed) {
  if (beard < 0.1) return 0;
  if (beard < 0.45) return 1;
  float r = fract(seed * 13.71 + 0.37);
  return r < 0.42 ? 2 : r < 0.72 ? 3 : r < 0.9 ? 4 : 5;
}
// Coverage (0..1, soft edged, no noise) of a style at hp; ax = |hp.x|.
float pplBeardMask(vec3 hp, float ax, int st) {
  if (st == 0) return 0.0;
  // the lips are never covered
  float lips = (1.0 - smoothstep(0.022, 0.03, ax)) * (1.0 - smoothstep(0.004, 0.009, abs(hp.y + 0.0005)));
  // the moustache: the upper lip under the nose, its ends drooping past the corners of the mouth
  float tache = smoothstep(0.002, 0.007, hp.y + max(0.0, ax - 0.018) * 0.55) * (1.0 - smoothstep(0.024, 0.031, hp.y + max(0.0, ax - 0.01) * 0.45))
              * (1.0 - smoothstep(0.027, 0.034, ax + max(0.0, -hp.y) * 0.5)) * smoothstep(0.072, 0.086, hp.z);
  // the chin and the soul patch under the lower lip
  float chin = (1.0 - smoothstep(-0.009, -0.006, hp.y)) * smoothstep(-0.062, -0.05, hp.y) * (1.0 - smoothstep(0.026, 0.034, ax)) * smoothstep(0.0, 0.02, hp.z);
  float m = 0.0;
  if (st == 1 || st == 2 || st == 3) {
    // the cheek line: from the sideburn down to the corner of the mouth (higher on a full beard)
    float top = st == 3 ? mix(0.012, 0.055, smoothstep(0.03, 0.066, ax)) : mix(0.02, 0.07, smoothstep(0.03, 0.062, ax));
    float cheek = 1.0 - smoothstep(-0.008, 0.006, hp.y - top);
    // the neck line under the jaw (a full beard comes lower)
    float neck = smoothstep(st == 2 ? -0.078 : -0.07, st == 2 ? -0.062 : -0.056, hp.y - hp.z * 0.25);
    // the sideburns run up in front of the ears
    float side = smoothstep(0.058, 0.064, ax) * (1.0 - smoothstep(0.072, 0.079, ax)) * step(-0.012, hp.z) * (1.0 - smoothstep(0.085, 0.095, hp.y));
    float behind = 1.0 - smoothstep(-0.012, -0.004, -hp.z - (ax - 0.06) * 0.6) * step(0.06, ax);
    m = max(cheek * neck * behind, side);
    m = max(m, tache);
  } else if (st == 4) {
    m = max(tache, chin);
    // joined round the corners of the mouth
    m = max(m, (1.0 - smoothstep(0.026, 0.032, ax)) * smoothstep(-0.01, -0.004, hp.y) * (1.0 - smoothstep(0.004, 0.01, hp.y)) * smoothstep(0.02, 0.026, ax) * smoothstep(0.075, 0.088, hp.z));
  } else {
    m = tache;
  }
  return m * (1.0 - lips);
}
// How far a style stands off the skin (m) at full growth.
float pplBeardThick(int st, float beard) {
  return st == 2 ? 0.0025 + 0.003 * beard : st == 3 ? 0.0025 + 0.0015 * beard : st == 4 ? 0.0028 + 0.002 * beard : st == 5 ? 0.0022 : 0.0;
}
`;
