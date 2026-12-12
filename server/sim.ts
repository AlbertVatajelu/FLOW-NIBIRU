// Starea și regulile demo-ului live (07; 05 §1; textele: 12 §S).
import {
  APP_SHARE,
  EMERGENCY_MESSAGE,
  EVENT,
  HOT_ZONE,
  OPTIONS,
  PHASES,
  PHASE_INFO,
  PUBLIC_MESSAGE,
  SPONSOR,
  VIBES,
  ZONES,
  helpRoute,
  routeBetween,
  zoneById,
} from '../shared/fixture';
import {
  REDIRECT,
  dealGate,
  eligibleOptions,
  forecast10,
  pickByRules,
  planRedirect,
  ruleExplanation,
  slopeOf,
  statusOf,
  trendOf,
  trendSummary,
} from '../shared/rules';
import type {
  Alert,
  Claim,
  Offer,
  OpsState,
  Option,
  Phase,
  PublicState,
  Rec,
  Results,
  SimEvent,
  Vibe,
  ZoneId,
  ZoneState,
} from '../shared/types';

export const MAX_PARTICIPANTS = 500;
// Peste 500 de participanți: „Participant invalid.” la stare, acest mesaj la acțiuni (10b §1.3).
const TOO_MANY = 'Prea mulți participanți în demo.';
const PEAK_WITHOUT = 91;
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export interface Participant {
  vibe: Vibe | null;
  zoneId: ZoneId;
  followed: boolean;
  help: { at: string; ack: boolean } | null;
}

export interface State {
  phase: Phase;
  emergency: boolean;
  density: Record<ZoneId, number>;
  history: Record<ZoneId, number[]>;
  alert: Alert | null;
  ai: 'idle' | 'pending' | 'ai' | 'rules';
  aiNote: string | null;
  recs: Partial<Record<Vibe, Rec>>;
  offer: Offer;
  claims: Claim[];
  participants: Map<string, Participant>;
  peak: number;
  log: SimEvent[];
}

export type Outcome = { error: string | null };
const ok: Outcome = { error: null };
const fail = (error: string): Outcome => ({ error });

const atLeast = (phase: Phase, min: Phase) => PHASES.indexOf(phase) >= PHASES.indexOf(min);
const clockOf = (s: State) => PHASE_INFO[s.phase].clock;
const minuteOf = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));

// Țintele fazei: regulile se aplică în ordine, fiecare suprascrie ce atinge (07 §2).
export function targets(s: State): Record<ZoneId, number> {
  const t: Record<ZoneId, number> = { center: 42, arena: 48, beraria: 30, parc: 35, planete: 20, partners: 25, gate: 30 };
  const approved = s.alert?.decision === 'approved';
  if (atLeast(s.phase, 'inflow')) Object.assign(t, { center: 80, gate: 45, arena: 52 });
  if (atLeast(s.phase, 'redirect')) t.partners = 56;
  if (s.alert?.decision === 'rejected') t.center = 91;
  if (approved && atLeast(s.phase, 'redirect')) Object.assign(t, { center: 76, beraria: 44, parc: 46, planete: 32, arena: 55 });
  if (atLeast(s.phase, 'partners_busy')) t.partners = 71;
  if (s.phase === 'results') Object.assign(t, { center: approved ? 68 : 88, gate: 35 });
  return t;
}

// Reset păstrează participanții, cu vibe-ul lor, în Center Stage (03 R16).
export function createState(keep?: Map<string, Participant>): State {
  const s: State = {
    phase: 'idle',
    emergency: false,
    density: {} as Record<ZoneId, number>,
    history: {} as Record<ZoneId, number[]>,
    alert: null,
    ai: 'idle',
    aiNote: null,
    recs: {},
    offer: { status: 'off' },
    claims: [],
    participants: new Map(),
    peak: 0,
    log: [],
  };
  const base = targets(s);
  for (const z of ZONES) {
    s.density[z.id] = base[z.id];
    s.history[z.id] = [base[z.id]];
  }
  s.peak = s.density[HOT_ZONE];
  for (const [pid, p] of keep ?? []) {
    s.participants.set(pid, { vibe: p.vibe, zoneId: HOT_ZONE, followed: false, help: null });
  }
  return s;
}

function logEvent(s: State, text: string) {
  s.log.unshift({ clock: clockOf(s), text });
  if (s.log.length > 30) s.log.length = 30;
}

// Istoricul păstrează ultimele 30 de valori; vârful la Center Stage se actualizează.
function record(s: State) {
  for (const z of ZONES) {
    const h = s.history[z.id];
    h.push(s.density[z.id]);
    if (h.length > 30) h.shift();
  }
  s.peak = Math.max(s.peak, s.density[HOT_ZONE]);
}

export function zoneStates(s: State): ZoneState[] {
  return ZONES.map((z) => {
    const density = Math.round(s.density[z.id]);
    return {
      id: z.id,
      density,
      status: statusOf(density),
      trend: trendOf(s.history[z.id]),
      forecast10: forecast10(s.history[z.id]),
    };
  });
}

const statusIn = (s: State, id: ZoneId) => statusOf(Math.round(s.density[id]));
const peopleIn = (s: State, id: ZoneId) => Math.round((zoneById(id).cap * s.density[id]) / 100);

// În demo-ul live, eligibile sunt doar opțiunile cu traseu aprobat din Center Stage.
export function currentEligible(s: State): Option[] {
  return eligibleOptions(OPTIONS, zoneStates(s), HOT_ZONE).filter((o) => routeBetween(HOT_ZONE, o.zoneId));
}

function ruleRec(eligible: Option[], vibe: Vibe): Rec | null {
  const o = pickByRules(eligible, vibe);
  if (!o) return null;
  const min = routeBetween(HOT_ZONE, o.zoneId)!.walkMin;
  return { vibe, optionId: o.id, explanation: ruleExplanation(o, zoneById(o.zoneId).name, min), source: 'rules' };
}

function createAlert(s: State) {
  const h = s.history[HOT_ZONE];
  const density = Math.round(s.density[HOT_ZONE]);
  const facts = {
    zoneId: HOT_ZONE,
    density,
    slope: slopeOf(h),
    forecast10: forecast10(h),
    eventName: EVENT.name,
    eventTime: EVENT.time,
    minutesToEvent: EVENT.minute - minuteOf(clockOf(s)),
  };
  const eligible = currentEligible(s);
  const cap = zoneById(HOT_ZONE).cap;
  const now = Math.round((cap * density) / 100);
  const freeIds = [...new Set(eligible.map((o) => o.zoneId))];
  const plan = planRedirect({
    cap,
    now,
    forecast: (cap * facts.forecast10) / 100,
    target: REDIRECT.target,
    followRate: REDIRECT.followRate,
    reachable: Math.round(now * APP_SHARE),
    free: freeIds.map((id) => ({
      id,
      room: Math.floor((zoneById(id).cap * 60) / 100) - peopleIn(s, id),
      dist: routeBetween(HOT_ZONE, id)!.walkMin,
    })),
  });
  s.alert = {
    facts,
    summary: trendSummary(facts, zoneById(HOT_ZONE).name),
    source: 'rules',
    decision: 'pending',
    publicMessage: PUBLIC_MESSAGE,
    plan,
  };
  s.recs = {};
  for (const v of VIBES) {
    const r = ruleRec(eligible, v.id);
    if (r) s.recs[v.id] = r;
  }
  logEvent(s, `Alertă: estimare ${facts.forecast10}% la Center Stage în 10 minute.`);
}

// Un pas al buclei (o secundă reală = un minut simulat). Întoarce adevărat dacă tocmai a creat alerta.
export function tick(s: State): boolean {
  if (s.phase === 'idle') return false;
  const t = targets(s);
  for (const z of ZONES) {
    const d = s.density[z.id];
    s.density[z.id] = d + Math.max(-2, Math.min(2, t[z.id] - d));
  }
  record(s);
  if (s.offer.status === 'active' && statusIn(s, SPONSOR.zoneId) !== 'liber') {
    s.offer = { status: 'paused_auto', pausedReason: 'Zona Partenerilor a trecut de pragul „Liber”.' };
    logEvent(s, 'FLOW a oprit oferta pentru utilizatorii noi: zona standului s-a aglomerat.');
  }
  if (!s.alert && statusIn(s, HOT_ZONE) !== 'liber' && statusOf(forecast10(s.history[HOT_ZONE])) === 'foarte') {
    createAlert(s);
    return true;
  }
  return false;
}

// Trecerea la faza următoare: densitățile sar la ținta fazei curente, ca fiecare fază să pornească din același punct.
function advance(s: State) {
  const t = targets(s);
  for (const z of ZONES) s.density[z.id] = t[z.id];
  record(s);
  record(s);
  s.phase = PHASES[PHASES.indexOf(s.phase) + 1];
  logEvent(s, PHASE_INFO[s.phase].label);
}

export function start(s: State): Outcome {
  if (s.phase !== 'idle') return fail('Simularea rulează deja.');
  advance(s);
  return ok;
}

export function next(s: State): Outcome {
  if (s.phase === 'idle') return fail('Apasă „Pornește simularea”.');
  if (s.phase === 'results') return fail('Scenariul s-a încheiat. Apasă „Reset”.');
  if (s.phase === 'inflow' && !s.alert) return fail('Așteaptă alerta.');
  if (s.alert?.decision === 'pending') return fail('Decide întâi alerta: Aprobă sau Respinge.');
  advance(s);
  return ok;
}

export function decide(s: State, approve: boolean): Outcome {
  if (!s.alert) return fail('Nu există nicio alertă.');
  if (s.alert.decision === 'approved') return fail('Alerta este deja aprobată.');
  if (!approve) {
    s.alert.decision = 'rejected';
    logEvent(s, 'Operatorul a respins recomandarea.');
    return ok;
  }
  s.alert.decision = 'approved';
  logEvent(s, 'Operatorul a aprobat mesajul și traseele.');
  // Din inflow trece imediat în redirect, fără salt de densitate și fără adăugări în istoric.
  if (s.phase === 'inflow') {
    s.phase = 'redirect';
    logEvent(s, PHASE_INFO.redirect.label);
  }
  return ok;
}

export function setOffer(s: State, on: boolean): Outcome {
  if (!on) {
    s.offer = { status: 'off' };
    logEvent(s, 'Operatorul a oprit oferta.');
    return ok;
  }
  if (s.emergency) return fail('Ofertele sunt suspendate în modul urgență.');
  if (statusIn(s, SPONSOR.zoneId) !== 'liber') return fail('Oferta nu poate porni: zona standului nu este „Liber”.');
  s.offer = { status: 'active' };
  logEvent(s, 'Operatorul a pornit oferta ZEST Bar.');
  return ok;
}

export function setEmergency(s: State, on: boolean): Outcome {
  if (s.emergency === on) return ok;
  s.emergency = on;
  if (on && s.offer.status === 'active') s.offer = { status: 'off' };
  logEvent(s, on ? 'Mod urgență pornit de operator.' : 'Mod urgență oprit.');
  return ok;
}

// Participantul se creează la prima cerere; nimic dacă sunt deja 500.
export function participant(s: State, pid: string): Participant | null {
  let p = s.participants.get(pid);
  if (!p) {
    if (s.participants.size >= MAX_PARTICIPANTS) return null;
    p = { vibe: null, zoneId: HOT_ZONE, followed: false, help: null };
    s.participants.set(pid, p);
  }
  return p;
}

export function setVibe(s: State, pid: string, vibe: Vibe): Outcome {
  const p = participant(s, pid);
  if (!p) return fail(TOO_MANY);
  p.vibe = vibe;
  return ok;
}

const claimOf = (s: State, pid: string) => s.claims.find((c) => c.participantId === pid) ?? null;

export function claim(s: State, pid: string): { claim: Claim } | { error: string } {
  const p = participant(s, pid);
  if (!p) return { error: TOO_MANY };
  const mine = claimOf(s, pid);
  if (mine) return { claim: mine };
  const gate = dealGate(s.offer.status, statusIn(s, SPONSOR.zoneId), statusIn(s, p.zoneId), s.emergency);
  if (!gate.ok) return { error: gate.reason! };
  let code: string;
  do {
    code = 'ZEST-' + Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
  } while (s.claims.some((c) => c.code === code));
  const c: Claim = { code, participantId: pid, claimedAt: clockOf(s) };
  s.claims.push(c);
  logEvent(s, `Cod revendicat: ${code}.`);
  return { claim: c };
}

// Recomandarea servită: cea stocată pentru vibe, dacă opțiunea ei e încă eligibilă; altfel cea pe reguli de acum.
export function recFor(s: State, p: Participant): Rec | null {
  if (!p.vibe) return null;
  const eligible = currentEligible(s);
  const stored = s.recs[p.vibe];
  if (stored && eligible.some((o) => o.id === stored.optionId)) return stored;
  return ruleRec(eligible, p.vibe);
}

const recOpen = (s: State, p: Participant) =>
  s.alert?.decision === 'approved' && !s.emergency && p.zoneId === HOT_ZONE && p.vibe !== null;

export function arrive(s: State, pid: string, target: 'rec' | 'deal'): Outcome {
  const p = participant(s, pid);
  if (!p) return fail(TOO_MANY);
  if (target === 'deal') {
    const c = claimOf(s, pid);
    if (!c) return fail('Nu ai un cod revendicat.');
    p.zoneId = SPONSOR.zoneId;
    if (!c.scannedAt) {
      c.scannedAt = clockOf(s);
      logEvent(s, `Cod scanat la stand: ${c.code}.`);
    }
    return ok;
  }
  const rec = recOpen(s, p) ? recFor(s, p) : null;
  if (!rec) return fail('Nu ai o recomandare activă.');
  p.zoneId = OPTIONS.find((o) => o.id === rec.optionId)!.zoneId;
  p.followed = true;
  return ok;
}

// Cererea de ajutor merge în orice fază, fără aprobare, și în Mod urgență (03 R10).
export function setHelp(s: State, pid: string, on: boolean): Outcome {
  const p = participant(s, pid);
  if (!p) return fail(TOO_MANY);
  if (on && !p.help) {
    p.help = { at: clockOf(s), ack: false };
    logEvent(s, `Cerere de ajutor din ${zoneById(p.zoneId).name}.`);
  } else if (!on && p.help) {
    p.help = null;
    logEvent(s, 'Un participant și-a anulat cererea de ajutor.');
  }
  return ok;
}

export function ackHelp(s: State, pid: string): Outcome {
  const p = s.participants.get(pid);
  if (!p?.help) return fail('Cererea nu mai există.');
  p.help.ack = true;
  logEvent(s, `Operatorul a preluat cererea de ajutor din ${zoneById(p.zoneId).name}.`);
  return ok;
}

function results(s: State): Results | null {
  if (s.phase !== 'results' || !s.alert) return null;
  return {
    decision: s.alert.decision,
    peakWith: s.peak,
    peakWithout: PEAK_WITHOUT,
    claimed: s.claims.length,
    scanned: s.claims.filter((c) => c.scannedAt).length,
    followed: [...s.participants.values()].filter((p) => p.followed).length,
  };
}

// Vederea participantului: poarta de aprobare e aici, pe server (03 R1). Planul nu pleacă niciodată.
export function publicView(s: State, pid: string): PublicState | null {
  const p = participant(s, pid);
  if (!p) return null;
  const approved = s.alert?.decision === 'approved';
  const open = recOpen(s, p);
  const rec = open ? recFor(s, p) : null;
  const option = rec ? OPTIONS.find((o) => o.id === rec.optionId)! : null;
  const mine = claimOf(s, pid);
  const gate = dealGate(s.offer.status, statusIn(s, SPONSOR.zoneId), statusIn(s, p.zoneId), s.emergency);
  const help = p.help ? helpRoute(p.zoneId) : null;
  return {
    simulated: true,
    phase: s.phase,
    clock: clockOf(s),
    zones: zoneStates(s),
    me: { zoneId: p.zoneId, vibe: p.vibe, help: p.help && help ? { ...p.help, ...help } : null },
    emergency: s.emergency ? EMERGENCY_MESSAGE : null,
    message: approved && !s.emergency ? s.alert!.publicMessage : null,
    rec:
      rec && option
        ? { option, explanation: rec.explanation, source: rec.source, route: routeBetween(HOT_ZONE, option.zoneId)! }
        : null,
    noAlternative: open && !rec,
    deal: s.emergency
      ? null
      : {
          sponsor: SPONSOR.name,
          title: SPONSOR.title,
          zoneId: SPONSOR.zoneId,
          canClaim: gate.ok && !mine,
          reason: mine ? null : gate.reason,
          claim: mine,
          route: mine ? routeBetween(p.zoneId, SPONSOR.zoneId) : null,
        },
    results: results(s),
  };
}

export function opsView(s: State, publicUrl: string): OpsState {
  return {
    simulated: true,
    phase: s.phase,
    clock: clockOf(s),
    zones: zoneStates(s),
    emergency: s.emergency,
    alert: s.alert,
    ai: s.ai,
    aiNote: s.aiNote,
    recs: VIBES.flatMap((v) => s.recs[v.id] ?? []),
    offer: s.offer,
    claims: s.claims,
    participants: s.participants.size,
    help: [...s.participants].flatMap(([pid, p]) =>
      p.help ? [{ pid, zoneId: p.zoneId, at: p.help.at, ack: p.help.ack, point: helpRoute(p.zoneId).point }] : [],
    ),
    results: results(s),
    log: s.log,
    publicUrl,
  };
}
