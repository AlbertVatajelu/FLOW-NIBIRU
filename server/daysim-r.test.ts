// Modelul cu REALISM și fără STYLES, față de 08f §1 (rândul „doar REALISM”).
// STYLES e o constantă a programului (08a §11): aici o oprește vi.mock, doar pentru acest fișier.
import { describe, expect, it, vi } from 'vitest';

vi.mock('../shared/world', async (orig) => ({ ...(await orig<typeof import('../shared/world')>()), STYLES: false }));

const { runDay } = await import('./daysim');
const { SCENARIOS, HEADLINER } = await import('../shared/world');

describe('doar REALISM (STYLES oprit)', () => {
  it('vânzările înghețate la 100.000 (08f §1)', () => {
    const got = [...SCENARIOS, HEADLINER].map((sc) => runDay(sc, { flow: false, deals: false, jackpot: false }).kpi.revenue);
    expect(got).toEqual([10835312, 12141731, 11177255, 10716615]);
  }, 120_000);
});
