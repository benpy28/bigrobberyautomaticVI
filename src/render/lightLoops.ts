/**
 * Shader compile time: point and spot lights in a real loop instead of three's unrolled copies.
 *
 * three unrolls its light loops (`#pragma unroll_loop_start`): every lit program carries one full copy
 * of the lighting maths (`RE_Direct`: GGX, Fresnel, clear coat...) per point and per spot light. The
 * light count is kept constant (pooled lights at intensity 0), so that is 2 + 5 copies on High and
 * 17 + 7 on Ultra in each of ~200 programs. Chrome on Windows turns every program into HLSL for the
 * D3D compiler, which inlines and optimises every copy, and its time grows faster than the code does:
 * the copies were most of the minute the loading screen spent compiling.
 *
 * Without shadows or spot-light maps on those lights (none here: only the sun casts shadows), nothing
 * in the loop body needs a constant index, so the copies become one loop. Its first index is a uniform
 * that is never set (GL starts every uniform at 0), so no compiler can unroll it again: same lights,
 * same maths, same order, one copy. The shadowed / mapped variants keep three's code under `#else`.
 *
 * Renderer-only. `loopedLights` is pure (tests/lightLoops.test.ts); `installLightLoops` patches three's
 * chunks once and must run before any material compiles or any module copies the chunk
 * (interiorsHD.ts reads it at load): main.ts imports this module first.
 */
import * as THREE from 'three';

/** A uniform no one sets: 0 in every program, but unknown to the shader compiler. */
export const LOOP_START = 'lightLoopStart';
export const LOOP_START_DECL = `uniform int ${LOOP_START}; // never set: 0 (stops the compiler unrolling light loops)`;

const RE_DIRECT = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';

const POINT_LOOP = `
	for ( int i = ${LOOP_START}; i < NUM_POINT_LIGHTS; i ++ ) {

		pointLight = pointLights[ i ];

		getPointLightInfo( pointLight, geometryPosition, directLight );

		${RE_DIRECT}

	}
`;

const SPOT_LOOP = `
	for ( int i = ${LOOP_START}; i < NUM_SPOT_LIGHTS; i ++ ) {

		spotLight = spotLights[ i ];

		getSpotLightInfo( spotLight, geometryPosition, directLight );

		${RE_DIRECT}

	}
`;

/** The unrolled block (pragma to pragma) whose loop runs to `count`, or null. */
function unrolledBlock(src: string, count: string): { start: number; end: number } | null {
  const head = src.indexOf(`for ( int i = 0; i < ${count}; i ++ ) {`);
  if (head < 0) return null;
  const start = src.lastIndexOf('#pragma unroll_loop_start', head);
  const endTag = '#pragma unroll_loop_end';
  const end = src.indexOf(endTag, head);
  if (start < 0 || end < 0) return null;
  return { start, end: end + endTag.length };
}

/**
 * three's `lights_fragment_begin` with the point and spot light loops as real loops whenever those
 * lights carry no shadows (and the spots no light maps). Returns the chunk unchanged if its layout
 * isn't the one this was written for.
 */
export function loopedLights(chunk: string): string {
  let out = chunk;
  const point = unrolledBlock(out, 'NUM_POINT_LIGHTS');
  if (point) {
    const orig = out.slice(point.start, point.end);
    out =
      out.slice(0, point.start) +
      `#if !( defined( USE_SHADOWMAP ) && NUM_POINT_LIGHT_SHADOWS > 0 )\n${POINT_LOOP}\n\t#else\n\t${orig}\n\t#endif` +
      out.slice(point.end);
  }
  const spot = unrolledBlock(out, 'NUM_SPOT_LIGHTS');
  if (spot) {
    const orig = out.slice(spot.start, spot.end);
    out =
      out.slice(0, spot.start) +
      `#if NUM_SPOT_LIGHT_MAPS == 0 && !( defined( USE_SHADOWMAP ) && NUM_SPOT_LIGHT_SHADOWS > 0 )\n${SPOT_LOOP}\n\t#else\n\t${orig}\n\t#endif` +
      out.slice(spot.end);
  }
  return out;
}

let installed = false;

/** Patch three's chunks (once). */
export function installLightLoops(): void {
  if (installed) return;
  installed = true;
  const C = THREE.ShaderChunk as unknown as Record<string, string>;
  const looped = loopedLights(C.lights_fragment_begin);
  if (looped === C.lights_fragment_begin) return;
  C.lights_fragment_begin = looped;
  C.lights_pars_begin = `${LOOP_START_DECL}\n${C.lights_pars_begin}`;
}

installLightLoops();
