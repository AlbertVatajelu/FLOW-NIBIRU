/**
 * AR pe masă pentru iPhone (src/ar/quicklook.ts): macheta USDZ construită în Node din public/data/geo.json și replay,
 * fără WebGL. Verifică: arhiva e un USDZ valid (zip necomprimat, primul fișier model.usda cu upAxis = "Y", date
 * aliniate la 64 de octeți), bugetul (triunghiuri, mărime), pereții de ocupare (înălțime = WALL_HEIGHT(procent),
 * culoare = starea), dimensiunile machetei, cache-ul și faptul că scena „vie” nu se modifică.
 * `QUICKLOOK_REPORT=1` afișează statisticile; `QUICKLOOK_SAVE=<fișier.usdz>` salvează macheta pasului 76.
 * Nu înlocuiește un test pe iPhone (Quick Look nu rulează aici).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { USDLoader } from 'three/addons/loaders/USDLoader.js';
import { SEED, nibiru, geo as loadGeo, replay as loadReplay } from './helpers';
import { AREAS } from '../../../shared/world';
import type { GeoData, StatusLevel } from '../core/types';
import type { ReplayDataProvider } from '../adapters/replay-adapter';
import { Store, initialState } from '../core/state';
import { statusLevel } from '../core/status';
import { WALL_HEIGHT } from '../map/zones';
import { STYLE } from '../rendering/style';
import { buildStructures, type Structures } from '../buildings/building-generator';
import { buildGround, type GroundLayers } from '../map/ground';
import {
  BUDGET, MAX_DOTS, MODEL_SIZE_M, buildExportScene, buildFestivalUSDZ, buildUSDZFromInput, currentZoneOccupancy, exportUSDZ,
  getCachedFestivalUSDZ, quickLookSupported, type FestivalExportInput, type ZoneOccupancy,
} from '../ar/quicklook';

// ---------------------------------------------------------------- un „document” minim: scenele și copacii desenează pe canvas
const g2d = new Proxy({}, { get: () => () => ({ addColorStop() { /* nimic */ } }), set: () => true });
const fakeCanvas = () => ({ width: 0, height: 0, style: {}, getContext: () => g2d });
const hadDocument = 'document' in globalThis;
if (!hadDocument) (globalThis as unknown as { document: unknown }).document = { createElement: fakeCanvas };

// ---------------------------------------------------------------- citirea arhivei zip (doar antetele locale)
interface ZipEntry { name: string; dataOffset: number; size: number; method: number }
function readZip(buf: Uint8Array): ZipEntry[] {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const out: ZipEntry[] = [];
  let o = 0;
  while (o + 30 <= buf.length && dv.getUint32(o, true) === 0x04034b50) {
    const method = dv.getUint16(o + 8, true), size = dv.getUint32(o + 18, true);
    const nameLen = dv.getUint16(o + 26, true), extraLen = dv.getUint16(o + 28, true);
    const name = new TextDecoder().decode(buf.subarray(o + 30, o + 30 + nameLen));
    const dataOffset = o + 30 + nameLen + extraLen;
    out.push({ name, dataOffset, size, method });
    o = dataOffset + size;
  }
  return out;
}
const text = (buf: Uint8Array, e: ZipEntry) => new TextDecoder().decode(buf.subarray(e.dataOffset, e.dataOffset + e.size));

/** amprenta scenei vii: tot ce ar putea schimba exportul (transformări, vizibilitate, instanțe, culori, materiale) */
function fingerprint(root: THREE.Object3D): string {
  const parts: string[] = [];
  root.traverse((o) => {
    o.updateMatrix();
    parts.push(`${o.name}|${o.visible}|${o.parent?.children.indexOf(o)}|${o.matrix.elements.map((v) => v.toFixed(5)).join(',')}`);
    const m = o as THREE.InstancedMesh;
    if (m.isMesh) {
      const pos = m.geometry.getAttribute('position');
      parts.push(`${m.geometry.uuid}|${pos.count}|${pos.getX(0).toFixed(5)}|${m.geometry.index?.count ?? -1}|${m.geometry.boundingBox ? 'bb' : '-'}`);
      for (const mat of ([] as THREE.Material[]).concat(m.material)) parts.push(`${mat.uuid}|${(mat as THREE.MeshStandardMaterial).color?.getHexString()}|${mat.opacity}|${mat.visible}`);
      if (m.isInstancedMesh) parts.push(`${m.count}|${Array.from(m.instanceMatrix.array.slice(0, 32)).join(',')}|${m.instanceColor ? Array.from(m.instanceColor.array.slice(0, 12)).join(',') : '-'}`);
    }
  });
  return parts.join('\n');
}

/** o mulțime minimă în formatul CrowdRenderer (position, aZone, aRank): 120 de particule pe zonă, în centrul ei */
function fakeCrowd(geo: GeoData, perZone = 120) {
  const n = geo.zones.length * perZone;
  const pos = new Float32Array(n * 3), zone = new Float32Array(n), rank = new Float32Array(n);
  geo.zones.forEach((z, zi) => {
    for (let r = 0; r < perZone; r++) {
      const k = zi * perZone + r, a = (r / perZone) * Math.PI * 2, d = 4 + (r % 7) * 3;
      pos.set([z.center[0] + Math.cos(a) * d, 1.25, -(z.center[1] + Math.sin(a) * d)], k * 3);
      zone[k] = zi; rank[k] = r;
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aZone', new THREE.BufferAttribute(zone, 1));
  g.setAttribute('aRank', new THREE.BufferAttribute(rank, 1));
  return g;
}

const srgb = (c: THREE.Color) => { const o = new THREE.Color(); c.getRGB(o, THREE.SRGBColorSpace); return o; };

describe('AR pe masă (iPhone): macheta USDZ pentru Quick Look', () => {
  const geo = loadGeo();
  let replay: ReplayDataProvider;
  let structures: Structures;
  let ground: GroundLayers;
  let trees: THREE.InstancedMesh;
  let crowdGeo: THREE.BufferGeometry;
  let fv: { geo: GeoData; replay: ReplayDataProvider; store: Store; scene: unknown };
  let zones76: ZoneOccupancy[];
  let usdz: Uint8Array;
  let entries: ZipEntry[];
  let stats: Awaited<ReturnType<typeof buildUSDZFromInput>>['stats'];
  let before = '';

  beforeAll(async () => {
    replay = await loadReplay();
    structures = buildStructures(geo, { shadows: false, beams: true });
    ground = buildGround(geo, { shadows: false, trees: 1400 });
    trees = ground.root.getObjectByName('trees') as THREE.InstancedMesh;
    crowdGeo = fakeCrowd(geo);
    fv = { geo, replay, store: new Store(initialState({ variant: 'B', seed: SEED, step: 76 })), scene: { structures, ground, crowd: { geometry: crowdGeo, personsPerParticle: 20 } } };
    zones76 = currentZoneOccupancy(fv as never);
    before = fingerprint(structures.root) + fingerprint(ground.root);
    const input: FestivalExportInput = { geo, zones: zones76, structures: structures.root, trees, crowd: { geometry: crowdGeo, personsPerParticle: 20 }, pins: true };
    const r = await buildUSDZFromInput(input);
    usdz = new Uint8Array(await r.blob.arrayBuffer());
    stats = r.stats;
    entries = readZip(usdz);
    if (process.env.QUICKLOOK_REPORT) console.log(JSON.stringify({ ...stats, zones: undefined }, null, 1));
    if (process.env.QUICKLOOK_SAVE) writeFileSync(process.env.QUICKLOOK_SAVE, usdz);
  }, 60_000);

  afterAll(() => {
    structures?.dispose(); ground?.dispose(); crowdGeo?.dispose();
    if (!hadDocument) delete (globalThis as unknown as { document?: unknown }).document;
  });

  it('arhiva e un USDZ valid: zip necomprimat, primul fișier model.usda (upAxis = "Y"), date aliniate la 64 de octeți', () => {
    expect(entries.length).toBeGreaterThan(5);
    expect(entries[0].name).toBe('model.usda');
    for (const e of entries) {
      expect(e.method, e.name).toBe(0);
      expect(e.dataOffset % 64, e.name).toBe(0);
    }
    const model = text(usdz, entries[0]);
    expect(model.startsWith('#usda 1.0')).toBe(true);
    expect(model).toContain('upAxis = "Y"');
    expect(model).toContain('metersPerUnit = 1');
    expect(model).toContain('token preliminary:anchoring:type = "plane"');
    expect(model).toContain('token preliminary:planeAnchoring:alignment = "horizontal"');
    // fiecare geometrie referită există în arhivă; fără texturi
    const names = new Set(entries.map((e) => e.name));
    const refs = [...model.matchAll(/@\.\/(geometries\/Geometry_\d+\.usda)@/g)].map((m) => m[1]);
    expect(refs.length).toBe(stats.meshes);
    for (const ref of refs) expect(names.has(ref), ref).toBe(true);
    expect(entries.some((e) => e.name.startsWith('textures/'))).toBe(false);
    // materiale doar UsdPreviewSurface, fără „doubleSided” și fără NaN în geometrie
    expect(model).not.toMatch(/doubleSided/);
    for (const e of entries.slice(1, 6)) expect(text(usdz, e)).not.toMatch(/NaN|Infinity/);
  });

  it('se citește înapoi (USDLoader din three): aceleași plase, aceeași mărime, culori emisive de stare', () => {
    const group = new USDLoader().parse(usdz.buffer as ArrayBuffer);
    group.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    group.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    expect(meshes.length).toBe(stats.meshes);
    let tris = 0;
    for (const m of meshes) tris += (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3;
    expect(tris).toBe(stats.triangles);
    const box = new THREE.Box3().setFromObject(group, true), size = box.getSize(new THREE.Vector3());
    expect(Math.max(size.x, size.z)).toBeCloseTo(MODEL_SIZE_M, 2);
    expect(Math.abs(box.min.y)).toBeLessThan(1e-4);
    // peretele Central Stage (Foarte aglomerat) are emisivul roșu al stării
    const rail = meshes.find((m) => m.name === 'zonerailcenter' || m.parent?.name === 'zonerailcenter')!;
    expect(rail).toBeTruthy();
    const e = srgb((rail.material as THREE.MeshStandardMaterial).emissive), want = srgb(new THREE.Color(STYLE.status[2]));
    expect(Math.abs(e.r - want.r) + Math.abs(e.g - want.g) + Math.abs(e.b - want.b)).toBeLessThan(0.06);
  });

  it('bugetul: sub 300 000 de triunghiuri și sub 8 MB', () => {
    expect(stats.triangles).toBeLessThan(BUDGET.triangles);
    expect(stats.bytes).toBeLessThan(BUDGET.bytes);
    expect(stats.bytes).toBe(usdz.byteLength);
    expect(stats.triangles).toBeGreaterThan(10_000); // nu e o machetă goală
    for (const k of ['ground', 'buildings', 'shops', 'trees', 'zones', 'crowd', 'pins', 'plinth']) expect(stats.layers[k], k).toBeGreaterThan(0);
  });

  it('macheta: ≈ 0,8 m pe latura lungă, baza pe y = 0, centrată, Y în sus', () => {
    const ex = buildExportScene({ geo, zones: zones76, pins: false });
    const box = new THREE.Box3().setFromObject(ex.root, true);
    const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    expect(Math.max(size.x, size.z)).toBeCloseTo(MODEL_SIZE_M, 2);
    expect(Math.abs(box.min.y)).toBeLessThan(1e-6);
    expect(Math.abs(c.x)).toBeLessThan(0.01);
    expect(Math.abs(c.z)).toBeLessThan(0.01);
    expect(size.y).toBeLessThan(0.1); // o machetă plată pe masă (soclul + pereții de ocupare)
    ex.dispose();
  });

  it('pereții de ocupare: înălțimea = WALL_HEIGHT(procent), culoarea = starea (praguri 60 / 85 %)', () => {
    // procente alese să acopere toate stările (inclusiv pragurile exacte și peste 100 %)
    const pcts = [0, 12, 40, 59.9, 60, 72, 84.9, 85, 92, 100, 110, 125, 140, 30];
    const zones: ZoneOccupancy[] = geo.zones.map((z, i) => ({ id: z.id, occupancy: pcts[i % pcts.length] * 10, pct: pcts[i % pcts.length], level: statusLevel(pcts[i % pcts.length]) }));
    const ex = buildExportScene({ geo, zones, pins: false });
    const tops: number[] = [];
    geo.zones.forEach((z, i) => {
      const rail = ex.meshes.find((m) => m.name === `zone-rail-${z.id}`)!;
      const wall = ex.meshes.find((m) => m.name === `zone-wall-${z.id}`)!;
      expect(rail && wall, z.id).toBeTruthy();
      rail.geometry.computeBoundingBox(); wall.geometry.computeBoundingBox();
      const top = rail.geometry.boundingBox!.max.y;
      // cota șinei față de incintă = 0,3 m (conturul) + WALL_HEIGHT(p) (2 m + 0,26 m × p, limitat la 130 %)
      expect(top - 0.3, z.id).toBeCloseTo(WALL_HEIGHT(zones[i].pct), 3);
      expect(wall.geometry.boundingBox!.max.y, z.id).toBeCloseTo(top, 3);
      expect(ex.stats.zones[i].wallTopM).toBeCloseTo(top, 3);
      tops.push(top);
      // culoarea: emisivul șinei are nuanța stării (aceeași culoare ca în 3D)
      const want = srgb(new THREE.Color(STYLE.status[zones[i].level]));
      const got = srgb((rail.material as THREE.MeshStandardMaterial).emissive);
      expect(Math.abs(got.r - want.r) + Math.abs(got.g - want.g) + Math.abs(got.b - want.b), `${z.id} ${zones[i].pct}%`).toBeLessThan(0.06);
    });
    // monotonie: mai multă ocupare → perete mai înalt (până la plafonul de 130 %)
    const order = zones.map((z, i) => [Math.min(130, z.pct), tops[i]] as const).sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < order.length; i++) expect(order[i][1]).toBeGreaterThanOrEqual(order[i - 1][1] - 1e-6);
    expect(new Set(zones.map((z) => z.level))).toEqual(new Set<StatusLevel>([0, 1, 2]));
    ex.dispose();
  });

  it('ocuparea exportată e instantaneul pasului (aceleași cifre ca panoul): Central Stage, B, pasul 76', () => {
    const c = zones76.find((z) => z.id === 'center')!;
    const zi = AREAS.findIndex((a) => a.id === 'center'), truth = nibiru()[1].areaSeries[76][zi]; // FLOW: motorul nostru
    expect(c.occupancy).toBe(truth);
    expect(c.pct).toBeCloseTo((100 * truth) / AREAS[zi].cap, 9);
    expect(c.level).toBe(statusLevel(c.pct));
    const s = stats.zones.find((z) => z.id === 'center')!;
    expect(s.level).toBe(2);
    expect(s.wallTopM - 0.3).toBeCloseTo(WALL_HEIGHT(c.pct), 3);
  });

  it('mulțimea: puncte ilustrative din particulele vii (rang < ocupare / R), cel mult MAX_DOTS', () => {
    expect(stats.dots).toBeGreaterThan(0);
    expect(stats.dots).toBeLessThanOrEqual(MAX_DOTS);
    // cu 120 de particule pe zonă și R = 20, fiecare zonă arată min(120, ocupare / 20) puncte (fără reducere)
    const want = zones76.reduce((s, z) => s + Math.floor(Math.min(120, z.occupancy / 20)), 0);
    expect(stats.dots).toBe(want);
    expect(stats.personsPerDot).toBe(20);
    expect(stats.trees).toBeGreaterThan(50);
    expect(stats.trees).toBeLessThanOrEqual(450);
    expect(stats.pins).toBe(geo.venues.length);
  });

  it('scena vie nu se modifică (doar citită)', () => {
    expect(fingerprint(structures.root) + fingerprint(ground.root)).toBe(before);
  });

  it('cache: același seed / pas / variantă → același model; alt pas → model nou', async () => {
    const a = await buildFestivalUSDZ(fv as never);
    expect(getCachedFestivalUSDZ(fv as never)).toBe(a);
    const b = await buildFestivalUSDZ(fv as never);
    expect(b).toBe(a);
    expect(a.fileName).toBe(`flow-vision-nibiru-B-seed${SEED}-pas76.usdz`);
    fv.store.set({ step: 40 });
    expect(getCachedFestivalUSDZ(fv as never)).toBeNull();
    const c = await buildFestivalUSDZ(fv as never);
    expect(c).not.toBe(a);
    expect(c.key).toBe(`B|${SEED}|40`);
    fv.store.set({ step: 76 });
  }, 60_000);

  it('fără particule vii: puncte proporționale cu ocuparea, eșantionate în zonă', async () => {
    const ex = buildExportScene({ geo, zones: zones76, pins: false });
    expect(ex.stats.dots).toBeGreaterThan(100);
    expect(ex.stats.dots).toBeLessThanOrEqual(MAX_DOTS + geo.zones.length);
    const data = await exportUSDZ(ex.scene);
    expect(readZip(data)[0].name).toBe('model.usda');
    ex.dispose();
  });

  it('Quick Look nu e disponibil în afara iOS', () => {
    expect(quickLookSupported()).toBe(false);
  });
});
