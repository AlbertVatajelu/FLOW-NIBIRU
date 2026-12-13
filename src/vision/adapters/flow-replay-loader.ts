/**
 * FLOW replay loader (flow-replay@1). TypeScript pur: niciun import, nicio dependență de Vite, Node sau DOM.
 * Citește rezultatele SINTETICE salvate (REPLAY) — NU rulează simularea și nu trebuie prezentat ca simulare live.
 *
 * Utilizare: obțineți JSON-ul cum vă convine aplicației (fetch, import static al fișierului JSON, fișier local, cache offline)
 * și dați obiectul lui `parseBundle` (un singur fișier) sau `parseFiles` (manifest + fișierele separate).
 */

export const REPLAY_FORMAT = 'flow-replay@1';
export type Variant = 'A' | 'B';
export interface Zone { index: number; id: string; name: string; short: string; type: string; areaM2: number; capacityPersons: number }
export interface Manifest {
  format: string; packageVersion: string; kind: 'manifest'; dataKind: 'SYNTHETIC'; mode: 'REPLAY'; notice: string; generatedAt: string;
  engine: { version: string; fingerprint: string; fingerprintAlgorithm: string };
  scenario: { id: string; title: string; date: string; events: { name: string; venue: string; startMinute: number; endMinute: number }[] };
  people: number; seeds: number[]; variants: Record<string, string>;
  time: { stepMinutes: number; steps: number; startMinute: number; crossesMidnight: boolean };
  zones: Zone[]; densityStatus: { thresholds: { aglomerat: number; foarteAglomerat: number } }; units: Record<string, string>;
  files: Record<string, { sha256: string }>;
}
interface Base { format: string; dataKind: 'SYNTHETIC'; mode: 'REPLAY'; scenario: string; engine: { version: string; fingerprint: string } }
export interface RunData extends Base {
  kind: 'run'; variant: Variant; seed: number; people: number; kpi: Record<string, number | null>;
  series: { occupancy: number[][]; present: number[]; entries: number[]; departures: number[]; revenueLei: number[] };
  zoneExposurePersonMin: number[]; alerts: { step: number; untilStep: number; zoneId: string }[];
}
export interface KpiMean { mean: number; sd: number; ci95: [number, number]; n: number }
export interface MeanData extends Base { kind: 'mean'; variant: Variant; seeds: number[]; n: number; statistic: string; kpi: Record<string, KpiMean>; series: { occupancyMean: number[][]; occupancySd: number[][] } }
export interface KpiDiff { diffMean: number; diffCi95: [number, number]; pctMean: number | null; pctCi95: [number, number] | null; pairedSeeds: number[] }
export interface ComparisonData extends Base { kind: 'comparison'; reference: Variant; variant: Variant; seeds: number[]; statistic: string; kpi: Record<string, KpiDiff> }

export class ReplayError extends Error {}
const fail = (m: string): never => { throw new ReplayError(m); };
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

function checkCommon(x: unknown, where: string, m: Manifest | null): asserts x is Base & Record<string, unknown> {
  if (!isObj(x)) fail(`${where}: nu e obiect`);
  const o = x as Record<string, unknown>;
  if (o.format !== REPLAY_FORMAT) fail(`${where}: format ${String(o.format)} (aștept ${REPLAY_FORMAT})`);
  if (o.dataKind !== 'SYNTHETIC') fail(`${where}: dataKind trebuie să fie SYNTHETIC`);
  if (o.mode !== 'REPLAY') fail(`${where}: mode trebuie să fie REPLAY`);
  if (m && isObj(o.engine) && o.engine.fingerprint !== m.engine.fingerprint) fail(`${where}: amprenta motorului ${String(o.engine.fingerprint)} ≠ manifest ${m.engine.fingerprint}`);
}
function checkMatrix(a: unknown, rows: number, cols: number, where: string) {
  if (!Array.isArray(a) || a.length !== rows || a.some((r) => !Array.isArray(r) || r.length !== cols || r.some((v) => typeof v !== 'number'))) fail(`${where}: matrice ${rows}×${cols} invalidă`);
}

/** Verifică manifestul. */
export function parseManifest(x: unknown): Manifest {
  checkCommon(x, 'manifest', null);
  const m = x as unknown as Manifest;
  if (m.kind !== 'manifest') fail('manifest: kind');
  if (!Array.isArray(m.zones) || !m.zones.length || m.zones.some((z, i) => z.index !== i || typeof z.id !== 'string' || !(z.capacityPersons > 0))) fail('manifest: zone invalide');
  if (!(m.time?.stepMinutes === 5 && m.time.steps > 0 && typeof m.time.startMinute === 'number')) fail('manifest: timp invalid');
  if (!isObj(m.engine) || typeof m.engine.fingerprint !== 'string' || typeof m.engine.version !== 'string') fail('manifest: motor');
  return m;
}
export type FileData = RunData | MeanData | ComparisonData;
/** Verifică un fișier de date (run / mean / comparison) față de manifest. */
export function parseFile(x: unknown, m: Manifest, where = 'fișier'): FileData {
  checkCommon(x, where, m);
  const o = x as unknown as FileData; const S = m.time.steps, Z = m.zones.length;
  if (o.kind === 'run') { checkMatrix(o.series?.occupancy, S, Z, `${where}.occupancy`); if (o.series.present.length !== S) fail(`${where}: present`); if (o.zoneExposurePersonMin.length !== Z) fail(`${where}: expunere`); }
  else if (o.kind === 'mean') { checkMatrix(o.series?.occupancyMean, S, Z, `${where}.occupancyMean`); checkMatrix(o.series.occupancySd, S, Z, `${where}.occupancySd`); }
  else if (o.kind !== 'comparison') fail(`${where}: kind necunoscut`);
  return o;
}

export class Replay {
  readonly manifest: Manifest; private files: Record<string, FileData>;
  constructor(manifest: Manifest, files: Record<string, FileData>) { this.manifest = manifest; this.files = files; }
  get notice() { return this.manifest.notice; }
  get zones() { return this.manifest.zones; }
  get seeds() { return this.manifest.seeds; }
  /** date pe o singură sămânță */
  run(variant: Variant, seed: number): RunData { return (this.files[`runs/${this.manifest.scenario.id}-${variant}-${seed}.json`] as RunData) ?? fail(`lipsește rularea ${variant}/${seed}`); }
  /** media între semințe (separată de datele pe sămânță) */
  mean(variant: Variant): MeanData { return (this.files[`means/${this.manifest.scenario.id}-${variant}.json`] as MeanData) ?? fail(`lipsește media ${variant}`); }
  comparison(): ComparisonData { return (this.files[`means/${this.manifest.scenario.id}-B-vs-A.json`] as ComparisonData) ?? fail('lipsește comparația B vs A'); }
  zoneIndex(id: string): number { const i = this.manifest.zones.findIndex((z) => z.id === id); return i >= 0 ? i : fail(`zonă necunoscută: ${id}`); }
  /** ocuparea unei zone la un pas: pe sămânță sau media */
  occupancy(variant: Variant, source: number | 'mean', zoneId: string, step: number): number {
    const z = this.zoneIndex(zoneId); this.checkStep(step);
    return source === 'mean' ? this.mean(variant).series.occupancyMean[step][z] : this.run(variant, source).series.occupancy[step][z];
  }
  /** densitate în % din capacitate și nivelul (0 normal, 1 aglomerat ≥60, 2 foarte aglomerat ≥85) */
  density(variant: Variant, source: number | 'mean', zoneId: string, step: number) {
    const pct = (100 * this.occupancy(variant, source, zoneId, step)) / this.manifest.zones[this.zoneIndex(zoneId)].capacityPersons;
    const t = this.manifest.densityStatus.thresholds; return { pct, level: (pct >= t.foarteAglomerat ? 2 : pct >= t.aglomerat ? 1 : 0) as 0 | 1 | 2 };
  }
  /** ora unui pas: minute de la miezul nopții zilei scenariului, ceasul HH:MM și dacă e după miezul nopții */
  stepTime(step: number) { this.checkStep(step); return stepTime(this.manifest, step); }
  private checkStep(step: number) { if (!Number.isInteger(step) || step < 0 || step >= this.manifest.time.steps) fail(`pas în afara domeniului: ${step}`); }
}
export function stepTime(m: Pick<Manifest, 'time'>, step: number) {
  const minuteOfDay = m.time.startMinute + m.time.stepMinutes * step; const dayOffset = Math.floor(minuteOfDay / 1440); const mm = minuteOfDay % 1440;
  return { step, minuteOfDay, dayOffset, afterMidnight: dayOffset > 0, clock: `${String(Math.floor(mm / 60)).padStart(2, '0')}:${String(mm % 60).padStart(2, '0')}` };
}

/** Un singur fișier: data/replay-bundle.json */
export function parseBundle(x: unknown): Replay {
  if (!isObj(x) || x.kind !== 'bundle') fail('bundle: kind');
  const b = x as { manifest: unknown; files: Record<string, unknown>; dataKind?: unknown; mode?: unknown; format?: unknown };
  if (b.format !== REPLAY_FORMAT || b.dataKind !== 'SYNTHETIC' || b.mode !== 'REPLAY') fail('bundle: format/dataKind/mode');
  return parseFiles(b.manifest, b.files);
}
/** Manifest + fișierele separate (cheile = căile din manifest.files, ex. "runs/festival-A-2027.json"). */
export function parseFiles(manifest: unknown, files: Record<string, unknown>): Replay {
  const m = parseManifest(manifest); const out: Record<string, FileData> = {};
  for (const name of Object.keys(m.files)) { if (!(name in files)) fail(`lipsește ${name}`); out[name] = parseFile(files[name], m, name); }
  return new Replay(m, out);
}
/** Ajutor opțional: încarcă prin orice funcție de tip fetch (globală sau dată de aplicație), de la o bază URL sau o cale relativă. */
export async function loadBundle(url: string, fetchImpl?: (u: string) => Promise<{ ok: boolean; status?: number; json(): Promise<unknown> }>): Promise<Replay> {
  const f = fetchImpl ?? (globalThis as unknown as { fetch?: typeof fetchImpl }).fetch; if (!f) fail('nu există fetch: dați fetchImpl sau folosiți parseBundle cu obiectul deja citit');
  const r = await f!(url); if (!r.ok) fail(`citirea ${url} a eșuat (${r.status ?? '?'})`);
  return parseBundle(await r.json());
}
