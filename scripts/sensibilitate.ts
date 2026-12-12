// Studiul de sensibilitate (08e §5): cheamă funcția zilei direct, fără aducerea setărilor în limite, pe fiecare
// scenariu și pe 5 semințe (2027–2031): ziua fără FLOW o dată și ziua cu FLOW și reduceri pentru fiecare combinație
// adopție × rata de urmare. Scrie câte un tabel Markdown pe măsură. Rulare: npx tsx scripts/sensibilitate.ts (~4–10 min)
import { DEFAULT_CONFIG, runDay, type Kpi } from '../server/daysim';
import { ALL_SCENARIOS } from '../shared/world';

const SEEDS = [2027, 2028, 2029, 2030, 2031];
const ADOPTION = [0.1, 0.2, 0.4];
const FOLLOW = [0.05, 0.1, 0.25];
const MEASURES: [string, keyof Kpi][] = [
  ['Persoane-minute în „Foarte aglomerat”', 'crowdedPersonMin'],
  ['Vânzări încasate', 'revenue'],
  ['Vânzări pierdute la coadă', 'lostSales'],
  ['Drumuri făcute degeaba', 'wastedTrips'],
];

// effects[măsură][combinație][scenariu] = procentele pe semințe
const effects = MEASURES.map(() => ADOPTION.flatMap(() => FOLLOW.map(() => ALL_SCENARIOS.map(() => [] as number[]))));
for (const [k, sc] of ALL_SCENARIOS.entries()) {
  for (const seed of SEEDS) {
    const base = runDay(sc, { flow: false, deals: false, jackpot: false }, { ...DEFAULT_CONFIG, seed }).kpi;
    ADOPTION.forEach((adoption, a) =>
      FOLLOW.forEach((followRate, f) => {
        const flow = runDay(sc, { flow: true, deals: true, jackpot: false }, { ...DEFAULT_CONFIG, seed, adoption, followRate }).kpi;
        MEASURES.forEach(([, key], m) => {
          const pct = base[key] === 0 ? 0 : ((flow[key] - base[key]) / base[key]) * 100;
          effects[m][a * FOLLOW.length + f][k].push(pct);
        });
      }),
    );
    console.error(`${sc.title}, sămânța ${seed}: gata`);
  }
}

// Semnul ca în 09b: „−” (U+2212) pentru negative, „+” altfel (deci și „+0,0”, „−0,0”).
const fmt = (x: number) => (x < 0 ? '−' : '+') + Math.abs(x).toFixed(1).replace('.', ',');
const pct = (x: number) => `${Math.round(x * 100)}%`;
MEASURES.forEach(([title], m) => {
  console.log(`### ${title}, cu FLOW față de fără FLOW (media pe 5 rulări, între paranteze minim … maxim)\n`);
  console.log(`| Aplicația | Urmează | ${ALL_SCENARIOS.map((s) => s.title).join(' | ')} |`);
  console.log(`|---|---|${ALL_SCENARIOS.map(() => '---').join('|')}|`);
  ADOPTION.forEach((adoption, a) =>
    FOLLOW.forEach((followRate, f) => {
      const cells = effects[m][a * FOLLOW.length + f].map((xs) => {
        const mean = xs.reduce((t, x) => t + x, 0) / xs.length;
        return `${fmt(mean)}% (${fmt(Math.min(...xs))} … ${fmt(Math.max(...xs))})`;
      });
      console.log(`| ${pct(adoption)} | ${pct(followRate)} | ${cells.join(' | ')} |`);
    }),
  );
  console.log('');
});
