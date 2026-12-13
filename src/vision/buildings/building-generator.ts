/**
 * Cele 41 de construcții (nibiru-facilitati.json): amprenta (centru, lățime, adâncime, unghi) e MĂSURATĂ pe harta
 * oficială; înălțimile și formele 3D sunt ESTIMĂRI VIZUALE (src/rendering/style.ts, docs/INALTIMI-ESTIMATE.md).
 * Fiecare categorie are o formă proprie: scene, arenă, cort, teatre, puncte de informare, intrări, standuri.
 */
import * as THREE from 'three';
import type { GeoData, M2 } from '../core/types';
import { facilityCorners, pointInPolygon } from '../map/coordinates';
import { extrudePolygon, flatPolygon, merge, ribbon } from '../map/geometry';
import { ESTIMATED_HEIGHTS_M, KIND_STYLE } from '../rendering/style';
import { buildStage } from './stages';
import { buildCarousel, buildFerrisWheel, buildPlanets, type Animated } from './landmarks';
import { buildOfficialShapes } from './official-shapes';
import { buildShops } from './shops';

export interface Structures {
  root: THREE.Group;
  animated: Animated[];
  /** amprentele „solide” (pentru particule: nu intră prin clădiri) */
  solids: M2[][];
  dispose(): void;
}

/** Locurile cu clădire sau desen propriu (LANDMARK, 09-harta §6): nu primesc stand mic. */
const LANDMARK = new Set(['NIBIRU Arena', 'NIBIRU Central Stage', 'Berăria NIBIRU by Ursus', 'Hype Play', 'Parc de distracții', 'Muzeul Planetelor', 'Roata Panoramică', 'NIBIRU Space Theatre', 'Magazin Lidl', 'Teren de basket by BT', 'Terenuri de padel by Lidl', 'Roller Rink by Energy Games', 'Piațeta NIBIRU', 'Tiroliana Lidl']);
/** Categoriile prin care se poate merge (09-harta §1.6: nu sunt „solide”). */
const WALKABLE = new Set(['topup', 'info', 'medical', 'poarta', 'backstage', 'arena', 'berarie', 'piateta', 'sport', 'parc']);

export function buildStructures(geo: GeoData, opts: { shadows: boolean; beams: boolean }): Structures {
  const root = new THREE.Group(); root.name = 'structures';
  const disp: { dispose(): void }[] = [];
  const animated: Animated[] = [];
  const solids: M2[][] = [];
  const BASE = 0.35; // înălțimea incintei

  const matPair = (kind: string) => {
    const s = KIND_STYLE[kind] ?? KIND_STYLE.parc;
    const roof = new THREE.MeshStandardMaterial({ color: s.roof, roughness: 0.75, metalness: 0.05, emissive: new THREE.Color(s.emissive ?? '#000000'), emissiveIntensity: (s.emissiveIntensity ?? 0) * 0.35 });
    const side = new THREE.MeshStandardMaterial({ color: s.side, roughness: 0.85, metalness: 0.05, emissive: new THREE.Color(s.emissive ?? '#000000'), emissiveIntensity: (s.emissiveIntensity ?? 0) * 0.15 });
    disp.push(roof, side);
    return [roof, side];
  };
  const addMesh = (g: THREE.BufferGeometry | null, m: THREE.Material | THREE.Material[], name: string, cast = true) => {
    if (!g) return null;
    const mesh = new THREE.Mesh(g, m); mesh.name = name; mesh.castShadow = cast && opts.shadows; mesh.receiveShadow = opts.shadows;
    root.add(mesh); disp.push(g, ...(Array.isArray(m) ? m : [m])); return mesh;
  };
  const zoneOf = (p: M2) => geo.zones.find((z) => pointInPolygon(p, z.quad)) ?? geo.zones.reduce((b, z) => (dist(z.center, p) < dist(b.center, p) ? z : b));
  const shadowsUnder: (THREE.BufferGeometry | null)[] = [];

  for (const f of geo.facilities) {
    const poly = facilityCorners(f.at, f.w, f.d, f.angleDeg);
    if (!WALKABLE.has(f.kind) || f.name === 'Cort Medical') solids.push(poly);
    const H = ESTIMATED_HEIGHTS_M[f.kind] ?? 4;
    switch (f.kind) {
      case 'scena': {
        const s = buildStage(f, zoneOf(f.at).center, { beams: opts.beams });
        root.add(s.group); disp.push(s); animated.push(s.anim);
        shadowsUnder.push(flatPolygon(grow(poly, 2.5), BASE + 0.02));
        break;
      }
      case 'arena': {
        // spațiu deschis: teren marcat + zid jos + 4 turnuri de lumini (înălțimi estimate)
        addMesh(flatPolygon(poly, BASE + 0.03), new THREE.MeshStandardMaterial({ color: '#1f1422', roughness: 0.95, emissive: new THREE.Color('#14091a') }), 'arena-field', false);
        const ring = new THREE.Shape(poly.map(([e, n]) => new THREE.Vector2(e, n)));
        ring.holes.push(new THREE.Path(grow(poly, -1.6).reverse().map(([e, n]) => new THREE.Vector2(e, n))));
        const wall = new THREE.ExtrudeGeometry(ring, { depth: H, bevelEnabled: false }); wall.rotateX(-Math.PI / 2); wall.translate(0, BASE, 0);
        addMesh(wall, matPair('arena'), 'arena-wall');
        addMesh(merge([0, 1, 2, 3].map((i) => ribbon([poly[i], poly[(i + 1) % 4]], 0.5, BASE + H + 0.02))), new THREE.MeshBasicMaterial({ color: '#ffa0d1', transparent: true, opacity: 0.45 }), 'arena-edge', false);
        const pole = new THREE.CylinderGeometry(0.35, 0.5, 18, 6); const head = new THREE.BoxGeometry(2.6, 1.2, 0.6);
        const pm = new THREE.MeshStandardMaterial({ color: '#77708a', metalness: 0.6, roughness: 0.4 });
        const hm = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: new THREE.Color('#fff2dc'), emissiveIntensity: 2.2 });
        disp.push(pole, head, pm, hm);
        for (const c of grow(poly, 3)) {
          const p = new THREE.Mesh(pole, pm); p.position.set(c[0], BASE + 9, -c[1]); p.castShadow = opts.shadows; root.add(p);
          const h = new THREE.Mesh(head, hm); h.position.set(c[0], BASE + 18.4, -c[1]); h.lookAt(f.at[0], 0, -f.at[1]); root.add(h);
        }
        break;
      }
      case 'roata': { const w = buildFerrisWheel(f); root.add(w.group); disp.push(...w.disposables); animated.push(w.anim); break; }
      case 'parc': { const c = buildCarousel(f); root.add(c.group); disp.push(...c.disposables); animated.push(c.anim); break; }
      case 'piateta': {
        addMesh(flatPolygon(poly, BASE + 0.08), new THREE.MeshStandardMaterial({ color: '#3a344c', roughness: 0.6 }), 'plaza', false);
        addMesh(merge([0, 1, 2, 3].map((i) => ribbon([poly[i], poly[(i + 1) % 4]], 0.4, BASE + 0.1))), new THREE.MeshBasicMaterial({ color: '#c1a5fc', transparent: true, opacity: 0.5 }), 'plaza-edge', false);
        break;
      }
      case 'sport': {
        addMesh(flatPolygon(poly, BASE + 0.08), new THREE.MeshStandardMaterial({ color: f.name.startsWith('Basket') ? '#33241f' : '#262231', roughness: 0.7 }), 'court', false);
        addMesh(merge([0, 1, 2, 3].map((i) => ribbon([poly[i], poly[(i + 1) % 4]], 0.3, BASE + 0.1)).concat(ribbon([mid(poly[0], poly[1]), mid(poly[2], poly[3])], 0.25, BASE + 0.1))), new THREE.MeshBasicMaterial({ color: f.name.startsWith('Basket') ? '#c98a6a' : '#c1a5fc', transparent: true, opacity: 0.7 }), 'court-lines', false);
        break;
      }
      case 'berarie': {
        // grădina berăriei e deschisă: gard jos + corturi mici + șir de becuri
        addMesh(merge([0, 1, 2, 3].map((i) => ribbon([poly[i], poly[(i + 1) % 4]], 0.35, BASE + 0.9))), new THREE.MeshBasicMaterial({ color: '#f4d9a6', transparent: true, opacity: 0.55 }), 'beer-lights', false);
        const tent = new THREE.ConeGeometry(4.2, 4.5, 4); tent.rotateY(Math.PI / 4);
        const tm = new THREE.MeshStandardMaterial({ color: '#4a4560', emissive: new THREE.Color('#f4d9a6'), emissiveIntensity: 0.12, roughness: 0.8 });
        disp.push(tent, tm);
        const inst = new THREE.InstancedMesh(tent, tm, 6); const m4 = new THREE.Matrix4();
        const a = (f.angleDeg * Math.PI) / 180;
        for (let i = 0; i < 6; i++) {
          const u = (-0.33 + 0.33 * (i % 3)) * f.w, v = (i < 3 ? -0.22 : 0.22) * f.d;
          const e = f.at[0] + u * Math.cos(a) - v * Math.sin(a), n = f.at[1] + u * Math.sin(a) + v * Math.cos(a);
          m4.makeRotationY(a); m4.setPosition(e, BASE + 2.25, -n); inst.setMatrixAt(i, m4);
        }
        inst.castShadow = opts.shadows; root.add(inst);
        break;
      }
      case 'poarta': {
        // poartă: doi stâlpi și o grindă cu bandă FLOW
        const a = (f.angleDeg * Math.PI) / 180, [roofM, sideM] = matPair('poarta');
        const pillar = new THREE.BoxGeometry(1.2, H, Math.max(1.2, f.d * 0.6)); const beam = new THREE.BoxGeometry(f.w + 1.2, 1.2, Math.max(1.2, f.d * 0.6));
        const glow = new THREE.MeshStandardMaterial({ color: '#0b1620', emissive: new THREE.Color('#bce7ff'), emissiveIntensity: 1.4 });
        disp.push(pillar, beam, glow);
        const g = new THREE.Group(); g.position.set(f.at[0], BASE, -f.at[1]); g.rotation.y = a;
        for (const sx of [-1, 1]) { const p = new THREE.Mesh(pillar, sideM); p.position.set(sx * f.w / 2, H / 2, 0); p.castShadow = opts.shadows; g.add(p); }
        const b = new THREE.Mesh(beam, roofM); b.position.y = H; g.add(b);
        const strip = new THREE.Mesh(new THREE.BoxGeometry(f.w, 0.3, 0.1), glow); strip.position.set(0, H - 0.2, Math.max(0.65, f.d * 0.3)); g.add(strip); disp.push(strip.geometry);
        root.add(g);
        break;
      }
      default: {
        const geom = extrudePolygon(poly, H, BASE);
        addMesh(geom, matPair(f.kind), `fac:${f.name}`);
        shadowsUnder.push(flatPolygon(grow(poly, 1.2), BASE + 0.02));
        if (f.kind === 'medical') {
          const red = new THREE.MeshStandardMaterial({ color: '#e5484d', emissive: new THREE.Color('#e5484d'), emissiveIntensity: 0.6 }); disp.push(red);
          const s = Math.min(f.w, f.d) * 0.6;
          for (const [sx, sz] of [[s, s * 0.28], [s * 0.28, s]]) { const g = new THREE.BoxGeometry(sx, 0.15, sz); disp.push(g); const m = new THREE.Mesh(g, red); m.position.set(f.at[0], BASE + H + 0.1, -f.at[1]); m.rotation.y = (f.angleDeg * Math.PI) / 180; root.add(m); }
        }
        if (f.kind === 'hype') {
          const pink = new THREE.MeshStandardMaterial({ color: '#000', emissive: new THREE.Color('#ffa0d1'), emissiveIntensity: 0.35, transparent: true, opacity: 0.7 }); disp.push(pink);
          const sq = new THREE.PlaneGeometry(3.2, 3.2); sq.rotateX(-Math.PI / 2); disp.push(sq);
          const a = (f.angleDeg * Math.PI) / 180;
          for (let k = 0; k < 6; k++) { const u = (-0.36 + 0.144 * k) * f.w, v = (k % 2 ? 0.15 : -0.15) * f.d; const m = new THREE.Mesh(sq, pink); m.position.set(f.at[0] + u * Math.cos(a) - v * Math.sin(a), BASE + H + 0.05, -(f.at[1] + u * Math.sin(a) + v * Math.cos(a))); m.rotation.y = a; root.add(m); }
        }
        if (f.kind === 'lidl') {
          const g = new THREE.CircleGeometry(2.6, 32); g.rotateX(-Math.PI / 2); const m = new THREE.MeshStandardMaterial({ color: '#000', emissive: new THREE.Color('#bce7ff'), emissiveIntensity: 0.35 }); disp.push(g, m);
          const c = new THREE.Mesh(g, m); c.position.set(f.at[0], BASE + H + 0.06, -f.at[1]); root.add(c);
        }
      }
    }
  }
  // umbre de contact (pete întunecate, ieftine; pe HIGH se adaugă umbrele reale)
  addMesh(merge(shadowsUnder), new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.38, depthWrite: false }), 'contact-shadows', false);

  // planetele
  const planets = buildPlanets(); root.add(planets.group); disp.push(...planets.disposables);

  // formele reale de pe harta oficială (rânduri de standuri, pavilioane)
  const official = buildOfficialShapes(geo.shapes ?? [], BASE, opts);
  root.add(official.group); disp.push(official); solids.push(...official.solids);

  // standurile: fiecare loc fără clădire proprie (146 − 14 repere) e un stand stilizat pe grup (mâncare, cafenea, bar,
  // fashion, parteneri) sau, în interiorul unui rând oficial, o țiglă pe acoperiș + o fațadă luminoasă (src/buildings/shops.ts).
  // Instanțiate (câteva draw call-uri pentru toate); dimensiuni ESTIMATE. Nu intră în `solids` (ca înainte).
  const shops = buildShops(geo, { base: BASE, shadows: opts.shadows, skip: LANDMARK });
  root.add(shops.group); disp.push(shops); animated.push(shops.anim);

  return { root, animated, solids, dispose() { for (const d of disp) d.dispose(); root.removeFromParent(); } };
}

const dist = (a: M2, b: M2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mid = (a: M2, b: M2): M2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
/** mărește/micșorează un poligon convex față de centrul lui, cu `m` metri */
function grow(poly: M2[], m: number): M2[] {
  const c: M2 = [poly.reduce((s, p) => s + p[0], 0) / poly.length, poly.reduce((s, p) => s + p[1], 0) / poly.length];
  return poly.map((p) => { const dx = p[0] - c[0], dy = p[1] - c[1], L = Math.hypot(dx, dy) || 1; return [p[0] + (dx / L) * m * 1.41, p[1] + (dy / L) * m * 1.41] as M2; });
}
