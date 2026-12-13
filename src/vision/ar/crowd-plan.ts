/**
 * Mulțimea animată pentru macheta de pe iPhone (AR Quick Look nu rulează simularea, dar redă o animație din fișier).
 *
 * Seara întreagă devine o derulare: oameni-simbol (unul ≈ P persoane) care stau în zone, se plimbă puțin și merg dintr-o
 * zonă în alta DUPĂ FLUXURILE MODELULUI: odPerStep[s][o][d] = câte persoane trec din o în d între pasul s−1 și s
 * (verificat: ocuparea(s) − ocuparea(s−1) = intrările − ieșirile, exact, pentru fiecare zonă). Fluxurile se scalează la
 * simboluri cu rest purtat de la un pas la altul (fluxurile mici se adună până fac un om); la final, numărul de simboluri
 * din fiecare zonă se aduce exact la ținta round(ocupare / P), cu mutări între zonele cele mai apropiate.
 * Fără date de mișcare: doar potrivirea cu ținta (tot mișcări între zone, dar fără proporțiile modelului).
 * Pozițiile sunt ILUSTRATIVE (punctele mulțimii din 3D, nu trasee reale). Funcție pură, deterministă (sămânță).
 */
import type { M2 } from '../core/types';
import { pointInPolygon } from '../map/coordinates';
import { parkMiller } from '../map/geometry';

export interface PlanZone { id: string; quad: M2[] }

export interface CrowdPlanInput {
  zones: PlanZone[];
  outline: M2[];
  /** intrările festivalului (de aici vin și aici pleacă cei din afară) */
  entrances: M2[];
  /** [pas][zonă] persoane, în ordinea `zones` */
  occ: number[][];
  /** [pas][o][d] persoane mutate între pasul s−1 și s; ultimul index = în afara festivalului; zonele în ordinea `odZones` */
  od?: number[][][] | null;
  odZones?: string[] | null;
  /** locuri posibile pe zone (de ex. punctele mulțimii din 3D, care ocolesc clădirile); altfel eșantionare în zonă */
  spots?: M2[][] | null;
  maxTokens?: number;
  seed?: number;
  /** la câți pași se mai plimbă un om în interiorul zonei (doar animație) */
  wanderEvery?: number;
}

export interface TokenTrack {
  /** poziții (est, nord, în m) la momentele t (în pași, fracționar), strict crescătoare */
  pos: { t: number; p: M2 }[];
  /** intervalele [t0, t1] în care omul e în festival (vizibil) */
  on: [number, number][];
}

export interface CrowdPlan {
  personsPerToken: number;
  steps: number;
  tokens: TokenTrack[];
  /** [pas][zonă] simboluri în zonă la sfârșitul pasului */
  counts: number[][];
  /** [pas][zonă] ținta = round(ocupare / persoane-pe-simbol) */
  targets: number[][];
  /** mutări venite din fluxurile modelului, mutări de potrivire, plimbări în zonă */
  movesOD: number;
  movesFix: number;
  wanders: number;
}

/** rotunjire în sus la o valoare „frumoasă” (10, 20, 25, 50 × 10^k) */
export function niceCeil(v: number): number {
  if (!(v > 0)) return 1;
  const e = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * e >= v) return Math.max(1, Math.round(m * e));
  return Math.ceil(v);
}

const dist2 = (a: M2, b: M2) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;

/**
 * Mersul între pași (fracțiuni de pas): plecarea în [s−1+EDGE, s−1+EDGE+JITTER], sosirea în [s−EDGE−JITTER, s−EDGE].
 * Mersul ține deci 76–96 % din pas (înainte: ~30 %, toți ajungeau deodată), iar la fiecare pas întreg toți stau pe loc.
 */
export const MOVE_EDGE = 0.02, MOVE_JITTER = 0.1;

export function planCrowd(inp: CrowdPlanInput): CrowdPlan {
  const S = inp.occ.length, Z = inp.zones.length;
  const rnd = parkMiller(inp.seed ?? 2030);
  const peak = Math.max(1, ...inp.occ.map((r) => r.reduce((a, b) => a + Math.max(0, b || 0), 0)));
  const P = niceCeil(peak / Math.max(1, inp.maxTokens ?? 480));
  const targets = inp.occ.map((r) => inp.zones.map((_, z) => Math.round(Math.max(0, r[z] || 0) / P)));
  const W = Math.max(2, inp.wanderEvery ?? 6);

  // ── geometrie ──
  const cent: M2[] = inp.zones.map((z) => [z.quad.reduce((s, p) => s + p[0], 0) / z.quad.length, z.quad.reduce((s, p) => s + p[1], 0) / z.quad.length]);
  const spots = inp.zones.map((z, i) => {
    const given = inp.spots?.[i]?.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
    if (given && given.length >= 4) return given;
    // eșantionare în patrulater (cu margine), doar în incintă
    const out: M2[] = [], r = parkMiller(7919 + i * 104729), [p0, p1, , p3] = z.quad;
    for (let k = 0; k < 400 && out.length < 120; k++) {
      const a = 0.1 + 0.8 * r(), b = 0.1 + 0.8 * r();
      const c: M2 = [p0[0] + a * (p1[0] - p0[0]) + b * (p3[0] - p0[0]), p0[1] + a * (p1[1] - p0[1]) + b * (p3[1] - p0[1])];
      if (!inp.outline.length || pointInPolygon(c, inp.outline)) out.push(c);
    }
    return out.length ? out : [cent[i]];
  });
  const spot = (z: number): M2 => {
    const s = spots[z][Math.floor(rnd() * spots[z].length)];
    return [s[0] + (rnd() - 0.5) * 2.5, s[1] + (rnd() - 0.5) * 2.5]; // puțină dispersie, ca simbolurile să nu se suprapună
  };
  const gates: M2[] = inp.entrances.length ? inp.entrances : inp.outline.length ? inp.outline : cent;
  const gateFor = (p: M2): M2 => { let best = gates[0], d = Infinity; for (const g of gates) { const k = dist2(g, p); if (k < d) { d = k; best = g; } } return [best[0], best[1]]; };
  const zoneDist = cent.map((a) => cent.map((b) => dist2(a, b)));

  // ── simbolurile ──
  interface Tok { zone: number; p: M2; track: TokenTrack }
  const toks: Tok[] = [];
  const inZone: number[][] = inp.zones.map(() => []);
  const outside: number[] = [];
  const take = (arr: number[], prefer?: (i: number) => boolean): number => {
    if (!arr.length) return -1;
    let k = -1;
    if (prefer) { const start = Math.floor(rnd() * arr.length); for (let j = 0; j < arr.length; j++) { const q = (start + j) % arr.length; if (prefer(arr[q])) { k = q; break; } } }
    if (k < 0) k = Math.floor(rnd() * arr.length);
    const i = arr[k]; arr[k] = arr[arr.length - 1]; arr.pop();
    return i;
  };
  const fresh = () => { toks.push({ zone: -1, p: [0, 0], track: { pos: [], on: [] } }); return toks.length - 1; };

  // pasul 0: oamenii deja în zone
  targets[0].forEach((n, z) => {
    for (let k = 0; k < n; k++) {
      const i = fresh(), t = toks[i];
      t.zone = z; t.p = spot(z); t.track.pos.push({ t: 0, p: t.p }); t.track.on.push([0, S - 1]);
      inZone[z].push(i);
    }
  });
  const counts: number[][] = [inZone.map((a) => a.length)];

  const odIdx = inp.od && inp.odZones ? inp.odZones.map((id) => inp.zones.findIndex((z) => z.id === id)) : null;
  const OUT = odIdx ? odIdx.length : 0;
  const carry = new Float64Array((OUT + 1) * (OUT + 1));
  let movesOD = 0, movesFix = 0, wanders = 0;

  for (let s = 1; s < S; s++) {
    /** mutările pasului: simbol → { de unde (zona la începutul pasului, −1 = afară), unde } */
    const moves = new Map<number, { from: number; to: number }>();
    const moveTo = (i: number, to: number) => {
      const t = toks[i];
      const m = moves.get(i);
      if (m) { if (m.from === to) moves.delete(i); else m.to = to; } else moves.set(i, { from: t.zone, to });
      t.zone = to;
      (to >= 0 ? inZone[to] : outside).push(i);
    };
    const notMoved = (i: number) => !moves.has(i);

    // 1) fluxurile modelului
    const od = odIdx ? inp.od![s] : null;
    if (od && odIdx) {
      for (let o = 0; o <= OUT; o++) for (let d = 0; d <= OUT; d++) {
        if (o === d) continue;
        const zo = o === OUT ? -1 : odIdx[o], zd = d === OUT ? -1 : odIdx[d];
        if ((o !== OUT && zo < 0) || (d !== OUT && zd < 0)) continue;
        const c = (od[o]?.[d] ?? 0) / P + carry[o * (OUT + 1) + d];
        let n = Math.floor(c);
        carry[o * (OUT + 1) + d] = c - n;
        while (n-- > 0) {
          const i = zo < 0 ? (outside.length ? take(outside, notMoved) : fresh()) : take(inZone[zo], notMoved);
          if (i < 0) break;
          moveTo(i, zd); movesOD++;
        }
      }
    }

    // 2) potrivirea exactă cu ținta: surplus → cea mai apropiată zonă cu lipsă; restul intră / pleacă pe la porți
    const tgt = targets[s];
    const surplus = (z: number) => inZone[z].length - tgt[z];
    for (let z = 0; z < Z; z++) {
      while (inZone[z].length < tgt[z]) {
        let src = -1, best = Infinity;
        for (let y = 0; y < Z; y++) if (y !== z && surplus(y) > 0 && zoneDist[z][y] < best) { best = zoneDist[z][y]; src = y; }
        const i = src >= 0 ? take(inZone[src], notMoved) : (outside.length ? take(outside, notMoved) : fresh());
        moveTo(i, z); movesFix++;
      }
    }
    for (let z = 0; z < Z; z++) while (surplus(z) > 0) { moveTo(take(inZone[z], notMoved), -1); movesFix++; }
    counts.push(inZone.map((a) => a.length));

    // 3) urmele: mersul ocupă aproape tot pasul (pleacă imediat după pasul s−1, ajunge chiar înainte de pasul s), ca
    //    simbolurile să meargă încet și să fie la locul lor la fiecare pas; plecările și sosirile sunt ușor decalate
    for (const [i, m] of moves) {
      const t = toks[i], tr = t.track;
      const depart = s - 1 + MOVE_EDGE + MOVE_JITTER * rnd();
      const arrive = s - MOVE_EDGE - MOVE_JITTER * rnd();
      if (m.from < 0 && m.to >= 0) { // intră
        const to = spot(m.to), g = gateFor(to);
        tr.pos.push({ t: depart, p: g }, { t: arrive, p: to });
        tr.on.push([depart, S - 1]);
        t.p = to;
      } else if (m.from >= 0 && m.to < 0) { // pleacă
        const g = gateFor(t.p);
        tr.pos.push({ t: depart, p: t.p }, { t: arrive, p: g });
        const last = tr.on[tr.on.length - 1]; if (last) last[1] = arrive;
        t.p = g;
      } else if (m.from >= 0 && m.to >= 0) { // din zonă în zonă
        const to = spot(m.to);
        tr.pos.push({ t: depart, p: t.p }, { t: arrive, p: to });
        t.p = to;
      }
    }
    // 4) plimbări scurte în zonă (cine n-a plecat), din W în W pași, decalat pe simbol; tot pe aproape tot pasul
    for (let z = 0; z < Z; z++) for (const i of inZone[z]) {
      if (moves.has(i) || (i + s) % W !== 0) continue;
      const t = toks[i], to = spot(z), d0 = s - 1 + MOVE_EDGE + MOVE_JITTER * rnd();
      t.track.pos.push({ t: d0, p: t.p }, { t: s - MOVE_EDGE - MOVE_JITTER * rnd(), p: to });
      t.p = to; wanders++;
    }
  }

  // capătul: ultima poziție ținută până la final; momentele strict crescătoare
  for (const t of toks) {
    const tr = t.track;
    if (!tr.pos.length) tr.pos.push({ t: 0, p: t.p });
    if (tr.pos[tr.pos.length - 1].t < S - 1) tr.pos.push({ t: S - 1, p: t.p });
    for (let k = 1; k < tr.pos.length; k++) if (tr.pos[k].t <= tr.pos[k - 1].t) tr.pos[k].t = tr.pos[k - 1].t + 1e-3;
    tr.on = tr.on.filter(([a, b]) => b > a);
  }
  return { personsPerToken: P, steps: S, tokens: toks.map((t) => t.track), counts, targets, movesOD, movesFix, wanders };
}

/** poziția unui simbol la momentul t (în pași), prin interpolare liniară ca în fișierul USD */
export function tokenAt(tr: TokenTrack, t: number): M2 {
  const k = tr.pos;
  if (t <= k[0].t) return k[0].p;
  for (let i = 1; i < k.length; i++) if (t <= k[i].t) {
    const a = k[i - 1], b = k[i], u = (t - a.t) / (b.t - a.t || 1);
    return [a.p[0] + (b.p[0] - a.p[0]) * u, a.p[1] + (b.p[1] - a.p[1]) * u];
  }
  return k[k.length - 1].p;
}

export const tokenVisible = (tr: TokenTrack, t: number) => tr.on.some(([a, b]) => t >= a && t <= b);
