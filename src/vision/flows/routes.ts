/**
 * Trasee între zone pe rețeaua reală de alei (WALK, componenta principală, 09-harta §2): Dijkstra din nodul cel mai
 * apropiat de centrul zonei. Traseele sunt ILUSTRATIVE: modelul mută agenții instantaneu între zone și nu exportă
 * drumul real; aleile doar împiedică desenul să treacă prin clădiri.
 */
import type { GeoData, M2 } from '../core/types';

export interface RouteTable { path(o: number, d: number): M2[] }

export function buildRoutes(geo: GeoData): RouteTable {
  const N = geo.walk.nodes, adj: { n: number; w: number }[][] = N.map(() => []);
  for (const [i, j] of geo.walk.edges) { const w = Math.hypot(N[i][0] - N[j][0], N[i][1] - N[j][1]); adj[i].push({ n: j, w }); adj[j].push({ n: i, w }); }
  const nearest = (p: M2) => { let b = 0, bd = Infinity; N.forEach((q, i) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < bd) { bd = d; b = i; } }); return b; };
  const start = geo.zones.map((z) => nearest(z.center));
  const prev: Int32Array[] = start.map((s) => dijkstra(s));
  function dijkstra(s: number): Int32Array {
    const dist = new Float64Array(N.length).fill(Infinity), pr = new Int32Array(N.length).fill(-1), done = new Uint8Array(N.length);
    dist[s] = 0;
    for (;;) {
      let u = -1, best = Infinity;
      for (let i = 0; i < N.length; i++) if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
      if (u < 0) break;
      done[u] = 1;
      for (const { n, w } of adj[u]) if (dist[u] + w < dist[n]) { dist[n] = dist[u] + w; pr[n] = u; }
    }
    return pr;
  }
  const cache = new Map<string, M2[]>();
  return {
    path(o, d) {
      const key = `${o}-${d}`; const c = cache.get(key); if (c) return c;
      const pr = prev[o], seq: M2[] = [];
      for (let v = start[d]; v !== -1; v = pr[v]) { seq.push(N[v]); if (v === start[o]) break; }
      seq.reverse();
      const pts: M2[] = [geo.zones[o].center, ...seq, geo.zones[d].center];
      const out = simplify(pts, 2);
      cache.set(key, out); return out;
    },
  };
}

/** elimină punctele aproape coliniare (doar pentru desen) */
function simplify(pts: M2[], tol: number): M2[] {
  if (pts.length < 3) return pts;
  const out: M2[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = out[out.length - 1], b = pts[i], c = pts[i + 1];
    const area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / (Math.hypot(c[0] - a[0], c[1] - a[1]) || 1);
    if (area > tol) out.push(b);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** deplasează o polilinie lateral (spre dreapta sensului de mers), ca A→B și B→A să nu se suprapună */
export function offsetPolyline(pts: M2[], off: number): M2[] {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], c = pts[Math.min(pts.length - 1, i + 1)];
    const dx = c[0] - a[0], dy = c[1] - a[1], L = Math.hypot(dx, dy) || 1;
    return [p[0] + (dy / L) * off, p[1] - (dx / L) * off] as M2;
  });
}
