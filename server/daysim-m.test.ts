// Modelul de bază M (REALISM și STYLES oprite), față de vectorii din kit (date/vectori/, 08f §1).
// REALISM și STYLES sunt constante ale programului (08a §11): aici le schimbă vi.mock, doar pentru acest fișier.
import { describe, expect, it, vi } from 'vitest';
import { firstDiff, vectorCsv as csv, vectorJson as json } from './vectori-zile';

vi.mock('../shared/world', async (orig) => {
  const w = await orig<typeof import('../shared/world')>();
  return { ...w, REALISM: false, STYLES: false, AREAS: w.AREAS.map((a) => ({ ...a, cap: a.capBase })) };
});

const { runDay, DEFAULT_CONFIG } = await import('./daysim');
const { SCENARIOS, HEADLINER } = await import('../shared/world');

const NO_FLOW = { flow: false, deals: false, jackpot: false };

describe('modelul de bază M (REALISM și STYLES oprite)', () => {
  it('ziua mică (6.000, festival) pas cu pas și indicatorii', () => {
    const day = runDay(SCENARIOS[0], NO_FLOW, { ...DEFAULT_CONFIG, people: 6000 });
    expect(firstDiff(day, csv('zi-6000-festival-fara-flow-model-vechi.csv'))).toBeNull();
    const ref = json('zi-6000-festival-fara-flow-model-vechi-kpi.json');
    expect(day.kpi).toEqual(ref.kpi);
    expect(day.areas).toEqual(ref.areas);
    expect(day.byPersona).toEqual(ref.byPersona);
    const { queue, ...exit } = day.exit;
    expect(exit).toEqual(ref.exit);
  });

  it('vânzările înghețate la 100.000 (08f §1, rândul „fără REALISM”)', () => {
    const got = [...SCENARIOS, HEADLINER].map((sc) => runDay(sc, NO_FLOW).kpi.revenue);
    expect(got).toEqual([11289233, 12921379, 11656639, 11174820]);
  }, 120_000);
});
