/**
 * ReplayDataProvider: citește pachetul flow-replay-v1 (copiat din tag-ul git `flow-replay-v1`) prin loaderul
 * original (`flow-replay-loader.ts`, copie neschimbată) și verifică integritatea: sha256 al fiecărui fișier din
 * bundle față de `manifest.files[f].sha256` (aceeași regulă ca în README-ul pachetului).
 * Dacă citirea sau verificarea eșuează, se aruncă o eroare clară. Nu se înlocuiește nimic cu date inventate.
 */
import { parseBundle, type Replay, type RunData, type Manifest, ReplayError } from './flow-replay-loader';
import type { Variant } from '../core/types';

export type Hasher = (text: string) => Promise<string>;

export async function webSha256(text: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new ReplayError('Web Crypto indisponibil (context nesigur): integritatea nu poate fi verificată');
  const buf = await subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface Integrity { verified: boolean; files: number; method: string; failures: string[] }

export class ReplayDataProvider {
  readonly kind = 'replay' as const;
  private constructor(readonly replay: Replay, readonly integrity: Integrity) {}

  /** Construiește din obiectul JSON deja citit; verifică sha256 pe fiecare fișier. */
  static async fromBundle(bundle: unknown, hasher: Hasher = webSha256): Promise<ReplayDataProvider> {
    const replay = parseBundle(bundle); // validări de format, SYNTHETIC/REPLAY, amprenta motorului, forma matricelor
    const files = (bundle as { files: Record<string, unknown> }).files;
    const failures: string[] = [];
    for (const [name, meta] of Object.entries(replay.manifest.files)) {
      const h = await hasher(JSON.stringify(files[name]));
      if (h !== meta.sha256) failures.push(name);
    }
    if (failures.length) throw new ReplayError(`integritate: sha256 diferit pentru ${failures.join(', ')}`);
    return new ReplayDataProvider(replay, { verified: true, files: Object.keys(replay.manifest.files).length, method: 'SHA-256 peste JSON.stringify(fișier), față de manifest.files', failures });
  }

  static async load(url: string, fetchImpl: typeof fetch = fetch, hasher?: Hasher): Promise<ReplayDataProvider> {
    let res: Response;
    try { res = await fetchImpl(url); } catch (e) { throw new ReplayError(`replay-ul nu a putut fi citit (${url}): ${(e as Error).message}`); }
    if (!res.ok) throw new ReplayError(`replay-ul nu a putut fi citit (${url}): HTTP ${res.status}`);
    return ReplayDataProvider.fromBundle(await res.json(), hasher);
  }

  get manifest(): Manifest { return this.replay.manifest; }
  get notice(): string { return this.replay.notice; }
  get zones() { return this.replay.zones; }
  get seeds() { return this.replay.seeds; }
  get steps() { return this.replay.manifest.time.steps; }
  zoneIndex(id: string) { return this.replay.zoneIndex(id); }
  capacity(id: string) { return this.replay.manifest.zones[this.zoneIndex(id)].capacityPersons; }
  run(variant: Variant, seed: number): RunData { return this.replay.run(variant, seed); }
  /** comparația pereche B − A pe toate semințele (medie și IC 95%), din pachetul replay */
  comparison() { return this.replay.comparison(); }
  /** ocuparea unei zone (după ID, nu după ordinea din matrice) */
  occupancy(variant: Variant, seed: number, zoneId: string, step: number) { return this.replay.occupancy(variant, seed, zoneId, step); }
  /** rândul de ocupare al unui pas, în ordinea manifest.zones */
  occupancyRow(variant: Variant, seed: number, step: number): number[] { return this.run(variant, seed).series.occupancy[step]; }
  density(variant: Variant, seed: number, zoneId: string, step: number) { return this.replay.density(variant, seed, zoneId, step); }
  stepTime(step: number) { return this.replay.stepTime(step); }
  /** alertele active la pasul s (alerta e publică de la `step` până înainte de `untilStep`) */
  activeAlerts(variant: Variant, seed: number, step: number) {
    return this.run(variant, seed).alerts.filter((a) => a.step <= step && step < a.untilStep);
  }
  /** maximul de ocupare al fiecărei zone peste toate rulările (pentru bugetul fix de particule) */
  maxOccupancyByZone(): number[] {
    const Z = this.zones.length, out = new Array(Z).fill(0);
    for (const v of ['A', 'B'] as Variant[]) for (const s of this.seeds) for (const row of this.run(v, s).series.occupancy) for (let z = 0; z < Z; z++) out[z] = Math.max(out[z], row[z]);
    return out;
  }
}
