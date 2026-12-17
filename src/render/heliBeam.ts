import * as THREE from 'three';

/**
 * The helicopter searchlight's shaft of light (renderer only).
 *
 * One analytic volume: per pixel the view ray is cut against the cone (apex at the lamp, its axis to
 * the pool), and the light scattered along the stretch inside it is summed in a few samples: a soft
 * flat-topped profile across the width (no edge, no polygon facets), brightest by the lamp and fading
 * down the beam, drifting dust / haze noise, lit rain drops in the rain, and forward scattering
 * (looking up into the lamp is far brighter than seeing the beam side-on). The lamp's own glare (a hot
 * core, a halo and a veil over the view) is added while it points at the camera (`uBmFlare`).
 *
 * Ultra: summed in the post chain's light pass (`ultra.ts`), cut at the scene depth: the shaft ends
 * softly where it meets the ground, walls, cars and people, and seen from inside the beam the view
 * itself is in the lit air (no clipping). No mesh and no program of its own.
 * High / Low: the same function on a cone mesh (`beamMesh`), which only says which pixels to work on:
 * its front faces from outside, its back faces (depth test off) from inside; one small program.
 */
export function beamUniforms() {
  return {
    uBmOn: { value: 0 },
    uBmApex: { value: new THREE.Vector3() },
    uBmAxis: { value: new THREE.Vector3(0, -1, 0) },
    uBmTan: { value: 0.25 },
    uBmLen: { value: 100 },
    /** Nothing below this height is lit air (the mesh path: the pool's surface; Ultra: the depth does it). */
    uBmFloor: { value: -1e4 },
    uBmColor: { value: new THREE.Color(1, 0.95, 0.86) },
    uBmGain: { value: 1 },
    uBmRain: { value: 0 },
    uBmTime: { value: 0 },
    uBmFlare: { value: 0 },
  };
}
export type BeamUniforms = ReturnType<typeof beamUniforms>;

export const BEAM_GLSL = /* glsl */ `
uniform float uBmOn, uBmTan, uBmLen, uBmFloor, uBmGain, uBmRain, uBmTime, uBmFlare;
uniform vec3 uBmApex, uBmAxis, uBmColor;
float bmHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float bmNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(bmHash(i), bmHash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(bmHash(i + vec3(0.0, 1.0, 0.0)), bmHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
             mix(mix(bmHash(i + vec3(0.0, 0.0, 1.0)), bmHash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(bmHash(i + vec3(0.0, 1.0, 1.0)), bmHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
}
// The stretch of the ray (ro, unit rd) inside the cone, its length and the floor: x > y when none.
vec2 bmSpan(vec3 ro, vec3 rd) {
  float c2 = 1.0 / (1.0 + uBmTan * uBmTan);
  vec3 co = ro - uBmApex;
  float dv = dot(rd, uBmAxis);
  float cv = dot(co, uBmAxis);
  float a = dv * dv - c2;
  float b = dv * cv - c2 * dot(rd, co);
  float c = cv * cv - c2 * dot(co, co);
  float disc = b * b - a * c;
  vec2 s = vec2(1.0, -1.0);
  if (disc < 0.0 || abs(a) < 1e-6) {
    // never crosses the surface: wholly inside (on the lamp's side) or wholly outside
    if (c > 0.0 && cv > 0.0) s = vec2(-1e6, 1e6);
  } else {
    float q = sqrt(disc);
    float r1 = (-b - q) / a;
    float r2 = (-b + q) / a;
    float lo = min(r1, r2);
    float hi = max(r1, r2);
    if (a < 0.0) {
      // a chord between the roots (if it is on the lamp's side, not the mirror cone)
      if (cv + dv * 0.5 * (lo + hi) > 0.0) s = vec2(lo, hi);
    } else {
      // outside the roots: the half that is on the lamp's side
      if (cv + dv * (lo - 1.0) > 0.0) s = vec2(-1e6, lo);
      else if (cv + dv * (hi + 1.0) > 0.0) s = vec2(hi, 1e6);
    }
  }
  // its length: 0 <= h <= uBmLen along the axis
  if (abs(dv) > 1e-5) {
    float t0 = -cv / dv;
    float t1 = (uBmLen - cv) / dv;
    s = vec2(max(s.x, min(t0, t1)), min(s.y, max(t0, t1)));
  } else if (cv < 0.0 || cv > uBmLen) s = vec2(1.0, -1.0);
  // the floor
  if (rd.y < -1e-5) s.y = min(s.y, (uBmFloor - ro.y) / rd.y);
  else if (rd.y > 1e-5) s.x = max(s.x, (uBmFloor - ro.y) / rd.y);
  else if (ro.y < uBmFloor) s = vec2(1.0, -1.0);
  return s;
}
// Lit air at P (before the colour and gain).
float bmDens(vec3 P) {
  vec3 v = P - uBmApex;
  float h = max(dot(v, uBmAxis), 0.0);
  float r = length(v - uBmAxis * h);
  float q = r / max(h * uBmTan, 0.03);
  // flat top, soft shoulder (half brightness about at the sim's radius), nothing at the cone
  float radial = (1.0 - smoothstep(0.5, 1.0, q)) * (0.8 + 0.2 * (1.0 - q * q));
  // brightest by the lamp: the light spreads with the cone (a hot core in the first metres)
  float axial = pow(1.0 + h * 0.12, -1.9) + 0.8 * exp(-h * 0.6);
  // drifting dust and haze: slow lumps and a finer swirl, carried on the downwash and the wind
  vec3 w = P * 0.2 + vec3(uBmTime * 0.09, uBmTime * 0.16, uBmTime * 0.05);
  float n = bmNoise(w) * 0.62 + bmNoise(w * 2.9 + vec3(3.1, 1.7, 5.3)) * 0.38;
  float dust = 0.4 + 1.2 * n * n;
  // rain: drops falling through the light catch it as short bright streaks
  if (uBmRain > 0.0) {
    vec2 cell = floor(P.xz * 3.0);
    float ph = bmHash(vec3(cell, 7.7));
    float f = fract(P.y * 0.22 + uBmTime * 1.9 + ph * 17.0);
    dust += uBmRain * step(0.45, ph) * smoothstep(0.9, 0.96, f) * (1.0 - smoothstep(0.96, 1.0, f)) * 5.0;
  }
  return radial * axial * dust;
}
// The light the beam adds along the ray from ro (unit rd) up to tMax (the scene there); jit 0..1.
vec3 heliBeam(vec3 ro, vec3 rd, float tMax, float jit) {
  if (uBmOn < 0.5) return vec3(0.0);
  vec3 L = vec3(0.0);
  vec2 s = bmSpan(ro, rd);
  float ta = max(s.x, 0.0);
  float tb = min(s.y, tMax);
  if (tb > ta) {
    // samples packed towards whichever end is nearer the lamp (where the light changes fastest)
    float ha = dot(ro + rd * ta - uBmApex, uBmAxis);
    float hb = dot(ro + rd * tb - uBmApex, uBmAxis);
    bool toA = ha < hb;
    float span = tb - ta;
    float acc = 0.0;
    for (int i = 0; i < 10; i++) {
      float u = (float(i) + jit) / 10.0;
      float t = toA ? ta + span * u * u : tb - span * u * u;
      acc += bmDens(ro + rd * t) * 2.0 * u;
    }
    acc *= span / 10.0;
    // forward scattering (Henyey-Greenstein, g 0.6, half isotropic): into the lamp it blazes
    vec3 mid = ro + rd * mix(ta, tb, toA ? 0.1 : 0.9) - uBmApex;
    float ct = dot(-rd, normalize(mid));
    float hg = 0.64 / pow(1.36 - 1.2 * ct, 1.5);
    L = uBmColor * (acc * uBmGain * (0.5 + 0.5 * hg));
  }
  if (uBmFlare > 0.0) {
    // the lamp's glare: a hot core (only if nothing nearer hides the lens), a halo, a veil over the view
    vec3 toL = uBmApex - ro;
    float dA = length(toL);
    float a2 = max(0.0, 2.0 - 2.0 * dot(rd, toL / dA));
    float core = exp(-a2 * dA * dA * 40.0) * step(dA, tMax + 1.0);
    float ang = sqrt(a2);
    L += uBmColor * uBmFlare * (core * 30.0 + 0.5 * exp(-ang * 28.0) + 0.06 * exp(-ang * 4.0));
  }
  return L;
}
`;

/** The cone mesh for High / Low (unit cone: apex at the origin, 1 long down -Y, radius 1 at the end). */
export function beamMesh(u: BeamUniforms): THREE.Mesh {
  const geo = new THREE.ConeGeometry(1, 1, 48, 1, true).translate(0, -0.5, 0);
  const mat = new THREE.ShaderMaterial({
    name: 'heliBeam',
    uniforms: u,
    vertexShader: /* glsl */ `
      varying vec3 vW;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      ${BEAM_GLSL}
      uniform float uBmInside;
      varying vec3 vW;
      void main() {
        // each pixel once: the front faces from outside, the back faces from inside
        if (gl_FrontFacing == (uBmInside > 0.5)) discard;
        vec3 rd = normalize(vW - cameraPosition);
        float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        vec3 L = heliBeam(cameraPosition, rd, 1e5, jit);
        // (drawn straight to the screen: rolled off so the core doesn't clip to a flat disc)
        L = 1.0 - exp(-L);
        gl_FragColor = vec4(L, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  (mat.uniforms as Record<string, THREE.IUniform>).uBmInside = { value: 0 };
  const m = new THREE.Mesh(geo, mat);
  m.name = 'heliBeam';
  m.frustumCulled = false;
  m.renderOrder = 5;
  return m;
}
