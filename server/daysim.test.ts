// Testele simulării pe zile (15 a7) și vectorii zilelor din kit (date/vectori/), pe modelul implicit
// (REALISM și STYLES pornite).
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, NET, clampConfig, compareDays, runAll, runDay, type DayResult, type SimRun } from './daysim';
import { nextStatus, statusOf } from '../shared/rules';
import type { Status } from '../shared/types';
import { firstDiff, vectorCsv as csv, vectorJson as json, zileDay } from './vectori-zile';
import { ALL_SCENARIOS, AREAS, AREA_M2, DAY, DAYS, HEADLINER, PERSONAS, SCENARIOS, STYLE_LIST, VENUES, capFromM2, clockOf, eventPull, walkSpeed } from '../shared/world';

const NO_FLOW = { flow: false, deals: false, jackpot: false };
const FLOW_ONLY = { flow: true, deals: false, jackpot: false };
const DEALS = { flow: true, deals: true, jackpot: false };
const SMALL = { ...DEFAULT_CONFIG, people: 6000 };
const small = runDay(SCENARIOS[0], NO_FLOW, SMALL);
// Zilele la mărime reală, cu setările implicite, calculate o singură dată (scenariul k = 0…3 și modul).
const memo = new Map<string, DayResult>();
const fullDay = (k: number, mode: { flow: boolean; deals: boolean; jackpot: boolean }) => {
  const key = `${k} ${mode.flow} ${mode.deals} ${mode.jackpot}`;
  if (!memo.has(key)) memo.set(key, runDay([...SCENARIOS, HEADLINER][k], mode));
  return memo.get(key)!;
};
const fullDays = () => [0, 1, 2, 3].map((k) => fullDay(k, NO_FLOW));

// Rezultatul comparat cu vectorii, fără seriile de coadă,
// care nu sunt în JSON-uri.
const sameAsKpiJson = (day: DayResult, ref: any) => {
  expect(day.kpi).toEqual(ref.kpi);
  expect(day.areas).toEqual(ref.areas);
  expect(day.byPersona).toEqual(ref.byPersona);
  expect(day.byStyle).toEqual(ref.byStyle);
  const { queue, ...entry } = day.realism!.entry;
  expect({ ...day.realism, entry }).toEqual(ref.realism);
  if (ref.exit) {
    const { queue: q, ...exit } = day.exit;
    expect(exit).toEqual(ref.exit);
  }
  if (ref.dosing) expect(day.dosing).toEqual(ref.dosing);
  if (ref.precizie) expect(day.est!.precision).toEqual(ref.precizie);
  if (ref.alerte) expect(day.alerts).toEqual(ref.alerte);
};

describe('vectorii zilelor cu FLOW (modelul implicit)', () => {
  it('ziua mică cu FLOW și reduceri, pas cu pas, cu indicatorii și alertele', () => {
    const day = runDay(SCENARIOS[0], DEALS, SMALL);
    expect(firstDiff(day, csv('zi-6000-festival-cu-flow.csv'))).toBeNull();
    sameAsKpiJson(day, json('zi-6000-festival-cu-flow-kpi.json'));
  });

  it('ziua 4 la mărime reală, pas cu pas, cu toate alertele', () => {
    const day = fullDay(0, DEALS);
    expect(firstDiff(day, csv('zi-100000-festival-cu-flow.csv'))).toBeNull();
    sameAsKpiJson(day, json('zi-100000-festival-cu-flow-kpi.json'));
  }, 120_000);
});

describe('vectorii zilelor fără FLOW (modelul implicit)', () => {
  it('ziua mică (6.000, festival) pas cu pas și indicatorii', () => {
    expect(firstDiff(small, csv('zi-6000-festival-fara-flow.csv'))).toBeNull();
    sameAsKpiJson(small, json('zi-6000-festival-fara-flow-kpi.json'));
  });

  it('ziua 1 la mărime reală pas cu pas și indicatorii', () => {
    const day = fullDays()[0];
    expect(firstDiff(day, csv('zi-100000-festival-fara-flow.csv'))).toBeNull();
    sameAsKpiJson(day, json('zi-100000-festival-fara-flow-kpi.json'));
  }, 120_000);

  it('zile.md: cele 16 zile (4 scenarii × fără FLOW, cu reduceri, fără oferte, cu Jackpot)', () => {
    const modes = [
      '{"flow":false,"deals":false}',
      '{"flow":true,"deals":true}',
      '{"flow":true,"deals":false}',
      '{"flow":true,"deals":true,"jackpot":true}',
    ];
    const cases = ['festival', 'promenada', 'rock', 'headliner'].flatMap((id, k) => modes.map((m) => ({ id, k, m })));
    for (const { id, k, m } of cases) {
      const mode = { jackpot: false, ...JSON.parse(m) };
      const day = fullDay(k, mode);
      const { line, steps, people } = zileDay(`${id} · ${m}`);
      const tag = `${id} ${m}`;
      expect(day.kpi, tag).toEqual(JSON.parse(line.kpi));
      if (mode.flow) {
        expect(day.dosing, tag).toEqual(JSON.parse(line.dozare));
        expect(day.est!.precision, tag).toEqual(JSON.parse(line.precizie));
        expect(day.alerts.slice(0, 5), tag).toEqual(JSON.parse(line['primele 5 alerte']));
        expect(day.forecast, tag).toBeUndefined();
      } else expect(day.forecast, tag).toEqual(JSON.parse(line.prognoza));
      const zones = day.areas.map((a) => `${a.id} ${a.peak}% ${a.peakAt} ${a.minAglomerat}/${a.minFoarte}`).join(', ');
      expect(zones, tag).toBe(line['zone (vârf %, ora, min aglomerat, min foarte)']);
      expect(steps.map((s) => `${clockOf(s)}: ${day.areaSeries[s].join(' ')}`), tag).toEqual(people);
      expect(steps.map((s) => day.revenueSeries[s]).join(' '), tag).toBe(line['vânzări cumulate la aceiași pași']);
      expect(day.events.map((e) => `${e.name} ${e.peak}`).join(', '), tag).toBe(line.evenimente);
      const { queue, ...exit } = day.exit;
      expect(exit, tag).toEqual(JSON.parse(line['ieșirea']));
      const { queue: q, ...entry } = day.realism!.entry;
      expect({ ...day.realism, entry }, tag).toEqual(JSON.parse(line.realism));
      expect(day.byStyle, tag).toEqual(JSON.parse(line.stiluri));
      expect(day.byPersona, tag).toEqual(JSON.parse(line['personalități']));
    }
  }, 300_000);
});

describe('câmpurile fără vectori în kit', () => {
  it('standurile și categoriile se adună la indicatori; intervalele evenimentelor', () => {
    const day = fullDays()[0];
    const sum = (xs: { [k: string]: number | string }[], k: string) => xs.reduce((t, x) => t + (x[k] as number), 0);
    for (const xs of [day.venues, day.byCat]) {
      expect(sum(xs, 'transactions')).toBe(day.kpi.transactions);
      expect(sum(xs, 'lost')).toBe(day.kpi.lostSales);
      expect(Math.abs(sum(xs, 'revenue') - day.kpi.revenue)).toBeLessThanOrEqual(xs.length / 2);
      expect(sum(xs, 'visits')).toBeGreaterThan(day.kpi.transactions);
    }
    expect(day.events.map((e) => e.time)).toEqual(['16:00 – 03:00', '22:30 – 00:30', '22:00 – 23:00', '22:00 – 00:00']);
  }, 120_000);
});

describe('simularea pe zile (15 a7)', () => {
  it('32. aceeași configurație → aceiași indicatori', () => {
    expect(runDay(SCENARIOS[0], NO_FLOW, SMALL).kpi).toEqual(small.kpi);
  });

  it('34. suma oamenilor pe zone ≤ public la fiecare pas, iar maximul sumei = vârful de prezenți', () => {
    const sums = small.areaSeries.map((r) => r.reduce((t, x) => t + x, 0));
    for (const s of sums) expect(s).toBeLessThanOrEqual(SMALL.people);
    expect(Math.max(...sums)).toBe(small.kpi.peakPresent);
  });

  it('35. cheltuiala medie pe personalitate ≤ bugetul ei × 1,4', () => {
    small.byPersona.forEach((p, k) => expect(p.avgSpend).toBeLessThanOrEqual(PERSONAS[k].budget * 1.4));
  });

  it('39. senzori fără zgomot = adevăr; precizia {0, 100, 0, 0}; pe adevăr nu există estimare', () => {
    const noiseless = runDay(SCENARIOS[0], FLOW_ONLY, { ...SMALL, sensorNoise: 0 });
    const onTruth = runDay(SCENARIOS[0], FLOW_ONLY, { ...SMALL, estimator: 'adevar' });
    expect(noiseless.kpi).toEqual(onTruth.kpi);
    expect(noiseless.areaSeries).toEqual(onTruth.areaSeries);
    expect(noiseless.alerts).toEqual(onTruth.alerts);
    const { mape, coverage, falseAlerts, missedAlerts } = noiseless.est!.precision;
    expect({ mape, coverage, falseAlerts, missedAlerts }).toEqual({ mape: 0, coverage: 100, falseAlerts: 0, missedAlerts: 0 });
    expect(onTruth.est).toBeUndefined();
    // La mărime reală există alerte, deci se verifică și umbra pe adevăr și potrivirea la ±2 pași.
    const big0 = runDay(SCENARIOS[0], FLOW_ONLY, { ...DEFAULT_CONFIG, sensorNoise: 0 });
    const bigTruth = runDay(SCENARIOS[0], FLOW_ONLY, { ...DEFAULT_CONFIG, estimator: 'adevar' });
    expect(big0.alerts.length).toBeGreaterThan(0);
    expect(big0.alerts).toEqual(bigTruth.alerts);
    expect(big0.est!.precision).toEqual({ mape: 0, coverage: 100, falseAlerts: 0, missedAlerts: 0, truthAlerts: big0.alerts.length });
  }, 120_000);

  it('40. estimarea există doar cu FLOW pe senzori; suma estimărilor ≈ suma adevărului', () => {
    expect(small.est).toBeUndefined();
    const day = runDay(SCENARIOS[0], FLOW_ONLY, SMALL);
    expect(day.est!.series).toHaveLength(day.areaSeries.length);
    day.est!.series.forEach((zones, s) => {
      const est = zones.reduce((t, z) => t + z[0], 0);
      const truth = day.areaSeries[s].reduce((t, x) => t + x, 0);
      expect(Math.abs(est - truth)).toBeLessThanOrEqual(0.5 * AREAS.length);
    });
  });

  it('46. prognoza se măsoară doar în ziua fără FLOW; ETA-ul alertelor e multiplu de 5 și ≤ 15', () => {
    const base = fullDays()[0];
    const f = base.forecast!;
    expect(f.crossings).toBeGreaterThan(0);
    expect(f.crossings).toBe(base.kpi.crossings);
    expect(f.rules).toHaveLength(4);
    for (const r of f.rules) {
      expect(r.missed).toBeLessThanOrEqual(f.crossings);
      expect(r.falseAlerts).toBeLessThanOrEqual(r.alerts);
      if (r.missed < f.crossings) expect(r.lead).toBeGreaterThanOrEqual(5);
      expect(r.lead).toBeLessThanOrEqual(30);
    }
    const withFlow = fullDay(0, FLOW_ONLY);
    expect(withFlow.forecast).toBeUndefined();
    expect(withFlow.alerts.length).toBeGreaterThan(0);
    for (const a of withFlow.alerts) {
      if (a.etaMin === null) continue;
      expect(a.etaMin % 5).toBe(0);
      expect(a.etaMin).toBeLessThanOrEqual(15);
    }
  }, 120_000);

  it('42. baza înghețată: vânzările zilelor fără FLOW la setările implicite', () => {
    expect(fullDays().map((d) => d.kpi.revenue)).toEqual([10623499, 12018002, 10979799, 10506432]);
  }, 120_000);

  it('50. viteza de mers', () => {
    expect(walkSpeed(0)).toBe(75);
    expect(walkSpeed(0.1)).toBeCloseTo(75, 4);
    const v = [0.1, 0.5, 1, 2, 3, 4].map(walkSpeed);
    v.slice(1).forEach((x, k) => expect(x).toBeLessThan(v[k]));
    expect(walkSpeed(2) / 60).toBeGreaterThan(0.5);
    expect(walkSpeed(2) / 60).toBeLessThan(0.75);
    expect(walkSpeed(10)).toBeGreaterThan(0);
  });

  it('51. (cu REALISM) capacitatea Center Stage = capacitatea din suprafață; toate > 0', () => {
    expect(AREAS.find((a) => a.id === 'center')!.cap).toBe(capFromM2(AREA_M2.center, 'scena'));
    for (const a of AREAS) expect(a.cap).toBeGreaterThan(0);
  });

  it('52. (cu REALISM) intrarea, cozile la standuri, toaletele, densitățile', () => {
    const r = small.realism!;
    expect(r.entry.perStep).toBe(1000);
    expect(r.entry.entered + r.entry.neverIn).toBe(SMALL.people);
    r.entry.queue.forEach((q, s) => {
      if (s > 0) for (let g = 0; g < 2; g++) expect(r.entry.queue[s - 1][g] - q[g]).toBeLessThanOrEqual(1000);
    });
    expect(r.venues.balked).toBe(small.kpi.lostSales);
    expect(r.venues.joined).toBe(small.kpi.transactions);
    expect(r.toilets.trips).toBeGreaterThan(0);
    expect(r.venues.avgWaitMin).toBeGreaterThanOrEqual(0);
    expect(r.toilets.avgWaitMin).toBeGreaterThanOrEqual(0);
    expect(r.density).toHaveLength(14);
    for (const d of r.density) expect(d.peakPerM2).toBeGreaterThanOrEqual(0);
  });

  it('53. (cu REALISM) distanțele pe alei între standuri: ≥ linia dreaptă, simetrice, ocolul median între 1,1 și 1,6', () => {
    const ratios: number[] = [];
    for (let i = 0; i < VENUES.length; i++) {
      for (let j = 0; j < VENUES.length; j++) {
        const line = Math.hypot(VENUES[i].x - VENUES[j].x, VENUES[i].y - VENUES[j].y);
        expect(NET[i][j]).toBeGreaterThanOrEqual(line - 1e-6);
        expect(NET[i][j]).toBeCloseTo(NET[j][i], 9);
        if (i < j && line > 50) ratios.push(NET[i][j] / line);
      }
    }
    ratios.sort((a, b) => a - b);
    const median = ratios[Math.floor(ratios.length / 2)];
    expect(median).toBeGreaterThan(1.1);
    expect(median).toBeLessThan(1.6);
  });

  it('54. (cu STYLES) stilurile: toate prezente, economul cheltuie cel mai puțin; la promenadă grăbitul renunță mai des', () => {
    const by = small.byStyle!;
    expect(by).toHaveLength(10);
    expect(by.reduce((t, s) => t + s.people, 0)).toBe(SMALL.people);
    for (const s of by) expect(s.people).toBeGreaterThan(0);
    const econom = by.find((s) => s.id === 'econom')!;
    for (const s of by) expect(econom.avgSpend).toBeLessThanOrEqual(s.avgSpend);

    const prom = fullDays()[1].byStyle!;
    const rateOf = (id: string) => {
      const s = prom.find((x) => x.id === id)!;
      return s.balked / s.people;
    };
    expect(prom.find((x) => x.id === 'grabit')!.balked).toBeGreaterThan(0);
    expect(rateOf('produs')).toBeLessThan(rateOf('grabit'));
    expect(STYLE_LIST.map((s) => s.id)).toEqual(by.map((s) => s.id));
  }, 120_000);
});

const ADOPT0 = { ...SMALL, adoption: 0 };
const noAlerts = (d: DayResult) => ({ ...d.kpi, alerts: 0 });

describe('simularea pe zile (15 a7): FLOW în simulare, rulările', () => {
  it('33. adopție 0: ziua cu FLOW și oferte = ziua fără FLOW', () => {
    const base = runDay(SCENARIOS[0], NO_FLOW, ADOPT0);
    const flow = runDay(SCENARIOS[0], DEALS, ADOPT0);
    expect(noAlerts(flow)).toEqual(noAlerts(base));
    expect(flow.areaSeries).toEqual(base.areaSeries);
  });

  it('36. ofertele folosite: 0 fără FLOW și fără oferte; costul reducerilor = prețul întreg − încasat (± 2 lei)', () => {
    expect(small.kpi.dealsRedeemed).toBe(0);
    expect(runDay(SCENARIOS[0], FLOW_ONLY, SMALL).kpi.dealsRedeemed).toBe(0);
    const k = runDay(SCENARIOS[0], DEALS, SMALL).kpi;
    expect(Math.abs(k.discountCost - (k.gross - k.revenue))).toBeLessThanOrEqual(2);
  });

  it('37. comparația pune fiecare rând bun la plusuri și restul la minusuri', () => {
    const c = compareDays(fullDay(0, NO_FLOW), fullDay(0, DEALS), fullDay(0, FLOW_ONLY));
    expect(c.plus.length).toBeGreaterThan(0);
    expect(c.minus.length).toBeGreaterThan(0);
    for (const x of c.plus) expect(x.good).toBe(true);
    for (const x of c.minus) expect(x.good).toBe(false);
  }, 120_000);

  it('38. setările din browser sunt aduse în limite', () => {
    const c = clampConfig({
      people: 9e9,
      adoption: -3,
      discount: 7,
      seed: NaN,
      mix: [0, 0, 0, 0, 0, 0],
      estimator: 'oracol',
      sensorNoise: 9,
      exitShare: 3,
      exitLaneM: 0,
      stayAccept: 0.9,
      offers: 'tombola',
      jackpotUplift: 9,
      prizeCost: -1,
      prizesPerDay: 1e9,
    });
    expect(c).toMatchObject({
      people: 150000,
      adoption: 0,
      discount: 0.5,
      seed: 2027,
      mix: DEFAULT_CONFIG.mix,
      estimator: 'senzori',
      sensorNoise: 2,
      exitShare: 1,
      exitLaneM: 1,
      stayAccept: 0.4,
      offers: 'reducere',
      jackpotUplift: 2,
      prizeCost: 0,
      prizesPerDay: 20000,
    });
    expect(clampConfig({ estimator: 'adevar' }).estimator).toBe('adevar');
    expect(clampConfig(null)).toEqual(DEFAULT_CONFIG);
  });

  it('41. la mărime reală: dozarea și sugestiile alertelor', () => {
    const day = fullDay(0, DEALS);
    let followers = 0;
    for (const a of day.alerts) {
      expect(a.notified).toBeLessThanOrEqual(a.plan.notify);
      expect(a.followers).toBeLessThanOrEqual(a.notified);
      expect(a.plan.split.map((x) => x.id)).not.toContain(a.areaIndex);
      const m = DAY.start + a.step * DAY.step;
      for (const { id } of a.plan.split) {
        const ok = VENUES.some((v) => v.area === id && (v.cat !== 'scena' || eventPull(SCENARIOS[0].events, v.name, m) > 0));
        expect(ok, `${a.at} ${id}`).toBe(true);
      }
      followers += a.followers;
    }
    expect(followers).toBe(day.dosing!.followers);
    expect(day.dosing!.moved).toBeGreaterThan(0);
    expect(day.dosing!.moved).toBeLessThanOrEqual(day.dosing!.followers);
    expect(fullDay(0, NO_FLOW).dosing).toBeUndefined();
  }, 120_000);

  it('43. ieșirea: valul doar la headliner; adopție 0 → ziua 8 = ziua 7; coada; culoarul de 1 m', () => {
    const head = runDay(HEADLINER, NO_FLOW, SMALL);
    expect(head.exit.wave!.leavers).toBeGreaterThan(0);
    expect(small.exit.wave).toBeUndefined();
    const head0 = runDay(HEADLINER, DEALS, ADOPT0);
    expect(noAlerts(head0)).toEqual(noAlerts(head));
    expect(head0.exit.queue).toEqual(head.exit.queue);
    const flow = runDay(SCENARIOS[0], DEALS, SMALL);
    expect(flow.exit.stay.offered).toBe(0);
    const perStep = flow.exit.capPerMin * 5;
    flow.exit.queue.forEach((q, s) => {
      if (s > 0) for (let g = 0; g < 2; g++) expect(flow.exit.queue[s - 1][g] - q[g]).toBeLessThanOrEqual(perStep + 1);
    });
    expect(flow.exit.queue[flow.exit.queue.length - 1]).toEqual([0, 0]);
    // La 6.000 de oameni coada nu trece de 10 minute (820 la 1 m) înainte de 02:30, deci aici e mărimea reală.
    const narrow = runDay(SCENARIOS[0], DEALS, { ...DEFAULT_CONFIG, exitLaneM: 1 });
    expect(narrow.exit.stay.offered).toBeGreaterThan(0);
    expect(narrow.exit.stay.accepted).toBeLessThanOrEqual(narrow.exit.stay.offered);
  }, 120_000);

  it('44. Jackpot cu 300 de premii, la mărime reală', () => {
    const JACK = { flow: true, deals: true, jackpot: true };
    const cfg = { ...DEFAULT_CONFIG, prizesPerDay: 300 };
    const day = runDay(SCENARIOS[0], JACK, cfg);
    expect(day.jackpot).toBe(true);
    expect(day.kpi).toMatchObject({ discountCost: 0, prizes: 300, prizeCost: 1500 });
    const none = runDay(SCENARIOS[0], JACK, { ...cfg, adoption: 0 });
    expect(noAlerts(none)).toEqual(noAlerts(fullDay(0, NO_FLOW)));
    expect(fullDay(0, DEALS).kpi.prizes).toBe(0);
  }, 120_000);

  it('45. așteptările: doar cu FLOW, doar food și cafe, o valoare pe pas, întregi între 2 și 31', () => {
    expect(small.waits).toBeUndefined();
    const day = fullDay(0, DEALS);
    const w = day.waits!;
    expect(w.venues).toEqual(VENUES.filter((v) => v.cat === 'food' || v.cat === 'cafe').map((v) => v.id));
    expect(w.series).toHaveLength(day.areaSeries.length);
    let over2 = false;
    for (const row of w.series) {
      expect(row).toHaveLength(w.venues.length);
      for (const x of row) {
        expect(Number.isInteger(x)).toBe(true);
        expect(x).toBeGreaterThanOrEqual(2);
        expect(x).toBeLessThanOrEqual(31);
        if (x > 2) over2 = true;
      }
    }
    expect(over2).toBe(true);
  }, 120_000);

  it('47. la mărime reală: baza are minute „Foarte aglomerat”; FLOW are alerte, oferte folosite și mai puțină aglomerație; adopție 0 → identic', () => {
    const base = fullDay(0, NO_FLOW);
    const flow = fullDay(0, DEALS);
    expect(base.areas.some((a) => a.minFoarte > 0)).toBe(true);
    expect(flow.kpi.alerts).toBeGreaterThan(0);
    expect(flow.kpi.dealsRedeemed).toBeGreaterThan(0);
    expect(flow.kpi.crowdedPersonMin).toBeLessThan(base.kpi.crowdedPersonMin);
    const none = runDay(SCENARIOS[0], DEALS, { ...DEFAULT_CONFIG, adoption: 0 });
    expect(noAlerts(none)).toEqual(noAlerts(base));
  }, 120_000);

  it('48. starea publicată cu marja 10 și cu marja 0', () => {
    const series = [55, 61, 58, 52, 49, 86, 80, 74, 55, 49];
    const run = (margin: number) => {
      let s: Status = 'liber';
      return series.map((d) => (s = nextStatus(s, d, margin)));
    };
    expect(run(10)).toEqual(['liber', 'aglomerat', 'aglomerat', 'aglomerat', 'liber', 'foarte', 'foarte', 'aglomerat', 'aglomerat', 'liber']);
    expect(run(0)).toEqual(series.map(statusOf));
  });

  it('49. mai multe rulări (3.000 de oameni, 3 rulări)', async () => {
    let first: SimRun | null = null;
    const run = await runAll({ ...DEFAULT_CONFIG, people: 3000, runs: 3 }, (r) => {
      first = JSON.parse(JSON.stringify(r));
    });
    expect(first).not.toBeNull();
    expect(first!.spread.every((s) => s.runs === 1)).toBe(true);
    for (const r of [first!, run]) {
      expect(r.days.map((d) => `${d.scenario.id} ${d.flow}`)).toEqual(
        DAYS.map((d) => `${ALL_SCENARIOS[d.scenario].id} ${d.flow}`),
      );
      expect(r.compare).toHaveLength(4);
      expect(r.offers).toHaveLength(4);
    }
    for (const group of [run.spread, run.precision!, run.dosing, run.forecast, run.exit, run.offers]) {
      expect(group).toHaveLength(4);
      for (const s of group) {
        expect(s.runs).toBe(3);
        for (const row of s.rows) {
          expect(row.min).toBeLessThanOrEqual(row.mean);
          expect(row.mean).toBeLessThanOrEqual(row.max);
        }
      }
    }
  }, 120_000);
});

describe('comparația față de descrierile vizual/hud-02 (ziua 4) și hud-03 (ziua 8)', () => {
  const rows = (xs: { label: string; without: string; with: string; delta: string }[]) => xs.map((x) => [x.label, x.without, x.with, x.delta]);
  const common = {
    plusTop: [
      ['Minute „Foarte aglomerat”, toate zonele', '770 min', '580 min', '-190 min (-24,7%)'],
      ['Persoane-minute în zone foarte aglomerate', '6.979.875', '4.943.055', '-2.036.820 (-29,2%)'],
      ['Drumuri făcute degeaba (zonă plină)', '51.987', '17.214', '-34.773 (-66,9%)'],
    ],
    publics: [
      ['Public la Galaxia Festival (vârf)', '19.725', '19.428', '-297 (-1,5%)'],
      ['Public la Irina Rimes (vârf)', '17.409', '16.935', '-474 (-2,7%)'],
      ['Public la Iuly Neamțu (vârf)', '3.017', '3.003', '-14 (-0,5%)'],
    ],
  };

  it('festival (ziua 4)', () => {
    const c = compareDays(fullDay(0, NO_FLOW), fullDay(0, DEALS), fullDay(0, FLOW_ONLY));
    expect(rows(c.plus)).toEqual([
      ...common.plusTop,
      ['Vârful cozii la porțile de ieșire', '2.507', '2.397', '-110 (-4,4%)'],
      ['Așteptarea maximă la ieșire', '7,6 min', '7,3 min', '-0,3 min (-3,9%)'],
      ['Minute-persoană la coadă la ieșire', '20.235', '19.755', '-480 (-2,4%)'],
      ['Vânzări încasate', '10.623.499 lei', '10.635.526 lei', '+12.027 lei (+0,1%)'],
      ['Vânzări fără reducere (prețul întreg)', '10.623.499 lei', '10.756.133 lei', '+132.634 lei (+1,2%)'],
      ['Tranzacții', '295.462', '301.104', '+5.642 (+1,9%)'],
      ['Mers pe jos, medie pe persoană', '1.408 m', '1.382 m', '-26 m (-1,8%)'],
    ]);
    expect(rows(c.minus)).toEqual([
      ['Treceri peste 85% (o zonă devine „Foarte aglomerat”)', '6', '7', '+1 (+16,7%)'],
      ['Vânzări pierdute la coadă', '5.031', '9.401', '+4.370 (+86,9%)'],
      ...common.publics,
      ['Reduceri acordate prin FLOW Deals', '0 lei', '120.606 lei', '20.857 oferte folosite'],
      ['Locuri care au vândut mai puțin', '—', '59 din 121', 'cel mai mult: Internet Cafe: Aryo Gaming / No Name Lounge'],
    ]);
    expect(c.winners).toEqual([
      { name: 'Pleșcavița', delta: 17337 },
      { name: 'Hype Play', delta: 16177 },
      { name: 'Galactic Popcorn', delta: 13010 },
      { name: 'Boutique Sweet', delta: 12753 },
      { name: 'La Bâlci', delta: 11848 },
    ]);
    expect(c.losers).toEqual([
      { name: 'Internet Cafe: Aryo Gaming / No Name Lounge', delta: -21034 },
      { name: 'Soundwaves Tattoo', delta: -20660 },
      { name: 'Domeniile Mitroi', delta: -20144 },
      { name: 'Roata Panoramică', delta: -14660 },
      { name: 'Maws Shop', delta: -12697 },
    ]);
    expect(c.chain).toEqual({ without: 10623499, flowNoDeals: 10578720, flow: 10635526, steeringPct: -0.4 });
    expect(c.dealsEffect.revenuePct).toBe(0.5);
  }, 120_000);

  it('seara cu headliner (ziua 8)', () => {
    const c = compareDays(fullDay(3, NO_FLOW), fullDay(3, DEALS), fullDay(3, FLOW_ONLY));
    expect(rows(c.plus)).toEqual([
      ...common.plusTop,
      ['Minute-persoană la coadă la ieșire', '16.085', '9.035', '-7.050 (-43,8%)'],
      ['Vânzări încasate', '10.506.432 lei', '10.511.812 lei', '+5.380 lei (+0,1%)'],
      ['Vânzări fără reducere (prețul întreg)', '10.506.432 lei', '10.625.994 lei', '+119.562 lei (+1,1%)'],
      ['Tranzacții', '291.512', '297.197', '+5.685 (+2%)'],
      ['Mers pe jos, medie pe persoană', '1.389 m', '1.364 m', '-25 m (-1,8%)'],
    ]);
    expect(rows(c.minus)).toEqual([
      ['Treceri peste 85% (o zonă devine „Foarte aglomerat”)', '6', '7', '+1 (+16,7%)'],
      ['Vârful cozii la porțile de ieșire', '1.153', '1.250', '+97 (+8,4%)'],
      ['Așteptarea maximă la ieșire', '3,5 min', '3,8 min', '+0,3 min (+8,6%)'],
      ['Vânzări în ora de după headliner (de la 00:30)', '335.419 lei', '335.047 lei', '-372 lei (-0,1%)'],
      ['Vânzări pierdute la coadă', '5.031', '9.401', '+4.370 (+86,9%)'],
      ...common.publics,
      ['Reduceri acordate prin FLOW Deals', '0 lei', '114.182 lei', '19.964 oferte folosite'],
      ['Locuri care au vândut mai puțin', '—', '58 din 121', 'cel mai mult: Internet Cafe: Aryo Gaming / No Name Lounge'],
    ]);
    expect(c.winners.map((w) => w.delta)).toEqual([17022, 16273, 12870, 11843, 11713]);
    expect(c.losers.map((w) => w.delta)).toEqual([-20958, -20547, -18785, -14635, -12697]);
  }, 120_000);
});
