/**
 * Metro entrances (renderer-only): a real stairwell going down under the pavement. The sim treats the
 * spot as flat pavement; the terrain mesh cuts the opening out (`METRO_HOLE`, terrainMesh.ts) and the
 * stairwell is a closed set of boxes below it: treads, tiled side walls, a soffit under the pavement, a
 * landing at the bottom that turns into a passage, handrails and a ceiling lamp. Every entrance is one
 * instanced batch (one draw for all of them).
 *
 * Local frame: x across (the opening is +-`HOLE_X`), z along (opening +-`HOLE_Z`), y up from the
 * pavement. You go in at +z and walk down towards -z, under the sign end.
 */
import * as THREE from 'three';

export const HOLE_X = 0.9;
export const HOLE_Z = 1.5;
/** The terrain inside the opening drops this far (below the stairwell's floor). */
export const HOLE_DEPTH = 3.4;
const RISE = 0.175;
const RUN = 0.29;
const STEPS = 17;
const FLOOR = -STEPS * RISE; // landing level (~ -2.98)
const BOTTOM = -3.25;
// Walls stop under the pavement: the drawn ground (4 m triangles) can sit a few cm under groundHeight,
// and wall tops 1 cm down showed through it as a pale slab across the entry.
const TOP = -0.08;
const CEIL = -0.36; // soffit underside, under the pavement
const STAIR_END = HOLE_Z - STEPS * RUN; // where the landing starts (~ -3.43)
const LANDING_END = STAIR_END - 1.7;
/** The landing lamp, local. */
export const METRO_LAMP: readonly [number, number, number] = [0, CEIL - 0.08, STAIR_END - 0.85];

/** Surface kinds (the Ultra shader's first per-instance value). */
export const enum StairKind {
  Plain = 0,
  Tile = 1,
  Tread = 2,
  Steel = 3,
  Lamp = 4,
}

export type StairAdd = (x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, kind: StairKind, rx?: number) => void;

/** Ambient fade on High / Low (baked per box): darker deeper and further under the pavement. */
export function stairFade(y: number, z: number, x = 0): number {
  const under = Math.max(0, -z - HOLE_Z) + Math.max(0, Math.abs(x) - HOLE_X - 0.1);
  return Math.max(0.12, (1 - 0.18 * Math.min(1, -y / 3)) * Math.exp(-0.42 * under));
}

/** Emit the stairwell's boxes (local coordinates) through `add`. `detail`: Ultra's nosings, tile bands, rail brackets. */
export function buildStairwell(add: StairAdd, detail: boolean): void {
  const T = 0.2; // wall thickness
  const wx = HOLE_X + T / 2;
  const TILE = 0xe9ebe6;
  const CONC = 0x8d8a84;
  // Treads: each a solid block down to the floor slab (no gaps to see through).
  for (let i = 1; i <= STEPS; i++) {
    const top = -i * RISE;
    const z0 = HOLE_Z - i * RUN;
    add(0, (top + BOTTOM) / 2, z0 + RUN / 2, HOLE_X * 2, top - BOTTOM, RUN, CONC, StairKind.Tread);
    // A contrasting nosing on each edge.
    if (detail) add(0, top + 0.004, z0 + RUN - 0.035, HOLE_X * 2 - 0.02, 0.012, 0.05, 0xb9a44c, StairKind.Plain);
  }
  // Landing and the passage floor.
  add(0, (FLOOR + BOTTOM) / 2, (STAIR_END + LANDING_END) / 2, HOLE_X * 2 + 0.02, FLOOR - BOTTOM, STAIR_END - LANDING_END, 0x77746f, StairKind.Tread);
  const PX0 = -HOLE_X;
  const PX1 = -4.6; // the passage runs off to -x and fades out
  const pz0 = LANDING_END + 0.15;
  const pz1 = STAIR_END - 0.15;
  add((PX0 + PX1) / 2, (FLOOR + BOTTOM) / 2, (pz0 + pz1) / 2, PX0 - PX1, FLOOR - BOTTOM, pz1 - pz0, 0x6d6a66, StairKind.Tread);
  // The side walls: the +x wall runs the whole way, the -x wall stops where the passage opens.
  const wallZ0 = LANDING_END - T;
  const wallZ1 = HOLE_Z + T;
  add(wx, (TOP + BOTTOM) / 2, (wallZ0 + wallZ1) / 2, T, TOP - BOTTOM, wallZ1 - wallZ0, TILE, StairKind.Tile);
  add(-wx, (TOP + BOTTOM) / 2, (pz1 + wallZ1) / 2, T, TOP - BOTTOM, wallZ1 - pz1, TILE, StairKind.Tile);
  add(-wx, (TOP + BOTTOM) / 2, (wallZ0 + pz0) / 2, T, TOP - BOTTOM, pz0 - wallZ0, TILE, StairKind.Tile);
  // Over the passage mouth.
  const ph = FLOOR + 2.25;
  add(-wx, (TOP + ph) / 2, (pz0 + pz1) / 2, T, TOP - ph, pz1 - pz0, TILE, StairKind.Tile);
  // The passage: its two walls, its ceiling, a dark far end.
  add((PX0 + PX1) / 2 - T / 2, (FLOOR + ph) / 2, pz0 - T / 2, PX0 - PX1 + T, ph - FLOOR + 0.02, T, TILE, StairKind.Tile);
  add((PX0 + PX1) / 2 - T / 2, (FLOOR + ph) / 2, pz1 + T / 2, PX0 - PX1 + T, ph - FLOOR + 0.02, T, TILE, StairKind.Tile);
  add((PX0 + PX1) / 2 - T / 2, ph + 0.1, (pz0 + pz1) / 2, PX0 - PX1 + T, 0.2, pz1 - pz0 + 2 * T, 0x9a9a96, StairKind.Plain);
  add(PX1 - T / 2, (FLOOR + ph) / 2, (pz0 + pz1) / 2, T, ph - FLOOR, pz1 - pz0, 0x1a1a1c, StairKind.Plain);
  // End walls: under the top step, and at the end of the landing.
  add(0, (TOP + BOTTOM) / 2, HOLE_Z + T / 2, HOLE_X * 2 + 2 * T, TOP - BOTTOM, T, CONC, StairKind.Plain);
  add(0, (TOP + BOTTOM) / 2, LANDING_END - T / 2, HOLE_X * 2 + 2 * T, TOP - BOTTOM, T, TILE, StairKind.Tile);
  // The soffit under the pavement, from the sign end of the opening to the end wall.
  add(0, (TOP + CEIL) / 2, (-HOLE_Z + LANDING_END) / 2, HOLE_X * 2 + 0.02, TOP - CEIL, -HOLE_Z - LANDING_END, 0xb5b3ad, StairKind.Plain);
  // Handrails along both walls, 0.9 m above the nosings, and the landing lamp.
  const a = Math.atan2(RISE, RUN);
  const len = Math.hypot(STAIR_END - HOLE_Z, FLOOR);
  for (const s of [-1, 1]) {
    add(s * (HOLE_X - 0.07), FLOOR / 2 + 0.9, (HOLE_Z + STAIR_END) / 2, 0.045, 0.045, len + 0.3, 0xb7bcc0, StairKind.Steel, -a);
    if (detail) {
      for (let k = 0.08; k < 1; k += 0.21) {
        const z = HOLE_Z + (STAIR_END - HOLE_Z) * k;
        const y = FLOOR * k + 0.9 - 0.06;
        add(s * (HOLE_X - 0.035), y, z, 0.07, 0.025, 0.025, 0xb7bcc0, StairKind.Steel);
      }
      // A dado band: darker tiles low on the wall.
      add(s * (HOLE_X - 0.004), FLOOR + 0.6, (STAIR_END + LANDING_END) / 2, 0.01, 0.12, STAIR_END - LANDING_END, 0x2f5d8a, StairKind.Plain);
    }
  }
  add(METRO_LAMP[0], METRO_LAMP[1] + 0.04, METRO_LAMP[2], 0.24, 0.06, 1.1, 0xfff2d6, StairKind.Lamp);
  if (detail) add(METRO_LAMP[0], METRO_LAMP[1] + 0.04, LANDING_END + 1.1, 0.24, 0.06, 0.7, 0xfff2d6, StairKind.Lamp);
}

/**
 * Ultra: the stairwell's one material. Per instance `aStair` = (kind, entrance x, entrance z, pavement y) in
 * world space. Subway tiles with grout on the walls, steel rails, a lamp that glows, ambient fading
 * into darkness under the pavement and down the passage, the landing lamp lighting the walls round it
 * (brighter at night). Levels are uniforms; one program.
 */
export function metroStairMaterial(uNight: { value: number }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uMSNight = uNight;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aStair;\nvarying vec4 vStair;\nvarying vec3 vMSWorld;\nvarying vec3 vMSNormal;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vStair = aStair;
        vMSWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        vMSNormal = normalize(mat3(modelMatrix * instanceMatrix) * objectNormal);`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uMSNight;\nvarying vec4 vStair;\nvarying vec3 vMSWorld;\nvarying vec3 vMSNormal;\nvec3 msAlbedo;\nfloat msFade;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          float kind = vStair.x;
          vec3 n = abs(vMSNormal);
          if (kind > 0.5 && kind < 1.5) {
            // Subway tiles, running bond, 15 x 7.5 cm, light grout.
            vec2 uv = n.x > 0.5 ? vMSWorld.zy : (n.z > 0.5 ? vMSWorld.xy : vMSWorld.xz);
            float row = floor(uv.y / 0.075);
            vec2 f = vec2(fract(uv.x / 0.15 + 0.5 * mod(row, 2.0)), fract(uv.y / 0.075));
            float g = min(min(f.x, 1.0 - f.x) * 0.15, min(f.y, 1.0 - f.y) * 0.075);
            float grout = 1.0 - smoothstep(0.002, 0.005, g);
            float h = fract(sin(dot(floor(vec2(uv.x / 0.15 + 0.5 * mod(row, 2.0), row)), vec2(12.9898, 78.233))) * 43758.5453);
            diffuseColor.rgb *= mix(0.94 + 0.06 * h, 0.62, grout);
          } else if (kind > 1.5 && kind < 2.5) {
            // Worn concrete: a little speckle.
            float h = fract(sin(dot(floor(vMSWorld.xz * 40.0), vec2(12.9898, 78.233))) * 43758.5453);
            diffuseColor.rgb *= 0.9 + 0.12 * h;
          }
          msAlbedo = diffuseColor.rgb;
          // Down here the sky barely reaches: darker deeper, and further under the pavement.
          vec2 loc = vMSWorld.xz - vStair.yz;
          float under = max(0.0, -loc.y - ${HOLE_Z.toFixed(3)}) + max(0.0, abs(loc.x) - ${(HOLE_X + 0.1).toFixed(3)});
          float depth = clamp((vStair.w - vMSWorld.y) / 3.0, 0.0, 1.0);
          msFade = kind > 3.5 ? 1.0 : max(0.05, (1.0 - 0.3 * depth) * exp(-0.55 * under));
          diffuseColor.rgb *= msFade;
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        if (vStair.x > 0.5 && vStair.x < 1.5) roughnessFactor = 0.28;
        else if (vStair.x > 2.5 && vStair.x < 3.5) roughnessFactor = 0.3;`,
      )
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nif (vStair.x > 2.5 && vStair.x < 3.5) metalnessFactor = 0.85;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          vec3 lamp = vec3(vStair.y + ${METRO_LAMP[0].toFixed(3)}, vStair.w + ${METRO_LAMP[1].toFixed(3)}, vStair.z + ${METRO_LAMP[2].toFixed(3)});
          vec3 dl = vMSWorld - lamp;
          float level = mix(0.5, 1.4, uMSNight);
          if (vStair.x > 3.5) totalEmissiveRadiance += vec3(1.0, 0.93, 0.8) * mix(2.0, 5.0, uMSNight);
          else totalEmissiveRadiance += msAlbedo * vec3(1.0, 0.86, 0.66) * level / (1.0 + dot(dl, dl) * 0.55);
        }`,
      );
  };
  m.customProgramCacheKey = () => 'metroStair';
  return m;
}
