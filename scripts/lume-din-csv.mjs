// Scrie în shared/world.ts, între marcaje, lista RAW a celor 146 de locuri din scripts/data/locuri-146.csv
// (copiat ca atare din date/ al kitului; separatorul „;”, punctul zecimal): numele, categoria și pixelii legendei.
// CSV-ul dă x = px / 1,92 cu 4 zecimale; pixelii se recuperează (întregi) și se verifică la 4 zecimale (08a §2).
// Rulare: node scripts/lume-din-csv.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const rows = readFileSync(here('./data/locuri-146.csv'), 'utf8')
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .map((l) => l.split(';'));
const q = (s) => `'${s.replace(/'/g, "\\'")}'`;

const px = (v, id) => {
  const p = Math.round(Number(v) * 1.92);
  if ((p / 1.92).toFixed(4) !== Number(v).toFixed(4)) throw new Error(`locul ${id}: ${v} nu e un pixel întreg / 1,92`);
  return p;
};

const raw = rows.map(([id, name, cat, x, y], i) => {
  if (Number(id) !== i) throw new Error(`id ${id} nu e poziția în listă (${i})`);
  return `  [${q(name)}, ${q(cat)}, ${px(x, id)}, ${px(y, id)}],`;
});

const block = [
  '// @@GENERAT-DIN-CSV@@ început (scripts/lume-din-csv.mjs; nu se editează de mână)',
  `export const RAW: [string, Cat, number, number][] = [\n${raw.join('\n')}\n];`,
  '// @@GENERAT-DIN-CSV@@ sfârșit',
].join('\n');

const file = here('../shared/world.ts');
const src = readFileSync(file, 'utf8');
const re = /\/\/ @@GENERAT-DIN-CSV@@ început[\s\S]*\/\/ @@GENERAT-DIN-CSV@@ sfârșit/;
if (!re.test(src)) throw new Error('marcajele @@GENERAT-DIN-CSV@@ lipsesc din shared/world.ts');
writeFileSync(file, src.replace(re, block));
console.log(`${raw.length} locuri scrise în shared/world.ts`);
