// Ajutoare pentru testele care compară zilele simulate cu vectorii din kit, copiați în date/vectori/.
import { readFileSync } from 'node:fs';
import type { DayResult } from './daysim';

const VECT = new URL('../date/vectori/', import.meta.url);

export const vectorCsv = (f: string) =>
  readFileSync(new URL(f, VECT), 'utf8')
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((l) => l.split(';'));

export const vectorJson = (f: string) => JSON.parse(readFileSync(new URL(f, VECT), 'utf8'));

// O zi din zile.md (titlul secțiunii, de exemplu `festival · {"flow":false,"deals":false}`): rândurile ei,
// după eticheta dinaintea primelor „: ”; „oameni pe zone” are în plus rândurile pașilor.
export function zileDay(heading: string): { line: Record<string, string>; steps: number[]; people: string[] } {
  const md = readFileSync(new URL('zile.md', VECT), 'utf8').split(/\r?\n/);
  const at = md.findIndex((l) => l.startsWith(`## ${heading} `));
  if (at < 0) throw new Error(`zile.md: lipsește ziua ${heading}`);
  const rows: string[] = [];
  for (let k = at + 1; k < md.length && !md[k].startsWith('## '); k++) rows.push(md[k]);
  const line: Record<string, string> = {};
  for (const r of rows) {
    const c = r.indexOf(': ');
    if (c > 0 && !r.startsWith('  ')) line[r.slice(0, c)] = r.slice(c + 2);
  }
  const h = rows.findIndex((r) => r.startsWith('oameni pe zone la pașii '));
  const steps = rows[h].slice('oameni pe zone la pașii '.length, -1).split(',').map(Number);
  const people = rows.slice(h + 1, h + 1 + steps.length).map((r) => r.trim());
  return { line, steps, people };
}

// Primul pas și prima coloană diferite (zonele, vânzările cumulate, vânzările pierdute cumulate), sau null.
export function firstDiff(day: DayResult, rows: string[][]): string | null {
  for (let s = 0; s < rows.length; s++) {
    const mine = [...day.areaSeries[s], day.revenueSeries[s], day.lostSeries[s]];
    const ref = rows[s].slice(2).map(Number);
    const c = ref.findIndex((v, k) => v !== mine[k]);
    if (c >= 0) return `pasul ${s} (${rows[s][1]}), coloana ${c}: ${mine[c]} în loc de ${ref[c]}\n eu:  ${mine.join(' ')}\n kit: ${ref.join(' ')}`;
  }
  return rows.length === day.areaSeries.length ? null : `${day.areaSeries.length} pași în loc de ${rows.length}`;
}
