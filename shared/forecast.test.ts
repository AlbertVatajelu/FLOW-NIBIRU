import { describe, expect, it } from 'vitest';
import { attraction, linear, nextHourBand, scheduleForecast } from './forecast';
import { AREAS, DAY, PERSONAS, SCENARIOS } from './world';
import { KIT_SCENARIOS } from '../server/vectori-zile';

const MIX = PERSONAS.map((p) => p.share);
const at = (hh: number, mm = 0) => hh * 60 + mm;
const stepOf = (min: number) => (min - DAY.start) / DAY.step;
const zone = (id: string) => AREAS.findIndex((a) => a.id === id);

describe('prognoza (15 a5)', () => {
  it('17. liniară', () => {
    expect(linear(50, 40, 4)).toBe(70);
    expect(linear(10, 40, 4)).toBe(0);
  });

  it('18. atracția pe zone însumează 1 și crește la Arena când începe concertul', () => {
    const rock = KIT_SCENARIOS[2].events;
    const a17 = attraction(rock, MIX, at(17));
    const a1815 = attraction(rock, MIX, at(18, 15));
    expect(a17.reduce((t, x) => t + x, 0)).toBeCloseTo(1, 12);
    expect(a1815.reduce((t, x) => t + x, 0)).toBeCloseTo(1, 12);
    expect(a1815[zone('arena')]).toBeGreaterThan(a17[zone('arena')]);
  });

  it('19. o scenă cu bilet atrage doar cât biletele vândute; pe program, cel mult 110% din capacitate', () => {
    const fest = SCENARIOS[0].events;
    const noTickets = fest.map(({ ticketShare, ...e }) => e);
    const b = zone('beraria');
    expect(attraction(fest, MIX, at(22, 30))[b]).toBeLessThan(attraction(noTickets, MIX, at(22, 30))[b]);
    const fc = scheduleForecast(fest, MIX);
    const p = fc.at(stepOf(at(21, 30)), b, 3000, 1000, 80000, 12);
    expect(p).toBeLessThanOrEqual(1.1 * AREAS[b].cap);
  });

  it('20. pe program: la orizontul 0 e valoarea de acum; fără tendință urcă doar dacă programul aduce lume', () => {
    const fc = scheduleForecast(SCENARIOS[0].events, MIX);
    const t = stepOf(at(22));
    const a = zone('arena');
    expect(fc.at(t, a, 5000, 5000, 50000, 0)).toBe(5000);
    expect(fc.at(t, a, 5000, 5000, 50000, 12)).toBeGreaterThan(5000);
  });

  it('21. banda „Următoarea oră” pe o zi inventată', () => {
    const a = zone('arena');
    const seen = Array.from({ length: 40 }, (_, t) =>
      AREAS.map((z, k) => z.cap * (k === a ? Math.min(0.95, 0.4 + 0.02 * t) : 0.4)),
    );
    const totals = seen.map((r) => r.reduce((s, x) => s + x, 0));
    const band = nextHourBand(seen, totals, SCENARIOS[0].events, MIX);
    let arenaSeen = false;
    band.forEach((zones, t) => {
      zones.forEach((z, k) => {
        expect(seen[t][z.zone]).toBeLessThan(0.85 * AREAS[z.zone].cap);
        expect(z.h).toBeGreaterThanOrEqual(1);
        expect(z.h).toBeLessThanOrEqual(12);
        if (k > 0) expect(z.h).toBeGreaterThanOrEqual(zones[k - 1].h);
        if (z.zone === a) arenaSeen = true;
      });
    });
    expect(arenaSeen).toBe(true);
  });
});
