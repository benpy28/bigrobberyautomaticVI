import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { LOOP_START, loopedLights } from '../src/render/lightLoops';

// three's chunk as shipped (importing lightLoops.ts patches ShaderChunk, so take it from three's source).
// @ts-expect-error: three's chunk source files have no type declarations
import ORIGINAL from 'three/src/renderers/shaders/ShaderChunk/lights_fragment_begin.glsl.js';

const count = (s: string, sub: string) => s.split(sub).length - 1;

describe('loopedLights', () => {
  const chunk = ORIGINAL as string;
  it('reads three as shipped', () => expect(chunk).toBeTruthy());

  const out = loopedLights(chunk);
  it('adds one real loop each for point and spot lights, starting at the never-set uniform', () => {
    expect(out).toContain(`for ( int i = ${LOOP_START}; i < NUM_POINT_LIGHTS; i ++ )`);
    expect(out).toContain(`for ( int i = ${LOOP_START}; i < NUM_SPOT_LIGHTS; i ++ )`);
    expect(out).toContain('#if !( defined( USE_SHADOWMAP ) && NUM_POINT_LIGHT_SHADOWS > 0 )');
    expect(out).toContain('#if NUM_SPOT_LIGHT_MAPS == 0 && !( defined( USE_SHADOWMAP ) && NUM_SPOT_LIGHT_SHADOWS > 0 )');
  });
  it("keeps three's unrolled code for shadowed / mapped lights and everything else as it was", () => {
    expect(count(out, '#pragma unroll_loop_start')).toBe(count(chunk, '#pragma unroll_loop_start'));
    expect(out).toContain('getPointLightInfo( pointLight, geometryPosition, directLight );');
    expect(out).toContain('#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )');
    expect(out.replace(/\s+/g, '').length).toBeGreaterThan(chunk.replace(/\s+/g, '').length);
    // three's unroll regex still matches every block (it runs over the expanded source)
    const unroll = /#pragma unroll_loop_start\s+for\s*\(\s*int\s+i\s*=\s*(\d+)\s*;\s*i\s*<\s*(\d+)\s*;\s*i\s*\+\+\s*\)\s*{([\s\S]+?)}\s+#pragma unroll_loop_end/g;
    expect(out.replace(/NUM_\w+/g, '3').match(unroll)?.length).toBe(chunk.replace(/NUM_\w+/g, '3').match(unroll)?.length);
  });
  it('leaves an unknown layout alone', () => {
    expect(loopedLights('void main() {}')).toBe('void main() {}');
  });
  it('is installed in ShaderChunk once, with the uniform declared', () => {
    const C = THREE.ShaderChunk as unknown as Record<string, string>;
    // (three's build strips the chunk's comments, so compare what the patch put in)
    expect(count(C.lights_fragment_begin, `for ( int i = ${LOOP_START};`)).toBe(2);
    expect(count(C.lights_fragment_begin, 'NUM_POINT_LIGHT_SHADOWS > 0 )')).toBe(count(out, 'NUM_POINT_LIGHT_SHADOWS > 0 )'));
    expect(count(C.lights_pars_begin, `uniform int ${LOOP_START};`)).toBe(1);
  });
});
