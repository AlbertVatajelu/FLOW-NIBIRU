// Ajutoare pentru testele care compară zilele simulate cu vectorii din kit, copiați în date/vectori/.
import { readFileSync } from 'node:fs';
import type { DayResult } from './daysim';
import { SCENARIOS, type Scenario } from '../shared/world';

const VECT = new URL('../date/vectori/', import.meta.url);

// Scenariile din kit pentru care există vectori (08a §7): festivalul (ziua NIBIRU din aplicație), plus trei zile
// scoase din aplicație, păstrate aici doar ca date de test, ca vectorii lor să verifice în continuare motorul.
const at = (h: number, m = 0) => h * 60 + m;
export const KIT_SCENARIOS: Scenario[] = [
  SCENARIOS[0],
  {
    id: 'promenada',
    title: 'Seară fără festival',
    date: 'Luni, 19 iulie 2027',
    about: 'Arena este închisă. Tot publicul stă pe Promenadă, iar Smiley cântă la Central Stage la 22:00.',
    events: [
      { venue: 'NIBIRU Central Stage', name: 'Smiley', start: at(22), end: at(23), pull: 3 },
      { venue: 'Berăria NIBIRU by Ursus', name: 'Alex Botea', start: at(22), end: at(24), pull: 8, ticketShare: 0.06 },
    ],
  },
  {
    id: 'rock',
    title: 'Weekend de festival rock',
    date: 'Duminică, 1 august 2027',
    about: 'Rock Days în Arena de la 18:00, Alex Velea la Central Stage și Tzancă Uraganu la Berărie.',
    events: [
      { venue: 'NIBIRU Arena', name: 'Rock Days', start: at(18), end: at(27), pull: 5, ticketShare: 0.3 },
      { venue: 'NIBIRU Arena', name: 'Rock Days · oră de vârf (ipoteză)', start: at(21, 30), end: at(23, 30), pull: 12, ticketShare: 0.3 },
      { venue: 'NIBIRU Central Stage', name: 'Alex Velea', start: at(22), end: at(23), pull: 2.2 },
      { venue: 'Berăria NIBIRU by Ursus', name: 'Tzancă Uraganu', start: at(22), end: at(24), pull: 9, ticketShare: 0.07 },
    ],
  },
  {
    id: 'headliner',
    title: 'Seară cu headliner',
    date: 'Joi, 15 iulie 2027',
    about:
      'Programul din 15 iulie. În plus, la 00:30, când se termină ora de vârf Galaxia, o parte din publicul Arenei pleacă acasă în 30 de minute (ipoteză).',
    events: SCENARIOS[0].events,
    exitWave: { event: 'Galaxia · oră de vârf (ipoteză)' },
  },
];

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
