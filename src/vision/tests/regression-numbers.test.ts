/**
 * Regresie numerică. FLOW: cifrele vin din motorul FLOW (ziua NIBIRU, runDay), nu din replay-ul vechi al lui Vision.
 * Trei căi independente trebuie să dea aceleași cifre:
 *   1) areaSeries din runDay (sursa);
 *   2) JSON-ul brut al pachetului (fără loader), după indexul zonei din manifest;
 *   3) ReplayDataProvider + snapshot/zoneDiff (calea folosită de UI).
 * Momentul nu e scris de mână: e vârful zilei (busiestMoment), ca în prezentare.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { busiestMoment, snapshot, zoneDiff, zoneOrder } from '../core/snapshot';
import { occupancyPct, statusLevel } from '../core/status';
import { AREAS } from '../../../shared/world';
import { SEED, bundle, geo, nibiru, replay } from './helpers';

const CENTER = 'center';
const FOOD_FASHION = 'food_central'; // „Food Corner și Fashion Street”

interface RawZone { index: number; id: string; name: string; capacityPersons: number }
type RawRun = { variant: string; seed: number; series: { occupancy: number[][] } };

const raw = async () => {
  const b = await bundle();
  const zone = (id: string) => {
    const z = (b.manifest.zones as RawZone[]).find((x) => x.id === id);
    if (!z) throw new Error(`zona ${id} lipsește din manifest`);
    return z;
  };
  const occ = (variant: 'A' | 'B', id: string, step: number) => {
    const run = b.files[`runs/festival-${variant}-${SEED}.json`] as unknown as RawRun;
    expect(run.variant).toBe(variant);
    expect(run.seed).toBe(SEED);
    return run.series.occupancy[step][zone(id).index];
  };
  return { b, zone, occ };
};
const truth = (variant: 'A' | 'B', id: string, step: number) =>
  nibiru()[variant === 'A' ? 0 : 1].areaSeries[step][AREAS.findIndex((a) => a.id === id)];

// FLOW: ziua NIBIRU din motor (două rulări, câteva secunde), o dată pe fișier
beforeAll(() => replay(), 60_000);

describe('R1 · identitatea zonelor de referință', () => {
  it('„Central Stage” are id-ul center; capacitatea = AREAS = geo.json', async () => {
    const { zone } = await raw();
    const cap = AREAS.find((a) => a.id === CENTER)!.cap;
    expect(zone(CENTER).name).toBe('Central Stage');
    expect(zone(CENTER).capacityPersons).toBe(cap);
    expect(geo().zones.find((x) => x.id === CENTER)?.capCsv).toBe(cap);
  });
  it('„Food & Fashion” = id-ul food_central („Food Corner și Fashion Street”)', async () => {
    const { b, zone } = await raw();
    const matches = (b.manifest.zones as RawZone[]).filter((z) => /food/i.test(z.name) && /fashion/i.test(z.name));
    expect(matches.map((z) => z.id)).toEqual([FOOD_FASHION]);
    expect(zone(FOOD_FASHION).name).toBe('Food Corner și Fashion Street');
  });
  it('toate cele 14 capacități din geo.json sunt cele din AREAS', () => {
    for (const z of geo().zones) expect(z.capCsv, z.id).toBe(AREAS.find((a) => a.id === z.id)!.cap);
  });
});

describe('R2 · vârful zilei (cu FLOW): aceleași cifre pe toate căile', () => {
  it('momentul e calculat din date: urcarea începe sub 60% și se oprește la vârf', async () => {
    const r = await replay();
    const m = busiestMoment(r, 'B', SEED);
    const cap = r.capacity(m.zone);
    expect(m.rise).toBeLessThanOrEqual(m.peak);
    expect(statusLevel(occupancyPct(r.occupancy('B', SEED, m.zone, m.rise), cap))).toBe(m.rise ? 0 : statusLevel(occupancyPct(r.occupancy('B', SEED, m.zone, 0), cap)));
    for (const z of r.zones) for (let s = 0; s < r.steps; s++)
      expect(occupancyPct(r.occupancy('B', SEED, z.id, s), z.capacityPersons)).toBeLessThanOrEqual(occupancyPct(r.occupancy('B', SEED, m.zone, m.peak), cap));
  });
  it('brut = provider = runDay, la vârf și pe urcare', async () => {
    const r = await replay();
    const { occ } = await raw();
    const m = busiestMoment(r, 'B', SEED);
    for (let s = m.rise; s <= m.peak; s++) for (const v of ['A', 'B'] as const) {
      expect(occ(v, m.zone, s)).toBe(truth(v, m.zone, s));
      expect(r.occupancy(v, SEED, m.zone, s)).toBe(truth(v, m.zone, s));
    }
  });
});

describe('R3 · comparația A/B la vârf', () => {
  it('zoneDiff = B − A din runDay, pentru Central Stage și Food & Fashion', async () => {
    const r = await replay();
    const { peak } = busiestMoment(r, 'B', SEED);
    for (const id of [CENTER, FOOD_FASHION]) {
      const a = truth('A', id, peak), b = truth('B', id, peak);
      expect(zoneDiff(r, SEED, peak, id)).toMatchObject({ a, b, diff: b - a });
    }
  });
  it('procentele și stările afișate (snapshot) corespund cifrelor', async () => {
    const r = await replay(), g = geo();
    const { peak } = busiestMoment(r, 'B', SEED);
    const order = zoneOrder(r, g.zones.map((z) => z.id));
    for (const v of ['A', 'B'] as const) for (const z of snapshot(r, v, SEED, peak, order)) {
      const cap = AREAS.find((a) => a.id === z.id)!.cap;
      expect(z.pct).toBeCloseTo((100 * truth(v, z.id, peak)) / cap, 9);
      expect(z.level).toBe(statusLevel(z.pct));
    }
  });
});
