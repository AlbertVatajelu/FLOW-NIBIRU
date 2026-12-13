/**
 * T18 (partea fără browser), T21: date opționale lipsă, modulul fără dependențe de laborator.
 * FLOW: T22 (laboratorul lui Vision, sources/) și verificarea dist/ (acum build-ul întregii aplicații) s-au scos.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { MobilityAdapter } from '../adapters/mobility-adapter';
import { UnavailableForecastProvider } from '../adapters/forecast-adapter';
import { ROOT, VISION } from './helpers';

const walk = (dir: string, out: string[] = []): string[] => {
  for (const f of readdirSync(dir)) { const p = join(dir, f); if (statSync(p).isDirectory()) walk(p, out); else out.push(p); }
  return out;
};
const fsFetch = (map: (url: string) => string | null) => async (url: string) => {
  const path = map(url);
  if (!path || !existsSync(path)) return new Response('lipsă', { status: 404 });
  return new Response(readFileSync(path, 'utf8'), { status: 200 });
};

describe('T18 · datele opționale lipsă produc un mesaj clar, nu valori inventate', () => {
  it('fără indexul de mobilitate: niciun flux, mesaj cu motivul', async () => {
    const m = new MobilityAdapter('/x/', fsFetch(() => null));
    expect(await m.get('B', 2030)).toBeNull();
    expect(m.lastError).toMatch(/HTTP 404/);
  });

  it('prognoza fără date compatibile: dezactivată, cu motivul în română', () => {
    const f = new UnavailableForecastProvider();
    expect(f.available).toBe(false);
    expect(f.horizons()).toEqual([]);
    expect(f.forecast()).toBeNull();
    expect(f.reason).toMatch(/Prognoză indisponibilă/);
  });
});

describe('T21 · build-ul nu depinde la rulare de laborator (dev/)', () => {
  const srcFiles = walk(VISION).filter((f) => /\.(ts|js)$/.test(f) && !/[\\/]tests[\\/]/.test(f)); // FLOW: modulul, fără teste
  const ALLOWED_BARE = [/^three$/, /^three\/addons\//, /^@fontsource(-variable)?\//, /^qrcode-generator$/];

  it('toate importurile din src/ rămân în proiect sau sunt dependențe declarate', () => {
    const bad: string[] = [];
    for (const f of srcFiles) {
      const text = readFileSync(f, 'utf8');
      for (const m of text.matchAll(/(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|new URL\(\s*['"]([^'"]+)['"]/g)) {
        const spec = m[1] ?? m[2] ?? m[3];
        if (spec.startsWith('.')) {
          const target = resolve(dirname(f), spec);
          if (relative(VISION, target).startsWith('..')) bad.push(`${relative(ROOT, f)} → ${spec}`);
        } else if (!ALLOWED_BARE.some((r) => r.test(spec))) bad.push(`${relative(ROOT, f)} → ${spec}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('nicio cale spre laborator sau spre acest calculator în src/', () => {
    const hits = srcFiles.filter((f) => /simulare[\\/]+dev|dev-215n|C:[\\/]+Users/i.test(readFileSync(f, 'utf8'))).map((f) => relative(ROOT, f));
    expect(hits).toEqual([]);
  });
});
