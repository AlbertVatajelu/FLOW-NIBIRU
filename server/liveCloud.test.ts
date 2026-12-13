// Demo-ul live cu starea în Redis: scrierea și citirea, ceasul (un pas doar la cererea operatorului), scrierile
// simultane, motorul din memorie față de cel refăcut din jurnal și aplicația funcției. Redis-ul e un fals în memorie,
// care imită scriptul CAS și lasă cererile simultane să se amestece. Cu 3.000 de oameni, ca testele să fie rapide;
// alertele și telefoanele, pe 100.000 de oameni, sunt în daysim-live.test.ts.
import type { AddressInfo } from 'node:net';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./daysim', async (importOriginal) => {
  const m = await importOriginal<typeof import('./daysim')>();
  return { ...m, DEFAULT_CONFIG: { ...m.DEFAULT_CONFIG, people: 3000 } };
});
vi.mock('./ai', () => ({ enrich: vi.fn().mockRejectedValue(new Error('fără AI în test')) }));

const { CAS, KEY, LOCK, cloudApp, cloudStore, content, decode, encode } = await import('./liveCloud');
const { STEP_MS, createState, publicView, replay, setVibe, start } = await import('./liveDay');
type Redis = import('./liveCloud').Redis;
type Doc = import('./liveCloud').Doc;

function fakeRedis() {
  const data = new Map<string, string>();
  const ttl = new Map<string, number>();
  const calls: string[] = [];
  const redis: Redis = async (cmd) => {
    await new Promise((r) => setTimeout(r, 0)); // cererile simultane se amestecă
    calls.push(String(cmd[0]));
    if (cmd[0] === 'GET') return data.get(String(cmd[1])) ?? null;
    if (cmd[0] === 'SET' && cmd[1] === LOCK) return data.has(LOCK) ? null : (data.set(LOCK, String(cmd[2])), 'OK');
    if (cmd[0] === 'DEL' && cmd[1] === LOCK) return void data.delete(LOCK);
    if (cmd[0] === 'EVAL' && cmd[1] === CAS && cmd[3] === KEY && cmd[4] === LOCK) {
      if (data.has(LOCK) && data.get(LOCK) !== cmd[8]) return -1;
      const cur = data.get(KEY);
      const v = cur ? Number(/^(\d+)/.exec(cur)![1]) : 0;
      if (v !== Number(cmd[5])) return 0;
      data.set(KEY, String(cmd[6]));
      ttl.set(KEY, Number(cmd[7]));
      data.delete(LOCK);
      return 1;
    }
    throw new Error(`comandă neașteptată: ${cmd[0]}`);
  };
  return { redis, data, ttl, calls };
}

describe('demo-ul live: starea în Redis', () => {
  it('se păstrează la scriere și citire, cu participanții', () => {
    const s = createState();
    publicView(s, 'pid-aaaa1');
    setVibe(s, 'pid-aaaa1', 'party');
    start(s, 1, 70, () => replay(s));
    const d: Doc = { v: 7, last: 123_000, epoch: 2, state: s };
    const back = decode(encode(d), 0);
    expect([back.v, back.last, back.epoch]).toEqual([7, 123_000, 2]);
    expect(back.state.participants['pid-aaaa1'].vibe).toBe('party');
    expect(back.state.step).toBe(70);
    expect(content(back)).toBe(content(d));
    // Starea veche din Redis (demo-ul de dinainte de unificare): stare nouă, aceeași versiune pentru CAS.
    const old = decode(`9\n5\n${JSON.stringify({ epoch: 3, state: { phase: 'inflow', participants: [] } })}`, 77);
    expect([old.v, old.last, old.epoch, old.state.phase, old.state.actions]).toEqual([9, 77, 4, 'idle', []]);
  });

  it('ceasul: un pas doar la cererea operatorului, după 5 s; fără schimbare nu se scrie', async () => {
    const { redis, ttl, calls } = fakeRedis();
    let t = 1_000_000;
    const store = cloudStore(redis, () => t);
    await store.run((s) => s.phase); // prima cerere scrie starea inițială
    expect(ttl.get(KEY)).toBe(12 * 3600);
    calls.length = 0;
    t += 30_000;
    await store.run((s) => s.phase, true); // înainte de start: nicio scriere
    expect(calls).toEqual(['GET']);
    await store.run((s, engine) => start(s, 0, 60, engine), true);
    calls.length = 0;
    expect(await store.run((s) => s.step, true)).toBe(60); // aceeași clipă: niciun pas, nicio scriere
    expect(calls).toEqual(['GET']);
    t += STEP_MS * 3;
    expect(await store.run((s) => s.step)).toBe(60); // telefonul nu mișcă ceasul
    expect(await store.run((s) => s.step, true)).toBe(61); // operatorul: un singur pas, oricât a trecut
    expect(await store.run((s) => s.step, true)).toBe(61);
    t += STEP_MS;
    expect(await store.run((s) => s.step, true)).toBe(62);
  });

  it('cererile simultane nu se pierd', async () => {
    const { redis } = fakeRedis();
    const store = cloudStore(redis, () => 1_000_000);
    const pids = Array.from({ length: 12 }, (_, i) => `pid-sim-${i}`);
    await Promise.all(pids.map((p) => store.run((s) => publicView(s, p))));
    await Promise.all(pids.map((p, i) => store.run((s) => setVibe(s, p, i % 2 ? 'relax' : 'pop'))));
    const vibes = await store.run((s) => pids.map((p) => s.participants[p]?.vibe));
    expect(vibes).toEqual(pids.map((_, i) => (i % 2 ? 'relax' : 'pop')));
  });

  it('un val de telefoane nu oprește ceasul: pasul trece, nimeni nu se pierde, prioritatea se eliberează', async () => {
    const { redis, data } = fakeRedis();
    let t = 1_000_000;
    const ops = cloudStore(redis, () => t);
    const phones = cloudStore(redis, () => t);
    const pids = Array.from({ length: 60 }, (_, i) => `pid-val-${i}`);
    const wave = (w: number) => pids.map((p) => phones.run((s) => publicView(s, `${p}-${w}`)));
    await Promise.all([ops.run((s, engine) => start(s, 0, 60, engine), true, true), ...wave(0)]);
    t += STEP_MS;
    const [step] = await Promise.all([ops.run((s) => s.step, true), ...wave(1)]);
    expect(step).toBe(61);
    expect(await ops.run((s) => Object.keys(s.participants).length)).toBe(120);
    expect(data.has(LOCK)).toBe(false);
  }, 15_000);

  it('motorul din memorie și cel refăcut din jurnal dau aceeași stare', async () => {
    const steps = async (instances: ReturnType<typeof cloudStore>[]) => {
      let t = 1_000_000;
      clock = t;
      const next = (k: number) => instances[k % instances.length];
      await next(0).run((s, engine) => start(s, 0, 60, engine), true);
      await next(0).run((s) => publicView(s, 'pid-phone1'));
      for (let k = 0; k < 6; k++) {
        t += STEP_MS;
        clock = t;
        await next(k).run((s) => s.step, true);
        await next(k + 1).run((s) => publicView(s, `pid-ph${k}xx`));
      }
      return next(0).run((s) => JSON.stringify(s));
    };
    let clock = 1_000_000;
    const now = () => clock;
    const one = fakeRedis().redis;
    const warm = await steps([cloudStore(one, now)]);
    const two = fakeRedis().redis;
    const cold = await steps([cloudStore(two, now), cloudStore(two, now), cloudStore(two, now)]);
    expect(JSON.parse(cold).step).toBe(66);
    expect(cold).toBe(warm);
  });

  it('Reset păstrează participanții cu vibe-ul, fără oamenii din simulare', async () => {
    const { redis } = fakeRedis();
    let t = 1_000_000;
    const store = cloudStore(redis, () => t);
    await store.run((s) => setVibe(s, 'pid-keep01', 'relax'));
    await store.run((s, engine) => start(s, 0, 60, engine), true);
    await store.run((s) => publicView(s, 'pid-keep01'));
    t += STEP_MS;
    await store.run((s) => s.step, true);
    expect(await store.run((s) => s.participants['pid-keep01'].agent)).toBeGreaterThanOrEqual(0);
    await store.reset();
    const s = await store.run((x) => x);
    expect([s.phase, s.actions.length, s.participants['pid-keep01']]).toEqual([
      'idle',
      0,
      { vibe: 'relax', agent: -1, zone: -1, target: -1, help: null },
    ]);
  });
});

describe('demo-ul live: aplicația funcției', () => {
  const serve = async (redis: Redis) => {
    const server = cloudApp(redis).listen(0);
    await new Promise((r) => server.once('listening', r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return { base, close: () => new Promise((r) => server.close(r)) };
  };
  const post = (url: string, body: object = {}) =>
    fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  it('rutele; QR-ul are adresa cererii', async () => {
    const { base, close } = await serve(fakeRedis().redis);
    try {
      const ops = await (await fetch(`${base}/api/ops/state`)).json();
      expect(ops.publicUrl).toBe(`${base}/p`);
      expect((await fetch(`${base}/api/state?pid=pid-app01`)).status).toBe(200);
      const r = await post(`${base}/api/ops/start`, { scenario: 1, from: 72 });
      expect([r.status, await r.json()]).toEqual([200, { error: null }]);
      const after = await (await fetch(`${base}/api/ops/state`)).json();
      expect([after.phase, after.scenario, after.handover, after.zones.length]).toEqual(['running', 1, '22:00', 14]);
      const again = await post(`${base}/api/ops/start`);
      expect([again.status, await again.json()]).toEqual([409, { error: 'Simularea rulează deja.' }]);
      const bad = await fetch(`${base}/api/vibe`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' });
      expect([bad.status, await bad.json()]).toEqual([400, { error: 'Cerere invalidă.' }]);
      const unknown = await post(`${base}/api/ops/zbor`);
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
