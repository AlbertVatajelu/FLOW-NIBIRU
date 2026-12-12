// Demo-ul live pe Vercel (abatere voită): starea în Redis, pașii recuperați după timp, scrierile simultane.
// Redis-ul e un fals în memorie, care imită scriptul CAS și lasă cererile simultane să se amestece.
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { enrich } from './ai';
import { CAS, KEY, MAX_STEPS, catchUp, cloudApp, cloudStore, content, decode, encode, type Doc, type Redis } from './liveCloud';
import { createState, decide, next, publicView, setVibe, start, tick, type State } from './sim';

vi.mock('./ai', () => ({ enrich: vi.fn() }));
const enrichMock = vi.mocked(enrich);

function fakeRedis() {
  const data = new Map<string, string>();
  const ttl = new Map<string, number>();
  const calls: string[] = [];
  const redis: Redis = async (cmd) => {
    await new Promise((r) => setTimeout(r, 0)); // cererile simultane se amestecă
    calls.push(String(cmd[0]));
    if (cmd[0] === 'GET') return data.get(String(cmd[1])) ?? null;
    if (cmd[0] === 'EVAL' && cmd[1] === CAS && cmd[3] === KEY) {
      const cur = data.get(KEY);
      const v = cur ? Number(/^(\d+)/.exec(cur)![1]) : 0;
      if (v !== Number(cmd[4])) return 0;
      data.set(KEY, String(cmd[5]));
      ttl.set(KEY, Number(cmd[6]));
      return 1;
    }
    throw new Error(`comandă neașteptată: ${cmd[0]}`);
  };
  return { redis, data, ttl, calls };
}

// Bucla de pe laptop: un pas pe secundă; la alertă, AI-ul trece în „pending” (server/index.ts › runAi).
const localTicks = (s: State, n: number) => {
  for (let i = 0; i < n; i++) if (tick(s)) s.ai = 'pending';
};
const doc = (state: State): Doc => ({ v: 0, last: 0, epoch: 0, state });

afterEach(() => enrichMock.mockReset());

describe('demo-ul live pe Vercel: pașii recuperați după timp', () => {
  it.each([1, 5, 12, 30, 150, MAX_STEPS + 1, 5000])('%i secunde dintr-odată = tot atâția pași unul câte unul', (n) => {
    const a = createState();
    start(a);
    localTicks(a, n);
    const b = doc(createState());
    start(b.state);
    catchUp(b, n * 1000 + 999);
    expect(content(b)).toBe(content(doc(a)));
    expect(b.last).toBe(n * 1000);
  });

  it('la fel după aprobare și faza următoare', () => {
    const a = createState();
    start(a);
    localTicks(a, 20);
    decide(a, true);
    localTicks(a, 7);
    next(a);
    localTicks(a, 45);
    const b = doc(createState());
    start(b.state);
    catchUp(b, 20_000);
    decide(b.state, true);
    catchUp(b, 27_500);
    next(b.state);
    catchUp(b, 72_400);
    expect(content(b)).toBe(content(doc(a)));
  });

  it('înainte de start nu se fac pași, iar numărătoarea pornește de la start', () => {
    const d = doc(createState());
    expect(catchUp(d, 50_000)).toBeNull();
    expect(d.last).toBe(50_000);
    expect(content(d)).toBe(content(doc(createState())));
  });

  it('pasul care creează alerta întoarce datele pentru AI', () => {
    const d = doc(createState());
    start(d.state);
    expect(catchUp(d, 11_000)).toBeNull();
    const ai = catchUp(d, 12_000);
    expect(ai?.input.facts.zoneId).toBe('center');
    expect(d.state.ai).toBe('pending');
  });
});

describe('demo-ul live pe Vercel: starea în Redis', () => {
  it('se păstrează la scriere și citire, cu participanții', () => {
    const s = createState();
    publicView(s, 'pid-aaaa1');
    setVibe(s, 'pid-aaaa1', 'party');
    start(s);
    localTicks(s, 15);
    const d: Doc = { v: 7, last: 123_000, epoch: 2, state: s };
    const back = decode(encode(d), 0);
    expect(back.v).toBe(7);
    expect(back.last).toBe(123_000);
    expect(back.state.participants).toBeInstanceOf(Map);
    expect(back.state.participants.get('pid-aaaa1')?.vibe).toBe('party');
    expect(content(back)).toBe(content(d));
  });

  it('fără schimbare nu se scrie; fiecare scriere pune expirarea de 12 ore', async () => {
    const { redis, ttl, calls } = fakeRedis();
    let t = 1_000_000;
    const store = cloudStore(redis, () => t);
    await store.run((s) => s.phase); // prima cerere scrie starea inițială
    expect(ttl.get(KEY)).toBe(12 * 3600);
    calls.length = 0;
    for (let i = 0; i < 5; i++) {
      t += 3000;
      await store.run((s) => s.phase); // înainte de start: nicio scriere
    }
    expect(calls).toEqual(Array(5).fill('GET'));
    await store.run(start);
    calls.length = 0;
    await store.run((s) => s.phase); // aceeași secundă: niciun pas, nicio scriere
    expect(calls).toEqual(['GET']);
  });

  it('cererile simultane nu se pierd', async () => {
    const { redis } = fakeRedis();
    const store = cloudStore(redis, () => 1_000_000);
    const pids = Array.from({ length: 12 }, (_, i) => `pid-sim-${i}`);
    await Promise.all(pids.map((p) => store.run((s) => publicView(s, p))));
    await Promise.all(pids.map((p, i) => store.run((s) => setVibe(s, p, i % 2 ? 'relax' : 'pop'))));
    const vibes = await store.run((s) => pids.map((p) => s.participants.get(p)?.vibe));
    expect(vibes).toEqual(pids.map((_, i) => (i % 2 ? 'relax' : 'pop')));
  });

  it('alerta: fără cheie AI rămâne pe reguli, cu motivul', async () => {
    enrichMock.mockRejectedValue(new Error('lipsește ANTHROPIC_API_KEY'));
    const { redis } = fakeRedis();
    let t = 1_000_000;
    const store = cloudStore(redis, () => t);
    await store.run(start);
    t += 12_000;
    await store.run((s) => s.phase);
    const s = await store.run((s) => s);
    expect(s.alert).not.toBeNull();
    expect([s.ai, s.aiNote]).toEqual(['rules', 'lipsește ANTHROPIC_API_KEY']);
    expect(enrichMock).toHaveBeenCalledTimes(1);
  });

  it('alerta: răspunsul AI se scrie, dar nu și după un Reset dat între timp', async () => {
    const out = { summary: 'Rezumat AI.', recs: [] };
    for (const withReset of [false, true]) {
      let release!: () => void;
      enrichMock.mockReturnValue(new Promise((r) => (release = () => r(out))));
      const { redis } = fakeRedis();
      let t = 1_000_000;
      const store = cloudStore(redis, () => t);
      await store.run((s) => publicView(s, 'pid-reset1'));
      await store.run(start);
      t += 12_000;
      const waiting = store.run((s) => s.phase); // cererea care creează alerta așteaptă AI-ul
      while (enrichMock.mock.calls.length === 0) await new Promise((r) => setTimeout(r, 1));
      if (withReset) await store.reset();
      release();
      await waiting;
      const s = await store.run((s) => s);
      if (withReset) {
        expect([s.phase, s.alert, s.ai]).toEqual(['idle', null, 'idle']);
        expect(s.participants.has('pid-reset1')).toBe(true);
      } else {
        expect([s.alert?.summary, s.alert?.source, s.ai]).toEqual(['Rezumat AI.', 'ai', 'ai']);
      }
      enrichMock.mockReset();
    }
  });
});

describe('demo-ul live pe Vercel: aplicația funcției', () => {
  const serve = async (redis: Redis) => {
    const server = cloudApp(redis).listen(0);
    await new Promise((r) => server.once('listening', r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return { base, close: () => new Promise((r) => server.close(r)) };
  };

  it('aceleași rute ca pe laptop; QR-ul are adresa cererii', async () => {
    const { base, close } = await serve(fakeRedis().redis);
    try {
      const ops = await (await fetch(`${base}/api/ops/state`)).json();
      expect(ops.publicUrl).toBe(`https://${base.slice('http://'.length)}/p`);
      expect((await fetch(`${base}/api/state?pid=pid-app01`)).status).toBe(200);
      const r = await fetch(`${base}/api/ops/start`, { method: 'POST' });
      expect([r.status, await r.json()]).toEqual([200, { error: null }]);
      const bad = await fetch(`${base}/api/vibe`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' });
      expect([bad.status, await bad.json()]).toEqual([400, { error: 'Cerere invalidă.' }]);
      const unknown = await fetch(`${base}/api/ops/zbor`, { method: 'POST' });
      expect([unknown.status, await unknown.json()]).toEqual([404, { error: 'Acțiune necunoscută.' }]);
    } finally {
      await close();
    }
  });

  it('cu baza Redis căzută: 503 cu un mesaj clar', async () => {
    const down: Redis = () => Promise.reject(new Error('Redis: timeout'));
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { base, close } = await serve(down);
    try {
      const r = await fetch(`${base}/api/state?pid=pid-app01`);
      expect([r.status, await r.json()]).toEqual([503, { error: 'Demo-ul live nu răspunde acum. Încearcă din nou.' }]);
    } finally {
      await close();
      log.mockRestore();
    }
  });
});
