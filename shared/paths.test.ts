// Testele 10–14 din 15 (a3): rețeaua de mers (09 §2.8).
import { describe, expect, it } from 'vitest';
import { FACILITIES } from './mapReal';
import { HELP, NODE, SEGMENTS, nearestHelp, snap, walk, type Pt } from './paths';
import { VENUES } from './world';

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

describe('rețeaua de mers', () => {
  it('10. toate aleile leagă noduri care există', () => {
    for (const [a, b] of SEGMENTS) {
      expect(a).toBeDefined();
      expect(b).toBeDefined();
    }
  });

  it('11. rețeaua este legată: de la poarta 1 se ajunge la capătul oricărei alei', () => {
    for (const [, p] of SEGMENTS) {
      const { points } = walk(NODE.gate_nv, p);
      expect(dist(points[points.length - 1], p)).toBeLessThan(0.001);
    }
  });

  it('12. fiecare loc din legendă are o alee aproape (sub 45 m)', () => {
    expect(VENUES).toHaveLength(146);
    for (const v of VENUES) expect(snap([v.x, v.y]).d).toBeLessThan(90);
  });

  it('13. drumul pe alei nu e mai scurt decât linia dreaptă și nu sare între alei', () => {
    const pairs: [Pt, Pt][] = [
      [NODE.gate_nv, NODE.gate_se],
      [NODE.center, NODE.arena],
      [NODE.beer, NODE.hype],
    ];
    for (const [a, b] of pairs) {
      const { points, length } = walk(a, b);
      expect(length).toBeGreaterThanOrEqual(dist(a, b) - 0.001);
      for (let i = 1; i < points.length; i++) {
        const mid: Pt = [(points[i - 1][0] + points[i][0]) / 2, (points[i - 1][1] + points[i][1]) / 2];
        expect(snap(mid).d).toBeLessThan(0.001);
      }
    }
  });

  it('14. punctele de ajutor sunt la pozițiile reale; cel mai apropiat: cortul medical lângă Beer Garden, punctul medical lângă poarta 2', () => {
    for (const h of HELP) expect(FACILITIES.some((f) => f.at === h.at)).toBe(true);
    expect(nearestHelp(NODE.beer).name).toBe('Cort medical');
    expect(nearestHelp(NODE.gate_se).name).toBe('Punct medical');
  });
});
