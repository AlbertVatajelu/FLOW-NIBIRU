/**
 * Bara de redare (Obsidian): o suprafață compactă, jos, centrată. Repornire, pas înapoi, redare/pauză, pas înainte,
 * ora curentă, cursorul de timp (16:00 → 02:55, cu semnele de carte ca puncte), viteza, varianta A/B, ecran complet.
 * Cifrele pasului stau într-un popover mic („⋯”); comparația A/B e în fila „Compară” din bara de sus.
 * În ecranul împărțit, redarea și derularea controlează ambele jumătăți (același timeline).
 * Sămânța se alege din setări (parametrul `seeds` rămâne pentru compatibilitate).
 * Scurtăturile de tastatură sunt în FlowVision.ts (bindInput); aici doar le afișăm în title.
 */
import type { Store } from '../core/state';
import type { Timeline } from '../core/timeline';
import { stepClock } from '../core/timeline';
import type { Variant } from '../core/types';
import { h, Listeners } from './dom';

export interface Bookmark { step: number; toStep?: number; label: string; zone?: string; seed?: number }

const svg = (body: string, size = 18, fill = true) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" focusable="false" ${fill ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'}>${body}</svg>`;
const ICON = {
  play: svg('<path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l10.9-6.8a.8.8 0 0 0 0-1.4L9.2 4.5A.8.8 0 0 0 8 5.2z"/>', 20),
  pause: svg('<rect x="6.5" y="5" width="3.8" height="14" rx="1"/><rect x="13.7" y="5" width="3.8" height="14" rx="1"/>', 20),
  prev: svg('<path d="M17.5 6.3v11.4a.7.7 0 0 1-1.1.6L8.6 12.6a.7.7 0 0 1 0-1.2l7.8-5.7a.7.7 0 0 1 1.1.6z"/><rect x="5.5" y="6" width="2.2" height="12" rx=".8"/>', 16),
  next: svg('<path d="M6.5 6.3v11.4a.7.7 0 0 0 1.1.6l7.8-5.7a.7.7 0 0 0 0-1.2L7.6 5.7a.7.7 0 0 0-1.1.6z"/><rect x="16.3" y="6" width="2.2" height="12" rx=".8"/>', 16),
  restart: svg('<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v4h4"/>', 16, false),
  fsOn: svg('<path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"/>', 18, false),
  fsOff: svg('<path d="M9 4v4a1 1 0 0 1-1 1H4M20 9h-4a1 1 0 0 1-1-1V4M15 20v-4a1 1 0 0 1 1-1h4M4 15h4a1 1 0 0 1 1 1v4"/>', 18, false),
  more: svg('<circle cx="5.5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18.5" cy="12" r="1.7"/>', 18),
};

/** viteze în pași pe secundă (1 pas = 5 minute simulate) */
const SPEEDS = [1, 2, 4, 8] as const;
const fmtSpeed = (v: number) => `${v.toLocaleString('ro-RO', { maximumFractionDigits: 2 })}×`;

type FsDoc = Document & { webkitFullscreenEnabled?: boolean; webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void };
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

export class TimelineControls {
  readonly root: HTMLElement;
  /** păstrat pentru compatibilitate (sămânța se alege acum din setări) */
  readonly seeds: number[];
  private ls = new Listeners();
  private playBtn: HTMLButtonElement;
  private clock: HTMLElement; private timeEl: HTMLElement; private dayEl: HTMLElement;
  private fill: HTMLElement; private knob: HTMLElement; private track: HTMLElement; private marks: HTMLElement;
  private abBtns: Record<Variant, HTMLButtonElement>;
  private speedBtn: HTMLButtonElement;
  private fsBtn: HTMLButtonElement | null = null;
  private moreBtn: HTMLButtonElement; private pop: HTMLElement;
  private meta: HTMLElement;
  private spark: HTMLCanvasElement;
  private last = { clock: '', playing: null as boolean | null, pct: -1 };

  constructor(private store: Store, private tl: Timeline, seeds: number[], bookmarks: Bookmark[], private onBookmark: (b: Bookmark) => void) {
    this.seeds = seeds;
    const S = tl.steps;
    const btn = (cls: string, title: string, icon: string, fn: () => void) => {
      const b = h('button', { class: `fv-pb-btn ${cls}`.trim(), type: 'button', title, 'aria-label': title, onClick: fn });
      b.innerHTML = icon; return b;
    };

    // --- transport
    this.playBtn = btn('fv-pb-play', 'Pornește (spațiu)', ICON.play, () => tl.toggle());
    const transport = h('div', { class: 'fv-pb-transport', role: 'group', 'aria-label': 'Redare' },
      btn('fv-pb-restart', 'Repornește de la 16:00 (Home)', ICON.restart, () => { tl.pause(); tl.restart(); }),
      btn('', 'Pasul anterior, −5 min (←)', ICON.prev, () => tl.prev()),
      this.playBtn,
      btn('', 'Pasul următor, +5 min (→)', ICON.next, () => tl.next()),
    );

    // --- ora curentă
    this.timeEl = h('span', { class: 'fv-pb-hhmm' });
    this.dayEl = h('span', { class: 'fv-pb-day', title: 'după miezul nopții (a doua zi)' }, '+1 zi');
    this.clock = h('div', { class: 'fv-pb-clock', 'aria-live': 'polite', 'aria-atomic': 'true' }, this.timeEl, this.dayEl);

    // --- cursorul de timp (pista e sliderul; semnele de carte sunt butoane separate, deasupra ei)
    this.fill = h('div', { class: 'fv-pb-fill' }); this.knob = h('div', { class: 'fv-pb-knob' });
    this.spark = h('canvas', { class: 'fv-pb-spark', width: 600, height: 28, 'aria-hidden': 'true' });
    const rail = h('div', { class: 'fv-pb-rail' });
    for (let s = 12; s < S - 1; s += 12) rail.append(h('i', { class: 'fv-pb-hour', style: `left:${(100 * s) / (S - 1)}%` }));
    this.track = h('div', { class: 'fv-track fv-pb-track', role: 'slider', tabindex: 0, 'aria-label': 'Ora simulării', 'aria-valuemin': 0, 'aria-valuemax': S - 1, 'aria-orientation': 'horizontal' },
      this.spark, rail, this.fill, this.knob);
    this.marks = h('div', { class: 'fv-pb-marks' });
    const scrub = h('div', { class: 'fv-pb-scrub' },
      h('div', { class: 'fv-pb-trackwrap' }, this.track, this.marks),
      h('div', { class: 'fv-pb-ends', 'aria-hidden': 'true' }, h('span', {}, stepClock(0).clock), h('span', {}, stepClock(S - 1).clock)));
    this.setBookmarks(bookmarks);

    const scrubAt = (clientX: number) => { const r = this.track.getBoundingClientRect(); if (r.width > 0) tl.setStep(((clientX - r.left) / r.width) * (S - 1)); };
    let dragging = false;
    this.ls.on(this.track, 'pointerdown', ((e: PointerEvent) => {
      if (e.button > 0) return;
      dragging = true;
      try { this.track.setPointerCapture(e.pointerId); } catch { /* pointer deja eliberat (ex. eveniment sintetic) */ }
      if (store.state.playing) tl.pause();
      scrubAt(e.clientX);
    }) as EventListener);
    this.ls.on(this.track, 'pointermove', ((e: PointerEvent) => { if (dragging) scrubAt(e.clientX); }) as EventListener);
    const end = () => { dragging = false; };
    this.ls.on(this.track, 'pointerup', end); this.ls.on(this.track, 'pointercancel', end); this.ls.on(this.track, 'lostpointercapture', end);
    this.ls.on(this.track, 'keydown', ((e: KeyboardEvent) => {
      // tratăm tasta aici și nu o lăsăm să urce la FlowVision (altfel pasul s-ar muta de două ori)
      const k = e.key, hour = 12;
      if (k === 'ArrowLeft' || k === 'ArrowDown') tl.prev();
      else if (k === 'ArrowRight' || k === 'ArrowUp') tl.next();
      else if (k === 'PageDown') { tl.pause(); tl.setStep(tl.step - hour); }
      else if (k === 'PageUp') { tl.pause(); tl.setStep(tl.step + hour); }
      else if (k === 'Home') { tl.pause(); tl.setStep(0); }
      else if (k === 'End') { tl.pause(); tl.setStep(S - 1); }
      else return;
      e.preventDefault(); e.stopPropagation();
    }) as EventListener);

    // --- viteza (un buton care trece prin valori)
    this.speedBtn = h('button', { class: 'fv-pb-btn fv-pb-speed', type: 'button', onClick: () => {
      const cur = store.state.speed;
      const next = SPEEDS.find((v) => v > cur + 1e-6) ?? SPEEDS[0];
      store.set({ speed: next });
    } });

    // --- varianta A / B
    this.abBtns = {
      A: h('button', { type: 'button', 'aria-pressed': 'false', title: 'Varianta A: fără aplicația FLOW (tasta A)', onClick: () => store.set({ variant: 'A' }) }, 'Fără FLOW'),
      B: h('button', { type: 'button', 'aria-pressed': 'false', title: 'Varianta B: cu aplicația FLOW (tasta B)', onClick: () => store.set({ variant: 'B' }) }, 'Cu FLOW'),
    };
    const ab = h('div', { class: 'fv-pb-ab', role: 'group', 'aria-label': 'Varianta afișată' }, this.abBtns.A, this.abBtns.B);

    // --- „⋯”: doar cifrele pasului (comparația A/B e în fila „Compară” din bara de sus)
    this.meta = h('div', { class: 'fv-pb-meta' });
    const popId = `fv-pb-pop-${Math.random().toString(36).slice(2, 8)}`;
    this.pop = h('div', { class: 'fv-pb-pop', id: popId, role: 'group', 'aria-label': 'Cifrele pasului curent', hidden: true },
      h('div', { class: 'fv-pb-pop-h' }, 'În acest pas'),
      this.meta);
    this.moreBtn = h('button', { class: 'fv-pb-btn fv-pb-more', type: 'button', title: 'Cifrele pasului: în festival, zone foarte aglomerate, alerte', 'aria-label': 'Cifrele pasului curent', 'aria-expanded': 'false', 'aria-controls': popId, onClick: () => this.togglePop() });
    this.moreBtn.innerHTML = ICON.more;
    this.ls.on(document, 'pointerdown', ((e: PointerEvent) => { if (!this.pop.hidden && !this.pop.contains(e.target as Node) && !this.moreBtn.contains(e.target as Node)) this.togglePop(false); }) as EventListener, true);
    this.ls.on(this.pop, 'keydown', ((e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); this.togglePop(false); this.moreBtn.focus(); } }) as EventListener);

    // --- ecran complet (doar unde e suportat)
    const doc = document as FsDoc;
    const right = h('div', { class: 'fv-pb-right' }, this.speedBtn, ab, this.moreBtn);
    if (document.fullscreenEnabled || doc.webkitFullscreenEnabled) {
      this.fsBtn = btn('fv-pb-fs', 'Ecran complet', ICON.fsOn, () => this.toggleFullscreen());
      right.append(this.fsBtn);
      const onFs = () => this.syncFullscreen();
      this.ls.on(document, 'fullscreenchange', onFs); this.ls.on(document, 'webkitfullscreenchange', onFs);
    }

    this.root = h('div', { class: 'fv-timeline fv-pb', role: 'region', 'aria-label': 'Redarea replay-ului', 'data-fv-occlude': true },
      transport, h('div', { class: 'fv-pb-sep', 'aria-hidden': 'true' }), this.clock, scrub, right, this.pop);
    this.sync();
    this.syncFullscreen();
  }

  setBookmarks(list: Bookmark[]) {
    const S = this.tl.steps;
    this.marks.replaceChildren(...list.map((b) => h('button', {
      class: 'fv-pb-mark', type: 'button', style: `left:${(100 * b.step) / (S - 1)}%`,
      title: b.label, 'aria-label': `Semn de carte: ${b.label}`,
      onClick: (e: Event) => { e.stopPropagation(); this.onBookmark(b); },
    })));
  }

  /** mini-grafic discret: persoane prezente în festival pe toată ziua (replay, varianta curentă) */
  setSpark(present: number[], maxPeople: number) {
    const c = this.spark, g = c.getContext('2d'); if (!g || present.length < 2 || maxPeople <= 0) return;
    g.clearRect(0, 0, c.width, c.height);
    g.beginPath();
    present.forEach((v, i) => { const x = (i / (present.length - 1)) * c.width, y = c.height - (v / maxPeople) * c.height; if (i) g.lineTo(x, y); else g.moveTo(x, y); });
    g.lineTo(c.width, c.height); g.lineTo(0, c.height); g.closePath();
    g.fillStyle = 'rgba(188,231,255,0.13)'; g.fill();
  }

  setMeta(html: (Node | string)[]) { this.meta.replaceChildren(...html); }

  private togglePop(open?: boolean) {
    const v = open ?? !!this.pop.hidden;
    this.pop.hidden = !v;
    this.moreBtn.setAttribute('aria-expanded', String(v));
    this.moreBtn.classList.toggle('fv-on', v);
  }

  private toggleFullscreen() {
    const doc = document as FsDoc;
    const quiet = (p: unknown) => { if (p instanceof Promise) p.catch(() => undefined); };
    try {
      if (document.fullscreenElement ?? doc.webkitFullscreenElement) { quiet(document.exitFullscreen ? document.exitFullscreen() : doc.webkitExitFullscreen?.()); return; }
      const el = (this.root.closest('.fv-root') ?? this.root) as FsEl;
      quiet(el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen?.());
    } catch { /* refuzat de browser: butonul rămâne neschimbat */ }
  }

  private syncFullscreen() {
    if (!this.fsBtn) return;
    const doc = document as FsDoc;
    const on = !!(document.fullscreenElement ?? doc.webkitFullscreenElement);
    const t = on ? 'Ieși din ecranul complet' : 'Ecran complet';
    this.fsBtn.innerHTML = on ? ICON.fsOff : ICON.fsOn;
    this.fsBtn.title = t; this.fsBtn.setAttribute('aria-label', t); this.fsBtn.setAttribute('aria-pressed', String(on));
  }

  private setPos() {
    const pct = (100 * this.tl.visualStep) / (this.tl.steps - 1);
    if (Math.abs(pct - this.last.pct) < 0.005) return;
    this.last.pct = pct;
    this.fill.style.transform = `scaleX(${pct / 100})`;
    this.knob.style.left = `${pct}%`;
  }

  sync() {
    const st = this.store.state, S = this.tl.steps;
    const c = stepClock(st.step);
    if (c.clock !== this.last.clock) {
      this.last.clock = c.clock;
      this.timeEl.textContent = c.clock;
      this.dayEl.hidden = !c.afterMidnight;
      this.clock.title = `Pasul ${st.step} din ${S - 1} (pași de 5 minute)`;
    }
    // în timpul redării ora se schimbă de câteva ori pe secundă: nu o anunțăm la fiecare pas
    this.clock.setAttribute('aria-live', st.playing ? 'off' : 'polite');
    this.setPos();
    this.track.setAttribute('aria-valuenow', String(st.step));
    this.track.setAttribute('aria-valuetext', `${c.label}, pasul ${st.step} din ${S - 1}`);
    if (st.playing !== this.last.playing) {
      this.last.playing = st.playing;
      this.playBtn.innerHTML = st.playing ? ICON.pause : ICON.play;
      const t = st.playing ? 'Pauză (spațiu)' : 'Pornește (spațiu)';
      this.playBtn.title = t; this.playBtn.setAttribute('aria-label', t);
      this.playBtn.setAttribute('aria-pressed', String(st.playing));
    }
    for (const v of ['A', 'B'] as Variant[]) this.abBtns[v].setAttribute('aria-pressed', String(st.variant === v && st.compare !== 'split'));
    const sp = fmtSpeed(st.speed), stepMin = stepClock(1).minuteOfDay - stepClock(0).minuteOfDay;
    if (this.speedBtn.textContent !== sp) {
      this.speedBtn.textContent = sp;
      const t = `Viteza de redare: ${st.speed.toLocaleString('ro-RO')} pași pe secundă (${(st.speed * stepMin).toLocaleString('ro-RO')} min simulate pe secundă). Apasă pentru a schimba.`;
      this.speedBtn.title = t; this.speedBtn.setAttribute('aria-label', t);
    }
  }

  /** doar poziția vizuală a cursorului (în timpul redării, fără reconstrucții) */
  syncPhase() { this.setPos(); }

  dispose() { this.ls.clear(); this.root.remove(); }
}
