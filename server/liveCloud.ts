// Demo-ul live pe Vercel (abatere voită de la 04 §9: kitul îl lasă doar pe laptop). Pe Vercel nu există un server
// pornit tot timpul, deci starea stă în Redis (Upstash, prin REST, cu fetch). La fiecare cerere: se citește starea,
// se fac pașii scurși de la ultimul pas (o secundă = un pas, ca bucla de pe laptop), se aplică cererea și se scrie
// doar dacă starea s-a schimbat, cu verificarea versiunii, ca două cereri simultane să nu se suprascrie.
import express from 'express';
import { enrich } from './ai';
import { aiRequest, applyAi, failAi, invalid, liveRoutes, opsKeyGuard, type LiveStore } from './live';
import { createState, tick, type Participant, type State } from './sim';

export type Redis = (cmd: (string | number)[]) => Promise<unknown>;

export function upstash(url: string, token: string): Redis {
  return async (cmd) => {
    const r = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify(cmd),
    });
    const body = (await r.json().catch(() => ({}))) as { result?: unknown; error?: string };
    if (!r.ok || body.error) throw new Error(`Redis: ${body.error ?? r.status}`);
    return body.result ?? null;
  };
}

export const KEY = 'flow:live';
// Scrie doar dacă versiunea din Redis (începutul valorii, până la primul rând nou) e cea citită.
export const CAS =
  "local cur = redis.call('GET', KEYS[1]) local v = 0 " +
  "if cur then v = tonumber(string.match(cur, '^(%d+)')) end " +
  "if v ~= tonumber(ARGV[1]) then return 0 end redis.call('SET', KEYS[1], ARGV[2], 'EX', tonumber(ARGV[3])) return 1";
// Reset-ul păstrează participanții (03 R16); pe laptop îi ștergea repornirea, aici o stare neschimbată 12 ore expiră.
export const TTL_S = 12 * 3600;
// Pasul duce densitățile spre ținte cu cel mult 2 puncte; după ~80 de pași nu mai schimbă nimic. 600 lasă loc din belșug.
export const MAX_STEPS = 600;
const ATTEMPTS = 20;

export interface Doc {
  v: number; // versiunea, crește la fiecare scriere
  last: number; // momentul ultimului pas (ms)
  epoch: number; // crește la Reset: un răspuns AI vechi nu mai scrie în starea nouă (03 R16)
  state: State;
}

// Conținutul comparat la „s-a schimbat ceva?”: fără versiune și fără momentul ultimului pas.
export function content(d: Doc): string {
  return JSON.stringify({ epoch: d.epoch, state: { ...d.state, participants: [...d.state.participants] } });
}

export function encode(d: Doc): string {
  return `${d.v}\n${d.last}\n${content(d)}`;
}

export function decode(raw: string | null, now: number): Doc {
  if (raw === null) return { v: 0, last: now, epoch: 0, state: createState() };
  // JSON.stringify nu scrie rânduri noi, deci valoarea are exact trei rânduri.
  const [v, last, json] = raw.split('\n');
  const c = JSON.parse(json) as {
    epoch: number;
    state: Omit<State, 'participants'> & { participants: [string, Participant][] };
  };
  return { v: Number(v), last: Number(last), epoch: c.epoch, state: { ...c.state, participants: new Map(c.state.participants) } };
}

// Pașii scurși de la ultimul pas. Întoarce datele pentru AI dacă unul dintre pași a creat alerta.
export function catchUp(d: Doc, now: number): ReturnType<typeof aiRequest> | null {
  // Înainte de start nu există pași: numărătoarea pornește de la start.
  if (d.state.phase === 'idle') {
    d.last = now;
    return null;
  }
  const n = Math.floor((now - d.last) / 1000);
  if (n <= 0) return null;
  d.last += n * 1000;
  let ai: ReturnType<typeof aiRequest> | null = null;
  for (let i = 0; i < Math.min(n, MAX_STEPS); i++) {
    if (tick(d.state)) {
      ai = aiRequest(d.state);
      d.state.ai = 'pending';
    }
  }
  return ai;
}

const pause = () => new Promise((r) => setTimeout(r, 5 + Math.random() * 20));

async function transact<T>(redis: Redis, now: () => number, fn: (d: Doc) => T) {
  for (let i = 0; i < ATTEMPTS; i++) {
    const raw = (await redis(['GET', KEY])) as string | null;
    const d = decode(raw, now());
    const before = raw === null ? null : content(d);
    const ai = catchUp(d, now());
    const out = fn(d);
    // Nimic schimbat: nu se scrie (pașii pe o stare care nu se mai schimbă dau tot ea, deci se pot face și mai târziu).
    if (before !== null && content(d) === before) return { out, ai: null, epoch: d.epoch };
    if ((await redis(['EVAL', CAS, 1, KEY, d.v, encode({ ...d, v: d.v + 1 }), TTL_S])) === 1) return { out, ai, epoch: d.epoch };
    await pause();
  }
  throw new Error('prea multe scrieri simultane');
}

export function cloudStore(redis: Redis, now: () => number = Date.now): LiveStore {
  const run = async <T>(fn: (d: Doc) => T): Promise<T> => {
    const r = await transact(redis, now, fn);
    // Alerta tocmai creată: apelul AI se face aici, înainte de răspuns (pe Vercel, după răspuns funcția se poate opri).
    if (r.ai) {
      const { input, eligible } = r.ai;
      let apply: (s: State) => void;
      try {
        const out = await enrich(input);
        apply = (s) => applyAi(s, out, eligible);
      } catch (e) {
        const reason = e instanceof Error ? e.message : String(e);
        console.log(`[FLOW] AI indisponibil, rămânem pe reguli: ${reason}`);
        apply = (s) => failAi(s, reason);
      }
      await transact(redis, now, (d) => {
        if (d.epoch === r.epoch && d.state.alert && d.state.ai === 'pending') apply(d.state);
      });
    }
    return r.out;
  };
  return {
    run: (fn) => run((d) => fn(d.state)),
    reset: () =>
      run((d) => {
        d.state = createState(d.state.participants);
        d.epoch++;
      }),
  };
}

function fromEnv(): Redis {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    return () => Promise.reject(new Error('lipsesc KV_REST_API_URL și KV_REST_API_TOKEN (baza Redis a proiectului)'));
  }
  return upstash(url, token);
}

// Aplicația funcției Vercel: aceleași rute ca pe laptop, pe o singură adresă (vercel.json trimite aici /api/*).
export function cloudApp(redis: Redis = fromEnv()): express.Express {
  const app = express();
  app.use(express.json({ limit: '2kb' }));
  app.use('/api/ops', opsKeyGuard(process.env.OPS_KEY || ''));
  // Adresa din QR: PUBLIC_URL sau adresa pe care a venit cererea (cea principală sau cea de probă).
  const publicP = (req: express.Request) =>
    (process.env.PUBLIC_URL?.replace(/\/+$/, '') || `https://${req.get('host')}`) + '/p';
  app.use(liveRoutes(cloudStore(redis), publicP));
  app.use('/api', (err: { type?: string }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    // JSON stricat sau peste 2 KB: ca pe laptop. Altfel e baza Redis: alt mesaj, ca să nu pară vina cererii.
    if (err.type?.startsWith('entity.') || err.type === 'encoding.unsupported') return invalid(res);
    console.log('[FLOW] Demo live, eroare:', err);
    res.status(503).json({ error: 'Demo-ul live nu răspunde acum. Încearcă din nou.' });
  });
  return app;
}
