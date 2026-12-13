/**
 * Pinii magazinelor, ca pe harta oficială NIBIRU 2026: câte un pin rotund pe fiecare loc din `geo.venues` (146),
 * mov (#8e2388) sau magenta (#e6379f), cu inel alb și codul alb (cifră sau literă); barurile fără cod au un pahar.
 * Pe hartă culorile sunt stinse (`pinMapColor`), inelul nu e alb pur și aura e slabă: pinii rămân discreți față de zone.
 *
 * Randare (2 apeluri de desenare în total):
 *  - pinii: UN singur apel instanțiat (un pătrat orientat spre cameră pe instanță). Discul, inelul și aura se
 *    calculează în shader (margini curate la orice mărime); cifrele vin dintr-un atlas generat pe canvas.
 *  - tijele: UN apel LineSegments (doar în 3D), de la sol până la pin.
 * Mărimea pe ecran: diametrul în metri → pixeli după distanța față de cameră, limitat între un minim lizibil și un
 * maxim. Departe, pinii mici devin puncte colorate (fără cifră), ca să nu aglomereze vederea de ansamblu; pinii mari
 * (locații, experiențe, sport, music) rămân cu literă. Foarte departe, toți se estompează.
 * Pinii se desenează peste scenă (fără test de adâncime), sortați de la departe la aproape; etichetele zonelor
 * (DOM) rămân deasupra lor.
 */
import * as THREE from 'three';
import type { GeoData, Mode, OfficialGroup, Venue } from '../core/types';
import type { FestivalScene } from '../rendering/scene';
import { h } from './dom';
import { labelKey, labelOverlay, type Rect } from './labels';
import './shops.css';

// ------------------------------------------------------------------ metadate (legenda oficială)

export type SectionId = 'food' | 'cafe' | 'fashion' | 'parteneri' | 'locatii';
export type PinColor = 'mov' | 'magenta';

/** culorile pinilor de pe harta oficială */
export const PIN_COLOR: Record<PinColor, string> = { mov: '#8e2388', magenta: '#e6379f' };

export const GROUP_LABEL: Record<OfficialGroup, string> = {
  locatii: 'Locații NIBIRU', experiente: 'Experiențe', sport: 'Sport', music: 'Music Spot',
  food: 'Food Corner', cafe: 'Cafenea / Bar', fashion: 'Fashion Street', parteneri: 'Parteneri', bar: 'Bar',
};

/** secțiunile directorului, în ordinea legendei oficiale */
export const SECTIONS: { id: SectionId; title: string; chip: string; pin: PinColor; groups: OfficialGroup[] }[] = [
  { id: 'food', title: 'Food Corner', chip: 'Food', pin: 'mov', groups: ['food'] },
  { id: 'cafe', title: 'Cafenea / Bar', chip: 'Cafenea / Bar', pin: 'mov', groups: ['cafe', 'bar'] },
  { id: 'fashion', title: 'Fashion Street', chip: 'Fashion', pin: 'magenta', groups: ['fashion'] },
  { id: 'parteneri', title: 'Parteneri', chip: 'Parteneri', pin: 'magenta', groups: ['parteneri'] },
  { id: 'locatii', title: 'Locații & Experiențe', chip: 'Locații', pin: 'mov', groups: ['locatii', 'experiente', 'sport', 'music'] },
];

/**
 * Culoarea pinului PE HARTĂ: aceeași nuanță ca în legenda oficială, dar mai stinsă (saturație și luminozitate mai mici),
 * ca pinii să nu concureze cu zonele și cu starea lor. Directorul și fișa păstrează culorile oficiale.
 */
export function pinMapColor(hex: string, out = new THREE.Color()): THREE.Color {
  const hsl = { h: 0, s: 0, l: 0 };
  out.set(hex).getHSL(hsl);
  return out.setHSL(hsl.h, hsl.s * 0.5, Math.min(hsl.l, 0.5) * 0.9);
}

/** grupa după categoria internă, când geo.json nu are încă `group` */
const CAT_GROUP: Record<string, OfficialGroup> = {
  scena: 'locatii', experienta: 'experiente', sport: 'sport', music: 'music', food: 'food', cafe: 'cafe', fashion: 'fashion', partener: 'parteneri',
};

export interface ShopMeta {
  id: number;
  venue: Venue;
  /** numele afișat (cel din date, cu diacritice) */
  name: string;
  group: OfficialGroup;
  section: SectionId;
  /** codul oficial („12”, „B”); null dacă lipsește din date */
  code: string | null;
  pin: PinColor;
  color: string;
  /** pin mare (locații, experiențe, sport, music) */
  major: boolean;
  /** pictograma folosită când nu există cod */
  icon: 'cup' | 'dot' | null;
  /** text normalizat (fără diacritice, litere mici) pentru căutare */
  search: string;
}

/** fără diacritice, litere mici (ă→a, ș→s, ț→t…) */
export const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function shopMeta(v: Venue): ShopMeta {
  const isBar = /^bar\s*\d+$/i.test(v.name.trim());
  const group: OfficialGroup = v.group ?? (isBar ? 'bar' : CAT_GROUP[v.cat] ?? 'locatii');
  const code = v.code && v.code.trim() ? v.code.trim().toUpperCase() : null;
  const pin: PinColor = v.pin ?? (group === 'fashion' || group === 'parteneri' ? 'magenta' : 'mov');
  const major = group === 'locatii' || group === 'experiente' || group === 'sport' || group === 'music';
  const section = (SECTIONS.find((s) => s.groups.includes(group)) ?? SECTIONS[4]).id;
  const sec = SECTIONS.find((s) => s.id === section)!;
  return {
    id: v.id, venue: v, name: v.name, group, section, code, pin, color: PIN_COLOR[pin], major,
    icon: code ? null : group === 'bar' || group === 'cafe' ? 'cup' : 'dot',
    search: norm(`${v.name} ${v.officialName ?? ''} ${GROUP_LABEL[group]} ${sec.title} ${code ? `cod ${code}` : ''}`),
  };
}

/** ordinea din legendă: literele, apoi cifrele (numeric), apoi fără cod (după nume, „Bar 2” înainte de „Bar 10”) */
export function compareShops(a: ShopMeta, b: ShopMeta): number {
  const k = (m: ShopMeta) => (!m.code ? 2 : /^\d+$/.test(m.code) ? 1 : 0);
  const ka = k(a), kb = k(b);
  if (ka !== kb) return ka - kb;
  if (ka === 1) return Number(a.code) - Number(b.code);
  if (ka === 0 && a.code !== b.code) return a.code! < b.code! ? -1 : 1;
  return a.name.localeCompare(b.name, 'ro', { numeric: true });
}

/** pictograma paharului (DOM), aceeași formă ca în atlas */
export const CUP_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 7.5h11L16 20H8z"/><path d="M7.4 13h9.2L16 20H8z" fill="currentColor"/><path d="M12.6 12.5 15 3.5h2.8"/></svg>';

/** insigna pinului în DOM (rânduri, fișă): cercul colorat cu inel alb și codul */
export function pinBadge(m: ShopMeta, extra = ''): HTMLElement {
  const el = h('span', { class: `fv-shop-badge${m.major ? ' fv-major' : ''}${extra ? ` ${extra}` : ''}`, style: `--c:${m.color}`, 'aria-hidden': 'true' });
  if (m.code) { el.textContent = m.code; if (m.code.length > 1) el.classList.add('fv-2'); }
  else if (m.icon === 'cup') el.innerHTML = CUP_SVG;
  else el.append(h('i', {}));
  return el;
}

// ------------------------------------------------------------------ atlasul de cifre (canvas)

const CELL = 64, COLS = 16;
/** discul are diametrul 1; celula atlasului acoperă 0,84 din el (interiorul inelului) */
const GLYPH_SPAN = 0.84;
const FONT = '"Barlow Condensed", "Arial Narrow", "Roboto Condensed", Arial, sans-serif';

function drawCell(ctx: CanvasRenderingContext2D, key: string, x: number, y: number) {
  ctx.fillStyle = '#fff'; ctx.strokeStyle = '#fff';
  const cx = x + CELL / 2, cy = y + CELL / 2;
  if (key === 'dot') { ctx.beginPath(); ctx.arc(cx, cy, 6.5, 0, Math.PI * 2); ctx.fill(); return; }
  if (key === 'cup') {
    ctx.lineWidth = 4.4; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x + 19, y + 21); ctx.lineTo(x + 45, y + 21); ctx.lineTo(x + 41, y + 50); ctx.lineTo(x + 23, y + 50); ctx.closePath(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + 21, y + 34); ctx.lineTo(x + 43, y + 34); ctx.lineTo(x + 41, y + 50); ctx.lineTo(x + 23, y + 50); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(x + 33.5, y + 33); ctx.lineTo(x + 39, y + 11); ctx.lineTo(x + 46, y + 11); ctx.stroke();
    return;
  }
  // codul: centrat după conturul real al literelor; două cifre se strâng ca să încapă în cerc
  let size = key.length > 2 ? 30 : 44;
  ctx.font = `700 ${size}px ${FONT}`;
  const maxW = 46;
  let m = ctx.measureText(key);
  if (m.width > maxW) { size = Math.floor((size * maxW) / m.width); ctx.font = `700 ${size}px ${FONT}`; m = ctx.measureText(key); }
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  const left = m.actualBoundingBoxLeft ?? m.width / 2, right = m.actualBoundingBoxRight ?? m.width / 2;
  const asc = m.actualBoundingBoxAscent ?? size * 0.7, desc = m.actualBoundingBoxDescent ?? 0;
  ctx.fillText(key, cx - (right - left) / 2, cy + (asc - desc) / 2);
}

function makeAtlas(keys: string[]) {
  const rows = Math.max(1, Math.ceil(keys.length / COLS));
  const canvas = document.createElement('canvas');
  canvas.width = COLS * CELL; canvas.height = rows * CELL;
  const draw = () => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    keys.forEach((k, i) => drawCell(ctx, k, (i % COLS) * CELL, Math.floor(i / COLS) * CELL));
  };
  draw();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace; // se folosește doar canalul alfa
  tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  return { tex, rows, draw };
}

// ------------------------------------------------------------------ shaderele

const VERT = /* glsl */ `
uniform float uTime;
uniform float uPxPerUnit;
uniform vec2 uViewport;
uniform vec4 uSize;
uniform float uWorld;
uniform float uMajorK;
uniform float uSel;
uniform float uHover;
uniform float uSelT;
uniform float uMotion;
attribute vec3 iPos;
attribute vec4 iData; // celula din atlas, pin mare (0/1), faza oscilației, indexul pinului
attribute vec3 iColor;
varying vec2 vUv;
varying vec3 vColor;
varying float vPx;
varying float vCell;
varying float vSel;
varying float vHov;
void main() {
  float major = iData.y;
  float sel = 1.0 - step(0.5, abs(iData.w - uSel));
  float hov = (1.0 - step(0.5, abs(iData.w - uHover))) * (1.0 - sel);
  vec3 p = iPos;
  p.y += uMotion * sin(uTime * 1.6 + iData.z) * 0.45;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vec4 clip = projectionMatrix * mv;
  float depth = max(1.0, -mv.z);
  float px = uWorld * mix(1.0, uMajorK, major) * uPxPerUnit / depth;
  px = clamp(px, mix(uSize.x, uSize.z, major), mix(uSize.y, uSize.w, major));
  float k = clamp(uSelT / 0.5, 0.0, 1.0);
  float pop = uMotion > 0.5 ? 1.0 + 0.22 * sin(k * 3.14159265) : 1.0;
  px = mix(px, max(px * 1.3, 30.0) * pop, sel);
  px = mix(px, max(px * 1.18, 20.0), hov);
  float quad = mix(1.45, 2.5, sel);
  clip.xy += position.xy * quad * px * 2.0 / uViewport * clip.w;
  gl_Position = clip;
  vUv = position.xy * quad;
  vColor = iColor;
  vPx = px;
  vCell = iData.x;
  vSel = sel;
  vHov = hov;
}`;

const FRAG = /* glsl */ `
uniform sampler2D uAtlas;
uniform vec2 uGrid;
uniform float uWhite;
uniform float uOpacity;
uniform float uSelT;
uniform float uMotion;
varying vec2 vUv;
varying vec3 vColor;
varying float vPx;
varying float vCell;
varying float vSel;
varying float vHov;
void main() {
  float r = length(vUv);
  float aa = 1.0 / vPx;
  float disc = 1.0 - smoothstep(0.5 - aa, 0.5 + 0.5 * aa, r);
  float ringW = clamp(1.5 / vPx, 0.06, 0.16);
  float inner = 1.0 - smoothstep(0.5 - ringW - aa, 0.5 - ringW, r);
  vec3 white = vec3(uWhite);
  vec3 col = mix(white * mix(0.84, 1.0, max(vSel, vHov)), vColor, inner);
  // codul (atlas); apare doar când pinul e destul de mare ca să se poată citi
  vec2 g = vUv / ${GLYPH_SPAN.toFixed(2)} + 0.5;
  vec2 gc = clamp(g, 0.0, 1.0);
  float cell = floor(vCell + 0.5); // valoarea interpolată poate fi 16,99999: o rotunjim
  float cy = floor((cell + 0.5) / uGrid.x);
  float cx = cell - cy * uGrid.x;
  vec2 auv = vec2((cx + gc.x) / uGrid.x, 1.0 - (cy + 1.0 - gc.y) / uGrid.y);
  float inCell = step(0.0, g.x) * step(g.x, 1.0) * step(0.0, g.y) * step(g.y, 1.0);
  float glyph = texture2D(uAtlas, auv, -0.4).a * inCell * inner * smoothstep(11.0, 14.5, vPx);
  col = mix(col, white, glyph);
  // aura în culoarea pinului (lizibil pe fundalul de noapte)
  float halo = (1.0 - smoothstep(0.48, 0.7, r)) * (0.14 + 0.4 * vHov);
  vec3 haloCol = vColor * 1.2 + 0.03;
  if (vSel > 0.5) {
    float ph = uMotion > 0.5 ? fract(uSelT / 1.6) : 0.6;
    float pr = mix(0.56, 1.2, ph);
    float pulse = (1.0 - smoothstep(0.0, 0.045 + aa, abs(r - pr))) * (uMotion > 0.5 ? 1.0 - ph : 0.85);
    float ring = (1.0 - smoothstep(0.0, 0.03 + aa, abs(r - 0.62))) * 0.95;
    halo = max(halo, max(pulse, ring));
    haloCol = mix(vColor * 1.4 + 0.05, white, max(ring, 0.45));
  }
  float a = disc + halo * (1.0 - disc);
  vec3 rgb = (col * disc + haloCol * halo * (1.0 - disc)) / max(a, 1e-4);
  gl_FragColor = vec4(rgb, a * uOpacity);
  if (gl_FragColor.a < 0.003) discard;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// ------------------------------------------------------------------ dimensiuni (aceleași în shader și în JS)

/** diametrul pinului mic (m); pinii mari sunt de MAJOR_K ori mai mari */
const WORLD_D = 5.5, MAJOR_K = 1.6;
/** limitele în pixeli CSS: [mic min, mic max, mare min, mare max] */
const SIZE = [6, 30, 17, 44] as const;
/** înălțimea pinilor deasupra solului (m) */
const H_MINOR = 6.5, H_MAJOR = 9;
/** sub această distanță (m) a camerei față de țintă apar numele magazinelor */
export const NAMES_DISTANCE = 250;

export interface PinScreen { x: number; y: number; px: number }

export class ShopPins {
  readonly metas: ShopMeta[];
  readonly group = new THREE.Group();
  private mesh: THREE.Mesh;
  private stems: THREE.LineSegments;
  private material: THREE.ShaderMaterial;
  private stemMat: THREE.LineBasicMaterial;
  private geom: THREE.InstancedBufferGeometry;
  private stemGeom: THREE.BufferGeometry;
  private tex: THREE.Texture;
  private aPos: THREE.InstancedBufferAttribute; private aData: THREE.InstancedBufferAttribute; private aColor: THREE.InstancedBufferAttribute;
  private anchors: THREE.Vector3[] = [];
  private colors: THREE.Color[] = [];
  private cells: number[] = [];
  private phases: number[] = [];
  private byId = new Map<number, number>();
  private order: number[] = [];
  private depth: Float32Array;
  private dirty = true;
  private lastPos = new THREE.Vector3(Infinity, 0, 0); private lastDir = new THREE.Vector3();
  private camDir = new THREE.Vector3();
  private v = new THREE.Vector3();
  private size = new THREE.Vector2(1, 1);
  private pxPerUnit = 1000;
  private clock = 0; private selT0 = 0;
  private selIdx = -1; private hovIdx = -1;
  private disposed = false;
  /** ecranul împărțit: fiecare jumătate are viewport-ul ei (mărimea pinilor în px se calculează pe el) */
  private split = false;
  private vp = new THREE.Vector4();
  /** comutatorul utilizatorului (din director) */
  enabled = true;

  /**
   * `place` (opțional): poziția reală a standului desenat (x, z și cota de sus), dacă modulul clădirilor o știe;
   * altfel pinul stă pe `venue.at`.
   */
  constructor(geo: GeoData, private scene: FestivalScene, place?: (id: number) => { x: number; z: number; top?: number } | null) {
    this.metas = geo.venues.map(shopMeta);
    const n = this.metas.length;
    // celulele atlasului: punctul, paharul, apoi codurile prezente în date
    const codes = [...new Set(this.metas.map((m) => m.code).filter((c): c is string => !!c))].sort();
    const keys = ['dot', 'cup', ...codes];
    const cellOf = new Map(keys.map((k, i) => [k, i]));
    const atlas = makeAtlas(keys);
    this.tex = atlas.tex;
    // cu fontul condensat încărcat, cifrele de pe două poziții arată ca pe harta oficială: redesenăm atlasul
    void document.fonts?.load(`700 44px ${FONT}`).then(() => { if (!this.disposed) { atlas.draw(); this.tex.needsUpdate = true; } }).catch(() => undefined);

    this.metas.forEach((m, i) => {
      this.byId.set(m.id, i);
      let p: ReturnType<NonNullable<typeof place>> = null;
      try { p = place?.(m.id) ?? null; } catch { p = null; }
      const ok = !!p && Number.isFinite(p.x) && Number.isFinite(p.z) && Math.hypot(p.x - m.venue.at[0], -p.z - m.venue.at[1]) < 25;
      const y = Math.max(m.major ? H_MAJOR : H_MINOR, ok && p!.top !== undefined && Number.isFinite(p!.top) ? Math.min(p!.top + 2.5, 16) : 0);
      this.anchors.push(ok ? new THREE.Vector3(p!.x, y, p!.z) : new THREE.Vector3(m.venue.at[0], y, -m.venue.at[1]));
      this.colors.push(pinMapColor(m.color));
      this.cells.push(cellOf.get(m.code ?? m.icon ?? 'dot') ?? 0);
      this.phases.push(((m.id * 2.399963) % (Math.PI * 2)));
      this.order.push(i);
    });
    this.depth = new Float32Array(n);

    // pinii: un pătrat (−0,5…0,5) instanțiat
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aData = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iPos', this.aPos); g.setAttribute('iData', this.aData); g.setAttribute('iColor', this.aColor);
    g.instanceCount = n;
    this.geom = g;
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uPxPerUnit: { value: 1000 }, uViewport: { value: new THREE.Vector2(1, 1) },
        uSize: { value: new THREE.Vector4(SIZE[0], SIZE[1], SIZE[2], SIZE[3]) }, uWorld: { value: WORLD_D }, uMajorK: { value: MAJOR_K },
        uSel: { value: -1 }, uHover: { value: -1 }, uSelT: { value: 0 }, uMotion: { value: 1 },
        uAtlas: { value: this.tex }, uGrid: { value: new THREE.Vector2(COLS, atlas.rows) }, uWhite: { value: 1 }, uOpacity: { value: 1 },
      },
      vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.name = 'shop-pins'; this.mesh.frustumCulled = false; this.mesh.renderOrder = 30;
    // în split, scena se desenează de două ori cu viewport pe jumătate: pinii își iau mărimea viewport-ului curent,
    // altfel ar ieși turtiți pe orizontală (tot un singur apel de desenare pe jumătate)
    this.mesh.onBeforeRender = (renderer) => {
      if (!this.split) return;
      renderer.getCurrentViewport(this.vp);
      const pr = renderer.getPixelRatio() || 1;
      (this.material.uniforms.uViewport.value as THREE.Vector2).set(this.vp.z / pr, this.vp.w / pr);
      this.material.uniformsNeedUpdate = true;
    };

    // tijele: de la sol până sub pin, în culoarea pinului (deschisă)
    const sp = new Float32Array(n * 6), sc = new Float32Array(n * 6);
    const white = new THREE.Color('#ffffff');
    this.metas.forEach((_, i) => {
      const a = this.anchors[i];
      sp.set([a.x, 0.25, a.z, a.x, a.y, a.z], i * 6);
      const c = this.colors[i].clone().lerp(white, 0.35);
      sc.set([c.r * 0.5, c.g * 0.5, c.b * 0.5, c.r, c.g, c.b], i * 6);
    });
    this.stemGeom = new THREE.BufferGeometry();
    this.stemGeom.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    this.stemGeom.setAttribute('color', new THREE.BufferAttribute(sc, 3));
    this.stemMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.75, depthWrite: false, toneMapped: false, fog: false });
    this.stems = new THREE.LineSegments(this.stemGeom, this.stemMat);
    this.stems.name = 'shop-stems'; this.stems.frustumCulled = false; this.stems.renderOrder = 29;

    this.group.name = 'shop-pins';
    this.group.add(this.stems, this.mesh);
    scene.scene.add(this.group);
    this.writeAttributes();
  }

  get visible() { return this.group.visible; }
  get selectedIndex() { return this.selIdx; }
  get hoverIndex() { return this.hovIdx; }
  /** ancora pinului (citire; nu o modifica) */
  anchorOf(i: number): THREE.Vector3 { return this.anchors[i]; }
  meta(id: number): ShopMeta | null { const i = this.byId.get(id); return i === undefined ? null : this.metas[i]; }
  indexOf(id: number) { return this.byId.get(id) ?? -1; }
  /** punctul de la sol de sub pin (pentru zborul camerei) */
  groundOf(id: number, out = new THREE.Vector3()): THREE.Vector3 | null {
    const i = this.byId.get(id);
    return i === undefined ? null : out.set(this.anchors[i].x, 0, this.anchors[i].z);
  }

  /** pinul selectat (pulsează); null = niciunul */
  select(id: number | null) {
    const i = id === null ? -1 : this.byId.get(id) ?? -1;
    if (i === this.selIdx) return;
    this.selIdx = i; this.selT0 = this.clock; this.dirty = true;
    this.material.uniforms.uSel.value = i;
  }

  /** pinul de sub cursor (sau rândul din director peste care e mouse-ul) */
  setHover(id: number | null) {
    const i = id === null ? -1 : this.byId.get(id) ?? -1;
    if (i === this.hovIdx) return;
    this.hovIdx = i; this.dirty = true;
    this.material.uniforms.uHover.value = i;
  }

  /** înainte de randare: vizibilitate, uniforme, ordinea de desenare (de la departe la aproape) */
  beforeRender(t: number, o: { mode: Mode; split: boolean; reducedMotion: boolean }) {
    this.clock = t;
    // WebXR („AR pe masă”): pinii rămân (machetă 3D văzută de aproape); în AR-ul cu planșă rămân ascunși
    const xr = this.scene.renderer.xr.isPresenting;
    // în ecranul împărțit pinii rămân pe ambele jumătăți (clicul îl mapează FlowVision pe vederea întreagă)
    const show = this.enabled && (xr || (o.mode !== 'ar' && !this.scene.arCamera));
    this.split = o.split && !xr;
    this.group.visible = show;
    if (!show) return;
    this.stems.visible = xr || o.mode === '3d';
    const cam = this.scene.activeCamera;
    this.scene.renderer.getSize(this.size);
    // în XR randarea are pixeli fizici (raport 1): mărimile rămân în pixeli CSS, ca pe ecranul obișnuit
    if (xr) this.size.multiplyScalar(Math.max(1, window.innerHeight) / Math.max(1, this.size.y));
    this.pxPerUnit = this.size.y / (2 * Math.tan(THREE.MathUtils.degToRad(cam.getEffectiveFOV()) / 2));
    const u = this.material.uniforms;
    (u.uViewport.value as THREE.Vector2).copy(this.size);
    u.uPxPerUnit.value = this.pxPerUnit;
    u.uTime.value = t;
    u.uMotion.value = o.reducedMotion ? 0 : 1;
    u.uSelT.value = this.selIdx >= 0 ? t - this.selT0 : 0;
    // cu post-procesare (bloom), albul pur ar străluci și ar estompa cifrele: îl ținem sub pragul bloom-ului
    u.uWhite.value = this.scene.post.composer && !xr ? 0.72 : 1;
    const dist = cam.position.distanceTo(this.scene.rig.controls.target);
    u.uOpacity.value = 1 - THREE.MathUtils.smoothstep(dist, 1700, 2600);
    this.stemMat.opacity = 0.75 * u.uOpacity.value;
    // sortare doar când camera s-a mișcat sau s-a schimbat selecția
    cam.getWorldDirection(this.camDir);
    if (this.dirty || this.lastPos.distanceToSquared(cam.position) > 0.04 || this.lastDir.dot(this.camDir) < 0.99999) {
      this.lastPos.copy(cam.position); this.lastDir.copy(this.camDir);
      for (let i = 0; i < this.anchors.length; i++) this.depth[i] = this.v.copy(this.anchors[i]).sub(cam.position).dot(this.camDir);
      this.writeAttributes();
    }
  }

  private writeAttributes() {
    const d = this.depth, o = this.order;
    o.sort((a, b) => d[b] - d[a]);
    // pinul peste care e mouse-ul și cel selectat se desenează ultimele (deasupra)
    for (const top of [this.hovIdx, this.selIdx]) {
      if (top < 0) continue;
      const k = o.indexOf(top);
      if (k >= 0) { o.splice(k, 1); o.push(top); }
    }
    const P = this.aPos.array as Float32Array, D = this.aData.array as Float32Array, C = this.aColor.array as Float32Array;
    for (let k = 0; k < o.length; k++) {
      const i = o[k], a = this.anchors[i], c = this.colors[i];
      P[k * 3] = a.x; P[k * 3 + 1] = a.y; P[k * 3 + 2] = a.z;
      D[k * 4] = this.cells[i]; D[k * 4 + 1] = this.metas[i].major ? 1 : 0; D[k * 4 + 2] = this.phases[i]; D[k * 4 + 3] = i;
      C[k * 3] = c.r; C[k * 3 + 1] = c.g; C[k * 3 + 2] = c.b;
    }
    this.aPos.needsUpdate = true; this.aData.needsUpdate = true; this.aColor.needsUpdate = true;
    this.dirty = false;
  }

  /** mărimea pe ecran (px CSS), aceeași formulă ca în shader (fără animația de selecție) */
  private sizePx(depth: number, i: number) {
    const major = this.metas[i].major;
    let px = (WORLD_D * (major ? MAJOR_K : 1) * this.pxPerUnit) / Math.max(1, depth);
    px = THREE.MathUtils.clamp(px, major ? SIZE[2] : SIZE[0], major ? SIZE[3] : SIZE[1]);
    if (i === this.selIdx) px = Math.max(px * 1.3, 30);
    else if (i === this.hovIdx) px = Math.max(px * 1.18, 20);
    return px;
  }

  /** poziția pe ecran a pinului cu indexul i (px CSS față de canvas); false dacă e în spatele camerei */
  screenOfIndex(i: number, out: PinScreen): boolean {
    const cam = this.scene.activeCamera;
    const v = this.v.copy(this.anchors[i]).applyMatrix4(cam.matrixWorldInverse);
    const depth = -v.z;
    if (depth <= cam.near) return false;
    v.applyMatrix4(cam.projectionMatrix);
    if (v.z > 1) return false;
    out.x = (v.x * 0.5 + 0.5) * this.size.x; out.y = (-v.y * 0.5 + 0.5) * this.size.y; out.px = this.sizePx(depth, i);
    return true;
  }

  /** poziția pe ecran a unui magazin (după id), doar dacă pinii sunt vizibili */
  screenPos(id: number): PinScreen | null {
    const i = this.byId.get(id);
    if (i === undefined || !this.group.visible) return null;
    const out = { x: 0, y: 0, px: 0 };
    return this.screenOfIndex(i, out) ? out : null;
  }

  /** pinul de sub punctul (x, y) în px CSS față de canvas; `slack` = toleranță suplimentară (atingere) */
  pick(x: number, y: number, slack = 0): number | null {
    if (!this.group.visible || this.material.uniforms.uOpacity.value < 0.2) return null;
    const s: PinScreen = { x: 0, y: 0, px: 0 };
    let best = -1, bestScore = Infinity;
    for (let i = 0; i < this.anchors.length; i++) {
      if (!this.screenOfIndex(i, s)) continue;
      // punctele mici (vederea de ansamblu) se aleg doar exact: altfel ar fura clicul de pe zone
      const r = s.px / 2 + (s.px >= 11 ? 3 + slack : 0.5 + slack * 0.5);
      const d = Math.hypot(s.x - x, s.y - y);
      if (d > r) continue;
      const score = d / r - (i === this.selIdx ? 0.25 : 0);
      if (score < bestScore) { bestScore = score; best = i; }
    }
    return best >= 0 ? this.metas[best].id : null;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.group.removeFromParent();
    this.geom.dispose(); this.material.dispose();
    this.stemGeom.dispose(); this.stemMat.dispose();
    this.tex.dispose();
  }
}

// ------------------------------------------------------------------ numele locurilor (DOM): grupate la distanță medie, individuale de aproape

const MAX_NAMES = 20;
/** sub această distanță (m), dar peste NAMES_DISTANCE, apar locurile grupate („Food · 12”) */
export const GROUPS_DISTANCE = 620;
/** înălțimea pastilei de nume (px), aceeași în CSS (.fv-shop-name) */
const LH = 22;
/** lățimea fără text: padding 2×8, punctul 6, spațiul 6, bordura 2×1 (aceeași în CSS) */
const NAME_CHROME = 30;
const NAME_FONT = '500 11px "Geist Variable", "Helvetica Neue", Arial, sans-serif';

interface Group { pos: THREE.Vector3; text: string; color: string; n: number }

/**
 * Numele locurilor, cu cea mai mică prioritate de pe hartă (sub zone și repere):
 *  - distanță medie (NAMES_DISTANCE…GROUPS_DISTANCE): locurile grupate pe zonă și secțiune („Food · 12”);
 *  - de aproape (sub NAMES_DISTANCE): numele individuale, cel mult 20, cele mai apropiate de centrul vederii.
 * Fără suprapuneri: ocolesc etichetele zonelor și reperele așezate în cadrul curent (`labelOverlay`), suprafețele
 * `[data-fv-occlude]` și fișa magazinului. Lățimile se măsoară pe canvas (fără citiri de layout din DOM), pozițiile
 * se rotunjesc la pixelul fizic, iar un nume afișat își păstrează poziția cât timp încape (fără sărituri).
 */
export class ShopNames {
  readonly root = h('div', { class: 'fv-shop-names', 'aria-hidden': 'true' });
  private pool: HTMLElement[] = [];
  private free: HTMLElement[] = [];
  private shown = new Map<number, HTMLElement>();
  private widths = new Map<number, number>();
  private lastOpt = new Map<number, number>();
  private groups: Group[] | null = null;
  /** locurile al căror nume e deja scris pe hartă de eticheta unei zone sau a unui reper (nu se repetă) */
  private dupe: boolean[] | null = null;
  private on = false;
  private ctx: CanvasRenderingContext2D | null;
  private tmp = new THREE.Vector3();
  private s: PinScreen = { x: 0, y: 0, px: 0 };
  private cand: { key: number; x: number; y: number; px: number; d: number }[] = [];

  constructor(_geo: GeoData) {
    for (let k = 0; k < MAX_NAMES + 1; k++) {
      const el = h('div', { class: 'fv-shop-name' });
      el.style.opacity = '0';
      this.root.append(el); this.pool.push(el); this.free.push(el);
    }
    this.ctx = document.createElement('canvas').getContext('2d');
    this.root.style.display = 'none';
    // lățimile depind de font: după încărcarea lui le recalculăm
    void document.fonts?.ready.then(() => this.widths.clear()).catch(() => undefined);
  }

  private width(key: number, text: string) {
    let w = this.widths.get(key);
    if (w === undefined) {
      if (this.ctx) { this.ctx.font = NAME_FONT; w = Math.ceil(this.ctx.measureText(text).width) + NAME_CHROME; }
      else w = text.length * 6.5 + NAME_CHROME;
      this.widths.set(key, w);
    }
    return w;
  }

  /** grupurile: locurile aceleiași secțiuni din aceeași zonă (cel puțin 3), în centrul lor */
  private buildGroups(pins: ShopPins): Group[] {
    const by = new Map<string, { sum: THREE.Vector3; n: number; sec: SectionId }>();
    pins.metas.forEach((m, i) => {
      const k = `${m.venue.zoneId}|${m.section}`;
      let g = by.get(k);
      if (!g) { g = { sum: new THREE.Vector3(), n: 0, sec: m.section }; by.set(k, g); }
      g.sum.add(pins.anchorOf(i)); g.n++;
    });
    const out: Group[] = [];
    for (const g of by.values()) {
      if (g.n < 3) continue;
      const sec = SECTIONS.find((x) => x.id === g.sec)!;
      out.push({ pos: g.sum.divideScalar(g.n), text: `${sec.chip} · ${g.n}`, color: `#${pinMapColor(PIN_COLOR[sec.pin]).getHexString()}`, n: g.n });
    }
    return out.sort((a, b) => b.n - a.n);
  }

  update(pins: ShopPins, scene: FestivalScene, o: { near: boolean; zoneLabels: boolean; avoid: Rect | null; focus: { x: number; y: number } | null; W: number; H: number }) {
    const hov = pins.hoverIndex;
    const dist = scene.rig.camera.position.distanceTo(scene.rig.controls.target);
    const mid = !o.near && dist < GROUPS_DISTANCE;
    // în ecranul împărțit numele nu se afișează (pinii rămân, cu fișa la clic)
    const split = !!(scene as unknown as { splitViews?: () => unknown }).splitViews?.();
    const active = pins.visible && !split && (o.near || mid || hov >= 0);
    if (!active) {
      if (this.on) { this.on = false; this.root.style.display = 'none'; for (const [, el] of this.shown) { el.style.opacity = '0'; this.free.push(el); } this.shown.clear(); this.lastOpt.clear(); }
      return;
    }
    if (!this.on) { this.on = true; this.root.style.display = ''; }
    const W = o.W, H = o.H;
    const dpr = window.devicePixelRatio || 1;
    const snap = (v: number) => Math.round(v * dpr) / dpr;
    // obstacolele: fișa magazinului, suprafețele care acoperă harta, etichetele zonelor și reperele din cadrul curent
    const placed: Rect[] = [];
    if (o.avoid) placed.push(o.avoid);
    for (const r of labelOverlay.occluders) placed.push(r);
    if (o.zoneLabels) for (const r of labelOverlay.placed) placed.push(r);
    const nFixed = placed.length;
    const fx = o.focus?.x ?? W / 2, fy = o.focus?.y ?? H / 2;
    const cand = this.cand; cand.length = 0;
    const sel = pins.selectedIndex;
    const groups = mid ? (this.groups ??= this.buildGroups(pins)) : null;
    if (groups) {
      groups.forEach((g, k) => {
        const p = scene.project(g.pos, this.tmp);
        if (!p || p.x < -20 || p.y < -20 || p.x > W + 20 || p.y > H + 20) return;
        cand.push({ key: -(k + 1), x: p.x, y: p.y, px: 0, d: -g.n * 1e6 + (p.x - fx) ** 2 + (p.y - fy) ** 2 });
      });
    }
    const dupe = (this.dupe ??= pins.metas.map((m) => labelOverlay.names.has(labelKey(m.name))));
    // apariție progresivă: sub NAMES_DISTANCE întâi câteva nume (locurile mari primele), apoi tot mai multe, până la 20
    const limit = o.near ? Math.round(THREE.MathUtils.clamp(6 + (14 * (NAMES_DISTANCE - dist)) / 110, 6, MAX_NAMES)) : MAX_NAMES;
    const majorFirst = o.near && dist > NAMES_DISTANCE - 70;
    for (let i = 0; i < pins.metas.length; i++) {
      if (i === sel && o.avoid) continue; // fișa magazinului arată deja numele
      if (!o.near && i !== hov) continue;
      if (dupe[i] && i !== hov) continue;
      if (!pins.screenOfIndex(i, this.s)) continue;
      const { x, y, px } = this.s;
      if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
      cand.push({ key: i, x, y, px, d: i === hov ? -1e12 : (x - fx) ** 2 + (y - fy) ** 2 - (majorFirst && pins.metas[i].major ? 1e9 : 0) });
    }
    cand.sort((a, b) => a.d - b.d);
    const want = new Map<number, { r: Rect; opt: number }>();
    const fits = (r: Rect, pad: number) => {
      if (r.x0 < 4 || r.y0 < 4 || r.x1 > W - 4 || r.y1 > H - 4) return false;
      for (let k = 0; k < placed.length; k++) {
        const q = placed[k], m = k < nFixed ? pad + 2 : pad;
        if (r.x0 < q.x1 + m && r.x1 > q.x0 - m && r.y0 < q.y1 + m && r.y1 > q.y0 - m) return false;
      }
      return true;
    };
    for (const c of cand) {
      if (want.size >= (c.key < 0 ? MAX_NAMES : limit) + (hov >= 0 ? 1 : 0)) break;
      const grp = c.key < 0 ? groups![-c.key - 1] : null;
      const text = grp ? grp.text : pins.metas[c.key].name;
      const w = this.width(c.key, text), r = c.px / 2;
      const opts: Rect[] = grp
        ? [
          { x0: c.x - w / 2, y0: c.y - LH / 2, x1: c.x + w / 2, y1: c.y + LH / 2 },
          { x0: c.x - w / 2, y0: c.y - LH * 1.5 - 4, x1: c.x + w / 2, y1: c.y - LH / 2 - 4 },
          { x0: c.x - w / 2, y0: c.y + LH / 2 + 4, x1: c.x + w / 2, y1: c.y + LH * 1.5 + 4 },
        ]
        : [
          { x0: c.x - w / 2, y0: c.y + r + 3, x1: c.x + w / 2, y1: c.y + r + 3 + LH },
          { x0: c.x + r + 4, y0: c.y - LH / 2, x1: c.x + r + 4 + w, y1: c.y + LH / 2 },
          { x0: c.x - w / 2, y0: c.y - r - 3 - LH, x1: c.x + w / 2, y1: c.y - r - 3 },
          { x0: c.x - r - 4 - w, y0: c.y - LH / 2, x1: c.x - r - 4, y1: c.y + LH / 2 },
        ];
      // histerezis: poziția de dinainte întâi, cu prag mic; o poziție nouă cere puțin mai mult spațiu
      const last = this.shown.has(c.key) ? this.lastOpt.get(c.key) ?? -1 : -1;
      let opt = -1;
      if (c.key === hov) opt = 0;
      else if (last >= 0 && fits(opts[last], 1)) opt = last;
      else opt = opts.findIndex((q) => fits(q, 4));
      if (opt < 0) continue;
      placed.push(opts[opt]); want.set(c.key, { r: opts[opt], opt });
    }
    // atribuire stabilă: un loc își păstrează elementul cât timp rămâne afișat (fără rescrieri de text)
    for (const [k, el] of this.shown) if (!want.has(k)) { el.style.opacity = '0'; this.shown.delete(k); this.lastOpt.delete(k); this.free.push(el); }
    for (const [k, { r, opt }] of want) {
      let el = this.shown.get(k);
      if (!el) {
        el = this.free.pop(); if (!el) continue;
        const grp = k < 0 ? groups![-k - 1] : null;
        el.textContent = grp ? grp.text : pins.metas[k].name;
        el.style.setProperty('--c', grp ? grp.color : `#${pinMapColor(pins.metas[k].color).getHexString()}`);
        el.classList.toggle('fv-grp', !!grp);
        this.shown.set(k, el);
      }
      this.lastOpt.set(k, opt);
      el.classList.toggle('fv-hov', k === hov);
      el.style.transform = `translate3d(${snap(r.x0)}px, ${snap(r.y0)}px, 0)`;
      el.style.opacity = '1';
    }
  }

  dispose() { this.root.remove(); this.shown.clear(); this.lastOpt.clear(); this.pool.length = 0; this.free.length = 0; }
}
