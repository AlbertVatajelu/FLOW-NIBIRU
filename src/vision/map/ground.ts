/** Terenul: marea, plajele, incinta, peluzele, străzile, aleile luminate, calea ferată, casele, copacii. */
import * as THREE from 'three';
import type { GeoData, M2 } from '../core/types';
import { STYLE, ESTIMATED_HEIGHTS_M, MAP_STYLE } from '../rendering/style';
import { RENDER_BOX, clipPolygon, clipPolyline, extrudePolygon, flatPolygon, merge, parkMiller, ribbon, segDist } from './geometry';
import { facilityCorners, pointInPolygon } from './coordinates';

export interface GroundLayers {
  root: THREE.Group;
  paths: THREE.Group;
  buildings: THREE.Group;
  pathLights: THREE.Points;
  /**
   * Aspectul de HARTĂ (k = 0 → 3D, k = 1 → hartă). De la k ≥ 0,5 terenul folosește materiale plate, fără lumini
   * (paleta MAP_STYLE, culori afișate exact), pornind de la culoarea aproximativă din 3D ca să nu „sară”;
   * casele din oraș se turtesc treptat. Materialele 3D nu se modifică.
   */
  setMapLook(k: number): void;
  dispose(): void;
}

const mat = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.95, metalness: 0.0, ...extra });

export function buildGround(geo: GeoData, quality: { shadows: boolean; trees: number }): GroundLayers {
  const root = new THREE.Group(); root.name = 'ground';
  const paths = new THREE.Group(); paths.name = 'paths';
  const buildings = new THREE.Group(); buildings.name = 'houses';
  const disposables: { dispose(): void }[] = [];
  const add = (parent: THREE.Object3D, g: THREE.BufferGeometry | null, m: THREE.Material, name: string, receive = true, cast = false) => {
    if (!g) return null;
    const mesh = new THREE.Mesh(g, m); mesh.name = name; mesh.receiveShadow = receive && quality.shadows; mesh.castShadow = cast && quality.shadows;
    parent.add(mesh); disposables.push(g, m); return mesh;
  };

  // 1. fundalul: un disc mare, închis
  const base = new THREE.CircleGeometry(4200, 64); base.rotateX(-Math.PI / 2); base.translate(150, -0.05, 0);
  add(root, base, mat(STYLE.ground.outside), 'outside');

  // 2. marea: țărmul OSM + o extrapolare VIZUALĂ spre nord (datele OSM se opresc la ~N 35 m) + marginea de est a cadrului
  const coast = geo.coast[0]?.pts ?? [];
  const shore = coast.filter((p) => p[1] > RENDER_BOX.minN - 200 && p[1] < RENDER_BOX.maxN + 200);
  if (shore.length > 3) {
    const k = shore.length - 1, j = Math.max(0, k - 12);
    const dx = shore[k][0] - shore[j][0], dy = shore[k][1] - shore[j][1];
    const t = (RENDER_BOX.maxN + 200 - shore[k][1]) / (dy || 1);
    const ext: M2 = [shore[k][0] + dx * Math.max(0, t), RENDER_BOX.maxN + 200];
    const seaPoly: M2[] = [...shore, ext, [RENDER_BOX.maxE + 200, ext[1]], [RENDER_BOX.maxE + 200, shore[0][1]]];
    const sea = flatPolygon(clipPolygon(seaPoly, { ...RENDER_BOX, maxE: RENDER_BOX.maxE + 200, maxN: RENDER_BOX.maxN + 200, minN: RENDER_BOX.minN - 200 }), 0.02);
    add(root, sea, mat(STYLE.ground.sea, { roughness: 0.35, metalness: 0.2, emissive: new THREE.Color('#061c2a'), emissiveIntensity: 0.9 }), 'sea', true);
    // liniile de val (4 copii ale țărmului, ca în 09-harta §5.3)
    for (let i = 0; i < 4; i++) {
      const off = 14 + 16 * i;
      for (const seg of clipPolyline([...shore, ext])) {
        const g = ribbon(seg.map(([e, n]) => [e + off, n] as M2), 1.6, 0.06);
        add(root, g, new THREE.MeshBasicMaterial({ color: STYLE.ground.seaEdge, transparent: true, opacity: 0.3 - i * 0.07, depthWrite: false }), 'wave', false);
      }
    }
  }
  // 3. plajele, parcările, campingul
  add(root, merge(geo.beaches.map((s) => flatPolygon(clipPolygon(s.pts), 0.04))), mat(STYLE.ground.beach), 'beaches');
  add(root, merge(geo.parking.map((s) => flatPolygon(clipPolygon(s.pts), 0.05))), mat(STYLE.ground.parking), 'parking');
  add(root, merge(geo.camping.map((s) => flatPolygon(clipPolygon(s.pts), 0.05))), mat(STYLE.ground.camping), 'camping');
  // 4. străzile: margine + carosabil
  const roadSegs = geo.roads.flatMap((r) => clipPolyline(r.pts).map((pts) => ({ pts, named: !!r.name })));
  add(root, merge(roadSegs.map((r) => ribbon(r.pts, r.named ? 10 : 6.5, 0.07))), mat(STYLE.ground.roadEdge), 'roads-edge');
  add(root, merge(roadSegs.map((r) => ribbon(r.pts, r.named ? 7.5 : 4.5, 0.09))), mat(STYLE.ground.road), 'roads');
  // calea ferată, digurile
  add(root, merge(geo.rail.flatMap((r) => clipPolyline(r.pts).map((p) => ribbon(p, 2.2, 0.1)))), mat(STYLE.ground.rail), 'rail');
  add(root, merge(geo.pier.map((p) => ribbon(p.pts, 7, 0.4))), mat(STYLE.ground.pier), 'pier');
  add(root, merge(geo.wreck.map((s) => extrudePolygon(s.pts, 2.5, 0))), mat('#5a3324', { emissive: new THREE.Color('#2a160f') }), 'wreck', true, true);
  add(root, merge(geo.ruins.map((s) => extrudePolygon(s.pts, 1.8, 0))), mat('#2e2b26'), 'ruins', true, true);

  // 5. incinta festivalului, ridicată puțin, cu margine
  const outline = geo.outline.pts;
  add(root, extrudePolygon(outline, 0.35, 0), mat(STYLE.ground.venue, { roughness: 0.9 }), 'venue');
  add(root, merge(clipPolyline(outline).map((p) => ribbon(p, 2.2, 0.37))), new THREE.MeshBasicMaterial({ color: STYLE.ground.venueEdge }), 'venue-edge', false);
  // 6. peluzele, piațeta
  add(root, merge(geo.lawns.map((s) => flatPolygon(clipPolygon(s.pts), inside(s.pts, outline) ? 0.4 : 0.06))), mat(STYLE.ground.lawn), 'lawns');
  add(root, merge(geo.plazas.map((s) => flatPolygon(s.pts, 0.41))), mat(STYLE.ground.plaza), 'plazas');

  // 7. aleile (strat „Alei”): margine + pavaj + linie luminoasă discretă. Geometria e aceeași ca înainte (lățimea după
  // cum aleea atinge incinta), dar bucățile din afara incintei sunt în plase separate („-out”): pe hartă se estompează.
  const alleySegs = geo.alleys.flatMap((a) => clipPolyline(a.pts));
  const inVenue = (pts: M2[]) => pts.some((p) => pointInPolygon(p, outline));
  const runs = (pts: M2[]) => {
    const out: { pts: M2[]; inside: boolean }[] = [];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const inside = pointInPolygon(a, outline) || pointInPolygon(b, outline) || pointInPolygon([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], outline);
      const last = out[out.length - 1];
      if (last && last.inside === inside) last.pts.push(b); else out.push({ pts: [a, b], inside });
    }
    return out;
  };
  const alleyRuns = alleySegs.flatMap((p) => { const v = inVenue(p); return runs(p).map((r) => ({ ...r, venue: v })); });
  const alleyRibbon = (r: { pts: M2[]; venue: boolean }) => ribbon(r.pts, r.venue ? 6 : 4.5, r.venue ? 0.42 : 0.1);
  add(paths, merge(alleyRuns.filter((r) => r.inside).map(alleyRibbon)), mat(STYLE.ground.alley, { roughness: 0.8 }), 'alleys');
  add(paths, merge(alleyRuns.filter((r) => !r.inside).map(alleyRibbon)), mat(STYLE.ground.alley, { roughness: 0.8 }), 'alleys-out');
  const glowMat = () => new THREE.MeshBasicMaterial({ color: STYLE.ground.alleyGlow, transparent: true, opacity: 0.3, depthWrite: false });
  add(paths, merge(alleyRuns.filter((r) => r.venue && r.inside).map((r) => ribbon(r.pts, 0.5, 0.44))), glowMat(), 'alley-glow', false);
  add(paths, merge(alleyRuns.filter((r) => r.venue && !r.inside).map((r) => ribbon(r.pts, 0.5, 0.44))), glowMat(), 'alley-glow-out', false);
  // gardurile
  add(paths, merge(geo.fences.flatMap((f) => clipPolyline(f.pts).map((p) => ribbon(p, 0.35, 0.5)))), new THREE.MeshBasicMaterial({ color: STYLE.ground.fence, transparent: true, opacity: 0.35 }), 'fences', false);

  // 8. luminile de pe alei: câte un punct la ~9 m, doar în incintă (decor, nu date)
  const lightPos: number[] = [];
  for (const seg of alleySegs) {
    let acc = 0;
    for (let i = 1; i < seg.length; i++) {
      const a = seg[i - 1], b = seg[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      while (acc < L) { const t = acc / L; const p: M2 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; if (pointInPolygon(p, outline)) lightPos.push(p[0], 1.6, -p[1]); acc += 9; }
      acc -= L;
    }
  }
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lightPos, 3));
  const lm = new THREE.PointsMaterial({ color: '#dff3ff', size: 1.4, sizeAttenuation: true, transparent: true, opacity: 0.85, depthWrite: false, map: glowSprite(), blending: THREE.AdditiveBlending });
  const pathLights = new THREE.Points(lg, lm); pathLights.name = 'path-lights'; paths.add(pathLights); disposables.push(lg, lm, lm.map!);

  // 9. casele din oraș (OSM building=*), înălțime ESTIMATĂ (variație deterministă)
  const rnd = parkMiller(7);
  const houseGeos = geo.houses.map((h) => {
    const clipped = clipPolygon(h.pts); if (clipped.length < 3) return null;
    const hgt = ESTIMATED_HEIGHTS_M.house * (0.7 + 0.8 * rnd());
    return extrudePolygon(clipped, hgt, 0);
  });
  add(buildings, merge(houseGeos), mat(STYLE.buildings.house.side, { roughness: 0.85, emissive: new THREE.Color('#0d0c12') }), 'houses', true, true);

  // 10. copacii: deterministic, în peluzele din incintă (decor; nu reprezintă copaci măsurați)
  const solid = geo.facilities.filter((f) => !['topup', 'info', 'medical', 'poarta', 'backstage', 'arena', 'berarie'].includes(f.kind)).map((f) => facilityCorners(f.at, f.w, f.d, f.angleDeg));
  const trees: { p: M2; r: number }[] = [];
  const rng = parkMiller(11);
  for (const lawn of geo.lawns) {
    if (!inside(lawn.pts, outline)) continue;
    let minE = Infinity, maxE = -Infinity, minN = Infinity, maxN = -Infinity;
    for (const [e, n] of lawn.pts) { minE = Math.min(minE, e); maxE = Math.max(maxE, e); minN = Math.min(minN, n); maxN = Math.max(maxN, n); }
    for (let e = minE; e < maxE; e += 12) for (let n = minN; n < maxN; n += 12) {
      const p: M2 = [e + 8 * rng() - 4, n + 8 * rng() - 4];
      if (!pointInPolygon(p, lawn.pts) || !pointInPolygon(p, outline)) continue;
      if (rng() < 0.35) continue;
      if (alleySegs.some((s) => s.some((_, i) => i > 0 && segDist(p, s[i - 1], s[i]) < 7))) continue;
      if (solid.some((poly) => pointInPolygon(p, poly))) continue;
      if (geo.venues.some((v) => Math.hypot(v.at[0] - p[0], v.at[1] - p[1]) < 8)) continue;
      trees.push({ p, r: 2.5 + 2.5 * rng() });
    }
  }
  const nTrees = Math.min(trees.length, quality.trees);
  if (nTrees > 0) {
    const tg = new THREE.IcosahedronGeometry(1, 1);
    const tm = mat('#173a26', { roughness: 1, emissive: new THREE.Color('#06140c') });
    const inst = new THREE.InstancedMesh(tg, tm, nTrees); inst.name = 'trees'; inst.castShadow = quality.shadows;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), t = new THREE.Vector3();
    for (let i = 0; i < nTrees; i++) {
      const { p, r } = trees[i];
      t.set(p[0], 0.4 + r * 1.1, -p[1]); s.set(r, r * 1.25, r);
      inst.setMatrixAt(i, m4.compose(t, q, s));
    }
    root.add(inst); disposables.push(tg, tm);
  }

  root.add(paths); root.add(buildings);

  // 11. aspectul de hartă: pentru fiecare strat, un material plat (fără lumini, fără tone mapping) cu culoarea din MAP_STYLE
  const G = MAP_STYLE.ground;
  const palette: Record<string, [string, number?]> = {
    outside: [G.outside], sea: [G.sea], wave: [G.seaEdge, G.seaEdgeOpacity], beaches: [G.beach], parking: [G.parking], camping: [G.camping],
    'roads-edge': [G.roadEdge], roads: [G.road], rail: [G.rail], pier: [G.pier], wreck: [G.wreck], ruins: [G.ruins],
    venue: [G.venue], 'venue-edge': [G.venueEdge], lawns: [G.lawn], plazas: [G.plaza], trees: [G.tree],
    alleys: [G.alley], 'alleys-out': [G.alleyOut], 'alley-glow': [G.alleyGlow, G.alleyGlowOpacity], 'alley-glow-out': [G.alleyGlow, 0],
    fences: [G.fence, G.fenceOpacity], houses: [G.house],
  };
  const looks: { mesh: THREE.Mesh; std: THREE.Material; map: THREE.MeshBasicMaterial; from: THREE.Color; to: THREE.Color; fromA: number; toA: number }[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh, p = palette[o.name];
    if (!m.isMesh || !p || Array.isArray(m.material)) return;
    // liniile de val își păstrează estomparea spre larg (opacitățile 0,3 → 0,09 din 3D, scalate)
    const std = m.material, toA = (p[1] ?? 1) * (o.name === 'wave' ? std.opacity / 0.3 : 1);
    const map = new THREE.MeshBasicMaterial({ color: p[0], toneMapped: false, transparent: std.transparent || toA < 1, opacity: toA, depthWrite: std.depthWrite });
    looks.push({ mesh: m, std, map, from: displayedColor(std), to: map.color.clone(), fromA: std.opacity, toA });
    disposables.push(map);
  });
  const lightsOpacity = lm.opacity;
  let mapPhase = false, lastT = -1;
  const setMapLook = (k: number) => {
    const on = k >= 0.5;
    if (on !== mapPhase) { mapPhase = on; lastT = -1; for (const e of looks) e.mesh.material = on ? e.map : e.std; }
    // casele: turtite treptat (de sus contează doar amprenta; fără pereți care să aglomereze harta)
    buildings.scale.y = 1 + (0.04 - 1) * k;
    lm.opacity = lightsOpacity + (G.pathLightsOpacity - lightsOpacity) * k;
    if (on) {
      const t = (k - 0.5) / 0.5;
      if (t !== lastT) { lastT = t; for (const e of looks) { e.map.color.lerpColors(e.from, e.to, t); e.map.opacity = e.fromA + (e.toA - e.fromA) * t; } }
    }
  };
  return {
    root, paths, buildings, pathLights, setMapLook,
    dispose() { for (const d of disposables) d.dispose(); root.removeFromParent(); },
  };
}

/**
 * Culoarea aproximativă cu care apare un material în 3D, văzut de sus (lumina lunii + emisfera + ambientala, apoi
 * tone mapping ACES, ca la randare). Folosită doar ca punct de plecare al tranziției spre culorile hărții.
 */
function displayedColor(m: THREE.Material): THREE.Color {
  const L = STYLE.light;
  const out = new THREE.Color();
  if (m instanceof THREE.MeshStandardMaterial) {
    // fața de sus: emisfera dă culoarea cerului; luna ≈ 0,78 = cosinusul unghiului ei față de verticală (din poziția ei)
    const light = new THREE.Color(L.hemiSky).multiplyScalar(L.hemiIntensity)
      .add(new THREE.Color(L.ambient).multiplyScalar(L.ambientIntensity))
      .add(new THREE.Color(L.moon).multiplyScalar(L.moonIntensity * 0.78))
      .multiplyScalar(1 / Math.PI);
    out.copy(m.color).multiply(light).add(m.emissive.clone().multiplyScalar(m.emissiveIntensity));
  } else if ((m as THREE.MeshBasicMaterial).color) out.copy((m as THREE.MeshBasicMaterial).color);
  return acesFilmic(out);
}

/** tone mapping-ul ACES din three.js (aceleași matrice), aplicat unei culori liniare */
function acesFilmic(c: THREE.Color): THREE.Color {
  const e = STYLE.exposure / 0.6, r = c.r * e, g = c.g * e, b = c.b * e;
  const x = 0.59719 * r + 0.35458 * g + 0.04823 * b, y = 0.076 * r + 0.90834 * g + 0.01566 * b, z = 0.0284 * r + 0.13383 * g + 0.83777 * b;
  const f = (v: number) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
  const X = f(x), Y = f(y), Z = f(z);
  const s = (v: number) => Math.min(1, Math.max(0, v));
  return c.setRGB(s(1.60475 * X - 0.53108 * Y - 0.07367 * Z), s(-0.10208 * X + 1.10813 * Y - 0.00605 * Z), s(-0.00327 * X - 0.07276 * Y + 1.07602 * Z));
}

function inside(pts: M2[], outline: M2[]) {
  let n = 0; for (const p of pts) if (pointInPolygon(p, outline)) n++;
  return n >= pts.length / 2;
}

/** textură rotundă, moale, pentru puncte luminoase (nouă la fiecare apel, ca să poată fi eliberată separat) */
export function glowSprite(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.25, 'rgba(255,255,255,0.8)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
