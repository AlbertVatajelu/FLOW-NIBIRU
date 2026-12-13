// Demo-ul live (04 §5–§6; 07): rutele participantului și ale operatorului. Starea vine din depozitul din
// server/liveCloud.ts (Redis pe Vercel, Redis în memorie la lucrul local).
import express from 'express';
import { VIBES } from '../shared/fixture';
import {
  ackHelp,
  arrive,
  claim,
  decide,
  end,
  lost,
  opsView,
  pairUp,
  publicView,
  setEmergency,
  setHelp,
  setOffers,
  setShare,
  setVibe,
  start,
  visionView,
  type Engine,
  type Outcome,
  type State,
} from './liveDay';

export interface LiveStore {
  // Aplică fn pe starea curentă și o păstrează. engine() dă motorul zilei la pasul stării (din memorie sau refăcut
  // din jurnal). Cu tick (doar cererile operatorului), ceasul face mai întâi pasul cuvenit. Cu heavy (pornirea zilei),
  // telefoanele așteaptă până se scrie.
  run<T>(fn: (s: State, engine: () => Engine) => T, tick?: boolean, heavy?: boolean): Promise<T>;
  // Stare nouă; un apel AI început înainte nu mai scrie în ea (03 R16).
  reset(): Promise<void>;
}

const PID = /^[A-Za-z0-9_-]{6,40}$/;
const validPid = (v: unknown): v is string => typeof v === 'string' && PID.test(v);
const CODE = /^[A-Z0-9]{4}$/;
export const invalid = (res: express.Response, error = 'Cerere invalidă.') => void res.status(400).json({ error });
// Acțiunile: 200 cu error = null sau 409 cu motivul.
const reply = (res: express.Response, out: Outcome) => void res.status(out.error ? 409 : 200).json(out);

// Cheia operatorului: dacă e setată, toate căile /api/ops/* o cer.
export function opsKeyGuard(key: string): express.RequestHandler {
  return (req, res, next) => {
    if (key && req.get('x-ops-key') !== key) {
      return void res.status(401).json({ error: 'Cheie de operator invalidă.' });
    }
    next();
  };
}

export function liveRoutes(store: LiveStore, publicP: (req: express.Request) => string): express.Router {
  const r = express.Router();

  r.get('/api/state', async (req, res) => {
    const pid = req.query.pid;
    const view = validPid(pid) ? await store.run((s) => publicView(s, pid)) : null;
    if (!view) return invalid(res, 'Participant invalid.');
    res.json(view);
  });

  r.post('/api/vibe', async (req, res) => {
    const { pid, vibe } = req.body ?? {};
    if (!validPid(pid) || !VIBES.some((v) => v.id === vibe)) return invalid(res);
    const out = await store.run((s) => setVibe(s, pid, vibe));
    if (out.error) return invalid(res, out.error);
    res.json({ ok: true });
  });

  r.post('/api/claim', async (req, res) => {
    const { pid } = req.body ?? {};
    if (!validPid(pid)) return invalid(res, 'Participant invalid.');
    const out = await store.run((s) => claim(s, pid));
    res.status('error' in out ? 409 : 200).json(out);
  });

  r.post('/api/arrived', async (req, res) => {
    const { pid, target } = req.body ?? {};
    if (!validPid(pid) || (target !== 'rec' && target !== 'deal' && target !== 'meet')) return invalid(res);
    reply(res, await store.run((s) => arrive(s, pid, target)));
  });

  // „Găsește un prieten”: partajarea locației (opt-in), legarea prin codul prietenului, „Ne-am pierdut”.
  r.post('/api/share', async (req, res) => {
    const { pid, on } = req.body ?? {};
    if (!validPid(pid) || typeof on !== 'boolean') return invalid(res);
    reply(res, await store.run((s) => setShare(s, pid, on)));
  });

  r.post('/api/friend', async (req, res) => {
    const { pid, code } = req.body ?? {};
    const c = typeof code === 'string' ? code.trim().toUpperCase() : '';
    if (!validPid(pid)) return invalid(res, 'Participant invalid.');
    if (!CODE.test(c)) return invalid(res, 'Codul are 4 caractere.');
    reply(res, await store.run((s) => pairUp(s, pid, c)));
  });

  r.post('/api/lost', async (req, res) => {
    const { pid } = req.body ?? {};
    if (!validPid(pid)) return invalid(res, 'Participant invalid.');
    reply(res, await store.run((s) => lost(s, pid)));
  });

  r.post('/api/help', async (req, res) => {
    const { pid, on } = req.body ?? {};
    if (!validPid(pid)) return invalid(res, 'Participant invalid.');
    if (typeof on !== 'boolean') return invalid(res);
    const out = await store.run((s) => setHelp(s, pid, on));
    res.status(out.error ? 400 : 200).json(out);
  });

  r.get('/api/ops/state', async (req, res) => void res.json(await store.run((s) => opsView(s, publicP(req)), true)));

  // Harta 3D: fără pas de ceas; alertele doar pe ruta operatorului (cu cheia)
  r.get('/api/vision', async (_req, res) => void res.json(await store.run((s) => visionView(s, false))));
  r.get('/api/ops/vision', async (_req, res) => void res.json(await store.run((s) => visionView(s, true))));

  r.post('/api/ops/:action', async (req, res) => {
    const body = req.body ?? {};
    const act = (fn: (s: State, engine: () => Engine) => Outcome) =>
      store.run(fn, true, req.params.action === 'start').then((out) => reply(res, out));
    switch (req.params.action) {
      case 'start':
        return act((s, engine) => start(s, Number(body.scenario ?? 0), Number(body.from ?? 60), engine));
      case 'end':
        return act(end);
      case 'reset':
        await store.reset();
        return reply(res, { error: null });
      case 'approve':
        return act((s) => decide(s, body.zone, true));
      case 'reject':
        return act((s) => decide(s, body.zone, false));
      case 'offer':
        return act((s) => setOffers(s, body.on === true));
      case 'emergency':
        return act((s) => setEmergency(s, body.on === true));
      case 'help-ack':
        return validPid(body.pid) ? act((s) => ackHelp(s, body.pid)) : invalid(res);
      default:
        return void res.status(404).json({ error: 'Acțiune necunoscută.' });
    }
  });
  r.post('/api/ops/*rest', (_req, res) => void res.status(404).json({ error: 'Acțiune necunoscută.' }));

  return r;
}
