// Lucrul local: aceeași aplicație ca pe Vercel, pe o singură adresă (http://localhost:3000): HUD-ul, /live și /p,
// demo-ul live prin cloudApp, cu Redis în memorie (niciodată baza din producție, chiar dacă .env are cheile), și
// simularea pe zile, calculată o dată pe un fir separat și păstrată în .cache/sim.json cât timp codul nu se schimbă.
import express from 'express';
import { Worker } from 'node:worker_threads';
import { DEFAULT_CONFIG, type SimRun } from './daysim';
import { cloudApp, memoryRedis } from './liveCloud';
import { readSimCache, simKey, writeSimCache } from './simCache';
import { withoutOd } from '../shared/vision';

try {
  process.loadEnvFile();
} catch {
  // fără .env: fără cheie de operator, fără AI
}

const PORT = Number(process.env.PORT) || 3000;
const app = express();

// ---- Simularea pe zile: din cache dacă amprenta se potrivește, altfel calculată pe un fir separat ----
let run: SimRun | null = null;
let busy = false;
const runId = Date.now();
const key = simKey(DEFAULT_CONFIG);
run = readSimCache(key);
if (run) console.log('[FLOW] Simularea pe zile citită din .cache/sim.json: codul și setările nu s-au schimbat.');
else {
  busy = true;
  const worker = new Worker(new URL('./simWorker.ts', import.meta.url), { workerData: DEFAULT_CONFIG });
  worker.on('message', (m: { type: 'first' | 'done'; run: SimRun }) => {
    run = m.run;
    if (m.type === 'done') {
      console.log(`[FLOW] Simularea pe zile gata în ${m.run.tookMs} ms.`);
      writeSimCache(key, m.run);
    }
  });
  worker.on('error', (e) => console.log('[FLOW] Simularea pe zile a eșuat:', e));
  worker.on('exit', () => (busy = false));
}
app.get('/api/sim', (_req, res) => void res.json({ busy, runId, defaults: DEFAULT_CONFIG, livePort: 0, static: true }));
app.get('/api/sim/run', (_req, res) => void res.type('json').send(JSON.stringify(run, withoutOd)));
// Fluxurile zilei k pentru FLOW Vision (pe Vercel: dist/sim/mobility-k.json, scris de scripts/sim-static.mts).
app.get('/api/sim/mobility/:k', (req, res) => {
  const od = run?.days[Number(req.params.k)]?.od;
  return void (od ? res.json(od) : res.status(404).json({ error: 'Fluxurile nu sunt gata.' }));
});

// ---- Demo-ul live: aceeași funcție ca pe Vercel ----
app.use(cloudApp(memoryRedis()));

const { createServer } = await import('vite');
const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
app.use(vite.middlewares);

app.listen(PORT, () => {
  const ops = process.env.OPS_KEY ? `?key=${process.env.OPS_KEY}` : '';
  console.log(`[FLOW] HUD:      http://localhost:${PORT}/${ops}`);
  console.log(`[FLOW] Operator: http://localhost:${PORT}/live${ops}`);
  console.log(`[FLOW] Telefon:  http://localhost:${PORT}/p`);
  console.log(`[FLOW] Redis în memorie · AI: ${process.env.ANTHROPIC_API_KEY ? 'Claude' : 'fără cheie, rezervă pe reguli'}`);
});
