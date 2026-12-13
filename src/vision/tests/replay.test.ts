import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ReplayDataProvider } from '../adapters/replay-adapter';
import { snapshot, visualOccupancy, zoneOrder } from '../core/snapshot';
import { occupancyPct, statusLevel } from '../core/status';
import { stepClock } from '../core/timeline';
import { SEED, VISION, bundle, geo, nibiru, nodeSha256, replay } from './helpers';
import { runOf, toMobility, truthOf } from '../../../shared/vision';
import { AREAS } from '../../../shared/world';

// FLOW: ziua NIBIRU din motor (două rulări, câteva secunde), o dată pe fișier
beforeAll(() => replay(), 60_000);

describe('T1 · pachetul din motorul FLOW se încarcă și se validează', () => {
  it('pachetul trece de loader și de verificarea sha256 pe toate fișierele', async () => {
    const r = await replay();
    expect(r.integrity.verified).toBe(true);
    expect(r.integrity.files).toBe(3); // FLOW: rularea A, rularea B, comparația (o zi, un seed)
    expect(r.manifest.dataKind).toBe('SYNTHETIC');
    expect(r.manifest.mode).toBe('REPLAY');
    expect(r.manifest.people).toBe(100000);
    expect(r.manifest.seeds).toEqual([SEED]);
    expect(r.steps).toBe(132);
    expect(r.manifest.time.stepMinutes).toBe(5);
  });
  it('un fișier modificat e refuzat (fără înlocuire tăcută)', async () => {
    const b = await bundle();
    (b.files[`runs/festival-B-${SEED}.json`] as { series: { occupancy: number[][] } }).series.occupancy[76][5] += 1;
    await expect(ReplayDataProvider.fromBundle(b, nodeSha256)).rejects.toThrow(/integritate/);
  });
});

describe('T2 · T10 · zonele', () => {
  it('cele 14 ID-uri sunt mapate corect între geometrie și manifest (după ID)', async () => {
    const r = await replay(), g = geo();
    const order = zoneOrder(r, g.zones.map((z) => z.id));
    expect(order).toHaveLength(14);
    g.zones.forEach((z, i) => {
      const m = r.zones[order[i]];
      expect(m.id).toBe(z.id);
      expect(m.capacityPersons).toBe(z.capCsv);
    });
  });
  it('T10: nu există ID-uri duplicate sau lipsă', async () => {
    const r = await replay(), g = geo();
    const ids = r.zones.map((z) => z.id);
    expect(new Set(ids).size).toBe(14);
    expect(new Set(g.zones.map((z) => z.id))).toEqual(new Set(ids));
    const [, b] = nibiru();
    expect(toMobility(runOf('B', truthOf(b), b), SEED)!.zones).toEqual(ids);
  });
});

describe('T3 · T4 · procentele și pragurile', () => {
  it('T3: procentele afișate = 100 × ocupare / capacitate, identic cu densitatea din loader, pe toate rulările', async () => {
    const r = await replay(), g = geo();
    const order = zoneOrder(r, g.zones.map((z) => z.id));
    for (const v of ['A', 'B'] as const) for (const seed of r.seeds) for (let s = 0; s < r.steps; s++) {
      const snaps = snapshot(r, v, seed, s, order);
      for (const z of snaps) {
        const d = r.density(v, seed, z.id, s);
        expect(z.pct).toBe(d.pct);
        expect(z.level).toBe(d.level);
        expect(z.occupancy).toBe(r.occupancy(v, seed, z.id, s));
      }
    }
  });
  it('T4: egalitatea la 60% și 85% trece în treapta de sus', () => {
    expect(statusLevel(59.999)).toBe(0);
    expect(statusLevel(60)).toBe(1);
    expect(statusLevel(84.999)).toBe(1);
    expect(statusLevel(85)).toBe(2);
    expect(statusLevel(occupancyPct(60, 100))).toBe(1);
    expect(statusLevel(occupancyPct(85, 100))).toBe(2);
    expect(statusLevel(occupancyPct(17, 20))).toBe(2); // 85% exact
  });
});

describe('T5 · T6 · ora', () => {
  it('T5: pasul 0 = 16:00', async () => {
    expect(stepClock(0).clock).toBe('16:00');
    expect(stepClock(0).afterMidnight).toBe(false);
    expect((await replay()).stepTime(0).clock).toBe('16:00');
  });
  it('T6: pasul 131 = 02:55 a doua zi', async () => {
    const t = stepClock(131);
    expect(t.clock).toBe('02:55');
    expect(t.afterMidnight).toBe(true);
    expect(t.label).toBe('02:55 (+1 zi)');
    expect((await replay()).stepTime(131)).toMatchObject({ clock: '02:55', dayOffset: 1 });
    expect(stepClock(96).label).toBe('00:00 (+1 zi)');
    expect(stepClock(95).label).toBe('23:55');
  });
});

describe('T8 · cifrele sunt chiar ale motorului FLOW (ziua NIBIRU)', () => {
  it('ocuparea = areaSeries din runDay, pe toți pașii și toate zonele, A și B; capacitatea = AREAS', async () => {
    const r = await replay();
    const [a, b] = nibiru();
    AREAS.forEach((z, i) => {
      expect(r.capacity(z.id)).toBe(z.cap);
      for (let s = 0; s < r.steps; s++) {
        expect(r.occupancy('A', SEED, z.id, s)).toBe(a.areaSeries[s][i]);
        expect(r.occupancy('B', SEED, z.id, s)).toBe(b.areaSeries[s][i]);
      }
    });
    expect(stepClock(67).clock).toBe('21:35');
    expect(stepClock(76).clock).toBe('22:20');
  });
});

describe('T19 · viitorul din replay nu e prezentat ca prognoză', () => {
  it('furnizorul implicit de prognoză e indisponibil și nu întoarce valori', async () => {
    const { UnavailableForecastProvider } = await import('../adapters/forecast-adapter');
    const f = new UnavailableForecastProvider();
    expect(f.available).toBe(false);
    expect(f.horizons()).toEqual([]);
    expect(f.forecast()).toBeNull();
  });
  it('niciun modul de randare/UI nu citește ocuparea pasului s+k ca „prognoză”', () => {
    const files = ['ui/selection-panel.ts', 'ui/labels.ts', 'integration/FlowVision.ts', 'rendering/scene.ts', 'flows/flow-renderer.ts'];
    for (const f of files) {
      const src = readFileSync(resolve(VISION, f), 'utf8');
      expect(src).not.toMatch(/forecast[^\n]*occupancy\[[^\]]*\+/i);
      expect(src).not.toMatch(/(prognoz|forecast)[^\n]*step \+ \d/i);
    }
  });
});

describe('interpolarea vizuală', () => {
  it('la pas întreg e egală cu instantaneul; între pași rămâne între capete', async () => {
    const r = await replay(), g = geo();
    const order = zoneOrder(r, g.zones.map((z) => z.id));
    const zi = g.zones.findIndex((z) => z.id === 'center');
    const [lo, hi] = [r.occupancy('B', SEED, 'center', 75), r.occupancy('B', SEED, 'center', 76)].sort((x, y) => x - y);
    expect(visualOccupancy(r, 'B', SEED, 76, order)[zi]).toBe(r.occupancy('B', SEED, 'center', 76));
    const mid = visualOccupancy(r, 'B', SEED, 75.5, order)[zi];
    expect(mid).toBeGreaterThanOrEqual(lo); expect(mid).toBeLessThanOrEqual(hi);
  });
});
