import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { categoryTotals, drawCategory, drawLabel, DRAW_CATEGORIES } from '../src/render/drawStats';

describe('F3 draw breakdown', () => {
  it('files each draw label under its group', () => {
    expect(drawCategory('city/facade')).toBe('buildings');
    expect(drawCategory('city/buildingDetail')).toBe('buildings');
    expect(drawCategory('city/interiorsHD')).toBe('interiors');
    expect(drawCategory('city/streetHD')).toBe('street');
    expect(drawCategory('city/busShelters')).toBe('street');
    expect(drawCategory('city/terrain')).toBe('ground+water');
    expect(drawCategory('city/water')).toBe('ground+water');
    expect(drawCategory('car0/body')).toBe('cars L0');
    expect(drawCategory('car1/lod')).toBe('cars L1');
    expect(drawCategory('car2')).toBe('cars L2');
    expect(drawCategory('carB/batch')).toBe('cars batched');
    expect(drawCategory('people/body0')).toBe('people L0');
    expect(drawCategory('people/body2')).toBe('people L2');
    expect(drawCategory('people')).toBe('people hair+gear');
    expect(drawCategory('foliage')).toBe('foliage');
    expect(drawCategory('blood')).toBe('effects');
    expect(drawCategory('?Mesh:ShaderMaterial')).toBe('sky+other');
  });

  it('labels a person body by its level from the scene graph', () => {
    const people = new THREE.Group();
    people.name = 'people';
    const body = new THREE.Mesh();
    body.name = 'body1';
    people.add(body);
    expect(drawCategory(drawLabel(body))).toBe('people L1');
  });

  it('sums main and shadow draws per group, in display order, without empty groups', () => {
    const rows = categoryTotals({
      main: [
        { label: 'city/streetHD', draws: 10, tris: 1000 },
        { label: 'city/metro', draws: 2, tris: 50 },
        { label: 'car1/lod', draws: 5, tris: 300 },
      ],
      shadow: [{ label: 'city/streetHD', draws: 4, tris: 400 }],
    });
    expect(rows.map((r) => r.cat)).toEqual(['street', 'cars L1']);
    expect(rows[0]).toEqual({ cat: 'street', draws: 12, tris: 1050, shadowDraws: 4, shadowTris: 400 });
    expect(DRAW_CATEGORIES.indexOf('street')).toBeLessThan(DRAW_CATEGORIES.indexOf('cars L1'));
  });
});
