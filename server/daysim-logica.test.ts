// Logica din laborator (pachetul FLOW-logica v1): pe sămânța 2027, cu 100.000 de oameni, fiecare variantă dă exact cifrele
// din date/vectori/logica-v3/ (copiate neschimbate din pachet); cu opțiunile oprite, zilele rămân cele de azi.
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, runDay, type DayResult, type SimConfig } from './daysim';
import { ALL_SCENARIOS } from '../shared/world';
import { vectorJson } from './vectori-zile';
import { MODES_2027 } from '../src/sim/labModes';
import { ALERT_EXCESS_2027, alertExcess } from '../src/sim/labAlerts';

interface Row {
  scenario: string;
  variant: string;
  crowdedPersonMin: number;
  balked: number;
  revenue: number;
  [k: string]: unknown;
}
const rows = (f: string): Row[] => vectorJson(`logica-v3/${f}`).rows;

const B2: Partial<SimConfig> = { sameCategoryBonus: 2 };
const FILTER: Partial<SimConfig> = { ...B2, venueWaitFilter: 0.5 };
const FIXES: Partial<SimConfig> = { redirectFixes: true };
// Numele variantelor din vectori → setările aplicației (A = fără FLOW; restul = cu FLOW și oferte, ca zilele 4–6 și 8).
const VARIANTS: Record<string, Partial<SimConfig>> = {
  A: {},
  B: {},
  'B-sameCategoryOff': { sameCategory: false },
  'F210C-b2': B2,
  'F210AC-t0.5-b2': FILTER,
  'b2+ABC': { ...B2, ...FIXES },
  'F210AC-t0.5-b2+ABC': { ...FILTER, ...FIXES },
  'FINAL+F': { ...FILTER, ...FIXES, targetAvoidForecast: true },
};

// O zi se calculează o singură dată pe fișier (testele o refolosesc).
const memo = new Map<string, DayResult>();
function day(scenario: string, variant: string): DayResult {
  const key = `${scenario}|${variant}`;
  if (!memo.has(key)) {
    const sc = ALL_SCENARIOS.find((s) => s.id === scenario)!;
    const flow = variant !== 'A';
    memo.set(key, runDay(sc, { flow, deals: flow, jackpot: false }, { ...DEFAULT_CONFIG, ...VARIANTS[variant] }));
  }
  return memo.get(key)!;
}
const kpi = (d: DayResult) => [d.kpi.crowdedPersonMin, d.realism!.venues.balked, d.kpi.revenue];
const T = 120_000;

describe('logica v3: opțiunile', () => {
  it('toate sunt oprite implicit; sămânța 2027 și 100.000 de oameni sunt cele implicite', () => {
    expect([DEFAULT_CONFIG.sameCategoryBonus, DEFAULT_CONFIG.venueWaitFilter]).toEqual([null, null]);
    expect([DEFAULT_CONFIG.redirectFixes, DEFAULT_CONFIG.targetAvoidForecast]).toEqual([false, false]);
    expect([DEFAULT_CONFIG.seed, DEFAULT_CONFIG.people]).toEqual([2027, 100000]);
  });
});

describe('01 · aceeași categorie devine bonus β = 2 (vectors-2027.json)', () => {
  it('tabelul celor 3 moduri din raport are exact cifrele vectorilor', () => {
    const pick = (r: Row) => [r.scenario, r.variant, r.label, r.crowdedPersonMin, r.balked, r.revenue];
    expect(MODES_2027.map((r) => pick(r as Row))).toEqual(rows('vectors-2027.json').map(pick));
  });
  for (const r of rows('vectors-2027.json')) {
    it(`${r.scenario} ${r.variant}`, () => expect(kpi(day(r.scenario, r.variant))).toEqual([r.crowdedPersonMin, r.balked, r.revenue]), T);
  }
});

describe('07 · filtrul pe coada standului, θ = 0,5, peste β = 2 (vectors-filtru-2027.json)', () => {
  for (const r of rows('vectors-filtru-2027.json')) {
    it(`${r.scenario} ${r.variant}`, () => {
      const d = day(r.scenario, r.variant);
      expect([...kpi(d), d.altHiddenByQueue]).toEqual([r.crowdedPersonMin, r.balked, r.revenue, r.altHiddenByQueue]);
    }, T);
  }
});

describe('08 · corecturile planului de alertă F213A/B/C (vectors-final-2027.json)', () => {
  for (const r of rows('vectors-final-2027.json')) {
    it(`${r.scenario} ${r.variant}`, () => {
      const d = day(r.scenario, r.variant);
      const sent = d.alerts.reduce((t, x) => t + x.notified, 0);
      const cut = d.alerts.reduce((t, x) => t + x.plan.notify - x.notified, 0);
      const rates = d.alerts.map((x) => x.planRate);
      expect([...kpi(d), sent, cut, d.altHiddenByQueue ?? 0, rates[0], rates[rates.length - 1], d.alerts.length]).toEqual([
        r.crowdedPersonMin,
        r.balked,
        r.revenue,
        r.notificationsSent,
        r.notificationsCutByList,
        r.altHiddenByQueue,
        r.plannerRateFirst,
        r.plannerRateLast,
        r.alerts,
      ]);
    }, T);
  }
});

describe('09 · prognoza în decizie, peste 01 + 07 + 08 (vectors-fc-2027.json)', () => {
  for (const r of rows('vectors-fc-2027.json')) {
    it(`${r.scenario} ${r.variant}`, () => {
      const d = day(r.scenario, r.variant);
      const avoided = d.alerts.reduce((t, x) => t + (x.avoided?.length ?? 0), 0);
      expect([...kpi(d), avoided]).toEqual([r.crowdedPersonMin, r.balked, r.revenue, r.targetsAvoidedForecast]);
    }, T);
  }
});

describe('excesul în zonă cu / fără alertă (EXP-215-R208, festival 2027)', () => {
  const cfg = { seed: DEFAULT_CONFIG.seed, people: DEFAULT_CONFIG.people };
  for (const v of Object.keys(ALERT_EXCESS_2027)) {
    it(`rândurile ${v} sunt exact alertele zilei din aplicație`, () => {
      const map = alertExcess(day('festival', v), cfg);
      expect(map && [...map.keys()]).toEqual(ALERT_EXCESS_2027[v].map((r) => r[0]));
    }, T);
  }
  it('pentru altă zi (bonusul singur) nu se arată nimic', () => expect(alertExcess(day('festival', 'F210C-b2'), cfg)).toBeNull(), T);
});

describe('02 · timpul real la coadă = queuePersonMin / joined (asteptare-2027.json)', () => {
  for (const r of vectorJson('logica-v3/asteptare-2027.json').rows as Row[]) {
    it(`${r.scenario} ${r.variant}`, () => {
      const v = day(r.scenario, r.variant).realism!.venues;
      expect([v.queuePersonMin, v.joined, v.avgWaitMin]).toEqual([r.queuePersonMin, r.joined, r.entryEstimateMin]);
      expect(Math.round((v.queuePersonMin / v.joined) * 1e4) / 1e4).toBe(r.littleFromReportFieldsMin);
    }, T);
  }
});
