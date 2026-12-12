// Simularea pe zile calculată la build, pentru Vercel (04 §9): acolo nu există serverul Node, deci HUD-ul
// citește rularea implicită din fișiere statice. Rulează după `vite build` și scrie în dist/sim/:
// run.json (rezultatul rulării) și status.json (starea, cu static = true și livePort = 0).
import { mkdirSync, writeFileSync } from 'node:fs';
import { DEFAULT_CONFIG, runAll } from '../server/daysim';

const dir = new URL('../dist/sim/', import.meta.url);
mkdirSync(dir, { recursive: true });

const run = await runAll(DEFAULT_CONFIG);
const status = { busy: false, runId: Date.now(), defaults: DEFAULT_CONFIG, livePort: 0, static: true };
writeFileSync(new URL('run.json', dir), JSON.stringify(run));
writeFileSync(new URL('status.json', dir), JSON.stringify(status));
console.log(`[FLOW] Simulare statică gata în ${run.tookMs} ms, scrisă în dist/sim/.`);
