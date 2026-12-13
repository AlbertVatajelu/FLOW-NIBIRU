/** Ajutoare geometrice: poligoane → plăci, polilinii → benzi, decupare DOAR pentru desen. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { M2 } from '../core/types';

export interface Box { minE: number; maxE: number; minN: number; maxN: number }

/** Cadrul de desen (metri). Formele care ies mult în afară sunt decupate la desen; datele brute rămân neschimbate. */
export const RENDER_BOX: Box = { minE: -1600, maxE: 1700, minN: -1500, maxN: 1500 };

function strip(pts: M2[]): M2[] {
  if (pts.length > 2 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) return pts.slice(0, -1);
  return pts;
}

/** Sutherland–Hodgman pe dreptunghi (doar pentru desen). */
export function clipPolygon(pts: M2[], b: Box = RENDER_BOX): M2[] {
  let out = strip(pts);
  const edges: [(p: M2) => boolean, (a: M2, c: M2) => M2][] = [
    [(p) => p[0] >= b.minE, (a, c) => lerpAt(a, c, (b.minE - a[0]) / (c[0] - a[0]))],
    [(p) => p[0] <= b.maxE, (a, c) => lerpAt(a, c, (b.maxE - a[0]) / (c[0] - a[0]))],
    [(p) => p[1] >= b.minN, (a, c) => lerpAt(a, c, (b.minN - a[1]) / (c[1] - a[1]))],
    [(p) => p[1] <= b.maxN, (a, c) => lerpAt(a, c, (b.maxN - a[1]) / (c[1] - a[1]))],
  ];
  for (const [inside, cut] of edges) {
    if (!out.length) break;
    const inp = out; out = [];
    for (let i = 0; i < inp.length; i++) {
      const cur = inp[i], prev = inp[(i + inp.length - 1) % inp.length];
      if (inside(cur)) { if (!inside(prev)) out.push(cut(prev, cur)); out.push(cur); }
      else if (inside(prev)) out.push(cut(prev, cur));
    }
  }
  return out;
}
const lerpAt = (a: M2, c: M2, t: number): M2 => [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t];

/** Decupează o polilinie: păstrează segmentele care ating cadrul (ca `vline`, 09-harta §5.1). */
export function clipPolyline(pts: M2[], b: Box = RENDER_BOX): M2[][] {
  const out: M2[][] = []; let cur: M2[] = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], c = pts[i];
    const touches = Math.max(a[0], c[0]) >= b.minE && Math.min(a[0], c[0]) <= b.maxE && Math.max(a[1], c[1]) >= b.minN && Math.min(a[1], c[1]) <= b.maxN;
    if (touches) { if (!cur.length) cur.push(a); cur.push(c); }
    else if (cur.length) { out.push(cur); cur = []; }
  }
  if (cur.length > 1) out.push(cur);
  return out;
}

/** Placă plană (în planul solului) la înălțimea h. */
export function flatPolygon(pts: M2[], h: number): THREE.BufferGeometry | null {
  const p = strip(pts);
  if (p.length < 3) return null;
  const shape = new THREE.Shape(p.map(([e, n]) => new THREE.Vector2(e, n)));
  const g = new THREE.ShapeGeometry(shape);
  g.rotateX(-Math.PI / 2);
  g.translate(0, h, 0);
  return g;
}

/** Prismă: poligon extrudat de la `base` la `base + height`. */
export function extrudePolygon(pts: M2[], height: number, base = 0, bevel = 0): THREE.BufferGeometry | null {
  const p = strip(pts);
  if (p.length < 3 || height <= 0) return null;
  const shape = new THREE.Shape(p.map(([e, n]) => new THREE.Vector2(e, n)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, base, 0);
  return g;
}

/** Bandă de lățime fixă de-a lungul unei polilinii (îmbinări în colț, limitate). */
export function ribbon(pts: M2[], width: number, h: number): THREE.BufferGeometry | null {
  if (pts.length < 2) return null;
  const half = width / 2, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  let dist = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const a = pts[Math.max(0, i - 1)], c = pts[Math.min(pts.length - 1, i + 1)];
    let dx = c[0] - a[0], dy = c[1] - a[1];
    const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
    let nx = -dy, ny = dx; // normala spre stânga
    // corecția de colț (miter), limitată
    if (i > 0 && i < pts.length - 1) {
      const d1x = p[0] - a[0], d1y = p[1] - a[1], l1 = Math.hypot(d1x, d1y) || 1;
      const n1x = -d1y / l1, n1y = d1x / l1;
      const k = Math.min(2.5, 1 / Math.max(0.35, nx * n1x + ny * n1y));
      nx *= k; ny *= k;
    }
    if (i > 0) dist += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
    pos.push(p[0] + nx * half, h, -(p[1] + ny * half), p[0] - nx * half, h, -(p[1] - ny * half));
    uv.push(dist, 0, dist, 1);
    if (i > 0) { const b = (i - 1) * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // banda e întotdeauna orientată în sus
  const n = g.getAttribute('normal');
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return g;
}

export function merge(list: (THREE.BufferGeometry | null)[]): THREE.BufferGeometry | null {
  const ok = list.filter((g): g is THREE.BufferGeometry => !!g).map((g) => (g.index ? g : g));
  if (!ok.length) return null;
  // aliniem atributele (ExtrudeGeometry are uv + normal; ShapeGeometry la fel)
  const names = ['position', 'normal', 'uv'];
  for (const g of ok) for (const k of Object.keys(g.attributes)) if (!names.includes(k)) g.deleteAttribute(k);
  const nonIndexed = ok.map((g) => (g.index ? g.toNonIndexed() : g));
  const m = mergeGeometries(nonIndexed, false);
  for (const g of ok) g.dispose();
  return m;
}

/** Generator determinist Park–Miller „minimal standard” (același ca pentru copacii din 09-harta §5.2). */
export function parkMiller(seed = 11) {
  let s = seed % 2147483647; if (s <= 0) s += 2147483646;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

/** distanța de la punct la segment */
export function segDist(p: M2, a: M2, b: M2): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const L2 = dx * dx + dy * dy;
  let t = L2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}
