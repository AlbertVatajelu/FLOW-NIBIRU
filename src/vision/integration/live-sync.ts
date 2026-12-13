/**
 * Sincronizarea live laptop → telefoane (rețeaua locală; releul e în vite.config.ts).
 *
 * Laptopul („telecomanda”, SyncLeader) trimite starea vizualizării la fiecare schimbare și, cât rulează, o dată pe
 * secundă (cu faza pasului). Telefonul deschis din QR cu `follow=1` (SyncFollower) o primește prin Server-Sent Events
 * și o aplică: același pas, aceeași variantă, aceeași zonă și aceleași straturi; start / stop de pe laptop pornesc și
 * opresc redarea pe telefon, pe același pas. Cât urmărește, telefonul nu trece singur la pasul următor (Timeline.held):
 * avansează doar faza vizuală și așteaptă pasul de la laptop, deci nu o ia înainte. Modul (Hartă / 3D / AR) rămâne al
 * fiecărui dispozitiv. Fără releu (de ex. pe Vercel) nu se întâmplă nimic.
 *
 * Legătura e opțională: fără laptop, telefonul (3D, Hartă, AR, WebXR) rulează singur. Camera și imaginea camerei NU se
 * transmit. Mișcarea particulelor și a fluxurilor vine din pas + fază (Timeline.motionTime), deci aceeași pereche
 * pas + fază dă aceleași poziții pe ambele dispozitive; faza se trimite și pe pauză (e înghețată, nu 0).
 */
import type { Store } from '../core/state';
import type { Timeline } from '../core/timeline';
import type { LayerToggles, SceneState, Variant } from '../core/types';

export interface SyncMessage {
  v: 1;
  seed: number;
  variant: Variant;
  step: number;
  /** faza vizuală [0, 1) a pasului, la trimitere */
  phase: number;
  playing: boolean;
  speed: number;
  zone: string | null;
  layers: LayerToggles;
  /** numărul mesajului (pentru ordine) */
  n: number;
}

const KEYS: (keyof SceneState)[] = ['seed', 'variant', 'step', 'playing', 'speed', 'selectedZone', 'layers'];

export function messageOf(st: Readonly<SceneState>, phase: number, n: number): SyncMessage {
  return { v: 1, seed: st.seed, variant: st.variant, step: st.step, phase: Math.max(0, Math.min(0.999, phase)), playing: st.playing, speed: st.speed, zone: st.selectedZone, layers: { ...st.layers }, n };
}

export function isSyncMessage(m: unknown): m is SyncMessage {
  const x = m as SyncMessage;
  return !!x && x.v === 1 && Number.isInteger(x.step) && Number.isFinite(x.seed) && (x.variant === 'A' || x.variant === 'B') && typeof x.playing === 'boolean' && !!x.layers
    && Number.isFinite(x.phase) && Number.isFinite(x.speed) && x.speed > 0 && Number.isFinite(x.n);
}

const sameLayers = (a: LayerToggles, b: LayerToggles) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Abaterea de fază (pași) peste care telefonul se corectează în timpul redării. Sub ea își păstrează faza locală (avansează
 * cu aceeași viteză), ca întârzierea rețelei (zeci de ms) să nu tragă particulele înapoi o dată pe secundă.
 */
export const PHASE_TOLERANCE = 0.15;

/**
 * Faza pe care o ia telefonul după un mesaj: cea a laptopului la schimbarea pasului sau a redării și pe pauză (exact,
 * ca mișcarea înghețată să fie aceeași); în timpul redării doar dacă abaterea depășește PHASE_TOLERANCE. Funcție pură.
 */
export function phaseFor(localPhase: number, m: SyncMessage, stepOrPlayChanged: boolean): number {
  const ph = Math.max(0, Math.min(0.999, m.phase));
  if (stepOrPlayChanged || !m.playing || !Number.isFinite(localPhase)) return ph;
  return Math.abs(localPhase - ph) > PHASE_TOLERANCE ? ph : localPhase;
}

/**
 * Ce trebuie schimbat local ca să arate ca laptopul (fără mod și fără cameră: acelea rămân ale telefonului).
 * Timpul (seed, variantă, pas, redare, viteză) se impune mereu. Zona și straturile se iau la primul mesaj și apoi
 * doar când le schimbă laptopul, ca pe telefon să poți atinge altă zonă fără să fie mutată înapoi la 1–3 s.
 * Funcție pură, testată (tests/live-sync.test.ts).
 */
export function patchFor(st: Readonly<SceneState>, m: SyncMessage, prev: SyncMessage | null = null): Partial<SceneState> {
  const p: Partial<SceneState> = {};
  if (st.seed !== m.seed) p.seed = m.seed;
  if (st.variant !== m.variant) p.variant = m.variant;
  if (st.step !== m.step) p.step = m.step;
  if (st.playing !== m.playing) p.playing = m.playing;
  if (st.speed !== m.speed) p.speed = m.speed;
  if (st.selectedZone !== m.zone && (!prev || prev.zone !== m.zone)) p.selectedZone = m.zone;
  if (!sameLayers(st.layers, m.layers) && (!prev || !sameLayers(prev.layers, m.layers))) p.layers = { ...m.layers };
  return p;
}

export type LeaderStatus = { state: 'off' | 'live' | 'no-relay'; followers: number };

/** laptopul: trimite starea la releu (POST ./__fv/sync) */
export class SyncLeader {
  status: LeaderStatus = { state: 'off', followers: 0 };
  onStatus?: (s: LeaderStatus) => void;
  private unsub: (() => void) | null = null;
  private beat: ReturnType<typeof setInterval> | null = null;
  private pending: ReturnType<typeof setTimeout> | null = null;
  private n = 0;
  private busy = false;
  private again = false;

  constructor(private store: Store, private timeline: () => Timeline | undefined, private url = './__fv/sync') {}

  get running() { return this.unsub !== null; }

  start() {
    if (this.unsub) return;
    this.unsub = this.store.subscribe((c) => { if (c.keys.some((k) => KEYS.includes(k))) this.send(c.keys.includes('step') || c.keys.includes('playing') ? 0 : 120); });
    // cât rulează: faza o dată pe secundă; pe pauză: un semn de viață la 3 s (releul ține ultima stare pentru telefoanele noi)
    let k = 0;
    this.beat = setInterval(() => { k++; if (this.store.state.playing || k % 3 === 0) this.send(0); }, 1000);
    this.send(0);
  }

  stop() {
    this.unsub?.(); this.unsub = null;
    if (this.beat) clearInterval(this.beat); this.beat = null;
    if (this.pending) clearTimeout(this.pending); this.pending = null;
    this.set({ state: 'off', followers: 0 });
  }

  private set(s: LeaderStatus) {
    if (s.state === this.status.state && s.followers === this.status.followers) return;
    this.status = s; this.onStatus?.(s);
  }

  private send(delay: number) {
    if (this.pending) { if (delay > 0) return; clearTimeout(this.pending); this.pending = null; }
    if (delay > 0) { this.pending = setTimeout(() => { this.pending = null; void this.post(); }, delay); return; }
    void this.post();
  }

  private async post() {
    if (!this.unsub) return;
    if (this.busy) { this.again = true; return; }
    this.busy = true;
    try {
      const body = JSON.stringify(messageOf(this.store.state, this.timeline()?.phase ?? 0, ++this.n));
      const r = await fetch(this.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, cache: 'no-store' });
      const j = r.ok && (r.headers.get('content-type') ?? '').includes('json') ? await r.json() as { followers?: number } : null;
      if (this.running) this.set(j ? { state: 'live', followers: j.followers ?? 0 } : { state: 'no-relay', followers: 0 });
    } catch {
      if (this.running) this.set({ state: 'no-relay', followers: 0 });
    } finally {
      this.busy = false;
      if (this.again) { this.again = false; void this.post(); }
    }
  }
}

export type FollowerStatus = 'connecting' | 'live' | 'waiting' | 'lost' | 'off';

/** telefonul: ascultă releul (GET ./__fv/sync/stream) și aplică starea laptopului */
export class SyncFollower {
  status: FollowerStatus = 'off';
  onStatus?: (s: FollowerStatus) => void;
  /** ultimul mesaj aplicat și momentul primirii (ms, ceasul acestui dispozitiv) */
  last: { m: SyncMessage; at: number } | null = null;
  private es: EventSource | null = null;
  private watchdog: ReturnType<typeof setInterval> | null = null;

  constructor(private store: Store, private timeline: () => Timeline | undefined, private url = './__fv/sync/stream') {}

  start() {
    if (this.es || typeof EventSource === 'undefined') return;
    this.set('connecting');
    const es = new EventSource(this.url);
    this.es = es;
    es.onopen = () => this.set(this.last ? 'live' : 'waiting');
    es.onerror = () => this.set('lost'); // EventSource se reconectează singur
    es.onmessage = (e) => {
      let m: unknown; try { m = JSON.parse(e.data); } catch { return; }
      if (!isSyncMessage(m)) return;
      // mesaj vechi ajuns târziu sau dublura ultimului (releul îl retrimite la reconectare): ignorat
      if (this.last && m.n <= this.last.m.n && Date.now() - this.last.at < 5000) return;
      this.apply(m);
    };
    // fără vești de la laptop > 5 s cât rulează: îl arătăm ca „pierdut” (redarea locală stă pe faza curentă)
    this.watchdog = setInterval(() => { if (this.last && Date.now() - this.last.at > 5000 && this.status === 'live') this.set('waiting'); }, 1000);
    const tl = this.timeline(); if (tl) tl.held = true;
  }

  stop() {
    this.es?.close(); this.es = null;
    if (this.watchdog) clearInterval(this.watchdog); this.watchdog = null;
    const tl = this.timeline(); if (tl) tl.held = false;
    this.set('off');
  }

  private set(s: FollowerStatus) { if (s !== this.status) { this.status = s; this.onStatus?.(s); } }

  apply(m: SyncMessage) {
    const tl = this.timeline();
    if (tl) tl.held = true;
    const p = patchFor(this.store.state, m, this.last?.m ?? null);
    const jump = p.step !== undefined || p.playing !== undefined;
    const local = tl?.phase ?? 0;
    if (tl && p.step !== undefined) { const s = p.step; delete p.step; tl.setStep(s); }
    if (Object.keys(p).length) this.store.set(p);
    if (tl) tl.phase = phaseFor(local, m, jump);
    this.last = { m, at: Date.now() };
    this.set('live');
  }
}
