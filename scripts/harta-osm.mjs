// Generatorul hărții (09 §1): citește cele trei fișiere din scripts/data/ și rescrie complet shared/mapReal.ts.
// Rulare: node scripts/harta-osm.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const read = (p) => JSON.parse(readFileSync(here(p), 'utf8'));

// ---- citire ----
const osm = read('./data/nibiru-osm.json');
const fac = read('./data/nibiru-facilitati.json');
const al = read('./data/aliniere.json');

// ---- proiecție: lon/lat → metri → unități (09 §1.3) ----
const R = 6371008.8;
const K = Math.PI / 180;
const [lat0, lon0] = al.origine;
const { a, b, c, d, e, f } = al;
const det = a * e - b * d;
const SCALE = Math.sqrt(Math.abs(det)); // metri pe unitate
const r5 = (v) => Math.round(2 * v) / 2; // jumătățile spre +∞, ca în JavaScript
const toUnits = (X, Y) => {
  const x = X - c;
  const y = Y - f;
  return [r5((e * x - b * y) / det), r5((-d * x + a * y) / det)];
};
const project = (lon, lat) => toUnits((lon - lon0) * K * R * Math.cos(lat0 * K), (lat - lat0) * K * R);

// ---- near / closed / shapes (09 §1.4) ----
const near = (pts) => pts.some(([x, y]) => x > -400 && x < 3200 && y > -700 && y < 1700);
const closed = (g) => g.length >= 4 && g[0][0] === g[g.length - 1][0] && g[0][1] === g[g.length - 1][1];
const ways = osm.elements
  .filter((el) => el.type === 'way')
  .map((w) => ({ tags: w.tags ?? {}, name: w.tags?.name, closed: closed(w.geometry), pts: w.geometry.map(([lon, lat]) => project(lon, lat)) }));
const shapes = (test) => ways.filter((w) => test(w.tags)).filter((w) => near(w.pts));
const pts = (list) => list.map((s) => s.pts);

// ---- straturi ----
const walkable = (t) => t.highway === 'pedestrian' || t.highway === 'footway';
const ROAD_KINDS = ['residential', 'tertiary', 'unclassified', 'service', 'track', 'living_street'];
const OUTLINE = shapes((t) => t.amenity === 'events_venue')[0].pts;
const FENCES = pts(shapes((t) => t.barrier === 'fence'));
const ALLEYS = pts(shapes((t) => walkable(t) && !('tourism' in t)).filter((s) => !s.closed));
const PLAZAS = pts(shapes((t) => t.highway === 'pedestrian').filter((s) => s.closed));
const LAWNS = pts(shapes((t) => t.leisure === 'garden' || t.landuse === 'grass'));
const BEACHES = pts(shapes((t) => t.natural === 'beach'));
const COAST = pts(shapes((t) => t.natural === 'coastline'));
const PIER = pts(shapes((t) => t.man_made === 'breakwater' || (t.tourism === 'attraction' && t.highway === 'pedestrian')));
const WRECK = pts(shapes((t) => t.historic === 'wreck'));
const RUINS = pts(shapes((t) => t.historic === 'ruins'));
const PARKING = pts(shapes((t) => t.amenity === 'parking'));
const CAMPING = pts(shapes((t) => t.tourism === 'camp_site'));
const ROADS = shapes((t) => ROAD_KINDS.includes(t.highway)).map((s) => ({ name: s.name ?? '', pts: s.pts }));
const RAIL = pts(shapes((t) => t.railway === 'rail'));
const PLATFORM = pts(shapes((t) => t.railway === 'platform'));
const HOUSES = pts(shapes((t) => 'building' in t && t.amenity !== 'events_venue'));
const ENTRANCES = osm.elements
  .filter((el) => el.type === 'node' && el.tags && 'entrance' in el.tags)
  .map((n) => ({ name: n.tags.name ?? 'Intrare', at: project(n.lon, n.lat) }));

// ---- FACILITIES: dreptunghiuri rotite (09 §1.5) ----
const FACILITIES = fac.randuri.map(([name, kind, x, y, w, h, deg]) => {
  const cos = Math.cos(deg * K);
  const sin = Math.sin(deg * K);
  const corner = (u, v) => toUnits(x + u * cos - v * sin, y + u * sin + v * cos);
  return { name, kind, at: toUnits(x, y), poly: [corner(-w / 2, -h / 2), corner(w / 2, -h / 2), corner(w / 2, h / 2), corner(-w / 2, h / 2)] };
});

// ---- rețea: alei și capete (09 §1.6, pașii A și B) ----
const MAX_GAP = 6 / SCALE;
const STEP = 20 / SCALE;
const LINK = 25 / SCALE;
const nodes = [];
const index = new Map(); // „x,y” → indexul nodului
const owner = []; // prima linie care a atins nodul
const edges = new Map(); // „mic,mare” → [mic, mare], în ordinea inserării
const dist = (i, j) => Math.hypot(nodes[i][0] - nodes[j][0], nodes[i][1] - nodes[j][1]);
const nodeOf = (p, own) => {
  const key = `${p[0]},${p[1]}`;
  let i = index.get(key);
  if (i === undefined) {
    i = nodes.length;
    nodes.push(p);
    index.set(key, i);
    owner[i] = own;
  }
  return i;
};
const link = (i, j) => {
  if (i === j) return;
  const pair = i < j ? [i, j] : [j, i];
  const key = `${pair[0]},${pair[1]}`;
  if (!edges.has(key)) edges.set(key, pair);
};
[...ALLEYS, ...PLAZAS].forEach((line, own) => {
  let prev = -1;
  for (const p of line) {
    const i = nodeOf(p, own);
    if (prev >= 0) link(prev, i);
    prev = i;
  }
});
const alleyNodes = nodes.length;

const degree = new Array(alleyNodes).fill(0);
for (const [i, j] of edges.values()) {
  degree[i]++;
  degree[j]++;
}
for (let i = 0; i < alleyNodes; i++) {
  if (degree[i] !== 1) continue;
  let best = -1;
  let bestD = MAX_GAP;
  for (let j = 0; j < alleyNodes; j++) {
    if (owner[j] === owner[i]) continue;
    const dd = dist(i, j);
    if (dd < bestD) {
      bestD = dd;
      best = j;
    }
  }
  if (best >= 0) link(i, best);
}

// ---- inside / segD / alleyD ----
function inside(poly, x, y) {
  let res = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) res = !res;
  }
  return res;
}
function segD(p, s, t) {
  const dx = t[0] - s[0];
  const dy = t[1] - s[1];
  const len2 = dx * dx + dy * dy;
  const k = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - s[0]) * dx + (p[1] - s[1]) * dy) / len2));
  return Math.hypot(p[0] - (s[0] + k * dx), p[1] - (s[1] + k * dy));
}
function alleyD(p) {
  let best = Infinity;
  for (const line of ALLEYS) for (let i = 1; i < line.length; i++) best = Math.min(best, segD(p, line[i - 1], line[i]));
  return best;
}

// ---- pavaj (pașii C și D) ----
const OPEN_KINDS = ['topup', 'info', 'medical', 'poarta', 'backstage', 'arena', 'berarie'];
const solids = FACILITIES.filter((fa) => !OPEN_KINDS.includes(fa.kind) || fa.name === 'Cort Medical').map((fa) => fa.poly);
const gx0 = Math.min(...OUTLINE.map((p) => p[0]));
const gy0 = Math.min(...OUTLINE.map((p) => p[1]));
const cells = new Map(); // „i,j” → indexul nodului, în ordinea inserării
const paved = new Set();
for (let i = 0; gx0 + i * STEP < 2000; i++) {
  for (let j = 0; gy0 + j * STEP < 1300; j++) {
    const p = [r5(gx0 + i * STEP), r5(gy0 + j * STEP)];
    if (!inside(OUTLINE, p[0], p[1])) continue;
    if (solids.some((poly) => inside(poly, p[0], p[1]))) continue;
    if (alleyD(p) < 0.6 * STEP) continue;
    const n = nodeOf(p, -1);
    paved.add(n);
    cells.set(`${i},${j}`, n);
  }
}
for (const [key, n] of cells) {
  const [i, j] = key.split(',').map(Number);
  for (const [di, dj] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    const m = cells.get(`${i + di},${j + dj}`);
    if (m !== undefined) link(n, m);
  }
  let best = -1;
  let bestD = 1.3 * STEP;
  for (let m = 0; m < nodes.length; m++) {
    if (paved.has(m)) continue;
    const dd = dist(n, m);
    if (dd < bestD) {
      bestD = dd;
      best = m;
    }
  }
  if (best >= 0) link(n, best);
}

// ---- unirea bucăților (pasul E) ----
function components() {
  const parent = nodes.map((_, i) => i);
  const find = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  for (const [i, j] of edges.values()) {
    const ri = find(i);
    const rj = find(j);
    if (ri !== rj) parent[Math.max(ri, rj)] = Math.min(ri, rj);
  }
  const size = new Map();
  const root = nodes.map((_, i) => find(i));
  for (const r of root) size.set(r, (size.get(r) ?? 0) + 1);
  // cea mai mare; la egalitate, rădăcina cu indicele cel mai mic
  const sorted = [...size.entries()].sort((x, y) => y[1] - x[1] || x[0] - y[0]);
  return { root, sorted };
}
for (;;) {
  const { root, sorted } = components();
  const main = sorted[0][0];
  let best = null;
  let bestD = LINK;
  for (let i = 0; i < nodes.length; i++) {
    if (root[i] === main) continue;
    for (let j = 0; j < nodes.length; j++) {
      if (root[j] !== main) continue;
      const dd = dist(i, j);
      if (dd < bestD) {
        bestD = dd;
        best = [i, j];
      }
    }
  }
  if (!best) break;
  link(best[0], best[1]);
}

// ---- WALK (pasul F) ----
const WALK = { nodes, edges: [...edges.values()] };

// ---- scrierea (09 §1.7) ----
const layers = { OUTLINE, FENCES, ALLEYS, PLAZAS, LAWNS, BEACHES, COAST, PIER, WRECK, RUINS, PARKING, CAMPING, ROADS, RAIL, PLATFORM, HOUSES, ENTRANCES };
const types = { OUTLINE: 'Pt[]', ROADS: '{ name: string; pts: Pt[] }[]', ENTRANCES: '{ name: string; at: Pt }[]' };
const out = [
  '// GENERAT de scripts/harta-osm.mjs; nu se editează de mână.',
  '// Date hartă © OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright), extrase pe 8.12.2026.',
  '// FACILITIES: poziții și dimensiuni măsurate pe harta oficială NIBIRU (scripts/data/nibiru-facilitati.json).',
  '// Unități: harta de 2000 × 1050, y în jos, ~0,503 m pe unitate (scripts/data/aliniere.json).',
  "import type { Pt } from './paths';",
  '',
  'export type Facility = { name: string; kind: string; at: Pt; poly: Pt[] };',
  ...Object.entries(layers).map(([name, value]) => `export const ${name}: ${types[name] ?? 'Pt[][]'} = ${JSON.stringify(value)};`),
  `export const FACILITIES: Facility[] = ${JSON.stringify(FACILITIES)};`,
  '// Rețeaua de alei reale, pentru drumuri: noduri și legături.',
  `export const WALK: { nodes: Pt[]; edges: [number, number][] } = ${JSON.stringify(WALK)};`,
];
writeFileSync(here('../shared/mapReal.ts'), out.join('\n') + '\n');

// ---- verificări (09 §1.8); nu schimbă fișierul ----
const box = (list) => {
  const xs = list.map((p) => p[0]);
  const ys = list.map((p) => p[1]);
  return `x ${Math.min(...xs)}–${Math.max(...xs)}, y ${Math.min(...ys)}–${Math.max(...ys)}`;
};
console.log('puncte de mers pe pavaj', paved.size);
console.log('contur', box(OUTLINE), '| coasta', box(COAST.flat()), '| calea ferată', box(RAIL.flat()));
console.log('alei / piațete / peluze / case / drumuri / facilități', [ALLEYS, PLAZAS, LAWNS, HOUSES, ROADS, FACILITIES].map((l) => l.length).join(' / '));
console.log(`rețea: noduri ${WALK.nodes.length}, legături ${WALK.edges.length}`, components().sorted.slice(0, 6).map((s) => s[1]));
