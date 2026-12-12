import { describe, expect, it } from 'vitest';
import { createEstimator } from './estimator';
import { observe, type Truth } from './sensors';
import { AREAS } from './world';

// Ziua de test (15 a4): oamenii pe zona i = rotunjit(cap × 0,7 × sin²(((s + 3i)/60)·π)), tranzacțiile 2% din oameni,
// ritmul 300 pe fiecare zonă.
function testTruth(s: number): Truth {
  const people = AREAS.map((a, i) => Math.round(a.cap * 0.7 * Math.sin(((s + 3 * i) / 60) * Math.PI) ** 2));
  return { people, total: people.reduce((t, n) => t + n, 0), tx: people.map((n) => n * 0.02), txCap: AREAS.map(() => 300) };
}

describe('estimatorul (15 a4)', () => {
  it('15. cu zgomot 0, estimarea rotunjită e adevărul, 40 de pași', () => {
    const est = createEstimator(AREAS.length);
    for (let s = 0; s < 40; s++) {
      const t = testTruth(s);
      const out = est.step(t.total, observe(t, s, 7, 0, 0.4));
      expect(out.map((o) => Math.round(o.estimate))).toEqual(Array.from(t.people));
    }
  });

  it('16. cu zgomot 1, 60 de pași: suma = totalul, nicio zonă negativă, jos ≤ estimare ≤ sus, prima sursă „porti”', () => {
    const est = createEstimator(AREAS.length);
    for (let s = 0; s < 60; s++) {
      const t = testTruth(s);
      const out = est.step(t.total, observe(t, s, 7, 1, 0.4));
      expect(out.reduce((x, o) => x + o.estimate, 0)).toBeCloseTo(t.total, 6);
      for (const o of out) {
        expect(o.estimate).toBeGreaterThanOrEqual(0);
        expect(o.low).toBeLessThanOrEqual(o.estimate);
        expect(o.estimate).toBeLessThanOrEqual(o.high);
        expect(o.sources[0]).toBe('porti');
      }
    }
  });
});
