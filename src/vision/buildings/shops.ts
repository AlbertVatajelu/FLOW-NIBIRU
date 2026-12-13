/**
 * STANDURILE NIBIRU 2026 în 3D: fiecare loc din geo.venues fără clădire proprie (146 − 14 repere = 132) devine un stand
 * stilizat, după grupul din legenda oficială (`venue.group`; dacă lipsește, după `venue.cat`).
 *
 * MĂSURAT: doar poziția locului (venue.at, de pe harta oficială) și formele rândurilor (geo.shapes).
 * ESTIMAT: toate dimensiunile, înălțimile și piesele de mai jos sunt ipoteze vizuale (docs/INALTIMI-ESTIMATE.md).
 *
 * Două moduri de desen:
 *  - „stand” liber: un chioșc pe grup (mâncare: tejghea + copertină în dungi; cafenea: chioșc rotund cu umbrelă în dungi;
 *    bar: tejghea luminată + paharul de pe hartă; fashion: butic cu vitrină luminată și firmă; parteneri: pavilion mai mare
 *    cu firmă pe acoperiș; altele: pod cu bandă lavandă). Aliniat cu axa lungă a celui mai apropiat rând oficial
 *    (≤ 20 m), altfel −0,34 rad (axa hărții); fața spre exterior / spre alee; împins în afara clădirilor și a rândurilor.
 *  - „fațadă”: locul e în interiorul unui rând oficial (geo.shapes, ±1,5 m) sau al unei clădiri mari (teatru, VIP…):
 *    o țiglă în dungi pe acoperiș (ca pe harta oficială) + o fâșie luminoasă și o deschidere pe peretele cel mai
 *    apropiat (≤ 6 m), ca fiecare magazin să se vadă separat de-a lungul rândului. Barurile primesc paharul pe acoperiș.
 *
 * Desen: toate standurile împart 8 InstancedMesh, câte unul pe piesă (`shops:body`, `shops:kiosk`, `shops:roof`,
 * `shops:canopy`, `shops:awning`, `shops:glow`, `shops:cup`, `shops:spill-noshadow`), culoarea pe instanță; plus
 * evidențierea (`shops:halo-noshadow`, ascunsă până la highlightShop). Standurile NU sunt „solide” pentru particule.
 *
 * ── API pentru interfață (evidențiere / fly-to) ──────────────────────────────────────────────────────────────────────
 *   buildShops(geo, { base, shadows, skip }) → { group, shopIndex, highlightShop, anim, dispose }
 *       o apelează building-generator.ts; ultimul set construit devine „activ” pentru funcțiile de mai jos.
 *   getShopIndex(): ReadonlyMap<number, ShopInfo>          cheia = Venue.id; standurile active (gol dacă nu există)
 *   highlightShop(id: number | null): boolean              aprinde standul (instanțe mai luminoase + inel pulsatil și
 *                                                          fascicul); null = stinge. Rămâne valabil și după reconstruire.
 *                                                          Întoarce false dacă id-ul nu are stand (ex.: un reper).
 *   getHighlightedShop(): number | null
 *   shopWorldPosition(id: number, target?: THREE.Vector3): THREE.Vector3 | null
 *                                                          punctul de privit (lume), pentru fly-to; distanța sugerată
 *                                                          a camerei ≈ ShopInfo.radius × 6
 *   shopFromInstance(object: THREE.Object3D, instanceId?: number): number | null
 *                                                          din rezultatul unui raycast pe `shops:*` → Venue.id
 *   ShopInfo.position / .ground sunt în coordonatele lui structures.root (= lume în 3D; root nu e translatat).
 */
import * as THREE from 'three';
import type { GeoData, M2, OfficialGroup, Venue } from '../core/types';
import { facilityCorners } from '../map/coordinates';
import { ESTIMATED_HEIGHTS_M, SHOP_STYLE } from '../rendering/style';
import type { Animated } from './landmarks';
import { shapeTop } from './official-shapes';

export type ShopKind = 'food' | 'cafe' | 'bar' | 'fashion' | 'partener' | 'altele';
export type ShopMode = 'stand' | 'fatada';
export type ShopPart = 'body' | 'kiosk' | 'roof' | 'canopy' | 'awning' | 'glow' | 'cup' | 'spill';

export interface ShopInfo {
  /** = Venue.id */
  id: number;
  /** numele locului (Venue.name) */
  name: string;
  /** numele exact din legenda oficială, dacă există (Venue.officialName) */
  officialName?: string;
  /** codul de pe harta oficială, dacă există (Venue.code) */
  code?: string;
  kind: ShopKind;
  /** 'stand' = chioșc liber; 'fatada' = magazin într-un rând oficial / o clădire (țiglă pe acoperiș + fațadă luminoasă) */
  mode: ShopMode;
  /** rândul oficial (indexul din geo.shapes) sau facilitatea în care stă; null = stand liber */
  host: { type: 'forma'; index: number } | { type: 'facilitate'; name: string } | null;
  /** punctul de privit la fly-to (coordonatele grupului = ale lui structures.root) */
  position: THREE.Vector3;
  /** punctul de la sol al standului (după împingerea în afara clădirilor) sau al fațadei */
  ground: THREE.Vector3;
  /** raza aproximativă (m), pentru încadrare */
  radius: number;
  /** rotația în jurul verticalei (rad; 0 = lățimea spre est) */
  angle: number;
  /** instanțele desenate ale standului */
  refs: { part: ShopPart; mesh: THREE.InstancedMesh; index: number }[];
}

export interface ShopsBuild {
  group: THREE.Group;
  shopIndex: ReadonlyMap<number, ShopInfo>;
  highlightShop(id: number | null): boolean;
  anim: Animated;
  dispose(): void;
}

export interface ShopsOptions {
  /** cota incintei (BASE din building-generator) */
  base: number;
  shadows: boolean;
  /** numele locurilor care au clădire sau desen propriu (repere): nu primesc stand */
  skip?: ReadonlySet<string>;
}

// ── parametri de amplasare (aleși pentru lizibilitate) ──────────────────────────────────────────────────────────────
/** unghiul implicit (rad): axa u a hărții FLOW (≈ −19,5°), ca la standurile de dinainte */
const DEFAULT_ANGLE = -0.34;
/** un stand liber se aliniază cu un rând oficial aflat la cel mult atâția metri */
const ALIGN_NEAR_M = 20;
/** un loc la ≤ 1,5 m de un rând oficial e „în rând” (aceeași regulă ca înainte) */
const HOST_MARGIN_M = 1.5;
/** fâșia de fațadă apare doar dacă locul e la ≤ 6 m de un perete; altfel doar țigla (+ firma) de pe acoperiș */
const FACADE_MAX_M = 6;
/** un stand liber cu un rând oficial la ≤ 6 m își întoarce fața dinspre rând; altfel spre aleea cea mai apropiată */
const FACE_AWAY_M = 6;
const ALLEY_NEAR_M = 25;
/** clădirile (facilități) în care un loc devine „fațadă”; restul facilităților cu volum doar împing standurile afară */
const HOST_FACILITY_KINDS = new Set(['teatru', 'hype', 'lidl', 'medical', 'backstage', 'wc', 'vip']);
const OBSTACLE_FACILITY_KINDS = new Set(['scena', 'teatru', 'hype', 'lidl', 'medical', 'backstage', 'wc', 'vip', 'info', 'topup']);

/** grupul din legenda oficială → modelul de stand */
const GROUP_KIND: Record<OfficialGroup, ShopKind> = {
  food: 'food', cafe: 'cafe', bar: 'bar', fashion: 'fashion', parteneri: 'partener',
  locatii: 'altele', experiente: 'altele', sport: 'altele', music: 'altele',
};
const CAT_KIND: Record<string, ShopKind> = { food: 'food', cafe: 'cafe', fashion: 'fashion', partener: 'partener' };

/** Modelul de stand: `group` (legenda oficială) dacă există, altfel `cat`; „Bar 1…20”, „Altos Bar” → bar. */
export function shopKind(v: Pick<Venue, 'name' | 'cat' | 'group'>): ShopKind {
  const k = (v.group && GROUP_KIND[v.group]) || CAT_KIND[v.cat] || 'altele';
  return k === 'cafe' && /\bbar\b/i.test(v.name) ? 'bar' : k;
}

// ── modelele (dimensiuni ESTIMATE, în metri; cadrul local: x = lățimea, y = în sus de la sol, +z = fața standului) ───
type V3 = [number, number, number];
interface PartSpec { part: ShopPart; off: V3; size: V3; tilt?: number; color: THREE.Color }
interface Design { w: number; d: number; h: number; parts: PartSpec[] }

const C = (hex: string, k = 1) => new THREE.Color(hex).multiplyScalar(k);
const S = SHOP_STYLE;
const tones = (k: ShopKind) => ({
  body: C(S.body[k]), roof: C(S.roof[k]), stripe: C(S.stripe[k]),
  glow: C(S.glow[k], S.glowBoost), win: C(S.window[k], S.windowBoost), spill: C(S.glow[k], S.spill),
});

function design(kind: ShopKind): Design {
  const t = tones(kind);
  switch (kind) {
    case 'food': // Food Corner: tejghea + copertină în dungi peste ghișeu
      return { w: 3.4, d: 2.4, h: 2.66, parts: [
        { part: 'body', off: [0, 1.25, 0], size: [3.4, 2.5, 2.4], color: t.body },
        { part: 'roof', off: [0, 2.58, -0.05], size: [3.6, 0.16, 2.6], color: t.roof },
        { part: 'awning', off: [0, 2.4, 1.2], size: [3.7, 1, 1.35], tilt: 0.36, color: t.stripe },
        { part: 'body', off: [0, 0.5, 1.42], size: [3.1, 1.0, 0.44], color: t.body }, // tejgheaua
        { part: 'glow', off: [0, 1.05, 1.45], size: [3.2, 0.1, 0.52], color: t.glow }, // blatul luminat
        { part: 'glow', off: [0, 1.62, 1.215], size: [2.8, 0.95, 0.04], color: t.win }, // ghișeul
        { part: 'spill', off: [0, 0.11, 3.1], size: [2.4, 1, 1.8], color: t.spill },
      ] };
    case 'cafe': // Cafenea: chioșc rotund cu umbrelă în dungi
      return { w: 2.9, d: 2.9, h: 3.3, parts: [
        { part: 'kiosk', off: [0, 1.2, 0], size: [1.45, 2.4, 1.45], color: t.body },
        { part: 'canopy', off: [0, 2.85, 0], size: [2.05, 0.9, 2.05], color: t.stripe },
        { part: 'glow', off: [0, 1.5, 1.44], size: [1.3, 0.7, 0.08], color: t.win }, // ghișeul
        { part: 'glow', off: [0, 1.08, 1.56], size: [1.6, 0.08, 0.36], color: t.glow }, // polița luminată
        { part: 'spill', off: [0, 0.11, 2.6], size: [2.0, 1, 1.6], color: t.spill },
      ] };
    case 'bar': // Bar: dulap în spate, tejghea luminată, copertină plată, paharul (iconița de pe hartă) deasupra
      return { w: 3.6, d: 2.5, h: 3.46, parts: [
        { part: 'body', off: [0, 1.35, -0.95], size: [3.6, 2.7, 0.9], color: t.body },
        { part: 'body', off: [0, 0.55, 0.7], size: [3.6, 1.1, 0.7], color: t.body },
        { part: 'roof', off: [0, 2.78, -0.1], size: [4.0, 0.16, 3.2], color: t.roof },
        { part: 'glow', off: [0, 1.13, 0.7], size: [3.64, 0.06, 0.76], color: t.glow }, // blatul
        { part: 'glow', off: [0, 1.85, -0.485], size: [3.1, 0.55, 0.03], color: t.win }, // rafturile
        { part: 'cup', off: [0, 3.16, -0.1], size: [1.1, 0.6, 1.1], color: C(S.cup, S.cupBoost) },
        { part: 'spill', off: [0, 0.11, 2.6], size: [2.6, 1, 1.8], color: t.spill },
      ] };
    case 'fashion': // Fashion Street: butic cu vitrină luminată și firmă magenta
      return { w: 3.4, d: 3.0, h: 3.16, parts: [
        { part: 'body', off: [0, 1.5, 0], size: [3.4, 3.0, 3.0], color: t.body },
        { part: 'roof', off: [0, 3.08, 0], size: [3.6, 0.16, 3.2], color: t.roof },
        { part: 'glow', off: [0, 1.3, 1.515], size: [2.7, 1.8, 0.04], color: t.win }, // vitrina
        { part: 'glow', off: [0, 2.62, 1.55], size: [3.0, 0.36, 0.1], color: t.glow }, // firma
        { part: 'spill', off: [0, 0.11, 2.9], size: [2.4, 1, 1.6], color: t.spill },
      ] };
    case 'partener': // Parteneri: pavilion mai mare, firmă luminoasă pe acoperiș (fără sigle reale: culoarea FLOW)
      return { w: 4.6, d: 4.0, h: 4.55, parts: [
        { part: 'body', off: [0, 1.5, 0], size: [4.6, 3.0, 4.0], color: t.body },
        { part: 'roof', off: [0, 3.08, 0], size: [4.9, 0.16, 4.3], color: t.roof },
        { part: 'roof', off: [-1.6, 3.4, 1.52], size: [0.12, 0.6, 0.12], color: t.roof }, // stâlpii firmei
        { part: 'roof', off: [1.6, 3.4, 1.52], size: [0.12, 0.6, 0.12], color: t.roof },
        { part: 'glow', off: [0, 4.05, 1.6], size: [3.9, 1.0, 0.16], color: t.glow }, // firma
        { part: 'glow', off: [0, 4.05, 1.7], size: [2.2, 0.32, 0.04], color: C(S.window[kind], S.windowBoost * 1.6) }, // „sigla”
        { part: 'glow', off: [0, 1.2, 2.015], size: [2.2, 2.0, 0.04], color: t.win }, // intrarea
        { part: 'spill', off: [0, 0.11, 3.6], size: [3.2, 1, 2.0], color: t.spill },
      ] };
    default: // experiențe / muzică fără clădire proprie: pod cu bandă lavandă
      return { w: 3.6, d: 3.0, h: 2.96, parts: [
        { part: 'body', off: [0, 1.4, 0], size: [3.6, 2.8, 3.0], color: t.body },
        { part: 'roof', off: [0, 2.88, 0], size: [3.8, 0.16, 3.2], color: t.roof },
        { part: 'glow', off: [0, 2.45, 1.53], size: [3.2, 0.28, 0.06], color: t.glow },
        { part: 'glow', off: [0, 1.25, 1.515], size: [1.8, 1.7, 0.04], color: t.win },
        { part: 'spill', off: [0, 0.11, 2.8], size: [2.2, 1, 1.5], color: t.spill },
      ] };
  }
}

// ── geometrie 2D: dreptunghiuri rotite (rânduri oficiale, facilități) ───────────────────────────────────────────────
interface Rect { c: M2; u: M2; v: M2; hu: number; hv: number; angle: number }
interface Host extends Rect { type: 'forma' | 'facilitate'; ref: number | string; area: number; topRel: number }

/** cadrul unui patrulater aproape dreptunghiular: centru, axa lungă u (unghi în (−π/2, π/2]), axa scurtă v, semi-laturi */
function rectOf(q: M2[]): Rect | null {
  if (q.length < 3) return null;
  const c: M2 = [q.reduce((s, p) => s + p[0], 0) / q.length, q.reduce((s, p) => s + p[1], 0) / q.length];
  const e0: M2 = [q[1][0] - q[0][0], q[1][1] - q[0][1]], e1: M2 = [q[2][0] - q[1][0], q[2][1] - q[1][1]];
  const L0 = Math.hypot(e0[0], e0[1]), L1 = Math.hypot(e1[0], e1[1]);
  const [e, L, Ls] = L0 >= L1 ? [e0, L0, L1] : [e1, L1, L0];
  if (!(L > 0.05) || !(Ls > 0.05) || !Number.isFinite(c[0] + c[1])) return null;
  let u: M2 = [e[0] / L, e[1] / L];
  let angle = Math.atan2(u[1], u[0]);
  if (angle > Math.PI / 2) { angle -= Math.PI; u = [-u[0], -u[1]]; } else if (angle <= -Math.PI / 2) { angle += Math.PI; u = [-u[0], -u[1]]; }
  return { c, u, v: [-u[1], u[0]], hu: L / 2, hv: Ls / 2, angle };
}
const toLocal = (r: Rect, p: M2): [number, number] => {
  const dx = p[0] - r.c[0], dy = p[1] - r.c[1];
  return [dx * r.u[0] + dy * r.u[1], dx * r.v[0] + dy * r.v[1]];
};
const fromLocal = (r: Rect, s: number, t: number): M2 => [r.c[0] + s * r.u[0] + t * r.v[0], r.c[1] + s * r.u[1] + t * r.v[1]];
const inRect = (r: Rect, p: M2, m: number) => { const [s, t] = toLocal(r, p); return Math.abs(s) <= r.hu + m && Math.abs(t) <= r.hv + m; };
const rectDist = (r: Rect, p: M2) => { const [s, t] = toLocal(r, p); return Math.hypot(Math.max(Math.abs(s) - r.hu, 0), Math.max(Math.abs(t) - r.hv, 0)); };
const clampSym = (x: number, lim: number) => (lim <= 0 ? 0 : Math.max(-lim, Math.min(lim, x)));
/** fața (+z local) a unui obiect rotit cu θ, în coordonatele hărții [E, N] */
const frontOf = (a: number): M2 => [Math.sin(a), -Math.cos(a)];
/** rotația θ pentru care fața (+z local) privește spre direcția f [E, N] */
const angleFacing = (f: M2) => Math.atan2(f[0], -f[1]);
const dot = (a: M2, b: M2) => a[0] * b[0] + a[1] * b[1];

function nearestOnLines(p: M2, lines: M2[][]): { q: M2; d: number } | null {
  let best: { q: M2; d: number } | null = null;
  for (const pts of lines) for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    const k = L2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
    const q: M2 = [a[0] + k * dx, a[1] + k * dy], d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (!best || d < best.d) best = { q, d };
  }
  return best;
}

/** împinge un punct (stand cu raza r) în afara dreptunghiurilor, pe axa cu pătrunderea cea mai mică */
function pushOut(p: M2, r: number, obstacles: Rect[]): M2 {
  let q = p;
  for (let pass = 0; pass < 2; pass++) for (const o of obstacles) {
    const [s, t] = toLocal(o, q);
    const ps = o.hu + r - Math.abs(s), pt = o.hv + r - Math.abs(t);
    if (ps <= 0 || pt <= 0) continue;
    q = ps < pt ? fromLocal(o, (Math.sign(s) || 1) * (o.hu + r + 0.2), t) : fromLocal(o, s, (Math.sign(t) || 1) * (o.hv + r + 0.2));
  }
  // dacă ar trebui mutat mult, locul e de fapt în clădire: rămâne pe poziția de pe hartă
  return Math.hypot(q[0] - p[0], q[1] - p[1]) > 8 ? p : q;
}

// ── geometriile comune (o singură dată pe set) ──────────────────────────────────────────────────────────────────────
/** copertină în dungi: z ∈ [0, 1] de la balama spre exterior, x ∈ [−0,5, 0,5], cu un volan vertical la margine */
function stripedAwning(stripes = 8, valance = 0.22): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const quad = (pts: V3[], k: number) => {
    const o = pos.length / 3;
    for (const p of pts) { pos.push(p[0], p[1], p[2]); col.push(k, k, k); }
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  };
  for (let i = 0; i < stripes; i++) {
    const x0 = -0.5 + i / stripes, x1 = x0 + 1 / stripes, k = i % 2 ? S.stripeDark : 1;
    quad([[x0, 0, 0], [x0, 0, 1], [x1, 0, 1], [x1, 0, 0]], k);
    quad([[x0, 0, 1], [x0, -valance, 1], [x1, -valance, 1], [x1, 0, 1]], k);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** umbrelă conică în dungi radiale (raza 1, înălțimea 1, centrată) */
function stripedCone(seg = 12): THREE.BufferGeometry {
  const src = new THREE.ConeGeometry(1, 1, seg);
  const g = src.toNonIndexed(); src.dispose();
  const pos = g.getAttribute('position'), col = new Float32Array(pos.count * 3), step = (Math.PI * 2) / seg;
  for (let i = 0; i + 2 < pos.count; i += 3) {
    const x = pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2), z = pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2);
    const a = (Math.atan2(x, z) + Math.PI * 2) % (Math.PI * 2), k = Math.floor(a / step) % 2 ? S.stripeDark : 1;
    col.fill(k, i * 3, i * 3 + 9);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** pată de lumină pe sol: disc plat, culoarea scade de la centru (1) la margine (0); se desenează aditiv */
function spillDisc(seg = 28): THREE.BufferGeometry {
  const g = new THREE.RingGeometry(0, 1, seg, 3); g.rotateX(-Math.PI / 2);
  const pos = g.getAttribute('position'), col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) { const r = Math.min(1, Math.hypot(pos.getX(i), pos.getZ(i))), k = (1 - r) * (1 - r); col.fill(k, i * 3, i * 3 + 3); }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

// ── registrul „activ” (pentru UI) ───────────────────────────────────────────────────────────────────────────────────
let active: ShopsBuild | null = null;
let wanted: number | null = null;
const EMPTY: ReadonlyMap<number, ShopInfo> = new Map();

export function getShopIndex(): ReadonlyMap<number, ShopInfo> { return active?.shopIndex ?? EMPTY; }
export function highlightShop(id: number | null): boolean { wanted = id; return active ? active.highlightShop(id) : false; }
export function getHighlightedShop(): number | null { return active && wanted !== null && active.shopIndex.has(wanted) ? wanted : null; }
export function shopWorldPosition(id: number, target = new THREE.Vector3()): THREE.Vector3 | null {
  const s = active?.shopIndex.get(id);
  if (!active || !s) return null;
  active.group.updateWorldMatrix(true, false);
  return active.group.localToWorld(target.copy(s.position));
}
export function shopFromInstance(object: THREE.Object3D, instanceId?: number): number | null {
  const ids = (object.userData as { shopIds?: Int32Array }).shopIds;
  return ids && instanceId !== undefined && instanceId >= 0 && instanceId < ids.length ? ids[instanceId] : null;
}

// ── construcția ─────────────────────────────────────────────────────────────────────────────────────────────────────
interface FrontPlan { v: Venue; kind: ShopKind; host: Host; s: number; t: number; tw: number; td: number; face: Face | null }
interface Face { key: string; n: M2; half: number; par: number; w: number; at: (par: number) => M2 }
interface FreePlan { v: Venue; kind: ShopKind; dz: Design; p: M2; angle: number; r: number }

export function buildShops(geo: GeoData, opts: ShopsOptions): ShopsBuild {
  const base = opts.base;
  const group = new THREE.Group(); group.name = 'shops';
  const skip = opts.skip ?? new Set<string>();

  // gazdele: rândurile oficiale + clădirile mari; obstacolele: rândurile + toate facilitățile cu volum
  const hosts: Host[] = [];
  (geo.shapes ?? []).forEach((s, i) => {
    const r = rectOf(s.quad);
    if (r) hosts.push({ ...r, type: 'forma', ref: i, area: s.areaM2, topRel: shapeTop(s, base) - base });
  });
  const shapeHosts = hosts.slice();
  const obstacles: Rect[] = shapeHosts.slice();
  for (const f of geo.facilities) {
    if (!OBSTACLE_FACILITY_KINDS.has(f.kind)) continue;
    const r = rectOf(facilityCorners(f.at, f.w, f.d, f.angleDeg));
    if (!r) continue;
    obstacles.push(r);
    if (HOST_FACILITY_KINDS.has(f.kind) && f.w * f.d >= 60) hosts.push({ ...r, type: 'facilitate', ref: f.name, area: f.w * f.d, topRel: ESTIMATED_HEIGHTS_M[f.kind] ?? 4 });
  }
  const pickHost = (p: M2): Host | null => {
    const strict = hosts.filter((h) => inRect(h, p, 0));
    const cand = strict.length ? strict : shapeHosts.filter((h) => inRect(h, p, HOST_MARGIN_M));
    // rândurile oficiale au prioritate față de facilități, apoi cea mai mică formă
    cand.sort((a, b) => (a.type === b.type ? a.area - b.area : a.type === 'forma' ? -1 : 1));
    return cand[0] ?? null;
  };
  const alleys = geo.alleys.map((a) => a.pts);

  const venues = geo.venues.filter((v) => !skip.has(v.name) && Number.isFinite(v.at[0]) && Number.isFinite(v.at[1]));
  const fronts: FrontPlan[] = [], frees: FreePlan[] = [];
  for (const v of venues) {
    const kind = shopKind(v), host = pickHost(v.at);
    if (host) {
      const [s, t] = toLocal(host, v.at);
      const tw = Math.min(3.6, Math.max(0.8, 2 * host.hu - 0.6));
      const td = Math.min(Math.max(1.6, Math.min(4.8, 2 * host.hv * 0.45)), Math.max(0.6, 2 * host.hv - 0.6));
      fronts.push({ v, kind, host, s, t, tw, td, face: faceFor(host, s, t) });
    } else {
      const dz = design(kind);
      frees.push({ v, kind, dz, p: v.at, angle: DEFAULT_ANGLE, r: Math.max(dz.w, dz.d) / 2 + 0.2 });
    }
  }

  // ── fațade: țiglele de pe același acoperiș și fâșiile de pe același perete nu se suprapun ──
  const byHost = new Map<Host, FrontPlan[]>();
  for (const f of fronts) { if (!byHost.has(f.host)) byHost.set(f.host, []); byHost.get(f.host)!.push(f); }
  for (const [h, list] of byHost) {
    for (const f of list) { f.s = clampSym(f.s, h.hu - f.tw / 2 - 0.3); f.t = clampSym(f.t, h.hv - f.td / 2 - 0.3); }
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      let ds = Math.abs(a.s - b.s);
      const dt = Math.abs(a.t - b.t);
      if (ds >= (a.tw + b.tw) / 2 || dt >= (a.td + b.td) / 2) continue;
      if (ds < 0.4 && dt < 0.4) { b.s = clampSym(b.s + (b.s <= 0 ? 1 : -1) * b.tw, h.hu - b.tw / 2 - 0.3); ds = Math.abs(a.s - b.s); }
      if (ds / (a.tw + b.tw) >= dt / (a.td + b.td)) a.tw = b.tw = Math.max(1.2, Math.min(a.tw, ds - 0.12));
      else a.td = b.td = Math.max(1.0, Math.min(a.td, dt - 0.12));
    }
  }
  const byFace = new Map<string, Face[]>();
  for (const f of fronts) if (f.face) { if (!byFace.has(f.face.key)) byFace.set(f.face.key, []); byFace.get(f.face.key)!.push(f.face); }
  for (const list of byFace.values()) {
    list.sort((a, b) => a.par - b.par);
    for (let i = 1; i < list.length; i++) {
      const gap = list[i].par - list[i - 1].par;
      if (gap < (list[i].w + list[i - 1].w) / 2) list[i].w = list[i - 1].w = Math.max(1.0, Math.min(list[i].w, gap - 0.15));
    }
    for (const f of list) {
      if (f.half - f.w / 2 - 0.2 < 0) f.w = Math.max(0.8, 2 * f.half - 0.4);
      f.par = clampSym(f.par, f.half - f.w / 2 - 0.2);
    }
  }

  // ── standurile libere: aliniere, împingere în afara clădirilor, distanțare, orientare ──
  const CAMERA_FRONT = frontOf(DEFAULT_ANGLE); // fața spre camera implicită (partea de jos a hărții)
  for (const f of frees) {
    let near: Host | null = null, nd = Infinity;
    for (const h of shapeHosts) { const d = rectDist(h, f.p); if (d < nd) { nd = d; near = h; } }
    if (near && nd <= ALIGN_NEAR_M) f.angle = near.angle;
    f.p = pushOut(f.p, f.r, obstacles);
  }
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < frees.length; i++) for (let j = i + 1; j < frees.length; j++) {
    const a = frees[i], b = frees[j], dx = b.p[0] - a.p[0], dy = b.p[1] - a.p[1], d = Math.hypot(dx, dy), min = a.r + b.r;
    if (d >= min) continue;
    const [ux, uy] = d > 1e-3 ? [dx / d, dy / d] : [1, 0], k = (min - d) / 2 + 0.05;
    a.p = [a.p[0] - ux * k, a.p[1] - uy * k]; b.p = [b.p[0] + ux * k, b.p[1] + uy * k];
  }
  for (const f of frees) {
    let want: M2 = CAMERA_FRONT;
    let near: Host | null = null, nd = Infinity;
    for (const h of shapeHosts) { const d = rectDist(h, f.p); if (d < nd) { nd = d; near = h; } }
    const al = nearestOnLines(f.p, alleys);
    if (near && nd <= FACE_AWAY_M) want = [f.p[0] - near.c[0], f.p[1] - near.c[1]];
    else if (al && al.d > 1 && al.d <= ALLEY_NEAR_M) want = [al.q[0] - f.p[0], al.q[1] - f.p[1]];
    if (dot(frontOf(f.angle), want) < 0) f.angle += Math.PI;
  }

  // ── instanțele ──
  type Buf = { m: number[]; c: number[]; ids: number[]; e: number[] };
  const bufs = new Map<ShopPart, Buf>();
  const _p = new THREE.Vector3(), _a = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), Y = new THREE.Vector3(0, 1, 0);
  const pending = new Map<number, { part: ShopPart; index: number }[]>();
  const emit = (id: number, anchor: M2, angle: number, spec: PartSpec) => {
    _a.set(anchor[0], base, -anchor[1]);
    _p.set(spec.off[0], spec.off[1], spec.off[2]).applyAxisAngle(Y, angle).add(_a);
    _q.setFromEuler(_e.set(spec.tilt ?? 0, angle, 0, 'YXZ'));
    _m.compose(_p, _q, _s.set(spec.size[0], spec.size[1], spec.size[2]));
    let b = bufs.get(spec.part);
    if (!b) { b = { m: [], c: [], ids: [], e: [] }; bufs.set(spec.part, b); }
    const index = b.ids.length;
    b.m.push(..._m.elements); b.c.push(spec.color.r, spec.color.g, spec.color.b); b.ids.push(id); b.e.push(_p.x * 0.045 - _p.z * 0.02);
    if (!pending.has(id)) pending.set(id, []);
    pending.get(id)!.push({ part: spec.part, index });
  };

  const info = new Map<number, Omit<ShopInfo, 'refs'> & { haloAt: THREE.Vector3; haloR: number }>();
  const meta = (v: Venue) => ({ id: v.id, name: v.name, ...(v.officialName ? { officialName: v.officialName } : {}), ...(v.code ? { code: v.code } : {}) });

  for (const f of frees) {
    for (const spec of f.dz.parts) emit(f.v.id, f.p, f.angle, spec);
    const ground = new THREE.Vector3(f.p[0], base, -f.p[1]);
    info.set(f.v.id, {
      ...meta(f.v), kind: f.kind, mode: 'stand', host: null, angle: f.angle,
      position: ground.clone().setY(base + f.dz.h * 0.5), ground, radius: Math.max(f.dz.w, f.dz.d) * 0.75,
      haloAt: ground.clone().setY(base + 0.14), haloR: Math.max(f.dz.w, f.dz.d) * 0.75 + 0.6,
    });
  }

  for (const f of fronts) {
    const h = f.host, t = tones(f.kind), roofY = h.topRel + 0.08, id = f.v.id;
    const tile = fromLocal(h, f.s, f.t);
    // țigla în dungi de pe acoperiș (aceeași geometrie ca a copertinelor, culcată): dungile sunt perpendiculare pe rând
    emit(id, tile, h.angle, { part: 'awning', off: [0, roofY, -f.td / 2], size: [f.tw, 0.2, f.td], color: t.stripe });
    if (f.kind === 'bar') emit(id, tile, h.angle, { part: 'cup', off: [0, roofY + 0.32, 0], size: [1.0, 0.56, 1.0], color: C(S.cup, S.cupBoost) });
    else if (!f.face) emit(id, tile, h.angle, { part: 'glow', off: [0, roofY + 0.36, 0], size: [Math.min(1.6, f.tw * 0.6), 0.5, 0.1], color: t.glow });
    let position: THREE.Vector3, ground: THREE.Vector3, haloAt: THREE.Vector3, angle = h.angle, haloR = Math.max(f.tw, f.td) * 0.6 + 0.4;
    if (f.face) {
      const fc = f.face, at = fc.at(fc.par), a = angleFacing(fc.n);
      const bandY = Math.min(h.topRel - 0.45, 3.0), openTop = bandY - 0.33;
      emit(id, at, a, { part: 'glow', off: [0, bandY, 0.1], size: [fc.w, 0.36, 0.12], color: t.glow }); // fâșia luminoasă
      if (openTop > 0.9) emit(id, at, a, { part: 'glow', off: [0, (0.45 + openTop) / 2, 0.06], size: [Math.max(0.6, fc.w - 0.5), openTop - 0.45, 0.04], color: t.win.clone().multiplyScalar(0.9) }); // deschiderea
      emit(id, at, a, { part: 'spill', off: [0, 0.11, 1.9], size: [fc.w * 0.75, 1, 1.6], color: t.spill });
      ground = new THREE.Vector3(at[0], base, -at[1]);
      position = ground.clone().setY(base + Math.min(2, h.topRel * 0.5));
      const out: M2 = [at[0] + fc.n[0] * 1.5, at[1] + fc.n[1] * 1.5];
      haloAt = new THREE.Vector3(out[0], base + 0.14, -out[1]);
      haloR = Math.max(2.2, fc.w * 0.7);
      angle = a;
    } else {
      ground = new THREE.Vector3(tile[0], base, -tile[1]);
      position = new THREE.Vector3(tile[0], base + roofY + 0.4, -tile[1]);
      haloAt = new THREE.Vector3(tile[0], base + roofY + 0.06, -tile[1]);
    }
    info.set(id, {
      ...meta(f.v), kind: f.kind, mode: 'fatada', angle, position, ground, radius: Math.max(f.tw, f.td, 3),
      host: h.type === 'forma' ? { type: 'forma', index: h.ref as number } : { type: 'facilitate', name: h.ref as string },
      haloAt, haloR,
    });
  }

  // ── mesh-urile instanțiate: unul pe piesă ──
  const box = new THREE.BoxGeometry(1, 1, 1);
  const geoms: Record<ShopPart, THREE.BufferGeometry> = {
    body: box, roof: box, glow: box,
    kiosk: new THREE.CylinderGeometry(1, 1, 1, 12),
    canopy: stripedCone(12),
    awning: stripedAwning(8),
    cup: new THREE.CylinderGeometry(0.5, 0.34, 1, 12),
    spill: spillDisc(28),
  };
  const bodyM = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.72, metalness: 0.05, emissive: new THREE.Color('#2a1428') });
  const roofM = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6, metalness: 0.05, emissive: new THREE.Color('#3d1236') });
  // dungile (copertine, umbrele, țigle de pe rânduri): neiluminate, culoarea proprie (pânză luminată din spate, noaptea)
  const stripeM = new THREE.MeshBasicMaterial({ color: '#ffffff', vertexColors: true, side: THREE.DoubleSide });
  // accentele: neiluminate, culori HDR pe instanță (> 1) → bloom
  const glowM = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const spillM = new THREE.MeshBasicMaterial({ color: '#ffffff', vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const mats: Record<ShopPart, THREE.Material> = { body: bodyM, kiosk: bodyM, roof: roofM, canopy: stripeM, awning: stripeM, glow: glowM, cup: glowM, spill: spillM };
  const SOLID_PARTS = new Set<ShopPart>(['body', 'kiosk', 'roof', 'canopy', 'awning']);
  const HIGHLIGHT_GAIN: Record<ShopPart, number> = {
    body: S.highlight.body, kiosk: S.highlight.body, roof: S.highlight.body, canopy: S.highlight.body, awning: S.highlight.body,
    glow: S.highlight.glow, cup: S.highlight.glow, spill: S.highlight.glow,
  };

  interface MeshState { part: ShopPart; mesh: THREE.InstancedMesh; base: Float32Array; boost: Float32Array; phase: Float32Array; wave: boolean }
  const states = new Map<ShopPart, MeshState>();
  const ORDER: ShopPart[] = ['body', 'kiosk', 'roof', 'canopy', 'awning', 'glow', 'cup', 'spill'];
  for (const part of ORDER) {
    const b = bufs.get(part);
    if (!b || !b.ids.length) continue;
    const n = b.ids.length;
    const mesh = new THREE.InstancedMesh(geoms[part], mats[part], n);
    // „noshadow” în nume: scene.ts pornește umbrele pe HIGH pentru tot ce nu conține /shadow|edge|lines…/; petele de lumină
    // de pe sol nu trebuie să arunce umbră
    mesh.name = part === 'spill' ? 'shops:spill-noshadow' : `shops:${part}`;
    (mesh.instanceMatrix.array as Float32Array).set(b.m);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(b.c), 3);
    mesh.castShadow = opts.shadows && SOLID_PARTS.has(part);
    mesh.receiveShadow = opts.shadows && (part === 'body' || part === 'kiosk' || part === 'roof');
    mesh.userData.shopIds = Int32Array.from(b.ids);
    if (part === 'spill') mesh.renderOrder = 1;
    mesh.computeBoundingSphere();
    group.add(mesh);
    states.set(part, { part, mesh, base: new Float32Array(b.c), boost: new Float32Array(n).fill(1), phase: Float32Array.from(b.e), wave: part === 'glow' });
  }

  const shopIndex = new Map<number, ShopInfo>();
  const haloFor = new Map<number, { at: THREE.Vector3; r: number }>();
  for (const [id, s] of info) {
    const { haloAt, haloR, ...rest } = s;
    const refs = (pending.get(id) ?? []).map((r) => ({ part: r.part, mesh: states.get(r.part)!.mesh, index: r.index }));
    shopIndex.set(id, { ...rest, refs });
    haloFor.set(id, { at: haloAt, r: haloR });
  }

  // ── evidențierea: inel pulsatil pe sol (sau pe acoperiș) + fascicul vertical, ascunse până la highlightShop ──
  const halo = new THREE.Group(); halo.name = 'shops:halo-noshadow'; halo.visible = false;
  const ringG = new THREE.RingGeometry(0.8, 1, 64); ringG.rotateX(-Math.PI / 2);
  const beamG = new THREE.CylinderGeometry(0.22, 0.55, 1, 20, 1, true); beamG.translate(0, 0.5, 0);
  {
    const pos = beamG.getAttribute('position'), col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) { const k = Math.pow(1 - pos.getY(i), 1.6); col.fill(k, i * 3, i * 3 + 3); }
    beamG.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  const ringM = new THREE.MeshBasicMaterial({ color: C(S.highlight.ring, 2.2), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const beamM = new THREE.MeshBasicMaterial({ color: C(S.highlight.ring, 1.4), vertexColors: true, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(ringG, ringM); ring.name = 'shops:halo-ring-noshadow';
  const beam = new THREE.Mesh(beamG, beamM); beam.name = 'shops:halo-beam-noshadow'; beam.scale.set(1, 30, 1);
  halo.add(ring, beam); group.add(halo);
  let haloR = 3;

  // ── culorile pe instanță: bază × evidențiere × „respirație” ──
  let now = 0, waveLive = false, current: number | null = null;
  const W = S.wave;
  const write = (st: MeshState, i: number) => {
    const arr = st.mesh.instanceColor!.array as Float32Array;
    const k = st.boost[i] * (st.wave && waveLive ? 1 + W * Math.sin(now * 0.9 - st.phase[i]) : 1);
    arr[i * 3] = st.base[i * 3] * k; arr[i * 3 + 1] = st.base[i * 3 + 1] * k; arr[i * 3 + 2] = st.base[i * 3 + 2] * k;
  };
  const setBoost = (id: number, on: boolean) => {
    const s = shopIndex.get(id);
    if (!s) return;
    for (const r of s.refs) {
      const st = states.get(r.part)!;
      st.boost[r.index] = on ? HIGHLIGHT_GAIN[r.part] : 1;
      write(st, r.index); st.mesh.instanceColor!.needsUpdate = true;
    }
  };

  const build: ShopsBuild = {
    group,
    shopIndex,
    highlightShop(id) {
      if (active === build) wanted = id;
      if (current !== null) setBoost(current, false);
      current = id !== null && shopIndex.has(id) ? id : null;
      if (current === null) { halo.visible = false; return false; }
      setBoost(current, true);
      const h = haloFor.get(current)!;
      halo.position.copy(h.at); haloR = h.r; ring.scale.setScalar(haloR); halo.visible = true;
      return true;
    },
    anim: {
      update(t, reduced) {
        now = t;
        const live = W > 0 && !reduced;
        const glow = states.get('glow');
        if (glow && (live || waveLive !== live)) {
          waveLive = live;
          for (let i = 0; i < glow.boost.length; i++) write(glow, i);
          glow.mesh.instanceColor!.needsUpdate = true;
        }
        waveLive = live;
        if (halo.visible) {
          const k = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(t * 3.2);
          ring.scale.setScalar(haloR * (1 + 0.35 * k));
          ringM.opacity = 0.95 - 0.5 * k;
          beamM.opacity = 0.45 + 0.25 * (1 - k);
        }
      },
    },
    dispose() {
      for (const g of new Set(Object.values(geoms))) g.dispose();
      for (const m of new Set(Object.values(mats))) m.dispose();
      ringG.dispose(); beamG.dispose(); ringM.dispose(); beamM.dispose();
      for (const st of states.values()) st.mesh.dispose();
      group.removeFromParent();
      if (active === build) active = null;
    },
  };
  active = build;
  if (wanted !== null) build.highlightShop(wanted);
  return build;
}

/** peretele cel mai apropiat al gazdei (pentru fâșia de fațadă), dacă locul e la ≤ FACADE_MAX_M de el */
function faceFor(h: Host, s: number, t: number): Face | null {
  const neg = (p: M2): M2 => [-p[0], -p[1]];
  const faces = [
    { id: 0, dist: h.hv - t, n: h.v, half: h.hu, par: s, at: (p: number) => fromLocal(h, p, h.hv) },
    { id: 1, dist: h.hv + t, n: neg(h.v), half: h.hu, par: s, at: (p: number) => fromLocal(h, p, -h.hv) },
    { id: 2, dist: h.hu - s, n: h.u, half: h.hv, par: t, at: (p: number) => fromLocal(h, h.hu, p) },
    { id: 3, dist: h.hu + s, n: neg(h.u), half: h.hv, par: t, at: (p: number) => fromLocal(h, -h.hu, p) },
  ];
  const f = faces.reduce((a, b) => (b.dist < a.dist ? b : a));
  if (f.dist > FACADE_MAX_M) return null;
  // n = normala spre exterior: fâșia stă pe zid (offset +z local), nu în el
  return { key: `${h.type}:${h.ref}:${f.id}`, n: f.n, half: f.half, par: f.par, w: 3.0, at: f.at };
}
