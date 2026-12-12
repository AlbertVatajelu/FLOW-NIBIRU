// Vectorii de verificare din kit (date/vectori/functii.md) și lumea simulării față de CSV-urile din date/
// (copiate în scripts/data/), toleranță zero. Sunt în plus față de cele 54 de teste din 15 (a).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rnd } from './rnd';
import { attraction } from './forecast';
import { createEstimator } from './estimator';
import { observe, type Truth } from './sensors';
import {
  ALL_SCENARIOS,
  AREAS,
  AREA_M2,
  CATS,
  CAT_COUNT,
  DAYS,
  HEADLINER,
  PERSONAS,
  SCENARIOS,
  STEPS,
  STYLE_LIST,
  STYLE_MEAN,
  VENUES,
  capFromM2,
  clockOf,
  dayOf,
  eventPull,
  usableM2,
  venueWeight,
  walkSpeed,
} from './world';
import {
  approx,
  forecast10,
  fruinOf,
  nextStatus,
  planRedirect,
  redirectSummary,
  statusOf,
  trendOf,
} from './rules';
import type { Status } from './types';
import { createState, decide, next, opsView, start, tick, type State } from '../server/sim';

const FREE = [
  { id: 'a', room: 3000, dist: 100 },
  { id: 'b', room: 2000, dist: 200 },
  { id: 'c', room: 1000, dist: 300 },
  { id: 'd', room: 9000, dist: 900 },
  { id: 'e', room: 0, dist: 50 },
];
const plan = (now: number, forecast: number, reachable = 4000, followRate = 0.25) =>
  planRedirect({ cap: 10000, now, forecast, target: 85, followRate, reachable, free: FREE });
const SPLIT = [
  { id: 'a', share: 0.5 },
  { id: 'b', share: 0.3333333333333333 },
  { id: 'c', share: 0.16666666666666666 },
];

describe('vectori: funcțiile mici', () => {
  it('rnd(seed, agent, k)', () => {
    const rows: [number, number, number, number][] = [
      [2027, 0, 0, 0.34234004211612046],
      [2027, 0, 1, 0.04394080163910985],
      [2027, 1, 0, 0.06108351703733206],
      [2027, 99999, 1000000, 0.8451904393732548],
      [2027, 5, 1000040, 0.13941417168825865],
      [2028, 0, 0, 0.274441652931273],
      [1999723, 30, 500000, 0.8174485710915178],
      [22958, 3, 17, 0.1211397594306618],
      [7, 0, 0, 0.686176230898127],
      [1, 123456, 4000000, 0.07181288814172149],
    ];
    for (const [seed, agent, k, out] of rows) expect(rnd(seed, agent, k)).toBe(out);
  });

  it('statusOf, fruinOf, forecast10, trendOf, approx', () => {
    expect([0, 59.99, 60, 84.99, 85, 100].map(statusOf)).toEqual([
      'liber',
      'liber',
      'aglomerat',
      'aglomerat',
      'foarte',
      'foarte',
    ]);
    expect([0.2, 0.31, 0.5, 1, 1.5, 2.17, 4].map(fruinOf).join('')).toBe('ABCDEFF');
    expect([[62, 64, 66], [98, 99, 100], [50], [70, 60, 50], []].map(forecast10)).toEqual([86, 100, 50, 0, 0]);
    expect([[50, 50, 51], [50, 51, 51.9], [50, 50, 49]].map(trendOf)).toEqual(['up', 'up', 'down']);
    expect([7.4, 99.5, 123, 1234, 12345, 101, 404].map(approx)).toEqual([
      '7',
      '100',
      '120',
      '1.200',
      '12.300',
      '100',
      '400',
    ]);
  });

  it('nextStatus cu marja 10 și cu marja 0 (06 §2)', () => {
    const series = [55, 61, 58, 52, 49, 86, 80, 74, 55, 49];
    const run = (margin: number) => {
      let s: Status = 'liber';
      return series.map((d) => (s = nextStatus(s, d, margin)));
    };
    expect(run(10)).toEqual([
      'liber',
      'aglomerat',
      'aglomerat',
      'aglomerat',
      'liber',
      'foarte',
      'foarte',
      'aglomerat',
      'aglomerat',
      'liber',
    ]);
    expect(run(0)).toEqual(series.map(statusOf));
  });

  it('planRedirect și textul lui', () => {
    const p1 = plan(9000, 8000);
    expect(p1).toEqual({ move: 501, notify: 2004, capped: null, split: SPLIT });
    expect(redirectSummary(p1, 85)).toBe(
      '~500 de redirecționat → sugestie trimisă la ~2.000, împărțită: a 50%, b 33%, c 17%.',
    );
    expect(plan(9000, 9000)).toEqual(p1);

    const p3 = plan(12000, 12000, 3000);
    expect(p3).toEqual({ move: 3501, notify: 3000, capped: 'aplicatie', split: SPLIT });
    expect(redirectSummary(p3, 85)).toBe(
      '~3.500 de redirecționat → sugestie trimisă la ~3.000, împărțită: a 50%, b 33%, c 17%. Atât se poate: prea puțini au aplicația în zonă.',
    );

    const p4 = plan(8600, 8000, 4000, 0.2);
    expect(p4).toEqual({ move: 101, notify: 505, capped: null, split: SPLIT });
    expect(redirectSummary(p4, 85)).toBe(
      '~100 de redirecționat → sugestie trimisă la ~510, împărțită: a 50%, b 33%, c 17%.',
    );
  });
});

describe('vectori: atracția pe zone (functii.md; 08d §3)', () => {
  it('festivalul, la 17:00, 20:00, 22:00, 22:30 și 01:00, cu 6 zecimale', () => {
    const rows: [number, string][] = [
      [17 * 60, '0.000000 0.011257 0.028935 0.098530 0.092144 0.000000 0.218215 0.001160 0.084849 0.069248 0.123417 0.261781 0.010464 0.000000'],
      [20 * 60, '0.000000 0.011257 0.028935 0.098530 0.092144 0.000000 0.218215 0.001160 0.084849 0.069248 0.123417 0.261781 0.010464 0.000000'],
      [22 * 60, '0.000000 0.056879 0.021071 0.071749 0.067098 0.223125 0.158902 0.000845 0.061786 0.050426 0.089872 0.190627 0.007620 0.000000'],
      [22 * 60 + 30, '0.000000 0.045559 0.016877 0.057469 0.053744 0.178717 0.127277 0.000677 0.049489 0.040390 0.071985 0.351713 0.006103 0.000000'],
      [25 * 60, '0.000000 0.011257 0.028935 0.098530 0.092144 0.000000 0.218215 0.001160 0.084849 0.069248 0.123417 0.261781 0.010464 0.000000'],
    ];
    const mix = PERSONAS.map((p) => p.share);
    for (const [m, ref] of rows) expect(attraction(SCENARIOS[0].events, mix, m).map((x) => x.toFixed(6)).join(' ')).toBe(ref);
  });
});

describe('vectori: senzorii și estimatorul (functii.md)', () => {
  // Ziua de test a estimatorului (15 a4), la fel ca în estimator.test.ts.
  const testTruth = (s: number): Truth => {
    const people = AREAS.map((a, i) => Math.round(a.cap * 0.7 * Math.sin(((s + 3 * i) / 60) * Math.PI) ** 2));
    return { people, total: people.reduce((t, n) => t + n, 0), tx: people.map((n) => n * 0.02), txCap: AREAS.map(() => 300) };
  };

  it('ziua de test, seed 7, zgomot 1, adopție 0,4: observațiile zonei 5 și estimările, pașii 0–2', () => {
    const ref = [
      {
        truth: '445 1163 2501 3189 4549 10336 5819 1790 18565 5581 5348 10355 2251 870',
        obs: 'camere=10506.066±0.0462, wifi=7011.574±0.1555, aplicatie=1612.045±0.0230, case=206.720±0.4000',
        est: '525.91[428.8–623.0] 1275.29[1138.1–1412.5] 2454.21[2226.1–2682.3] 3068.14[2837.5–3298.8] 4602.60[4301.1–4904.1] 10651.66[10249.5–11053.8] 5744.40[5459.5–6029.3] 1760.31[1557.9–1962.8] 18442.80[17928.2–18957.4] 5633.74[5311.1–5956.4] 5330.55[4988.9–5672.2] 10286.40[9911.8–10661.0] 2137.80[1892.4–2383.1] 848.19[728.8–967.6]',
      },
      {
        truth: '528 1315 2735 3400 4751 10599 5867 1775 18104 5344 5016 9469 1991 733',
        obs: 'camere=10083.072±0.0462, wifi=6151.412±0.1555, aplicatie=1611.239±0.0230, case=211.980±0.4000',
        est: '566.25[472.9–659.6] 1358.97[1213.2–1504.8] 2773.03[2550.4–2995.6] 3477.14[3223.8–3730.5] 4578.32[4275.9–4880.7] 10542.23[10164.4–10920.1] 6093.01[5811.6–6374.5] 1719.02[1544.0–1894.0] 17982.32[17445.2–18519.4] 5456.12[5141.9–5770.4] 5040.71[4719.5–5362.0] 9318.70[8958.8–9678.6] 1989.95[1808.1–2171.8] 731.24[636.5–826.0]',
      },
      {
        truth: '615 1469 2964 3599 4930 10807 5883 1751 17551 5084 4667 8573 1737 605',
        obs: 'camere=11002.485±0.0462, wifi=6124.020±0.1555, aplicatie=1688.064±0.0224, case=216.140±0.4000',
        est: '611.22[513.5–709.0] 1416.60[1243.7–1589.5] 2872.82[2640.8–3104.9] 3594.08[3347.1–3841.0] 4917.40[4616.8–5218.0] 11103.94[10714.7–11493.2] 5858.22[5583.6–6132.9] 1659.76[1476.3–1843.2] 17656.21[17171.8–18140.6] 4943.78[4627.1–5260.4] 4720.79[4400.4–5041.2] 8522.63[8147.4–8897.8] 1769.60[1579.4–1959.7] 587.96[496.6–679.4]',
      },
    ];
    const est = createEstimator(14);
    ref.forEach((r, k) => {
      const t = testTruth(10 + k);
      expect(Array.from(t.people).join(' ')).toBe(r.truth);
      const obs = observe(t, k, 7, 1, 0.4);
      const z5 = obs.filter((o) => o.zone === 5).map((o) => `${o.source}=${o.value.toFixed(3)}±${o.sigma.toFixed(4)}`);
      expect(z5.join(', ')).toBe(r.obs);
      const out = est.step(t.total, obs);
      expect(out.map((o) => `${o.estimate.toFixed(2)}[${o.low.toFixed(1)}–${o.high.toFixed(1)}]`).join(' ')).toBe(r.est);
    });
  });
});

describe('lumea simulării pe zile (08a)', () => {
  const csv = (f: string) =>
    readFileSync(new URL(`../scripts/data/${f}`, import.meta.url), 'utf8')
      .trim()
      .split(/\r?\n/)
      .slice(1)
      .map((l) => l.split(';'));
  const f4 = (v: number | string) => Number(v).toFixed(4);

  it('locurile: ca în locuri-146.csv, cu zona calculată = zona_index', () => {
    const rows = csv('locuri-146.csv');
    expect(VENUES).toHaveLength(146);
    VENUES.forEach((v, i) => {
      const [id, name, cat, x, y, zi, zid] = rows[i];
      expect([v.id, v.name, v.cat, f4(v.x), f4(v.y)]).toEqual([Number(id), name, cat, f4(x), f4(y)]);
      expect([v.area, AREAS[v.area].id], name).toEqual([Number(zi), zid]);
    });
    // Ordinea pe categorii: 3 scene, 11 experiențe, 3 sport, 4 music, 48 food, 28 cafe, 27 fashion, 22 parteneri.
    expect(CAT_COUNT).toEqual({ scena: 3, experienta: 11, sport: 3, music: 4, food: 48, cafe: 28, fashion: 27, partener: 22 });
    expect(VENUES.map((v) => CATS.indexOf(v.cat))).toEqual([...VENUES.map((v) => CATS.indexOf(v.cat))].sort((a, b) => a - b));
  });

  it('zonele: dreptunghiurile, m² utili și capacitățile ca în zone-simulare-14.csv și 08a §3', () => {
    const rows = csv('zone-simulare-14.csv');
    AREAS.forEach((a, i) => {
      const [idx, id, name, short, m2, m2u, cap, x, y, w, h] = rows[i];
      expect([i, a.id, a.name, a.short, AREA_M2[a.id], a.cap]).toEqual([Number(idx), id, name, short, Number(m2), Number(cap)]);
      expect([a.x, a.y, a.w, a.h].map(f4)).toEqual([x, y, w, h].map(f4));
      expect(usableM2(a.id)).toBeCloseTo(Number(m2u), 9);
    });
    expect(AREAS.map((a) => a.capBase)).toEqual([
      2500, 3000, 4500, 8000, 9000, 10000, 17000, 1500, 14000, 8000, 9500, 26000, 4000, 2500,
    ]);
    expect(AREAS.map((a) => a.type).join(' ')).toBe('mixt mixt mixt mixt mixt scena mixt mixt parc mixt mixt scena mixt mixt');
    expect(Object.values(AREA_M2).reduce((s, v) => s + v, 0)).toBe(206784);
    expect(capFromM2(5985, 'mixt')).toBe(4190); // 4.189,5 → 4.190
    expect(capFromM2(11304, 'scena')).toBe(15826); // 15.825,6 → 15.826
  });

  it('personalitățile și stilurile', () => {
    expect(PERSONAS.reduce((s, p) => s + p.share, 0)).toBeCloseTo(1, 12);
    expect(STYLE_LIST).toHaveLength(10);
    const mean = (f: (s: (typeof STYLE_LIST)[number]) => number) => STYLE_LIST.reduce((t, s) => t + f(s), 0) / 10;
    expect(mean((s) => s.w.time + s.w.walk)).toBeCloseTo(STYLE_MEAN.timeWalk, 12);
    expect(mean((s) => s.w.price)).toBeCloseTo(STYLE_MEAN.price, 12);
  });

  it('walkSpeed (functii.md)', () => {
    const rows: [number, string][] = [
      [0, '75.0000'],
      [0.1, '75.0000'],
      [0.5, '72.6703'],
      [1, '59.2199'],
      [2, '33.9313'],
      [3, '18.5090'],
      [4, '9.0000'],
      [5.4, '9.0000'],
      [10, '9.0000'],
    ];
    for (const [d, v] of rows) expect(f4(walkSpeed(d))).toBe(v);
  });

  it('eventPull (functii.md și 08a §8) și greutatea unui loc', () => {
    const ev = SCENARIOS[0].events;
    const arena = [945, 960, 1320, 1335, 1350, 1469, 1470].map((m) => eventPull(ev, 'NIBIRU Arena', m));
    expect(arena).toEqual([2.5, 5, 5, 6, 12, 12, 5]);
    // Iuly Neamțu, 22:00–00:00, atracția 8: rampa de la 21:30, sfârșitul exclus.
    expect([1290, 1305, 1435, 1440].map((m) => eventPull(ev, 'Berăria NIBIRU by Ursus', m))).toEqual([0, 4, 8, 0]);
    // Fiecare eveniment e legat de un loc din listă prin numele exact.
    for (const s of ALL_SCENARIOS) for (const e of s.events) expect(VENUES.map((v) => v.name)).toContain(e.venue);

    const food = VENUES.find((v) => v.cat === 'food')!;
    expect(venueWeight(PERSONAS[0], food, ev, 1200)).toBe(0.0625); // 1,5 × 2 / 48
    // O scenă fără eveniment are greutatea 0: Arena în seara fără festival.
    expect(venueWeight(PERSONAS[0], VENUES[0], SCENARIOS[1].events, 1350)).toBe(0);
  });

  it('ceasul și zilele', () => {
    expect(STEPS).toBe(132);
    expect([0, 72, 90, 96, 131, 132].map(clockOf)).toEqual(['16:00', '22:00', '23:30', '00:00', '02:55', '03:00']);
    expect(DAYS.map((d) => `${d.scenario}${d.flow ? '+' : '-'}`).join(' ')).toBe('0- 1- 2- 0+ 1+ 2+ 3- 3+');
    expect([0, 1, 2, 3].map((k) => dayOf(k, true))).toEqual([3, 4, 5, 7]);
    expect([0, 1, 2, 3].map((k) => dayOf(k, false))).toEqual([0, 1, 2, 6]);
    expect(HEADLINER.events).toBe(SCENARIOS[0].events);
    expect(HEADLINER.events.map((e) => e.name)).toContain(HEADLINER.exitWave!.event);
  });
});

describe('vectori: demo-ul live', () => {
  const densities = (s: State) => Object.fromEntries(opsView(s, '').zones.map((z) => [z.id, z.density]));
  const toAlert = () => {
    const s = createState();
    start(s);
    const seen: number[] = [];
    while (!s.alert) {
      tick(s);
      seen.push(densities(s).center);
    }
    return { s, seen };
  };
  const after30 = (s: State) => {
    for (let i = 0; i < 30; i++) tick(s);
    return { ...densities(s), peak: s.peak };
  };

  it('pornirea, alerta, planul, rezumatul și recomandările pe reguli', () => {
    const { s, seen } = toAlert();
    expect(seen).toEqual([44, 46, 48, 50, 52, 54, 56, 58, 60, 62, 64, 66]);
    expect(s.alert!.facts).toEqual({
      zoneId: 'center',
      density: 66,
      slope: 2,
      forecast10: 86,
      eventName: 'Irina Rimes',
      eventTime: '22:00',
      minutesToEvent: 20,
    });
    expect(s.alert!.plan).toEqual({
      move: 101,
      notify: 404,
      capped: null,
      split: [
        { id: 'parc', share: 0.2740560292326431 },
        { id: 'beraria', share: 0.2192448233861145 },
        { id: 'arena', share: 0.5066991473812423 },
      ],
    });
    expect(s.alert!.summary).toBe(
      'Fluxul spre Center Stage crește cu 2 pp/min: 66% acum, estimare 86% în 10 minute. Irina Rimes începe la 22:00, peste 20 min.',
    );
    expect(opsView(s, '').recs.map((r) => `${r.vibe}→${r.optionId}: ${r.explanation}`)).toEqual([
      'pop→galaxia: Galaxia Festival 2027: pop latino, reggaeton. La NIBIRU Arena, zonă liberă acum, la 6 min de mers.',
      'party→iuly: Iuly Neamțu: manele, petrecere live. La Berăria NIBIRU, zonă liberă acum, la 6 min de mers.',
      'relax→roata: Roata Panoramică: priveliște peste stațiune, ritm lent. La Muzeul Planetelor, zonă liberă acum, la 6 min de mers.',
      'adrenalina→flytower: Fly Tower și Pendul: atracții de adrenalină. La Parcul de distracții, zonă liberă acum, la 5 min de mers.',
    ]);
  });

  it('traiectoria aprobată imediat', () => {
    const { s } = toAlert();
    decide(s, true);
    const base = { arena: 55, beraria: 44, parc: 46, planete: 32, peak: 76 };
    expect(after30(s)).toEqual({ ...base, center: 76, partners: 56, gate: 45 });
    next(s);
    expect(after30(s)).toEqual({ ...base, center: 76, partners: 71, gate: 45 });
    next(s);
    expect(after30(s)).toEqual({ ...base, center: 68, partners: 71, gate: 35 });
    next(s);
    expect(after30(s)).toEqual({ ...base, center: 68, partners: 71, gate: 35 });
  });

  it('traiectoria respinsă', () => {
    const { s } = toAlert();
    decide(s, false);
    const base = { arena: 52, beraria: 30, parc: 35, planete: 20, peak: 91 };
    expect(after30(s)).toEqual({ ...base, center: 91, partners: 25, gate: 45 });
    next(s);
    expect(after30(s)).toEqual({ ...base, center: 91, partners: 56, gate: 45 });
    next(s);
    expect(after30(s)).toEqual({ ...base, center: 91, partners: 71, gate: 45 });
    next(s);
    expect(after30(s)).toEqual({ ...base, center: 88, partners: 71, gate: 35 });
  });
});
