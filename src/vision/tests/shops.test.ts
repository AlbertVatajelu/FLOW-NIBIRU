/**
 * Standurile 3D (src/buildings/shops.ts), construite în node din public/data/geo.json: fiecare loc fără clădire proprie
 * are un stand, matricele nu au NaN, puține draw call-uri, evidențierea pornește și se stinge.
 * `SHOPS_REPORT=1 npx vitest run tests/shops.test.ts` afișează numărătoarea pe mesh.
 */
import { afterAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { geo } from './helpers';
import { buildShops, getHighlightedShop, getShopIndex, highlightShop, shopFromInstance, shopKind, shopWorldPosition } from '../buildings/shops';

/** copie a listei LANDMARK din src/buildings/building-generator.ts (reperele cu desen propriu) */
const LANDMARK = new Set(['NIBIRU Arena', 'NIBIRU Central Stage', 'Berăria NIBIRU by Ursus', 'Hype Play', 'Parc de distracții', 'Muzeul Planetelor', 'Roata Panoramică', 'NIBIRU Space Theatre', 'Magazin Lidl', 'Teren de basket by BT', 'Terenuri de padel by Lidl', 'Roller Rink by Energy Games', 'Piațeta NIBIRU', 'Tiroliana Lidl']);

describe('standurile 3D', () => {
  const g = geo();
  const shops = buildShops(g, { base: 0.35, shadows: false, skip: LANDMARK });
  const meshes = shops.group.children.filter((o): o is THREE.InstancedMesh => (o as THREE.InstancedMesh).isInstancedMesh);
  afterAll(() => shops.dispose());

  it('fiecare loc fără clădire proprie are un stand (repere excluse)', () => {
    const expected = g.venues.filter((v) => !LANDMARK.has(v.name));
    expect(shops.shopIndex.size).toBe(expected.length);
    for (const v of expected) expect(shops.shopIndex.has(v.id), v.name).toBe(true);
    for (const v of g.venues.filter((x) => LANDMARK.has(x.name))) expect(shops.shopIndex.has(v.id)).toBe(false);
    expect(getShopIndex()).toBe(shops.shopIndex);
  });

  it('puține draw call-uri: un InstancedMesh pe piesă, numite shops:*', () => {
    expect(meshes.length).toBeGreaterThan(3);
    expect(meshes.length).toBeLessThanOrEqual(8);
    for (const m of meshes) expect(m.name.startsWith('shops:')).toBe(true);
    const total = meshes.reduce((s, m) => s + m.count, 0);
    if (process.env.SHOPS_REPORT) {
      const modes = [...shops.shopIndex.values()].reduce<Record<string, number>>((a, s) => ((a[s.mode] = (a[s.mode] ?? 0) + 1), a), {});
      const kinds = [...shops.shopIndex.values()].reduce<Record<string, number>>((a, s) => ((a[`${s.mode}:${s.kind}`] = (a[`${s.mode}:${s.kind}`] ?? 0) + 1), a), {});
      console.log(JSON.stringify({ shops: shops.shopIndex.size, modes, kinds, meshes: Object.fromEntries(meshes.map((m) => [m.name, m.count])), instances: total }));
    }
    expect(total).toBeGreaterThan(shops.shopIndex.size * 2);
  });

  it('fără NaN: matrice, culori, poziții; toate standurile au instanțe', () => {
    const m4 = new THREE.Matrix4(), p = new THREE.Vector3();
    for (const m of meshes) {
      for (let i = 0; i < m.count; i++) {
        m.getMatrixAt(i, m4);
        expect(m4.elements.every(Number.isFinite), `${m.name}#${i}`).toBe(true);
        p.setFromMatrixPosition(m4);
        expect(Math.abs(p.x) < 2000 && Math.abs(p.z) < 2000 && p.y > 0 && p.y < 20, `${m.name}#${i} ${p.toArray()}`).toBe(true);
      }
      expect(Array.from(m.instanceColor!.array).every(Number.isFinite)).toBe(true);
    }
    for (const s of shops.shopIndex.values()) {
      expect(s.refs.length, s.name).toBeGreaterThan(1);
      expect([s.position.x, s.position.y, s.position.z, s.ground.x, s.ground.z, s.angle, s.radius].every(Number.isFinite), s.name).toBe(true);
    }
  });

  it('în rândurile oficiale: fațadă; liber: stand; raycast → id', () => {
    const list = [...shops.shopIndex.values()];
    expect(list.some((s) => s.mode === 'fatada' && s.host?.type === 'forma')).toBe(true);
    expect(list.some((s) => s.mode === 'stand' && s.host === null)).toBe(true);
    const s = list[0], r = s.refs[0];
    expect(shopFromInstance(r.mesh, r.index)).toBe(s.id);
  });

  it('highlightShop aprinde instanțele și inelul, null le stinge', () => {
    const s = [...shops.shopIndex.values()].find((x) => x.mode === 'stand')!;
    const glow = s.refs.find((r) => r.part === 'glow')!;
    const before = glow.mesh.instanceColor!.getX(glow.index);
    expect(highlightShop(s.id)).toBe(true);
    expect(getHighlightedShop()).toBe(s.id);
    expect(glow.mesh.instanceColor!.getX(glow.index)).toBeGreaterThan(before * 1.5);
    expect(shops.group.getObjectByName('shops:halo-noshadow')!.visible).toBe(true);
    expect(shopWorldPosition(s.id)!.distanceTo(s.position)).toBeLessThan(1e-6);
    expect(highlightShop(null)).toBe(false);
    expect(glow.mesh.instanceColor!.getX(glow.index)).toBeCloseTo(before, 5);
    expect(shops.group.getObjectByName('shops:halo-noshadow')!.visible).toBe(false);
    expect(highlightShop(-1)).toBe(false);
  });

  it('modelul: group (legenda oficială) are prioritate, altfel cat', () => {
    expect(shopKind({ name: 'Bar 3', cat: 'cafe' })).toBe('bar');
    expect(shopKind({ name: 'KAF', cat: 'cafe' })).toBe('cafe');
    expect(shopKind({ name: 'PORC', cat: 'fashion' })).toBe('fashion');
    expect(shopKind({ name: 'Lidl', cat: 'partener' })).toBe('partener');
    expect(shopKind({ name: 'Expo Reptile', cat: 'experienta' })).toBe('altele');
    expect(shopKind({ name: 'X', cat: 'cafe', group: 'bar' })).toBe('bar');
    expect(shopKind({ name: 'X', cat: 'food', group: 'parteneri' })).toBe('partener');
  });

  it('merge și fără geo.shapes (geo.json vechi): toate standurile sunt libere', () => {
    const b = buildShops({ ...g, shapes: undefined }, { base: 0.35, shadows: true, skip: LANDMARK });
    expect([...b.shopIndex.values()].filter((s) => s.host?.type === 'forma').length).toBe(0);
    expect(b.shopIndex.size).toBe(shops.shopIndex.size);
    b.dispose();
  });
});
