/**
 * Modul prezentare: un tur ghidat, factual. Toate cifrele din texte sunt citite din replay în momentul afișării
 * (nimic scris de mână). Momentele sunt cele verificate în teste (tests/regression-numbers.test.ts): seed 2030,
 * Central Stage urcă între pașii 67 și 76 (21:35 → 22:20); la 22:20, B = 13.827 din 15.826.
 * Compromisul A/B e arătat în ambele sensuri (zone mai pline și zone mai goale cu FLOW), calculat din date.
 * Prezentatorul controlează: înapoi, pauză, înainte, ieșire. Bara de redare rămâne accesibilă. Fără sunet.
 */
import * as THREE from 'three';
import type { FlowVision } from '../integration/FlowVision';
import { formatInt, formatPct, formatSigned, STATUS_LABEL, statusLevel } from '../core/status';
import { stepClock } from '../core/timeline';
import { busiestMoment, zoneDiff } from '../core/snapshot';
import { h } from './dom';

interface Scene {
  eyebrow: string;
  title: () => string;
  text: () => string;
  dur: number;
  enter: () => void;
  tick?: (t: number) => void;
  /** reluarea după pauză (ex. redarea întreruptă) */
  resume?: () => void;
}

export class Presentation {
  readonly root: HTMLElement;
  private body = h('div', { class: 'fv-pr-body' });
  private count = h('span', { class: 'fv-pr-count' });
  private eyebrow = h('span', { class: 'fv-pr-eyebrow' });
  private title = h('div', { class: 'fv-pr-title' });
  private text = h('p', { class: 'fv-pr-text' });
  private live = h('div', { class: 'fv-pr-sr', 'aria-live': 'polite', 'aria-atomic': 'true' });
  private dots = h('div', { class: 'fv-pr-dots', 'aria-hidden': 'true' });
  private bar = h('i', {});
  private idx = -1; private t = 0; private paused = false; private running = false;
  private scenes: Scene[] = [];
  private pauseBtn: HTMLButtonElement;
  private shown = { title: '', text: '' };
  private speedBefore: number | null = null;

  constructor(private fv: FlowVision) {
    const btn = (label: string, title: string, fn: () => void, cls = '') => h('button', { class: `fv-pr-btn ${cls}`.trim(), type: 'button', title, 'aria-label': title, onClick: fn }, label);
    this.pauseBtn = btn('Pauză', 'Pauză', () => this.togglePause(), 'fv-pr-pause');
    this.body.append(h('div', { class: 'fv-pr-meta' }, this.count, this.eyebrow), this.title, this.text);
    this.root = h('div', { class: 'fv-present-bar fv-pr', role: 'region', 'aria-label': 'Prezentare ghidată', 'data-fv-occlude': true },
      this.body,
      h('div', { class: 'fv-pr-ctrl' },
        btn('‹', 'Scena anterioară', () => this.go(this.idx - 1)),
        this.pauseBtn,
        btn('›', 'Scena următoare', () => this.go(this.idx + 1)),
        btn('Ieși', 'Ieși din prezentare (Esc)', () => this.fv.togglePresentation(false), 'fv-pr-exit')),
      h('div', { class: 'fv-pr-progress', 'aria-hidden': 'true' }, this.bar),
      this.dots, this.live);
  }

  private build(): Scene[] {
    const fv = this.fv, S = fv.store, R = fv.replay, M = R.manifest;
    // FLOW: momentul nu mai e scris de mână pe replay-ul vechi, ci calculat din ziua afișată (R17)
    const SEED = S.state.seed, { zone: ZONE, rise: RISE, peak: PEAK } = busiestMoment(R, 'B', SEED);
    const rm = () => S.state.reducedMotion;
    const cap = R.capacity(ZONE);
    const occ = (v: 'A' | 'B', s: number) => R.occupancy(v, SEED, ZONE, s);
    const zoneGeo = (id: string) => fv.geo.zones.find((z) => z.id === id);
    const centerOf = (id: string) => { const z = zoneGeo(id); return z ? new THREE.Vector3(z.center[0], 0, -z.center[1]) : fv.scene.rig.home3d.target.clone(); };
    const nameOf = (id: string) => zoneGeo(id)?.name ?? R.zones.find((z) => z.id === id)?.name ?? id;
    const stage = nameOf(ZONE);
    const first = stepClock(0).clock, last = stepClock(M.time.steps - 1).clock;
    const clk = (s: number) => stepClock(s).clock;
    const state = (p: number) => STATUS_LABEL[statusLevel(p)];
    // evenimentul programat pe scenă, din scenariul replay-ului (nu scris de mână)
    const ev = (M.scenario as { events?: { name: string; venue: string; startMinute: number; endMinute: number }[] }).events
      ?.find((e) => stage && e.venue.toLowerCase().includes(stage.toLowerCase()));
    const hm = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
    // e pasul 76 chiar vârful zilei pentru scenă (B)? formularea depinde de date, nu de dorință
    const dayB = Array.from({ length: M.time.steps }, (_, s) => occ('B', s));
    const isDayPeak = dayB.indexOf(Math.max(...dayB)) === PEAK;
    // compromisul A/B la 22:20, pe toate zonele: cine câștigă, cine pierde (calculat, nu ales)
    const diffs = R.zones.map((z) => ({ id: z.id, ...zoneDiff(R, SEED, PEAK, z.id) }));
    const down = diffs.reduce((m, d) => (d.diff < m.diff ? d : m), diffs[0]);
    const up = diffs.reduce((m, d) => (d.diff > m.diff ? d : m), diffs[0]);
    const nDown = diffs.filter((d) => d.diff < 0).length, nUp = diffs.filter((d) => d.diff > 0).length;
    const crowdedA = diffs.filter((d) => statusLevel(d.pctA) === 2).length, crowdedB = diffs.filter((d) => statusLevel(d.pctB) === 2).length;
    const local = zoneDiff(R, SEED, PEAK, ZONE);
    let started = false;

    return [
      {
        eyebrow: 'Simularea FLOW · SIMULAT', dur: 7,
        title: () => `${M.scenario.title}, o seară simulată`, // FLOW: scenariul afișat (NIBIRU sau BP)
        text: () => `${formatInt(M.people)} de participanți simulați, ${first}–${last}, în pași de ${M.time.stepMinutes} minute. Cifrele vin din replay, nu din observații.`,
        enter: () => {
          S.set({ seed: SEED, variant: 'B', compare: 'off', playing: false, layers: { ...S.state.layers, movement: false, recommendations: false, heatmap: false, crowd: true, occupancy: true } });
          fv.selectZone(null); fv.setStep(60);
          fv.scene.rig.flyTo({ ...fv.scene.rig.home3d, azimuth: fv.scene.rig.home3d.azimuth - 0.5 }, 3, rm());
        },
        tick: (t) => { if (!rm() && !fv.scene.rig.animating) { const v = fv.scene.rig.current(); fv.scene.rig.apply({ ...v, azimuth: v.azimuth + 0.0009 * Math.min(1, t) }); } },
      },
      {
        eyebrow: `${stage} · seed ${SEED} · Cu FLOW`, dur: 7,
        title: () => `${stage} se umple · ${clk(RISE)} → ${clk(PEAK)}`,
        text: () => {
          const s = S.state.step, v = occ('B', s), p = (100 * v) / cap;
          return `${clk(s)}: ${formatInt(v)} din ${formatInt(cap)} persoane · ${formatPct(p)} · ${state(p)}.${ev ? ` În program: ${ev.name}, ${hm(ev.startMinute)}–${hm(ev.endMinute)}.` : ''}`;
        },
        enter: () => {
          started = false;
          S.set({ variant: 'B', compare: 'off', speed: 1.5 }); fv.setLayers({ movement: false }); fv.pause(); fv.setStep(RISE); fv.selectZone(ZONE);
          fv.scene.rig.flyTo({ target: centerOf(ZONE), distance: 360, polar: 0.85 }, 2.5, rm());
        },
        tick: (t) => {
          if (!started && t > 1.4 && !this.paused) { started = true; fv.play(); }
          if (S.state.step >= PEAK && S.state.playing) fv.pause();
        },
        resume: () => { if (S.state.step < PEAK) { started = true; fv.play(); } },
      },
      {
        eyebrow: `${clk(PEAK)} · ${isDayPeak ? 'vârful zilei' : 'capătul urcării'} la ${stage} · Cu FLOW`, dur: 7,
        title: () => `${formatInt(occ('B', PEAK))} din ${formatInt(cap)} persoane`,
        text: () => { const p = (100 * occ('B', PEAK)) / cap; return `${formatPct(p)} din capacitate · ${state(p)}. „Foarte aglomerat” începe la 85%; inspectorul arată aceleași cifre.`; },
        enter: () => { fv.pause(); fv.setStep(PEAK); S.set({ variant: 'B' }); fv.selectZone(ZONE); },
      },
      {
        eyebrow: 'Fluxuri între zone · model', dur: 6,
        title: () => 'Cum se mută oamenii',
        text: () => 'Mutările dintre zone din acest pas, desenate pe alei. Traseele sunt ilustrative: modelul nu exportă drumul exact.',
        enter: () => { fv.pause(); fv.setStep(PEAK); fv.selectZone(null); fv.setLayers({ movement: true }); fv.scene.rig.flyTo({ target: centerOf(ZONE), distance: 560, polar: 0.8 }, 2.5, rm()); },
      },
      {
        eyebrow: `Fără FLOW (A) · același seed, aceeași oră`, dur: 7,
        title: () => `${stage} fără aplicație: ${formatInt(local.a)}`,
        text: () => `${clk(PEAK)}: ${formatInt(local.a)} din ${formatInt(cap)} (${formatPct(local.pctA)}) · ${state(local.pctA)}. Cu FLOW: ${formatInt(local.b)} (${formatSigned(local.diff)}, ${formatSigned(local.ppDiff, 1)} pp). ${local.diff > 0 ? 'Aici, cu FLOW e mai aglomerat.' : local.diff < 0 ? 'Aici, cu FLOW e mai puțin aglomerat.' : 'Aici, A și B sunt egale.'}`,
        enter: () => { fv.setLayers({ movement: false }); fv.pause(); fv.setStep(PEAK); S.set({ variant: 'A' }); fv.selectZone(ZONE); fv.scene.rig.flyTo({ target: centerOf(ZONE), distance: 420, polar: 0.85 }, 2, rm()); },
      },
      {
        eyebrow: `Compromisul A/B · ${clk(PEAK)}, seed ${SEED}`, dur: 10,
        title: () => (nUp && nDown ? 'Unele zone se golesc, altele se umplu' : nDown ? 'Mai puțini oameni în toate zonele schimbate' : 'Nicio zonă nu se golește'),
        text: () => `Cu FLOW, față de A: ${nDown} zone mai goale, ${nUp} mai pline. ${nameOf(down.id)}: ${formatPct(down.pctA)} → ${formatPct(down.pctB)} (${formatSigned(down.diff)}). ${nameOf(up.id)}: ${formatPct(up.pctA)} → ${formatPct(up.pctB)} (${formatSigned(up.diff)}). Zone foarte aglomerate: A ${crowdedA} · B ${crowdedB}.`,
        enter: () => { fv.pause(); fv.setStep(PEAK); S.set({ variant: 'B' }); fv.selectZone(down.id); fv.scene.rig.flyTo({ target: centerOf(down.id), distance: 480, polar: 0.85 }, 2.5, rm()); },
      },
      {
        eyebrow: `Tot festivalul, toată ziua · seed ${SEED}`, dur: 10,
        title: () => 'Persoane-minute în zone foarte aglomerate',
        text: () => {
          const a = R.run('A', SEED).kpi.crowdedPersonMin as number, b = R.run('B', SEED).kpi.crowdedPersonMin as number;
          const c = R.comparison().kpi.crowdedPersonMin, ci = c?.pctCi95;
          const all = c && c.pctMean !== null && ci ? ` Pe ${c.pairedSeeds.length} seed-uri: ${formatSigned(c.pctMean, 1)}% în medie (IC 95%: ${formatSigned(ci[0], 1)}% … ${formatSigned(ci[1], 1)}%).` : '';
          return `A ${formatInt(a)} · B ${formatInt(b)} (${formatSigned((100 * (b - a)) / a, 1)}%; negativ = mai puțin timp petrecut în aglomerație cu FLOW).${all}`;
        },
        enter: () => { fv.selectZone(null); fv.scene.rig.flyTo(fv.scene.rig.home3d, 3, rm()); },
      },
      {
        eyebrow: 'AR', dur: 6,
        title: () => 'Același model, pe masă',
        text: () => 'Replay-ul se poate așeza pe un marker tipărit: butonul AR, sus. Bara de jos rămâne pentru explorare liberă.',
        enter: () => undefined,
      },
    ];
  }

  start() {
    this.scenes = this.build();
    this.speedBefore = this.fv.store.state.speed;
    this.running = true; this.paused = false; this.setPauseLabel();
    this.dots.replaceChildren(...this.scenes.map(() => h('i', {})));
    this.go(0);
  }

  stop() {
    const was = this.running;
    this.running = false; this.idx = -1;
    this.fv.pause();
    if (was && this.speedBefore !== null) this.fv.store.set({ speed: this.speedBefore });
    this.speedBefore = null;
  }

  togglePause() {
    this.paused = !this.paused; this.setPauseLabel();
    if (this.paused) this.fv.pause(); else this.scenes[this.idx]?.resume?.();
  }

  private setPauseLabel() {
    const t = this.paused ? 'Continuă' : 'Pauză';
    this.pauseBtn.textContent = t; this.pauseBtn.title = `${t} prezentarea`; this.pauseBtn.setAttribute('aria-label', `${t} prezentarea`);
    this.root.classList.toggle('fv-pr-paused', this.paused);
  }

  private go(i: number) {
    if (!this.running) return;
    if (i >= this.scenes.length) { this.fv.togglePresentation(false); return; }
    this.idx = Math.max(0, i); this.t = 0;
    const s = this.scenes[this.idx];
    s.enter();
    this.count.textContent = `${this.idx + 1} / ${this.scenes.length}`;
    this.eyebrow.textContent = s.eyebrow;
    this.paint(s);
    this.live.textContent = `${this.shown.title}. ${this.shown.text}`;
    this.dots.querySelectorAll('i').forEach((d, k) => d.classList.toggle('fv-on', k <= this.idx));
    this.bar.style.transform = 'scaleX(0)';
    // tranziție scurtă a textului (fără mișcare dacă utilizatorul a cerut mișcare redusă)
    if (!this.fv.store.state.reducedMotion) { this.body.classList.remove('fv-pr-in'); void this.body.offsetWidth; this.body.classList.add('fv-pr-in'); }
  }

  /** textul se schimbă doar când se schimbă cifrele (nu rescriem DOM-ul la fiecare cadru) */
  private paint(s: Scene) {
    const title = s.title(), text = s.text();
    if (title !== this.shown.title) { this.shown.title = title; this.title.textContent = title; }
    if (text !== this.shown.text) { this.shown.text = text; this.text.textContent = text; }
  }

  frame(dt: number) {
    if (!this.running || this.idx < 0) return;
    const s = this.scenes[this.idx];
    s.tick?.(this.t);
    this.paint(s);
    if (this.paused) return;
    this.t += dt;
    this.bar.style.transform = `scaleX(${Math.min(1, this.t / s.dur).toFixed(3)})`;
    if (this.t >= s.dur && !this.fv.store.state.playing) this.go(this.idx + 1);
  }
}
