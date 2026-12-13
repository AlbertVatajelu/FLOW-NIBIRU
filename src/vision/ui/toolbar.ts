/** Bara de unelte din stânga (FLOW Obsidian): Căutare, Locuri, Straturi, Revino la vedere. Iconuri cu linie fină. */
import { h, Listeners } from './dom';

export type ToolKey = 'search' | 'locations' | 'layers' | 'reset';

const SVG = (body: string) =>
  `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;

const ICONS: Record<ToolKey, string> = {
  search: SVG('<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>'),
  locations: SVG('<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>'),
  layers: SVG('<path d="m12 3.5 8.5 4.5-8.5 4.5L3.5 8z"/><path d="m3.5 12 8.5 4.5 8.5-4.5"/><path d="m3.5 16 8.5 4.5 8.5-4.5"/>'),
  reset: SVG('<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4v4.5H9"/>'),
};

/** text vizibil în tooltip (title) și numele accesibil */
const TOOLS: [ToolKey, string, string, boolean][] = [
  ['search', 'Căutare', 'Caută o zonă sau un loc', true],
  ['locations', 'Locuri', 'Magazine și locuri de pe harta oficială', true],
  ['layers', 'Straturi', 'Straturile hărții și setările', true],
  ['reset', 'Revino la vedere', 'Revino la vederea inițială a camerei', false],
];

export class LeftToolbar {
  /** rădăcina are `data-fv-occlude` (etichetele și camera o ocolesc) */
  readonly root: HTMLElement;
  private btns = new Map<ToolKey, HTMLButtonElement>();
  private ls = new Listeners();

  constructor(opts: { onSearch(): void; onLocations(): void; onLayers(): void; onResetView(): void }) {
    const act: Record<ToolKey, () => void> = {
      search: () => opts.onSearch(),
      locations: () => opts.onLocations(),
      layers: () => opts.onLayers(),
      reset: () => opts.onResetView(),
    };
    this.root = h('nav', { class: 'fv-toolbar', 'aria-label': 'Unelte pentru hartă', 'data-fv-occlude': '' });
    for (const [key, label, hint, toggle] of TOOLS) {
      const b = h('button', {
        class: 'fv-tool', type: 'button', title: `${label}: ${hint}`, 'aria-label': label,
        'aria-pressed': toggle ? 'false' : undefined, 'data-tool': key,
      });
      b.innerHTML = ICONS[key];
      this.ls.on(b, 'click', () => act[key]());
      // separatorul fin dintre unelte și acțiunea de cameră
      if (key === 'reset') this.root.append(h('span', { class: 'fv-tool-sep', 'aria-hidden': 'true' }));
      this.root.append(b);
      this.btns.set(key, b);
    }
  }

  /** aria-pressed + stilul activ (de ex. „Locuri” cât timp directorul e deschis) */
  setActive(key: ToolKey, on: boolean) {
    const b = this.btns.get(key); if (!b) return;
    b.setAttribute('aria-pressed', String(on));
    b.classList.toggle('fv-active', on);
  }

  dispose() { this.ls.clear(); this.root.remove(); this.btns.clear(); }
}
