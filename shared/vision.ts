// FLOW Vision (src/vision/) primește cifrele doar de aici: zilele motorului, în formatul pachetului lui (flow-replay@1)
// și al fluxurilor (MobilityRun). Ocuparea vine din afară, adevărul sau estimarea, ca pe harta 2D pe care o înlocuiește.
// Estimarea nu se amestecă cu adevărul: atunci pachetul are o singură rulare, fără fluxuri și fără comparație.
import type { DayResult } from '../server/daysim';
import type { ComparisonData, Manifest, RunData } from '../src/vision/adapters/flow-replay-loader';
import { webSha256 } from '../src/vision/adapters/replay-adapter';
import type { MobilityRun } from '../src/vision/core/types';
import { THRESHOLDS, statusOf } from './rules';
import { AREAS, AREA_M2, DAY, STEPS } from './world';

export type Variant = 'A' | 'B';
type Kpi = Record<string, number | null>;

export interface VisionAlert {
  step: number;
  until: number; // inclusiv, ca în HUD (activeAlerts)
  areaIndex: number;
  notified?: number;
  followers?: number;
}

export interface VisionRun {
  variant: Variant;
  occ: number[][]; // [pas][zonă]
  alerts: VisionAlert[];
  od?: number[][]; // [pas][origine × 15 + destinație]; lipsește în live
  revenue?: number[]; // cumulat, ca revenueSeries
  kpi?: Kpi;
}

export interface VisionBundleInput {
  scenario: { id: string; title: string; date: string };
  seed: number;
  people: number;
  notice: string;
  runs: VisionRun[];
}

const Z = AREAS.length;
const W = Z + 1; // indexul Z = în afara festivalului
const FORMAT = 'flow-replay@1';
const ENGINE = { version: 'FLOW daysim (DEFAULT_CONFIG)', fingerprint: 'flow-daysim' };
const base = (scenario: string) => ({ format: FORMAT, dataKind: 'SYNTHETIC' as const, mode: 'REPLAY' as const, scenario, engine: ENGINE });
const zeros = () => new Array<number>(STEPS).fill(0);

// /api/sim/run pleacă fără od (fluxurile au ruta lor, /api/sim/mobility/k): JSON.stringify(run, withoutOd).
export const withoutOd = (key: string, v: unknown) => (key === 'od' ? undefined : v);

export const kpiOf = (d: DayResult): Kpi => ({
  ...d.kpi,
  exitPeakQueue: d.exit.peakQueue,
  exitQueuePersonMin: d.exit.queuePersonMin,
  estMape: d.est?.precision.mape ?? null,
  estCoverage: d.est?.precision.coverage ?? null,
});

export const runOf = (variant: Variant, occ: number[][], d: DayResult): VisionRun => ({
  variant,
  occ,
  alerts: d.alerts,
  od: d.od,
  revenue: d.revenueSeries,
  kpi: kpiOf(d),
});

// Ocuparea zilei: adevărul sau estimarea (aceeași regulă ca seenAt din HUD: fără estimare, adevărul).
export const truthOf = (d: DayResult) => d.areaSeries;
export const seenOf = (d: DayResult) => (d.est ? d.est.series.map((row) => row.map((z) => z[0])) : d.areaSeries);

const sumOd = (od: number[][] | undefined, pick: (row: number[], z: number) => number) =>
  od ? od.map((row) => AREAS.reduce((t, _, z) => t + pick(row, z), 0)) : zeros();

function runFile(sc: string, seed: number, people: number, r: VisionRun): RunData {
  const occupancy = Array.from({ length: STEPS }, (_, s) => (r.occ[s] ?? new Array<number>(Z).fill(0)).slice(0, Z));
  const exposure = AREAS.map((a, z) =>
    occupancy.reduce((t, row) => t + (statusOf((100 * row[z]) / a.cap) === 'foarte' ? row[z] * 5 : 0), 0),
  );
  const rev = r.revenue;
  return {
    ...base(sc),
    kind: 'run',
    variant: r.variant,
    seed,
    people,
    kpi: r.kpi ?? {},
    series: {
      occupancy,
      present: occupancy.map((row) => row.reduce((t, x) => t + x, 0)),
      // shortcut: în live nu există od; intrările și plecările rămân 0 (Vision le arată doar în semnele de carte, ascunse acolo)
      entries: sumOd(r.od, (row, z) => row[Z * W + z]),
      departures: sumOd(r.od, (row, z) => row[z * W + Z]),
      revenueLei: rev ? rev.map((v, s) => v - (s ? rev[s - 1] : 0)) : zeros(),
    },
    zoneExposurePersonMin: exposure,
    // Vision ia capătul ca exclusiv, HUD-ul ca inclusiv
    alerts: r.alerts.map((a) => ({ step: a.step, untilStep: a.until + 1, zoneId: AREAS[a.areaIndex].id })),
  };
}

function comparisonFile(sc: string, seed: number, a: RunData, b: RunData): ComparisonData {
  const kpi: ComparisonData['kpi'] = {};
  for (const k of Object.keys(b.kpi)) {
    const va = a.kpi[k];
    const vb = b.kpi[k];
    if (typeof va !== 'number' || typeof vb !== 'number') continue;
    const d = vb - va;
    // o singură zi: fără interval (pctCi95 null), deci prezentarea nu afișează fraza cu IC 95%
    kpi[k] = { diffMean: d, diffCi95: [d, d], pctMean: va ? (100 * d) / va : null, pctCi95: null, pairedSeeds: [seed] };
  }
  return { ...base(sc), kind: 'comparison', reference: 'A', variant: 'B', seeds: [seed], statistic: 'o singură zi (un seed)', kpi };
}

// Pachetul pentru ReplayDataProvider.fromBundle (care verifică sha256 cu același webSha256).
// shortcut: crypto.subtle există pe localhost, pe HTTPS (Vercel) și în Node; pe HTTP simplu din rețeaua locală nu.
export async function toReplayBundle(inp: VisionBundleInput) {
  const sc = inp.scenario.id;
  const files: Record<string, RunData | ComparisonData> = {};
  const byVariant: Partial<Record<Variant, RunData>> = {};
  for (const r of inp.runs) {
    const f = runFile(sc, inp.seed, inp.people, r);
    files[`runs/${sc}-${r.variant}-${inp.seed}.json`] = f;
    byVariant[r.variant] = f;
  }
  if (byVariant.A && byVariant.B) files[`means/${sc}-B-vs-A.json`] = comparisonFile(sc, inp.seed, byVariant.A, byVariant.B);
  const hashes: Manifest['files'] = {};
  for (const [name, f] of Object.entries(files)) hashes[name] = { sha256: await webSha256(JSON.stringify(f)) };
  const manifest: Manifest = {
    ...base(sc),
    kind: 'manifest',
    packageVersion: '1.0.0',
    notice: inp.notice,
    generatedAt: new Date(0).toISOString(),
    engine: { ...ENGINE, fingerprintAlgorithm: 'eticheta motorului FLOW, nu o amprentă' },
    scenario: { ...inp.scenario, events: [] },
    people: inp.people,
    seeds: [inp.seed],
    variants: { A: 'fără FLOW', B: 'cu FLOW' },
    time: { stepMinutes: DAY.step, steps: STEPS, startMinute: DAY.start, crossesMidnight: true },
    zones: AREAS.map((a, index) => ({
      index,
      id: a.id,
      name: a.name,
      short: a.short,
      type: a.type,
      areaM2: AREA_M2[a.id],
      capacityPersons: a.cap,
    })),
    densityStatus: { thresholds: { aglomerat: THRESHOLDS.aglomerat, foarteAglomerat: THRESHOLDS.foarte } },
    units: { occupancy: 'persoane', revenue: 'lei', exposure: 'persoane-minute', time: 'min' },
    files: hashes,
  };
  return { format: FORMAT, kind: 'bundle', dataKind: 'SYNTHETIC', mode: 'REPLAY', manifest, files };
}

// Fluxurile unei zile (doar în modul adevăr): din od; redirecționările FLOW din alerte, pe zona de origine.
export function toMobility(r: VisionRun, seed: number): MobilityRun | null {
  if (!r.od) return null;
  const odPerStep = r.od.map((row) => Array.from({ length: W }, (_, o) => row.slice(o * W, (o + 1) * W)));
  const per = (f: (m: number[][], z: number) => number) => odPerStep.map((m) => AREAS.map((_, z) => f(m, z)));
  const others = (z: number) => AREAS.map((_, o) => o).filter((o) => o !== z);
  let redirect: MobilityRun['redirect'] = null;
  if (r.variant === 'B') {
    const decisions = odPerStep.map(() => new Array<number>(Z).fill(0));
    const chosen = odPerStep.map(() => new Array<number>(Z).fill(0));
    for (const a of r.alerts) {
      if (a.step >= decisions.length) continue;
      decisions[a.step][a.areaIndex] += a.notified ?? 0;
      chosen[a.step][a.areaIndex] += a.followers ?? 0;
    }
    redirect = { decisions, chosen };
  }
  return {
    format: 'flow-mobility@1',
    dataKind: 'SYNTHETIC',
    mode: 'REPLAY',
    source: 'motorul FLOW pe zile (server/daysim.ts), aceeași zi ca în HUD',
    variant: r.variant,
    seed,
    zones: AREAS.map((a) => a.id),
    odLabels: [...AREAS.map((a) => a.id), 'OUTSIDE'],
    outsideMeaning: 'în afara festivalului: intrarea pe porți (rândul OUTSIDE) și plecarea (coloana OUTSIDE)',
    odPerStep,
    flows: {
      inflowEntries: per((m, z) => m[Z][z]),
      inflowMoves: per((m, z) => others(z).reduce((t, o) => t + m[o][z], 0)),
      outflowMoves: per((m, z) => others(z).reduce((t, d) => t + m[z][d], 0)),
      outflowDepartures: per((m, z) => m[z][Z]),
      intraZoneMoves: per((m, z) => m[z][z]),
    },
    redirect,
    limitations: [
      'Schimbarea zonei e instantanee în model: o tranziție nu e un traseu pietonal observat.',
      'Redirecționările: cei anunțați și cei care au urmat sugestia, pe zona alertei, la pasul ei.',
    ],
  };
}
