import { describe, expect, it } from 'vitest';
import { fruinOf, planRedirect, redirectSummary, type RedirectInput } from './rules';
import { AREAS, AREA_M2 } from './world';

// Zonele a–e din 06 §6.
const FREE = [
  { id: 'a', room: 3000, dist: 100 },
  { id: 'b', room: 2000, dist: 200 },
  { id: 'c', room: 1000, dist: 300 },
  { id: 'd', room: 9000, dist: 900 },
  { id: 'e', room: 0, dist: 50 },
];
const base = (over: Partial<RedirectInput<string>>): RedirectInput<string> => ({
  cap: 10000,
  now: 0,
  forecast: 0,
  target: 85,
  followRate: 0.25,
  reachable: 4000,
  free: FREE,
  ...over,
});

describe('regulile (15 a1)', () => {
  it('1. nimeni de mutat când și acum, și prognoza sunt sub țintă', () => {
    const plan = planRedirect(base({ now: 8000, forecast: 8400 }));
    expect(plan).toEqual({ move: 0, notify: 0, capped: null, split: [] });
    expect(redirectSummary(plan, 85)).toContain('nu trimitem');
  });

  it('2. de mutat din maximul dintre acum și prognoză, anunțați de 4 ori mai mulți', () => {
    const plan = planRedirect(base({ now: 9000, forecast: 8000 }));
    expect(plan.move).toBe(501);
    expect(plan.notify).toBe(2004);
    expect(plan.capped).toBeNull();
  });

  it('3. împărțirea pe cele mai apropiate 3 zone cu loc, după loc, fără să umple vreuna', () => {
    const plan = planRedirect(base({ now: 9000, forecast: 9000 }));
    expect(plan.split.map((s) => s.id)).toEqual(['a', 'b', 'c']);
    expect(plan.split.reduce((s, z) => s + z.share, 0)).toBeCloseTo(1, 9);
    expect(plan.split[0].share).toBe(0.5);
    for (const s of plan.split) {
      const room = FREE.find((z) => z.id === s.id)!.room;
      expect(plan.notify * 0.25 * s.share).toBeLessThanOrEqual(room);
    }
  });

  it('4. plafoanele', () => {
    const app = planRedirect(base({ now: 12000, forecast: 12000, reachable: 3000 }));
    expect(app.notify).toBe(3000);
    expect(app.capped).toBe('aplicatie');

    const loc = planRedirect(
      base({
        now: 12000,
        forecast: 12000,
        reachable: 99999,
        free: [
          { id: 'a', room: 500, dist: 1 },
          { id: 'b', room: 500, dist: 2 },
        ],
      }),
    );
    expect(loc.notify).toBe(4000);
    expect(loc.capped).toBe('loc');

    const none = planRedirect(base({ now: 9000, forecast: 9000, free: [] }));
    expect(none.notify).toBe(0);
    expect(none.split).toEqual([]);
  });

  it('5. Fruin', () => {
    expect([0.2, 0.31, 0.5, 1, 1.5, 2.17, 4].map(fruinOf)).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'F']);
  });

  it('6. fiecare zonă a simulării are suprafața reală', () => {
    expect(AREAS).toHaveLength(14);
    for (const a of AREAS) expect(AREA_M2[a.id]).toBeGreaterThan(0);
  });

  it('7. textul planului nu afișează zone cu 0%', () => {
    const text = redirectSummary(
      {
        move: 100,
        notify: 400,
        capped: null,
        split: [
          { id: 'a', share: 0.997 },
          { id: 'b', share: 0.003 },
        ],
      },
      85,
    );
    expect(text).toContain('a 100%');
    expect(text).not.toContain('0%,');
    expect(text).not.toContain('b ');
  });
});
