// Modelul cu REALISM și fără STYLES, față de 08f §1 (rândul „doar REALISM”).
// STYLES e o constantă a programului (08a §11): aici o oprește vi.mock, doar pentru acest fișier.
import { describe, expect, it, vi } from 'vitest';

vi.mock('../shared/world', async (orig) => ({ ...(await orig<typeof import('../shared/world')>()), STYLES: false }));

const { runDay, KIT_CONFIG } = await import('./daysim');
const { KIT_SCENARIOS } = await import('./vectori-zile');

describe('doar REALISM (STYLES oprit)', () => {
  it('vânzările înghețate la 100.000 (08f §1)', () => {
    const got = KIT_SCENARIOS.map((sc) => runDay(sc, { flow: false, deals: false, jackpot: false }, KIT_CONFIG).kpi.revenue);
    expect(got).toEqual([10835312, 12141731, 11177255, 10716615]);
  }, 120_000);
});
