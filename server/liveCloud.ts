// Demo-ul live, cu starea în Redis (Upstash, prin REST, cu fetch): pe Vercel nu există un server pornit tot timpul.
// La fiecare cerere: se citește starea, se aplică cererea și se scrie doar dacă starea s-a schimbat, cu verificarea
// versiunii, ca două cereri simultane să nu se suprascrie. Ceasul îl avansează doar cererile operatorului: un pas
// simulat dacă au trecut STEP_MS de la ultimul. Motorul zilei stă în memoria instanței cât timp e același; altfel
// se reface din jurnalul acțiunilor (e determinist, deci dă aceeași zi).
import express from 'express';
import { enrich } from './ai';
import { invalid, liveRoutes, opsKeyGuard, type LiveStore } from './live';
import { STEP_MS, aiRequest, applyAi, createState, failAi, replay, tick, type Engine, type State } from './liveDay';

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

// Redis-ul în memorie, pentru lucrul local fără baza din cloud și pentru teste: GET, SET și scriptul CAS.
export function memoryRedis(): Redis {
  let value: string | null = null;
  let lock: { by: string; until: number } | null = null;
  return async ([cmd, ...args]) => {
    if (lock && lock.until < Date.now()) lock = null;
    if (cmd === 'GET') return value;
    if (cmd === 'DEL') return void (args[0] === LOCK ? (lock = null) : (value = null));
    if (cmd === 'SET') {
      if (lock) return null;
      lock = { by: String(args[1]), until: Date.now() + Number(args[4]) };
      return 'OK';
    }
    if (cmd === 'EVAL') {
      const [, , , , v, next, , by] = args;
      if (lock && lock.by !== by) return -1;
      const cur = value === null ? 0 : Number(value.slice(0, value.indexOf('\n')));
      if (cur !== Number(v)) return 0;
      value = String(next);
      lock = null;
      return 1;
    }
    throw new Error(`memoryRedis: ${String(cmd)}`);
  };
}

export const KEY = 'flow:live';
// Un pas sau pornirea zilei ține mult față de o scriere de pe telefon: fără prioritate, telefoanele intrate deodată îl
// făceau să piardă la nesfârșit scrierea și ceasul se oprea. Cât ține operatorul cheia asta, telefoanele așteaptă.
export const LOCK = 'flow:live:lock';
const LOCK_MS = 30_000;
// Scrie doar dacă versiunea din Redis (începutul valorii, până la primul rând nou) e cea citită și nu ține altcineva
// LOCK (atunci −1); scrierea celui care îl ține îl și eliberează.
export const CAS =
  "local by = redis.call('GET', KEYS[2]) if by and by ~= ARGV[4] then return -1 end " +
  "local cur = redis.call('GET', KEYS[1]) local v = 0 " +
  "if cur then v = tonumber(string.match(cur, '^(%d+)')) end " +
  "if v ~= tonumber(ARGV[1]) then return 0 end redis.call('SET', KEYS[1], ARGV[2], 'EX', tonumber(ARGV[3])) " +
  "if by then redis.call('DEL', KEYS[2]) end return 1";
// Reset-ul păstrează participanții (03 R16); o stare neschimbată 12 ore expiră.
export const TTL_S = 12 * 3600;
const ATTEMPTS = 60;

export interface Doc {
  v: number; // versiunea, crește la fiecare scriere
  last: number; // momentul ultimului pas (ms)
  epoch: number; // crește la Reset și la pornire: un răspuns AI vechi nu mai scrie în starea nouă (03 R16)
  state: State;
}

// Conținutul comparat la „s-a schimbat ceva?”: fără versiune și fără momentul ultimului pas.
export const content = (d: Doc) => JSON.stringify({ epoch: d.epoch, state: d.state });
export const encode = (d: Doc) => `${d.v}\n${d.last}\n${content(d)}`;

export function decode(raw: string | null, now: number): Doc {
  if (raw === null) return { v: 0, last: now, epoch: 0, state: createState() };
  // JSON.stringify nu scrie rânduri noi, deci valoarea are exact trei rânduri.
  const [v, last, json] = raw.split('\n');
  const c = JSON.parse(json) as { epoch: number; state: State };
  // Starea scrisă de versiunea dinainte de unificare (alt format): se pornește de la zero, cu versiunea păstrată pentru CAS.
  if (!Array.isArray(c.state?.actions)) return { v: Number(v), last: now, epoch: (c.epoch ?? 0) + 1, state: createState() };
  return { v: Number(v), last: Number(last), epoch: c.epoch, state: c.state };
}

// Motorul din memorie, cu cheia stării la care a ajuns.
interface Cached {
  epoch: number;
  scenario: number;
  handover: number;
  step: number;
  engine: Engine;
}
const fits = (c: Cached | null, d: Doc) =>
  !!c &&
  d.state.phase !== 'idle' &&
  c.epoch === d.epoch &&
  c.scenario === d.state.scenario &&
  c.handover === d.state.handover &&
  c.step === d.state.step &&
  c.engine.applied <= d.state.actions.length;

// Tot mai lungă la fiecare încercare pierdută, ca scrierile simultane să se răsfire.
const pause = (i = 0) => new Promise((r) => setTimeout(r, 5 + Math.random() * 20 * (i + 1)));

export function cloudStore(redis: Redis, now: () => number = Date.now): LiveStore {
  let cache: Cached | null = null;

  const transact = async <T>(fn: (d: Doc, engine: () => Engine) => T, clock: boolean, heavy = false) => {
    let token = '';
    const lockIt = async () => {
      const t = `${now()}-${Math.random()}`;
      if ((await redis(['SET', LOCK, t, 'NX', 'PX', LOCK_MS])) === null) return false;
      token = t;
      return true;
    };
    try {
      return await attempts();
    } finally {
      // rămas doar dacă nu s-a scris nimic (scrierea îl eliberează singură)
      if (token) await redis(['DEL', LOCK]).catch(() => null);
    }

    async function attempts() {
      const giveUp = Date.now() + LOCK_MS * 1.5;
      for (let i = 0; i < ATTEMPTS && Date.now() < giveUp; i++) {
        if (((heavy && i === 0) || (clock && i > 0)) && !token && !(await lockIt())) {
          i--;
          await pause(4);
          continue;
        }
        const raw = (await redis(['GET', KEY])) as string | null;
        const d = decode(raw, now());
        const before = raw === null ? null : content(d);
        // Pasul cuvenit: întâi prioritatea, apoi starea recitită (între timp putea scrie un telefon).
        if (clock && !token && d.state.phase === 'running' && now() - d.last >= STEP_MS) {
          if (!(await lockIt())) await pause(4);
          i--;
          continue;
        }
        let eng: Engine | null = null;
        const engine = () => (eng ??= fits(cache, d) ? cache!.engine : replay(d.state));
        let ai: ReturnType<typeof aiRequest> | null = null;
        if (d.state.phase !== 'running') d.last = now();
        else if (clock && now() - d.last >= STEP_MS) {
          d.last = now();
          const fresh = tick(d.state, engine());
          if (fresh.length) {
            ai = aiRequest(d.state, fresh[0]);
            d.state.ai = 'pending';
          }
        }
        const out = fn(d, engine);
        const keep = () => {
          if (eng) cache = { epoch: d.epoch, scenario: d.state.scenario, handover: d.state.handover, step: d.state.step, engine: eng };
        };
        if (before !== null && content(d) === before) {
          keep();
          return { out, ai: null, epoch: d.epoch };
        }
        const wrote = await redis(['EVAL', CAS, 2, KEY, LOCK, d.v, encode({ ...d, v: d.v + 1 }), TTL_S, token]);
        if (wrote === 1) {
          token = '';
          keep();
          return { out, ai, epoch: d.epoch };
        }
        // Motorul poate fi trecut de starea scrisă de altcineva: se reface la cererea următoare.
        if (eng) cache = null;
        if (wrote === -1) {
          i--; // un pas în curs: așteaptă, nu e o încercare pierdută
          await pause(4);
        } else await pause(i);
      }
      throw new Error('prea multe scrieri simultane');
    }
  };

  const run = async <T>(fn: (d: Doc, engine: () => Engine) => T, clock = false, heavy = false): Promise<T> => {
    const r = await transact(fn, clock, heavy);
    // Alerta nouă: apelul AI se face aici, înainte de răspuns (pe Vercel, după răspuns funcția se poate opri).
    if (r.ai) {
      const { zone, input } = r.ai;
      const allowed = input.options.map((o) => o.id);
      let apply: (s: State) => void;
      try {
        const out = await enrich(input);
        apply = (s) => applyAi(s, zone, out, allowed);
      } catch (e) {
        const reason = e instanceof Error ? e.message : String(e);
        console.log(`[FLOW] AI indisponibil, rămânem pe reguli: ${reason}`);
        apply = (s) => failAi(s, reason);
      }
      await transact((d) => {
        if (d.epoch === r.epoch && d.state.ai === 'pending') apply(d.state);
      }, false);
    }
    return r.out;
  };

  return {
    run: (fn, clock, heavy) => run((d, engine) => fn(d.state, engine), clock, heavy),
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

// Aplicația demo-ului live, pe o singură adresă (pe Vercel config.json trimite aici /api/*; local, server/dev.ts
// îi dă Redis-ul în memorie).
export function cloudApp(redis: Redis = fromEnv()): express.Express {
  const app = express();
  app.use(express.json({ limit: '2kb' }));
  app.use('/api/ops', opsKeyGuard(process.env.OPS_KEY || ''));
  // Adresa din QR: PUBLIC_URL sau adresa pe care a venit cererea (cea principală sau cea de probă).
  const publicP = (req: express.Request) =>
    (process.env.PUBLIC_URL?.replace(/\/+$/, '') || `${req.get('x-forwarded-proto') ?? req.protocol}://${req.get('host')}`) + '/p';
  app.use(liveRoutes(cloudStore(redis), publicP));
  app.use('/api', (err: { type?: string }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    // JSON stricat sau peste 2 KB. Altfel e baza Redis: alt mesaj, ca să nu pară vina cererii.
    if (err.type?.startsWith('entity.') || err.type === 'encoding.unsupported') return invalid(res);
    console.log('[FLOW] Demo live, eroare:', err);
    res.status(503).json({ error: 'Demo-ul live nu răspunde acum. Încearcă din nou.' });
  });
  return app;
}
