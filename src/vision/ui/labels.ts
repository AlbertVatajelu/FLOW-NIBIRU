/**
 * Etichetele de pe hartă (DOM peste canvas), stil Obsidian: [● Piațeta 80%].
 *  - un singur indicator de stare (punct CSS, aceeași mărime pentru toate nivelurile); starea în cuvinte e în
 *    aria-label și title (nu doar culoare); cifre tabulare, aceeași înălțime și același padding pentru toate.
 *  - dimensiunile se MĂSOARĂ o dată (după `document.fonts.ready`, la resize, la schimbarea modului sau a depanării),
 *    într-un singur lot de citiri; pe cadru se scrie doar `transform` (și doar dacă s-a schimbat), poziții rotunjite
 *    la pixelul fizic (devicePixelRatio) → text clar când camera stă pe loc.
 *  - coliziuni: mai multe poziții candidate (pe loc, deasupra, dedesubt, dreapta, stânga), apoi varianta compactă
 *    (● 80%); zonele `[data-fv-occlude]` (bara de sus, uneltele, inspectorul, redarea, legenda) sunt interzise.
 *    Histerezis în spațiu (poziția de dinainte, prag mic) și în timp (o etichetă ascunsă nu reapare mai devreme de
 *    ~250 ms; una compactă nu redevine completă mai devreme de ~400 ms), ca să nu sară și să nu pâlpâie.
 *  - prioritate: zona selectată > alertă activă > foarte aglomerat > destinație relevantă > zonă obișnuită > reper
 *    (> numele locurilor, în ShopNames, care citesc `labelOverlay` și vin după).
 *  - zoom semantic: de departe doar zonele importante (celelalte compacte) și reperele majore.
 *  - ecranul împărțit (A | B): dacă primește `ab` și scena are `splitViews()`, fiecare jumătate își are etichetele ei
 *    (procentul din A în stânga, din B în dreapta), cu coliziuni calculate separat pe jumătate.
 */
import * as THREE from 'three';
import type { GeoData } from '../core/types';
import type { ZoneSnap } from '../core/snapshot';
import { STATUS_LABEL } from '../core/status';
import type { FestivalScene } from '../rendering/scene';
import { h } from './dom';

export interface Rect { x0: number; y0: number; x1: number; y1: number }

/**
 * Ce a așezat stratul etichetelor în cadrul curent (px CSS față de stratul hărții). Numele locurilor (ShopNames)
 * se actualizează după etichete și le ocolesc, împreună cu suprafețele care acoperă harta.
 */
export const labelOverlay: { placed: Rect[]; occluders: Rect[]; W: number; H: number; dist: number; names: Set<string> } = { placed: [], occluders: [], W: 0, H: 0, dist: 0, names: new Set() };

/** distanța camerei peste care vederea e „de departe” (doar zonele importante și reperele majore) */
export const FAR_DISTANCE = 1400;

/** text normalizat pentru comparații de nume (fără diacritice, fără „NIBIRU”, litere mici) */
export const labelKey = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\bnibiru\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** [numele din date (variante), textul afișat, reper major] */
const LANDMARKS: [string[], string, boolean][] = [
  [['Center Stage', 'NIBIRU Central Stage'], 'Central Stage', true], [['Nibiru Arena', 'NIBIRU Arena'], 'Arena', true],
  [['Beer Garden', 'Berăria NIBIRU by Ursus'], 'Berăria', false], [['Ferris Wheel', 'Roata Panoramică'], 'Roata', true],
  [['Hype Play'], 'Hype Play', false], [['LIDL', 'Magazin Lidl'], 'Lidl', false], [['Nibiru Space Theater', 'NIBIRU Space Theatre'], 'Space Theater', true],
  [['Poarta Acces 1'], 'Poarta 1', false], [['Poarta Acces 2'], 'Poarta 2', false],
];

/** destinațiile relevante (scene, atracții, porțile de acces): urcă în prioritate față de zonele obișnuite */
const DESTINATIONS = new Set(['center', 'arena', 'piateta', 'beraria', 'hype', 'gate_nv', 'gate_se']);

const T_SEL = 6, T_ALERT = 5, T_CROWD = 4, T_DEST = 3, T_ZONE = 2, T_LM = 1;
/** marginea față de marginea stratului și față de suprafețele care acoperă harta (px) */
const EDGE = 6, OCC_PAD = 4;
/** spațiul dintre etichete: mic pentru cele deja afișate (histerezis), mai mare pentru cele noi */
const PAD_KEEP = 2, PAD_NEW = 7;
/** histerezis în timp (ms): cât stă ascunsă înainte să reapară; cât stă compactă înainte să redevină completă */
const HOLD_HIDDEN = 250, HOLD_COMPACT = 400;
const NO_ALERTS = new Set<string>();

interface Item {
  el: HTMLElement;
  name: HTMLElement | null;
  pct: HTMLElement | null;
  pos: THREE.Vector3;
  zone: number; // indexul zonei sau −1 pentru repere
  lm: number; // indexul reperului sau −1
  on: boolean;
  compact: boolean;
  cand: number;
  t: string;
  prio: number;
  sx: number; sy: number; ok: boolean; // proiecția în cadrul curent
  fade: number; // câte cadre mai urmărește ancora după ce s-a ascuns (cât ține estomparea)
  tChange: number; // momentul ultimei schimbări de vizibilitate sau de variantă (ms)
}

interface Metrics { base: number; gap: number; flag: number; pct: number[]; h: number; lmH: number }
interface SplitHalf { camera: THREE.Camera; x0: number; x1: number }
type SplitViews = { left: SplitHalf; right: SplitHalf } | null;

export class LabelLayer {
  readonly root = h('div', { class: 'fv-labels', 'aria-hidden': 'false' });
  private zones: Item[] = [];
  /** al doilea set (jumătatea B din ecranul împărțit), creat la nevoie */
  private zonesB: Item[] = [];
  private lms: Item[] = [];
  private lmMajor: boolean[] = [];
  private probe: HTMLElement;
  private probeNames: HTMLElement[] = [];
  private probePct: HTMLElement[] = [];
  private nameW: number[] = [];
  private lmW: number[] = [];
  private m: Metrics = { base: 34, gap: 6, flag: 6, pct: [20, 27, 34], h: 26, lmH: 26 };
  private measured = false;
  private needMeasure = true;
  private occ: Rect[] = [];
  private occDirty = true;
  private occT = 0;
  private W = 0; private H = 0;
  private map = false;
  private vis = true;
  private debug = false;
  private splitOn = false;
  private tmp = new THREE.Vector3();
  private order: Item[] = [];
  private ro: ResizeObserver | null = null;
  private mo: MutationObserver | null = null;
  private observed = new Set<Element>();
  private host: Element | null = null;
  private disposed = false;
  private onFonts = () => { this.needMeasure = true; };
  private onWinResize = () => { this.needMeasure = true; this.occDirty = true; };
  private onTransitionEnd = (e: Event) => { if ((e.target as Element | null)?.closest?.('[data-fv-occlude]')) this.occDirty = true; };

  constructor(private geo: GeoData, private onSelect: (id: string) => void) {
    geo.zones.forEach((_, i) => this.zones.push(this.zoneItem(i, '')));
    // reperele cu același nume ca o zonă nu se repetă: eticheta zonei spune deja numele
    const zoneKeys = new Set(geo.zones.flatMap((z) => [labelKey(z.short), labelKey(z.name)]));
    for (const [names, text, major] of LANDMARKS) {
      const f = geo.facilities.find((x) => names.includes(x.name)); if (!f) continue;
      if (zoneKeys.has(labelKey(text))) continue;
      const el = h('div', { class: 'fv-ml fv-ml-lm', 'aria-hidden': 'true' }, text);
      this.root.append(el);
      this.lmMajor.push(major);
      this.lms.push(this.item(el, null, null, new THREE.Vector3(f.at[0], f.kind === 'scena' ? 22 : f.kind === 'roata' ? 34 : 12, -f.at[1]), -1, this.lms.length));
    }
    // numele deja scrise pe hartă (zone și repere): ShopNames nu le repetă
    for (const k of zoneKeys) labelOverlay.names.add(k);
    for (const [, text] of LANDMARKS) labelOverlay.names.add(labelKey(text));
    // sonda de măsurare (invizibilă): numele tuturor zonelor, procentele cu 1–3 cifre, semnul de alertă
    this.probeNames = geo.zones.map((z) => h('span', { class: 'fv-ml-name' }, z.short));
    this.probePct = ['8%', '80%', '100%'].map((t) => h('span', { class: 'fv-ml-pct' }, t));
    this.probe = h('div', { class: 'fv-ml fv-ml-zone fv-alert fv-ml-probe', 'aria-hidden': 'true' },
      h('i', { class: 'fv-ml-dot' }), ...this.probeNames, ...this.probePct, h('i', { class: 'fv-ml-flag' }));
    this.root.append(this.probe);

    void document.fonts?.ready.then(this.onFonts).catch(() => undefined);
    document.fonts?.addEventListener?.('loadingdone', this.onFonts);
    window.addEventListener('resize', this.onWinResize);
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver((entries) => {
        for (const e of entries) if (e.target === this.root) { this.W = e.contentRect.width; this.H = e.contentRect.height; this.needMeasure = true; }
        this.occDirty = true;
      });
      this.ro.observe(this.root);
    }
    if (typeof MutationObserver !== 'undefined') this.mo = new MutationObserver(() => { this.occDirty = true; });
  }

  /** eticheta unei zone (butonul); `side` = '' (vederea obișnuită / A) sau 'B' (jumătatea dreaptă) */
  private zoneItem(i: number, side: '' | 'B'): Item {
    const z = this.geo.zones[i];
    const name = h('span', { class: 'fv-ml-name' }, this.debug ? `${z.index} · ${z.id} · ${z.short}` : z.short);
    const pct = h('span', { class: 'fv-ml-pct' }, '');
    const el = h('button', { class: 'fv-ml fv-ml-zone', type: 'button', 'data-zone': z.id, 'data-l': '0', 'aria-pressed': 'false', onClick: () => this.onSelect(z.id) },
      h('i', { class: 'fv-ml-dot', 'aria-hidden': 'true' }), name, pct, h('i', { class: 'fv-ml-flag', 'aria-hidden': 'true' }));
    if (side) el.dataset.side = side;
    this.root.append(el);
    return this.item(el, name, pct, new THREE.Vector3(z.center[0], 14, -z.center[1]), i, -1);
  }

  private item(el: HTMLElement, name: HTMLElement | null, pct: HTMLElement | null, pos: THREE.Vector3, zone: number, lm: number): Item {
    el.style.transform = 'translate3d(-9999px, -9999px, 0)';
    return { el, name, pct, pos, zone, lm, on: false, compact: false, cand: -1, t: 'translate3d(-9999px, -9999px, 0)', prio: 0, sx: 0, sy: 0, ok: false, fade: 0, tChange: -1e9 };
  }

  /** un singur lot de citiri (o singură așezare a paginii), doar când e nevoie: fonturi, resize, mod, depanare */
  private measure() {
    if (!this.root.isConnected) return;
    const p = this.probe;
    const cs = getComputedStyle(p);
    const num = (v: string) => parseFloat(v) || 0;
    const gap = num(cs.columnGap);
    const dot = (p.firstElementChild as HTMLElement).getBoundingClientRect().width;
    const flag = (p.lastElementChild as HTMLElement).getBoundingClientRect().width;
    const hgt = p.getBoundingClientRect().height;
    const pct = this.probePct.map((e) => e.getBoundingClientRect().width);
    const names = this.probeNames.map((e) => e.getBoundingClientRect().width);
    const lmW = this.lms.map((it) => it.el.getBoundingClientRect().width);
    const lmH = this.lms[0]?.el.getBoundingClientRect().height ?? hgt;
    if (!hgt || !pct[2]) return; // stratul e ascuns: încercăm la următorul cadru
    this.m = {
      base: num(cs.paddingLeft) + num(cs.paddingRight) + num(cs.borderLeftWidth) + num(cs.borderRightWidth) + dot + gap,
      gap, flag, pct, h: hgt, lmH: lmH || hgt,
    };
    this.nameW = names;
    this.lmW = lmW;
    if (!this.W) { this.W = this.root.clientWidth; this.H = this.root.clientHeight; }
    this.measured = true; this.needMeasure = false;
  }

  /** dreptunghiurile `[data-fv-occlude]` (în cache; recitite la resize, la schimbări de clasă sau la ~1 s) */
  private readOccluders(now: number) {
    this.occDirty = false; this.occT = now;
    const host = this.root.closest('.fv-root') ?? this.root.parentElement;
    const out: Rect[] = [];
    if (!host || !this.root.isConnected) { this.occ = out; return; }
    if (host !== this.host) { this.host?.removeEventListener('transitionend', this.onTransitionEnd); this.host = host; host.addEventListener('transitionend', this.onTransitionEnd); }
    const base = this.root.getBoundingClientRect();
    if (!this.W) { this.W = base.width; this.H = base.height; }
    host.querySelectorAll<HTMLElement>('[data-fv-occlude]').forEach((el) => {
      if (!this.observed.has(el)) {
        this.observed.add(el);
        this.ro?.observe(el);
        this.mo?.observe(el, { attributes: true, attributeFilter: ['class', 'hidden', 'aria-hidden', 'open'] });
      }
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) return;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return;
      const x0 = r.left - base.left, y0 = r.top - base.top;
      if (x0 > base.width || y0 > base.height || x0 + r.width < 0 || y0 + r.height < 0) return;
      out.push({ x0, y0, x1: x0 + r.width, y1: y0 + r.height });
    });
    this.occ = out;
  }

  /** textul și atributele unei etichete de zonă (doar dacă s-au schimbat); întoarce prioritatea */
  private writeZone(it: Item, s: ZoneSnap, selected: string | null, alerts: Set<string>, side: string) {
    const z = this.geo.zones[it.zone];
    const sel = s.id === selected, alert = alerts.has(s.id);
    const pct = Math.round(s.pct);
    const key = `${sel}|${s.level}|${pct}|${alert}|${side}`;
    if (it.el.dataset.k !== key) {
      it.el.dataset.k = key;
      if (it.pct) it.pct.textContent = `${pct}%`;
      it.el.dataset.l = String(s.level);
      it.el.classList.toggle('fv-sel', sel);
      it.el.classList.toggle('fv-alert', alert);
      it.el.setAttribute('aria-pressed', String(sel));
      const label = `${side ? `${side} · ` : ''}${z.name}: ${pct}%, ${STATUS_LABEL[s.level]}${alert ? ', alertă FLOW activă (replay)' : ''}`;
      it.el.setAttribute('aria-label', label); it.el.title = label;
    }
    it.prio = (sel ? T_SEL : alert ? T_ALERT : s.level === 2 ? T_CROWD : DESTINATIONS.has(s.id) ? T_DEST : T_ZONE) * 1000 + Math.min(999, s.pct);
  }

  update(scene: FestivalScene, snaps: ZoneSnap[], selected: string | null, alertZones: Set<string>, show: boolean, debug: boolean, ab?: { A: ZoneSnap[]; B: ZoneSnap[] } | null) {
    const ov = labelOverlay;
    ov.placed.length = 0;
    const views: SplitViews = ab ? (scene as unknown as { splitViews?: () => SplitViews }).splitViews?.() ?? null : null;
    const split = !!views && !!ab;
    const map = scene.mapLook >= 0.5 && !scene.arCamera;
    if (map !== this.map) { this.map = map; this.root.classList.toggle('fv-map', map); this.needMeasure = true; }
    const vis = show || debug;
    if (vis !== this.vis) { this.vis = vis; this.root.style.display = vis ? '' : 'none'; if (vis) { this.needMeasure = true; this.occDirty = true; } }
    if (!vis) { ov.occluders = this.occ; return; }
    if (split && !this.zonesB.length) this.geo.zones.forEach((_, i) => this.zonesB.push(this.zoneItem(i, 'B')));
    if (split !== this.splitOn) {
      this.splitOn = split;
      this.root.classList.toggle('fv-split-labels', split);
      for (const it of this.zones) if (it.el.dataset.side !== undefined || split) { if (split) it.el.dataset.side = 'A'; else delete it.el.dataset.side; it.el.dataset.k = ''; }
    }
    if (debug !== this.debug) {
      this.debug = debug; this.needMeasure = true;
      this.geo.zones.forEach((z, i) => {
        const t = `${debug ? `${z.index} · ${z.id} · ` : ''}${z.short}`;
        for (const set of [this.zones, this.zonesB]) { const n = set[i]?.name; if (n) n.textContent = t; }
        this.probeNames[i].textContent = t;
      });
    }
    // conținutul: doar text și atribute, fără citiri de layout (lățimea vine din tabelul măsurat)
    const snapsL = split ? ab!.A : snaps;
    snapsL.forEach((s, i) => { const it = this.zones[i]; if (it) this.writeZone(it, s, selected, split ? NO_ALERTS : alertZones, split ? 'A' : ''); });
    if (split) ab!.B.forEach((s, i) => { const it = this.zonesB[i]; if (it) this.writeZone(it, s, selected, alertZones, 'B'); });
    if (this.needMeasure || !this.measured) this.measure();
    const now = performance.now();
    if (this.occDirty || now - this.occT > 1000) this.readOccluders(now);
    ov.occluders = this.occ;
    const W = this.W || 1e5, H = this.H || 1e5;
    ov.W = W; ov.H = H;
    const dist = scene.rig.current().distance;
    ov.dist = dist;
    const far = dist > FAR_DISTANCE;
    // ancora: în 3D eticheta stă deasupra punctului; pe hartă e centrată pe el (trece lin, odată cu aspectul)
    const ay = scene.arCamera ? 1 : 1 - 0.5 * Math.min(1, Math.max(0, scene.mapLook));

    if (split) {
      // fiecare jumătate: camera ei, intervalul ei pe x, coliziunile ei (reperele nu se dublează)
      const half = (h: SplitHalf) => (v: THREE.Vector3) => {
        const p = this.tmp.copy(v).project(h.camera);
        if (p.z > 1 || p.z < -1) return null;
        return { x: h.x0 + (p.x * 0.5 + 0.5) * (h.x1 - h.x0), y: (-p.y * 0.5 + 0.5) * H };
      };
      this.layout(this.zones, ab!.A, half(views!.left), views!.left.x0, views!.left.x1, H, ay, far, debug, selected, NO_ALERTS, now);
      this.layout(this.zonesB, ab!.B, half(views!.right), views!.right.x0, views!.right.x1, H, ay, far, debug, selected, alertZones, now);
      for (const it of this.lms) this.hide(it);
      return;
    }
    for (const it of this.zonesB) this.hide(it);
    const proj = (v: THREE.Vector3) => scene.project(v, this.tmp);
    // reperele: pe hartă până la 1500 m (de departe doar cele majore), în 3D doar de aproape
    this.lms.forEach((it, k) => { it.prio = (map ? dist < 1500 && (!far || this.lmMajor[k]) : dist < 900) ? T_LM * 1000 + (this.lmMajor[k] ? 500 : 0) : -1; });
    this.layout([...this.zones, ...this.lms], snaps, proj, 0, W, H, ay, far, debug, selected, alertZones, now);
  }

  /** proiecție, ordinea priorității, coliziuni și scriere, pentru un set de etichete într-un interval [X0, X1] */
  private layout(items: Item[], snaps: ZoneSnap[], proj: (v: THREE.Vector3) => { x: number; y: number } | null, X0: number, X1: number, H: number,
    ay: number, far: boolean, debug: boolean, selected: string | null, alerts: Set<string>, now: number) {
    const m = this.m, LH = m.h;
    const dpr = window.devicePixelRatio || 1;
    const snap = (v: number) => Math.round(v * dpr) / dpr;
    const order = this.order; order.length = 0;
    for (const it of items) {
      const want = it.zone >= 0 ? it.zone < snaps.length : it.prio >= 0;
      const p = want ? proj(it.pos) : null;
      it.ok = !!p;
      if (p) { it.sx = p.x; it.sy = p.y; order.push(it); } else this.hide(it);
    }
    order.sort((a, b) => b.prio - a.prio || a.zone - b.zone || a.lm - b.lm);

    const occ = this.occ, placed: Rect[] = [];
    const fits = (x0: number, y0: number, x1: number, y1: number, pad: number) => {
      if (x0 < X0 + EDGE || y0 < EDGE || x1 > X1 - EDGE || y1 > H - EDGE) return false;
      for (const r of occ) if (x0 < r.x1 + OCC_PAD && x1 > r.x0 - OCC_PAD && y0 < r.y1 + OCC_PAD && y1 > r.y0 - OCC_PAD) return false;
      for (const r of placed) if (x0 < r.x1 + pad && x1 > r.x0 - pad && y0 < r.y1 + pad && y1 > r.y0 - pad) return false;
      return true;
    };
    // pozițiile candidate (colțul stânga-sus): pe loc, deasupra, dedesubt, dreapta, stânga
    const cand = (c: number, px: number, py: number, w: number, hh: number): [number, number] => {
      const y0 = py - ay * hh;
      switch (c) {
        case 1: return [px - w / 2, y0 - hh - 4];
        case 2: return [px - w / 2, y0 + hh + 4];
        case 3: return [px + 12, py - hh / 2];
        case 4: return [px - 12 - w, py - hh / 2];
        default: return [px - w / 2, y0];
      }
    };
    const NC = [0, 1, 2, 3, 4];

    for (const it of order) {
      const isZone = it.zone >= 0;
      const s = isZone ? snaps[it.zone] : null;
      const sel = !!s && s.id === selected;
      const tier = Math.floor(it.prio / 1000);
      const hh = isZone ? LH : m.lmH;
      const digits = s ? Math.min(3, Math.max(1, String(Math.round(s.pct)).length)) : 0;
      const flag = s && alerts.has(s.id) ? m.gap + m.flag : 0;
      const wFull = isZone ? m.base + (this.nameW[it.zone] ?? 60) + m.gap + m.pct[digits - 1] + flag : this.lmW[it.lm] ?? 60;
      const wComp = m.base + m.pct[digits - 1] + flag;
      // histerezis în timp: abia ascunsă → mai așteaptă; abia compactă → încearcă întâi tot compact
      const held = now - it.tChange;
      if (!it.on && held < HOLD_HIDDEN && !sel && !debug) {
        const [x0, y0] = cand(0, it.sx, it.sy, it.compact ? wComp : wFull, hh);
        this.place(it, snap(x0), snap(y0), false, it.compact, -1, now);
        continue;
      }
      // de departe, zonele obișnuite rămân doar compacte (punct + procent); reperele nu au variantă compactă
      let variants = !isZone ? [false] : far && tier < T_DEST ? [true] : [false, true];
      if (variants.length === 2 && it.on && it.compact && held < HOLD_COMPACT) variants = [true, false];
      let pick: [number, number] | null = null, pickC = -1, pickCompact = false, pickW = 0;
      if (debug && isZone) { pick = cand(0, it.sx, it.sy, wFull, hh); pickC = 0; pickW = wFull; }
      for (const compact of variants) {
        if (pick) break;
        const w = compact ? wComp : wFull;
        const last = it.on && it.compact === compact ? it.cand : -1;
        // întâi poziția de bază (dacă s-a eliberat clar), apoi cea de dinainte (stabilitate), apoi celelalte
        const tries = last > 0 ? [0, last, ...NC.filter((c) => c !== 0 && c !== last)] : NC;
        for (const c of tries) {
          const pad = c === last ? PAD_KEEP : PAD_NEW;
          const [x0, y0] = cand(c, it.sx, it.sy, w, hh);
          if (fits(x0, y0, x0 + w, y0 + hh, pad)) { pick = [x0, y0]; pickC = c; pickCompact = compact; pickW = w; break; }
        }
      }
      // zona selectată se vede mereu (dacă punctul ei e în ecran): pe poziția de bază, ținută în interval
      if (!pick && sel && it.sx >= X0 && it.sy >= 0 && it.sx <= X1 && it.sy <= H) {
        const [bx, by] = cand(0, it.sx, it.sy, wFull, hh);
        let x0 = Math.min(X1 - EDGE - wFull, Math.max(X0 + EDGE, bx));
        const y0 = Math.min(H - EDGE - hh, Math.max(EDGE, by));
        // împinsă în afara suprafețelor care acoperă harta (inspectorul, uneltele), pe orizontală
        for (const r of occ) {
          if (y0 < r.y1 + OCC_PAD && y0 + hh > r.y0 - OCC_PAD && x0 < r.x1 + OCC_PAD && x0 + wFull > r.x0 - OCC_PAD) {
            x0 = it.sx < (r.x0 + r.x1) / 2 ? r.x0 - OCC_PAD - wFull : r.x1 + OCC_PAD;
          }
        }
        pick = [Math.min(X1 - EDGE - wFull, Math.max(X0 + EDGE, x0)), y0]; pickC = 0; pickW = wFull;
      }
      if (pick) {
        const [x0, y0] = pick;
        const r = { x0, y0, x1: x0 + pickW, y1: y0 + hh };
        placed.push(r); labelOverlay.placed.push(r);
        this.place(it, snap(x0), snap(y0), true, pickCompact, pickC, now);
      } else {
        // ascunsă: urmărește în continuare ancora (dispare pe loc, fără să rămână în urmă)
        const [x0, y0] = cand(0, it.sx, it.sy, it.compact ? wComp : wFull, hh);
        this.place(it, snap(x0), snap(y0), false, it.compact, -1, now);
      }
    }
  }

  private hide(it: Item) {
    if (it.on) { it.on = false; it.el.classList.remove('fv-on'); it.tChange = performance.now(); it.fade = 0; }
    it.cand = -1;
  }

  /** scrie doar ce s-a schimbat: transform, apoi clasele de stare */
  private place(it: Item, x: number, y: number, on: boolean, compact: boolean, cand: number, now: number) {
    const t = `translate3d(${x}px, ${y}px, 0)`;
    if (on || it.on) it.fade = 14;
    else if (it.fade > 0) it.fade--;
    if (t !== it.t && (on || it.fade > 0)) { it.el.style.transform = t; it.t = t; }
    if (on !== it.on) { it.on = on; it.el.classList.toggle('fv-on', on); it.tChange = now; }
    if (compact !== it.compact) { it.compact = compact; it.el.classList.toggle('fv-compact', compact); if (on) it.tChange = now; }
    it.cand = cand;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    document.fonts?.removeEventListener?.('loadingdone', this.onFonts);
    window.removeEventListener('resize', this.onWinResize);
    this.host?.removeEventListener('transitionend', this.onTransitionEnd); this.host = null;
    this.ro?.disconnect(); this.mo?.disconnect(); this.observed.clear();
    labelOverlay.placed.length = 0; labelOverlay.occluders = [];
    this.root.remove();
  }
}
