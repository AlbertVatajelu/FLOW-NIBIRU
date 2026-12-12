import express from 'express';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { DEFAULT_CONFIG, clampConfig, type SimConfig, type SimRun } from './daysim';
import { portRule } from '../shared/routes';
import { enrich } from './ai';
import { aiRequest, applyAi, failAi, invalid, liveRoutes, opsKeyGuard, type LiveStore } from './live';
import { createState, tick } from './sim';
import { readSimCache, simKey, writeSimCache } from './simCache';

// Variabilele de mediu vin din .env, dacă există (04 §7).
try {
  process.loadEnvFile();
} catch {
  // fără .env: valorile implicite
}

const PORT = Number(process.env.PORT) || 3000;
const LIVE_PORT = Number(process.env.LIVE_PORT) || 4000;
const OPS_KEY = process.env.OPS_KEY || '';
const PROD = process.env.NODE_ENV === 'production';

if (PORT === LIVE_PORT) {
  console.error(
    `PORT și LIVE_PORT sunt amândouă ${PORT}: HUD-ul și demo-ul live au nevoie de porturi diferite.`,
  );
  process.exit(1);
}

// Adresa din QR: PUBLIC_URL sau primul IPv4 extern, fără adaptoarele virtuale (17, punctul 10).
function publicUrl(): string {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/+$/, '');
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    if (/vethernet|docker|vbox|virtualbox|vmware/i.test(name)) continue;
    const a = addrs?.find((x) => x.family === 'IPv4' && !x.internal);
    if (a) return `http://${a.address}:${LIVE_PORT}`;
  }
  return `http://localhost:${LIVE_PORT}`;
}

const app = express();

app.use((req, res, next) => {
  const live = req.socket.localPort === LIVE_PORT;
  const verdict = portRule(req.path, live);
  const q = req.originalUrl.indexOf('?');
  const query = q === -1 ? '' : req.originalUrl.slice(q);
  if (verdict.action === 'deny') return void res.status(404).json({ error: verdict.error });
  if (verdict.action === 'redirect') return void res.redirect(verdict.to + query);
  if (verdict.action === 'livePort') {
    return void res.redirect(`http://${req.hostname}:${LIVE_PORT}${req.path}${query}`);
  }
  next();
});

app.use(express.json({ limit: '2kb' }));

// ---- Demo-ul live (04 §5–§6; 07): starea în memorie; rutele sunt în server/live.ts ----
let state = createState();
const PUBLIC_P = publicUrl() + '/p';
const store: LiveStore = {
  run: async (fn) => fn(state),
  reset: async () => {
    state = createState(state.participants);
  },
};

// Un singur apel AI per alertă (13; 07 §4). Răspunsul se ignoră dacă între timp s-a dat Reset
// sau alerta s-a schimbat; orice eșec lasă textele pe reguli.
function runAi() {
  const s = state;
  const alert = s.alert!;
  const { input, eligible } = aiRequest(s);
  const current = () => state === s && s.alert === alert;
  s.ai = 'pending';
  enrich(input).then(
    (out) => {
      if (current()) applyAi(s, out, eligible);
    },
    (e: unknown) => {
      const reason = e instanceof Error ? e.message : String(e);
      console.log(`[FLOW] AI indisponibil, rămânem pe reguli: ${reason}`);
      if (current()) failAi(s, reason);
    },
  );
}

setInterval(() => {
  if (tick(state)) runAi();
}, 1000);

// ---- Simularea pe zile (04 §5–§6): cel mult o rulare o dată, pe un fir separat ----
let simRun: SimRun | null = null;
let simBusy = false;
let runId = 0; // momentul sosirii primei rulări (ms); nu se schimbă la „gata”

// Cu cacheKey (doar la pornire): rularea se ia din cache dacă amprenta se potrivește, altfel se calculează și se salvează.
function startSim(cfg: SimConfig, cacheKey?: string): boolean {
  if (simBusy) return false;
  const cached = cacheKey ? readSimCache(cacheKey) : null;
  if (cached) {
    simRun = cached;
    runId = Date.now();
    console.log('[FLOW] Simulare pe zile citită din cache (.cache/sim.json): codul și setările nu s-au schimbat.');
    return true;
  }
  simBusy = true;
  const worker = new Worker(new URL('./simWorker.ts', import.meta.url), { workerData: cfg });
  worker.on('message', (m: { type: 'first' | 'done'; run: SimRun }) => {
    simRun = m.run;
    if (m.type === 'first') runId = Date.now();
    else {
      console.log(`[FLOW] Simulare pe zile gata în ${m.run.tookMs} ms (${cfg.people} oameni, ${cfg.runs} rulări).`);
      if (cacheKey) writeSimCache(cacheKey, m.run);
    }
  });
  worker.on('error', (e) => console.log('[FLOW] Simularea pe zile a eșuat:', e));
  worker.on('exit', () => {
    simBusy = false;
  });
  return true;
}

app.get('/api/sim', (_req, res) => void res.json({ busy: simBusy, runId, defaults: DEFAULT_CONFIG, livePort: LIVE_PORT }));
app.get('/api/sim/run', (_req, res) => void res.json(simRun));

// Cheia operatorului: dacă e setată, toate căile /api/ops/* o cer.
app.use('/api/ops', opsKeyGuard(OPS_KEY));

app.post('/api/ops/sim/run', (req, res) => {
  if (!startSim(clampConfig(req.body?.config))) return void res.status(409).json({ error: 'O simulare rulează deja.' });
  res.status(202).json({ error: null });
});

app.use(liveRoutes(store, () => PUBLIC_P));

// Erorile din /api au mereu forma {error: text} (de exemplu JSON stricat sau peste 2 KB).
app.use('/api', (_err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) =>
  invalid(res),
);

if (PROD) {
  const dist = path.resolve('dist');
  app.use(express.static(dist));
  app.use((_req, res) => res.sendFile(path.join(dist, 'index.html')));
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
  app.use(vite.middlewares);
}

const key = OPS_KEY ? `?key=${OPS_KEY}` : '';
app.listen(LIVE_PORT, () => {
  app.listen(PORT, () => {
    console.log(`[FLOW] Simulare și ziua aleasă: http://localhost:${PORT}/${key}`);
    console.log(
      `[FLOW] Demo live, operator:   http://localhost:${LIVE_PORT}/${key}` +
        (OPS_KEY ? '' : '  (fără cheie: deschis oricui)'),
    );
    console.log(`[FLOW] Demo live, telefon:    ${PUBLIC_P}`);
    console.log(
      `[FLOW] AI:                    ${process.env.ANTHROPIC_API_KEY ? 'Claude' : 'fără cheie, rezervă pe reguli'}`,
    );
    startSim(DEFAULT_CONFIG, simKey(DEFAULT_CONFIG)); // la pornire, o rulare cu setările implicite (din cache, dacă se poate)
  });
});
