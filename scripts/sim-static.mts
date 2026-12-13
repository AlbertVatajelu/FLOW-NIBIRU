// Simularea pe zile calculată la build, pentru Vercel (04 §9): HUD-ul citește rularea implicită din fișiere statice.
// Rulează după `vite build` și scrie în dist/sim/: run.json (rezultatul rulării) și status.json (starea, cu static = true).
import { mkdirSync, writeFileSync } from 'node:fs';
import { DEFAULT_CONFIG, runAll } from '../server/daysim';
import { withoutOd } from '../shared/vision';

const dir = new URL('../dist/sim/', import.meta.url);
mkdirSync(dir, { recursive: true });

const run = await runAll(DEFAULT_CONFIG);
const status = { busy: false, runId: Date.now(), defaults: run.config, livePort: 0, static: true };
writeFileSync(new URL('run.json', dir), JSON.stringify(run, withoutOd));
// Fluxurile fiecărei zile pentru FLOW Vision (/api/sim/mobility/k în scripts/vercel-output.mjs).
run.days.forEach((d, k) => writeFileSync(new URL(`mobility-${k}.json`, dir), JSON.stringify(d.od ?? null)));
writeFileSync(new URL('status.json', dir), JSON.stringify(status));
console.log(`[FLOW] Simulare statică gata în ${run.tookMs} ms, scrisă în dist/sim/.`);
