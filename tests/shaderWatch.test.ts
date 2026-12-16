import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { describeProgramKey, materialLabel, objectPath, objectProgramKey, programFamilies } from '../src/render/shaderWatch';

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

describe('objectProgramKey', () => {
  const mat = new THREE.MeshStandardMaterial();
  const geo = new THREE.BoxGeometry();
  it('keeps an instanced draw apart from a plain one (InstancedMesh.type is "Mesh")', () => {
    const plain = new THREE.Mesh(geo, mat);
    const inst = new THREE.InstancedMesh(geo, mat, 2);
    expect(inst.type).toBe(plain.type);
    expect(objectProgramKey(inst)).not.toBe(objectProgramKey(plain));
    inst.setColorAt(0, new THREE.Color(1, 0, 0));
    const tinted = objectProgramKey(inst);
    expect(tinted).not.toBe(objectProgramKey(new THREE.InstancedMesh(geo, mat, 2)));
  });
  it('splits on receiving shadows and on colour width', () => {
    const a = new THREE.Mesh(geo, mat);
    const b = new THREE.Mesh(geo, mat);
    expect(objectProgramKey(a)).toBe(objectProgramKey(b));
    b.receiveShadow = true;
    expect(objectProgramKey(a)).not.toBe(objectProgramKey(b));
    const g3 = new THREE.BoxGeometry();
    g3.setAttribute('color', new THREE.BufferAttribute(new Float32Array(72), 3));
    const g4 = new THREE.BoxGeometry();
    g4.setAttribute('color', new THREE.BufferAttribute(new Float32Array(96), 4));
    expect(objectProgramKey(new THREE.Mesh(g3, mat))).not.toBe(objectProgramKey(new THREE.Mesh(g4, mat)));
  });
  it('splits on material and skinning', () => {
    expect(objectProgramKey(new THREE.Mesh(geo, mat))).not.toBe(objectProgramKey(new THREE.Mesh(geo, new THREE.MeshStandardMaterial())));
    const sk = new THREE.SkinnedMesh(geo, mat);
    expect(objectProgramKey(sk)).not.toBe(objectProgramKey(new THREE.Mesh(geo, mat)));
  });
});
