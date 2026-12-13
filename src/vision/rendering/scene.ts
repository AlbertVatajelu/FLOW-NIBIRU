/**
 * Scena festivalului: un singur graf de scenă, folosit de toate modurile (Hartă, 3D, AR).
 * Primește date deja calculate (instantanee, ocupare vizuală) și doar desenează.
 */
import * as THREE from 'three';
import type { GeoData, LayerToggles, M2, StatusLevel } from '../core/types';
import { buildGround, type GroundLayers } from '../map/ground';
import { buildStructures, type Structures } from '../buildings/building-generator';
import { ZoneLayer } from '../map/zones';
import { CrowdRenderer } from '../crowds/crowd-renderer';
import { CameraRig } from './camera';
import { createLights, createRenderer, Post, type Lights } from './renderer';
import type { QualityPreset } from './quality';
import { STYLE, MAP_STYLE } from './style';
import { Atmosphere } from './atmosphere';
import { centroid, unitsToMeters } from '../map/coordinates';
import { flatPolygon, ribbon } from '../map/geometry';

export interface FrameInput {
  occVisual: number[]; // persoane, ordinea geometriei
  pctVisual: number[];
  level: StatusLevel[]; // starea pasului numeric
  /** ceasul mulțimii: avansează doar cât rulează simularea (pe pauză punctele stau pe loc); implicit timpul cadrului */
  crowdTime?: number;
  occVisualB?: number[]; pctVisualB?: number[]; levelB?: StatusLevel[]; // pentru ecranul împărțit (dreapta = B)
  diffPp: number[] | null;
  selected: string | null;
  layers: LayerToggles;
  heatOpacity: number;
  alertZones: Set<string>;
  reducedMotion: boolean;
  split: boolean;
  /** ecranul împărțit: apelat înainte de fiecare jumătate (de ex. fluxurile A la stânga, B la dreapta) */
  beforeHalf?: (side: 'A' | 'B') => void;
}

/** o jumătate a ecranului împărțit: camera ei și marginile orizontale (px CSS, față de rădăcină / canvas) */
export interface SplitView { camera: THREE.PerspectiveCamera; x0: number; x1: number }

export class FestivalScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly rig: CameraRig;
  readonly center: THREE.Vector3;
  readonly lights: Lights;
  readonly post: Post;
  readonly ground: GroundLayers;
  readonly structures: Structures;
  readonly zones: ZoneLayer;
  readonly atmosphere: Atmosphere;
  crowd: CrowdRenderer;
  readonly debugGroup = new THREE.Group();
  /** grup suplimentar (fluxuri, recomandări, hartă de căldură spațială), gestionat din afară */
  readonly overlay = new THREE.Group();
  private raycaster = new THREE.Raycaster();
  private q: QualityPreset;
  private w = 1; private h = 1;
  private disposables: { dispose(): void }[] = [];
  private zoneIndexById = new Map<string, number>();
  /** camera AR: când e setată, înlocuiește camera orbitală la randare, la alegerea zonelor și la proiecția etichetelor */
  arCamera: THREE.PerspectiveCamera | null = null;
  private ar: { hidden: THREE.Object3D[]; plinth: THREE.Mesh | null; planes: THREE.Plane[]; on: boolean } = { hidden: [], plinth: null, planes: [], on: false };
  /** aspectul de hartă: `t` = progresul liniar al tranziției, `e` = același, netezit (0 = 3D, 1 = Hartă) */
  private look = { t: 0, e: 0, compiled: false, attr: '' };

  get activeCamera(): THREE.PerspectiveCamera { return this.arCamera ?? this.rig.camera; }

  /**
   * Ecranul împărțit (comparația A | B): aceeași cameră pentru ambele jumătăți (poziția și orientarea camerei orbitale,
   * aspect = jumătate de lățime, fără decalaj de cadrare). Stânga = A, dreapta = B. null când nu e împărțit.
   */
  private splitCam = new THREE.PerspectiveCamera();
  private splitOn = false;
  /** lățimea (px CSS) acoperită la dreapta în ecranul împărțit (inspectorul deschis pe desktop); 0 = tot ecranul */
  private splitInsetR = 0;
  setSplitInset(r: number) { this.splitInsetR = Math.max(0, r); }
  /** lățimea pe care o împart cele două jumătăți */
  private get splitU() { return Math.max(2, Math.min(this.w, this.w - this.splitInsetR)); }
  splitViews(): null | { left: SplitView; right: SplitView } {
    if (!this.splitOn) return null;
    const U = this.splitU;
    return { left: { camera: this.splitCam, x0: 0, x1: U / 2 }, right: { camera: this.splitCam, x0: U / 2, x1: U } };
  }
  /** copiază camera orbitală în camera jumătăților (fără decalaj de cadrare, aspect W/2 : H) */
  private syncSplitCam() {
    const s = this.splitCam;
    s.copy(this.rig.camera, false);
    s.view = null; s.aspect = this.splitU / 2 / this.h;
    s.updateProjectionMatrix(); s.updateMatrixWorld(true);
  }

  /** cât de „hartă” arată scena acum (0 = 3D, 1 = Hartă); ≥ 0,5 = randare plată, directă */
  get mapLook(): number { return this.look.e; }

  /**
   * Modul Hartă (vedere de sus) are un aspect propriu, mai clar și mai ieftin: teren plat în paleta MAP_STYLE, fără
   * cer, grilă și val de scanare, fără bloom, cu umbrele înghețate, zone umplute după stare. Aspectul urmează
   * modul camerei (rig.viewMode) cu o tranziție scurtă; în AR și la „mișcare redusă” se schimbă instantaneu.
   */
  private updateMapLook(dt: number, reducedMotion: boolean) {
    const L = this.look;
    const inAR = !!this.arCamera || this.ar.on;
    const want = !inAR && this.rig.viewMode === 'map' ? 1 : 0;
    if (inAR || reducedMotion || MAP_STYLE.transition <= 0) L.t = want;
    else if (L.t !== want) { const s = dt / MAP_STYLE.transition; L.t = want > L.t ? Math.min(1, L.t + s) : Math.max(0, L.t - s); }
    if (want === 1 && !L.compiled) this.precompileMap();
    // aceeași curbă ca zborul camerei (cubică, intrare-ieșire): aspectul trece pragul de 0,5 când camera e la jumătate
    L.e = L.t < 0.5 ? 4 * L.t * L.t * L.t : 1 - Math.pow(-2 * L.t + 2, 3) / 2;
    this.applyMapLook(L.e);
    const attr = this.ar.on ? 'ar' : L.e >= 0.5 ? 'map' : '3d';
    // eticheta stării pe canvas: legenda și stilurile o citesc (ex. legenda spune ce codifică harta, respectiv 3D-ul)
    if (attr !== L.attr) { L.attr = attr; this.canvas.dataset.look = attr; }
  }

  private applyMapLook(e: number) {
    this.ground.setMapLook(e);
    this.zones.setMapLook(e);
    this.atmosphere.setMapLook(e);
    this.post.setMapLook(e);
    this.lights.setMapLook(e);
    this.renderer.toneMappingExposure = STYLE.exposure + (MAP_STYLE.exposure - STYLE.exposure) * e;
    // cerul (boltă, stele, lună) nu se vede de sus: nu se mai desenează deloc
    this.atmosphere.sky.visible = !this.ar.on && e < 0.5;
    // umbrele: pe hartă harta umbrelor nu se mai recalculează la fiecare cadru (scena se vede de sus, aproape statică)
    const sm = this.renderer.shadowMap;
    if (e >= 0.5) { if (sm.autoUpdate) { sm.autoUpdate = false; sm.needsUpdate = true; } } else sm.autoUpdate = true;
  }

  /**
   * Prima trecere spre hartă: shaderele aspectului de hartă (materiale plate, randare directă pe ecran) se compilează
   * cât timp camera încă se înclină, nu în cadrul în care aspectul se schimbă (altfel cadrul acela ar „sări”).
   */
  private precompileMap() {
    this.look.compiled = true;
    this.applyMapLook(1);
    // compile() doar trimite shaderele la compilat (fără așteptare și fără temporizatoare care ar supraviețui unei demontări)
    try { this.renderer.compile(this.scene, this.rig.camera); } catch { /* compilarea se face oricum la prima randare */ }
    this.applyMapLook(this.look.e);
  }

  /** AR: macheta „crește” din foaie (k de la 0 la 1, cu ușoară depășire); 1 = normal */
  setGrow(k: number) {
    const y = Math.max(0.015, k);
    for (const o of [this.ground.root, this.structures.root, this.zones.group, this.crowd.points, this.overlay]) o.scale.y = y;
  }

  /**
   * Modul AR: fundal transparent (imaginea camerei se vede dedesubt), fără ceață și fără bloom; se păstrează doar
   * incinta festivalului (plus o margine), decupată cu 4 plane verticale, pe un soclu întunecat ca o machetă.
   */
  setAR(on: boolean, phi = 0) {
    if (on === this.ar.on) return;
    this.ar.on = on;
    if (on) {
      if (!this.ar.plinth) {
        // dreptunghiul machetei, aliniat cu foaia: coordonate rotite cu φ (x pe lățimea foii, z pe înălțimea ei)
        const c = Math.cos(phi), sn = Math.sin(phi), M = 14;
        const rp = this.geo.outline.pts.map(([E, N]) => [E * c - N * sn, -E * sn - N * c]);
        const x0 = Math.min(...rp.map((p) => p[0])) - M, x1 = Math.max(...rp.map((p) => p[0])) + M;
        const z0 = Math.min(...rp.map((p) => p[1])) - M, z1 = Math.max(...rp.map((p) => p[1])) + M;
        const g = new THREE.BoxGeometry(x1 - x0, 6, z1 - z0);
        const m = new THREE.MeshStandardMaterial({ color: '#16141d', roughness: 0.9 });
        const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
        this.ar.plinth = new THREE.Mesh(g, m); this.ar.plinth.name = 'ar-plinth';
        this.ar.plinth.rotation.y = -phi;
        this.ar.plinth.position.set(mx * c - mz * sn, -3.02, mx * sn + mz * c);
        this.disposables.push(g, m);
        // conturul luminos al machetei (albastrul FLOW), puțin în interiorul soclului ca să nu fie decupat
        const hw = (x1 - x0) / 2, hd = (z1 - z0) / 2, inset = 0.6, wRim = 2.6;
        const outer = new THREE.Shape([new THREE.Vector2(-hw + inset, -hd + inset), new THREE.Vector2(hw - inset, -hd + inset), new THREE.Vector2(hw - inset, hd - inset), new THREE.Vector2(-hw + inset, hd - inset)]);
        outer.holes.push(new THREE.Path([new THREE.Vector2(-hw + inset + wRim, -hd + inset + wRim), new THREE.Vector2(-hw + inset + wRim, hd - inset - wRim), new THREE.Vector2(hw - inset - wRim, hd - inset - wRim), new THREE.Vector2(hw - inset - wRim, -hd + inset + wRim)]));
        const rg = new THREE.ShapeGeometry(outer); rg.rotateX(-Math.PI / 2); rg.translate(0, 3.05, 0);
        const rm = new THREE.MeshBasicMaterial({ color: STYLE.flow, transparent: true, opacity: 0.85, toneMapped: false });
        const rim = new THREE.Mesh(rg, rm); rim.name = 'ar-rim'; this.ar.plinth.add(rim);
        this.disposables.push(rg, rm);
        // planele păstrează partea pozitivă (n·p + d ≥ 0); axa x a foii în lume = (c, 0, sn), axa z = (−sn, 0, c)
        this.ar.planes = [
          new THREE.Plane(new THREE.Vector3(c, 0, sn), -x0), new THREE.Plane(new THREE.Vector3(-c, 0, -sn), x1),
          new THREE.Plane(new THREE.Vector3(-sn, 0, c), -z0), new THREE.Plane(new THREE.Vector3(sn, 0, -c), z1)];
      }
      const hide = new Set(['outside', 'sea', 'wave', 'beaches', 'parking', 'camping', 'roads-edge', 'roads', 'rail', 'pier', 'wreck', 'ruins', 'houses']);
      this.ar.hidden = [];
      this.ground.root.traverse((o) => { if (o !== this.ground.root && hide.has(o.name) && o.visible) { o.visible = false; this.ar.hidden.push(o); } });
      this.scene.add(this.ar.plinth);
      this.atmosphere.sky.visible = false;
      this.atmosphere.setARLook(true);
      this.scene.background = null; this.scene.fog = null;
      this.renderer.setClearColor(0x000000, 0);
      this.renderer.clippingPlanes = this.ar.planes;
      this.debugGroup.visible = false;
    } else {
      for (const o of this.ar.hidden) o.visible = true;
      this.ar.hidden = [];
      this.ar.plinth?.removeFromParent();
      this.atmosphere.sky.visible = true;
      this.atmosphere.setARLook(false);
      this.atmosphere.setReveal(-1);
      this.scene.background = new THREE.Color(STYLE.background);
      this.scene.fog = new THREE.Fog(STYLE.fog.color, STYLE.fog.near, STYLE.fog.far);
      this.renderer.setClearColor(STYLE.background, 1);
      this.renderer.clippingPlanes = [];
    }
  }

  constructor(readonly canvas: HTMLCanvasElement, readonly geo: GeoData, private maxOccByZone: number[], q: QualityPreset) {
    this.q = q;
    this.renderer = createRenderer(canvas, q);
    const c = centroid(geo.outline.pts.slice(0, -1));
    this.center = new THREE.Vector3(c[0], 0, -c[1]);
    this.scene.background = new THREE.Color(STYLE.background);
    this.scene.fog = new THREE.Fog(STYLE.fog.color, STYLE.fog.near, STYLE.fog.far);
    this.rig = new CameraRig(canvas, this.center);
    this.lights = createLights(this.center);
    this.scene.add(this.lights.group);
    this.ground = buildGround(geo, { shadows: q.shadows, trees: 1400 });
    this.structures = buildStructures(geo, { shadows: q.shadows, beams: q.beams });
    this.zones = new ZoneLayer(geo);
    this.crowd = new CrowdRenderer(geo, maxOccByZone, q.personsPerParticle, this.structures.solids);
    this.atmosphere = new Atmosphere(geo, this.center, this.lights.moon.position, { stars: q.name === 'low' ? 700 : q.name === 'medium' ? 1500 : 2600 });
    this.scene.add(this.atmosphere.sky, this.ground.root, this.atmosphere.holo, this.structures.root, this.zones.group, this.crowd.points, this.overlay, this.debugGroup);
    geo.zones.forEach((z, i) => this.zoneIndexById.set(z.id, i));
    this.post = new Post(this.renderer, this.scene, this.rig.camera);
    this.buildDebug();
    this.debugGroup.visible = false;
    this.applyQuality(q, true);
  }

  get quality() { return this.q; }

  /** schimbă calitatea fără să atingă starea simulării (T17) */
  applyQuality(q: QualityPreset, initial = false) {
    const prev = this.q; this.q = q;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.maxPixelRatio));
    this.renderer.shadowMap.enabled = q.shadows;
    this.lights.setShadows(q.shadows, q.shadowMapSize || 1024);
    // pe hartă umbrele sunt înghețate: după o schimbare de calitate le recalculăm o dată
    this.renderer.shadowMap.needsUpdate = true;
    if (!initial && prev.shadows !== q.shadows) {
      this.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        if (!q.shadows) m.castShadow = false;
        m.receiveShadow = q.shadows;
        for (const mat of ([] as THREE.Material[]).concat(m.material)) mat.needsUpdate = true;
      });
    }
    if (q.shadows) this.enableCasters();
    if (!initial && prev.personsPerParticle !== q.personsPerParticle) {
      this.crowd.dispose();
      this.crowd = new CrowdRenderer(this.geo, this.maxOccByZone, q.personsPerParticle, this.structures.solids);
      this.scene.add(this.crowd.points);
    }
    this.post.configure(q, this.w, this.h);
    this.atmosphere?.setQuality(q.name);
  }

  private enableCasters() {
    for (const root of [this.structures.root, this.ground.buildings]) root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !/shadow|edge|lines|plaza|field|court/.test(m.name)) m.castShadow = true; });
    this.ground.root.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh && o.name === 'trees') o.castShadow = true; });
  }

  resize(w: number, h: number) {
    this.w = Math.max(1, w); this.h = Math.max(1, h);
    this.renderer.setSize(this.w, this.h, false);
    this.rig.resize(this.w, this.h);
    this.post.setSize(this.w, this.h);
  }

  zoneIndex(id: string) { return this.zoneIndexById.get(id) ?? -1; }

  /** un cadru: actualizează straturile și desenează */
  frame(dt: number, t: number, f: FrameInput) {
    this.renderer.info.reset();
    if (!this.arCamera) this.rig.update(dt);
    this.updateMapLook(dt, f.reducedMotion);
    const mapK = this.look.e;
    const L = f.layers;
    this.ground.buildings.visible = L.buildings;
    this.structures.root.visible = L.buildings;
    this.ground.paths.visible = L.paths;
    for (const a of this.structures.animated) a.update(t, f.reducedMotion);
    this.atmosphere.update(t, this.renderer.getPixelRatio(), f.reducedMotion);
    this.splitOn = !!(f.split && f.occVisualB && f.levelB && f.pctVisualB && !this.arCamera);
    // în ecranul împărțit stânga e A (fără aplicație): fără inelele de alertă FLOW, care țin de B
    this.zones.update({ pct: f.pctVisual, level: f.level, selected: f.selected, showEdges: L.occupancy, heat: L.heatmap, heatOpacity: f.heatOpacity, diff: f.diffPp, alertZones: L.recommendations && !this.splitOn ? f.alertZones : new Set(), time: t, reducedMotion: f.reducedMotion, mapK });
    this.crowd.points.visible = L.crowd;
    const sel = f.selected ? this.zoneIndex(f.selected) : -1;
    const vh = this.renderer.domElement.height;
    this.crowd.update(f.occVisual, f.level, f.crowdTime ?? t, vh, this.activeCamera.fov, f.reducedMotion, sel, mapK);

    if (this.splitOn && f.occVisualB && f.levelB && f.pctVisualB) {
      // ecran împărțit: stânga A, dreapta B, aceeași cameră (randare directă, fără bloom); aceeași mișcare (crowdTime)
      const r = this.renderer, W = this.w, H = this.h, U = this.splitU, hw = U / 2;
      this.syncSplitCam();
      const cam = this.splitCam;
      r.setScissorTest(true);
      f.beforeHalf?.('A');
      if (U < W) { r.setScissor(U, 0, W - U, H); r.clear(); } // sub inspector: nimic desenat
      r.setViewport(0, 0, hw, H); r.setScissor(0, 0, hw, H);
      r.render(this.scene, cam);
      this.zones.update({ pct: f.pctVisualB, level: f.levelB, selected: f.selected, showEdges: L.occupancy, heat: L.heatmap, heatOpacity: f.heatOpacity, diff: null, alertZones: L.recommendations ? f.alertZones : new Set(), time: t, reducedMotion: f.reducedMotion, mapK });
      this.crowd.update(f.occVisualB, f.levelB, f.crowdTime ?? t, vh, cam.fov, f.reducedMotion, sel, mapK);
      f.beforeHalf?.('B');
      r.setViewport(hw, 0, hw, H); r.setScissor(hw, 0, hw, H);
      r.render(this.scene, cam);
      r.setScissorTest(false);
      r.setViewport(0, 0, W, H);
      this.rig.refreshProjection(false);
    } else if (this.arCamera) {
      this.renderer.render(this.scene, this.arCamera);
    } else {
      this.post.render(dt);
    }
  }

  /** zona de sub cursor (coordonate CSS relative la canvas), sau null */
  pick(x: number, y: number): string | null {
    const sv = this.splitViews();
    const ndc = new THREE.Vector2((x / this.w) * 2 - 1, -(y / this.h) * 2 + 1);
    if (sv) { const v = x < sv.right.x0 ? sv.left : sv.right; ndc.x = ((x - v.x0) / Math.max(1, v.x1 - v.x0)) * 2 - 1; }
    // ecranul împărțit: raza din camera jumătății pe care s-a dat clic
    this.raycaster.setFromCamera(ndc, sv ? sv.left.camera : this.activeCamera);
    const hit = this.raycaster.intersectObjects(this.zones.pickGroup.children, false)[0];
    return (hit?.object.userData.zoneId as string) ?? null;
  }

  /** proiecție pe ecran (px CSS); null dacă e în spatele camerei */
  project(p: THREE.Vector3, out = new THREE.Vector3()): { x: number; y: number; z: number } | null {
    out.copy(p).project(this.activeCamera);
    if (out.z > 1 || out.z < -1) return null;
    return { x: (out.x * 0.5 + 0.5) * this.w, y: (-out.y * 0.5 + 0.5) * this.h, z: out.z };
  }

  /** modul de depanare a alinierii: cutiile zonelor, axele, locurile, intrările, harta de referință */
  private buildDebug() {
    const g = this.debugGroup; g.name = 'debug';
    const add = (geo: THREE.BufferGeometry | null, m: THREE.Material) => { if (!geo) return; const mesh = new THREE.Mesh(geo, m); g.add(mesh); this.disposables.push(geo, m); return mesh; };
    // pânza FLOW (0,0)–(2000,1050) dusă prin afină: un paralelogram
    const canvasQuad: M2[] = [unitsToMeters(0, 0), unitsToMeters(2000, 0), unitsToMeters(2000, 1050), unitsToMeters(0, 1050)];
    add(ribbon([...canvasQuad, canvasQuad[0]], 1.2, 1.2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5 }));
    // cutiile zonelor (galben închis, ca să nu se confunde cu starea)
    for (const z of this.geo.zones) add(ribbon([...z.quad, z.quad[0]], 0.6, 1.3), new THREE.MeshBasicMaterial({ color: '#c1a5fc' }));
    // locurile (146): puncte mici
    const vp = new Float32Array(this.geo.venues.length * 3);
    this.geo.venues.forEach((v, i) => { vp[i * 3] = v.at[0]; vp[i * 3 + 1] = 2; vp[i * 3 + 2] = -v.at[1]; });
    const vg = new THREE.BufferGeometry(); vg.setAttribute('position', new THREE.BufferAttribute(vp, 3));
    const vm = new THREE.PointsMaterial({ color: '#ffffff', size: 5, sizeAttenuation: false }); g.add(new THREE.Points(vg, vm)); this.disposables.push(vg, vm);
    // intrările OSM (roz) și centrele facilităților (albastru)
    const mk = (p: M2, color: string, r = 3) => { const geo = new THREE.CylinderGeometry(r, r, 30, 12); geo.translate(p[0], 15, -p[1]); add(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8 })); };
    for (const e of this.geo.entrances) mk(e.at, '#ffa0d1', 4);
    for (const f of this.geo.facilities) if (['scena', 'arena', 'poarta', 'roata'].includes(f.kind)) mk(f.at, '#bce7ff', 2);
    // axele: X = est (roșu), Y = sus (verde), Z = −nord (albastru) — doar în depanare
    const axes = new THREE.AxesHelper(120); axes.position.set(0, 0.5, 0); g.add(axes); this.disposables.push(axes.geometry, axes.material as THREE.Material);
    // harta oficială ca referință (servită doar local, în dezvoltare)
    const img = new Image();
    img.onload = () => {
      const tex = new THREE.Texture(img); tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true;
      const geo = new THREE.BufferGeometry();
      const [p0, p1, p2, p3] = canvasQuad;
      geo.setAttribute('position', new THREE.Float32BufferAttribute([p0[0], 0.9, -p0[1], p1[0], 0.9, -p1[1], p2[0], 0.9, -p2[1], p3[0], 0.9, -p3[1]], 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2));
      geo.setIndex([0, 2, 1, 0, 3, 2]);
      const m = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geo, m); mesh.name = 'reference-map'; mesh.renderOrder = 1; g.add(mesh);
      this.disposables.push(geo, m, tex);
    };
    img.onerror = () => { /* harta de referință lipsește în build: nimic de afișat */ };
    if (import.meta.env?.DEV) img.src = '/__ref/nibiru-harta-2026.webp';
    // suprafața incintei în depanare
    add(flatPolygon(this.geo.outline.pts, 1.0), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.04, depthWrite: false }));
  }

  stats() {
    const i = this.renderer.info;
    return { drawCalls: i.render.calls, triangles: i.render.triangles, points: i.render.points, geometries: i.memory.geometries, textures: i.memory.textures, particles: this.crowd.particleCount, visibleParticles: this.crowd.visibleCount(), personsPerParticle: this.crowd.personsPerParticle };
  }

  dispose() {
    this.post.dispose();
    this.crowd.dispose();
    this.zones.dispose();
    this.atmosphere.dispose();
    this.structures.dispose();
    this.ground.dispose();
    this.lights.dispose();
    for (const d of this.disposables) d.dispose();
    this.overlay.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose?.(); for (const mat of ([] as THREE.Material[]).concat(m.material ?? [])) mat.dispose(); });
    this.rig.dispose();
    this.scene.clear();
    this.renderer.renderLists.dispose();
    this.renderer.dispose();
    // eliberează imediat contextul WebGL (browserul permite puține contexte active; altfel montări repetate le epuizează)
    this.renderer.forceContextLoss();
  }
}
