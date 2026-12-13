// Simularea pe zile: o zi întreagă, pas cu pas, pentru N oameni, cu zarul fără stare (06 §1) — modelul pe agenți
// (08b), FLOW în simulare (08c), senzorii, estimatorul și măsurarea prognozei (08d), comparația, intervalele și
// rularea completă (08e).
import { rnd } from '../shared/rnd';
import { dealGate, nextStatus, planRedirect, statusOf } from '../shared/rules';
import type { RedirectPlan, Status } from '../shared/types';
import { networkDistances, type Pt } from '../shared/paths';
import { createEstimator, sourceBits } from '../shared/estimator';
import { ALERT_HORIZON, HORIZONS, linear, nextHourBand, scheduleForecast } from '../shared/forecast';
import { observe } from '../shared/sensors';
import { R205_PLANNER, initPlanner, observeResponses, plannerRate } from '../shared/planner';
import {
  AREAS,
  AREA_M2,
  SCENARIOS,
  CATS,
  CAT_LABEL,
  COMMERCE,
  DAYS,
  DAY,
  ENTRY,
  EXIT,
  METERS_PER_UNIT,
  PERSONAS,
  QUEUE_TOLERANCE_MIN,
  REALISM,
  WAIT,
  STEPS,
  STYLES,
  STYLE_LIST,
  STYLE_MEAN,
  TOILETS,
  USABLE_SHARE,
  VENUES,
  clockOf,
  eventPull,
  venueWeight,
  walkSpeed,
  type Cat,
  type Scenario,
} from '../shared/world';

// ---- Spațiile de chei ale zarurilor (08b §0) ----
export const STATIC = 1_000_000; // trăsăturile fixe, + j (0…46)
export const PUSH = 2_000_000; // notificările alertelor
export const EXIT_K = 3_000_000; // ieșirea și „mai stai”, + 0…3
export const SAME_K = 4_000_000; // sugestiile din aceeași categorie
export const QUEUE_K = 5_000_000; // toleranța la coadă, + numărul deciziilor după creștere

// ---- Constantele interne (08b §1) ----
export const DEAL_BONUS = 1.1; // se adaugă la scor pentru un stand cu ofertă (oricare tip)
// Penalizarea zonei pentru cei cu FLOW; „Aglomerat” se aplică doar cu penalizeBusy.
export const CROWD_PEN: Record<Status, number> = { liber: 0, aglomerat: 0.5, foarte: 3.5 };
export const FREE_UP_TO = 0.6; // FLOW trimite oameni spre o zonă doar până la 60% din capacitate
export const SAME_TRIES = 12; // încercări pentru o sugestie din aceeași categorie
export const TICKET_BIAS: Record<string, number> = { concert: 1.7, party: 1.3 }; // ceilalți × 0,6
const TICKET_BIAS_OTHER = 0.6;
export const CRITIC_PER_M2 = 4; // pragul critic (Helbing și Mukerji, Love Parade 2010)
export const AFTER = 48; // cât se urmărește coada la ieșire după închidere (pași)
export const FULL_AT = 1.1; // zona e „plină” la 110% din capacitate: drum făcut degeaba (08b §1; numele e al meu)
// 09 (EXP-214 F): orizontul (6 pași = 30 min) și pragul (60%) pentru zonele-țintă; presupuneri (nivel D), necalibrate.
export const TARGET_FC_STEPS = 6;
export const TARGET_FC_PCT = 60;

const V = VENUES.length;
const A = AREAS.length;
const GATES = [AREAS.findIndex((a) => a.id === 'gate_nv'), AREAS.findIndex((a) => a.id === 'gate_se')];
// Ritmul pe zonă = suma ritmurilor standurilor zonei (pentru senzorii caselor; 05 §6 „txCap”).
export const TX_CAP = AREAS.map((_, a) => VENUES.reduce((t, v) => (v.area === a ? t + COMMERCE[v.cat].rate : t), 0));
export const GATE_AT: Pt[] = GATES.map((g) => [AREAS[g].x + AREAS[g].w / 2, AREAS[g].y + AREAS[g].h / 2]);
// Distanța între zone = între centrele dreptunghiurilor (unități hartă).
export const AREA_DIST = AREAS.map((a) => AREAS.map((b) => Math.hypot(a.x + a.w / 2 - (b.x + b.w / 2), a.y + a.h / 2 - (b.y + b.h / 2))));
// 08 (F213A): aceeași distanță, pe alei (centrul zonei proiectat pe rețea, apoi Dijkstra; cel puțin linia dreaptă).
export const AREA_NET = networkDistances(AREAS.map((a): Pt => [a.x + a.w / 2, a.y + a.h / 2]));
// Regula ofertei (06 §5), evaluată o dată pe stare: cine vede oferte (după zona omului) și unde pot exista (după zona standului).
const STATUSES: Status[] = ['liber', 'aglomerat', 'foarte'];
export const SEES_DEALS = Object.fromEntries(STATUSES.map((st) => [st, dealGate('active', 'liber', st, false).ok])) as Record<Status, boolean>;
export const STAND_OK = Object.fromEntries(STATUSES.map((st) => [st, dealGate('active', st, 'liber', false).ok])) as Record<Status, boolean>;

// Rețeaua de puncte (REALISM): cele 146 de standuri, apoi poarta 0 (146) și poarta 1 (147); distanțele pe alei.
export const NET: number[][] = REALISM ? networkDistances([...VENUES.map((v): Pt => [v.x, v.y]), ...GATE_AT]) : [];

// Distribuția cumulată a stilurilor pe personalitate: 1 pentru fiecare stil, 2 pentru „fan” la „concert”.
export const STYLE_CDF = PERSONAS.map((p) => {
  const w = STYLE_LIST.map((s) => (s.id === 'fan' && p.id === 'concert' ? 2 : 1));
  const total = w.reduce((t, x) => t + x, 0);
  let acc = 0;
  return w.map((x) => (acc += x) / total);
});

// ---- Setările (05 §3) ----
export interface SimConfig {
  people: number;
  adoption: number;
  discount: number;
  dealUplift: number;
  hysteresis: number;
  operatorDelayMin: number;
  seed: number;
  runs: number;
  mix: number[];
  estimator: 'adevar' | 'senzori';
  sensorNoise: number;
  followRate: number;
  redirectTarget: number;
  exitShare: number;
  exitLaneM: number;
  stayAccept: number;
  offers: 'reducere' | 'jackpot';
  jackpotUplift: number;
  prizeCost: number;
  prizesPerDay: number;
  penalizeBusy: boolean;
  sameCategory: boolean;
  // Logica din laborator (pachetul FLOW-logica v1), toate OPRITE implicit: oprite, ziua e cea de azi.
  sameCategoryBonus: number | null; // 01 (F210C): alternativele 4–5 din orice categorie, +β la scor pentru aceeași; null = kitul
  venueWaitFilter: number | null; // 07 (F210A): θ; alternativa 4–5 ascunsă dacă așteptarea > θ × toleranța; null = oprit
  redirectFixes: boolean; // 08 (F213A/B/C): planul alertei pe alei, cu cei disponibili, cu rata estimată
  targetAvoidForecast: boolean; // 09 (EXP-214 F): nicio zonă-țintă cu prognoza liniară ≥ 60% la +30 min
}

// Configurația din kit (logica din laborator oprită): doar referința vectorilor, în teste.
export const KIT_CONFIG: SimConfig = {
  people: 100000,
  adoption: 0.4,
  discount: 0.15,
  dealUplift: 1.25,
  hysteresis: 0,
  operatorDelayMin: 5,
  seed: 2027,
  runs: 5,
  mix: PERSONAS.map((p) => p.share),
  estimator: 'senzori',
  sensorNoise: 1,
  followRate: 0.25,
  redirectTarget: 85,
  exitShare: 0.6,
  exitLaneM: 4,
  stayAccept: 0.3,
  offers: 'reducere',
  jackpotUplift: 1.15,
  prizeCost: 5,
  prizesPerDay: 20000,
  penalizeBusy: false,
  sameCategory: true,
  sameCategoryBonus: null,
  venueWaitFilter: null,
  redirectFixes: false,
  targetAvoidForecast: false,
};

// Configurația aplicației, aceeași peste tot (HUD, demo-ul live): FINAL+F, logica v3 pornită.
export const DEFAULT_CONFIG: SimConfig = {
  ...KIT_CONFIG,
  sameCategoryBonus: 2,
  venueWaitFilter: 0.5,
  redirectFixes: true,
  targetAvoidForecast: true,
};

export interface DayMode {
  flow: boolean;
  deals: boolean;
  jackpot: boolean;
}

// ---- Rezultatul zilei (05 §4; 08e §2) ----
export interface Kpi {
  peakPresent: number;
  revenue: number;
  gross: number;
  transactions: number;
  lostSales: number;
  lostValue: number;
  wastedTrips: number;
  crowdedPersonMin: number;
  crossings: number;
  avgWalkM: number;
  dealsRedeemed: number;
  discountCost: number;
  prizes: number;
  prizeCost: number;
  alerts: number;
}

export interface ExitResult {
  capPerMin: number;
  queue: number[][];
  peakQueue: number;
  peakWaitMin: number;
  queuePersonMin: number;
  clearedAt: string;
  wave?: { at: string; leavers: number; salesAfter: number };
  stay: { offered: number; accepted: number; revenue: number };
}

export interface RealismResult {
  entry: {
    lanesPerGate: number;
    perStep: number;
    entered: number;
    neverIn: number;
    avgWaitMin: number;
    maxWaitMin: number;
    peakQueue: number;
    queue: number[][];
    fullMin: number;
  };
  venues: { joined: number; balked: number; avgWaitMin: number; queuePersonMin: number };
  toilets: { units: number; trips: number; avgWaitMin: number; maxWaitMin: number; peakQueue: number };
  density: { id: string; usableM2: number; peakPerM2: number; minCritic: number }[];
}

export interface DayResult {
  scenario: { id: string; title: string; date: string; about: string };
  flow: boolean;
  deals: boolean;
  jackpot: boolean;
  people: number;
  areaSeries: number[][];
  od?: number[][]; // [pas][origine × 15 + destinație], 14 = în afara festivalului (FLOW Vision); lipsește din /api/sim/run
  dealsAt: number[][];
  revenueSeries: number[];
  lostSeries: number[];
  kpi: Kpi;
  areas: { id: string; name: string; cap: number; peak: number; peakAt: string; minAglomerat: number; minFoarte: number }[];
  byCat: { cat: Cat; label: string; visits: number; revenue: number; transactions: number; lost: number }[];
  venues: { id: number; visits: number; revenue: number; transactions: number; lost: number }[];
  byPersona: { id: string; name: string; people: number; revenue: number; avgSpend: number }[];
  events: { name: string; venue: string; time: string; peak: number }[];
  alerts: DayAlert[];
  dosing?: Dosing;
  prizeSeries?: number[];
  waits?: { venues: number[]; series: number[][] };
  est?: { series: number[][][]; precision: Precision };
  exit: ExitResult;
  realism?: RealismResult;
  byStyle?: { id: string; name: string; people: number; avgSpend: number; balked: number; avgWaitMin: number }[];
  forecast?: ForecastScore;
  altHiddenByQueue?: number; // 07, doar cu filtrul pornit
}

// O alertă aprobată (05 §4; 08c §2.4). Planul are zonele împărțirii ca indici.
export interface DayAlert {
  step: number;
  until: number;
  at: string;
  area: string;
  areaIndex: number;
  plan: RedirectPlan<number>;
  notified: number;
  followers: number;
  reached: boolean | null;
  etaMin: number | null;
  reachable?: number; // 08: câți puteau primi alerta (doar cu corecturile)
  planRate?: number; // 08: rata de acceptare estimată folosită în plan (doar cu corecturile)
  avoided?: { areaIndex: number; fc30: number }[]; // 09: zonele-țintă excluse de prognoză (doar cu regula pornită)
}

export interface Dosing {
  needed: number;
  reached: number;
  capped: number;
  notified: number;
  followers: number;
  moved: number;
  pushRevenue: number;
}

export interface Precision {
  mape: number;
  coverage: number;
  falseAlerts: number;
  missedAlerts: number;
  truthAlerts: number;
}

export const ALERT_MATCH = 2; // o alertă pe estimare se potrivește cu una pe adevăr la ±2 pași (10 min)

// ---- Mașina de alerte (08c §1) ----
// Pe zonă: până când e publică recomandarea, când va fi aprobată alerta în așteptare (−1 = niciuna),
// de când are voie o alertă nouă. Întoarce „aprobată acum”. Cu decide (demo-ul live, operator uman), alerta în așteptare
// nu se aprobă după întârziere, ci după verdictul lui: 0 încă nu, 1 aprobată, 2 respinsă (aceeași pauză, fără plan).
export function alertMachine(zones: number, delay: number) {
  const until = new Int16Array(zones).fill(-1);
  const approveAt = new Int16Array(zones).fill(-1);
  const pause = new Int16Array(zones).fill(-1);
  const step = (z: number, s: number, warn: boolean, decide?: (z: number) => 0 | 1 | 2): boolean => {
    if (approveAt[z] < 0 && until[z] < s && s >= pause[z] && warn) approveAt[z] = s + delay;
    if (approveAt[z] < 0) return false;
    const verdict = decide ? decide(z) : s >= approveAt[z] ? 1 : 0;
    if (verdict === 0) return false;
    approveAt[z] = -1;
    pause[z] = s + 9;
    if (verdict === 2) return false;
    until[z] = s + 6;
    return true;
  };
  // Pasul la care a apărut alerta în așteptare a zonei, −1 dacă nu e niciuna.
  return Object.assign(step, { pendingSince: (z: number) => (approveAt[z] < 0 ? -1 : approveAt[z] - delay) });
}

// ---- Măsurarea prognozei și a regulilor de alertă, în ziua fără FLOW (08d §4) ----

const CROSS_PCT = 0.85;

// Trecerile peste 85% pe adevăr: zona ajunge la ≥ 85% din capacitate după cel puțin 6 pași sub prag.
export function crossingsOf(truth: number[][]): { zone: number; step: number }[] {
  const out: { zone: number; step: number }[] = [];
  for (let z = 0; z < A; z++) {
    const thr = CROSS_PCT * AREAS[z].cap;
    for (let t = 6; t < truth.length; t++) {
      if (truth[t][z] < thr) continue;
      let below = true;
      for (let k = 1; k <= 6; k++) if (truth[t - k][z] >= thr) below = false;
      if (below) out.push({ zone: z, step: t });
    }
  }
  return out;
}

export interface ForecastScore {
  crossings: number;
  rules: { lead: number; missed: number; falseAlerts: number; alerts: number }[];
  mape: { linear: number[]; program: number[] };
  band: { linear: BandScore; program: BandScore };
}
interface BandScore {
  right: number;
  early: number;
  etaOff: number;
}

// Cele patru reguli de avertizare; acum, p1, p2 = ce vede FLOW acum, cu un pas și cu doi pași înainte.
type Warn = (now: number, p1: number, p2: number, thr: number, cap: number, prog: (h: number) => number) => boolean;
export const FORECAST_RULES: { id: string; label: string; warn: Warn }[] = [
  {
    id: 'regula10',
    label: 'Regula veche: peste 70% și prognoza la 10 min',
    warn: (now, p1, _p2, thr, cap) => now >= 0.7 * cap && now + 2 * (now - p1) >= thr,
  },
  {
    id: 'liniar20',
    label: 'Liniar la 20 min (prima variantă)',
    warn: (now, _p1, p2, thr) => Math.max(now, linear(now, p2, 4)) >= thr,
  },
  {
    id: 'liniar15',
    label: 'Liniar la 15 min (folosită)',
    warn: (now, _p1, p2, thr) => Math.max(now, linear(now, p2, ALERT_HORIZON)) >= thr,
  },
  {
    id: 'program15',
    label: 'Pe program la 15 min',
    warn: (now, _p1, _p2, thr, _cap, prog) => now >= thr || prog(1) >= thr || prog(2) >= thr || prog(3) >= thr,
  },
];

export function scoreForecasts(
  truth: number[][],
  seen: number[][],
  totals: number[],
  events: Scenario['events'],
  cfg: SimConfig,
): ForecastScore {
  const T = truth.length;
  const delay = Math.ceil(cfg.operatorDelayMin / 5);
  const fc = scheduleForecast(events, cfg.mix);
  const machines = FORECAST_RULES.map(() => alertMachine(A, delay));
  const alerts = FORECAST_RULES.map(() => Array.from({ length: A }, () => [] as number[])); // pașii înregistrați
  // ETA-ul pe program e cel al benzii „Următoarea oră” (aceeași funcție ca în HUD); 0 = zona nu e în bandă.
  const programEta = nextHourBand(seen, totals, events, cfg.mix).map((zones) => {
    const e = new Array<number>(A).fill(0);
    for (const z of zones) e[z.zone] = z.h;
    return e;
  });
  const eta = { linear: [] as number[][], program: programEta };
  const err = { linear: HORIZONS.map(() => [] as number[]), program: HORIZONS.map(() => [] as number[]) };
  const truthAt = (t: number, z: number) => (t < T ? truth[t][z] : 0);

  for (let t = 0; t < T; t++) {
    fc.learn(t, totals[t], seen[t]);
    const s = t + 1; // FLOW decide la începutul pasului următor
    const etaL: number[] = [];
    for (let z = 0; z < A; z++) {
      const cap = AREAS[z].cap;
      const thr = CROSS_PCT * cap;
      const now = seen[t][z];
      const p1 = t >= 1 ? seen[t - 1][z] : 0;
      const p2 = t >= 2 ? seen[t - 2][z] : 0;
      const lin = (h: number) => linear(now, p2, h);
      const prog = (h: number) => fc.at(t, z, now, p2, totals[t], h);
      let etaLin = 0;
      if (now < thr) for (let h = 1; h <= 12 && !etaLin; h++) if (lin(h) >= thr) etaLin = h;
      etaL.push(etaLin);
      if (s < T) {
        FORECAST_RULES.forEach((r, k) => {
          if (machines[k](z, s, r.warn(now, p1, p2, thr, cap, prog))) alerts[k][z].push(s - delay);
        });
      }
      if (t >= 2) {
        HORIZONS.forEach((h, k) => {
          const tv = truthAt(t + h, z);
          if (tv < 0.1 * cap) return;
          err.linear[k].push(Math.abs(lin(h) - tv) / tv);
          err.program[k].push(Math.abs(prog(h) - tv) / tv);
        });
      }
    }
    eta.linear.push(etaL);
  }

  const crossings = crossingsOf(truth);
  const reaches = (z: number, from: number, to: number) => {
    for (let u = Math.max(0, from); u <= to; u++) if (truthAt(u, z) >= CROSS_PCT * AREAS[z].cap) return true;
    return false;
  };
  const rules = FORECAST_RULES.map((_, k) => {
    const leads: number[] = [];
    let missed = 0;
    for (const c of crossings) {
      const seenAt = alerts[k][c.zone].filter((r) => r >= c.step - 5 && r <= c.step);
      if (!seenAt.length) missed++;
      else leads.push((c.step - Math.max(...seenAt) + 1) * 5);
    }
    let falseAlerts = 0;
    let count = 0;
    alerts[k].forEach((rs, z) => {
      count += rs.length;
      for (const r of rs) if (!reaches(z, r - 1, r + 5)) falseAlerts++;
    });
    return { lead: leads.length ? round1(leads.reduce((t, x) => t + x, 0) / leads.length) : 0, missed, falseAlerts, alerts: count };
  });

  const band = (e: number[][]): BandScore => {
    let early = 0;
    for (const c of crossings) {
      for (let u = Math.max(0, c.step - 12); u < c.step - 5; u++) {
        if (e[u][c.zone] > 0) {
          early++;
          break;
        }
      }
    }
    let shown = 0;
    let passed = 0;
    const off: number[] = [];
    for (let t = 2; t + 12 < T; t++) {
      for (let z = 0; z < A; z++) {
        if (!(e[t][z] > 0)) continue;
        shown++;
        for (let j = 1; j <= 12; j++) {
          if (truth[t + j][z] >= CROSS_PCT * AREAS[z].cap) {
            passed++;
            off.push(Math.abs(j - e[t][z]) * 5);
            break;
          }
        }
      }
    }
    off.sort((a, b) => a - b);
    return {
      right: shown ? round1((passed / shown) * 100) : 0,
      early: crossings.length ? round1((early / crossings.length) * 100) : 0,
      etaOff: off.length ? off[Math.floor(off.length / 2)] : 0,
    };
  };
  const mape = (xs: number[][]) => xs.map((e) => (e.length ? round1((e.reduce((t, x) => t + x, 0) / e.length) * 100) : 0));

  return {
    crossings: crossings.length,
    rules,
    mape: { linear: mape(err.linear), program: mape(err.program) },
    band: { linear: band(eta.linear), program: band(eta.program) },
  };
}

const round1 = (x: number) => Math.round(x * 10) / 10;
const two = (n: number) => String(n).padStart(2, '0');
const hm = (min: number) => `${two(Math.floor(min / 60) % 24)}:${two(min % 60)}`;
const SCENE: Cat = 'scena';

// O zi întreagă dintr-o dată (HUD-ul, testele): motorul pe pași, rulat până la capăt.
export function runDay(scenario: Scenario, mode: DayMode, cfg: SimConfig = DEFAULT_CONFIG): DayResult {
  const day = createDay(scenario, mode, cfg);
  while (day.next());
  return day.result();
}

// Demo-ul live: de la pasul handover alertele așteaptă operatorul (approve / reject), nu întârzierea fixă.
export interface LiveControl {
  handover: number;
}

// Ce vede demo-ul live după ultimul pas făcut.
export interface DayView {
  done: number; // pașii făcuți; ultimul e done − 1
  zones: { people: number; seen: number; cap: number; status: Status; fc15: number; peak: number }[];
  pending: { areaIndex: number; since: number }[];
  alerts: DayAlert[];
  deals: { venue: number; codes: number }[];
  agents: { agent: number; area: number; venue: number; point: number }[];
  offers: boolean;
  emergency: boolean;
}

// Motorul pe pași (08b–08e): next() face un pas, result() încheie ziua (o singură dată, după ultimul pas).
// Fără live, acțiunile de mai jos nu se folosesc și ziua e exact cea de dinainte (vectorii o verifică).
export function createDay(scenario: Scenario, mode: DayMode, cfg: SimConfig = DEFAULT_CONFIG, live?: LiveControl) {
  const N = cfg.people;
  const flow = mode.flow;
  const deals = flow && mode.deals;
  const jackpot = deals && mode.jackpot;
  const seed = cfg.seed;
  const z = (i: number, k: number) => rnd(seed, i, k);
  const events = scenario.events;

  // ---- Tabelele derivate ----
  const cap = AREAS.map((a) => a.cap);
  const capSum = cap.reduce((t, c) => t + c, 0);
  const USABLE = AREAS.map((a) => AREA_M2[a.id] * USABLE_SHARE); // nerotunjiți (08b §1b)
  const vArea = VENUES.map((v) => v.area);
  const vCat = VENUES.map((v) => v.cat);
  const rate = VENUES.map((v) => COMMERCE[v.cat].rate);
  const venueOf = (name: string) => VENUES.findIndex((v) => v.name === name);
  const evVenue = events.map((e) => venueOf(e.venue));
  const venueEvents = VENUES.map((_, v) => events.filter((_, k) => evVenue[k] === v));

  // Locurile cu bilet, în ordinea evenimentelor; bitul b = al b-lea loc distinct.
  const ticketBit = new Int8Array(V).fill(-1);
  const ticketShare: number[] = [];
  events.forEach((e, k) => {
    if (e.ticketShare == null || ticketBit[evVenue[k]] >= 0) return;
    ticketBit[evVenue[k]] = ticketShare.length;
    ticketShare.push(e.ticketShare);
  });

  // Valul de ieșire (doar headliner): la sfârșitul evenimentului numit, de la locul lui.
  const waveEvent = scenario.exitWave ? events.find((e) => e.name === scenario.exitWave!.event)! : null;
  const waveStep = waveEvent ? Math.ceil((waveEvent.end - DAY.start) / DAY.step) : -1;
  const waveVenue = waveEvent ? venueOf(waveEvent.venue) : -1;

  // ---- Oamenii: trăsăturile fixe (08b §2) ----
  const persona = new Uint8Array(N);
  const state = new Uint8Array(N); // 0 n-a venit, 1 în stațiune, 2 a plecat, 3 la coada de intrare
  const adopter = new Uint8Array(N);
  const tickets = new Uint8Array(N);
  const gate = new Uint8Array(N);
  const drinks = new Uint8Array(N);
  const style = new Uint8Array(N);
  const arrive = new Int16Array(N);
  const leave = new Int16Array(N);
  const freeFrom = new Int16Array(N);
  const venue = new Int16Array(N).fill(-1);
  const area = new Int16Array(N);
  const point = new Int16Array(N);
  const lastToilet = new Int16Array(N);
  const decisions = new Uint16Array(N);
  const budget = new Float32Array(N);
  const px = new Float32Array(N);
  const py = new Float32Array(N);
  const wWalk = new Float32Array(N);
  const wCrowd = new Float32Array(N);
  const wPrice = new Float32Array(N);
  const wNovel = new Float32Array(N);
  const noise = new Float32Array(N);
  const patience = new Float32Array(N);
  const speed = new Float32Array(N);
  const seen = new Uint8Array(N * V);

  const mixSum = cfg.mix.reduce((t, w) => t + w, 0);
  const lastArrival = DAY.start + 10 * 60; // 02:00
  const arrivalsAt: number[][] = Array.from({ length: STEPS }, () => []);
  const shift = scenario.crowd?.arriveShift ?? 0;
  const stayF = scenario.crowd?.stayFactor ?? 1;
  for (let i = 0; i < N; i++) {
    let r = z(i, STATIC) * mixSum;
    let p = 0;
    while (p < PERSONAS.length - 1 && r >= cfg.mix[p]) {
      r -= cfg.mix[p];
      p++;
    }
    persona[i] = p;
    const P = PERSONAS[p];
    const bell = z(i, STATIC + 1) + z(i, STATIC + 2) + z(i, STATIC + 3) - 1.5;
    const am = Math.min(Math.max(P.arrive + shift + bell * 110, DAY.start), lastArrival);
    arrive[i] = Math.floor((am - DAY.start) / DAY.step);
    leave[i] = Math.min(STEPS, Math.ceil((am + P.stay * stayF * (0.6 + 0.8 * z(i, STATIC + 4)) - DAY.start) / DAY.step));
    budget[i] = P.budget * (0.6 + 0.8 * z(i, STATIC + 5));
    if (STYLES) {
      const rs = z(i, STATIC + 40);
      const cdf = STYLE_CDF[p];
      let k = 0;
      while (k < STYLE_LIST.length - 1 && !(rs < cdf[k])) k++;
      style[i] = k;
      const S = STYLE_LIST[k];
      const f = (j: number) => 0.6 + 0.9 * z(i, STATIC + 41 + j);
      wWalk[i] = (S.w.time * f(0) + S.w.walk * f(1)) / STYLE_MEAN.timeWalk;
      wCrowd[i] = S.w.crowd * f(2);
      wPrice[i] = S.w.price * f(3) - STYLE_MEAN.price;
      wNovel[i] = S.w.novel * f(4);
      noise[i] = S.noise;
      patience[i] = S.patience;
      speed[i] = (0.8 + 0.45 * z(i, STATIC + 46)) * S.speed;
      budget[i] *= S.budget;
    } else {
      wWalk[i] = 1;
      noise[i] = 1;
      patience[i] = 1;
      speed[i] = 1;
    }
    adopter[i] = z(i, STATIC + 6) < cfg.adoption ? 1 : 0;
    const bias = TICKET_BIAS[P.id] ?? TICKET_BIAS_OTHER;
    for (let b = 0; b < ticketShare.length; b++) if (z(i, STATIC + 8 + b) < ticketShare[b] * bias) tickets[i] |= 1 << b;
    const g = z(i, STATIC + 7) < 0.5 ? 0 : 1;
    gate[i] = g;
    area[i] = GATES[g];
    point[i] = V + g;
    px[i] = GATE_AT[g][0];
    py[i] = GATE_AT[g][1];
    lastToilet[i] = arrive[i];
    arrivalsAt[arrive[i]].push(i);
  }

  // ---- Numărătorile ----
  const count = new Int32Array(A); // oamenii pe zone (adevărul)
  const occ = new Int32Array(V); // ocuparea standurilor
  const served = new Int32Array(V);
  const servedPrev = new Int32Array(V);
  const vq = new Float64Array(V); // coada rămasă la standuri (REALISM)
  const visits = new Int32Array(V);
  const txV = new Int32Array(V);
  const lostV = new Int32Array(V);
  const revV = new Float64Array(V);
  const revP = new Float64Array(PERSONAS.length);
  const revS = new Float64Array(STYLE_LIST.length);
  const lostS = new Int32Array(STYLE_LIST.length);
  const waitS = new Float64Array(STYLE_LIST.length);
  const joinS = new Int32Array(STYLE_LIST.length);
  let revenue = 0;
  let gross = 0;
  let transactions = 0;
  let lostSales = 0;
  let lostValue = 0;
  let wasted = 0;
  let meters = 0;

  const peak = new Int32Array(A);
  const peakStep = new Int16Array(A);
  const minAgl = new Int32Array(A);
  const minFoarte = new Int32Array(A);
  let crowdedPersonMin = 0;
  let peakPresent = 0;
  const evPeak = new Int32Array(events.length);
  const areaSeries: number[][] = [];
  // Fluxurile pe pas pentru FLOW Vision: odNow[o × (A+1) + d], indexul A = în afara festivalului. Se golește odată
  // cu areaSeries, deci areaSeries[s] − areaSeries[s−1] = intrările − ieșirile din od[s], exact. Nu atinge zarul.
  const odNow = new Int32Array((A + 1) * (A + 1));
  const od: number[][] = [];
  const revenueSeries: number[] = [];
  const lostSeries: number[] = [];

  // Intrarea (REALISM): o coadă „primul venit, primul intrat” pe poartă.
  const perStep = (ENTRY.lanesPerGate * ENTRY.perLanePerHour * DAY.step) / 60;
  const gateQ: number[][] = [[], []];
  const gateHead = [0, 0];
  let entered = 0;
  let entryWaitSum = 0;
  let entryWaitMax = 0;
  let entryPeak = 0;
  let fullSteps = 0;
  const entryQueue: number[][] = [];
  let departedNow = 0;
  let departedPrev = 0;

  // Cozile la standuri și toaleta (REALISM).
  let joined = 0;
  let joinWaitSum = 0;
  let standQueueMin = 0;
  const toiletUnits = Math.round((N / 2) * (1 / TOILETS.womenPer + 1 / TOILETS.menPer + 1 / TOILETS.urinalPer));
  const toiletCap = toiletUnits * (DAY.step / TOILETS.useMin);
  let toiletQ = 0;
  let toiletIn = 0;
  let toiletPeak = 0;
  let trips = 0;
  let toiletWaitSum = 0;
  let toiletWaitMax = 0;
  const densPeak = new Float64Array(A);
  const minCritic = new Int32Array(A);

  // Ieșirea pe porți (08b §6).
  const capPerMin = cfg.exitLaneM * EXIT.flowPerM;
  const exitPerStep = capPerMin * DAY.step;
  const END = STEPS + AFTER; // 180
  const exitArr = new Int32Array((END + 1) * 2);
  let lastExitArr = -1;
  const exitQ = [0, 0];
  const exitSeries: number[][] = [];
  let leavers = 0;

  const sentArr = new Int32Array((END + 7) * 2); // cei trimiși de FLOW, pe pasul sosirii la poartă
  const stayBudget = [0, 0];
  let stayOffered = 0;
  let stayAcceptedN = 0;
  let stayRevenue = 0;

  // Poarta unui om care pleacă (08b §6.1): costul = mersul; cu FLOW și aplicația, plus coada porții și cei trimiși
  // deja de FLOW care ajung la pașii s…s+5, împărțite la debitul pe minut. La egalitate poarta 0.
  const gateOf = (i: number, s: number): [number, number] => {
    let best = 0;
    let bestCost = Infinity;
    let bestMin = 0;
    for (let g = 0; g < 2; g++) {
      const min = REALISM
        ? (NET[point[i]][V + g] * METERS_PER_UNIT) / walkSpeed(count[area[i]] / USABLE[area[i]]) / speed[i]
        : (Math.hypot(px[i] - GATE_AT[g][0], py[i] - GATE_AT[g][1]) * METERS_PER_UNIT) / EXIT.walkMPerMin;
      let cost = min;
      if (flow && adopter[i]) {
        let sent = 0;
        for (let t = s; t <= s + 5; t++) sent += sentArr[t * 2 + g];
        cost = min + (exitQ[g] + sent) / capPerMin;
      }
      if (cost < bestCost) {
        bestCost = cost;
        best = g;
        bestMin = min;
      }
    }
    return [best, Math.round(bestMin / 5)];
  };
  const depart = (i: number, s: number, leaveZone: boolean, chosen = gateOf(i, s)) => {
    const [g, steps] = chosen;
    const t = Math.min(s + steps, END);
    exitArr[t * 2 + g]++;
    if (flow && adopter[i]) sentArr[t * 2 + g]++;
    if (t > lastExitArr) lastExitArr = t;
    state[i] = 2;
    if (!leaveZone) return;
    odNow[area[i] * (A + 1) + A]++;
    count[area[i]]--;
    if (venue[i] >= 0) occ[venue[i]]--;
    venue[i] = -1;
    departedNow++;
  };

  // Costul stilului (08b §4.5), cu numărătorile curente.
  const styleCost = (i: number, v: number, dist: number) => {
    let c = 0;
    if (wCrowd[i] > 0 && dist < 600) {
      c += wCrowd[i] * Math.max(0, count[vArea[v]] / cap[vArea[v]] - 0.5) * 2;
      if (REALISM && rate[v] > 0) c += (wCrowd[i] * ((vq[v] / rate[v]) * 5)) / 10;
    }
    c += (wPrice[i] * COMMERCE[vCat[v]].price) / 60;
    if (wNovel[i] > 0 && !seen[i * V + v]) c -= wNovel[i] * 0.5;
    if (STYLE_LIST[style[i]].id === 'fan' && vCat[v] === SCENE) c -= 0.7;
    return c;
  };

  // Stratul de date (08d): estimatorul rulează cu setarea „senzori” (în ziua fără FLOW, doar pentru măsurare).
  const estimator = cfg.estimator === 'senzori' ? createEstimator(A) : null;
  const txZone = new Float64Array(A);
  const totals: number[] = [];
  const seenSeries: number[][] = [];
  const onSensors = mode.flow && estimator !== null; // FLOW decide pe senzori
  const known = new Int32Array(A); // oamenii știuți: estimarea rotunjită de la pasul trecut (0 la pasul 0)
  const delay = Math.ceil(cfg.operatorDelayMin / 5);
  const machine = alertMachine(A, delay);
  const shadow = alertMachine(A, delay); // aceeași regulă pe adevăr (doar pentru precizie)
  const dens1 = new Float64Array(A);
  const dens2 = new Float64Array(A);
  const densT1 = new Float64Array(A);
  const densT2 = new Float64Array(A);
  const alerts: DayAlert[] = [];
  const estAlertSteps: number[][] = Array.from({ length: A }, () => []);
  const truthAlertSteps: number[][] = Array.from({ length: A }, () => []);
  const estSeries: number[][][] = [];
  const precErr: number[] = [];
  let precCovered = 0;
  // Avertizarea (08c §1): maximul dintre densitate și prognoza liniară la 15 minute e „Foarte aglomerat”.
  const warns = (d: number, d2: number) => statusOf(Math.max(d, linear(d, d2, ALERT_HORIZON))) === 'foarte';

  // FLOW (08c): starea publicată, penalizările, locul liber, ofertele, sugestiile, dozarea.
  const status: Status[] = AREAS.map(() => 'liber');
  const penalty = new Float64Array(A);
  const freeRoom = new Int32Array(A);
  const fcPct = new Float64Array(A); // prognoza liniară la 15 minute, în %
  const fc30 = new Float64Array(A); // 09: prognoza liniară la 30 de minute, în %
  const etaOf: (number | null)[] = new Array(A).fill(null);
  const dealOn = new Uint8Array(V);
  const codes = new Int32Array(V);
  const full = new Uint8Array(V);
  const balked = new Int32Array(V); // renunțările de la pasul curent
  const suggestion = new Int8Array(N); // zona din sugestia în curs (+1)
  const stayAcc = new Uint8Array(N); // a acceptat „mai stai”
  const dealsAt: number[][] = [];
  let dealsUsed = 0;
  let discountCost = 0;
  let prizes = 0;
  const prizeSeries: number[] = [];
  let moved = 0;
  let pushRevenue = 0;
  let altHidden = 0; // 07: alternativele ascunse de filtrul pe coadă
  // 08 (F213C): planificatorul ratei de acceptare, din nou la fiecare zi.
  let planner = flow && cfg.redirectFixes ? initPlanner(R205_PLANNER.p0, R205_PLANNER.strength) : null;
  const waitVenues = VENUES.filter((v) => v.cat === 'food' || v.cat === 'cafe').map((v) => v.id);
  const waitSeries: number[][] = [];

  const logW = new Float64Array(PERSONAS.length * V);
  const wOf = new Float64Array(PERSONAS.length * V);
  const cum = new Float64Array(PERSONAS.length * V);
  const cumFree = new Float64Array(PERSONAS.length * V); // doar standurile din zone Liber care nu sunt pline
  const cumDeal = new Float64Array(PERSONAS.length * V); // doar standurile cu oferta activă
  const pullNow = new Float64Array(V);
  // Primul stand a cărui sumă cumulată e strict mai mare decât zar × total; −1 dacă totalul e 0.
  const pickCum = (c: Float64Array, off: number, r: number) => {
    const total = c[off + V - 1];
    if (!(total > 0)) return -1;
    const target = r * total;
    let lo = 0;
    let hi = V;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (c[off + mid] > target) hi = mid;
      else lo = mid + 1;
    }
    return lo < V ? lo : -1;
  };
  // Un stand din zona primită, după gusturi, fără cele pline (08b §4.4).
  const venuesIn = AREAS.map((_, a) => VENUES.filter((v) => v.area === a).map((v) => v.id));
  const pickIn = (zone: number, off: number, r: number) => {
    let sum = 0;
    for (const v of venuesIn[zone]) sum += full[v] ? 0 : wOf[off + v];
    let left = sum * r;
    for (const v of venuesIn[zone]) {
      left -= full[v] ? 0 : wOf[off + v];
      if (left < 0) return v;
    }
    return -1;
  };

  // Demo-ul live: verdictele operatorului, comutatoarele, oamenii legați de telefoane și unde vor să meargă.
  const verdicts = new Uint8Array(A);
  const decide = (a: number) => {
    const v = verdicts[a] as 0 | 1 | 2;
    verdicts[a] = 0;
    return v;
  };
  let offersOn = true;
  let emergency = false;
  const linked = new Uint8Array(N);
  const goTo = new Int16Array(N).fill(-1);
  const phones: number[] = [];

  let s = 0;
  const next = (): boolean => {
    if (s >= STEPS) return false;
    const m = DAY.start + s * DAY.step;
    const human = live !== undefined && s >= live.handover;

    // 3.1 Valul de ieșire.
    if (s === waveStep) {
      for (let i = 0; i < N; i++) {
        if (state[i] !== 1 || venue[i] !== waveVenue || !(z(i, EXIT_K) < cfg.exitShare)) continue;
        const t = s + Math.floor(z(i, EXIT_K + 1) * 7);
        if (t < leave[i]) {
          leave[i] = t;
          leavers++;
        }
      }
    }

    // 3.2 Bugetul „mai stai” (zi cu FLOW), pe fiecare poartă.
    if (flow) for (let g = 0; g < 2; g++) stayBudget[g] = Math.ceil(Math.max(0, exitQ[g] - capPerMin * 10) / cfg.stayAccept);

    // 3.3 Zonele (zi cu FLOW): starea publicată, prognoza, ETA, mașina de alerte și umbra ei pe adevăr (doar pe senzori),
    // penalizarea, locul liber.
    const approvedNow: number[] = [];
    if (flow) {
      for (let a = 0; a < A; a++) {
        const k = onSensors ? known[a] : count[a];
        const d = (k / cap[a]) * 100;
        status[a] = nextStatus(status[a], d, cfg.hysteresis);
        fcPct[a] = linear(d, dens2[a], ALERT_HORIZON);
        if (cfg.targetAvoidForecast) fc30[a] = linear(d, dens2[a], TARGET_FC_STEPS);
        const slope = (d - dens2[a]) / 2;
        const eta = slope > 0 ? Math.ceil((85 - d) / slope) * 5 : Infinity;
        etaOf[a] = d >= 85 ? 0 : eta <= 15 ? eta : null;
        if (machine(a, s, statusOf(Math.max(d, fcPct[a])) === 'foarte', human ? decide : undefined)) {
          approvedNow.push(a);
          estAlertSteps[a].push(s);
        }
        if (onSensors) {
          const dt = (count[a] / cap[a]) * 100;
          if (shadow(a, s, warns(dt, densT2[a]))) truthAlertSteps[a].push(s);
          densT2[a] = densT1[a];
          densT1[a] = dt;
        }
        penalty[a] = status[a] === 'aglomerat' && !cfg.penalizeBusy ? 0 : CROWD_PEN[status[a]];
        freeRoom[a] = Math.max(0, Math.floor(cap[a] * FREE_UP_TO) - k);
        dens2[a] = dens1[a];
        dens1[a] = d;
      }
    }

    // 3.4 Ofertele, pe fiecare stand; 3.5 standurile pline.
    for (let v = 0; v < V; v++) {
      dealOn[v] =
        deals &&
        offersOn &&
        !emergency &&
        COMMERCE[vCat[v]].deals &&
        STAND_OK[status[vArea[v]]] &&
        servedPrev[v] < rate[v] * 0.5 &&
        (!jackpot || prizes < cfg.prizesPerDay)
          ? 1
          : 0;
      codes[v] = dealOn[v] ? Math.floor((rate[v] - servedPrev[v]) / 2) : 0;
      full[v] = rate[v] > 0 && servedPrev[v] >= rate[v] ? 1 : 0;
    }

    // 3.6 Greutățile: pe personalitate și stand, logaritmul și sumele cumulate în ordinea standurilor
    // (toate; „libere”; „cu ofertă”).
    for (let p = 0; p < PERSONAS.length; p++) {
      let acc = 0;
      let accFree = 0;
      let accDeal = 0;
      for (let v = 0; v < V; v++) {
        const w = venueWeight(PERSONAS[p], VENUES[v], events, m);
        wOf[p * V + v] = w;
        logW[p * V + v] = Math.log(w);
        cum[p * V + v] = acc += w;
        if (flow) {
          cumFree[p * V + v] = accFree += status[vArea[v]] === 'liber' && !full[v] ? w : 0;
          cumDeal[p * V + v] = accDeal += dealOn[v] ? w : 0;
        }
      }
    }
    for (let v = 0; v < V; v++) pullNow[v] = ticketBit[v] >= 0 ? eventPull(events, VENUES[v].name, m) : 0;

    // 3.7 Alertele aprobate acum (08c §2): planul, cine primește sugestia, cine urmează.
    for (const a of approvedNow) {
      const k = onSensors ? known[a] : count[a];
      const avoided: { areaIndex: number; fc30: number }[] = [];
      const free = AREAS.map((_, b) => {
        let ok = b !== a && status[b] === 'liber' && venuesIn[b].some((v) => wOf[v] > 0);
        // 09: zona care, după prognoza liniară, trece de 60% în 30 de minute nu e țintă (intră cu loc liber 0).
        if (ok && cfg.targetAvoidForecast && fc30[b] >= TARGET_FC_PCT) {
          ok = false;
          avoided.push({ areaIndex: b, fc30: Math.round(fc30[b]) });
        }
        return {
          id: b,
          room: ok ? freeRoom[b] : 0,
          // 08 (F213A): distanța pe alei între centrele zonelor, nu linia dreaptă.
          dist: cfg.redirectFixes ? AREA_NET[a][b] : AREA_DIST[a][b],
        };
      });
      // Lista de trimitere: cu aplicația, în zonă, liberi, fără sugestie în curs.
      const list: number[] = [];
      const fillList = () => {
        for (let i = 0; i < N; i++) if (state[i] === 1 && adopter[i] && area[i] === a && suggestion[i] === 0 && !linked[i]) list.push(i);
      };
      if (cfg.redirectFixes) fillList();
      // 08 (F213C): planul folosește rata estimată din răspunsuri; acceptarea rămâne cfg.followRate.
      const planRate = planner ? plannerRate(planner, R205_PLANNER.q) : cfg.followRate;
      const plan = planRedirect({
        cap: cap[a],
        now: k,
        forecast: (cap[a] * fcPct[a]) / 100,
        target: cfg.redirectTarget,
        followRate: planRate,
        // 08 (F213B): exact câți pot primi alerta, nu round(known · adopție).
        reachable: cfg.redirectFixes ? list.length : Math.round(k * cfg.adoption),
        free,
      });
      let notified = 0;
      let followers = 0;
      if (plan.notify > 0 && !emergency) {
        if (!cfg.redirectFixes) fillList();
        notified = Math.min(plan.notify, list.length);
        for (let j0 = 0; j0 < notified; j0++) {
          const j = j0 + Math.floor(rnd(seed ^ PUSH, s, a * 100_000 + j0) * (list.length - j0));
          const i = list[j];
          list[j] = list[j0];
          if (!(z(i, PUSH + 2 * s) < cfg.followRate)) continue;
          followers++;
          let r = z(i, PUSH + 2 * s + 1);
          let target = plan.split[plan.split.length - 1].id;
          for (const part of plan.split) {
            r -= part.share;
            if (r < 0) {
              target = part.id;
              break;
            }
          }
          suggestion[i] = target + 1;
          freeFrom[i] = s; // decide chiar la acest pas
        }
      }
      if (planner && notified > 0) planner = observeResponses(planner, followers, notified - followers);
      alerts.push({
        step: s,
        until: s + 6,
        at: clockOf(s),
        area: AREAS[a].name,
        areaIndex: a,
        plan,
        notified,
        followers,
        reached: null,
        etaMin: etaOf[a],
        ...(cfg.redirectFixes ? { reachable: list.length, planRate } : {}),
        ...(cfg.targetAvoidForecast ? { avoided } : {}),
      });
    }

    // 3.8 Contoarele pasului; ofertele active.
    served.fill(0);
    balked.fill(0);
    if (flow) dealsAt.push(VENUES.filter((v) => dealOn[v.id]).map((v) => v.id));

    // 3.9 Intrarea (REALISM).
    if (REALISM) {
      for (const i of arrivalsAt[s]) {
        state[i] = 3;
        gateQ[gate[i]].push(i);
      }
      let present = 0;
      for (let a = 0; a < A; a++) present += count[a];
      let room = Infinity;
      if (present >= ENTRY.fullShare * capSum) {
        if (s > 0) room = departedPrev;
        fullSteps++;
      }
      const left = [0, 0];
      for (let g = 0; g < 2; g++) {
        const n = Math.min(perStep, gateQ[g].length - gateHead[g], room);
        for (let k = 0; k < n; k++) {
          const i = gateQ[g][gateHead[g] + k];
          state[i] = 1;
          odNow[A * (A + 1) + area[i]]++;
          count[area[i]]++;
          freeFrom[i] = s + 1;
          const w = (s - arrive[i]) * 5;
          entryWaitSum += w;
          if (w > entryWaitMax) entryWaitMax = w;
        }
        entered += n;
        gateHead[g] += n;
        room -= n;
        left[g] = gateQ[g].length - gateHead[g];
      }
      entryQueue.push(left);
      if (left[0] + left[1] > entryPeak) entryPeak = left[0] + left[1];
    }

    // 4. Fiecare om, în ordinea indexului.
    departedNow = 0;
    for (let i = 0; i < N; i++) {
      const st = state[i];
      if (st === 2) continue;
      if (st !== 1) {
        if (REALISM || arrive[i] > s) continue;
        state[i] = 1; // fără REALISM: intră direct în zona porții
        odNow[A * (A + 1) + area[i]]++;
        count[area[i]]++;
        freeFrom[i] = s + 1;
        continue;
      }
      if (leave[i] <= s) {
        // 6.3 „Mai stai”: propus din bugetul porții alese, o singură dată, nu în ultima jumătate de oră.
        if (!flow || !adopter[i] || stayAcc[i] || s >= STEPS - 6) {
          depart(i, s, true);
          continue;
        }
        const chosen = gateOf(i, s);
        if (stayBudget[chosen[0]] <= 0) {
          depart(i, s, true, chosen);
          continue;
        }
        stayBudget[chosen[0]]--;
        stayOffered++;
        if (!(z(i, EXIT_K + 2) < cfg.stayAccept)) {
          depart(i, s, true, chosen);
          continue;
        }
        stayAcc[i] = 1;
        stayAcceptedN++;
        leave[i] = s + Math.ceil((20 + 10 * z(i, EXIT_K + 3)) / 5);
        freeFrom[i] = s; // ia o decizie chiar în acest pas
      }
      if (freeFrom[i] > s) continue;
      // Omul de pe telefon (demo-ul live) nu decide singur: doar locul ales de participant.
      const phone = goTo[i];
      if (linked[i] && phone < 0) continue;
      goTo[i] = -1;

      // 4.2 O decizie.
      const d = decisions[i];
      decisions[i] = d + 1;
      const base = 16 * d;
      const useFlow = flow && adopter[i] === 1 && !emergency;
      const forced = suggestion[i] - 1; // zona primită de la o alertă, −1 = niciuna
      suggestion[i] = 0;

      // 4.3 Toaleta (REALISM, fără sugestie în curs).
      if (REALISM && forced < 0 && phone < 0 && (drinks[i] >= TOILETS.afterDrinks || s - lastToilet[i] >= TOILETS.everyMin / DAY.step)) {
        const wait = (Math.max(0, toiletQ + toiletIn + 1 - toiletCap) / toiletCap) * 5;
        toiletIn++;
        drinks[i] = 0;
        lastToilet[i] = s;
        freeFrom[i] = s + Math.max(1, Math.ceil((wait + TOILETS.useMin) / 5));
        trips++;
        toiletWaitSum += wait;
        if (wait > toiletWaitMax) toiletWaitMax = wait;
        continue;
      }

      // 4.4 Candidații, pe 7 sloturi: 0–3 din toate standurile; 4–5 sugestiile FLOW; 6 oferta.
      const p = persona[i];
      const off = p * V;
      const slots = [-1, -1, -1, -1, -1, -1, -1];
      if (phone >= 0) slots[0] = phone;
      else if (forced >= 0) {
        slots[4] = pickIn(forced, off, z(i, base + 4));
        slots[5] = pickIn(forced, off, z(i, base + 5));
      } else {
        for (let k = 0; k < 4; k++) slots[k] = pickCum(cum, off, z(i, base + k));
        if (useFlow) {
          if (cfg.sameCategoryBonus !== null) {
            // 01 (F210C): câte o extragere din zonele libere, din orice categorie (zarurile ramurii „orice loc”).
            slots[4] = pickCum(cumFree, off, z(i, base + 4));
            slots[5] = pickCum(cumFree, off, z(i, base + 5));
          } else if (cfg.sameCategory) {
            if (slots[0] >= 0) {
              const want = vCat[slots[0]];
              for (let q = 0; q < 2; q++) {
                for (let t = 0; t < SAME_TRIES; t++) {
                  const v = pickCum(cumFree, off, z(i, SAME_K + 384 * d + 12 * q + t));
                  if (v >= 0 && vCat[v] === want) {
                    slots[4 + q] = v;
                    break;
                  }
                }
              }
            }
          } else {
            slots[4] = pickCum(cumFree, off, z(i, base + 4));
            slots[5] = pickCum(cumFree, off, z(i, base + 5));
          }
          if (SEES_DEALS[status[area[i]]]) slots[6] = pickCum(cumDeal, off, z(i, base + 6));
        }
      }

      // 4.5 Scorul fiecărui candidat; câștigă scorul strict cel mai mare (la egalitate, slotul mai mic).
      let best = -1;
      let bestSlot = -1;
      let bestScore = -Infinity;
      let bestDist = 0;
      for (let k = 0; k < 7; k++) {
        const v = slots[k];
        if (v < 0 || v === venue[i]) continue;
        const tb = ticketBit[v];
        if (tb >= 0 && !((tickets[i] >> tb) & 1) && pullNow[v] > 0) continue;
        if (k >= 4 && vArea[v] !== area[i] && freeRoom[vArea[v]] === 0) continue;
        if (k === 6 && codes[v] === 0) continue;
        // 07 (F210A): alternativa 4–5 ascunsă dacă așteptarea estimată (formula de la cumpărare) > θ × toleranța categoriei.
        if (
          cfg.venueWaitFilter !== null &&
          REALISM &&
          forced < 0 &&
          (k === 4 || k === 5) &&
          rate[v] > 0 &&
          (Math.max(0, vq[v] + served[v] + 1 - rate[v]) / rate[v]) * 5 > cfg.venueWaitFilter * QUEUE_TOLERANCE_MIN[vCat[v]]
        ) {
          altHidden++;
          continue;
        }
        const dist =REALISM ? NET[point[i]][v] : Math.hypot(px[i] - VENUES[v].x, py[i] - VENUES[v].y);
        let score = STYLES
          ? logW[off + v] - (wWalk[i] * dist) / 600 + 0.7 * noise[i] * z(i, base + 8 + k) - styleCost(i, v, dist)
          : logW[off + v] - dist / 600 + 0.7 * z(i, base + 8 + k);
        if (useFlow) {
          if (codes[v] > 0) score += DEAL_BONUS;
          score -= penalty[vArea[v]];
        }
        // 01 (F210C): +β pentru alternativa din aceeași categorie cu prima dorință; adunat ultimul (ordinea contează la egalități).
        if (cfg.sameCategoryBonus !== null && forced < 0 && (k === 4 || k === 5) && slots[0] >= 0 && vCat[v] === vCat[slots[0]]) {
          score += cfg.sameCategoryBonus;
        }
        if (score > bestScore) {
          bestScore = score;
          best = v;
          bestSlot = k;
          bestDist = dist;
        }
      }

      // 4.6 După alegere.
      if (best < 0) {
        freeFrom[i] = s + 1;
        continue;
      }
      const m2 = bestDist * METERS_PER_UNIT;
      const from = area[i];
      const to = vArea[best];
      const walkSteps = REALISM
        ? Math.ceil(
            (m2 / 2 / walkSpeed(count[from] / USABLE[from]) + m2 / 2 / walkSpeed(count[to] / USABLE[to])) / speed[i] / 5,
          )
        : Math.ceil(m2 / 75 / 5);
      meters += m2;
      if (bestSlot >= 4 && to !== from) freeRoom[to]--;
      const gotCode = useFlow && codes[best] > 0; // codul se rezervă în momentul alegerii
      if (gotCode) codes[best]--;
      if (to !== from && count[to] >= cap[to] * FULL_AT) {
        wasted++;
        freeFrom[i] = s + Math.max(1, walkSteps);
        continue;
      }
      odNow[from * (A + 1) + to]++;
      count[from]--;
      count[to]++;
      if (venue[i] >= 0) occ[venue[i]]--;
      occ[best]++;
      venue[i] = best;
      area[i] = to;
      px[i] = VENUES[best].x;
      py[i] = VENUES[best].y;
      point[i] = best;
      visits[best]++;
      seen[i * V + best] = 1;
      if (forced >= 0 && to !== from) moved++; // a plecat de fapt

      const cat = vCat[best];
      const C = COMMERCE[cat];
      let stay = Math.ceil((C.stay[0] + (C.stay[1] - C.stay[0]) * z(i, base + 7)) / 5);
      if (cat === SCENE) {
        let E = -1;
        for (const e of venueEvents[best]) {
          if (m >= e.start - 30 && m < e.end) E = Math.max(E, Math.ceil((e.end - DAY.start) / DAY.step));
        }
        if (E > s) stay = Math.min(stay + 6, E - s);
      }

      // 4.7 Cumpărarea: cu cod, șansa crește (reducere × dealUplift, Jackpot × jackpotUplift); reducerea scade plata.
      const uplift = gotCode ? (jackpot ? cfg.jackpotUplift : cfg.dealUplift) : 1;
      if (C.price > 0 && z(i, base + 15) < C.buy * uplift) {
        const price = C.price * (0.7 + 0.6 * z(i, base + 14));
        const pay = gotCode && !jackpot ? price * (1 - cfg.discount) : price;
        if (budget[i] >= pay) {
          let waitSeen = 0;
          let join: boolean;
          if (REALISM) {
            waitSeen = (Math.max(0, vq[best] + served[best] + 1 - rate[best]) / rate[best]) * 5;
            join = waitSeen <= QUEUE_TOLERANCE_MIN[cat] * patience[i] * (0.5 + z(i, QUEUE_K + d + 1));
          } else join = served[best] < rate[best];
          const sty = style[i];
          if (join) {
            if (REALISM) {
              stay += Math.ceil(waitSeen / 5);
              if (cat === 'cafe' || cat === 'music') drinks[i] = Math.min(255, drinks[i] + 1);
              joined++;
              joinWaitSum += waitSeen;
              waitS[sty] += waitSeen;
              joinS[sty]++;
            }
            served[best]++;
            budget[i] -= pay;
            revenue += pay;
            revV[best] += pay;
            revP[p] += pay;
            revS[sty] += pay;
            if (forced >= 0) pushRevenue += pay; // doar decizia forțată de o alertă
            if (stayAcc[i]) stayRevenue += pay;
            gross += price;
            transactions++;
            txV[best]++;
            if (gotCode && !jackpot) {
              dealsUsed++;
              discountCost += price - pay;
            }
            if (gotCode && jackpot && prizes < cfg.prizesPerDay) prizes++;
          } else {
            lostSales++;
            lostV[best]++;
            lostS[sty]++;
            lostValue += pay;
            balked[best]++;
            stay = 1;
          }
        }
      }
      freeFrom[i] = s + walkSteps + stay;
    }

    // 5. Sfârșitul pasului.
    txZone.fill(0);
    for (let v = 0; v < V; v++) {
      if (!REALISM) {
        servedPrev[v] = served[v];
        txZone[vArea[v]] += served[v];
        continue;
      }
      if (rate[v] <= 0) continue;
      txZone[vArea[v]] += Math.min(rate[v], vq[v] + served[v]); // tranzacțiile făcute de fapt
      const nq = Math.max(0, vq[v] + served[v] - rate[v]);
      standQueueMin += nq * 5;
      servedPrev[v] = Math.round(nq) + Math.min(served[v], rate[v]);
      vq[v] = nq;
    }
    if (REALISM) {
      toiletQ = Math.max(0, toiletQ + toiletIn - toiletCap);
      if (toiletQ > toiletPeak) toiletPeak = toiletQ;
      toiletIn = 0;
      departedPrev = departedNow;
      for (let a = 0; a < A; a++) {
        const dd = count[a] / USABLE[a];
        if (dd > densPeak[a]) densPeak[a] = dd;
        if (dd > CRITIC_PER_M2) minCritic[a] += 5;
      }
    }
    let present = 0;
    for (let a = 0; a < A; a++) {
      present += count[a];
      if (count[a] > peak[a]) {
        peak[a] = count[a];
        peakStep[a] = s;
      }
      const st = statusOf((count[a] / cap[a]) * 100);
      if (st !== 'liber') minAgl[a] += 5;
      if (st === 'foarte') {
        minFoarte[a] += 5;
        crowdedPersonMin += count[a] * 5;
      }
    }
    if (present > peakPresent) peakPresent = present;
    events.forEach((e, k) => {
      if (m >= e.start && m < e.end && occ[evVenue[k]] > evPeak[k]) evPeak[k] = occ[evVenue[k]];
    });
    areaSeries.push(Array.from(count));
    od.push(Array.from(odNow));
    odNow.fill(0);
    revenueSeries.push(Math.round(revenue));
    lostSeries.push(lostSales);
    if (jackpot) prizeSeries.push(prizes);
    // 5.8 Așteptarea afișată (zi cu FLOW), la food și cafe: rotunjită, plafonată la 31 („peste 30 de minute”).
    if (flow) {
      waitSeries.push(
        waitVenues.map((v) => {
          const w = REALISM
            ? WAIT.serveMin + (vq[v] / rate[v]) * 5
            : WAIT.serveMin + (Math.max(0, served[v] + balked[v] - rate[v]) / rate[v]) * 5;
          return Math.min(WAIT.maxMin + 1, Math.round(w));
        }),
      );
    }
    for (let g = 0; g < 2; g++) exitQ[g] = Math.max(0, exitQ[g] + exitArr[s * 2 + g] - exitPerStep);
    exitSeries.push([...exitQ]);

    // 5.10–5.11 Senzorii și estimatorul; ce vede FLOW la pasul acesta (estimarea rotunjită sau adevărul).
    totals.push(present);
    if (estimator) {
      const obs = observe({ people: count, total: present, tx: txZone, txCap: TX_CAP }, s, seed, cfg.sensorNoise, cfg.adoption);
      const out = estimator.step(present, obs);
      seenSeries.push(out.map((e) => Math.round(e.estimate)));
      if (onSensors) {
        out.forEach((e, a) => {
          known[a] = Math.round(e.estimate);
          // Precizia, pe perechile zonă–pas cu adevărul ≥ 10% din capacitate (08b §5.10).
          if (count[a] >= 0.1 * cap[a]) {
            precErr.push(Math.abs(e.estimate - count[a]) / count[a]);
            if (count[a] >= Math.round(e.low) && count[a] <= Math.round(e.high)) precCovered++;
          }
        });
        // Rotunjite: prima valoare e ce vede FLOW (10a B1 „seenAt”), aceeași cu oamenii știuți.
        estSeries.push(out.map((e) => [Math.round(e.estimate), Math.round(e.low), Math.round(e.high), sourceBits(e.sources)]));
      }
    } else seenSeries.push(Array.from(count));
    s++;
    return true;
  };

  const result = (): DayResult => {
    // 6.4 Închiderea, la 03:00: toți cei rămași pleacă, cu numărătorile de la sfârșitul pasului 131.
    for (let i = 0; i < N; i++) if (state[i] === 1) depart(i, STEPS, false);
    for (let s = STEPS; s < END && (exitQ[0] > 0 || exitQ[1] > 0 || lastExitArr >= s); s++) {
      for (let g = 0; g < 2; g++) exitQ[g] = Math.max(0, exitQ[g] + exitArr[s * 2 + g] - exitPerStep);
      exitSeries.push([...exitQ]);
    }

    // ---- Rezultatul ----
    const peopleP = new Int32Array(PERSONAS.length);
    const peopleS = new Int32Array(STYLE_LIST.length);
    for (let i = 0; i < N; i++) {
      peopleP[persona[i]]++;
      peopleS[style[i]]++;
    }
    const exitPeak = Math.max(...exitSeries.map((r) => Math.max(...r)));
    const exit: ExitResult = {
      capPerMin,
      queue: exitSeries.map((r) => r.map(Math.round)),
      peakQueue: Math.round(exitPeak),
      peakWaitMin: round1(exitPeak / capPerMin),
      queuePersonMin: Math.round(exitSeries.reduce((t, r) => t + (r[0] + r[1]) * 5, 0)),
      clearedAt: clockOf(exitSeries.length),
      stay: { offered: stayOffered, accepted: stayAcceptedN, revenue: Math.round(stayRevenue) },
    };
    if (waveEvent) {
      exit.wave = {
        at: clockOf(waveStep),
        leavers,
        salesAfter: revenueSeries[Math.min(STEPS - 1, waveStep + 11)] - revenueSeries[waveStep - 1],
      };
    }

    const result: DayResult = {
      scenario: { id: scenario.id, title: scenario.title, date: scenario.date, about: scenario.about },
      flow: mode.flow,
      deals: mode.deals,
      jackpot: mode.jackpot,
      people: N,
      areaSeries,
      od,
      dealsAt: flow ? dealsAt : areaSeries.map(() => []),
      revenueSeries,
      lostSeries,
      kpi: {
        peakPresent,
        revenue: Math.round(revenue),
        gross: Math.round(gross),
        transactions,
        lostSales,
        lostValue: Math.round(lostValue),
        wastedTrips: wasted,
        crowdedPersonMin,
        crossings: crossingsOf(areaSeries).length,
        avgWalkM: Math.round(meters / N),
        dealsRedeemed: jackpot ? prizes : dealsUsed,
        discountCost: Math.round(discountCost),
        prizes,
        prizeCost: prizes * cfg.prizeCost,
        alerts: alerts.length,
      },
      areas: AREAS.map((a, k) => ({
        id: a.id,
        name: a.name,
        cap: cap[k],
        peak: Math.round((peak[k] / cap[k]) * 100),
        peakAt: clockOf(peakStep[k]),
        minAglomerat: minAgl[k],
        minFoarte: minFoarte[k],
      })),
      byCat: CATS.map((c) => {
        const vs = VENUES.filter((v) => v.cat === c).map((v) => v.id);
        const sum = (x: ArrayLike<number>) => vs.reduce((t, v) => t + x[v], 0);
        return { cat: c, label: CAT_LABEL[c], visits: sum(visits), revenue: Math.round(sum(revV)), transactions: sum(txV), lost: sum(lostV) };
      }),
      venues: VENUES.map((v) => ({
        id: v.id,
        visits: visits[v.id],
        revenue: Math.round(revV[v.id]),
        transactions: txV[v.id],
        lost: lostV[v.id],
      })),
      byPersona: PERSONAS.map((P, k) => ({
        id: P.id,
        name: P.name,
        people: peopleP[k],
        revenue: Math.round(revP[k]),
        avgSpend: Math.round(revP[k] / peopleP[k]),
      })),
      events: events.map((e, k) => ({ name: e.name, venue: e.venue, time: `${hm(e.start)} – ${hm(e.end)}`, peak: evPeak[k] })),
      alerts,
      exit,
    };
    if (!mode.flow) result.forecast = scoreForecasts(areaSeries, seenSeries, totals, events, cfg);
    if (flow) {
      // 08c §2.5 „Ținta atinsă”, pe adevăr, la pasul s + 2, dacă planul avea ceva de mutat și pasul e în zi.
      for (const al of alerts) {
        const t = al.step + 2;
        if (al.plan.move > 0 && t < STEPS) al.reached = areaSeries[t][al.areaIndex] < (cap[al.areaIndex] * cfg.redirectTarget) / 100;
      }
      result.dosing = {
        needed: alerts.filter((x) => x.reached !== null).length,
        reached: alerts.filter((x) => x.reached === true).length,
        capped: alerts.filter((x) => x.plan.capped !== null).length,
        notified: alerts.reduce((t, x) => t + x.notified, 0),
        followers: alerts.reduce((t, x) => t + x.followers, 0),
        moved,
        pushRevenue: Math.round(pushRevenue),
      };
      result.waits = { venues: waitVenues, series: waitSeries };
      if (jackpot) result.prizeSeries = prizeSeries;
      if (cfg.venueWaitFilter !== null) result.altHiddenByQueue = altHidden;
    }
    if (onSensors) {
      // Alertele pe estimare fără nicio alertă pe adevăr în aceeași zonă la cel mult 2 pași (și invers).
      const unmatched = (from: number[][], to: number[][]) =>
        from.reduce((n, steps, a) => n + steps.filter((s) => !to[a].some((u) => Math.abs(u - s) <= ALERT_MATCH)).length, 0);
      result.est = {
        series: estSeries,
        precision: {
          mape: precErr.length ? round1((precErr.reduce((t, x) => t + x, 0) / precErr.length) * 100) : 0,
          coverage: precErr.length ? round1((precCovered / precErr.length) * 100) : 0,
          falseAlerts: unmatched(estAlertSteps, truthAlertSteps),
          missedAlerts: unmatched(truthAlertSteps, estAlertSteps),
          truthAlerts: truthAlertSteps.reduce((n, x) => n + x.length, 0),
        },
      };
    }
    if (REALISM) {
      result.realism = {
        entry: {
          lanesPerGate: ENTRY.lanesPerGate,
          perStep,
          entered,
          neverIn: N - entered,
          avgWaitMin: round1(entryWaitSum / entered),
          maxWaitMin: entryWaitMax,
          peakQueue: entryPeak,
          queue: entryQueue,
          fullMin: fullSteps * 5,
        },
        venues: {
          joined,
          balked: lostSales,
          avgWaitMin: round1(joinWaitSum / joined),
          queuePersonMin: Math.round(standQueueMin),
        },
        toilets: {
          units: toiletUnits,
          trips,
          avgWaitMin: round1(toiletWaitSum / trips),
          maxWaitMin: Math.round(toiletWaitMax),
          peakQueue: Math.round(toiletPeak),
        },
        density: AREAS.map((a, k) => ({
          id: a.id,
          usableM2: Math.round(USABLE[k]),
          peakPerM2: Math.round(densPeak[k] * 100) / 100,
          minCritic: minCritic[k],
        })),
      };
    }
    if (STYLES) {
      result.byStyle = STYLE_LIST.map((S, k) => ({
        id: S.id,
        name: S.name,
        people: peopleS[k],
        avgSpend: Math.round(revS[k] / peopleS[k]),
        balked: lostS[k],
        avgWaitMin: joinS[k] ? round1(waitS[k] / joinS[k]) : 0,
      }));
    }
    return result;
  };

  // ---- Demo-ul live: acțiunile se aplică între pași, deci în aceeași ordine la fiecare refacere din jurnal ----

  // Verdictul se ține doar de la preluare și doar pentru o alertă aflată acum în așteptare.
  const verdict = (a: number, v: 1 | 2) => {
    if (!live || s < live.handover || a < 0 || a >= A || machine.pendingSince(a) < 0) return false;
    verdicts[a] = v;
    return true;
  };

  // Telefonul primește primul om cu aplicația din zonă (altfel de oriunde), prezent și nelegat; −1 dacă nu e niciunul.
  // Omul rămâne până la închidere.
  const link = (zone: number): number => {
    let pick = -1;
    for (let i = 0; i < N && pick < 0; i++) if (state[i] === 1 && adopter[i] && !linked[i] && area[i] === zone) pick = i;
    for (let i = 0; i < N && pick < 0; i++) if (state[i] === 1 && adopter[i] && !linked[i]) pick = i;
    if (pick < 0) return -1;
    linked[pick] = 1;
    leave[pick] = STEPS;
    suggestion[pick] = 0;
    phones.push(pick);
    return pick;
  };

  const view = (): DayView => ({
    done: s,
    zones: AREAS.map((_, a) => ({
      people: count[a],
      seen: onSensors ? known[a] : count[a],
      cap: cap[a],
      // din aceeași cifră ca „seen”: status[a] e de la începutul pasului și ar contrazice procentul afișat
      status: nextStatus(status[a], ((onSensors ? known[a] : count[a]) / cap[a]) * 100, cfg.hysteresis),
      fc15: Math.round(fcPct[a]),
      peak: peak[a],
    })),
    pending: AREAS.flatMap((_, a) => (machine.pendingSince(a) >= 0 ? [{ areaIndex: a, since: machine.pendingSince(a) }] : [])),
    alerts,
    deals: VENUES.flatMap((v) => (dealOn[v.id] ? [{ venue: v.id, codes: codes[v.id] }] : [])),
    agents: phones.map((i) => ({ agent: i, area: area[i], venue: venue[i], point: point[i] })),
    offers: offersOn,
    emergency,
  });

  return {
    next,
    result,
    view,
    done: () => s,
    // FLOW Vision în ziua live: ce a văzut FLOW pe zone la pașii făcuți (estimarea; fără senzori, adevărul). Doar citește.
    seenSeries: (): number[][] => (onSensors ? estSeries.map((r) => r.map((z) => z[0])) : areaSeries.map((r) => [...r])),
    approve: (a: number) => verdict(a, 1),
    reject: (a: number) => verdict(a, 2),
    setOffers: (on: boolean) => void (offersOn = on),
    setEmergency: (on: boolean) => void (emergency = on),
    link,
    // Locul ales pe telefon, la pasul următor (o decizie cu un singur candidat, prin același cod).
    go: (agent: number, v: number) => {
      if (!linked[agent] || v < 0 || v >= V) return false;
      goTo[agent] = v;
      freeFrom[agent] = Math.min(freeFrom[agent], s);
      return true;
    },
  };
}

export type Day = ReturnType<typeof createDay>;

// ---- Comparația cu aceeași zi fără FLOW (08e §3) ----

export interface CompareItem {
  label: string;
  without: string;
  with: string;
  delta: string;
  good: boolean;
}

export interface Comparison {
  scenarioId: string;
  plus: CompareItem[];
  minus: CompareItem[];
  dealsEffect: { revenueDelta: number; revenuePct: number; discountCost: number; redeemed: number };
  salesDeltaPct: number;
  chain: { without: number; flowNoDeals: number; flow: number; steeringPct: number };
  losers: { name: string; delta: number }[];
  winners: { name: string; delta: number }[];
}

const nf = (v: number) => v.toLocaleString('ro-RO');
const signed = (v: number) => (v > 0 ? '+' : '') + nf(v);
const pctOf = (a: number, b: number) => (a === 0 ? 0 : ((b - a) / a) * 100);

// base = ziua fără FLOW, flow = ziua afișată cu FLOW, noDeals = ziua cu FLOW fără oferte.
export function compareDays(base: DayResult, flow: DayResult, noDeals: DayResult): Comparison {
  const items: CompareItem[] = [];
  const row = (label: string, a: number, b: number, unit: string, lowerIsBetter: boolean) => {
    if (a === b) return;
    const diff = b - a;
    items.push({
      label,
      without: nf(a) + unit,
      with: nf(b) + unit,
      // peste 1000%, baza e aproape zero și procentul nu mai spune nimic
      delta: `${signed(round1(diff))}${unit}${Math.abs(pctOf(a, b)) > 1000 ? '' : ` (${signed(round1(pctOf(a, b)))}%)`}`,
      good: lowerIsBetter ? diff < 0 : diff > 0,
    });
  };
  const [B, F] = [base.kpi, flow.kpi];
  const peakOf = (d: DayResult) => Math.max(...d.areas.map((a) => a.peak));
  const foarteOf = (d: DayResult) => d.areas.reduce((t, a) => t + a.minFoarte, 0);
  row('Vârful celei mai aglomerate zone', peakOf(base), peakOf(flow), '%', true);
  row('Minute „Foarte aglomerat”, toate zonele', foarteOf(base), foarteOf(flow), ' min', true);
  row('Persoane-minute în zone foarte aglomerate', B.crowdedPersonMin, F.crowdedPersonMin, '', true);
  row('Treceri peste 85% (o zonă devine „Foarte aglomerat”)', B.crossings, F.crossings, '', true);
  row('Drumuri făcute degeaba (zonă plină)', B.wastedTrips, F.wastedTrips, '', true);
  row('Vârful cozii la porțile de ieșire', base.exit.peakQueue, flow.exit.peakQueue, '', true);
  row('Așteptarea maximă la ieșire', base.exit.peakWaitMin, flow.exit.peakWaitMin, ' min', true);
  row('Minute-persoană la coadă la ieșire', base.exit.queuePersonMin, flow.exit.queuePersonMin, '', true);
  if (base.exit.wave && flow.exit.wave) {
    row(`Vânzări în ora de după headliner (de la ${base.exit.wave.at})`, base.exit.wave.salesAfter, flow.exit.wave.salesAfter, ' lei', false);
  }
  row('Vânzări încasate', B.revenue, F.revenue, ' lei', false);
  row('Vânzări fără reducere (prețul întreg)', B.gross, F.gross, ' lei', false);
  row('Tranzacții', B.transactions, F.transactions, '', false);
  row('Vânzări pierdute la coadă', B.lostSales, F.lostSales, '', true);
  row('Mers pe jos, medie pe persoană', B.avgWalkM, F.avgWalkM, ' m', true);
  base.events.forEach((e, k) => {
    if (!e.name.includes('ipoteză')) row(`Public la ${e.name} (vârf)`, e.peak, flow.events[k].peak, '', false);
  });
  if (F.prizes > 0) {
    items.push({ label: 'Premii Jackpot (plătite de sponsor)', without: '0 lei', with: `${nf(F.prizeCost)} lei`, delta: `${nf(F.prizes)} premii`, good: false });
  }
  if (F.discountCost > 0) {
    items.push({
      label: 'Reduceri acordate prin FLOW Deals',
      without: '0 lei',
      with: `${nf(F.discountCost)} lei`,
      delta: `${nf(F.dealsRedeemed)} oferte folosite`,
      good: false,
    });
  }
  // Pe standurile care vând (preț > 0): diferența de vânzări.
  const diffs = VENUES.filter((v) => COMMERCE[v.cat].price > 0).map((v) => ({
    name: v.name,
    delta: flow.venues[v.id].revenue - base.venues[v.id].revenue,
  }));
  const down = diffs.filter((x) => x.delta < 0).sort((a, b) => a.delta - b.delta);
  if (down.length) {
    items.push({
      label: 'Locuri care au vândut mai puțin',
      without: '—',
      with: `${down.length} din ${diffs.length}`,
      delta: `cel mai mult: ${down[0].name}`,
      good: false,
    });
  }
  return {
    scenarioId: base.scenario.id,
    plus: items.filter((x) => x.good),
    minus: items.filter((x) => !x.good),
    dealsEffect: {
      revenueDelta: F.revenue - noDeals.kpi.revenue,
      revenuePct: round1(pctOf(noDeals.kpi.revenue, F.revenue)),
      discountCost: F.discountCost,
      redeemed: F.dealsRedeemed,
    },
    salesDeltaPct: round1(pctOf(B.revenue, F.revenue)),
    chain: {
      without: B.revenue,
      flowNoDeals: noDeals.kpi.revenue,
      flow: F.revenue,
      steeringPct: round1(pctOf(B.revenue, noDeals.kpi.revenue)),
    },
    losers: down.slice(0, 5),
    winners: diffs
      .filter((x) => x.delta > 0)
      .sort((a, b) => b.delta - a.delta)
      .slice(0, 5),
  };
}

// ---- Intervalele pe rulări (08e §4) ----

export interface Spread {
  runs: number;
  rows: { label: string; mean: number; min: number; max: number }[];
}

export const SPREAD_LABELS = [
  'Vânzări încasate',
  'din care redirecționarea',
  'din care ofertele',
  'Persoane-minute în zone foarte aglomerate',
  'Minute „Foarte aglomerat”',
  'Vânzări pierdute la coadă',
  'Drumuri făcute degeaba',
  'Treceri peste 85%',
  'Minute-persoană la coadă la ieșire',
  'Vârful cozii la ieșire',
  'Vânzări fără reducere (prețul întreg)',
  'Tranzacții',
];
export const PRECISION_LABELS = [
  'Eroarea estimării (MAPE), %',
  'Adevărul în intervalul de 95%, %',
  'Alerte false',
  'Alerte ratate',
  'Alerte pe adevăr, în aceleași momente',
];
export const DOSING_LABELS = [
  'Alerte cu ceva de mutat',
  'Din ele, zona sub țintă după 15 minute, %',
  'Alerte plafonate',
  'Anunțați pe alertă',
  'Au acceptat sugestia, pe zi',
  'Au plecat de fapt, pe zi',
  'Vânzări din sugestii, lei',
];
export const FORECAST_LABELS = [
  'Treceri peste 85%, pe adevăr',
  ...FORECAST_RULES.flatMap((r) => [
    `${r.label}: avans mediu, min`,
    `${r.label}: treceri ratate`,
    `${r.label}: alerte false`,
    `${r.label}: alerte`,
  ]),
  ...['liniară', 'pe program'].flatMap((m) => HORIZONS.map((h) => `Eroarea prognozei ${m} la ${h * 5} min, %`)),
  ...['liniară', 'pe program'].flatMap((m) => [
    `Banda, prognoza ${m}: zone arătate care au trecut, %`,
    `Banda, prognoza ${m}: treceri arătate cu 30–60 min înainte, %`,
    `Banda, prognoza ${m}: eroarea orei estimate, min`,
  ]),
];
export const EXIT_LABELS = [
  'Vârful cozii, fără FLOW',
  'Vârful cozii, cu FLOW',
  'Așteptarea maximă, fără FLOW, min',
  'Așteptarea maximă, cu FLOW, min',
  'Minute-persoană la coadă, fără FLOW',
  'Minute-persoană la coadă, cu FLOW',
  'Vânzări în ora de după headliner, fără FLOW, lei',
  'Vânzări în ora de după headliner, cu FLOW, lei',
  'Au primit „mai stai”',
  'Au acceptat',
  'Vânzări cât au mai stat, lei',
];
export const OFFER_LABELS = [
  'Vânzări, FLOW cu reduceri, %',
  'Vânzări, FLOW cu Jackpot, %',
  'Costul reducerilor, lei',
  'Costul premiilor (sponsor), lei',
  'Oferte folosite: reduceri',
  'Oferte folosite: Jackpot',
  'Persoane-minute foarte aglomerate, FLOW cu reduceri, %',
  'Persoane-minute foarte aglomerate, FLOW cu Jackpot, %',
  'Vânzări pierdute la coadă, FLOW cu reduceri, %',
  'Vânzări pierdute la coadă, FLOW cu Jackpot, %',
];

// Media, minimul și maximul fiecărei coloane, cu o zecimală, plus numărul de rulări.
export function spreadOf(labels: string[], samples: number[][]): Spread {
  return {
    runs: samples.length,
    rows: labels.map((label, k) => {
      const xs = samples.map((s) => s[k]);
      return {
        label,
        mean: round1(xs.reduce((t, x) => t + x, 0) / xs.length),
        min: round1(Math.min(...xs)),
        max: round1(Math.max(...xs)),
      };
    }),
  };
}

// Valorile unei rulări, pe grupuri, în ordinea etichetelor.
function samplesOf(base: DayResult, flow: DayResult, disc: DayResult, jack: DayResult, noDeals: DayResult) {
  const [B, F, N] = [base.kpi, flow.kpi, noDeals.kpi];
  const foarteOf = (d: DayResult) => d.areas.reduce((t, a) => t + a.minFoarte, 0);
  const p = flow.est?.precision;
  const ds = flow.dosing!;
  const fc = base.forecast!;
  return {
    spread: [
      pctOf(B.revenue, F.revenue),
      pctOf(B.revenue, N.revenue),
      pctOf(N.revenue, F.revenue),
      pctOf(B.crowdedPersonMin, F.crowdedPersonMin),
      pctOf(foarteOf(base), foarteOf(flow)),
      pctOf(B.lostSales, F.lostSales),
      pctOf(B.wastedTrips, F.wastedTrips),
      pctOf(B.crossings, F.crossings),
      pctOf(base.exit.queuePersonMin, flow.exit.queuePersonMin),
      pctOf(base.exit.peakQueue, flow.exit.peakQueue),
      pctOf(B.gross, F.gross),
      pctOf(B.transactions, F.transactions),
    ],
    precision: p ? [p.mape, p.coverage, p.falseAlerts, p.missedAlerts, p.truthAlerts] : null,
    dosing: [
      ds.needed,
      ds.needed ? (ds.reached / ds.needed) * 100 : 0,
      ds.capped,
      ds.needed ? ds.notified / ds.needed : 0,
      ds.followers,
      ds.moved,
      ds.pushRevenue,
    ],
    forecast: [
      fc.crossings,
      ...fc.rules.flatMap((r) => [r.lead, r.missed, r.falseAlerts, r.alerts]),
      ...fc.mape.linear,
      ...fc.mape.program,
      ...[fc.band.linear, fc.band.program].flatMap((b) => [b.right, b.early, b.etaOff]),
    ],
    exit: [
      base.exit.peakQueue,
      flow.exit.peakQueue,
      base.exit.peakWaitMin,
      flow.exit.peakWaitMin,
      base.exit.queuePersonMin,
      flow.exit.queuePersonMin,
      base.exit.wave?.salesAfter ?? 0,
      flow.exit.wave?.salesAfter ?? 0,
      flow.exit.stay.offered,
      flow.exit.stay.accepted,
      flow.exit.stay.revenue,
    ],
    offers: [
      pctOf(B.revenue, disc.kpi.revenue),
      pctOf(B.revenue, jack.kpi.revenue),
      disc.kpi.discountCost,
      jack.kpi.prizeCost,
      disc.kpi.dealsRedeemed,
      jack.kpi.dealsRedeemed,
      pctOf(B.crowdedPersonMin, disc.kpi.crowdedPersonMin),
      pctOf(B.crowdedPersonMin, jack.kpi.crowdedPersonMin),
      pctOf(B.lostSales, disc.kpi.lostSales),
      pctOf(B.lostSales, jack.kpi.lostSales),
    ],
  };
}

// ---- O rulare completă (08e §1) ----

export interface SimRun {
  config: SimConfig;
  days: DayResult[];
  compare: Comparison[];
  spread: Spread[];
  precision?: Spread[];
  dosing: Spread[];
  forecast: Spread[];
  exit: Spread[];
  offers: Spread[];
  tookMs: number;
}

const yieldLoop = () => new Promise<void>((r) => setImmediate(r));

// Pentru fiecare scenariu, patru zile cu aceeași sămânță (fără FLOW; cu reduceri; cu Jackpot; fără oferte), pentru
// sămânța, sămânța + 1, …; prima rulare se trimite imediat prin onFirst.
export async function runAll(cfg: SimConfig, onFirst?: (run: SimRun) => void): Promise<SimRun> {
  const t0 = Date.now();
  const groups = { spread: [] as number[][][], precision: [] as number[][][], dosing: [] as number[][][], forecast: [] as number[][][], exit: [] as number[][][], offers: [] as number[][][] };
  for (const g of Object.values(groups)) for (let k = 0; k < SCENARIOS.length; k++) g.push([]);
  const base: DayResult[] = [];
  const shown: DayResult[] = [];
  const compare: Comparison[] = [];
  const build = (): SimRun => {
    const per = (g: number[][][], labels: string[]) => g.map((samples) => spreadOf(labels, samples));
    const run: SimRun = {
      config: cfg,
      days: DAYS.map((d) => (d.flow ? shown[d.scenario] : base[d.scenario])),
      compare,
      spread: per(groups.spread, SPREAD_LABELS),
      dosing: per(groups.dosing, DOSING_LABELS),
      forecast: per(groups.forecast, FORECAST_LABELS),
      exit: per(groups.exit, EXIT_LABELS),
      offers: per(groups.offers, OFFER_LABELS),
      tookMs: Date.now() - t0,
    };
    if (groups.precision[0].length) run.precision = per(groups.precision, PRECISION_LABELS);
    return run;
  };
  for (let r = 0; r < cfg.runs; r++) {
    const c = { ...cfg, seed: cfg.seed + r };
    for (let k = 0; k < SCENARIOS.length; k++) {
      const sc = SCENARIOS[k];
      const b = runDay(sc, { flow: false, deals: false, jackpot: false }, c);
      await yieldLoop();
      const disc = runDay(sc, { flow: true, deals: true, jackpot: false }, c);
      await yieldLoop();
      const jack = runDay(sc, { flow: true, deals: true, jackpot: true }, c);
      await yieldLoop();
      const noDeals = runDay(sc, { flow: true, deals: false, jackpot: false }, c);
      await yieldLoop();
      const f = cfg.offers === 'jackpot' ? jack : disc;
      const s = samplesOf(b, f, disc, jack, noDeals);
      for (const key of Object.keys(groups) as (keyof typeof groups)[]) if (s[key]) groups[key][k].push(s[key]!);
      if (r === 0) {
        base.push(b);
        shown.push(f);
        compare.push(compareDays(b, f, noDeals));
      }
    }
    if (r === 0) onFirst?.(build());
  }
  return build();
}
