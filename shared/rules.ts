// Regulile mici (06 §2–§7) și textele pe reguli (12 §S2).
import type {
  AlertFacts,
  OfferStatus,
  Option,
  RedirectPlan,
  Status,
  Trend,
  Vibe,
  ZoneId,
  ZoneState,
} from './types';

// Praguri DEMO: procente dintr-o capacitate simulată, nu limite reale.
export const THRESHOLDS = { aglomerat: 60, foarte: 85 };

export const STATUS_LABEL: Record<Status, string> = {
  liber: 'Liber',
  aglomerat: 'Aglomerat',
  foarte: 'Foarte aglomerat',
};

export function statusOf(density: number): Status {
  if (density >= THRESHOLDS.foarte) return 'foarte';
  if (density >= THRESHOLDS.aglomerat) return 'aglomerat';
  return 'liber';
}

const RANK: Record<Status, number> = { liber: 0, aglomerat: 1, foarte: 2 };

// Starea publicată cu histerezis: urcă imediat, coboară pas cu pas sub prag minus marjă.
export function nextStatus(prev: Status, density: number, margin: number): Status {
  const raw = statusOf(density);
  if (RANK[raw] >= RANK[prev]) return raw;
  let s = prev;
  if (s === 'foarte' && density < THRESHOLDS.foarte - margin) s = 'aglomerat';
  if (s === 'aglomerat' && density < THRESHOLDS.aglomerat - margin) s = 'liber';
  return s;
}

// Nivelul Fruin (doar afișare), oameni/m².
export function fruinOf(perM2: number): 'A' | 'B' | 'C' | 'D' | 'E' | 'F' {
  if (perM2 < 0.31) return 'A';
  if (perM2 < 0.43) return 'B';
  if (perM2 < 0.72) return 'C';
  if (perM2 < 1.08) return 'D';
  if (perM2 < 2.17) return 'E';
  return 'F';
}

// Istoricul are o valoare pe minut simulat.
export function slopeOf(history: number[]): number {
  const n = history.length;
  return n < 3 ? 0 : (history[n - 1] - history[n - 3]) / 2;
}

export function trendOf(history: number[]): Trend {
  const s = slopeOf(history);
  return s > 0.4 ? 'up' : s < -0.4 ? 'down' : 'flat';
}

export function forecast10(history: number[]): number {
  if (history.length === 0) return 0;
  const v = Math.round(history[history.length - 1] + slopeOf(history) * 10);
  return Math.max(0, Math.min(100, v));
}

// Opțiunile din zone „Liber”, altele decât zona de care se îndepărtează publicul.
export function eligibleOptions(options: Option[], zones: ZoneState[], awayFrom: ZoneId): Option[] {
  const free = new Set(zones.filter((z) => z.status === 'liber').map((z) => z.id));
  return options.filter((o) => o.zoneId !== awayFrom && free.has(o.zoneId));
}

export function pickByRules(eligible: Option[], vibe: Vibe): Option | null {
  return eligible.find((o) => o.vibes.includes(vibe)) ?? null;
}

export function ruleExplanation(option: Option, zoneName: string, minutes: number): string {
  return `${option.name}: ${option.genre}. La ${zoneName}, zonă liberă acum, la ${minutes} min de mers.`;
}

// Regula ofertei: verificările în ordinea asta, primul care se potrivește decide.
export function dealGate(
  offer: OfferStatus,
  standStatus: Status,
  myStatus: Status,
  emergency: boolean,
): { ok: boolean; reason: string | null } {
  if (emergency) return { ok: false, reason: 'Ofertele sunt suspendate.' };
  if (myStatus === 'foarte') {
    return { ok: false, reason: 'Ești într-o zonă foarte aglomerată. Aici nu afișăm oferte.' };
  }
  if (offer === 'paused_auto' || (offer === 'active' && standStatus !== 'liber')) {
    return { ok: false, reason: 'Oferta s-a oprit: zona standului s-a aglomerat.' };
  }
  if (offer === 'off') return { ok: false, reason: 'Nicio ofertă activă acum.' };
  return { ok: true, reason: null };
}

// Planul alertei, „câți anunțăm” (O4). Constantele demo-ului live.
export const REDIRECT = { followRate: 0.25, target: 85, maxZones: 3 };

export interface RedirectInput<Id> {
  cap: number;
  now: number;
  forecast: number;
  target: number;
  followRate: number;
  reachable: number;
  free: { id: Id; room: number; dist: number }[];
}

export function planRedirect<Id>(i: RedirectInput<Id>): RedirectPlan<Id> {
  const over = Math.max(i.now, i.forecast) - (i.cap * i.target) / 100;
  const move = over >= 0 ? Math.floor(over) + 1 : 0;
  const near = i.free
    .filter((z) => z.room > 0)
    .sort((a, b) => a.dist - b.dist)
    .slice(0, REDIRECT.maxZones);
  const room = near.reduce((s, z) => s + z.room, 0);
  if (move === 0) return { move: 0, notify: 0, capped: null, split: [] };
  const want = Math.ceil(move / i.followRate);
  const roomCap = Math.floor(room / i.followRate);
  const notify = Math.max(0, Math.min(want, Math.floor(i.reachable), roomCap));
  const capped = notify >= want ? null : i.reachable <= roomCap ? 'aplicatie' : 'loc';
  const split = notify > 0 ? near.map((z) => ({ id: z.id, share: z.room / room })) : [];
  return { move, notify, capped, split };
}

// Rotunjirea „~”: la sute de la 1.000 în sus, la zeci de la 100, altfel la unități; format ro-RO.
export function approx(n: number): string {
  const step = n >= 1000 ? 100 : n >= 100 ? 10 : 1;
  return (Math.round(n / step) * step).toLocaleString('ro-RO');
}

export function redirectSummary<Id>(
  plan: RedirectPlan<Id>,
  target: number,
  nameOf: (id: Id) => string = String,
): string {
  if (plan.move === 0) return `Prognoza e sub ${target}%: nu trimitem sugestii.`;
  if (plan.notify === 0) {
    return plan.capped === 'aplicatie'
      ? `~${approx(plan.move)} de redirecționat, dar nimeni din zonă nu are aplicația.`
      : `~${approx(plan.move)} de redirecționat, dar nu e nicio zonă liberă în apropiere: nu trimitem sugestii.`;
  }
  const parts = plan.split
    .map((s) => ({ name: nameOf(s.id), pct: Math.round(s.share * 100) }))
    .filter((s) => s.pct > 0)
    .map((s) => `${s.name} ${s.pct}%`);
  const cap =
    plan.capped === 'aplicatie'
      ? ' Atât se poate: prea puțini au aplicația în zonă.'
      : plan.capped === 'loc'
        ? ' Atât se poate: e puțin loc liber în zonele din jur.'
        : '';
  return `~${approx(plan.move)} de redirecționat → sugestie trimisă la ~${approx(plan.notify)}, împărțită: ${parts.join(', ')}.${cap}`;
}

// Rezumatul pe reguli; aceleași cifre le primește și AI-ul. Numerele ca în JavaScript.
export function trendSummary(facts: AlertFacts, zoneName: string): string {
  return `Fluxul spre ${zoneName} crește cu ${facts.slope} pp/min: ${facts.density}% acum, estimare ${facts.forecast10}% în 10 minute. ${facts.eventName} începe la ${facts.eventTime}, peste ${facts.minutesToEvent} min.`;
}
