/**
 * AR „pe masă” pentru iPhone / iPad: AR Quick Look (iOS nu are WebXR).
 *
 * La cerere, în browser, se construiește o MACHETĂ SEPARATĂ a festivalului la momentul curent al simulării (seed, pas,
 * variantă) și se exportă ca USDZ (three/addons USDZExporter). Quick Look găsește singur masa, pune macheta pe ea și
 * permite mărirea cu două degete, rotirea și ocolirea ei. Scena vie NU se modifică: din ea se citesc doar geometriile
 * (copiate, cu matricele „coapte”), pozițiile particulelor și copacii.
 *
 * Ce conține macheta (≈ 0,8 m pe latura lungă, Y în sus, baza soclului pe y = 0, centrată în origine):
 *  - soclul subțire cu conturul albastru FLOW (ca soclul din AR-ul cu planșă), incinta, peluzele, piațetele, aleile;
 *  - construcțiile (facilități, scene, roata, planetele, rândurile oficiale, standurile instanțiate → geometrie
 *    comasată pe culoare); fără umbre de contact, pete de lumină aditive, fascicule și evidențieri;
 *  - copacii, simplificați (cel mult MAX_TREES);
 *  - OCUPAREA la pasul curent: pe conturul fiecărei zone, un perete de lumină cu ÎNĂLȚIMEA = WALL_HEIGHT(procent)
 *    (aceeași funcție ca în 3D, src/map/zones.ts) și CULOAREA = starea pasului (verde / galben / roșu, praguri 60 / 85 %);
 *    peretele e din benzi orizontale (aspect de hologramă), cu o șină luminoasă sus care marchează nivelul;
 *  - mulțimea: cel mult MAX_DOTS puncte ILUSTRATIVE (un punct ≈ `personsPerDot` persoane, în statistici), colorate
 *    după starea zonei, ca particulele din 3D;
 *  - pinii magazinelor (mov #8e2388 / magenta #e6379f), fără text.
 * Culori: MeshStandardMaterial cu nuanțe de noapte și accente emisive (Quick Look are propria lumină; emisivul păstrează
 * aspectul de neon). USDZ nu are materiale cu două fețe, culori pe vârf sau transparență sigură: fețele duble se
 * construiesc explicit, culorile pe instanță / pe vârf se grupează pe material, transparența devine culoare plină.
 *
 * API:
 *   quickLookSupported(): boolean
 *   buildFestivalUSDZ(fv, { onProgress }) → { blob, sizeBytes, fileName, stats }   (cache pe seed / pas / variantă)
 *   getCachedFestivalUSDZ(fv) → rezultatul gata pentru starea curentă, sau null (sincron)
 *   openQuickLookBlob(blob, fileName?)   deschide Quick Look; SINCRON, apelat direct dintr-un gest al utilizatorului
 *   openQuickLook(fv, { onProgress })    construiește (sau ia din cache) și deschide
 * iOS cere ca deschiderea să urmeze îndeaproape un gest: dacă modelul nu e în cache, construirea poate dura câteva
 * secunde pe telefon, iar apelantul poate folosi doi pași („Pregătesc modelul…” → butonul „Deschide pe masă”, care
 * apelează openQuickLookBlob).
 */
import * as THREE from 'three';
import { USDZExporter } from 'three/addons/exporters/USDZExporter.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import type { FlowVision } from '../integration/FlowVision';
import type { GeoData, M2, OfficialGroup, StatusLevel, Variant } from '../core/types';
import { snapshot, zoneOrder } from '../core/snapshot';
import { extrudePolygon, flatPolygon, parkMiller, ribbon } from '../map/geometry';
import { pointInPolygon } from '../map/coordinates';
import { WALL_HEIGHT } from '../map/zones';
import { STYLE } from '../rendering/style';
import { getShopIndex } from '../buildings/shops';
import { BOARD_PHI0, boardAnchor } from './marker-board';
import { planCrowd, type CrowdPlan } from './crowd-plan';

// ── parametri (aleși pentru lizibilitate pe masă și pentru mărimea fișierului) ──────────────────────────────────────
/** latura lungă a machetei (m), cu soclul */
export const MODEL_SIZE_M = 0.8;
/** marginea soclului în jurul incintei (m, la scara festivalului; ca în AR-ul cu planșă) */
const PLINTH_MARGIN = 14;
/** grosimea soclului (m, la scara festivalului; ≈ 1,2 cm pe masă) */
const PLINTH_T = 9;
/** cotele straturilor de teren (m). Construcțiile stau la 0,35 (BASE din building-generator); separațiile ≥ 6 cm
 *  (≈ 0,08 mm pe masă) evită pâlpâirea suprafețelor suprapuse în Quick Look */
const Y = { slabBottom: -0.4, venue: 0, venueEdge: 0.06, lawn: 0.12, plaza: 0.18, alley: 0.24, zone: 0.3, dot: 1.2 };
export const MAX_DOTS = 2500;
export const MAX_TREES = 450;
/** bugetul verificat în teste */
export const BUDGET = { triangles: 300_000, bytes: 8 * 1024 * 1024 };

const STATUS = STYLE.status.map((c) => new THREE.Color(c));
const FLOW_BLUE = new THREE.Color(STYLE.flow);
const PIN = { mov: new THREE.Color('#8e2388'), magenta: new THREE.Color('#e6379f') };
/** media aproximativă a texturii LED a scenelor (gradient mov–roz cu grilă întunecată), pentru emisivul plin */
const LED_AVG = new THREE.Color('#b864c0').multiplyScalar(0.75);
/** obiectele vii care nu intră în machetă (pete de umbră, lumini aditive, evidențieri, depanare) */
const SKIP_NAME = /contact-shadows|noshadow|halo|^debug|reference-map/;

// ── tipuri publice ──────────────────────────────────────────────────────────────────────────────────────────────────
export interface ZoneOccupancy { id: string; occupancy: number; pct: number; level: StatusLevel }

/** intrarea construcției, independentă de FlowVision (folosită și de teste, în Node) */
export interface FestivalExportInput {
  geo: GeoData;
  /** ocuparea pe zone la momentul exportat, în ordinea geo.zones */
  zones: ZoneOccupancy[];
  /** rădăcina construcțiilor (scena vie: fv.scene.structures.root); doar citită */
  structures?: THREE.Object3D | null;
  /** copacii din scena vie (InstancedMesh „trees”); doar citiți */
  trees?: THREE.InstancedMesh | null;
  /** particulele mulțimii (geometria vie: position, aZone, aRank) și câte persoane are o particulă */
  crowd?: { geometry: THREE.BufferGeometry; personsPerParticle: number } | null;
  /** poziția reală a standului desenat (ca la pinii din 3D); implicit din registrul standurilor (getShopIndex) */
  shopPlace?: (id: number) => { x: number; z: number; top?: number } | null;
  pins?: boolean;
  /**
   * Varianta ANIMATĂ (toată seara în buclă): în loc de pereții și punctele unui singur pas, pereți care cresc / scad și
   * își schimbă culoarea la fiecare pas, oameni-simbol care merg pe fluxurile modelului și bara orei pe soclu.
   */
  animation?: AnimationInput | null;
}

export interface AnimationInput {
  /** ocuparea pe zone la fiecare pas (în ordinea geo.zones) */
  steps: ZoneOccupancy[][];
  /** fluxurile modelului: [pas][o][d] (persoane între pasul s−1 și s; ultimul index = afară), zonele în ordinea odZones */
  od?: number[][][] | null;
  odZones?: string[] | null;
  /** secunde de animație pe pas de 5 minute (implicit SECONDS_PER_STEP) */
  secondsPerStep?: number;
  maxTokens?: number;
  seed?: number;
}

/**
 * Derularea implicită: 0,5 s pe pasul de 5 minute = 1 / viteza implicită a redării (2 pași/s, src/core/state.ts), deci
 * seara 16:00–02:55 în ~66 s. Când se știe viteza curentă, durata vine din ea (secondsPerStepForSpeed).
 */
export const SECONDS_PER_STEP = 0.5;
/** limitele duratei unui pas în macheta animată (s): 8 pași/s … 1 pas la 2 s */
export const SECONDS_PER_STEP_MIN = 0.125, SECONDS_PER_STEP_MAX = 2;
/** durata unui pas (s) din viteza redării (pași/s): 1 / viteză, între limite; viteză invalidă → SECONDS_PER_STEP */
export function secondsPerStepForSpeed(speed: number | null | undefined): number {
  if (typeof speed !== 'number' || !Number.isFinite(speed) || speed <= 0) return SECONDS_PER_STEP;
  return Math.min(SECONDS_PER_STEP_MAX, Math.max(SECONDS_PER_STEP_MIN, 1 / speed));
}
export const MAX_TOKENS = 480;

export interface USDZStats {
  triangles: number;
  vertices: number;
  meshes: number;
  materials: number;
  bytes: number;
  /** durata totală; `buildMs` = macheta, `exportMs` = scrierea USDZ */
  ms: number;
  buildMs: number;
  exportMs: number;
  /** punctele mulțimii (ilustrative) și câte persoane reprezintă un punct */
  dots: number;
  personsPerDot: number;
  trees: number;
  pins: number;
  /** scara machetei (m pe masă pentru 1 m din festival) și dimensiunile ei pe masă (m) */
  scale: number;
  sizeM: { w: number; d: number; h: number };
  /** ocuparea exportată: procentul, starea și cota șinei de sus a peretelui (m, la scara festivalului, față de incintă) */
  zones: { id: string; pct: number; level: StatusLevel; wallTopM: number }[];
  /** numărul de triunghiuri pe strat */
  layers: Record<string, number>;
  /** doar varianta animată */
  animation?: { seconds: number; steps: number; tokens: number; personsPerToken: number; samples: number; movesOD: number; movesFix: number; wanders: number; withOD: boolean } | null;
}

export interface USDZResult { blob: Blob; sizeBytes: number; fileName: string; stats: USDZStats; key: string }
export interface BuildOptions { onProgress?: (k: number) => void }

// ── suport ──────────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * AR Quick Look: iPhone / iPad (Safari; Chrome și alte browsere iOS prin WKWebView). Pe desktop: false (inclusiv
 * Safari pe Mac, care răspunde și el „ar” la relList, dar nu are AR).
 */
export function quickLookSupported(): boolean {
  if (typeof document === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1);
  if (!ios) return false;
  const a = document.createElement('a');
  if (a.relList?.supports?.('ar')) return true;
  // în WKWebView (Chrome, Edge, Firefox pe iOS) relList nu știe de „ar”, dar Quick Look funcționează
  return /CriOS\/|EdgiOS\/|FxiOS\/|GSA\/|DuckDuckGo\//.test(ua);
}

// ── acumulatorul de geometrie: triunghiuri grupate pe (strat, aspect) → câte un Mesh pe grup ──────────────────────
interface Look { color: THREE.Color; emissive: THREE.Color; roughness: number; metalness: number }
interface Tris { pos: Float32Array; nor: Float32Array; idx: Uint32Array }
interface Bucket { layer: string; look: Look; pos: number[]; nor: number[]; idx: number[]; name?: string }

const _c = new THREE.Color();
/** culoare HDR (> 1, pentru bloom în 3D) → aceeași nuanță, cel mult 1 pe canal */
function unHdr(c: THREE.Color): THREE.Color {
  const m = Math.max(c.r, c.g, c.b);
  return m > 1 ? c.multiplyScalar(1 / m) : c;
}
/** cuantizare în sRGB (32 de trepte pe canal): instanțele cu „respirație” sau evidențiere ajung în câteva grupuri */
function quant(c: THREE.Color): THREE.Color {
  unHdr(c);
  c.getRGB(_c, THREE.SRGBColorSpace);
  const q = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 31) / 31;
  return c.setRGB(q(_c.r), q(_c.g), q(_c.b), THREE.SRGBColorSpace);
}
const look = (color: THREE.Color | string, emissive: THREE.Color | string = '#000000', roughness = 0.85, metalness = 0): Look =>
  ({ color: quant(new THREE.Color(color)), emissive: quant(new THREE.Color(emissive)), roughness: Math.round(roughness * 10) / 10, metalness: Math.round(metalness * 10) / 10 });
const lookKey = (l: Look) => `${l.color.getHexString()}${l.emissive.getHexString()}${l.roughness}${l.metalness}`;

class Acc {
  readonly buckets = new Map<string, Bucket>();
  private _n = new THREE.Matrix3();
  private _v = new THREE.Vector3();

  bucket(layer: string, l: Look, name?: string): Bucket {
    const key = name ? `${layer}|${name}` : `${layer}|${lookKey(l)}`;
    let b = this.buckets.get(key);
    if (!b) { b = { layer, look: l, pos: [], nor: [], idx: [], name }; this.buckets.set(key, b); }
    return b;
  }

  /** adaugă triunghiurile transformate cu `m` (identitate dacă lipsește); `lift` ridică rezultatul (m) */
  add(b: Bucket, t: Tris, m?: THREE.Matrix4 | null, lift = 0) {
    const base = b.pos.length / 3;
    const v = this._v;
    if (m) {
      this._n.getNormalMatrix(m);
      for (let i = 0; i < t.pos.length; i += 3) {
        v.set(t.pos[i], t.pos[i + 1], t.pos[i + 2]).applyMatrix4(m);
        b.pos.push(v.x, v.y + lift, v.z);
        v.set(t.nor[i], t.nor[i + 1], t.nor[i + 2]).applyMatrix3(this._n).normalize();
        b.nor.push(v.x, v.y, v.z);
      }
    } else {
      for (let i = 0; i < t.pos.length; i += 3) { b.pos.push(t.pos[i], t.pos[i + 1] + lift, t.pos[i + 2]); b.nor.push(t.nor[i], t.nor[i + 1], t.nor[i + 2]); }
    }
    const flip = !!m && m.determinant() < 0;
    for (let i = 0; i < t.idx.length; i += 3) {
      if (flip) b.idx.push(base + t.idx[i], base + t.idx[i + 2], base + t.idx[i + 1]);
      else b.idx.push(base + t.idx[i], base + t.idx[i + 1], base + t.idx[i + 2]);
    }
  }

  addGeometry(layer: string, l: Look, g: THREE.BufferGeometry | null, opts: { both?: boolean; name?: string } = {}) {
    if (!g) return;
    const t = toTris(g);
    const b = this.bucket(layer, l, opts.name);
    this.add(b, t);
    if (opts.both) this.add(b, flipTris(t));
    g.dispose();
  }

  /** un Mesh pe grup (vârfurile identice comasate), materialele comune între grupuri cu același aspect */
  meshes(mats = new Map<string, THREE.MeshStandardMaterial>()): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    const counters = new Map<string, number>();
    for (const b of this.buckets.values()) {
      if (!b.idx.length) continue;
      let g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
      g.setIndex(b.idx);
      const merged = mergeVertices(g, 1e-4);
      if (merged !== g) { g.dispose(); g = merged; }
      g.computeBoundingBox();
      const k = lookKey(b.look);
      let m = mats.get(k);
      if (!m) {
        m = new THREE.MeshStandardMaterial({ color: b.look.color, emissive: b.look.emissive, roughness: b.look.roughness, metalness: b.look.metalness });
        mats.set(k, m);
      }
      const mesh = new THREE.Mesh(g, m);
      const n = (counters.get(b.layer) ?? 0) + 1; counters.set(b.layer, n);
      mesh.name = b.name ?? `${b.layer}_${n}`;
      mesh.userData.layer = b.layer;
      out.push(mesh);
      b.pos = []; b.nor = []; b.idx = [];
    }
    return out;
  }
}

/** geometria ca triunghiuri indexate, doar poziție + normală (copie) */
function toTris(g: THREE.BufferGeometry): Tris {
  let geo = g;
  if (!geo.getAttribute('normal')) { geo = g.clone(); geo.computeVertexNormals(); }
  const p = geo.getAttribute('position'), n = geo.getAttribute('normal');
  const pos = new Float32Array(p.count * 3), nor = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    pos[i * 3] = p.getX(i); pos[i * 3 + 1] = p.getY(i); pos[i * 3 + 2] = p.getZ(i);
    nor[i * 3] = n.getX(i); nor[i * 3 + 1] = n.getY(i); nor[i * 3 + 2] = n.getZ(i);
  }
  const idx = geo.index ? Uint32Array.from(geo.index.array as ArrayLike<number>) : Uint32Array.from({ length: p.count - (p.count % 3) }, (_, i) => i);
  if (geo !== g) geo.dispose();
  return { pos, nor, idx };
}

/** doar triunghiurile `tris` (indici de triunghi), cu vârfurile renumerotate */
function subset(t: Tris, tris: number[]): Tris {
  const map = new Map<number, number>();
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  for (const f of tris) for (let k = 0; k < 3; k++) {
    const v = t.idx[f * 3 + k];
    let j = map.get(v);
    if (j === undefined) { j = map.size; map.set(v, j); pos.push(t.pos[v * 3], t.pos[v * 3 + 1], t.pos[v * 3 + 2]); nor.push(t.nor[v * 3], t.nor[v * 3 + 1], t.nor[v * 3 + 2]); }
    idx.push(j);
  }
  return { pos: Float32Array.from(pos), nor: Float32Array.from(nor), idx: Uint32Array.from(idx) };
}

/** fața din spate (USDZ nu are materiale cu două fețe): ordinea inversă, normalele întoarse */
function flipTris(t: Tris): Tris {
  const idx = new Uint32Array(t.idx.length);
  for (let i = 0; i < t.idx.length; i += 3) { idx[i] = t.idx[i]; idx[i + 1] = t.idx[i + 2]; idx[i + 2] = t.idx[i + 1]; }
  return { pos: t.pos, nor: t.nor.map((v) => -v), idx };
}

/**
 * Geometriile parametrice vii au multe segmente (sfere de 40 × 28, tor de 96): se refac cu mai puține segmente.
 * Doar dacă geometria n-a fost mutată / rotită după creare (cutia ei e cea canonică); altfel rămâne neschimbată.
 */
function simplified(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = (g as THREE.BufferGeometry & { parameters?: Record<string, number & boolean> }).parameters;
  if (!p) return g;
  let canon: THREE.BufferGeometry | null = null, low: THREE.BufferGeometry | null = null;
  switch (g.type) {
    case 'SphereGeometry':
      if (p.widthSegments <= 16) return g;
      canon = new THREE.SphereGeometry(p.radius, p.widthSegments, p.heightSegments, p.phiStart, p.phiLength, p.thetaStart, p.thetaLength);
      low = new THREE.SphereGeometry(p.radius, 16, 10, p.phiStart, p.phiLength, p.thetaStart, p.thetaLength);
      break;
    case 'CylinderGeometry':
      if (p.radialSegments <= 10) return g;
      canon = new THREE.CylinderGeometry(p.radiusTop, p.radiusBottom, p.height, p.radialSegments, p.heightSegments, p.openEnded, p.thetaStart, p.thetaLength);
      low = new THREE.CylinderGeometry(p.radiusTop, p.radiusBottom, p.height, 10, 1, p.openEnded, p.thetaStart, p.thetaLength);
      break;
    case 'ConeGeometry':
      if (p.radialSegments <= 10) return g;
      canon = new THREE.ConeGeometry(p.radius, p.height, p.radialSegments, p.heightSegments, p.openEnded, p.thetaStart, p.thetaLength);
      low = new THREE.ConeGeometry(p.radius, p.height, 10, 1, p.openEnded, p.thetaStart, p.thetaLength);
      break;
    case 'TorusGeometry':
      if (p.tubularSegments <= 48) return g;
      canon = new THREE.TorusGeometry(p.radius, p.tube, p.radialSegments, p.tubularSegments, p.arc);
      low = new THREE.TorusGeometry(p.radius, p.tube, Math.min(6, p.radialSegments), 48, p.arc);
      break;
    case 'RingGeometry':
      if (p.thetaSegments <= 32) return g;
      canon = new THREE.RingGeometry(p.innerRadius, p.outerRadius, p.thetaSegments, p.phiSegments, p.thetaStart, p.thetaLength);
      low = new THREE.RingGeometry(p.innerRadius, p.outerRadius, 32, 1, p.thetaStart, p.thetaLength);
      break;
    default: return g;
  }
  // cutiile calculate separat (fără a scrie boundingBox în geometria vie)
  const box = (x: THREE.BufferGeometry) => new THREE.Box3().setFromBufferAttribute(x.getAttribute('position') as THREE.BufferAttribute);
  const same = (a: THREE.BufferGeometry, b: THREE.BufferGeometry) => {
    const A = box(a), B = box(b);
    return A.min.distanceTo(B.min) < 1e-4 && A.max.distanceTo(B.max) < 1e-4;
  };
  const ok = same(g, canon);
  canon.dispose();
  if (ok) return low;
  low.dispose();
  return g;
}

// ── materialele vii → aspectul din machetă ──────────────────────────────────────────────────────────────────────────
type AnyMat = THREE.Material & { color?: THREE.Color; isMeshStandardMaterial?: boolean; isShaderMaterial?: boolean; isPointsMaterial?: boolean; isLineBasicMaterial?: boolean; isSpriteMaterial?: boolean; vertexColors?: boolean };

/** null = nu intră în machetă (shader propriu, aditiv, aproape invizibil) */
function lookFrom(mat: AnyMat, tint: THREE.Color | null): Look | null {
  if (!mat.visible || mat.isShaderMaterial || mat.isPointsMaterial || mat.isLineBasicMaterial || mat.isSpriteMaterial) return null;
  if (mat.blending === THREE.AdditiveBlending) return null;
  if (mat.transparent && mat.opacity < 0.15) return null;
  if (mat.isMeshStandardMaterial) {
    const s = mat as unknown as THREE.MeshStandardMaterial;
    const color = s.color.clone(); if (tint) color.multiply(tint);
    const em = s.emissive.clone().multiplyScalar(s.emissiveIntensity);
    if (s.emissiveMap) em.multiply(LED_AVG);
    return look(color, em, s.roughness, s.metalness);
  }
  if (mat.color) {
    // material neiluminat (accente, dungi, contururi): culoarea devine emisivă, peste un fond închis
    const c = unHdr(mat.color.clone().multiply(tint ?? _one));
    const k = mat.transparent ? Math.max(0.55, mat.opacity) : 1;
    const e = c.clone().multiplyScalar(k);
    return look(e.clone().multiplyScalar(0.25), e, 0.8, 0);
  }
  return null;
}
const _one = new THREE.Color(1, 1, 1);

/** subseturile unei geometrii pe material (grupuri) și pe culoarea pe vârf (dungi); restul culorilor pe vârf → media */
function partsOf(g: THREE.BufferGeometry, mats: AnyMat[]): { t: Tris; mat: AnyMat; vtint: THREE.Color | null }[] {
  const src = simplified(g);
  const t = toTris(src);
  const nTri = t.idx.length / 3;
  const groups = Array.isArray(mats) && mats.length > 1 && src.groups.length ? src.groups : [{ start: 0, count: t.idx.length, materialIndex: 0 }];
  const col = src === g ? g.getAttribute('color') : null;
  const meanColor = (): THREE.Color | null => {
    const c = g.getAttribute('color'); if (!c) return null;
    const m = new THREE.Color(0, 0, 0);
    for (let i = 0; i < c.count; i++) { m.r += c.getX(i); m.g += c.getY(i); m.b += c.getZ(i); }
    return m.multiplyScalar(1 / Math.max(1, c.count));
  };
  const out: { t: Tris; mat: AnyMat; vtint: THREE.Color | null }[] = [];
  for (const gr of groups) {
    const mat = mats[gr.materialIndex ?? 0] ?? mats[0];
    if (!mat) continue;
    const f0 = Math.floor(gr.start / 3), f1 = Math.min(nTri, f0 + Math.floor(gr.count / 3));
    const tris: number[] = []; for (let f = f0; f < f1; f++) tris.push(f);
    if (mat.vertexColors && col) {
      // dungi: puține culori distincte → câte un subset pe culoare; altfel (degrade) → culoarea medie
      const byKey = new Map<string, { tris: number[]; c: THREE.Color }>();
      for (const f of tris) {
        const v = t.idx[f * 3];
        const c = new THREE.Color(col.getX(v), col.getY(v), col.getZ(v));
        const key = c.getHexString();
        let e = byKey.get(key); if (!e) { e = { tris: [], c }; byKey.set(key, e); }
        e.tris.push(f);
      }
      if (byKey.size <= 6) { for (const e of byKey.values()) out.push({ t: subset(t, e.tris), mat, vtint: e.c }); continue; }
      out.push({ t: tris.length === nTri ? t : subset(t, tris), mat, vtint: meanColor() });
      continue;
    }
    out.push({ t: tris.length === nTri ? t : subset(t, tris), mat, vtint: mat.vertexColors ? meanColor() : null });
  }
  if (src !== g) src.dispose();
  return out;
}

// ── straturile machetei ─────────────────────────────────────────────────────────────────────────────────────────────
/** copii ale construcțiilor vii, cu matricele „coapte” față de rădăcina lor; instanțele → geometrie comasată */
function addStructures(acc: Acc, root: THREE.Object3D) {
  root.updateWorldMatrix(true, true);
  const rootInv = root.matrixWorld.clone().invert();
  const rel = new THREE.Matrix4(), mi = new THREE.Matrix4(), tint = new THREE.Color();
  const visit = (o: THREE.Object3D) => {
    if (o !== root && !o.visible) return;
    if (SKIP_NAME.test(o.name)) return;
    rel.multiplyMatrices(rootInv, o.matrixWorld);
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) {
      const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as AnyMat[];
      const layer = (o as THREE.InstancedMesh).isInstancedMesh && o.name.startsWith('shops') ? 'shops' : 'buildings';
      const parts = partsOf(mesh.geometry, mats);
      // suprafețele plate neiluminate (contururi pe piațetă / teren, linii) se ridică puțin peste suprafața de sub ele
      let y0 = Infinity, y1 = -Infinity;
      for (const p of parts) for (let i = 1; i < p.t.pos.length; i += 3) { y0 = Math.min(y0, p.t.pos[i]); y1 = Math.max(y1, p.t.pos[i]); }
      const flatOverlay = mats.every((m) => !m.isMeshStandardMaterial) && y1 - y0 < 0.05;
      const lift = flatOverlay ? 0.06 : 0;
      const inst = o as THREE.InstancedMesh;
      if (inst.isInstancedMesh) {
        for (let i = 0; i < inst.count; i++) {
          inst.getMatrixAt(i, mi);
          mi.premultiply(rel);
          if (inst.instanceColor) inst.getColorAt(i, tint); else tint.setRGB(1, 1, 1);
          for (const p of parts) {
            const t = p.vtint ? tint.clone().multiply(p.vtint) : tint;
            const l = lookFrom(p.mat, t); if (!l) continue;
            acc.add(acc.bucket(layer, l), p.t, mi, lift);
          }
        }
      } else {
        for (const p of parts) {
          const l = lookFrom(p.mat, p.vtint); if (!l) continue;
          acc.add(acc.bucket(layer, l), p.t, rel, lift);
        }
      }
    } else if ((o as THREE.LineSegments).isLineSegments) {
      addEdgeLines(acc, o as THREE.LineSegments, rel);
    }
    for (const c of o.children) visit(c);
  };
  visit(root);
}

/** contururile de neon (LineSegments orizontale) → benzi subțiri emisive (Quick Look nu desenează linii) */
function addEdgeLines(acc: Acc, o: THREE.LineSegments, rel: THREE.Matrix4) {
  const m = o.material as AnyMat;
  if (Array.isArray(o.material) || !m.color || !m.visible) return;
  const p = o.geometry.getAttribute('position'); if (!p) return;
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  const W = 0.45;
  for (let i = 0; i + 1 < p.count; i += 2) {
    a.fromBufferAttribute(p, i).applyMatrix4(rel); b.fromBufferAttribute(p, i + 1).applyMatrix4(rel);
    if (Math.abs(a.y - b.y) > 0.01) continue;
    const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz); if (L < 1e-3) continue;
    const nx = (-dz / L) * (W / 2), nz = (dx / L) * (W / 2), y = a.y + 0.02, v = pos.length / 3;
    pos.push(a.x + nx, y, a.z + nz, a.x - nx, y, a.z - nz, b.x - nx, y, b.z - nz, b.x + nx, y, b.z + nz);
    nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    // fața în sus: (a+n, b+n, b−n) are normala +y dacă n e la stânga direcției; ordinea se alege după semn
    idx.push(v, v + 2, v + 1, v, v + 3, v + 2);
  }
  if (!idx.length) return;
  const t: Tris = { pos: Float32Array.from(pos), nor: Float32Array.from(nor), idx: Uint32Array.from(idx) };
  // orientarea feței: dacă primul triunghi privește în jos, se întoarce tot setul
  const e1 = new THREE.Vector3(pos[6] - pos[0], pos[7] - pos[1], pos[8] - pos[2]), e2 = new THREE.Vector3(pos[3] - pos[0], pos[4] - pos[1], pos[5] - pos[2]);
  const up = e1.cross(e2).y >= 0;
  const c = unHdr(m.color.clone()).multiplyScalar(Math.max(0.6, m.transparent ? m.opacity : 1));
  acc.add(acc.bucket('buildings', look(c.clone().multiplyScalar(0.25), c, 0.8)), up ? t : flipTris(t));
}

/** terenul simplificat al incintei: placa, conturul, peluzele, piațetele, aleile (fără mare, străzi, case) */
function addGround(acc: Acc, geo: GeoData) {
  const outline = geo.outline.pts;
  const inside = (pts: M2[]) => { let n = 0; for (const p of pts) if (pointInPolygon(p, outline)) n++; return n >= pts.length / 2; };
  acc.addGeometry('ground', look('#1c1a25', '#07060b', 0.9), extrudePolygon(outline, Y.venue - Y.slabBottom, Y.slabBottom));
  acc.addGeometry('ground', look('#3b3650', '#1a1724', 0.8), closedRibbon(outline, 2.4, Y.venueEdge));
  for (const s of geo.lawns) if (inside(s.pts)) acc.addGeometry('ground', look('#163a2b', '#05120c', 0.95), flatPolygon(s.pts, Y.lawn));
  for (const s of geo.plazas) acc.addGeometry('ground', look('#3a3350', '#120f1a', 0.75), flatPolygon(s.pts, Y.plaza));
  // aleile din incintă (bucățile din afara conturului nu intră, ca în AR-ul cu planșă)
  const alleyLook = look('#6a6080', '#221d2e', 0.75);
  for (const a of geo.alleys) {
    let run: M2[] = [];
    const flush = () => { if (run.length > 1) acc.addGeometry('ground', alleyLook, ribbon(run, 6, Y.alley)); run = []; };
    for (let i = 1; i < a.pts.length; i++) {
      const p = a.pts[i - 1], q = a.pts[i];
      const inV = pointInPolygon(p, outline) || pointInPolygon(q, outline) || pointInPolygon([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], outline);
      if (inV) { if (!run.length) run.push(p); run.push(q); } else flush();
    }
    flush();
  }
}

/** bandă pe un contur închis (fără punctul repetat la final) */
function closedRibbon(pts: M2[], w: number, h: number) {
  const p = pts.length > 2 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1] ? pts : [...pts, pts[0]];
  return ribbon(p, w, h);
}

/** octaedru cu normale netede (6 vârfuri, 8 triunghiuri): copaci, puncte */
function bead(): Tris {
  const pos = Float32Array.from([1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1]);
  const idx = Uint32Array.from([0, 2, 4, 4, 2, 1, 1, 2, 5, 5, 2, 0, 4, 3, 0, 1, 3, 4, 5, 3, 1, 0, 3, 5]);
  return { pos, nor: pos.slice(), idx };
}

/** icosaedru cu normale netede (12 vârfuri, 20 de triunghiuri): capul pinilor */
function smoothIco(): Tris {
  const src = new THREE.IcosahedronGeometry(1, 0);
  src.deleteAttribute('normal'); src.deleteAttribute('uv');
  const g = mergeVertices(src, 1e-4); src.dispose();
  g.computeVertexNormals();
  const t = toTris(g); g.dispose();
  return t;
}

/** copacii vii, simplificați: cel mult MAX_TREES (pas determinist), octaedre netede cu aceeași poziție și mărime */
function addTrees(acc: Acc, trees: THREE.InstancedMesh | null | undefined): number {
  if (!trees?.isInstancedMesh || trees.count === 0) return 0;
  trees.updateWorldMatrix(true, false);
  const parentInv = trees.parent ? trees.parent.matrixWorld.clone().invert() : new THREE.Matrix4();
  const rel = new THREE.Matrix4().multiplyMatrices(parentInv, trees.matrixWorld);
  const step = Math.max(1, Math.ceil(trees.count / MAX_TREES));
  const t = bead(), m = new THREE.Matrix4(), b = acc.bucket('trees', look('#1a4630', '#07180f', 1));
  let n = 0;
  for (let i = 0; i < trees.count; i += step) { trees.getMatrixAt(i, m); m.premultiply(rel); acc.add(b, t, m, Y.lawn - 0.4); n++; }
  return n;
}

/**
 * Ocuparea: pentru fiecare zonă, conturul (culoarea stării), pereții din benzi orizontale până la WALL_HEIGHT(procent)
 * și șina de sus (nivelul), plus stâlpi în colțuri. Benzile și șina au fețe pe ambele părți.
 */
function addZones(acc: Acc, geo: GeoData, zones: ZoneOccupancy[]): USDZStats['zones'] {
  const out: USDZStats['zones'] = [];
  geo.zones.forEach((z, i) => {
    const s = zones[i];
    if (!s) return;
    // procent nedefinit (capacitate 0) → peretele minim, fără NaN în fișier
    const H = WALL_HEIGHT(Number.isFinite(s.pct) ? s.pct : 0), base = Y.zone, top = base + H;
    const c = STATUS[s.level];
    const rail = look(c.clone().multiplyScalar(0.45), c, 0.6);
    const band = look(c.clone().multiplyScalar(0.3), c.clone().multiplyScalar(0.55), 0.7);
    const quad = z.quad;
    // conturul de pe sol și șina de sus (bandă orizontală, ambele fețe)
    acc.addGeometry('zones', rail, closedRibbon(quad, 1.4, base), { name: `zone-rail-${z.id}` });
    acc.addGeometry('zones', rail, closedRibbon(quad, 1.6, top), { name: `zone-rail-${z.id}`, both: true });
    // benzile: una jos, apoi la ~3,5 m, ultima chiar sub șină (aspect de hologramă; înălțimea = ocuparea)
    const n = Math.max(1, Math.round(H / 3.5)), step = H / n, th = Math.min(0.9, step * 0.4);
    const bands: [number, number][] = [[base, base + Math.min(1.2, H * 0.5)]];
    for (let j = 1; j < n; j++) bands.push([base + j * step - th / 2, base + j * step + th / 2]);
    bands.push([top - 1.0, top]);
    acc.addGeometry('zones', band, wallBands(quad, bands), { name: `zone-wall-${z.id}`, both: true });
    // stâlpii din colțuri (citirea înălțimii din orice unghi)
    for (const p of quad) {
      const g = new THREE.BoxGeometry(0.9, H, 0.9); g.translate(p[0], base + H / 2, -p[1]);
      acc.addGeometry('zones', rail, g, { name: `zone-rail-${z.id}` });
    }
    out.push({ id: z.id, pct: s.pct, level: s.level, wallTopM: top - Y.venue });
  });
  return out;
}

/** fâșii verticale pe conturul unui poligon, între cotele date (o singură față; fața din spate se adaugă separat) */
function wallBands(quad: M2[], bands: [number, number][]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  const n = quad.length;
  for (const [y0, y1] of bands) for (let i = 0; i < n; i++) {
    const a = quad[i], b = quad[(i + 1) % n];
    const ax = a[0], az = -a[1], bx = b[0], bz = -b[1];
    const L = Math.hypot(bx - ax, bz - az) || 1, nx = (bz - az) / L, nz = -(bx - ax) / L;
    const v = pos.length / 3;
    pos.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y1, az);
    nor.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
    // ordinea vârfurilor potrivită cu normala (n = direcția (dz, −dx))
    idx.push(v, v + 2, v + 1, v, v + 3, v + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/**
 * Mulțimea: puncte ILUSTRATIVE. Din particulele scenei vii (aceleași poziții) sunt „vizibile” cele cu rangul sub
 * ocupare / persoane-pe-particulă, ca în 3D; apoi se păstrează cel mult MAX_DOTS, proporțional pe zone.
 * Fără particule vii: puncte eșantionate determinist în amprenta zonei (în incintă), proporțional cu ocuparea.
 */
function addCrowd(acc: Acc, geo: GeoData, zones: ZoneOccupancy[], crowd: FestivalExportInput['crowd']): { dots: number; personsPerDot: number } {
  const t = bead(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1.5, 1.1, 1.5), v = new THREE.Vector3();
  const base = new THREE.Color(STYLE.crowd.base);
  const buckets = STATUS.map((c, lvl) => {
    const k = base.clone().lerp(c, STYLE.crowd.tintStrength);
    return acc.bucket('crowd', look(k.clone().multiplyScalar(0.5), k.clone().multiplyScalar(0.85), 0.6), `crowd-${lvl}`);
  });
  const put = (x: number, z: number, lvl: StatusLevel) => { acc.add(buckets[lvl], t, m.compose(v.set(x, Y.dot, z), q, sc)); };
  const total = zones.reduce((s, z) => s + Math.max(0, z.occupancy), 0);
  const pos = crowd?.geometry.getAttribute('position'), zAttr = crowd?.geometry.getAttribute('aZone'), rAttr = crowd?.geometry.getAttribute('aRank');
  const R = crowd?.personsPerParticle ?? 0;
  if (pos && zAttr && rAttr && R > 0 && pos.count === zAttr.count) {
    const capacity = new Array(zones.length).fill(0);
    for (let i = 0; i < zAttr.count; i++) { const z = Math.round(zAttr.getX(i)); if (z >= 0 && z < capacity.length) capacity[z]++; }
    const visible = zones.map((z, i) => Math.floor(Math.min(capacity[i], Math.max(0, z.occupancy) / R)));
    const sum = visible.reduce((a, b) => a + b, 0);
    if (sum > 0) {
      const k = Math.min(1, MAX_DOTS / sum);
      const keep = visible.map((n) => Math.round(n * k));
      let dots = 0;
      for (let i = 0; i < pos.count; i++) {
        const z = Math.round(zAttr.getX(i));
        if (z < 0 || z >= keep.length || rAttr.getX(i) >= keep[z]) continue;
        put(pos.getX(i), pos.getZ(i), zones[z].level); dots++;
      }
      return { dots, personsPerDot: R / k };
    }
    return { dots: 0, personsPerDot: R };
  }
  // fără particule vii: eșantionare proprie în amprenta zonei
  const per = Math.max(10, Math.ceil(total / MAX_DOTS));
  let dots = 0;
  geo.zones.forEach((z, zi) => {
    const s = zones[zi]; if (!s) return;
    const n = Math.round(Math.max(0, s.occupancy) / per);
    const rnd = parkMiller(1000 + zi * 7919);
    const [p0, p1, , p3] = z.quad;
    for (let r = 0; r < n; r++) {
      for (let tries = 0; tries < 30; tries++) {
        const a = rnd(), b = rnd();
        const c: M2 = [p0[0] + a * (p1[0] - p0[0]) + b * (p3[0] - p0[0]), p0[1] + a * (p1[1] - p0[1]) + b * (p3[1] - p0[1])];
        if (!pointInPolygon(c, geo.outline.pts)) continue;
        put(c[0], -c[1], s.level); dots++; break;
      }
    }
  });
  return { dots, personsPerDot: per };
}

const CAT_GROUP: Record<string, OfficialGroup> = { scena: 'locatii', experienta: 'experiente', sport: 'sport', music: 'music', food: 'food', cafe: 'cafe', fashion: 'fashion', partener: 'parteneri' };

/** poziția standului desenat (aceeași regulă ca pinii din 3D, FlowVision.standPlace) */
function defaultShopPlace(id: number): { x: number; z: number; top?: number } | null {
  const s = getShopIndex().get(id);
  if (!s?.position) return null;
  if (s.mode === 'stand' && s.ground) return { x: s.ground.x, z: s.ground.z, top: 2 * s.position.y - s.ground.y };
  if (s.mode === 'fatada' && s.ground && s.position.y - s.ground.y > 2.4) return { x: s.position.x, z: s.position.z, top: s.position.y };
  return null;
}

/** pinii magazinelor: bilă colorată (mov / magenta, ca pe harta oficială) pe o tijă subțire, fără text */
function addPins(acc: Acc, geo: GeoData, place: FestivalExportInput['shopPlace']): number {
  const head = smoothIco();
  const stemG = new THREE.CylinderGeometry(0.2, 0.2, 1, 4, 1, true); stemG.translate(0, 0.5, 0);
  const stem = toTris(stemG); stemG.dispose();
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
  const looks = {
    mov: { head: look(PIN.mov.clone().multiplyScalar(0.5), PIN.mov.clone().multiplyScalar(0.9), 0.4), stem: look(PIN.mov.clone().lerp(_one, 0.35).multiplyScalar(0.4), PIN.mov.clone().lerp(_one, 0.35).multiplyScalar(0.4), 0.5) },
    magenta: { head: look(PIN.magenta.clone().multiplyScalar(0.5), PIN.magenta.clone().multiplyScalar(0.9), 0.4), stem: look(PIN.magenta.clone().lerp(_one, 0.35).multiplyScalar(0.4), PIN.magenta.clone().lerp(_one, 0.35).multiplyScalar(0.4), 0.5) },
  };
  let n = 0;
  for (const v of geo.venues) {
    if (!Number.isFinite(v.at[0]) || !Number.isFinite(v.at[1])) continue;
    const isBar = /^bar\s*\d+$/i.test(v.name.trim());
    const group: OfficialGroup = v.group ?? (isBar ? 'bar' : CAT_GROUP[v.cat] ?? 'locatii');
    const color = v.pin ?? (group === 'fashion' || group === 'parteneri' ? 'magenta' : 'mov');
    const major = group === 'locatii' || group === 'experiente' || group === 'sport' || group === 'music';
    let pl: ReturnType<NonNullable<FestivalExportInput['shopPlace']>> = null;
    try { pl = (place ?? defaultShopPlace)(v.id); } catch { pl = null; }
    const ok = !!pl && Number.isFinite(pl.x) && Number.isFinite(pl.z) && Math.hypot(pl.x - v.at[0], -pl.z - v.at[1]) < 25;
    const y = Math.max(major ? 9 : 6.5, ok && pl!.top !== undefined && Number.isFinite(pl!.top) ? Math.min(pl!.top + 2.5, 16) : 0);
    const x = ok ? pl!.x : v.at[0], z = ok ? pl!.z : -v.at[1];
    const r = major ? 2.6 : 2.0;
    acc.add(acc.bucket('pins', looks[color].head), head, m.compose(p.set(x, y, z), q, s.set(r, r, r)));
    acc.add(acc.bucket('pins', looks[color].stem), stem, m.compose(p.set(x, Y.alley, z), q, s.set(1, Math.max(0.1, y - r * 0.8 - Y.alley), 1)));
    n++;
  }
  return n;
}

/** soclul (cadrul foii: x = axa u a hărții FLOW, z în jos pe hartă), cu conturul albastru FLOW sus și pe laturi */
function plinth(hw: number, hd: number): THREE.Mesh[] {
  const acc = new Acc();
  const top = Y.slabBottom;
  const box = new THREE.BoxGeometry(2 * hw, PLINTH_T, 2 * hd); box.translate(0, top - PLINTH_T / 2, 0);
  acc.addGeometry('plinth', look('#100e16', '#040307', 0.9), box);
  // conturul de sus, puțin în interiorul marginii (ca în AR-ul cu planșă)
  const inset = 0.6, w = 3.2;
  const outer = new THREE.Shape([new THREE.Vector2(-hw + inset, -hd + inset), new THREE.Vector2(hw - inset, -hd + inset), new THREE.Vector2(hw - inset, hd - inset), new THREE.Vector2(-hw + inset, hd - inset)]);
  outer.holes.push(new THREE.Path([new THREE.Vector2(-hw + inset + w, -hd + inset + w), new THREE.Vector2(-hw + inset + w, hd - inset - w), new THREE.Vector2(hw - inset - w, hd - inset - w), new THREE.Vector2(hw - inset - w, -hd + inset + w)]));
  const rg = new THREE.ShapeGeometry(outer); rg.rotateX(-Math.PI / 2); rg.translate(0, top + 0.08, 0);
  const rim = look(FLOW_BLUE.clone().multiplyScalar(0.4), FLOW_BLUE.clone().multiplyScalar(0.85), 0.5);
  acc.addGeometry('plinth', rim, rg);
  // fâșia luminoasă de pe laturi, sub muchia de sus
  const band = new THREE.BoxGeometry(2 * hw + 0.12, 1.4, 2 * hd + 0.12); band.translate(0, top - 1.3, 0);
  acc.addGeometry('plinth', rim, band);
  return acc.meshes();
}

// ── varianta animată: toată seara în buclă ─────────────────────────────────────────────────────────────────────────
const ANIM_FPS = 30;
/** scară „ascunsă” (USD nu iubește scara 0): obiectul se strânge într-un punct */
const HIDE = 1e-4;
/** cota bazei oamenilor-simbol (pe pavaj, peste alei) */
const TOKEN_Y = Y.zone + 0.05;

type Vec3 = [number, number, number];
interface Key { t: number; v: Vec3 }

/** pistă Vector3 din chei în pași: timpi strict crescători, rulajele de valori egale reduse la capete */
function vecTrack(name: string, keys: Key[], sps: number): THREE.VectorKeyframeTrack {
  const k = keys.filter((x) => Number.isFinite(x.t) && x.v.every(Number.isFinite)).sort((a, b) => a.t - b.t);
  const out: Key[] = [];
  for (const x of k) {
    const prev = out[out.length - 1];
    if (prev && x.t <= prev.t) { if (x.t === prev.t) { prev.v = x.v; continue; } x.t = prev.t + 1e-3; }
    out.push({ t: x.t, v: x.v });
  }
  const same = (a: Vec3, b: Vec3) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
  const kept = out.filter((x, i) => i === 0 || i === out.length - 1 || !(same(out[i - 1].v, x.v) && same(out[i + 1].v, x.v)));
  return new THREE.VectorKeyframeTrack(name, kept.map((x) => x.t * sps), kept.flatMap((x) => x.v));
}

/** pereții zonelor: câte un grup pe zonă și stare (verde / galben / roșu); cel activ are înălțimea = ocuparea pasului */
function animatedZones(geo: GeoData, steps: ZoneOccupancy[][], mats: Map<string, THREE.MeshStandardMaterial>): { groups: THREE.Group[]; keys: Map<THREE.Group, Key[]> } {
  const Href = WALL_HEIGHT(100);
  const groups: THREE.Group[] = [];
  const keys = new Map<THREE.Group, Key[]>();
  geo.zones.forEach((z, zi) => {
    const cx = z.quad.reduce((s, p) => s + p[0], 0) / z.quad.length, cn = z.quad.reduce((s, p) => s + p[1], 0) / z.quad.length;
    const quad: M2[] = z.quad.map((p) => [p[0] - cx, p[1] - cn]);
    for (let lvl = 0 as StatusLevel; lvl <= 2; lvl = (lvl + 1) as StatusLevel) {
      const acc = new Acc();
      const c = STATUS[lvl];
      const rail = look(c.clone().multiplyScalar(0.45), c, 0.6);
      const band = look(c.clone().multiplyScalar(0.3), c.clone().multiplyScalar(0.55), 0.7);
      const H = Href;
      acc.addGeometry('zones', rail, closedRibbon(quad, 1.4, 0), { name: 'rail' });
      acc.addGeometry('zones', rail, closedRibbon(quad, 1.6, H), { name: 'rail', both: true });
      const n = Math.round(H / 3.5), st = H / n, th = Math.min(0.9, st * 0.4);
      const bands: [number, number][] = [[0, 1.2]];
      for (let j = 1; j < n; j++) bands.push([j * st - th / 2, j * st + th / 2]);
      bands.push([H - 1.0, H]);
      acc.addGeometry('zones', band, wallBands(quad, bands), { name: 'band', both: true });
      for (const p of quad) { const g = new THREE.BoxGeometry(0.9, H, 0.9); g.translate(p[0], H / 2, -p[1]); acc.addGeometry('zones', rail, g, { name: 'rail' }); }
      const g = new THREE.Group(); g.name = `zona_${zi}_${lvl}`; g.position.set(cx, Y.zone, -cn);
      for (const m of acc.meshes(mats)) { m.name = `${g.name}_${m.name}`; g.add(m); }
      const k: Key[] = [];
      let prevOn = false;
      steps.forEach((row, s) => {
        const o = row[zi];
        const on = !!o && o.level === lvl;
        const h = WALL_HEIGHT(o && Number.isFinite(o.pct) ? o.pct : 0) / Href;
        const v: Vec3 = on ? [1, h, 1] : [HIDE, HIDE, HIDE];
        // schimbarea de stare: o comutare scurtă la pas, nu o micșorare lentă pe tot pasul
        if (s > 0 && on !== prevOn) k.push({ t: s - 0.02, v: prevOn ? [1, h, 1] : [HIDE, HIDE, HIDE] });
        k.push({ t: s, v });
        prevOn = on;
      });
      g.scale.set(...k[0].v);
      groups.push(g); keys.set(g, k);
    }
  });
  return { groups, keys };
}

/** oamenii-simbol: un octaedru alungit (≈ 6,5 m, adică ~5 mm pe masă), aceeași geometrie și același material */
function tokenGeometry(): THREE.BufferGeometry {
  const t = bead();
  const g = new THREE.BufferGeometry();
  const pos = Array.from(t.pos), nor = Array.from(t.nor);
  for (let i = 0; i < pos.length; i += 3) { pos[i] *= 1.7; pos[i + 1] = pos[i + 1] * 3.2 + 3.2; pos[i + 2] *= 1.7; }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(Array.from(t.idx));
  g.computeVertexNormals();
  return g;
}

/** cifre cu 7 segmente, culcate pe soclu (citite din fața machetei): pentru orele de pe bara timpului */
const SEG: Record<string, string> = { 0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg', 5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };
function addDigits(acc: Acc, l: Look, text: string, cx: number, zNear: number, y: number, w = 2.2, h = 3.6, t = 0.55) {
  const gap = w * 0.55;
  const totalW = text.length * w + (text.length - 1) * gap;
  [...text].forEach((ch, i) => {
    const x0 = cx - totalW / 2 + i * (w + gap) + w / 2;
    const box = (gx: number, gy: number, bw: number, bh: number) => { const b = new THREE.BoxGeometry(bw, 0.25, bh); b.translate(x0 + gx, y, zNear - gy); acc.addGeometry('clock', l, b); };
    for (const s of SEG[ch] ?? '') {
      if (s === 'a') box(0, h, w, t); else if (s === 'g') box(0, h / 2, w, t); else if (s === 'd') box(0, 0, w, t);
      else if (s === 'f') box(-w / 2, h * 0.75, t, h / 2); else if (s === 'b') box(w / 2, h * 0.75, t, h / 2);
      else if (s === 'e') box(-w / 2, h * 0.25, t, h / 2); else if (s === 'c') box(w / 2, h * 0.25, t, h / 2);
    }
  });
}

/** bara orei pe marginea din față a soclului: fundal, gradații din oră în oră, orele pare, bara care crește */
function addClock(root: THREE.Group, hw: number, hd: number, S: number, mats: Map<string, THREE.MeshStandardMaterial>): { meshes: THREE.Mesh[]; bar: THREE.Mesh } {
  const acc = new Acc();
  const top = Y.slabBottom, x0 = -hw + 12, x1 = hw - 12, L = x1 - x0, zb = hd - 6.2;
  const dim = look('#2a2438', '#0d0b13', 0.8), tick = look('#cfc8e6', '#5b5470', 0.6), digit = look('#e9e4ff', '#8a83b0', 0.6);
  const bg = new THREE.BoxGeometry(L, 0.3, 1.2); bg.translate(x0 + L / 2, top + 0.15, zb); acc.addGeometry('clock', dim, bg);
  for (let s = 0; s < S; s += 12) {
    const x = x0 + (L * s) / Math.max(1, S - 1), major = s % 24 === 0;
    const b = new THREE.BoxGeometry(0.35, 0.45, major ? 3.4 : 2.2); b.translate(x, top + 0.22, zb); acc.addGeometry('clock', tick, b);
    if (major) addDigits(acc, digit, String((16 + s / 12) % 24).padStart(2, '0'), x, zb - 2.6, top + 0.13);
  }
  const meshes = acc.meshes(mats);
  const bg2 = new THREE.BoxGeometry(L, 0.5, 1.2); bg2.translate(L / 2, 0, 0);
  const flow = look(FLOW_BLUE.clone().multiplyScalar(0.4), FLOW_BLUE.clone().multiplyScalar(0.95), 0.4);
  const key = lookKey(flow);
  let m = mats.get(key);
  if (!m) { m = new THREE.MeshStandardMaterial({ color: flow.color, emissive: flow.emissive, roughness: flow.roughness, metalness: flow.metalness }); mats.set(key, m); }
  const bar = new THREE.Mesh(bg2, m); bar.name = 'ceas_bara'; bar.userData.layer = 'clock';
  bar.position.set(x0, top + 0.3, zb); bar.scale.set(HIDE, 1, 1);
  for (const x of meshes) x.name = `ceas_${x.name}`;
  root.add(...meshes, bar);
  return { meshes: [...meshes, bar], bar };
}

/** locuri posibile pe zone: punctele mulțimii din 3D (care ocolesc clădirile), cel mult 300 pe zonă */
function crowdSpots(geo: GeoData, crowd: FestivalExportInput['crowd']): M2[][] | null {
  const pos = crowd?.geometry.getAttribute('position'), zA = crowd?.geometry.getAttribute('aZone');
  if (!pos || !zA || pos.count !== zA.count) return null;
  const out: M2[][] = geo.zones.map(() => []);
  for (let i = 0; i < pos.count; i++) { const z = Math.round(zA.getX(i)); if (z >= 0 && z < out.length) out[z].push([pos.getX(i), -pos.getZ(i)]); }
  return out.map((a) => (a.length > 300 ? a.filter((_, i) => i % Math.ceil(a.length / 300) === 0) : a));
}

function buildAnimation(input: FestivalExportInput, anim: AnimationInput, content: THREE.Group, root: THREE.Group, hw: number, hd: number) {
  const { geo } = input;
  const S = anim.steps.length;
  if (S < 2) throw new Error('animația cere cel puțin doi pași');
  if (anim.steps.some((r) => r.length !== geo.zones.length)) throw new Error('ocuparea pe pași nu corespunde zonelor din geometrie');
  const sps = anim.secondsPerStep && anim.secondsPerStep > 0 ? anim.secondsPerStep : SECONDS_PER_STEP;
  const mats = new Map<string, THREE.MeshStandardMaterial>();
  const tracks: THREE.KeyframeTrack[] = [];
  const meshes: THREE.Mesh[] = [];

  // pereții
  const zones = animatedZones(geo, anim.steps, mats);
  for (const g of zones.groups) { content.add(g); g.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); }); tracks.push(vecTrack(`${g.name}.scale`, zones.keys.get(g)!, sps)); }

  // oamenii
  const withOD = !!(anim.od && anim.odZones && anim.od.length >= S);
  const plan: CrowdPlan = planCrowd({
    zones: geo.zones.map((z) => ({ id: z.id, quad: z.quad })),
    outline: geo.outline.pts,
    entrances: (geo.entrances ?? []).map((e) => e.at),
    occ: anim.steps.map((r) => r.map((z) => z.occupancy)),
    od: withOD ? anim.od : null, odZones: withOD ? anim.odZones : null,
    spots: crowdSpots(geo, input.crowd),
    maxTokens: anim.maxTokens ?? MAX_TOKENS, seed: anim.seed ?? 2030,
  });
  const tg = tokenGeometry();
  const tl = look(new THREE.Color('#f7d6ea').multiplyScalar(0.55), new THREE.Color('#ffc2e4').multiplyScalar(0.95), 0.5);
  const tm = new THREE.MeshStandardMaterial({ color: tl.color, emissive: tl.emissive, roughness: tl.roughness, metalness: tl.metalness });
  plan.tokens.forEach((tr, i) => {
    const m = new THREE.Mesh(tg, tm); m.name = `om_${i}`; m.userData.layer = 'crowd';
    const p0 = tr.pos[0].p; m.position.set(p0[0], TOKEN_Y, -p0[1]);
    tracks.push(vecTrack(`${m.name}.position`, tr.pos.map((k) => ({ t: k.t, v: [k.p[0], TOKEN_Y, -k.p[1]] as Vec3 })), sps));
    const sk: Key[] = [];
    const ON: Vec3 = [1, 1, 1], OFF: Vec3 = [HIDE, HIDE, HIDE];
    sk.push({ t: 0, v: tr.on.length && tr.on[0][0] <= 0 ? ON : OFF });
    for (const [a, b] of tr.on) {
      if (a > 0) { sk.push({ t: a - 0.01, v: OFF }, { t: a, v: ON }); }
      if (b < S - 1) { sk.push({ t: b, v: ON }, { t: b + 0.01, v: OFF }); }
    }
    const last = tr.on.length && tr.on[tr.on.length - 1][1] >= S - 1 ? ON : OFF;
    sk.push({ t: S - 1, v: last });
    m.scale.set(...sk[0].v);
    tracks.push(vecTrack(`${m.name}.scale`, sk, sps));
    content.add(m); meshes.push(m);
  });

  // ora
  const clock = addClock(root, hw, hd, S, mats);
  meshes.push(...clock.meshes);
  tracks.push(vecTrack(`${clock.bar.name}.scale`, [{ t: 0, v: [HIDE, 1, 1] }, { t: S - 1, v: [1, 1, 1] }], sps));

  const seconds = (S - 1) * sps;
  const clip = new THREE.AnimationClip('seara', seconds, tracks);
  const samples = tracks.reduce((n, t) => n + t.times.length, 0);
  return {
    clip, meshes,
    stats: { seconds, steps: S, tokens: plan.tokens.length, personsPerToken: plan.personsPerToken, samples, movesOD: plan.movesOD, movesFix: plan.movesFix, wanders: plan.wanders, withOD },
  };
}

// ── macheta (fără export): folosită de buildFestivalUSDZ și de teste ────────────────────────────────────────────────
export interface ExportScene {
  scene: THREE.Scene;
  root: THREE.Group;
  /** animația (doar varianta animată) */
  clip: THREE.AnimationClip | null;
  meshes: THREE.Mesh[];
  stats: Omit<USDZStats, 'bytes' | 'ms' | 'buildMs' | 'exportMs'>;
  dispose(): void;
}

export function buildExportScene(input: FestivalExportInput): ExportScene {
  const { geo } = input;
  if (input.zones.length !== geo.zones.length) throw new Error('ocuparea nu corespunde zonelor din geometrie');
  const acc = new Acc();
  addGround(acc, geo);
  if (input.structures) addStructures(acc, input.structures);
  const trees = addTrees(acc, input.trees);
  const anim = input.animation ?? null;
  const zoneStats = anim ? [] : addZones(acc, geo, input.zones);
  const crowd = anim ? { dots: 0, personsPerDot: 0 } : addCrowd(acc, geo, input.zones, input.crowd);
  const pins = input.pins === false ? 0 : addPins(acc, geo, input.shopPlace);

  // cadrul foii: aceeași orientare ca macheta din AR-ul cu planșă (axa u a hărții FLOW pe X), centrată pe incintă
  const anchor = boardAnchor(geo);
  const c = Math.cos(BOARD_PHI0), sn = Math.sin(BOARD_PHI0);
  const rp = geo.outline.pts.map(([E, N]) => [E * c - N * sn, -E * sn - N * c]);
  const x0 = Math.min(...rp.map((p) => p[0])) - PLINTH_MARGIN, x1 = Math.max(...rp.map((p) => p[0])) + PLINTH_MARGIN;
  const z0 = Math.min(...rp.map((p) => p[1])) - PLINTH_MARGIN, z1 = Math.max(...rp.map((p) => p[1])) + PLINTH_MARGIN;
  const hw = (x1 - x0) / 2, hd = (z1 - z0) / 2;
  const scale = MODEL_SIZE_M / Math.max(2 * hw, 2 * hd);

  const scene = new THREE.Scene();
  const root = new THREE.Group(); root.name = 'FLOW_VISION_NIBIRU';
  root.scale.setScalar(scale);
  root.position.y = (PLINTH_T - Y.slabBottom) * scale; // baza soclului pe y = 0
  const board = new THREE.Group(); board.name = 'festival'; board.rotation.y = BOARD_PHI0;
  const content = new THREE.Group(); content.name = 'harta'; content.position.set(-anchor.X, 0, -anchor.Z);
  const meshes = acc.meshes();
  content.add(...meshes);
  board.add(content);
  const base = plinth(hw, hd);
  root.add(...base, board);
  let clip: THREE.AnimationClip | null = null, animStats: USDZStats['animation'] = null;
  const animMeshes: THREE.Mesh[] = [];
  if (anim) {
    const r = buildAnimation(input, anim, content, root, hw, hd);
    clip = r.clip; animStats = r.stats; animMeshes.push(...r.meshes);
  }
  scene.add(root);
  scene.updateMatrixWorld(true);

  const all = [...base, ...meshes, ...animMeshes];
  const layers: Record<string, number> = {};
  let triangles = 0, vertices = 0;
  for (const m of all) {
    const t = (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3;
    triangles += t; vertices += m.geometry.getAttribute('position').count;
    const l = (m.userData.layer as string) ?? 'alte'; layers[l] = (layers[l] ?? 0) + t;
  }
  const box = new THREE.Box3().setFromObject(root, true);
  const size = box.getSize(new THREE.Vector3());
  const materials = new Set(all.map((m) => (m.material as THREE.Material).uuid)).size;
  return {
    scene, root, meshes: all, clip,
    stats: {
      triangles, vertices, meshes: all.length, materials, dots: crowd.dots, personsPerDot: crowd.personsPerDot, trees, pins,
      scale, sizeM: { w: size.x, d: size.z, h: size.y }, zones: zoneStats, layers, animation: animStats,
    },
    dispose() {
      const mats = new Set<THREE.Material>();
      const geos = new Set<THREE.BufferGeometry>();
      for (const m of all) { geos.add(m.geometry); mats.add(m.material as THREE.Material); }
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      scene.clear();
    },
  };
}

/** scrie macheta ca USDZ (arhivă zip necomprimată, primul fișier model.usda, date aliniate la 64 de octeți) */
export async function exportUSDZ(scene: THREE.Object3D, clip: THREE.AnimationClip | null = null): Promise<Uint8Array<ArrayBuffer>> {
  const exporter = new USDZExporter();
  return exporter.parseAsync(scene, {
    quickLookCompatible: true,
    includeAnchoringProperties: true,
    ar: { anchoring: { type: 'plane' }, planeAnchoring: { alignment: 'horizontal' } },
    onlyVisible: true,
    // Quick Look redă singur animația din fișier, în buclă
    animations: clip ? [clip] : [],
    animationFrameRate: ANIM_FPS,
  } as never);
}

const nextFrame = () => new Promise<void>((r) => setTimeout(r, 0));

/** construiește și exportă macheta dintr-o intrare independentă de FlowVision */
export async function buildUSDZFromInput(input: FestivalExportInput, opts: BuildOptions & { key?: string; fileName?: string } = {}): Promise<USDZResult> {
  const t0 = now();
  const step = async (k: number) => { try { opts.onProgress?.(k); } catch { /* progresul e doar informativ */ } await nextFrame(); };
  await step(0.05);
  const ex = buildExportScene(input);
  const t1 = now();
  await step(0.55);
  try {
    const data = await exportUSDZ(ex.scene, ex.clip);
    const t2 = now();
    const blob = new Blob([data], { type: 'model/vnd.usdz+zip' });
    await step(1);
    return {
      blob, sizeBytes: data.byteLength, fileName: opts.fileName ?? 'flow-vision-nibiru.usdz', key: opts.key ?? '',
      stats: { ...ex.stats, bytes: data.byteLength, ms: t2 - t0, buildMs: t1 - t0, exportMs: t2 - t1 },
    };
  } finally {
    ex.dispose();
  }
}
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

// ── legătura cu FlowVision ──────────────────────────────────────────────────────────────────────────────────────────
/** ce citește exportul din FlowVision (toate câmpurile sunt publice; nimic privat) */
type FVLike = Pick<FlowVision, 'geo' | 'replay' | 'store' | 'scene'> & { mobilityRun?: FlowVision['mobilityRun']; knownSteps?: number };
// FLOW: în ziua live, macheta animată merge doar până la pasul curent, nu prin pașii încă nesimulați
const stepsOf = (fv: Pick<FVLike, 'replay' | 'knownSteps'>) => Math.min(fv.replay?.steps ?? 0, fv.knownSteps ?? Infinity);

const keyOf = (fv: FVLike) => { const s = fv.store.state; return `${s.variant}|${s.seed}|${s.step}`; };

/**
 * Ocuparea la pasul NUMERIC curent (instantaneul autoritar, aceleași cifre ca etichetele și panoul): procentul dă
 * înălțimea pereților, pragurile 60 / 85 % dau starea (src/core/snapshot.ts → src/core/status.ts).
 */
export function currentZoneOccupancy(fv: FVLike): ZoneOccupancy[] {
  const st = fv.store.state;
  const order = zoneOrder(fv.replay, fv.geo.zones.map((z) => z.id));
  return snapshot(fv.replay, st.variant as Variant, st.seed, st.step, order).map((s) => ({ id: s.id, occupancy: s.occupancy, pct: s.pct, level: s.level }));
}

/** intrarea exportului din instanța vie (doar citire) */
export function inputFromFlowVision(fv: FVLike): FestivalExportInput {
  if (!fv?.geo || !fv.replay || !fv.scene) throw new Error('FLOW Vision nu s-a încărcat încă. Încercați din nou peste câteva secunde.');
  const sc = fv.scene as unknown as { structures?: { root?: THREE.Object3D }; ground?: { root?: THREE.Object3D }; crowd?: { geometry?: THREE.BufferGeometry; personsPerParticle?: number } };
  const trees = sc.ground?.root?.getObjectByName('trees') as THREE.InstancedMesh | undefined;
  const cg = sc.crowd?.geometry, R = sc.crowd?.personsPerParticle;
  return {
    geo: fv.geo,
    zones: currentZoneOccupancy(fv),
    structures: sc.structures?.root ?? null,
    trees: trees?.isInstancedMesh ? trees : null,
    crowd: cg && typeof R === 'number' && R > 0 ? { geometry: cg, personsPerParticle: R } : null,
    pins: true,
  };
}

type Entry = { key: string; promise: Promise<USDZResult>; result: USDZResult | null };
/** câte o intrare pe fel de machetă: „moment” (pasul curent) și „seara” (animată) */
const caches = { moment: new WeakMap<object, Entry>(), seara: new WeakMap<object, Entry>() };
const cache = caches.moment;
/** cheia machetei animate: varianta, sămânța și durata pasului (din viteza redării) */
const animKeyOf = (fv: FVLike) => { const s = fv.store.state; return `seara|${s.variant}|${s.seed}|${secondsPerStepForSpeed(s.speed)}|${stepsOf(fv)}`; };

/** durata machetei animate (s) pentru starea curentă: (pași − 1) × durata pasului din viteza redării */
export function animationSecondsFor(fv: Pick<FVLike, 'store' | 'replay' | 'knownSteps'>): number {
  return Math.max(0, stepsOf(fv) - 1) * secondsPerStepForSpeed(fv.store.state.speed);
}

/** intrarea variantei animate: ocuparea la toți pașii (aceleași cifre ca etichetele) și fluxurile modelului, dacă s-au încărcat */
export function animationInputFromFlowVision(fv: FVLike): FestivalExportInput {
  const base = inputFromFlowVision(fv);
  const st = fv.store.state;
  const order = zoneOrder(fv.replay, fv.geo.zones.map((z) => z.id));
  const steps: ZoneOccupancy[][] = [];
  for (let s = 0; s < stepsOf(fv); s++) steps.push(snapshot(fv.replay, st.variant as Variant, st.seed, s, order).map((x) => ({ id: x.id, occupancy: x.occupancy, pct: x.pct, level: x.level })));
  const m = fv.mobilityRun ?? null;
  const ok = !!m && m.variant === st.variant && m.seed === st.seed;
  return { ...base, zones: steps[Math.min(st.step, steps.length - 1)], animation: { steps, od: ok ? m!.odPerStep : null, odZones: ok ? m!.zones : null, seed: st.seed, secondsPerStep: secondsPerStepForSpeed(st.speed) } };
}

export function getCachedFestivalAnimationUSDZ(fv: FlowVision | FVLike): USDZResult | null {
  const c = caches.seara.get(fv);
  return c && c.result && c.key === animKeyOf(fv) ? c.result : null;
}

/**
 * Macheta ANIMATĂ a serii (16:00–02:55, în buclă; un pas durează 1 / viteza redării, ~66 s la 2 pași/s): pereții urmăresc
 * ocuparea pas cu pas, oamenii-simbol merg pe fluxurile modelului, bara de pe soclu arată ora. E o ÎNREGISTRARE: Quick
 * Look o redă singur, fără pauză și fără legătură cu laptopul. Cache pe variantă, sămânță și viteză (nu pe pasul curent).
 */
export async function buildFestivalAnimationUSDZ(fv: FlowVision | FVLike, opts: BuildOptions = {}): Promise<USDZResult> {
  if (!fv?.store) throw new Error('FLOW Vision nu s-a încărcat încă. Încercați din nou peste câteva secunde.');
  const key = animKeyOf(fv);
  const c = caches.seara.get(fv);
  if (c && c.key === key) {
    if (c.result) { try { opts.onProgress?.(1); } catch { /* informativ */ } return c.result; }
    return c.promise;
  }
  const st = fv.store.state;
  const entry: Entry = { key, result: null, promise: Promise.resolve(null as never) };
  entry.promise = (async () => {
    try {
      const r = await buildUSDZFromInput(animationInputFromFlowVision(fv), { ...opts, key, fileName: `flow-vision-nibiru-${st.variant}-seed${st.seed}-seara.usdz` });
      entry.result = r;
      return r;
    } catch (e) {
      if (caches.seara.get(fv) === entry) caches.seara.delete(fv);
      throw new Error(`Animația pentru AR nu a putut fi generată: ${(e as Error)?.message ?? String(e)}`);
    }
  })();
  caches.seara.set(fv, entry);
  return entry.promise;
}

/** modelul deja construit pentru starea curentă (seed / pas / variantă), sau null; sincron, pentru gestul utilizatorului */
export function getCachedFestivalUSDZ(fv: FlowVision | FVLike): USDZResult | null {
  const c = cache.get(fv);
  return c && c.result && c.key === keyOf(fv) ? c.result : null;
}

/**
 * Macheta festivalului la momentul curent, ca USDZ. Se reia din cache dacă seed-ul, pasul și varianta nu s-au
 * schimbat (și apelurile simultane împart aceeași construcție). Durează câteva secunde pe telefon: `onProgress(k)`, k ∈ [0, 1].
 */
export async function buildFestivalUSDZ(fv: FlowVision | FVLike, opts: BuildOptions = {}): Promise<USDZResult> {
  if (!fv?.store) throw new Error('FLOW Vision nu s-a încărcat încă. Încercați din nou peste câteva secunde.');
  const key = keyOf(fv);
  const c = cache.get(fv);
  if (c && c.key === key) {
    if (c.result) { try { opts.onProgress?.(1); } catch { /* informativ */ } return c.result; }
    return c.promise;
  }
  const st = fv.store.state;
  const entry: { key: string; promise: Promise<USDZResult>; result: USDZResult | null } = { key, result: null, promise: Promise.resolve(null as never) };
  entry.promise = (async () => {
    try {
      const input = inputFromFlowVision(fv);
      const r = await buildUSDZFromInput(input, { ...opts, key, fileName: `flow-vision-nibiru-${st.variant}-seed${st.seed}-pas${st.step}.usdz` });
      entry.result = r;
      return r;
    } catch (e) {
      if (cache.get(fv) === entry) cache.delete(fv);
      throw new Error(`Modelul pentru AR nu a putut fi generat: ${(e as Error)?.message ?? String(e)}`);
    }
  })();
  cache.set(fv, entry);
  return entry.promise;
}

let lastUrl: string | null = null;
let revokeTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Deschide AR Quick Look pentru un USDZ deja generat. Trebuie apelată SINCRON dintr-un gest al utilizatorului
 * (clic / atingere): iOS deschide Quick Look doar ca urmare directă a unui gest. Același mecanism ca model-viewer pentru
 * modele generate: <a rel="ar" href="blob:…#allowsContentScaling=1" download> cu un <img> în interior, apoi click().
 */
export function openQuickLookBlob(blob: Blob, fileName = 'flow-vision-nibiru.usdz'): void {
  if (!quickLookSupported()) throw new Error('AR pe masă (Quick Look) e disponibil doar pe iPhone sau iPad, în Safari sau Chrome.');
  if (!blob || !blob.size) throw new Error('Modelul pentru AR e gol; generați-l din nou.');
  if (lastUrl) { URL.revokeObjectURL(lastUrl); lastUrl = null; }
  if (revokeTimer) { clearTimeout(revokeTimer); revokeTimer = null; }
  const typed = blob.type === 'model/vnd.usdz+zip' ? blob : new Blob([blob], { type: 'model/vnd.usdz+zip' });
  const url = URL.createObjectURL(typed);
  lastUrl = url;
  const a = document.createElement('a');
  a.setAttribute('rel', 'ar');
  a.setAttribute('href', `${url}#allowsContentScaling=1`);
  a.setAttribute('download', fileName);
  a.style.display = 'none';
  a.appendChild(document.createElement('img')); // Quick Look cere un <img> ca prim copil al legăturii
  document.body.appendChild(a);
  try {
    a.click();
  } finally {
    a.remove();
    // Quick Look citește fișierul după click: adresa se eliberează mai târziu (sau la următoarea deschidere)
    revokeTimer = setTimeout(() => { if (lastUrl === url) { URL.revokeObjectURL(url); lastUrl = null; } revokeTimer = null; }, 120_000);
  }
}

/**
 * Construiește (sau ia din cache) macheta momentului curent și deschide Quick Look. Dacă modelul e deja în cache,
 * deschiderea se face sincron, în același gest. Altfel construirea poate dura și iOS poate refuza deschiderea după
 * așteptare: atunci apelantul folosește doi pași (buildFestivalUSDZ → buton „Deschide pe masă” → openQuickLookBlob).
 */
export async function openQuickLook(fv: FlowVision | FVLike, opts: BuildOptions = {}): Promise<void> {
  if (!quickLookSupported()) throw new Error('AR pe masă (Quick Look) e disponibil doar pe iPhone sau iPad, în Safari sau Chrome.');
  const ready = getCachedFestivalUSDZ(fv);
  if (ready) { openQuickLookBlob(ready.blob, ready.fileName); return; }
  const r = await buildFestivalUSDZ(fv, opts);
  openQuickLookBlob(r.blob, r.fileName);
}
