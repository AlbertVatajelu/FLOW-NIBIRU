// Rețeaua de mers la rulare (09 §2): bucata principală a rețelei WALK, cel mai apropiat punct de pe ea,
// drumul pe alei, reperele, punctele de ajutor și distanțele pe rețea pentru modelul pe zile.
import { FACILITIES, WALK } from './mapReal';

export type Pt = [number, number];

// ---- MAIN: cea mai mare bucată legată, în ordinea de descoperire a parcurgerii în lățime ----
// Promenada de pe malul mării nu e legată de incintă, deci rămâne pe dinafară.
const MAIN: number[] = (() => {
  const adj: number[][] = WALK.nodes.map(() => []);
  for (const [a, b] of WALK.edges) {
    adj[a].push(b);
    adj[b].push(a);
  }
  const seen = new Array<boolean>(WALK.nodes.length).fill(false);
  let best: number[] = [];
  for (let s = 0; s < WALK.nodes.length; s++) {
    if (seen[s]) continue;
    const comp = [s];
    seen[s] = true;
    for (let k = 0; k < comp.length; k++) {
      for (const n of adj[comp[k]]) {
        if (!seen[n]) {
          seen[n] = true;
          comp.push(n);
        }
      }
    }
    if (comp.length > best.length) best = comp; // doar una strict mai mare o înlocuiește
  }
  return best;
})();

export const P: Pt[] = MAIN.map((i) => WALK.nodes[i]);
const POS = new Map(MAIN.map((orig, local) => [orig, local]));
export const EDGES: [number, number][] = WALK.edges
  .filter(([a, b]) => POS.has(a) && POS.has(b))
  .map(([a, b]) => [POS.get(a)!, POS.get(b)!]);
const ADJ: number[][] = P.map(() => []);
for (const [a, b] of EDGES) {
  ADJ[a].push(b);
  ADJ[b].push(a);
}
// Fiecare muchie ca pereche de puncte, „pentru desen”.
export const SEGMENTS: [Pt, Pt][] = EDGES.map(([a, b]) => [P[a], P[b]]);

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// Cel mai apropiat punct de pe rețea: proiecția pe cea mai apropiată muchie (la egalitate, prima).
export function snap(p: Pt): { at: Pt; edge: number; d: number } {
  let best = { at: P[0], edge: 0, d: Infinity };
  for (let k = 0; k < EDGES.length; k++) {
    const a = P[EDGES[k][0]];
    const b = P[EDGES[k][1]];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    // o muchie de lungime 0 dă t = NaN și e ignorată (comparația cu NaN e falsă)
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
    const at: Pt = [a[0] + t * dx, a[1] + t * dy];
    const d = dist(p, at);
    if (d < best.d) best = { at, edge: k, d };
  }
  return best;
}

// Drumul pe alei între cele mai apropiate puncte de pe rețea ale lui from și to (fără from și to).
// length e lungimea geometrică, fără multiplicatorul cost. ~470 de noduri: o căutare durează ~0,4 ms.
export function walk(from: Pt, to: Pt, cost: (u: Pt, v: Pt) => number = () => 1): { points: Pt[]; length: number } {
  const a = snap(from);
  const b = snap(to);
  if (a.edge === b.edge) return { points: [a.at, b.at], length: dist(a.at, b.at) };

  const best = new Array<number>(P.length).fill(Infinity);
  const prev = new Array<number>(P.length).fill(-1);
  const heap: [number, number][] = []; // [distanța, nodul]; intrările vechi se sar la scoatere
  const push = (d: number, n: number) => {
    let i = heap.push([d, n]) - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (heap[up][0] <= heap[i][0]) break;
      [heap[up], heap[i]] = [heap[i], heap[up]];
      i = up;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ; ) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  for (const n of EDGES[a.edge]) {
    const d = dist(a.at, P[n]);
    if (d < best[n]) {
      best[n] = d;
      push(d, n);
    }
  }
  while (heap.length) {
    const [d, u] = pop();
    if (d > best[u]) continue;
    for (const v of ADJ[u]) {
      const nd = d + dist(P[u], P[v]) * cost(P[u], P[v]);
      if (nd < best[v]) {
        best[v] = nd;
        prev[v] = u;
        push(nd, v);
      }
    }
  }
  const [x, y] = EDGES[b.edge];
  let end = best[y] + dist(P[y], b.at) < best[x] + dist(P[x], b.at) ? y : x; // la egalitate, primul capăt
  const nodes: Pt[] = [];
  for (; end !== -1; end = prev[end]) nodes.push(P[end]);
  const points: Pt[] = [a.at, ...nodes.reverse(), b.at];
  let length = 0;
  for (let i = 1; i < points.length; i++) length += dist(points[i - 1], points[i]);
  return { points, length };
}

const facility = (name: string) => FACILITIES.find((f) => f.name === name)!;

// Reperele: centrul facilității, lipit pe rețea.
export const NODE = {
  gate_nv: snap(facility('Poarta Acces 1').at).at,
  gate_se: snap(facility('Poarta Acces 2').at).at,
  center: snap(facility('Center Stage').at).at,
  beer: snap(facility('Beer Garden').at).at,
  arena: snap(facility('Nibiru Arena').at).at,
  hype: snap(facility('Hype Play').at).at,
};

// Punctele de ajutor: at e chiar obiectul facilității; labelDir = partea pe care stă eticheta pe harta mică din Info.
export const HELP: { name: string; at: Pt; labelDir: 'right' | 'left' | 'top' }[] = [
  { name: 'Cort medical', at: facility('Cort Medical').at, labelDir: 'right' },
  { name: 'Punct medical', at: facility('Medical').at, labelDir: 'left' },
  { name: 'Help Desk', at: facility('Help Desk').at, labelDir: 'top' },
];

// Cel mai apropiat punct de ajutor, pe alei, cu linia dreaptă de la capătul drumului până la punct.
export function nearestHelp(from: Pt): { name: string; points: Pt[]; length: number } {
  return HELP.map((h) => {
    const w = walk(from, h.at);
    return { name: h.name, points: [...w.points, h.at], length: w.length + dist(w.points[w.points.length - 1], h.at) };
  }).sort((a, b) => a.length - b.length)[0];
}

// Distanțele pe alei între toate perechile de puncte, în unități (pentru modelul pe zile, cu REALISM).
export function networkDistances(points: Pt[]): number[][] {
  const snaps = points.map(snap);
  const ends = [...new Set(snaps.flatMap((s) => EDGES[s.edge]))];
  // Din fiecare capăt, un Dijkstra simplu (fără coadă): mereu nodul nefinalizat cu distanța minimă.
  const from = new Map<number, number[]>();
  for (const s of ends) {
    const d = new Array<number>(P.length).fill(Infinity);
    const done = new Array<boolean>(P.length).fill(false);
    d[s] = 0;
    for (;;) {
      let u = -1;
      for (let i = 0; i < P.length; i++) if (!done[i] && d[i] < Infinity && (u < 0 || d[i] < d[u])) u = i;
      if (u < 0) break;
      done[u] = true;
      for (const v of ADJ[u]) {
        const nd = d[u] + dist(P[u], P[v]);
        if (nd < d[v]) d[v] = nd;
      }
    }
    from.set(s, d);
  }
  return points.map((p, i) =>
    points.map((q, j) => {
      if (i === j) return 0;
      const a = snaps[i];
      const b = snaps[j];
      let best = a.edge === b.edge ? dist(a.at, b.at) : Infinity;
      for (const x of EDGES[a.edge]) {
        for (const y of EDGES[b.edge]) best = Math.min(best, dist(a.at, P[x]) + from.get(x)![y] + dist(P[y], b.at));
      }
      return Math.max(best + a.d + b.d, dist(p, q)); // nu coboară sub linia dreaptă
    }),
  );
}
