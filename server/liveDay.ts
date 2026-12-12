// Demo-ul live pe motorul simulării pe zile (server/daysim.ts): exact ziua „cu FLOW” din HUD, în care, de la ora
// preluării, operatorul aprobă sau respinge alertele, oprește ofertele și pornește modul urgență, iar fiecare telefon
// e un om din cei 100.000. Acțiunile intră într-un jurnal cu pasul lor, deci motorul se poate reface oricând din jurnal
// (e determinist) și dă aceeași zi.
import { DEFAULT_CONFIG, GATE_AT, NET, createDay, runDay, type Day, type DayView } from './daysim';
import { CAT_LABEL, DAY, SCENARIOS, STEPS, VENUES, clockOf, eventPull, type SimEventDef } from '../shared/world';
import { EMERGENCY_MESSAGE, M_PER_UNIT, VIBES, VIBE_CATS, WALK_M_PER_MIN, ZONES, helpRoute, publicMessage, routeFrom } from '../shared/fixture';
import { dealGate } from '../shared/rules';
import type {
  AlertFacts,
  Claim,
  OpsState,
  Option,
  Phase,
  Point,
  PublicState,
  Results,
  SimEvent,
  Source,
  Status,
  Vibe,
  ZoneState,
} from '../shared/types';

export const MAX_PARTICIPANTS = 500;
const TOO_MANY = 'Prea mulți participanți în demo.';
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
// Un pas simulat (5 minute) la 5 secunde reale; ceasul merge doar cât e deschis operatorul.
export const STEP_MS = 5000;
// Ora preluării, implicit 21:00 (pasul 60).
export const DEFAULT_FROM = 60;
export const MODE = { flow: true, deals: true, jackpot: DEFAULT_CONFIG.offers === 'jackpot' };
const NO_FLOW = { flow: false, deals: false, jackpot: false };
const V = VENUES.length;

// Acțiunile, cu valorile deja hotărâte (zona, omul, locul), ca refacerea să nu depindă de nimic din afara jurnalului.
export type Action =
  | { at: number; kind: 'approve'; zone: number }
  | { at: number; kind: 'reject'; zone: number }
  | { at: number; kind: 'offers'; on: boolean }
  | { at: number; kind: 'emergency'; on: boolean }
  | { at: number; kind: 'link'; pid: string; zone: number }
  | { at: number; kind: 'go'; agent: number; venue: number };

export interface Participant {
  vibe: Vibe | null;
  agent: number; // omul din simulare; −1 până la legare
  zone: number; // zona cerută la legare
  target: number; // locul recomandării ales cu „Am ajuns”; −1 niciunul
  help: { at: string; ack: boolean } | null;
}

export interface State {
  phase: Phase;
  scenario: number;
  handover: number;
  step: number; // pașii făcuți de motor
  actions: Action[];
  view: DayView | null;
  facts: Record<number, AlertFacts>; // pe zonă: datele de când alerta a intrat în așteptare
  texts: Record<number, { summary: string; source: Source; recs: Record<string, string> }>;
  ai: 'idle' | 'pending' | 'ai' | 'rules';
  aiNote: string | null;
  without: number[][] | null; // oamenii pe zone, pe pași, în aceeași zi fără FLOW
  livePeak: number[];
  participants: Record<string, Participant>;
  claims: (Claim & { v: number })[];
  log: SimEvent[];
}

export interface Engine {
  day: Day;
  applied: number; // câte acțiuni din jurnal sunt aplicate
}

export type Outcome = { error: string | null };
const ok: Outcome = { error: null };
const fail = (error: string): Outcome => ({ error });

// Reset păstrează participanții, cu vibe-ul lor (03 R16); oamenii lor se aleg din nou la pornire.
export function createState(keep?: Record<string, Participant>): State {
  const participants: Record<string, Participant> = {};
  for (const [pid, p] of Object.entries(keep ?? {})) participants[pid] = { vibe: p.vibe, agent: -1, zone: -1, target: -1, help: null };
  return {
    phase: 'idle',
    scenario: 0,
    handover: DEFAULT_FROM,
    step: 0,
    actions: [],
    view: null,
    facts: {},
    texts: {},
    ai: 'idle',
    aiNote: null,
    without: null,
    livePeak: ZONES.map(() => 0),
    participants,
    claims: [],
    log: [],
  };
}

// ---- Motorul ----

const events = (s: State) => SCENARIOS[s.scenario].events;
export const newDay = (s: State): Day => createDay(SCENARIOS[s.scenario], MODE, DEFAULT_CONFIG, { handover: s.handover });

// Aplică acțiunile neaplicate care au pasul curent al motorului (în ordinea din jurnal); întoarce câte sunt aplicate.
function applyActions(s: State, e: Engine) {
  for (; e.applied < s.actions.length && s.actions[e.applied].at <= e.day.done(); e.applied++) {
    const a = s.actions[e.applied];
    switch (a.kind) {
      case 'approve':
        e.day.approve(a.zone);
        break;
      case 'reject':
        e.day.reject(a.zone);
        break;
      case 'offers':
        e.day.setOffers(a.on);
        break;
      case 'emergency':
        e.day.setEmergency(a.on);
        break;
      case 'go':
        e.day.go(a.agent, a.venue);
        break;
      case 'link': {
        const agent = e.day.link(a.zone);
        const p = s.participants[a.pid];
        if (p) p.agent = agent;
      }
    }
  }
}

// Motorul refăcut din jurnal până la pasul stării, cu acțiunile pasului curent aplicate.
export function replay(s: State): Engine {
  const e: Engine = { day: newDay(s), applied: 0 };
  applyActions(s, e);
  while (e.day.done() < s.step && e.day.next()) applyActions(s, e);
  return e;
}

export const clock = (s: State) => clockOf(Math.max(0, s.phase === 'idle' ? s.handover : s.step - 1));
const minuteNext = (s: State) => DAY.start + s.step * DAY.step;

function logEvent(s: State, text: string) {
  s.log.unshift({ clock: clock(s), text });
  if (s.log.length > 30) s.log.length = 30;
}

const pctOf = (people: number, a: number) => Math.round((people / ZONES[a].cap) * 100);
const seenPct = (v: DayView, a: number) => pctOf(v.zones[a].seen, a);

// Evenimentul în curs sau următorul dintr-o zonă.
function eventIn(s: State, a: number): SimEventDef | null {
  const m = minuteNext(s);
  return (
    events(s)
      .filter((e) => e.end > m && VENUES.some((v) => v.name === e.venue && v.area === a))
      .sort((x, y) => x.start - y.start)[0] ?? null
  );
}

function factsOf(s: State, a: number, before: DayView | null): AlertFacts {
  const d = seenPct(s.view!, a);
  const ev = eventIn(s, a);
  const m = minuteNext(s);
  return {
    zoneId: ZONES[a].id,
    density: d,
    slope: before ? Math.round(((d - seenPct(before, a)) / DAY.step) * 10) / 10 : 0,
    forecast: s.view!.zones[a].fc15,
    eventName: ev?.name ?? null,
    eventTime: ev ? clockOf((ev.start - DAY.start) / DAY.step) : null,
    minutesToEvent: ev ? Math.max(0, ev.start - m) : null,
  };
}

function ruleSummary(f: AlertFacts): string {
  const zone = ZONES.find((z) => z.id === f.zoneId)!.name;
  const ev = f.eventName ? ` ${f.eventName} ${f.minutesToEvent ? `începe la ${f.eventTime}` : 'e în desfășurare'}.` : '';
  return `${zone}: ${f.density}% acum (${f.slope >= 0 ? '+' : ''}${f.slope.toLocaleString('ro-RO')} pp/min), prognoza ${f.forecast}% în 15 minute.${ev}`;
}

// Alertele noi în așteptare: datele, textul pe reguli și jurnalul. Întoarce zonele noi.
function notePending(s: State, before: DayView | null): number[] {
  const had = new Set(before?.pending.map((p) => p.areaIndex) ?? []);
  const fresh = s.view!.pending.map((p) => p.areaIndex).filter((a) => !had.has(a));
  for (const a of fresh) {
    s.facts[a] = factsOf(s, a, before);
    s.texts[a] = { summary: ruleSummary(s.facts[a]), source: 'rules', recs: {} };
    logEvent(s, `Alertă: ${ZONES[a].name}, prognoza ${s.facts[a].forecast}%. Așteaptă decizia.`);
  }
  return fresh;
}

// Un pas al simulării. Întoarce zonele cu alertă nouă în așteptare (pentru AI).
export function tick(s: State, e: Engine): number[] {
  if (s.phase !== 'running') return [];
  applyActions(s, e);
  const before = s.view;
  if (!e.day.next()) {
    finish(s);
    return [];
  }
  s.step = e.day.done();
  s.view = e.day.view();
  s.view.zones.forEach((z, a) => (s.livePeak[a] = Math.max(s.livePeak[a], z.people)));
  for (const al of s.view.alerts) {
    if (al.step !== s.step - 1) continue;
    logEvent(s, `${ZONES[al.areaIndex].name}: ${al.notified} invitații trimise, ${al.followers} oameni urmează sugestia.`);
  }
  const fresh = notePending(s, before);
  if (s.step >= STEPS) finish(s);
  return fresh;
}

function finish(s: State) {
  if (s.phase !== 'running') return;
  s.phase = 'results';
  logEvent(s, 'Simularea s-a încheiat. Rezultatele sunt gata.');
}

// ---- Acțiunile operatorului ----

// Pornirea: ziua și ora preluării. Motorul ajunge singur până acolo; ziua fără FLOW se rulează o dată, pentru rezultate.
export function start(s: State, scenario: number, from: number, engine: () => Engine): Outcome {
  if (s.phase !== 'idle') return fail('Simularea rulează deja.');
  if (!Number.isInteger(scenario) || !SCENARIOS[scenario]) return fail('Zi necunoscută.');
  if (!Number.isInteger(from) || from < 1 || from >= STEPS) return fail('Oră invalidă.');
  Object.assign(s, { phase: 'running', scenario, handover: from, step: from, actions: [], facts: {}, texts: {} });
  s.without = runDay(SCENARIOS[scenario], NO_FLOW, DEFAULT_CONFIG).areaSeries;
  const e = engine();
  s.view = e.day.view();
  s.livePeak = s.view.zones.map((z) => z.people);
  logEvent(s, `Pornit: ${SCENARIOS[scenario].title}. Până la ${clockOf(from)} a decis regula automată; de acum decizi tu.`);
  notePending(s, null);
  return ok;
}

const zoneIndex = (id: unknown) => ZONES.findIndex((z) => z.id === id);
const queued = (s: State, a: number): 'approve' | 'reject' | null => {
  const x = s.actions.find((y) => y.at === s.step && (y.kind === 'approve' || y.kind === 'reject') && y.zone === a);
  return x?.kind === 'approve' || x?.kind === 'reject' ? x.kind : null;
};

export function decide(s: State, zoneId: unknown, approve: boolean): Outcome {
  const a = zoneIndex(zoneId);
  if (s.phase !== 'running') return fail('Simularea nu rulează.');
  if (!s.view?.pending.some((p) => p.areaIndex === a)) return fail('Alerta nu mai așteaptă decizia.');
  if (queued(s, a)) return fail('Decizia e deja dată; se aplică la pasul următor.');
  s.actions.push(approve ? { at: s.step, kind: 'approve', zone: a } : { at: s.step, kind: 'reject', zone: a });
  logEvent(s, `${approve ? 'Aprobat' : 'Respins'}: ${ZONES[a].name}.`);
  return ok;
}

// Comutatoarele: valoarea cerută cel mai recent (motorul o folosește de la pasul următor).
const lastToggle = (s: State, kind: 'offers' | 'emergency', initial: boolean) => {
  for (let i = s.actions.length - 1; i >= 0; i--) {
    const a = s.actions[i];
    if ((a.kind === 'offers' || a.kind === 'emergency') && a.kind === kind) return a.on;
  }
  return initial;
};
export const offersOn = (s: State) => lastToggle(s, 'offers', true);
export const emergencyOn = (s: State) => lastToggle(s, 'emergency', false);

export function setOffers(s: State, on: boolean): Outcome {
  if (s.phase !== 'running') return fail('Simularea nu rulează.');
  if (on && emergencyOn(s)) return fail('Ofertele sunt suspendate în modul urgență.');
  if (offersOn(s) === on) return ok;
  s.actions.push({ at: s.step, kind: 'offers', on });
  logEvent(s, on ? 'Operatorul a pornit ofertele FLOW.' : 'Operatorul a oprit ofertele FLOW.');
  return ok;
}

export function setEmergency(s: State, on: boolean): Outcome {
  if (s.phase !== 'running') return fail('Simularea nu rulează.');
  if (emergencyOn(s) === on) return ok;
  s.actions.push({ at: s.step, kind: 'emergency', on });
  logEvent(s, on ? 'Mod urgență pornit de operator.' : 'Mod urgență oprit.');
  return ok;
}

export function end(s: State): Outcome {
  if (s.phase !== 'running') return fail('Simularea nu rulează.');
  finish(s);
  return ok;
}

// ---- Telefoanele ----

// Participantul se creează la prima cerere; nimic dacă sunt deja 500.
export function participant(s: State, pid: string): Participant | null {
  let p = s.participants[pid];
  if (!p) {
    if (Object.keys(s.participants).length >= MAX_PARTICIPANTS) return null;
    p = s.participants[pid] = { vibe: null, agent: -1, zone: -1, target: -1, help: null };
  }
  return p;
}

const CENTER = zoneIndex('center');
const agentOf = (s: State, p: Participant) => (p.agent < 0 ? null : (s.view?.agents.find((x) => x.agent === p.agent) ?? null));
const myZone = (s: State, p: Participant) => agentOf(s, p)?.area ?? (p.zone >= 0 ? p.zone : CENTER);

// Telefonul primește un om din zona alertei în așteptare (sau a ultimei alerte), altfel din zona cea mai plină.
function linkZone(s: State): number {
  const v = s.view!;
  const last = v.pending.at(-1)?.areaIndex ?? v.alerts.at(-1)?.areaIndex;
  if (last !== undefined) return last;
  let best = 0;
  v.zones.forEach((z, a) => {
    if (z.people / z.cap > v.zones[best].people / v.zones[best].cap) best = a;
  });
  return best;
}

function ensureLinked(s: State, pid: string, p: Participant) {
  if (s.phase !== 'running' || p.agent >= 0 || s.actions.some((a) => a.kind === 'link' && a.pid === pid)) return;
  p.zone = linkZone(s);
  s.actions.push({ at: s.step, kind: 'link', pid, zone: p.zone });
}

export function setVibe(s: State, pid: string, vibe: Vibe): Outcome {
  const p = participant(s, pid);
  if (!p) return fail(TOO_MANY);
  p.vibe = vibe;
  return ok;
}

function posOf(s: State, p: Participant): Point {
  const ag = agentOf(s, p);
  if (!ag) return [ZONES[myZone(s, p)].x, ZONES[myZone(s, p)].y];
  const at = ag.venue >= 0 ? ag.venue : ag.point;
  return at < V ? [VENUES[at].x, VENUES[at].y] : GATE_AT[at - V];
}

// Eticheta unui loc pe telefon: evenimentul în curs (la scene) sau categoria.
function optionOf(s: State, v: number): Option {
  const ven = VENUES[v];
  const m = minuteNext(s);
  const ev = events(s).find((e) => e.venue === ven.name && m >= e.start && m < e.end);
  const hm = (min: number) => clockOf((min - DAY.start) / DAY.step);
  return {
    id: String(v),
    name: ven.name,
    kind: ven.cat === 'scena' ? 'artist' : 'activity',
    zoneId: ZONES[ven.area].id,
    genre: ev ? ev.name : CAT_LABEL[ven.cat],
    vibes: VIBES.filter((x) => VIBE_CATS[x.id].includes(ven.cat)).map((x) => x.id),
    time: ev ? `${hm(ev.start)} – ${hm(ev.end)}` : 'deschis în demo',
  };
}

// Scenele intră doar cu eveniment în curs și fără bilet.
function suits(s: State, v: number, vibe: Vibe): boolean {
  const ven = VENUES[v];
  if (!VIBE_CATS[vibe].includes(ven.cat)) return false;
  if (ven.cat !== 'scena') return true;
  const m = minuteNext(s);
  const ev = events(s);
  return eventPull(ev, ven.name, m) > 0 && !ev.some((e) => e.venue === ven.name && e.ticketShare !== undefined && m >= e.start - 30 && m < e.end);
}

// Cel mai apropiat pe alei dintre locurile potrivite, din zonele date; −1 dacă nu e niciunul.
function nearest(from: number, zones: number[], ok: (v: number) => boolean): number {
  let best = -1;
  for (let v = 0; v < V; v++) {
    if (!zones.includes(VENUES[v].area) || !ok(v)) continue;
    if (best < 0 || NET[from][v] < NET[from][best]) best = v;
  }
  return best;
}

const walkMin = (units: number) => Math.max(1, Math.ceil((units * M_PER_UNIT) / WALK_M_PER_MIN));

// Alerta aprobată încă deschisă (30 de minute) în zona omului.
function openAlert(s: State, p: Participant) {
  const a = myZone(s, p);
  return s.view?.alerts.filter((x) => x.areaIndex === a && s.step <= x.until).at(-1) ?? null;
}

// Recomandarea: din zonele planului aprobat (altfel din zonele libere), pe vibe, cel mai aproape pe alei.
function recFor(s: State, p: Participant): { v: number; explanation: string; source: Source } | null {
  const alert = openAlert(s, p);
  const ag = agentOf(s, p);
  if (!alert || !ag || !p.vibe || emergencyOn(s)) return null;
  const from = ag.venue >= 0 ? ag.venue : ag.point;
  const zones = alert.plan.split.length
    ? alert.plan.split.map((x) => x.id)
    : s.view!.zones.flatMap((z, a) => (z.status === 'liber' && a !== alert.areaIndex ? [a] : []));
  const v = nearest(from, zones, (x) => suits(s, x, p.vibe!));
  if (v < 0) return null;
  const ai = s.texts[alert.areaIndex]?.recs[String(v)];
  if (ai) return { v, explanation: ai, source: 'ai' };
  const o = optionOf(s, v);
  const explanation = `${o.name}: ${o.genre}. La ${ZONES[VENUES[v].area].name}, zonă liberă acum, la ${walkMin(NET[from][v])} min de mers.`;
  return { v, explanation, source: 'rules' };
}

const statusIn = (s: State, a: number): Status => s.view?.zones[a].status ?? 'liber';

// Oferta: standul cu ofertă activă cel mai apropiat (sau cel cu codul tău).
function dealVenue(s: State, pid: string, p: Participant): number {
  const mine = s.claims.find((c) => c.participantId === pid);
  if (mine) return mine.v;
  const ag = agentOf(s, p);
  if (!ag || !s.view) return -1;
  const from = ag.venue >= 0 ? ag.venue : ag.point;
  const on = new Set(s.view.deals.map((d) => d.venue));
  return nearest(from, ZONES.map((_, a) => a), (v) => on.has(v));
}

function gateFor(s: State, p: Participant, v: number) {
  const offer = !offersOn(s) || v < 0 ? 'off' : 'active';
  return dealGate(offer, v < 0 ? 'liber' : statusIn(s, VENUES[v].area), statusIn(s, myZone(s, p)), emergencyOn(s));
}

export function claim(s: State, pid: string): { claim: Claim } | { error: string } {
  const p = participant(s, pid);
  if (!p) return { error: TOO_MANY };
  const mine = s.claims.find((c) => c.participantId === pid);
  if (mine) return { claim: mine };
  const v = dealVenue(s, pid, p);
  const gate = gateFor(s, p, v);
  if (!gate.ok) return { error: gate.reason! };
  let code: string;
  do {
    code = 'FLOW-' + Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
  } while (s.claims.some((c) => c.code === code));
  const c = { code, participantId: pid, venue: VENUES[v].name, claimedAt: clock(s), v };
  s.claims.push(c);
  logEvent(s, `Cod revendicat: ${code} (${c.venue}).`);
  return { claim: c };
}

// „Am ajuns”: omul din simulare pornește spre loc la pasul următor, prin același cod de mers, coadă și cumpărare.
export function arrive(s: State, pid: string, target: 'rec' | 'deal'): Outcome {
  const p = participant(s, pid);
  if (!p) return fail(TOO_MANY);
  if (p.agent < 0) return fail('Telefonul nu are încă un om în simulare.');
  if (target === 'deal') {
    const c = s.claims.find((x) => x.participantId === pid);
    if (!c) return fail('Nu ai un cod revendicat.');
    if (!c.scannedAt) {
      c.scannedAt = clock(s);
      s.actions.push({ at: s.step, kind: 'go', agent: p.agent, venue: c.v });
      logEvent(s, `Cod scanat la stand: ${c.code}.`);
    }
    return ok;
  }
  const rec = recFor(s, p);
  if (!rec) return fail('Nu ai o recomandare activă.');
  if (p.target === rec.v && s.actions.some((a) => a.kind === 'go' && a.agent === p.agent && a.at === s.step)) return ok;
  p.target = rec.v;
  s.actions.push({ at: s.step, kind: 'go', agent: p.agent, venue: rec.v });
  return ok;
}

// Cererea de ajutor merge oricând, fără aprobare, și în modul urgență (03 R10).
export function setHelp(s: State, pid: string, on: boolean): Outcome {
  const p = participant(s, pid);
  if (!p) return fail(TOO_MANY);
  if (on && !p.help) {
    p.help = { at: clock(s), ack: false };
    logEvent(s, `Cerere de ajutor din ${ZONES[myZone(s, p)].name}.`);
  } else if (!on && p.help) {
    p.help = null;
    logEvent(s, 'Un participant și-a anulat cererea de ajutor.');
  }
  return ok;
}

export function ackHelp(s: State, pid: string): Outcome {
  const p = s.participants[pid];
  if (!p?.help) return fail('Cererea nu mai există.');
  p.help.ack = true;
  logEvent(s, `Operatorul a preluat cererea de ajutor din ${ZONES[myZone(s, p)].name}.`);
  return ok;
}

// ---- Vederile ----

export function zoneStates(s: State): ZoneState[] {
  return ZONES.map((z, a) => {
    const v = s.view?.zones[a];
    if (!v) return { id: z.id, density: 0, people: 0, status: 'liber', trend: 'flat', forecast: 0 };
    const density = pctOf(v.seen, a);
    return {
      id: z.id,
      density,
      people: v.people,
      status: v.status,
      trend: v.fc15 > density + 2 ? 'up' : v.fc15 < density - 2 ? 'down' : 'flat',
      forecast: v.fc15,
    };
  });
}

function results(s: State): Results | null {
  if (s.phase !== 'results' || !s.view || !s.without) return null;
  const from = s.handover - 1;
  const zones = new Set([
    ...s.view.alerts.filter((a) => a.step >= s.handover).map((a) => a.areaIndex),
    ...s.actions.flatMap((a) => (a.kind === 'reject' ? [a.zone] : [])),
  ]);
  const without = (a: number) => Math.max(...s.without!.slice(from, s.step).map((r) => r[a]));
  return {
    from: clockOf(from),
    to: clock(s),
    rows: [...zones].sort((x, y) => x - y).map((a) => ({ zoneId: ZONES[a].id, with: pctOf(s.livePeak[a], a), without: pctOf(without(a), a) })),
    approved: s.view.alerts.filter((a) => a.step >= s.handover).length,
    rejected: s.actions.filter((a) => a.kind === 'reject').length,
    claimed: s.claims.length,
    scanned: s.claims.filter((c) => c.scannedAt).length,
    followed: Object.values(s.participants).filter((p) => p.target >= 0).length,
  };
}

// Vederea participantului: mesajul și recomandarea doar după aprobarea operatorului (03 R1). Planul nu pleacă.
export function publicView(s: State, pid: string): PublicState | null {
  const p = participant(s, pid);
  if (!p) return null;
  ensureLinked(s, pid, p);
  const zone = myZone(s, p);
  const ag = agentOf(s, p);
  const emergency = emergencyOn(s);
  const alert = openAlert(s, p);
  const rec = recFor(s, p);
  const option = rec ? optionOf(s, rec.v) : null;
  const here = posOf(s, p);
  const mine = s.claims.find((c) => c.participantId === pid) ?? null;
  const dv = dealVenue(s, pid, p);
  const gate = gateFor(s, p, dv);
  const help = p.help ? helpRoute(ZONES[zone].id) : null;
  const toVenue = (v: number) => routeFrom(here, ZONES[zone].id, [VENUES[v].x, VENUES[v].y], ZONES[VENUES[v].area].id);
  return {
    simulated: true,
    phase: s.phase,
    clock: clock(s),
    scenario: s.scenario,
    zones: zoneStates(s),
    me: {
      zoneId: ZONES[zone].id,
      vibe: p.vibe,
      help: p.help && help ? { ...p.help, ...help } : null,
      linked: !!ag,
      arrived: ag && p.target >= 0 && ag.venue === p.target ? VENUES[p.target].name : null,
    },
    emergency: emergency ? EMERGENCY_MESSAGE : null,
    message: alert && !emergency ? publicMessage(ZONES[zone].name) : null,
    rec: rec && option ? { option, explanation: rec.explanation, source: rec.source, route: toVenue(rec.v) } : null,
    noAlternative: !!alert && !emergency && !!p.vibe && !!ag && !rec,
    deal: emergency
      ? null
      : {
          sponsor: dv >= 0 ? VENUES[dv].name : '',
          title: MODE.jackpot ? 'Jackpot: premiu de la sponsor' : `-${Math.round(DEFAULT_CONFIG.discount * 100)}% cu FLOW`,
          zoneId: dv >= 0 ? ZONES[VENUES[dv].area].id : ZONES[zone].id,
          canClaim: gate.ok && !mine,
          reason: mine ? null : dv < 0 ? 'Nicio ofertă activă acum.' : gate.reason,
          claim: mine,
          route: mine ? toVenue(mine.v) : null,
        },
    results: results(s),
  };
}

export function opsView(s: State, publicUrl: string): OpsState {
  const v = s.view;
  const fromStep = (a: { plan: { split: { id: number; share: number }[] } }) => a.plan.split.map((x) => ({ id: ZONES[x.id].id, share: x.share }));
  return {
    simulated: true,
    phase: s.phase,
    clock: clock(s),
    scenario: s.scenario,
    handover: clockOf(s.handover),
    zones: zoneStates(s),
    emergency: emergencyOn(s),
    offers: offersOn(s),
    pending: (s.phase === 'running' ? (v?.pending ?? []) : []).map((x) => {
      const t = s.texts[x.areaIndex];
      return {
        facts: s.facts[x.areaIndex] ?? factsOf(s, x.areaIndex, null),
        since: clockOf(x.since),
        summary: t?.summary ?? '',
        source: t?.source ?? 'rules',
        queued: queued(s, x.areaIndex),
      };
    }),
    sent: (v?.alerts ?? [])
      .filter((a) => a.step >= s.handover)
      .slice(-8)
      .reverse()
      .map((a) => ({
        zoneId: ZONES[a.areaIndex].id,
        at: a.at,
        plan: { ...a.plan, split: fromStep(a) },
        notified: a.notified,
        followers: a.followers,
        open: s.step <= a.until,
      })),
    ai: s.ai,
    aiNote: s.aiNote,
    deals: (v?.deals ?? []).map((d) => ({ venue: VENUES[d.venue].name, zoneId: ZONES[VENUES[d.venue].area].id, codes: d.codes })),
    claims: s.claims.map(({ v: _v, ...c }) => c),
    participants: Object.keys(s.participants).length,
    phones: v?.agents.length ?? 0,
    help: Object.entries(s.participants).flatMap(([pid, p]) =>
      p.help ? [{ pid, zoneId: ZONES[myZone(s, p)].id, at: p.help.at, ack: p.help.ack, point: helpRoute(ZONES[myZone(s, p)].id).point }] : [],
    ),
    results: results(s),
    log: s.log,
    publicUrl,
  };
}

// ---- AI-ul (13): formulează rezumatul alertei și explicațiile, pe locurile alese de reguli ----

// Locul din zonă cel mai apropiat de centrul ei: de acolo se măsoară drumurile pentru AI.
const ANCHOR = ZONES.map((z, a) => {
  let best = -1;
  for (let v = 0; v < V; v++) {
    if (VENUES[v].area !== a) continue;
    if (best < 0 || Math.hypot(VENUES[v].x - z.x, VENUES[v].y - z.y) < Math.hypot(VENUES[best].x - z.x, VENUES[best].y - z.y)) best = v;
  }
  return best;
});

export function aiRequest(s: State, a: number) {
  const free = s.view!.zones.flatMap((z, b) => (z.status === 'liber' && b !== a ? [b] : []));
  const from = ANCHOR[a];
  const ids = new Set<number>();
  if (from >= 0) {
    for (const vibe of VIBES) {
      const v = nearest(from, free, (x) => suits(s, x, vibe.id));
      if (v >= 0) ids.add(v);
    }
  }
  const options = [...ids].map((v) => ({ ...optionOf(s, v), zoneName: ZONES[VENUES[v].area].name, walkMin: walkMin(NET[from][v]) }));
  return { zone: a, epochStep: s.step, input: { facts: s.facts[a], zoneName: ZONES[a].name, vibes: VIBES, options } };
}

export function applyAi(s: State, a: number, out: { summary: string; recs: { optionId: string; explanation: string }[] }, allowed: string[]) {
  if (!s.texts[a]) return;
  s.texts[a] = {
    summary: out.summary,
    source: 'ai',
    recs: Object.fromEntries(out.recs.filter((r) => allowed.includes(r.optionId)).map((r) => [r.optionId, r.explanation])),
  };
  s.ai = 'ai';
}

export function failAi(s: State, reason: string) {
  s.ai = 'rules';
  s.aiNote = reason;
}
