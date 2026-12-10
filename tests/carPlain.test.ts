import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { bakePart, CAR_PLAIN, EMI_RANGE, glowColor, plainLook, plainShaderHooksOk } from '../src/render/carPlain';

describe('plain parts of a merged car copy (carPlain.ts)', () => {
  it('takes stock opaque looks, standard or physical with a clear coat, lit or not, one- or two-sided', () => {
    const std = plainLook(new THREE.MeshStandardMaterial({ color: 0x202226, roughness: 0.7, metalness: 0.1 }))!;
    expect(std).not.toBeNull();
    expect(std.rough).toBeCloseTo(0.7);
    expect(std.coat).toBe(0);
    const trim = plainLook(new THREE.MeshPhysicalMaterial({ color: 0x050607, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.1 }))!;
    expect(trim.coat).toBe(1);
    expect(trim.coatRough).toBeCloseTo(0.1);
    const lens = plainLook(new THREE.MeshStandardMaterial({ color: 0x08090b, emissive: 0x4a6a80, emissiveIntensity: 0.5 }))!;
    expect(lens.emissive.r).toBeCloseTo(new THREE.Color(0x4a6a80).r * 0.5, 5);
    expect(plainLook(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }))!.twoSided).toBe(true);
  });

  it('leaves out the paint, glass, textures, custom shaders and physical extras', () => {
    const plain = new THREE.MeshStandardMaterial();
    expect(plainLook(plain, true)).toBeNull();
    expect(plainLook(new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.5 }))).toBeNull();
    expect(plainLook(new THREE.MeshStandardMaterial({ map: new THREE.Texture() }))).toBeNull();
    expect(plainLook(new THREE.MeshStandardMaterial({ side: THREE.BackSide }))).toBeNull();
    expect(plainLook(new THREE.MeshPhysicalMaterial({ sheen: 1 }))).toBeNull();
    expect(plainLook(new THREE.MeshPhysicalMaterial({ transmission: 1 }))).toBeNull();
    const hooked = new THREE.MeshStandardMaterial();
    hooked.onBeforeCompile = () => {};
    expect(plainLook(hooked)).toBeNull();
    const keyed = new THREE.MeshStandardMaterial();
    keyed.customProgramCacheKey = () => 'carpaint';
    expect(plainLook(keyed)).toBeNull();
    expect(plainLook(new THREE.MeshBasicMaterial())).toBeNull();
  });

  it('glows: opaque unlit colours only', () => {
    expect(glowColor(new THREE.MeshBasicMaterial({ color: 0xff2030, toneMapped: false }))!.getHex()).toBe(0xff2030);
    expect(glowColor(new THREE.MeshBasicMaterial({ color: 0xff2030 }))).toBeNull(); // tone-mapped: not a lamp
    expect(glowColor(new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true }))).toBeNull();
    expect(glowColor(new THREE.MeshStandardMaterial())).toBeNull();
  });

  it('bakes the look per vertex; a two-sided part gets a reversed copy of every triangle', () => {
    const g = new THREE.BoxGeometry(1, 1, 1);
    const one = bakePart(g, new THREE.Color(0xff0000), plainLook(new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 1 })));
    const n = g.index!.count;
    expect(one.attributes.position.count).toBe(n);
    expect(one.attributes.carPbr.getX(0)).toBeCloseTo(0.4, 2);
    expect(one.attributes.carPbr.getY(5)).toBeCloseTo(1, 2);
    expect(one.attributes.color.getX(3)).toBe(1);
    const lit = bakePart(g, new THREE.Color(1, 1, 1), plainLook(new THREE.MeshStandardMaterial({ emissive: 0xffffff, emissiveIntensity: 1.5 })));
    expect(lit.attributes.carEmi.getX(0) * EMI_RANGE).toBeCloseTo(1.5, 1);
    const two = bakePart(g, new THREE.Color(0xff0000), plainLook(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide })));
    expect(two.attributes.position.count).toBe(n * 2);
    const p = two.attributes.position;
    const nn = two.attributes.normal;
    const face = (i: number) => {
      const a = new THREE.Vector3().fromBufferAttribute(p, i);
      const b = new THREE.Vector3().fromBufferAttribute(p, i + 1);
      const c = new THREE.Vector3().fromBufferAttribute(p, i + 2);
      return b.sub(a).cross(c.sub(a));
    };
    for (let t = 0; t < n; t += 3) {
      // the copy faces the other way, and its normals agree with its winding
      expect(face(t).dot(face(n + t))).toBeLessThan(0);
      expect(face(n + t).dot(new THREE.Vector3().fromBufferAttribute(nn, n + t))).toBeGreaterThan(0);
    }
    // the source geometry is untouched
    expect(g.attributes.carPbr).toBeUndefined();
  });

  it('the shader edits find their lines in this three.js, and the program key is fixed', () => {
    expect(plainShaderHooksOk()).toBe(true);
    const sh = { vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader, uniforms: {} };
    CAR_PLAIN.onBeforeCompile(sh as unknown as THREE.WebGLProgramParametersWithUniforms, null as unknown as THREE.WebGLRenderer);
    expect(sh.vertexShader).toContain('vCarPbr = carPbr;');
    expect(sh.fragmentShader).toContain('float roughnessFactor = vCarPbr.x;');
    expect(sh.fragmentShader).toContain('material.clearcoat = vCarPbr.z;');
    expect(sh.fragmentShader).not.toContain('#include <lights_physical_fragment>');
    expect(CAR_PLAIN.customProgramCacheKey()).toBe('carPlain');
  });
});
