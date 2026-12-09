/**
 * Beach sand, procedural and in world space (no textures, so no tiling), shared by the Ultra ground
 * shader (groundShader.ts gSand) and the High ground (terrainMesh.ts sandLiteMaterial). Render-only.
 *
 * `sandSurface(p, d, fw, wet)`: p = world xz, d = metres inland from the waterline, fw = the pixel's
 * footprint in metres (everything finer than a pixel fades to its average, so nothing shimmers).
 *
 * - Grain: fine salt-and-pepper (pale quartz, warm feldspar, dark mineral grains), a micro bump, and
 *   sparkle: a few grains are tilted, smooth facets that catch the sun at a glancing angle.
 * - Wind ripples on the dry sand (~14 cm, asymmetric, warped, patchy, darker heavy grains in the
 *   troughs), finer water ripples on the damp sand, parallel to the shore.
 * - Disturbance: trampled patches along loose paths (footprint dents with a pushed-up rim; ripples
 *   wiped out there), and the odd pair of tyre ruts from the lifeguard truck.
 * - Dry pale sand grading to damp, darker sand towards the water, a glossy wet strip at the waterline
 *   with swash lines (the last waves' reach), a wrack line of dried seaweed higher up.
 * - Specks: shells, pebbles and strands of dried seaweed, denser at the wrack line.
 * - Dunes: a gentle low-frequency undulation in the normal, flattening towards the water.
 */

/** Metres from `coastX(z)` back to where the water's edge is drawn (the shore slopes under the bay). */
export const SAND_WATERLINE = 5.4;

export const SAND_GLSL = /* glsl */ `
struct SandOut { vec3 col; float rough; float h; vec2 tilt; };

float sHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec2 sHash2(vec2 p) { return vec2(sHash(p), sHash(p + vec2(41.0, 289.0))); }
float sNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(sHash(i), sHash(i + vec2(1.0, 0.0)), u.x), mix(sHash(i + vec2(0.0, 1.0)), sHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
// fw: the pixel footprint in the noise's own units (one unit = one cell).
float sNoiseAA(vec2 p, float fw) { return mix(sNoise(p), 0.5, smoothstep(0.25, 0.7, fw)); }
float sFbm(vec2 p, float fw) {
  float a = 0.5, s = 0.0, n = 0.0;
  for (int i = 0; i < 4; i++) {
    s += a * sNoiseAA(p, fw);
    n += a;
    p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3;
    fw *= 2.0;
    a *= 0.5;
  }
  return s / n;
}
// Fade for detail of size 'size' (m) seen through a pixel of 'fw' (m): 1 sharp .. 0 gone.
float sVis(float size, float fw) { return 1.0 - smoothstep(0.35 * size, 0.9 * size, fw); }

SandOut sandSurface(vec2 p, float d, float fw, float wet) {
  SandOut o;
  o.tilt = vec2(0.0);
  // ---- zones: the water's edge wanders a little, the damp band with it
  float edgeN = sNoise(vec2(p.y * 0.045, 3.1)) - 0.5;
  float dd = d + edgeN * 3.0 + (sNoise(p * 0.11) - 0.5) * 1.6;
  // the swell runs a few metres up the flat sand: a glossy wet strip there
  float sheen = 1.0 - smoothstep(2.0, 5.5, dd);
  // damp below the high-water mark (a fairly crisp line where the pale dry sand starts), darker downhill
  float hw = 9.0 + 4.0 * sNoise(vec2(p.y * 0.03, 1.0)) + 1.2 * sNoise(p * 0.35);
  float damp = 1.0 - smoothstep(hw - 1.2, hw + 0.6, dd);
  float dry = 1.0 - damp;
  float upper = smoothstep(18.0, 45.0, d);                    // the soft upper beach (dunes, most trampling)

  // ---- colour: pale dry sand, darker and a touch richer when damp
  float big = sFbm(p * 0.045, fw * 0.045);
  float mid = sFbm(p * 0.6 + 4.0, fw * 0.6);
  // wind streaks: drifts of paler, finer sand drawn out along the wind
  vec2 wdir = vec2(0.93, 0.36);
  vec2 sp2 = vec2(dot(p, wdir), dot(p, vec2(-wdir.y, wdir.x)));
  float streak = sFbm(sp2 * vec2(0.06, 0.5) + 2.0, fw * 0.5);
  vec3 dryC = mix(vec3(0.46, 0.36, 0.23), vec3(0.64, 0.52, 0.34), smoothstep(0.3, 0.7, big));
  dryC = mix(dryC, vec3(0.7, 0.6, 0.43), smoothstep(0.5, 0.72, streak) * 0.6);
  dryC = mix(dryC, vec3(0.47, 0.41, 0.32), smoothstep(0.55, 0.8, mid) * 0.4); // greyer drifts
  float toWater = 1.0 - smoothstep(1.0, hw, dd);
  vec3 dampC = mix(vec3(0.36, 0.29, 0.19), vec3(0.26, 0.205, 0.135), toWater) * (0.92 + 0.16 * big);
  vec3 wetC = vec3(0.17, 0.14, 0.095);
  vec3 c = mix(dryC, dampC, damp);
  // the high-water mark itself: a faint darker rim where the last tide dried
  c *= 1.0 - 0.08 * (1.0 - smoothstep(0.0, 0.5 + fw, abs(dd - hw + 0.3)));
  c = mix(c, wetC, sheen);
  c *= 0.93 + 0.14 * mid;

  // ---- dunes: a gentle undulation, flattening towards the water
  float dune = sFbm(p * 0.03 + 11.0, fw * 0.03);
  float h = (dune - 0.5) * 1.4 * (0.25 + 0.75 * upper) * dry;
  h += (sNoiseAA(p * 0.17 + 2.0, fw * 0.17) - 0.5) * 0.08 * dry;

  // ---- wind ripples (dry) and water ripples (damp)
  float wv = sFbm(p * 0.09 + 5.0, fw * 0.09);
  vec2 wd = normalize(vec2(0.93, 0.36));
  float ph = dot(p, wd) * (6.2831 / 0.14) + wv * 18.0 + (sNoise(p * 0.8) - 0.5) * 2.0;
  float saw = fract(ph / 6.2831);
  float prof = saw < 0.7 ? saw / 0.7 : (1.0 - saw) / 0.3;     // gentle stoss, steep lee
  prof = prof * prof * (3.0 - 2.0 * prof);
  float rPatch = smoothstep(0.38, 0.62, sFbm(p * 0.07 + 9.0, fw * 0.07));
  float tram = smoothstep(0.45, 0.7, sFbm(p * vec2(0.05, 0.16) + 1.7, fw * 0.16)) * (0.35 + 0.65 * upper);
  float ripA = rPatch * dry * (1.0 - tram);
  float rv = sVis(0.14, fw);
  h += (prof - 0.5) * 0.009 * ripA * rv;
  // heavy dark grains settle in the troughs: visible as faint banding well past where the bump fades
  c *= 1.0 - 0.09 * ripA * (1.0 - prof) * sVis(0.07, fw * 0.5);
  float ph2 = p.x * (6.2831 / 0.075) + sNoise(p * vec2(0.3, 0.9)) * 9.0 + sNoise(p * 2.0) * 1.5;
  float wr = 0.5 + 0.5 * sin(ph2);
  float wrA = damp * (1.0 - sheen) * smoothstep(0.3, 0.6, sNoise(p * 0.12 + 3.0));
  h += (wr - 0.5) * 0.004 * wrA * sVis(0.075, fw);
  c *= 1.0 - 0.05 * wrA * (1.0 - wr) * sVis(0.04, fw * 0.5);

  // ---- swash lines: the reach of the last waves, a thin dark line with a pale froth edge
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    float at = 1.1 + fk * 1.6 + (sNoise(vec2(p.y * (0.07 + 0.03 * fk), fk * 7.0)) - 0.5) * 2.4;
    float bw = max(0.05, fw * 0.7);
    float line = 1.0 - smoothstep(0.0, bw, abs(dd - at));
    float froth = 1.0 - smoothstep(0.0, bw * 1.5, abs(dd - at - 0.12));
    // thin lines: gone once a pixel is wider than they are (they broke into dotted rows far off)
    float keep = smoothstep(0.25, 0.55, sNoise(vec2(p.y * 0.18, fk * 3.0))) * sVis(0.12, fw);
    c *= 1.0 - 0.22 * line * keep;
    c = mix(c, vec3(0.42, 0.4, 0.36), 0.35 * froth * keep * (1.0 - fk * 0.25));
  }

  // ---- trampled: footprints along loose paths across the beach (people walk to and from the water)
  float fpA = tram * dry;
  if (fpA > 0.02) {
    vec2 gp = p * vec2(1.0 / 0.75, 1.0 / 0.55);
    vec2 ci = floor(gp - 0.5);
    float fpH = 0.0, fpRim = 0.0;
    for (int j = 0; j < 4; j++) {
      vec2 cc = ci + vec2(float(j & 1), float(j >> 1));
      vec2 r = sHash2(cc + 17.0);
      if (r.x > fpA * 1.2) continue;
      vec2 ctr = (cc + 0.2 + 0.6 * sHash2(cc + 3.0)) * vec2(0.75, 0.55);
      float ang = (sHash(cc + 9.0) - 0.5) * 1.4 + (sNoise(cc * 0.21) > 0.5 ? 3.1416 : 0.0);
      vec2 q = p - ctr;
      float ca = cos(ang), sa = sin(ang);
      q = vec2(ca * q.x - sa * q.y, sa * q.x + ca * q.y);   // q.x along the foot
      // heel and ball: a long dent, pinched at the arch, a little scuffed
      float w = mix(0.045, 0.055, smoothstep(-0.12, 0.08, q.x)) * (1.0 - 0.25 * exp(-q.x * q.x * 200.0));
      float e = length(vec2(q.x / 0.13, q.y / w));
      fpH += -(1.0 - smoothstep(0.55, 1.0, e)) * (0.6 + 0.4 * r.y);
      fpRim += smoothstep(0.85, 1.05, e) * (1.0 - smoothstep(1.05, 1.5, e));
    }
    float fv = sVis(0.1, fw);
    h += (fpH * 0.018 + fpRim * 0.006) * fv;
    c *= 1.0 + (fpH * 0.07 - fpRim * 0.02) * fv;
    // churned sand: lumpier and a shade darker, the average of the dents seen from afar
    c *= 1.0 - 0.12 * fpA * (1.0 - fv);
    h += (sNoiseAA(p * 9.0, fw * 9.0) - 0.5) * 0.006 * fpA;
  }
  // tyre ruts: the lifeguard truck's run along the upper beach, now and then
  {
    float lane = d - 24.0 - (sNoise(vec2(p.y * 0.012, 2.0)) - 0.5) * 14.0;
    float on = smoothstep(0.35, 0.5, sNoise(vec2(p.y * 0.006, 8.0)));
    float rut = 0.0;
    for (int k = 0; k < 2; k++) {
      float a = abs(lane + (float(k) - 0.5) * 1.7);
      rut = max(rut, 1.0 - smoothstep(0.1, 0.16 + fw, a));
    }
    rut *= on * dry;
    float tread = 0.5 + 0.5 * sin(p.y * 55.0 + lane * 4.0);
    h -= rut * (0.025 + 0.006 * tread * sVis(0.12, fw));
    c *= 1.0 - 0.05 * rut;
  }

  // ---- grain: salt-and-pepper, warm feldspar, dark mineral grains; a micro bump
  float g1 = sNoiseAA(p * 90.0, fw * 90.0);
  float g2 = sNoiseAA(p * 260.0 + 3.0, fw * 260.0);
  c *= 0.9 + 0.12 * g1 + 0.1 * g2;
  {
    vec2 gp = p * 140.0;
    vec2 gc = floor(gp);
    vec2 r = sHash2(gc);
    float in1 = 1.0 - smoothstep(0.25, 0.45, length(fract(gp) - 0.5));
    float gv = sVis(0.007, fw);
    c = mix(c, vec3(0.08, 0.07, 0.06), step(r.x, 0.06) * in1 * gv * 0.8);          // dark grains
    c = mix(c, vec3(0.62, 0.42, 0.3), step(0.93, r.x) * in1 * gv * 0.6);           // pink feldspar
    c = mix(c, vec3(0.75, 0.72, 0.66), step(0.4, r.y) * step(r.y, 0.47) * in1 * gv * 0.5); // clear quartz
  }
  h += (g1 - 0.5) * 0.0012 + (g2 - 0.5) * 0.0006;

  // ---- specks: shells, pebbles and dried seaweed, most at the wrack line
  float wrack = 1.0 - smoothstep(0.4, 1.6, abs(dd - hw - 1.5 - (sNoise(vec2(p.y * 0.05, 5.0)) - 0.5) * 3.0));
  float dens = 0.05 + 0.45 * wrack + 0.08 * damp;
  vec3 speckC = vec3(0.0);
  float speckA = 0.0;
  {
    vec2 sp = p * 4.0;               // 25 cm cells, one thing at most in each
    vec2 sc = floor(sp);
    vec2 r = sHash2(sc + 31.0);
    if (r.x < dens) {
      vec2 f = fract(sp) - 0.25 - 0.5 * sHash2(sc + 5.0);
      float ang = sHash(sc + 77.0) * 6.2831;
      float ca = cos(ang), sa = sin(ang);
      vec2 q = vec2(ca * f.x - sa * f.y, sa * f.x + ca * f.y) * 0.25; // metres
      float kind = sHash(sc + 13.0);
      float wk = wrack > 0.3 ? 0.6 : 0.06;  // share of seaweed
      if (kind < wk) {
        // dried seaweed: a thin dark wavy strand
        float y = q.y - 0.006 * sin(q.x * 30.0 + r.y * 6.0) - 0.15 * q.x * q.x / 0.05;
        float len = 0.03 + 0.06 * r.y;
        float th = (0.004 + 0.004 * sHash(sc + 8.0)) * (1.0 - 0.6 * abs(q.x) / len);
        float m = (1.0 - smoothstep(th * 0.5, th + fw * 0.5, abs(y))) * (1.0 - smoothstep(len - 0.01, len, abs(q.x)));
        speckC = mix(vec3(0.1, 0.075, 0.045), vec3(0.13, 0.12, 0.06), r.y) * (0.8 + 0.4 * sNoise(q * 300.0));
        speckA = m;
        h += m * 0.002;
      } else if (kind < wk + 0.3) {
        // a pebble: rounded, grey to brown
        float rr = 0.007 + 0.012 * r.y;
        float e = length(q / vec2(rr * 1.3, rr));
        float m = 1.0 - smoothstep(0.75, 1.0 + fw / rr, e);
        speckC = mix(vec3(0.16, 0.15, 0.14), vec3(0.26, 0.2, 0.15), sHash(sc + 2.0)) * (0.9 + 0.2 * (1.0 - e));
        speckA = m;
        h += m * sqrt(max(0.0, 1.0 - e * e)) * rr * 0.8;
      } else {
        // a shell: a pale fan with ribs, pink to white, sometimes broken
        float rr = 0.01 + 0.015 * r.y;
        float e = length(q / vec2(rr, rr * 0.8));
        float fan = step(-0.25 * rr, q.y);
        float ribs = 0.85 + 0.15 * sin(atan(q.x, q.y + rr * 0.4) * 14.0);
        float m = (1.0 - smoothstep(0.8, 1.0 + fw / rr, e)) * fan;
        speckC = mix(vec3(0.78, 0.74, 0.68), vec3(0.75, 0.6, 0.55), sHash(sc + 4.0)) * ribs;
        speckA = m;
        h += m * 0.003 * (1.0 - e);
      }
    }
  }
  float sv = sVis(0.02, fw);
  c = mix(c, speckC, speckA * sv);
  // from afar the wrack line reads as a faint dark drift of seaweed
  c *= 1.0 - 0.12 * wrack * (1.0 - sv);

  // ---- roughness: dry sand is very matte, damp less, the wet strip glossy
  float rough = mix(0.97, 0.7, damp);
  rough = mix(rough, 0.18, sheen);
  rough = mix(rough, 0.45, speckA * sv * step(0.6, speckC.r)); // shell lustre
  // ---- sparkle: a few grains are smooth tilted facets that flash in the sun at a glancing angle
  {
    vec2 gp = p * 110.0 + 0.37;
    vec2 gc = floor(gp);
    vec2 r = sHash2(gc + 101.0);
    float spk = step(r.x, 0.05) * (1.0 - smoothstep(0.2, 0.42, length(fract(gp) - 0.5))) * sVis(0.012, fw) * dry;
    o.tilt = (sHash2(gc + 7.0) - 0.5) * 1.3 * spk;
    rough = mix(rough, 0.16, spk);
  }

  // ---- rain: everything darker and smoother; the ripples and dents soften
  c *= mix(1.0, 0.62, wet * dry);
  rough = mix(rough, 0.45, wet * 0.7);
  o.col = c;
  o.rough = rough;
  o.h = h;
  return o;
}
`;
