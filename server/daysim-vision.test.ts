// FLOW Vision citește zilele motorului prin shared/vision.ts: aceleași cifre ca HUD-ul, fluxuri care se conservă.
import { describe, expect, it } from 'vitest';
import { ReplayDataProvider } from '../src/vision/adapters/replay-adapter';
import { runOf, seenOf, toMobility, toReplayBundle, truthOf, type VisionRun } from '../shared/vision';
import { AREAS, SCENARIOS, STEPS } from '../shared/world';
import { DEFAULT_CONFIG, runDay } from './daysim';

const sc = SCENARIOS[0];
const seed = DEFAULT_CONFIG.seed;
const base = runDay(sc, { flow: false, deals: false, jackpot: false }, DEFAULT_CONFIG);
const flow = runDay(sc, { flow: true, deals: true, jackpot: false }, DEFAULT_CONFIG);
const bundle = (runs: VisionRun[]) => toReplayBundle({ scenario: flow.scenario, seed, people: flow.people, notice: 'SIMULAT', runs });

describe('shared/vision: zilele motorului pentru FLOW Vision', () => {
  it('adevărul: pachetul trece de loader și de sha256, cu ocuparea și alertele din HUD', async () => {
    const p = await ReplayDataProvider.fromBundle(await bundle([runOf('A', truthOf(base), base), runOf('B', truthOf(flow), flow)]));
    expect(p.steps).toBe(STEPS);
    for (let s = 0; s < STEPS; s++) {
      for (let z = 0; z < AREAS.length; z++) {
        expect(p.occupancy('A', seed, AREAS[z].id, s)).toBe(base.areaSeries[s][z]);
        expect(p.occupancy('B', seed, AREAS[z].id, s)).toBe(flow.areaSeries[s][z]);
      }
      expect(p.run('B', seed).series.present[s]).toBe(flow.areaSeries[s].reduce((t, x) => t + x, 0));
    }
    expect(flow.alerts.length).toBeGreaterThan(0);
    const a = flow.alerts[0];
    // HUD: activă cât a.step ≤ s ≤ a.until; Vision: a.step ≤ s < untilStep
    expect(p.activeAlerts('B', seed, a.until).some((x) => x.zoneId === AREAS[a.areaIndex].id)).toBe(true);
    expect(p.run('B', seed).alerts[0].untilStep).toBe(a.until + 1);
    expect(p.comparison().kpi.crowdedPersonMin.diffMean).toBe(flow.kpi.crowdedPersonMin - base.kpi.crowdedPersonMin);
  });

  it('fluxurile se conservă: ocuparea(s) − ocuparea(s−1) = intrările − ieșirile, la fiecare pas și zonă', () => {
    for (const [v, d] of [['A', base], ['B', flow]] as const) {
      const m = toMobility(runOf(v, truthOf(d), d), seed)!;
      expect(m.odPerStep.length).toBe(STEPS);
      for (let s = 0; s < STEPS; s++) {
        for (let z = 0; z < AREAS.length; z++) {
          const f = m.flows;
          const delta = d.areaSeries[s][z] - (s ? d.areaSeries[s - 1][z] : 0);
          expect(f.inflowEntries[s][z] + f.inflowMoves[s][z] - f.outflowMoves[s][z] - f.outflowDepartures[s][z], `${v} ${s} ${z}`).toBe(delta);
        }
      }
    }
  });

  it('estimarea: o singură rulare, ocuparea = estimarea din HUD (est.series[s][z][0])', async () => {
    const p = await ReplayDataProvider.fromBundle(await bundle([runOf('B', seenOf(flow), flow)]));
    expect(Object.keys(p.manifest.files)).toEqual([`runs/${flow.scenario.id}-B-${seed}.json`]);
    for (let s = 0; s < STEPS; s += 11) {
      for (let z = 0; z < AREAS.length; z++) expect(p.occupancy('B', seed, AREAS[z].id, s)).toBe(flow.est!.series[s][z][0]);
    }
  });
});
