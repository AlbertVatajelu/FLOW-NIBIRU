// Demo-ul live (04 §5–§6; 07): rutele și pasul AI, comune serverului de pe laptop și funcției de pe Vercel.
// Starea vine dintr-un depozit: în memorie pe laptop (server/index.ts), în Redis pe Vercel (server/liveCloud.ts).
import express from 'express';
import { HOT_ZONE, VIBES, routeBetween, zoneById } from '../shared/fixture';
import type { Option } from '../shared/types';
import type { AiInput, Output } from './ai';
import type { z } from 'zod';
import {
  ackHelp,
  arrive,
  claim,
  currentEligible,
  decide,
  next,
  opsView,
  publicView,
  setEmergency,
  setHelp,
  setOffer,
  setVibe,
  start,
  type Outcome,
  type State,
} from './sim';

export interface LiveStore {
  // Aplică fn pe starea curentă și o păstrează.
  run<T>(fn: (s: State) => T): Promise<T>;
  // Stare nouă; un apel AI început înainte nu mai scrie în ea (03 R16).
  reset(): Promise<void>;
}

const PID = /^[A-Za-z0-9_-]{6,40}$/;
const validPid = (v: unknown): v is string => typeof v === 'string' && PID.test(v);
export const invalid = (res: express.Response, error = 'Cerere invalidă.') => void res.status(400).json({ error });
// Acțiunile scenariului: 200 cu error = null sau 409 cu motivul.
const reply = (res: express.Response, out: Outcome) => void res.status(out.error ? 409 : 200).json(out);

// Datele pentru AI, luate în clipa alertei (13 §4).
export function aiRequest(s: State): { input: AiInput; eligible: Option[] } {
  const eligible = currentEligible(s);
  return {
    eligible,
    input: {
      facts: s.alert!.facts,
      zoneName: zoneById(HOT_ZONE).name,
      vibes: VIBES,
      options: eligible.map((o) => ({
        ...o,
        zoneName: zoneById(o.zoneId).name,
        walkMin: routeBetween(HOT_ZONE, o.zoneId)!.walkMin,
      })),
    },
  };
}

export function applyAi(s: State, out: z.infer<typeof Output>, eligible: Option[]) {
  s.alert!.summary = out.summary;
  s.alert!.source = 'ai';
  // Doar id-urile eligibile; un vibe fără recomandare AI validă rămâne cu cea pe reguli.
  for (const r of out.recs) {
    if (eligible.some((o) => o.id === r.optionId)) s.recs[r.vibe] = { ...r, source: 'ai' };
  }
  s.ai = 'ai';
}

export function failAi(s: State, reason: string) {
  s.ai = 'rules';
  s.aiNote = reason;
}

// Cheia operatorului: dacă e setată, toate căile /api/ops/* o cer.
export function opsKeyGuard(key: string): express.RequestHandler {
  return (req, res, next) => {
    if (key && req.get('x-ops-key') !== key) {
      return void res.status(401).json({ error: 'Cheie de operator invalidă.' });
    }
    next();
  };
}

// Rutele participantului și ale operatorului (fără /api/ops/sim/run, care e al simulării pe zile).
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
    if (!validPid(pid) || (target !== 'rec' && target !== 'deal')) return invalid(res);
    reply(res, await store.run((s) => arrive(s, pid, target)));
  });

  r.post('/api/help', async (req, res) => {
    const { pid, on } = req.body ?? {};
    if (!validPid(pid)) return invalid(res, 'Participant invalid.');
    if (typeof on !== 'boolean') return invalid(res);
    const out = await store.run((s) => setHelp(s, pid, on));
    res.status(out.error ? 400 : 200).json(out);
  });

  r.get('/api/ops/state', async (req, res) => void res.json(await store.run((s) => opsView(s, publicP(req)))));

  r.post('/api/ops/:action', async (req, res) => {
    const body = req.body ?? {};
    const act = (fn: (s: State) => Outcome) => store.run(fn).then((out) => reply(res, out));
    switch (req.params.action) {
      case 'start':
        return act(start);
      case 'next':
        return act(next);
      case 'reset':
        await store.reset();
        return reply(res, { error: null });
      case 'approve':
        return act((s) => decide(s, true));
      case 'reject':
        return act((s) => decide(s, false));
      case 'offer':
        return act((s) => setOffer(s, body.on === true));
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
