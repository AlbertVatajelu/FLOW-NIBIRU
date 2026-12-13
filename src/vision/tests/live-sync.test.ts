/**
 * Urmărirea live laptop → telefon (src/integration/live-sync.ts): mesajul, patchFor, ordinea mesajelor, held, faza.
 * Store + Timeline reale; EventSource și fetch sunt înlocuite local (fără rețea).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Store, initialState } from '../core/state';
import { Timeline } from '../core/timeline';
import { DEFAULT_LAYERS, type SceneState } from '../core/types';
import { PHASE_TOLERANCE, SyncFollower, SyncLeader, isSyncMessage, messageOf, patchFor, phaseFor, type SyncMessage } from '../integration/live-sync';

const STEPS = 132;
const msg = (over: Partial<SyncMessage> = {}): SyncMessage => ({ v: 1, seed: 2030, variant: 'B', step: 67, phase: 0, playing: false, speed: 2, zone: 'center', layers: { ...DEFAULT_LAYERS }, n: 1, ...over });

function phone(over: Partial<SceneState> = {}) {
  const store = new Store(initialState({ step: 10, seed: 2027, variant: 'A', mode: 'ar', ...over }));
  const tl = new Timeline(store, STEPS);
  const f = new SyncFollower(store, () => tl);
  return { store, tl, f };
}

class FakeES {
  static last: FakeES | null = null;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  closed = false;
  constructor(readonly url: string) { FakeES.last = this; }
  close() { this.closed = true; }
  send(m: unknown) { this.onmessage?.({ data: JSON.stringify(m) }); }
}

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('mesajul v:1', () => {
  it('conține doar timpul, varianta, zona și straturile — fără mod, fără cameră, fără imagine', () => {
    const st = initialState({ step: 80, seed: 2029, variant: 'A', speed: 4, playing: true, mode: 'map', selectedZone: 'gate' });
    const m = messageOf(st, 0.42, 7);
    expect(Object.keys(m).sort()).toEqual(['layers', 'n', 'phase', 'playing', 'seed', 'speed', 'step', 'v', 'variant', 'zone']);
    expect(m).toMatchObject({ v: 1, seed: 2029, variant: 'A', step: 80, phase: 0.42, playing: true, speed: 4, zone: 'gate', n: 7 });
    expect(m.layers).not.toBe(st.layers); // copie
    expect(JSON.stringify(m)).not.toMatch(/camera|azimuth|distance|target|mode|image|video/i);
    expect(messageOf(st, 1.7, 1).phase).toBe(0.999);
    expect(messageOf(st, -1, 1).phase).toBe(0);
  });
  it('isSyncMessage respinge mesajele stricate (fază sau viteză invalide ar strica timpul mișcării)', () => {
    expect(isSyncMessage(msg())).toBe(true);
    expect(isSyncMessage({ ...msg(), relayAt: 123 })).toBe(true); // releul adaugă relayAt
    for (const bad of [null, { ...msg(), v: 2 }, { ...msg(), step: 1.5 }, { ...msg(), variant: 'C' }, { ...msg(), playing: 'da' }, { ...msg(), layers: null },
      { ...msg(), phase: Number.NaN }, { ...msg(), phase: undefined }, { ...msg(), speed: 0 }, { ...msg(), speed: undefined }, { ...msg(), n: undefined }]) {
      expect(isSyncMessage(JSON.parse(JSON.stringify(bad)))).toBe(false);
    }
  });
});

describe('patchFor (funcție pură)', () => {
  it('impune mereu sămânța, varianta, pasul, redarea și viteza; nu atinge modul', () => {
    const st = initialState({ step: 10, seed: 2027, variant: 'A', mode: 'ar' });
    const p = patchFor(st, msg({ step: 70, seed: 2031, variant: 'B', playing: true, speed: 8 }));
    expect(p).toMatchObject({ step: 70, seed: 2031, variant: 'B', playing: true, speed: 8 });
    expect('mode' in p).toBe(false);
    expect(patchFor({ ...st, ...p, selectedZone: 'center' }, msg({ step: 70, seed: 2031, variant: 'B', playing: true, speed: 8 }))).toEqual({});
  });
  it('zona și straturile: la primul mesaj și apoi doar când le schimbă laptopul', () => {
    const st = initialState({ selectedZone: 'gate' });
    const first = msg({ zone: 'center', layers: { ...DEFAULT_LAYERS, movement: true } });
    expect(patchFor(st, first, null)).toMatchObject({ selectedZone: 'center', layers: { movement: true } });
    // pe telefon s-a atins altă zonă: același mesaj al laptopului nu o mută înapoi
    expect(patchFor({ ...st, selectedZone: 'bar' }, { ...first, n: 2 }, first).selectedZone).toBeUndefined();
    // laptopul schimbă zona: se aplică
    expect(patchFor({ ...st, selectedZone: 'bar' }, { ...first, zone: 'stage', n: 3 }, first).selectedZone).toBe('stage');
  });
});

describe('faza și held', () => {
  it('phaseFor: exact la schimbare de pas / redare și pe pauză; în redare doar peste toleranță', () => {
    expect(phaseFor(0.9, msg({ phase: 0.1, playing: true }), true)).toBe(0.1);
    expect(phaseFor(0.9, msg({ phase: 0.3, playing: false }), false)).toBe(0.3);
    expect(phaseFor(0.5, msg({ phase: 0.45, playing: true }), false)).toBe(0.5); // întârzierea rețelei: fără tras înapoi
    expect(phaseFor(0.5, msg({ phase: 0.5 + PHASE_TOLERANCE + 0.05, playing: true }), false)).toBeCloseTo(0.7, 12);
    expect(phaseFor(Number.NaN, msg({ phase: 0.2, playing: true }), false)).toBe(0.2);
  });
  it('apply: pasul prin Timeline.setStep, faza laptopului, held activ; aceeași pereche pas + fază = același timp de mișcare', () => {
    const { store, tl, f } = phone();
    const laptopStore = new Store(initialState({ step: 70, playing: true }));
    const laptop = new Timeline(laptopStore, STEPS);
    laptop.tick(0.1); laptop.tick(0.1); // faza 0,4 (tick plafonat la 0,1 s)
    f.apply(messageOf(laptopStore.state, laptop.phase, 1));
    expect(tl.held).toBe(true);
    expect(store.state).toMatchObject({ step: 70, playing: true, seed: 2030, variant: 'B', mode: 'ar' });
    expect(tl.phase).toBeCloseTo(0.4, 12);
    expect(tl.motionTime).toBeCloseTo(laptop.motionTime, 12);
  });
  it('urmăritorul nu o ia înainte: faza se oprește la 0,999, pasul vine de la laptop fără salt de mișcare', () => {
    const { store, tl, f } = phone();
    f.apply(msg({ step: 50, playing: true, phase: 0.8, n: 1 }));
    for (let i = 0; i < 60; i++) tl.tick(1 / 60);
    expect(store.state.step).toBe(50);
    expect(tl.phase).toBe(0.999);
    const before = tl.motionTime;
    f.apply(msg({ step: 51, playing: true, phase: 0.02, n: 2 }));
    expect(store.state.step).toBe(51);
    expect(Math.abs(tl.motionTime - before)).toBeLessThan(0.02); // continuu (≈0,01 s)
  });
  it('laptopul pune pauză: telefonul îngheață pe aceeași fază (nu pe 0); bătăile de pe pauză nu mișcă nimic', () => {
    const { store, tl, f } = phone();
    f.apply(msg({ step: 60, playing: true, phase: 0.3, n: 1 }));
    tl.tick(0.1);
    f.apply(msg({ step: 60, playing: false, phase: 0.55, n: 2 }));
    expect(store.state.playing).toBe(false);
    expect(tl.phase).toBe(0.55);
    const frozen = tl.motionTime;
    for (let i = 0; i < 30; i++) tl.tick(1 / 60); // camera telefonului se mișcă
    f.apply(msg({ step: 60, playing: false, phase: 0.55, n: 3 })); // semn de viață la 3 s
    expect(tl.motionTime).toBe(frozen);
    expect(tl.visualStep).toBe(60); // desenul ocupării = pasul afișat
  });
  it('în redare, o abatere mică de fază (latență) nu trage particulele înapoi', () => {
    const { tl, f } = phone();
    f.apply(msg({ step: 40, playing: true, phase: 0.1, n: 1 }));
    for (let i = 0; i < 30; i++) tl.tick(1 / 60); // +0,5 → 0,6
    const local = tl.phase;
    f.apply(msg({ step: 40, playing: true, phase: local - 0.05, n: 2 }));
    expect(tl.phase).toBe(local);
  });
  it('stop(): held se scoate, telefonul rulează singur (legătura e opțională)', () => {
    vi.stubGlobal('EventSource', FakeES);
    const { store, tl, f } = phone();
    f.start();
    expect(tl.held).toBe(true);
    f.stop();
    expect(tl.held).toBe(false);
    expect(FakeES.last?.closed).toBe(true);
    tl.play();
    for (let i = 0; i < 40; i++) tl.tick(1 / 60);
    expect(store.state.step).toBe(11); // trece singur la pasul următor
  });
  it('fără EventSource (sau fără releu) nu se întâmplă nimic', () => {
    vi.stubGlobal('EventSource', undefined);
    const { tl, f } = phone();
    f.start();
    expect(f.status).toBe('off');
    expect(tl.held).toBe(false);
  });
});

describe('ordinea mesajelor (EventSource simulat)', () => {
  it('ignoră mesajele vechi și dublura ultimului; după 5 s fără vești acceptă un n mai mic (laptopul a repornit)', () => {
    vi.useFakeTimers({ now: 1_000_000 });
    vi.stubGlobal('EventSource', FakeES);
    const { store, f } = phone();
    const seen: string[] = [];
    f.onStatus = (s) => seen.push(s);
    f.start();
    const es = FakeES.last!;
    expect(es.url).toBe('./__fv/sync/stream');
    es.onopen?.();
    expect(f.status).toBe('waiting');
    es.send(msg({ step: 20, n: 5 }));
    expect(store.state.step).toBe(20);
    es.send(msg({ step: 19, n: 4 })); // ajuns târziu
    expect(store.state.step).toBe(20);
    es.send({ ...msg({ step: 20, n: 5, phase: 0.9 }), relayAt: 1 }); // releul retrimite ultimul la reconectare
    expect(f.last?.m.phase).toBe(0);
    es.send('nu e json');
    es.onmessage?.({ data: '{' });
    es.send(msg({ step: 21, n: 6 }));
    expect(store.state.step).toBe(21);
    vi.advanceTimersByTime(6000); // watchdog: fără vești → „waiting”
    expect(f.status).toBe('waiting');
    es.send(msg({ step: 3, n: 1 })); // laptopul a reîncărcat pagina (n de la 1)
    expect(store.state.step).toBe(3);
    expect(f.status).toBe('live');
    expect(seen).toEqual(['connecting', 'waiting', 'live', 'waiting', 'live']);
    f.stop();
  });
});

describe('SyncLeader (fetch simulat)', () => {
  it('trimite starea + faza la ./__fv/sync; la fiecare pas imediat; fără cameră', async () => {
    vi.useFakeTimers();
    const bodies: SyncMessage[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toBe('./__fv/sync'); expect(init.method).toBe('POST');
      bodies.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ ok: true, followers: 2 }), { headers: { 'Content-Type': 'application/json' } });
    }));
    const store = new Store(initialState({ step: 30 }));
    const tl = new Timeline(store, STEPS);
    const leader = new SyncLeader(store, () => tl);
    leader.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(bodies.at(-1)).toMatchObject({ step: 30, playing: false, n: 1 });
    expect(leader.status).toEqual({ state: 'live', followers: 2 });
    tl.play(); tl.tick(0.1); tl.pause(); // faza 0,2, înghețată
    await vi.advanceTimersByTimeAsync(0);
    expect(bodies.at(-1)).toMatchObject({ playing: false, phase: 0.2 });
    store.set({ step: 31 });
    await vi.advanceTimersByTimeAsync(0);
    expect(bodies.at(-1)?.step).toBe(31);
    for (const b of bodies) { expect(isSyncMessage(b)).toBe(true); expect('mode' in b || 'camera' in b).toBe(false); }
    const n = bodies.length;
    leader.stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(bodies.length).toBe(n);
    expect(leader.status.state).toBe('off');
  });
});
