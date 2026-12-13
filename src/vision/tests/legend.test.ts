/**
 * Legenda hărții oficiale NIBIRU 2026 (src/vision/tests/legenda-oficiala.json, din sursele lui Vision) și legătura ei cu cele 146 de locuri
 * (geo.venues: code, group, pin, officialName), construită de scripts/build-data.mjs.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { OfficialGroup } from '../core/types';
import { ROOT, geo, readJson } from './helpers';

interface Entry { cod: string | null; nume: string; trimitere?: string }
interface Group { id: string; titlu: string; pin: 'mov' | 'magenta' | null; culoare: string | null; intrari: Entry[] }
interface Legend { sursa: string; metoda: string; grupuri: Group[] }

const leg = readJson<Legend>('src/vision/tests/legenda-oficiala.json');
const grp = (id: string) => leg.grupuri.find((g) => g.id === id)!;
const codes = (id: string) => grp(id).intrari.filter((e) => !e.trimitere).map((e) => e.cod);
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => String(a + i));
const letters = (s: string) => s.split('');
const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

describe('legenda oficială (transcrierea)', () => {
  it('are sursa, metoda și cele 9 grupuri, în ordinea de pe hartă', () => {
    expect(leg.sursa).toMatch(/Harta oficială 2026/);
    expect(leg.metoda.length).toBeGreaterThan(20);
    expect(leg.grupuri.map((g) => g.id)).toEqual(['locatii', 'experiente', 'sport', 'music', 'food', 'cafe', 'fashion', 'parteneri', 'facilitati']);
  });

  it('codurile fiecărui grup sunt cele tipărite (Parteneri fără I; Music Spot fără U)', () => {
    expect(codes('locatii')).toEqual(letters('ABCD'));
    expect(codes('experiente')).toEqual(letters('EFGHIJKLMN'));
    expect(codes('sport')).toEqual(letters('OPQ'));
    expect(codes('music')).toEqual(letters('RSTV'));
    expect(codes('food')).toEqual(range(1, 48));
    expect(codes('cafe')).toEqual(range(49, 56));
    expect(codes('fashion')).toEqual(range(1, 27));
    expect(codes('parteneri')).toEqual([...letters('ABCDEFGHJKLMNOPQR'), ...letters('STUVY')]);
    expect(grp('facilitati').intrari.every((e) => e.cod === null)).toBe(true);
    expect(grp('facilitati').intrari).toHaveLength(14);
  });

  it('culorile pinilor: mov pentru Locații…Cafenea, magenta pentru Fashion și Parteneri', () => {
    for (const id of ['locatii', 'experiente', 'sport', 'music', 'food', 'cafe']) expect([grp(id).pin, grp(id).culoare]).toEqual(['mov', '#8e2388']);
    for (const id of ['fashion', 'parteneri']) expect([grp(id).pin, grp(id).culoare]).toEqual(['magenta', '#e6379f']);
    expect(grp('facilitati').pin).toBeNull();
  });

  it('singura trimitere: „17 PIZZA MAFIA” la Music Spot = Food Corner 17', () => {
    const refs = leg.grupuri.flatMap((g) => g.intrari.filter((e) => e.trimitere).map((e) => ({ g: g.id, ...e })));
    expect(refs).toEqual([{ g: 'music', cod: '17', nume: 'PIZZA MAFIA', trimitere: 'food' }]);
    expect(grp('food').intrari.find((e) => e.cod === '17')!.nume).toBe('PIZZA MAFIA');
  });

  it('numele sunt cu majuscule, cum sunt tipărite (doar „by” e cu litere mici)', () => {
    for (const g of leg.grupuri) for (const e of g.intrari) expect(e.nume.replace(/ by /g, ' BY '), e.nume).toBe(e.nume.toUpperCase());
  });
});

describe('locurile (146) legate de legenda oficială', () => {
  const g = geo();
  const named = g.venues.filter((v) => v.group !== 'bar');
  const byGroup = (id: OfficialGroup) => g.venues.filter((v) => v.group === id);

  it('ordinea, numărul și pozițiile locurilor sunt neschimbate față de locuri-146.csv', () => {
    const [, ...rows] = readFileSync(resolve(ROOT, 'scripts/data/locuri-146.csv'), 'utf8').trim().split(/\r?\n/);
    expect(g.venues).toHaveLength(146);
    rows.forEach((line, i) => {
      const [id, nume, cat, x, y, zi, zid] = line.split(';');
      const v = g.venues[i];
      expect([v.id, v.name, v.cat, v.units[0], v.units[1], v.zoneIndex, v.zoneId]).toEqual([+id, nume, cat, +x, +y, +zi, zid]);
    });
  });

  it('fiecare loc are grup și pin; locurile cu nume au cod și numele oficial, barurile generice nu', () => {
    for (const v of g.venues) {
      expect(v.group, v.name).toBeDefined();
      expect(['mov', 'magenta'], v.name).toContain(v.pin);
    }
    for (const v of named) {
      expect(v.code, v.name).toBeTruthy();
      expect(v.officialName, v.name).toBeTruthy();
    }
    const bars = byGroup('bar');
    expect(bars.map((v) => v.name)).toEqual(range(1, 20).map((n) => `Bar ${n}`));
    for (const v of bars) expect([v.cat, v.pin, v.code, v.officialName]).toEqual(['cafe', 'mov', undefined, undefined]);
  });

  it('câte locuri are fiecare grup, cu codurile așteptate', () => {
    const sorted = (id: OfficialGroup) => byGroup(id).map((v) => v.code!).sort((a, b) => (+a - +b) || a.localeCompare(b));
    expect(sorted('food')).toEqual(range(1, 48));
    expect(sorted('cafe')).toEqual(range(49, 56));
    expect(sorted('fashion')).toEqual(range(1, 27));
    expect(sorted('parteneri')).toEqual(codes('parteneri'));
    expect(sorted('locatii')).toEqual(letters('ABCD'));
    expect(sorted('experiente')).toEqual(letters('EFGHIJKLMN'));
    expect(sorted('sport')).toEqual(letters('OPQ'));
    expect(sorted('music')).toEqual(letters('RSTV'));
    // categoria din CSV: cafe 28 = 8 cafenele cu cod + 20 de baruri generice
    expect(g.venues.filter((v) => v.cat === 'cafe')).toHaveLength(28);
  });

  it('perechea (grup, cod) e unică și fiecare intrare cu cod din legendă e folosită exact o dată', () => {
    const keys = named.map((v) => `${v.group}/${v.code}`);
    expect(new Set(keys).size).toBe(keys.length);
    const entries = leg.grupuri.filter((x) => x.pin).flatMap((x) => x.intrari.filter((e) => e.cod && !e.trimitere).map((e) => `${x.id}/${e.cod}`));
    expect([...keys].sort()).toEqual([...entries].sort());
  });

  it('numele oficial corespunde numelui locului (fără diacritice, fără „(2)”) și pinul e culoarea grupului', () => {
    for (const v of named) {
      expect(norm(v.officialName!), v.name).toBe(norm(v.name.replace(/\s*\(\d+\)$/, '')));
      expect(v.pin, v.name).toBe(grp(v.group!).pin);
      expect(grp(v.group!).intrari.find((e) => e.cod === v.code && !e.trimitere)!.nume).toBe(v.officialName);
    }
  });

  it('cazurile speciale: The Fool (D, Locații), Pizza Mafia (Food 17), Miniso de două ori, Jägermeister, Piațeta', () => {
    const at = (name: string) => g.venues.find((v) => v.name === name)!;
    const pick = (name: string) => { const v = at(name); return [v.group, v.code, v.pin, v.officialName]; };
    expect(at('The Fool Stand-up Comedy').cat).toBe('experienta');
    expect(pick('The Fool Stand-up Comedy')).toEqual(['locatii', 'D', 'mov', 'THE FOOL STAND-UP COMEDY']);
    expect(pick('Pizza Mafia')).toEqual(['food', '17', 'mov', 'PIZZA MAFIA']);
    expect(pick('Miniso')).toEqual(['fashion', '21', 'magenta', 'MINISO']);
    expect(pick('Miniso (2)')).toEqual(['fashion', '27', 'magenta', 'MINISO']);
    expect(pick('Jägermeister')).toEqual(['parteneri', 'S', 'magenta', 'JAGERMEISTER']);
    expect(pick('Piațeta NIBIRU')).toEqual(['music', 'V', 'mov', 'PIAȚETA NIBIRU']);
    expect(pick('Lidl')).toEqual(['parteneri', 'D', 'magenta', 'LIDL']);
    expect(pick('Tiroliana Lidl')).toEqual(['experiente', 'J', 'mov', 'TIROLIANA LIDL']);
  });
});
