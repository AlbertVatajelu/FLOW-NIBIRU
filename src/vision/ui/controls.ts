/**
 * Bara de sus (FLOW Obsidian), separată de hartă printr-o linie fină:
 * stânga — identitatea + insigna REPLAY; centru — filele „Monitorizare” / „Compară”;
 * dreapta — Hartă / 3D / AR, codul QR, Setări, Prezentare. Plus dialogul de setări (straturi, calitate, avansat).
 */
import type { Store } from '../core/state';
import { formatInt } from '../core/status';
import type { CompareMode, LayerToggles, Mode, Quality } from '../core/types';
import { QUALITY_LABEL } from '../rendering/quality';
import { h, Listeners } from './dom';

const LAYER_TEXT: [keyof LayerToggles, string, string][] = [
  ['occupancy', 'Ocupare', 'conturul zonelor după stare'],
  ['crowd', 'Densitate (mulțime)', 'particule ilustrative, proporționale cu ocuparea'],
  ['heatmap', 'Hartă de căldură pe zone', 'umplere după ocupare / capacitate'],
  ['spatialHeatmap', 'Hartă de căldură spațială', 'interpolare ilustrativă între zone'],
  ['movement', 'Fluxuri', 'mutările între zone (OD), pe alei'],
  ['recommendations', 'Recomandări FLOW', 'alertele publice și cine a urmat (doar B)'],
  ['buildings', 'Clădiri', 'construcțiile festivalului și casele'],
  ['paths', 'Alei', 'aleile și luminile lor'],
  ['labels', 'Etichete', 'numele și procentul zonelor'],
  ['forecast', 'Prognoză', 'doar cu date de prognoză validate'],
];

const ICON = (body: string) =>
  `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
const ICON_SETTINGS = ICON('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.9 19.4a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 8.9 4.6 1.7 1.7 0 0 0 9.94 3.04V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9c.26.6.85 1 1.51 1.03H21a2 2 0 1 1 0 4h-.09A1.7 1.7 0 0 0 19.4 15z"/>');
const ICON_PRESENT = ICON('<rect x="3" y="4.5" width="18" height="12" rx="1.5"/><path d="M10.5 8.3v4.4l3.8-2.2z"/><path d="M8.5 20h7M12 16.5V20"/>');
const ICON_CLOSE = ICON('<path d="M6 6l12 12M18 6 6 18"/>');

export class TopControls {
  /** bara de sus pe toată lățimea: identitatea, insigna și filele (are `data-fv-occlude`) */
  readonly brand: HTMLElement;
  /** segmentul Hartă / 3D / AR (are `data-fv-occlude`) */
  readonly modes: HTMLElement;
  /** dreapta: QR, Setări, Prezentare (are `data-fv-occlude`) */
  readonly right: HTMLElement;
  readonly settings: HTMLElement;
  readonly settingsBtn: HTMLButtonElement;
  /** „Magazine” s-a mutat în bara de unelte din stânga (LeftToolbar → „Locuri”); câmpul rămâne pentru compatibilitate */
  readonly shopsBtn?: HTMLButtonElement;
  private ls = new Listeners();
  private modeBtns = new Map<Mode, HTMLButtonElement>();
  private tabBtns = new Map<'monitor' | 'compare', HTMLButtonElement>();
  private cmpBtns = new Map<Exclude<CompareMode, 'off'>, HTMLButtonElement>();
  private seedBtns = new Map<number, HTMLButtonElement>();
  private layerEls = new Map<keyof LayerToggles, HTMLElement>();
  private qualityBtns = new Map<Quality, HTMLButtonElement>();
  private toggles = new Map<string, HTMLElement>();
  private opacity: HTMLInputElement;
  private badge: HTMLElement;
  private dataInfo: HTMLElement;
  /** ultima comparație aleasă; fila „Compară” o repornește */
  private lastCompare: Exclude<CompareMode, 'off'> = 'split';
  private ro?: ResizeObserver;

  constructor(private store: Store, private opts: { notice: string; people: number; forecastAvailable: boolean; forecastReason: string; onResetView: () => void; onResetApp: () => void; onPresent: () => void; onMode: (m: Mode) => void; onShops?: () => void; qrButton?: HTMLElement; onSettingsChange?: (open: boolean) => void; seeds?: number[]; badge?: string; estimate?: boolean }) {
    // ---- stânga + centru: identitatea, insigna, filele
    // FLOW: insigna vine de la gazdă („SIMULAT”, R3); în estimare nu există comparația A/B și prezentarea
    this.badge = h('span', { class: 'fv-badge' }, opts.badge ?? 'SIMULAT');
    const tabs = h('nav', { class: 'fv-tabs', 'aria-label': 'Spațiul de lucru' });
    const tab = (key: 'monitor' | 'compare', text: string, title: string, onClick: () => void) => {
      const b = h('button', { class: 'fv-tab', type: 'button', 'aria-pressed': 'false', title, onClick }, text);
      tabs.append(b); this.tabBtns.set(key, b);
    };
    tab('monitor', 'Monitorizare', 'Monitorizare: o singură variantă, ocuparea zonelor în timp', () => store.set({ compare: 'off' }));
    if (!opts.estimate) tab('compare', 'Compară', 'Compară varianta A (fără FLOW) cu varianta B (cu FLOW)', () => store.set({ compare: this.lastCompare }));
    this.brand = h('header', { class: 'fv-brand fv-topbar', 'data-fv-occlude': '' },
      h('div', { class: 'fv-logo' }, h('b', {}, 'FLOW'), h('span', {}, 'Vision')),
      this.badge,
      h('span', { class: 'fv-topbar-sep', 'aria-hidden': 'true' }),
      tabs);

    // ---- dreapta: modurile
    this.modes = h('div', { class: 'fv-modes', role: 'group', 'aria-label': 'Modul de vizualizare', 'data-fv-occlude': '' });
    for (const [m, t, title] of [['map', 'Hartă', 'Harta de sus (2D)'], ['3d', '3D', 'Scena 3D'], ['ar', 'AR', 'Realitate augmentată pe planșa tipărită']] as [Mode, string, string][]) {
      const b = h('button', { type: 'button', 'aria-pressed': 'false', title, onClick: () => opts.onMode(m) }, t);
      this.modes.append(b); this.modeBtns.set(m, b);
    }

    // ---- dreapta: QR (neschimbat), Setări, Prezentare
    this.settingsBtn = h('button', { class: 'fv-iconbtn', type: 'button', title: 'Setări: straturi, calitate, avansat', 'aria-label': 'Setări', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-pressed': 'false', onClick: () => this.toggleSettings() });
    this.settingsBtn.innerHTML = ICON_SETTINGS;
    const presentBtn = h('button', { class: 'fv-iconbtn', type: 'button', title: 'Mod prezentare (P)', 'aria-label': 'Mod prezentare', onClick: opts.onPresent });
    presentBtn.innerHTML = ICON_PRESENT;
    this.right = h('div', { class: 'fv-top-right', 'data-fv-occlude': '' }, opts.qrButton ?? null, this.settingsBtn, opts.estimate ? null : presentBtn);
    // segmentul stă imediat la stânga grupului din dreapta, oricâte butoane are acesta
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => this.modes.style.setProperty('--fv-tr-w', `${Math.round(this.right.offsetWidth)}px`));
      this.ro.observe(this.right);
    }

    // ---- dialogul de setări
    const layers = h('div', { class: 'fv-set-list' });
    for (const [k, text, sub] of LAYER_TEXT) {
      const disabled = k === 'forecast' && !opts.forecastAvailable;
      const el = h('div', { class: 'fv-toggle', role: 'switch', tabindex: 0, 'aria-checked': 'false', 'aria-disabled': String(disabled), title: disabled ? opts.forecastReason : sub },
        h('span', {}, text, h('small', {}, disabled ? 'indisponibil: fără date de prognoză compatibile' : sub)), h('span', { class: 'fv-switch', 'aria-hidden': 'true' }));
      const flip = () => { if (disabled) return; store.set({ layers: { ...store.state.layers, [k]: !store.state.layers[k] } }); };
      this.onActivate(el, flip);
      layers.append(el); this.layerEls.set(k, el);
    }
    this.opacity = h('input', { class: 'fv-range', type: 'range', min: 0.1, max: 1, step: 0.05, 'aria-label': 'Opacitatea hărții de căldură', onInput: () => store.set({ heatmapOpacity: +this.opacity.value }) });
    const quality = h('div', { class: 'fv-seg', role: 'group', 'aria-label': 'Calitatea' });
    for (const q of ['auto', 'low', 'medium', 'high'] as Quality[]) {
      const b = h('button', { type: 'button', 'aria-pressed': 'false', onClick: () => store.set({ quality: q }) }, QUALITY_LABEL[q]);
      quality.append(b); this.qualityBtns.set(q, b);
    }
    const compare = h('div', { class: 'fv-seg', role: 'group', 'aria-label': 'Felul comparației' });
    for (const [c, t] of [['split', 'Ecran împărțit A | B'], ['diff', 'Diferența B − A']] as [Exclude<CompareMode, 'off'>, string][]) {
      const b = h('button', { type: 'button', 'aria-pressed': 'false', onClick: () => store.set({ compare: c }) }, t);
      compare.append(b); this.cmpBtns.set(c, b);
    }
    const sw = (key: 'reducedMotion' | 'debug', text: string, sub: string) => {
      const el = h('div', { class: 'fv-toggle', role: 'switch', tabindex: 0, 'aria-checked': 'false' }, h('span', {}, text, h('small', {}, sub)), h('span', { class: 'fv-switch', 'aria-hidden': 'true' }));
      this.onActivate(el, () => store.set({ [key]: !store.state[key] } as never));
      this.toggles.set(key, el); return el;
    };
    // avansat: ziua simulată (seed), mutată aici din bara de jos
    const seeds = opts.seeds ?? [];
    let seedRow: HTMLElement | null = null;
    if (seeds.length > 1) {
      const seg = h('div', { class: 'fv-seg', role: 'group', 'aria-label': 'Ziua simulată (seed)' });
      for (const s of seeds) {
        const b = h('button', { type: 'button', 'aria-pressed': 'false', title: `Ziua simulată cu seed ${s}`, onClick: () => store.set({ seed: s }) }, String(s));
        seg.append(b); this.seedBtns.set(s, b);
      }
      seedRow = h('div', { class: 'fv-set-field' }, h('div', { class: 'fv-set-label' }, 'Ziua simulată (seed)', h('small', {}, 'aceleași reguli, altă zi generată; schimbă toate cifrele')), seg);
    }
    this.dataInfo = h('p', { class: 'fv-note fv-set-info' });
    const closeBtn = h('button', { class: 'fv-iconbtn fv-set-x', type: 'button', title: 'Închide setările (Esc)', 'aria-label': 'Închide setările', onClick: () => { this.toggleSettings(false); this.settingsBtn.focus(); } });
    closeBtn.innerHTML = ICON_CLOSE;
    this.settings = h('div', { class: 'fv-settings', role: 'dialog', 'aria-label': 'Setări', 'data-fv-occlude': '' },
      h('div', { class: 'fv-set-head' }, h('h3', {}, 'Setări'), closeBtn),
      h('section', { class: 'fv-set-sec' }, h('h4', { class: 'fv-eyebrow' }, 'Straturi'), layers),
      h('section', { class: 'fv-set-sec' }, h('h4', { class: 'fv-eyebrow' }, 'Opacitatea hărții de căldură'), this.opacity),
      h('section', { class: 'fv-set-sec' }, h('h4', { class: 'fv-eyebrow' }, 'Calitate'), quality),
      opts.estimate ? null : h('section', { class: 'fv-set-sec' }, h('h4', { class: 'fv-eyebrow' }, 'Comparație'), compare,
        h('p', { class: 'fv-note' }, 'Fila „Compară” din bara de sus pornește comparația aleasă aici.')),
      h('section', { class: 'fv-set-sec' }, h('h4', { class: 'fv-eyebrow' }, 'Avansat'), seedRow,
        sw('reducedMotion', 'Mișcare redusă', 'fără animații de cameră și particule'),
        sw('debug', 'Depanare aliniere', 'cutiile zonelor, ID-uri, axe, harta de referință'),
        this.dataInfo,
        h('div', { class: 'fv-row' },
          h('button', { class: 'fv-btn', type: 'button', onClick: opts.onResetView }, 'Revino la vederea inițială'),
          h('button', { class: 'fv-btn', type: 'button', onClick: opts.onResetApp }, 'Resetează aplicația')),
        h('p', { class: 'fv-note' }, 'Resetarea readuce setările la valorile inițiale; nu șterge fișiere.')),
    );
    this.ls.on(this.settings, 'keydown', ((e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); this.toggleSettings(false); this.settingsBtn.focus(); }
    }) as EventListener);
    this.sync();
  }

  /** clic, Space sau Enter pe un comutator */
  private onActivate(el: HTMLElement, fn: () => void) {
    this.ls.on(el, 'click', fn);
    this.ls.on(el, 'keydown', ((e: KeyboardEvent) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); fn(); } }) as EventListener);
  }

  toggleSettings(open?: boolean) {
    const o = open ?? !this.settings.classList.contains('fv-open');
    this.settings.classList.toggle('fv-open', o);
    this.settingsBtn.setAttribute('aria-expanded', String(o));
    this.settingsBtn.setAttribute('aria-pressed', String(o));
    this.opts.onSettingsChange?.(o);
  }

  /** starea butonului „Magazine” (directorul deschis / închis); butonul e acum în bara din stânga */
  setShopsOpen(open: boolean) { this.shopsBtn?.setAttribute('aria-expanded', String(open)); }

  sync() {
    const st = this.store.state;
    if (st.compare !== 'off') this.lastCompare = st.compare;
    for (const [m, b] of this.modeBtns) b.setAttribute('aria-pressed', String(st.mode === m));
    this.tabBtns.get('monitor')?.setAttribute('aria-pressed', String(st.compare === 'off'));
    this.tabBtns.get('compare')?.setAttribute('aria-pressed', String(st.compare !== 'off'));
    for (const [c, b] of this.cmpBtns) b.setAttribute('aria-pressed', String(st.compare === c));
    for (const [s, b] of this.seedBtns) b.setAttribute('aria-pressed', String(st.seed === s));
    for (const [k, el] of this.layerEls) el.setAttribute('aria-checked', String(st.layers[k]));
    for (const [q, b] of this.qualityBtns) b.setAttribute('aria-pressed', String(st.quality === q));
    for (const [k, el] of this.toggles) el.setAttribute('aria-checked', String(st[k as 'debug']));
    this.opacity.value = String(st.heatmapOpacity);
    // detaliile tehnice: în tooltip-ul insignei și în setări, nu în bară
    const info = `Festival: ${formatInt(this.opts.people)} de participanți · seed ${st.seed} · varianta ${st.variant}`;
    this.badge.title = `${this.opts.notice}\n${info}`;
    this.dataInfo.textContent = `${info}. ${this.opts.notice}`;
  }

  dispose() { this.ls.clear(); this.ro?.disconnect(); this.brand.remove(); this.modes.remove(); this.right.remove(); this.settings.remove(); }
}
