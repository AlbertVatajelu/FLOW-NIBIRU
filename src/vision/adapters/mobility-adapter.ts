/**
 * MobilityAdapter: exporturile RES011 (OD pe pas, fluxuri pe zone, redirecționări FLOW din cubul deciziilor),
 * încărcate leneș, câte o rulare. Dacă lipsesc, întoarce `null` și un motiv clar; nu inventează fluxuri.
 * Atenție (din exporturi, `limitations`): schimbarea de zonă e instantanee în model; o tranziție OD NU e o traversare
 * pietonală observată. Traseele desenate pe alei sunt ilustrative (vezi docs/INTEGRITATE.md).
 */
import type { MobilityRun, Variant } from '../core/types';
import type { Hasher } from './replay-adapter';

interface Index { runs: Record<string, { file: string; sha256: string }> }

export class MobilityAdapter {
  private cache = new Map<string, Promise<MobilityRun | null>>();
  private index: Promise<Index | null>;
  lastError: string | null = null;

  constructor(private baseUrl: string, private fetchImpl: (url: string) => Promise<Response> = (u) => fetch(u), private hasher?: Hasher) {
    this.index = this.fetchText(`${baseUrl}mobility/index.json`).then((t) => (t ? (JSON.parse(t) as Index) : null));
  }

  private async fetchText(url: string): Promise<string | null> {
    try {
      const r = await this.fetchImpl(url);
      if (!r.ok) { this.lastError = `${url}: HTTP ${r.status}`; return null; }
      return await r.text();
    } catch (e) { this.lastError = `${url}: ${(e as Error).message}`; return null; }
  }

  get(variant: Variant, seed: number): Promise<MobilityRun | null> {
    const key = `${variant}-${seed}`;
    let p = this.cache.get(key);
    if (!p) {
      p = (async () => {
        const idx = await this.index;
        const entry = idx?.runs[key];
        if (!entry) { this.lastError = this.lastError ?? `nu există date de mobilitate pentru ${key}`; return null; }
        const text = await this.fetchText(this.baseUrl + entry.file);
        if (!text) return null;
        if (this.hasher) {
          const h = await this.hasher(text);
          if (h !== entry.sha256) { this.lastError = `integritate: sha256 diferit pentru ${entry.file}`; return null; }
        }
        const run = JSON.parse(text) as MobilityRun;
        if (run.dataKind !== 'SYNTHETIC' || run.variant !== variant || run.seed !== seed) { this.lastError = `${entry.file}: metadate neașteptate`; return null; }
        return run;
      })();
      this.cache.set(key, p);
    }
    return p;
  }
}
