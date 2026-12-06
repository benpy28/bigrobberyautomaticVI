import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { describeProgramKey, materialLabel, objectPath, programFamilies } from '../src/render/shaderWatch';

describe('shader compile labels', () => {
  it('names a material by type, name and custom key', () => {
    const m = new THREE.MeshPhysicalMaterial();
    expect(materialLabel(m)).toBe('MeshPhysicalMaterial');
    m.name = 'paint';
    m.customProgramCacheKey = () => 'carpaint';
    expect(materialLabel(m)).toBe('MeshPhysicalMaterial:paint[carpaint]');
    expect(materialLabel(null)).toBe('?');
  });

  it('hides three default key (the onBeforeCompile source)', () => {
    const m = new THREE.MeshStandardMaterial();
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n// a long patch that is not a short key at all, really not');
    };
    m.customProgramCacheKey = () => m.onBeforeCompile.toString();
    expect(materialLabel(m)).toBe('MeshStandardMaterial[obc]');
  });

  it('gives the object path through named ancestors', () => {
    const root = new THREE.Group();
    root.name = 'vehicles';
    const car = new THREE.Group();
    car.name = 'car12';
    const anon = new THREE.Group();
    const body = new THREE.Mesh();
    root.add(car);
    car.add(anon);
    anon.add(body);
    expect(objectPath(body)).toBe('vehicles/car12/Mesh');
    body.name = 'body';
    expect(objectPath(body)).toBe('vehicles/car12/body');
    expect(objectPath(body, 1)).toBe('body');
    expect(objectPath(null)).toBe('?');
  });

  it('groups program keys into families and flags screen (tone-mapped) variants', () => {
    // Tails as three r187 builds them: ..., toneMapping, clipping, clipIntersection, depthPacking, mask, mask, output, custom.
    const tail = (tm: number, custom: string) => `0,0,${tm},0,0,0,8389651,8520707,srgb,${custom}`;
    const keys = [
      'physical,STANDARD,,highp,srgb,301,true,5,256,' + tail(4, 'carpaint'),
      'physical,STANDARD,,highp,srgb-linear,301,true,5,256,' + tail(0, 'carpaint'),
      'standard,highp,srgb-linear,301,true,5,256,false,' + tail(0, ''),
      '12,13,highp,srgb-linear,301,true,5,256,false,' + tail(0, 'sky'),
    ];
    expect(describeProgramKey(keys[0])).toBe('physical[carpaint] tone-mapped');
    expect(describeProgramKey(keys[1])).toBe('physical[carpaint]');
    expect(describeProgramKey(keys[3])).toBe('custom[sky]');
    const fam = programFamilies(keys);
    expect(fam).toHaveLength(4);
    expect(programFamilies(keys.slice(1)).reduce((a, f) => a + f.count, 0)).toBe(3);
  });
});
